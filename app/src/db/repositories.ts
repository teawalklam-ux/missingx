// 仓储层：所有业务读写走这里。
// 写操作同时进 outbox 队列（同步引擎负责推送），实现"本地即时生效，云端后台对齐"。

import { describe, eventStatement, readLife, type Life, type Statement } from './history'
import { getDb, q, run } from './database'
import type { Household, Item, ItemWithLocation, Member, Property, Room, ItemPhoto, OutboxEntry } from '../types'
import { medicineWarning, DEFAULT_ITEM_TYPES, DEFAULT_ROOM_NAMES, DEFAULT_PROPERTY_NAMES } from '../types'
import { v4 as uuidv4 } from 'uuid'

const now = () => Date.now()

// ===== settings KV（记住上次位置、上次类型、活跃家庭等） =====
export async function getSetting(key: string): Promise<string | null> {
  const rows = await q<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])
  return rows[0]?.value ?? null
}
export async function setSetting(key: string, value: string): Promise<void> {
  await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value])
}

// ===== outbox =====
async function enqueue(table: OutboxEntry['table_name'], op: OutboxEntry['op'], payload: object) {
  await run(
    'INSERT INTO outbox (op_id, table_name, op, payload, retries, created_at) VALUES (?, ?, ?, ?, 0, ?)',
    [uuidv4(), table, op, JSON.stringify(payload), now()],
  )
}
export async function getOutboxCount(): Promise<number> {
  const rows = await q<{ c: number }>('SELECT (SELECT COUNT(*) FROM outbox)+(SELECT COUNT(*) FROM item_events WHERE synced=0) as c')
  return Number(rows[0]?.c ?? 0)
}
export async function getOutboxEntries(limit = 50): Promise<OutboxEntry[]> {
  return q<OutboxEntry>('SELECT * FROM outbox ORDER BY created_at ASC,rowid LIMIT ?', [limit])
}
export async function removeOutbox(opId: string) {
  await run('DELETE FROM outbox WHERE op_id = ?', [opId])
}
export async function bumpOutboxRetry(opId: string, err: string) {
  await run('UPDATE outbox SET retries = retries + 1, last_error = ? WHERE op_id = ?', [err, opId])
}

// ===== household =====
export async function ensureDefaultHousehold(): Promise<Household> {
  const rows = await q<Household>('SELECT * FROM households WHERE deleted = 0 ORDER BY created_at ASC LIMIT 1')
  if (rows.length) {
    // 1.0 首次启动可能在插入第一间房时中断。只补完未标记初始化的家庭。
    if (!await getSetting('active_household')) {
      await seedDefaults(rows[0].id)
      await setSetting('active_household',rows[0].id)
    }
    return rows[0]
  }
  const h: Household = { id: uuidv4(), name: '我的家', created_at: now(), updated_at: now(), deleted: 0 }
  await run('INSERT INTO households (id, name, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, 0)', [h.id, h.name, h.created_at, h.updated_at])
  await enqueue('households', 'upsert', h)
  await seedDefaults(h.id)
  await setSetting('active_household', h.id)
  return h
}
export async function getActiveHouseholdId(): Promise<string | null> {
  const h = await ensureDefaultHousehold()
  return h.id
}
export async function listHouseholds(): Promise<Household[]> {
  return q<Household>('SELECT * FROM households WHERE deleted = 0 ORDER BY created_at ASC')
}

async function seedDefaults(householdId: string) {
  const ts = now()
  for (const [pi, pname] of DEFAULT_PROPERTY_NAMES.entries()) {
    const [p] = await q<Property>('SELECT id FROM properties WHERE household_id=? AND sort=?',[householdId,pi])
    const pid = p?.id ?? uuidv4()
    if (!p) await run('INSERT INTO properties (id, household_id, name, sort, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, 0)',
      [pid, householdId, pname, pi, ts, ts])
    await enqueue('properties', 'upsert', { id: pid, household_id: householdId, name: pname, sort: pi, created_at: ts, updated_at: ts, deleted: 0 })
    const rooms = pi === 0 ? DEFAULT_ROOM_NAMES : [...DEFAULT_ROOM_NAMES, '储物间']
    for (const [ri, rname] of rooms.entries()) {
      if ((await q('SELECT id FROM rooms WHERE property_id=? AND sort=?',[pid,ri])).length) continue
      const rid = uuidv4()
      await run('INSERT INTO rooms (id, household_id, property_id, name, sort, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
        [rid, householdId, pid, rname, ri, ts, ts])
      await enqueue('rooms', 'upsert', { id: rid, household_id: householdId, property_id: pid, name: rname, sort: ri, created_at: ts, updated_at: ts, deleted: 0 })
    }
  }
}

// ===== property / room =====
export async function listProperties(householdId: string): Promise<Property[]> {
  return q<Property>('SELECT * FROM properties WHERE household_id = ? AND deleted = 0 ORDER BY sort ASC, created_at ASC', [householdId])
}
export async function upsertProperty(p: Omit<Property, 'created_at' | 'updated_at'> & Partial<Pick<Property, 'created_at' | 'updated_at'>>): Promise<Property> {
  const ts = now()
  const full: Property = { ...p, created_at: p.created_at ?? ts, updated_at: ts, deleted: p.deleted ?? 0 } as Property
  await run(`INSERT OR REPLACE INTO properties (id, household_id, name, sort, created_at, updated_at, deleted)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [full.id, full.household_id, full.name, full.sort, full.created_at, full.updated_at, full.deleted])
  await enqueue('properties', full.deleted ? 'delete' : 'upsert', full)
  return full
}
export async function deleteProperty(id: string) {
  const ts = now()
  await run('UPDATE properties SET deleted = 1, updated_at = ? WHERE id = ?', [ts, id])
  const rooms = await q<Room>('SELECT id FROM rooms WHERE property_id=? AND deleted=0', [id])
  for (const room of rooms) await deleteRoom(room.id)
  await enqueue('properties', 'delete', { id, updated_at: ts, deleted: 1 })
}

export async function listRooms(householdId: string, propertyId?: string): Promise<Room[]> {
  const where = propertyId ? 'household_id = ? AND property_id = ? AND deleted = 0' : 'household_id = ? AND deleted = 0'
  const params = propertyId ? [householdId, propertyId] : [householdId]
  return q<Room>(`SELECT * FROM rooms WHERE ${where} ORDER BY sort ASC, created_at ASC`, params)
}
export async function upsertRoom(r: Omit<Room, 'created_at' | 'updated_at'> & Partial<Pick<Room, 'created_at' | 'updated_at'>>): Promise<Room> {
  const ts = now()
  const full: Room = { ...r, created_at: r.created_at ?? ts, updated_at: ts, deleted: r.deleted ?? 0 } as Room
  await run(`INSERT OR REPLACE INTO rooms (id, household_id, property_id, name, sort, created_at, updated_at, deleted)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [full.id, full.household_id, full.property_id, full.name, full.sort, full.created_at, full.updated_at, full.deleted])
  await enqueue('rooms', full.deleted ? 'delete' : 'upsert', full)
  return full
}
export async function deleteRoom(id: string) {
  const ts = now()
  await run('UPDATE rooms SET deleted = 1, updated_at = ? WHERE id = ?', [ts, id])
  const items = await q<Item>('SELECT id FROM items WHERE room_id=? AND deleted=0', [id])
  await softDeleteItems(items.map(i => i.id))
  await enqueue('rooms', 'delete', { id, updated_at: ts, deleted: 1 })
}

// ===== item =====
export async function listItems(filter: {
  householdId: string
  propertyId?: string
  roomId?: string
  types?: string[]
  expiry?: 'all' | 'soon' | 'expired' | 'ok' | 'due'
  search?: string
  hasPhoto?: boolean
  includeDeleted?: boolean
  sort?: 'updated' | 'created' | 'name' | 'expires'
  limit?: number
  offset?: number
}): Promise<ItemWithLocation[]> {
  let sql = `SELECT i.*, p.name as property_name, r.name as room_name,
    (SELECT ip.local_path FROM item_photos ip WHERE ip.item_id = i.id AND ip.deleted = 0 ORDER BY ip.sort ASC LIMIT 1) as thumb_path
    FROM items i
    LEFT JOIN properties p ON p.id = i.property_id
    LEFT JOIN rooms r ON r.id = i.room_id
    WHERE i.household_id = ?`
  const params: unknown[] = [filter.householdId]
  if (!filter.includeDeleted) sql += ' AND i.deleted = 0'
  if (filter.propertyId) { sql += ' AND i.property_id = ?'; params.push(filter.propertyId) }
  if (filter.roomId) { sql += ' AND i.room_id = ?'; params.push(filter.roomId) }
  if (filter.types?.length) { sql += ` AND i.type IN (${filter.types.map(() => '?').join(',')})`; params.push(...filter.types) }
  if (filter.search) {
    sql += ' AND (i.name LIKE ? OR i.brand LIKE ? OR i.note LIKE ? OR r.name LIKE ? OR p.name LIKE ?)'
    const kw = `%${filter.search}%`
    params.push(kw, kw, kw, kw, kw)
  }
  if (filter.hasPhoto) sql += ' AND EXISTS (SELECT 1 FROM item_photos ip WHERE ip.item_id = i.id AND ip.deleted = 0)'
  const at = now()
  const soon = "((i.type='food' AND i.expires_at<=?) OR (i.type='medicine' AND i.expires_at<=?))"
  const limits = [at + 30 * 86400000, medicineWarning() ? at + 7 * 86400000 : 0]
  if (filter.expiry === 'expired') { sql += ' AND i.expires_at < ?'; params.push(at) }
  if (filter.expiry === 'soon') { sql += ' AND i.expires_at >= ? AND '+soon; params.push(at,...limits) }
  if (filter.expiry === 'due') { sql += ' AND (i.expires_at < ? OR '+soon+')'; params.push(at,...limits) }
  if (filter.expiry === 'ok') { sql += ' AND (i.expires_at IS NULL OR (i.expires_at >= ? AND NOT '+soon+'))'; params.push(at,...limits) }
  switch (filter.sort) {
    case 'name': sql += ' ORDER BY i.name COLLATE NOCASE ASC'; break
    case 'created': sql += ' ORDER BY i.created_at DESC'; break
    case 'expires': sql += ' ORDER BY CASE WHEN i.expires_at IS NULL THEN 1 ELSE 0 END ASC, i.expires_at ASC'; break
    default: sql += ' ORDER BY i.updated_at DESC'
  }
  if (filter.limit) { sql += ' LIMIT ?'; params.push(filter.limit); if (filter.offset) { sql += ' OFFSET ?'; params.push(filter.offset) } }
  return q<ItemWithLocation>(sql, params)
}

export async function getItem(id: string): Promise<Item | undefined> {
  const rows = await q<Item>('SELECT * FROM items WHERE id = ?', [id])
  return rows[0]
}

export type NewItemInput = Omit<Item, 'id' | 'household_id' | 'created_at' | 'updated_at' | 'deleted'> & Partial<Pick<Item, 'id' | 'household_id' | 'created_at' | 'updated_at' | 'deleted'>>

function queueStatement(table:string,id:string,deleted:number):Statement {
  return {statement:'INSERT INTO outbox (op_id,table_name,op,payload,retries,created_at) VALUES (?,?,?,?,0,?)',
    values:[uuidv4(),table,deleted?'delete':'upsert',JSON.stringify({id}),now()]}
}

// 同一事务保存物品、同步队列和差异，历史与物品版本按 updated_at 关联。
async function storeItem(full:Item,previous?:Item,life?:Life,oldLife?:Life, action?:string, extra:Statement[]=[]) {
  const body=await describe(full,previous,life,oldLife)
  if(action) body.action=action
  if (previous&&!body.changes.length) return previous
  const fields=['household_id','property_id','room_id','name','type','qty','unit','purchased_at','expires_at','note','brand','created_at','updated_at','deleted','id'] as const
  const values=fields.map(k=>full[k]??null)
  const statement=previous
    ? 'UPDATE items SET '+fields.slice(0,-1).map(f=>f+'=?').join(',')+' WHERE id=?'
    : 'INSERT INTO items ('+fields.join(',')+') VALUES ('+fields.map(()=>'?').join(',')+')'
  await (await getDb()).executeSet([{statement,values},queueStatement('items',full.id,full.deleted),eventStatement(full,body),...extra])
  return full
}
export async function createItem(input:NewItemInput,life?:Life):Promise<Item> {
  const ts=now()
  return storeItem({...input,id:input.id??uuidv4(),household_id:input.household_id??(await getActiveHouseholdId())!,
    created_at:input.created_at??ts,updated_at:ts,deleted:0},undefined,life)
}
export async function updateItem(item:Item,life?:Life|null,action?:string):Promise<Item> {
  const original=await getItem(item.id)
  if(!original||original.updated_at!==item.updated_at) throw new Error('物品已更新，请重新打开详情')
  const old=await readLife(original)
  return storeItem({...item,updated_at:Math.max(now(),original.updated_at+1)},original,life===undefined?old:life??undefined,old,action)
}
export async function resolveFindDraft(id:string,householdId:string,roomId:string):Promise<Item> {
  const [draft]=await q<{ name:string;note:string;created_at:number }>('SELECT name,note,created_at FROM find_drafts WHERE id=? AND household_id=?',[id,householdId])
  const [room]=await q<Room>('SELECT * FROM rooms WHERE id=? AND household_id=? AND deleted=0',[roomId,householdId])
  if(!draft) throw new Error('这件物品已处理，请返回待办区。')
  if(!room||!(await q<Property>('SELECT id FROM properties WHERE id=? AND household_id=? AND deleted=0',[room.property_id,householdId])).length) throw new Error('这个存放位置已不可用，请重新选择。')
  return storeItem({id,household_id:householdId,name:draft.name,note:draft.note||undefined,type:'other',qty:1,unit:'个',
    created_at:draft.created_at,updated_at:now(),deleted:0,room_id:room.id,property_id:room.property_id},
    undefined,undefined,undefined,'暂记物品入库',[{statement:'DELETE FROM find_drafts WHERE id=? AND household_id=?',values:[id,householdId]}])
}
async function batch(ids:string[],patch:Partial<Item>,action?:string) {
  for(const id of ids){
    const item=await getItem(id)
    if(item&&!item.deleted) await updateItem({...item,...patch},undefined,action)
  }
}
export async function softDeleteItems(ids:string[]) { await batch(ids,{deleted:1}) }
export async function restoreItems(ids:string[]) {
  for (const id of ids) {
    const original=await getItem(id)
    if(!original?.deleted) continue
    const [prop]=await q<Property>('SELECT * FROM properties WHERE id=?',[original.property_id])
    const [room]=await q<Room>('SELECT * FROM rooms WHERE id=?',[original.room_id])
    if(prop?.deleted) await upsertProperty({...prop,deleted:0})
    if(room?.deleted) await upsertRoom({...room,deleted:0})
    await updateItem({...original,deleted:0})
  }
}
export async function migrateItems(ids:string[],property_id:string,room_id:string,undo=false) { await batch(ids,{property_id,room_id},undo?'撤销迁移':ids.length>1?'批量迁移':'迁移物品') }
export async function setItemsType(ids:string[],type:string) { await batch(ids,{type}) }

// 回收站（最近删除）
export async function listTrash(householdId: string): Promise<ItemWithLocation[]> {
  return q<ItemWithLocation>(`SELECT i.*, p.name as property_name, r.name as room_name, NULL as thumb_path
    FROM items i LEFT JOIN properties p ON p.id = i.property_id LEFT JOIN rooms r ON r.id = i.room_id
    WHERE i.household_id = ? AND i.deleted = 1 AND i.updated_at >= ? ORDER BY i.updated_at DESC`, [householdId, now()-30*86400000])
}

// 统计
export async function countStats(householdId: string) {
  const [total] = await q<{ c: number }>('SELECT COUNT(*) as c FROM items WHERE household_id = ? AND deleted = 0', [householdId])
  const nowMs = now()
  const th30 = nowMs + 30 * 24 * 3600 * 1000
  const [expired] = await q<{ c: number }>('SELECT COUNT(*) as c FROM items WHERE household_id = ? AND deleted = 0 AND expires_at IS NOT NULL AND expires_at < ?', [householdId, nowMs])
  const [soon] = await q<{ c: number }>('SELECT COUNT(*) as c FROM items WHERE household_id = ? AND deleted = 0 AND expires_at IS NOT NULL AND expires_at >= ? AND expires_at <= ? AND ((type = ? AND expires_at <= ?) OR (type = ? AND expires_at <= ?))', [householdId, nowMs, th30, 'food', th30, 'medicine', medicineWarning() ? nowMs + 7 * 86400000 : 0])
  return { total: Number(total?.c ?? 0), expired: Number(expired?.c ?? 0), soon: Number(soon?.c ?? 0) }
}

// ===== photos =====
export async function listPhotos(itemId: string): Promise<ItemPhoto[]> {
  return q<ItemPhoto>('SELECT * FROM item_photos WHERE item_id = ? AND deleted = 0 ORDER BY sort ASC', [itemId])
}
export async function addPhoto(itemId: string, householdId: string, localPath: string, remotePath?: string): Promise<ItemPhoto> {
  const ts = now()
  const [max] = await q<{ m: number }>('SELECT MAX(sort) as m FROM item_photos WHERE item_id = ?', [itemId])
  const p: ItemPhoto = { id: uuidv4(), household_id: householdId, item_id: itemId, local_path: localPath, remote_path: remotePath, sync_state: remotePath ? 1 : 0, sort: Number(max?.m ?? -1) + 1, created_at: ts, updated_at: ts, deleted: 0 }
  const item=await getItem(itemId)
  if(!item||item.deleted) throw new Error('物品已删除')
  await (await getDb()).executeSet([{statement:`INSERT INTO item_photos (id, household_id, item_id, local_path, remote_path, sync_state, sort, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    values:[p.id, p.household_id, p.item_id, p.local_path ?? null, p.remote_path ?? null, p.sync_state, p.sort, p.created_at, p.updated_at]},queueStatement('item_photos',p.id,0),eventStatement(item,{action:'添加照片',changes:[['照片','','新增 1 张']]},true)])
  return p
}
export async function markPhotoUploaded(id: string, remotePath: string) {
  await run('UPDATE item_photos SET remote_path = ?, sync_state = 1, updated_at = ? WHERE id = ?', [remotePath, now(), id])
  const rows = await q<ItemPhoto>('SELECT * FROM item_photos WHERE id = ?', [id])
  if (rows[0]) await enqueue('item_photos', 'upsert', rows[0])
}
export async function markPhotoFailed(id: string) {
  await run('UPDATE item_photos SET sync_state = 2 WHERE id = ?', [id])
}
export async function softDeletePhoto(id: string, itemId: string) {
  const ts = now()
  const item=await getItem(itemId)
  if(!item||item.deleted) throw new Error('物品已删除')
  await (await getDb()).executeSet([{statement:'UPDATE item_photos SET deleted=1,updated_at=? WHERE id=? AND item_id=?',values:[ts,id,itemId]},
    queueStatement('item_photos',id,1),eventStatement(item,{action:'删除照片',changes:[['照片','','移除 1 张']]},true)])
}
export async function getPendingPhotoUploads(): Promise<ItemPhoto[]> {
  return q<ItemPhoto>('SELECT * FROM item_photos WHERE deleted = 0 AND local_path IS NOT NULL AND sync_state IN (0, 2)')
}

// ===== members =====
export async function listMembers(householdId: string): Promise<Member[]> {
  return q<Member>('SELECT * FROM members WHERE household_id = ? AND deleted = 0 ORDER BY joined_at ASC', [householdId])
}
export async function itemTypes() {
  const custom: {value:string;label:string}[] = JSON.parse(await getSetting('custom_types') || '[]')
  const types: {value:string;label:string}[] = [...DEFAULT_ITEM_TYPES,...custom]
  for (const {type} of await q<{type:string}>('SELECT DISTINCT type FROM items WHERE deleted=0')) {
    if (!types.some(t=>t.value===type)) types.push({value:type,label:type})
  }
  return types
}
export { DEFAULT_ITEM_TYPES }

// 同步引擎：邮箱 OTP 登录 + outbox push + updated_at 增量 pull + LWW。
// 未配置云端或未登录时，所有业务数据仍只保存在本机。

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { v4 as uuidv4, v5 as uuidv5 } from 'uuid'
import { SUPABASE_URL, SUPABASE_ANON_KEY, isCloudConfigured } from '../config'
import { getDb, q, run } from './database'
import {
  ensureDefaultHousehold, getSetting, setSetting,
  getOutboxEntries, removeOutbox, bumpOutboxRetry,
  getPendingPhotoUploads, markPhotoUploaded, markPhotoFailed,
} from './repositories'
import type { ItemPhoto, Property, Room } from '../types'

let client: SupabaseClient | null = null

export function getSupabase(): SupabaseClient | null {
  if (!isCloudConfigured) return null
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  }
  return client
}

async function checkCloud(sb: SupabaseClient) {
  const check = await sb.from('hk_households').select('owner_id,revision').limit(0)
  if (check.error && check.error.code!=='42501') {
    return { ok: false, message: check.error.code === '42703' ? '云端尚未升级，请先在妈我东西呢项目执行 cloud-setup.sql。' : check.error.message }
  }
  if (!check.error) return { ok: false, message: '云端仍允许匿名访问，请先升级安全策略。' }
  return {ok:true}
}

export async function requestEmailCode(email: string): Promise<{ ok: boolean; message?: string }> {
  const sb = getSupabase()
  if (!sb) return { ok: false, message: '未配置云端' }
  const check = await checkCloud(sb)
  if (!check.ok) return check
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
  if (!error) return {ok:true}
  if (error.status === 429) return {ok:false,message:'邮件发送频率受限，请稍后重试，或使用刚收到的邮件。'}
  if (error.code === 'email_address_not_authorized') return {ok:false,message:'当前邮件服务只允许项目团队邮箱，请使用项目邮箱或配置 SMTP。'}
  return {ok:false,message:error.message}
}

// 只解析妈我东西呢项目的原始邮件链接。不访问粘贴的网址，也不跟随 redirect_to。
export function parseLoginLink(input: string) {
  try {
    const url = new URL(input.trim().replaceAll('&amp;', '&'))
    if (url.origin !== new URL(SUPABASE_URL).origin || url.protocol !== 'https:' ||
        url.username || url.password || url.pathname !== '/auth/v1/verify' || url.hash) return null
    const type = url.searchParams.get('type')
    const hash = url.searchParams.get('token') ?? url.searchParams.get('token_hash')
    if (!type || !['email','signup','magiclink'].includes(type) || !hash || !/^[a-zA-Z0-9_-]{20,256}$/.test(hash)) return null
    return {type, token_hash:hash}
  } catch { return null }
}

export async function verifyEmailCode(email: string, token: string, invitation = ''): Promise<{ ok: boolean; message?: string }> {
  const sb = getSupabase()
  if (!sb) return { ok: false, message: '未配置云端' }
  if (inFlight) await inFlight
  binding = true
  try {
    const params = /^\d{6,10}$/.test(token) ? {email,token,type:'email' as const} : parseLoginLink(token)
    if (!params) return {ok:false,message:'请粘贴妈我东西呢邮件中原始的登录或注册确认链接，或输入数字验证码。'}
    const check = await checkCloud(sb)
    if (!check.ok) return check
    const { data, error } = await sb.auth.verifyOtp(params)
    if (error || !data.user || !data.session) return {ok:false,message:error?.code==='otp_expired' ? '链接或验证码已过期或用过，请重新发信。' : error?.message ?? '验证失败，请使用最新邮件'}
    try {
      if (data.user.email?.toLowerCase() !== email.toLowerCase()) throw new Error('邮件与所填邮箱不匹配，本机数据没有合并。')
      await bindLocalHousehold(data.user.id, invitation.trim())
      return { ok: true }
    } catch (err) {
      await sb.auth.signOut({ scope: 'local' })
      return { ok: false, message: err instanceof Error ? err.message : String(err) }
    }
  } finally { binding = false }
}

export async function inviteMember(hid: string) {
  const sb = getSupabase()
  if (!sb) throw new Error('未配置云端')
  const {data, error} = await sb.rpc('hk_invite', {hid})
  if (error) throw new Error(error.message)
  return String(data)
}

export async function getCurrentUserId(): Promise<string | null> {
  const sb = getSupabase()
  if (!sb) return null
  const { data } = await sb.auth.getSession()
  return data.session?.user.id ?? null
}

export async function signOut() {
  const sb = getSupabase()
  if (inFlight) await inFlight
  if (sb) await sb.auth.signOut({ scope: 'local' })
}

// 同一个账号在不同设备上生成相同的家庭与默认空间 ID，避免第二台设备重复建家。
const ID_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8'
const stableId = (...parts: string[]) => uuidv5(['guiwei', ...parts].join(':'), ID_NAMESPACE)

async function bindLocalHousehold(account: string, invitation: string): Promise<void> {
  const boundUserId = await getSetting('bound_user_id')
  if (boundUserId === account) {
    if (invitation) throw new Error('本机已经绑定家庭，重新登录无需邀请码')
    return
  }
  if (boundUserId && boundUserId !== account) {
    throw new Error('本机数据已绑定另一个账号。为避免不同家庭的数据混合，请使用原账号登录；如需换账号，请先备份并清除本机应用数据。')
  }

  const sb = getSupabase()
  if (!sb) throw new Error('未配置云端')
  const local = await ensureDefaultHousehold()
  const link = await sb.rpc('hk_connect', { invitation })
  if (link.error) throw new Error(link.error.message)
  const householdId = String(link.data)
  const home = await sb.from('hk_households').select('owner_id').eq('id', householdId).single()
  if (home.error || !home.data.owner_id) throw new Error('无法验证家庭权限')
  const userId = String(home.data.owner_id)
  const existing = new Set<string>()
  for (const table of ['hk_properties','hk_rooms']) {
    const remote = await sb.from(table).select('id').eq('household_id', householdId).lt('sort',6)
    if (remote.error) throw new Error(remote.error.message)
    for (const row of remote.data) existing.add(row.id)
  }
  // 先构建完整映射，再用一个 SQLite 事务替换本地 ID 和待发送队列。
  const batch: { statement: string; values: unknown[] }[] = []
  const stage = (statement: string, values: unknown[] = []) => batch.push({ statement, values })
  const properties = await q<Property>('SELECT * FROM properties WHERE household_id = ? ORDER BY created_at,rowid', [local.id])
  const rooms = await q<Room>('SELECT * FROM rooms WHERE household_id = ? ORDER BY created_at,rowid', [local.id])
  const propertyIds = new Map<string, string>()
  const propertyById = new Map(properties.map(p => [p.id, p]))
  for (const p of properties) {
    const target = stableId('property', userId, String(p.sort))
    propertyIds.set(p.id, p.sort >= 0 && p.sort < 2 && ![...propertyIds.values()].includes(target) ? target : p.id)
  }
  const roomIds = new Map<string, string>()
  for (const r of rooms) {
    const p = propertyById.get(r.property_id)
    const isDefault = p && propertyIds.get(p.id) !== p.id && p.sort >= 0 && p.sort < 2 && r.sort >= 0 && r.sort < (p.sort === 1 ? 6 : 5)
    const target = isDefault ? stableId('room', userId, String(p.sort), String(r.sort)) : r.id
    roomIds.set(r.id, [...roomIds.values()].includes(target) ? r.id : target)
  }

  for (const p of properties) {
    stage('UPDATE properties SET id=?, household_id=? WHERE id=?', [propertyIds.get(p.id),householdId,p.id])
    stage('UPDATE items SET property_id=? WHERE property_id=?',[propertyIds.get(p.id),p.id])
    stage("UPDATE settings SET value=? WHERE key IN ('last_property_id','active_property') AND value=?",[propertyIds.get(p.id),p.id])
  }
  for (const r of rooms) {
    stage('UPDATE rooms SET id=?,household_id=?,property_id=? WHERE id=?',[roomIds.get(r.id),householdId,propertyIds.get(r.property_id),r.id])
    stage('UPDATE items SET room_id=? WHERE room_id=?',[roomIds.get(r.id),r.id])
    stage("UPDATE settings SET value=? WHERE key='last_room_id' AND value=?",[roomIds.get(r.id),r.id])
  }
  stage('UPDATE items SET household_id=? WHERE household_id=?',[householdId,local.id])
  // Incomplete records stay device-local; rebind them with the existing local household.
  stage('UPDATE find_drafts SET household_id=? WHERE household_id=?',[householdId,local.id])
  stage('UPDATE item_events SET household_id=?,actor_id=? WHERE household_id=?',[householdId,account,local.id])
  stage('UPDATE item_photos SET household_id=? WHERE household_id=?',[householdId,local.id])
  stage('UPDATE households SET id=?, owner_id=? WHERE id=?',[householdId,userId,local.id])
  stage('DELETE FROM sync_cursors')
  stage('DELETE FROM outbox')
  for (const [key,value] of Object.entries({active_household:householdId,bound_user_id:account,initial_cloud_pull:'1'})) {
    stage('INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)',[key,value])
  }
  for (const [table,ids] of [
    ['properties', [...propertyIds.values()]], ['rooms', [...roomIds.values()]],
    ['items', (await q<{id:string}>('SELECT id FROM items')).map(x=>x.id)],
    ['item_photos', (await q<{id:string}>('SELECT id FROM item_photos')).map(x=>x.id)],
  ] as const) {
    for (const id of ids) if (!existing.has(id)) {
      stage("INSERT INTO outbox(op_id,table_name,op,payload,created_at) VALUES (?,?,'upsert',?,?)",
        [uuidv4(),table,JSON.stringify({id}),batch.length])
    }
  }
  await (await getDb()).executeSet(batch)
}

const SYNC_TABLES = ['households', 'members', 'properties', 'rooms', 'items', 'item_photos'] as const
type SyncTable = (typeof SYNC_TABLES)[number]
function cloudTable(t: SyncTable) { return `hk_${t}` }

async function pushOutbox(sb: SupabaseClient, hid: string): Promise<number> {
  let pushed = 0
  for (;;) {
    const entries = await getOutboxEntries(100)
    if (!entries.length) return pushed
    for (const e of entries) {
      try {
        if (!SYNC_TABLES.includes(e.table_name) || ['members','households'].includes(e.table_name)) {
          throw new Error('无效的待同步记录')
        }
        const { id } = JSON.parse(e.payload)
        // 始终读取当前行，避免旧的删除、撤销或编辑快照覆盖拉取的新版本。
        const [row] = await q<Record<string,unknown>>(
          `SELECT * FROM ${e.table_name} WHERE id=? AND household_id=?`, [id,hid])
        if (row && (e.table_name !== 'item_photos' || row.remote_path || row.deleted)) {
          if (e.table_name === 'item_photos') row.local_path = null
          const {error} = await sb.from(cloudTable(e.table_name)).upsert(row,{onConflict:'id'})
          if (error) throw new Error(error.message)
          pushed++
        }
        await removeOutbox(e.op_id)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        await bumpOutboxRetry(e.op_id,message)
        throw new Error(`${e.table_name} 同步失败：${message}`)
      }
    }
  }
}

async function pullTable(sb: SupabaseClient, table: SyncTable, hid: string, forceStructure: boolean) {
  const rows = await q<{last_pulled_at:number}>('SELECT last_pulled_at FROM sync_cursors WHERE table_name=?',[table])
  let since = rows[0]?.last_pulled_at ?? 0
  let pulled = 0
  for (;;) {
    const {data,error} = await sb.from(cloudTable(table)).select('*')
      .eq(table === 'households' ? 'id' : 'household_id',hid)
      .gt('revision',since).order('revision').limit(300).returns<Record<string,unknown>[]>()
    if (error) throw new Error(`${table}：${error.message}`)
    if (!data?.length) break
    for (const rec of data) {
      since = Number(rec.revision)
      delete rec.revision
      const [local] = await q<{updated_at:number; local_path?:string}>(`SELECT * FROM ${table} WHERE id=?`,[rec.id])
      if (table==='items' && rec.deleted && !rec.name && (!local || Number(rec.updated_at)>=local.updated_at)) {
        await run('DELETE FROM item_events WHERE item_id=?',[rec.id])
      }
      if (!forceStructure && local && Number(rec.updated_at) <= local.updated_at) continue
      if (table === 'item_photos') {
        if (rec.deleted && !local) continue
        rec.local_path = local?.local_path ?? null
      }
      if (table==='items' && rec.deleted && !rec.name && !local) continue
      const cols = Object.keys(rec).filter(c => /^[a-z_]+$/.test(c))
      await run(`INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(()=>'?').join(',')})`,
        cols.map(c=>rec[c] ?? null))
      pulled++
    }
    await setCursor(table,since)
    if (data.length < 300) break
  }
  return pulled
}

// 独立同步日志，网络中断或尚未部署日志表时不阻塞物品和照片的原有同步。
async function syncEvents(sb:SupabaseClient,hid:string) {
  const [cursor]=await q<{last_pulled_at:number}>("SELECT last_pulled_at FROM sync_cursors WHERE table_name='item_events'")
  let since=cursor?.last_pulled_at??0, pulled=0, pushed=0
  for (;;) {
    const {data,error}=await sb.from('hk_item_events').select('*').eq('household_id',hid).gt('revision',since).order('revision').limit(300)
    if(error) throw new Error(error.message)
    if(!data?.length) break
    const batch=data.map(e=>({
      statement:'INSERT OR REPLACE INTO item_events(id,household_id,item_id,actor_id,updated_at,kind,body,synced) SELECT ?,?,?,?,?,?,?,1 WHERE EXISTS (SELECT 1 FROM items WHERE id=? AND household_id=?)',
      values:[e.id,hid,e.item_id,e.actor_id,e.updated_at,e.kind,e.body,e.item_id,hid],
    }))
    // 物品与日志拉取间可能刚有另一台设备写入。未找到物品时下次重读本页。
    const known=await q<{id:string}>('SELECT id FROM items WHERE household_id=? AND id IN ('+data.map(()=>'?').join(',')+')',[hid,...data.map(e=>e.item_id)])
    if(data.some(e=>!known.some(i=>i.id===e.item_id))) break
    await (await getDb()).executeSet(batch)
    since=Number(data[data.length-1].revision)
    await setCursor('item_events',since)
    pulled+=data.length
    if(data.length<300) break
  }
  const pending=await q<{id:string;item_id:string;updated_at:number;kind:number;body:string}>(
    'SELECT id,item_id,updated_at,kind,body FROM item_events WHERE synced=0 AND household_id=? ORDER BY rowid',[hid])
  for(let n=0;n<pending.length;n+=100) {
    const rows=pending.slice(n,n+100).map(e=>({...e,household_id:hid}))
    const {error}=await sb.from('hk_item_events').upsert(rows,{onConflict:'id',ignoreDuplicates:true})
    if(error) throw new Error(error.message)
    await (await getDb()).executeSet(rows.map(e=>({statement:'UPDATE item_events SET synced=1 WHERE id=?',values:[e.id]})))
    pushed+=rows.length
  }
  return {pulled,pushed}
}

async function setCursor(table: string, ts: number) {
  await run('INSERT OR REPLACE INTO sync_cursors (table_name, last_pulled_at) VALUES (?, ?)', [table, ts])
}

// 先同步删除标记，再清理文件。云端仅保留不含物品内容的删除记录，防止离线旧端复活数据。
async function purgeTrash(sb: SupabaseClient | null) {
  const cutoff = Date.now()-30*86400000
  const expired = await q<{id:string;updated_at:number}>('SELECT id,updated_at FROM items WHERE deleted=1 AND updated_at<?',[cutoff])
  for (const item of expired) {
    const photos = await q<ItemPhoto>('SELECT * FROM item_photos WHERE item_id=?',[item.id])
    for (const p of photos) {
      if (sb) {
        if (p.remote_path === `${p.household_id}/${p.item_id}/${p.id}.jpg`) {
          const result = await sb.storage.from('hk-photos').remove([p.remote_path])
          if (result.error) throw result.error
        }
        const {error} = await sb.from('hk_item_photos').update({deleted:1,remote_path:null,local_path:null,updated_at:Date.now()}).eq('id',p.id)
        if (error) throw error
      }
      if (p.local_path && /^items\/photo_[a-z0-9_]+\.jpg$/i.test(p.local_path)) {
        try { await Filesystem.deleteFile({path:p.local_path,directory:Directory.Data}) }
        catch (e) { if (!/not exist|not found/i.test(String(e))) throw e }
      }
    }
    if (sb) {
      const {error}=await sb.from('hk_items').update({name:'',note:null,brand:null,type:'',unit:'',qty:0,purchased_at:null,expires_at:null})
        .eq('id',item.id).eq('deleted',1).eq('updated_at',item.updated_at)
      if (error) throw error
    }
    await run('DELETE FROM item_events WHERE item_id=? AND EXISTS (SELECT 1 FROM items WHERE id=? AND deleted=1 AND updated_at=?)',[item.id,item.id,item.updated_at])
    await run('DELETE FROM item_photos WHERE item_id=?',[item.id])
    await run('DELETE FROM items WHERE id=? AND deleted=1 AND updated_at=?',[item.id,item.updated_at])
  }
}

async function uploadPendingPhotos(): Promise<number> {
  const sb = getSupabase()
  if (!sb || !Capacitor.isNativePlatform()) return 0
  const pending = await getPendingPhotoUploads()
  let uploaded = 0
  for (const p of pending) {
    try {
      if (!p.local_path) { await markPhotoFailed(p.id); continue }
      const file = await Filesystem.readFile({ path: p.local_path, directory: Directory.Data })
      const base64 = typeof file.data === 'string' ? file.data : ''
      if (!base64) { await markPhotoFailed(p.id); continue }
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const path = `${p.household_id}/${p.item_id}/${p.id}.jpg`
      const { error } = await sb.storage.from('hk-photos').upload(path, bytes, { contentType: 'image/jpeg', upsert: true })
      if (error) { await markPhotoFailed(p.id); continue }
      await markPhotoUploaded(p.id, path)
      uploaded++
    } catch {
      await markPhotoFailed(p.id)
    }
  }
  return uploaded
}

export type SyncState = 'idle' | 'running' | 'offline' | 'unconfigured' | 'error'

let binding = false
let inFlight: ReturnType<typeof performSync> | undefined
export function syncNow() {
  inFlight ??= performSync().finally(() => { inFlight = undefined })
  return inFlight
}

async function performSync(): Promise<{ state: SyncState; pushed: number; pulled: number; message?: string }> {
  const sb = getSupabase()
  if (binding) return {state:'running',pushed:0,pulled:0}
  if (!sb) {
    if (!await getSetting('bound_user_id')) await purgeTrash(null)
    return { state: 'unconfigured', pushed: 0, pulled: 0 }
  }
  if (!await isOnline()) return { state: 'offline', pushed: 0, pulled: 0 }
  try {
    const { data } = await sb.auth.getSession()
    const user = data.session?.user
    if (!user) {
      if (!await getSetting('bound_user_id')) await purgeTrash(null)
      return { state: 'idle', pushed: 0, pulled: 0, message: '登录后启用云同步' }
    }
    const bound = await getSetting('bound_user_id')
    const hid = await getSetting('active_household')
    if (bound !== user.id || !hid) throw new Error('请重新登录以绑定家庭')
    const access = await sb.from('hk_households').select('id,revision').eq('id',hid).single()
    if (access.error) throw new Error('无法验证家庭权限，请检查网络及云端升级脚本')

    let pulled = 0
    const initialPull = await getSetting('initial_cloud_pull') === '1'
    for (const t of SYNC_TABLES) {
      const forceStructure = initialPull && (t === 'households' || t === 'members' || t === 'properties' || t === 'rooms')
      pulled += await pullTable(sb, t, hid, forceStructure)
    }
    if (initialPull) await setSetting('initial_cloud_pull', '0')

    let pushed = await pushOutbox(sb, hid)
    await purgeTrash(sb)
    await uploadPendingPhotos()
    pushed += await pushOutbox(sb, hid)
    try {
      const events=await syncEvents(sb,hid)
      pushed+=events.pushed
      pulled+=events.pulled
    } catch(e) {
      return {state:'error',pushed,pulled,message:'修改日志待同步，将自动重试。'+(e instanceof Error?e.message:String(e))}
    }
    const waiting = await getPendingPhotoUploads()
    if (waiting.length) return {state:'error',pushed,pulled,message:'照片待上传，将自动重试'}
    return { state: 'idle', pushed, pulled, message: pulled ? `其他设备有更新，已接收 ${pulled} 条记录` : undefined }
  } catch (err) {
    return { state: 'error', pushed: 0, pulled: 0, message: err instanceof Error ? err.message : String(err) }
  }
}

async function isOnline(): Promise<boolean> {
  try {
    const { Network } = await import('@capacitor/network')
    const st = await Network.getStatus()
    return st.connected
  } catch {
    return navigator.onLine
  }
}

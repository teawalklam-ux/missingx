import { v4 as uuid } from 'uuid'
import { q } from './database'
import { DEFAULT_ITEM_TYPES, localDate, type Item } from '../types'

export interface Life { date: string; count: number; unit: '日'|'月'|'年' }
export type Change = [string, string, string]
export interface EventBody { action: string; changes: Change[]; life?: Life }
export interface HistoryRow { id:string; updated_at:number; actor:string; body:string }
export type Statement = {statement:string; values: unknown[]}

export function expiryDate(life?: Life) {
  if (!life) return ''
  const {date,count,unit}=life
  const d=new Date(date+'T00:00:00Z')
  if (!Number.isInteger(count)||count<1||count>9999||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==date) return ''
  if (unit==='日') d.setUTCDate(d.getUTCDate()+count)
  else {
    const day=d.getUTCDate()
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth()+count*(unit==='年'?12:1))
    const end=new Date(+d)
    end.setUTCMonth(end.getUTCMonth()+1,0)
    d.setUTCDate(Math.min(day,end.getUTCDate()))
  }
  return d.getUTCFullYear()>9999 ? '' : d.toISOString().slice(0,10)
}

export function parseBody(raw:string):EventBody | null {
  try {
    const obj=JSON.parse(raw)
    if (!obj || typeof obj.action!=='string' || !Array.isArray(obj.changes) ||
      !obj.changes.every((row:unknown)=>Array.isArray(row)&&row.length===3&&row.every(x=>typeof x==='string'))) return null
    if (obj.life && (!['日','月','年'].includes(obj.life.unit)||!expiryDate(obj.life))) return null
    return obj
  } catch { return null }
}

export async function readLife(item:Item) {
  const [row]=await q<{body:string}>('SELECT body FROM item_events WHERE item_id=? AND updated_at<=? AND kind=0 ORDER BY updated_at DESC,rowid DESC LIMIT 1',[item.id,item.updated_at])
  const life=row && parseBody(row.body)?.life
  return life && item.expires_at && expiryDate(life)===localDate(item.expires_at) ? life : undefined
}

export function history(id:string) {
  return q<HistoryRow>(`SELECT e.id,e.body,e.updated_at,
    COALESCE(NULLIF(m.display_name,''),CASE WHEN e.actor_id IS NULL THEN '本机用户'
      WHEN e.actor_id=(SELECT value FROM settings WHERE key='bound_user_id') THEN '我'
      ELSE '成员 ' || substr(e.actor_id,1,6) END) as actor
    FROM item_events e LEFT JOIN members m ON e.actor_id=m.user_id AND e.household_id=m.household_id
    WHERE e.item_id=? ORDER BY e.updated_at DESC,e.rowid DESC`,[id])
}

export async function migrationHistory(householdId:string,limit:number,offset:number) {
  return q<HistoryRow & {name:string}>(`SELECT e.id,e.body,e.updated_at,i.name,
    COALESCE(NULLIF(m.display_name,''),CASE WHEN e.actor_id IS NULL THEN '本机用户'
      WHEN e.actor_id=(SELECT value FROM settings WHERE key='bound_user_id') THEN '我'
      ELSE '成员 ' || substr(e.actor_id,1,6) END) AS actor
    FROM item_events e JOIN items i ON e.item_id=i.id AND e.household_id=i.household_id
    LEFT JOIN members m ON e.actor_id=m.user_id AND e.household_id=m.household_id
    WHERE e.household_id=? AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(e.body) THEN e.body ELSE '{}' END, '$.changes') c
      WHERE json_extract(CASE WHEN c.type='array' THEN c.value ELSE '[]' END,'$[0]')='存放位置')
    ORDER BY e.updated_at DESC,e.id DESC LIMIT ? OFFSET ?`,[householdId,limit,offset])
}

export function eventStatement(item:Item, body:EventBody, photo=false):Statement {
  return {statement:`INSERT INTO item_events (id,household_id,item_id,actor_id,updated_at,kind,body)
    VALUES (?,?,?,(SELECT value FROM settings WHERE key='bound_user_id'),?,?,?)`,
    values:[uuid(),item.household_id,item.id,photo?Date.now():item.updated_at,photo?1:0,JSON.stringify(body)]}
}

const date=(n?:number)=>n?localDate(n):''
const period=(l?:Life)=>l?l.count+' '+l.unit:''
const label=(t:string)=>DEFAULT_ITEM_TYPES.find(i=>i.value===t)?.label??t
async function place(i:Item){
  const [r]=await q<{location:string}>("SELECT p.name || ' · ' || r.name AS location FROM properties p,rooms r WHERE p.id=? AND r.id=?",[i.property_id,i.room_id])
  return r?.location??'原位置'
}
export async function describe(next:Item,original?:Item,life?:Life,oldLife?:Life):Promise<EventBody> {
  const changes:Change[]=[]
  const add=(key:string,a='',b='')=>{ if(a!==b) changes.push([key,a,b]) }
  const quantity=(i:Item)=>i.qty+' '+i.unit
  if (!original) {
    add('初始数量','',quantity(next))
    return {action:'添加物品',changes,life}
  }
  add('名称',original.name,next.name)
  add('类型',label(original.type),label(next.type))
  add('数量',quantity(original),quantity(next))
  if(original.room_id!==next.room_id||original.property_id!==next.property_id)
    changes.push(['存放位置',await place(original),await place(next)])
  add('生产日期',oldLife?.date,life?.date)
  add('保质期',period(oldLife),period(life))
  add('到期日',date(original.expires_at),date(next.expires_at))
  add('购买日期',date(original.purchased_at),date(next.purchased_at))
  add('品牌',original.brand??'',next.brand??'')
  add('备注',original.note??'',next.note??'')
  if(original.deleted!==next.deleted) changes.push(['状态',original.deleted?'回收站':'在库',next.deleted?'回收站':'在库'])
  return {changes,life,action:changes.some(c=>c[0]==='存放位置')?'迁移物品':'修改了 '+changes.length+' 项'}
}

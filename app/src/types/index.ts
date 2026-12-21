// 领域模型 —— 与 Supabase 云端表结构 1:1 对应
// 所有实体都带 household_id / updated_at / deleted 三个同步必备字段

export type ID = string // uuid v4

export interface Household {
  id: ID
  name: string
  owner_id?: string // Supabase auth.users.id；离线未登录时为空
  created_at: number
  updated_at: number
  deleted: 0 | 1
}

export interface Member {
  id: ID
  household_id: ID
  user_id: string // supabase auth.users.id
  role: 'owner' | 'editor' | 'viewer'
  display_name: string
  invited_email?: string
  joined_at: number
  updated_at: number
  deleted: 0 | 1
}

export interface Property {
  id: ID
  household_id: ID
  name: string // 家 / 出租屋 / ...
  sort: number
  created_at: number
  updated_at: number
  deleted: 0 | 1
}

export interface Room {
  id: ID
  household_id: ID
  property_id: ID
  name: string // 客厅 / 餐厅 / ...
  sort: number
  created_at: number
  updated_at: number
  deleted: 0 | 1
}

export type ItemType = 'food' | 'medicine' | 'clothes' | 'decor' | 'valuable' | 'daily' | 'other'

export interface Item {
  id: ID
  household_id: ID
  property_id: ID
  room_id: ID
  name: string
  type: ItemType | string // 允许自定义类型
  qty: number
  unit: string // 个 / 件 / 盒 / 瓶 / 包
  purchased_at?: number // epoch ms
  expires_at?: number // epoch ms
  note?: string
  brand?: string
  created_at: number
  updated_at: number
  deleted: 0 | 1
}

export interface ItemPhoto {
  id: ID
  household_id: ID
  item_id: ID
  // 本地路径（Capacitor Filesystem）和云端路径（Supabase Storage）
  local_path?: string
  remote_path?: string
  // 0=仅本地，1=已上传，2=上传失败待重试
  sync_state: 0 | 1 | 2
  sort: number
  created_at: number
  updated_at: number
  deleted: 0 | 1
}

// outbox 队列条目（仅本地，不上云）
export interface OutboxEntry {
  op_id: ID // 幂等键，uuid v4
  table_name: 'items' | 'rooms' | 'properties' | 'households' | 'members' | 'item_photos'
  op: 'upsert' | 'delete'
  payload: string // JSON.stringify(record)
  retries: number
  last_error?: string
  created_at: number
}

// 同步游标（仅本地）
export interface SyncCursor {
  table_name: string
  last_pulled_at: number
}

// ===== UI 辅助 =====

export interface ItemWithLocation extends Item {
  property_name: string
  room_name: string
  thumb_path?: string // 列表缩略图本地路径
}

export type ExpiryStatus = 'ok' | 'soon' | 'expired' | 'none'

export const medicineWarning = () => localStorage.getItem('medicineWarning') === '1'
export function localDate(ms = Date.now()) {
  const d = new Date(ms)
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}

export function getExpiryStatus(item: Pick<Item, 'type' | 'expires_at'>, now = Date.now()): ExpiryStatus {
  if (!item.expires_at) return 'none'
  if (item.expires_at < now) return 'expired'
  const THIRTY_DAYS = 30 * 24 * 3600 * 1000
  const SEVEN_DAYS = 7 * 24 * 3600 * 1000
  if (item.type === 'food' && item.expires_at - now <= THIRTY_DAYS) return 'soon'
  if (item.type === 'medicine' && medicineWarning() && item.expires_at - now <= SEVEN_DAYS) return 'soon'
  return 'ok'
}

export const DEFAULT_ITEM_TYPES: { value: ItemType; label: string }[] = [
  { value: 'food', label: '食物' },
  { value: 'medicine', label: '药品' },
  { value: 'clothes', label: '衣服' },
  { value: 'decor', label: '装饰物' },
  { value: 'valuable', label: '贵重物品' },
  { value: 'daily', label: '日用品' },
  { value: 'other', label: '其他' },
]

export const DEFAULT_ROOM_NAMES = ['客厅', '餐厅', '主卧', '次卧', '书房']
export const DEFAULT_PROPERTY_NAMES = ['家', '出租屋']
export const DEFAULT_UNITS = ['个', '件', '盒', '瓶', '包', '套', '台']

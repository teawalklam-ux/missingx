// 全局状态：zustand 风格的轻量 store（手写，避免额外依赖）
import { createContext, useContext } from 'react'
import type { Household, Property, Room } from '../types'
import type { SyncState } from '../db/sync'

export interface AppState {
  initError: string
  ready: boolean
  household: Household | null
  properties: Property[]
  rooms: Room[]
  activePropertyId: string | null
  syncState: SyncState
  syncMessage?: string
  outboxCount: number
  stats: { total: number; expired: number; soon: number }
  // 操作
  reload: () => Promise<void>
  setActiveProperty: (id: string | null) => Promise<void>
  triggerSync: () => Promise<void>
}

export const AppContext = createContext<AppState | null>(null)

export function useApp(): AppState {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('AppContext missing')
  return ctx
}

// 列表刷新用的事件总线
type Listener = () => void
const listeners = new Set<Listener>()
export function onItemsChanged(fn: Listener) { listeners.add(fn); return () => { listeners.delete(fn) } }
export function emitItemsChanged() { listeners.forEach(f => f()) }

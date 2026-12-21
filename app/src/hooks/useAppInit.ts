import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppState } from '../state/store'
import { ensureDefaultHousehold, listProperties, listRooms, countStats, getOutboxCount, getSetting, setSetting } from '../db/repositories'
import { syncNow, type SyncState } from '../db/sync'
import { ensureDailyReminder } from '../db/reminders'
import type { Household, Property, Room } from '../types'

export function useAppInit(): AppState {
  const [ready, setReady] = useState(false)
  const [household, setHousehold] = useState<Household | null>(null)
  const [properties, setProperties] = useState<Property[]>([])
  const [rooms, setRooms] = useState<Room[]>([])
  const [activePropertyId, setActivePropertyId] = useState<string | null>(null)
  const [syncState, setSyncState] = useState<SyncState>('idle')
  const [syncMessage, setSyncMessage] = useState<string>()
  const [outboxCount, setOutboxCount] = useState(0)
  const [stats, setStats] = useState({ total: 0, expired: 0, soon: 0 })
  const [initError,setInitError] = useState('')
  const initedRef = useRef(false)

  const reload = useCallback(async () => {
    const h = await ensureDefaultHousehold()
    setHousehold(h)
    const ps = await listProperties(h.id)
    setProperties(ps)
    const rs = await listRooms(h.id)
    setRooms(rs)
    const savedPid = await getSetting('active_property')
    if (savedPid && ps.find(p => p.id === savedPid)) setActivePropertyId(savedPid)
    else setActivePropertyId(null)
    setStats(await countStats(h.id))
    setOutboxCount(await getOutboxCount())
    void ensureDailyReminder(h.id)
  }, [])

  const triggerSync = useCallback(async () => {
    setSyncState('running')
    const r = await syncNow()
    setSyncState(r.state)
    setSyncMessage(r.message)
    if (r.pulled || r.pushed || r.state === 'error') await reload()
  }, [reload])

  useEffect(() => {
    if (initedRef.current) return
    initedRef.current = true
    void (async () => {
      await reload()
      setReady(true)
      void triggerSync()
    })().catch(e=>setInitError(String(e)))
  }, [reload])

  useEffect(() => {
    if (!ready) return
    const tick = () => { if (!document.hidden) void triggerSync() }
    const resume = () => { if (!document.hidden) { void reload(); tick() } }
    const timer = setInterval(tick,30000)
    window.addEventListener('online',tick)
    document.addEventListener('visibilitychange',resume)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online',tick)
      document.removeEventListener('visibilitychange',resume)
    }
  },[ready,triggerSync,reload])

  const setActiveProperty = useCallback(async (id: string | null) => {
    setActivePropertyId(id)
    if (id) await setSetting('active_property', id)
  }, [])

  return {
    initError, ready, household, properties, rooms, activePropertyId,
    syncState, syncMessage, outboxCount, stats,
    reload, setActiveProperty, triggerSync,
  }
}

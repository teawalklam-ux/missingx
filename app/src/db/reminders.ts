import { Capacitor } from '@capacitor/core'
import { q } from './database'
import { getExpiryStatus, localDate, type Item } from '../types'

let lastPlan = ''
let pending = Promise.resolve()
export function ensureDailyReminder(householdId: string) {
  if (!Capacitor.isNativePlatform()) return
  pending = pending.then(async () => {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const items = await q<Item>('SELECT type,expires_at FROM items WHERE household_id=? AND deleted=0 AND expires_at IS NOT NULL',[householdId])
    const plan = []
    const next = new Date()
    next.setHours(9,0,0,0)
    if (+next <= Date.now()) next.setDate(next.getDate()+1)
    // 为每一天单独计算数量，避免重复播报录入当天的旧数字。
    for (let day=0;day<60;day++) {
      const at = new Date(next)
      at.setDate(at.getDate()+day)
      let expired=0, soon=0
      for (const item of items) {
        const status = getExpiryStatus(item,+at)
        if (status === 'expired') expired++
        if (status === 'soon') soon++
      }
      if (expired || soon) plan.push({
        id:1001+day, title:'妈我东西呢 · 到期提醒',
        body:[expired && `${expired} 件已过期`,soon && `${soon} 件快过期`].filter(Boolean).join('，'),
        schedule:{at}, extra:{screen:'due'},
      })
    }
    const signature = localDate()+JSON.stringify(plan)
    if (signature===lastPlan) return
    if (plan.length && (await LocalNotifications.requestPermissions()).display!=='granted') return
    const old = (await LocalNotifications.getPending()).notifications.filter(n=>n.id>=1001 && n.id<=1060)
    if (old.length) await LocalNotifications.cancel({notifications:old.map(({id})=>({id}))})
    if (plan.length) await LocalNotifications.schedule({notifications:plan})
    lastPlan=signature
  }).catch(e=>console.warn('到期提醒未排程',e))
  return pending
}

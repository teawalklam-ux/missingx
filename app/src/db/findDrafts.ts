import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { v4 as uuid } from 'uuid'
import { q, run } from './database'
import { resolveFindDraft } from './repositories'

export interface FindDraft {
  id:string; seq:number; household_id:string; name:string; note:string
  created_at:number; remind_at:number; status:'reminding'|'missing'
}
const notificationId = (draft:FindDraft) => 100000 + draft.seq
const notifyUpdate = () => window.dispatchEvent(new Event('housekeep:find-updated'))
export function listFindDrafts(hid:string) {
  return q<FindDraft>('SELECT * FROM find_drafts WHERE household_id=? ORDER BY status,remind_at,seq',[hid])
}
async function schedule(draft:FindDraft) {
  const id = notificationId(draft)
  const channelId='missingx-find-reminders'
  if (Capacitor.getPlatform()==='android') await LocalNotifications.createChannel({id:channelId,name:'暂记物品提醒',importance:4,visibility:0})
  await LocalNotifications.schedule({notifications:[{
    id,channelId,title:'该找暂记的物品了',body:draft.name,
    schedule:{at:new Date(draft.remind_at),allowWhileIdle:true},
    extra:{screen:'find-draft',draftId:draft.id},
  }]})
}

export const reminderLimits = { days:30, hours:24, minutes:60 }
export type ReminderDelay = typeof reminderLimits
export function delayMinutes({days,hours,minutes}:ReminderDelay) {
  return (days * 24 + hours) * 60 + minutes
}

export async function createFindDraft(hid:string,name:string,note:string,minutes:number) {
  name=name.trim()
  if(!name||name.length>120||note.length>600) throw new Error('名称限 120 字，备注限 600 字。')
  if(!Number.isInteger(minutes)||minutes<1||minutes>delayMinutes(reminderLimits)) throw new Error('请选择有效的提醒时长，至少 1 分钟。')
  const id=uuid(), now=Date.now()
  await run('INSERT INTO find_drafts(id,household_id,name,note,created_at,remind_at,status) VALUES (?,?,?,?,?,?,?)',
    [id,hid,name,note,now,now+minutes*60_000,'reminding'])
  notifyUpdate()
  try {
    if(!Capacitor.isNativePlatform()) return '已暂记。浏览器预览不会发系统提醒。'
    const permission=await LocalNotifications.requestPermissions()
    if(permission.display!=='granted') return '已暂记，但通知权限未开启。请到待办区查看。'
    const [draft]=await q<FindDraft>('SELECT * FROM find_drafts WHERE id=?',[id])
    if(!draft||draft.status!=='reminding') return '物品暂记已更新。'
    await schedule(draft)
    const exact=Capacitor.getPlatform()!=='android'||(await LocalNotifications.checkExactNotificationSetting()).exact_alarm==='granted'
    return exact?'已暂记，到时会提醒你找。':'已暂记。未授予精确闹钟权限，系统可能延后提醒。'
  } catch { return '已暂记，但未能确认系统提醒，请到待办区查看。' }
}
async function clearReminder(draft:FindDraft) {
  if(!Capacitor.isNativePlatform()) return
  try {
    const id=notificationId(draft)
    await LocalNotifications.cancel({notifications:[{id}]})
    const {notifications}=await LocalNotifications.getDeliveredNotifications()
    await LocalNotifications.removeDeliveredNotifications({notifications:notifications.filter(n=>n.id===id)})
  } catch(e) { console.warn('暂记状态已保存，未能确认取消旧提醒',e) }
}
export async function markFindMissing(draft:FindDraft) {
  await run("UPDATE find_drafts SET status='missing' WHERE id=? AND household_id=?",[draft.id,draft.household_id])
  await clearReminder(draft)
  notifyUpdate()
}
export async function finishFindDraft(draft:FindDraft,roomId:string) {
  await resolveFindDraft(draft.id,draft.household_id,roomId)
  await clearReminder(draft)
  notifyUpdate()
}
let check=Promise.resolve()
export function reconcileFindReminders(hid:string) {
  if(!Capacitor.isNativePlatform()) return
  check=check.then(async()=>{
    if((await LocalNotifications.checkPermissions()).display!=='granted') return
    const pending=new Set((await LocalNotifications.getPending()).notifications.map(n=>n.id))
    for(const draft of await listFindDrafts(hid)){
      if(draft.status==='reminding'&&draft.remind_at>Date.now()&&!pending.has(notificationId(draft))) await schedule(draft)
    }
  }).catch(e=>console.warn('暂记提醒等待重试',e))
}

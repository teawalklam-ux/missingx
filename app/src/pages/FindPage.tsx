import { useEffect, useRef, useState } from 'react'
import { Bell, Download, ImageDown, Share2 } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useApp, emitItemsChanged } from '../state/store'
import { listFindDrafts, markFindMissing, finishFindDraft, reconcileFindReminders, type FindDraft } from '../db/findDrafts'
import { MISSING_TITLE, renderMissingPng, saveMissingPng, shareMissingPng, type MissingPng } from '../db/missingPng'
import { LocationField, Panel } from '../components/Controls'

export default function FindPage({draftId,message:initial}:{draftId?:string;message?:string}) {
  const app=useApp(), hid=app.household?.id
  const [rows,setRows]=useState<FindDraft[]>([])
  const [active,setActive]=useState(draftId)
  const [room,setRoom]=useState('')
  const [choosing,setChoosing]=useState(false)
  const [png,setPng]=useState<MissingPng>()
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState(initial??'')
  const [clock,setClock]=useState(Date.now())
  const [needsExact,setNeedsExact]=useState(false)
  const [needsPermission,setNeedsPermission]=useState(false)
  const lock=useRef(false)
  const selected=rows.find(r=>r.id===active)
  const visible=rows.filter(r=>r.status==='missing')
  useEffect(()=>{
    let alive=true
    const load=()=>{
      if(hid) void listFindDrafts(hid).then(data=>{if(alive)setRows(data)}).catch(()=>{if(alive)setMessage('读取暂记失败，请重试。')})
    }
    const updatePermission=()=>{
      if(!Capacitor.isNativePlatform())return
      void LocalNotifications.checkPermissions().then(s=>{if(alive)setNeedsPermission(s.display!=='granted')}).catch(()=>{})
      if(Capacitor.getPlatform()==='android')void LocalNotifications.checkExactNotificationSetting().then(s=>{if(alive)setNeedsExact(s.exact_alarm!=='granted')}).catch(()=>{})
    }
    const refresh=()=>{if(!document.hidden){load();updatePermission()}}
    load();updatePermission()
    window.addEventListener('housekeep:find-updated',load)
    document.addEventListener('visibilitychange',refresh)
    const timer=window.setInterval(()=>setClock(Date.now()),15000)
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener('housekeep:find-updated',load);document.removeEventListener('visibilitychange',refresh)}
  },[hid])
  function close(){if(!busy){setActive(undefined);setRoom('');setChoosing(false)}}
  async function process(work:()=>Promise<void>) {
    if(lock.current)return
    lock.current=true;setBusy(true);setMessage('')
    try {await work()} catch(e){setMessage(e instanceof Error?e.message:'操作未完成，请重试。')}
    finally{lock.current=false;setBusy(false)}
  }
  async function decision(found:boolean){
    if(!selected)return
    if(found&&!room){setMessage('请选择实际存放位置。');return}
    await process(async()=>{
      if(found){
        await finishFindDraft(selected,room)
        await app.reload();emitItemsChanged()
        setMessage('已补上位置并保存到物品清单。')
      }else{
        await markFindMissing(selected)
        setMessage('已移到待办区，找到后可补上位置。')
      }
      setActive(undefined);setRoom('');setChoosing(false)
    })
  }
  return <div className="max-w-2xl mx-auto pb-8">
    <header className="pagehead"><h1>待办区</h1></header>
    <div className="px-4 space-y-4">
      {message&&<p className="notice text-sm" role="status">{message}</p>}
      {(needsPermission||needsExact)&&<div className="surface-1 rounded-card p-3 space-y-2">
        {needsPermission&&<button className="btn soft w-full" onClick={()=>void process(async()=>{
          const p=await LocalNotifications.requestPermissions();setNeedsPermission(p.display!=='granted')
          if(p.display==='granted'&&hid)reconcileFindReminders(hid)
          else setMessage('通知仍未开启。请在系统设置里允许此 App 的通知。')
        })}>开启暂记通知</button>}
        {needsExact&&<button className="btn soft w-full" onClick={()=>void process(async()=>{
          await LocalNotifications.changeExactNotificationSetting()
        })}>设置准时提醒</button>}
        <p className="muted text-xs">未开启通知时只保留列表；未允许精确闹钟时，系统可能延后通知。</p>
      </div>}
      <section className="surface-1 rounded-card p-4">
        <h2 className="mb-2 font-semibold">等待查找</h2>
        {rows.filter(r=>r.status==='reminding').length===0&&<p className="muted text-sm">没有暂记物品。可从「添加物品 → 暂记」开始。</p>}
        {rows.filter(r=>r.status==='reminding').map(r=><button className="row text-left w-full" key={r.id} onClick={()=>setActive(r.id)}>
          <span className="flex items-center gap-2 break-all"><Bell size={16} className="shrink-0"/>{r.name}</span>
          <span className="muted text-xs block mt-1">{r.remind_at<=clock?'已到提醒时间':'计划 '+new Date(r.remind_at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span>
        </button>)}
      </section>
      <section className="surface-1 rounded-card p-4">
        <h2 className="font-semibold mb-2">找不到的物品</h2>
        {visible.length===0&&<p className="muted text-sm">目前没有标记为找不到的物品。</p>}
        {visible.map(r=><button className="row text-left w-full" key={r.id} onClick={()=>setActive(r.id)}>
          <strong className="block break-all">{r.name}</strong>
          {r.note&&<span className="muted text-xs whitespace-pre-wrap break-all">{r.note}</span>}
        </button>)}
        <button className="btn soft w-full mt-3" disabled={busy} onClick={()=>void process(async()=>{
          const current=(hid?await listFindDrafts(hid):[]).filter(r=>r.status==='missing')
          setPng(await renderMissingPng(current))
        })}><ImageDown size={17}/>生成找不到的物品清单</button>
      </section>
    </div>
    {selected&&<Panel title="处理暂记物品" close={close}>
      <h3 className="font-semibold break-all">{selected.name}</h3>
      {selected.note&&<p className="muted whitespace-pre-wrap break-all text-sm mt-1">{selected.note}</p>}
      {message&&<p className="notice text-sm" role="status">{message}</p>}
      {choosing?<div className="space-y-3 mt-4"><LocationField room={room} onPick={(_,r)=>setRoom(r)}/><button className="btn w-full" disabled={busy} onClick={()=>void decision(true)}>保存到物品清单</button></div>
      :<div className="duo mt-4">
        <button className="btn" disabled={busy} onClick={()=>{setChoosing(true);setRoom('');setMessage('')}}>找到了</button>
        {selected.status==='reminding'&&<button className="btn soft" disabled={busy} onClick={()=>void decision(false)}>找不到</button>}
      </div>}
    </Panel>}
    {png&&<Panel title={MISSING_TITLE} close={()=>{if(!busy)setPng(undefined)}}>
      <div className="max-h-[50vh] overflow-auto surface-2 rounded-ctrl">
        <img src={png.url} alt="找不到的物品清单 PNG 预览" className="w-full"/>
      </div>
      {message&&<p className="notice text-sm" role="status">{message}</p>}
      <div className="png-actions mt-3">
        {(Capacitor.getPlatform()==='android' || Capacitor.getPlatform()==='ios') && (
          <button className="btn" disabled={busy} onClick={()=>void process(async()=>{
            if(await saveMissingPng(png,'gallery')) setMessage(Capacitor.getPlatform()==='ios'?'已保存到相册。':'已保存到相册「MissingX」。')
          })}>
            <ImageDown size={18} aria-hidden="true"/>保存到相册
          </button>
        )}
        <button className="btn soft" disabled={busy} onClick={()=>void process(async()=>{
          if(await saveMissingPng(png)) setMessage('PNG 已保存。')
        })}>
          <Download size={17} aria-hidden="true"/>保存 PNG
        </button>
        <button className="btn soft png-share" aria-label="分享 PNG" disabled={busy} onClick={()=>void process(()=>shareMissingPng(png))}>
          <Share2 size={18} aria-hidden="true"/><span>分享 PNG</span>
        </button>
      </div>
    </Panel>}
  </div>
}

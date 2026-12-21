import {useEffect, useState} from 'react'
import {Bell, ChevronRight, CircleAlert, ClipboardList, Clock3, DoorOpen, Plus, Search, SearchCheck, X} from 'lucide-react'
import {useApp} from '../state/store'
import {getExpiryStatus,type ItemWithLocation} from '../types'
import {listItems} from '../db/repositories'
import {listFindDrafts,type FindDraft} from '../db/findDrafts'
import QuickAddSheet from '../components/QuickAddSheet'
import ItemDetailSheet from '../components/ItemDetailSheet'
import {Brand, ItemLine} from '../components/Inventory'
import {Panel} from '../components/Controls'

const draftGroups = [
  {status:'reminding',label:'待找',icon:SearchCheck},
  {status:'missing',label:'待办',icon:ClipboardList},
] as const

export default function HomePage(){
  const app=useApp()
  const [recent,setRecent]=useState<ItemWithLocation[]>([])
  const [due,setDue]=useState<ItemWithLocation[]>([])
  const [add,setAdd]=useState(false)
  const [detail,setDetail]=useState('')
  const [search,setSearch]=useState('')
  const [ring,setRing]=useState(false)
  const [notice,setNotice]=useState<'all'|FindDraft['status']>()
  const [drafts,setDrafts]=useState<FindDraft[]>([])
  const groups=draftGroups.map(group=>({
    ...group,rows:drafts.filter(draft=>draft.status===group.status)
  }))
  const {total,soon,expired}=app.stats
  const reminderCount=soon+expired+drafts.length
  const go=(detail:object)=>window.dispatchEvent(new CustomEvent('housekeep:go-items',{detail}))
  const openDraft=(draftId:string)=>window.dispatchEvent(new CustomEvent('housekeep:go-find',{detail:{draftId}}))
  useEffect(()=>{
    let active=true
    const householdId=app.household!.id
    const refresh=()=>listFindDrafts(householdId).then(rows=>{
      if(active)setDrafts(rows)
    })
    void refresh()
    window.addEventListener('housekeep:find-updated',refresh)
    return ()=>{
      active=false
      window.removeEventListener('housekeep:find-updated',refresh)
    }
  },[app.household])
  useEffect(()=>{
    let active=true
    const householdId=app.household!.id
    void listItems({householdId,sort:'created',search:search.trim(),limit:search.trim()?undefined:12}).then(rows=>{if(active)setRecent(rows)})
    if(notice==='all')void listItems({householdId,sort:'expires',expiry:'due'}).then(rows=>{if(active)setDue(rows)})
    return ()=>{active=false}
  },[app.household,notice,search])
  useEffect(()=>{
    if(!ring)return
    const timer=setTimeout(()=>{setRing(false);setNotice('all')},matchMedia('(prefers-reduced-motion:reduce)').matches?0:570)
    return ()=>clearTimeout(timer)
  },[ring])
  return <>
    <div className="home">
      <div className="apart"><Brand/><button className={'bell round '+(ring?'ringing':'')} aria-label="物品提醒" onClick={()=>setRing(true)}>
        <Bell size={23}/>{reminderCount>0&&<em>{reminderCount>99?'99+':reminderCount}</em>}</button></div>
      <div className="search"><Search size={20}/><input placeholder="搜物品、品牌或房间" value={search} onChange={e=>setSearch(e.target.value)}/>
        {search&&<button aria-label="清空" onClick={()=>setSearch('')}><X size={18}/></button>}</div>
      {!search&&<section className="hero tile"><span className="pic p0"/>
        <button className="text-left" onClick={()=>go({})}><div className="muted">物品总数</div>
          <div className="big">{total}<span>件</span></div><div className="meta">{app.properties.length} 处房产　·　{app.rooms.length} 个房间</div></button>
        <div className="stats">
          <button className="stat" onClick={()=>go({expiry:'soon'})}><Clock3 size={18}/>快过期<b>{soon}</b></button>
          <button className="stat expired" onClick={()=>go({expiry:'expired'})}><CircleAlert size={18}/>已过期<b>{expired}</b></button>
          {drafts.length>0&&groups.map(({status,label,rows,icon:Icon})=>
            <button key={status} className={'stat '+status} onClick={()=>setNotice(status)}>
              <Icon size={18}/>{label}<b>{rows.length}</b>
            </button>
          )}
        </div>
      </section>}
      <div className="apart section"><h2>{search?'搜索结果':'最近添加'}</h2><button className="link" onClick={()=>go({sort:'created'})}>全部物品<ChevronRight size={16}/></button></div>
      <div className="items tile">
        {recent.map(it=><ItemLine key={it.id} item={it} onClick={()=>setDetail(it.id)}/>)}
        {!recent.length&&(search?<p className="text-center muted py-8">没有匹配的物品</p>:<button className="w-full py-9 muted" onClick={()=>setAdd(true)}>点这里添加第一件物品</button>)}
      </div>
      {!search&&<><div className="apart section"><h2>按房间查找</h2></div>
        <div className="room-strip">{app.properties.flatMap(p=>app.rooms.filter(r=>r.property_id===p.id).map(r=>
          <button key={r.id} onClick={()=>go({roomId:r.id})}><small className="block truncate">{p.name}</small><span className="lineup mt-1"><DoorOpen size={16}/><span className="truncate">{r.name}</span></span></button>))}</div></>}
    </div>
    <div className="floating"><button className="btn" onClick={()=>setAdd(true)}><Plus size={22}/>添加物品</button></div>
    {add&&<QuickAddSheet onClose={()=>setAdd(false)} onSaved={app.reload}/>}
    {detail&&<ItemDetailSheet key={detail} itemId={detail} onClose={()=>setDetail('')} onChanged={app.reload}/>}
    {notice&&<Panel title={notice==='all'?'物品提醒':notice==='reminding'?'待找物品':'待办物品'} close={()=>setNotice(undefined)}>
      <div className="notice">{notice==='all'&&(['expired','soon'] as const).map(key=>{
        const rows=due.filter(it=>getExpiryStatus(it)===key)
        return rows.length?<div key={key} className="mb-3">
          <button className="lineup muted" onClick={()=>go({expiry:key})}>{key==='expired'?'已过期':'快过期'} · {rows.length} 件<ChevronRight size={15}/></button>
          {rows.map(it=><ItemLine item={it} key={it.id} onClick={()=>{setNotice(undefined);setDetail(it.id)}}/>)}</div>:null
      })}
        {groups.map(({status,label,rows,icon:Icon})=>{
          if(notice!=='all'&&notice!==status)return null
          if(!rows.length)return notice==='all'?null:<p key={status} className="muted text-center py-8">暂无{label}物品</p>
          return <div key={status} className="mb-3">
            {notice==='all'&&<button className="lineup muted" onClick={()=>setNotice(status)}>{label} · {rows.length} 件<ChevronRight size={15}/></button>}
            {rows.map(draft=>
              <button className="item" key={draft.id} onClick={()=>openDraft(draft.id)}>
                <span className={'round '+status}><Icon size={20}/></span>
                <div className="growx">
                  <h3 className="truncate">{draft.name}</h3>
                  {status==='reminding'&&<div className="meta">{draft.remind_at<=Date.now()?'已到提醒时间':new Date(draft.remind_at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+' 提醒'}</div>}
                  {draft.note&&<div className="meta">{draft.note}</div>}
                </div>
                <ChevronRight size={16} className="muted"/>
              </button>
            )}
          </div>
        })}
        {notice==='all'&&!due.length&&!drafts.length&&<p className="muted text-center py-8">暂无物品提醒</p>}
      </div>
    </Panel>}
  </>
}

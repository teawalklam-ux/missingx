import { useEffect, useState } from 'react'
import { ArrowRight, Box, ChevronLeft, ChevronRight, History } from 'lucide-react'
import { getExpiryStatus, localDate, type Item, type ItemWithLocation } from '../types'
import { listPhotos } from '../db/repositories'
import { resolvePhotoSrc } from '../db/photos'
import { history, parseBody, type HistoryRow } from '../db/history'
import { useApp } from '../state/store'

export function Brand(){
  return <div className="brand lineup"><span className="logo"><Box size={25}/></span><h1>妈我东西呢</h1></div>
}
export function Thumb({item}:{item:Item}){
  const [src,setSrc]=useState('')
  const app=useApp()
  useEffect(()=>{
    let active=true
    void listPhotos(item.id).then(async photos=>{
      const p=photos[0]
      const url=p?await resolvePhotoSrc(p.local_path,p.remote_path):''
      if(active)setSrc(url)
    }).catch(()=>{if(active)setSrc('')})
    return ()=>{active=false}
  },[item.id,item.updated_at,app.household])
  const i=item.type==='medicine'?2:item.type==='food'?1:item.type==='valuable'?3:0
  return <div className={'thumb m'+i}>{src?<img alt="" src={src} onError={()=>setSrc('')}/>:<span className={'pic p'+i}/>}</div>
}
export function ExpiryPill({item}:{item:Item}){
  const status=getExpiryStatus(item)
  if(status==='expired')return <span className="tag rose">已过期</span>
  if(status!=='soon'||!item.expires_at)return null
  const days=Math.round((Date.parse(localDate(item.expires_at))-Date.parse(localDate()))/86400000)
  return <span className="tag">{days?'还剩 '+days+' 天':'今天到期'}</span>
}
export function ItemLine({item,onClick,current=false}:{item:ItemWithLocation;onClick:()=>void;current?:boolean}){
  return <button className={'item '+(current?'current':'')} onClick={onClick}>
    <Thumb item={item}/><div className="growx"><h3 className="truncate">{item.name}</h3>
      <div className="meta">{item.property_name} · {item.room_name}　·　{item.qty} {item.unit}</div></div>
    <ExpiryPill item={item}/><ChevronRight size={16} className="muted"/>
  </button>
}

export function HistoryList({item,close,inline=false}:{item:Item;close:()=>void;inline?:boolean}){
  const app=useApp()
  const [events,setEvents]=useState<HistoryRow[]>()
  useEffect(()=>{let active=true;void history(item.id).then(rows=>{if(active)setEvents(rows)})
    return ()=>{active=false}
  },[item.id,app.household])
  const property=app.properties.find(x=>x.id===item.property_id)
  const room=app.rooms.find(x=>x.id===item.room_id)
  const groups=new Map<string,HistoryRow[]>()
  for(const e of events??[]){
    const d=new Date(e.updated_at)
    const month=d.getFullYear()+' 年 '+(d.getMonth()+1)+' 月'
    if(!groups.has(month))groups.set(month,[])
    groups.get(month)!.push(e)
  }
  return <div className={'logpage '+(inline?'':'overlay')}>
    <div className="logtop"><button className="round" aria-label="返回详情" onClick={close}><ChevronLeft/></button><h2>修改日志</h2><History size={19} className="muted mx-auto"/></div>
    <div className="summary tile"><Thumb item={item}/><div className="growx"><h3>{item.name}</h3>
      <p className="muted">{property?.name} · {room?.name}　·　{item.qty} {item.unit}</p></div><ExpiryPill item={item}/></div>
    {events?.length===0&&<p className="muted text-center py-12">升级后还没有修改记录</p>}
    {Array.from(groups).map(([month,rows])=><section key={month}>
      <div className="apart loghead muted"><b>{month}</b><span>{rows.length} 条记录</span></div>
      {rows.map(row=>{
        const body=parseBody(row.body)
        const d=new Date(row.updated_at)
        const actor=row.actor||'本机用户'
        return <div key={row.id} className="record tile">
          <header><div className={'avatar shrink-0 '+(actor.charCodeAt(0)%2?'a1':'')}>{Array.from(actor)[0]}</div>
            <div className="growx"><b className="block truncate">{actor}</b>
              <time dateTime={d.toISOString()}>{d.getMonth()+1} 月 {d.getDate()} 日 {('0'+d.getHours()).slice(-2)}:{('0'+d.getMinutes()).slice(-2)}</time></div>
            <span className="tag">{body?.action??'无法解析'}</span></header>
          <dl>{body?.changes.map(([field,before,after],i)=><div key={i}><dt>{field}</dt>
            <dd>{(before||body.action.startsWith('修改'))&&<><span>{before||'未填写'}</span><ArrowRight size={15}/></>}<b>{after||'已清空'}</b></dd></div>)}</dl>
        </div>
      })}
    </section>)}
  </div>
}

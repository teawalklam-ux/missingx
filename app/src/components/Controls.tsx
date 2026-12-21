import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronLeft, Check, ChevronDown, ChevronRight, MapPin, Plus, X } from 'lucide-react'
import { localDate } from '../types'
import { useApp } from '../state/store'

export function Panel({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  return createPortal(<><div className="mask" onClick={close}/>
    <section className="panel" role="dialog" aria-label={title}>
      <div className="grab"/><div className="apart"><h2>{title}</h2><button aria-label="关闭" className="round" onClick={close}><X size={19}/></button></div>
      {children}
    </section></>,document.body)
}

export function Select({label,value,options,onPick,add,style='field apart w-full',disabled=false}:{
  label:string; value:string; options:{value:string;label:string}[]; onPick:(v:string)=>void
  add?:(v:string)=>Promise<void>; style?:string; disabled?:boolean
}){
  const [anchor,setAnchor]=useState<DOMRect>()
  const [input,setInput]=useState(false)
  const [name,setName]=useState('')
  const close=()=>{setAnchor(undefined);setInput(false);setName('')}
  const [error,setError]=useState('')
  const height=Math.min(338,(options.length+(add?1:0))*40+16)
  const width=Math.max(add?168:136,anchor?.width??0)
  const above=!!anchor&&anchor.bottom+height+16>innerHeight&&anchor.top>innerHeight-anchor.bottom
  const available=anchor?(above?anchor.top:innerHeight-anchor.bottom)-16:0
  async function save(){
    if(!name.trim()||!add) {setError('请输入单位');return}
    try {await add(name.trim());onPick(name.trim());close()} catch {setError('单位保存失败，请重试')}
  }
  useEffect(()=>{
    if(!anchor)return
    function resize(){if(!input) setAnchor(undefined)}
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[anchor,input])
  return <>
    <button className={style+(anchor?' opened':'')} disabled={disabled} aria-expanded={!!anchor} aria-label={label}
      onClick={e=>{setAnchor(e.currentTarget.getBoundingClientRect());setError('')}}>
      <span className="truncate">{options.find(x=>x.value===value)?.label??(value||label)}</span><ChevronDown size={16}/>
    </button>
    {anchor&&createPortal(<><div className="dropback" onClick={close}/>
      <div className="drop" style={input?{width:245,left:'50%',top:'18%',marginLeft:-122}:{width,left:Math.max(8,Math.min(anchor.left,innerWidth-width-12)),
        maxHeight:Math.min(338,available),transformOrigin:above?'bottom':'top',...(above?{bottom:innerHeight-anchor.top+8}:{top:anchor.bottom+8})}}>
        {input?<div className="unitinput">
          <div className={'field '+(error?'bad':'')}><input autoFocus placeholder="例如：提" maxLength={12} value={name}
            onChange={e=>{setName(e.target.value);setError('')}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)void save()}}/></div>
          {error&&<p className="text-rose-600">{error}</p>}
          <button className="btn" onClick={()=>void save()}>保存单位</button>
        </div>:<>
          {options.map(o=><button key={o.value} className={'opt '+(o.value===value?'pick':'')} onClick={()=>{onPick(o.value);close()}}>
            <span className="truncate">{o.label}</span>{o.value===value&&<Check size={17}/>}</button>)}
          {add&&<button className="opt add" onClick={()=>setInput(true)}><Plus size={17}/>添加新单位</button>}
        </>}
      </div></>,document.body)}
  </>
}

type Place={id:string;name:string}
export function Wheel({options,initial,onPick,label}:{options:Place[];initial:string;onPick:(id:string)=>void;label:string}){
  const el=useRef<HTMLDivElement>(null)
  const [pos,setPos]=useState(0)
  useLayoutEffect(()=>{
    const i=Math.max(0,options.findIndex(o=>o.id===initial))
    el.current!.scrollTop=i*45
    setPos(i)
  },[initial])
  function jump(i:number){
    el.current?.scrollTo({top:i*45,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
  }
  return <div className="wheel" ref={el} tabIndex={0} aria-label={label} onKeyDown={e=>{
    if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();jump(Math.round(pos)+(e.key==='ArrowUp'?-1:1))}
  }} onScroll={e=>{
    const y=e.currentTarget.scrollTop/45
    setPos(y)
    const selected=options[Math.round(y)]
    if(selected)onPick(selected.id)
  }}>
    {!options.length&&<p className="text-center muted">暂无{label}</p>}
    {options.map((x,i)=>{
      const d=Math.max(-2.3,Math.min(2.3,i-pos))
      return <button key={x.id} onClick={()=>jump(i)} className={i===Math.round(pos)?'selected':''}
        style={{transform:'perspective(230px) rotateX('+(-d*18)+'deg) scale('+(1-Math.abs(d)*.063)+')'}}>{x.name}</button>
    })}
  </div>
}
export function LocationPanel({property,room,close,confirm,title='选择存放位置',action='确定'}:{
  property:string;room:string;close:()=>void;confirm:(pid:string,rid:string)=>void;title?:string;action?:string
}){
  const app=useApp()
  const start=property||app.properties[0]?.id||''
  const [p,setP]=useState(start)
  const rooms=app.rooms.filter(r=>r.property_id===p)
  const startRoom=rooms.find(r=>r.id===room)?.id??rooms[0]?.id??''
  const [r,setR]=useState(startRoom)
  return <Panel title={title} close={close}>
    <div className="duo wheel-label"><span>房产</span><span>房间</span></div>
    <div className="wheels">
      <Wheel options={app.properties} initial={start} label="房产" onPick={pid=>{
        if(pid!==p){setP(pid);setR(app.rooms.find(x=>x.property_id===pid&&x.id===room)?.id??app.rooms.find(x=>x.property_id===pid)?.id??'')}
      }}/>
      <Wheel key={p} options={rooms} initial={startRoom} label="房间" onPick={setR}/>
    </div>
    <button className="btn" disabled={!p||!rooms.some(x=>x.id===r)} onClick={()=>confirm(p,r)}>{action}</button>
  </Panel>
}
export function LocationField({room,onPick,empty='请选择房间'}:{room:string;onPick:(pid:string,rid:string)=>void;empty?:string}){
  const app=useApp()
  const [open,setOpen]=useState(false)
  const current=app.rooms.find(r=>r.id===room)
  const property=app.properties.find(p=>p.id===current?.property_id)
  return <>
    <button className="field loc apart" aria-label="存放位置" onClick={()=>setOpen(true)}>
      <span className="lineup min-w-0"><MapPin size={19} className="accent"/>
        {property&&current?<><span className="truncate">{property.name}</span><ChevronRight className="arrow" size={15}/><span className="truncate">{current.name}</span></>:empty}
      </span><ChevronDown size={16}/>
    </button>
    {open&&<LocationPanel property={property?.id??''} room={room} close={()=>setOpen(false)} confirm={(p,r)=>{onPick(p,r);setOpen(false)}}/>}
  </>
}

export function validDate(value:string){
  const d=new Date(value+'T00:00:00Z')
  return /^\d{4}-\d{2}-\d{2}$/.test(value)&&d.getUTCFullYear()>0&&Number.isFinite(+d)&&d.toISOString().slice(0,10)===value
}
export function DateField({label,value,change}:{label:string;value:string;change:(date:string)=>void}){
  const [month,setMonth]=useState('')
  const current=validDate(value)?value:localDate()
  const first=new Date((month||current.slice(0,7))+'-01T00:00:00Z')
  const start=(first.getUTCDay()+6)%7
  const end=new Date(+first)
  end.setUTCMonth(end.getUTCMonth()+1,0)
  const move=(step:number)=>{
    const d=new Date(+first)
    d.setUTCMonth(d.getUTCMonth()+step)
    if(d.getUTCFullYear()>=1&&d.getUTCFullYear()<=9999)setMonth(d.toISOString().slice(0,7))
  }
  const pick=(d:string)=>{change(d);setMonth('')}
  return <>
    <div className="field datebox">
      <button className="muted" aria-label={'选择'+label} onClick={()=>setMonth(current.slice(0,7))}><CalendarDays size={17}/></button>
      <input aria-label={label} placeholder="年-月-日" inputMode="numeric" value={value} onChange={e=>{
        const digits=e.target.value.replace(/\D/g,'').slice(0,8)
        change([digits.slice(0,4),digits.slice(4,6),digits.slice(6)].filter(Boolean).join('-'))
      }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
    </div>
    {month&&<Panel title={label} close={()=>setMonth('')}>
      <div className="apart datebar">
        <button aria-label="上一年" onClick={()=>move(-12)}>− 年</button>
        <button aria-label="上月" onClick={()=>move(-1)}><ChevronLeft size={18}/></button>
        <b>{month.slice(0,4)} 年 {month.slice(5)} 月</b>
        <button aria-label="下月" onClick={()=>move(1)}><ChevronRight size={18}/></button>
        <button aria-label="下一年" onClick={()=>move(12)}>＋ 年</button>
      </div>
      <div className="dategrid">
        {Array.from('一二三四五六日').map(day=><small key={day}>{day}</small>)}
        {Array.from({length:end.getUTCDate()},(_,i)=>{
          const d=month+'-'+String(i+1).padStart(2,'0')
          return <button key={d} aria-label={d} className={d===value?'chosen':d===localDate()?'accent':''}
            style={{gridColumnStart:i===0?start+1:undefined}} onClick={()=>pick(d)}>{i+1}</button>
        })}
      </div>
      <div className="duo mt-4"><button className="btn soft" onClick={()=>pick('')}>清空</button>
        <button className="btn" onClick={()=>pick(localDate())}>今天</button></div>
    </Panel>}
  </>
}

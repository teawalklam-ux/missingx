import { useState, useRef } from 'react'
import { Bell, ChevronDown, Clock3 } from 'lucide-react'
import { Panel, Wheel } from './Controls'
import { useApp } from '../state/store'
import { createFindDraft, delayMinutes, reminderLimits, type ReminderDelay } from '../db/findDrafts'

function range(max:number) {
  return Array.from({length:max+1}, (_,index)=>({id:String(index),name:String(index)}))
}
const columns = [
  {key:'days',label:'天',options:range(reminderLimits.days)},
  {key:'hours',label:'小时',options:range(reminderLimits.hours)},
  {key:'minutes',label:'分钟',options:range(reminderLimits.minutes)},
] as const

function DelayPicker({initial,close,confirm}:{
  initial:ReminderDelay; close:()=>void; confirm:(value:ReminderDelay)=>void
}) {
  const [value,setValue]=useState(initial)
  const empty=delayMinutes(value)===0
  return <Panel title="多久后提醒" close={close}>
    <div className="wheel-label delay-columns">
      {columns.map(({key,label})=><span key={key}>{label}</span>)}
    </div>
    <div className="wheels delay-columns">
      {columns.map(({key,label,options})=>
        <Wheel key={key} label={label} options={options} initial={String(initial[key])}
          onPick={id=>setValue(previous=>({...previous,[key]:Number(id)}))}/>
      )}
    </div>
    {empty&&<p className="text-center text-sm muted mb-2" role="status">请至少选择 1 分钟</p>}
    <button className="btn" disabled={empty} onClick={()=>confirm(value)}>确定</button>
  </Panel>
}

export default function FindDraftStart({initialName,initialNote,close,done}:{initialName:string;initialNote:string;close:()=>void;done:(message:string)=>void}) {
  const app=useApp()
  const [name,setName]=useState(initialName)
  const [note,setNote]=useState(initialNote)
  const [delay,setDelay]=useState<ReminderDelay>({days:0,hours:0,minutes:15})
  const [picking,setPicking]=useState(false)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  async function save(){
    if(lock.current||!app.household) return
    if(!name.trim()) { setError('请填写物品名称。');return }
    lock.current=true;setBusy(true);setError('')
    try { done(await createFindDraft(app.household.id,name,note,delayMinutes(delay))) }
    catch(e){setError(e instanceof Error?e.message:'暂记保存失败。')}
    finally{lock.current=false;setBusy(false)}
  }
  if(picking) return <DelayPicker initial={delay} close={()=>setPicking(false)} confirm={value=>{
    setDelay(value)
    setPicking(false)
  }}/>
  return <Panel title="暂记物品" close={()=>{if(!busy)close()}}>
    <p className="muted text-sm">只记录名称和备注，不填写位置，也不计入库存。</p>
    <div className="field mt-3"><input aria-label="暂记名称" placeholder="物品名称" maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></div>
    <div className="field mt-2"><textarea aria-label="暂记备注" placeholder="备注（可选）" rows={3} maxLength={600} value={note} onChange={e=>setNote(e.target.value)}/></div>
    <label className="block mt-4" htmlFor="find-delay">多久后提醒</label>
    <button id="find-delay" className="field loc apart mt-1" aria-haspopup="dialog" disabled={busy} onClick={()=>setPicking(true)}>
      <span className="lineup"><Clock3 size={19} className="accent"/>
        {delay.days} 天 {delay.hours} 小时 {delay.minutes} 分钟
      </span>
      <ChevronDown size={16}/>
    </button>
    {error&&<p className="text-rose-600 mt-2" role="alert">{error}</p>}
    <button className="btn mt-4 w-full" disabled={busy} onClick={()=>void save()}><Bell size={17}/>保存并提醒</button>
  </Panel>
}

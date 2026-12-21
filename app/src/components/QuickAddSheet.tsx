import {useEffect, useRef, useState} from 'react'
import {Camera, CalendarCheck, ChevronDown, CircleCheck, Check, History, ImagePlus, LoaderCircle, Minus, Plus, Trash2, X} from 'lucide-react'
import {useApp} from '../state/store'
import {DEFAULT_ITEM_TYPES, DEFAULT_UNITS, localDate, type Item} from '../types'
import {addPhoto, createItem, getItem, getSetting, itemTypes, listPhotos, setSetting, softDeleteItems, softDeletePhoto, updateItem} from '../db/repositories'
import {expiryDate,readLife,type Life} from '../db/history'
import {q} from '../db/database'
import {capturePhoto,resolvePhotoSrc,type PhotoSource} from '../db/photos'
import {DateField,validDate,LocationField, Panel, Select} from './Controls'
import {HistoryList} from './Inventory'
import FindDraftStart from './FindDraftStart'

type Props={onClose:()=>void;onSaved:()=>Promise<void>;itemId?:string;inline?:boolean}
type Photo={id?:string;path?:string;src:string}
const options=(values:string[])=>values.map(value=>({value,label:value}))
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,matchMedia('(prefers-reduced-motion:reduce)').matches?0:ms))

export default function QuickAddSheet({onClose,onSaved,itemId,inline=false}:Props){
  const app=useApp()
  const [item,setItem]=useState<Item>()
  const [ready,setReady]=useState(false)
  const [name,setName]=useState('')
  const [qty,setQty]=useState('1')
  const [unit,setUnit]=useState('个')
  const [type,setType]=useState('food')
  const [room,setRoom]=useState('')
  const [units,setUnits]=useState(DEFAULT_UNITS)
  const [types,setTypes]=useState<{value:string;label:string}[]>(DEFAULT_ITEM_TYPES)
  const [photos,setPhotos]=useState<Photo[]>([])
  const [mode,setMode]=useState(0)
  const [date,setDate]=useState('')
  const [length,setLength]=useState('')
  const [period,setPeriod]=useState<Life['unit']>('日')
  const [direct,setDirect]=useState('')
  const [brand,setBrand]=useState('')
  const [note,setNote]=useState('')
  const [bought,setBought]=useState(localDate())
  const [expanded,setExpanded]=useState(!!itemId)
  const [modal,setModal]=useState('')
  const [custom,setCustom]=useState('')
  const [state,setState]=useState('')
  const [error,setError]=useState('')
  const busy=!!state
  const body=useRef<HTMLDivElement>(null)
  const location=app.rooms.find(r=>r.id===room)
  const life:Life|undefined=mode===0&&date&&length?{date,count:Number(length),unit:period}:undefined
  const expires=mode===0?expiryDate(life):mode===1?direct:''
  const order=['food','medicine','clothes','daily','decor','valuable','other']
  const ordered=[...types].sort((a,b)=>(order.indexOf(a.value)+8)%8-(order.indexOf(b.value)+8)%8)

  useEffect(()=>{
    let active=true
    async function init(){
      const found=itemId?await getItem(itemId):undefined
      if(itemId&&(!found||found.deleted)){onClose();return}
      const saved=found?await readLife(found):undefined
      const [lastRoom,lastProp,lastType,lastUnit,storedUnits]=await Promise.all(['last_room_id','last_property_id','last_type','last_unit','custom_units'].map(getSetting))
      const known=await q<{unit:string}>('SELECT DISTINCT unit FROM items WHERE deleted=0')
      const choices=await itemTypes()
      if(!active)return
      setTypes(choices)
      setUnits([...new Set([...DEFAULT_UNITS,...JSON.parse(storedUnits||'[]'),...known.map(x=>x.unit),lastUnit].filter(Boolean))])
      setType(found?.type||lastType||'food')
      setUnit(found?.unit||lastUnit||'个')
      setRoom(found?.room_id??app.rooms.find(r=>r.id===lastRoom)?.id??app.rooms.find(r=>r.property_id===(lastProp||app.properties[0]?.id))?.id??app.rooms[0]?.id??'')
      if(found){
        setItem(found);setName(found.name);setQty(String(found.qty));setNote(found.note??'');setBrand(found.brand??'')
        setBought(found.purchased_at?localDate(found.purchased_at):'')
        setMode(saved?0:found.expires_at?1:2)
        setDirect(found.expires_at?localDate(found.expires_at):'')
        if(saved){setDate(saved.date);setLength(String(saved.count));setPeriod(saved.unit)}
        const list=await listPhotos(found.id)
        if(!active)return
        setPhotos(list.map(p=>({id:p.id,src:''})))
        for(const p of list)void resolvePhotoSrc(p.local_path,p.remote_path).then(src=>{
          if(active)setPhotos(prev=>prev.map(x=>x.id===p.id?{...x,src}:x))
        }).catch(()=>{})
      }
      if(active)setReady(true)
    }
    void init().catch(e=>{if(active){alert('读取失败，请重试。'+String(e));onClose()}})
    return ()=>{active=false}
  },[itemId])

  async function addType(){
    const text=custom.trim()
    if(!text)return
    const match=types.find(t=>t.label===text||t.value===text)
    if(!match){
      const next=[...types,{value:text,label:text}]
      await setSetting('custom_types',JSON.stringify(next.slice(DEFAULT_ITEM_TYPES.length)))
      setTypes(next)
    }
    setType(match?.value??text);setModal('');setCustom('')
  }
  async function pick(source:PhotoSource){
    try{
      const p=await capturePhoto(source)
      if(!p)return
      const src=await resolvePhotoSrc(p.localPath)
      const added=item?await addPhoto(item.id,item.household_id,p.localPath):undefined
      setPhotos(prev=>[...prev,{src,path:p.localPath,id:added?.id}])
      setModal('')
      if(added)await onSaved()
    }catch(e){alert('照片添加失败。'+String(e))}
  }
  async function remove(photo:Photo){
    if(photo.id&&item){
      if(!confirm('移除这张照片？'))return
      await softDeletePhoto(photo.id,item.id)
      await onSaved()
    }
    setPhotos(prev=>prev.filter(p=>p!==photo))
  }
  async function save(again:boolean){
    if(busy||!ready||!app.household)return
    if(!name.trim())return setError('请填写物品名称')
    if(!location)return setError('请先在空间中添加房间并选择存放位置')
    if(!Number.isInteger(+qty)||+qty<1||+qty>2147483647)return setError('请输入有效的正整数数量')
    if(bought&&!validDate(bought))return setError('请检查购买日期')
    if((mode===0&&(date||length)||mode===1)&&!validDate(expires))return setError('请完整填写有效期，或选择长期有效')
    setError('');setState(again?'again':'busy')
    let committed=false
    try{
      const values={property_id:location.property_id,room_id:location.id,name:name.trim(),type,qty:+qty,unit,
        purchased_at:bought?(item?.purchased_at&&localDate(item.purchased_at)===bought?item.purchased_at:new Date(bought+'T12:00:00').getTime()):undefined,
        expires_at:expires?(item?.expires_at&&localDate(item.expires_at)===expires?item.expires_at:new Date(expires+'T23:59:59').getTime()):undefined,
        note:note||undefined,brand:brand||undefined}
      const saved=item?await updateItem({...item,...values},life??null):await createItem(values,life)
      committed=true
      for(const p of photos)if(!p.id&&p.path)await addPhoto(saved.id,saved.household_id,p.path)
      if(!item)for(const [key,value] of Object.entries({property_id:location.property_id,room_id:room,type,unit}))await setSetting('last_'+key,value)
      await onSaved()
      if(again){
        setName('');setQty('1');setDate('');setLength('');setDirect('');setMode(0);setBought(localDate());setNote('');setBrand('');setPhotos([])
        setState('');body.current?.scrollTo(0,0);body.current?.querySelector('input')?.focus()
      }else{
        await wait(490);setState('checked');await wait(390);setState('done');await wait(580);onClose()
      }
    }catch(e){
      setState('')
      if(committed){alert('物品已保存，请检查照片和清单。'+String(e));onClose()}
      else setError(String(e))
    }
  }
  async function del(){
    if(!item||!confirm('移到回收站？'))return
    await softDeleteItems([item.id]);await onSaved();onClose()
  }
  const canClose=()=>{if(!busy)onClose()}
  const logs=item&&modal==='history'?<HistoryList item={item} inline={inline} close={()=>setModal('')}/>:null
  return <>
    {!inline&&<div className="sheet-mask" onClick={canClose}/>}
    <section className={inline?'detail-pane':'sheet'} role="dialog" aria-label={itemId?'物品详情':'添加物品'}>
      {inline&&logs?logs:<>
        <div className="grab"/>
        <div className="sheethead apart"><h2>{itemId?'物品详情':'添加物品'}</h2>
          <div className="lineup">{item&&<button className="lineup accent rounded-ctrl px-3" style={{width:'auto',color:'var(--ind)'}} onClick={()=>setModal('history')}><History size={17}/>修改日志</button>}
            <button className="round" aria-label="关闭" onClick={canClose}><X size={20}/></button></div></div>
        <div className="formbody" onChange={()=>setError('')} ref={body} style={{pointerEvents:busy?'none':'auto'}}>
          {!ready?<p className="muted">正在读取…</p>:<>
          <div className="lineup" style={{gap:14}}>
            <button aria-label="添加照片" className="photo" onClick={()=>setModal('photo')}>
              {photos[0]?.src?<img src={photos[0].src} alt="物品照片"/>:<Camera size={24}/>}
              <i>{photos.length||<Plus size={13}/>}</i></button>
            <div className={'field name '+(error&&!name.trim()?'bad':'')}><input aria-label="物品名称" placeholder="物品名称（必填）" value={name} onChange={e=>{setName(e.target.value);setError('')}}/>
              {name.trim()&&<CircleCheck className="ok" size={19}/>}</div>
          </div>
          <div className="formblock"><label>物品类型</label><div className="chips">
            {ordered.map(t=><button className={'choice '+(type===t.value?'chosen':'')} key={t.value} onClick={()=>setType(t.value)}>
              {type===t.value&&<Check size={15}/>}<span className="truncate">{t.label}</span></button>)}
            <button className="choice custom" onClick={()=>setModal('type')}><Plus size={15}/>自定义</button>
          </div></div>
          <div className="formblock duo">
            <div><label>数量</label><div className="field count">
              <button aria-label="减少" onClick={()=>setQty(String(Math.max(1,+qty-1)))}><Minus size={16}/></button>
              <input aria-label="数量" inputMode="numeric" className="text-center flex-1 font-semibold" value={qty} maxLength={10} onChange={e=>setQty(e.target.value.replace(/\D/g,''))}/>
              <button aria-label="增加" onClick={()=>setQty(String(Math.min(2147483647,+qty+1)))}><Plus size={16}/></button>
            </div></div>
            <div><label>单位</label><Select label="单位" options={options(units)} value={unit} onPick={setUnit} add={async text=>{
              const next=[...new Set([...units,text])]
              await setSetting('custom_units',JSON.stringify(next.slice(DEFAULT_UNITS.length)));setUnits(next)
            }}/></div>
          </div>
          <div className="formblock">
            <div className="flex justify-between items-center gap-2 mb-1"><label>存放位置</label>
              {!itemId&&<button className="btn-ghost px-3 py-1 text-sm" onClick={()=>setModal('find')}>暂记</button>}
            </div><LocationField room={room} onPick={(_,id)=>setRoom(id)}/>
          </div>
          <div className="formblock"><label>有效期</label><div className="segment">
            {['自动计算','直接填写','长期有效'].map((text,i)=><button key={text} className={mode===i?'on':''} onClick={()=>{setMode(i);setError('')}}>{text}</button>)}
          </div>
          {mode===0&&<><div className="calc">
            <div><label>生产日期</label><DateField label="生产日期" value={date} change={setDate}/></div>
            <div><label>保质期</label><div className="field"><input type="number" min={1} max={9999} placeholder="时长" aria-label="保质期" value={length} onChange={e=>setLength(e.target.value)}/>
              <Select style="dur" label="保质期单位" value={period} options={options(['日','月','年'])} onPick={v=>setPeriod(v as Life['unit'])}/></div></div>
          </div><div className="apart result"><span className="lineup"><CalendarCheck size={17}/>到期日</span>
            <b>{expires?expires.replace('-',' 年 ').replace('-',' 月 ')+' 日':date||length?'请补全日期和时长':'选填'}</b></div></>}
          {mode===1&&<div className="mt-3"><DateField label="到期日" value={direct} change={setDirect}/></div>}
          </div>
          <button className="apart more" onClick={()=>{setExpanded(!expanded);if(!expanded)requestAnimationFrame(()=>body.current?.scrollTo({top:body.current.scrollHeight,behavior:'smooth'}))}}>
            更多信息<span className="lineup muted text-[13px]">购买日期、品牌、备注<ChevronDown size={16} className={expanded?'rotate-180':''}/></span></button>
          {expanded&&<div className="space-y-3 mt-3">
            <div><label>购买日期</label><DateField label="购买日期" value={bought} change={setBought}/></div>
            <div className="field"><input aria-label="品牌" placeholder="品牌" value={brand} onChange={e=>setBrand(e.target.value)}/></div>
            <div className="field"><textarea rows={2} aria-label="备注" placeholder="备注" value={note} onChange={e=>setNote(e.target.value)}/></div>
          </div>}
          </>}
        </div>
        {error&&<div role="alert" className="text-rose-600 py-2 text-center">{error}</div>}
        <div className="actions">
          {itemId?<button disabled={busy||!ready} className="btn soft" style={{color:'var(--red)',background:'#fff0f4'}} onClick={()=>void del()}><Trash2 size={17}/>删除</button>
            :<button disabled={busy||!ready} className="btn still" onClick={()=>void save(true)}>继续添加</button>}
          <div className="center"><button disabled={busy||!ready} className={'btn save '+state} onClick={()=>void save(false)}>
            {state==='busy'?<LoaderCircle size={22}/>:state==='checked'?<Check size={25}/>:state==='done'?<><Check size={20}/>已保存</>:'保存'}</button></div>
        </div>
      </>}
    </section>
    {!inline&&logs}
    {modal==='find'&&<FindDraftStart initialName={name} initialNote={note} close={()=>setModal('')} done={message=>{
      onClose();window.dispatchEvent(new CustomEvent('housekeep:go-find',{detail:{message}}))
    }}/>}
    {modal==='type'&&<Panel title="添加类型" close={()=>setModal('')}><div className="field"><input autoFocus placeholder="新类型" maxLength={24} value={custom} onChange={e=>setCustom(e.target.value)}/></div>
      <button className="btn mt-4" disabled={!custom.trim()} onClick={()=>void addType()}>添加</button></Panel>}
    {modal==='photo'&&<Panel title="物品照片" close={()=>setModal('')}>
      {photos.map((p,i)=><div key={p.id??i} className="relative mb-3"><img className="w-full max-h-[46vh] object-contain rounded-ctrl" src={p.src||undefined} alt="照片暂不可用"/>
        <button className="round absolute right-2 top-2" aria-label="移除照片" onClick={()=>void remove(p)}><X size={18}/></button></div>)}
      <div className="duo"><button className="btn" onClick={()=>void pick('camera')}><Camera size={18}/>拍照</button>
        <button className="btn soft" onClick={()=>void pick('photos')}><ImagePlus size={18}/>相册</button></div>
    </Panel>}
  </>
}

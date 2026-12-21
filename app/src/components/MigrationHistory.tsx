import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft } from 'lucide-react'
import { migrationHistory, parseBody } from '../db/history'
import { useApp } from '../state/store'

export default function MigrationHistory({close}:{close:()=>void}) {
  const hid=useApp().household?.id
  const [limit,setLimit]=useState(30)
  const [rows,setRows]=useState<Awaited<ReturnType<typeof migrationHistory>>>()
  const [error,setError]=useState(false)
  useEffect(()=>{
    let alive=true
    setError(false)
    if(hid)void migrationHistory(hid,limit+1,0).then(v=>{if(alive)setRows(v)}).catch(()=>{if(alive)setError(true)})
    return ()=>{alive=false}
  },[hid,limit])
  return <section className="logpage overlay" role="dialog" aria-label="物品迁移日志">
    <header className="logtop"><button aria-label="返回物品清单" className="round" onClick={close}><ChevronLeft/></button><h2>物品迁移日志</h2></header>
    {error?<p className="muted text-center mt-8">读取失败，请返回后重试。</p>:!rows?<p className="muted text-center mt-8">正在读取…</p>:!rows.length?<p className="muted text-center mt-8">还没有已记录的物品迁移。</p>:null}
    {rows?.slice(0,limit).map(r=><article className="record tile" key={r.id}>
      <header><div className="growx min-w-0"><b className="block break-all">{r.name}</b>
        <time dateTime={new Date(r.updated_at).toISOString()}>{new Date(r.updated_at).toLocaleString('zh-CN')} · {r.actor}</time></div>
        <span className="tag">{['撤销迁移','批量迁移'].includes(parseBody(r.body)?.action??'')?parseBody(r.body)?.action:'迁移物品'}</span></header>
      <dl>{parseBody(r.body)?.changes.filter(([field])=>field==='存放位置').map(([field,before,after],i)=>
        <div key={i}><dt>{field}</dt><dd className="break-all"><span>{before}</span><ArrowRight size={15}/><b>{after}</b></dd></div>
      )}</dl>
    </article>)}
    {rows&&rows.length>limit&&<button className="btn soft w-full mt-3" onClick={()=>setLimit(limit+30)}>加载更多迁移记录</button>}
  </section>
}

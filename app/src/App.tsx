import { useEffect, useState } from 'react'
import {
  House, ListChecks, LayoutGrid, UserRound, ClipboardList,
} from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { AppContext, useApp } from './state/store'
import type { AppState } from './state/store'
import { useAppInit } from './hooks/useAppInit'
import { Brand } from './components/Inventory'
import HomePage from './pages/HomePage'
import ItemsPage from './pages/ItemsPage'
import SpacesPage from './pages/SpacesPage'
import MePage from './pages/MePage'
import FindPage from './pages/FindPage'
import { reconcileFindReminders } from './db/findDrafts'

type TabKey = 'home' | 'items' | 'spaces' | 'find' | 'me'

const TABS: { key: TabKey; label: string; icon: typeof House }[] = [
  { key: 'home', label: '首页', icon: House },
  { key: 'items', label: '清单', icon: ListChecks },
  { key: 'spaces', label: '空间', icon: LayoutGrid },
  { key: 'find', label: '待办区', icon: ClipboardList },
  { key: 'me', label: '我的', icon: UserRound },
]

export default function App() {
  const app: AppState = useAppInit()
  const [tab, setTab] = useState<TabKey>('home')

  const [find,setFind]=useState<{draftId?:string;message?:string;revision?:number}>({})
  const [focus,setFocus] = useState<{roomId?:string;sort?:'created'; expiry?:'soon'|'expired'|'due'}>({})
  useEffect(()=>{
    const open = (e:Event) => { setFocus((e as CustomEvent).detail ?? {}); setTab('items') }
    const openFind=(e:Event)=>{
      const detail=(e as CustomEvent).detail
      setFind(prev=>({draftId:detail?.draftId,message:detail?.message,revision:(prev.revision??0)+1}))
      setTab('find')
    }
    window.addEventListener('housekeep:go-items',open)
    window.addEventListener('housekeep:go-find',openFind)
    const listener = Capacitor.isNativePlatform() ? import('@capacitor/local-notifications').then(({LocalNotifications})=>
      LocalNotifications.addListener('localNotificationActionPerformed',({notification})=>{
        const x=notification.extra
        if(x?.screen==='find-draft'&&typeof x.draftId==='string')openFind(new CustomEvent('open',{detail:{draftId:x.draftId}}))
        else open(new CustomEvent('open',{detail:{expiry:'due'}}))
      })) : null
    return ()=> {
      window.removeEventListener('housekeep:go-items',open)
      window.removeEventListener('housekeep:go-find',openFind)
      void listener?.then(l=>l.remove()).catch(()=>{})
    }
  },[])
  useEffect(()=>{
    const refresh=()=>{if(!document.hidden&&app.household)reconcileFindReminders(app.household.id)}
    refresh()
    document.addEventListener('visibilitychange',refresh)
    return ()=>document.removeEventListener('visibilitychange',refresh)
  },[app.household?.id])
  if (app.initError) return <div className="p-6 break-words">本机数据库打开失败，请保留应用数据。{app.initError}<button className="btn-sys block mt-4" onClick={()=>location.reload()}>重试</button></div>
  if (!app.ready) {
    return (
      <div className="h-full grid place-items-center text-sm" style={{ color: 'var(--text-dim)' }}>
        正在准备数据…
      </div>
    )
  }

  return (
    <AppContext.Provider value={app}>
      <RootLayout tab={tab} focus={focus} find={find} setTab={t=>{setFocus({});setFind({});setTab(t)}} />
    </AppContext.Provider>
  )
}

function RootLayout({ tab, setTab, focus, find }: { find:{draftId?:string;message?:string;revision?:number}; focus:{roomId?:string;sort?:'created';expiry?:'soon'|'expired'|'due'}; tab: TabKey; setTab: (t: TabKey) => void }) {
  const app = useApp()
  const [wide, setWide] = useState(() => window.innerWidth >= 1024)
  useEffect(() => {
    const onResize = () => setWide(window.innerWidth >= 1024)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <div className="h-full flex" onPointerDown={e=>{
      const button=(e.target as HTMLElement).closest<HTMLElement>('.btn:not(.still),.choice,.btn-sys')
      if(!button||matchMedia('(prefers-reduced-motion:reduce)').matches)return
      const r=button.getBoundingClientRect(), dot=document.createElement('span')
      dot.className='ripple';dot.style.left=e.clientX-r.left-10+'px';dot.style.top=e.clientY-r.top-10+'px'
      button.append(dot);setTimeout(()=>dot.remove(),620)
    }}>
      {/* 平板侧边栏（>=1024px） */}
      {wide && (
        <aside className="vibrancy sidemenu w-[218px] shrink-0 flex flex-col pt-safe">
          <div className="px-4 py-6"><Brand/></div>
          <nav className="flex-1 overflow-auto px-3 space-y-1">
            {TABS.map(t => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`w-full flex items-center gap-3 row ${tab === t.key ? 'selected' : ''}`}
              >
                <t.icon size={16} />
                <span className="text-[13px]">{t.label}</span>
              </button>
            ))}
            {tab==='items' && <div className="mt-4 hairline-t pt-3">
              <button className="row text-[13px]" onClick={()=>setTab('items')}>全部空间</button>
              {app.properties.map(p=><div key={p.id}>
                <div className="px-3 py-2 text-xs text-[var(--text-dim)]">{p.name}</div>
                {app.rooms.filter(r=>r.property_id===p.id).map(r=><button className="row block text-sm w-full text-left truncate" key={r.id} onClick={()=>window.dispatchEvent(new CustomEvent('housekeep:go-items',{detail:{roomId:r.id}}))}>{r.name}</button>)}
              </div>)}
            </div>}
          </nav>
          <SyncBadge />
        </aside>
      )}

      {/* 主区 */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {(tab==='spaces'||tab==='me')&&<header className="pagehead apart">
          <h1>{tab==='spaces'?'空间':'我的'}</h1><SyncPill/>
        </header>}

        <div className="flex-1 overflow-auto relative">
          {tab === 'home' && <HomePage />}
          {tab === 'items' && <ItemsPage key={JSON.stringify(focus)} focus={focus} wide={wide} />}
          {tab === 'spaces' && <SpacesPage />}
          {tab === 'find' && <FindPage key={find.revision??0} draftId={find.draftId} message={find.message}/>}
          {tab === 'me' && <MePage />}
        </div>

        {/* 手机底部导航 */}
        {!wide && (
          <nav className="nav">
            {TABS.map(t => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={tab===t.key?'active':''}
              >
                <t.icon size={23} />
                <span className="text-[12px]">{t.label}</span>
              </button>
            ))}
          </nav>
        )}
      </main>
    </div>
  )
}

function SyncPill() {
  const app = useApp()
  const color = app.syncState==='error' ? 'var(--red)' : app.syncState==='running' ? 'var(--blue)' :
    app.syncState!=='idle' || app.syncMessage==='登录后启用云同步' ? 'var(--text-dim)' : app.outboxCount ? 'var(--orange)' : 'var(--green)'
  return <div className="w-2 h-2 rounded-full" style={{background:color}} title={app.syncMessage ?? '同步状态'} />
}
function SyncBadge() {
  return <div className="px-5 pb-5 text-[11px]" style={{ color: 'var(--text-dim)' }}>离线优先 · 自动同步</div>
}

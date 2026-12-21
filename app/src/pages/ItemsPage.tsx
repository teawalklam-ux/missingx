import { useEffect, useState } from 'react'
import { Search, X, Filter, CheckCheck, Move, Trash2, Check, Plus } from 'lucide-react'
import { useApp, emitItemsChanged } from '../state/store'
import { itemTypes, listItems, softDeleteItems, migrateItems, setItemsType, restoreItems } from '../db/repositories'
import { DEFAULT_ITEM_TYPES } from '../types'
import type { ItemWithLocation } from '../types'
import {ItemLine} from '../components/Inventory'
import {Select,LocationField} from '../components/Controls'
import QuickAddSheet from '../components/QuickAddSheet'
import ItemDetailSheet from '../components/ItemDetailSheet'
import MigrateSheet from '../components/MigrateSheet'
import MigrationHistory from '../components/MigrationHistory'
import { useToast } from '../hooks/useToast'

export default function ItemsPage({focus,wide}:{focus:{roomId?:string;sort?:'created';expiry?:'expired'|'soon'|'due'};wide:boolean}) {
  const [types,setTypes] = useState<{value:string;label:string}[]>(DEFAULT_ITEM_TYPES)
  const [sort,setSort] = useState<'updated'|'created'|'expires'|'name'>(focus.sort ?? 'updated')
  const app = useApp()
  const [items, setItems] = useState<ItemWithLocation[]>([])
  const [search, setSearch] = useState('')
  const [showFilter, setShowFilter] = useState(false)
  const [typeFilter, setTypeFilter] = useState<string[]>([])
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'soon' | 'expired' | 'ok' | 'due'>(focus.expiry ?? 'all')
  const [roomFilter, setRoomFilter] = useState<string>(focus.roomId ?? '')
  const [multi, setMulti] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [showAdd, setShowAdd] = useState(false)
  const [detail, setDetail] = useState<string | null>(null)
  const [showMigrate, setShowMigrate] = useState(false)
  const [showMigrationHistory,setShowMigrationHistory]=useState(false)
  const toast = useToast()

  const load = async () => {
    if (!app.household) return
    const r = await listItems({
      householdId: app.household.id,
      search: search || undefined,
      types: typeFilter.length ? typeFilter : undefined,
      expiry: expiryFilter,
      roomId: roomFilter || undefined,
      sort,
    })
    setItems(r)
    setSelected(old=>new Set([...old].filter(id=>r.some(i=>i.id===id))))
  }
  useEffect(() => { void load() }, [app.household, search, typeFilter, expiryFilter, roomFilter, sort])
  useEffect(() => { void itemTypes().then(setTypes) }, [app.household])

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  async function doMigrate(propId: string, roomId: string) {
    const ids = Array.from(selected)
    const prev = items.filter(i => ids.includes(i.id)).map(i => ({ id: i.id, property_id: i.property_id, room_id: i.room_id }))
    await migrateItems(ids, propId, roomId)
    setSelected(new Set())
    setMulti(false)
    setShowMigrate(false)
    await app.reload()
    await load()
    emitItemsChanged()
    toast.show(`已迁移 ${ids.length} 件`, async () => {
      for (const p of prev) await migrateItems([p.id], p.property_id, p.room_id, true)
      await app.reload(); await load(); emitItemsChanged()
    })
  }

  async function doDelete() {
    const ids = Array.from(selected)
    setDetail(null)
    await softDeleteItems(ids)
    setSelected(new Set())
    setMulti(false)
    await app.reload()
    await load()
    emitItemsChanged()
    toast.show(`已移入回收站 ${ids.length} 件`, async () => {
      await restoreItems(ids)
      await app.reload(); await load(); emitItemsChanged()
    })
  }

  async function changeType(t: string) {
    const ids = Array.from(selected)
    const previous = items.filter(i=>selected.has(i.id))
    await setItemsType(ids, t)
    setMulti(false)
    setSelected(new Set())
    toast.show('已更改类型',async()=>{
      for (const i of previous) await setItemsType([i.id],i.type)
      await app.reload()
    })
    await app.reload(); await load(); emitItemsChanged()
  }

  const clearFilters=()=>{setRoomFilter('');setExpiryFilter('all');setTypeFilter([])}
  const allSelected = items.length > 0 && selected.size === items.length

  return (
    <div className="flex h-full">
    <div className="flex flex-col h-full min-w-0 flex-1 relative">
      <div className="pagehead apart"><h1>物品清单</h1>
        {!multi&&<button className="filter-pill" onClick={()=>setShowMigrationHistory(true)}>物品迁移日志</button>}
      </div>
      <div className="px-4 pt-1 pb-2 space-y-2 flex-shrink-0">
        <div className="flex gap-2">
          <div className="search flex-1 min-w-0 !mt-0">
            <Search size={14} style={{ color: 'var(--text-dim)' }} />
            <input
              className="flex-1 min-w-0 bg-transparent outline-none text-[13px]"
              placeholder="搜索名称 / 品牌 / 房间"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && <button onClick={() => setSearch('')}><X size={14} style={{ color: 'var(--text-dim)' }} /></button>}
          </div>
          <button
            className={`w-[50px] h-[50px] rounded-ctrl grid place-items-center ${typeFilter.length || expiryFilter !== 'all' || roomFilter ? 'selected' : ''}`}
            style={{ background: typeFilter.length || expiryFilter !== 'all' || roomFilter ? 'var(--lilac)' : 'white' }}
            aria-label="筛选" onClick={() => setShowFilter(!showFilter)}
          >
            <Filter size={15} />
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-center text-[12px]" style={{ color: 'var(--text-dim)' }}>
          {wide&&<><button className={'filter-pill '+(expiryFilter==='all'&&!roomFilter&&!typeFilter.length?'selected':'')} onClick={clearFilters}>全部</button>
            <button className={'filter-pill '+(expiryFilter==='due'?'selected':'')} onClick={()=>setExpiryFilter('due')}>到期提醒</button></>}
          <span className="shrink-0">{items.length} 件</span>
          <Select label="排序" style="lineup bg-white rounded-ctrl py-2 px-3" value={sort} options={[{value:'updated',label:'最近修改'},{value:'created',label:'最新添加'},{value:'expires',label:'到期时间'},{value:'name',label:'名称'}]} onPick={v=>setSort(v as typeof sort)}/>
          {(roomFilter || expiryFilter!=='all' || typeFilter.length>0) && <button className="truncate max-w-[30%] text-[var(--blue)]" onClick={clearFilters}>
            {app.rooms.find(r=>r.id===roomFilter)?.name ?? ({all:'类型',due:'到期提醒',soon:'快过期',expired:'已过期',ok:'正常'})[expiryFilter]} ×
          </button>}
          <span className="flex-1" />
          <button className="flex items-center gap-1 text-[13px]" style={{ color: multi ? 'var(--red)' : 'var(--blue)' }} onClick={() => { setMulti(!multi); setSelected(new Set()) }}>
            {multi ? '退出多选' : '多选'}
          </button>
        </div>
      </div>

      {/* 筛选面板 */}
      {showFilter && (
        <div className="overflow-auto max-h-[44vh] px-4 pb-3 space-y-3 surface-1 flex-shrink-0 hairline-b">
          <div>
            <label className="text-[11px] uppercase font-medium" style={{ color: 'var(--text-dim)' }}>物品类型</label>
            <div className="flex flex-wrap gap-2 mt-2">
              {types.map(t => {
                const on = typeFilter.includes(t.value)
                return (
                  <button
                    key={t.value}
                    className={`px-2.5 py-1 rounded-ctrl text-[12px] flex items-center gap-1 ${on ? 'selected' : ''}`}
                    style={{ background: on ? 'var(--lilac)' : 'var(--bg)' }}
                    onClick={() => setTypeFilter(prev => on ? prev.filter(x => x !== t.value) : [...prev, t.value])}
                  >
                    {on && <Check size={11} />}
                    {t.label}
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <label className="text-[11px] uppercase font-medium" style={{ color: 'var(--text-dim)' }}>有效期</label>
            <div className="seg mt-2">
              {([['all', '全部'], ['soon', '快过期'], ['expired', '已过期'], ['ok', '正常']] as const).map(([v, label]) => (
                <button key={v} className={expiryFilter === v ? 'active' : ''} onClick={() => setExpiryFilter(v)}>{label}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-[11px] uppercase font-medium" style={{ color: 'var(--text-dim)' }}>房间</label>
            <LocationField room={roomFilter} empty="全部房间" onPick={(_,rid)=>setRoomFilter(rid)}/>
          </div>
          <button className="text-[12px] text-[var(--blue)]" onClick={() => { setTypeFilter([]); setExpiryFilter('all'); setRoomFilter(''); setShowFilter(false) }}>清空筛选</button>
        </div>
      )}

      {/* 列表 */}
      <div className={`flex-1 overflow-auto px-4 ${multi ? 'pb-6' : 'pb-24'}`}>
        {items.length === 0 ? (
          <div className="text-center py-16 text-[13px]" style={{ color: 'var(--text-dim)' }}>没有符合条件的物品</div>
        ) : (
          <div className="list-card">
            {items.map(it => (
              <ItemRow
                key={it.id}
                item={it}
                current={detail===it.id}
                multi={multi}
                checked={selected.has(it.id)}
                onToggle={() => toggleSelect(it.id)}
                onOpen={() => (multi ? toggleSelect(it.id) : setDetail(it.id))}
              />
            ))}
          </div>
        )}
      </div>

      {/* 多选底栏 */}
      {multi && (
        <div className="surface-2 hairline-t px-2 py-3 flex flex-wrap items-center gap-2 pb-safe flex-shrink-0">
          <button className="flex items-center gap-1 text-[12px] text-[var(--blue)]" onClick={() => allSelected ? setSelected(new Set()) : setSelected(new Set(items.map(i => i.id)))}>
            <CheckCheck size={15} />
            {allSelected ? '全不选' : '全选'}
          </button>
          <span className="text-[12px]" style={{ color: 'var(--text-dim)' }}>已选 {selected.size}</span>
          <span className="flex-1" />
          <Select label="改类型" style="lineup text-xs" value="" options={types} disabled={!selected.size} onPick={t=>void changeType(t)}/>
          <button className="flex items-center gap-1 text-[12px] px-3 py-1.5 surface-1 rounded-ctrl" disabled={!selected.size} onClick={() => setShowMigrate(true)}>
            <Move size={13} /> 迁移
          </button>
          <button className="flex items-center gap-1 text-[12px] px-3 py-1.5 text-[var(--red)]" disabled={!selected.size} onClick={() => void doDelete()}>
            <Trash2 size={13} /> 删除
          </button>
        </div>
      )}

      {!multi && !showAdd && !showMigrationHistory && (wide || !detail) && (
        <button className="btn items-add" aria-label="添加物品" onClick={() => setShowAdd(true)}>
          <Plus size={26} aria-hidden="true" />
        </button>
      )}
      {showMigrationHistory && <MigrationHistory close={() => setShowMigrationHistory(false)} />}
      {showAdd && (
        <QuickAddSheet
          onClose={() => setShowAdd(false)}
          onSaved={async () => { await app.reload(); await load(); emitItemsChanged() }}
        />
      )}
      </div>
      {wide && !detail && <div className="detail-pane !grid place-items-center text-sm muted">选择物品查看详情</div>}
      {detail && (
        <ItemDetailSheet
          key={detail} inline={wide} itemId={detail}
          onClose={() => setDetail(null)}
          onChanged={async () => { await app.reload(); await load(); emitItemsChanged() }}
        />
      )}
      {showMigrate && (
        <MigrateSheet
          onClose={() => setShowMigrate(false)}
          onConfirm={(pid, rid) => void doMigrate(pid, rid)}
        />
      )}
      {toast.node}
    </div>
  )
}

function ItemRow({item,multi,checked,onToggle,onOpen,current}:{
  item:ItemWithLocation;multi:boolean;checked:boolean;onToggle:()=>void;onOpen:()=>void;current:boolean
}){
  return <div className="lineup">
    {multi&&<button aria-label="选择物品" aria-pressed={checked} className="w-6 h-6 shrink-0 rounded-full border-2 grid place-items-center" style={{borderColor:checked?'var(--ind)':'#c9d2e0'}} onClick={onToggle}>{checked&&<Check size={14} color="var(--ind)"/>}</button>}
    <div className="growx"><ItemLine item={item} current={multi?checked:current} onClick={onOpen}/></div>
  </div>
}

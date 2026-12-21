import { useEffect, useState } from 'react'
import { Building2, DoorOpen, Plus, X } from 'lucide-react'
import { useApp } from '../state/store'
import { upsertProperty, upsertRoom, deleteProperty, deleteRoom, listItems } from '../db/repositories'
import { v4 as uuidv4 } from 'uuid'

export default function SpacesPage() {
  const app = useApp()
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [addingProp, setAddingProp] = useState(false)
  const [addingRoomFor, setAddingRoomFor] = useState<string | null>(null)
  const [nameInput, setNameInput] = useState('')

  useEffect(() => {
    void (async () => {
      if (!app.household) return
      const all = await listItems({ householdId: app.household.id })
      const map: Record<string, number> = {}
      for (const i of all) map[i.room_id] = (map[i.room_id] ?? 0) + 1
      setCounts(map)
    })()
  }, [app.household, app.rooms, app.syncState])

  async function addProperty() {
    if (!nameInput.trim() || !app.household) return
    await upsertProperty({ id: uuidv4(), household_id: app.household.id, name: nameInput.trim(), sort: app.properties.length, deleted: 0 })
    setNameInput(''); setAddingProp(false)
    await app.reload()
  }
  async function addRoom(propId: string) {
    if (!nameInput.trim() || !app.household) return
    const existing = app.rooms.filter(r => r.property_id === propId).length
    await upsertRoom({ id: uuidv4(), household_id: app.household.id, property_id: propId, name: nameInput.trim(), sort: existing, deleted: 0 })
    setNameInput(''); setAddingRoomFor(null)
    await app.reload()
  }

  return (
    <div className="p-4 space-y-6">
      {app.properties.map(p => {
        const rooms = app.rooms.filter(r => r.property_id === p.id)
        const total = rooms.reduce((s, r) => s + (counts[r.id] ?? 0), 0)
        return (
          <section key={p.id}>
            <div className="flex items-center gap-2 mb-3">
              <Building2 size={16} style={{ color: 'var(--blue)' }} />
              <span className="font-serif text-[16px]">{p.name}</span>
              <span className="text-[11px]" style={{ color: 'var(--text-dim)' }}>{total} 件物品</span>
              <span className="flex-1" />
              <button className="text-[12px] px-2 py-1 rounded-ctrl" style={{ color: 'var(--text-dim)' }} onClick={() => setAddingRoomFor(p.id)}>
                <Plus size={13} className="inline" /> 房间
              </button>
              <button className="text-xs text-[var(--blue)]" onClick={async()=>{
                const name=prompt('房产名称',p.name)?.trim()
                if(name){await upsertProperty({...p,name});await app.reload()}
              }}>改名</button>
              <button className="text-[12px] px-2 py-1 rounded-ctrl text-[var(--red)]" onClick={async () => {
                if (confirm(`删除房产「${p.name}」？其下房间将删除，物品将移入回收站。`)) { await deleteProperty(p.id); await app.reload() }
              }}>删除</button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {rooms.map(r => (
                <button
                  key={r.id}
                  className="surface-1 rounded-card p-4 text-left"
                  onClick={() => { void app.setActiveProperty(p.id); window.dispatchEvent(new CustomEvent('housekeep:go-items', { detail: { roomId: r.id } })) }}
                >
                  <DoorOpen size={16} style={{ color: 'var(--text-dim)' }} />
                  <div className="mt-2 text-[14px]">{r.name}</div>
                  <div className="text-[11px] mt-1" style={{ color: 'var(--text-dim)' }}>{counts[r.id] ?? 0} 件</div>
                </button>
              ))}
            </div>
            {addingRoomFor === p.id && (
              <div className="mt-3 flex gap-2">
                <input
                  autoFocus
                  className="flex-1 surface-1 rounded-ctrl px-3 py-2 text-[13px] outline-none"
                  placeholder="房间名称"
                  value={nameInput}
                  onChange={e => setNameInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && void addRoom(p.id)}
                />
                <button className="btn-sys px-4" onClick={() => void addRoom(p.id)}>添加</button>
                <button onClick={() => { setAddingRoomFor(null); setNameInput('') }}><X size={18} /></button>
              </div>
            )}
          </section>
        )
      })}

      <div className="pt-safe">
        {addingProp ? (
          <div className="flex gap-2">
            <input
              autoFocus
              className="flex-1 surface-1 rounded-ctrl px-3 py-2 text-[13px] outline-none"
              placeholder="房产名称（如：父母家、仓库）"
              value={nameInput}
              onChange={e => setNameInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && void addProperty()}
            />
            <button className="btn-sys px-4" onClick={() => void addProperty()}>添加</button>
            <button onClick={() => { setAddingProp(false); setNameInput('') }}><X size={18} /></button>
          </div>
        ) : (
          <button className="btn-ghost w-full h-[44px] flex items-center justify-center gap-2" onClick={() => setAddingProp(true)}>
            <Plus size={16} /> 添加新房产
          </button>
        )}
      </div>

      {/* 删除房间（长按简化：小按钮） */}
      <section>
        <details className="text-[12px]" style={{ color: 'var(--text-dim)' }}>
          <summary className="cursor-pointer py-2">管理房间（重命名 / 删除）</summary>
          <div className="mt-2 space-y-2">
            {app.rooms.map(r => (
              <div key={r.id} className="flex items-center gap-2 surface-1 rounded-ctrl px-3 py-2">
                <span className="text-[13px] flex-1">{app.properties.find(p => p.id === r.property_id)?.name} · {r.name}</span>
                <button className="text-[11px] text-[var(--blue)]" onClick={async () => {
                  const nn = prompt('新名称', r.name)
                  if (nn?.trim()) { await upsertRoom({ ...r, name: nn.trim() }); await app.reload() }
                }}>改名</button>
                <button className="text-[11px] text-[var(--red)]" onClick={async () => {
                  if (confirm(`删除房间「${r.name}」？其下物品将移入回收站。`)) { await deleteRoom(r.id); await app.reload() }
                }}>删除</button>
              </div>
            ))}
          </div>
        </details>
      </section>
    </div>
  )
}

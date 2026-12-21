import { useEffect, useState } from 'react'
import { Cloud, CloudOff, Download, RefreshCw, LogIn, LogOut, Trash2, RotateCcw, Users } from 'lucide-react'
import { useApp, emitItemsChanged } from '../state/store'
import { isCloudConfigured, APP_VERSION } from '../config'
import { inviteMember, requestEmailCode, verifyEmailCode, signOut, getCurrentUserId } from '../db/sync'
import { exportCsv } from '../db/csv'
import { listItems, listTrash, restoreItems } from '../db/repositories'
import { medicineWarning, type ItemWithLocation } from '../types'

export default function MePage() {
  const app = useApp()
  const [invitation,setInvitation] = useState('')
  const [shareCode,setShareCode] = useState('')
  const [warning,setWarning] = useState(medicineWarning)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [useLink,setUseLink] = useState(true)
  const [sending, setSending] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [trash, setTrash] = useState<ItemWithLocation[] | null>(null)

  useEffect(() => { void getCurrentUserId().then(setUserId) }, [])

  async function doRequestCode() {
    if (!email.trim()) return
    setSending(true)
    try {
    const r = await requestEmailCode(email.trim())
    if (r.ok) {
      setCodeSent(true)
      setCode('')
    } else {
      alert(r.message)
    }
    } catch(e) { alert(String(e)) } finally { setSending(false) }
  }

  async function doVerifyCode() {
    if (!email.trim() || !code.trim()) return
    setSending(true)
    try {
    const r = await verifyEmailCode(email.trim(), code.trim(), invitation)
    if (r.ok) {
      setUserId(await getCurrentUserId())
      setCode('')
      setCodeSent(false)
      await app.reload()
      await app.triggerSync()
    } else {
      setCode('')
      alert(r.message)
    }
    } catch { alert('验证未完成，请检查网络后重试') } finally { setSending(false) }
  }

  async function doSignOut() {
    await signOut()
    setUserId(null)
    setShareCode('')
    setInvitation('')
    await app.triggerSync()
    setCodeSent(false)
    alert('已退出登录，本机数据仍保留')
  }
  async function doExport() {
    if (!app.household) return
    const items = await listItems({ householdId: app.household.id, sort: 'name' })
    try { await exportCsv(items) } catch { alert('导出已取消或分享未完成') }
  }
  async function openTrash() {
    if (!app.household) return
    setTrash(await listTrash(app.household.id))
  }

  return (
    <div className="p-4 space-y-5 max-w-2xl mx-auto">
      {sending && <div className="fixed inset-0 bg-black/40 z-[110] grid place-items-center"><span className="surface-1 rounded-card p-4 text-sm">正在连接云端…</span></div>}
      {/* 云同步状态 */}
      <section className="surface-1 rounded-card p-4">
        <div className="flex items-center gap-2 mb-2">
          {isCloudConfigured ? <Cloud size={16} style={{ color: 'var(--blue)' }} /> : <CloudOff size={16} style={{ color: 'var(--text-dim)' }} />}
          <span className="font-serif text-[16px]">云同步</span>
        </div>
        {isCloudConfigured ? (
          <>
            <div className="text-[12px] mb-2" style={{ color: 'var(--text-dim)' }}>{userId ? '同一邮箱可在手机和平板上登录' : '库存保存在本机，首次登录会合并到云端家庭'}</div>
            {userId ? (
              <>
                <div className="text-[12px] mb-3" style={{ color: 'var(--text-dim)' }}>已登录：{userId.slice(0, 8)}…</div>
                <div className="flex gap-2">
                  <button disabled={app.syncState==='running'} className="btn-sys flex-1 h-[36px] flex items-center justify-center gap-2" onClick={() => void app.triggerSync()}>
                    <RefreshCw size={14} /> 立即同步
                  </button>
                  <button aria-label="退出登录" className="btn-ghost px-4 h-[36px]" onClick={() => void doSignOut()}><LogOut size={14} /></button>
                </div>
              </>
            ) : (
              <>
                <div className="text-[12px] mb-3" style={{ color: 'var(--text-dim)' }}>登录后启用多设备同步</div>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      className="flex-1 surface-2 rounded-ctrl px-3 py-2 text-[13px] outline-none"
                      placeholder="邮箱地址"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={e => {setEmail(e.target.value);setCodeSent(false);setCode('')}}
                    />
                    <button disabled={sending || !email.trim()} className="btn-sys px-4 flex items-center gap-2" onClick={() => void doRequestCode()}>
                      <LogIn size={14} /> {codeSent ? '重新发送' : '发送登录邮件'}
                    </button>
                  </div>
                  <input className="w-full surface-2 rounded-ctrl px-3 py-2 text-[13px]" placeholder="首次加入其他家庭时填写邀请码（可选）" value={invitation} onChange={e=>setInvitation(e.target.value)}/>
                  <div className="seg w-full">
                    <button className={useLink?'active flex-1':'flex-1'} onClick={()=>{setUseLink(true);setCode('')}}>邮件链接</button>
                    <button className={!useLink?'active flex-1':'flex-1'} onClick={()=>{setUseLink(false);setCode('')}}>数字验证码</button>
                  </div>
                  <p className="text-xs leading-5 text-[var(--text-dim)]">
                    {codeSent && '邮件已发送。'}
                    {useLink ? '长按邮件中的 Log In 或 Confirm your mail，复制链接地址，回到这里粘贴。请勿先点开或转发。' : '如果邮件只有 Log In 或 Confirm your mail 按钮，说明这封信没有数字验证码。请切回「邮件链接」，长按按钮复制链接地址再粘贴。'}
                  </p>
                  <div className="flex gap-2">
                    <input
                      className="flex-1 surface-2 rounded-ctrl px-3 py-2 text-sm outline-none"
                      placeholder={useLink?'粘贴邮件中的链接':'数字验证码'}
                      type={useLink?'password':'text'}
                      inputMode={useLink?'text':'numeric'}
                      autoComplete={useLink?'off':'one-time-code'}
                      autoCapitalize="none" spellCheck={false}
                      maxLength={useLink?4096:10}
                      value={code}
                      onChange={e=>setCode(useLink?e.target.value:e.target.value.replace(/\D/g,''))}
                    />
                    <button disabled={sending || !email.trim() || (useLink?!code.trim():code.length<6)} className="btn-sys px-5" onClick={()=>void doVerifyCode()}>登录</button>
                  </div>
                </div>
              </>
            )}
          </>
        ) : (
          <div className="text-[12px]" style={{ color: 'var(--text-dim)' }}>
            当前为离线模式，数据保存在本机。<br />
            配置 Supabase URL 和 anon key 后可启用多设备同步。
          </div>
        )}
        <div className="mt-3 text-[12px]" style={{ color: 'var(--text-dim)' }}>
          同步状态：{app.syncState === 'running' ? '同步中…' : app.syncState === 'idle' ? (!userId ? '本机模式' : app.outboxCount ? '等待同步' : '已对齐') : app.syncState === 'offline' ? '离线' : app.syncState === 'unconfigured' ? '未配置' : '异常'}
          {userId && app.outboxCount > 0 && <span className="ml-2 text-[var(--orange)]">待推送 {app.outboxCount}</span>}
          {app.syncMessage && <div className="mt-1 break-words">{app.syncMessage}</div>}
        </div>
      </section>

      {/* 数据 */}
      <section className="surface-1 rounded-card divide-y" style={{ borderColor: 'var(--hairline)' }}>
        <button className="w-full flex items-center gap-3 px-4 py-3" onClick={() => void doExport()}>
          <Download size={16} style={{ color: 'var(--blue)' }} />
          <span className="text-[13px]">导出 CSV</span>
          <span className="flex-1" />
          <span className="text-[11px]" style={{ color: 'var(--text-dim)' }}>{app.stats.total} 件</span>
        </button>
        <button className="w-full flex items-center gap-3 px-4 py-3" onClick={() => void openTrash()}>
          <Trash2 size={16} style={{ color: 'var(--orange)' }} />
          <span className="text-[13px]">回收站</span>
        </button>
        <label className="flex items-center gap-3 px-4 py-3 text-[13px]">
          <input type="checkbox" checked={warning} onChange={e=>{localStorage.setItem('medicineWarning',e.target.checked?'1':'0');setWarning(e.target.checked);void app.reload()}} />
          药品提前 7 天提醒
        </label>
        {userId && userId===app.household?.owner_id && <div className="px-4 py-3 text-[13px]">
          <button className="flex items-center gap-3" onClick={async ()=>{
            if (!app.household) return
            try { setShareCode(await inviteMember(app.household.id)) } catch(e){alert(String(e))}
          }}><Users size={16}/>生成家庭邀请码</button>
          {shareCode && <div className="mt-3 space-y-2">
            <input className="w-full surface-2 p-2 rounded" readOnly value={shareCode} onFocus={e=>e.target.select()}/>
            <button className="btn-ghost" onClick={async()=>{try{await navigator.clipboard.writeText(shareCode);alert('已复制')}catch{alert('请长按邀请码复制')}}}>复制邀请码</button>
            <p className="text-xs text-[var(--text-dim)]">仅给可信家人。新账号首次登录时填入，可共同编辑全部库存。24 小时内限用一次，重新生成会使旧码失效。</p>
          </div>}
        </div>}
      </section>

      {/* 回收站列表 */}
      {trash && (
        <section>
          <div className="flex items-center justify-between mb-2">
            <span className="font-serif text-[16px]">回收站</span>
            <button className="text-[12px]" style={{ color: 'var(--text-dim)' }} onClick={() => setTrash(null)}>收起</button>
          </div>
          {trash.length === 0 ? (
            <div className="text-[12px]" style={{ color: 'var(--text-dim)' }}>近 30 天没有已删除的物品</div>
          ) : (
            <div className="surface-1 rounded-card">
              {trash.map(t => (
                <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] truncate">{t.name}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-dim)' }}>{t.property_name} · {t.room_name}</div>
                  </div>
                  <button className="text-[12px] text-[var(--blue)] flex items-center gap-1" onClick={async () => {
                    await restoreItems([t.id])
                    setTrash(await listTrash(app.household!.id))
                    await app.reload()
                    emitItemsChanged()
                  }}>
                    <RotateCcw size={12} /> 恢复
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="text-center text-[11px] pt-4 pb-safe" style={{ color: 'var(--text-dim)' }}>
        妈我东西呢 v{APP_VERSION} · 离线优先 · 自动同步
      </section>
    </div>
  )
}

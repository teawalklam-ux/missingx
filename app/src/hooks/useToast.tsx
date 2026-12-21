import { useEffect, useState } from 'react'

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null)
  const [undo, setUndo] = useState<(() => void) | null>(null)
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => { setMsg(null); setUndo(null) }, 3500)
    return () => clearTimeout(t)
  }, [msg])
  return {
    show: (m: string, undoFn?: () => void) => { setMsg(m); setUndo(() => undoFn ?? null) },
    node: msg ? (
      <div className="toast flex items-center gap-3">
        <span>{msg}</span>
        {undo && (
          <button className="text-[var(--blue)] font-medium" onClick={() => { undo(); setMsg(null); setUndo(null) }}>
            撤销
          </button>
        )}
      </div>
    ) : null,
  }
}

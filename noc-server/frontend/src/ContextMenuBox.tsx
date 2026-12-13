import { ReactNode, useLayoutEffect, useRef, useState } from 'react'

interface Props {
  x: number
  y: number
  minWidth?: number
  background?: string
  border?: string
  color?: string
  children: ReactNode
}

export function ContextMenuBox({
  x,
  y,
  minWidth = 200,
  background = 'var(--noc-panel, #0f172a)',
  border = '1px solid var(--noc-border, #334155)',
  color = 'var(--noc-text, #e2e8f0)',
  children
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const pad = 8
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad))
    const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad))
    setPos({ left, top })
  }, [x, y, children])

  return (
    <div
      ref={ref}
      style={{
        position: 'fixed',
        left: pos.left,
        top: pos.top,
        background,
        border,
        borderRadius: 8,
        padding: 4,
        minWidth,
        maxHeight: 'calc(100vh - 16px)',
        overflowY: 'auto',
        zIndex: 250,
        boxShadow: '0 12px 32px rgba(0,0,0,0.58)',
        fontSize: 12,
        color
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  )
}

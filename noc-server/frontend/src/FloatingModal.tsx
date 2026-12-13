import { ReactNode, useRef, useState } from 'react'

interface Props {
  title: string
  titleColor?: string
  initialWidth?: number
  initialHeight?: number
  minWidth?: number
  minHeight?: number
  zIndex?: number
  minimizedBottom?: number
  minimizedLeft?: number
  initialMaximized?: boolean
  headerExtra?: ReactNode
  onClose: () => void
  children: ReactNode
}

export function FloatingModal({
  title,
  titleColor = '#38bdf8',
  initialWidth = 720,
  initialHeight = 560,
  minWidth = 360,
  minHeight = 260,
  zIndex = 135,
  minimizedBottom = 16,
  minimizedLeft = 16,
  initialMaximized = false,
  headerExtra,
  onClose,
  children
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [minimized, setMinimized] = useState(false)
  const [maximized, setMaximized] = useState(initialMaximized)
  const [size, setSize] = useState<{ w: number; h: number }>(() => ({
    w: Math.min(initialWidth, window.innerWidth - 24),
    h: Math.min(initialHeight, window.innerHeight - 24)
  }))
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.max(12, Math.round((window.innerWidth - Math.min(initialWidth, window.innerWidth - 24)) / 2)),
    y: Math.max(12, Math.round((window.innerHeight - Math.min(initialHeight, window.innerHeight - 24)) / 2))
  }))

  if (minimized) {
    return (
      <div
        style={{
          position: 'fixed',
          bottom: minimizedBottom,
          left: minimizedLeft,
          zIndex,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 8,
          padding: '6px 12px',
          boxShadow: '0 10px 28px rgba(0,0,0,0.6)',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
      >
        <span style={{ color: titleColor, fontWeight: 600 }}>{title}</span>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          style={{
            background: 'var(--noc-input, #1e293b)',
            color: 'var(--noc-text, #e2e8f0)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 4,
            padding: '2px 8px',
            fontSize: 11,
            cursor: 'pointer'
          }}
        >
          Restaurar
        </button>
        <button
          type="button"
          onClick={onClose}
          style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 14 }}
        >
          ✕
        </button>
      </div>
    )
  }

  return (
    <div
      ref={boxRef}
      style={
        maximized
          ? {
              position: 'fixed',
              inset: 12,
              zIndex,
              background: 'var(--noc-panel, #0b1220)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              color: 'var(--noc-text, #e2e8f0)',
              fontSize: 12,
              boxShadow: '0 24px 64px rgba(0,0,0,0.75)',
              overflow: 'hidden'
            }
          : {
              position: 'fixed',
              left: pos.x,
              top: pos.y,
              width: size.w,
              height: size.h,
              minWidth,
              minHeight,
              maxWidth: '98vw',
              maxHeight: '96vh',
              zIndex,
              background: 'var(--noc-panel, #0b1220)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              color: 'var(--noc-text, #e2e8f0)',
              fontSize: 12,
              boxShadow: '0 24px 64px rgba(0,0,0,0.75)',
              resize: 'both',
              overflow: 'hidden'
            }
      }
      onClick={(e) => e.stopPropagation()}
    >
      <div
        onMouseDown={(e) => {
          if (maximized || e.button !== 0 || (e.target as HTMLElement).closest('button,input,select,a')) return
          e.preventDefault()
          const sx = e.clientX
          const sy = e.clientY
          const ox = pos.x
          const oy = pos.y
          const onMove = (ev: MouseEvent) => {
            setPos({
              x: Math.max(0, Math.min(window.innerWidth - 220, ox + (ev.clientX - sx))),
              y: Math.max(0, Math.min(window.innerHeight - 80, oy + (ev.clientY - sy)))
            })
          }
          const onUp = () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            if (boxRef.current) {
              const r = boxRef.current.getBoundingClientRect()
              setSize({ w: r.width, h: r.height })
            }
          }
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
        }}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: 'var(--noc-header, #0f172a)',
          borderBottom: '1px solid var(--noc-border, #1e293b)',
          cursor: maximized ? 'default' : 'grab',
          userSelect: 'none',
          flexShrink: 0
        }}
      >
        <strong style={{ fontSize: 14, color: titleColor, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {title}
        </strong>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {headerExtra}
          <button
            type="button"
            title="Minimizar"
            onClick={() => setMinimized(true)}
            style={{
              background: 'transparent',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 4,
              color: '#cbd5e1',
              cursor: 'pointer',
              fontSize: 11,
              padding: '2px 7px'
            }}
          >
            ─
          </button>
          <button
            type="button"
            title={maximized ? 'Restaurar tamanho' : 'Maximizar'}
            onClick={() => setMaximized((v) => !v)}
            style={{
              background: 'transparent',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 4,
              color: '#38bdf8',
              cursor: 'pointer',
              fontSize: 11,
              padding: '2px 7px'
            }}
          >
            {maximized ? '🗗' : '⛶'}
          </button>
          <button
            type="button"
            title="Fechar"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16, padding: '0 4px' }}
          >
            ✕
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14, display: 'flex', flexDirection: 'column' }}>
        {children}
      </div>
    </div>
  )
}

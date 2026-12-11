import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

export interface SshSessionItem {
  key: string
  deviceId: number
  deviceName: string
  protocol?: 'ssh' | 'telnet'
}

interface Props {
  username?: string
  sessions: SshSessionItem[]
  activeKey: string
  onSelectSession: (key: string) => void
  onCloseSession: (key: string) => void
  onCloseAll: () => void
}

function SshSessionPane({
  session,
  active,
  maximized,
  sizeKey,
  onStatusChange
}: {
  session: SshSessionItem
  active: boolean
  maximized: boolean
  sizeKey: string
  onStatusChange: (key: string, status: string) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const termRef = useRef<Terminal | null>(null)

  useEffect(() => {
    if (!containerRef.current) return

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      theme: {
        background: '#020617',
        foreground: '#e2e8f0',
        cursor: '#38bdf8',
        selectionBackground: '#1d4ed8'
      }
    })
    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.open(containerRef.current)
    fitAddon.fit()
    term.focus()
    fitRef.current = fitAddon
    termRef.current = term

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsPath = (session.protocol || 'ssh') === 'telnet' ? 'telnet-ws' : 'ssh-ws'
    const ws = new WebSocket(`${proto}//${window.location.host}/api/devices/${session.deviceId}/${wsPath}`)

    ws.onopen = () => onStatusChange(session.key, 'Conectado')
    ws.onclose = () => {
      onStatusChange(session.key, 'Desconectado')
      term.write('\r\n\x1b[33m[Conexão encerrada]\x1b[0m\r\n')
    }
    ws.onerror = () => onStatusChange(session.key, 'Erro de conexão')
    ws.onmessage = (ev) => {
      term.write(String(ev.data))
    }

    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type === 'keydown' && ev.ctrlKey && ev.key.toLowerCase() === 'c' && term.hasSelection()) {
        navigator.clipboard?.writeText(term.getSelection()).catch(() => {})
        return false
      }
      return true
    })

    const onDataDisp = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data)
      }
    })

    const onResize = () => fitAddon.fit()
    window.addEventListener('resize', onResize)

    return () => {
      window.removeEventListener('resize', onResize)
      onDataDisp.dispose()
      ws.close()
      term.dispose()
    }
  }, [session.deviceId, session.key])

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => {
      try {
        fitRef.current?.fit()
        termRef.current?.focus()
      } catch {
        // ignore
      }
    }, 40)
    return () => window.clearTimeout(timer)
  }, [active, maximized, sizeKey])

  return (
    <div
      ref={containerRef}
      style={{
        flex: 1,
        padding: 8,
        overflow: 'hidden',
        userSelect: 'text',
        display: active ? 'block' : 'none'
      }}
    />
  )
}

export function SshTerminalModal({ username, sessions, activeKey, onSelectSession, onCloseSession, onCloseAll }: Props) {
  const storageKey = username ? `noc_ssh_size:${username}` : 'noc_ssh_size'
  const [maximized, setMaximized] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [statuses, setStatuses] = useState<Record<string, string>>({})
  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    try {
      const raw = localStorage.getItem(storageKey) || localStorage.getItem('noc_ssh_size')
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.width >= 420 && parsed?.height >= 260) {
          return {
            width: Math.min(parsed.width, window.innerWidth - 20),
            height: Math.min(parsed.height, window.innerHeight - 20)
          }
        }
      }
    } catch {
      // ignore
    }
    return {
      width: Math.min(840, Math.round(window.innerWidth * 0.94)),
      height: Math.min(520, Math.round(window.innerHeight * 0.84))
    }
  })
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.max(20, Math.round((window.innerWidth - Math.min(840, window.innerWidth * 0.94)) / 2)),
    y: Math.max(20, Math.round((window.innerHeight - Math.min(520, window.innerHeight * 0.84)) / 2))
  }))

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.width >= 420 && parsed?.height >= 260) {
          setSize({
            width: Math.min(parsed.width, window.innerWidth - 20),
            height: Math.min(parsed.height, window.innerHeight - 20)
          })
        }
      }
    } catch {
      // ignore
    }
  }, [storageKey])

  if (sessions.length === 0) return null
  const activeSession = sessions.find((s) => s.key === activeKey) || sessions[0]
  const activeStatus = statuses[activeSession.key] || 'Conectando...'

  const startResize = (e: React.MouseEvent) => {
    if (maximized || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startY = e.clientY
    const origW = size.width
    const origH = size.height
    let latest = size
    const onMove = (ev: MouseEvent) => {
      latest = {
        width: Math.max(420, Math.min(window.innerWidth - pos.x - 8, origW + (ev.clientX - startX))),
        height: Math.max(260, Math.min(window.innerHeight - pos.y - 8, origH + (ev.clientY - startY)))
      }
      setSize(latest)
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      try {
        localStorage.setItem(storageKey, JSON.stringify(latest))
        localStorage.setItem('noc_ssh_size', JSON.stringify(latest))
      } catch {
        // ignore
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const startDrag = (e: React.MouseEvent) => {
    if (maximized || e.button !== 0) return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const origX = pos.x
    const origY = pos.y
    const onMove = (ev: MouseEvent) => {
      setPos({
        x: Math.max(0, Math.min(window.innerWidth - 220, origX + (ev.clientX - startX))),
        y: Math.max(0, Math.min(window.innerHeight - 80, origY + (ev.clientY - startY)))
      })
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return (
    <div
      style={
        minimized
          ? {
              position: 'fixed',
              bottom: 16,
              left: 16,
              zIndex: 140,
              background: '#0b1220',
              border: '1px solid #334155',
              borderRadius: 8,
              padding: '6px 10px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
              color: '#e2e8f0',
              fontSize: 12
            }
          : maximized
          ? {
              position: 'fixed',
              inset: 8,
              background: '#020617',
              border: '1px solid #38bdf8',
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              zIndex: 140,
              boxShadow: '0 24px 60px rgba(0,0,0,0.7)',
              userSelect: 'text'
            }
          : {
              position: 'fixed',
              left: pos.x,
              top: pos.y,
              width: size.width,
              maxWidth: '98vw',
              height: size.height,
              maxHeight: '94vh',
              background: '#020617',
              border: '1px solid #334155',
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              zIndex: 140,
              boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
              userSelect: 'text'
            }
      }
    >
      <div
        onMouseDown={startDrag}
        style={{
          padding: '8px 12px',
          background: '#091122',
          borderBottom: '1px solid #1e293b',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 12,
          cursor: maximized ? 'default' : 'grab',
          userSelect: 'none'
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <strong style={{ color: (activeSession.protocol || 'ssh') === 'telnet' ? '#fde047' : '#86efac' }}>
            {(activeSession.protocol || 'ssh') === 'telnet' ? '📟 Telnet Web' : '💻 SSH Web'}
          </strong>
          <span style={{ color: '#e2e8f0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            — {activeSession.deviceName}
          </span>
          <span style={{ color: activeStatus === 'Conectado' ? '#4ade80' : '#94a3b8', fontSize: 11 }}>
            ({activeStatus})
          </span>
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} onMouseDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            title={minimized ? 'Restaurar terminal' : 'Minimizar terminal'}
            style={{
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 5,
              color: '#cbd5e1',
              cursor: 'pointer',
              padding: '2px 8px',
              fontSize: 12
            }}
          >
            {minimized ? '🗖 Restaurar' : '─'}
          </button>
          {!minimized && (
            <button
              type="button"
              onClick={() => setMaximized((v) => !v)}
              title={maximized ? 'Restaurar tamanho' : 'Maximizar na tela'}
              style={{
                background: '#1e293b',
                border: '1px solid #334155',
                borderRadius: 5,
                color: '#38bdf8',
                cursor: 'pointer',
                padding: '2px 8px',
                fontSize: 12
              }}
            >
              {maximized ? '🗗 Restaurar' : '⛶ Maximizar'}
            </button>
          )}
          <button
            type="button"
            onClick={onCloseAll}
            title="Fechar todas as sessões de terminal"
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 15, padding: '0 4px' }}
          >
            ✕
          </button>
        </div>
      </div>

      {!minimized && (maximized || sessions.length > 1) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '5px 8px',
            background: '#060c1a',
            borderBottom: '1px solid #1e293b',
            overflowX: 'auto'
          }}
        >
          {sessions.map((s) => {
            const isActive = s.key === activeSession.key
            const st = statuses[s.key] || 'Conectando...'
            return (
              <div
                key={s.key}
                onClick={() => onSelectSession(s.key)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '3px 9px',
                  borderRadius: 6,
                  fontSize: 11,
                  cursor: 'pointer',
                  background: isActive ? '#1e293b' : 'transparent',
                  border: `1px solid ${isActive ? '#38bdf8' : '#1e293b'}`,
                  color: isActive ? '#f8fafc' : '#94a3b8',
                  flexShrink: 0
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: st === 'Conectado' ? '#22c55e' : st === 'Desconectado' ? '#f59e0b' : '#38bdf8'
                  }}
                />
                <span>{s.deviceName}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onCloseSession(s.key)
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    fontSize: 11,
                    padding: 0,
                    lineHeight: 1
                  }}
                  title="Fechar aba"
                >
                  ×
                </button>
              </div>
            )
          })}
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, display: minimized ? 'none' : 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {sessions.map((s) => (
          <SshSessionPane
            key={s.key}
            session={s}
            active={!minimized && s.key === activeSession.key}
            maximized={maximized}
            sizeKey={`${size.width}x${size.height}`}
            onStatusChange={(k, st) => setStatuses((prev) => ({ ...prev, [k]: st }))}
          />
        ))}
      </div>

      {!maximized && !minimized && (
        <div
          onMouseDown={startResize}
          title="Arraste para redimensionar o terminal"
          style={{
            position: 'absolute',
            right: 2,
            bottom: 2,
            width: 14,
            height: 14,
            cursor: 'nwse-resize',
            background: 'linear-gradient(135deg, transparent 50%, #38bdf8 50%)',
            borderBottomRightRadius: 8,
            opacity: 0.75
          }}
        />
      )}
    </div>
  )
}

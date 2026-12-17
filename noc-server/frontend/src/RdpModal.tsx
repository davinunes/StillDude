import { useCallback, useEffect, useRef, useState } from 'react'
// @ts-ignore - guacamole-common-js não possui tipos oficiais completos
import Guacamole from 'guacamole-common-js'
import { FloatingModal } from './FloatingModal'

interface Props {
  deviceId: number
  deviceName: string
  deviceIp: string
  onClose: () => void
}

const GUAC_STATE_LABELS: Record<number, string> = {
  0: 'Iniciando...',
  1: 'Conectando...',
  2: 'Aguardando sessão RDP...',
  3: 'Conectado',
  4: 'Desconectando...',
  5: 'Desconectado'
}

export function RdpModal({ deviceId, deviceName, deviceIp, onClose }: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const clientRef = useRef<any>(null)
  const [status, setStatus] = useState<string>('Conectando...')
  const [stateCode, setStateCode] = useState<number>(1)
  const [errorMsg, setErrorMsg] = useState<string>('')
  const [showCreds, setShowCreds] = useState<boolean>(false)
  const [port, setPort] = useState<string>('3389')
  const [username, setUsername] = useState<string>('')
  const [password, setPassword] = useState<string>('')
  const [domain, setDomain] = useState<string>('')
  const [connSeq, setConnSeq] = useState<number>(0)

  const connectRdp = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return

    if (clientRef.current) {
      try { clientRef.current.disconnect() } catch { /* ignore */ }
      clientRef.current = null
    }
    stage.innerHTML = ''
    setErrorMsg('')
    setStateCode(1)
    setStatus('Conectando...')

    const rect = stage.getBoundingClientRect()
    const w = Math.max(640, Math.round(rect.width || 1100))
    const h = Math.max(400, Math.round(rect.height || 660))

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const params = new URLSearchParams({
      width: String(w),
      height: String(h),
      dpi: '96',
      port: port.trim() || '3389'
    })
    if (username.trim()) params.set('username', username.trim())
    if (password) params.set('password', password)
    if (domain.trim()) params.set('domain', domain.trim())

    const wsUrl = `${proto}//${window.location.host}/api/devices/${deviceId}/rdp-ws?${params.toString()}`
    const tunnel = new Guacamole.WebSocketTunnel(wsUrl)
    const client = new Guacamole.Client(tunnel)
    clientRef.current = client

    const displayEl = client.getDisplay().getElement()
    displayEl.style.margin = 'auto'
    displayEl.style.outline = 'none'
    stage.appendChild(displayEl)

    client.onstatechange = (st: number) => {
      setStateCode(st)
      setStatus(GUAC_STATE_LABELS[st] || `Estado ${st}`)
    }

    client.onerror = (err: { code?: number; message?: string }) => {
      setErrorMsg(err?.message || `Erro RDP (código ${err?.code ?? 'desconhecido'})`)
    }

    tunnel.onerror = (err: { code?: number; message?: string }) => {
      setErrorMsg(err?.message || `Falha no túnel WebSocket (código ${err?.code ?? 'desconhecido'})`)
    }

    const updateScale = () => {
      const disp = client.getDisplay()
      const dw = disp.getWidth()
      const dh = disp.getHeight()
      if (!dw || !dh || !stage) return
      const sr = stage.getBoundingClientRect()
      if (!sr.width || !sr.height) return
      const scale = Math.min(sr.width / dw, sr.height / dh, 1)
      disp.scale(scale)
    }

    client.getDisplay().onresize = () => {
      updateScale()
    }

    // Mouse
    const mouse = new Guacamole.Mouse(displayEl)
    mouse.onmousedown = mouse.onmouseup = mouse.onmousemove = (ms: any) => {
      if (ms.type === 'mousedown') {
        stage.focus()
      }
      client.sendMouseState(ms)
    }

    // Teclado preso apenas ao stage (não rouba foco de inputs do modal)
    const keyboard = new Guacamole.Keyboard(stage)
    keyboard.onkeydown = (keysym: number) => {
      if (showCreds) return true
      client.sendKeyEvent(1, keysym)
      return false
    }
    keyboard.onkeyup = (keysym: number) => {
      if (showCreds) return
      client.sendKeyEvent(0, keysym)
    }

    let resizeTimer: number | null = null
    const ro = new ResizeObserver((entries) => {
      updateScale()
      if (resizeTimer) window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(() => {
        const cr = entries[0]?.contentRect
        if (!cr || cr.width < 320 || cr.height < 240) return
        try {
          client.sendSize(Math.round(cr.width), Math.round(cr.height))
        } catch { /* ignore */ }
      }, 280)
    })
    ro.observe(stage)

    client.connect()

    return () => {
      if (resizeTimer) window.clearTimeout(resizeTimer)
      ro.disconnect()
      keyboard.reset()
      try { client.disconnect() } catch { /* ignore */ }
    }
  }, [deviceId, port, username, password, domain, connSeq, showCreds])

  useEffect(() => {
    const cleanup = connectRdp()
    return () => {
      if (cleanup) cleanup()
    }
  }, [connectRdp])

  const sendCtrlAltDel = () => {
    const c = clientRef.current
    if (!c) return
    const CTRL = 0xffe3
    const ALT = 0xffe9
    const DEL = 0xffff
    c.sendKeyEvent(1, CTRL)
    c.sendKeyEvent(1, ALT)
    c.sendKeyEvent(1, DEL)
    c.sendKeyEvent(0, DEL)
    c.sendKeyEvent(0, ALT)
    c.sendKeyEvent(0, CTRL)
    stageRef.current?.focus()
  }

  return (
    <FloatingModal
      title={`🖥️ RDP — ${deviceName} (${deviceIp})`}
      titleColor="#38bdf8"
      initialWidth={1120}
      initialHeight={720}
      minWidth={560}
      minHeight={400}
      zIndex={150}
      onClose={onClose}
      headerExtra={
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              fontSize: 11,
              padding: '2px 8px',
              borderRadius: 999,
              background: stateCode === 3 ? 'rgba(34,197,94,0.18)' : 'rgba(56,189,248,0.15)',
              color: stateCode === 3 ? '#4ade80' : '#38bdf8',
              border: `1px solid ${stateCode === 3 ? '#22c55e55' : '#38bdf844'}`
            }}
          >
            {status}
          </span>
          <button
            type="button"
            onClick={sendCtrlAltDel}
            disabled={stateCode !== 3}
            title="Enviar Ctrl+Alt+Del"
            style={{
              background: 'var(--noc-input, #1e293b)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 5,
              padding: '3px 8px',
              fontSize: 11,
              cursor: stateCode === 3 ? 'pointer' : 'not-allowed',
              opacity: stateCode === 3 ? 1 : 0.5
            }}
          >
            Ctrl+Alt+Del
          </button>
          <button
            type="button"
            onClick={() => setShowCreds((v) => !v)}
            style={{
              background: showCreds ? '#1d4ed8' : 'var(--noc-input, #1e293b)',
              color: showCreds ? '#fff' : 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 5,
              padding: '3px 8px',
              fontSize: 11,
              cursor: 'pointer'
            }}
          >
            🔑 Credenciais
          </button>
          <button
            type="button"
            onClick={() => setConnSeq((n) => n + 1)}
            style={{
              background: 'var(--noc-input, #1e293b)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 5,
              padding: '3px 8px',
              fontSize: 11,
              cursor: 'pointer'
            }}
          >
            🔄 Reconectar
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#020617', position: 'relative' }}>
        {showCreds && (
          <div
            style={{
              padding: '10px 14px',
              background: 'var(--noc-panel, #0f172a)',
              borderBottom: '1px solid var(--noc-border, #334155)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              alignItems: 'center',
              fontSize: 12
            }}
          >
            <input
              type="text"
              placeholder="Porta (3389)"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              style={{ width: 88, background: 'var(--noc-input, #1e293b)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px' }}
            />
            <input
              type="text"
              placeholder="Usuário (vazio = cofre)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              style={{ width: 170, background: 'var(--noc-input, #1e293b)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px' }}
            />
            <input
              type="password"
              placeholder="Senha (vazio = cofre)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ width: 170, background: 'var(--noc-input, #1e293b)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px' }}
            />
            <input
              type="text"
              placeholder="Domínio (opcional)"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              style={{ width: 140, background: 'var(--noc-input, #1e293b)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px' }}
            />
            <button
              type="button"
              onClick={() => {
                setShowCreds(false)
                setConnSeq((n) => n + 1)
              }}
              style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}
            >
              Conectar
            </button>
          </div>
        )}

        {errorMsg && (
          <div style={{ padding: '8px 14px', background: 'rgba(239,68,68,0.15)', color: '#fca5a5', borderBottom: '1px solid rgba(239,68,68,0.35)', fontSize: 12 }}>
            ⚠️ {errorMsg}
          </div>
        )}

        <div
          ref={stageRef}
          tabIndex={0}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            outline: 'none',
            cursor: 'default'
          }}
        />
      </div>
    </FloatingModal>
  )
}

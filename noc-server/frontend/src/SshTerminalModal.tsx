import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

interface Props {
  deviceId: number
  deviceName: string
  onClose: () => void
}

export function SshTerminalModal({ deviceId, deviceName, onClose }: Props) {
  const [status, setStatus] = useState('Conectando...')
  const containerRef = useRef<HTMLDivElement>(null)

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

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${proto}//${window.location.host}/api/devices/${deviceId}/ssh-ws`)

    ws.onopen = () => setStatus('Conectado')
    ws.onclose = () => {
      setStatus('Desconectado')
      term.write('\r\n\x1b[33m[Conexão encerrada]\x1b[0m\r\n')
    }
    ws.onerror = () => setStatus('Erro de conexão')
    ws.onmessage = (ev) => {
      term.write(String(ev.data))
    }

    // Copiar com Ctrl+C se houver texto selecionado; senão envia SIGINT (\x03)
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
  }, [deviceId])

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 75, userSelect: 'text' }}
      onClick={onClose}
    >
      <div
        style={{ background: '#020617', border: '1px solid #334155', borderRadius: 10, width: 820, maxWidth: '95vw', height: 520, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '8px 14px', background: '#091122', borderBottom: '1px solid #1e293b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
          <span>
            <strong style={{ color: '#86efac' }}>SSH Web</strong> — {deviceName} <span style={{ color: '#64748b', marginLeft: 8 }}>({status})</span>
          </span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 15 }}>✕</button>
        </div>
        <div ref={containerRef} style={{ flex: 1, padding: 8, overflow: 'hidden', userSelect: 'text' }} />
      </div>
    </div>
  )
}
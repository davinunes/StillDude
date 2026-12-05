import { useEffect, useRef, useState } from 'react'

interface Props {
  deviceId: number
  deviceName: string
  onClose: () => void
}

// Remove sequências ANSI básicas para manter o console Web legível sem dependências pesadas
function stripAnsi(str: string): string {
  return str.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
}

export function SshTerminalModal({ deviceId, deviceName, onClose }: Props) {
  const [output, setOutput] = useState('')
  const [status, setStatus] = useState('Conectando...')
  const wsRef = useRef<WebSocket | null>(null)
  const preRef = useRef<HTMLPreElement>(null)

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${proto}//${window.location.host}/api/devices/${deviceId}/ssh-ws`)
    wsRef.current = ws

    ws.onopen = () => setStatus('Conectado')
    ws.onclose = () => setStatus('Desconectado')
    ws.onerror = () => setStatus('Erro de conexão')
    ws.onmessage = (ev) => {
      setOutput((prev) => (prev + stripAnsi(String(ev.data))).slice(-16000))
    }

    return () => ws.close()
  }, [deviceId])

  useEffect(() => {
    if (preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight
    }
  }, [output])

  const sendKey = (e: React.KeyboardEvent) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return
    if (e.key === 'Enter') {
      e.preventDefault()
      wsRef.current.send('\r')
    } else if (e.key === 'Backspace') {
      e.preventDefault()
      wsRef.current.send('\x7f')
    } else if (e.key === 'Tab') {
      e.preventDefault()
      wsRef.current.send('\t')
    } else if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      e.preventDefault()
      wsRef.current.send('\x03')
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      wsRef.current.send(e.key)
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 75 }} onClick={onClose}>
      <div style={{ background: '#020617', border: '1px solid #334155', borderRadius: 10, width: 740, maxWidth: '94vw', height: 480, display: 'flex', flexDirection: 'column', overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: '8px 14px', background: '#091122', borderBottom: '1px solid #1e293b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
          <span>
            <strong style={{ color: '#86efac' }}>SSH Web</strong> — {deviceName} <span style={{ color: '#64748b', marginLeft: 8 }}>({status})</span>
          </span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 15 }}>✕</button>
        </div>
        <pre
          ref={preRef}
          tabIndex={0}
          onKeyDown={sendKey}
          style={{
            flex: 1,
            margin: 0,
            padding: 12,
            overflowY: 'auto',
            color: '#e2e8f0',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: 12,
            lineHeight: 1.4,
            outline: 'none',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word'
          }}
        >
          {output || 'Aguardando resposta SSH... (clique aqui e digite após conectar)'}
        </pre>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { FloatingModal } from './FloatingModal'

export function WinboxModal({
  deviceId,
  deviceName,
  deviceIp,
  onClose,
}: {
  deviceId: number
  deviceName: string
  deviceIp: string
  onClose: () => void
}) {
  const [vncUrl, setVncUrl] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [launching, setLaunching] = useState(true)

  const initW = Math.min(1360, Math.round(window.innerWidth * 0.9))
  const initH = Math.min(820, Math.round(window.innerHeight * 0.86))

  const launch = () => {
    setLaunching(true)
    setErr(null)
    const theme = localStorage.getItem('noc_theme') === 'light' ? 'light' : 'dark'
    fetch(`/api/devices/${deviceId}/winbox-launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        width: Math.max(480, initW - 28),
        height: Math.max(360, initH - 64),
        theme,
      }),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`)
        return d
      })
      .then((d) => {
        setVncUrl(d.vnc_url || '/winbox-web/vnc.html?autoconnect=1&resize=remote&reconnect=1&path=winbox-web/websockify')
      })
      .catch((e: unknown) => {
        setErr(e instanceof Error ? e.message : 'Falha ao iniciar WinBox v4 Web')
      })
      .finally(() => setLaunching(false))
  }

  useEffect(() => {
    launch()
  }, [deviceId])

  return (
    <FloatingModal
      title={`🖥️ WinBox v4 Web — ${deviceName} (${deviceIp})`}
      titleColor="#93c5fd"
      initialWidth={initW}
      initialHeight={initH}
      minWidth={520}
      minHeight={360}
      zIndex={150}
      minimizedBottom={16}
      minimizedLeft={16}
      onClose={onClose}
      headerExtra={
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={launch}
            style={{
              background: '#1e293b',
              color: '#93c5fd',
              border: '1px solid #334155',
              borderRadius: 5,
              padding: '2px 8px',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            ↻ Reconectar
          </button>
          {vncUrl && (
            <a
              href={vncUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                background: '#1e293b',
                color: '#cbd5e1',
                border: '1px solid #334155',
                borderRadius: 5,
                padding: '2px 8px',
                fontSize: 11,
                textDecoration: 'none',
              }}
            >
              ↗ Aba
            </a>
          )}
        </div>
      }
    >
      <div style={{ flex: 1, minHeight: 0, position: 'relative', background: '#020617', borderRadius: 6, overflow: 'hidden' }}>
        {launching && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#93c5fd',
              fontSize: 13,
            }}
          >
            ⏳ Iniciando WinBox v4 para sua sessão...
          </div>
        )}
        {err && !launching && (
          <div style={{ padding: 24, color: '#fca5a5', fontSize: 13 }}>
            <strong>Erro:</strong> {err}
          </div>
        )}
        {vncUrl && !launching && !err && (
          <iframe
            title={`WinBox ${deviceName}`}
            src={vncUrl}
            style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
          />
        )}
      </div>
    </FloatingModal>
  )
}

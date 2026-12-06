import { useEffect, useState } from 'react'

export function BrowserModal({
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
  const [targetUrl, setTargetUrl] = useState<string>('')
  const [err, setErr] = useState<string | null>(null)
  const [launching, setLaunching] = useState(true)

  const launch = () => {
    setLaunching(true)
    setErr(null)
    fetch(`/api/devices/${deviceId}/browser-launch`, { method: 'POST' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`)
        return d
      })
      .then((d) => {
        if (d.target_url) setTargetUrl(d.target_url)
        setVncUrl(d.vnc_url || '/browser-web/vnc.html?autoconnect=1&resize=scale&reconnect=1&path=browser-web/websockify')
      })
      .catch((e: unknown) => {
        setErr(e instanceof Error ? e.message : 'Falha ao iniciar Navegador Remoto')
      })
      .finally(() => setLaunching(false))
  }

  useEffect(() => {
    launch()
  }, [deviceId])

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1300,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '92vw',
          height: '88vh',
          background: '#090d1a',
          border: '1px solid #334155',
          borderRadius: 10,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 60px rgba(0,0,0,0.65)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 14px',
            background: '#0f172a',
            borderBottom: '1px solid #1e293b',
            color: '#e2e8f0',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <strong style={{ color: '#22d3ee' }}>🌐 Navegador Remoto (Chrome)</strong>
            <span>
              {deviceName} <span style={{ color: '#94a3b8' }}>({targetUrl || deviceIp})</span>
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={launch}
              style={{
                background: '#1e293b',
                color: '#93c5fd',
                border: '1px solid #334155',
                borderRadius: 5,
                padding: '4px 10px',
                fontSize: 11.5,
                cursor: 'pointer',
              }}
            >
              ↻ Recarregar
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
                  padding: '4px 10px',
                  fontSize: 11.5,
                  textDecoration: 'none',
                }}
              >
                ↗ Nova Aba
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              style={{
                background: '#3f151d',
                color: '#fca5a5',
                border: '1px solid #7f1d1d',
                borderRadius: 5,
                padding: '4px 10px',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              ✕ Fechar
            </button>
          </div>
        </div>

        <div style={{ flex: 1, position: 'relative', background: '#020617' }}>
          {launching && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#94a3b8',
                fontSize: 13,
              }}
            >
              Iniciando Chrome no sidecar para acessar {deviceIp}...
            </div>
          )}
          {err && (
            <div style={{ padding: 24, color: '#f87171', fontSize: 13 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Não foi possível iniciar o Navegador Remoto</div>
              <div>{err}</div>
              <div style={{ marginTop: 8, color: '#94a3b8', fontSize: 12 }}>
                Verifique se o container sidecar <code>browser-web</code> está em execução.
              </div>
            </div>
          )}
          {!launching && !err && vncUrl && (
            <iframe
              title={`Browser Web - ${deviceName}`}
              src={vncUrl}
              style={{ width: '100%', height: '100%', border: 'none' }}
              allow="clipboard-read; clipboard-write"
            />
          )}
        </div>
      </div>
    </div>
  )
}

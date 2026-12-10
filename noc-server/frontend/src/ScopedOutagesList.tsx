import { useEffect, useState } from 'react'

interface OutageItem {
  id: number
  device_id: number
  device_name: string
  device_ip: string
  started_at: number
  ended_at: number
  duration_s: number
  reason: string
}

interface Props {
  deviceId?: number
  mapId?: number
}

function fmtDate(ts: number): string {
  if (!ts) return '—'
  return new Date(ts * 1000).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function fmtDuration(sec: number): string {
  if (!sec || sec < 0) return '0s'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

export function ScopedOutagesList({ deviceId, mapId }: Props) {
  const [items, setItems] = useState<OutageItem[]>([])
  const [loading, setLoading] = useState(true)
  const [showResolved, setShowResolved] = useState(false)

  useEffect(() => {
    setLoading(true)
    const params = new URLSearchParams()
    params.set('status', showResolved ? 'all' : 'active')
    params.set('limit', '200')
    if (deviceId) params.set('device_id', String(deviceId))
    if (mapId) params.set('map_id', String(mapId))
    fetch(`/api/outages?${params.toString()}`)
      .then((r) => r.json())
      .then((list) => setItems(Array.isArray(list) ? list : []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false))
  }, [deviceId, mapId, showResolved])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>
          {loading ? 'Carregando alarmes...' : `${items.length} registro(s)`}
        </span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, cursor: 'pointer' }}>
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />
          <span>Mostrar resolvidos</span>
        </label>
      </div>

      {!loading && items.length === 0 ? (
        <div style={{ padding: 14, textAlign: 'center', borderRadius: 6, background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', color: '#4ade80', fontSize: 11.5 }}>
          {showResolved ? 'Nenhum histórico de alarme encontrado.' : '🟢 Nenhum alarme DOWN ativo.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 320, overflowY: 'auto' }}>
          {items.map((it) => {
            const isActive = it.ended_at === 0
            return (
              <div
                key={it.id}
                style={{
                  padding: '7px 9px',
                  borderRadius: 6,
                  background: 'var(--noc-input, #0f172a)',
                  border: `1px solid ${isActive ? '#ef4444' : 'var(--noc-border, #334155)'}`,
                  fontSize: 11
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ color: isActive ? '#fca5a5' : 'var(--noc-text, #e2e8f0)' }}>
                    {isActive ? '🔴 DOWN' : '✅ Resolvido'} {!deviceId ? `· ${it.device_name}` : ''}
                  </strong>
                  <span style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }}>{fmtDuration(it.duration_s)}</span>
                </div>
                {!deviceId && it.device_ip && (
                  <div style={{ fontSize: 10, color: '#38bdf8', marginTop: 1 }}>{it.device_ip}</div>
                )}
                <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)', marginTop: 2 }}>
                  Início: {fmtDate(it.started_at)} {it.ended_at > 0 ? `· Fim: ${fmtDate(it.ended_at)}` : ''}
                </div>
                {it.reason && (
                  <div style={{ fontSize: 10.5, color: 'var(--noc-text, #cbd5e1)', marginTop: 2 }}>{it.reason}</div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { FloatingModal } from './FloatingModal'

interface OutageItem {
  id: number
  device_id: number
  device_name: string
  device_ip: string
  device_type: string
  started_at: number
  ended_at: number
  duration_s: number
  reason: string
}

interface Props {
  onClose: () => void
  onSelectDevice: (deviceId: number) => void
}

function fmtDate(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts * 1000)
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function fmtDuration(sec: number): string {
  if (!sec || sec < 0) return '0s'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m ${s}s`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

export function OutagesModal({ onClose, onSelectDevice }: Props) {
  const [items, setItems] = useState<OutageItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | 'active' | 'resolved'>('active')
  const [search, setSearch] = useState('')

  const loadOutages = (st = filter) => {
    setLoading(true)
    fetch(`/api/outages?status=${st}&limit=300`)
      .then((r) => r.json())
      .then((list: OutageItem[]) => setItems(Array.isArray(list) ? list : []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadOutages(filter)
  }, [filter])

  const q = search.trim().toLowerCase()
  const filtered = q
    ? items.filter((it) => `${it.device_name} ${it.device_ip} ${it.reason}`.toLowerCase().includes(q))
    : items

  const activeCount = items.filter((it) => it.ended_at === 0).length

  return (
    <FloatingModal
      title="📉 Histórico de Quedas (Outages)"
      titleColor="#f87171"
      initialWidth={980}
      initialHeight={640}
      minWidth={560}
      minHeight={380}
      zIndex={130}
      onClose={onClose}
      headerExtra={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, color: activeCount > 0 ? '#fca5a5' : '#4ade80', background: activeCount > 0 ? 'rgba(239,68,68,0.16)' : 'rgba(34,197,94,0.12)', padding: '2px 8px', borderRadius: 12 }}>
            {activeCount > 0 ? `🔴 ${activeCount} em queda agora` : '🟢 Nenhuma queda ativa'}
          </span>
          <button
            type="button"
            onClick={() => loadOutages(filter)}
            style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}
          >
            ↻ Atualizar
          </button>
        </div>
      }
    >
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por dispositivo, IP ou motivo..."
            style={{
              flex: '1 1 220px',
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 12
            }}
          />
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'all' | 'active' | 'resolved')}
            style={{
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 8px',
              fontSize: 12
            }}
          >
            <option value="all">Todas as Quedas</option>
            <option value="active">Em Andamento (DOWN)</option>
            <option value="resolved">Resolvidas (UP)</option>
          </select>
        </div>

        <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Carregando histórico de quedas...</div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Nenhum registro de queda encontrado.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ background: 'rgba(15, 23, 42, 0.9)', color: '#94a3b8', textAlign: 'left', position: 'sticky', top: 0 }}>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Estado</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Dispositivo</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Início</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Fim</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Duração</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Motivo</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((it) => {
                  const isActive = it.ended_at === 0
                  return (
                    <tr key={it.id} style={{ borderBottom: '1px solid var(--noc-border, #1e293b)' }}>
                      <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                        <span style={{ color: isActive ? '#f87171' : '#4ade80', fontWeight: 600 }}>
                          {isActive ? '🔴 Em queda' : '🟢 Resolvida'}
                        </span>
                      </td>
                      <td style={{ padding: '7px 10px' }}>
                        <button
                          onClick={() => {
                            onClose()
                            onSelectDevice(it.device_id)
                          }}
                          style={{ background: 'none', border: 'none', padding: 0, color: '#e2e8f0', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
                        >
                          {it.device_name}
                        </button>
                        {it.device_ip && (
                          <div style={{ fontSize: 10.5, color: '#38bdf8', fontFamily: 'JetBrains Mono, monospace' }}>{it.device_ip}</div>
                        )}
                      </td>
                      <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', color: '#cbd5e1' }}>{fmtDate(it.started_at)}</td>
                      <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', color: isActive ? '#fca5a5' : '#94a3b8' }}>
                        {isActive ? 'Em andamento' : fmtDate(it.ended_at)}
                      </td>
                      <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', fontWeight: 600, color: isActive ? '#fbbf24' : '#e2e8f0' }}>
                        {fmtDuration(it.duration_s)}
                      </td>
                      <td style={{ padding: '7px 10px', color: '#94a3b8' }}>{it.reason || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </FloatingModal>
  )
}

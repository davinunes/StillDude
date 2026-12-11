import { useEffect, useState } from 'react'

interface TerminalSessionItem {
  id: number
  device_id: number
  device_name: string
  device_ip: string
  protocol: string
  username: string
  started_by: string
  started_at: number
  ended_at: number
  file_name: string
  size_bytes: number
  compressed: boolean
}

interface Props {
  canDelete: boolean
  onClose: () => void
}

function fmtBytes(b: number) {
  if (!b) return '0 B'
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / (1024 * 1024)).toFixed(2)} MB`
}

export function TerminalSessionsModal({ canDelete, onClose }: Props) {
  const [sessions, setSessions] = useState<TerminalSessionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [viewing, setViewing] = useState<{ item: TerminalSessionItem; text: string } | null>(null)
  const [viewLoading, setViewLoading] = useState(false)

  const loadSessions = () => {
    setLoading(true)
    fetch('/api/terminal-sessions')
      .then((r) => r.json())
      .then((list) => setSessions(Array.isArray(list) ? list : []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadSessions()
  }, [])

  const openViewer = (item: TerminalSessionItem) => {
    setViewLoading(true)
    setViewing({ item, text: 'Carregando log...' })
    fetch(`/api/terminal-sessions/${item.id}/view`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('Falha ao ler arquivo'))))
      .then((text) => setViewing({ item, text }))
      .catch(() => setViewing({ item, text: '[Erro ao carregar conteúdo da sessão]' }))
      .finally(() => setViewLoading(false))
  }

  const removeSession = (item: TerminalSessionItem) => {
    if (!window.confirm(`Excluir log da sessão "${item.file_name}"?`)) return
    fetch(`/api/terminal-sessions/${item.id}`, { method: 'DELETE' }).then(() => {
      if (viewing?.item.id === item.id) setViewing(null)
      loadSessions()
    })
  }

  const q = search.trim().toLowerCase()
  const filtered = sessions.filter((s) => {
    if (!q) return true
    return `${s.device_name} ${s.device_ip} ${s.protocol} ${s.username} ${s.started_by} ${s.file_name}`.toLowerCase().includes(q)
  })

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 145
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 12,
          padding: 18,
          width: 1040,
          maxWidth: '96vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 15, color: '#86efac' }}>📜 Sessões de Terminal Gravadas (SSH / Telnet)</strong>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button onClick={loadSessions} style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 11.5 }}>
              ↻ Atualizar
            </button>
            <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}>
              ✕
            </button>
          </div>
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filtrar por dispositivo, IP, protocolo, operador ou arquivo..."
          style={{
            width: '100%',
            boxSizing: 'border-box',
            background: 'var(--noc-input, #0f172a)',
            color: 'var(--noc-text, #e2e8f0)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 10px',
            fontSize: 12,
            marginBottom: 10
          }}
        />

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: viewing ? '1fr 1fr' : '1fr', gap: 12 }}>
          <div style={{ overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
            {loading ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Carregando sessões...</div>
            ) : filtered.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Nenhuma sessão gravada encontrada.</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                <thead>
                  <tr style={{ background: 'var(--noc-input, #0f172a)', color: '#94a3b8', textAlign: 'left' }}>
                    <th style={{ padding: '7px 8px' }}>Dispositivo</th>
                    <th style={{ padding: '7px 8px' }}>Proto</th>
                    <th style={{ padding: '7px 8px' }}>Operador</th>
                    <th style={{ padding: '7px 8px' }}>Início</th>
                    <th style={{ padding: '7px 8px' }}>Tamanho</th>
                    <th style={{ padding: '7px 8px', textAlign: 'right' }}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr key={s.id} style={{ borderTop: '1px solid var(--noc-border, #1e293b)' }}>
                      <td style={{ padding: '6px 8px' }}>
                        <div style={{ fontWeight: 600 }}>{s.device_name || `Device #${s.device_id}`}</div>
                        <div style={{ fontSize: 10.5, color: '#94a3b8' }}>{s.device_ip}</div>
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <span style={{ padding: '1px 6px', borderRadius: 4, background: s.protocol === 'telnet' ? '#422006' : '#052e16', color: s.protocol === 'telnet' ? '#fde047' : '#86efac', fontWeight: 600, fontSize: 10 }}>
                          {s.protocol.toUpperCase()}
                        </span>
                      </td>
                      <td style={{ padding: '6px 8px', color: '#cbd5e1' }}>{s.started_by || '-'}</td>
                      <td style={{ padding: '6px 8px', color: '#94a3b8', whiteSpace: 'nowrap' }}>
                        {new Date(s.started_at * 1000).toLocaleString('pt-BR')}
                      </td>
                      <td style={{ padding: '6px 8px', color: '#94a3b8', whiteSpace: 'nowrap' }}>
                        {fmtBytes(s.size_bytes)} {s.compressed ? '(.gz)' : ''}
                      </td>
                      <td style={{ padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button onClick={() => openViewer(s)} style={{ background: '#1e293b', color: '#38bdf8', border: '1px solid #334155', borderRadius: 4, padding: '2px 7px', cursor: 'pointer', marginRight: 4 }}>
                          👁 Ver
                        </button>
                        <a
                          href={`/api/terminal-sessions/${s.id}/download`}
                          style={{ display: 'inline-block', background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 4, padding: '2px 7px', textDecoration: 'none', marginRight: 4 }}
                        >
                          ⬇
                        </a>
                        {canDelete && (
                          <button onClick={() => removeSession(s)} style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 4, padding: '2px 7px', cursor: 'pointer' }}>
                            ✕
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {viewing && (
            <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid #334155', borderRadius: 8, background: '#020617', minHeight: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', borderBottom: '1px solid #1e293b', fontSize: 11 }}>
                <span style={{ color: '#93c5fd', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {viewing.item.file_name}
                </span>
                <button onClick={() => setViewing(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>✕</button>
              </div>
              <pre style={{ flex: 1, margin: 0, padding: 10, overflow: 'auto', fontFamily: 'JetBrains Mono, monospace', fontSize: 11, color: '#e2e8f0', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {viewLoading ? 'Carregando...' : viewing.text}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

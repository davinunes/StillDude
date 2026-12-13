import { useEffect, useState } from 'react'
import { ScopedOutagesList } from './ScopedOutagesList'

interface Channel {
  id: number
  name: string
  channel_type: string
  enabled: boolean
  is_global?: boolean
}

interface Props {
  mapId: number
  mapName: string
  onClose: () => void
  onSaved: () => void
}

export function MapAlertsModal({ mapId, mapName, onClose, onSaved }: Props) {
  const [tab, setTab] = useState<'channels' | 'alarms'>('channels')
  const [mode, setMode] = useState<'inherit' | 'custom' | 'disabled'>('inherit')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [channels, setChannels] = useState<Channel[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      fetch(`/api/maps/${mapId}/alerts`).then((r) => r.json()),
      fetch('/api/channels').then((r) => r.json())
    ])
      .then(([al, chs]) => {
        const m = al?.alert_mode
        setMode(m === 'custom' || m === 'disabled' ? m : 'inherit')
        setSelectedIds(Array.isArray(al?.channel_ids) ? al.channel_ids : [])
        setChannels(Array.isArray(chs) ? chs : [])
      })
      .catch(() => setErr('Erro ao carregar configurações de alerta do mapa'))
      .finally(() => setLoading(false))
  }, [mapId])

  const toggleId = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const save = () => {
    setSaving(true)
    setErr(null)
    fetch(`/api/maps/${mapId}/alerts`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alert_mode: mode, channel_ids: mode === 'custom' ? selectedIds : [] })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        onSaved()
        onClose()
      })
      .catch(() => setErr('Erro ao salvar alertas do mapa'))
      .finally(() => setSaving(false))
  }

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 80 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 460, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <strong style={{ fontSize: 14, color: '#fbbf24' }}>🔔 Alertas & Alarmes: {mapName}</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>

        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          <button
            type="button"
            onClick={() => setTab('channels')}
            style={{
              flex: 1,
              padding: '5px 8px',
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              background: tab === 'channels' ? '#1e293b' : 'transparent',
              color: tab === 'channels' ? '#fbbf24' : 'var(--noc-muted, #94a3b8)',
              border: `1px solid ${tab === 'channels' ? '#fbbf24' : 'var(--noc-border, #334155)'}`
            }}
          >
            🔔 Canais de Alerta
          </button>
          <button
            type="button"
            onClick={() => setTab('alarms')}
            style={{
              flex: 1,
              padding: '5px 8px',
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              background: tab === 'alarms' ? '#1e293b' : 'transparent',
              color: tab === 'alarms' ? '#f87171' : 'var(--noc-muted, #94a3b8)',
              border: `1px solid ${tab === 'alarms' ? '#f87171' : 'var(--noc-border, #334155)'}`
            }}
          >
            🚨 Alarmes do Mapa
          </button>
        </div>

        {tab === 'alarms' ? (
          <ScopedOutagesList mapId={mapId} />
        ) : loading ? (
          <div style={{ padding: 16, color: '#94a3b8' }}>Carregando...</div>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: 8, borderRadius: 6, background: mode === 'inherit' ? '#0f172a' : 'transparent', border: `1px solid ${mode === 'inherit' ? '#38bdf8' : '#1e293b'}`, cursor: 'pointer' }}>
                <input type="radio" name="mapAlertMode" checked={mode === 'inherit'} onChange={() => setMode('inherit')} />
                <div>
                  <div style={{ fontWeight: 600 }}>🌐 Herdar Global</div>
                  <div style={{ fontSize: 10.5, color: '#94a3b8' }}>Usa todos os canais marcados como Disparo Global padrão.</div>
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: 8, borderRadius: 6, background: mode === 'custom' ? '#0f172a' : 'transparent', border: `1px solid ${mode === 'custom' ? '#a855f7' : '#1e293b'}`, cursor: 'pointer' }}>
                <input type="radio" name="mapAlertMode" checked={mode === 'custom'} onChange={() => setMode('custom')} />
                <div>
                  <div style={{ fontWeight: 600 }}>🎯 Personalizado (Canais específicos)</div>
                  <div style={{ fontSize: 10.5, color: '#94a3b8' }}>Seleciona exatamente quais grupos/webhooks disparam neste mapa.</div>
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: 8, borderRadius: 6, background: mode === 'disabled' ? '#0f172a' : 'transparent', border: `1px solid ${mode === 'disabled' ? '#ef4444' : '#1e293b'}`, cursor: 'pointer' }}>
                <input type="radio" name="mapAlertMode" checked={mode === 'disabled'} onChange={() => setMode('disabled')} />
                <div>
                  <div style={{ fontWeight: 600, color: '#fca5a5' }}>🔕 Desativado neste mapa</div>
                  <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                    Não dispara alertas por este mapa. Se um equipamento também estiver em outro mapa ativo, ele ainda poderá disparar pelo outro mapa.
                  </div>
                </div>
              </label>
            </div>

            {mode === 'custom' && (
              <div style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 6, padding: 10, marginBottom: 12, maxHeight: 190, overflowY: 'auto' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#c4b5fd', marginBottom: 6 }}>Selecione os canais deste mapa:</div>
                {channels.length === 0 ? (
                  <div style={{ fontSize: 11, color: '#64748b' }}>Nenhum canal cadastrado em Alertas Globais.</div>
                ) : (
                  channels.map((ch) => (
                    <label key={ch.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 2px', cursor: 'pointer', fontSize: 11.5 }}>
                      <input type="checkbox" checked={selectedIds.includes(ch.id)} onChange={() => toggleId(ch.id)} />
                      <span style={{ fontWeight: 600 }}>{ch.name}</span>
                      <span style={{ fontSize: 10, color: '#64748b' }}>({ch.channel_type.toUpperCase()})</span>
                      {!ch.enabled && <span style={{ fontSize: 9.5, color: '#fca5a5', background: '#450a0a', padding: '1px 5px', borderRadius: 4 }}>PAUSADO</span>}
                    </label>
                  ))
                )}
              </div>
            )}

            {err && <div style={{ color: '#f87171', fontSize: 11, marginBottom: 8 }}>{err}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button onClick={onClose} style={{ background: '#1e293b', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                Cancelar
              </button>
              <button onClick={save} disabled={saving} style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}>
                {saving ? 'Salvando...' : 'Salvar Alertas do Mapa'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

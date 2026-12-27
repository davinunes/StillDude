import { useState } from 'react'
import { playAlertSound } from './soundAlert'
import { FloatingModal } from './FloatingModal'

export interface GlobalSettings {
  noc_name?: string
  lag_display_mode: 'individual' | 'unified' | 'aura'
  link_appearance: 'standard' | 'animated_heat'
  map_refresh_sec: string
  probe_fail_threshold: string
  alert_delay_s?: string
  show_badges?: string
  show_uptime_pill?: string
  sound_alerts?: string
  save_ddm_metrics?: string
  aura_min_opacity?: string
  aura_max_opacity?: string
  aura_width?: string
  aura_pulse_sec?: string
  aura_flow_sec?: string
  aura_blur_px?: string
  aura_amp_pct?: string
}

interface Props {
  settings: GlobalSettings
  onSaved: (next: GlobalSettings) => void
  onClose: () => void
}

const cardOptStyle = (active: boolean): React.CSSProperties => ({
  flex: 1,
  padding: '10px 12px',
  borderRadius: 8,
  border: active ? '1px solid #38bdf8' : '1px solid var(--noc-border, #334155)',
  background: active ? 'rgba(56, 189, 248, 0.12)' : 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  cursor: 'pointer',
  textAlign: 'left'
})

export function SettingsModal({ settings, onSaved, onClose }: Props) {
  const [form, setForm] = useState<GlobalSettings>(settings)
  const [saving, setSaving] = useState(false)
  const [includeIcons, setIncludeIcons] = useState(true)
  const [includeMetrics, setIncludeMetrics] = useState(false)
  const [includeLogs, setIncludeLogs] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [dedupMsg, setDedupMsg] = useState<string | null>(null)
  const [dedupBusy, setDedupBusy] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null)

  const save = () => {
    setSaving(true)
    fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form)
    })
      .then((r) => r.json())
      .then((data) => {
        onSaved(data)
        onClose()
      })
      .finally(() => setSaving(false))
  }

  return (
    <FloatingModal
      title="⚙ Configurações Globais"
      initialWidth={580}
      initialHeight={620}
      minWidth={420}
      minHeight={360}
      zIndex={135}
      minimizedBottom={16}
      minimizedLeft={16}
      onClose={onClose}
    >

        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--noc-muted, #94a3b8)', marginBottom: 6 }}>
            Nome do NOC (usado nos arquivos de backup)
          </div>
          <input
            value={form.noc_name ?? 'StillDude'}
            onChange={(e) => setForm({ ...form, noc_name: e.target.value })}
            placeholder="StillDude"
            style={{
              width: '100%',
              boxSizing: 'border-box',
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 12
            }}
          />
        </div>

        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--noc-muted, #94a3b8)', marginBottom: 6 }}>
            Exibição de Interfaces Agregadas (LAG / LACP)
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" style={cardOptStyle(form.lag_display_mode === 'individual')} onClick={() => setForm({ ...form, lag_display_mode: 'individual' })}>
              <div style={{ fontWeight: 600, marginBottom: 3 }}>Cabos Individuais + Anel</div>
              <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }}>
                Exibe cada cabo físico separado com rótulo individual e anel agrupador do LAG.
              </div>
            </button>
            <button type="button" style={cardOptStyle(form.lag_display_mode === 'unified')} onClick={() => setForm({ ...form, lag_display_mode: 'unified' })}>
              <div style={{ fontWeight: 600, marginBottom: 3 }}>Linha Múltipla Unificada</div>
              <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }}>
                Oculta os cabos filhos e desenha uma única linha dupla/tripla/quádrupla representando o LAG.
              </div>
            </button>
            <button type="button" style={cardOptStyle(form.lag_display_mode === 'aura')} onClick={() => setForm({ ...form, lag_display_mode: 'aura' })}>
              <div style={{ fontWeight: 600, marginBottom: 3 }}>Aura Envolvente (Vento)</div>
              <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }}>
                Mantém os cabos individuais e envolve todo o feixe com uma aura luminosa animada.
              </div>
            </button>
          </div>
          {form.lag_display_mode === 'aura' && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'rgba(168, 85, 247, 0.08)', border: '1px solid rgba(168, 85, 247, 0.3)', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 11 }}>
              <div>
                <div style={{ color: '#cbd5e1', marginBottom: 2 }}>Opac. Mín</div>
                <input type="number" step="0.05" min="0.02" max="0.8" value={form.aura_min_opacity || '0.10'} onChange={(e) => setForm({ ...form, aura_min_opacity: e.target.value })} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11 }} />
              </div>
              <div>
                <div style={{ color: '#cbd5e1', marginBottom: 2 }}>Opac. Máx</div>
                <input type="number" step="0.05" min="0.05" max="0.9" value={form.aura_max_opacity || '0.35'} onChange={(e) => setForm({ ...form, aura_max_opacity: e.target.value })} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11 }} />
              </div>
              <div>
                <div style={{ color: '#cbd5e1', marginBottom: 2 }}>Largura (px)</div>
                <input type="number" min="8" max="60" value={form.aura_width || '24'} onChange={(e) => setForm({ ...form, aura_width: e.target.value })} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11 }} />
              </div>
              <div>
                <div style={{ color: '#cbd5e1', marginBottom: 2 }}>Desfoque (px)</div>
                <input type="number" min="4" max="32" value={form.aura_blur_px || '15'} onChange={(e) => setForm({ ...form, aura_blur_px: e.target.value })} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11 }} />
              </div>
              <div>
                <div style={{ color: '#cbd5e1', marginBottom: 2 }}>Pulsação (s)</div>
                <input type="number" step="0.5" min="1.5" max="10" value={form.aura_pulse_sec || '4'} onChange={(e) => setForm({ ...form, aura_pulse_sec: e.target.value })} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11 }} />
              </div>
              <div>
                <div style={{ color: '#cbd5e1', marginBottom: 2 }}>Vento (s)</div>
                <input type="number" step="0.5" min="1.5" max="10" value={form.aura_flow_sec || '3.5'} onChange={(e) => setForm({ ...form, aura_flow_sec: e.target.value })} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11 }} />
              </div>
              <div>
                <div style={{ color: '#cbd5e1', marginBottom: 2 }}>Oscilação (%)</div>
                <input type="number" min="0" max="50" value={form.aura_amp_pct || '20'} onChange={(e) => setForm({ ...form, aura_amp_pct: e.target.value })} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11 }} />
              </div>
            </div>
          )}
        </div>

        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--noc-muted, #94a3b8)', marginBottom: 6 }}>
            Aparência dos Links na Topologia
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" style={cardOptStyle(form.link_appearance === 'standard')} onClick={() => setForm({ ...form, link_appearance: 'standard' })}>
              <div style={{ fontWeight: 600, marginBottom: 3 }}>Padrão Limpo</div>
              <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }}>
                Cor fixa por estado operacional / LAG, sem animação contínua.
              </div>
            </button>
            <button type="button" style={cardOptStyle(form.link_appearance === 'animated_heat')} onClick={() => setForm({ ...form, link_appearance: 'animated_heat' })}>
              <div style={{ fontWeight: 600, marginBottom: 3 }}>Fluxo Animado + Mapa de Calor</div>
              <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }}>
                Anima o fluxo de tráfego e aquece a cor conforme a ocupação (%) da banda.
              </div>
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>
              Atualização do Mapa (segundos)
            </label>
            <select
              value={form.map_refresh_sec}
              onChange={(e) => setForm({ ...form, map_refresh_sec: e.target.value })}
              style={{
                width: '100%',
                background: 'var(--noc-input, #0f172a)',
                color: 'var(--noc-text, #e2e8f0)',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 12
              }}
            >
              <option value="3">3 segundos</option>
              <option value="5">5 segundos (padrão)</option>
              <option value="10">10 segundos</option>
              <option value="15">15 segundos</option>
              <option value="30">30 segundos</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>
              Anti-flapping Padrão (falhas)
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={form.probe_fail_threshold}
              onChange={(e) => setForm({ ...form, probe_fail_threshold: e.target.value })}
              style={{
                width: '100%',
                background: 'var(--noc-input, #0f172a)',
                color: 'var(--noc-text, #e2e8f0)',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 12,
                boxSizing: 'border-box'
              }}
            />
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>
            Retardo Global de Alertas (segundos) — 0 = imediato; ex: 180 = 3 min
          </label>
          <input
            type="number"
            min={0}
            value={form.alert_delay_s ?? '0'}
            onChange={(e) => setForm({ ...form, alert_delay_s: e.target.value })}
            style={{
              width: '100%',
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 8px',
              fontSize: 12,
              boxSizing: 'border-box'
            }}
          />
        </div>

        <div style={{ marginBottom: 14, padding: '8px 10px', background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
            <input
              type="checkbox"
              checked={form.show_badges === 'true'}
              onChange={(e) => setForm({ ...form, show_badges: e.target.checked ? 'true' : 'false' })}
            />
            Exibir pílulas de Badge nos nós do mapa (ex: CORE, VIP, BORDA)
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
            <input
              type="checkbox"
              checked={form.show_uptime_pill !== 'false'}
              onChange={(e) => setForm({ ...form, show_uptime_pill: e.target.checked ? 'true' : 'false' })}
            />
            Exibir pílula de Uptime (SNMP sysUpTime) nos equipamentos do mapa
          </label>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
              <input
                type="checkbox"
                checked={form.sound_alerts !== 'false'}
                onChange={(e) => setForm({ ...form, sound_alerts: e.target.checked ? 'true' : 'false' })}
              />
              Alerta Sonoro quando dispositivos ou links caírem / recuperarem
            </label>
            <button
              type="button"
              onClick={() => playAlertSound('down')}
              style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}
            >
              🔊 Testar Som
            </button>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
            <input
              type="checkbox"
              checked={form.save_ddm_metrics !== 'false'}
              onChange={(e) => setForm({ ...form, save_ddm_metrics: e.target.checked ? 'true' : 'false' })}
            />
            Salvar séries temporais de Sinal Óptico (DDM) no histórico (metrics.db)
          </label>
        </div>

        <div style={{ marginBottom: 16, padding: '10px 12px', background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', borderRadius: 8 }}>
          <div style={{ fontWeight: 600, color: '#38bdf8', marginBottom: 6 }}>Backup do Sistema</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={includeIcons} onChange={(e) => setIncludeIcons(e.target.checked)} />
                Incluir galeria de ícones no arquivo
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={includeMetrics} onChange={(e) => setIncludeMetrics(e.target.checked)} />
                Incluir histórico de métricas (metrics.db)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={includeLogs} onChange={(e) => setIncludeLogs(e.target.checked)} />
                Incluir logs de sessões SSH/Telnet
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={exportBusy}
                onClick={async () => {
                  setExportBusy(true)
                  setRestoreMsg(null)
                  try {
                    const url = `/api/admin/export-backup?include_icons=${includeIcons ? '1' : '0'}&include_metrics=${includeMetrics ? '1' : '0'}&include_logs=${includeLogs ? '1' : '0'}`
                    const res = await fetch(url)
                    if (!res.ok) {
                      const errData = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
                      throw new Error(errData.error || `Erro HTTP ${res.status}`)
                    }
                    const blob = await res.blob()
                    const disp = res.headers.get('Content-Disposition') || ''
                    const match = disp.match(/filename="?([^";]+)"?/)
                    const fileName = match?.[1] || `stilldude-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.tar.gz`
                    const objUrl = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = objUrl
                    a.download = fileName
                    document.body.appendChild(a)
                    a.click()
                    a.remove()
                    URL.revokeObjectURL(objUrl)
                  } catch (e) {
                    setRestoreMsg(`❌ Erro ao exportar backup: ${e instanceof Error ? e.message : 'falha desconhecida'}`)
                  } finally {
                    setExportBusy(false)
                  }
                }}
                style={{
                  background: '#0f766e',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '6px 12px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: exportBusy ? 'wait' : 'pointer'
                }}
              >
                {exportBusy ? '⏳ Gerando Backup...' : '📦 Exportar Backup (.tar.gz)'}
              </button>
              <label
                style={{
                  background: '#1e3a8a',
                  color: '#dbeafe',
                  border: '1px solid #3b82f6',
                  borderRadius: 6,
                  padding: '6px 12px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: restoreBusy ? 'not-allowed' : 'pointer'
                }}
              >
                {restoreBusy ? '⏳ Restaurando...' : '📥 Restaurar Backup (.tar.gz)'}
                <input
                  type="file"
                  accept=".tar.gz,.tgz,application/gzip"
                  disabled={restoreBusy}
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (!f) return
                    if (!window.confirm(`Restaurar o backup "${f.name}"? Isso substituirá a topologia, dispositivos e configurações atuais.`)) return
                    setRestoreBusy(true)
                    setRestoreMsg(null)
                    try {
                      const fd = new FormData()
                      fd.append('file', f)
                      const res = await fetch('/api/admin/import-backup', { method: 'POST', body: fd })
                      const data = await res.json().catch(() => ({}))
                      if (!res.ok) throw new Error(data.error || 'Falha ao restaurar backup')
                      setRestoreMsg(`✓ Backup restaurado (${data.maps ?? 0} mapas). Recarregando...`)
                      setTimeout(() => window.location.reload(), 900)
                    } catch (err: unknown) {
                      setRestoreMsg(err instanceof Error ? `Erro: ${err.message}` : 'Erro ao restaurar backup')
                    } finally {
                      setRestoreBusy(false)
                    }
                  }}
                />
              </label>
            </div>
          </div>
          {restoreMsg && (
            <div style={{ marginTop: 6, fontSize: 11, color: restoreMsg.startsWith('Erro') ? '#f87171' : '#34d399', fontWeight: 600 }}>
              {restoreMsg}
            </div>
          )}
          <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--noc-border, #334155)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>
              Unifica cabos globais duplicados (mesmo Master + Interface):
            </span>
            <button
              type="button"
              disabled={dedupBusy}
              onClick={async () => {
                setDedupBusy(true)
                setDedupMsg(null)
                try {
                  const res = await fetch('/api/cables/merge', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ auto_dedup: true })
                  })
                  const data = await res.json().catch(() => ({}))
                  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
                  setDedupMsg(`Concluído: ${data.merged_groups || 0} grupo(s) mesclado(s), ${data.removed_cables || 0} cabo(s) excedente(s) removido(s).`)
                } catch (e: unknown) {
                  setDedupMsg(e instanceof Error ? e.message : 'Erro ao mesclar cabos')
                } finally {
                  setDedupBusy(false)
                }
              }}
              style={{
                background: '#92400e',
                color: '#fef3c7',
                border: '1px solid #b45309',
                borderRadius: 6,
                padding: '6px 12px',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              {dedupBusy ? 'Mesclando...' : '🧹 Mesclar Cabos Duplicados'}
            </button>
          </div>
          {dedupMsg && <div style={{ marginTop: 6, fontSize: 11, color: '#34d399' }}>{dedupMsg}</div>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            onClick={onClose}
            style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '7px 14px', fontSize: 12, cursor: 'pointer' }}
          >
            Cancelar
          </button>
          <button
            onClick={save}
            disabled={saving}
            style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 16px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
          >
            {saving ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </div>
    </FloatingModal>
  )
}

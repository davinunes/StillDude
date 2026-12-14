import { useEffect, useState } from 'react'

export interface ProbeItem {
  id: number
  name: string
  probe_type: 'icmp' | 'tcp' | 'http' | 'snmp' | string
  config_json: string
  interval_s: number
  builtin: boolean
}

interface ServiceTemplateItem {
  id: number
  name: string
  description: string
  device_type: string
  vendor_match: string
  model_match: string
  probe_ids: number[]
}

interface Props {
  onClose: () => void
  onChanged?: () => void
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12,
  boxSizing: 'border-box'
}

export function ProbesModal({ onClose, onChanged }: Props) {
  const [tab, setTab] = useState<'probes' | 'templates'>('probes')
  const [probes, setProbes] = useState<ProbeItem[]>([])
  const [templates, setTemplates] = useState<ServiceTemplateItem[]>([])
  const [devTypes, setDevTypes] = useState<{ slug: string; label: string }[]>([])
  const [editingId, setEditingId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [probeType, setProbeType] = useState<'icmp' | 'tcp' | 'http' | 'snmp'>('snmp')
  const [intervalS, setIntervalS] = useState(15)
  const [timeoutMs, setTimeoutMs] = useState(2000)
  const [port, setPort] = useState(80)
  const [path, setPath] = useState('/')
  const [expectedCode, setExpectedCode] = useState(200)
  const [oid, setOid] = useState('')
  const [operator, setOperator] = useState('exists')
  const [expected, setExpected] = useState('')
  const [scale, setScale] = useState(1)
  const [unit, setUnit] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  // Templates state
  const [tplEditingId, setTplEditingId] = useState<number | null>(null)
  const [tplName, setTplName] = useState('')
  const [tplDesc, setTplDesc] = useState('')
  const [tplDevType, setTplDevType] = useState('')
  const [tplVendor, setTplVendor] = useState('')
  const [tplModel, setTplModel] = useState('')
  const [tplProbeIds, setTplProbeIds] = useState<number[]>([])
  const [tplMsg, setTplMsg] = useState<string | null>(null)
  const [showImportJson, setShowImportJson] = useState(false)
  const [importJsonText, setImportJsonText] = useState('')

  const loadTemplates = () => {
    fetch('/api/service-templates')
      .then((r) => r.json())
      .then((d) => setTemplates(Array.isArray(d) ? d : []))
      .catch(() => {})
  }

  const resetTplForm = () => {
    setTplEditingId(null)
    setTplName('')
    setTplDesc('')
    setTplDevType('')
    setTplVendor('')
    setTplModel('')
    setTplProbeIds([])
    setTplMsg(null)
  }

  const startEditTpl = (t: ServiceTemplateItem) => {
    setTplEditingId(t.id)
    setTplName(t.name)
    setTplDesc(t.description || '')
    setTplDevType(t.device_type || '')
    setTplVendor(t.vendor_match || '')
    setTplModel(t.model_match || '')
    setTplProbeIds(Array.isArray(t.probe_ids) ? t.probe_ids : [])
    setTplMsg(null)
  }

  const saveTemplate = () => {
    if (!tplName.trim()) {
      setTplMsg('Erro: informe o nome do template.')
      return
    }
    setTplMsg(null)
    const url = tplEditingId ? `/api/service-templates/${tplEditingId}` : '/api/service-templates'
    const method = tplEditingId ? 'PUT' : 'POST'
    fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: tplName.trim(),
        description: tplDesc.trim(),
        device_type: tplDevType.trim(),
        vendor_match: tplVendor.trim(),
        model_match: tplModel.trim(),
        probe_ids: tplProbeIds
      })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao salvar template')
        setTplMsg(tplEditingId ? '✓ Template atualizado!' : '✓ Template criado!')
        if (!tplEditingId) resetTplForm()
        loadTemplates()
      })
      .catch((e: Error) => setTplMsg(`Erro: ${e.message}`))
  }

  const applyTemplateMatching = (t: ServiceTemplateItem) => {
    setTplMsg(null)
    fetch(`/api/service-templates/${t.id}/apply-matching`, { method: 'POST' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Falha ao aplicar em lote')
        setTplMsg(`✓ "${t.name}": ${d.matched_devices || 0} equipamento(s) compatível(is), ${d.added_probes || 0} serviço(s) adicionado(s).`)
        onChanged?.()
      })
      .catch((e: Error) => setTplMsg(`Erro: ${e.message}`))
  }

  const exportTemplateJson = (t: ServiceTemplateItem) => {
    fetch(`/api/service-templates/${t.id}/export`)
      .then((r) => r.json())
      .then((data) => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${t.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}.json`
        a.click()
        URL.revokeObjectURL(url)
      })
      .catch(() => setTplMsg('Erro ao exportar JSON'))
  }

  const importTemplateJson = () => {
    if (!importJsonText.trim()) return
    setTplMsg(null)
    fetch('/api/service-templates/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: importJsonText
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'JSON inválido')
        setShowImportJson(false)
        setImportJsonText('')
        setTplMsg('✓ Template JSON importado com sucesso!')
        load()
        loadTemplates()
        onChanged?.()
      })
      .catch((e: Error) => setTplMsg(`Erro: ${e.message}`))
  }

  const load = () => {
    fetch('/api/probes')
      .then((r) => r.json())
      .then((list: ProbeItem[]) => setProbes(Array.isArray(list) ? list : []))
      .catch(() => {})
  }

  useEffect(() => {
    load()
    loadTemplates()
    fetch('/api/device-types').then((r) => r.json()).then((d) => setDevTypes(Array.isArray(d) ? d : [])).catch(() => {})
  }, [])

  const resetForm = () => {
    setEditingId(null)
    setName('')
    setProbeType('snmp')
    setIntervalS(15)
    setTimeoutMs(2000)
    setPort(80)
    setPath('/')
    setExpectedCode(200)
    setOid('')
    setOperator('exists')
    setExpected('')
    setScale(1)
    setUnit('')
    setMsg(null)
  }

  const startEdit = (p: ProbeItem) => {
    setEditingId(p.id)
    setName(p.name)
    setProbeType((p.probe_type as 'icmp' | 'tcp' | 'http' | 'snmp') || 'tcp')
    setIntervalS(p.interval_s || 15)
    setMsg(null)
    try {
      const cfg = JSON.parse(p.config_json || '{}')
      setTimeoutMs(cfg.timeout_ms || 2000)
      setPort(cfg.port || 80)
      setPath(cfg.path || '/')
      setExpectedCode(cfg.expected_code || 200)
      setOid(cfg.oid || '')
      setOperator(cfg.operator || 'exists')
      setExpected(cfg.expected || '')
      setScale(cfg.scale || 1)
      setUnit(cfg.unit || '')
    } catch {
      // ignora JSON inválido
    }
  }

  const save = async () => {
    if (!name.trim()) {
      setMsg('Erro: informe o nome do serviço.')
      return
    }
    let cfg: Record<string, unknown> = { timeout_ms: timeoutMs }
    if (probeType === 'tcp') {
      cfg = { port, timeout_ms: timeoutMs }
    } else if (probeType === 'http') {
      cfg = { port, path, expected_code: expectedCode, timeout_ms: timeoutMs }
    } else if (probeType === 'snmp') {
      if (!oid.trim()) {
        setMsg('Erro: informe o OID SNMP.')
        return
      }
      cfg = {
        oid: oid.trim(),
        operator,
        expected: expected.trim(),
        scale: Number(scale) || 1,
        unit: unit.trim(),
        timeout_ms: timeoutMs
      }
    }

    const url = editingId ? `/api/probes/${editingId}` : '/api/probes'
    const method = editingId ? 'PUT' : 'POST'
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        probe_type: probeType,
        interval_s: Number(intervalS) || 15,
        config_json: JSON.stringify(cfg)
      })
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setMsg(`Erro: ${data.error || 'falha ao salvar serviço'}`)
      return
    }
    setMsg(editingId ? '✓ Serviço atualizado!' : '✓ Serviço criado!')
    load()
    onChanged?.()
    if (!editingId) resetForm()
  }

  const remove = (p: ProbeItem) => {
    if (p.builtin) return
    if (!window.confirm(`Excluir serviço "${p.name}"?`)) return
    fetch(`/api/probes/${p.id}`, { method: 'DELETE' }).then(() => {
      if (editingId === p.id) resetForm()
      load()
      onChanged?.()
    })
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 135
      }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        style={{
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 12,
          padding: 18,
          width: 860,
          maxWidth: '96vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <strong style={{ fontSize: 15, color: '#38bdf8' }}>🧪 Serviços & Templates SNMP</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}>
            ✕
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, marginBottom: 12, borderBottom: '1px solid var(--noc-border, #1e293b)', paddingBottom: 8 }}>
          <button
            onClick={() => setTab('probes')}
            style={{
              background: tab === 'probes' ? '#1d4ed8' : 'var(--noc-input, #0f172a)',
              color: tab === 'probes' ? '#fff' : '#94a3b8',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '5px 12px',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            🧪 Serviços / Probes ({probes.length})
          </button>
          <button
            onClick={() => setTab('templates')}
            style={{
              background: tab === 'templates' ? '#6d28d9' : 'var(--noc-input, #0f172a)',
              color: tab === 'templates' ? '#fff' : '#c4b5fd',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '5px 12px',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            📦 Templates por Tipo / Fabricante ({templates.length})
          </button>
        </div>

        {tab === 'templates' ? (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>
                Agrupe serviços e vincule automaticamente por Tipo, Fabricante ou Modelo (ou exporte/importe em JSON).
              </span>
              <button
                onClick={() => setShowImportJson((v) => !v)}
                style={{ background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 6, padding: '4px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
              >
                📥 {showImportJson ? 'Fechar Import JSON' : 'Importar JSON'}
              </button>
            </div>

            {showImportJson && (
              <div style={{ marginBottom: 10, padding: 10, borderRadius: 8, background: 'rgba(15, 23, 42, 0.85)', border: '1px solid #334155' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong style={{ fontSize: 11.5, color: '#86efac' }}>Cole o JSON do Template ou selecione um arquivo .json:</strong>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      f.text().then((txt) => setImportJsonText(txt)).catch(() => {})
                    }}
                    style={{ fontSize: 11 }}
                  />
                </div>
                <textarea
                  rows={4}
                  style={{ ...inputStyle, fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                  placeholder='{"name":"MikroTik Padrão","device_type":"router","vendor_match":"MikroTik","probes":[...]}'
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                  <button onClick={importTemplateJson} style={{ background: '#0f766e', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 12px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>
                    Importar Template
                  </button>
                </div>
              </div>
            )}

            {tplMsg && (
              <div style={{ marginBottom: 8, fontSize: 11, color: tplMsg.startsWith('Erro') ? '#f87171' : '#34d399', fontWeight: 600 }}>
                {tplMsg}
              </div>
            )}

            <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(250px, 1fr) minmax(290px, 1.15fr)', gap: 14, overflow: 'hidden' }}>
              <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 4 }}>
                {templates.length === 0 ? (
                  <div style={{ padding: 20, color: '#64748b', textAlign: 'center' }}>Nenhum template criado ainda.</div>
                ) : (
                  templates.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => startEditTpl(t)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 7,
                        cursor: 'pointer',
                        background: tplEditingId === t.id ? 'rgba(109, 40, 217, 0.16)' : 'var(--noc-input, #0f172a)',
                        border: `1px solid ${tplEditingId === t.id ? '#a855f7' : 'var(--noc-border, #1e293b)'}`
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 12 }}>{t.name}</strong>
                        <span style={{ fontSize: 10, color: '#c4b5fd' }}>{t.probe_ids.length} serviço(s)</span>
                      </div>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
                        {[
                          t.device_type ? `Tipo: ${t.device_type}` : '',
                          t.vendor_match ? `Fab: ${t.vendor_match}` : '',
                          t.model_match ? `Mod: ${t.model_match}` : ''
                        ].filter(Boolean).join(' · ') || 'Aplicação manual'}
                      </div>
                      <div style={{ display: 'flex', gap: 5, marginTop: 6 }} onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => applyTemplateMatching(t)}
                          title="Aplicar a todos os equipamentos compatíveis (Tipo / Fabricante / Modelo)"
                          style={{ background: '#1e1b4b', color: '#c4b5fd', border: '1px solid #4338ca', borderRadius: 5, padding: '2px 7px', fontSize: 10, cursor: 'pointer', fontWeight: 600 }}
                        >
                          ⚡ Aplicar em Lote
                        </button>
                        <button
                          onClick={() => exportTemplateJson(t)}
                          style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '2px 7px', fontSize: 10, cursor: 'pointer' }}
                        >
                          📤 JSON
                        </button>
                        <button
                          onClick={() => {
                            if (!window.confirm(`Excluir template "${t.name}"?`)) return
                            fetch(`/api/service-templates/${t.id}`, { method: 'DELETE' }).then(() => {
                              if (tplEditingId === t.id) resetTplForm()
                              loadTemplates()
                            })
                          }}
                          style={{ background: '#3f151d', color: '#fca5a5', border: 'none', borderRadius: 5, padding: '2px 7px', fontSize: 10, cursor: 'pointer' }}
                        >
                          Excluir
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div style={{ overflowY: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ color: '#c4b5fd', fontSize: 13 }}>
                    {tplEditingId ? 'Editar Template' : 'Novo Template'}
                  </strong>
                  {tplEditingId && (
                    <button onClick={resetTplForm} style={{ background: 'none', border: 'none', color: '#38bdf8', cursor: 'pointer', fontSize: 11 }}>
                      + Novo
                    </button>
                  )}
                </div>

                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Nome do Template</label>
                <input style={inputStyle} value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="ex: MikroTik RouterOS, OLT Huawei MA5800" />

                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 8, marginBottom: 3 }}>Descrição (opcional)</label>
                <input style={inputStyle} value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="CPU, Temperatura, Portas padrão..." />

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginTop: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Tipo Device</label>
                    <select style={inputStyle} value={tplDevType} onChange={(e) => setTplDevType(e.target.value)}>
                      <option value="">Qualquer</option>
                      {devTypes.map((dt) => (
                        <option key={dt.slug} value={dt.slug}>{dt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Fabricante contém</label>
                    <input style={inputStyle} value={tplVendor} onChange={(e) => setTplVendor(e.target.value)} placeholder="ex: MikroTik" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Modelo contém</label>
                    <input style={inputStyle} value={tplModel} onChange={(e) => setTplModel(e.target.value)} placeholder="ex: CCR" />
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Serviços / Probes incluídos ({tplProbeIds.length}):</label>
                  <div style={{ maxHeight: 170, overflowY: 'auto', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: 8, background: 'var(--noc-input, #0f172a)' }}>
                    {probes.map((p) => (
                      <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0', fontSize: 11.5, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={tplProbeIds.includes(p.id)}
                          onChange={() =>
                            setTplProbeIds((prev) =>
                              prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                            )
                          }
                        />
                        <span>{p.name}</span>
                        <span style={{ fontSize: 10, color: '#64748b' }}>({p.probe_type.toUpperCase()})</span>
                      </label>
                    ))}
                  </div>
                </div>

                <button
                  onClick={saveTemplate}
                  style={{ marginTop: 12, width: '100%', background: '#6d28d9', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                >
                  {tplEditingId ? 'Salvar Template' : 'Criar Template'}
                </button>
              </div>
            </div>
          </div>
        ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) minmax(280px, 1.15fr)', gap: 14, overflow: 'hidden' }}>
          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 4 }}>
            {probes.map((p) => (
              <div
                key={p.id}
                onClick={() => startEdit(p)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  padding: '7px 10px',
                  borderRadius: 7,
                  cursor: 'pointer',
                  background: editingId === p.id ? 'rgba(56, 189, 248, 0.14)' : 'var(--noc-input, #0f172a)',
                  border: `1px solid ${editingId === p.id ? '#38bdf8' : 'var(--noc-border, #1e293b)'}`
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {p.name}
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8' }}>
                    <span style={{ color: p.probe_type === 'snmp' ? '#c084fc' : '#38bdf8', fontWeight: 600 }}>
                      {p.probe_type.toUpperCase()}
                    </span>{' '}
                    · {p.interval_s}s {p.builtin ? '· Nativo' : ''}
                  </div>
                </div>
                {!p.builtin && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      remove(p)
                    }}
                    title="Excluir serviço"
                    style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 13 }}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>

          <div style={{ overflowY: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ color: '#93c5fd', fontSize: 13 }}>
                {editingId ? 'Editar Serviço' : 'Novo Serviço Personalizado'}
              </strong>
              {editingId && (
                <button onClick={resetForm} style={{ background: 'none', border: 'none', color: '#38bdf8', cursor: 'pointer', fontSize: 11 }}>
                  + Criar Novo
                </button>
              )}
            </div>

            <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Nome do Serviço</label>
            <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="ex: MikroTik Temperatura, BGP Port 179" />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Tipo</label>
                <select style={inputStyle} value={probeType} onChange={(e) => setProbeType(e.target.value as 'icmp' | 'tcp' | 'http' | 'snmp')}>
                  <option value="snmp">SNMP OID (Threshold)</option>
                  <option value="tcp">TCP Port Check</option>
                  <option value="http">HTTP / HTTPS Check</option>
                  <option value="icmp">ICMP Ping</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Intervalo Padrão (s)</label>
                <input type="number" min={3} style={inputStyle} value={intervalS} onChange={(e) => setIntervalS(Number(e.target.value))} />
              </div>
            </div>

            {(probeType === 'tcp' || probeType === 'http') && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Porta TCP</label>
                  <input type="number" style={inputStyle} value={port} onChange={(e) => setPort(Number(e.target.value))} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Timeout (ms)</label>
                  <input type="number" style={inputStyle} value={timeoutMs} onChange={(e) => setTimeoutMs(Number(e.target.value))} />
                </div>
              </div>
            )}

            {probeType === 'http' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 8, marginTop: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Caminho (Path)</label>
                  <input style={inputStyle} value={path} onChange={(e) => setPath(e.target.value)} placeholder="/" />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Status Esperado</label>
                  <input type="number" style={inputStyle} value={expectedCode} onChange={(e) => setExpectedCode(Number(e.target.value))} />
                </div>
              </div>
            )}

            {probeType === 'snmp' && (
              <>
                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 8, marginBottom: 3 }}>OID SNMP</label>
                <input
                  style={{ ...inputStyle, fontFamily: 'JetBrains Mono, monospace' }}
                  value={oid}
                  onChange={(e) => setOid(e.target.value)}
                  placeholder=".1.3.6.1.4.1.14988.1.1.3.10.0"
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Condição (OK se...)</label>
                    <select style={inputStyle} value={operator} onChange={(e) => setOperator(e.target.value)}>
                      <option value="exists">OID Responder (Qualquer valor)</option>
                      <option value="lt">Menor que (&lt;)</option>
                      <option value="le">Menor ou igual (&lt;=)</option>
                      <option value="gt">Maior que (&gt;)</option>
                      <option value="ge">Maior ou igual (&gt;=)</option>
                      <option value="eq">Igual a (==)</option>
                      <option value="ne">Diferente de (!=)</option>
                      <option value="contains">Contém texto</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Valor Limite / Esperado</label>
                    <input
                      style={inputStyle}
                      disabled={operator === 'exists'}
                      value={expected}
                      onChange={(e) => setExpected(e.target.value)}
                      placeholder={operator === 'exists' ? '(Opcional)' : 'ex: 75'}
                    />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Escala</label>
                    <input type="number" step="any" style={inputStyle} value={scale} onChange={(e) => setScale(Number(e.target.value))} title="Ex: 0.1 para décimos (241 -> 24.1)" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Unidade</label>
                    <input style={inputStyle} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="%, °C, V" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Timeout (ms)</label>
                    <input type="number" style={inputStyle} value={timeoutMs} onChange={(e) => setTimeoutMs(Number(e.target.value))} />
                  </div>
                </div>
              </>
            )}

            {msg && (
              <div style={{ marginTop: 8, fontSize: 11, color: msg.startsWith('Erro') ? '#f87171' : '#34d399', fontWeight: 600 }}>
                {msg}
              </div>
            )}

            <button
              onClick={save}
              style={{
                marginTop: 12,
                width: '100%',
                background: '#1d4ed8',
                color: '#fff',
                border: 'none',
                borderRadius: 6,
                padding: '8px 12px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              {editingId ? 'Salvar Alterações no Serviço' : 'Criar Serviço'}
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  )
}

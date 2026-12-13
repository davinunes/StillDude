import { useEffect, useState } from 'react'
import { DeviceTypeCfg } from './DeviceTypesModal'

export interface DeviceToolItem {
  id: number
  name: string
  tool_type: 'ssh_cmd' | 'url' | 'ping' | 'traceroute'
  device_types: string
  command: string
  description: string
}

interface Props {
  deviceTypes: DeviceTypeCfg[]
  onClose: () => void
}

export function ToolsModal({ deviceTypes, onClose }: Props) {
  const [tools, setTools] = useState<DeviceToolItem[]>([])
  const [editingId, setEditingId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [toolType, setToolType] = useState<'ssh_cmd' | 'url' | 'ping' | 'traceroute'>('ssh_cmd')
  const [allTypes, setAllTypes] = useState(true)
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set())
  const [command, setCommand] = useState('')
  const [description, setDescription] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const load = () => {
    fetch('/api/tools').then((r) => r.json()).then((d) => setTools(Array.isArray(d) ? d : [])).catch(() => {})
  }
  useEffect(() => { load() }, [])

  const reset = () => {
    setEditingId(null)
    setName('')
    setToolType('ssh_cmd')
    setAllTypes(true)
    setSelectedTypes(new Set())
    setCommand('')
    setDescription('')
  }

  const startEdit = (tl: DeviceToolItem) => {
    setEditingId(tl.id)
    setName(tl.name)
    setToolType(tl.tool_type)
    if (!tl.device_types || tl.device_types.trim() === '*') {
      setAllTypes(true)
      setSelectedTypes(new Set())
    } else {
      setAllTypes(false)
      setSelectedTypes(new Set(tl.device_types.split(',').map((s) => s.trim()).filter(Boolean)))
    }
    setCommand(tl.command)
    setDescription(tl.description || '')
    setMsg(null)
  }

  const toggleType = (slug: string) => {
    const next = new Set(selectedTypes)
    if (next.has(slug)) next.delete(slug)
    else next.add(slug)
    setSelectedTypes(next)
  }

  const save = () => {
    if (!name.trim()) return
    const devTypesStr = allTypes || selectedTypes.size === 0 ? '*' : Array.from(selectedTypes).join(',')
    const endpoint = editingId != null ? `/api/tools/${editingId}` : '/api/tools'
    const method = editingId != null ? 'PUT' : 'POST'
    fetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        tool_type: toolType,
        device_types: devTypesStr,
        command,
        description
      })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        const wasEdit = editingId != null
        reset()
        setMsg(wasEdit ? 'Tool atualizada!' : 'Tool criada!')
        load()
      })
      .catch(() => setMsg('Erro ao salvar Tool'))
  }

  const inputSt: React.CSSProperties = {
    width: '100%',
    background: 'var(--noc-input, #0f172a)',
    color: 'var(--noc-text, #e2e8f0)',
    border: '1px solid var(--noc-border, #334155)',
    borderRadius: 6,
    padding: '6px 8px',
    fontSize: 12,
    boxSizing: 'border-box'
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 85 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 12, padding: 18, width: 680, maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 15, color: '#38bdf8' }}>🛠 Tools & Functions por Tipo de Dispositivo</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 8, marginBottom: 8 }}>
          <input style={inputSt} placeholder="Nome da Tool (ex: MikroTik Torch / BGP Peers)" value={name} onChange={(e) => setName(e.target.value)} />
          <select style={inputSt} value={toolType} onChange={(e) => setToolType(e.target.value as DeviceToolItem['tool_type'])}>
            <option value="ssh_cmd">Comando SSH</option>
            <option value="url">URL / Web</option>
            <option value="ping">Ping ICMP</option>
            <option value="traceroute">Traceroute</option>
          </select>
        </div>

        {(toolType === 'ssh_cmd' || toolType === 'url') && (
          <input
            style={{ ...inputSt, marginBottom: 8, fontFamily: 'monospace' }}
            placeholder={toolType === 'ssh_cmd' ? 'Comando SSH (ex: /system resource print) — aceita {{.IP}} e {{.Name}}' : 'URL (ex: https://{{.IP}}:8443)'}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
          />
        )}

        <input style={{ ...inputSt, marginBottom: 8 }} placeholder="Descrição curta (opcional)" value={description} onChange={(e) => setDescription(e.target.value)} />

        <div style={{ marginBottom: 10, padding: '8px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6, border: '1px solid var(--noc-border, #334155)' }}>
          <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 6 }}>Exibir automaticamente para os tipos:</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontWeight: 600, color: '#38bdf8' }}>
              <input type="checkbox" checked={allTypes} onChange={(e) => setAllTypes(e.target.checked)} />
              Todos (*)
            </label>
            {!allTypes && deviceTypes.map((dt) => (
              <label key={dt.slug} style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={selectedTypes.has(dt.slug)} onChange={() => toggleType(dt.slug)} />
                {dt.label}
              </label>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button onClick={save} style={{ flex: 1, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 12px', fontWeight: 600, cursor: 'pointer' }}>
            {editingId != null ? 'Salvar Alterações' : '+ Adicionar Tool'}
          </button>
          {editingId != null && (
            <button onClick={reset} style={{ background: '#1e293b', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '7px 12px', cursor: 'pointer' }}>
              Cancelar
            </button>
          )}
        </div>

        {msg && <div style={{ fontSize: 11, color: msg.includes('Erro') ? '#f87171' : '#34d399', marginBottom: 8 }}>{msg}</div>}

        <div style={{ borderTop: '1px solid var(--noc-border, #1e293b)', paddingTop: 10 }}>
          <strong style={{ fontSize: 12, color: 'var(--noc-muted, #94a3b8)' }}>Tools Cadastradas ({tools.length})</strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
            {tools.map((tl) => (
              <div key={tl.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', background: 'var(--noc-input, #0f172a)', borderRadius: 6 }}>
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {tl.name}{' '}
                    <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, marginLeft: 4, background: '#1e293b', color: '#93c5fd' }}>
                      {tl.tool_type}
                    </span>
                    <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, marginLeft: 4, background: '#1e293b', color: '#c084fc' }}>
                      {tl.device_types === '*' ? 'Todos' : tl.device_types}
                    </span>
                  </div>
                  {tl.command && <div style={{ fontSize: 10.5, color: '#94a3b8', fontFamily: 'monospace' }}>{tl.command}</div>}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={() => startEdit(tl)} style={{ background: '#1e293b', color: '#c4b5fd', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}>
                    Editar
                  </button>
                  <button onClick={() => fetch(`/api/tools/${tl.id}`, { method: 'DELETE' }).then(load)} style={{ background: '#3f151d', color: '#fca5a5', border: 'none', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}>
                    Excluir
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

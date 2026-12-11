import { useEffect, useState } from 'react'

interface Channel {
  id: number
  name: string
  channel_type: string
  body_template: string
  enabled: boolean
  is_global?: boolean
}

interface Props {
  onClose: () => void
}

const defaultTgText = `👨‍💻 *NOC Topology*\n\nDispositivo: *{{.DeviceName}}* ({{.DeviceIP}})\n💬 {{.Notes}}\nStatus: *{{.Status}}*\nTempo fora: {{.Downtime}}\n{{.Emoji}}`

export function AlertsModal({ onClose }: Props) {
  const [channels, setChannels] = useState<Channel[]>([])
  const [name, setName] = useState('')
  const [cType, setCType] = useState<'telegram' | 'webhook'>('telegram')
  const [url, setUrl] = useState('')
  const [chatId, setChatId] = useState('')
  const [tgText, setTgText] = useState(defaultTgText)
  const [body, setBody] = useState('{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","status":"{{.Status}}","downtime":"{{.Downtime}}","notes":"{{.Notes}}","message":"{{.Message}}"}')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [isGlobal, setIsGlobal] = useState(true)
  const [msg, setMsg] = useState<string | null>(null)

  const load = () => {
    fetch('/api/channels').then((r) => r.json()).then((d) => setChannels(d || [])).catch(() => {})
  }
  useEffect(() => { load() }, [])

  const resetForm = () => {
    setEditingId(null)
    setName('')
    setUrl('')
    setChatId('')
    setIsGlobal(true)
    setTgText(defaultTgText)
    setBody('{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","status":"{{.Status}}","downtime":"{{.Downtime}}","notes":"{{.Notes}}","message":"{{.Message}}"}')
  }

  const startEdit = (ch: Channel) => {
    setEditingId(ch.id)
    setName(ch.name)
    setUrl('')
    setIsGlobal(ch.is_global !== false)
    const t = ch.channel_type === 'telegram' ? 'telegram' : 'webhook'
    setCType(t)
    if (t === 'telegram') {
      try {
        const parsed = JSON.parse(ch.body_template || '{}')
        setChatId(parsed.chat_id || '')
        setTgText(parsed.text || defaultTgText)
      } catch {
        setChatId('')
        setTgText(ch.body_template || defaultTgText)
      }
    } else {
      setBody(ch.body_template || '')
    }
    setMsg(null)
  }

  const submit = () => {
    if (!name.trim()) return
    if (editingId == null && !url.trim()) return
    const finalBody =
      cType === 'telegram'
        ? JSON.stringify({
            chat_id: chatId.trim(),
            parse_mode: 'Markdown',
            text: tgText
          })
        : body
    const endpoint = editingId != null ? `/api/channels/${editingId}` : '/api/channels'
    const method = editingId != null ? 'PUT' : 'POST'
    fetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), channel_type: cType, url: url.trim(), body_template: finalBody, is_global: isGlobal })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        const wasEdit = editingId != null
        resetForm()
        setMsg(wasEdit ? 'Canal atualizado!' : 'Canal cadastrado!')
        load()
      })
      .catch(() => setMsg('Erro ao salvar canal'))
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 70 }} onClick={onClose}>
      <div style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 520, maxWidth: '95vw', maxHeight: '88vh', overflowY: 'auto', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 14, color: '#38bdf8' }}>Alarmes HTTP & Telegram</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 130px', gap: 8, marginBottom: 8 }}>
          <input placeholder="Nome do canal (ex: NOC Telegram)" value={name} onChange={(e) => setName(e.target.value)} style={{ background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 12 }} />
          <select value={cType} onChange={(e) => setCType(e.target.value as 'telegram' | 'webhook')} style={{ background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}>
            <option value="telegram">Telegram</option>
            <option value="webhook">Webhook HTTP</option>
          </select>
        </div>

        <input
          placeholder={
            editingId != null
              ? 'Nova URL / Bot Token (deixe vazio para manter atual)'
              : cType === 'telegram'
                ? 'https://api.telegram.org/bot<TOKEN>/sendMessage'
                : 'https://seu-webhook.com/alerta'
          }
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 12, marginBottom: 8, boxSizing: 'border-box' }}
        />

        {cType === 'telegram' ? (
          <>
            <input
              placeholder="Chat ID / Grupo Telegram (ex: -100123456789)"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 12, marginBottom: 8, boxSizing: 'border-box' }}
            />
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Mensagem personalizada (suporta Markdown *negrito*):</div>
            <textarea rows={5} value={tgText} onChange={(e) => setTgText(e.target.value)} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 11, marginBottom: 6, boxSizing: 'border-box', fontFamily: 'monospace' }} />
          </>
        ) : (
          <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 11, marginBottom: 6, boxSizing: 'border-box', fontFamily: 'monospace' }} />
        )}

        <div style={{ fontSize: 10.5, color: '#64748b', marginBottom: 8, lineHeight: 1.5 }}>
          Variáveis: <code>{'{{.DeviceName}}'}</code>, <code>{'{{.DeviceIP}}'}</code>, <code>{'{{.ProbeName}}'}</code>, <code>{'{{.Status}}'}</code>, <code>{'{{.Emoji}}'}</code>, <code>{'{{.Downtime}}'}</code>, <code>{'{{.NotesList}}'}</code> (lista de notas), <code>{'{{.TechnicalNotes}}'}</code> (notas/detalhes técnicos), <code>{'{{.Notes}}'}</code>, <code>{'{{.Message}}'}</code>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, fontSize: 11.5, cursor: 'pointer', color: '#e2e8f0' }}>
          <input type="checkbox" checked={isGlobal} onChange={(e) => setIsGlobal(e.target.checked)} />
          <span>🌐 Disparo Global padrão <span style={{ color: '#94a3b8', fontSize: 10.5 }}>(desmarque para usar apenas em Mapas/Devices específicos)</span></span>
        </label>

        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <button onClick={submit} style={{ flex: 1, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 12px', fontWeight: 600, cursor: 'pointer' }}>
            {editingId != null ? 'Salvar Alterações' : 'Adicionar Canal de Alarme'}
          </button>
          {editingId != null && (
            <button onClick={resetForm} style={{ background: '#1e293b', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '7px 12px', cursor: 'pointer' }}>
              Cancelar
            </button>
          )}
        </div>

        {msg && <div style={{ fontSize: 11, color: '#34d399', marginBottom: 8 }}>{msg}</div>}

        <div style={{ borderTop: '1px solid #1e293b', paddingTop: 10 }}>
          <strong style={{ fontSize: 12, color: '#94a3b8' }}>Canais Cadastrados ({channels.length})</strong>
          {channels.map((ch) => (
            <div key={ch.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', background: 'var(--noc-input, #0f172a)', borderRadius: 6, marginTop: 6 }}>
              <div>
                <div style={{ fontWeight: 600 }}>
                  {ch.name}{' '}
                  <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, marginLeft: 4, background: ch.enabled ? '#14532d' : '#1e293b', color: ch.enabled ? '#86efac' : '#94a3b8' }}>
                    {ch.enabled ? 'ATIVO' : 'INATIVO'}
                  </span>
                  <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, marginLeft: 4, background: ch.is_global !== false ? '#0c4a6e' : '#3b0764', color: ch.is_global !== false ? '#7dd3fc' : '#d8b4fe' }}>
                    {ch.is_global !== false ? '🌐 GLOBAL' : '🎯 SÓ VINCULADO'}
                  </span>
                </div>
                <div style={{ fontSize: 10, color: '#64748b' }}>{ch.channel_type.toUpperCase()}</div>
              </div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button
                  onClick={() => fetch(`/api/channels/${ch.id}/toggle-global`, { method: 'PATCH' }).then(load)}
                  title="Alternar se este canal dispara no Global padrão ou apenas quando vinculado a Mapa/Device"
                  style={{ background: '#1e293b', color: '#7dd3fc', border: '1px solid #334155', borderRadius: 5, padding: '4px 7px', fontSize: 10.5, cursor: 'pointer' }}
                >
                  {ch.is_global !== false ? 'Restringir' : 'Tornar Global'}
                </button>
                <button
                  onClick={() => startEdit(ch)}
                  style={{ background: '#1e293b', color: '#c4b5fd', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                >
                  Editar
                </button>
                <button
                  onClick={() => fetch(`/api/channels/${ch.id}/toggle`, { method: 'PATCH' }).then(load)}
                  style={{ background: '#1e293b', color: ch.enabled ? '#fde68a' : '#86efac', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                >
                  {ch.enabled ? 'Desativar' : 'Ativar'}
                </button>
                <button
                  onClick={() => {
                    fetch(`/api/channels/${ch.id}/test`, { method: 'POST' })
                      .then((r) => r.json())
                      .then((res) => setMsg(`Teste "${ch.name}": HTTP ${res.http_status || 'erro'}`))
                      .catch(() => setMsg('Falha no teste'))
                  }}
                  style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                >
                  Testar
                </button>
                <button
                  onClick={() => fetch(`/api/channels/${ch.id}`, { method: 'DELETE' }).then(load)}
                  style={{ background: '#3f151d', color: '#fca5a5', border: 'none', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                >
                  Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

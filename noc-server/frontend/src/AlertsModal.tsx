import { useEffect, useMemo, useRef, useState } from 'react'
import { FloatingModal } from './FloatingModal'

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

const defaultTgText = `👨‍💻 *NOC Topology*\n\nDispositivo: *{{.DeviceName}}* ({{.DeviceIP}})\n💬 {{.TechnicalNotes}}\nStatus: *{{.Status}}*\nTempo fora: {{.Downtime}}\n{{.Emoji}}`

const ALERT_VARS: { token: string; label: string }[] = [
  { token: '{{.DeviceName}}', label: 'Nome do Device' },
  { token: '{{.DeviceIP}}', label: 'IP' },
  { token: '{{.DstDeviceName}}', label: 'Device Destino (Cabo)' },
  { token: '{{.DstDeviceIP}}', label: 'IP Destino (Cabo)' },
  { token: '{{.ProbeName}}', label: 'Serviço/Cabo' },
  { token: '{{.Status}}', label: 'Status (UP/DOWN)' },
  { token: '{{.Emoji}}', label: 'Emoji' },
  { token: '{{.Downtime}}', label: 'Tempo fora' },
  { token: '{{.NotesList}}', label: 'Nota (Lista)' },
  { token: '{{.TechnicalNotes}}', label: 'Notas Técnicas' },
  { token: '{{.Notes}}', label: 'Notas (Compat.)' },
  { token: '{{.Message}}', label: 'Mensagem' },
  { token: '{{.LastSignal}}', label: 'Último Sinal (Cabo)' },
  { token: '{{.CableRx}}', label: 'Sinal Rx (Cabo)' },
  { token: '{{.CableTx}}', label: 'Sinal Tx (Cabo)' },
  { token: '{{.Rebooted}}', label: 'Rebootou (bool)' },
  { token: '{{.UptimeBefore}}', label: 'Uptime Antes' },
  { token: '{{.UptimeNow}}', label: 'Uptime Atual' }
]

const ALERT_SNIPPETS: { token: string; label: string }[] = [
  { token: '{{ if .IsDown }}🔴 CAIU{{ else }}🟢 VOLTOU{{ end }}', label: 'if/else IsDown' },
  { token: '{{ if hasPrefix .ProbeName "Cabo " }}🔌 CABO{{ else }}🖥️ DEVICE{{ end }}', label: 'if hasPrefix Cabo' },
  { token: '{{ if .Rebooted }}🔄 Reboot detectado (uptime: {{.UptimeNow}}){{ end }}', label: 'if Rebooted' },
  { token: '{{ if .LastSignal }}📶 Último sinal: {{.LastSignal}}{{ end }}', label: 'if LastSignal' },
  { token: '{{ iif .IsDown "CRÍTICO" "NORMAL" }}', label: 'iif(cond, A, B)' },
  { token: '{{ if .Downtime }}Fora há: {{.Downtime}}{{ end }}', label: 'if Downtime' },
  { token: '{{ default .TechnicalNotes "Sem observações" }}', label: 'default(val, texto)' },
  { token: '{{ upper .DeviceName }}', label: 'upper()' }
]

const TPL_KEYWORDS = new Set(['if', 'else', 'end', 'range', 'with', 'define', 'template', 'not', 'and', 'or', 'eq', 'ne', 'lt', 'le', 'gt', 'ge'])
const TPL_FUNCS = new Set(['hasPrefix', 'hasSuffix', 'contains', 'upper', 'lower', 'trim', 'replace', 'iif', 'default'])

function renderTemplateTagTokens(tag: string, keyPrefix: string) {
  const inner = tag.slice(2, -2)
  const parts = inner.split(/("[^"]*"|`[^`]*`|\s+|\.[A-Za-z0-9_]+|[A-Za-z_][A-Za-z0-9_]*)/g).filter(Boolean)
  return (
    <span key={keyPrefix} style={{ background: 'rgba(56, 189, 248, 0.1)', borderRadius: 3 }}>
      <span style={{ color: '#64748b' }}>{'{{'}</span>
      {parts.map((part, idx) => {
        if (/^\s+$/.test(part)) return <span key={idx}>{part}</span>
        if ((part.startsWith('"') && part.endsWith('"')) || (part.startsWith('`') && part.endsWith('`'))) {
          return <span key={idx} style={{ color: '#fbbf24' }}>{part}</span>
        }
        if (part.startsWith('.')) {
          return <span key={idx} style={{ color: '#34d399', fontWeight: 600 }}>{part}</span>
        }
        if (TPL_KEYWORDS.has(part)) {
          return <span key={idx} style={{ color: '#c084fc', fontWeight: 600 }}>{part}</span>
        }
        if (TPL_FUNCS.has(part)) {
          return <span key={idx} style={{ color: '#38bdf8', fontWeight: 600 }}>{part}</span>
        }
        return <span key={idx} style={{ color: '#e2e8f0' }}>{part}</span>
      })}
      <span style={{ color: '#64748b' }}>{'}}'}</span>
    </span>
  )
}

function renderPlainHighlight(text: string, mode: 'telegram' | 'webhook', keyPrefix: string) {
  if (mode === 'telegram') {
    const segs = text.split(/(\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g).filter(Boolean)
    return segs.map((seg, i) => {
      if (seg.startsWith('*') && seg.endsWith('*') && seg.length > 2) {
        return <span key={`${keyPrefix}-${i}`} style={{ color: '#f8fafc', fontWeight: 700 }}>{seg}</span>
      }
      if (seg.startsWith('_') && seg.endsWith('_') && seg.length > 2) {
        return <span key={`${keyPrefix}-${i}`} style={{ color: '#cbd5e1', fontStyle: 'italic' }}>{seg}</span>
      }
      if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
        return <span key={`${keyPrefix}-${i}`} style={{ color: '#fde68a' }}>{seg}</span>
      }
      return <span key={`${keyPrefix}-${i}`} style={{ color: 'var(--noc-text, #e2e8f0)' }}>{seg}</span>
    })
  }
  const segs = text.split(/("[^"\\]*(?:\\.[^"\\]*)*"\s*:|"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]])/g).filter(Boolean)
  return segs.map((seg, i) => {
    if (/^"[^"]*"\s*:$/.test(seg)) {
      return <span key={`${keyPrefix}-${i}`} style={{ color: '#7dd3fc' }}>{seg}</span>
    }
    if (seg.startsWith('"')) {
      return <span key={`${keyPrefix}-${i}`} style={{ color: '#fde68a' }}>{seg}</span>
    }
    if (/^[{}[\]]$/.test(seg)) {
      return <span key={`${keyPrefix}-${i}`} style={{ color: '#94a3b8', fontWeight: 600 }}>{seg}</span>
    }
    return <span key={`${keyPrefix}-${i}`} style={{ color: 'var(--noc-text, #e2e8f0)' }}>{seg}</span>
  })
}

function renderHighlightedScript(value: string, mode: 'telegram' | 'webhook') {
  const chunks = value.split(/(\{\{[\s\S]*?\}\})/g)
  const nodes = chunks.map((chunk, idx) => {
    if (!chunk) return null
    if (chunk.startsWith('{{') && chunk.endsWith('}}')) {
      return renderTemplateTagTokens(chunk, `t-${idx}`)
    }
    return renderPlainHighlight(chunk, mode, `p-${idx}`)
  })
  // Trailing newline keeps <pre> height in sync with <textarea> when ending with \n
  return <>{nodes}{value.endsWith('\n') ? '\n ' : null}</>
}

function renderTelegramPreviewNodes(text: string) {
  const segs = text.split(/(\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g)
  return segs.map((seg, i) => {
    if (!seg) return null
    if (seg.startsWith('*') && seg.endsWith('*') && seg.length > 2) {
      return <strong key={i} style={{ fontWeight: 700 }}>{seg.slice(1, -1)}</strong>
    }
    if (seg.startsWith('_') && seg.endsWith('_') && seg.length > 2) {
      return <em key={i} style={{ fontStyle: 'italic' }}>{seg.slice(1, -1)}</em>
    }
    if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
      return (
        <code key={i} style={{ background: 'rgba(148,163,184,0.18)', padding: '1px 4px', borderRadius: 4, fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>
          {seg.slice(1, -1)}
        </code>
      )
    }
    return <span key={i}>{seg}</span>
  })
}

export function AlertsModal({ onClose }: Props) {
  const [channels, setChannels] = useState<Channel[]>([])
  const [name, setName] = useState('')
  const [cType, setCType] = useState<'telegram' | 'webhook'>('telegram')
  const [url, setUrl] = useState('')
  const [chatId, setChatId] = useState('')
  const [tgText, setTgText] = useState(defaultTgText)
  const [body, setBody] = useState('{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","status":"{{.Status}}","downtime":"{{.Downtime}}","notes":"{{.TechnicalNotes}}","notes_list":"{{.NotesList}}","message":"{{.Message}}"}')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [isGlobal, setIsGlobal] = useState(true)
  const [msg, setMsg] = useState<string | null>(null)
  const [previewScenario, setPreviewScenario] = useState<'device_down' | 'device_up' | 'cable_down' | 'cable_up'>('device_down')
  const [previewData, setPreviewData] = useState<{ ok: boolean; error?: string; rendered_payload?: string; rendered_text?: string } | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const highlightPreRef = useRef<HTMLPreElement>(null)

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
    setBody('{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","status":"{{.Status}}","downtime":"{{.Downtime}}","notes":"{{.TechnicalNotes}}","notes_list":"{{.NotesList}}","message":"{{.Message}}"}')
    setMsg(null)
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

  const insertVarAtCursor = (token: string) => {
    const el = textareaRef.current
    const current = cType === 'telegram' ? tgText : body
    if (!el) {
      if (cType === 'telegram') setTgText(current + token)
      else setBody(current + token)
      return
    }
    const start = el.selectionStart ?? current.length
    const end = el.selectionEnd ?? current.length
    const next = current.slice(0, start) + token + current.slice(end)
    if (cType === 'telegram') setTgText(next)
    else setBody(next)
    window.requestAnimationFrame(() => {
      el.focus()
      const caret = start + token.length
      el.setSelectionRange(caret, caret)
    })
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
        if (!wasEdit) resetForm()
        setMsg(wasEdit ? '✓ Canal atualizado!' : '✓ Canal cadastrado!')
        load()
      })
      .catch(() => setMsg('❌ Erro ao salvar canal'))
  }

  const activeChannel = editingId != null ? channels.find((c) => c.id === editingId) || null : null

  const currentTemplatePayload = useMemo(() => {
    if (cType === 'telegram') {
      return JSON.stringify({
        chat_id: chatId.trim(),
        parse_mode: 'Markdown',
        text: tgText
      })
    }
    return body
  }, [cType, chatId, tgText, body])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetch('/api/channels/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel_type: cType,
          body_template: currentTemplatePayload,
          scenario: previewScenario
        })
      })
        .then((r) => r.json())
        .then((d) => setPreviewData(d))
        .catch(() => {})
    }, 180)
    return () => window.clearTimeout(timer)
  }, [cType, currentTemplatePayload, previewScenario])

  const editorValue = cType === 'telegram' ? tgText : body
  const highlightedContent = useMemo(() => renderHighlightedScript(editorValue, cType), [editorValue, cType])

  const formattedWebhookPreview = useMemo(() => {
    const raw = previewData?.rendered_payload || ''
    if (!raw) return { text: '', validJson: false }
    try {
      return { text: JSON.stringify(JSON.parse(raw), null, 2), validJson: true }
    } catch {
      return { text: raw, validJson: false }
    }
  }, [previewData?.rendered_payload])

  const syncEditorScroll = () => {
    if (textareaRef.current && highlightPreRef.current) {
      highlightPreRef.current.scrollTop = textareaRef.current.scrollTop
      highlightPreRef.current.scrollLeft = textareaRef.current.scrollLeft
    }
  }

  return (
    <FloatingModal
      title="🔔 Alarmes HTTP & Telegram"
      initialWidth={1080}
      initialHeight={640}
      minWidth={680}
      minHeight={440}
      zIndex={135}
      minimizedBottom={16}
      minimizedLeft={16}
      onClose={onClose}
    >
      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '250px 1fr', gap: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, borderRight: '1px solid var(--noc-border, #1e293b)', paddingRight: 12 }}>
          <button
            type="button"
            onClick={resetForm}
            style={{
              width: '100%',
              background: editingId == null ? '#0284c7' : '#1e293b',
              color: '#fff',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '7px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              marginBottom: 10
            }}
          >
            + Novo Canal de Alarme
          </button>

          <div style={{ fontSize: 11, fontWeight: 600, color: '#94a3b8', marginBottom: 6 }}>
            Canais Cadastrados ({channels.length})
          </div>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {channels.map((ch) => {
              const selected = editingId === ch.id
              return (
                <div
                  key={ch.id}
                  onClick={() => startEdit(ch)}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 7,
                    cursor: 'pointer',
                    background: selected ? 'rgba(56, 189, 248, 0.14)' : 'var(--noc-input, #0f172a)',
                    border: `1px solid ${selected ? '#38bdf8' : 'var(--noc-border, #1e293b)'}`
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4 }}>{ch.name}</div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: '#1e293b', color: '#93c5fd', fontWeight: 600 }}>
                      {ch.channel_type.toUpperCase()}
                    </span>
                    <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: ch.enabled ? '#14532d' : '#3f151d', color: ch.enabled ? '#86efac' : '#fca5a5' }}>
                      {ch.enabled ? 'ATIVO' : 'INATIVO'}
                    </span>
                    <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: ch.is_global !== false ? '#0c4a6e' : '#3b0764', color: ch.is_global !== false ? '#7dd3fc' : '#d8b4fe' }}>
                      {ch.is_global !== false ? 'GLOBAL' : 'RESTRITO'}
                    </span>
                  </div>
                </div>
              )
            })}
            {channels.length === 0 && (
              <div style={{ fontSize: 11, color: '#64748b', padding: 12, textAlign: 'center' }}>
                Nenhum canal cadastrado ainda.
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto', paddingRight: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ fontSize: 13, color: '#e2e8f0' }}>
              {activeChannel ? `Editando: ${activeChannel.name}` : 'Novo Canal de Alarme'}
            </strong>
            {activeChannel && (
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => fetch(`/api/channels/${activeChannel.id}/toggle-global`, { method: 'PATCH' }).then(load)}
                  style={{ background: '#1e293b', color: '#7dd3fc', border: '1px solid #334155', borderRadius: 5, padding: '3px 8px', fontSize: 10.5, cursor: 'pointer' }}
                >
                  {activeChannel.is_global !== false ? 'Restringir' : 'Tornar Global'}
                </button>
                <button
                  type="button"
                  onClick={() => fetch(`/api/channels/${activeChannel.id}/toggle`, { method: 'PATCH' }).then(load)}
                  style={{ background: '#1e293b', color: activeChannel.enabled ? '#fde68a' : '#86efac', border: '1px solid #334155', borderRadius: 5, padding: '3px 8px', fontSize: 10.5, cursor: 'pointer' }}
                >
                  {activeChannel.enabled ? 'Desativar' : 'Ativar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    fetch(`/api/channels/${activeChannel.id}/test`, { method: 'POST' })
                      .then((r) => r.json())
                      .then((res) => setMsg(`Teste "${activeChannel.name}": HTTP ${res.http_status || 'erro'}`))
                      .catch(() => setMsg('❌ Falha no teste'))
                  }}
                  style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '3px 8px', fontSize: 10.5, cursor: 'pointer' }}
                >
                  Testar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm(`Excluir canal "${activeChannel.name}"?`)) return
                    fetch(`/api/channels/${activeChannel.id}`, { method: 'DELETE' }).then(() => {
                      resetForm()
                      load()
                    })
                  }}
                  style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 5, padding: '3px 8px', fontSize: 10.5, cursor: 'pointer' }}
                >
                  Excluir
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 8, marginBottom: 8 }}>
            <input
              placeholder="Nome do canal (ex: NOC Telegram)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
            />
            <select
              value={cType}
              onChange={(e) => setCType(e.target.value as 'telegram' | 'webhook')}
              style={{ background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
            >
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
            style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12, marginBottom: 8, boxSizing: 'border-box' }}
          />

          {cType === 'telegram' && (
            <input
              placeholder="Chat ID / Grupo Telegram (ex: -100123456789)"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12, marginBottom: 8, boxSizing: 'border-box' }}
            />
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 8, alignItems: 'stretch' }}>
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{cType === 'telegram' ? 'Mensagem (Markdown + Go Template):' : 'Payload JSON do Webhook:'}</span>
                <span style={{ fontSize: 9.5, color: '#38bdf8' }}>Syntax Highlight</span>
              </div>
              <div
                style={{
                  position: 'relative',
                  flex: 1,
                  minHeight: 190,
                  background: 'var(--noc-input, #0f172a)',
                  border: '1px solid var(--noc-border, #334155)',
                  borderRadius: 6,
                  overflow: 'hidden'
                }}
              >
                <pre
                  ref={highlightPreRef}
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    margin: 0,
                    padding: '8px 10px',
                    fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 11.5,
                    lineHeight: '1.55',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    overflowWrap: 'anywhere',
                    overflow: 'hidden',
                    pointerEvents: 'none',
                    boxSizing: 'border-box'
                  }}
                >
                  {highlightedContent}
                </pre>
                <textarea
                  ref={textareaRef}
                  value={editorValue}
                  onChange={(e) => (cType === 'telegram' ? setTgText(e.target.value) : setBody(e.target.value))}
                  onScroll={syncEditorScroll}
                  spellCheck={false}
                  style={{
                    position: 'relative',
                    zIndex: 1,
                    width: '100%',
                    height: '100%',
                    minHeight: 190,
                    background: 'transparent',
                    color: 'transparent',
                    caretColor: 'var(--noc-text, #e2e8f0)',
                    border: 'none',
                    outline: 'none',
                    padding: '8px 10px',
                    margin: 0,
                    fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 11.5,
                    lineHeight: '1.55',
                    resize: 'vertical',
                    boxSizing: 'border-box',
                    overflowY: 'auto'
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span>👁️ Preview em tempo real</span>
                <select
                  value={previewScenario}
                  onChange={(e) => setPreviewScenario(e.target.value as 'device_down' | 'device_up' | 'cable_down' | 'cable_up')}
                  style={{
                    background: 'var(--noc-input, #0f172a)',
                    color: 'var(--noc-text, #e2e8f0)',
                    border: '1px solid var(--noc-border, #334155)',
                    borderRadius: 4,
                    padding: '2px 6px',
                    fontSize: 10.5
                  }}
                >
                  <option value="device_down">Dispositivo DOWN</option>
                  <option value="device_up">Dispositivo UP</option>
                  <option value="cable_down">Cabo DOWN</option>
                  <option value="cable_up">Cabo UP</option>
                </select>
              </div>
              <div
                style={{
                  flex: 1,
                  minHeight: 190,
                  maxHeight: 260,
                  overflowY: 'auto',
                  background: cType === 'telegram' ? '#0e1621' : 'var(--noc-input, #0f172a)',
                  border: `1px solid ${previewData && !previewData.ok ? '#ef4444' : 'var(--noc-border, #334155)'}`,
                  borderRadius: 6,
                  padding: 10,
                  boxSizing: 'border-box'
                }}
              >
                {previewData && !previewData.ok && (
                  <div style={{ background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.45)', color: '#fca5a5', borderRadius: 5, padding: '6px 8px', fontSize: 10.5, marginBottom: 8, fontFamily: 'JetBrains Mono, monospace' }}>
                    ❌ Erro no template: {previewData.error}
                  </div>
                )}

                {cType === 'telegram' ? (
                  <div
                    style={{
                      background: '#182533',
                      color: '#f1f5f9',
                      borderRadius: '10px 10px 10px 4px',
                      padding: '8px 10px',
                      fontSize: 12,
                      lineHeight: '1.45',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      border: '1px solid rgba(148, 163, 184, 0.15)'
                    }}
                  >
                    {renderTelegramPreviewNodes(previewData?.rendered_text ?? tgText)}
                  </div>
                ) : (
                  <div>
                    <div style={{ fontSize: 10, marginBottom: 4, color: formattedWebhookPreview.validJson ? '#34d399' : '#fbbf24' }}>
                      {formattedWebhookPreview.validJson ? '✓ JSON válido' : '⚠ Payload não é JSON válido'}
                    </div>
                    <pre
                      style={{
                        margin: 0,
                        fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: 11,
                        lineHeight: '1.45',
                        color: '#cbd5e1',
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word'
                      }}
                    >
                      {formattedWebhookPreview.text}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 5 }}>
              Clique em uma variável para inserir na posição do cursor:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {ALERT_VARS.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => insertVarAtCursor(v.token)}
                  title={`Inserir ${v.token}`}
                  style={{
                    background: 'rgba(56, 189, 248, 0.12)',
                    color: '#7dd3fc',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                    borderRadius: 999,
                    padding: '3px 9px',
                    fontSize: 10.5,
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                >
                  + {v.label} <span style={{ opacity: 0.75, fontFamily: 'JetBrains Mono, monospace', fontSize: 9.5 }}>{v.token}</span>
                </button>
              ))}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)', marginTop: 8, marginBottom: 5 }}>
              Condicionais & programação (estilo The Dude / Go Template):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {ALERT_SNIPPETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => insertVarAtCursor(s.token)}
                  title={`Inserir ${s.token}`}
                  style={{
                    background: 'rgba(168, 85, 247, 0.14)',
                    color: '#a855f7',
                    border: '1px solid rgba(168, 85, 247, 0.35)',
                    borderRadius: 999,
                    padding: '3px 9px',
                    fontSize: 10.5,
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                >
                  + {s.label}
                </button>
              ))}
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12, fontSize: 11.5, cursor: 'pointer', color: 'var(--noc-text, #e2e8f0)' }}>
            <input type="checkbox" checked={isGlobal} onChange={(e) => setIsGlobal(e.target.checked)} />
            <span>🌐 Disparo Global padrão <span style={{ color: '#94a3b8', fontSize: 10.5 }}>(desmarque para usar apenas em Mapas/Devices específicos)</span></span>
          </label>

          {msg && <div style={{ fontSize: 11.5, color: msg.includes('❌') ? '#f87171' : '#34d399', marginBottom: 8 }}>{msg}</div>}

          <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
            <button onClick={submit} style={{ flex: 1, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontWeight: 600, cursor: 'pointer' }}>
              {editingId != null ? 'Salvar Alterações' : 'Adicionar Canal de Alarme'}
            </button>
            {editingId != null && (
              <button onClick={resetForm} style={{ background: '#1e293b', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '8px 12px', cursor: 'pointer' }}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      </div>
    </FloatingModal>
  )
}

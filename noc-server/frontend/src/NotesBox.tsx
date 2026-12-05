import { useEffect, useState } from 'react'

interface NoteItem {
  id: number
  entity_type: string
  entity_id: number
  content: string
  created_at: number
}

interface Props {
  entityType: 'device' | 'service' | 'probe' | 'link' | 'map'
  entityId: number
  title?: string
}

export function NotesBox({ entityType, entityId, title = 'Notas Anexadas' }: Props) {
  const [notes, setNotes] = useState<NoteItem[]>([])
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingText, setEditingText] = useState('')

  const load = () => {
    if (!entityId) return
    fetch(`/api/notes?entity_type=${entityType}&entity_id=${entityId}`)
      .then((r) => r.json())
      .then((list: NoteItem[]) => setNotes(Array.isArray(list) ? list : []))
      .catch(() => setNotes([]))
  }

  useEffect(() => {
    setDraft('')
    load()
  }, [entityType, entityId])

  const addNote = () => {
    const content = draft.trim()
    if (!content || saving) return
    setSaving(true)
    fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity_type: entityType, entity_id: entityId, content })
    })
      .then((r) => {
        if (r.ok) {
          setDraft('')
          load()
        }
      })
      .finally(() => setSaving(false))
  }

  const removeNote = (id: number) => {
    fetch(`/api/notes/${id}`, { method: 'DELETE' }).then(() => load())
  }

  const saveEdit = (id: number) => {
    const content = editingText.trim()
    if (!content) return
    fetch(`/api/notes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content })
    }).then((r) => {
      if (r.ok) {
        setEditingId(null)
        setEditingText('')
        load()
      }
    })
  }

  return (
    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--noc-border, #1e293b)' }}>
      <strong style={{ fontSize: 12, color: '#a78bfa' }}>
        {title} ({notes.length})
      </strong>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Escrever nova nota..."
          style={{
            width: '100%',
            background: 'var(--noc-input, #0f172a)',
            color: 'var(--noc-text, #e2e8f0)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 12,
            boxSizing: 'border-box',
            resize: 'vertical'
          }}
        />
        <button
          disabled={!draft.trim() || saving}
          onClick={addNote}
          style={{
            alignSelf: 'flex-end',
            background: '#6d28d9',
            color: '#fff',
            border: 'none',
            borderRadius: 5,
            padding: '4px 10px',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
            opacity: !draft.trim() || saving ? 0.5 : 1
          }}
        >
          {saving ? 'Salvando...' : '+ Adicionar Nota'}
        </button>
      </div>

      {notes.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
          {notes.map((n) => (
            <div
              key={n.id}
              style={{
                background: 'var(--noc-input, #0f172a)',
                border: '1px solid var(--noc-border, #1e293b)',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 11
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                <span style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)' }}>
                  {new Date(n.created_at * 1000).toLocaleString('pt-BR')}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    onClick={() => { setEditingId(n.id); setEditingText(n.content) }}
                    title="Editar nota"
                    style={{ background: 'none', border: 'none', color: '#93c5fd', cursor: 'pointer', fontSize: 12, padding: 0 }}
                  >
                    ✎
                  </button>
                  <button
                    onClick={() => removeNote(n.id)}
                    title="Excluir nota"
                    style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 12, padding: 0 }}
                  >
                    ✕
                  </button>
                </div>
              </div>
              {editingId === n.id ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4 }}>
                  <textarea
                    rows={2}
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    style={{
                      width: '100%',
                      background: 'var(--noc-panel, #0b1220)',
                      color: 'var(--noc-text, #e2e8f0)',
                      border: '1px solid #3b82f6',
                      borderRadius: 5,
                      padding: '4px 6px',
                      fontSize: 11,
                      boxSizing: 'border-box'
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                    <button
                      onClick={() => { setEditingId(null); setEditingText('') }}
                      style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 4, padding: '2px 8px', fontSize: 10, cursor: 'pointer' }}
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={() => saveEdit(n.id)}
                      style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 4, padding: '2px 8px', fontSize: 10, fontWeight: 600, cursor: 'pointer' }}
                    >
                      Salvar
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--noc-text, #e2e8f0)' }}>
                  {n.content}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

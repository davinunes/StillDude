import { useEffect, useRef, useState } from 'react'

export interface SelectOption {
  value: string | number
  label: string
  color?: string
}

interface Props {
  options: SelectOption[]
  value: string | number
  onChange: (val: string | number) => void
  placeholder?: string
}

export function SearchSelect({ options, value, onChange, placeholder = 'Pesquisar...' }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [])

  const selected = options.find((o) => o.value === value)
  const filtered = query.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <div
        onClick={() => {
          setOpen((v) => !v)
          setQuery('')
        }}
        style={{
          background: 'var(--noc-input, #0f172a)',
          color: selected?.color || 'var(--noc-text, #e2e8f0)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 6,
          padding: '6px 8px',
          fontSize: 12,
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 6
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected ? selected.label : placeholder}
        </span>
        <span style={{ fontSize: 10, opacity: 0.7 }}>▾</span>
      </div>

      {open && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '100%',
            marginTop: 2,
            background: 'var(--noc-panel, #0b1220)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            zIndex: 90,
            boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
            overflow: 'hidden'
          }}
        >
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar..."
            style={{
              width: '100%',
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: 'none',
              borderBottom: '1px solid var(--noc-border, #334155)',
              padding: '6px 8px',
              fontSize: 12,
              outline: 'none',
              boxSizing: 'border-box'
            }}
          />
          <div style={{ maxHeight: 200, overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <div style={{ padding: '8px', fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>Nenhum resultado</div>
            ) : (
              filtered.map((o) => (
                <div
                  key={String(o.value)}
                  onClick={() => {
                    onChange(o.value)
                    setOpen(false)
                  }}
                  style={{
                    padding: '6px 8px',
                    fontSize: 12,
                    cursor: 'pointer',
                    color: o.color || 'var(--noc-text, #e2e8f0)',
                    background: o.value === value ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}
                >
                  {o.label}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

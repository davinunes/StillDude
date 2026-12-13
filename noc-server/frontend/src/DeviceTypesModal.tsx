import { useState } from 'react'

export interface DeviceTypeCfg {
  slug: string
  label: string
  shape: 'rounded' | 'circle' | 'hexagon' | 'hexagon_h' | 'diamond'
  color: string
  icon_image: string
}

interface Props {
  types: DeviceTypeCfg[]
  onChanged: () => void
  onClose: () => void
}

export function DeviceTypesModal({ types, onChanged, onClose }: Props) {
  const [selectedSlug, setSelectedSlug] = useState<string>(types[0]?.slug || 'router')
  const [creating, setCreating] = useState(false)
  const [slug, setSlug] = useState('')
  const [label, setLabel] = useState('')
  const [shape, setShape] = useState<'rounded' | 'circle' | 'hexagon' | 'hexagon_h' | 'diamond'>('rounded')
  const [color, setColor] = useState('#38bdf8')
  const [iconImage, setIconImage] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const selectType = (dt: DeviceTypeCfg) => {
    setCreating(false)
    setSelectedSlug(dt.slug)
    setSlug(dt.slug)
    setLabel(dt.label)
    setShape(dt.shape)
    setColor(dt.color)
    setIconImage(dt.icon_image || '')
    setMsg(null)
  }

  useState(() => {
    if (types[0]) {
      setSlug(types[0].slug)
      setLabel(types[0].label)
      setShape(types[0].shape)
      setColor(types[0].color)
      setIconImage(types[0].icon_image || '')
    }
  })

  const startNew = () => {
    setCreating(true)
    setSelectedSlug('')
    setSlug('')
    setLabel('')
    setShape('rounded')
    setColor('#38bdf8')
    setIconImage('')
    setMsg(null)
  }

  const handleFile = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setIconImage(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const save = () => {
    if (!label.trim()) return
    if (creating) {
      if (!slug.trim()) return
      fetch('/api/device-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: slug.trim().toLowerCase(), label: label.trim(), shape, color, icon_image: iconImage })
      })
        .then((r) => {
          if (!r.ok) throw new Error()
          setCreating(false)
          setSelectedSlug(slug.trim().toLowerCase())
          setMsg('Tipo criado!')
          onChanged()
        })
        .catch(() => setMsg('Erro ao criar tipo (slug duplicado?)'))
      return
    }
    fetch(`/api/device-types/${selectedSlug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: label.trim(), shape, color, icon_image: iconImage })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        setMsg('Tipo atualizado!')
        onChanged()
      })
      .catch(() => setMsg('Erro ao atualizar tipo'))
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
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 85 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 12, padding: 18, width: 640, maxWidth: '95vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 15, color: '#38bdf8' }}>🧩 Tipos de Dispositivos & Repositório de Ícones</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '210px 1fr', gap: 14 }}>
          <div style={{ borderRight: '1px solid var(--noc-border, #1e293b)', paddingRight: 10 }}>
            <button
              onClick={startNew}
              style={{ width: '100%', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 8px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', marginBottom: 8 }}
            >
              + Novo Tipo
            </button>
            <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {types.map((dt) => (
                <div
                  key={dt.slug}
                  onClick={() => selectType(dt)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 8px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: !creating && selectedSlug === dt.slug ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                    border: !creating && selectedSlug === dt.slug ? '1px solid #38bdf8' : '1px solid transparent'
                  }}
                >
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: dt.color, flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dt.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            {creating && (
              <>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Identificador (slug)</label>
                <input style={{ ...inputSt, marginBottom: 8 }} value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="ex: firewall" />
              </>
            )}

            <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Nome de Exibição</label>
            <input style={{ ...inputSt, marginBottom: 8 }} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ex: Roteador Core" />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Formato (Shape)</label>
                <select style={inputSt} value={shape} onChange={(e) => setShape(e.target.value as DeviceTypeCfg['shape'])}>
                  <option value="rounded">Retângulo Arredondado</option>
                  <option value="circle">Círculo</option>
                  <option value="hexagon">Hexágono (Ponta p/ Cima)</option>
                  <option value="hexagon_h">Hexágono (Ponta p/ Lado)</option>
                  <option value="diamond">Losango</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Cor Base</label>
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: '100%', height: 31, border: 'none', background: 'none', cursor: 'pointer' }} />
              </div>
            </div>

            <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>
              Imagem / Ícone Personalizado (PNG, SVG, JPG)
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleFile(f)
                }}
                style={{ fontSize: 11, flex: 1 }}
              />
              {iconImage && (
                <button
                  onClick={() => setIconImage('')}
                  style={{ background: '#3f151d', color: '#fca5a5', border: 'none', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                >
                  Limpar
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 10, background: '#020617', borderRadius: 8, border: '1px solid #1e293b', marginBottom: 12 }}>
              <svg width={56} height={56} viewBox="-28 -28 56 56">
                {shape === 'circle' && <circle r={20} fill="#0f172a" stroke={color} strokeWidth={2.5} />}
                {shape === 'rounded' && <rect x={-20} y={-20} width={40} height={40} rx={9} fill="#0f172a" stroke={color} strokeWidth={2.5} />}
                {shape === 'hexagon' && <polygon points="0,-22 21,-11 21,11 0,22 -21,11 -21,-11" fill="#0f172a" stroke={color} strokeWidth={2.5} />}
                {shape === 'hexagon_h' && <polygon points="-24,0 -13,-19 13,-19 24,0 13,19 -13,19" fill="#0f172a" stroke={color} strokeWidth={2.5} />}
                {shape === 'diamond' && <polygon points="0,-22 22,0 0,22 -22,0" fill="#0f172a" stroke={color} strokeWidth={2.5} />}
                {iconImage && <image href={iconImage} x={-13} y={-13} width={26} height={26} />}
              </svg>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                Pré-visualização do nó no mapa ({shape}). A borda externa ainda indica UP/DOWN em tempo real.
              </div>
            </div>

            {msg && <div style={{ fontSize: 11, color: msg.includes('Erro') ? '#f87171' : '#34d399', marginBottom: 8 }}>{msg}</div>}

            <button onClick={save} style={{ width: '100%', background: '#15803d', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontWeight: 600, cursor: 'pointer' }}>
              {creating ? 'Criar Tipo' : 'Salvar Alterações'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

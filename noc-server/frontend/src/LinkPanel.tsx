import { useEffect, useState } from 'react'

interface LinkItem {
  id: number
  src_if_name: string
  speed_mbps: number
  curve_offset: number
  rx_bps: number
  tx_bps: number
}

interface Props {
  link: LinkItem
  onClose: () => void
  onChanged: () => void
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

export function LinkPanel({ link, onClose, onChanged }: Props) {
  const [ifName, setIfName] = useState(link.src_if_name)
  const [speed, setSpeed] = useState(link.speed_mbps)
  const [curve, setCurve] = useState(link.curve_offset)

  useEffect(() => {
    setIfName(link.src_if_name)
    setSpeed(link.speed_mbps)
    setCurve(link.curve_offset)
  }, [link.id, link.src_if_name, link.speed_mbps, link.curve_offset])

  const save = () => {
    fetch(`/api/links/${link.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ src_if_name: ifName, speed_mbps: speed, curve_offset: curve })
    }).then(() => onChanged())
  }

  const remove = () => {
    if (!window.confirm('Remover este cabo/link?')) return
    fetch(`/api/links/${link.id}`, { method: 'DELETE' }).then(() => {
      onClose()
      onChanged()
    })
  }

  return (
    <aside style={{ width: 300, background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 14, fontSize: 12, color: 'var(--noc-text, #e2e8f0)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 14, color: '#38bdf8' }}>Propriedades do Link</strong>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
      </div>

      <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Interface</label>
      <input style={inputStyle} value={ifName} onChange={(e) => setIfName(e.target.value)} />

      <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 10, marginBottom: 4 }}>Velocidade (Mbps)</label>
      <input type="number" style={inputStyle} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />

      <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 10, marginBottom: 4 }}>
        Curva Bezier (offset: {curve})
      </label>
      <input type="range" min={-120} max={120} step={5} value={curve} onChange={(e) => setCurve(Number(e.target.value))} style={{ width: '100%' }} />

      <button onClick={save} style={{ marginTop: 14, width: '100%', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Aplicar no Link
      </button>
      <button onClick={remove} style={{ marginTop: 8, width: '100%', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Excluir Link
      </button>
    </aside>
  )
}

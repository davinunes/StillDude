import { useState, useMemo } from 'react'

export interface MergeDeviceItem {
  id: number
  name: string
  primary_ip: string
}

export function MergeDevicesModal({
  primaryDevice,
  allDevices,
  onMerged,
  onClose,
}: {
  primaryDevice: MergeDeviceItem
  allDevices: MergeDeviceItem[]
  onMerged: () => void
  onClose: () => void
}) {
  const [primary, setPrimary] = useState<MergeDeviceItem>(primaryDevice)
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allDevices
      .filter((d) => d.id !== primary.id)
      .filter(
        (d) =>
          !q ||
          d.name.toLowerCase().includes(q) ||
          d.primary_ip.toLowerCase().includes(q) ||
          String(d.id).includes(q)
      )
      .sort((a, b) => {
        // Prioriza nomes ou IPs parecidos com o device principal
        const aSim =
          a.name.toLowerCase() === primary.name.toLowerCase() ||
          (primary.primary_ip && a.primary_ip === primary.primary_ip)
        const bSim =
          b.name.toLowerCase() === primary.name.toLowerCase() ||
          (primary.primary_ip && b.primary_ip === primary.primary_ip)
        if (aSim !== bSim) return aSim ? -1 : 1
        return a.name.localeCompare(b.name)
      })
  }, [allDevices, primary, search])

  const toggleId = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const swapPrimary = (newPrim: MergeDeviceItem) => {
    const oldPrim = primary
    setPrimary(newPrim)
    setSelectedIds((prev) => [
      ...prev.filter((id) => id !== newPrim.id),
      oldPrim.id,
    ])
  }

  const handleMerge = async () => {
    if (selectedIds.length === 0) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/devices/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_id: primary.id,
          source_ids: selectedIds,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      onMerged()
      onClose()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erro ao mesclar devices')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1300,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 540,
          maxWidth: '95vw',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 10,
          padding: 18,
          color: 'var(--noc-text, #e2e8f0)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.65)',
          '--border': 'var(--noc-border, #334155)',
        } as React.CSSProperties}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>🔀 Mesclar Devices Duplicados (Merge)</h3>
          <button className="btn-ghost" onClick={onClose} style={{ padding: '4px 8px' }}>✕</button>
        </div>

        <div
          style={{
            background: 'rgba(56, 189, 248, 0.08)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            borderRadius: 8,
            padding: '10px 12px',
            marginBottom: 12,
          }}
        >
          <div style={{ fontSize: 11, color: '#38bdf8', fontWeight: 600, textTransform: 'uppercase', marginBottom: 4 }}>
            Device Principal (será mantido)
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong style={{ fontSize: 14 }}>{primary.name}</strong>
              <span style={{ marginLeft: 8, fontSize: 12, color: '#94a3b8' }}>
                {primary.primary_ip || 'sem IP'} · #{primary.id}
              </span>
            </div>
          </div>
        </div>

        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 8 }}>
          Selecione os devices duplicados abaixo que serão <strong>absorvidos e removidos</strong>. Todas as referências em mapas, cabos, LAGs, probes e notas serão redirecionadas para o Device Principal.
        </div>

        <input
          type="text"
          placeholder="Filtrar duplicados por nome, IP ou ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ marginBottom: 8 }}
          autoFocus
        />

        <div
          style={{
            flex: 1,
            minHeight: 180,
            maxHeight: 280,
            overflowY: 'auto',
            border: '1px solid var(--border)',
            borderRadius: 6,
            padding: 4,
            marginBottom: 12,
          }}
        >
          {candidates.length === 0 ? (
            <div style={{ padding: 16, textAlign: 'center', color: '#64748b', fontSize: 12 }}>
              Nenhum outro device encontrado.
            </div>
          ) : (
            candidates.map((d) => {
              const checked = selectedIds.includes(d.id)
              return (
                <div
                  key={d.id}
                  onClick={() => toggleId(d.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: 5,
                    cursor: 'pointer',
                    background: checked ? 'rgba(59, 130, 246, 0.16)' : 'transparent',
                    marginBottom: 2,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {}}
                      style={{ width: 'auto', margin: 0 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {d.name}
                      </div>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>
                        {d.primary_ip || 'sem IP'} · #{d.id}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost"
                    title="Tornar este o Principal"
                    onClick={(e) => {
                      e.stopPropagation()
                      swapPrimary(d)
                    }}
                    style={{ fontSize: 11, padding: '2px 6px', whiteSpace: 'nowrap' }}
                  >
                    Tornar Principal
                  </button>
                </div>
              )
            })
          )}
        </div>

        {error && (
          <div style={{ color: '#f87171', fontSize: 12, marginBottom: 8 }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: '#94a3b8' }}>
            {selectedIds.length} duplicado(s) selecionado(s)
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={selectedIds.length === 0 || busy}
              onClick={handleMerge}
              style={{ background: selectedIds.length > 0 ? '#dc2626' : undefined }}
            >
              {busy ? 'Mesclando...' : `Mesclar (${selectedIds.length}) no Principal`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

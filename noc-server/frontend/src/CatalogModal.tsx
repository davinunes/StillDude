import { useEffect, useState } from 'react'
import { FloatingModal } from './FloatingModal'

export interface ManufacturerItem {
  id: number
  name: string
  notes: string
}

export interface DeviceModelItem {
  id: number
  manufacturer_id: number
  manufacturer_name: string
  name: string
  u_height: number
  interface_count: number
  is_chassis: boolean
  rack_width: string
  notes: string
}

export interface ModuleTypeItem {
  id: number
  manufacturer_id?: number | null
  manufacturer_name: string
  name: string
  interface_count: number
  slot_type: string
  notes: string
}

interface Props {
  canWrite: boolean
  onClose: () => void
}

const inp: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12
}

export function CatalogModal({ canWrite, onClose }: Props) {
  const [tab, setTab] = useState<'manufacturers' | 'models' | 'modules'>('models')
  const [manufacturers, setManufacturers] = useState<ManufacturerItem[]>([])
  const [models, setModels] = useState<DeviceModelItem[]>([])
  const [modules, setModules] = useState<ModuleTypeItem[]>([])

  const [mfgName, setMfgName] = useState('')
  const [mfgNotes, setMfgNotes] = useState('')

  const [modMfgId, setModMfgId] = useState<number | ''>('')
  const [modName, setModName] = useState('')
  const [modU, setModU] = useState(1)
  const [modIfaces, setModIfaces] = useState(24)
  const [modWidth, setModWidth] = useState<'19' | '10' | 'both'>('19')
  const [modChassis, setModChassis] = useState(false)

  const [mtMfgId, setMtMfgId] = useState<number | ''>('')
  const [mtName, setMtName] = useState('')
  const [mtIfaces, setMtIfaces] = useState(8)
  const [mtSlot, setMtSlot] = useState('')

  const [msg, setMsg] = useState<string | null>(null)

  const loadAll = () => {
    fetch('/api/manufacturers').then((r) => r.json()).then((d) => setManufacturers(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/device-models').then((r) => r.json()).then((d) => setModels(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/module-types').then((r) => r.json()).then((d) => setModules(Array.isArray(d) ? d : [])).catch(() => {})
  }

  useEffect(() => {
    loadAll()
  }, [])

  const createMfg = () => {
    if (!mfgName.trim()) return
    fetch('/api/manufacturers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: mfgName.trim(), notes: mfgNotes.trim() })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        setMfgName('')
        setMfgNotes('')
        setMsg('✓ Fabricante cadastrado')
        loadAll()
      })
      .catch(() => setMsg('❌ Erro ao cadastrar fabricante'))
  }

  const createModel = () => {
    if (!modMfgId || !modName.trim()) return
    fetch('/api/device-models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        manufacturer_id: Number(modMfgId),
        name: modName.trim(),
        u_height: Math.max(1, modU),
        interface_count: Math.max(0, modIfaces),
        is_chassis: modChassis,
        rack_width: modWidth
      })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        setModName('')
        setMsg('✓ Modelo cadastrado')
        loadAll()
      })
      .catch(() => setMsg('❌ Erro ao cadastrar modelo'))
  }

  const createModule = () => {
    if (!mtName.trim()) return
    fetch('/api/module-types', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        manufacturer_id: mtMfgId ? Number(mtMfgId) : null,
        name: mtName.trim(),
        interface_count: Math.max(0, mtIfaces),
        slot_type: mtSlot.trim()
      })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        setMtName('')
        setMtSlot('')
        setMsg('✓ Módulo cadastrado')
        loadAll()
      })
      .catch(() => setMsg('❌ Erro ao cadastrar módulo'))
  }

  return (
    <FloatingModal
      title="🏭 Catálogo DCIM — Fabricantes, Modelos & Módulos"
      initialWidth={860}
      initialHeight={580}
      minWidth={520}
      minHeight={380}
      zIndex={138}
      onClose={onClose}
    >
      <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
        {(
          [
            ['models', `📦 Modelos (${models.length})`],
            ['manufacturers', `🏭 Fabricantes (${manufacturers.length})`],
            ['modules', `🧩 Módulos / Chassis (${modules.length})`]
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => { setTab(k); setMsg(null) }}
            style={{
              background: tab === k ? '#0284c7' : '#1e293b',
              color: '#fff',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            {lbl}
          </button>
        ))}
      </div>

      {msg && <div style={{ marginBottom: 8, fontSize: 11.5, color: msg.includes('❌') ? '#f87171' : '#34d399' }}>{msg}</div>}

      {tab === 'manufacturers' && (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {canWrite && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8 }}>
              <input style={inp} placeholder="Nome do fabricante (ex: MikroTik, Huawei, Cisco)" value={mfgName} onChange={(e) => setMfgName(e.target.value)} />
              <input style={inp} placeholder="Observações (opcional)" value={mfgNotes} onChange={(e) => setMfgNotes(e.target.value)} />
              <button onClick={createMfg} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}>
                + Adicionar
              </button>
            </div>
          )}
          <div style={{ flex: 1, overflowY: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: 'var(--noc-input, #0f172a)', color: '#94a3b8', textAlign: 'left' }}>
                  <th style={{ padding: '7px 10px' }}>Fabricante</th>
                  <th style={{ padding: '7px 10px' }}>Observações</th>
                  {canWrite && <th style={{ padding: '7px 10px', textAlign: 'right' }}>Ações</th>}
                </tr>
              </thead>
              <tbody>
                {manufacturers.map((m) => (
                  <tr key={m.id} style={{ borderTop: '1px solid var(--noc-border, #1e293b)' }}>
                    <td style={{ padding: '7px 10px', fontWeight: 600 }}>{m.name}</td>
                    <td style={{ padding: '7px 10px', color: '#94a3b8' }}>{m.notes || '-'}</td>
                    {canWrite && (
                      <td style={{ padding: '7px 10px', textAlign: 'right' }}>
                        <button
                          onClick={() => fetch(`/api/manufacturers/${m.id}`, { method: 'DELETE' }).then(loadAll)}
                          style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}
                        >
                          Excluir
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'models' && (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {canWrite && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', display: 'grid', gridTemplateColumns: '180px 1fr 75px 90px 100px auto', gap: 8, alignItems: 'center' }}>
              <select style={inp} value={modMfgId} onChange={(e) => setModMfgId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Fabricante...</option>
                {manufacturers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input style={inp} placeholder="Modelo (ex: CCR2116-12G-4S+)" value={modName} onChange={(e) => setModName(e.target.value)} />
              <input type="number" min={1} max={48} style={inp} title="Altura em Us" placeholder="U" value={modU} onChange={(e) => setModU(Number(e.target.value) || 1)} />
              <input type="number" min={0} style={inp} title="Qtd. Interfaces" placeholder="Portas" value={modIfaces} onChange={(e) => setModIfaces(Number(e.target.value) || 0)} />
              <select style={inp} value={modWidth} onChange={(e) => setModWidth(e.target.value as '19' | '10' | 'both')}>
                <option value="19">Rack 19"</option>
                <option value="10">Rack 10"</option>
                <option value="both">19" e 10"</option>
              </select>
              <button onClick={createModel} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}>
                + Modelo
              </button>
              <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#cbd5e1', cursor: 'pointer' }}>
                <input type="checkbox" checked={modChassis} onChange={(e) => setModChassis(e.target.checked)} />
                É um Chassis modular (suporta inserção de módulos/placas)
              </label>
            </div>
          )}
          <div style={{ flex: 1, overflowY: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: 'var(--noc-input, #0f172a)', color: '#94a3b8', textAlign: 'left' }}>
                  <th style={{ padding: '7px 10px' }}>Fabricante</th>
                  <th style={{ padding: '7px 10px' }}>Modelo</th>
                  <th style={{ padding: '7px 10px' }}>Altura</th>
                  <th style={{ padding: '7px 10px' }}>Interfaces</th>
                  <th style={{ padding: '7px 10px' }}>Padrão</th>
                  <th style={{ padding: '7px 10px' }}>Tipo</th>
                  {canWrite && <th style={{ padding: '7px 10px', textAlign: 'right' }}>Ações</th>}
                </tr>
              </thead>
              <tbody>
                {models.map((dm) => (
                  <tr key={dm.id} style={{ borderTop: '1px solid var(--noc-border, #1e293b)' }}>
                    <td style={{ padding: '7px 10px', color: '#93c5fd' }}>{dm.manufacturer_name}</td>
                    <td style={{ padding: '7px 10px', fontWeight: 600 }}>{dm.name}</td>
                    <td style={{ padding: '7px 10px' }}>{dm.u_height}U</td>
                    <td style={{ padding: '7px 10px' }}>{dm.interface_count}</td>
                    <td style={{ padding: '7px 10px' }}>{dm.rack_width === 'both' ? '19" / 10"' : `${dm.rack_width}"`}</td>
                    <td style={{ padding: '7px 10px' }}>
                      {dm.is_chassis ? (
                        <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: '#3b0764', color: '#d8b4fe' }}>CHASSIS</span>
                      ) : (
                        <span style={{ fontSize: 10, color: '#94a3b8' }}>Fixo</span>
                      )}
                    </td>
                    {canWrite && (
                      <td style={{ padding: '7px 10px', textAlign: 'right' }}>
                        <button
                          onClick={() => fetch(`/api/device-models/${dm.id}`, { method: 'DELETE' }).then(loadAll)}
                          style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}
                        >
                          Excluir
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'modules' && (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {canWrite && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', display: 'grid', gridTemplateColumns: '170px 1fr 90px 130px auto', gap: 8, alignItems: 'center' }}>
              <select style={inp} value={mtMfgId} onChange={(e) => setMtMfgId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Fabricante (opc.)</option>
                {manufacturers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input style={inp} placeholder="Nome do módulo (ex: Placa 16x PON GPON)" value={mtName} onChange={(e) => setMtName(e.target.value)} />
              <input type="number" min={0} style={inp} title="Interfaces do módulo" placeholder="Portas" value={mtIfaces} onChange={(e) => setMtIfaces(Number(e.target.value) || 0)} />
              <input style={inp} placeholder="Tipo slot (ex: SFP+, PON)" value={mtSlot} onChange={(e) => setMtSlot(e.target.value)} />
              <button onClick={createModule} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}>
                + Módulo
              </button>
            </div>
          )}
          <div style={{ flex: 1, overflowY: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: 'var(--noc-input, #0f172a)', color: '#94a3b8', textAlign: 'left' }}>
                  <th style={{ padding: '7px 10px' }}>Fabricante</th>
                  <th style={{ padding: '7px 10px' }}>Módulo</th>
                  <th style={{ padding: '7px 10px' }}>Interfaces</th>
                  <th style={{ padding: '7px 10px' }}>Tipo Slot</th>
                  {canWrite && <th style={{ padding: '7px 10px', textAlign: 'right' }}>Ações</th>}
                </tr>
              </thead>
              <tbody>
                {modules.map((mt) => (
                  <tr key={mt.id} style={{ borderTop: '1px solid var(--noc-border, #1e293b)' }}>
                    <td style={{ padding: '7px 10px', color: '#93c5fd' }}>{mt.manufacturer_name || 'Genérico'}</td>
                    <td style={{ padding: '7px 10px', fontWeight: 600 }}>{mt.name}</td>
                    <td style={{ padding: '7px 10px' }}>{mt.interface_count}</td>
                    <td style={{ padding: '7px 10px', color: '#94a3b8' }}>{mt.slot_type || '-'}</td>
                    {canWrite && (
                      <td style={{ padding: '7px 10px', textAlign: 'right' }}>
                        <button
                          onClick={() => fetch(`/api/module-types/${mt.id}`, { method: 'DELETE' }).then(loadAll)}
                          style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}
                        >
                          Excluir
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </FloatingModal>
  )
}

import { useEffect, useState } from 'react'
import { SearchSelect } from './SearchSelect'

export interface LagItem {
  id: number
  name: string
  group_mode?: 'lag' | 'ecmp'
  color: string
  master_device_id?: number | null
  if_index: number
  if_name: string
  rx_bps: number
  tx_bps: number
}

interface DeviceOpt {
  id: number
  name: string
  primary_ip: string
}

interface DiscoveredIf {
  if_index: number
  name: string
  speed_mbps: number
  status: string
}

interface MemberLink {
  id: number
  src_if_name: string
  dst_if_name: string
  speed_mbps: number
  rx_bps?: number
  tx_bps?: number
}

interface GlobalLagMember {
  cable_id: number
  src_if_name: string
  dst_if_name: string
  speed_mbps: number
  map_names: string
}

interface Props {
  lag: LagItem
  memberLinks: MemberLink[]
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

function fmtBps(v: number): string {
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} Gbps`
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)} Mbps`
  if (v >= 1_000) return `${Math.round(v / 1_000)} Kbps`
  return `${Math.round(v)} bps`
}

export function LagPanel({ lag, memberLinks, onClose, onChanged }: Props) {
  const [name, setName] = useState(lag.name)
  const [groupMode, setGroupMode] = useState<'lag' | 'ecmp'>(lag.group_mode === 'ecmp' ? 'ecmp' : 'lag')
  const [color, setColor] = useState(lag.color || '#a855f7')
  const [masterDevId, setMasterDevId] = useState<number>(lag.master_device_id || 0)
  const [ifIndex, setIfIndex] = useState<number>(lag.if_index || 0)
  const [ifName, setIfName] = useState(lag.if_name || '')
  const [devices, setDevices] = useState<DeviceOpt[]>([])
  const [interfaces, setInterfaces] = useState<DiscoveredIf[]>([])
  const [loadingIfs, setLoadingIfs] = useState(false)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [globalMembers, setGlobalMembers] = useState<GlobalLagMember[]>([])

  useEffect(() => {
    setName(lag.name)
    setGroupMode(lag.group_mode === 'ecmp' ? 'ecmp' : 'lag')
    setColor(lag.color || '#a855f7')
    setMasterDevId(lag.master_device_id || 0)
    setIfIndex(lag.if_index || 0)
    setIfName(lag.if_name || '')
    setInterfaces([])
    setErrMsg(null)
    fetch(`/api/lags/${lag.id}/members`)
      .then((r) => r.json())
      .then((list: GlobalLagMember[]) => setGlobalMembers(Array.isArray(list) ? list : []))
      .catch(() => {})
  }, [lag.id, lag.name, lag.group_mode, lag.color, lag.master_device_id, lag.if_index, lag.if_name, memberLinks.length])

  useEffect(() => {
    fetch('/api/devices').then((r) => r.json()).then((d: DeviceOpt[]) => setDevices(d || [])).catch(() => {})
  }, [])

  const discoverInterfaces = () => {
    if (!masterDevId) return
    setLoadingIfs(true)
    setErrMsg(null)
    fetch(`/api/devices/${masterDevId}/interfaces`)
      .then(async (r) => {
        if (!r.ok) {
          const t = await r.json().catch(() => ({}))
          throw new Error(t.error || 'Falha SNMP')
        }
        return r.json()
      })
      .then((list: DiscoveredIf[]) => {
        list.sort((a, b) => a.name.localeCompare(b.name))
        setInterfaces(list)
      })
      .catch((e: Error) => setErrMsg(e.message))
      .finally(() => setLoadingIfs(false))
  }

  const save = () => {
    fetch(`/api/lags/${lag.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        group_mode: groupMode,
        color,
        master_device_id: groupMode === 'ecmp' ? null : masterDevId || null,
        if_index: groupMode === 'ecmp' ? 0 : ifIndex,
        if_name: groupMode === 'ecmp' ? '' : ifName
      })
    }).then(() => onChanged())
  }

  const remove = () => {
    if (!window.confirm(`Desfazer LAG "${lag.name}"?`)) return
    fetch(`/api/lags/${lag.id}`, { method: 'DELETE' }).then(() => {
      onClose()
      onChanged()
    })
  }

  return (
    <aside style={{ width: '100%', boxSizing: 'border-box', userSelect: 'text', background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 14, fontSize: 12, color: 'var(--noc-text, #e2e8f0)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 14, color: groupMode === 'ecmp' ? '#22d3ee' : '#c084fc' }}>
          {groupMode === 'ecmp' ? '🔀 Agrupamento ECMP' : '🔗 Link Agregado (LAG)'}
        </strong>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
      </div>

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Tipo de Agrupamento</label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
        <button
          type="button"
          onClick={() => setGroupMode('lag')}
          style={{
            background: groupMode === 'lag' ? '#581c87' : 'var(--noc-input, #0f172a)',
            color: groupMode === 'lag' ? '#f3e8ff' : '#94a3b8',
            border: `1px solid ${groupMode === 'lag' ? '#a855f7' : 'var(--noc-border, #334155)'}`,
            borderRadius: 6,
            padding: '5px 6px',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          🔗 LAG (L2)
        </button>
        <button
          type="button"
          onClick={() => setGroupMode('ecmp')}
          style={{
            background: groupMode === 'ecmp' ? '#164e63' : 'var(--noc-input, #0f172a)',
            color: groupMode === 'ecmp' ? '#cffafe' : '#94a3b8',
            border: `1px solid ${groupMode === 'ecmp' ? '#06b6d4' : 'var(--noc-border, #334155)'}`,
            borderRadius: 6,
            padding: '5px 6px',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          🔀 ECMP (L3)
        </button>
      </div>

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Nome do Grupo</label>
      <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} />

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>Cor de Destaque</label>
      <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 60, height: 28, border: 'none', background: 'none', cursor: 'pointer' }} />

      {groupMode === 'ecmp' ? (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'rgba(6, 182, 212, 0.12)', border: '1px solid #0891b2' }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: '#22d3ee', marginBottom: 4 }}>
            Soma Automática dos Cabos (ECMP)
          </div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0' }}>
            ↓ {fmtBps(memberLinks.reduce((s, m) => s + (m.rx_bps || 0), 0))} &nbsp;·&nbsp; ↑ {fmtBps(memberLinks.reduce((s, m) => s + (m.tx_bps || 0), 0))}
          </div>
          <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
            No modo ECMP, o tráfego total é calculado somando as coletas individuais de todos os cabos membros.
          </div>
        </div>
      ) : (
        <>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>Dispositivo Master (SNMP da Interface Agregada)</label>
          <SearchSelect
            value={masterDevId}
            placeholder="Selecione um dispositivo..."
            options={devices.map((d) => ({ value: d.id, label: `${d.name} (${d.primary_ip})` }))}
            onChange={(v) => { setMasterDevId(Number(v)); setInterfaces([]) }}
          />

          <button disabled={!masterDevId || loadingIfs} onClick={discoverInterfaces} style={{ marginTop: 6, width: '100%', background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', fontSize: 11, cursor: 'pointer' }}>
            {loadingIfs ? 'Consultando SNMP...' : 'Descobrir Interfaces (SNMP)'}
          </button>

          {errMsg && <div style={{ marginTop: 6, fontSize: 11, color: '#f87171' }}>{errMsg}</div>}

          {interfaces.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Interface Lógica ({interfaces.length})</label>
              <SearchSelect
                value={ifIndex}
                placeholder="Escolha (ex: Eth-Trunk / bonding)..."
                options={interfaces.map((it) => ({
                  value: it.if_index,
                  label: `${it.name} (${it.speed_mbps}M) • ${it.status.toUpperCase()}`,
                  color: it.status === 'up' ? '#22c55e' : '#ef4444'
                }))}
                onChange={(v) => {
                  const idx = Number(v)
                  const found = interfaces.find((it) => it.if_index === idx)
                  if (found) { setIfIndex(found.if_index); setIfName(found.name) }
                }}
              />
            </div>
          )}

          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>Interface Lógica (Nome)</label>
          <input style={inputStyle} value={ifName} onChange={(e) => setIfName(e.target.value)} placeholder="ex: Eth-Trunk100" />
        </>
      )}

      <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--noc-border, #1e293b)' }}>
        <strong style={{ fontSize: 12, color: '#c084fc' }}>Interfaces neste Mapa ({memberLinks.length})</strong>
        {memberLinks.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 4 }}>Nenhum link vinculado a este LAG neste mapa.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
            {memberLinks.map((lk) => (
              <div
                key={lk.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '5px 8px',
                  background: 'var(--noc-input, #0f172a)',
                  border: '1px solid var(--noc-border, #1e293b)',
                  borderRadius: 6,
                  fontSize: 11
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {lk.src_if_name || `Link #${lk.id}`}
                  {lk.dst_if_name ? ` → ${lk.dst_if_name}` : ''} ({lk.speed_mbps}M)
                </span>
                <button
                  onClick={() => {
                    fetch(`/api/lags/${lag.id}/links/${lk.id}`, { method: 'DELETE' }).then(() => onChanged())
                  }}
                  title="Remover interface do LAG"
                  style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {globalMembers.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--noc-border, #1e293b)' }}>
          <strong style={{ fontSize: 11.5, color: '#93c5fd' }}>
            Todas as Interfaces do LAG ({globalMembers.length})
          </strong>
          <div style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)', marginTop: 2, marginBottom: 6 }}>
            Interfaces compartilhadas entre mapas neste LAG:
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {globalMembers.map((gm, idx) => (
              <div
                key={`${gm.cable_id}-${idx}`}
                style={{
                  padding: '4px 8px',
                  background: 'rgba(15, 23, 42, 0.55)',
                  border: '1px solid var(--noc-border, #1e293b)',
                  borderRadius: 5,
                  fontSize: 10.5
                }}
              >
                <div style={{ fontWeight: 600, color: '#e2e8f0' }}>
                  {gm.src_if_name || `Cabo #${gm.cable_id}`}
                  {gm.dst_if_name ? ` → ${gm.dst_if_name}` : ''} ({gm.speed_mbps}M)
                </div>
                {gm.map_names && (
                  <div style={{ fontSize: 9.5, color: '#94a3b8' }}>Mapas: {gm.map_names}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <button onClick={save} style={{ marginTop: 14, width: '100%', background: '#7e22ce', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Salvar LAG
      </button>
      <button onClick={remove} style={{ marginTop: 8, width: '100%', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Desfazer LAG
      </button>
    </aside>
  )
}

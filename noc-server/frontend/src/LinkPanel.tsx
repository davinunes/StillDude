import { useEffect, useState } from 'react'
import { SearchSelect } from './SearchSelect'
import { NotesBox } from './NotesBox'

interface LinkItem {
  id: number
  cable_id?: number | null
  master_device_id?: number | null
  slave_device_id?: number | null
  src_if_index?: number
  dst_if_index?: number
  src_if_name: string
  src_if_label?: string
  dst_if_name: string
  dst_if_label?: string
  link_type?: string
  speed_mbps: number
  curve_offset: number
  ddm_enabled?: boolean
  ddm_vendor?: string
  dst_ddm_enabled?: boolean
  dst_ddm_vendor?: string
  alert_on_down?: boolean
  rx_bps: number
  tx_bps: number
  lag_id?: number | null
  lag_name?: string
}

interface CableItem {
  id: number
  master_device_id?: number | null
  slave_device_id?: number | null
  master_name?: string
  master_ip?: string
  slave_name?: string
  slave_ip?: string
  src_if_index: number
  dst_if_index?: number
  src_if_name: string
  dst_if_name: string
  link_type: string
  speed_mbps: number
  oper_status: string
}

interface DeviceOpt {
  id: number
  name: string
  primary_ip: string
  device_type?: string
}

interface DiscoveredIf {
  if_index: number
  name: string
  speed_mbps: number
  status: string
}

interface Props {
  link: LinkItem
  srcDeviceId?: number | null
  dstDeviceId?: number | null
  onClose: () => void
  onChanged: () => void
  canWrite?: boolean
  onOpenOnuScan?: (devId: number, devName: string, ip: string) => void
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

export function LinkPanel({ link, srcDeviceId, dstDeviceId, onClose, onChanged, canWrite = true, onOpenOnuScan }: Props) {
  const [ifName, setIfName] = useState(link.src_if_name)
  const [srcIfLabel, setSrcIfLabel] = useState(link.src_if_label || '')
  const [dstIfName, setDstIfName] = useState(link.dst_if_name || '')
  const [dstIfLabel, setDstIfLabel] = useState(link.dst_if_label || '')
  const [ifIndex, setIfIndex] = useState<number>(link.src_if_index || 0)
  const [dstIfIndex, setDstIfIndex] = useState<number>(link.dst_if_index || 0)
  const [masterDevId, setMasterDevId] = useState<number>(link.master_device_id || 0)
  const [slaveDevId, setSlaveDevId] = useState<number>(link.slave_device_id || 0)
  const [speed, setSpeed] = useState(link.speed_mbps)
  const [curve, setCurve] = useState(link.curve_offset)
  const [linkType, setLinkType] = useState(link.link_type || 'fiber')
  const [ddmEnabled, setDdmEnabled] = useState(Boolean(link.ddm_enabled))
  const [ddmVendor, setDdmVendor] = useState(link.ddm_vendor || 'auto')
  const [dstDdmEnabled, setDstDdmEnabled] = useState(Boolean(link.dst_ddm_enabled))
  const [dstDdmVendor, setDstDdmVendor] = useState(link.dst_ddm_vendor || 'auto')
  const [alertOnDown, setAlertOnDown] = useState(Boolean(link.alert_on_down))
  const [devices, setDevices] = useState<DeviceOpt[]>([])
  const [interfaces, setInterfaces] = useState<DiscoveredIf[]>([])
  const [slaveInterfaces, setSlaveInterfaces] = useState<DiscoveredIf[]>([])
  const [sortBy, setSortBy] = useState<'name' | 'id'>('name')
  const [loadingIfs, setLoadingIfs] = useState(false)
  const [loadingSlaveIfs, setLoadingSlaveIfs] = useState(false)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [cables, setCables] = useState<CableItem[]>([])
  const [pickedCableId, setPickedCableId] = useState<number>(link.cable_id || 0)
  const [duplicateCable, setDuplicateCable] = useState<CableItem | null>(null)

  useEffect(() => {
    setIfName(link.src_if_name)
    setSrcIfLabel(link.src_if_label || '')
    setDstIfName(link.dst_if_name || '')
    setDstIfLabel(link.dst_if_label || '')
    setIfIndex(link.src_if_index || 0)
    setDstIfIndex(link.dst_if_index || 0)
    setMasterDevId(link.master_device_id || 0)
    setSlaveDevId(link.slave_device_id || 0)
    setSpeed(link.speed_mbps)
    setCurve(link.curve_offset)
    setLinkType(link.link_type || 'fiber')
    setDdmEnabled(Boolean(link.ddm_enabled))
    setDdmVendor(link.ddm_vendor || 'auto')
    setAlertOnDown(Boolean(link.alert_on_down))
    setDstDdmEnabled(Boolean(link.dst_ddm_enabled))
    setDstDdmVendor(link.dst_ddm_vendor || 'auto')
    setPickedCableId(link.cable_id || 0)
    setDuplicateCable(null)
    setInterfaces([])
    setSlaveInterfaces([])
    setErrMsg(null)
  }, [link.id, link.cable_id, link.src_if_name, link.dst_if_name, link.src_if_index, link.dst_if_index, link.master_device_id, link.slave_device_id, link.speed_mbps, link.curve_offset, link.link_type, link.ddm_enabled, link.ddm_vendor, link.dst_ddm_enabled, link.dst_ddm_vendor])

  useEffect(() => {
    fetch('/api/devices')
      .then((r) => r.json())
      .then((list: DeviceOpt[]) => setDevices(list || []))
      .catch(() => {})
  }, [])

  const loadCables = () => {
    const params = new URLSearchParams()
    const d1 = srcDeviceId || dstDeviceId || 0
    const d2 = srcDeviceId && dstDeviceId ? dstDeviceId : 0
    if (d1 > 0) params.set('dev1', String(d1))
    if (d2 > 0) params.set('dev2', String(d2))
    fetch(`/api/cables?${params.toString()}`)
      .then((r) => r.json())
      .then((list: CableItem[]) => setCables(Array.isArray(list) ? list : []))
      .catch(() => {})
  }

  useEffect(() => {
    loadCables()
  }, [link.id, srcDeviceId, dstDeviceId])

  const sortList = (list: DiscoveredIf[]) => {
    const copy = [...list]
    if (sortBy === 'id') copy.sort((a, b) => a.if_index - b.if_index)
    else copy.sort((a, b) => a.name.localeCompare(b.name))
    return copy
  }

  const discoverInterfaces = (devId: number, isSlave: boolean) => {
    if (!devId) return
    if (isSlave) setLoadingSlaveIfs(true)
    else setLoadingIfs(true)
    setErrMsg(null)
    const targetDev = devices.find((d) => d.id === devId)
    const useOnuMode = linkType === 'pon' && (targetDev?.device_type || '').toLowerCase() === 'olt'

    const req = useOnuMode
      ? fetch(`/api/devices/${devId}/onu-scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ driver: 'auto' })
        }).then(async (r) => {
          const d = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(d.error || 'Falha na descoberta de ONUs')
          const onus = Array.isArray(d.onus) ? d.onus : []
          return onus.map((o: { index: string; if_index?: number; slot: number; pon: number; onu_id: number; pon_name?: string; name: string; serial: string; mac?: string; online: boolean }) => ({
            if_index: o.if_index ?? (Number(o.index) || 0),
            name: `ONU ${o.pon_name ? `${o.pon_name}#${o.onu_id}` : `${o.slot}/${o.pon}/${o.onu_id}`}${o.name ? ` · ${o.name}` : o.serial ? ` · ${o.serial}` : o.mac ? ` · ${o.mac}` : ''}`,
            speed_mbps: 1000,
            status: o.online ? 'up' : 'down'
          })) as DiscoveredIf[]
        })
      : fetch(`/api/devices/${devId}/interfaces`).then(async (r) => {
          if (!r.ok) {
            const t = await r.json().catch(() => ({}))
            throw new Error(t.error || 'Falha na descoberta SNMP')
          }
          return r.json() as Promise<DiscoveredIf[]>
        })

    req
      .then((list: DiscoveredIf[]) => {
        if (isSlave) {
          setSlaveInterfaces(list)
          if (dstIfIndex === 0 && dstIfName.trim() !== '') {
            const m = list.find((it) => it.name.toLowerCase() === dstIfName.trim().toLowerCase())
            if (m) setDstIfIndex(m.if_index)
          }
        } else {
          setInterfaces(list)
          if (ifIndex === 0 && ifName.trim() !== '') {
            const m = list.find((it) => it.name.toLowerCase() === ifName.trim().toLowerCase())
            if (m) setIfIndex(m.if_index)
          }
        }
        if (list.length === 0) setErrMsg('Nenhuma interface retornada via SNMP')
      })
      .catch((e: Error) => setErrMsg(e.message))
      .finally(() => {
        if (isSlave) setLoadingSlaveIfs(false)
        else setLoadingIfs(false)
      })
  }

  const attachCable = (cableId: number) => {
    if (!cableId) return
    fetch(`/api/links/${link.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cable_id: cableId, curve_offset: curve })
    }).then(() => {
      setDuplicateCable(null)
      loadCables()
      onChanged()
    })
  }

  const isDuplicateCable = (c: CableItem) => {
    if (link.cable_id && c.id === link.cable_id) return false
    if (!masterDevId || c.master_device_id !== masterDevId) return false
    const sameSrcIdx = ifIndex > 0 && c.src_if_index === ifIndex
    const sameSrcName = ifName.trim() !== '' && c.src_if_name.trim().toLowerCase() === ifName.trim().toLowerCase()
    if (!sameSrcIdx && !sameSrcName) return false

    // Cabos com apenas 1 ponta definida são diferentes de cabos com 2 pontas definidas
    const formHasDst = slaveDevId > 0 && (dstIfIndex > 0 || dstIfName.trim() !== '')
    const cableHasDst = (c.slave_device_id || 0) > 0 && ((c.dst_if_index || 0) > 0 || (c.dst_if_name || '').trim() !== '')
    if (formHasDst !== cableHasDst) return false

    if (formHasDst && cableHasDst) {
      if (c.slave_device_id !== slaveDevId) return false
      const sameDstIdx = dstIfIndex > 0 && c.dst_if_index === dstIfIndex
      const sameDstName = dstIfName.trim() !== '' && (c.dst_if_name || '').trim().toLowerCase() === dstIfName.trim().toLowerCase()
      return sameDstIdx || sameDstName
    }

    return true
  }

  const mergeAndUseCable = async (keepCable: CableItem) => {
    const removeIds = cables
      .filter((c) => {
        if (c.id === keepCable.id) return false
        if (link.cable_id && c.id === link.cable_id) return true
        return isDuplicateCable(c)
      })
      .map((c) => c.id)

    if (removeIds.length > 0) {
      await fetch('/api/cables/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keep_id: keepCable.id, remove_ids: removeIds })
      }).catch(() => {})
    }
    attachCable(keepCable.id)
  }

  const save = (force = false) => {
    // Contingência: verifica se já existe outro cabo com exatamente as mesmas pontas definidas
    if (!force) {
      const dup = cables.find(isDuplicateCable)
      if (dup) {
        setDuplicateCable(dup)
        return
      }
    }
    setDuplicateCable(null)
    fetch(`/api/links/${link.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        src_if_name: ifName,
        src_if_label: srcIfLabel,
        dst_if_name: dstIfName,
        dst_if_label: dstIfLabel,
        src_if_index: ifIndex,
        dst_if_index: dstIfIndex,
        master_device_id: masterDevId || null,
        slave_device_id: slaveDevId || null,
        link_type: linkType,
        speed_mbps: speed,
        curve_offset: curve,
        ddm_enabled: ddmEnabled,
        ddm_vendor: ddmVendor,
        dst_ddm_enabled: dstDdmEnabled,
        dst_ddm_vendor: dstDdmVendor,
        alert_on_down: alertOnDown
      })
    }).then(() => {
      loadCables()
      onChanged()
    })
  }

  const remove = () => {
    if (!window.confirm('Remover este cabo/link?')) return
    fetch(`/api/links/${link.id}`, { method: 'DELETE' }).then(() => {
      onClose()
      onChanged()
    })
  }

  const sortedMaster = sortList(interfaces)
  const sortedSlave = sortList(slaveInterfaces)

  // Sugestão inteligente de cabos existentes conforme os nós conectados
  const suggestedCables = cables.filter((c) => {
    if (!c.master_device_id && !c.src_if_name) return false
    const m = c.master_device_id || 0
    const s = c.slave_device_id || 0
    if (srcDeviceId && dstDeviceId) {
      return (m === srcDeviceId && s === dstDeviceId) || (m === dstDeviceId && s === srcDeviceId)
    }
    const single = srcDeviceId || dstDeviceId || 0
    if (single > 0) {
      return m === single || s === single
    }
    if (masterDevId > 0) {
      return m === masterDevId || s === masterDevId
    }
    return false
  })

  const cableOptions = (suggestedCables.length > 0 ? suggestedCables : cables.filter((c) => c.master_device_id && c.src_if_name)).map((c) => ({
    value: c.id,
    label: `#${c.id} ${c.master_name || '?'} [${c.src_if_name || '-'}] → ${c.slave_name || '?'} [${c.dst_if_name || '-'}]`
  }))

  return (
    <aside style={{ width: '100%', boxSizing: 'border-box', userSelect: 'text', background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 14, fontSize: 12, color: 'var(--noc-text, #e2e8f0)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 14, color: '#38bdf8' }}>Propriedades do Link</strong>
      </div>

      {cableOptions.length > 0 && (
        <div style={{ marginBottom: 12, padding: 8, borderRadius: 6, background: 'rgba(14, 165, 233, 0.08)', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: '#38bdf8', marginBottom: 4 }}>
            🔗 Reaproveitar Cabo Existente {suggestedCables.length > 0 ? `(${suggestedCables.length} sugestão(ões))` : ''}
          </div>
          <SearchSelect
            value={pickedCableId}
            placeholder="Selecionar cabo já monitorado..."
            options={cableOptions}
            onChange={(val) => setPickedCableId(Number(val))}
          />
          {pickedCableId > 0 && pickedCableId !== (link.cable_id || 0) && (
            <button
              type="button"
              onClick={() => attachCable(pickedCableId)}
              style={{ marginTop: 6, width: '100%', padding: '5px 8px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: 5, fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
            >
              Vincular a este Cabo (#{pickedCableId})
            </button>
          )}
        </div>
      )}

      {duplicateCable && (
        <div style={{ marginBottom: 10, padding: 8, borderRadius: 6, background: 'rgba(234, 179, 8, 0.14)', border: '1px solid #eab308', fontSize: 11, color: '#fef08a' }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>⚠️ Porta já usada no Cabo #{duplicateCable.id}</div>
          <div style={{ marginBottom: 6 }}>
            Já existe um cabo monitorando <strong>{duplicateCable.master_name}</strong> ({duplicateCable.src_if_name}) → {duplicateCable.slave_name || '?'} ({duplicateCable.dst_if_name || '?'}).
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <button
              type="button"
              onClick={() => mergeAndUseCable(duplicateCable)}
              style={{ width: '100%', padding: '6px 8px', background: '#ca8a04', color: '#fff', border: 'none', borderRadius: 5, fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
            >
              🔀 Mesclar Duplicados e Usar Cabo #{duplicateCable.id}
            </button>
            <button
              type="button"
              onClick={() => save(true)}
              style={{ width: '100%', padding: '5px 8px', background: '#1e293b', color: '#fde047', border: '1px solid #ca8a04', borderRadius: 5, fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
            >
              💾 Salvar Novo Destino Assim Mesmo
            </button>
          </div>
        </div>
      )}

      {link.lag_id && (
        <div style={{ marginBottom: 10, padding: '6px 8px', borderRadius: 6, background: 'rgba(168, 85, 247, 0.14)', border: '1px solid #a855f7', fontSize: 11, color: '#e9d5ff' }}>
          Membro do LAG: <strong>{link.lag_name || 'LAG'}</strong>
        </div>
      )}

      {(interfaces.length > 0 || slaveInterfaces.length > 0) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginBottom: 6, fontSize: 11 }}>
          <span style={{ color: 'var(--noc-muted, #94a3b8)' }}>Ordenar:</span>
          <button onClick={() => setSortBy('name')} style={{ background: sortBy === 'name' ? '#1d4ed8' : 'transparent', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 4, padding: '1px 6px', fontSize: 10, cursor: 'pointer' }}>A-Z</button>
          <button onClick={() => setSortBy('id')} style={{ background: sortBy === 'id' ? '#1d4ed8' : 'transparent', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 4, padding: '1px 6px', fontSize: 10, cursor: 'pointer' }}>SNMP ID</button>
        </div>
      )}

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Dispositivo Master (Origem - Coleta SNMP)</label>
      <SearchSelect
        value={masterDevId}
        placeholder="Selecione um dispositivo..."
        options={devices.map((d) => ({ value: d.id, label: `${d.name} (${d.primary_ip})` }))}
        onChange={(v) => {
          setMasterDevId(Number(v))
          setInterfaces([])
        }}
      />
      <button disabled={!masterDevId || loadingIfs} onClick={() => discoverInterfaces(masterDevId, false)} style={{ marginTop: 6, width: '100%', background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', fontSize: 11, cursor: 'pointer' }}>
        {loadingIfs
          ? 'Consultando SNMP...'
          : linkType === 'pon' && (devices.find((d) => d.id === masterDevId)?.device_type || '').toLowerCase() === 'olt'
            ? '📡 Descobrir ONUs (OLT PON)'
            : 'Descobrir Interfaces Master (SNMP)'}
      </button>

      {sortedMaster.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <SearchSelect
            value={ifIndex}
            placeholder={`Escolha a interface Master (${sortedMaster.length})...`}
            options={sortedMaster.map((it) => ({
              value: it.if_index,
              label: `${it.name} (${it.speed_mbps}M) • ${it.status.toUpperCase()}`,
              color: it.status === 'up' ? '#22c55e' : '#ef4444'
            }))}
            onChange={(v) => {
              const idx = Number(v)
              const found = sortedMaster.find((it) => it.if_index === idx)
              if (found) {
                setIfIndex(found.if_index)
                setIfName(found.name)
                if (found.speed_mbps > 0) setSpeed(found.speed_mbps)
              }
            }}
          />
        </div>
      )}

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 12, marginBottom: 4 }}>Dispositivo Slave (Destino - Descoberta)</label>
      <SearchSelect
        value={slaveDevId}
        placeholder="Opcional: selecione o destino..."
        options={devices.map((d) => ({ value: d.id, label: `${d.name} (${d.primary_ip})` }))}
        onChange={(v) => {
          setSlaveDevId(Number(v))
          setSlaveInterfaces([])
        }}
      />
      <button disabled={!slaveDevId || loadingSlaveIfs} onClick={() => discoverInterfaces(slaveDevId, true)} style={{ marginTop: 6, width: '100%', background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', fontSize: 11, cursor: 'pointer' }}>
        {loadingSlaveIfs
          ? 'Consultando SNMP...'
          : linkType === 'pon' && (devices.find((d) => d.id === slaveDevId)?.device_type || '').toLowerCase() === 'olt'
            ? '📡 Descobrir ONUs Slave (OLT PON)'
            : 'Descobrir Interfaces Slave (SNMP)'}
      </button>

      {sortedSlave.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <SearchSelect
            value={dstIfName}
            placeholder={`Escolha a interface Slave (${sortedSlave.length})...`}
            options={sortedSlave.map((it) => ({
              value: it.name,
              label: `${it.name} (${it.speed_mbps}M) • ${it.status.toUpperCase()}`,
              color: it.status === 'up' ? '#22c55e' : '#ef4444'
            }))}
            onChange={(v) => {
              const name = String(v)
              setDstIfName(name)
              const found = sortedSlave.find((it) => it.name === name)
              if (found) setDstIfIndex(found.if_index)
            }}
          />
        </div>
      )}

      {errMsg && <div style={{ marginTop: 6, fontSize: 11, color: '#f87171' }}>{errMsg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Interface Origem</label>
          <input style={inputStyle} value={ifName} onChange={(e) => setIfName(e.target.value)} placeholder="ex: sfp1" />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Interface Destino</label>
          <input style={inputStyle} value={dstIfName} onChange={(e) => setDstIfName(e.target.value)} placeholder="ex: eth1" />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
        <div>
          <label style={{ display: 'block', fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)', marginBottom: 3 }}>Apelido Origem (Mapa)</label>
          <input style={inputStyle} value={srcIfLabel} onChange={(e) => setSrcIfLabel(e.target.value)} placeholder="ex: X0/0/6 (opcional)" />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)', marginBottom: 3 }}>Apelido Destino (Mapa)</label>
          <input style={inputStyle} value={dstIfLabel} onChange={(e) => setDstIfLabel(e.target.value)} placeholder="ex: sfp2 (opcional)" />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Velocidade (Mbps)</label>
          <input type="number" style={inputStyle} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Tipo de Meio</label>
          <select style={inputStyle} value={linkType} onChange={(e) => setLinkType(e.target.value)}>
            <option value="fiber">Fibra Óptica</option>
            <option value="pon">PON (GPON / EPON)</option>
            <option value="utp">Ethernet (UTP)</option>
            <option value="wireless">Wireless / Rádio</option>
          </select>
        </div>
      </div>

      {linkType === 'pon' && onOpenOnuScan && (() => {
        const candIds = [masterDevId, srcDeviceId || 0, slaveDevId, dstDeviceId || 0].filter((id) => id > 0)
        const oltDev = devices.find((d) => candIds.includes(d.id) && (d.device_type || '').toLowerCase() === 'olt')
        if (!oltDev) return null
        return (
          <button
            type="button"
            onClick={() => onOpenOnuScan(oltDev.id, oltDev.name, oltDev.primary_ip)}
            style={{
              marginTop: 8,
              width: '100%',
              background: '#083344',
              color: '#67e8f9',
              border: '1px solid #0891b2',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            📡 Buscar ONUs na OLT ({oltDev.name})
          </button>
        )
      })()}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, cursor: 'pointer' }}>
          <input type="checkbox" checked={ddmEnabled} onChange={(e) => setDdmEnabled(e.target.checked)} />
          DDM Origem (Master)
        </label>
        {ddmEnabled && (
          <select style={{ ...inputStyle, width: 120 }} value={ddmVendor} onChange={(e) => setDdmVendor(e.target.value)}>
            <option value="auto">Auto</option>
            <option value="mikrotik">MikroTik</option>
            <option value="huawei">Huawei</option>
            <option value="cisco">Cisco</option>
            <option value="datacom">Datacom</option>
            <option value="zte">ZTE</option>
          </select>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, cursor: 'pointer' }}>
          <input type="checkbox" checked={dstDdmEnabled} onChange={(e) => setDstDdmEnabled(e.target.checked)} />
          DDM Destino (Slave)
        </label>
        {dstDdmEnabled && (
          <select style={{ ...inputStyle, width: 120 }} value={dstDdmVendor} onChange={(e) => setDstDdmVendor(e.target.value)}>
            <option value="auto">Auto</option>
            <option value="mikrotik">MikroTik</option>
            <option value="huawei">Huawei</option>
            <option value="cisco">Cisco</option>
            <option value="datacom">Datacom</option>
            <option value="zte">ZTE</option>
          </select>
        )}
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, color: '#fbbf24', marginTop: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={alertOnDown} onChange={(e) => setAlertOnDown(e.target.checked)} />
        <span>🔔 Alertar se este cabo/interface cair (DOWN / UP)</span>
      </label>

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>
        Curva Bezier (offset: {curve})
      </label>
      <input type="range" min={-120} max={120} step={5} value={curve} onChange={(e) => setCurve(Number(e.target.value))} style={{ width: '100%' }} />

      {canWrite && (
        <>
          <button onClick={() => save(false)} style={{ marginTop: 14, width: '100%', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            Aplicar no Link
          </button>
          <button
            onClick={() => fetch(`/api/links/${link.id}/swap`, { method: 'POST' }).then(() => onChanged())}
            style={{ marginTop: 8, width: '100%', background: 'var(--noc-input, #0f172a)', color: '#93c5fd', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
          >
            ⇄ Inverter Pontas (Origem ↔ Destino)
          </button>
          <button onClick={remove} style={{ marginTop: 8, width: '100%', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            Excluir Link
          </button>
        </>
      )}

      <NotesBox entityType="link" entityId={link.id} />
    </aside>
  )
}

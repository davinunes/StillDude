import { useEffect, useRef, useState } from 'react'
import { NotesBox } from './NotesBox'
import { DeviceToolItem } from './ToolsModal'
import { parseCoordPair, parseSingleCoord } from './coordParser'
import { ScopedOutagesList } from './ScopedOutagesList'
import { CoordPickerModal } from './CoordPickerModal'

interface DeviceDetail {
  id: number
  name: string
  primary_ip: string
  device_type: string
  vendor: string
  model: string
  model_id?: number | null
  u_height?: number
  serial_number: string
  location: string
  notes: string
  snmp_profile_id?: number | null
  tenant_id?: number | null
  latitude?: number | null
  longitude?: number | null
  poll_interval_s: number
  fail_threshold?: number
  alert_delay_s?: number
  enabled: boolean
  alert_mode?: 'inherit' | 'custom' | 'disabled'
  ssh_port: number
  winbox_port: number
  web_port: number
  web_https: boolean
  status: string
  latency_ms: number
}

interface SSHKeyItem {
  id: number
  name: string
}

interface SnmpProfileItem {
  id: number
  name: string
  version: string
  port: number
  community: string
}

interface ProbeCatalog {
  id: number
  name: string
  probe_type: string
}

interface DeviceProbe {
  id: number
  probe_id: number
  name: string
  probe_type: string
  enabled?: boolean
  interval_s?: number
  probe_interval_s?: number
  fail_threshold?: number
  alert_delay_s?: number
  status: string
  last_value: string
  last_error: string
  fail_streak: number
}

interface Props {
  deviceId: number
  canWrite?: boolean
  canAccessVault?: boolean
  onClose: () => void
  onSaved: () => void
  onOpenSSH: (devId: number, devName: string, protocol?: 'ssh' | 'telnet') => void
  onOpenWinbox?: (devId: number, devName: string, ip: string) => void
  onOpenBrowser?: (devId: number, devName: string, ip: string) => void
  onOpenRdp?: (devId: number, devName: string, ip: string) => void
  onOpenSnmpWalk?: (devId: number, devName: string, ip: string) => void
  onOpenBgpScan?: (devId: number, devName: string, ip: string) => void
  onOpenOnuScan?: (devId: number, devName: string, ip: string) => void
  onOpenTools?: () => void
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

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  color: 'var(--noc-muted, #94a3b8)',
  marginBottom: 3,
  marginTop: 8
}

const subBlockLabelStyle: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  color: 'var(--noc-muted, #94a3b8)',
  marginTop: 10,
  marginBottom: 2,
  paddingBottom: 3,
  borderBottom: '1px dashed var(--noc-border, #1e293b)'
}

const actionBtnStyle: React.CSSProperties = {
  background: 'var(--noc-input, #1e293b)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 5,
  padding: '4px 8px',
  fontSize: 11,
  cursor: 'pointer',
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  whiteSpace: 'nowrap'
}

const menuItemStyle: React.CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  padding: '6px 10px',
  background: 'transparent',
  border: 'none',
  borderRadius: 5,
  color: 'var(--noc-text, #e2e8f0)',
  fontSize: 11.5,
  textAlign: 'left',
  textDecoration: 'none',
  cursor: 'pointer',
  boxSizing: 'border-box'
}

function CollapsibleSection({
  title,
  color = '#38bdf8',
  badge,
  defaultOpen = false,
  storageKey,
  children
}: {
  title: string
  color?: string
  badge?: string
  defaultOpen?: boolean
  storageKey?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState<boolean>(() => {
    if (storageKey) {
      const saved = localStorage.getItem(`noc_sec_${storageKey}`)
      if (saved === '1') return true
      if (saved === '0') return false
    }
    return defaultOpen
  })
  return (
    <div style={{ marginTop: 10, border: '1px solid var(--noc-border, #1e293b)', borderRadius: 7, background: 'rgba(15, 23, 42, 0.42)' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => {
          const next = !v
          if (storageKey) localStorage.setItem(`noc_sec_${storageKey}`, next ? '1' : '0')
          return next
        })}
        style={{
          width: '100%',
          background: 'transparent',
          border: 'none',
          padding: '7px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          cursor: 'pointer',
          textAlign: 'left'
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color }}>
          <span style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)' }}>{open ? '▾' : '▸'}</span>
          {title}
        </span>
        {badge && (
          <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 10, background: 'var(--noc-input, #0f172a)', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)' }}>
            {badge}
          </span>
        )}
      </button>
      {open && (
        <div style={{ padding: '2px 10px 10px 10px', borderTop: '1px solid var(--noc-border, #1e293b)' }}>
          {children}
        </div>
      )}
    </div>
  )
}

export function DevicePanel({
  deviceId,
  canWrite = true,
  canAccessVault = true,
  onSaved,
  onOpenSSH,
  onOpenWinbox,
  onOpenBrowser,
  onOpenRdp,
  onOpenSnmpWalk,
  onOpenBgpScan,
  onOpenOnuScan,
  onOpenTools
}: Props) {
  const [dev, setDev] = useState<DeviceDetail | null>(null)
  const [coordPickerOpen, setCoordPickerOpen] = useState(false)
  const [panelTab, setPanelTab] = useState<'props' | 'alarms'>('props')
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false)
  const actionsMenuRef = useRef<HTMLDivElement>(null)
  const [maps, setMaps] = useState<string[]>([])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [editingPass, setEditingPass] = useState(false)
  const [sshKey, setSshKey] = useState('')
  const [editingKey, setEditingKey] = useState(false)
  const [sshKeyId, setSshKeyId] = useState<number>(0)
  const [globalKeys, setGlobalKeys] = useState<SSHKeyItem[]>([])
  const [catalogModels, setCatalogModels] = useState<{ id: number; manufacturer_name: string; name: string; u_height: number; interface_count: number; is_chassis: boolean }[]>([])
  const [moduleTypes, setModuleTypes] = useState<{ id: number; manufacturer_name: string; name: string; interface_count: number; slot_type: string }[]>([])
  const [installedModules, setInstalledModules] = useState<{ id: number; module_type_id: number; module_name: string; interface_count: number; slot_label: string }[]>([])
  const [pickModId, setPickModId] = useState<number | ''>('')
  const [pickModSlot, setPickModSlot] = useState('')
  const [snmpProfiles, setSnmpProfiles] = useState<SnmpProfileItem[]>([])
  const [tenantsList, setTenantsList] = useState<{ id: number; name: string }[]>([])
  const [devTypesList, setDevTypesList] = useState<{ slug: string; label: string }[]>([])
  const [toolsList, setToolsList] = useState<DeviceToolItem[]>([])
  const [runningTool, setRunningTool] = useState<string | null>(null)
  const [allProbes, setAllProbes] = useState<ProbeCatalog[]>([])
  const [devProbes, setDevProbes] = useState<DeviceProbe[]>([])
  const [selectedProbeId, setSelectedProbeId] = useState<number | ''>('')
  const [serviceTemplates, setServiceTemplates] = useState<{ id: number; name: string; probe_ids: number[] }[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | ''>('')
  const [channelsList, setChannelsList] = useState<{ id: number; name: string; channel_type: string; enabled: boolean }[]>([])
  const [alertChannelIds, setAlertChannelIds] = useState<number[]>([])
  const [hasPass, setHasPass] = useState(false)
  const [hasKey, setHasKey] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [pingOut, setPingOut] = useState<string | null>(null)

  const updateDev = (patch: Partial<DeviceDetail>) => {
    setDev((prev) => (prev ? { ...prev, ...patch } : prev))
    setDirty(true)
  }

  const loadKeys = () => {
    fetch('/api/ssh-keys').then((r) => r.json()).then((d) => setGlobalKeys(d || [])).catch(() => {})
    fetch('/api/device-models').then((r) => r.json()).then((d) => setCatalogModels(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/module-types').then((r) => r.json()).then((d) => setModuleTypes(Array.isArray(d) ? d : [])).catch(() => {})
  }

  const loadSnmpProfiles = () => {
    fetch('/api/snmp-profiles').then((r) => r.json()).then((d) => setSnmpProfiles(d || [])).catch(() => {})
  }

  const loadDevProbes = () => {
    fetch(`/api/devices/${deviceId}/probes`).then((r) => r.json()).then((d) => setDevProbes(d || [])).catch(() => {})
  }

  useEffect(() => {
    setMsg(null)
    setPingOut(null)
    setPassword('')
    setEditingPass(false)
    setSshKey('')
    setEditingKey(false)
    setDirty(false)
    setActionsMenuOpen(false)
    loadKeys()
    loadSnmpProfiles()
    fetch('/api/tenants').then((r) => r.json()).then((d) => setTenantsList(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/device-types').then((r) => r.json()).then((d) => setDevTypesList(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/tools').then((r) => r.json()).then((d) => setToolsList(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/probes').then((r) => r.json()).then((d) => setAllProbes(d || [])).catch(() => {})
    fetch('/api/service-templates').then((r) => r.json()).then((d) => setServiceTemplates(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/channels').then((r) => r.json()).then((d) => setChannelsList(Array.isArray(d) ? d : [])).catch(() => {})
    loadDevProbes()
    fetch(`/api/devices/${deviceId}`)
      .then((r) => r.json())
      .then((res) => {
        setDev(res.device)
        setUsername(res.username || '')
        setHasPass(Boolean(res.has_password))
        setHasKey(Boolean(res.has_ssh_key))
        setSshKeyId(res.ssh_key_id || 0)
        setMaps(res.maps || [])
        setAlertChannelIds(Array.isArray(res.alert_channel_ids) ? res.alert_channel_ids : [])
        setDirty(false)
      })
      .catch(() => setMsg('Erro ao carregar device'))
  }, [deviceId])

  const loadInstalledModules = () => {
    fetch(`/api/devices/${deviceId}/modules`).then((r) => r.json()).then((d) => setInstalledModules(Array.isArray(d) ? d : [])).catch(() => {})
  }
  useEffect(() => {
    loadInstalledModules()
  }, [deviceId])

  useEffect(() => {
    if (!actionsMenuOpen) return
    const onDocDown = (e: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setActionsMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [actionsMenuOpen])

  const panelGlassStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    userSelect: 'text',
    background: 'color-mix(in srgb, var(--noc-panel, #0b1220) 88%, transparent)',
    backdropFilter: 'blur(6px)',
    WebkitBackdropFilter: 'blur(6px)',
    borderLeft: '1px solid var(--noc-border, #1e293b)',
    fontSize: 12,
    color: 'var(--noc-text, #e2e8f0)'
  }

  if (!dev) {
    return (
      <aside style={{ ...panelGlassStyle, padding: 16, color: 'var(--noc-muted, #94a3b8)' }}>
        Carregando dispositivo...
      </aside>
    )
  }

  const save = () => {
    setSaving(true)
    setMsg(null)
    const payload: Record<string, unknown> = {
      ...dev,
      alert_mode: dev.alert_mode || 'inherit',
      alert_channel_ids: dev.alert_mode === 'custom' ? alertChannelIds : [],
      username,
      ssh_key_id: sshKeyId
    }
    if (password.trim() !== '') {
      payload.password = password
    }
    if (sshKey.trim() !== '') {
      payload.ssh_key = sshKey
    }
    fetch(`/api/devices/${dev.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then((r) => {
        if (!r.ok) throw new Error('Falha ao salvar')
        setMsg('Salvo com sucesso!')
        if (password.trim() !== '') setHasPass(true)
        if (sshKey.trim() !== '') setHasKey(true)
        setPassword('')
        setEditingPass(false)
        setSshKey('')
        setEditingKey(false)
        setDirty(false)
        onSaved()
      })
      .catch(() => setMsg('Erro ao salvar alterações'))
      .finally(() => setSaving(false))
  }

  const saveGlobalKey = () => {
    if (!sshKey.trim()) return
    const keyName = window.prompt('Nome para salvar esta chave no Cofre Global (ex: Chave Backbone):')
    if (!keyName || !keyName.trim()) return
    fetch('/api/ssh-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: keyName.trim(), private_key: sshKey })
    })
      .then((r) => r.json())
      .then((created) => {
        if (created.id) {
          setSshKeyId(created.id)
          setSshKey('')
          setEditingKey(false)
          setDirty(true)
          loadKeys()
          setMsg(`Chave "${created.name}" salva no Cofre Global!`)
        }
      })
      .catch(() => setMsg('Erro ao salvar chave global'))
  }

  const runPing = () => {
    setPingOut('Executando ping...')
    fetch(`/api/devices/${dev.id}/ping`, { method: 'POST' })
      .then((r) => r.json())
      .then((res) => setPingOut(res.output || (res.ok ? 'OK' : 'Falha')))
      .catch(() => setPingOut('Erro ao executar ping'))
  }

  const runSnmpInfo = () => {
    setPingOut('Consultando SNMP (sysDescr/sysLocation)...')
    fetch(`/api/devices/${dev.id}/snmp-info`)
      .then((r) => r.json())
      .then((info) => {
        if (info.error) {
          setPingOut(`SNMP: ${info.error}`)
          return
        }
        setDev((prev) =>
          prev
            ? {
                ...prev,
                location: info.sys_location || prev.location,
                model: prev.model || (info.sys_descr ? String(info.sys_descr).slice(0, 60) : prev.model)
              }
            : prev
        )
        setPingOut(`sysName: ${info.sys_name || '-'}\nsysLocation: ${info.sys_location || '-'}\nsysDescr: ${info.sys_descr || '-'}`)
      })
      .catch(() => setPingOut('Falha na consulta SNMP'))
  }

  const runCustomTool = (tl: DeviceToolItem) => {
    setActionsMenuOpen(false)
    setRunningTool(tl.name)
    setPingOut(`Executando ${tl.name}...`)
    fetch(`/api/devices/${dev.id}/tools/${tl.id}/run`, { method: 'POST' })
      .then((r) => r.json())
      .then((res) => {
        if (res.type === 'url' && res.url) {
          window.open(res.url, '_blank', 'noreferrer')
          setPingOut(null)
        } else {
          setPingOut(res.output || '(sem saída)')
        }
      })
      .catch(() => setPingOut(`Erro ao executar ${tl.name}`))
      .finally(() => setRunningTool(null))
  }

  const curType = (dev.device_type || 'router').toLowerCase()
  const matchedTools = toolsList.filter((tl) => {
    if (!tl.device_types || tl.device_types.trim() === '*') return true
    return tl.device_types.split(',').map((s) => s.trim().toLowerCase()).includes(curType)
  })
  const networkProbes = allProbes.filter((p) => p.probe_type !== 'onu' && !p.name.toUpperCase().startsWith('ONU '))
  const onuProbes = allProbes.filter((p) => p.probe_type === 'onu' || p.name.toUpperCase().startsWith('ONU '))
  const webHref = `${dev.web_https ? 'https' : 'http'}://${dev.primary_ip}:${dev.web_port || (dev.web_https ? 443 : 80)}`

  return (
    <aside style={panelGlassStyle}>
      {/* Cabeçalho e Abas de 1º nível */}
      <div style={{ padding: '12px 14px 0 14px', flexShrink: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <strong style={{ fontSize: 14, color: '#38bdf8' }}>{dev.name}</strong>
          {maps.length > 0 && (
            <span style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }} title={maps.join(', ')}>
              {maps.length} mapa(s)
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
          <button
            type="button"
            onClick={() => setPanelTab('props')}
            style={{
              flex: 1,
              padding: '5px 8px',
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              background: panelTab === 'props' ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
              color: panelTab === 'props' ? '#38bdf8' : 'var(--noc-muted, #94a3b8)',
              border: `1px solid ${panelTab === 'props' ? '#38bdf8' : 'var(--noc-border, #334155)'}`
            }}
          >
            ⚙️ Propriedades
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('alarms')}
            style={{
              flex: 1,
              padding: '5px 8px',
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              background: panelTab === 'alarms' ? 'rgba(239, 68, 68, 0.14)' : 'transparent',
              color: panelTab === 'alarms' ? '#f87171' : 'var(--noc-muted, #94a3b8)',
              border: `1px solid ${panelTab === 'alarms' ? '#ef4444' : 'var(--noc-border, #334155)'}`
            }}
          >
            🚨 Alarmes
          </button>
        </div>
      </div>

      {/* Área rolável */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 14px 14px 14px' }}>
        {panelTab === 'alarms' ? (
          <ScopedOutagesList deviceId={dev.id} />
        ) : (
          <>
            {/* 1. BARRA DE AÇÕES CORE + MENU AÇÕES */}
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <button type="button" onClick={runPing} title="Executar Ping rápido" style={actionBtnStyle}>
                Ping
              </button>
              <button type="button" onClick={runSnmpInfo} title="Consultar sysName / sysLocation / sysDescr via SNMP" style={{ ...actionBtnStyle, color: '#38bdf8' }}>
                🔍 Info SNMP
              </button>
              {onOpenOnuScan && (
                <button
                  type="button"
                  onClick={() => onOpenOnuScan(dev.id, dev.name, dev.primary_ip)}
                  title="Escanear ONUs / PON via SNMP"
                  style={{ ...actionBtnStyle, color: '#67e8f9', borderColor: '#0891b2' }}
                >
                  📡 ONUs (PON)
                </button>
              )}
              <a href={webHref} target="_blank" rel="noreferrer" title={`Abrir ${webHref}`} style={{ ...actionBtnStyle, color: '#fde68a' }}>
                🌐 Web
              </a>

              <div ref={actionsMenuRef} style={{ position: 'relative', marginLeft: 'auto' }}>
                <button
                  type="button"
                  onClick={() => setActionsMenuOpen((v) => !v)}
                  style={{
                    ...actionBtnStyle,
                    background: actionsMenuOpen ? '#1d4ed8' : 'var(--noc-input, #1e293b)',
                    color: actionsMenuOpen ? '#fff' : '#93c5fd',
                    fontWeight: 600
                  }}
                >
                  Ações ▾
                </button>
                {actionsMenuOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: '100%',
                      marginTop: 4,
                      minWidth: 230,
                      maxHeight: 380,
                      overflowY: 'auto',
                      background: 'var(--noc-panel, #0b1220)',
                      border: '1px solid var(--noc-border, #334155)',
                      borderRadius: 8,
                      padding: 6,
                      boxShadow: '0 16px 40px rgba(0,0,0,0.65)',
                      zIndex: 90
                    }}
                  >
                    <div style={{ padding: '2px 8px', fontSize: 10, fontWeight: 700, color: 'var(--noc-muted, #94a3b8)', textTransform: 'uppercase' }}>
                      Diagnóstico
                    </div>
                    {onOpenSnmpWalk && (
                      <button
                        type="button"
                        style={{ ...menuItemStyle, color: '#c4b5fd' }}
                        onClick={() => { setActionsMenuOpen(false); onOpenSnmpWalk(dev.id, dev.name, dev.primary_ip) }}
                      >
                        🔎 SNMP Walk
                      </button>
                    )}
                    {onOpenBgpScan && curType === 'router' && (
                      <button
                        type="button"
                        style={{ ...menuItemStyle, color: '#38bdf8' }}
                        onClick={() => { setActionsMenuOpen(false); onOpenBgpScan(dev.id, dev.name, dev.primary_ip) }}
                      >
                        🤝 Peers BGP
                      </button>
                    )}

                    <div style={{ padding: '6px 8px 2px', fontSize: 10, fontWeight: 700, color: 'var(--noc-muted, #94a3b8)', textTransform: 'uppercase', borderTop: '1px solid var(--noc-border, #1e293b)', marginTop: 4 }}>
                      Acesso
                    </div>
                    {canAccessVault && onOpenWinbox && (
                      <button
                        type="button"
                        style={{ ...menuItemStyle, color: '#93c5fd' }}
                        onClick={() => { setActionsMenuOpen(false); onOpenWinbox(dev.id, dev.name, dev.primary_ip) }}
                      >
                        🖥️ Winbox (web)
                      </button>
                    )}
                    <a
                      href={`winbox://${dev.primary_ip}:${dev.winbox_port || 8291}`}
                      style={{ ...menuItemStyle, color: '#93c5fd' }}
                      onClick={() => setActionsMenuOpen(false)}
                    >
                      🖥️ Winbox (local)
                    </a>
                    {canAccessVault && (
                      <button
                        type="button"
                        style={{ ...menuItemStyle, color: '#86efac' }}
                        onClick={() => { setActionsMenuOpen(false); onOpenSSH(dev.id, dev.name, 'ssh') }}
                      >
                        💻 SSH Web
                      </button>
                    )}
                    <a
                      href={`ssh://${username ? `${username}@` : ''}${dev.primary_ip}:${dev.ssh_port || 22}`}
                      style={{ ...menuItemStyle, color: '#86efac' }}
                      onClick={() => setActionsMenuOpen(false)}
                    >
                      ⌨️ SSH/PuTTY
                    </a>
                    {canAccessVault && (
                      <button
                        type="button"
                        style={{ ...menuItemStyle, color: '#fde047' }}
                        onClick={() => { setActionsMenuOpen(false); onOpenSSH(dev.id, dev.name, 'telnet') }}
                      >
                        📟 Telnet (web)
                      </button>
                    )}
                    {canAccessVault && onOpenRdp && (
                      <button
                        type="button"
                        style={{ ...menuItemStyle, color: '#38bdf8' }}
                        onClick={() => { setActionsMenuOpen(false); onOpenRdp(dev.id, dev.name, dev.primary_ip) }}
                      >
                        🖥️ Console RDP (web)
                      </button>
                    )}
                    {onOpenBrowser && (
                      <button
                        type="button"
                        style={{ ...menuItemStyle, color: '#67e8f9' }}
                        onClick={() => { setActionsMenuOpen(false); onOpenBrowser(dev.id, dev.name, dev.primary_ip) }}
                      >
                        🌐 Navegador Web (remoto)
                      </button>
                    )}

                    {matchedTools.length > 0 && (
                      <>
                        <div style={{ padding: '6px 8px 2px', fontSize: 10, fontWeight: 700, color: 'var(--noc-muted, #94a3b8)', textTransform: 'uppercase', borderTop: '1px solid var(--noc-border, #1e293b)', marginTop: 4 }}>
                          Personalizados ({curType})
                        </div>
                        {matchedTools.map((tl) => (
                          <button
                            key={tl.id}
                            type="button"
                            disabled={runningTool === tl.name}
                            title={tl.description || tl.command}
                            style={{ ...menuItemStyle, color: '#c4b5fd' }}
                            onClick={() => runCustomTool(tl)}
                          >
                            🛠 {runningTool === tl.name ? '...' : tl.name}
                          </button>
                        ))}
                      </>
                    )}

                    {onOpenTools && (
                      <div style={{ borderTop: '1px solid var(--noc-border, #1e293b)', marginTop: 4, paddingTop: 4 }}>
                        <button
                          type="button"
                          style={{ ...menuItemStyle, color: 'var(--noc-muted, #94a3b8)', fontSize: 11 }}
                          onClick={() => { setActionsMenuOpen(false); onOpenTools() }}
                        >
                          ⚙️ Gerenciar tools...
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {pingOut && (
              <pre style={{ background: '#020617', border: '1px solid #1e293b', borderRadius: 6, padding: 8, fontSize: 10, color: '#a7f3d0', whiteSpace: 'pre-wrap', marginBottom: 8, userSelect: 'text', maxHeight: 180, overflowY: 'auto' }}>
                {pingOut}
              </pre>
            )}

            {/* SEÇÃO 1 — Identificação */}
            <CollapsibleSection title="📋 Identificação" color="rgb(56, 189, 248)" defaultOpen={false} storageKey="dev_ident">
              <label style={labelStyle} htmlFor="dev-name">Nome</label>
              <input id="dev-name" style={inputStyle} value={dev.name} onChange={(e) => updateDev({ name: e.target.value })} />

              <label style={labelStyle} htmlFor="dev-type">Tipo</label>
              <select id="dev-type" style={inputStyle} value={dev.device_type} onChange={(e) => updateDev({ device_type: e.target.value })}>
                {devTypesList.length > 0 ? (
                  devTypesList.map((dt) => (
                    <option key={dt.slug} value={dt.slug}>{dt.label}</option>
                  ))
                ) : (
                  <>
                    <option value="cliente-ip">Cliente IP</option>
                    <option value="olt">OLT</option>
                    <option value="onu">ONU</option>
                    <option value="operadora">Operadora</option>
                    <option value="router">Router</option>
                    <option value="wireless">Wireless / Rádio</option>
                    <option value="server">Server</option>
                    <option value="switch">Switch</option>
                  </>
                )}
              </select>

              <label style={labelStyle} htmlFor="dev-catalog-model">Modelo do Catálogo (Opcional — padrão 1U)</label>
              <select
                id="dev-catalog-model"
                style={inputStyle}
                value={dev.model_id ?? 0}
                onChange={(e) => {
                  const mid = Number(e.target.value) || null
                  const found = catalogModels.find((m) => m.id === mid)
                  updateDev({
                    model_id: mid,
                    vendor: found ? found.manufacturer_name : dev.vendor,
                    model: found ? found.name : dev.model,
                    u_height: found ? found.u_height : 1
                  })
                }}
              >
                <option value={0}>Sem modelo vinculado (1U padrão)</option>
                {catalogModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.manufacturer_name} — {m.name} ({m.u_height}U · {m.interface_count}p{m.is_chassis ? ' · Chassis' : ''})
                  </option>
                ))}
              </select>

              {(() => {
                const linked = catalogModels.find((m) => m.id === dev.model_id)
                if (!linked?.is_chassis) return null
                return (
                  <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: 'rgba(139, 92, 246, 0.08)', border: '1px solid rgba(167, 139, 250, 0.3)' }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#d8b4fe', marginBottom: 6 }}>
                      🧩 Módulos Instalados no Chassis ({installedModules.length})
                    </div>
                    {installedModules.map((im) => (
                      <div key={im.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, padding: '3px 0', borderBottom: '1px solid rgba(148,163,184,0.12)' }}>
                        <span>
                          <strong style={{ color: '#c4b5fd' }}>{im.slot_label || 'Slot'}</strong>: {im.module_name} ({im.interface_count}p)
                        </span>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => fetch(`/api/device-modules/${im.id}`, { method: 'DELETE' }).then(loadInstalledModules)}
                            style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 12 }}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                    {canWrite && moduleTypes.length > 0 && (
                      <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                        <input
                          style={{ ...inputStyle, width: 70 }}
                          placeholder="Slot 1"
                          value={pickModSlot}
                          onChange={(e) => setPickModSlot(e.target.value)}
                        />
                        <select style={{ ...inputStyle, flex: 1 }} value={pickModId} onChange={(e) => setPickModId(e.target.value ? Number(e.target.value) : '')}>
                          <option value="">Selecionar módulo...</option>
                          {moduleTypes.map((mt) => (
                            <option key={mt.id} value={mt.id}>{mt.name} ({mt.interface_count}p)</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            if (!pickModId) return
                            fetch(`/api/devices/${dev.id}/modules`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ module_type_id: Number(pickModId), slot_label: pickModSlot.trim() })
                            }).then(() => {
                              setPickModId('')
                              setPickModSlot('')
                              loadInstalledModules()
                            })
                          }}
                          style={{ background: '#7e22ce', color: '#fff', border: 'none', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                )
              })()}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={labelStyle} htmlFor="dev-vendor">Fabricante</label>
                  <input id="dev-vendor" style={inputStyle} value={dev.vendor} onChange={(e) => updateDev({ vendor: e.target.value })} />
                </div>
                <div>
                  <label style={labelStyle} htmlFor="dev-model">Modelo</label>
                  <input id="dev-model" style={inputStyle} value={dev.model} onChange={(e) => updateDev({ model: e.target.value })} />
                </div>
              </div>

              <label style={labelStyle} htmlFor="dev-serial">Nº de Série</label>
              <input id="dev-serial" style={inputStyle} value={dev.serial_number || ''} onChange={(e) => updateDev({ serial_number: e.target.value })} placeholder="SN..." />

              <label style={labelStyle} htmlFor="dev-tenant">Tenant / Cliente</label>
              <select
                id="dev-tenant"
                style={inputStyle}
                value={dev.tenant_id ?? 0}
                onChange={(e) => updateDev({ tenant_id: Number(e.target.value) || null })}
              >
                <option value={0}>Geral (Compartilhado)</option>
                {tenantsList.map((ten) => (
                  <option key={ten.id} value={ten.id}>{ten.name}</option>
                ))}
              </select>
            </CollapsibleSection>

            {/* SEÇÃO 2 — Acesso & Credenciais */}
            <CollapsibleSection
              title="🔐 Acesso & Credenciais"
              color="rgb(147, 197, 253)"
              badge={dev.snmp_profile_id ? 'SNMP ok' : undefined}
              defaultOpen={false}
              storageKey="dev_vault"
            >
              <div style={subBlockLabelStyle}>Rede &amp; Protocolo</div>

              <label style={labelStyle} htmlFor="dev-ip">IP Principal</label>
              <input id="dev-ip" style={inputStyle} value={dev.primary_ip} onChange={(e) => updateDev({ primary_ip: e.target.value })} />

              <label style={labelStyle} htmlFor="dev-snmp">Perfil SNMP</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  id="dev-snmp"
                  style={{ ...inputStyle, flex: 1 }}
                  value={dev.snmp_profile_id ?? 0}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    updateDev({ snmp_profile_id: v > 0 ? v : null })
                  }}
                >
                  <option value={0}>Padrão (v2c • public:161)</option>
                  {snmpProfiles.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name} ({sp.version} • {sp.community || '***'}:{sp.port})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  title="Criar novo perfil SNMP"
                  onClick={() => {
                    const pName = window.prompt('Nome do perfil SNMP (ex: Huawei-Prod):')
                    if (!pName || !pName.trim()) return
                    const comm = window.prompt('Community SNMP:', 'public') || 'public'
                    const ver = window.prompt('Versão (v1 ou v2c):', 'v2c') || 'v2c'
                    fetch('/api/snmp-profiles', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ name: pName.trim(), community: comm.trim(), version: ver.trim(), port: 161 })
                    })
                      .then((r) => r.json())
                      .then((created) => {
                        loadSnmpProfiles()
                        if (created.id) updateDev({ snmp_profile_id: created.id })
                      })
                  }}
                  style={{ background: 'var(--noc-input, #1e293b)', color: '#93c5fd', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '0 10px', cursor: 'pointer', fontWeight: 600 }}
                >
                  +
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                <div>
                  <label style={labelStyle} htmlFor="dev-ssh-port">Porta SSH</label>
                  <input id="dev-ssh-port" type="number" style={inputStyle} value={dev.ssh_port ?? 22} onChange={(e) => updateDev({ ssh_port: Number(e.target.value) })} />
                </div>
                <div>
                  <label style={labelStyle} htmlFor="dev-wb-port">Porta Winbox</label>
                  <input id="dev-wb-port" type="number" style={inputStyle} value={dev.winbox_port ?? 8291} onChange={(e) => updateDev({ winbox_port: Number(e.target.value) })} />
                </div>
                <div>
                  <label style={labelStyle} htmlFor="dev-web-port">Porta Web</label>
                  <input id="dev-web-port" type="number" style={inputStyle} value={dev.web_port ?? 80} onChange={(e) => updateDev({ web_port: Number(e.target.value) })} />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 11.5, marginTop: 8 }}>
                <input type="checkbox" checked={dev.web_https ?? false} onChange={(e) => updateDev({ web_https: e.target.checked })} />
                Web HTTPS
              </label>

              <div style={{ ...subBlockLabelStyle, marginTop: 12 }}>Credenciais</div>

              {canAccessVault ? (
                <>
                  <label style={labelStyle} htmlFor="dev-user">Usuário</label>
                  <input
                    id="dev-user"
                    style={inputStyle}
                    value={username}
                    onChange={(e) => { setUsername(e.target.value); setDirty(true) }}
                    placeholder="admin"
                    autoComplete="off"
                  />

                  <label style={labelStyle} htmlFor="dev-pass">Senha</label>
                  {hasPass && !editingPass ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 8px', background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6 }}>
                      <span style={{ fontSize: 12, color: 'var(--noc-muted, #94a3b8)', letterSpacing: 1 }}>•••••••• (salva)</span>
                      <button
                        type="button"
                        onClick={() => { setEditingPass(true); setPassword('') }}
                        style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}
                      >
                        Alterar senha
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        id="dev-pass"
                        type="password"
                        autoComplete="new-password"
                        style={{ ...inputStyle, flex: 1 }}
                        value={password}
                        onChange={(e) => { setPassword(e.target.value); setDirty(true) }}
                        placeholder="Nova senha"
                      />
                      {hasPass && (
                        <button
                          type="button"
                          onClick={() => { setEditingPass(false); setPassword('') }}
                          style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '0 8px', fontSize: 11, cursor: 'pointer' }}
                        >
                          Cancelar
                        </button>
                      )}
                    </div>
                  )}

                  <label style={labelStyle} htmlFor="dev-ssh-key-id">Chave SSH Salva (Global)</label>
                  <select
                    id="dev-ssh-key-id"
                    style={inputStyle}
                    value={sshKeyId}
                    onChange={(e) => { setSshKeyId(Number(e.target.value)); setDirty(true) }}
                  >
                    <option value={0}>(Usar chave individual abaixo ou nenhuma)</option>
                    {globalKeys.map((k) => (
                      <option key={k.id} value={k.id}>🔑 {k.name}</option>
                    ))}
                  </select>

                  <label style={labelStyle} htmlFor="dev-ssh-key">Ou Chave SSH Individual</label>
                  {hasKey && !editingKey ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 8px', background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6 }}>
                      <span style={{ fontSize: 11.5, color: 'var(--noc-muted, #94a3b8)' }}>🔑 Chave privada salva</span>
                      <button
                        type="button"
                        onClick={() => { setEditingKey(true); setSshKey('') }}
                        style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}
                      >
                        Alterar chave
                      </button>
                    </div>
                  ) : (
                    <>
                      <textarea
                        id="dev-ssh-key"
                        rows={2}
                        style={inputStyle}
                        value={sshKey}
                        onChange={(e) => { setSshKey(e.target.value); setDirty(true) }}
                        placeholder="-----BEGIN RSA PRIVATE KEY-----"
                      />
                      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                        {sshKey.trim().length > 20 && (
                          <button type="button" onClick={saveGlobalKey} style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}>
                            + Salvar esta chave no Cofre Global
                          </button>
                        )}
                        {hasKey && (
                          <button type="button" onClick={() => { setEditingKey(false); setSshKey('') }} style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}>
                            Cancelar
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 6, background: 'rgba(148, 163, 184, 0.08)', border: '1px solid var(--noc-border, #1e293b)', fontSize: 11, color: '#94a3b8' }}>
                  🔒 Acesso ao Cofre Técnico restrito ao perfil.
                </div>
              )}
            </CollapsibleSection>

            {/* SEÇÃO 3 — Monitoramento & Coleta */}
            <CollapsibleSection
              title="📡 Monitoramento & Coleta"
              color="rgb(52, 211, 153)"
              badge={dev.enabled ? 'Ativo' : 'Inativo'}
              defaultOpen={false}
              storageKey="dev_snmp"
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 11.5, marginTop: 8 }}>
                <input type="checkbox" checked={dev.enabled ?? true} onChange={(e) => updateDev({ enabled: e.target.checked })} />
                Monitoramento ativo
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                <div>
                  <label style={labelStyle} htmlFor="dev-poll">Poll (s)</label>
                  <input id="dev-poll" type="number" min={1} style={inputStyle} value={dev.poll_interval_s ?? 10} onChange={(e) => updateDev({ poll_interval_s: Number(e.target.value) })} />
                </div>
                <div>
                  <label style={labelStyle} htmlFor="dev-fail-th">Falhas DOWN</label>
                  <input id="dev-fail-th" type="number" min={1} style={inputStyle} value={dev.fail_threshold ?? 3} onChange={(e) => updateDev({ fail_threshold: Number(e.target.value) })} />
                </div>
                <div>
                  <label style={labelStyle} htmlFor="dev-alert-delay" title="-1 = herdar Global; 0 = imediato; >0 = aguardar Xs">Retardo (s)</label>
                  <input id="dev-alert-delay" type="number" min={-1} style={inputStyle} value={dev.alert_delay_s ?? -1} title="-1 = herdar Global; 0 = imediato; >0 = aguardar Xs" onChange={(e) => updateDev({ alert_delay_s: Number(e.target.value) })} />
                </div>
              </div>

              <label style={labelStyle} htmlFor="dev-alert-mode">Regra de Disparo deste Dispositivo</label>
              <select
                id="dev-alert-mode"
                style={inputStyle}
                value={dev.alert_mode || 'inherit'}
                onChange={(e) => updateDev({ alert_mode: e.target.value as 'inherit' | 'custom' | 'disabled' })}
              >
                <option value="inherit">🗺 Herdar dos Mapas / Global (Padrão)</option>
                <option value="custom">🎯 Personalizado (escolher canais abaixo)</option>
                <option value="disabled">🔕 Silenciado (Não disparar alertas)</option>
              </select>
              {(dev.alert_mode || 'inherit') === 'custom' && (
                <div style={{ background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: 8, marginTop: 6, maxHeight: 150, overflowY: 'auto' }}>
                  {channelsList.length === 0 ? (
                    <div style={{ fontSize: 11, color: '#64748b' }}>Nenhum canal cadastrado em Alertas Globais.</div>
                  ) : (
                    channelsList.map((ch) => (
                      <label key={ch.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0', fontSize: 11, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={alertChannelIds.includes(ch.id)}
                          onChange={() => {
                            setAlertChannelIds((prev) =>
                              prev.includes(ch.id) ? prev.filter((x) => x !== ch.id) : [...prev, ch.id]
                            )
                            setDirty(true)
                          }}
                        />
                        <span>{ch.name}</span>
                        <span style={{ fontSize: 9.5, color: '#64748b' }}>({ch.channel_type.toUpperCase()})</span>
                        {!ch.enabled && <span style={{ fontSize: 9, color: '#fca5a5' }}>[PAUSADO]</span>}
                      </label>
                    ))
                  )}
                </div>
              )}
            </CollapsibleSection>

            {/* SEÇÃO 4 — Serviços & Probes */}
            <CollapsibleSection title="🧪 Serviços & Probes" color="rgb(56, 189, 248)" badge={String(devProbes.length)} defaultOpen={false} storageKey="dev_probes">
              {serviceTemplates.length > 0 && (
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <select style={{ ...inputStyle, flex: 1 }} value={selectedTemplateId} onChange={(e) => setSelectedTemplateId(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Aplicar template...</option>
                    {serviceTemplates.map((t) => (
                      <option key={t.id} value={t.id}>📦 {t.name} ({t.probe_ids.length})</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedTemplateId}
                    onClick={() => {
                      if (!selectedTemplateId) return
                      fetch(`/api/service-templates/${selectedTemplateId}/apply/${dev.id}`, { method: 'POST' })
                        .then((r) => r.json())
                        .then((res) => {
                          setSelectedTemplateId('')
                          loadDevProbes()
                          setMsg(`Template aplicado (+${res.added_probes ?? 0} serviço(s))`)
                        })
                    }}
                    style={{ background: '#6d28d9', color: '#fff', border: 'none', borderRadius: 6, padding: '0 10px', cursor: 'pointer', fontWeight: 600, fontSize: 11 }}
                  >
                    Aplicar
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <select style={{ ...inputStyle, flex: 1 }} value={selectedProbeId} onChange={(e) => setSelectedProbeId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Adicionar serviço...</option>
                  {networkProbes.length > 0 && (
                    <optgroup label="Serviços de rede">
                      {networkProbes.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </optgroup>
                  )}
                  {onuProbes.length > 0 && (
                    <optgroup label="ONUs / PON">
                      {onuProbes.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <button
                  type="button"
                  disabled={!selectedProbeId}
                  onClick={() => {
                    if (!selectedProbeId) return
                    fetch(`/api/devices/${dev.id}/probes`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ probe_id: selectedProbeId })
                    }).then(() => { setSelectedProbeId(''); loadDevProbes() })
                  }}
                  style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '0 10px', cursor: selectedProbeId ? 'pointer' : 'not-allowed', fontWeight: 600, opacity: selectedProbeId ? 1 : 0.5 }}
                >
                  +
                </button>
              </div>
              {devProbes.map((dp) => {
                const isEnabled = dp.enabled !== false
                const threshold = dp.fail_threshold || 3
                const delayVal = dp.alert_delay_s ?? -1
                const patchProbe = (patch: { enabled?: boolean; interval_s?: number; fail_threshold?: number; alert_delay_s?: number }) => {
                  fetch(`/api/device-probes/${dp.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(patch)
                  }).then(loadDevProbes)
                }
                return (
                  <div
                    key={dp.id}
                    style={{
                      marginTop: 6,
                      padding: '6px 8px',
                      background: 'var(--noc-input, #0f172a)',
                      borderRadius: 6,
                      border: '1px solid var(--noc-border, #1e293b)',
                      opacity: isEnabled ? 1 : 0.55
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', minWidth: 0, flex: 1 }}>
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          onChange={(e) => patchProbe({ enabled: e.target.checked })}
                          title={isEnabled ? 'Desativar probe neste dispositivo' : 'Ativar probe neste dispositivo'}
                        />
                        <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: !isEnabled ? '#64748b' : dp.status === 'up' ? '#22c55e' : dp.status === 'down' ? '#ef4444' : '#38bdf8' }} />
                        <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{dp.name}</strong>
                      </label>
                      <button
                        type="button"
                        onClick={() => fetch(`/api/device-probes/${dp.id}`, { method: 'DELETE' }).then(loadDevProbes)}
                        title="Remover serviço do dispositivo"
                        style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 13, flexShrink: 0 }}
                      >
                        ✕
                      </button>
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)', marginTop: 2, paddingLeft: 20 }}>
                      {!isEnabled ? 'Desativado neste dispositivo' : dp.status === 'up' ? (dp.last_value || 'OK') : dp.status === 'down' ? `${dp.last_error} (${dp.fail_streak}/${threshold})` : 'Aguardando...'}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 5, paddingLeft: 20, fontSize: 10, color: 'var(--noc-muted, #94a3b8)' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        Intervalo(s):
                        <input
                          type="number"
                          min={0}
                          defaultValue={dp.interval_s ?? 0}
                          title={`0 = usa padrão global da probe (${dp.probe_interval_s || 15}s)`}
                          onBlur={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0)
                            if (val !== (dp.interval_s ?? 0)) patchProbe({ interval_s: val })
                          }}
                          style={{ ...inputStyle, width: 52, padding: '2px 5px', fontSize: 10.5 }}
                        />
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        Falhas DOWN:
                        <input
                          type="number"
                          min={1}
                          defaultValue={threshold}
                          title="Quantidade de falhas consecutivas antes de alertar"
                          onBlur={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 3)
                            if (val !== threshold) patchProbe({ fail_threshold: val })
                          }}
                          style={{ ...inputStyle, width: 46, padding: '2px 5px', fontSize: 10.5 }}
                        />
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        Retardo(s):
                        <input
                          type="number"
                          min={-1}
                          defaultValue={delayVal}
                          title="-1 = herdar do Device/Global; 0 = imediato; >0 = aguardar Xs"
                          onBlur={(e) => {
                            const raw = Number(e.target.value)
                            const val = Number.isNaN(raw) ? -1 : Math.max(-1, raw)
                            if (val !== delayVal) patchProbe({ alert_delay_s: val })
                          }}
                          style={{ ...inputStyle, width: 48, padding: '2px 5px', fontSize: 10.5 }}
                        />
                      </label>
                    </div>
                  </div>
                )
              })}
            </CollapsibleSection>

            {/* SEÇÃO 5 — Localização & Infra */}
            <CollapsibleSection title="📍 Localização & Infra" color="rgb(203, 213, 225)" defaultOpen={false} storageKey="dev_loc">
              <label style={labelStyle} htmlFor="dev-location">Localização / POP</label>
              <input id="dev-location" style={inputStyle} value={dev.location || ''} onChange={(e) => updateDev({ location: e.target.value })} placeholder="Rack / POP..." />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                <div>
                  <label style={labelStyle} htmlFor="dev-lat">Latitude</label>
                  <input
                    id="dev-lat"
                    type="text"
                    inputMode="decimal"
                    style={inputStyle}
                    value={dev.latitude ?? ''}
                    onPaste={(e) => {
                      const txt = e.clipboardData.getData('text')
                      const pair = parseCoordPair(txt)
                      if (pair) {
                        e.preventDefault()
                        updateDev({ latitude: pair.lat, longitude: pair.lng })
                      } else {
                        const single = parseSingleCoord(txt)
                        if (single != null) {
                          e.preventDefault()
                          updateDev({ latitude: single })
                        }
                      }
                    }}
                    onChange={(e) => {
                      const v = e.target.value
                      if (v === '') { updateDev({ latitude: null }); return }
                      const pair = parseCoordPair(v)
                      if (pair) {
                        updateDev({ latitude: pair.lat, longitude: pair.lng })
                        return
                      }
                      const n = Number(v.replace(',', '.'))
                      if (!Number.isNaN(n)) updateDev({ latitude: n })
                    }}
                    placeholder="-15.7938 ou cole o par"
                  />
                </div>
                <div>
                  <label style={labelStyle} htmlFor="dev-lng">Longitude</label>
                  <input
                    id="dev-lng"
                    type="text"
                    inputMode="decimal"
                    style={inputStyle}
                    value={dev.longitude ?? ''}
                    onPaste={(e) => {
                      const txt = e.clipboardData.getData('text')
                      const pair = parseCoordPair(txt)
                      if (pair) {
                        e.preventDefault()
                        updateDev({ latitude: pair.lat, longitude: pair.lng })
                      } else {
                        const single = parseSingleCoord(txt)
                        if (single != null) {
                          e.preventDefault()
                          updateDev({ longitude: single })
                        }
                      }
                    }}
                    onChange={(e) => {
                      const v = e.target.value
                      if (v === '') { updateDev({ longitude: null }); return }
                      const pair = parseCoordPair(v)
                      if (pair) {
                        updateDev({ latitude: pair.lat, longitude: pair.lng })
                        return
                      }
                      const n = Number(v.replace(',', '.'))
                      if (!Number.isNaN(n)) updateDev({ longitude: n })
                    }}
                    placeholder="-47.8827 ou cole o par"
                  />
                </div>
                <button
                  type="button"
                  title="Posicionar no Google Maps"
                  onClick={() => setCoordPickerOpen(true)}
                  style={{
                    background: 'var(--noc-input, #0f172a)',
                    color: '#38bdf8',
                    border: '1px solid var(--noc-border, #334155)',
                    borderRadius: 6,
                    padding: '6px 9px',
                    fontSize: 12,
                    cursor: 'pointer',
                    height: 30
                  }}
                >
                  🗺️
                </button>
              </div>
              {coordPickerOpen && (
                <CoordPickerModal
                  title={dev.name}
                  initialLat={dev.latitude}
                  initialLng={dev.longitude}
                  onPick={(lat, lng) => updateDev({ latitude: lat, longitude: lng })}
                  onClose={() => setCoordPickerOpen(false)}
                />
              )}
              {dev.latitude != null && dev.longitude != null && (
                <a
                  href={`https://www.google.com/maps?q=${dev.latitude},${dev.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'inline-block', marginTop: 4, fontSize: 10.5, color: '#38bdf8', textDecoration: 'none' }}
                >
                  📍 Abrir no Google Maps
                </a>
              )}
            </CollapsibleSection>

            {/* SEÇÃO 6 — Documentação */}
            <CollapsibleSection title="📝 Documentação" color="rgb(148, 163, 184)" defaultOpen={false} storageKey="dev_notes">
              <label style={labelStyle} htmlFor="dev-desc">Descrição do Dispositivo</label>
              <textarea
                id="dev-desc"
                rows={3}
                style={{ ...inputStyle, width: '100%', height: 96, resize: 'vertical' }}
                value={dev.notes}
                onChange={(e) => updateDev({ notes: e.target.value })}
                placeholder="Descrição técnica permanente do equipamento (função, local, observações). Não usar para comandos ou anotações temporárias."
              />

              <NotesBox entityType="device" entityId={dev.id} />
            </CollapsibleSection>
          </>
        )}
      </div>

      {/* Rodapé fixo */}
      {(canWrite || msg) && (
        <div
          style={{
            flexShrink: 0,
            padding: '10px 14px',
            borderTop: '1px solid var(--noc-border, #1e293b)',
            background: 'color-mix(in srgb, var(--noc-panel, #0b1220) 94%, transparent)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6
          }}
        >
          {msg && (
            <div style={{ fontSize: 11, color: msg.includes('Erro') ? '#f87171' : '#34d399' }}>
              {msg}
            </div>
          )}
          {canWrite && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 11, color: dirty ? '#fbbf24' : 'var(--noc-muted, #94a3b8)' }}>
                {dirty ? '● Alterações não salvas' : ''}
              </span>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                style={{
                  background: '#1d4ed8',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '8px 16px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: saving ? 'not-allowed' : 'pointer',
                  flex: dirty ? undefined : 1
                }}
              >
                {saving ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  )
}

import { useEffect, useState } from 'react'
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
  onOpenSnmpWalk?: (devId: number, devName: string, ip: string) => void
  onOpenBgpScan?: (devId: number, devName: string, ip: string) => void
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

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  color: 'var(--noc-muted, #94a3b8)',
  marginBottom: 3,
  marginTop: 8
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
    <div style={{ marginTop: 10, border: '1px solid var(--noc-border, #1e293b)', borderRadius: 7, background: 'rgba(15, 23, 42, 0.35)' }}>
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

export function DevicePanel({ deviceId, canWrite = true, canAccessVault = true, onClose, onSaved, onOpenSSH, onOpenWinbox, onOpenBrowser, onOpenSnmpWalk, onOpenBgpScan, onOpenOnuScan }: Props) {
  const [dev, setDev] = useState<DeviceDetail | null>(null)
  const [coordPickerOpen, setCoordPickerOpen] = useState(false)
  const [panelTab, setPanelTab] = useState<'props' | 'alarms'>('props')
  const [maps, setMaps] = useState<string[]>([])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [sshKey, setSshKey] = useState('')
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
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [pingOut, setPingOut] = useState<string | null>(null)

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
    setSshKey('')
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
      })
      .catch(() => setMsg('Erro ao carregar device'))
  }, [deviceId])

  const loadInstalledModules = () => {
    fetch(`/api/devices/${deviceId}/modules`).then((r) => r.json()).then((d) => setInstalledModules(Array.isArray(d) ? d : [])).catch(() => {})
  }
  useEffect(() => {
    loadInstalledModules()
  }, [deviceId])

  if (!dev) {
    return (
      <aside style={{ width: '100%', boxSizing: 'border-box', userSelect: 'text', background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 16, color: 'var(--noc-muted, #94a3b8)', fontSize: 12 }}>
        Carregando dispositivo...
      </aside>
    )
  }

  const save = () => {
    setSaving(true)
    setMsg(null)
    fetch(`/api/devices/${dev.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...dev,
        alert_mode: dev.alert_mode || 'inherit',
        alert_channel_ids: dev.alert_mode === 'custom' ? alertChannelIds : [],
        username,
        password,
        ssh_key: sshKey,
        ssh_key_id: sshKeyId
      })
    })
      .then((r) => {
        if (!r.ok) throw new Error('Falha ao salvar')
        setMsg('Salvo com sucesso!')
        setPassword('')
        setSshKey('')
        if (password) setHasPass(true)
        if (sshKey) setHasKey(true)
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

  return (
    <aside
      style={{
        width: '100%',
        boxSizing: 'border-box',
        userSelect: 'text',
        background: 'var(--noc-panel, #0b1220)',
        borderLeft: '1px solid var(--noc-border, #1e293b)',
        padding: 14,
        overflowY: 'auto',
        fontSize: 12,
        color: 'var(--noc-text, #e2e8f0)'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <strong style={{ fontSize: 14, color: '#38bdf8' }}>{dev.name}</strong>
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

      {panelTab === 'alarms' ? (
        <ScopedOutagesList deviceId={dev.id} />
      ) : (
        <>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        <button onClick={runPing} style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}>
          Ping
        </button>
        <button
          onClick={() => {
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
          }}
          style={{ background: '#1e293b', color: '#38bdf8', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
        >
          🔍 Info SNMP
        </button>
        {onOpenSnmpWalk && (
          <button
            onClick={() => onOpenSnmpWalk(dev.id, dev.name, dev.primary_ip)}
            style={{ background: '#1e1b4b', color: '#c4b5fd', border: '1px solid #4338ca', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}
          >
            🔎 SNMP Walk
          </button>
        )}
        {onOpenBgpScan && (dev.device_type || '').toLowerCase() === 'router' && (
          <button
            onClick={() => onOpenBgpScan(dev.id, dev.name, dev.primary_ip)}
            style={{ background: '#0f172a', color: '#38bdf8', border: '1px solid #0284c7', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}
          >
            🤝 Peers BGP
          </button>
        )}
        {onOpenOnuScan && (dev.device_type || '').toLowerCase() === 'olt' && (
          <button
            onClick={() => onOpenOnuScan(dev.id, dev.name, dev.primary_ip)}
            style={{ background: '#083344', color: '#67e8f9', border: '1px solid #0891b2', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}
          >
            📡 ONUs (PON)
          </button>
        )}
        {canAccessVault && (
          <>
            <button onClick={() => onOpenSSH(dev.id, dev.name, 'ssh')} style={{ background: '#14532d', color: '#86efac', border: '1px solid #166534', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>
              SSH Web
            </button>
            <button onClick={() => onOpenSSH(dev.id, dev.name, 'telnet')} style={{ background: '#422006', color: '#fde047', border: '1px solid #a16207', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>
              Telnet Web
            </button>
          </>
        )}
        {canAccessVault && onOpenWinbox && (
          <button onClick={() => onOpenWinbox(dev.id, dev.name, dev.primary_ip)} style={{ background: '#1e3a8a', color: '#93c5fd', border: '1px solid #1d4ed8', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>
            Winbox Web
          </button>
        )}
        {onOpenBrowser && (
          <button onClick={() => onOpenBrowser(dev.id, dev.name, dev.primary_ip)} style={{ background: '#164e63', color: '#67e8f9', border: '1px solid #0891b2', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>
            🌐 Web (Remoto)
          </button>
        )}
        <a href={`winbox://${dev.primary_ip}:${dev.winbox_port || 8291}`} style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, textDecoration: 'none' }}>
          Winbox Local
        </a>
        <a href={`ssh://${username ? `${username}@` : ''}${dev.primary_ip}:${dev.ssh_port || 22}`} style={{ background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, textDecoration: 'none' }}>
          PuTTY/SSH
        </a>
        <a href={`${dev.web_https ? 'https' : 'http'}://${dev.primary_ip}:${dev.web_port || (dev.web_https ? 443 : 80)}`} target="_blank" rel="noreferrer" style={{ background: '#1e293b', color: '#fde68a', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, textDecoration: 'none' }}>
          Web
        </a>
      </div>

      {pingOut && (
        <pre style={{ background: '#020617', border: '1px solid #1e293b', borderRadius: 6, padding: 8, fontSize: 10, color: '#a7f3d0', whiteSpace: 'pre-wrap', marginBottom: 10, userSelect: 'text', maxHeight: 180, overflowY: 'auto' }}>
          {pingOut}
        </pre>
      )}

      {(() => {
        const curType = (dev.device_type || 'router').toLowerCase()
        const matched = toolsList.filter((tl) => {
          if (!tl.device_types || tl.device_types.trim() === '*') return true
          return tl.device_types.split(',').map((s) => s.trim().toLowerCase()).includes(curType)
        })
        if (matched.length === 0) return null
        return (
          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>
              Tools ({curType}):
            </div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {matched.map((tl) => (
                <button
                  key={tl.id}
                  disabled={runningTool === tl.name}
                  title={tl.description || tl.command}
                  onClick={() => {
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
                  }}
                  style={{ background: '#1e293b', color: '#c4b5fd', border: '1px solid #334155', borderRadius: 5, padding: '3px 7px', fontSize: 10.5, cursor: 'pointer' }}
                >
                  {runningTool === tl.name ? '...' : tl.name}
                </button>
              ))}
            </div>
          </div>
        )
      })()}

      {maps.length > 0 && (
        <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 8 }}>
          Mapas ({maps.length}): <span style={{ color: 'var(--noc-text, #cbd5e1)' }}>{maps.join(', ')}</span>
        </div>
      )}

      <CollapsibleSection title="📋 Identificação & Rede" color="#38bdf8" defaultOpen={false} storageKey="dev_ident">
        <label style={labelStyle}>Nome</label>
        <input style={inputStyle} value={dev.name} onChange={(e) => setDev({ ...dev, name: e.target.value })} />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
          <div>
            <label style={labelStyle}>IP Principal</label>
            <input style={inputStyle} value={dev.primary_ip} onChange={(e) => setDev({ ...dev, primary_ip: e.target.value })} />
          </div>
          <div>
            <label style={labelStyle}>Tipo</label>
            <select style={inputStyle} value={dev.device_type} onChange={(e) => setDev({ ...dev, device_type: e.target.value })}>
              {devTypesList.length > 0 ? (
                devTypesList.map((dt) => (
                  <option key={dt.slug} value={dt.slug}>{dt.label}</option>
                ))
              ) : (
                <>
                  <option value="router">Router</option>
                  <option value="switch">Switch</option>
                  <option value="olt">OLT</option>
                  <option value="server">Server</option>
                  <option value="wireless">Rádio / AP</option>
                </>
              )}
            </select>
          </div>
        </div>

        <label style={labelStyle}>Modelo do Catálogo (Opcional — padrão 1U)</label>
        <select
          style={inputStyle}
          value={dev.model_id ?? 0}
          onChange={(e) => {
            const mid = Number(e.target.value) || null
            const found = catalogModels.find((m) => m.id === mid)
            setDev({
              ...dev,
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

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
          <div>
            <label style={labelStyle}>Fabricante</label>
            <input style={inputStyle} value={dev.vendor} onChange={(e) => setDev({ ...dev, vendor: e.target.value })} />
          </div>
          <div>
            <label style={labelStyle}>Modelo</label>
            <input style={inputStyle} value={dev.model} onChange={(e) => setDev({ ...dev, model: e.target.value })} />
          </div>
        </div>

        <label style={labelStyle}>Notas / Detalhes Técnicos</label>
        <textarea rows={2} style={inputStyle} value={dev.notes} onChange={(e) => setDev({ ...dev, notes: e.target.value })} />
      </CollapsibleSection>

      <CollapsibleSection title="📡 Monitoramento & SNMP" color="#34d399" badge={dev.enabled ? 'Ativo' : 'Pausado'} defaultOpen={false} storageKey="dev_snmp">
        <div style={{ display: 'flex', gap: 14, marginTop: 8, fontSize: 11 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
            <input type="checkbox" checked={dev.enabled ?? true} onChange={(e) => setDev({ ...dev, enabled: e.target.checked })} />
            Monitoramento ativo
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
            <input type="checkbox" checked={dev.web_https ?? false} onChange={(e) => setDev({ ...dev, web_https: e.target.checked })} />
            Web HTTPS
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
          <div><label style={labelStyle}>Poll (s)</label><input type="number" min={1} style={inputStyle} value={dev.poll_interval_s} onChange={(e) => setDev({ ...dev, poll_interval_s: Number(e.target.value) })} /></div>
          <div><label style={labelStyle}>Falhas DOWN</label><input type="number" min={1} style={inputStyle} value={dev.fail_threshold ?? 3} onChange={(e) => setDev({ ...dev, fail_threshold: Number(e.target.value) })} /></div>
        </div>

        <label style={labelStyle}>Perfil SNMP (Coleta Tráfego & Interfaces)</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <select
            style={{ ...inputStyle, flex: 1 }}
            value={dev.snmp_profile_id ?? 0}
            onChange={(e) => {
              const v = Number(e.target.value)
              setDev({ ...dev, snmp_profile_id: v > 0 ? v : null })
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
                  if (created.id) setDev({ ...dev, snmp_profile_id: created.id })
                })
            }}
            style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '0 10px', cursor: 'pointer', fontWeight: 600 }}
          >
            +
          </button>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="🧪 Serviços / Probes" color="#38bdf8" badge={String(devProbes.length)} defaultOpen={false} storageKey="dev_probes">
        {serviceTemplates.length > 0 && (
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <select style={{ ...inputStyle, flex: 1 }} value={selectedTemplateId} onChange={(e) => setSelectedTemplateId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Aplicar template...</option>
              {serviceTemplates.map((t) => (
                <option key={t.id} value={t.id}>📦 {t.name} ({t.probe_ids.length})</option>
              ))}
            </select>
            <button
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
            {allProbes.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button
            disabled={!selectedProbeId}
            onClick={() => {
              if (!selectedProbeId) return
              fetch(`/api/devices/${dev.id}/probes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ probe_id: selectedProbeId })
              }).then(() => { setSelectedProbeId(''); loadDevProbes() })
            }}
            style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '0 10px', cursor: 'pointer', fontWeight: 600 }}
          >
            +
          </button>
        </div>
        {devProbes.map((dp) => {
          const isEnabled = dp.enabled !== false
          const threshold = dp.fail_threshold || 3
          const patchProbe = (patch: { enabled?: boolean; interval_s?: number; fail_threshold?: number }) => {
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
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 5, paddingLeft: 20, fontSize: 10, color: 'var(--noc-muted, #94a3b8)' }}>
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
              </div>
            </div>
          )
        })}
      </CollapsibleSection>

      <CollapsibleSection title="📍 Localização & Mapa" color="#38bdf8" defaultOpen={false} storageKey="dev_loc">
        <label style={labelStyle}>Localização / POP</label>
        <input style={inputStyle} value={dev.location || ''} onChange={(e) => setDev({ ...dev, location: e.target.value })} placeholder="Rack / POP..." />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
          <div>
            <label style={labelStyle}>Latitude</label>
            <input
              type="text"
              inputMode="decimal"
              style={inputStyle}
              value={dev.latitude ?? ''}
              onPaste={(e) => {
                const txt = e.clipboardData.getData('text')
                const pair = parseCoordPair(txt)
                if (pair) {
                  e.preventDefault()
                  setDev({ ...dev, latitude: pair.lat, longitude: pair.lng })
                } else {
                  const single = parseSingleCoord(txt)
                  if (single != null) {
                    e.preventDefault()
                    setDev({ ...dev, latitude: single })
                  }
                }
              }}
              onChange={(e) => {
                const v = e.target.value
                if (v === '') { setDev({ ...dev, latitude: null }); return }
                const pair = parseCoordPair(v)
                if (pair) {
                  setDev({ ...dev, latitude: pair.lat, longitude: pair.lng })
                  return
                }
                const n = Number(v.replace(',', '.'))
                if (!Number.isNaN(n)) setDev({ ...dev, latitude: n })
              }}
              placeholder="-15.7938 ou cole o par"
            />
          </div>
          <div>
            <label style={labelStyle}>Longitude</label>
            <input
              type="text"
              inputMode="decimal"
              style={inputStyle}
              value={dev.longitude ?? ''}
              onPaste={(e) => {
                const txt = e.clipboardData.getData('text')
                const pair = parseCoordPair(txt)
                if (pair) {
                  e.preventDefault()
                  setDev({ ...dev, latitude: pair.lat, longitude: pair.lng })
                } else {
                  const single = parseSingleCoord(txt)
                  if (single != null) {
                    e.preventDefault()
                    setDev({ ...dev, longitude: single })
                  }
                }
              }}
              onChange={(e) => {
                const v = e.target.value
                if (v === '') { setDev({ ...dev, longitude: null }); return }
                const pair = parseCoordPair(v)
                if (pair) {
                  setDev({ ...dev, latitude: pair.lat, longitude: pair.lng })
                  return
                }
                const n = Number(v.replace(',', '.'))
                if (!Number.isNaN(n)) setDev({ ...dev, longitude: n })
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
            onPick={(lat, lng) => setDev({ ...dev, latitude: lat, longitude: lng })}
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

        <label style={labelStyle}>Tenant / Cliente (Opcional)</label>
        <select
          style={inputStyle}
          value={dev.tenant_id ?? 0}
          onChange={(e) => setDev({ ...dev, tenant_id: Number(e.target.value) || null })}
        >
          <option value={0}>Geral (Compartilhado)</option>
          {tenantsList.map((ten) => (
            <option key={ten.id} value={ten.id}>{ten.name}</option>
          ))}
        </select>
      </CollapsibleSection>

      <CollapsibleSection title="🖥️ Hardware & Portas" color="#cbd5e1" defaultOpen={false} storageKey="dev_hw">
        <label style={labelStyle}>Nº de Série</label>
        <input style={inputStyle} value={dev.serial_number || ''} onChange={(e) => setDev({ ...dev, serial_number: e.target.value })} placeholder="SN..." />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
          <div><label style={labelStyle}>Porta SSH</label><input type="number" style={inputStyle} value={dev.ssh_port} onChange={(e) => setDev({ ...dev, ssh_port: Number(e.target.value) })} /></div>
          <div><label style={labelStyle}>Porta Winbox</label><input type="number" style={inputStyle} value={dev.winbox_port} onChange={(e) => setDev({ ...dev, winbox_port: Number(e.target.value) })} /></div>
          <div><label style={labelStyle}>Porta Web</label><input type="number" style={inputStyle} value={dev.web_port} onChange={(e) => setDev({ ...dev, web_port: Number(e.target.value) })} /></div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title="🔔 Notificações & Alertas"
        color="#fbbf24"
        badge={dev.alert_mode === 'disabled' ? 'Silenciado' : dev.alert_mode === 'custom' ? `Custom (${alertChannelIds.length})` : 'Herdar'}
        defaultOpen={false}
        storageKey="dev_alerts"
      >
        <label style={labelStyle}>Regra de Disparo deste Dispositivo</label>
        <select
          style={inputStyle}
          value={dev.alert_mode || 'inherit'}
          onChange={(e) => setDev({ ...dev, alert_mode: e.target.value as 'inherit' | 'custom' | 'disabled' })}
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
                    onChange={() =>
                      setAlertChannelIds((prev) =>
                        prev.includes(ch.id) ? prev.filter((x) => x !== ch.id) : [...prev, ch.id]
                      )
                    }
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

      {canAccessVault ? (
        <CollapsibleSection
          title="🔐 Cofre Técnico (AES-256-GCM)"
          color="#93c5fd"
          badge={hasPass || hasKey || sshKeyId > 0 ? 'Configurado' : undefined}
          defaultOpen={false}
          storageKey="dev_vault"
        >
          <label style={labelStyle}>Usuário</label>
          <input style={inputStyle} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="admin" />

          <label style={labelStyle}>Senha {hasPass ? '(cadastrada)' : ''}</label>
          <input type="password" style={inputStyle} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={hasPass ? '•••••••• (manter atual)' : 'Nova senha'} />

          <label style={labelStyle}>Chave SSH Salva (Global)</label>
          <select style={inputStyle} value={sshKeyId} onChange={(e) => setSshKeyId(Number(e.target.value))}>
            <option value={0}>(Usar chave individual abaixo ou nenhuma)</option>
            {globalKeys.map((k) => (
              <option key={k.id} value={k.id}>🔑 {k.name}</option>
            ))}
          </select>

          <label style={labelStyle}>Ou Chave SSH Individual {hasKey ? '(cadastrada)' : ''}</label>
          <textarea rows={2} style={inputStyle} value={sshKey} onChange={(e) => setSshKey(e.target.value)} placeholder={hasKey ? '(manter chave atual)' : '-----BEGIN RSA PRIVATE KEY-----'} />
          {sshKey.trim().length > 20 && (
            <button onClick={saveGlobalKey} style={{ marginTop: 6, background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}>
              + Salvar esta chave no Cofre Global para reutilizar
            </button>
          )}
        </CollapsibleSection>
      ) : (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 6, background: 'rgba(148, 163, 184, 0.08)', border: '1px solid var(--noc-border, #1e293b)', fontSize: 11, color: '#94a3b8' }}>
          🔒 Acesso ao Cofre Técnico, SSH Web e WinBox Web restrito ao perfil.
        </div>
      )}

      {msg && <div style={{ marginTop: 8, fontSize: 11, color: msg.includes('Erro') ? '#f87171' : '#34d399' }}>{msg}</div>}

      {canWrite && (
        <button
          onClick={save}
          disabled={saving}
          style={{
            marginTop: 12,
            width: '100%',
            background: '#1d4ed8',
            color: '#fff',
            border: 'none',
            borderRadius: 6,
            padding: '8px 12px',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          {saving ? 'Salvando...' : 'Salvar Alterações'}
        </button>
      )}

      <CollapsibleSection title="📝 Notas & Histórico" color="#94a3b8" defaultOpen={false} storageKey="dev_notes">
        <NotesBox entityType="device" entityId={dev.id} />
      </CollapsibleSection>
        </>
      )}
    </aside>
  )
}

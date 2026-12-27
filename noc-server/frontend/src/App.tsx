import { useEffect, useRef, useState } from 'react'
import { DevicePanel } from './DevicePanel'
import { LinkPanel } from './LinkPanel'
import { LagItem, LagPanel } from './LagPanel'
import { NodePanel } from './NodePanel'
import { SparklineTooltip } from './SparklineTooltip'
import { SubmapPreviewTooltip } from './SubmapPreviewTooltip'
import { AlertsModal } from './AlertsModal'
import { SshSessionItem, SshTerminalModal } from './SshTerminalModal'
import { WinboxModal } from './WinboxModal'
import { BrowserModal } from './BrowserModal'
import { RdpModal } from './RdpModal'
import { AboutModal } from './AboutModal'
import { GeoMapView } from './GeoMapView'
import { ChartModal } from './ChartModal'
import { Sidebar, TenantItem } from './Sidebar'
import { GlobalSettings, SettingsModal } from './SettingsModal'
import { DeviceTypeCfg, DeviceTypesModal } from './DeviceTypesModal'
import { GalleryImage, ImageGalleryPicker } from './ImageGalleryPicker'
import { CableChartCard } from './CableChartCard'
import { CoordPickerModal } from './CoordPickerModal'
import { TenantsModal } from './TenantsModal'
import { ToolsModal } from './ToolsModal'
import { ProbesModal } from './ProbesModal'
import { SnmpWalkModal } from './SnmpWalkModal'
import { BgpPeersModal } from './BgpPeersModal'
import { OnuScanModal } from './OnuScanModal'
import { MapAlertsModal } from './MapAlertsModal'
import { MergeDevicesModal, MergeDeviceItem } from './MergeDevicesModal'
import { LoginModal, AuthUser } from './LoginModal'
import { UsersModal } from './UsersModal'
import { DevicesModal } from './DevicesModal'
import { OutagesModal } from './OutagesModal'
import { ImportWizardModal, DudeAnalysis } from './ImportWizardModal'
import { ZabbixImportModal } from './ZabbixImportModal'
import { parseCoordPair } from './coordParser'
import { playAlertSound } from './soundAlert'
import { SearchSelect } from './SearchSelect'
import { StillDudeLogo } from './StillDudeLogo'
import { APP_VERSION } from './version'
import { THEMES, ThemeMode } from './theme'
import { ContextMenuBox } from './ContextMenuBox'
import { UserProfileModal } from './UserProfileModal'
import { TerminalSessionsModal } from './TerminalSessionsModal'
import { RacksView } from './RacksView'
import { CatalogModal } from './CatalogModal'
import { IpamModal } from './IpamModal'

interface NocMap {
  id: number
  name: string
  description: string
  tenant_id?: number | null
  latitude?: number | null
  longitude?: number | null
  device_count?: number
  down_count?: number
  alert_mode?: 'inherit' | 'custom' | 'disabled'
}

interface MapLayer {
  id: number
  map_id: number
  name: string
  sort_order: number
  visible: boolean
}

interface Device {
  id: number
  name: string
  primary_ip: string
  device_type: string
  status: string
  latency_ms?: number
  uptime_s?: number
  latitude?: number | null
  longitude?: number | null
  ssh_port?: number
  winbox_port?: number
  web_port?: number
  probe_labels?: { name: string; value: string; status: string }[]
  down_items_count?: number
}

interface MapNode {
  id: number
  node_kind: 'device' | 'submap' | 'static' | 'network' | 'hub' | 'image' | 'cable_chart'
  device_id: number | null
  target_map_id?: number | null
  target_map_name?: string
  target_map_lat?: number | null
  target_map_lng?: number | null
  target_map_device_count?: number
  target_map_down_count?: number
  x: number
  y: number
  custom_label: string
  badge: string
  device_type?: string
  vendor?: string
  model?: string
  serial_number?: string
  notes?: string
  latitude?: number | null
  longitude?: number | null
  image_id?: number | null
  image_url?: string
  width?: number
  height?: number
  show_border?: boolean
  lock_aspect?: boolean
  cable_id?: number | null
  lag_id?: number | null
  chart_hours?: number
  device?: Device
  layer_id?: number | null
}

interface MapGroup {
  id: number
  title: string
  x: number
  y: number
  width: number
  height: number
  color: string
}

interface Link {
  id: number
  src_node_id: number
  dst_node_id: number
  cable_id?: number | null
  master_device_id?: number | null
  slave_device_id?: number | null
  src_if_index?: number
  dst_if_index?: number
  src_if_name: string
  src_if_label?: string
  dst_if_name: string
  dst_if_label?: string
  curve_offset: number
  link_type?: string
  speed_mbps: number
  ddm_enabled?: boolean
  ddm_vendor?: string
  dst_ddm_enabled?: boolean
  dst_ddm_vendor?: string
  rx_bps: number
  tx_bps: number
  rx_dbm?: number | null
  tx_dbm?: number | null
  dst_rx_dbm?: number | null
  dst_tx_dbm?: number | null
  oper_status?: string
  lag_id?: number | null
  lag_name?: string
  lag_color?: string
  layer_id?: number | null
}

interface Topology {
  map: NocMap
  groups: MapGroup[]
  layers?: MapLayer[]
  nodes: MapNode[]
  links: Link[]
  lags?: LagItem[]
}

const SPREAD = 1.65

function statusColor(status?: string) {
  switch (status) {
    case 'up':
      return '#22c55e'
    case 'warning':
      return '#f59e0b'
    case 'down':
      return '#ef4444'
    default:
      return '#38bdf8'
  }
}

function formatSpeed(mbps: number) {
  if (mbps >= 1000) return `${mbps / 1000}G`
  return `${mbps}M`
}

function formatBps(bps: number) {
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(1)}G`
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)}M`
  if (bps >= 1_000) return `${Math.round(bps / 1_000)}K`
  return `${Math.round(bps)}`
}

function bezierGeometry(x1: number, y1: number, x2: number, y2: number, offset: number) {
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const cx = mx - (dy / len) * offset
  const cy = my + (dx / len) * offset
  const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2
  const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2
  const ptAt = (t: number) => {
    const u = 1 - t
    return {
      x: u * u * x1 + 2 * u * t * cx + t * t * x2,
      y: u * u * y1 + 2 * u * t * cy + t * t * y2
    }
  }
  const srcPt = ptAt(0.28)
  const dstPt = ptAt(0.72)
  const path = offset === 0 ? `M ${x1} ${y1} L ${x2} ${y2}` : `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`
  return { path, midX, midY, srcPt, dstPt }
}

export default function App() {
  const [maps, setMaps] = useState<NocMap[]>([])
  const [activeMapId, setActiveMapId] = useState<number | null>(null)
  const [topo, setTopo] = useState<Topology | null>(null)
  const [pan, setPan] = useState({ x: 80, y: 80 })
  const [zoom, setZoom] = useState(1)
  const canvasMainRef = useRef<HTMLElement | null>(null)
  const fitMapToViewport = (
    nodes: { x: number; y: number }[],
    groups?: { x: number; y: number; width: number; height: number }[]
  ) => {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const n of nodes) {
      const nx = n.x * SPREAD
      const ny = n.y * SPREAD
      if (nx - 70 < minX) minX = nx - 70
      if (ny - 60 < minY) minY = ny - 60
      if (nx + 70 > maxX) maxX = nx + 70
      if (ny + 75 > maxY) maxY = ny + 75
    }
    if (groups) {
      for (const g of groups) {
        const gx1 = g.x * SPREAD
        const gy1 = g.y * SPREAD
        const gx2 = (g.x + g.width) * SPREAD
        const gy2 = (g.y + g.height) * SPREAD
        if (gx1 < minX) minX = gx1
        if (gy1 < minY) minY = gy1
        if (gx2 > maxX) maxX = gx2
        if (gy2 > maxY) maxY = gy2
      }
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return
    const rect = canvasMainRef.current?.getBoundingClientRect()
    const viewW = rect && rect.width > 100 ? rect.width : Math.max(400, window.innerWidth - 260)
    const viewH = rect && rect.height > 100 ? rect.height : Math.max(300, window.innerHeight - 64)
    const bboxW = Math.max(140, maxX - minX)
    const bboxH = Math.max(140, maxY - minY)
    const padX = 20
    const padY = 20
    const fitZoom = Math.min((viewW - padX * 2) / bboxW, (viewH - padY * 2) / bboxH)
    const nextZoom = Math.min(1.35, Math.max(0.15, fitZoom))
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    setZoom(nextZoom)
    setPan({
      x: viewW / 2 - cx * nextZoom,
      y: viewH / 2 - cy * nextZoom
    })
  }
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<string | null>(null)
  const [selectedDevId, setSelectedDevId] = useState<number | null>(null)
  const [selectedLinkId, setSelectedLinkId] = useState<number | null>(null)
  const [selectedLagId, setSelectedLagId] = useState<number | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null)
  const [selectedNodeIds, setSelectedNodeIds] = useState<number[]>([])
  const [clipboardNodes, setClipboardNodes] = useState<{
    sourceMapId: number
    items: {
      node_kind: string
      device_id?: number | null
      target_map_id?: number | null
      x: number
      y: number
      custom_label: string
      badge?: string
      device_type?: string
    }[]
  } | null>(null)
  const [marqueeBox, setMarqueeBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  const marqueeRef = useRef<{ startX: number; startY: number; curX: number; curY: number; additive: boolean; rectLeft: number; rectTop: number } | null>(null)
  const justDraggedMultiRef = useRef(false)
  const [linkingFromNodeId, setLinkingFromNodeId] = useState<number | null>(null)
  const [connectingLagFromNodeId, setConnectingLagFromNodeId] = useState<number | null>(null)
  const [attachLagTarget, setAttachLagTarget] = useState<{ srcNodeId: number; dstNodeId: number } | null>(null)
  const [availableLags, setAvailableLags] = useState<{
    id: number
    name: string
    color: string
    map_name: string
    master_name: string
    if_name: string
    score: number
    cables: { cable_id: number; src_if_name: string; dst_if_name: string; speed_mbps: number }[]
  }[]>([])
  const [lagSearch, setLagSearch] = useState('')
  const [aggregatingFromLinkId, setAggregatingFromLinkId] = useState<number | null>(null)
  const [aggregatingMode, setAggregatingMode] = useState<'lag' | 'ecmp'>('lag')
  const [mouseSvgPos, setMouseSvgPos] = useState<{ x: number; y: number } | null>(null)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; node: MapNode } | null>(null)
  const [linkCtx, setLinkCtx] = useState<{ x: number; y: number; link: Link } | null>(null)
  const [canvasCtx, setCanvasCtx] = useState<{ screenX: number; screenY: number; mapX: number; mapY: number } | null>(null)
  const [hoverItem, setHoverItem] = useState<{ type: 'link' | 'device' | 'lag'; id: number; title: string; x: number; y: number; childrenLinks?: { label: string; rx: number; tx: number }[]; probeLabels?: { name: string; value: string; status: string }[] } | null>(null)
  const [showProbesModal, setShowProbesModal] = useState(false)
  const [snmpWalkTarget, setSnmpWalkTarget] = useState<{ id: number; name: string; ip: string } | null>(null)
  const [bgpScanTarget, setBgpScanTarget] = useState<{ id: number; name: string; ip: string } | null>(null)
  const [onuScanTarget, setOnuScanTarget] = useState<{ id: number; name: string; ip: string } | null>(null)
  const [mapAlertsTarget, setMapAlertsTarget] = useState<{ id: number; name: string } | null>(null)
  const [showMapConfigMenu, setShowMapConfigMenu] = useState(false)
  const [showAlerts, setShowAlerts] = useState(false)
  const [showDevicesModal, setShowDevicesModal] = useState(false)
  const [showOutagesModal, setShowOutagesModal] = useState(false)
  const [importWizard, setImportWizard] = useState<{ fileName: string; token: string; analysis: DudeAnalysis } | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showDeviceTypes, setShowDeviceTypes] = useState(false)
  const [showTenants, setShowTenants] = useState(false)
  const [showTools, setShowTools] = useState(false)
  const [mergeDeviceTarget, setMergeDeviceTarget] = useState<MergeDeviceItem | null>(null)
  const [winboxTarget, setWinboxTarget] = useState<{ id: number; name: string; ip: string } | null>(null)
  const [browserTarget, setBrowserTarget] = useState<{ id: number; name: string; ip: string } | null>(null)
  const [rdpTarget, setRdpTarget] = useState<{ id: number; name: string; ip: string } | null>(null)
  const [capabilities, setCapabilities] = useState<{ winbox_web: boolean; browser_web: boolean; rdp_web: boolean }>({ winbox_web: false, browser_web: false, rdp_web: false })
  const [authChecked, setAuthChecked] = useState(false)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  useEffect(() => {
    if (!currentUser) return
    fetch('/api/capabilities')
      .then((r) => r.json())
      .then((d) => {
        if (d && typeof d.winbox_web === 'boolean') {
          setCapabilities({ winbox_web: Boolean(d.winbox_web), browser_web: Boolean(d.browser_web), rdp_web: Boolean(d.rdp_web) })
        }
      })
      .catch(() => {})
  }, [currentUser?.id])
  const [showUsersModal, setShowUsersModal] = useState(false)
  const [showAbout, setShowAbout] = useState(false)
  const [soundMuted, setSoundMuted] = useState(() => localStorage.getItem('noc_sound_muted') === '1')
  const [soundToast, setSoundToast] = useState<{ text: string; kind: 'down' | 'up' } | null>(null)
  const [hideIfCards, setHideIfCards] = useState(() => localStorage.getItem('noc_hide_if_cards') === '1')
  const [hideTrafficCards, setHideTrafficCards] = useState(() => localStorage.getItem('noc_hide_traffic_cards') === '1')
  const [showEyeMenu, setShowEyeMenu] = useState(false)
  const [showSystemMenu, setShowSystemMenu] = useState(false)
  const [geoMode, setGeoMode] = useState(false)
  const [hoverSubmap, setHoverSubmap] = useState<{ mapId: number; title: string; x: number; y: number } | null>(null)
  const hoverSubmapTimer = useRef<number | null>(null)

  const scheduleSubmapPreview = (info: { mapId: number; title: string; x: number; y: number } | null) => {
    if (hoverSubmapTimer.current != null) {
      window.clearTimeout(hoverSubmapTimer.current)
      hoverSubmapTimer.current = null
    }
    if (!info) {
      setHoverSubmap(null)
      return
    }
    hoverSubmapTimer.current = window.setTimeout(() => {
      setHoverSubmap(info)
    }, 350)
  }

  const createOrReuseLag = async (linkIds: number[], defaultName: string, mode: 'lag' | 'ecmp' = aggregatingMode) => {
    if (activeMapId == null || !topo) return
    const cableIds = linkIds
      .map((lid) => topo.links.find((lk) => lk.id === lid)?.cable_id)
      .filter((cid): cid is number => typeof cid === 'number' && cid > 0)

    let reuseLagId: number | null = null
    if (cableIds.length > 0) {
      try {
        const res = await fetch(`/api/lags/match?cable_ids=${cableIds.join(',')}`)
        const matches = await res.json().catch(() => [])
        if (Array.isArray(matches) && matches.length > 0) {
          const m = matches[0]
          const useExisting = window.confirm(
            `Este(s) cabo(s) já pertencem ao LAG "${m.name}" (Mapa: ${m.map_name || 'outro'}).\n\nOK = Reaproveitar este LAG existente (compartilhar coleta SNMP)\nCancelar = Criar um novo LAG independente`
          )
          if (useExisting) reuseLagId = m.id
        }
      } catch {
        // ignora erro de lookup e segue para criação normal
      }
    }

    if (reuseLagId != null) {
      const res = await fetch(`/api/maps/${activeMapId}/lags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reuse_lag_id: reuseLagId, link_ids: linkIds }),
      })
      const created = await res.json().catch(() => ({}))
      setAggregatingFromLinkId(null)
      setSelectedLinkId(null)
      if (created?.id) setSelectedLagId(created.id)
      reloadCurrentTopo()
      return
    }

    const lagName = window.prompt(mode === 'ecmp' ? 'Nome do Agrupamento ECMP:' : 'Nome do Link Agregado (LAG):', defaultName)
    if (!lagName || !lagName.trim()) {
      setAggregatingFromLinkId(null)
      return
    }
    const res = await fetch(`/api/maps/${activeMapId}/lags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: lagName.trim(), group_mode: mode, link_ids: linkIds }),
    })
    const created = await res.json().catch(() => ({}))
    setAggregatingFromLinkId(null)
    setSelectedLinkId(null)
    if (created?.id) setSelectedLagId(created.id)
    reloadCurrentTopo()
  }
  const [rightPanelW, setRightPanelW] = useState<number>(() => {
    const v = Number(localStorage.getItem('noc_right_panel_w') || '350')
    return Number.isFinite(v) && v >= 280 ? Math.min(720, v) : 350
  })
  const prevDevStatusRef = useRef<{ mapId: number | null; map: Map<number, string> }>({ mapId: null, map: new Map() })
  const prevLinkStatusRef = useRef<{ mapId: number | null; map: Map<number, string> }>({ mapId: null, map: new Map() })
  const [addErr, setAddErr] = useState<string | null>(null)
  const [deviceTypes, setDeviceTypes] = useState<DeviceTypeCfg[]>([])
  const [tenants, setTenants] = useState<TenantItem[]>([])
  const [activeLayerId, setActiveLayerId] = useState<number | null>(null)
  const [baseLayerVisible, setBaseLayerVisible] = useState(true)
  const [mapLocked, setMapLocked] = useState(() => localStorage.getItem('noc_map_locked') === '1')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('noc_sidebar_collapsed') === '1')
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const touchNavRef = useRef<{ mode: 'pan'; startX: number; startY: number; origX: number; origY: number } | { mode: 'pinch'; startDist: number; startZoom: number } | null>(null)
  const [settings, setSettings] = useState<GlobalSettings>({
    lag_display_mode: 'individual',
    link_appearance: 'standard',
    map_refresh_sec: '5',
    probe_fail_threshold: '3',
    alert_delay_s: '0',
    show_badges: 'false',
    show_uptime_pill: 'true',
    sound_alerts: 'true'
  })
  const [theme, setTheme] = useState<ThemeMode>(() => (localStorage.getItem('noc_theme') === 'light' ? 'light' : 'dark'))
  const [largeLevel, setLargeLevel] = useState<number>(() => {
    const v = Number(localStorage.getItem('noc_large_mode') || '0')
    return Number.isInteger(v) && v >= 0 && v <= 3 ? v : 0
  })
  const [sshSessions, setSshSessions] = useState<SshSessionItem[]>([])
  const [activeSshKey, setActiveSshKey] = useState<string>('')
  const openSshSession = (id: number, name: string, protocol: 'ssh' | 'telnet' = 'ssh') => {
    const existing = sshSessions.find((s) => s.deviceId === id && (s.protocol || 'ssh') === protocol)
    if (existing) {
      setActiveSshKey(existing.key)
      return
    }
    const key = `${protocol}-${id}-${Date.now()}`
    setSshSessions((prev) => [...prev, { key, deviceId: id, deviceName: name, protocol }])
    setActiveSshKey(key)
  }
  const [showUserProfile, setShowUserProfile] = useState(false)
  const [showTerminalSessions, setShowTerminalSessions] = useState(false)
  const [propsMinimized, setPropsMinimized] = useState(false)
  const [racksMode, setRacksMode] = useState(false)
  const [showCatalogModal, setShowCatalogModal] = useState(false)
  const [showZabbixImport, setShowZabbixImport] = useState(false)
  const [showIpamModal, setShowIpamModal] = useState(() => localStorage.getItem('noc_ipam_open') === '1')
  useEffect(() => {
    localStorage.setItem('noc_ipam_open', showIpamModal ? '1' : '0')
  }, [showIpamModal])
  useEffect(() => {
    if (showIpamModal || showAlerts || showDevicesModal || showOutagesModal || showDeviceTypes || showTools || showProbesModal || showSettings || showCatalogModal) {
      setGeoMode(false)
    }
  }, [showIpamModal, showAlerts, showDevicesModal, showOutagesModal, showDeviceTypes, showTools, showProbesModal, showSettings, showCatalogModal])
  const [propsDetached, setPropsDetached] = useState(false)
  const [propsFloatPos, setPropsFloatPos] = useState<{ x: number; y: number }>({ x: Math.max(40, window.innerWidth - 420), y: 80 })
  const longPressTimerRef = useRef<number | null>(null)
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const justLongPressedRef = useRef(false)
  const makeNodeTouchHandlers = (openProps: () => void) => ({
    onTouchStart: (e: React.TouchEvent) => {
      if (!isMobile || e.touches.length !== 1) return
      const tch = e.touches[0]
      longPressOriginRef.current = { x: tch.clientX, y: tch.clientY }
      if (longPressTimerRef.current != null) window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null
        justLongPressedRef.current = true
        openProps()
      }, 500)
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (!isMobile || longPressTimerRef.current == null || !longPressOriginRef.current || e.touches.length !== 1) return
      const tch = e.touches[0]
      if (Math.hypot(tch.clientX - longPressOriginRef.current.x, tch.clientY - longPressOriginRef.current.y) > 10) {
        window.clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
    },
    onTouchEnd: () => {
      if (longPressTimerRef.current != null) {
        window.clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
    }
  })
  const [chartTarget, setChartTarget] = useState<{ type: 'link' | 'lag' | 'device'; id: number; title: string; childrenLinks?: { id: number; label: string }[] } | null>(null)
  const [addCoords, setAddCoords] = useState<{ x: number; y: number }>({ x: 200, y: 200 })
  const [showAddModal, setShowAddModal] = useState(false)
  const [showSubmapModal, setShowSubmapModal] = useState(false)
  const [submapTargetId, setSubmapTargetId] = useState<number | ''>('')
  const [submapLabel, setSubmapLabel] = useState('')
  const [submapCreateMode, setSubmapCreateMode] = useState<'existing' | 'new'>('existing')
  const [submapNewName, setSubmapNewName] = useState('')
  const [submapNewTenantId, setSubmapNewTenantId] = useState<number | ''>('')
  const [deleteNodeConfirm, setDeleteNodeConfirm] = useState<MapNode | null>(null)
  const [deleteMapConfirm, setDeleteMapConfirm] = useState<{ id: number; name: string } | null>(null)
  const [deleteMapOrphans, setDeleteMapOrphans] = useState(false)
  const [showImageModal, setShowImageModal] = useState(false)
  const [imgModalSelected, setImgModalSelected] = useState<GalleryImage | null>(null)
  const [imgModalBorder, setImgModalBorder] = useState(false)
  const [imgModalLockAspect, setImgModalLockAspect] = useState(true)
  const [imgModalLabel, setImgModalLabel] = useState('')
  const [showCableChartModal, setShowCableChartModal] = useState(false)
  const [cableChartPick, setCableChartPick] = useState('')
  const [cableChartLabel, setCableChartLabel] = useState('')
  const [cableChartHours, setCableChartHours] = useState(6)
  const [showReplaceModal, setShowReplaceModal] = useState(false)
  const [replaceFromId, setReplaceFromId] = useState<number | ''>('')
  const [replaceToId, setReplaceToId] = useState<string>('')
  const [replaceFromSearch, setReplaceFromSearch] = useState('')
  const [replaceToSearch, setReplaceToSearch] = useState('')
  const [mapCoordTarget, setMapCoordTarget] = useState<{ id: number; name: string; latitude?: number | null; longitude?: number | null } | null>(null)
  const [allDevices, setAllDevices] = useState<Device[]>([])
  const [newDevName, setNewDevName] = useState('')
  const [newDevIP, setNewDevIP] = useState('')
  const [reuseDevId, setReuseDevId] = useState<number | ''>('')
  const draggingCanvas = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)
  const lastMiddleClickRef = useRef<{ time: number; x: number; y: number } | null>(null)
  const draggingNode = useRef<{ startX: number; startY: number; moved: boolean; items: { id: number; origX: number; origY: number }[] } | null>(null)
  const draggingGroup = useRef<{ groupId: number; mode: 'move' | 'resize'; startX: number; startY: number; origX: number; origY: number; origW: number; origH: number } | null>(null)
  const draggingImageResize = useRef<{ nodeId: number; startX: number; startY: number; origW: number; origH: number; lockAspect: boolean } | null>(null)
  const draggingLinkCurve = useRef<{ linkId: number; srcX: number; srcY: number; dstX: number; dstY: number; startClientX: number; startClientY: number; moved: boolean } | null>(null)
  const justCreatedLinkRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleCanvasMiddleOrAltPan = (e: React.MouseEvent): boolean => {
    if (e.button === 1) {
      e.preventDefault()
      const now = Date.now()
      const prev = lastMiddleClickRef.current
      if (prev && now - prev.time <= 400 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 10) {
        lastMiddleClickRef.current = null
        draggingCanvas.current = null
        if (topo && (topo.nodes.length > 0 || (topo.groups && topo.groups.length > 0))) {
          fitMapToViewport(topo.nodes, topo.groups)
        }
        return true
      }
      lastMiddleClickRef.current = { time: now, x: e.clientX, y: e.clientY }
      draggingCanvas.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
      return true
    }
    if (e.button === 0 && e.altKey) {
      e.preventDefault()
      draggingCanvas.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
      return true
    }
    return false
  }

  const loadMaps = (selectLast = false) => {
    fetch('/api/maps')
      .then((r) => r.json())
      .then((list: NocMap[]) => {
        setMaps(list)
        if (list.length > 0 && (activeMapId == null || selectLast)) {
          if (selectLast) {
            setActiveMapId(list[list.length - 1].id)
          } else {
            const saved = Number(localStorage.getItem('noc_last_map_id') || '0')
            const found = list.find((m) => m.id === saved)
            setActiveMapId(found ? found.id : list[0].id)
          }
        }
      })
      .catch(() => {})
  }

  const loadDeviceTypes = () => {
    fetch('/api/device-types')
      .then((r) => r.json())
      .then((list: DeviceTypeCfg[]) => {
        if (Array.isArray(list)) setDeviceTypes(list)
      })
      .catch(() => {})
  }

  const loadTenants = () => {
    fetch('/api/tenants')
      .then((r) => r.json())
      .then((list: TenantItem[]) => {
        if (Array.isArray(list)) setTenants(list)
      })
      .catch(() => {})
  }

  const loadAllInitialData = () => {
    loadMaps()
    loadDeviceTypes()
    loadTenants()
    fetch('/api/settings')
      .then((r) => r.json())
      .then((s) => {
        if (s && s.lag_display_mode) setSettings(s)
      })
      .catch(() => {})
  }

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => {
        if (d && d.authenticated && d.user) {
          setCurrentUser(d.user as AuthUser)
          loadAllInitialData()
        }
      })
      .catch(() => {})
      .finally(() => setAuthChecked(true))
  }, [])

  useEffect(() => {
    if (!currentUser || activeMapId == null) return
    localStorage.setItem('noc_last_map_id', String(activeMapId))
    let cancelled = false
    const fetchTopo = (centerView: boolean) => {
      fetch(`/api/maps/${activeMapId}/topology`)
        .then((r) => {
          if (!r.ok) throw new Error('forbidden')
          return r.json()
        })
        .then((data: Topology) => {
          if (cancelled || draggingNode.current || draggingGroup.current || draggingImageResize.current || draggingLinkCurve.current) return

          // Detecção de mudança de status para Alerta Sonoro
          const nextDevs = new Map<number, string>()
          const nextLinks = new Map<number, string>()
          let downAlert: string | null = null
          let upAlert: string | null = null
          const sameMapDev = prevDevStatusRef.current.mapId === activeMapId
          const sameMapLink = prevLinkStatusRef.current.mapId === activeMapId

          for (const nd of data.nodes || []) {
            if (nd.device) {
              nextDevs.set(nd.device.id, nd.device.status)
              if (sameMapDev) {
                const prev = prevDevStatusRef.current.map.get(nd.device.id)
                if (prev === 'up' && nd.device.status === 'down' && !downAlert) {
                  downAlert = `${nd.device.name} ficou OFFLINE`
                } else if (prev === 'down' && nd.device.status === 'up' && !upAlert) {
                  upAlert = `${nd.device.name} voltou ONLINE`
                }
              }
            }
          }
          for (const lk of data.links || []) {
            if (lk.oper_status) {
              nextLinks.set(lk.id, lk.oper_status)
              if (sameMapLink) {
                const prev = prevLinkStatusRef.current.map.get(lk.id)
                if (prev === 'up' && lk.oper_status === 'down' && !downAlert) {
                  downAlert = `Link ${lk.src_if_name || `#${lk.id}`} caiu`
                } else if (prev === 'down' && lk.oper_status === 'up' && !upAlert) {
                  upAlert = `Link ${lk.src_if_name || `#${lk.id}`} recuperou`
                }
              }
            }
          }
          prevDevStatusRef.current = { mapId: activeMapId, map: nextDevs }
          prevLinkStatusRef.current = { mapId: activeMapId, map: nextLinks }

          if (downAlert) {
            if (settings.sound_alerts !== 'false' && !soundMuted) playAlertSound('down')
            setSoundToast({ text: `⚠️ ${downAlert}`, kind: 'down' })
            window.setTimeout(() => setSoundToast(null), 6000)
          } else if (upAlert) {
            if (settings.sound_alerts !== 'false' && !soundMuted) playAlertSound('up')
            setSoundToast({ text: `✅ ${upAlert}`, kind: 'up' })
            window.setTimeout(() => setSoundToast(null), 5000)
          }

          setTopo(data)
          if (centerView && data.nodes && data.nodes.length > 0) {
            fitMapToViewport(data.nodes, data.groups)
          }
        })
        .catch(() => {})
    }
    fetchTopo(true)
    const refreshMs = Math.max(2, Number(settings.map_refresh_sec) || 5) * 1000
    const timer = window.setInterval(() => fetchTopo(false), refreshMs)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [currentUser, activeMapId, settings.map_refresh_sec, settings.sound_alerts, soundMuted])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLinkingFromNodeId(null)
        setConnectingLagFromNodeId(null)
        setAttachLagTarget(null)
        setAggregatingFromLinkId(null)
        setSelectedNodeIds([])
        setCtxMenu(null)
        setLinkCtx(null)
        setCanvasCtx(null)
        scheduleSubmapPreview(null)
        setHoverItem(null)
        return
      }
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (topo && activeMapId != null) {
          const copied = copySelectedNodes()
          if (copied > 0) e.preventDefault()
        }
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (clipboardNodes && clipboardNodes.items.length > 0 && activeMapId != null) {
          e.preventDefault()
          void pasteClipboardNodes()
        }
        return
      }

      if (e.key === 'Enter' && aggregatingFromLinkId != null && activeMapId != null && topo) {
        e.preventDefault()
        const l0 = topo.links.find((lk) => lk.id === aggregatingFromLinkId)
        const sNode = l0 ? topo.nodes.find((nd) => nd.id === l0.src_node_id) : undefined
        const dNode = l0 ? topo.nodes.find((nd) => nd.id === l0.dst_node_id) : undefined
        const sName = (sNode?.device?.name || sNode?.custom_label || sNode?.target_map_name || 'A').replace(/\s+/g, '')
        const dName = (dNode?.device?.name || dNode?.custom_label || dNode?.target_map_name || 'B').replace(/\s+/g, '')
        const lagIdx = (topo.lags?.length || 0) + 1
        const prefix = aggregatingMode === 'ecmp' ? 'ecmp' : 'lag'
        const defaultLagName = `${prefix}-${sName}-${dName}-${lagIdx}`
        void createOrReuseLag([aggregatingFromLinkId], defaultLagName, aggregatingMode)
        return
      }

      if (e.key === 'Delete') {
        if (selectedLinkId != null) {
          if (!window.confirm('Excluir este link selecionado?')) return
          fetch(`/api/links/${selectedLinkId}`, { method: 'DELETE' }).then(() => {
            setSelectedLinkId(null)
            reloadCurrentTopo()
          })
        } else if (selectedLagId != null) {
          if (!window.confirm('Desfazer este LAG selecionado?')) return
          fetch(`/api/lags/${selectedLagId}`, { method: 'DELETE' }).then(() => {
            setSelectedLagId(null)
            reloadCurrentTopo()
          })
        } else if (selectedNodeId != null) {
          if (!window.confirm('Remover este elemento do mapa?')) return
          fetch(`/api/nodes/${selectedNodeId}`, { method: 'DELETE' }).then(() => {
            setSelectedNodeId(null)
            reloadCurrentTopo()
          })
        } else if (selectedDevId != null && topo) {
          const devNode = topo.nodes.find((nd) => nd.device_id === selectedDevId && (!nd.layer_id ? baseLayerVisible : true))
          if (devNode && window.confirm(`Remover "${devNode.device?.name || 'dispositivo'}" deste mapa?`)) {
            fetch(`/api/nodes/${devNode.id}`, { method: 'DELETE' }).then(() => {
              setSelectedDevId(null)
              reloadCurrentTopo()
            })
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [aggregatingFromLinkId, activeMapId, topo, selectedLinkId, selectedLagId, selectedNodeId, selectedDevId, baseLayerVisible])

  const handleImportFile = (file: File) => {
    setImporting(true)
    setImportMsg('Iniciando envio...')
    const fd = new FormData()
    fd.append('file', file)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/import/dude/analyze')

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100)
        const mbLoaded = (ev.loaded / (1024 * 1024)).toFixed(0)
        const mbTotal = (ev.total / (1024 * 1024)).toFixed(0)
        setImportMsg(pct < 100 ? `Enviando ${pct}% (${mbLoaded}/${mbTotal} MB)...` : 'Pré-analisando dude.db...')
      }
    }

    xhr.onload = () => {
      setImporting(false)
      try {
        const data = JSON.parse(xhr.responseText)
        if (xhr.status >= 200 && xhr.status < 300 && data?.token && data?.analysis) {
          setImportMsg(null)
          setImportWizard({ fileName: file.name, token: data.token, analysis: data.analysis })
        } else {
          setImportMsg(`Erro: ${data.error || 'falha na pré-análise'}`)
        }
      } catch {
        setImportMsg(`Erro HTTP ${xhr.status}`)
      }
    }

    xhr.onerror = () => {
      setImporting(false)
      setImportMsg('Erro de conexão durante o envio')
    }

    xhr.send(fd)
  }

  const reloadCurrentTopo = () => {
    loadMaps()
    if (activeMapId == null) return
    fetch(`/api/maps/${activeMapId}/topology`)
      .then((r) => r.json())
      .then((data: Topology) => setTopo(data))
      .catch(() => {})
  }

  const openAddDeviceModal = (coords = { x: 200, y: 200 }) => {
    setAddCoords(coords)
    fetch('/api/devices')
      .then((r) => r.json())
      .then((list: Device[]) => setAllDevices(list))
      .catch(() => {})
    setShowAddModal(true)
  }

  const handleCreateMap = () => {
    const name = window.prompt('Nome do novo mapa:')
    if (!name || !name.trim()) return
    fetch('/api/maps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim() })
    })
      .then((r) => r.json())
      .then((m: NocMap) => {
        setMaps((prev) => [...prev, m])
        setActiveMapId(m.id)
      })
      .catch(() => {})
  }

  const nodeById = new Map<number, MapNode>()
  topo?.nodes.forEach((n) => nodeById.set(n.id, n))
  const selectedLink = topo?.links.find((l) => l.id === selectedLinkId) ?? null
  const selectedLag = topo?.lags?.find((lg) => lg.id === selectedLagId) ?? null
  const selectedSpecialNode = topo?.nodes.find((n) => n.id === selectedNodeId && n.node_kind !== 'device') ?? null
  const effectiveCurveOffset = new Map<number, number>()
  if (topo?.links) {
    const byPair = new Map<string, Link[]>()
    for (const l of topo.links) {
      const a = Math.min(l.src_node_id, l.dst_node_id)
      const b = Math.max(l.src_node_id, l.dst_node_id)
      const key = `${a}:${b}`
      const arr = byPair.get(key) || []
      arr.push(l)
      byPair.set(key, arr)
    }
    byPair.forEach((arr) => {
      if (arr.length <= 1) {
        if (arr[0]) effectiveCurveOffset.set(arr[0].id, arr[0].curve_offset)
        return
      }
      arr.forEach((l, idx) => {
        if (l.curve_offset !== 0) {
          effectiveCurveOffset.set(l.id, l.curve_offset)
        } else {
          const half = (arr.length - 1) / 2
          const sign = l.src_node_id <= l.dst_node_id ? 1 : -1
          effectiveCurveOffset.set(l.id, (idx - half) * 65 * sign)
        }
      })
    })
  }
  const t = THEMES[theme]
  useEffect(() => {
    if (!currentUser?.username) return
    const key = `noc_large_mode:${currentUser.username}`
    const saved = localStorage.getItem(key) ?? localStorage.getItem('noc_large_mode') ?? '0'
    const v = Number(saved)
    setLargeLevel(Number.isInteger(v) && v >= 0 && v <= 3 ? v : 0)
  }, [currentUser?.username])

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    localStorage.setItem('noc_theme', next)
  }

  const cycleLargeLevel = () => {
    setLargeLevel((prev) => {
      const next = (prev + 1) % 4
      const val = String(next)
      localStorage.setItem('noc_large_mode', val)
      if (currentUser?.username) {
        localStorage.setItem(`noc_large_mode:${currentUser.username}`, val)
      }
      return next
    })
  }

  const iconScale = [1, 1.35, 1.65, 2.0][largeLevel] ?? 1
  const fontScale = [1, 1.42, 1.78, 2.15][largeLevel] ?? 1

  const copySelectedNodes = (explicitNode?: MapNode): number => {
    if (!topo || activeMapId == null) return 0
    let targets: MapNode[] = []
    if (selectedNodeIds.length > 0 && (!explicitNode || selectedNodeIds.includes(explicitNode.id))) {
      const selSet = new Set(selectedNodeIds)
      targets = topo.nodes.filter((n) => selSet.has(n.id))
    } else if (explicitNode) {
      targets = [explicitNode]
    } else if (selectedNodeId != null) {
      targets = topo.nodes.filter((n) => n.id === selectedNodeId)
    } else if (selectedDevId != null) {
      targets = topo.nodes.filter((n) => n.device_id === selectedDevId)
    }
    if (targets.length === 0) return 0
    setClipboardNodes({
      sourceMapId: activeMapId,
      items: targets.map((n) => ({
        node_kind: n.node_kind,
        device_id: n.device_id ?? null,
        target_map_id: n.target_map_id ?? null,
        x: n.x,
        y: n.y,
        custom_label: n.custom_label || '',
        badge: n.badge || '',
        device_type: n.device_type || ''
      }))
    })
    setImportMsg(`📋 ${targets.length} referência(s) copiada(s). Abra outro mapa e cole (Ctrl+V).`)
    setTimeout(() => setImportMsg(null), 3500)
    return targets.length
  }

  const pasteClipboardNodes = async (targetX?: number, targetY?: number) => {
    if (!clipboardNodes || clipboardNodes.items.length === 0 || activeMapId == null || !topo) return
    if (activeMapId === clipboardNodes.sourceMapId) {
      window.alert('Não é permitido colar no mesmo mapa de origem. Abra outro mapa para colar as referências.')
      return
    }
    const existingDevIds = new Set(topo.nodes.filter((n) => n.device_id != null).map((n) => n.device_id!))
    const avgX = clipboardNodes.items.reduce((s, it) => s + it.x, 0) / clipboardNodes.items.length
    const avgY = clipboardNodes.items.reduce((s, it) => s + it.y, 0) / clipboardNodes.items.length
    const dx = targetX != null ? targetX - avgX : 0
    const dy = targetY != null ? targetY - avgY : 0

    const createdIds: number[] = []
    let skipped = 0
    for (const it of clipboardNodes.items) {
      if (it.node_kind === 'device' && it.device_id && existingDevIds.has(it.device_id)) {
        skipped++
        continue
      }
      if (it.node_kind === 'submap' && it.target_map_id === activeMapId) {
        skipped++
        continue
      }
      try {
        const res = await fetch(`/api/maps/${activeMapId}/nodes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            node_kind: it.node_kind,
            device_id: it.device_id || 0,
            target_map_id: it.target_map_id || null,
            layer_id: activeLayerId,
            x: Math.round(it.x + dx),
            y: Math.round(it.y + dy),
            custom_label: it.custom_label,
            badge: it.badge || '',
            device_type: it.device_type || ''
          })
        })
        if (res.ok) {
          const data = await res.json().catch(() => null)
          if (data?.id) createdIds.push(data.id)
        } else {
          skipped++
        }
      } catch {
        skipped++
      }
    }
    reloadCurrentTopo()
    if (createdIds.length > 0) {
      setSelectedNodeIds(createdIds)
    }
    const msg = skipped > 0
      ? `📋 ${createdIds.length} referência(s) colada(s) (${skipped} já existia(m) no mapa).`
      : `📋 ${createdIds.length} referência(s) colada(s) no mapa!`
    setImportMsg(msg)
    setTimeout(() => setImportMsg(null), 4000)
  }

  const openAttachLagModal = (srcNodeId: number, dstNodeId: number) => {
    setConnectingLagFromNodeId(null)
    setLagSearch('')
    setAttachLagTarget({ srcNodeId, dstNodeId })
    const sDev = topo?.nodes.find((nd) => nd.id === srcNodeId)?.device_id || 0
    const dDev = topo?.nodes.find((nd) => nd.id === dstNodeId)?.device_id || 0
    fetch(`/api/lags?dev1=${sDev}&dev2=${dDev}`)
      .then((r) => r.json())
      .then((list) => {
        if (Array.isArray(list)) {
          list.sort((a, b) => (b.score || 0) - (a.score || 0))
          setAvailableLags(list)
        } else {
          setAvailableLags([])
        }
      })
      .catch(() => setAvailableLags([]))
  }

  const activeMapObj = maps.find((m) => m.id === activeMapId)
  const canEditActiveMap = Boolean(
    currentUser &&
      (currentUser.is_superuser ||
        (activeMapObj?.tenant_id != null && currentUser.permissions?.[activeMapObj.tenant_id] === 'write'))
  )

  if (!authChecked) {
    return (
      <div style={{ height: '100vh', background: '#070914', color: '#94a3b8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter, system-ui, sans-serif', fontSize: 13 }}>
        Verificando sessão...
      </div>
    )
  }

  if (!currentUser) {
    return (
      <LoginModal
        onLoggedIn={(u) => {
          setCurrentUser(u)
          loadAllInitialData()
        }}
      />
    )
  }

  return (
    <div
      style={
        {
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          background: t.bg,
          color: t.text,
          '--noc-bg': t.bg,
          '--noc-header': t.headerBg,
          '--noc-panel': t.panelBg,
          '--noc-input': t.inputBg,
          '--noc-border': t.border,
          '--noc-text': t.text,
          '--noc-muted': t.muted
        } as React.CSSProperties
      }
    >
      <header
        style={{
          minHeight: isMobile ? 46 : 50,
          height: isMobile ? 'auto' : 50,
          borderBottom: `1px solid ${t.border}`,
          display: 'flex',
          flexWrap: isMobile ? 'wrap' : 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: isMobile ? '6px 10px' : '0 16px',
          background: t.headerBg,
          gap: isMobile ? 6 : 12
        }}
      >
        <div style={{ display: 'flex', flexWrap: isMobile ? 'wrap' : 'nowrap', alignItems: 'center', gap: isMobile ? 6 : 12, flex: isMobile ? '1 1 auto' : undefined, minWidth: 0 }}>
          {isMobile && (
            <button
              onClick={() => setMobileSidebarOpen((v) => !v)}
              title="Abrir menu lateral"
              style={{
                background: t.inputBg,
                color: t.text,
                border: `1px solid ${t.border}`,
                borderRadius: 6,
                padding: '4px 8px',
                fontSize: 14,
                cursor: 'pointer'
              }}
            >
              ☰
            </button>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <StillDudeLogo size={isMobile ? 24 : 28} />
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.05 }}>
              <strong style={{ color: theme === 'dark' ? '#F1F5F9' : '#0f172a', fontSize: isMobile ? 13 : 14, letterSpacing: 0.4 }}>
                Still<span style={{ color: '#22D3EE' }}>Dude</span>
              </strong>
              {!isMobile && (
                <span style={{ fontSize: 9, color: '#A855F7', letterSpacing: 1.1, fontWeight: 600 }}>NOC TOPOLOGY · {APP_VERSION}</span>
              )}
            </div>
          </div>
          <select
            value={activeMapId ?? ''}
            onChange={(e) => setActiveMapId(Number(e.target.value))}
            title="Trocar mapa ativo"
            style={{
              background: t.inputBg,
              color: t.text,
              border: `1px solid ${t.border}`,
              borderRadius: 6,
              padding: isMobile ? '4px 7px' : '5px 10px',
              fontSize: isMobile ? 12 : undefined,
              maxWidth: isMobile ? 155 : 260,
              flex: isMobile ? '1 1 110px' : undefined,
              minWidth: 0
            }}
          >
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {activeMapId != null && (
            <button
              onClick={() => openAddDeviceModal()}
              style={{ background: '#0f172a', color: '#86efac', border: '1px solid #334155', borderRadius: 6, padding: '4px 9px', fontSize: 12, cursor: 'pointer' }}
            >
              + Device
            </button>
          )}
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => {
                setShowEyeMenu((v) => !v)
                setShowSystemMenu(false)
              }}
              title="Visibilidade dos cards de links (interfaces, sinais e banda passante)"
              style={{
                background: hideIfCards || hideTrafficCards ? '#422006' : t.inputBg,
                color: hideIfCards || hideTrafficCards ? '#fde047' : t.text,
                border: `1px solid ${hideIfCards || hideTrafficCards ? '#ca8a04' : t.border}`,
                borderRadius: 6,
                padding: '4px 9px',
                fontSize: 12,
                cursor: 'pointer'
              }}
            >
              {hideIfCards && hideTrafficCards ? '👁️ Limpo' : '👁️ Cards'}
            </button>
            {showEyeMenu && (
              <div
                style={{
                  position: 'absolute',
                  top: '115%',
                  left: 0,
                  zIndex: 90,
                  minWidth: 235,
                  background: 'color-mix(in srgb, var(--noc-panel, #0b1220) 88%, transparent)',
                  backdropFilter: 'blur(6px)',
                  WebkitBackdropFilter: 'blur(6px)',
                  border: `1px solid ${t.border}`,
                  borderRadius: 8,
                  padding: 10,
                  boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  fontSize: 12
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={hideIfCards}
                    onChange={(e) => {
                      const v = e.target.checked
                      setHideIfCards(v)
                      localStorage.setItem('noc_hide_if_cards', v ? '1' : '0')
                    }}
                  />
                  Ocultar Interfaces & Sinais
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={hideTrafficCards}
                    onChange={(e) => {
                      const v = e.target.checked
                      setHideTrafficCards(v)
                      localStorage.setItem('noc_hide_traffic_cards', v ? '1' : '0')
                    }}
                  />
                  Ocultar Cards de Banda Passante
                </label>
                <div style={{ display: 'flex', gap: 6, paddingTop: 4, borderTop: `1px solid ${t.border}` }}>
                  <button
                    type="button"
                    onClick={() => {
                      setHideIfCards(true)
                      setHideTrafficCards(true)
                      localStorage.setItem('noc_hide_if_cards', '1')
                      localStorage.setItem('noc_hide_traffic_cards', '1')
                      setShowEyeMenu(false)
                    }}
                    style={{ flex: 1, background: '#1e293b', color: '#fde047', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11, cursor: 'pointer' }}
                  >
                    Ocultar Tudo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHideIfCards(false)
                      setHideTrafficCards(false)
                      localStorage.setItem('noc_hide_if_cards', '0')
                      localStorage.setItem('noc_hide_traffic_cards', '0')
                      setShowEyeMenu(false)
                    }}
                    style={{ flex: 1, background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11, cursor: 'pointer' }}
                  >
                    Mostrar Tudo
                  </button>
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => setShowIpamModal(true)}
            title="IPAM — Gestão de Redes, Prefixos IPv4/IPv6 e Colmeia"
            style={{
              background: showIpamModal ? '#164e63' : t.inputBg,
              color: '#67e8f9',
              border: `1px solid ${showIpamModal ? '#06b6d4' : t.border}`,
              borderRadius: 6,
              padding: '4px 9px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            🌐 IPAM
          </button>
          {!canEditActiveMap && (
            <span style={{ fontSize: 11, background: 'rgba(234, 179, 8, 0.16)', color: '#fde047', border: '1px solid #ca8a04', borderRadius: 5, padding: '3px 8px', fontWeight: 600 }}>
              👁️ Somente Leitura
            </span>
          )}
          <button
            onClick={() => {
              const next = !mapLocked
              setMapLocked(next)
              localStorage.setItem('noc_map_locked', next ? '1' : '0')
            }}
            title={mapLocked ? 'Mapa bloqueado (clique para destravar movimentação)' : 'Travar posição dos objetos no mapa'}
            style={{
              background: mapLocked ? '#7c2d12' : t.inputBg,
              color: mapLocked ? '#fed7aa' : t.text,
              border: `1px solid ${mapLocked ? '#ea580c' : t.border}`,
              borderRadius: 6,
              padding: '4px 9px',
              fontSize: 12,
              cursor: 'pointer'
            }}
          >
            {mapLocked ? '🔒 Travado' : '🔓 Livre'}
          </button>
          {linkingFromNodeId != null && (
            <span style={{ fontSize: 12, color: '#fbbf24', background: '#451a03', padding: '3px 8px', borderRadius: 5 }}>
              Clique no nó de destino para conectar cabo{' '}
              <button onClick={() => setLinkingFromNodeId(null)} style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', marginLeft: 4 }}>
                Cancelar
              </button>
            </span>
          )}
          {connectingLagFromNodeId != null && (
            <span style={{ fontSize: 12, color: '#e9d5ff', background: '#581c87', padding: '3px 8px', borderRadius: 5 }}>
              Clique no nó de destino para inserir um LAG existente{' '}
              <button onClick={() => setConnectingLagFromNodeId(null)} style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', marginLeft: 4 }}>
                Cancelar
              </button>
            </span>
          )}
          {aggregatingFromLinkId != null && (
            <span style={{ fontSize: 12, color: '#e9d5ff', background: '#581c87', padding: '3px 8px', borderRadius: 5 }}>
              Clique no 2º link ou tecle Enter para criar LAG de 1 interface{' '}
              <button onClick={() => setAggregatingFromLinkId(null)} style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', marginLeft: 4 }}>
                Cancelar
              </button>
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {importMsg && <span style={{ fontSize: 12, color: '#34d399', marginRight: 4 }}>{importMsg}</span>}
          <button
            onClick={() => {
              const next = !soundMuted
              setSoundMuted(next)
              localStorage.setItem('noc_sound_muted', next ? '1' : '0')
            }}
            title={soundMuted ? 'Som mutado (clique para ativar)' : 'Alerta sonoro ativo (clique para mutar)'}
            style={{
              background: soundMuted ? '#3f151d' : t.inputBg,
              color: soundMuted ? '#fca5a5' : '#34d399',
              border: `1px solid ${soundMuted ? '#7f1d1d' : t.border}`,
              borderRadius: 6,
              padding: '4px 8px',
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            {soundMuted ? '🔇' : '🔔'}
          </button>
          <button
            onClick={cycleLargeLevel}
            title={
              largeLevel === 0
                ? 'Ampliar fontes e ícones dos nós (nível 1/3)'
                : largeLevel < 3
                ? `Leitura ampliada nível ${largeLevel}/3 (clique para aumentar)`
                : 'Leitura ampliada nível 3/3 (clique para voltar ao padrão)'
            }
            style={{
              background: largeLevel > 0 ? 'rgba(56, 189, 248, 0.18)' : t.inputBg,
              color: largeLevel > 0 ? '#38bdf8' : t.text,
              border: `1px solid ${largeLevel > 0 ? '#38bdf8' : t.border}`,
              borderRadius: 6,
              padding: '4px 8px',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            {largeLevel === 0 ? 'A+' : `A+${largeLevel}`}
          </button>
          <button
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
            style={{
              background: t.inputBg,
              color: t.text,
              border: `1px solid ${t.border}`,
              borderRadius: 6,
              padding: '4px 8px',
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".db"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) handleImportFile(f)
              e.target.value = ''
            }}
          />
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => {
                setShowSystemMenu((v) => !v)
                setShowEyeMenu(false)
              }}
              style={{
                background: t.inputBg,
                color: t.text,
                border: `1px solid ${t.border}`,
                borderRadius: 6,
                padding: '5px 10px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              🛠️ Sistema ▾
            </button>
            {showSystemMenu && (
              <div
                style={{
                  position: 'absolute',
                  top: '115%',
                  right: 0,
                  zIndex: 95,
                  minWidth: 205,
                  background: 'color-mix(in srgb, var(--noc-panel, #0b1220) 88%, transparent)',
                  backdropFilter: 'blur(6px)',
                  WebkitBackdropFilter: 'blur(6px)',
                  border: `1px solid ${t.border}`,
                  borderRadius: 8,
                  padding: 6,
                  boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4
                }}
              >
                {currentUser.is_superuser && (
                  <>
                    <button
                      onClick={() => {
                        setShowSystemMenu(false)
                        setShowUsersModal(true)
                      }}
                      style={{
                        textAlign: 'left',
                        background: 'transparent',
                        color: '#e0e7ff',
                        border: 'none',
                        borderRadius: 6,
                        padding: '7px 10px',
                        fontSize: 12,
                        cursor: 'pointer'
                      }}
                    >
                      👥 Usuários & Permissões
                    </button>
                    <button
                      onClick={() => {
                        setShowSystemMenu(false)
                        fileInputRef.current?.click()
                      }}
                      disabled={importing}
                      style={{
                        textAlign: 'left',
                        background: 'transparent',
                        color: '#93c5fd',
                        border: 'none',
                        borderRadius: 6,
                        padding: '7px 10px',
                        fontSize: 12,
                        cursor: 'pointer'
                      }}
                    >
                      {importing ? '⏳ Importando...' : '📥 Importar dude.db'}
                    </button>
                    <button
                      onClick={() => {
                        setShowSystemMenu(false)
                        if (!window.confirm('Tem certeza? Isso apagará todos os mapas, dispositivos, links e métricas para uma nova importação.')) return
                        fetch('/api/admin/reset-db', { method: 'POST' })
                          .then((r) => {
                            if (!r.ok) throw new Error('Falha ao limpar banco')
                            setMaps([])
                            setActiveMapId(null)
                            setTopo(null)
                            setImportMsg('Banco limpo. Pronto para importar.')
                          })
                          .catch(() => setImportMsg('Erro ao limpar o banco'))
                      }}
                      disabled={importing}
                      style={{
                        textAlign: 'left',
                        background: 'transparent',
                        color: '#fca5a5',
                        border: 'none',
                        borderRadius: 6,
                        padding: '7px 10px',
                        fontSize: 12,
                        cursor: 'pointer'
                      }}
                    >
                      🗑️ Limpar Banco de Dados
                    </button>
                    <div style={{ borderTop: `1px solid ${t.border}`, margin: '2px 0' }} />
                  </>
                )}
                <button
                  onClick={() => {
                    setShowSystemMenu(false)
                    setShowZabbixImport(true)
                  }}
                  style={{
                    textAlign: 'left',
                    background: 'transparent',
                    color: '#38bdf8',
                    border: 'none',
                    borderRadius: 6,
                    padding: '7px 10px',
                    fontSize: 12,
                    cursor: 'pointer'
                  }}
                >
                  🔌 Importar do Zabbix (API)
                </button>
                <button
                  onClick={() => {
                    setShowSystemMenu(false)
                    setShowCatalogModal(true)
                  }}
                  style={{
                    textAlign: 'left',
                    background: 'transparent',
                    color: '#d8b4fe',
                    border: 'none',
                    borderRadius: 6,
                    padding: '7px 10px',
                    fontSize: 12,
                    cursor: 'pointer'
                  }}
                >
                  🏭 Catálogo DCIM (Modelos/Módulos)
                </button>
                {(currentUser.is_superuser || currentUser.can_access_vault) && (
                  <button
                    onClick={() => {
                      setShowSystemMenu(false)
                      setShowTerminalSessions(true)
                    }}
                    style={{
                      textAlign: 'left',
                      background: 'transparent',
                      color: '#86efac',
                      border: 'none',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 12,
                      cursor: 'pointer'
                    }}
                  >
                    📜 Sessões SSH / Telnet
                  </button>
                )}
                <button
                  onClick={() => {
                    setShowSystemMenu(false)
                    setShowAbout(true)
                  }}
                  style={{
                    textAlign: 'left',
                    background: 'transparent',
                    color: '#c4b5fd',
                    border: 'none',
                    borderRadius: 6,
                    padding: '7px 10px',
                    fontSize: 12,
                    cursor: 'pointer'
                  }}
                >
                  ℹ️ Sobre o StillDude
                </button>
              </div>
            )}
          </div>
          {!isMobile && (
            <button
              type="button"
              onClick={() => setShowUserProfile(true)}
              title="Meus dados, permissões e alterar senha"
              style={{
                background: 'transparent',
                color: t.text,
                border: `1px solid ${t.border}`,
                borderRadius: 6,
                padding: '4px 8px',
                fontSize: 11.5,
                cursor: 'pointer'
              }}
            >
              👤 {currentUser.username}
            </button>
          )}
          <button
            onClick={() => {
              fetch('/api/auth/logout', { method: 'POST' }).finally(() => {
                setCurrentUser(null)
                setMaps([])
                setActiveMapId(null)
                setTopo(null)
              })
            }}
            style={{
              background: t.inputBg,
              color: t.text,
              border: `1px solid ${t.border}`,
              borderRadius: 6,
              padding: '5px 9px',
              fontSize: 11.5,
              cursor: 'pointer'
            }}
          >
            Sair
          </button>
        </div>
      </header>

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
        <style>{`@keyframes nocFlow { to { stroke-dashoffset: -24; } }`}</style>
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => {
            const next = !sidebarCollapsed
            setSidebarCollapsed(next)
            localStorage.setItem('noc_sidebar_collapsed', next ? '1' : '0')
          }}
          isMobile={isMobile}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          maps={maps}
          tenants={tenants}
          activeMapId={activeMapId}
          onSelectMap={(id) => {
            setActiveLayerId(null)
            setActiveMapId(id)
          }}
          onCreateMap={handleCreateMap}
          onRenameMap={(m) => {
            const newName = window.prompt('Novo nome do mapa:', m.name)
            if (!newName || !newName.trim() || newName.trim() === m.name) return
            fetch(`/api/maps/${m.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: newName.trim() })
            }).then(() => {
              loadMaps()
              reloadCurrentTopo()
            })
          }}
          onDeleteMap={(m) => {
            setDeleteMapOrphans(false)
            setDeleteMapConfirm({ id: m.id, name: m.name })
          }}
          onOpenTenants={() => setShowTenants(true)}
          onAssignMapTenant={(mapId, tenantId) => {
            fetch(`/api/maps/${mapId}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(tenantId == null ? { clear_tenant: true } : { tenant_id: tenantId })
            }).then(() => loadMaps())
          }}
          onEditMapCoords={(m) => {
            setMapCoordTarget({ id: m.id, name: m.name, latitude: m.latitude, longitude: m.longitude })
          }}
          onEditMapAlerts={(m) => setMapAlertsTarget({ id: m.id, name: m.name })}
          onOpenAlerts={() => setShowAlerts(true)}
          onOpenDevices={() => setShowDevicesModal(true)}
          onOpenOutages={() => setShowOutagesModal(true)}
          onOpenDeviceTypes={() => setShowDeviceTypes(true)}
          onOpenTools={() => setShowTools(true)}
          onOpenProbes={() => setShowProbesModal(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenCatalog={() => setShowCatalogModal(true)}
          onHoverMap={scheduleSubmapPreview}
          stats={
            topo
              ? {
                  nodes: topo.nodes.length,
                  links: topo.links.length,
                  lags: topo.lags?.length || 0,
                  down: topo.nodes.filter((n) => n.device?.status === 'down').length
                }
              : undefined
          }
        />
        <main
          ref={canvasMainRef}
          style={{
            flex: 1,
            position: 'relative',
            overflow: 'hidden',
            touchAction: geoMode ? 'auto' : 'none',
            cursor: draggingCanvas.current ? 'grabbing' : 'grab',
            backgroundImage: `radial-gradient(${t.gridDot} 1px, transparent 1px)`,
            backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`
          }}
          onTouchStart={(e) => {
            if (geoMode) return
            if (e.touches.length === 1) {
              const t0 = e.touches[0]
              touchNavRef.current = { mode: 'pan', startX: t0.clientX, startY: t0.clientY, origX: pan.x, origY: pan.y }
            } else if (e.touches.length === 2) {
              const t0 = e.touches[0]
              const t1 = e.touches[1]
              const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1
              touchNavRef.current = { mode: 'pinch', startDist: dist, startZoom: zoom }
            }
          }}
          onTouchMove={(e) => {
            if (geoMode || !touchNavRef.current) return
            if (touchNavRef.current.mode === 'pan' && e.touches.length === 1) {
              const t0 = e.touches[0]
              const dx = t0.clientX - touchNavRef.current.startX
              const dy = t0.clientY - touchNavRef.current.startY
              setPan({ x: touchNavRef.current.origX + dx, y: touchNavRef.current.origY + dy })
            } else if (touchNavRef.current.mode === 'pinch' && e.touches.length === 2) {
              const t0 = e.touches[0]
              const t1 = e.touches[1]
              const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1
              const factor = dist / touchNavRef.current.startDist
              setZoom(Math.min(3, Math.max(0.2, touchNavRef.current.startZoom * factor)))
            }
          }}
          onTouchEnd={(e) => {
            if (e.touches.length === 0) touchNavRef.current = null
          }}
          onWheel={(e) => {
            e.preventDefault()
            const factor = e.deltaY < 0 ? 1.1 : 0.9
            setZoom((z) => Math.min(3, Math.max(0.2, z * factor)))
          }}
          onMouseDown={(e) => {
            setCtxMenu(null)
            setLinkCtx(null)
            setCanvasCtx(null)
            scheduleSubmapPreview(null)
            setHoverItem(null)
            if (e.target === e.currentTarget && (linkingFromNodeId != null || connectingLagFromNodeId != null || aggregatingFromLinkId != null)) {
              setLinkingFromNodeId(null)
              setConnectingLagFromNodeId(null)
              setAggregatingFromLinkId(null)
              return
            }
            // Pan com botão do meio (scroll click) ou Alt + botão esquerdo; duplo clique no meio centraliza o mapa
            if (handleCanvasMiddleOrAltPan(e)) return
            // Seleção em caixa (marquee) com botão esquerdo no fundo vazio
            if (e.button === 0) {
              const rect = e.currentTarget.getBoundingClientRect()
              const sx = e.clientX - rect.left
              const sy = e.clientY - rect.top
              marqueeRef.current = {
                startX: sx,
                startY: sy,
                curX: sx,
                curY: sy,
                additive: e.ctrlKey || e.metaKey || e.shiftKey,
                rectLeft: rect.left,
                rectTop: rect.top
              }
              setMarqueeBox(null)
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            setCtxMenu(null)
            setLinkCtx(null)
            if (activeMapId == null) return
            const rect = e.currentTarget.getBoundingClientRect()
            const mapX = Math.round((e.clientX - rect.left - pan.x) / (zoom * SPREAD))
            const mapY = Math.round((e.clientY - rect.top - pan.y) / (zoom * SPREAD))
            setCanvasCtx({ screenX: e.clientX, screenY: e.clientY, mapX, mapY })
          }}
        onMouseMove={(e) => {
          if (draggingLinkCurve.current && topo) {
            const dc = draggingLinkCurve.current
            if (Math.hypot(e.clientX - dc.startClientX, e.clientY - dc.startClientY) > 4) {
              dc.moved = true
            }
            const rect = e.currentTarget.getBoundingClientRect()
            const mxMouse = (e.clientX - rect.left - pan.x) / zoom
            const myMouse = (e.clientY - rect.top - pan.y) / zoom
            const midX = (dc.srcX + dc.dstX) / 2
            const midY = (dc.srcY + dc.dstY) / 2
            const dx = dc.dstX - dc.srcX
            const dy = dc.dstY - dc.srcY
            const len = Math.hypot(dx, dy) || 1
            let newOffset = Math.round((2 * ((mxMouse - midX) * (-dy / len) + (myMouse - midY) * (dx / len))) / 5) * 5
            if (newOffset === 0) newOffset = 1
            setTopo({
              ...topo,
              links: topo.links.map((l) => (l.id === dc.linkId ? { ...l, curve_offset: newOffset } : l))
            })
            return
          }
          if (linkingFromNodeId != null || connectingLagFromNodeId != null || aggregatingFromLinkId != null) {
            const rect = e.currentTarget.getBoundingClientRect()
            setMouseSvgPos({
              x: (e.clientX - rect.left - pan.x) / zoom,
              y: (e.clientY - rect.top - pan.y) / zoom
            })
          }
          if (draggingImageResize.current && topo) {
            const r = draggingImageResize.current
            const dx = (e.clientX - r.startX) / (zoom * SPREAD)
            const dy = (e.clientY - r.startY) / (zoom * SPREAD)
            const keepRatio = r.lockAspect && !e.shiftKey
            const nextW = Math.max(24, Math.round(r.origW + dx * 2))
            const nextH = keepRatio
              ? Math.max(24, Math.round(nextW * (r.origH / Math.max(1, r.origW))))
              : Math.max(24, Math.round(r.origH + dy * 2))
            setTopo({
              ...topo,
              nodes: topo.nodes.map((nd) => (nd.id === r.nodeId ? { ...nd, width: nextW, height: nextH } : nd))
            })
            return
          }
          if (draggingGroup.current && topo) {
            const dx = (e.clientX - draggingGroup.current.startX) / zoom
            const dy = (e.clientY - draggingGroup.current.startY) / zoom
            const gid = draggingGroup.current.groupId
            const mode = draggingGroup.current.mode
            setTopo({
              ...topo,
              groups: topo.groups.map((g) => {
                if (g.id !== gid) return g
                if (mode === 'move') {
                  return { ...g, x: Math.round(draggingGroup.current!.origX + dx), y: Math.round(draggingGroup.current!.origY + dy) }
                }
                return { ...g, width: Math.max(120, Math.round(draggingGroup.current!.origW + dx)), height: Math.max(80, Math.round(draggingGroup.current!.origH + dy)) }
              })
            })
            return
          }
          if (draggingNode.current && topo) {
            if (Math.hypot(e.clientX - draggingNode.current.startX, e.clientY - draggingNode.current.startY) > 3) {
              draggingNode.current.moved = true
            }
            const dx = (e.clientX - draggingNode.current.startX) / (zoom * SPREAD)
            const dy = (e.clientY - draggingNode.current.startY) / (zoom * SPREAD)
            const itemMap = new Map(draggingNode.current.items.map((it) => [it.id, it]))
            setTopo({
              ...topo,
              nodes: topo.nodes.map((n) => {
                const it = itemMap.get(n.id)
                if (!it) return n
                return { ...n, x: Math.round(it.origX + dx), y: Math.round(it.origY + dy) }
              })
            })
            return
          }
          if (marqueeRef.current) {
            const m = marqueeRef.current
            const cx = e.clientX - m.rectLeft
            const cy = e.clientY - m.rectTop
            m.curX = cx
            m.curY = cy
            if (Math.hypot(cx - m.startX, cy - m.startY) > 4) {
              setMarqueeBox({
                x1: Math.min(m.startX, cx),
                y1: Math.min(m.startY, cy),
                x2: Math.max(m.startX, cx),
                y2: Math.max(m.startY, cy)
              })
            }
            return
          }
          if (draggingCanvas.current) {
            if (Math.hypot(e.clientX - draggingCanvas.current.startX, e.clientY - draggingCanvas.current.startY) > 6) {
              lastMiddleClickRef.current = null
            }
            setPan({
              x: draggingCanvas.current.origX + (e.clientX - draggingCanvas.current.startX),
              y: draggingCanvas.current.origY + (e.clientY - draggingCanvas.current.startY)
            })
          }
        }}
        onMouseUp={() => {
          let waitPatch = false
          if (draggingLinkCurve.current && topo) {
            const dc = draggingLinkCurve.current
            if (dc.moved) {
              const lk = topo.links.find((l) => l.id === dc.linkId)
              if (lk) {
                waitPatch = true
                fetch(`/api/links/${lk.id}`, {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ src_if_name: lk.src_if_name, dst_if_name: lk.dst_if_name || '', speed_mbps: lk.speed_mbps, curve_offset: lk.curve_offset })
                }).finally(() => {
                  draggingLinkCurve.current = null
                })
              }
            }
          }
          if (draggingImageResize.current && topo) {
            const resizedNode = topo.nodes.find((nd) => nd.id === draggingImageResize.current?.nodeId)
            if (resizedNode) {
              fetch(`/api/nodes/${resizedNode.id}/size`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ width: resizedNode.width || 160, height: resizedNode.height || 120 })
              }).catch(() => {})
            }
          }
          if (draggingGroup.current && topo) {
            const movedG = topo.groups.find((g) => g.id === draggingGroup.current?.groupId)
            if (movedG) {
              fetch(`/api/groups/${movedG.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(movedG)
              }).catch(() => {})
            }
          }
          if (draggingNode.current && topo) {
            const draggedIds = new Set(draggingNode.current.items.map((it) => it.id))
            if (draggingNode.current.moved) {
              justDraggedMultiRef.current = true
              setTimeout(() => { justDraggedMultiRef.current = false }, 50)
            }
            if (draggingNode.current.moved) {
              const movedNodes = topo.nodes.filter((n) => draggedIds.has(n.id))
              Promise.all(
                movedNodes.map((moved) =>
                  fetch(`/api/nodes/${moved.id}/position`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ x: moved.x, y: moved.y })
                  }).catch(() => {})
                )
              )
            }
          }
          if (marqueeRef.current) {
            const m = marqueeRef.current
            const dist = Math.hypot(m.curX - m.startX, m.curY - m.startY)
            if (dist > 5 && topo) {
              const minX = (Math.min(m.startX, m.curX) - pan.x) / (zoom * SPREAD)
              const maxX = (Math.max(m.startX, m.curX) - pan.x) / (zoom * SPREAD)
              const minY = (Math.min(m.startY, m.curY) - pan.y) / (zoom * SPREAD)
              const maxY = (Math.max(m.startY, m.curY) - pan.y) / (zoom * SPREAD)
              const insideIds = topo.nodes
                .filter((n) => {
                  if (!n.layer_id && !baseLayerVisible) return false
                  if (n.layer_id && topo.layers?.find((ly) => ly.id === n.layer_id)?.visible === false) return false
                  return n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY
                })
                .map((n) => n.id)
              if (m.additive) {
                setSelectedNodeIds((prev) => Array.from(new Set([...prev, ...insideIds])))
              } else {
                setSelectedNodeIds(insideIds)
              }
            } else if (!m.additive) {
              setSelectedNodeIds([])
            }
            marqueeRef.current = null
            setMarqueeBox(null)
          }
          draggingGroup.current = null
          draggingImageResize.current = null
          draggingNode.current = null
          draggingCanvas.current = null
          if (!waitPatch) {
            setTimeout(() => { draggingLinkCurve.current = null }, 0)
          }
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: 10,
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
            background: t.panelBg,
            border: `1px solid ${t.border}`,
            borderRadius: 8,
            padding: '4px 8px',
            fontSize: 11,
            opacity: 0.92
          }}
        >
          <span style={{ color: t.muted, fontWeight: 600 }}>Camadas:</span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 7px',
              borderRadius: 5,
              background: !racksMode && !geoMode && activeLayerId == null ? 'rgba(56,189,248,0.16)' : 'transparent',
              border: `1px solid ${!racksMode && !geoMode && activeLayerId == null ? '#38bdf8' : t.border}`,
              cursor: 'pointer'
            }}
            onClick={() => {
              setGeoMode(false)
              setRacksMode(false)
              setActiveLayerId(null)
            }}
          >
            <button
              onClick={(e) => {
                e.stopPropagation()
                setBaseLayerVisible((v) => !v)
              }}
              title="Mostrar/ocultar camada Base"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 11 }}
            >
              {baseLayerVisible ? '👁' : '🚫'}
            </button>
            <span style={{ color: !racksMode && !geoMode && activeLayerId == null ? '#38bdf8' : t.text }}>Base</span>
          </span>
          {(topo?.layers || []).map((ly) => (
            <span
              key={ly.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '2px 7px',
                borderRadius: 5,
                background: !racksMode && !geoMode && activeLayerId === ly.id ? 'rgba(168,85,247,0.18)' : 'transparent',
                border: `1px solid ${!racksMode && !geoMode && activeLayerId === ly.id ? '#a855f7' : t.border}`,
                cursor: 'pointer'
              }}
              onClick={() => {
                setGeoMode(false)
                setRacksMode(false)
                setActiveLayerId(ly.id)
              }}
            >
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  fetch(`/api/layers/${ly.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ visible: !ly.visible })
                  }).then(reloadCurrentTopo)
                }}
                title="Mostrar/ocultar camada"
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 11 }}
              >
                {ly.visible ? '👁' : '🚫'}
              </button>
              <span style={{ color: activeLayerId === ly.id ? '#c084fc' : t.text }}>{ly.name}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  if (!window.confirm(`Remover camada "${ly.name}"?`)) return
                  if (activeLayerId === ly.id) setActiveLayerId(null)
                  fetch(`/api/layers/${ly.id}`, { method: 'DELETE' }).then(reloadCurrentTopo)
                }}
                style={{ background: 'none', border: 'none', color: '#f87171', padding: 0, cursor: 'pointer', fontSize: 10 }}
              >
                ✕
              </button>
            </span>
          ))}
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 7px',
              borderRadius: 5,
              background: geoMode ? 'rgba(16,185,129,0.22)' : 'transparent',
              border: `1px solid ${geoMode ? '#10b981' : t.border}`,
              cursor: 'pointer',
              color: geoMode ? '#6ee7b7' : t.text,
              fontWeight: geoMode ? 700 : 500
            }}
            onClick={() => {
              setRacksMode(false)
              setGeoMode(true)
            }}
            title="Camada Geográfica (Google Híbrido)"
          >
            🛰️ Geo
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 7px',
              borderRadius: 5,
              background: racksMode ? 'rgba(59,130,246,0.22)' : 'transparent',
              border: `1px solid ${racksMode ? '#3b82f6' : t.border}`,
              cursor: 'pointer',
              color: racksMode ? '#93c5fd' : t.text,
              fontWeight: racksMode ? 700 : 500
            }}
            onClick={() => {
              setGeoMode(false)
              setRacksMode(true)
            }}
            title="Camada padrão de Racks (19&quot; / 10&quot;, Frente e Verso)"
          >
            🗄️ Racks
          </span>
          {activeMapId != null && (
            <button
              onClick={() => {
                const name = window.prompt('Nome da nova camada (ex: Lógica, Dependências):')
                if (!name || !name.trim()) return
                fetch(`/api/maps/${activeMapId}/layers`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ name: name.trim() })
                })
                  .then((r) => r.json())
                  .then((created) => {
                    if (created?.id) setActiveLayerId(created.id)
                    reloadCurrentTopo()
                  })
              }}
              style={{ background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}
            >
              + Camada
            </button>
          )}
          {activeMapId != null && (() => {
            const curMap = maps.find((m) => m.id === activeMapId)
            if (!curMap) return null
            const curTenant = tenants.find((tn) => tn.id === curMap.tenant_id)
            return (
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', marginLeft: 4, paddingLeft: 8, borderLeft: `1px solid ${t.border}` }}>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowMapConfigMenu((v) => !v)
                  }}
                  title="Configurações deste mapa (Renomear, Tenant, Alertas, Coordenadas, Excluir)"
                  style={{
                    background: showMapConfigMenu ? 'rgba(56,189,248,0.16)' : 'transparent',
                    color: '#38bdf8',
                    border: `1px solid ${showMapConfigMenu ? '#38bdf8' : t.border}`,
                    borderRadius: 5,
                    padding: '2px 8px',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4
                  }}
                >
                  {curTenant && <span style={{ width: 7, height: 7, borderRadius: '50%', background: curTenant.color || '#38bdf8' }} />}
                  ⚙ Config do Mapa ▾
                </button>
                {showMapConfigMenu && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      marginTop: 6,
                      width: 240,
                      background: t.panelBg,
                      border: `1px solid ${t.border}`,
                      borderRadius: 8,
                      padding: 10,
                      zIndex: 120,
                      boxShadow: '0 12px 28px rgba(0,0,0,0.45)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                      fontSize: 11.5
                    }}
                  >
                    <div style={{ fontWeight: 700, color: '#38bdf8', fontSize: 11.5, borderBottom: `1px solid ${t.border}`, paddingBottom: 5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      🗺 {curMap.name}
                    </div>
                    <button
                      onClick={() => {
                        setShowMapConfigMenu(false)
                        const newName = window.prompt('Novo nome do mapa:', curMap.name)
                        if (!newName || !newName.trim() || newName.trim() === curMap.name) return
                        fetch(`/api/maps/${curMap.id}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ name: newName.trim() })
                        }).then(() => {
                          loadMaps()
                          reloadCurrentTopo()
                        })
                      }}
                      style={{ textAlign: 'left', background: 'var(--noc-input, #0f172a)', color: t.text, border: `1px solid ${t.border}`, borderRadius: 5, padding: '5px 8px', cursor: 'pointer' }}
                    >
                      ✎ Renomear Mapa
                    </button>
                    {tenants.length > 0 && (
                      <div>
                        <div style={{ fontSize: 10, color: t.muted, marginBottom: 3 }}>🏢 Tenant (Cor / Grupo):</div>
                        <select
                          value={curMap.tenant_id ?? ''}
                          onChange={(e) => {
                            const tid = e.target.value ? Number(e.target.value) : null
                            fetch(`/api/maps/${curMap.id}`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify(tid == null ? { clear_tenant: true } : { tenant_id: tid })
                            }).then(() => loadMaps())
                          }}
                          style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: t.text, border: `1px solid ${t.border}`, borderRadius: 5, padding: '4px 6px', fontSize: 11 }}
                        >
                          <option value="">Geral (Sem Tenant)</option>
                          {tenants.map((ten) => (
                            <option key={ten.id} value={ten.id}>{ten.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <button
                      onClick={() => {
                        setShowMapConfigMenu(false)
                        setMapCoordTarget({ id: curMap.id, name: curMap.name, latitude: curMap.latitude, longitude: curMap.longitude })
                      }}
                      style={{ textAlign: 'left', background: 'var(--noc-input, #0f172a)', color: curMap.latitude != null ? '#38bdf8' : t.text, border: `1px solid ${t.border}`, borderRadius: 5, padding: '5px 8px', cursor: 'pointer' }}
                    >
                      📍 {curMap.latitude != null && curMap.longitude != null ? `${curMap.latitude.toFixed(4)}, ${curMap.longitude.toFixed(4)}` : 'Definir Coordenadas'}
                    </button>
                    <button
                      onClick={() => {
                        setShowMapConfigMenu(false)
                        setMapAlertsTarget({ id: curMap.id, name: curMap.name })
                      }}
                      style={{
                        textAlign: 'left',
                        background: 'var(--noc-input, #0f172a)',
                        color: curMap.alert_mode === 'disabled' ? '#fca5a5' : curMap.alert_mode === 'custom' ? '#d8b4fe' : t.text,
                        border: `1px solid ${t.border}`,
                        borderRadius: 5,
                        padding: '5px 8px',
                        cursor: 'pointer'
                      }}
                    >
                      🔔 Alertas & Alarmes: {curMap.alert_mode === 'disabled' ? 'Desativado' : curMap.alert_mode === 'custom' ? 'Personalizado' : 'Herdar Global'}
                    </button>
                    <button
                      onClick={() => {
                        setShowMapConfigMenu(false)
                        setDeleteMapOrphans(false)
                        setDeleteMapConfirm({ id: curMap.id, name: curMap.name })
                      }}
                      style={{ textAlign: 'left', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 5, padding: '5px 8px', cursor: 'pointer', fontWeight: 600 }}
                    >
                      🗑 Excluir Mapa
                    </button>
                  </div>
                )}
              </div>
            )
          })()}
        </div>
        {racksMode ? (
          <RacksView
            activeMapId={activeMapId}
            canWrite={canEditActiveMap}
            onSelectDevice={(devId) => {
              setSelectedLinkId(null)
              setSelectedNodeId(null)
              setSelectedLagId(null)
              setSelectedDevId(devId)
            }}
            onOpenCatalog={() => setShowCatalogModal(true)}
          />
        ) : geoMode && topo ? (
          <GeoMapView
            mapId={topo.map.id}
            mapLat={topo.map.latitude}
            mapLng={topo.map.longitude}
            nodes={topo.nodes.map((n) => ({
              id: n.id,
              node_kind: n.node_kind,
              target_map_id: n.target_map_id,
              target_map_name: n.target_map_name,
              target_map_lat: n.target_map_lat,
              target_map_lng: n.target_map_lng,
              target_map_down_count: n.target_map_down_count,
              latitude: n.latitude,
              longitude: n.longitude,
              device_type: n.device_type,
              custom_label: n.custom_label,
              layer_id: n.layer_id,
              device: n.device
                ? {
                    id: n.device.id,
                    name: n.device.name,
                    primary_ip: n.device.primary_ip,
                    device_type: n.device.device_type,
                    status: n.device.status,
                    latency_ms: n.device.latency_ms || 0,
                    latitude: n.device.latitude,
                    longitude: n.device.longitude,
                  }
                : undefined,
            }))}
            links={topo.links}
            lags={topo.lags || []}
            deviceTypes={deviceTypes}
            linkAppearance={settings.link_appearance}
            lagDisplayMode={settings.lag_display_mode}
            onSelectDevice={(devId) => {
              setSelectedLinkId(null)
              setSelectedNodeId(null)
              setSelectedLagId(null)
              setSelectedDevId(devId)
            }}
            onSelectNode={(nodeId) => {
              setSelectedDevId(null)
              setSelectedLinkId(null)
              setSelectedLagId(null)
              setSelectedNodeId(nodeId)
            }}
            onSelectLink={(linkId) => {
              setSelectedDevId(null)
              setSelectedNodeId(null)
              setSelectedLagId(null)
              setSelectedLinkId(linkId)
            }}
            onSelectLag={(lagId) => {
              setSelectedDevId(null)
              setSelectedNodeId(null)
              setSelectedLinkId(null)
              setSelectedLagId(lagId)
            }}
            onOpenSubmap={(targetMapId) => setActiveMapId(targetMapId)}
          />
        ) : (
        <svg width="100%" height="100%" style={{ userSelect: 'none' }}>
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {topo?.nodes.filter((n) => n.node_kind === 'image').map((n) => {
              if (!n.layer_id && !baseLayerVisible) return null
              if (n.layer_id && topo.layers?.find((ly) => ly.id === n.layer_id)?.visible === false) return null
              const isMultiSel = selectedNodeIds.includes(n.id)
              const toggleMulti = () => {
                setSelectedNodeIds((prev) => (prev.includes(n.id) ? prev.filter((id) => id !== n.id) : [...prev, n.id]))
              }
              const handleDown = (e: React.MouseEvent) => {
                e.stopPropagation()
                setCtxMenu(null)
                if (connectingLagFromNodeId != null && connectingLagFromNodeId !== n.id && activeMapId != null) {
                  justCreatedLinkRef.current = true
                  openAttachLagModal(connectingLagFromNodeId, n.id)
                  return
                }
                if (linkingFromNodeId != null && linkingFromNodeId !== n.id && activeMapId != null) {
                  justCreatedLinkRef.current = true
                  fetch(`/api/maps/${activeMapId}/links`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ src_node_id: linkingFromNodeId, dst_node_id: n.id, layer_id: activeLayerId, speed_mbps: 1000 })
                  })
                    .then((r) => r.json())
                    .then((created) => {
                      setLinkingFromNodeId(null)
                      setSelectedDevId(null)
                      setSelectedNodeId(null)
                      setSelectedLagId(null)
                      if (created?.id) setSelectedLinkId(created.id)
                      reloadCurrentTopo()
                    })
                  return
                }
                if (handleCanvasMiddleOrAltPan(e)) return
                if (e.button === 0 && !mapLocked && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                  if (selectedNodeIds.includes(n.id) && selectedNodeIds.length > 1) {
                    const selSet = new Set(selectedNodeIds)
                    draggingNode.current = {
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      items: topo.nodes.filter((nd) => selSet.has(nd.id)).map((nd) => ({ id: nd.id, origX: nd.x, origY: nd.y }))
                    }
                  } else {
                    draggingNode.current = {
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      items: [{ id: n.id, origX: n.x, origY: n.y }]
                    }
                  }
                }
              }
              const w = Math.max(24, n.width || 160)
              const h = Math.max(24, n.height || 120)
              const isSel = selectedNodeId === n.id || isMultiSel
              const showBorder = n.show_border !== false
              const pad = showBorder ? 6 : 0
              const label = (n.custom_label || '').trim()
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                  style={{ cursor: linkingFromNodeId ? 'crosshair' : mapLocked ? 'pointer' : 'move' }}
                  onMouseDown={handleDown}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (justCreatedLinkRef.current) { justCreatedLinkRef.current = false; return }
                    if (justDraggedMultiRef.current) return
                    if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleMulti(); return }
                    if (!linkingFromNodeId) {
                      if (isMobile) { if (justLongPressedRef.current) { justLongPressedRef.current = false }; return }
                      if (!isMultiSel) setSelectedNodeIds([])
                      setSelectedDevId(null)
                      setSelectedLinkId(null)
                      setSelectedNodeId(n.id)
                    }
                  }}
                  {...makeNodeTouchHandlers(() => {
                    if (!isMultiSel) setSelectedNodeIds([])
                    setSelectedDevId(null)
                    setSelectedLinkId(null)
                    setSelectedNodeId(n.id)
                  })}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setCanvasCtx(null)
                    setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                  }}
                >
                  {showBorder && (
                    <rect
                      x={-w / 2}
                      y={-h / 2}
                      width={w}
                      height={h}
                      rx={8}
                      fill={t.nodeFill}
                      stroke={isSel ? '#38bdf8' : t.border}
                      strokeWidth={isSel ? 2.4 : 1.4}
                    />
                  )}
                  {!showBorder && isSel && (
                    <rect
                      x={-w / 2 - 2}
                      y={-h / 2 - 2}
                      width={w + 4}
                      height={h + 4}
                      rx={4}
                      fill="transparent"
                      stroke="#38bdf8"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                  )}
                  {n.image_url ? (
                    <image
                      href={n.image_url}
                      x={-w / 2 + pad}
                      y={-h / 2 + pad}
                      width={Math.max(8, w - pad * 2)}
                      height={Math.max(8, h - pad * 2)}
                      preserveAspectRatio={n.lock_aspect !== false ? 'xMidYMid meet' : 'none'}
                      style={{ pointerEvents: 'none' }}
                    />
                  ) : (
                    <rect
                      x={-w / 2 + pad}
                      y={-h / 2 + pad}
                      width={Math.max(8, w - pad * 2)}
                      height={Math.max(8, h - pad * 2)}
                      rx={4}
                      fill="rgba(51, 65, 85, 0.35)"
                      stroke="#64748b"
                      strokeDasharray="3 3"
                    />
                  )}
                  {label !== '' && (
                    <text
                      x={0}
                      y={h / 2 + Math.round(14 * fontScale)}
                      textAnchor="middle"
                      fill={t.text}
                      fontSize={Number((11 * fontScale).toFixed(1))}
                      fontWeight={600}
                      style={{ pointerEvents: 'none' }}
                    >
                      {label}
                    </text>
                  )}
                  {!mapLocked && isSel && (
                    <g
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        if (e.button !== 0) return
                        draggingImageResize.current = {
                          nodeId: n.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origW: w,
                          origH: h,
                          lockAspect: n.lock_aspect !== false
                        }
                      }}
                    >
                      <rect
                        x={w / 2 - 6}
                        y={h / 2 - 6}
                        width={12}
                        height={12}
                        rx={2}
                        fill="#38bdf8"
                        stroke="#0f172a"
                        strokeWidth={1.5}
                        style={{ cursor: 'nwse-resize' }}
                      />
                    </g>
                  )}
                </g>
              )
            })}
            {topo?.groups.map((g) => (
              <g key={g.id}>
                <rect
                  x={g.x}
                  y={g.y}
                  width={g.width}
                  height={g.height}
                  rx={10}
                  fill="rgba(15, 23, 42, 0.35)"
                  stroke={g.color}
                  strokeDasharray="6 4"
                  strokeWidth={1.4}
                />
                <rect
                  x={g.x + 8}
                  y={g.y - 22}
                  width={Math.max(120, g.title.length * 7.5 + 54)}
                  height={22}
                  rx={6}
                  fill="#091122"
                  stroke={g.color}
                  strokeWidth={1}
                  style={{ cursor: mapLocked ? 'default' : 'move' }}
                  onMouseDown={(e) => {
                    if (e.button !== 0 || mapLocked) return
                    e.stopPropagation()
                    draggingGroup.current = { groupId: g.id, mode: 'move', startX: e.clientX, startY: e.clientY, origX: g.x, origY: g.y, origW: g.width, origH: g.height }
                  }}
                />
                <text
                  x={g.x + 18}
                  y={g.y - 7}
                  fill="#93c5fd"
                  fontSize={11.5}
                  fontWeight={600}
                  style={{ cursor: 'move', pointerEvents: 'none' }}
                >
                  {g.title}
                </text>
                <text
                  x={g.x + Math.max(120, g.title.length * 7.5 + 54) - 24}
                  y={g.y - 7}
                  fill="#cbd5e1"
                  fontSize={11}
                  style={{ cursor: 'pointer' }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    const newTitle = window.prompt('Novo título da Zona:', g.title)
                    if (!newTitle || !newTitle.trim()) return
                    fetch(`/api/groups/${g.id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ ...g, title: newTitle.trim() })
                    }).then(() => reloadCurrentTopo())
                  }}
                >
                  ✎
                </text>
                <text
                  x={g.x + Math.max(120, g.title.length * 7.5 + 54) - 8}
                  y={g.y - 7}
                  fill="#fca5a5"
                  fontSize={11}
                  style={{ cursor: 'pointer' }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (!window.confirm(`Excluir zona "${g.title}"?`)) return
                    fetch(`/api/groups/${g.id}`, { method: 'DELETE' }).then(() => reloadCurrentTopo())
                  }}
                >
                  ✕
                </text>
                <rect
                  x={g.x + g.width - 10}
                  y={g.y + g.height - 10}
                  width={12}
                  height={12}
                  rx={3}
                  fill="#3b82f6"
                  style={{ cursor: mapLocked ? 'default' : 'nwse-resize' }}
                  onMouseDown={(e) => {
                    if (e.button !== 0 || mapLocked) return
                    e.stopPropagation()
                    draggingGroup.current = { groupId: g.id, mode: 'resize', startX: e.clientX, startY: e.clientY, origX: g.x, origY: g.y, origW: g.width, origH: g.height }
                  }}
                />
              </g>
            ))}

            {(linkingFromNodeId != null || connectingLagFromNodeId != null) && mouseSvgPos && (() => {
              const src = nodeById.get((linkingFromNodeId ?? connectingLagFromNodeId)!)
              if (!src) return null
              return (
                <line
                  x1={src.x * SPREAD}
                  y1={src.y * SPREAD}
                  x2={mouseSvgPos.x}
                  y2={mouseSvgPos.y}
                  stroke={connectingLagFromNodeId != null ? '#a855f7' : '#38bdf8'}
                  strokeWidth={connectingLagFromNodeId != null ? 3 : 2}
                  strokeDasharray="6 4"
                  style={{ pointerEvents: 'none' }}
                />
              )
            })()}
            {aggregatingFromLinkId != null && mouseSvgPos && (() => {
              const lk = topo?.links.find((item) => item.id === aggregatingFromLinkId)
              if (!lk) return null
              const src = nodeById.get(lk.src_node_id)
              const dst = nodeById.get(lk.dst_node_id)
              if (!src || !dst) return null
              const { midX, midY } = bezierGeometry(src.x * SPREAD, src.y * SPREAD, dst.x * SPREAD, dst.y * SPREAD, lk.curve_offset)
              return (
                <line
                  x1={midX}
                  y1={midY}
                  x2={mouseSvgPos.x}
                  y2={mouseSvgPos.y}
                  stroke="#a855f7"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  style={{ pointerEvents: 'none' }}
                />
              )
            })()}
            {topo?.links && settings.lag_display_mode === 'aura' && (() => {
              const minOp = Math.max(0.02, Math.min(0.8, Number(settings.aura_min_opacity ?? 0.10) || 0.10))
              const maxOp = Math.max(minOp + 0.05, Math.min(0.9, Number(settings.aura_max_opacity ?? 0.35) || 0.35))
              const auraPad = Math.max(8, Math.min(60, Number(settings.aura_width ?? 24) || 24))
              const blurPx = Math.max(4, Math.min(32, Number(settings.aura_blur_px ?? 15) || 15))
              const pulseBase = Math.max(1.5, Math.min(10, Number(settings.aura_pulse_sec ?? 4) || 4))
              const flowBase = Math.max(1.5, Math.min(10, Number(settings.aura_flow_sec ?? 3.5) || 3.5))
              const ampRatio = Math.max(0, Math.min(0.5, (Number(settings.aura_amp_pct ?? 20) || 20) / 100))

              const byLag = new Map<number, Link[]>()
              for (const l of topo.links) {
                if (!l.lag_id) continue
                const arr = byLag.get(l.lag_id) || []
                arr.push(l)
                byLag.set(l.lag_id, arr)
              }

              const getCableColor = (l: Link) => {
                const hasTraffic = l.rx_bps > 0 || l.tx_bps > 0
                const utilRatio = Math.max(l.rx_bps, l.tx_bps) / (Math.max(1, l.speed_mbps) * 1_000_000)
                const heatCol = utilRatio >= 0.85 ? '#ef4444' : utilRatio >= 0.6 ? '#f59e0b' : utilRatio >= 0.25 ? '#22c55e' : '#38bdf8'
                return l.oper_status === 'down'
                  ? '#ef4444'
                  : settings.link_appearance === 'animated_heat' && hasTraffic
                    ? heatCol
                    : hasTraffic
                      ? '#0284c7'
                      : (l.lag_color || '#a855f7')
              }

              return (
                <>
                  <defs>
                    <filter id="nocAuraBlur" filterUnits="userSpaceOnUse" x={-50000} y={-50000} width={100000} height={100000}>
                      <feGaussianBlur stdDeviation={blurPx} />
                    </filter>
                    <filter id="nocAuraWindBlur" filterUnits="userSpaceOnUse" x={-50000} y={-50000} width={100000} height={100000}>
                      <feGaussianBlur stdDeviation={Math.max(4, Math.round(blurPx * 0.6))} />
                    </filter>
                  </defs>
                  {Array.from(byLag.entries()).map(([lagId, members]) => {
                    if (members.length === 0) return null
                    const rep = members[0]
                    const src = nodeById.get(rep.src_node_id)
                    const dst = nodeById.get(rep.dst_node_id)
                    if (!src || !dst) return null

                    const x1 = src.x * SPREAD
                    const y1 = src.y * SPREAD
                    const x2 = dst.x * SPREAD
                    const y2 = dst.y * SPREAD
                    const dx = x2 - x1
                    const dy = y2 - y1
                    const len = Math.hypot(dx, dy) || 1
                    const nx = -dy / len
                    const ny = dx / len
                    const mx = (x1 + x2) / 2
                    const my = (y1 + y2) / 2

                    const offs = members.map((m) => {
                      const raw = effectiveCurveOffset.get(m.id) ?? m.curve_offset
                      return m.src_node_id === rep.src_node_id ? raw : -raw
                    })
                    const rawMin = Math.min(...offs)
                    const rawMax = Math.max(...offs)
                    const avgOff = (rawMin + rawMax) / 2
                    const minOff = rawMin - auraPad
                    const maxOff = rawMax + auraPad
                    const cx1 = mx + nx * maxOff
                    const cy1 = my + ny * maxOff
                    const cx2 = mx + nx * minOff
                    const cy2 = my + ny * minOff
                    const cxMid = mx + nx * avgOff
                    const cyMid = my + ny * avgOff

                    const auraRegionPath = `M ${x1} ${y1} Q ${cx1} ${cy1} ${x2} ${y2} Q ${cx2} ${cy2} ${x1} ${y1} Z`
                    const spinePath = `M ${x1} ${y1} Q ${cxMid} ${cyMid} ${x2} ${y2}`

                    const colors = Array.from(new Set(members.map(getCableColor)))
                    const cStart = colors[0] || '#38bdf8'
                    const cMid = colors[Math.floor(colors.length / 2)] || cStart
                    const cEnd = colors[colors.length - 1] || cStart

                    // Durações e fases dessincronizadas por LAG para movimento orgânico
                    const pulseDur = Math.max(1.5, pulseBase + ((lagId % 5) - 2) * 0.35)
                    const widthDur = pulseDur * 1.23
                    const flowDur = Math.max(1.5, flowBase + ((lagId % 4) - 1.5) * 0.3)
                    const phaseOffset = -((lagId * 0.91) % pulseDur)

                    const baseW = Math.max(22, (rawMax - rawMin) * 0.65 + auraPad * 1.4)
                    const peakW = baseW * (1 + ampRatio)
                    const gradId = `noc-aura-grad-${lagId}`
                    const windGradId = `noc-aura-wind-${lagId}`
                    const maskId = `noc-aura-mask-${lagId}`

                    return (
                      <g
                        key={`lag-aura-${lagId}`}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedDevId(null)
                          setSelectedLinkId(null)
                          setSelectedNodeId(null)
                          setSelectedLagId(lagId)
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation()
                          const lagObj = topo.lags?.find((lg) => lg.id === lagId)
                          const children = members.map((lk) => ({ id: lk.id, label: lk.src_if_name || `Link #${lk.id}` }))
                          setChartTarget({ type: 'lag', id: lagId, title: lagObj ? `${lagObj.name} (${lagObj.if_name || 'LAG'})` : `LAG #${lagId}`, childrenLinks: children })
                        }}
                        onMouseEnter={(e) => {
                          const lagObj = topo.lags?.find((lg) => lg.id === lagId)
                          const children = members.map((lk) => ({ label: lk.src_if_name || `Link #${lk.id}`, rx: lk.rx_bps, tx: lk.tx_bps }))
                          const hasAnyTraffic = (lagObj && (lagObj.if_index > 0 || lagObj.rx_bps > 0 || lagObj.tx_bps > 0)) || children.some((c) => c.rx > 0 || c.tx > 0)
                          if (lagObj && hasAnyTraffic) {
                            const tag = lagObj.group_mode === 'ecmp' ? 'ECMP' : (lagObj.if_name || 'LAG')
                            setHoverItem({ type: 'lag', id: lagId, title: `${lagObj.name} (${tag})`, x: e.clientX, y: e.clientY, childrenLinks: children })
                          }
                        }}
                        onMouseLeave={() => setHoverItem(null)}
                      >
                        <defs>
                          <linearGradient id={gradId} x1={x1} y1={y1} x2={x2} y2={y2} gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor={cStart} stopOpacity="0" />
                            <stop offset="18%" stopColor={cStart} stopOpacity="0.95" />
                            <stop offset="50%" stopColor={cMid} stopOpacity="1" />
                            <stop offset="82%" stopColor={cEnd} stopOpacity="0.95" />
                            <stop offset="100%" stopColor={cEnd} stopOpacity="0" />
                          </linearGradient>
                          <linearGradient id={windGradId} x1={x1 - dx} y1={y1 - dy} x2={x2} y2={y2} gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor={cStart} stopOpacity="0" />
                            <stop offset="35%" stopColor={cMid} stopOpacity="0.15" />
                            <stop offset="50%" stopColor="#ffffff" stopOpacity="0.85" />
                            <stop offset="65%" stopColor={cEnd} stopOpacity="0.15" />
                            <stop offset="100%" stopColor={cEnd} stopOpacity="0" />
                            <animateTransform
                              attributeName="gradientTransform"
                              type="translate"
                              from={`0 0`}
                              to={`${dx} ${dy}`}
                              dur={`${flowDur.toFixed(2)}s`}
                              begin={`${phaseOffset.toFixed(2)}s`}
                              repeatCount="indefinite"
                            />
                          </linearGradient>
                          <mask
                            id={maskId}
                            maskUnits="userSpaceOnUse"
                            x={Math.min(x1, x2) - 400}
                            y={Math.min(y1, y2) - 400}
                            width={Math.abs(dx) + 800}
                            height={Math.abs(dy) + 800}
                          >
                            <path d={auraRegionPath} fill="#ffffff" filter="url(#nocAuraWindBlur)" />
                          </mask>
                        </defs>

                        {/* Camada 1: Região envolvente difusa com pulsação suave de opacidade */}
                        <path d={auraRegionPath} fill={`url(#${gradId})`} filter="url(#nocAuraBlur)">
                          <animate
                            attributeName="opacity"
                            values={`${minOp};${maxOp};${(minOp + (maxOp - minOp) * 0.45).toFixed(2)};${maxOp};${minOp}`}
                            dur={`${pulseDur.toFixed(2)}s`}
                            begin={`${phaseOffset.toFixed(2)}s`}
                            repeatCount="indefinite"
                          />
                        </path>

                        {/* Camada 2: Espinha difusa com expansão e contração orgânica da largura */}
                        <path
                          d={spinePath}
                          fill="none"
                          stroke={`url(#${gradId})`}
                          strokeLinecap="round"
                          filter="url(#nocAuraBlur)"
                          opacity={(minOp + maxOp) * 0.5}
                        >
                          <animate
                            attributeName="stroke-width"
                            values={`${baseW.toFixed(1)};${peakW.toFixed(1)};${(baseW * 1.06).toFixed(1)};${peakW.toFixed(1)};${baseW.toFixed(1)}`}
                            dur={`${widthDur.toFixed(2)}s`}
                            begin={`${phaseOffset.toFixed(2)}s`}
                            repeatCount="indefinite"
                          />
                        </path>

                        {/* Camada 3: Deslocamento luminoso tipo vento mascarado na área da aura */}
                        <path
                          d={auraRegionPath}
                          fill={`url(#${windGradId})`}
                          mask={`url(#${maskId})`}
                          opacity={Math.min(0.65, maxOp * 1.35)}
                        />
                      </g>
                    )
                  })}
                </>
              )
            })()}
            {topo?.links && settings.lag_display_mode === 'individual' && (() => {
              const lagMids = new Map<number, { color: string; pts: { x: number; y: number }[] }>()
              for (const l of topo.links) {
                if (!l.lag_id) continue
                const src = nodeById.get(l.src_node_id)
                const dst = nodeById.get(l.dst_node_id)
                if (!src || !dst) continue
                const off = effectiveCurveOffset.get(l.id) ?? l.curve_offset
                const { midX, midY } = bezierGeometry(src.x * SPREAD, src.y * SPREAD, dst.x * SPREAD, dst.y * SPREAD, off)
                const entry = lagMids.get(l.lag_id) || { color: l.lag_color || '#a855f7', pts: [] }
                entry.pts.push({ x: midX, y: midY })
                lagMids.set(l.lag_id, entry)
              }
              return Array.from(lagMids.entries()).map(([lagId, info]) => {
                if (info.pts.length < 2) return null
                const cx = info.pts.reduce((s, p) => s + p.x, 0) / info.pts.length
                const cy = info.pts.reduce((s, p) => s + p.y, 0) / info.pts.length
                const maxD = Math.max(...info.pts.map((p) => Math.hypot(p.x - cx, p.y - cy)))
                return (
                  <g
                    key={`lag-ring-${lagId}`}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedDevId(null)
                      setSelectedLinkId(null)
                      setSelectedNodeId(null)
                      setSelectedLagId(lagId)
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      const lagObj = topo.lags?.find((lg) => lg.id === lagId)
                      const children = topo.links
                        .filter((lk) => lk.lag_id === lagId)
                        .map((lk) => ({ id: lk.id, label: lk.src_if_name || `Link #${lk.id}` }))
                      setChartTarget({ type: 'lag', id: lagId, title: lagObj ? `${lagObj.name} (${lagObj.if_name || 'LAG'})` : `LAG #${lagId}`, childrenLinks: children })
                    }}
                    onMouseEnter={(e) => {
                      const lagObj = topo.lags?.find((lg) => lg.id === lagId)
                      const children = topo.links
                        .filter((lk) => lk.lag_id === lagId)
                        .map((lk) => ({ label: lk.src_if_name || `Link #${lk.id}`, rx: lk.rx_bps, tx: lk.tx_bps }))
                      const hasAnyTraffic = (lagObj && (lagObj.if_index > 0 || lagObj.rx_bps > 0 || lagObj.tx_bps > 0)) || children.some((c) => c.rx > 0 || c.tx > 0)
                      if (lagObj && hasAnyTraffic) {
                        const tag = lagObj.group_mode === 'ecmp' ? 'ECMP' : (lagObj.if_name || 'LAG')
                        setHoverItem({ type: 'lag', id: lagId, title: `${lagObj.name} (${tag})`, x: e.clientX, y: e.clientY, childrenLinks: children })
                      }
                    }}
                    onMouseLeave={() => setHoverItem(null)}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={Math.max(24, maxD + 16)}
                      fill="rgba(168, 85, 247, 0.04)"
                      stroke={info.color}
                      strokeWidth={selectedLagId === lagId ? 2.6 : 1.8}
                      strokeDasharray="5 4"
                    />
                  </g>
                )
              })
            })()}
            {topo?.links && settings.lag_display_mode === 'unified' && (topo.lags || []).map((lagObj) => {
              const members = topo.links.filter((lk) => lk.lag_id === lagObj.id)
              if (members.length === 0) return null
              const rep = members[0]
              const src = nodeById.get(rep.src_node_id)
              const dst = nodeById.get(rep.dst_node_id)
              if (!src || !dst) return null
              const avgOff = members.reduce((s, m) => s + (effectiveCurveOffset.get(m.id) ?? m.curve_offset), 0) / members.length
              const count = Math.min(members.length, 4)
              const { midX, midY } = bezierGeometry(src.x * SPREAD, src.y * SPREAD, dst.x * SPREAD, dst.y * SPREAD, avgOff)
              const isEcmp = lagObj.group_mode === 'ecmp'
              const aggRx = !isEcmp && lagObj.if_index > 0 ? lagObj.rx_bps : members.reduce((s, m) => s + m.rx_bps, 0)
              const aggTx = !isEcmp && lagObj.if_index > 0 ? lagObj.tx_bps : members.reduce((s, m) => s + m.tx_bps, 0)
              const hasTraffic = aggRx > 0 || aggTx > 0
              const topLabel = `[${isEcmp ? 'ECMP' : 'LAG'} ${members.length}x] ${lagObj.name}`
              const trafficStr = hasTraffic ? `↓${formatBps(aggRx)} ↑${formatBps(aggTx)}` : ''
              const boxH = hasTraffic ? 28 : 19
              return (
                <g
                  key={`lag-unified-${lagObj.id}`}
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedDevId(null)
                    setSelectedLinkId(null)
                    setSelectedNodeId(null)
                    setSelectedLagId(lagObj.id)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    const children = members.map((lk) => ({ id: lk.id, label: lk.src_if_name || `Link #${lk.id}` }))
                    setChartTarget({ type: 'lag', id: lagObj.id, title: `${lagObj.name} (${lagObj.if_name || 'LAG'})`, childrenLinks: children })
                  }}
                  onMouseEnter={(e) => {
                    const children = members.map((lk) => ({ label: lk.src_if_name || `Link #${lk.id}`, rx: lk.rx_bps, tx: lk.tx_bps }))
                    setHoverItem({ type: 'lag', id: lagObj.id, title: `${lagObj.name} (${lagObj.if_name || 'LAG'})`, x: e.clientX, y: e.clientY, childrenLinks: children })
                  }}
                  onMouseLeave={() => setHoverItem(null)}
                >
                  {Array.from({ length: count }).map((_, idx) => {
                    const delta = (idx - (count - 1) / 2) * 7
                    const g = bezierGeometry(src.x * SPREAD, src.y * SPREAD, dst.x * SPREAD, dst.y * SPREAD, avgOff + delta)
                    return (
                      <g key={idx}>
                        <path d={g.path} fill="none" stroke={lagObj.color || t.lagStroke} strokeWidth={selectedLagId === lagObj.id ? 2.8 : 2} opacity={0.9} />
                        {settings.link_appearance === 'animated_heat' && hasTraffic && (
                          <path d={g.path} fill="none" stroke="#e9d5ff" strokeWidth={1.6} strokeDasharray="6 6" style={{ animation: 'nocFlow 0.9s linear infinite' }} />
                        )}
                      </g>
                    )
                  })}
                  {!hideTrafficCards && (
                    <g transform={`translate(${midX}, ${midY})`}>
                      <rect x={-72} y={-boxH / 2} width={144} height={boxH} rx={4} fill={t.linkBoxFill} stroke={lagObj.color || t.lagStroke} strokeWidth={1.2} />
                      <text x={0} y={hasTraffic ? -3 : 3} textAnchor="middle" fontSize={9.5} fill="#c084fc" fontWeight={600}>
                        {topLabel.slice(0, 24)}
                      </text>
                      {hasTraffic && (
                        <text x={0} y={9} textAnchor="middle" fontSize={9.5} fill={t.text} fontWeight={600}>
                          {trafficStr}
                        </text>
                      )}
                    </g>
                  )}
                </g>
              )
            })}
            {topo?.links.map((l) => {
              if (settings.lag_display_mode === 'unified' && l.lag_id) return null
              if (!l.layer_id && !baseLayerVisible) return null
              if (l.layer_id && topo.layers?.find((ly) => ly.id === l.layer_id)?.visible === false) return null
              const src = nodeById.get(l.src_node_id)
              const dst = nodeById.get(l.dst_node_id)
              if (!src || !dst) return null
              const off = effectiveCurveOffset.get(l.id) ?? l.curve_offset
              const { path, midX, midY, srcPt, dstPt } = bezierGeometry(src.x * SPREAD, src.y * SPREAD, dst.x * SPREAD, dst.y * SPREAD, off)
              const hasTraffic = l.rx_bps > 0 || l.tx_bps > 0
              const ifPair = l.src_if_name && l.dst_if_name ? `${l.src_if_name}↔${l.dst_if_name}` : (l.src_if_name || l.dst_if_name || '')
              const baseLabel = ifPair ? `${ifPair} • ${formatSpeed(l.speed_mbps)}` : formatSpeed(l.speed_mbps)
              const topLabel = l.lag_id ? `[LAG] ${baseLabel}` : baseLabel
              const utilRatio = Math.max(l.rx_bps, l.tx_bps) / (Math.max(1, l.speed_mbps) * 1_000_000)
              const pct = Math.min(100, Math.round(utilRatio * 100))
              const line1 = hasTraffic
                ? `▼${formatBps(l.rx_bps)} ▲${formatBps(l.tx_bps)} ${formatSpeed(l.speed_mbps)} ${pct}%`
                : `${l.lag_id ? '[LAG] ' : ''}${formatSpeed(l.speed_mbps)}`
              const heatCol = utilRatio >= 0.85 ? '#ef4444' : utilRatio >= 0.6 ? '#f59e0b' : utilRatio >= 0.25 ? '#22c55e' : '#38bdf8'
              const strokeCol =
                l.oper_status === 'down'
                  ? '#ef4444'
                  : settings.link_appearance === 'animated_heat' && hasTraffic
                    ? heatCol
                    : l.lag_id
                      ? (l.lag_color || '#a855f7')
                      : hasTraffic
                        ? '#0284c7'
                        : t.linkIdle
              const fmtDdm = (rx?: number | null, tx?: number | null) => {
                const txPart = tx != null ? `Tx${tx >= 0 ? '+' : ''}${tx.toFixed(1)}` : ''
                const rxPart = rx != null ? `Rx${rx >= 0 ? '+' : ''}${rx.toFixed(1)}` : ''
                return txPart || rxPart ? `${[txPart, rxPart].filter(Boolean).join(' ')}dBm` : 'DDM...'
              }
              const ddmCol = (rx?: number | null) =>
                rx == null ? '#94a3b8' : rx >= -23 ? '#22c55e' : rx >= -27 ? '#f59e0b' : '#ef4444'
              const srcHasDdm = Boolean(l.ddm_enabled)
              const dstHasDdm = Boolean(l.dst_ddm_enabled)
              const srcLabel = (l.src_if_label || l.src_if_name || '').trim()
              const dstLabel = (l.dst_if_label || l.dst_if_name || '').trim()
              const srcDdmText = srcHasDdm ? fmtDdm(l.rx_dbm, l.tx_dbm) : ''
              const dstDdmText = dstHasDdm ? fmtDdm(l.dst_rx_dbm, l.dst_tx_dbm) : ''
              const srcBoxW = Math.max(srcLabel.length * 4.5, srcDdmText.length * 4.4) + 10
              const dstBoxW = Math.max(dstLabel.length * 4.5, dstDdmText.length * 4.4) + 10
              const srcBoxH = srcHasDdm ? 23 : 14
              const dstBoxH = dstHasDdm ? 23 : 14
              const boxW = Math.max(58, line1.length * 5.6 + 14)
              const boxH = 19
              return (
                <g
                  key={l.id}
                  style={{ cursor: aggregatingFromLinkId ? 'crosshair' : 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (draggingLinkCurve.current?.moved) return
                    if (aggregatingFromLinkId != null && aggregatingFromLinkId !== l.id && activeMapId != null) {
                      const srcName = (src.device?.name || src.custom_label || src.target_map_name || `N${src.id}`).replace(/\s+/g, '')
                      const dstName = (dst.device?.name || dst.custom_label || dst.target_map_name || `N${dst.id}`).replace(/\s+/g, '')
                      const lagIdx = (topo.lags?.length || 0) + 1
                      const prefix = aggregatingMode === 'ecmp' ? 'ecmp' : 'lag'
                      const defaultLagName = `${prefix}-${srcName}-${dstName}-${lagIdx}`
                      void createOrReuseLag([aggregatingFromLinkId, l.id], defaultLagName, aggregatingMode)
                      return
                    }
                    setSelectedDevId(null)
                    setSelectedNodeId(null)
                    setSelectedLagId(null)
                    setSelectedLinkId(l.id)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    const lagObj = l.lag_id ? topo.lags?.find((lg) => lg.id === l.lag_id) : undefined
                    if (lagObj && (lagObj.if_index > 0 || lagObj.rx_bps > 0 || lagObj.tx_bps > 0)) {
                      const children = topo.links
                        .filter((lk) => lk.lag_id === lagObj.id)
                        .map((lk) => ({ id: lk.id, label: lk.src_if_name || `Link #${lk.id}` }))
                      setChartTarget({ type: 'lag', id: lagObj.id, title: `${lagObj.name} (${lagObj.if_name || 'LAG'})`, childrenLinks: children })
                    } else {
                      setChartTarget({ type: 'link', id: l.id, title: topLabel })
                    }
                  }}
                  onMouseDown={(e) => {
                    if (e.button !== 0 || aggregatingFromLinkId != null || mapLocked) return
                    e.stopPropagation()
                    draggingLinkCurve.current = {
                      linkId: l.id,
                      srcX: src.x * SPREAD,
                      srcY: src.y * SPREAD,
                      dstX: dst.x * SPREAD,
                      dstY: dst.y * SPREAD,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      moved: false
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setCtxMenu(null)
                    setCanvasCtx(null)
                    setLinkCtx({ x: e.clientX, y: e.clientY, link: l })
                  }}
                  onMouseEnter={(e) => {
                    const lagObj = l.lag_id ? topo.lags?.find((lg) => lg.id === l.lag_id) : undefined
                    const children = lagObj
                      ? topo.links
                          .filter((lk) => lk.lag_id === lagObj.id)
                          .map((lk) => ({ label: lk.src_if_name || `Link #${lk.id}`, rx: lk.rx_bps, tx: lk.tx_bps }))
                      : []
                    const hasAnyTraffic = (lagObj && (lagObj.if_index > 0 || lagObj.rx_bps > 0 || lagObj.tx_bps > 0)) || children.some((c) => c.rx > 0 || c.tx > 0)
                    if (lagObj && hasAnyTraffic) {
                      const tag = lagObj.group_mode === 'ecmp' ? 'ECMP' : (lagObj.if_name || 'LAG')
                      setHoverItem({ type: 'lag', id: lagObj.id, title: `${lagObj.name} (${tag})`, x: e.clientX, y: e.clientY, childrenLinks: children })
                      return
                    }
                    setHoverItem({ type: 'link', id: l.id, title: topLabel, x: e.clientX, y: e.clientY })
                  }}
                  onMouseLeave={() => setHoverItem(null)}
                >
                  <path d={path} fill="none" stroke="transparent" strokeWidth={12} />
                  <path
                    d={path}
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth={selectedLinkId === l.id || l.lag_id ? 3 : 2}
                    strokeDasharray={l.link_type === 'wireless' ? '7 4' : undefined}
                  />
                  {settings.link_appearance === 'animated_heat' && hasTraffic && l.oper_status !== 'down' && (
                    <path d={path} fill="none" stroke="#ffffff" strokeOpacity={0.45} strokeWidth={1.6} strokeDasharray="6 6" style={{ animation: 'nocFlow 0.9s linear infinite', pointerEvents: 'none' }} />
                  )}
                  {!hideIfCards && (srcLabel || srcHasDdm) && (
                    <g transform={`translate(${srcPt.x}, ${srcPt.y})`} style={{ pointerEvents: 'none' }}>
                      <rect
                        x={-srcBoxW / 2}
                        y={-srcBoxH / 2}
                        width={srcBoxW}
                        height={srcBoxH}
                        rx={3}
                        fill={t.linkBoxFill}
                        fillOpacity={0.9}
                        stroke={t.border}
                        strokeWidth={0.7}
                      />
                      {srcLabel && (
                        <text y={srcHasDdm ? -2 : 3} textAnchor="middle" fill={t.muted} fontSize={7.8}>
                          {srcLabel}
                        </text>
                      )}
                      {srcHasDdm && (
                        <text y={srcLabel ? 8 : 3} textAnchor="middle" fill={ddmCol(l.rx_dbm)} fontSize={7.6} fontWeight={600}>
                          {srcDdmText}
                        </text>
                      )}
                    </g>
                  )}
                  {!hideIfCards && (dstLabel || dstHasDdm) && (
                    <g transform={`translate(${dstPt.x}, ${dstPt.y})`} style={{ pointerEvents: 'none' }}>
                      <rect
                        x={-dstBoxW / 2}
                        y={-dstBoxH / 2}
                        width={dstBoxW}
                        height={dstBoxH}
                        rx={3}
                        fill={t.linkBoxFill}
                        fillOpacity={0.9}
                        stroke={t.border}
                        strokeWidth={0.7}
                      />
                      {dstLabel && (
                        <text y={dstHasDdm ? -2 : 3} textAnchor="middle" fill={t.muted} fontSize={7.8}>
                          {dstLabel}
                        </text>
                      )}
                      {dstHasDdm && (
                        <text y={dstLabel ? 8 : 3} textAnchor="middle" fill={ddmCol(l.dst_rx_dbm)} fontSize={7.6} fontWeight={600}>
                          {dstDdmText}
                        </text>
                      )}
                    </g>
                  )}
                  {!hideTrafficCards && (
                    <>
                      <rect
                        x={midX - boxW / 2}
                        y={midY - boxH / 2}
                        width={boxW}
                        height={boxH}
                        rx={4}
                        fill={t.linkBoxFill}
                        stroke={l.lag_id ? (l.lag_color || '#a855f7') : t.border}
                        strokeWidth={l.lag_id ? 1.5 : 1}
                      />
                      <text x={midX} y={midY + 3.5} textAnchor="middle" fill={hasTraffic ? t.trafficText : t.text} fontSize={9.2} fontWeight={600}>
                        {line1}
                      </text>
                    </>
                  )}
                </g>
              )
            })}

            {topo?.nodes.filter((n) => n.node_kind !== 'image').map((n) => {
              if (!n.layer_id && !baseLayerVisible) return null
              if (n.layer_id && topo.layers?.find((ly) => ly.id === n.layer_id)?.visible === false) return null
              const handleDown = (e: React.MouseEvent) => {
                e.stopPropagation()
                setCtxMenu(null)
                if (connectingLagFromNodeId != null && connectingLagFromNodeId !== n.id && activeMapId != null) {
                  justCreatedLinkRef.current = true
                  openAttachLagModal(connectingLagFromNodeId, n.id)
                  return
                }
                if (linkingFromNodeId != null && linkingFromNodeId !== n.id && activeMapId != null) {
                  justCreatedLinkRef.current = true
                  fetch(`/api/maps/${activeMapId}/links`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ src_node_id: linkingFromNodeId, dst_node_id: n.id, layer_id: activeLayerId, speed_mbps: 1000 })
                  })
                    .then((r) => r.json())
                    .then((created) => {
                      setLinkingFromNodeId(null)
                      setSelectedDevId(null)
                      setSelectedNodeId(null)
                      setSelectedLagId(null)
                      if (created?.id) setSelectedLinkId(created.id)
                      reloadCurrentTopo()
                    })
                  return
                }
                if (handleCanvasMiddleOrAltPan(e)) return
                if (e.button === 0 && !mapLocked && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                  if (selectedNodeIds.includes(n.id) && selectedNodeIds.length > 1) {
                    const selSet = new Set(selectedNodeIds)
                    draggingNode.current = {
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      items: topo.nodes.filter((nd) => selSet.has(nd.id)).map((nd) => ({ id: nd.id, origX: nd.x, origY: nd.y }))
                    }
                  } else {
                    draggingNode.current = {
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      items: [{ id: n.id, origX: n.x, origY: n.y }]
                    }
                  }
                }
              }

              const isMultiSel = selectedNodeIds.includes(n.id)
              const toggleMulti = () => {
                setSelectedNodeIds((prev) => (prev.includes(n.id) ? prev.filter((id) => id !== n.id) : [...prev, n.id]))
              }

              if (n.node_kind === 'submap') {
                const rawLabel = (n.custom_label || '').trim()
                const label = !rawLabel || rawLabel.includes('[NetMap.') ? (n.target_map_name || 'Submapa') : rawLabel
                const isSel = selectedNodeId === n.id || isMultiSel
                const downCount = n.target_map_down_count || 0
                const hasDown = downCount > 0
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                    style={{ cursor: linkingFromNodeId ? 'crosshair' : 'pointer' }}
                    onMouseDown={handleDown}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (justCreatedLinkRef.current) { justCreatedLinkRef.current = false; return }
                      if (justDraggedMultiRef.current) return
                      if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleMulti(); return }
                      if (!linkingFromNodeId) {
                        if (isMobile) { if (justLongPressedRef.current) { justLongPressedRef.current = false }; return }
                        if (!isMultiSel) setSelectedNodeIds([])
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(n.id)
                      }
                    }}
                    {...makeNodeTouchHandlers(() => {
                      if (!isMultiSel) setSelectedNodeIds([])
                      setSelectedDevId(null)
                      setSelectedLinkId(null)
                      setSelectedNodeId(n.id)
                    })}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      if (n.target_map_id) setActiveMapId(n.target_map_id)
                    }}
                    onMouseEnter={(e) => {
                      if (n.target_map_id) {
                        scheduleSubmapPreview({ mapId: n.target_map_id, title: label, x: e.clientX, y: e.clientY })
                      }
                    }}
                    onMouseLeave={() => scheduleSubmapPreview(null)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setCanvasCtx(null)
                      setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                    }}
                  >
                    <title>
                      {hasDown ? `⚠️ ${downCount} dispositivo(s) DOWN em "${label}" · Duplo clique para abrir` : `Duplo clique para abrir: ${label}`}
                    </title>
                    <g transform={iconScale !== 1 ? `scale(${iconScale})` : undefined}>
                      <path
                        d="M -20 9 C -27 9 -30 2 -27 -4 C -24 -10 -18 -11 -13 -9 C -10 -18 3 -19 10 -12 C 17 -15 25 -10 25 -3 C 30 0 29 9 21 9 Z"
                        fill={hasDown ? 'rgba(239, 68, 68, 0.22)' : t.submapFill}
                        stroke={isSel ? t.text : hasDown ? '#ef4444' : t.submapStroke}
                        strokeWidth={isSel || hasDown ? 2.6 : 2}
                        style={hasDown ? { filter: 'drop-shadow(0 0 8px rgba(239, 68, 68, 0.92))' } : undefined}
                      />
                      {hasDown && (
                        <g transform="translate(22, -13)" style={{ pointerEvents: 'none' }}>
                          <circle r={8} fill="#ef4444" stroke="#0b1220" strokeWidth={1.5} />
                          <text y={3} textAnchor="middle" fill="#fff" fontSize={8.5} fontWeight={700}>
                            {downCount}
                          </text>
                        </g>
                      )}
                      {settings.show_badges === 'true' && n.badge && (
                        <g transform="translate(0, -24)" style={{ pointerEvents: 'none' }}>
                          <rect x={-(n.badge.length * 4.5 + 8) / 2} y={-7} width={n.badge.length * 4.5 + 8} height={13} rx={4} fill="#762BEB" />
                          <text y={2.5} textAnchor="middle" fill="#fff" fontSize={8} fontWeight={700}>
                            {n.badge}
                          </text>
                        </g>
                      )}
                    </g>
                    <text y={Math.round(24 * iconScale)} textAnchor="middle" fill={t.submapText} fontSize={Number((11 * fontScale).toFixed(1))} fontWeight={600}>
                      {label}
                    </text>
                  </g>
                )
              }

              if (n.node_kind === 'network') {
                const label = (n.custom_label || 'Network').split(/\r?\n/)[0].slice(0, 32)
                const subnets = (n.notes || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
                const previewSubnets = subnets.slice(0, 3)
                const maxSubLen = previewSubnets.reduce((m, s) => Math.max(m, s.length), 0)
                const boxW = Math.max(Math.round(88 * fontScale), label.length * (6.8 * fontScale) + 22, maxSubLen * (5.8 * fontScale) + 22)
                const netLineH = Math.round(11 * fontScale)
                const boxH = subnets.length > 0 ? Math.round(24 * fontScale) + previewSubnets.length * netLineH + (subnets.length > 3 ? netLineH : 6) : Math.round(28 * fontScale)
                const isSel = selectedNodeId === n.id || isMultiSel
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                    style={{ cursor: linkingFromNodeId ? 'crosshair' : 'move' }}
                    onMouseDown={handleDown}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (justCreatedLinkRef.current) { justCreatedLinkRef.current = false; return }
                      if (justDraggedMultiRef.current) return
                      if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleMulti(); return }
                      if (!linkingFromNodeId) {
                        if (isMobile) { if (justLongPressedRef.current) { justLongPressedRef.current = false }; return }
                        if (!isMultiSel) setSelectedNodeIds([])
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(n.id)
                      }
                    }}
                    {...makeNodeTouchHandlers(() => {
                      if (!isMultiSel) setSelectedNodeIds([])
                      setSelectedDevId(null)
                      setSelectedLinkId(null)
                      setSelectedNodeId(n.id)
                    })}
                    onMouseEnter={(e) => {
                      if (n.target_map_id) {
                        scheduleSubmapPreview({ mapId: n.target_map_id, title: label, x: e.clientX, y: e.clientY })
                      }
                    }}
                    onMouseLeave={() => scheduleSubmapPreview(null)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setCanvasCtx(null)
                      setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                    }}
                  >
                    <title>{[label, ...subnets].join('\n')}</title>
                    <rect
                      x={-boxW / 2}
                      y={-boxH / 2}
                      width={boxW}
                      height={boxH}
                      rx={12}
                      fill={t.networkFill}
                      stroke={isSel ? t.text : '#06b6d4'}
                      strokeWidth={isSel ? 2.5 : 1.6}
                    />
                    <text y={subnets.length > 0 ? -boxH / 2 + Math.round(15 * fontScale) : Math.round(4 * fontScale)} textAnchor="middle" fill={t.networkText} fontSize={Number((10.5 * fontScale).toFixed(1))} fontWeight={600}>
                      {label}
                    </text>
                    {previewSubnets.map((sn, idx) => (
                      <text
                        key={`${sn}-${idx}`}
                        y={-boxH / 2 + Math.round(27 * fontScale) + idx * netLineH}
                        textAnchor="middle"
                        fill={t.networkText}
                        fontSize={Number((9 * fontScale).toFixed(1))}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {sn.slice(0, 28)}
                      </text>
                    ))}
                    {subnets.length > 3 && (
                      <text y={-boxH / 2 + Math.round(27 * fontScale) + 3 * netLineH} textAnchor="middle" fill="#94a3b8" fontSize={Number((8.5 * fontScale).toFixed(1))}>
                        +{subnets.length - 3} rede(s)
                      </text>
                    )}
                  </g>
                )
              }

              if (n.node_kind === 'hub') {
                const label = (n.custom_label || 'Hub / Bridge').split(/\r?\n/)[0].slice(0, 32)
                const subInfo = [n.vendor, n.model].filter(Boolean).join(' • ')
                const isSel = selectedNodeId === n.id || isMultiSel
                const dt = n.device_type ? deviceTypes.find((d) => d.slug === n.device_type) : undefined
                const shape = dt?.shape || 'rounded'
                const strokeCol = isSel ? t.text : (dt?.color || '#64748b')
                const strokeW = isSel ? 2.8 : 2
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                    style={{ cursor: linkingFromNodeId ? 'crosshair' : 'move' }}
                    onMouseDown={handleDown}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (justCreatedLinkRef.current) { justCreatedLinkRef.current = false; return }
                      if (justDraggedMultiRef.current) return
                      if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleMulti(); return }
                      if (!linkingFromNodeId) {
                        if (isMobile) { if (justLongPressedRef.current) { justLongPressedRef.current = false }; return }
                        if (!isMultiSel) setSelectedNodeIds([])
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(n.id)
                      }
                    }}
                    {...makeNodeTouchHandlers(() => {
                      if (!isMultiSel) setSelectedNodeIds([])
                      setSelectedDevId(null)
                      setSelectedLinkId(null)
                      setSelectedNodeId(n.id)
                    })}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setCanvasCtx(null)
                      setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                    }}
                  >
                    <g transform={iconScale !== 1 ? `scale(${iconScale})` : undefined}>
                      {dt ? (
                        shape === 'circle' ? (
                          <circle r={19} fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                        ) : shape === 'hexagon' ? (
                          <polygon points="0,-21 21,-11 21,11 0,21 -21,11 -21,-11" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                        ) : shape === 'hexagon_h' ? (
                          <polygon points="-23,0 -13,-18 13,-18 23,0 13,18 -13,18" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                        ) : shape === 'diamond' ? (
                          <polygon points="0,-21 21,0 0,21 -21,0" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                        ) : (
                          <rect x={-19} y={-19} width={38} height={38} rx={8} fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                        )
                      ) : (
                        <rect x={-20} y={-15} width={40} height={30} rx={7} fill="#1e293b" stroke={strokeCol} strokeWidth={strokeW} strokeDasharray="3 2" />
                      )}
                      {dt?.icon_image ? (
                        <image href={dt.icon_image} x={-12} y={-12} width={24} height={24} style={{ pointerEvents: 'none' }} />
                      ) : (
                        <text y={5} textAnchor="middle" fill="#94a3b8" fontSize={14} fontWeight={700} style={{ pointerEvents: 'none' }}>
                          ⇄
                        </text>
                      )}
                      {settings.show_badges === 'true' && n.badge && (
                        <g transform="translate(0, -24)" style={{ pointerEvents: 'none' }}>
                          <rect x={-(n.badge.length * 4.5 + 8) / 2} y={-7} width={n.badge.length * 4.5 + 8} height={13} rx={4} fill="#762BEB" />
                          <text y={2.5} textAnchor="middle" fill="#fff" fontSize={8} fontWeight={700}>
                            {n.badge}
                          </text>
                        </g>
                      )}
                    </g>
                    <text y={Math.round((dt ? 32 : 29) * iconScale)} textAnchor="middle" fill={t.staticText} fontSize={Number((10.5 * fontScale).toFixed(1))} fontWeight={600}>
                      {label}
                    </text>
                    {subInfo && (
                      <text y={Math.round((dt ? 32 : 29) * iconScale) + Math.round(11 * fontScale)} textAnchor="middle" fill={t.muted} fontSize={Number((8.5 * fontScale).toFixed(1))}>
                        {subInfo.slice(0, 28)}
                      </text>
                    )}
                  </g>
                )
              }

              if (n.node_kind === 'cable_chart') {
                const w = Math.max(160, n.width || 290)
                const h = Math.max(90, n.height || 150)
                const isSel = selectedNodeId === n.id || isMultiSel
                const linkedCable = n.cable_id && topo ? topo.links.find((lk) => lk.cable_id === n.cable_id || lk.id === n.cable_id) : undefined
                const linkedLag = n.lag_id && topo ? topo.lags?.find((lg) => lg.id === n.lag_id) : undefined
                const lagMembers = linkedLag && topo ? topo.links.filter((lk) => lk.lag_id === linkedLag.id) : []
                const cardTitle =
                  (n.custom_label || '').trim() ||
                  (linkedLag ? `${linkedLag.group_mode === 'ecmp' ? 'ECMP' : 'LAG'}: ${linkedLag.name}` : undefined) ||
                  (linkedCable ? `${linkedCable.src_if_name || 'Cabo #' + linkedCable.id}` : `Cabo #${n.cable_id || n.lag_id || n.id}`)
                const curRx = linkedLag
                  ? (linkedLag.group_mode !== 'ecmp' && linkedLag.if_index > 0 ? linkedLag.rx_bps : lagMembers.reduce((s, m) => s + m.rx_bps, 0))
                  : linkedCable?.rx_bps
                const curTx = linkedLag
                  ? (linkedLag.group_mode !== 'ecmp' && linkedLag.if_index > 0 ? linkedLag.tx_bps : lagMembers.reduce((s, m) => s + m.tx_bps, 0))
                  : linkedCable?.tx_bps
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                    style={{ cursor: mapLocked ? 'pointer' : 'move' }}
                    onMouseDown={handleDown}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (justCreatedLinkRef.current) { justCreatedLinkRef.current = false; return }
                      if (justDraggedMultiRef.current) return
                      if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleMulti(); return }
                      if (!linkingFromNodeId) {
                        if (isMobile) { if (justLongPressedRef.current) { justLongPressedRef.current = false }; return }
                        if (!isMultiSel) setSelectedNodeIds([])
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(n.id)
                      }
                    }}
                    {...makeNodeTouchHandlers(() => {
                      if (!isMultiSel) setSelectedNodeIds([])
                      setSelectedDevId(null)
                      setSelectedLinkId(null)
                      setSelectedNodeId(n.id)
                    })}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      if (linkedLag) {
                        setChartTarget({
                          type: 'lag',
                          id: linkedLag.id,
                          title: cardTitle,
                          childrenLinks: lagMembers.map((m) => ({ id: m.id, label: m.src_if_name || `Link #${m.id}` }))
                        })
                      } else if (linkedCable) {
                        setChartTarget({ type: 'link', id: linkedCable.id, title: cardTitle })
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setCanvasCtx(null)
                      setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                    }}
                  >
                    <foreignObject x={-w / 2} y={-h / 2} width={w} height={h} style={{ overflow: 'visible' }}>
                      <CableChartCard
                        linkId={linkedCable?.id ?? n.cable_id}
                        lagId={n.lag_id}
                        childrenLinkIds={lagMembers.map((m) => m.id)}
                        title={cardTitle}
                        hours={n.chart_hours || 6}
                        width={w}
                        height={h}
                        curRxBps={curRx}
                        curTxBps={curTx}
                        panelBg={t.panelBg}
                        borderColor={isSel ? '#38bdf8' : t.border}
                        textColor={t.text}
                        mutedColor={t.muted}
                        rxColor={t.trafficText}
                      />
                    </foreignObject>
                    {!mapLocked && isSel && (
                      <g
                        onMouseDown={(e) => {
                          e.stopPropagation()
                          if (e.button !== 0) return
                          draggingImageResize.current = {
                            nodeId: n.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origW: w,
                            origH: h,
                            lockAspect: false
                          }
                        }}
                      >
                        <rect
                          x={w / 2 - 6}
                          y={h / 2 - 6}
                          width={12}
                          height={12}
                          rx={2}
                          fill="#38bdf8"
                          stroke="#0f172a"
                          strokeWidth={1.5}
                          style={{ cursor: 'nwse-resize' }}
                        />
                      </g>
                    )}
                  </g>
                )
              }

              if (n.node_kind === 'static') {
                const rawLines = (n.custom_label || 'Static').split(/\r?\n/)
                const lines = rawLines.some((l) => l.trim() !== '') ? rawLines : ['Static']
                const label = lines[0].slice(0, 32)
                const maxLineLen = Math.max(...lines.map((l) => l.length), 6)
                const boxW = Math.max(Math.round(76 * fontScale), maxLineLen * (6.5 * fontScale) + 20)
                const lineH = Math.round(14 * fontScale)
                const boxH = Math.max(Math.round(26 * fontScale), lines.length * lineH + 14)
                const startY = -((lines.length - 1) * lineH) / 2 + Math.round(3.5 * fontScale)
                const isSel = selectedNodeId === n.id || isMultiSel
                const dt = n.device_type ? deviceTypes.find((d) => d.slug === n.device_type) : undefined
                const shape = dt?.shape || ''
                const strokeCol = isSel ? t.text : (dt?.color || t.linkIdle)
                const strokeW = isSel ? 2.5 : 1.8
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                    style={{ cursor: linkingFromNodeId ? 'crosshair' : 'move' }}
                    onMouseDown={handleDown}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (justCreatedLinkRef.current) { justCreatedLinkRef.current = false; return }
                      if (justDraggedMultiRef.current) return
                      if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleMulti(); return }
                      if (!linkingFromNodeId) {
                        if (isMobile) { if (justLongPressedRef.current) { justLongPressedRef.current = false }; return }
                        if (!isMultiSel) setSelectedNodeIds([])
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(n.id)
                      }
                    }}
                    {...makeNodeTouchHandlers(() => {
                      if (!isMultiSel) setSelectedNodeIds([])
                      setSelectedDevId(null)
                      setSelectedLinkId(null)
                      setSelectedNodeId(n.id)
                    })}
                    onMouseEnter={(e) => {
                      if (n.target_map_id) {
                        scheduleSubmapPreview({ mapId: n.target_map_id, title: label, x: e.clientX, y: e.clientY })
                      }
                    }}
                    onMouseLeave={() => scheduleSubmapPreview(null)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setCanvasCtx(null)
                      setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                    }}
                  >
                    {dt ? (
                      <>
                        <g transform={iconScale !== 1 ? `scale(${iconScale})` : undefined}>
                          {shape === 'rounded' ? (
                            <rect x={-19} y={-19} width={38} height={38} rx={8} fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                          ) : shape === 'hexagon' ? (
                            <polygon points="0,-21 21,-11 21,11 0,21 -21,11 -21,-11" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                          ) : shape === 'hexagon_h' ? (
                            <polygon points="-23,0 -13,-18 13,-18 23,0 13,18 -13,18" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                          ) : shape === 'diamond' ? (
                            <polygon points="0,-21 21,0 0,21 -21,0" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                          ) : (
                            <circle r={19} fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                          )}
                          {dt.icon_image && (
                            <image href={dt.icon_image} x={-12} y={-12} width={24} height={24} style={{ pointerEvents: 'none' }} />
                          )}
                          {settings.show_badges === 'true' && n.badge && (
                            <g transform="translate(0, -28)" style={{ pointerEvents: 'none' }}>
                              <rect x={-(n.badge.length * 4.5 + 8) / 2} y={-7} width={n.badge.length * 4.5 + 8} height={13} rx={4} fill="#762BEB" />
                              <text y={2.5} textAnchor="middle" fill="#fff" fontSize={8} fontWeight={700}>
                                {n.badge}
                              </text>
                            </g>
                          )}
                        </g>
                        <text y={Math.round(33 * iconScale)} textAnchor="middle" fill={t.staticText} fontSize={Number((10.5 * fontScale).toFixed(1))} fontWeight={600}>
                          {label}
                        </text>
                      </>
                    ) : (
                      <>
                        <rect
                          x={-boxW / 2}
                          y={-boxH / 2}
                          width={boxW}
                          height={boxH}
                          rx={6}
                          fill={t.staticFill}
                          stroke={isSel ? t.text : t.linkIdle}
                          strokeDasharray="4 3"
                          strokeWidth={isSel ? 2.2 : 1.3}
                        />
                        {settings.show_badges === 'true' && n.badge && (
                          <g transform={`translate(0, ${-boxH / 2 - 7})`} style={{ pointerEvents: 'none' }}>
                            <rect x={-(n.badge.length * 4.5 + 8) / 2} y={-7} width={n.badge.length * 4.5 + 8} height={13} rx={4} fill="#762BEB" />
                            <text y={2.5} textAnchor="middle" fill="#fff" fontSize={8} fontWeight={700}>
                              {n.badge}
                            </text>
                          </g>
                        )}
                        <text textAnchor="middle" fill={t.staticText} fontSize={Number((10.5 * fontScale).toFixed(1))} fontWeight={500}>
                          {lines.map((ln, idx) => (
                            <tspan key={idx} x={0} y={startY + idx * lineH}>
                              {ln || ' '}
                            </tspan>
                          ))}
                        </text>
                      </>
                    )}
                  </g>
                )
              }

              const color = statusColor(n.device?.status)
              const isSelected = (n.device_id != null && selectedDevId === n.device_id) || isMultiSel
              const dt = deviceTypes.find((d) => d.slug === (n.device?.device_type || 'router'))
              const shape = dt?.shape || 'circle'
              const strokeCol = isSelected ? t.text : (n.device?.status === 'down' ? '#ef4444' : n.device?.status === 'up' ? (dt?.color || color) : color)
              const strokeW = isSelected ? 3.2 : 2.5
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                  style={{ cursor: linkingFromNodeId ? 'crosshair' : mapLocked ? 'pointer' : 'move' }}
                  onMouseDown={handleDown}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (justCreatedLinkRef.current) { justCreatedLinkRef.current = false; return }
                    if (justDraggedMultiRef.current) return
                    if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleMulti(); return }
                    if (n.device_id != null && !linkingFromNodeId) {
                      if (isMobile) { if (justLongPressedRef.current) { justLongPressedRef.current = false }; return }
                      if (!isMultiSel) setSelectedNodeIds([])
                      setSelectedLinkId(null)
                      setSelectedNodeId(null)
                      setSelectedDevId(n.device_id)
                    }
                  }}
                  {...makeNodeTouchHandlers(() => {
                    if (n.device_id == null) return
                    if (!isMultiSel) setSelectedNodeIds([])
                    setSelectedLinkId(null)
                    setSelectedNodeId(null)
                    setSelectedDevId(n.device_id)
                  })}
                  onMouseEnter={(e) => {
                    if (n.device_id != null) {
                      setHoverItem({ type: 'device', id: n.device_id, title: n.device?.name || 'Device', x: e.clientX, y: e.clientY, probeLabels: n.device?.probe_labels })
                    }
                  }}
                  onMouseLeave={() => setHoverItem(null)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setCanvasCtx(null)
                    setCtxMenu({ x: e.clientX, y: e.clientY, node: n })
                  }}
                >
                  <g transform={iconScale !== 1 ? `scale(${iconScale})` : undefined}>
                    {shape === 'rounded' ? (
                      <rect x={-19} y={-19} width={38} height={38} rx={8} fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                    ) : shape === 'hexagon' ? (
                      <polygon points="0,-21 21,-11 21,11 0,21 -21,11 -21,-11" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                    ) : shape === 'hexagon_h' ? (
                      <polygon points="-23,0 -13,-18 13,-18 23,0 13,18 -13,18" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                    ) : shape === 'diamond' ? (
                      <polygon points="0,-21 21,0 0,21 -21,0" fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                    ) : (
                      <circle r={19} fill={t.nodeFill} stroke={strokeCol} strokeWidth={strokeW} />
                    )}
                    {dt?.icon_image && (
                      <image href={dt.icon_image} x={-12} y={-12} width={24} height={24} style={{ pointerEvents: 'none' }} />
                    )}
                    {n.device?.status === 'up' && (n.device?.down_items_count ?? 0) === 0 && (
                      <circle cx={14} cy={-14} r={4} fill="#22c55e" stroke={t.nodeFill} strokeWidth={1.2} />
                    )}
                    {(n.device?.down_items_count ?? 0) > 0 && (
                      <g transform="translate(15, -15)" style={{ pointerEvents: 'none' }}>
                        <circle r={7.5} fill="#ef4444" stroke={t.nodeFill} strokeWidth={1.2} />
                        <text y={3} textAnchor="middle" fill="#fff" fontSize={8.5} fontWeight={700}>
                          {n.device!.down_items_count}
                        </text>
                      </g>
                    )}
                    {settings.show_badges === 'true' && n.badge && (
                      <g transform="translate(0, -28)" style={{ pointerEvents: 'none' }}>
                        <rect x={-(n.badge.length * 4.5 + 8) / 2} y={-7} width={n.badge.length * 4.5 + 8} height={13} rx={4} fill="#762BEB" />
                        <text y={2.5} textAnchor="middle" fill="#fff" fontSize={8} fontWeight={700}>
                          {n.badge}
                        </text>
                      </g>
                    )}
                  </g>
                  <text y={Math.round(33 * iconScale)} textAnchor="middle" fill={t.text} fontSize={Number((11 * fontScale).toFixed(1))} fontWeight={600}>
                    {n.custom_label || n.device?.name}
                  </text>
                  <text y={Math.round(33 * iconScale) + Math.round(13 * fontScale)} textAnchor="middle" fill={t.trafficText} fontSize={Number((10 * fontScale).toFixed(1))}>
                    {n.device?.primary_ip}
                  </text>
                  {n.device?.status === 'up' && (n.device?.latency_ms ?? 0) > 0 && (
                    <text y={Math.round(33 * iconScale) + Math.round(25 * fontScale)} textAnchor="middle" fill="#22c55e" fontSize={Number((9.5 * fontScale).toFixed(1))}>
                      {n.device!.latency_ms!.toFixed(1)} ms
                    </text>
                  )}
                  {settings.show_uptime_pill !== 'false' && n.device?.status === 'up' && (n.device?.uptime_s ?? 0) > 0 && (() => {
                    const sec = n.device!.uptime_s!
                    const d = Math.floor(sec / 86400)
                    const h = Math.floor((sec % 86400) / 3600)
                    const m = Math.floor((sec % 3600) / 60)
                    const upTxt = d > 0 ? `⏱ ${d}d ${h}h` : h > 0 ? `⏱ ${h}h ${m}m` : `⏱ ${m}m`
                    const fs = Number((8.5 * fontScale).toFixed(1))
                    const pw = Math.max(46, Math.round(upTxt.length * fs * 0.62 + 12))
                    const py = Math.round(33 * iconScale) + Math.round(((n.device?.latency_ms ?? 0) > 0 ? 37 : 25) * fontScale)
                    return (
                      <g transform={`translate(0, ${py})`}>
                        <rect x={-pw / 2} y={-Math.round(fs * 0.9)} width={pw} height={Math.round(fs * 1.35)} rx={6} fill={theme === 'light' ? '#e0f2fe' : 'rgba(15, 23, 42, 0.88)'} stroke="#0284c7" strokeWidth={0.8} />
                        <text y={0.5} textAnchor="middle" fill={theme === 'light' ? '#0369a1' : '#38bdf8'} fontSize={fs} fontWeight={600}>
                          {upTxt}
                        </text>
                      </g>
                    )
                  })()}
                </g>
              )
            })}
          </g>
        </svg>
        )}

        {ctxMenu && (
          <ContextMenuBox x={ctxMenu.x} y={ctxMenu.y} minWidth={210}>
            {!ctxMenu.node.device && (
              <>
                <div style={{ padding: '2px 8px', fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Propriedades</div>
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5 }}
                  onClick={() => {
                    setSelectedDevId(null)
                    setSelectedLinkId(null)
                    setSelectedNodeId(ctxMenu.node.id)
                    setCtxMenu(null)
                  }}
                >
                  ⚙️ Propriedades{canEditActiveMap ? ' / Editar' : ''}
                </div>
                {ctxMenu.node.node_kind === 'submap' && ctxMenu.node.target_map_id && (
                  <div
                    style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#c7d2fe' }}
                    onClick={() => {
                      const tid = ctxMenu.node.target_map_id!
                      setCtxMenu(null)
                      setActiveMapId(tid)
                    }}
                  >
                    📂 Abrir Submapa →
                  </div>
                )}
                {canEditActiveMap && (
                  <>
                    <div style={{ padding: '4px 8px 2px', fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', borderTop: '1px solid #1e293b', marginTop: 3 }}>Ações de Sistema</div>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#93c5fd' }}
                      onClick={() => {
                        setLinkingFromNodeId(ctxMenu.node.id)
                        setCtxMenu(null)
                      }}
                    >
                      🔌 Conectar Cabo →
                    </div>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#d8b4fe' }}
                      onClick={() => {
                        setConnectingLagFromNodeId(ctxMenu.node.id)
                        setCtxMenu(null)
                      }}
                    >
                      🔗 Conectar LAG →
                    </div>
                  </>
                )}
              </>
            )}
            {ctxMenu.node.device && (
              <>
                <div style={{ padding: '2px 8px', fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Propriedades</div>
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5 }}
                  onClick={() => {
                    setSelectedLinkId(null)
                    setSelectedDevId(ctxMenu.node.device!.id)
                    setCtxMenu(null)
                  }}
                >
                  ⚙️ Propriedades{(currentUser.is_superuser || currentUser.can_access_vault) ? ' & Cofre' : ''}
                </div>

                {canEditActiveMap && (
                  <>
                    <div style={{ padding: '4px 8px 2px', fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', borderTop: '1px solid #1e293b', marginTop: 3 }}>Ações de Sistema</div>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#93c5fd' }}
                      onClick={() => {
                        setLinkingFromNodeId(ctxMenu.node.id)
                        setCtxMenu(null)
                      }}
                    >
                      🔌 Conectar Cabo →
                    </div>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#d8b4fe' }}
                      onClick={() => {
                        setConnectingLagFromNodeId(ctxMenu.node.id)
                        setCtxMenu(null)
                      }}
                    >
                      🔗 Conectar LAG →
                    </div>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#c4b5fd' }}
                      onClick={() => {
                        const d = ctxMenu.node.device!
                        setCtxMenu(null)
                        setSnmpWalkTarget({ id: d.id, name: d.name, ip: d.primary_ip })
                      }}
                    >
                      🔎 SNMP Walk (OID → Serviço)
                    </div>
                    {(ctxMenu.node.device.device_type || '').toLowerCase() === 'router' && (
                      <div
                        style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#38bdf8' }}
                        onClick={() => {
                          const d = ctxMenu.node.device!
                          setCtxMenu(null)
                          setBgpScanTarget({ id: d.id, name: d.name, ip: d.primary_ip })
                        }}
                      >
                        🤝 Scan Peers BGP
                      </div>
                    )}
                    {(ctxMenu.node.device.device_type || '').toLowerCase() === 'olt' && (
                      <div
                        style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#22d3ee' }}
                        onClick={() => {
                          const d = ctxMenu.node.device!
                          setCtxMenu(null)
                          setOnuScanTarget({ id: d.id, name: d.name, ip: d.primary_ip })
                        }}
                      >
                        📡 Buscar ONUs (PON)
                      </div>
                    )}
                    {currentUser.is_superuser && (
                      <div
                        style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5 }}
                        onClick={() => {
                          const d = ctxMenu.node.device!
                          setCtxMenu(null)
                          fetch('/api/devices')
                            .then((r) => r.json())
                            .then((list: Device[]) => setAllDevices(list))
                            .catch(() => {})
                          setMergeDeviceTarget({ id: d.id, name: d.name, primary_ip: d.primary_ip })
                        }}
                      >
                        🔀 Mesclar Duplicados (Merge)...
                      </div>
                    )}
                  </>
                )}

                <div style={{ padding: '4px 8px 2px', fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', borderTop: '1px solid #1e293b', marginTop: 3 }}>Ações de Acesso</div>
                {(currentUser.is_superuser || currentUser.can_access_vault) && (
                  <>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#86efac', fontWeight: 600 }}
                      onClick={() => {
                        openSshSession(ctxMenu.node.device!.id, ctxMenu.node.device!.name, 'ssh')
                        setCtxMenu(null)
                      }}
                    >
                      💻 Terminal SSH Web (Remoto)
                    </div>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#fde047', fontWeight: 600 }}
                      onClick={() => {
                        openSshSession(ctxMenu.node.device!.id, ctxMenu.node.device!.name, 'telnet')
                        setCtxMenu(null)
                      }}
                    >
                      📟 Terminal Telnet Web (Remoto)
                    </div>
                    {capabilities.winbox_web && (
                      <div
                        style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#93c5fd', fontWeight: 600 }}
                        onClick={() => {
                          const d = ctxMenu.node.device!
                          setWinboxTarget({ id: d.id, name: d.name, ip: d.primary_ip })
                          setCtxMenu(null)
                        }}
                      >
                        🖥️ Winbox v4 Web (Remoto)
                      </div>
                    )}
                    {capabilities.rdp_web && (
                      <div
                        style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#38bdf8', fontWeight: 600 }}
                        onClick={() => {
                          const d = ctxMenu.node.device!
                          setRdpTarget({ id: d.id, name: d.name, ip: d.primary_ip })
                          setCtxMenu(null)
                        }}
                      >
                        🖥️ Console RDP (Remoto)
                      </div>
                    )}
                  </>
                )}
                {capabilities.browser_web && (
                  <div
                    style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#67e8f9', fontWeight: 600 }}
                    onClick={() => {
                      const d = ctxMenu.node.device!
                      setBrowserTarget({ id: d.id, name: d.name, ip: d.primary_ip })
                      setCtxMenu(null)
                    }}
                  >
                    🌐 Navegador Web (Remoto)
                  </div>
                )}
                {(currentUser.is_superuser || currentUser.can_access_vault) && (
                  <>
                    <a
                      href={`winbox://${ctxMenu.node.device.primary_ip}:${ctxMenu.node.device.winbox_port || 8291}`}
                      style={{ display: 'block', padding: '6px 10px', color: '#e2e8f0', textDecoration: 'none' }}
                      onClick={() => setCtxMenu(null)}
                    >
                      🖥️ Winbox (App Local)
                    </a>
                    <a
                      href={`ssh://${ctxMenu.node.device.primary_ip}:${ctxMenu.node.device.ssh_port || 22}`}
                      style={{ display: 'block', padding: '6px 10px', color: '#86efac', textDecoration: 'none' }}
                      onClick={() => setCtxMenu(null)}
                    >
                      ⌨️ SSH (App Local/PuTTY)
                    </a>
                  </>
                )}
                <a
                  href={`http://${ctxMenu.node.device.primary_ip}:${ctxMenu.node.device.web_port || 80}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'block', padding: '6px 10px', color: '#fde68a', textDecoration: 'none' }}
                  onClick={() => setCtxMenu(null)}
                >
                  🌐 Navegador (Local)
                </a>
              </>
            )}
            {canEditActiveMap && (
              <>
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#fbbf24', borderTop: '1px solid #1e293b', marginTop: 2 }}
                  onClick={() => {
                    const nid = ctxMenu.node.id
                    setCtxMenu(null)
                    setReplaceFromId(nid)
                    setReplaceToId('')
                    setReplaceFromSearch('')
                    setReplaceToSearch('')
                    fetch('/api/devices')
                      .then((r) => r.json())
                      .then((list: Device[]) => { if (Array.isArray(list)) setAllDevices(list) })
                      .catch(() => {})
                    setShowReplaceModal(true)
                  }}
                >
                  🔄 Substituir por outro nó...
                </div>
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#93c5fd' }}
                  onClick={() => {
                    const targetNode = ctxMenu.node
                    setCtxMenu(null)
                    copySelectedNodes(targetNode)
                  }}
                >
                  📋 Copiar referência{selectedNodeIds.length > 1 && selectedNodeIds.includes(ctxMenu.node.id) ? `s (${selectedNodeIds.length})` : ''}
                </div>
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#fca5a5' }}
                  onClick={() => {
                    const nd = ctxMenu.node
                    setCtxMenu(null)
                    if (nd.device && nd.device_id != null) {
                      setDeleteNodeConfirm(nd)
                      return
                    }
                    if (nd.node_kind === 'hub' && topo) {
                      const cnt = topo.links.filter((lk) => lk.src_node_id === nd.id || lk.dst_node_id === nd.id).length
                      if (cnt === 2) {
                        if (!window.confirm('Este Hub conecta 2 cabos (P2P). Ao removê-lo, os 2 trechos serão fundidos em um único cabo contínuo. Continuar?')) return
                      } else if (cnt > 0) {
                        if (!window.confirm(`Este Hub possui ${cnt} cabo(s) conectado(s). Ao removê-lo, todos os cabos ligados a ele serão removidos. Continuar?`)) return
                      }
                    }
                    fetch(`/api/nodes/${nd.id}`, { method: 'DELETE' }).then(() => reloadCurrentTopo())
                  }}
                >
                  🗑️ {ctxMenu.node.device ? 'Remover / Excluir...' : 'Remover deste Mapa'}
                </div>
              </>
            )}
          </ContextMenuBox>
        )}
        {linkCtx && (
          <ContextMenuBox x={linkCtx.x} y={linkCtx.y} minWidth={195} background={t.panelBg} border={`1px solid ${t.border}`} color={t.text}>
            <div
              style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5 }}
              onClick={() => {
                setSelectedDevId(null)
                setSelectedNodeId(null)
                setSelectedLinkId(linkCtx.link.id)
                setLinkCtx(null)
              }}
            >
              ⚙️ Propriedades do Link
            </div>
            {canEditActiveMap && (
              <>
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#c084fc', fontWeight: 600 }}
                  onClick={() => {
                    setAggregatingMode('lag')
                    setAggregatingFromLinkId(linkCtx.link.id)
                    setLinkCtx(null)
                  }}
                >
                  🔗 Agregar Link (LAG) →
                </div>
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#22d3ee', fontWeight: 600 }}
                  onClick={() => {
                    setAggregatingMode('ecmp')
                    setAggregatingFromLinkId(linkCtx.link.id)
                    setLinkCtx(null)
                  }}
                >
                  🔀 Agregar como ECMP →
                </div>
                {linkCtx.link.lag_id && (
                  <>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#d8b4fe', fontWeight: 600 }}
                      onClick={() => {
                        const lid = linkCtx.link.lag_id!
                        setLinkCtx(null)
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(null)
                        setSelectedLagId(lid)
                      }}
                    >
                      ✏️ Editar LAG & SNMP ({linkCtx.link.lag_name || 'LAG'})
                    </div>
                    <div
                      style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#fde68a' }}
                      onClick={() => {
                        const lid = linkCtx.link.lag_id!
                        setLinkCtx(null)
                        fetch(`/api/lags/${lid}`, { method: 'DELETE' }).then(() => reloadCurrentTopo())
                      }}
                    >
                      🔓 Desfazer LAG ({linkCtx.link.lag_name || 'LAG'})
                    </div>
                  </>
                )}
                <div
                  style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#fca5a5', borderTop: `1px solid ${t.border}`, marginTop: 2 }}
                  onClick={() => {
                    const lid = linkCtx.link.id
                    setLinkCtx(null)
                    if (!window.confirm('Remover este cabo/link?')) return
                    fetch(`/api/links/${lid}`, { method: 'DELETE' }).then(() => reloadCurrentTopo())
                  }}
                >
                  🗑️ Excluir Link
                </div>
              </>
            )}
          </ContextMenuBox>
        )}
      {marqueeBox && (
        <div
          style={{
            position: 'absolute',
            left: marqueeBox.x1,
            top: marqueeBox.y1,
            width: marqueeBox.x2 - marqueeBox.x1,
            height: marqueeBox.y2 - marqueeBox.y1,
            border: '1.5px dashed #38bdf8',
            background: 'rgba(56, 189, 248, 0.14)',
            borderRadius: 4,
            pointerEvents: 'none',
            zIndex: 45
          }}
        />
      )}
      </main>

      {canvasCtx && activeMapId != null && (
        <ContextMenuBox x={canvasCtx.screenX} y={canvasCtx.screenY} minWidth={205}>
          {canEditActiveMap && (
            <>
          {clipboardNodes && clipboardNodes.items.length > 0 && clipboardNodes.sourceMapId !== activeMapId && (
            <div
              style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#38bdf8', fontWeight: 600 }}
              onClick={() => {
                const { mapX, mapY } = canvasCtx
                setCanvasCtx(null)
                void pasteClipboardNodes(mapX, mapY)
              }}
            >
              📋 Colar {clipboardNodes.items.length} referência(s) aqui
            </div>
          )}
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#86efac' }}
            onClick={() => {
              const coords = { x: canvasCtx.mapX, y: canvasCtx.mapY }
              setCanvasCtx(null)
              openAddDeviceModal(coords)
            }}
          >
            🖥️ + Adicionar Dispositivo aqui
          </div>
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#c7d2fe' }}
            onClick={() => {
              setAddCoords({ x: canvasCtx.mapX, y: canvasCtx.mapY })
              setCanvasCtx(null)
              setSubmapTargetId('')
              setSubmapLabel('')
              setSubmapCreateMode('existing')
              setSubmapNewName('')
              setSubmapNewTenantId(maps.find((m) => m.id === activeMapId)?.tenant_id ?? '')
              setShowSubmapModal(true)
            }}
          >
            ☁️ + Adicionar Submapa (Atalho)
          </div>
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#93c5fd' }}
            onClick={() => {
              const { mapX, mapY } = canvasCtx
              setCanvasCtx(null)
              const title = window.prompt('Nome da Zona / Grupo:')
              if (!title || !title.trim()) return
              fetch(`/api/maps/${activeMapId}/groups`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: title.trim(), x: mapX * SPREAD, y: mapY * SPREAD, width: 300, height: 200 })
              }).then(() => reloadCurrentTopo())
            }}
          >
            🗂️ + Adicionar Zona / Grupo
          </div>
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#cbd5e1' }}
            onClick={() => {
              const { mapX, mapY } = canvasCtx
              setCanvasCtx(null)
              const lbl = window.prompt('Texto do elemento estático:')
              if (!lbl || !lbl.trim()) return
              fetch(`/api/maps/${activeMapId}/nodes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ node_kind: 'static', custom_label: lbl.trim(), layer_id: activeLayerId, x: mapX, y: mapY })
              }).then(() => reloadCurrentTopo())
            }}
          >
            📝 + Adicionar Nota Estática
          </div>
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#38bdf8' }}
            onClick={() => {
              const { mapX, mapY } = canvasCtx
              setCanvasCtx(null)
              const lbl = window.prompt('Nome/CIDR da Network (ex: 10.0.0.0/24, LAN Diretoria):', 'Network')
              if (lbl == null) return
              fetch(`/api/maps/${activeMapId}/nodes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ node_kind: 'network', custom_label: lbl.trim() || 'Network', layer_id: activeLayerId, x: mapX, y: mapY })
              })
                .then((r) => r.json())
                .then((created) => {
                  reloadCurrentTopo()
                  if (created?.id) {
                    setSelectedDevId(null)
                    setSelectedLinkId(null)
                    setSelectedNodeId(created.id)
                  }
                })
            }}
          >
            🌐 + Adicionar Network (Nuvem/Sub-rede)
          </div>
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#a5f3fc' }}
            onClick={() => {
              const { mapX, mapY } = canvasCtx
              setCanvasCtx(null)
              const lbl = window.prompt('Nome do Hub / Bridge Burro:', 'Hub / Bridge')
              if (lbl == null) return
              fetch(`/api/maps/${activeMapId}/nodes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ node_kind: 'hub', custom_label: lbl.trim() || 'Hub / Bridge', layer_id: activeLayerId, x: mapX, y: mapY })
              })
                .then((r) => r.json())
                .then((created) => {
                  reloadCurrentTopo()
                  if (created?.id) {
                    setSelectedDevId(null)
                    setSelectedLinkId(null)
                    setSelectedNodeId(created.id)
                  }
                })
            }}
          >
            ⇄ + Adicionar Hub / Bridge Burro
          </div>
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#f9a8d4' }}
            onClick={() => {
              const { mapX, mapY } = canvasCtx
              setCanvasCtx(null)
              setAddCoords({ x: mapX, y: mapY })
              setImgModalSelected(null)
              setImgModalBorder(false)
              setImgModalLockAspect(true)
              setImgModalLabel('')
              setShowImageModal(true)
            }}
          >
            🖼️ + Adicionar Imagem
          </div>
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#67e8f9' }}
            onClick={() => {
              const { mapX, mapY } = canvasCtx
              setCanvasCtx(null)
              setAddCoords({ x: mapX, y: mapY })
              setCableChartPick('')
              setCableChartLabel('')
              setCableChartHours(6)
              setShowCableChartModal(true)
            }}
          >
            📈 + Adicionar Gráfico de Cabo
          </div>
            </>
          )}
          <div
            style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 5, color: '#94a3b8', borderTop: canEditActiveMap ? '1px solid #1e293b' : 'none', marginTop: canEditActiveMap ? 2 : 0 }}
            onClick={() => {
              setCanvasCtx(null)
              if (topo && (topo.nodes.length > 0 || (topo.groups && topo.groups.length > 0))) {
                fitMapToViewport(topo.nodes, topo.groups)
              }
            }}
          >
            🎯 Centralizar Mapa
          </div>
        </ContextMenuBox>
      )}

      {selectedNodeIds.length > 0 && (
        <div
          style={{
            position: 'absolute',
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 55,
            background: 'rgba(15, 23, 42, 0.92)',
            border: '1px solid #38bdf8',
            color: '#e0f2fe',
            borderRadius: 20,
            padding: '6px 14px',
            fontSize: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
          }}
        >
          <span>☑ <strong>{selectedNodeIds.length}</strong> selecionado(s) · Arraste para mover juntos</span>
          <button
            onClick={() => copySelectedNodes()}
            style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 12, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}
          >
            📋 Copiar (Ctrl+C)
          </button>
          <button
            onClick={() => setSelectedNodeIds([])}
            style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 12, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}
          >
            Limpar (Esc)
          </button>
        </div>
      )}

      {hoverItem && !ctxMenu && !linkCtx && !canvasCtx && (
        <SparklineTooltip type={hoverItem.type} id={hoverItem.id} title={hoverItem.title} x={hoverItem.x} y={hoverItem.y} childrenLinks={hoverItem.childrenLinks} probeLabels={hoverItem.probeLabels} />
      )}
      {hoverSubmap && !hoverItem && !ctxMenu && !linkCtx && !canvasCtx && (
        <SubmapPreviewTooltip mapId={hoverSubmap.mapId} title={hoverSubmap.title} x={hoverSubmap.x} y={hoverSubmap.y} />
      )}

      {(selectedDevId != null || selectedLink != null || selectedLag != null || selectedSpecialNode != null) && propsMinimized && (
        <div
          style={{
            position: 'fixed',
            bottom: 16,
            right: 16,
            zIndex: 65,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: t.panelBg,
            border: `1px solid ${t.border}`,
            borderRadius: 8,
            padding: '6px 10px',
            boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
            fontSize: 12,
            color: t.text
          }}
        >
          <span style={{ fontWeight: 600, color: '#38bdf8' }}>⚙️ Propriedades</span>
          <button
            type="button"
            onClick={() => setPropsMinimized(false)}
            style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 4, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}
          >
            Restaurar
          </button>
          <button
            type="button"
            onClick={() => {
              setPropsMinimized(false)
              setSelectedDevId(null)
              setSelectedLinkId(null)
              setSelectedLagId(null)
              setSelectedNodeId(null)
            }}
            style={{ background: 'transparent', color: t.muted, border: 'none', cursor: 'pointer', fontSize: 13 }}
          >
            ✕
          </button>
        </div>
      )}
      {(selectedDevId != null || selectedLink != null || selectedLag != null || selectedSpecialNode != null) && !propsMinimized && (
        <div
          style={
            isMobile
              ? {
                  position: 'fixed',
                  inset: 0,
                  zIndex: 130,
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  background: t.panelBg
                }
              : propsDetached
              ? {
                  position: 'fixed',
                  left: propsFloatPos.x,
                  top: propsFloatPos.y,
                  width: Math.max(340, Math.min(480, rightPanelW)),
                  maxHeight: '84vh',
                  zIndex: 65,
                  display: 'flex',
                  flexDirection: 'column',
                  background: 'color-mix(in srgb, var(--noc-panel, #0b1220) 88%, transparent)',
                  backdropFilter: 'blur(6px)',
                  WebkitBackdropFilter: 'blur(6px)',
                  border: `1px solid ${t.border}`,
                  borderRadius: 10,
                  boxShadow: '0 20px 50px rgba(0,0,0,0.55)',
                  overflow: 'hidden'
                }
              : {
                  width: rightPanelW,
                  minWidth: 280,
                  maxWidth: 720,
                  display: 'flex',
                  flexDirection: 'column',
                  position: 'relative',
                  flexShrink: 0,
                  height: '100%'
                }
          }
        >
          <div
            onMouseDown={(e) => {
              if (isMobile || !propsDetached || e.button !== 0) return
              e.preventDefault()
              const sx = e.clientX
              const sy = e.clientY
              const ox = propsFloatPos.x
              const oy = propsFloatPos.y
              const onMove = (ev: MouseEvent) => {
                setPropsFloatPos({
                  x: Math.max(0, Math.min(window.innerWidth - 260, ox + (ev.clientX - sx))),
                  y: Math.max(0, Math.min(window.innerHeight - 100, oy + (ev.clientY - sy)))
                })
              }
              const onUp = () => {
                window.removeEventListener('mousemove', onMove)
                window.removeEventListener('mouseup', onUp)
              }
              window.addEventListener('mousemove', onMove)
              window.addEventListener('mouseup', onUp)
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '4px 10px',
              background: t.headerBg,
              borderBottom: `1px solid ${t.border}`,
              fontSize: 10.5,
              color: t.muted,
              cursor: !isMobile && propsDetached ? 'grab' : 'default',
              userSelect: 'none',
              flexShrink: 0
            }}
          >
            <span>{!isMobile && propsDetached ? '✋ Arraste para mover propriedades' : 'Painel de Propriedades'}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {!isMobile && (
                <button
                  type="button"
                  onClick={() => setPropsDetached((v) => !v)}
                  style={{
                    background: 'transparent',
                    border: `1px solid ${t.border}`,
                    borderRadius: 4,
                    color: '#38bdf8',
                    fontSize: 10.5,
                    padding: '1px 6px',
                    cursor: 'pointer'
                  }}
                >
                  {propsDetached ? '📌 Acoplar' : '⤢ Desacoplar'}
                </button>
              )}
              <button
                type="button"
                title="Minimizar painel de propriedades"
                onClick={() => setPropsMinimized(true)}
                style={{
                  background: 'transparent',
                  border: `1px solid ${t.border}`,
                  borderRadius: 4,
                  color: t.muted,
                  fontSize: 11,
                  lineHeight: 1,
                  padding: '2px 6px',
                  cursor: 'pointer'
                }}
              >
                ─
              </button>
              <button
                type="button"
                title="Fechar painel de propriedades"
                onClick={() => {
                  setSelectedDevId(null)
                  setSelectedLinkId(null)
                  setSelectedLagId(null)
                  setSelectedNodeId(null)
                }}
                style={{
                  background: 'transparent',
                  border: `1px solid ${t.border}`,
                  borderRadius: 4,
                  color: t.muted,
                  fontSize: 11,
                  lineHeight: 1,
                  padding: '2px 6px',
                  cursor: 'pointer'
                }}
              >
                ✕
              </button>
            </div>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          {!isMobile && !propsDetached && (
            <div
              title="Arraste para redimensionar o painel"
              onMouseDown={(e) => {
                e.preventDefault()
                const startX = e.clientX
                const startW = rightPanelW
                const onMove = (ev: MouseEvent) => {
                  const next = Math.max(280, Math.min(720, startW + (startX - ev.clientX)))
                  setRightPanelW(next)
                  localStorage.setItem('noc_right_panel_w', String(next))
                }
                const onUp = () => {
                  window.removeEventListener('mousemove', onMove)
                  window.removeEventListener('mouseup', onUp)
                }
                window.addEventListener('mousemove', onMove)
                window.addEventListener('mouseup', onUp)
              }}
              style={{
                width: 6,
                cursor: 'ew-resize',
                background: 'transparent',
                position: 'absolute',
                left: 0,
                top: 0,
                bottom: 0,
                zIndex: 20,
              }}
            />
          )}
          {selectedDevId != null && (
            <DevicePanel
              deviceId={selectedDevId}
              canWrite={canEditActiveMap}
              canAccessVault={currentUser.is_superuser || currentUser.can_access_vault}
              onClose={() => setSelectedDevId(null)}
              onSaved={reloadCurrentTopo}
              onOpenSSH={(id, name, proto) => openSshSession(id, name, proto)}
              onOpenWinbox={capabilities.winbox_web ? (id, name, ip) => setWinboxTarget({ id, name, ip }) : undefined}
              onOpenBrowser={capabilities.browser_web ? (id, name, ip) => setBrowserTarget({ id, name, ip }) : undefined}
              onOpenRdp={capabilities.rdp_web ? (id, name, ip) => setRdpTarget({ id, name, ip }) : undefined}
              onOpenSnmpWalk={(id, name, ip) => setSnmpWalkTarget({ id, name, ip })}
              onOpenBgpScan={(id, name, ip) => setBgpScanTarget({ id, name, ip })}
              onOpenOnuScan={(id, name, ip) => setOnuScanTarget({ id, name, ip })}
              onOpenTools={() => setShowTools(true)}
            />
          )}
          {selectedLink != null && (
            <LinkPanel
              link={selectedLink}
              srcDeviceId={(() => {
                const sn = topo?.nodes.find((nd) => nd.id === selectedLink.src_node_id)
                if (sn?.device_id != null) return sn.device_id
                if (sn?.node_kind === 'hub' && topo) {
                  for (const lk of topo.links) {
                    if (lk.id === selectedLink.id) continue
                    const peerId = lk.src_node_id === sn.id ? lk.dst_node_id : lk.dst_node_id === sn.id ? lk.src_node_id : 0
                    if (peerId && peerId !== selectedLink.dst_node_id) {
                      const pn = topo.nodes.find((nd) => nd.id === peerId)
                      if (pn?.device_id != null) return pn.device_id
                    }
                  }
                }
                return null
              })()}
              dstDeviceId={(() => {
                const dn = topo?.nodes.find((nd) => nd.id === selectedLink.dst_node_id)
                if (dn?.device_id != null) return dn.device_id
                if (dn?.node_kind === 'hub' && topo) {
                  for (const lk of topo.links) {
                    if (lk.id === selectedLink.id) continue
                    const peerId = lk.src_node_id === dn.id ? lk.dst_node_id : lk.dst_node_id === dn.id ? lk.src_node_id : 0
                    if (peerId && peerId !== selectedLink.src_node_id) {
                      const pn = topo.nodes.find((nd) => nd.id === peerId)
                      if (pn?.device_id != null) return pn.device_id
                    }
                  }
                }
                return null
              })()}
              onClose={() => setSelectedLinkId(null)}
              onChanged={reloadCurrentTopo}
              canWrite={canEditActiveMap}
              onOpenOnuScan={(id, name, ip) => setOnuScanTarget({ id, name, ip })}
            />
          )}
          {selectedLag != null && (
            <LagPanel
              lag={selectedLag}
              memberLinks={topo?.links.filter((lk) => lk.lag_id === selectedLag.id) || []}
              onClose={() => setSelectedLagId(null)}
              onChanged={reloadCurrentTopo}
              canWrite={canEditActiveMap}
            />
          )}
          {selectedSpecialNode != null && (
            <NodePanel
              node={selectedSpecialNode}
              maps={maps}
              canWrite={canEditActiveMap}
              connectedLinksCount={topo ? topo.links.filter((lk) => lk.src_node_id === selectedSpecialNode.id || lk.dst_node_id === selectedSpecialNode.id).length : 0}
              onClose={() => setSelectedNodeId(null)}
              onChanged={() => {
                reloadCurrentTopo()
                loadMaps()
              }}
              onOpenMap={(mid) => {
                setSelectedNodeId(null)
                setActiveMapId(mid)
              }}
            />
          )}
          </div>
        </div>
      )}
      </div>

      {showAddModal && activeMapId != null && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 60
          }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAddModal(false) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 380, color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#38bdf8' }}>Adicionar Dispositivo ao Mapa</strong>

            <div style={{ marginTop: 12, paddingBottom: 12, borderBottom: '1px solid #1e293b' }}>
              <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>1. Reutilizar dispositivo existente (sem clonar):</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <div style={{ flex: 1 }}>
                  <SearchSelect
                    value={reuseDevId}
                    placeholder="Selecione ou pesquise um dispositivo..."
                    options={allDevices.map((d) => ({ value: d.id, label: `${d.name} (${d.primary_ip})` }))}
                    onChange={(v) => { setReuseDevId(Number(v) || ''); setAddErr(null) }}
                  />
                </div>
                <button
                  disabled={!reuseDevId}
                  onClick={() => {
                    if (!reuseDevId) return
                    setAddErr(null)
                    fetch(`/api/maps/${activeMapId}/nodes`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ device_id: reuseDevId, layer_id: activeLayerId, x: addCoords.x, y: addCoords.y })
                    }).then(async (r) => {
                      if (!r.ok) {
                        const err = await r.json().catch(() => ({}))
                        setAddErr(err.error || 'Erro ao adicionar dispositivo nesta camada')
                        return
                      }
                      setShowAddModal(false)
                      setReuseDevId('')
                      reloadCurrentTopo()
                    })
                  }}
                  style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 10px', cursor: 'pointer' }}
                >
                  Adicionar
                </button>
              </div>
              {addErr && <div style={{ marginTop: 6, fontSize: 11, color: '#f87171' }}>{addErr}</div>}
            </div>

            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>2. Ou cadastrar novo dispositivo global:</div>
              <input
                placeholder="Nome (ex: BDR-CCR2116)"
                value={newDevName}
                onChange={(e) => setNewDevName(e.target.value)}
                style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 12, marginBottom: 8, boxSizing: 'border-box' }}
              />
              <input
                placeholder="IP (ex: 10.0.0.1)"
                value={newDevIP}
                onChange={(e) => setNewDevIP(e.target.value)}
                style={{ width: '100%', background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '6px 8px', fontSize: 12, marginBottom: 10, boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button onClick={() => setShowAddModal(false)} style={{ background: '#1e293b', color: '#cbd5e1', border: 'none', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button
                  disabled={!newDevName.trim() || !newDevIP.trim()}
                  onClick={() => {
                    fetch('/api/devices', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ name: newDevName.trim(), primary_ip: newDevIP.trim() })
                    })
                      .then((r) => r.json())
                      .then((d: Device) =>
                        fetch(`/api/maps/${activeMapId}/nodes`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ device_id: d.id, layer_id: activeLayerId, x: addCoords.x, y: addCoords.y })
                        })
                      )
                      .then(() => {
                        setShowAddModal(false)
                        setNewDevName('')
                        setNewDevIP('')
                        reloadCurrentTopo()
                      })
                  }}
                  style={{ background: '#15803d', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Criar e Inserir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {showSubmapModal && activeMapId != null && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setShowSubmapModal(false) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 360, color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#818cf8' }}>Adicionar Atalho de Submapa</strong>
            <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
              <button
                type="button"
                onClick={() => setSubmapCreateMode('existing')}
                style={{
                  flex: 1,
                  padding: '5px 8px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: submapCreateMode === 'existing' ? 'rgba(99, 102, 241, 0.2)' : 'transparent',
                  color: submapCreateMode === 'existing' ? '#c7d2fe' : 'var(--noc-muted, #94a3b8)',
                  border: `1px solid ${submapCreateMode === 'existing' ? '#818cf8' : 'var(--noc-border, #334155)'}`
                }}
              >
                Mapa Existente
              </button>
              <button
                type="button"
                onClick={() => setSubmapCreateMode('new')}
                style={{
                  flex: 1,
                  padding: '5px 8px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: submapCreateMode === 'new' ? 'rgba(34, 197, 94, 0.16)' : 'transparent',
                  color: submapCreateMode === 'new' ? '#86efac' : 'var(--noc-muted, #94a3b8)',
                  border: `1px solid ${submapCreateMode === 'new' ? '#22c55e' : 'var(--noc-border, #334155)'}`
                }}
              >
                + Criar Novo Mapa
              </button>
            </div>
            {submapCreateMode === 'existing' ? (
              <div style={{ marginTop: 12 }}>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Mapa de Destino</label>
                <SearchSelect
                  value={submapTargetId}
                  placeholder="Selecione o mapa..."
                  options={maps.filter((m) => m.id !== activeMapId).map((m) => ({ value: m.id, label: m.name }))}
                  onChange={(v) => setSubmapTargetId(Number(v) || '')}
                />
              </div>
            ) : (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Nome do Novo Mapa</label>
                  <input
                    value={submapNewName}
                    onChange={(e) => setSubmapNewName(e.target.value)}
                    placeholder="Ex: POP Centro, Filial Sul..."
                    style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12, boxSizing: 'border-box' }}
                  />
                </div>
                {tenants.length > 0 && (
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Tenant (opcional)</label>
                    <select
                      value={submapNewTenantId}
                      onChange={(e) => setSubmapNewTenantId(e.target.value ? Number(e.target.value) : '')}
                      style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
                    >
                      <option value="">Geral (Sem Tenant)</option>
                      {tenants.map((ten) => (
                        <option key={ten.id} value={ten.id}>{ten.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
            <div style={{ marginTop: 10 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Rótulo na Nuvem (opcional)</label>
              <input
                value={submapLabel}
                onChange={(e) => setSubmapLabel(e.target.value)}
                placeholder="Deixe vazio para usar o nome do mapa"
                style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button onClick={() => setShowSubmapModal(false)} style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 10px', cursor: 'pointer' }}>
                Cancelar
              </button>
              <button
                disabled={submapCreateMode === 'existing' ? !submapTargetId : !submapNewName.trim()}
                onClick={async () => {
                  let targetId = Number(submapTargetId)
                  if (submapCreateMode === 'new') {
                    if (!submapNewName.trim()) return
                    const res = await fetch('/api/maps', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        name: submapNewName.trim(),
                        tenant_id: submapNewTenantId ? Number(submapNewTenantId) : null
                      })
                    })
                    if (!res.ok) {
                      window.alert('Erro ao criar novo mapa')
                      return
                    }
                    const createdMap = await res.json()
                    targetId = Number(createdMap?.id)
                    if (!targetId) return
                    loadMaps()
                  }
                  if (!targetId) return
                  fetch(`/api/maps/${activeMapId}/nodes`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      node_kind: 'submap',
                      target_map_id: targetId,
                      layer_id: activeLayerId,
                      custom_label: submapLabel.trim(),
                      x: addCoords.x,
                      y: addCoords.y
                    })
                  }).then(() => {
                    setShowSubmapModal(false)
                    reloadCurrentTopo()
                  })
                }}
                style={{ background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}
              >
                {submapCreateMode === 'new' ? 'Criar & Inserir Submapa' : 'Inserir Submapa'}
              </button>
            </div>
          </div>
        </div>
      )}
      {deleteNodeConfirm && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 90 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteNodeConfirm(null) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 420, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#fca5a5' }}>🗑️ Remover "{deleteNodeConfirm.device?.name || deleteNodeConfirm.custom_label}"</strong>
            <p style={{ marginTop: 10, color: 'var(--noc-muted, #94a3b8)', lineHeight: 1.5 }}>
              Você deseja remover apenas a referência deste dispositivo neste mapa, ou excluir o dispositivo definitivamente do sistema (e de todos os mapas)?
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
              <button
                onClick={() => {
                  const nid = deleteNodeConfirm.id
                  setDeleteNodeConfirm(null)
                  fetch(`/api/nodes/${nid}`, { method: 'DELETE' }).then(() => reloadCurrentTopo())
                }}
                style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #3b82f6', borderRadius: 6, padding: '8px 12px', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
              >
                📌 Remover somente deste mapa
              </button>
              <button
                onClick={() => {
                  const did = deleteNodeConfirm.device_id!
                  setDeleteNodeConfirm(null)
                  fetch(`/api/devices/${did}`, { method: 'DELETE' }).then(() => {
                    if (selectedDevId === did) setSelectedDevId(null)
                    reloadCurrentTopo()
                  })
                }}
                style={{ background: '#450a0a', color: '#fca5a5', border: '1px solid #ef4444', borderRadius: 6, padding: '8px 12px', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
              >
                ⚠️ Excluir dispositivo definitivamente
              </button>
              <button
                onClick={() => setDeleteNodeConfirm(null)}
                style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 10px', cursor: 'pointer' }}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      {deleteMapConfirm && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 90 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteMapConfirm(null) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 430, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#fca5a5' }}>🗑 Excluir Mapa "{deleteMapConfirm.name}"</strong>
            <p style={{ marginTop: 10, color: 'var(--noc-muted, #94a3b8)', lineHeight: 1.5 }}>
              Todos os nós e links posicionados neste mapa serão removidos.
            </p>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 10, padding: 8, borderRadius: 6, background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', cursor: 'pointer' }}>
              <input type="checkbox" checked={deleteMapOrphans} onChange={(e) => setDeleteMapOrphans(e.target.checked)} style={{ marginTop: 2 }} />
              <span style={{ fontSize: 11.5, lineHeight: 1.4 }}>
                Excluir também os dispositivos que estão vinculados <strong>somente</strong> a este mapa.
                <br />
                <span style={{ fontSize: 10.5, color: '#94a3b8' }}>Dispositivos associados a outros mapas nunca serão excluídos.</span>
              </span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button
                onClick={() => setDeleteMapConfirm(null)}
                style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 10px', cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  const m = deleteMapConfirm
                  const delOrphans = deleteMapOrphans
                  setDeleteMapConfirm(null)
                  fetch(`/api/maps/${m.id}?delete_orphan_devices=${delOrphans ? '1' : '0'}`, { method: 'DELETE' })
                    .then((r) => {
                      if (!r.ok) throw new Error()
                      if (activeMapId === m.id) {
                        const next = maps.find((x) => x.id !== m.id)
                        setActiveMapId(next ? next.id : null)
                      }
                      loadMaps()
                    })
                    .catch(() => window.alert('Erro ao excluir mapa'))
                }}
                style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}
              >
                Excluir Mapa
              </button>
            </div>
          </div>
        </div>
      )}
      {mapCoordTarget && (
        <CoordPickerModal
          title={`Mapa: ${mapCoordTarget.name}`}
          initialLat={mapCoordTarget.latitude}
          initialLng={mapCoordTarget.longitude}
          onPick={(lat, lng) => {
            fetch(`/api/maps/${mapCoordTarget.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ latitude: lat, longitude: lng })
            }).then(() => {
              loadMaps()
              reloadCurrentTopo()
            })
          }}
          onClose={() => setMapCoordTarget(null)}
        />
      )}
      {showReplaceModal && topo && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 90 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setShowReplaceModal(false) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 760, maxWidth: '95vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: 14, color: '#fbbf24' }}>🔄 Substituir Nó (De → Para)</strong>
              <button onClick={() => setShowReplaceModal(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 12 }}>
              O nó selecionado em <strong>Para</strong> assumirá a posição e todos os cabos conectados ao nó <strong>De</strong>. O nó anterior permanece no mapa sem ser excluído.
            </div>

            {(() => {
              const norm = (s: string) => s.toLowerCase().replace(/[-_\s]+/g, '')
              const matchesSearch = (haystack: string, rawQuery: string) => {
                const q = rawQuery.trim().toLowerCase()
                if (!q) return true
                if (haystack.toLowerCase().includes(q)) return true
                const nq = norm(q)
                return nq.length > 0 && norm(haystack).includes(nq)
              }
              const describeNode = (nd: MapNode) => {
                const kindLabel: Record<string, string> = {
                  device: 'Device',
                  submap: 'Submapa',
                  static: 'Estático',
                  network: 'Network',
                  hub: 'Hub',
                  image: 'Imagem',
                  cable_chart: 'Gráfico'
                }
                const title = nd.device?.name || nd.target_map_name || nd.custom_label || `${kindLabel[nd.node_kind] || nd.node_kind} #${nd.id}`
                const extraLabel = nd.custom_label && !nd.custom_label.includes('[NetMap.') && nd.custom_label !== title ? nd.custom_label : ''
                const sub = nd.device?.primary_ip || extraLabel || (nd.node_kind === 'submap' ? 'Submapa' : nd.node_kind)
                const cables = topo.links.filter((lk) => lk.src_node_id === nd.id || lk.dst_node_id === nd.id).length
                const searchText = [nd.device?.name, nd.target_map_name, nd.custom_label, nd.device?.primary_ip, nd.notes, kindLabel[nd.node_kind], nd.node_kind, `#${nd.id}`].filter(Boolean).join(' ')
                return { kind: kindLabel[nd.node_kind] || nd.node_kind, title, sub, cables, searchText }
              }
              const fromList = topo.nodes.filter((nd) => matchesSearch(describeNode(nd).searchText, replaceFromSearch))

              const existingSubmapIds = new Set(topo.nodes.filter((nd) => nd.node_kind === 'submap' && nd.target_map_id).map((nd) => Number(nd.target_map_id)))
              const existingDeviceIds = new Set(topo.nodes.filter((nd) => nd.device_id).map((nd) => Number(nd.device_id)))

              type ReplaceTargetItem = {
                key: string
                title: string
                sub: string
                kind: string
                badgeColor?: string
                searchText: string
              }
              const toItems: ReplaceTargetItem[] = [
                ...topo.nodes
                  .filter((nd) => nd.id !== replaceFromId)
                  .map((nd) => {
                    const d = describeNode(nd)
                    return {
                      key: `node:${nd.id}`,
                      title: d.title,
                      sub: `${d.sub} · ${d.cables} cabo(s)`,
                      kind: d.kind,
                      searchText: d.searchText
                    }
                  }),
                ...maps
                  .filter((m) => m.id !== activeMapId && !existingSubmapIds.has(m.id))
                  .map((m) => ({
                    key: `map:${m.id}`,
                    title: m.name,
                    sub: 'Inserir mapa como submapa neste ponto',
                    kind: 'Mapa',
                    badgeColor: '#0284c7',
                    searchText: `${m.name} submapa mapa #${m.id}`
                  })),
                ...allDevices
                  .filter((dv) => !existingDeviceIds.has(dv.id))
                  .map((dv) => ({
                    key: `device:${dv.id}`,
                    title: dv.name,
                    sub: `${dv.primary_ip || dv.device_type} · Inserir do inventário`,
                    kind: 'Device',
                    badgeColor: '#059669',
                    searchText: `${dv.name} ${dv.primary_ip} ${dv.device_type} device`
                  }))
              ].filter((item) => matchesSearch(item.searchText, replaceToSearch))

              return (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 12, alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontWeight: 700, fontSize: 11.5, color: '#fca5a5' }}>DE (Nó Atual)</div>
                    <input
                      value={replaceFromSearch}
                      onChange={(e) => setReplaceFromSearch(e.target.value)}
                      placeholder="Filtrar nó de origem..."
                      style={{ width: '100%', boxSizing: 'border-box', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px', fontSize: 11.5 }}
                    />
                    <div style={{ height: 280, overflowY: 'auto', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {fromList.map((nd) => {
                        const d = describeNode(nd)
                        const sel = replaceFromId === nd.id
                        return (
                          <div
                            key={nd.id}
                            onClick={() => {
                              setReplaceFromId(nd.id)
                              if (replaceToId === `node:${nd.id}`) setReplaceToId('')
                            }}
                            style={{
                              padding: '6px 8px',
                              borderRadius: 5,
                              cursor: 'pointer',
                              background: sel ? 'rgba(239, 68, 68, 0.16)' : 'var(--noc-input, #0f172a)',
                              border: `1px solid ${sel ? '#ef4444' : 'transparent'}`
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                              <strong style={{ fontSize: 11.5 }}>{d.title}</strong>
                              <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: '#1e293b', color: '#94a3b8' }}>{d.kind}</span>
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)', marginTop: 2 }}>
                              {d.sub} · {d.cables} cabo(s)
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, color: '#fbbf24', paddingTop: 24 }}>
                    →
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontWeight: 700, fontSize: 11.5, color: '#86efac' }}>PARA (Nó, Submapa ou Device)</div>
                    <input
                      value={replaceToSearch}
                      onChange={(e) => setReplaceToSearch(e.target.value)}
                      placeholder="Filtrar nó, mapa ou device..."
                      style={{ width: '100%', boxSizing: 'border-box', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px', fontSize: 11.5 }}
                    />
                    <div style={{ height: 280, overflowY: 'auto', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {toItems.map((item) => {
                        const sel = replaceToId === item.key
                        return (
                          <div
                            key={item.key}
                            onClick={() => setReplaceToId(item.key)}
                            style={{
                              padding: '6px 8px',
                              borderRadius: 5,
                              cursor: 'pointer',
                              background: sel ? 'rgba(34, 197, 94, 0.16)' : 'var(--noc-input, #0f172a)',
                              border: `1px solid ${sel ? '#22c55e' : 'transparent'}`
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                              <strong style={{ fontSize: 11.5 }}>{item.title}</strong>
                              <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: item.badgeColor || '#1e293b', color: item.badgeColor ? '#fff' : '#94a3b8' }}>{item.kind}</span>
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)', marginTop: 2 }}>
                              {item.sub}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })()}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button onClick={() => setShowReplaceModal(false)} style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                Cancelar
              </button>
              <button
                disabled={!replaceFromId || !replaceToId || replaceToId === `node:${replaceFromId}`}
                onClick={() => {
                  if (!replaceFromId || !replaceToId || replaceToId === `node:${replaceFromId}`) return
                  const [kind, rawId] = replaceToId.split(':')
                  const idNum = Number(rawId)
                  const payload =
                    kind === 'map'
                      ? { target_map_id: idNum }
                      : kind === 'device'
                        ? { target_device_id: idNum }
                        : { target_node_id: idNum }
                  fetch(`/api/nodes/${replaceFromId}/replace`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                  })
                    .then((r) => {
                      if (!r.ok) throw new Error()
                      setShowReplaceModal(false)
                      reloadCurrentTopo()
                    })
                    .catch(() => window.alert('Erro ao substituir nó'))
                }}
                style={{
                  background: replaceFromId && replaceToId ? '#d97706' : '#334155',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '6px 14px',
                  fontWeight: 600,
                  cursor: replaceFromId && replaceToId ? 'pointer' : 'not-allowed'
                }}
              >
                🔄 Confirmar Substituição
              </button>
            </div>
          </div>
        </div>
      )}
      {showCableChartModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 85 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setShowCableChartModal(false) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 18, width: 420, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#67e8f9' }}>📈 Adicionar Card Gráfico de Cabo</strong>
            <div style={{ marginTop: 12 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Cabo / Link ou LAG do Mapa</label>
              <select
                value={cableChartPick}
                onChange={(e) => setCableChartPick(e.target.value)}
                style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
              >
                <option value="">Selecione um cabo ou LAG...</option>
                {(topo?.lags || []).map((lg) => (
                  <option key={`lag:${lg.id}`} value={`lag:${lg.id}`}>
                    [LAG/ECMP] {lg.name}
                  </option>
                ))}
                {(topo?.links || []).map((lk) => {
                  const sn = topo?.nodes.find((nd) => nd.id === lk.src_node_id)
                  const dn = topo?.nodes.find((nd) => nd.id === lk.dst_node_id)
                  const sName = sn?.device?.name || sn?.custom_label || `#${lk.src_node_id}`
                  const dName = dn?.device?.name || dn?.custom_label || `#${lk.dst_node_id}`
                  const cId = lk.cable_id || lk.id
                  return (
                    <option key={`cable:${cId}`} value={`cable:${cId}`}>
                      {sName} ↔ {dName} ({lk.src_if_name || `Cabo #${cId}`})
                    </option>
                  )
                })}
              </select>
            </div>
            <div style={{ marginTop: 10 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Título no Card (opcional)</label>
              <input
                value={cableChartLabel}
                onChange={(e) => setCableChartLabel(e.target.value)}
                placeholder="Ex: Link Principal PTT-SP"
                style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginTop: 10 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Janela do Gráfico</label>
              <select
                value={cableChartHours}
                onChange={(e) => setCableChartHours(Number(e.target.value) || 6)}
                style={{ width: '100%', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
              >
                <option value={1}>1 hora</option>
                <option value={6}>6 horas</option>
                <option value={24}>24 horas</option>
                <option value={168}>7 dias</option>
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button onClick={() => setShowCableChartModal(false)} style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 10px', cursor: 'pointer' }}>
                Cancelar
              </button>
              <button
                disabled={!cableChartPick}
                onClick={() => {
                  if (!cableChartPick || activeMapId == null) return
                  const [kind, rawId] = cableChartPick.split(':')
                  const idNum = Number(rawId)
                  if (!idNum) return
                  fetch(`/api/maps/${activeMapId}/nodes`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      node_kind: 'cable_chart',
                      cable_id: kind === 'cable' ? idNum : null,
                      lag_id: kind === 'lag' ? idNum : null,
                      chart_hours: cableChartHours,
                      width: 290,
                      height: 150,
                      layer_id: activeLayerId,
                      custom_label: cableChartLabel.trim(),
                      x: addCoords.x,
                      y: addCoords.y
                    })
                  })
                    .then((r) => r.json())
                    .then((created) => {
                      setShowCableChartModal(false)
                      reloadCurrentTopo()
                      if (created?.id) {
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(created.id)
                      }
                    })
                }}
                style={{ background: cableChartPick ? '#0891b2' : '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: cableChartPick ? 'pointer' : 'not-allowed' }}
              >
                Inserir Card no Mapa
              </button>
            </div>
          </div>
        </div>
      )}
      {showImageModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 80
          }}
        >
          <div
            style={{
              width: 520,
              maxWidth: '94vw',
              background: 'var(--noc-panel, #0b1220)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 10,
              padding: 16,
              color: 'var(--noc-text, #e2e8f0)',
              fontSize: 12,
              boxShadow: '0 20px 50px rgba(0,0,0,0.6)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <strong style={{ fontSize: 14, color: '#f9a8d4' }}>Adicionar Imagem ao Mapa</strong>
              <button onClick={() => setShowImageModal(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>
                ✕
              </button>
            </div>

            <ImageGalleryPicker
              selectedImageId={imgModalSelected?.id ?? null}
              onSelect={(img) => setImgModalSelected(img)}
            />

            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Legenda abaixo da imagem (opcional)</label>
                <input
                  value={imgModalLabel}
                  onChange={(e) => setImgModalLabel(e.target.value)}
                  placeholder="Deixe vazio para exibir apenas a imagem"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    background: 'var(--noc-input, #0f172a)',
                    color: 'var(--noc-text, #e2e8f0)',
                    border: '1px solid var(--noc-border, #334155)',
                    borderRadius: 6,
                    padding: '6px 8px',
                    fontSize: 12
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={imgModalBorder} onChange={(e) => setImgModalBorder(e.target.checked)} />
                  <span>Exibir borda / moldura</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={imgModalLockAspect} onChange={(e) => setImgModalLockAspect(e.target.checked)} />
                  <span>Manter proporção ao redimensionar</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button
                onClick={() => setShowImageModal(false)}
                style={{ background: 'transparent', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 10px', cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                disabled={!imgModalSelected}
                onClick={() => {
                  if (!imgModalSelected || activeMapId == null) return
                  const natW = imgModalSelected.width || 160
                  const natH = imgModalSelected.height || 120
                  const initW = Math.min(260, Math.max(80, natW))
                  const initH = Math.max(24, Math.round((initW * natH) / Math.max(1, natW)))
                  fetch(`/api/maps/${activeMapId}/nodes`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      node_kind: 'image',
                      image_id: imgModalSelected.id,
                      width: initW,
                      height: initH,
                      show_border: imgModalBorder,
                      lock_aspect: imgModalLockAspect,
                      layer_id: activeLayerId,
                      custom_label: imgModalLabel.trim(),
                      x: addCoords.x,
                      y: addCoords.y
                    })
                  })
                    .then((r) => r.json())
                    .then((created) => {
                      setShowImageModal(false)
                      reloadCurrentTopo()
                      if (created?.id) {
                        setSelectedDevId(null)
                        setSelectedLinkId(null)
                        setSelectedNodeId(created.id)
                      }
                    })
                }}
                style={{
                  background: imgModalSelected ? '#db2777' : '#334155',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '6px 12px',
                  fontWeight: 600,
                  cursor: imgModalSelected ? 'pointer' : 'not-allowed'
                }}
              >
                Inserir Imagem
              </button>
            </div>
          </div>
        </div>
      )}
      {showZabbixImport && (
        <ZabbixImportModal
          maps={maps.map((m) => ({ id: m.id, name: m.name }))}
          onClose={() => setShowZabbixImport(false)}
          onCompleted={() => {
            loadMaps(true)
            reloadCurrentTopo()
          }}
        />
      )}
      {showAlerts && <AlertsModal onClose={() => setShowAlerts(false)} />}
      {importWizard && (
        <ImportWizardModal
          fileName={importWizard.fileName}
          token={importWizard.token}
          analysis={importWizard.analysis}
          onClose={() => setImportWizard(null)}
          onCompleted={(data) => {
            setImportWizard(null)
            setImportMsg(
              `Importado: ${data.maps || 0} mapas, ${data.devices_new || 0} devices novos (${data.devices_reused || 0} reutilizados), ${data.links || 0} links`
            )
            loadMaps(true)
            reloadCurrentTopo()
          }}
        />
      )}
      {attachLagTarget && activeMapId != null && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 130
          }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setAttachLagTarget(null) }}
        >
          <div
            style={{
              background: t.panelBg,
              border: `1px solid ${t.border}`,
              borderRadius: 12,
              padding: 18,
              width: 540,
              maxWidth: '95vw',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              color: t.text,
              fontSize: 12
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 14, color: '#c084fc' }}>🔗 Conectar LAG Existente</strong>
              <button onClick={() => setAttachLagTarget(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
            </div>
            <div style={{ fontSize: 11, color: t.muted, marginBottom: 8 }}>
              Selecione o LAG para inserir automaticamente todos os cabos do conjunto entre as duas pontas selecionadas.
            </div>
            <input
              value={lagSearch}
              onChange={(e) => setLagSearch(e.target.value)}
              placeholder="Filtrar LAG por nome, interface, dispositivo ou mapa..."
              style={{
                background: t.inputBg,
                color: t.text,
                border: `1px solid ${t.border}`,
                borderRadius: 6,
                padding: '6px 10px',
                fontSize: 12,
                marginBottom: 10
              }}
            />
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {availableLags
                .filter((lg) => {
                  const q = lagSearch.trim().toLowerCase()
                  if (!q) return true
                  return `${lg.name} ${lg.if_name} ${lg.master_name} ${lg.map_name} ${lg.cables.map((c) => `${c.src_if_name} ${c.dst_if_name}`).join(' ')}`
                    .toLowerCase()
                    .includes(q)
                })
                .map((lg) => (
                  <button
                    key={lg.id}
                    onClick={() => {
                      fetch(`/api/maps/${activeMapId}/lags/attach`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          lag_id: lg.id,
                          src_node_id: attachLagTarget.srcNodeId,
                          dst_node_id: attachLagTarget.dstNodeId,
                          layer_id: activeLayerId
                        })
                      })
                        .then((r) => r.json())
                        .then((res) => {
                          setAttachLagTarget(null)
                          setSelectedLinkId(null)
                          setSelectedDevId(null)
                          setSelectedNodeId(null)
                          setSelectedLagId(lg.id)
                          reloadCurrentTopo()
                          if (res?.count) {
                            setImportMsg(`🔗 LAG "${lg.name}" inserido com ${res.count} cabo(s)!`)
                            setTimeout(() => setImportMsg(null), 3500)
                          }
                        })
                    }}
                    style={{
                      textAlign: 'left',
                      background: t.inputBg,
                      color: t.text,
                      border: `1px solid ${lg.score >= 10 ? '#a855f7' : t.border}`,
                      borderRadius: 8,
                      padding: '8px 10px',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ color: '#e9d5ff' }}>
                        <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: lg.color || '#a855f7', marginRight: 6 }} />
                        {lg.name} {lg.if_name ? `(${lg.if_name})` : ''}
                      </strong>
                      <span style={{ fontSize: 10.5, color: lg.score >= 10 ? '#fde047' : '#93c5fd', fontWeight: 600 }}>
                        {lg.score >= 10 ? '⭐ Sugerido · ' : ''}{lg.cables.length} cabo(s)
                      </span>
                    </div>
                    <div style={{ fontSize: 10.5, color: t.muted, marginTop: 3 }}>
                      {lg.master_name ? `Master: ${lg.master_name} • ` : ''}Origem: {lg.map_name || '—'}
                    </div>
                    <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                      {lg.cables.map((c) => `${c.src_if_name || `#${c.cable_id}`}${c.dst_if_name ? ` → ${c.dst_if_name}` : ''}`).join('  |  ')}
                    </div>
                  </button>
                ))}
              {availableLags.length === 0 && (
                <div style={{ padding: 16, textAlign: 'center', color: t.muted }}>Nenhum LAG cadastrado ainda no sistema.</div>
              )}
            </div>
          </div>
        </div>
      )}
      {showDevicesModal && (
        <DevicesModal
          canWrite={canEditActiveMap}
          canAccessVault={currentUser.is_superuser || currentUser.can_access_vault}
          onClose={() => setShowDevicesModal(false)}
          onEditDevice={(devId) => {
            setSelectedLinkId(null)
            setSelectedNodeId(null)
            setSelectedLagId(null)
            setSelectedDevId(devId)
          }}
          onOpenMerge={() => {
            fetch('/api/devices')
              .then((r) => r.json())
              .then((list: Device[]) => {
                setAllDevices(list)
                if (list.length > 0) {
                  setMergeDeviceTarget({ id: list[0].id, name: list[0].name, primary_ip: list[0].primary_ip })
                }
              })
              .catch(() => {})
          }}
          onOpenSSH={(id, name) => openSshSession(id, name)}
          onOpenWinbox={capabilities.winbox_web ? (id, name, ip) => setWinboxTarget({ id, name, ip }) : undefined}
          onOpenBrowser={capabilities.browser_web ? (id, name, ip) => setBrowserTarget({ id, name, ip }) : undefined}
          onChanged={reloadCurrentTopo}
        />
      )}
      {showOutagesModal && (
        <OutagesModal
          onClose={() => setShowOutagesModal(false)}
          onSelectDevice={(devId) => {
            setSelectedLinkId(null)
            setSelectedNodeId(null)
            setSelectedLagId(null)
            setSelectedDevId(devId)
          }}
        />
      )}
      {showDeviceTypes && <DeviceTypesModal types={deviceTypes} onChanged={loadDeviceTypes} onClose={() => setShowDeviceTypes(false)} />}
      {showTools && <ToolsModal deviceTypes={deviceTypes} onClose={() => setShowTools(false)} />}
      {showTenants && (
        <TenantsModal
          tenants={tenants}
          maps={maps}
          onChanged={() => {
            loadTenants()
            loadMaps()
          }}
          onClose={() => setShowTenants(false)}
        />
      )}
      {showSettings && <SettingsModal settings={settings} onSaved={(next) => setSettings(next)} onClose={() => setShowSettings(false)} />}
      {mergeDeviceTarget && (
        <MergeDevicesModal
          primaryDevice={mergeDeviceTarget}
          allDevices={allDevices.map((d) => ({ id: d.id, name: d.name, primary_ip: d.primary_ip }))}
          onMerged={() => {
            reloadCurrentTopo()
            fetch('/api/devices')
              .then((r) => r.json())
              .then((list: Device[]) => setAllDevices(list))
              .catch(() => {})
          }}
          onClose={() => setMergeDeviceTarget(null)}
        />
      )}
      {sshSessions.length > 0 && (
        <SshTerminalModal
          username={currentUser.username}
          sessions={sshSessions}
          activeKey={activeSshKey}
          onSelectSession={setActiveSshKey}
          onCloseSession={(key) => {
            setSshSessions((prev) => {
              const next = prev.filter((s) => s.key !== key)
              if (activeSshKey === key && next.length > 0) {
                setActiveSshKey(next[next.length - 1].key)
              }
              return next
            })
          }}
          onCloseAll={() => setSshSessions([])}
        />
      )}
      {winboxTarget && (
        <WinboxModal
          deviceId={winboxTarget.id}
          deviceName={winboxTarget.name}
          deviceIp={winboxTarget.ip}
          onClose={() => setWinboxTarget(null)}
        />
      )}
      {browserTarget && (
        <BrowserModal
          deviceId={browserTarget.id}
          deviceName={browserTarget.name}
          deviceIp={browserTarget.ip}
          onClose={() => setBrowserTarget(null)}
        />
      )}
      {rdpTarget && (
        <RdpModal
          deviceId={rdpTarget.id}
          deviceName={rdpTarget.name}
          deviceIp={rdpTarget.ip}
          onClose={() => setRdpTarget(null)}
        />
      )}
      {chartTarget && <ChartModal type={chartTarget.type} id={chartTarget.id} title={chartTarget.title} childrenLinks={chartTarget.childrenLinks} onClose={() => setChartTarget(null)} />}
      {showUsersModal && currentUser.is_superuser && (
        <UsersModal currentUser={currentUser} tenants={tenants} onClose={() => setShowUsersModal(false)} />
      )}
      {showAbout && <AboutModal onClose={() => setShowAbout(false)} />}
      {showProbesModal && (
        <ProbesModal
          onClose={() => setShowProbesModal(false)}
          onChanged={reloadCurrentTopo}
        />
      )}
      {snmpWalkTarget && (
        <SnmpWalkModal
          deviceId={snmpWalkTarget.id}
          deviceName={snmpWalkTarget.name}
          deviceIp={snmpWalkTarget.ip}
          onClose={() => setSnmpWalkTarget(null)}
          onServiceCreated={reloadCurrentTopo}
        />
      )}
      {bgpScanTarget && (
        <BgpPeersModal
          deviceId={bgpScanTarget.id}
          deviceName={bgpScanTarget.name}
          deviceIp={bgpScanTarget.ip}
          onClose={() => setBgpScanTarget(null)}
          onCreated={reloadCurrentTopo}
        />
      )}
      {onuScanTarget && (
        <OnuScanModal
          deviceId={onuScanTarget.id}
          deviceName={onuScanTarget.name}
          deviceIp={onuScanTarget.ip}
          onClose={() => setOnuScanTarget(null)}
          onCreated={reloadCurrentTopo}
        />
      )}
      {mapAlertsTarget && (
        <MapAlertsModal
          mapId={mapAlertsTarget.id}
          mapName={mapAlertsTarget.name}
          onClose={() => setMapAlertsTarget(null)}
          onSaved={() => {
            loadMaps()
            reloadCurrentTopo()
          }}
        />
      )}
      {showUserProfile && currentUser && (
        <UserProfileModal
          user={currentUser}
          tenants={tenants}
          onClose={() => setShowUserProfile(false)}
        />
      )}
      {showTerminalSessions && (
        <TerminalSessionsModal
          canDelete={currentUser.is_superuser || canEditActiveMap}
          onClose={() => setShowTerminalSessions(false)}
        />
      )}
      {showCatalogModal && (
        <CatalogModal
          canWrite={canEditActiveMap}
          onClose={() => setShowCatalogModal(false)}
        />
      )}
      {showIpamModal && (
        <IpamModal
          canWrite={canEditActiveMap}
          onOpenDevice={(devId) => {
            setSelectedLinkId(null)
            setSelectedNodeId(null)
            setSelectedLagId(null)
            setSelectedDevId(devId)
          }}
          onClose={() => setShowIpamModal(false)}
        />
      )}
      {soundToast && (
        <div
          style={{
            position: 'fixed',
            bottom: 18,
            right: 18,
            zIndex: 1900,
            padding: '10px 14px',
            borderRadius: 8,
            background: soundToast.kind === 'down' ? '#450a0a' : '#052e16',
            color: soundToast.kind === 'down' ? '#fecaca' : '#bbf7d0',
            border: `1px solid ${soundToast.kind === 'down' ? '#dc2626' : '#16a34a'}`,
            fontSize: 12.5,
            fontWeight: 600,
            boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
          }}
        >
          {soundToast.text}
        </div>
      )}
    </div>
  )
}

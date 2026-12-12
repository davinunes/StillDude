import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { DeviceTypeCfg } from './DeviceTypesModal'

export interface GeoNode {
  id: number
  node_kind: 'device' | 'submap' | 'static' | 'network' | 'hub' | 'image' | 'cable_chart'
  target_map_id?: number | null
  target_map_name?: string
  target_map_lat?: number | null
  target_map_lng?: number | null
  target_map_down_count?: number
  latitude?: number | null
  longitude?: number | null
  device_type?: string
  custom_label: string
  layer_id?: number | null
  device?: {
    id: number
    name: string
    primary_ip: string
    device_type: string
    status: string
    latency_ms: number
    latitude?: number | null
    longitude?: number | null
  }
}

export interface GeoLink {
  id: number
  src_node_id: number
  dst_node_id: number
  src_if_name: string
  src_if_label?: string
  dst_if_name: string
  dst_if_label?: string
  link_type?: string
  speed_mbps: number
  rx_bps: number
  tx_bps: number
  oper_status?: string
  lag_id?: number | null
  lag_name?: string
  lag_color?: string
  layer_id?: number | null
}

export interface GeoLag {
  id: number
  name: string
  group_mode?: 'lag' | 'ecmp'
  color: string
  if_index: number
  if_name: string
  rx_bps: number
  tx_bps: number
}

function fmtBps(bps: number): string {
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(1)}G`
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)}M`
  if (bps >= 1_000) return `${Math.round(bps / 1_000)}K`
  return `${Math.round(bps)}`
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function offsetLine(a: [number, number], b: [number, number], offsetIdx: number): [number, number][] {
  if (offsetIdx === 0) return [a, b]
  const dx = b[1] - a[1]
  const dy = b[0] - a[0]
  const len = Math.hypot(dx, dy) || 1
  // Pequeno deslocamento perpendicular proporcional ao comprimento (ou mínimo visível)
  const shift = Math.min(0.0025, Math.max(0.00018, len * 0.04)) * offsetIdx
  const ox = (-dy / len) * shift
  const oy = (dx / len) * shift
  const mid: [number, number] = [(a[0] + b[0]) / 2 + oy, (a[1] + b[1]) / 2 + ox]
  return [a, mid, b]
}

function buildNodeSvg(
  isSub: boolean,
  shape: string,
  strokeCol: string,
  iconImage?: string,
  isUp?: boolean
): string {
  if (isSub) {
    return `<svg width="38" height="28" viewBox="-30 -20 60 36" style="overflow:visible;filter:drop-shadow(0 2px 5px rgba(0,0,0,0.85));">
      <path d="M -20 9 C -27 9 -30 2 -27 -4 C -24 -10 -18 -11 -13 -9 C -10 -18 3 -19 10 -12 C 17 -15 25 -10 25 -3 C 30 0 29 9 21 9 Z" fill="#1e1b4b" stroke="#818cf8" stroke-width="2.4" />
    </svg>`
  }
  let shapeEl = `<circle r="17" fill="#0f172a" stroke="${strokeCol}" stroke-width="2.6" />`
  if (shape === 'rounded') {
    shapeEl = `<rect x="-17" y="-17" width="34" height="34" rx="7" fill="#0f172a" stroke="${strokeCol}" stroke-width="2.6" />`
  } else if (shape === 'hexagon') {
    shapeEl = `<polygon points="0,-19 19,-9.5 19,9.5 0,19 -19,9.5 -19,-9.5" fill="#0f172a" stroke="${strokeCol}" stroke-width="2.6" />`
  } else if (shape === 'hexagon_h') {
    shapeEl = `<polygon points="-21,0 -11.5,-16 11.5,-16 21,0 11.5,16 -11.5,16" fill="#0f172a" stroke="${strokeCol}" stroke-width="2.6" />`
  } else if (shape === 'diamond') {
    shapeEl = `<polygon points="0,-19 19,0 0,19 -19,0" fill="#0f172a" stroke="${strokeCol}" stroke-width="2.6" />`
  }
  const imgEl = iconImage
    ? `<image href="${escHtml(iconImage)}" x="-11" y="-11" width="22" height="22" />`
    : ''
  const dotEl = isUp
    ? `<circle cx="13" cy="-13" r="3.8" fill="#22c55e" stroke="#0f172a" stroke-width="1.2" />`
    : ''
  return `<svg width="36" height="36" viewBox="-23 -23 46 46" style="overflow:visible;filter:drop-shadow(0 2px 5px rgba(0,0,0,0.85));">
    ${shapeEl}${imgEl}${dotEl}
  </svg>`
}

export function GeoMapView({
  mapId,
  mapLat,
  mapLng,
  nodes,
  links,
  lags,
  deviceTypes,
  linkAppearance,
  lagDisplayMode,
  onSelectDevice,
  onSelectNode,
  onSelectLink,
  onSelectLag,
  onOpenSubmap,
}: {
  mapId: number
  mapLat?: number | null
  mapLng?: number | null
  nodes: GeoNode[]
  links: GeoLink[]
  lags: GeoLag[]
  deviceTypes: DeviceTypeCfg[]
  linkAppearance: 'standard' | 'animated_heat'
  lagDisplayMode: 'individual' | 'unified' | 'aura'
  onSelectDevice: (devId: number) => void
  onSelectNode: (nodeId: number) => void
  onSelectLink: (linkId: number) => void
  onSelectLag: (lagId: number) => void
  onOpenSubmap: (targetMapId: number) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerGroupRef = useRef<L.LayerGroup | null>(null)
  const fittedMapIdRef = useRef<number | null>(null)

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const initLat = mapLat != null ? mapLat : -15.7942
    const initLng = mapLng != null ? mapLng : -47.8822
    const map = L.map(containerRef.current, {
      center: [initLat, initLng],
      zoom: 12,
      zoomControl: false,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(map)

    // Camadas Base do Google (sem API Key) + Trânsito (Overlay)
    const subdomains = ['0', '1', '2', '3']
    const hybrid = L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      subdomains,
      maxZoom: 21,
      attribution: 'Google Híbrido',
    })
    const satellite = L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
      subdomains,
      maxZoom: 21,
      attribution: 'Google Satélite',
    })
    const streets = L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      subdomains,
      maxZoom: 21,
      attribution: 'Google Ruas',
    })
    const terrain = L.tileLayer('https://mt{s}.google.com/vt/lyrs=p&x={x}&y={y}&z={z}', {
      subdomains,
      maxZoom: 21,
      attribution: 'Google Relevo',
    })
    const traffic = L.tileLayer('https://mt{s}.google.com/vt/lyrs=h,traffic&x={x}&y={y}&z={z}', {
      subdomains,
      maxZoom: 21,
      opacity: 0.85,
      attribution: 'Google Trânsito',
    })

    const baseMaps: Record<string, L.TileLayer> = {
      '🛰️ Híbrido': hybrid,
      '🌍 Satélite': satellite,
      '🗺️ Ruas': streets,
      '⛰️ Relevo': terrain,
    }
    const savedLayer = localStorage.getItem('noc_geo_base_layer') || '🛰️ Híbrido'
    ;(baseMaps[savedLayer] || hybrid).addTo(map)

    L.control.layers(baseMaps, { '🚦 Trânsito': traffic }, { position: 'topright' }).addTo(map)
    map.on('baselayerchange', (ev: L.LayersControlEvent) => {
      localStorage.setItem('noc_geo_base_layer', ev.name)
    })

    const lg = L.layerGroup().addTo(map)
    mapRef.current = map
    layerGroupRef.current = lg

    return () => {
      map.remove()
      mapRef.current = null
      layerGroupRef.current = null
    }
  }, [])

  // Atualiza marcadores, links e LAGs mantendo o mapa não-editável
  useEffect(() => {
    const map = mapRef.current
    const lg = layerGroupRef.current
    if (!map || !lg) return

    lg.clearLayers()

    const coordByNodeId = new Map<number, [number, number]>()
    const boundsPts: [number, number][] = []

    for (const n of nodes) {
      let lat: number | null | undefined
      let lng: number | null | undefined
      if (n.node_kind === 'device' && n.device) {
        lat = n.device.latitude
        lng = n.device.longitude
      } else if (n.node_kind === 'submap') {
        lat = n.target_map_lat
        lng = n.target_map_lng
      } else if (n.node_kind === 'hub' || n.node_kind === 'static') {
        lat = n.latitude
        lng = n.longitude
      }
      if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) continue
      coordByNodeId.set(n.id, [lat, lng])
      boundsPts.push([lat, lng])
    }

    // Agrupa pares de nós para distribuir linhas paralelas (evita sobreposição)
    const pairCounts = new Map<string, number>()
    const pairSeen = new Map<string, number>()
    for (const l of links) {
      if (lagDisplayMode === 'unified' && l.lag_id) continue
      if (!coordByNodeId.has(l.src_node_id) || !coordByNodeId.has(l.dst_node_id)) continue
      const k = l.src_node_id <= l.dst_node_id ? `${l.src_node_id}-${l.dst_node_id}` : `${l.dst_node_id}-${l.src_node_id}`
      pairCounts.set(k, (pairCounts.get(k) || 0) + 1)
    }

    // Desenha LAGs unificados (quando modo = 'unified')
    if (lagDisplayMode === 'unified') {
      const linksByLag = new Map<number, GeoLink[]>()
      for (const l of links) {
        if (!l.lag_id) continue
        const arr = linksByLag.get(l.lag_id) || []
        arr.push(l)
        linksByLag.set(l.lag_id, arr)
      }
      linksByLag.forEach((members, lagId) => {
        const lagObj = lags.find((g) => g.id === lagId)
        const first = members[0]
        const a = coordByNodeId.get(first.src_node_id)
        const b = coordByNodeId.get(first.dst_node_id)
        if (!a || !b || !lagObj) return

        const isEcmp = lagObj.group_mode === 'ecmp'
        const rxSum = !isEcmp && (lagObj.if_index > 0 || lagObj.rx_bps > 0) ? lagObj.rx_bps : members.reduce((s, m) => s + m.rx_bps, 0)
        const txSum = !isEcmp && (lagObj.if_index > 0 || lagObj.tx_bps > 0) ? lagObj.tx_bps : members.reduce((s, m) => s + m.tx_bps, 0)
        const hasTraffic = rxSum > 0 || txSum > 0
        const col = lagObj.color || '#a855f7'

        members.forEach((_, idx) => {
          const delta = idx - (members.length - 1) / 2
          const pts = offsetLine(a, b, delta * 0.7)
          const poly = L.polyline(pts, { color: col, weight: 3.2, opacity: 0.92 }).addTo(lg)
          poly.bindTooltip(`[${isEcmp ? 'ECMP' : 'LAG'}] ${lagObj.name} (${members.length} cabos) | ▼${fmtBps(rxSum)} ▲${fmtBps(txSum)}`, { sticky: true })
          poly.on('click', () => onSelectLag(lagObj.id))
          if (linkAppearance === 'animated_heat' && hasTraffic) {
            L.polyline(pts, { color: '#e9d5ff', weight: 1.8, opacity: 0.75, dashArray: '6 6', className: 'stilldude-geo-flow', interactive: false }).addTo(lg)
          }
        })
      })
    }

    // Desenha os links individuais
    for (const l of links) {
      if (lagDisplayMode === 'unified' && l.lag_id) continue
      const a = coordByNodeId.get(l.src_node_id)
      const b = coordByNodeId.get(l.dst_node_id)
      if (!a || !b) continue

      const k = l.src_node_id <= l.dst_node_id ? `${l.src_node_id}-${l.dst_node_id}` : `${l.dst_node_id}-${l.src_node_id}`
      const total = pairCounts.get(k) || 1
      const idx = pairSeen.get(k) || 0
      pairSeen.set(k, idx + 1)
      const sign = l.src_node_id <= l.dst_node_id ? 1 : -1
      const pts = offsetLine(a, b, (idx - (total - 1) / 2) * sign)

      const hasTraffic = l.rx_bps > 0 || l.tx_bps > 0
      const utilRatio = Math.max(l.rx_bps, l.tx_bps) / (Math.max(1, l.speed_mbps) * 1_000_000)
      const heatCol = utilRatio >= 0.85 ? '#ef4444' : utilRatio >= 0.6 ? '#f59e0b' : utilRatio >= 0.25 ? '#22c55e' : '#38bdf8'
      const color =
        l.oper_status === 'down'
          ? '#ef4444'
          : linkAppearance === 'animated_heat' && hasTraffic
            ? heatCol
            : l.lag_id
              ? (l.lag_color || '#a855f7')
              : hasTraffic
                ? '#0284c7'
                : '#64748b'

      const line = L.polyline(pts, {
        color,
        weight: l.lag_id ? 4 : 3.2,
        opacity: 0.92,
        dashArray: l.link_type === 'wireless' ? '7 4' : undefined,
      }).addTo(lg)

      const srcIf = (l.src_if_label || l.src_if_name || '').trim()
      const dstIf = (l.dst_if_label || l.dst_if_name || '').trim()
      const lagPrefix = l.lag_id ? `[LAG ${l.lag_name || ''}] ` : ''
      const tip = `${lagPrefix}${srcIf || 'Orig'} ↔ ${dstIf || 'Dest'} | ▼${fmtBps(l.rx_bps)} ▲${fmtBps(l.tx_bps)}`
      line.bindTooltip(tip, { sticky: true })
      line.on('click', () => onSelectLink(l.id))

      if (linkAppearance === 'animated_heat' && hasTraffic && l.oper_status !== 'down') {
        L.polyline(pts, {
          color: '#ffffff',
          weight: 1.8,
          opacity: 0.6,
          dashArray: '6 6',
          className: 'stilldude-geo-flow',
          interactive: false,
        }).addTo(lg)
      }
    }

    // Desenha os nós com os mesmos shapes da topologia
    for (const n of nodes) {
      const pos = coordByNodeId.get(n.id)
      if (!pos) continue
      const isSub = n.node_kind === 'submap'
      const isHub = n.node_kind === 'hub'
      const subHasDown = isSub && (n.target_map_down_count || 0) > 0
      const rawLabel = (n.custom_label || '').trim()
      const label = isSub
        ? (!rawLabel || rawLabel.includes('[NetMap.') ? (n.target_map_name || 'Submapa') : rawLabel)
        : isHub
          ? (rawLabel || 'Hub / Bridge')
          : (rawLabel || n.device?.name || 'Device')

      const dt = n.device
        ? deviceTypes.find((d) => d.slug === n.device!.device_type)
        : isHub && n.device_type
          ? deviceTypes.find((d) => d.slug === n.device_type)
          : undefined
      const shape = dt?.shape || (isHub ? 'rounded' : 'circle')
      const strokeCol = subHasDown
        ? '#ef4444'
        : isHub
          ? (dt?.color || '#64748b')
          : n.device?.status === 'up'
            ? (dt?.color || '#22c55e')
            : n.device?.status === 'down'
              ? '#ef4444'
              : (dt?.color || '#38bdf8')

      const svgHtml = buildNodeSvg(isSub, shape, strokeCol, dt?.icon_image, n.device?.status === 'up')
      const neonStyle = subHasDown ? 'filter:drop-shadow(0 0 8px rgba(239,68,68,0.92));' : ''
      const icon = L.divIcon({
        className: 'stilldude-geo-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);pointer-events:auto;cursor:pointer;${neonStyle}">
          ${svgHtml}
          <div style="margin-top:2px;padding:1px 6px;border-radius:4px;background:rgba(9,13,26,0.9);border:1px solid ${subHasDown ? '#ef4444' : 'rgba(148,163,184,0.38)'};color:${subHasDown ? '#fca5a5' : '#f8fafc'};font-size:10.5px;font-weight:600;white-space:nowrap;">${escHtml(label)}${subHasDown ? ` (${n.target_map_down_count})` : ''}</div>
        </div>`,
        iconSize: [0, 0],
      })

      const marker = L.marker(pos, { icon, draggable: false }).addTo(lg)
      marker.on('click', () => {
        if (isSub || isHub) onSelectNode(n.id)
        else if (n.device) onSelectDevice(n.device.id)
      })
      if (isSub && n.target_map_id) {
        marker.on('dblclick', () => onOpenSubmap(n.target_map_id!))
      }
    }

    if (fittedMapIdRef.current !== mapId) {
      fittedMapIdRef.current = mapId
      if (boundsPts.length > 0) {
        map.fitBounds(L.latLngBounds(boundsPts), { padding: [55, 55], maxZoom: 16 })
      } else if (mapLat != null && mapLng != null) {
        map.setView([mapLat, mapLng], 13)
      }
    }
  }, [mapId, mapLat, mapLng, nodes, links, lags, deviceTypes, linkAppearance, lagDisplayMode])

  const geoCount = nodes.filter((n) =>
    n.node_kind === 'device'
      ? n.device?.latitude != null && n.device?.longitude != null
      : n.node_kind === 'submap'
        ? n.target_map_lat != null && n.target_map_lng != null
        : n.node_kind === 'hub' || n.node_kind === 'static'
          ? n.latitude != null && n.longitude != null
          : false
  ).length

  return (
    <div style={{ flex: 1, position: 'relative', height: '100%', width: '100%', isolation: 'isolate', zIndex: 1 }}>
      <style>{`.stilldude-geo-flow { animation: nocFlow 0.9s linear infinite; }`}</style>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div
        style={{
          position: 'absolute',
          bottom: 14,
          left: 12,
          zIndex: 500,
          background: 'rgba(9, 13, 26, 0.88)',
          border: '1px solid #334155',
          borderRadius: 7,
          padding: '5px 10px',
          fontSize: 11.5,
          color: geoCount > 0 ? '#93c5fd' : '#fbbf24',
          pointerEvents: 'none',
        }}
      >
        {geoCount > 0
          ? `🛰️ Camada Geográfica (Somente Leitura) • ${geoCount} elemento(s) com coordenadas`
          : '⚠️ Nenhum device ou submapa deste mapa possui Latitude/Longitude cadastrada.'}
      </div>
    </div>
  )
}

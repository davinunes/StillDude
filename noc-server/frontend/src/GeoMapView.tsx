import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface GeoNode {
  id: number
  node_kind: 'device' | 'submap' | 'static' | 'network'
  target_map_id?: number | null
  target_map_name?: string
  target_map_lat?: number | null
  target_map_lng?: number | null
  custom_label: string
  layer_id?: number | null
  device?: {
    id: number
    name: string
    primary_ip: string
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
  speed_mbps: number
  rx_bps: number
  tx_bps: number
  oper_status?: string
  layer_id?: number | null
}

function fmtBps(bps: number): string {
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(1)}G`
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)}M`
  if (bps >= 1_000) return `${Math.round(bps / 1_000)}K`
  return `${Math.round(bps)}`
}

export function GeoMapView({
  mapId,
  mapLat,
  mapLng,
  nodes,
  links,
  onSelectDevice,
  onSelectNode,
  onSelectLink,
  onOpenSubmap,
}: {
  mapId: number
  mapLat?: number | null
  mapLng?: number | null
  nodes: GeoNode[]
  links: GeoLink[]
  onSelectDevice: (devId: number) => void
  onSelectNode: (nodeId: number) => void
  onSelectLink: (linkId: number) => void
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
      zoomControl: true,
    })

    // Fundo Google Híbrido (Satélite + Ruas/Rótulos) via tiles diretos sem API Key
    L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 21,
      attribution: 'Google Hybrid',
    }).addTo(map)

    const lg = L.layerGroup().addTo(map)
    mapRef.current = map
    layerGroupRef.current = lg

    return () => {
      map.remove()
      mapRef.current = null
      layerGroupRef.current = null
    }
  }, [])

  // Atualiza marcadores e links mantendo o mapa não-editável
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
      }
      if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) continue
      coordByNodeId.set(n.id, [lat, lng])
      boundsPts.push([lat, lng])
    }

    // Desenha os links entre elementos que possuem coordenadas
    for (const l of links) {
      const a = coordByNodeId.get(l.src_node_id)
      const b = coordByNodeId.get(l.dst_node_id)
      if (!a || !b) continue
      const hasTraffic = l.rx_bps > 0 || l.tx_bps > 0
      const color = l.oper_status === 'down' ? '#ef4444' : hasTraffic ? '#22d3ee' : '#64748b'
      const line = L.polyline([a, b], { color, weight: 3.5, opacity: 0.9 }).addTo(lg)
      const srcIf = (l.src_if_label || l.src_if_name || '').trim()
      const dstIf = (l.dst_if_label || l.dst_if_name || '').trim()
      const tip = `${srcIf || 'Orig'} ↔ ${dstIf || 'Dest'} | ▼${fmtBps(l.rx_bps)} ▲${fmtBps(l.tx_bps)}`
      line.bindTooltip(tip, { sticky: true })
      line.on('click', () => onSelectLink(l.id))
    }

    // Desenha os nós posicionados nas coordenadas cadastradas
    for (const n of nodes) {
      const pos = coordByNodeId.get(n.id)
      if (!pos) continue
      const isSub = n.node_kind === 'submap'
      const label = isSub
        ? (n.custom_label || n.target_map_name || 'Submapa').trim()
        : (n.custom_label || n.device?.name || 'Device').trim()
      const dotColor = isSub
        ? '#818cf8'
        : n.device?.status === 'up'
          ? '#22c55e'
          : n.device?.status === 'down'
            ? '#ef4444'
            : '#38bdf8'

      const safeLabel = label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const icon = L.divIcon({
        className: 'stilldude-geo-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);pointer-events:auto;cursor:pointer;">
          <div style="width:16px;height:16px;border-radius:${isSub ? '4px' : '50%'};background:${dotColor};border:2px solid #090d1a;box-shadow:0 0 8px rgba(0,0,0,0.8);"></div>
          <div style="margin-top:3px;padding:1px 6px;border-radius:4px;background:rgba(9,13,26,0.88);border:1px solid rgba(148,163,184,0.35);color:#f8fafc;font-size:10.5px;font-weight:600;white-space:nowrap;">${safeLabel}</div>
        </div>`,
        iconSize: [0, 0],
      })

      const marker = L.marker(pos, { icon, draggable: false }).addTo(lg)
      marker.on('click', () => {
        if (isSub) onSelectNode(n.id)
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
  }, [mapId, mapLat, mapLng, nodes, links])

  const geoCount = nodes.filter((n) =>
    n.node_kind === 'device'
      ? n.device?.latitude != null && n.device?.longitude != null
      : n.node_kind === 'submap'
        ? n.target_map_lat != null && n.target_map_lng != null
        : false
  ).length

  return (
    <div style={{ flex: 1, position: 'relative', height: '100%', width: '100%' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div
        style={{
          position: 'absolute',
          top: 10,
          right: 12,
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

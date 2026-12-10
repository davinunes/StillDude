import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

interface Props {
  title: string
  initialLat?: number | null
  initialLng?: number | null
  onPick: (lat: number, lng: number) => void
  onClose: () => void
}

export function CoordPickerModal({ title, initialLat, initialLng, onPick, onClose }: Props) {
  const hasInit = initialLat != null && initialLng != null && !Number.isNaN(initialLat) && !Number.isNaN(initialLng)
  const [lat, setLat] = useState<number>(hasInit ? Number(initialLat) : -15.793889)
  const [lng, setLng] = useState<number>(hasInit ? Number(initialLng) : -47.882778)
  const [layerMode, setLayerMode] = useState<'roadmap' | 'hybrid'>('hybrid')

  const mapDivRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileRef = useRef<L.TileLayer | null>(null)
  const markerRef = useRef<L.Marker | null>(null)

  useEffect(() => {
    if (!mapDivRef.current) return

    const map = L.map(mapDivRef.current, {
      center: [lat, lng],
      zoom: hasInit ? 16 : 5,
      zoomControl: true
    })
    mapRef.current = map

    const tile = L.tileLayer(
      layerMode === 'hybrid'
        ? 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
        : 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
      {
        maxZoom: 21,
        attribution: 'Google Maps'
      }
    ).addTo(map)
    tileRef.current = tile

    const pinIcon = L.divIcon({
      className: '',
      html: `<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#38bdf8;border:3px solid #0f172a;transform:rotate(-45deg);box-shadow:0 3px 10px rgba(0,0,0,0.6);"></div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 22]
    })

    const marker = L.marker([lat, lng], { draggable: true, icon: pinIcon }).addTo(map)
    markerRef.current = marker

    marker.on('drag', () => {
      const p = marker.getLatLng()
      setLat(Number(p.lat.toFixed(6)))
      setLng(Number(p.lng.toFixed(6)))
    })
    marker.on('dragend', () => {
      const p = marker.getLatLng()
      setLat(Number(p.lat.toFixed(6)))
      setLng(Number(p.lng.toFixed(6)))
    })

    map.on('click', (ev: L.LeafletMouseEvent) => {
      const nLat = Number(ev.latlng.lat.toFixed(6))
      const nLng = Number(ev.latlng.lng.toFixed(6))
      marker.setLatLng([nLat, nLng])
      setLat(nLat)
      setLng(nLng)
    })

    window.setTimeout(() => map.invalidateSize(), 60)

    return () => {
      map.remove()
      mapRef.current = null
      tileRef.current = null
      markerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!mapRef.current || !tileRef.current) return
    tileRef.current.setUrl(
      layerMode === 'hybrid'
        ? 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
        : 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
    )
  }, [layerMode])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.8)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 150
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 10,
          padding: 14,
          width: 760,
          maxWidth: '95vw',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12,
          boxShadow: '0 24px 60px rgba(0,0,0,0.7)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 14, color: '#38bdf8' }}>📍 Posicionar no Mapa: {title}</strong>
            <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 2 }}>
              Arraste o marcador ou clique no mapa para atualizar as coordenadas. Depois clique em Salvar nas propriedades.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => setLayerMode((m) => (m === 'hybrid' ? 'roadmap' : 'hybrid'))}
              style={{
                background: 'var(--noc-input, #0f172a)',
                color: '#38bdf8',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '4px 9px',
                fontSize: 11,
                cursor: 'pointer'
              }}
            >
              {layerMode === 'hybrid' ? '🗺️ Ver Ruas' : '🛰️ Ver Satélite'}
            </button>
            <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>
              ✕
            </button>
          </div>
        </div>

        <div
          ref={mapDivRef}
          style={{
            width: '100%',
            height: 400,
            maxHeight: '62vh',
            borderRadius: 8,
            border: '1px solid var(--noc-border, #334155)',
            overflow: 'hidden'
          }}
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11.5, color: '#67e8f9' }}>
            Lat: <strong>{lat.toFixed(6)}</strong> · Lng: <strong>{lng.toFixed(6)}</strong>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                color: 'var(--noc-muted, #94a3b8)',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '6px 12px',
                cursor: 'pointer'
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onPick(lat, lng)
                onClose()
              }}
              style={{
                background: '#0284c7',
                color: '#fff',
                border: 'none',
                borderRadius: 6,
                padding: '6px 14px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Usar Coordenadas
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

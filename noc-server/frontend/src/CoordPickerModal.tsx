import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { parseCoordPair } from './coordParser'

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
  const [minimized, setMinimized] = useState(false)
  const [coordInput, setCoordInput] = useState('')
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.max(20, Math.round((window.innerWidth - 760) / 2)),
    y: Math.max(20, Math.round((window.innerHeight - 540) / 2))
  }))
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 760, h: 540 })

  const boxRef = useRef<HTMLDivElement>(null)
  const mapDivRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileRef = useRef<L.TileLayer | null>(null)
  const markerRef = useRef<L.Marker | null>(null)

  const moveMarkerTo = (nLat: number, nLng: number, recenter = true) => {
    const fLat = Number(nLat.toFixed(6))
    const fLng = Number(nLng.toFixed(6))
    setLat(fLat)
    setLng(fLng)
    if (markerRef.current) {
      markerRef.current.setLatLng([fLat, fLng])
    }
    if (recenter && mapRef.current) {
      mapRef.current.setView([fLat, fLng], Math.max(mapRef.current.getZoom(), 16))
    }
  }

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
      moveMarkerTo(ev.latlng.lat, ev.latlng.lng, false)
    })

    const ro = new ResizeObserver(() => {
      map.invalidateSize()
    })
    ro.observe(mapDivRef.current)

    window.setTimeout(() => map.invalidateSize(), 60)

    return () => {
      ro.disconnect()
      map.remove()
      mapRef.current = null
      tileRef.current = null
      markerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!minimized && mapRef.current) {
      window.setTimeout(() => mapRef.current?.invalidateSize(), 50)
    }
  }, [minimized])

  useEffect(() => {
    if (!mapRef.current || !tileRef.current) return
    tileRef.current.setUrl(
      layerMode === 'hybrid'
        ? 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
        : 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
    )
  }, [layerMode])

  const handlePasteText = (txt: string) => {
    const pair = parseCoordPair(txt)
    if (pair) {
      moveMarkerTo(pair.lat, pair.lng, true)
      setCoordInput(`${pair.lat.toFixed(6)}, ${pair.lng.toFixed(6)}`)
      return true
    }
    return false
  }

  if (minimized) {
    return createPortal(
      <div
        style={{
          position: 'fixed',
          bottom: 18,
          left: 18,
          zIndex: 155,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 8,
          padding: '6px 12px',
          boxShadow: '0 10px 28px rgba(0,0,0,0.6)',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
      >
        <span style={{ color: '#38bdf8', fontWeight: 600 }}>📍 Mapa: {title}</span>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 4, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}
        >
          Restaurar
        </button>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 14 }}>
          ✕
        </button>
      </div>,
      document.body
    )
  }

  return createPortal(
    <div
      ref={boxRef}
      onPaste={(e) => {
        const txt = e.clipboardData?.getData('text') || ''
        if (txt && handlePasteText(txt)) {
          e.preventDefault()
        }
      }}
      style={{
        position: 'fixed',
        left: pos.x,
        top: pos.y,
        width: size.w,
        height: size.h,
        minWidth: 420,
        minHeight: 340,
        maxWidth: '96vw',
        maxHeight: '94vh',
        zIndex: 155,
        background: 'var(--noc-panel, #0b1220)',
        border: '1px solid var(--noc-border, #334155)',
        borderRadius: 10,
        padding: 12,
        color: 'var(--noc-text, #e2e8f0)',
        fontSize: 12,
        boxShadow: '0 24px 60px rgba(0,0,0,0.75)',
        display: 'flex',
        flexDirection: 'column',
        resize: 'both',
        overflow: 'hidden'
      }}
    >
      <div
        onMouseDown={(e) => {
          if (e.button !== 0 || (e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).tagName === 'INPUT') return
          e.preventDefault()
          const sx = e.clientX
          const sy = e.clientY
          const ox = pos.x
          const oy = pos.y
          const onMove = (ev: MouseEvent) => {
            setPos({
              x: Math.max(0, Math.min(window.innerWidth - 220, ox + (ev.clientX - sx))),
              y: Math.max(0, Math.min(window.innerHeight - 100, oy + (ev.clientY - sy)))
            })
          }
          const onUp = () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            if (boxRef.current) {
              const r = boxRef.current.getBoundingClientRect()
              setSize({ w: r.width, h: r.height })
            }
          }
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
        }}
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, cursor: 'grab', userSelect: 'none' }}
      >
        <div>
          <strong style={{ fontSize: 13.5, color: '#38bdf8' }}>✋ 📍 Posicionar no Mapa: {title}</strong>
          <div style={{ fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)', marginTop: 1 }}>
            Arraste o marcador, clique no mapa ou cole coordenadas (Ctrl+V). Arraste a borda para redimensionar.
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
          <button
            type="button"
            title="Minimizar mapa"
            onClick={() => setMinimized(true)}
            style={{ background: 'transparent', border: '1px solid var(--noc-border, #334155)', borderRadius: 4, color: '#94a3b8', cursor: 'pointer', fontSize: 12, padding: '2px 7px' }}
          >
            ─
          </button>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>
            ✕
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <input
          value={coordInput}
          onChange={(e) => {
            const v = e.target.value
            setCoordInput(v)
            const p = parseCoordPair(v)
            if (p) moveMarkerTo(p.lat, p.lng, true)
          }}
          placeholder="Cole coordenadas aqui (ex: -15.793889, -47.882778) para reposicionar..."
          style={{
            flex: 1,
            background: 'var(--noc-input, #0f172a)',
            color: 'var(--noc-text, #e2e8f0)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '5px 8px',
            fontSize: 11.5
          }}
        />
      </div>

      <div
        ref={mapDivRef}
        style={{
          flex: 1,
          minHeight: 200,
          width: '100%',
          borderRadius: 8,
          border: '1px solid var(--noc-border, #334155)',
          overflow: 'hidden'
        }}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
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
    </div>,
    document.body
  )
}

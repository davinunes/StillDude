import { useEffect, useRef, useState } from 'react'

export interface GalleryImage {
  id: number
  name: string
  mime_type: string
  width: number
  height: number
  size_bytes: number
  compressed: boolean
  created_at: number
  url: string
}

interface Props {
  selectedImageId: number | null
  onSelect: (img: GalleryImage) => void
  compact?: boolean
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function prepareImageForUpload(
  file: File,
  compress: boolean
): Promise<{ blob: Blob; filename: string; width: number; height: number; compressed: boolean; origSize: number; finalSize: number }> {
  const origSize = file.size
  if (file.type === 'image/svg+xml') {
    return { blob: file, filename: file.name, width: 160, height: 120, compressed: false, origSize, finalSize: origSize }
  }

  const objUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Não foi possível decodificar a imagem'))
      el.src = objUrl
    })
    const natW = img.naturalWidth || 160
    const natH = img.naturalHeight || 120

    if (!compress) {
      return { blob: file, filename: file.name, width: natW, height: natH, compressed: false, origSize, finalSize: origSize }
    }

    const maxDim = 1920
    const scale = Math.min(1, maxDim / Math.max(natW, natH))
    const targetW = Math.max(1, Math.round(natW * scale))
    const targetH = Math.max(1, Math.round(natH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return { blob: file, filename: file.name, width: natW, height: natH, compressed: false, origSize, finalSize: origSize }
    }
    ctx.clearRect(0, 0, targetW, targetH)
    ctx.drawImage(img, 0, 0, targetW, targetH)

    const webpBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.84))
    if (webpBlob && (webpBlob.size < origSize || scale < 1)) {
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'imagem'
      return {
        blob: webpBlob,
        filename: `${baseName}.webp`,
        width: targetW,
        height: targetH,
        compressed: true,
        origSize,
        finalSize: webpBlob.size
      }
    }
    return { blob: file, filename: file.name, width: natW, height: natH, compressed: false, origSize, finalSize: origSize }
  } finally {
    URL.revokeObjectURL(objUrl)
  }
}

export function ImageGalleryPicker({ selectedImageId, onSelect, compact = false }: Props) {
  const [items, setItems] = useState<GalleryImage[]>([])
  const [loading, setLoading] = useState(false)
  const [compressOnUpload, setCompressOnUpload] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const loadGallery = () => {
    setLoading(true)
    fetch('/api/gallery')
      .then((r) => (r.ok ? r.json() : []))
      .then((d: GalleryImage[]) => setItems(Array.isArray(d) ? d : []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadGallery()
  }, [])

  const handleUpload = async (file: File) => {
    setErrMsg(null)
    setStatusMsg(null)
    setUploading(true)
    try {
      const prep = await prepareImageForUpload(file, compressOnUpload)
      if (prep.finalSize > 64 * 1024 * 1024) {
        setErrMsg(`Arquivo excede o limite de 64 MB (${formatBytes(prep.finalSize)}). Ative a compressão.`)
        setUploading(false)
        return
      }
      const fd = new FormData()
      fd.append('file', prep.blob, prep.filename)
      fd.append('name', file.name.replace(/\.[^.]+$/, '') || file.name)
      fd.append('width', String(prep.width))
      fd.append('height', String(prep.height))
      fd.append('compressed', prep.compressed ? '1' : '0')

      const res = await fetch('/api/gallery', { method: 'POST', body: fd })
      if (!res.ok) {
        const txt = await res.text()
        throw new Error(txt || `HTTP ${res.status}`)
      }
      const created: GalleryImage = await res.json()
      setItems((prev) => [created, ...prev])
      onSelect(created)
      if (prep.compressed) {
        setStatusMsg(`Comprimida e enviada: ${formatBytes(prep.origSize)} → ${formatBytes(prep.finalSize)} (${prep.width}×${prep.height})`)
      } else {
        setStatusMsg(`Enviada sem compressão: ${formatBytes(prep.finalSize)} (${prep.width}×${prep.height})`)
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Erro ao enviar imagem')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const removeFromGallery = (e: React.MouseEvent, img: GalleryImage) => {
    e.stopPropagation()
    if (!window.confirm(`Remover "${img.name}" da galeria? Nós que usam esta imagem ficarão sem referência.`)) return
    fetch(`/api/gallery/${img.id}`, { method: 'DELETE' }).then((r) => {
      if (r.ok) {
        setItems((prev) => prev.filter((it) => it.id !== img.id))
      }
    })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        style={{
          padding: 8,
          borderRadius: 6,
          background: 'var(--noc-input, #0f172a)',
          border: '1px solid var(--noc-border, #334155)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) handleUpload(f)
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            style={{
              background: '#0284c7',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: uploading ? 'wait' : 'pointer'
            }}
          >
            {uploading ? 'Enviando...' : '+ Upload Nova Imagem'}
          </button>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--noc-text, #e2e8f0)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={compressOnUpload}
              onChange={(e) => setCompressOnUpload(e.target.checked)}
            />
            <span>Comprimir ao enviar (WebP, máx. 1920px)</span>
          </label>
        </div>

        {!compressOnUpload && (
          <div style={{ fontSize: 10, color: '#f59e0b' }}>
            Compressão desativada: o arquivo será salvo exatamente como enviado (máx. 64 MB).
          </div>
        )}
        {statusMsg && <div style={{ fontSize: 11, color: '#22c55e' }}>{statusMsg}</div>}
        {errMsg && <div style={{ fontSize: 11, color: '#ef4444' }}>{errMsg}</div>}
      </div>

      <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>
        Galeria ({items.length}) {loading ? '· carregando...' : '· clique para selecionar'}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: compact ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))',
          gap: 8,
          maxHeight: compact ? 220 : 280,
          overflowY: 'auto',
          padding: 2
        }}
      >
        {items.map((it) => {
          const isSel = selectedImageId === it.id
          return (
            <div
              key={it.id}
              onClick={() => onSelect(it)}
              style={{
                position: 'relative',
                borderRadius: 6,
                border: isSel ? '2px solid #38bdf8' : '1px solid var(--noc-border, #334155)',
                background: 'var(--noc-input, #0f172a)',
                padding: 6,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4
              }}
            >
              <button
                type="button"
                title="Remover da galeria"
                onClick={(e) => removeFromGallery(e, it)}
                style={{
                  position: 'absolute',
                  top: 3,
                  right: 3,
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  border: 'none',
                  background: 'rgba(15, 23, 42, 0.85)',
                  color: '#f87171',
                  fontSize: 11,
                  lineHeight: '18px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                ×
              </button>
              <div
                style={{
                  height: compact ? 54 : 68,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundImage:
                    'linear-gradient(45deg, rgba(148,163,184,0.12) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.12) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.12) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.12) 75%)',
                  backgroundSize: '12px 12px',
                  backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0',
                  borderRadius: 4,
                  overflow: 'hidden'
                }}
              >
                <img
                  src={it.url}
                  alt={it.name}
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                />
              </div>
              <div style={{ fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--noc-text, #e2e8f0)' }}>
                {it.name}
              </div>
              <div style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)', display: 'flex', justifyContent: 'space-between' }}>
                <span>{it.width && it.height ? `${it.width}×${it.height}` : ''}</span>
                <span>{formatBytes(it.size_bytes)}</span>
              </div>
            </div>
          )
        })}
        {items.length === 0 && !loading && (
          <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 16, fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>
            Nenhuma imagem na galeria ainda. Faça upload acima.
          </div>
        )}
      </div>
    </div>
  )
}

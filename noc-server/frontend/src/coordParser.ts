// Utilitário para converter pares de coordenadas (Decimal, DMS, DDM ou URL do Google Maps) para decimal.

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6
}

/**
 * Converte uma coordenada individual (ex: "-15.7938", "15°47'37.7\"S", "15°47.628'W") para decimal.
 */
export function parseSingleCoord(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null

  // Tenta DMS / DDM: 15° 47' 37.7" S  ou  15° 47.628' W  ou  15d47m37.7sS
  const dmsRe = /^([+-]?)(\d+(?:[.,]\d+)?)\s*[°ºd]\s*(?:(\d+(?:[.,]\d+)?)\s*[′'m]\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:["″]|''|s)\s*)?([NSEWO])?$/i
  const m = s.match(dmsRe)
  if (m) {
    const signPrefix = m[1] === '-' ? -1 : 1
    const deg = Number(m[2].replace(',', '.'))
    const min = m[3] ? Number(m[3].replace(',', '.')) : 0
    const sec = m[4] ? Number(m[4].replace(',', '.')) : 0
    const hemi = (m[5] || '').toUpperCase()
    if (Number.isNaN(deg) || Number.isNaN(min) || Number.isNaN(sec)) return null
    let val = Math.abs(deg) + min / 60 + sec / 3600
    if (hemi === 'S' || hemi === 'W' || hemi === 'O' || signPrefix < 0) {
      val = -val
    }
    return round6(val)
  }

  // Decimal simples com possível sufixo cardinal (ex: "15.7938 S" ou "-15,7938")
  const decRe = /^([+-]?\d+(?:[.,]\d+)?)\s*([NSEWO])?$/i
  const dm = s.match(decRe)
  if (dm) {
    let val = Number(dm[1].replace(',', '.'))
    if (Number.isNaN(val)) return null
    const hemi = (dm[2] || '').toUpperCase()
    if (hemi === 'S' || hemi === 'W' || hemi === 'O') {
      val = -Math.abs(val)
    }
    return round6(val)
  }

  return null
}

/**
 * Tenta extrair um par (lat, lng) de uma string colada em qualquer formato comum.
 */
export function parseCoordPair(raw: string): { lat: number; lng: number } | null {
  let s = raw.trim()
  if (!s) return null

  // Extrai de URL do Google Maps (@lat,lng ou ?q=lat,lng ou ll=lat,lng)
  const urlMatch = s.match(/(?:@|[?&](?:q|ll)=)(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/i)
  if (urlMatch) {
    const lat = Number(urlMatch[1])
    const lng = Number(urlMatch[2])
    if (isValidLatLng(lat, lng)) return { lat: round6(lat), lng: round6(lng) }
  }

  // 1) Tenta capturar dois blocos DMS/DDM completos lado a lado
  const dmsToken = /[+-]?\d+(?:[.,]\d+)?\s*[°ºd]\s*(?:\d+(?:[.,]\d+)?\s*[′'m]\s*)?(?:\d+(?:[.,]\d+)?\s*(?:["″]|''|s)\s*)?[NSEWO]?/gi
  const dmsMatches = s.match(dmsToken)
  if (dmsMatches && dmsMatches.length >= 2) {
    const lat = parseSingleCoord(dmsMatches[0])
    const lng = parseSingleCoord(dmsMatches[1])
    if (lat != null && lng != null && isValidLatLng(lat, lng)) {
      return { lat, lng }
    }
  }

  // 2) Tenta separação explícita por ';', '/' ou '|' (suporta vírgula decimal brasileira "-15,79; -47,88")
  const semiParts = s.split(/\s*[;/|]\s*/).filter(Boolean)
  if (semiParts.length === 2) {
    const lat = parseSingleCoord(semiParts[0])
    const lng = parseSingleCoord(semiParts[1])
    if (lat != null && lng != null && isValidLatLng(lat, lng)) {
      return { lat, lng }
    }
  }

  // 3) Tenta separação por ',' ou espaços (ex: "-15.7938, -47.8827" ou "-15.7938 -47.8827" ou "15.79S, 47.88W")
  const commaOrSpaceParts = s
    .replace(/([NSEWO])\s*,\s*/gi, '$1|')
    .replace(/(\d)\s*,\s*(?=[+-]?\d)/g, '$1|')
    .split(/\s*[|]\s*|\s{1,}/)
    .map((p) => p.trim())
    .filter(Boolean)

  // Se separou "15.79" e "S" em tokens distintos, reagrupa
  const merged: string[] = []
  for (const tok of commaOrSpaceParts) {
    if (/^[NSEWO]$/i.test(tok) && merged.length > 0) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${tok}`
    } else {
      merged.push(tok)
    }
  }

  if (merged.length === 2) {
    const lat = parseSingleCoord(merged[0])
    const lng = parseSingleCoord(merged[1])
    if (lat != null && lng != null && isValidLatLng(lat, lng)) {
      return { lat, lng }
    }
  }

  return null
}

function isValidLatLng(lat: number, lng: number): boolean {
  return !Number.isNaN(lat) && !Number.isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

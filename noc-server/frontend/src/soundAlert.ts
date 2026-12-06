let audioCtx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return null
  if (!audioCtx) audioCtx = new Ctx()
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

export function playAlertSound(kind: 'down' | 'up') {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime

  const beep = (freq: number, start: number, dur: number, type: OscillatorType, vol = 0.14) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, start)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.exponentialRampToValueAtTime(vol, start + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(start)
    osc.stop(start + dur + 0.02)
  }

  if (kind === 'down') {
    // Dois bipes distintos de alerta
    beep(680, now, 0.16, 'triangle', 0.16)
    beep(480, now + 0.2, 0.24, 'triangle', 0.18)
  } else {
    // Acorde curto suave de recuperação
    beep(523.25, now, 0.12, 'sine', 0.11)
    beep(659.25, now + 0.13, 0.18, 'sine', 0.11)
  }
}

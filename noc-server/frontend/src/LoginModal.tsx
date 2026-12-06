import { useState } from 'react'
import { StillDudeLogo } from './StillDudeLogo'

export interface AuthUser {
  id: number
  username: string
  display_name: string
  is_superuser: boolean
  can_access_vault: boolean
  active: boolean
  permissions: Record<number, 'read' | 'write'>
}

export function LoginModal({ onLoggedIn }: { onLoggedIn: (u: AuthUser) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) return
    setBusy(true)
    setErr(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.authenticated || !data.user) {
        throw new Error(data.error || 'Usuário ou senha inválidos')
      }
      onLoggedIn(data.user as AuthUser)
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Erro ao autenticar')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'radial-gradient(circle at top, #17153b 0%, #070914 65%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      <form
        onSubmit={submit}
        style={{
          width: 380,
          maxWidth: '92vw',
          background: '#0b1020',
          border: '1px solid #1e293b',
          borderRadius: 12,
          padding: 28,
          boxShadow: '0 24px 64px rgba(0,0,0,0.65)',
          color: '#e2e8f0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <StillDudeLogo size={42} />
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#f8fafc', letterSpacing: 0.3 }}>StillDude</div>
            <div style={{ fontSize: 11.5, color: '#94a3b8' }}>NOC Topology & Monitoramento</div>
          </div>
        </div>

        <label style={{ display: 'block', fontSize: 11.5, color: '#94a3b8', marginBottom: 4 }}>Usuário</label>
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="ex: admin"
          autoFocus
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '9px 10px',
            borderRadius: 6,
            border: '1px solid #334155',
            background: '#0f172a',
            color: '#f8fafc',
            fontSize: 13,
            marginBottom: 12,
          }}
        />

        <label style={{ display: 'block', fontSize: 11.5, color: '#94a3b8', marginBottom: 4 }}>Senha</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '9px 10px',
            borderRadius: 6,
            border: '1px solid #334155',
            background: '#0f172a',
            color: '#f8fafc',
            fontSize: 13,
            marginBottom: 14,
          }}
        />

        {err && <div style={{ fontSize: 12, color: '#f87171', marginBottom: 10 }}>{err}</div>}

        <button
          type="submit"
          disabled={busy}
          style={{
            width: '100%',
            padding: '10px 14px',
            borderRadius: 7,
            border: 'none',
            background: 'linear-gradient(135deg, #762BEB, #0284c7)',
            color: '#fff',
            fontWeight: 600,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          {busy ? 'Entrando...' : 'Entrar no NOC'}
        </button>

        <div style={{ marginTop: 14, fontSize: 11, color: '#64748b', textAlign: 'center' }}>
          Primeiro acesso padrão: <code>admin</code> / <code>admin</code>
        </div>
      </form>
    </div>
  )
}

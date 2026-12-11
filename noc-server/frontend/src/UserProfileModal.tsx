import { useState } from 'react'

interface Tenant {
  id: number
  name: string
  color: string
}

interface CurrentUser {
  id: number
  username: string
  display_name: string
  is_superuser: boolean
  can_access_vault: boolean
  permissions: Record<number, string>
}

interface Props {
  user: CurrentUser
  tenants: Tenant[]
  onClose: () => void
}

export function UserProfileModal({ user, tenants, onClose }: Props) {
  const [curPass, setCurPass] = useState('')
  const [newPass, setNewPass] = useState('')
  const [confPass, setConfPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    setErr(null)
    if (!curPass || !newPass) {
      setErr('Informe a senha atual e a nova senha.')
      return
    }
    if (newPass.length < 4) {
      setErr('A nova senha deve ter pelo menos 4 caracteres.')
      return
    }
    if (newPass !== confPass) {
      setErr('A confirmação da senha não confere.')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: curPass, new_password: newPass })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao alterar senha')
      setMsg('✓ Senha alterada com sucesso!')
      setCurPass('')
      setNewPass('')
      setConfPass('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erro ao alterar senha')
    } finally {
      setBusy(false)
    }
  }

  const permEntries = Object.entries(user.permissions || {})

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 140
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 12,
          padding: 18,
          width: 460,
          maxWidth: '94vw',
          maxHeight: '88vh',
          overflowY: 'auto',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <strong style={{ fontSize: 15, color: '#38bdf8' }}>👤 Meus Dados & Permissões</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>
            ✕
          </button>
        </div>

        <div style={{ background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{user.display_name || user.username}</div>
              <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>@{user.username}</div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {user.is_superuser && (
                <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 10, background: 'rgba(250, 204, 21, 0.16)', color: '#fde047', fontWeight: 700 }}>
                  Superuser
                </span>
              )}
              {(user.is_superuser || user.can_access_vault) && (
                <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 10, background: 'rgba(56, 189, 248, 0.16)', color: '#38bdf8', fontWeight: 600 }}>
                  🔐 Cofre / SSH / Telnet / WinBox
                </span>
              )}
            </div>
          </div>

          <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--noc-border, #1e293b)' }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--noc-muted, #94a3b8)', marginBottom: 6 }}>
              Permissões por Grupo / Tenant
            </div>
            {user.is_superuser ? (
              <div style={{ fontSize: 11.5, color: '#4ade80' }}>Acesso total (Leitura e Escrita) em todos os mapas e configurações.</div>
            ) : permEntries.length === 0 ? (
              <div style={{ fontSize: 11.5, color: '#f87171' }}>Nenhum tenant atribuído.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {permEntries.map(([tidStr, lvl]) => {
                  const tid = Number(tidStr)
                  const ten = tenants.find((t) => t.id === tid)
                  const isWrite = lvl === 'write'
                  return (
                    <div key={tidStr} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, padding: '4px 6px', borderRadius: 5, background: 'rgba(15, 23, 42, 0.55)' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: ten?.color || '#38bdf8' }} />
                        {ten?.name || `Tenant #${tid}`}
                      </span>
                      <span style={{ fontSize: 10.5, fontWeight: 600, color: isWrite ? '#4ade80' : '#93c5fd' }}>
                        {isWrite ? 'Escrita (R/W)' : 'Somente Leitura'}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <form onSubmit={handleChangePassword} style={{ background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 12 }}>
          <div style={{ fontWeight: 600, color: '#86efac', marginBottom: 8 }}>🔑 Alterar Minha Senha</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input
              type="password"
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              placeholder="Senha atual"
              style={{ width: '100%', boxSizing: 'border-box', background: 'var(--noc-panel, #0b1220)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
            />
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Nova senha (mín. 4 caracteres)"
              style={{ width: '100%', boxSizing: 'border-box', background: 'var(--noc-panel, #0b1220)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
            />
            <input
              type="password"
              value={confPass}
              onChange={(e) => setConfPass(e.target.value)}
              placeholder="Confirmar nova senha"
              style={{ width: '100%', boxSizing: 'border-box', background: 'var(--noc-panel, #0b1220)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
            />
          </div>
          {err && <div style={{ marginTop: 8, fontSize: 11.5, color: '#f87171' }}>{err}</div>}
          {msg && <div style={{ marginTop: 8, fontSize: 11.5, color: '#4ade80' }}>{msg}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
            <button
              type="submit"
              disabled={busy}
              style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontSize: 12, fontWeight: 600, cursor: busy ? 'wait' : 'pointer' }}
            >
              {busy ? 'Salvando...' : 'Atualizar Senha'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

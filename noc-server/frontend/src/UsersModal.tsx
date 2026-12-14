import { useEffect, useState } from 'react'
import { AuthUser } from './LoginModal'

interface TenantOpt {
  id: number
  name: string
  color: string
}

export function UsersModal({
  currentUser,
  tenants,
  onClose,
}: {
  currentUser: AuthUser
  tenants: TenantOpt[]
  onClose: () => void
}) {
  const [users, setUsers] = useState<AuthUser[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [isSuperuser, setIsSuperuser] = useState(false)
  const [canAccessVault, setCanAccessVault] = useState(false)
  const [active, setActive] = useState(true)
  const [perms, setPerms] = useState<Record<number, '' | 'read' | 'write'>>({})
  const [msg, setMsg] = useState<string | null>(null)

  const loadUsers = () => {
    fetch('/api/users')
      .then((r) => r.json())
      .then((list: AuthUser[]) => {
        if (!Array.isArray(list)) return
        setUsers(list)
        if (!creating && selectedId == null && list.length > 0) {
          pickUser(list[0])
        }
      })
      .catch(() => {})
  }

  useEffect(() => {
    loadUsers()
  }, [])

  const pickUser = (u: AuthUser) => {
    setCreating(false)
    setSelectedId(u.id)
    setUsername(u.username)
    setDisplayName(u.display_name || '')
    setPassword('')
    setIsSuperuser(u.is_superuser)
    setCanAccessVault(Boolean(u.is_superuser || u.can_access_vault))
    setActive(u.active)
    const p: Record<number, '' | 'read' | 'write'> = {}
    tenants.forEach((t) => {
      p[t.id] = u.permissions?.[t.id] || ''
    })
    setPerms(p)
    setMsg(null)
  }

  const startNew = () => {
    setCreating(true)
    setSelectedId(null)
    setUsername('')
    setDisplayName('')
    setPassword('')
    setIsSuperuser(false)
    setCanAccessVault(false)
    setActive(true)
    setPerms({})
    setMsg(null)
  }

  const save = async () => {
    setMsg(null)
    const permissions = Object.entries(perms)
      .filter(([, lvl]) => lvl === 'read' || lvl === 'write')
      .map(([tid, lvl]) => ({ tenant_id: Number(tid), access_level: lvl }))

    const url = creating ? '/api/users' : `/api/users/${selectedId}`
    const method = creating ? 'POST' : 'PUT'
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: username.trim(),
        display_name: displayName.trim(),
        password,
        is_superuser: isSuperuser,
        can_access_vault: isSuperuser || canAccessVault,
        active,
        permissions,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setMsg('Erro: ' + (data.error || `HTTP ${res.status}`))
      return
    }
    setMsg('✓ Usuário salvo!')
    setCreating(false)
    setSelectedId(data.id)
    setPassword('')
    loadUsers()
  }

  const removeUser = async () => {
    if (!selectedId || selectedId === currentUser.id) return
    if (!window.confirm(`Excluir usuário ${username}?`)) return
    const res = await fetch(`/api/users/${selectedId}`, { method: 'DELETE' })
    if (res.ok) {
      setSelectedId(null)
      startNew()
      loadUsers()
    }
  }

  const inputSt: React.CSSProperties = {
    width: '100%',
    background: 'var(--noc-input, #0f172a)',
    color: 'var(--noc-text, #e2e8f0)',
    border: '1px solid var(--noc-border, #334155)',
    borderRadius: 6,
    padding: '6px 8px',
    fontSize: 12,
    boxSizing: 'border-box',
  }

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1300,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 740,
          maxWidth: '95vw',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 10,
          padding: 18,
          color: 'var(--noc-text, #e2e8f0)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.65)',
          '--border': 'var(--noc-border, #334155)',
        } as React.CSSProperties}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>👥 Gestão de Usuários & Permissões (RBAC por Tenant)</h3>
          <button className="btn-ghost" onClick={onClose} style={{ padding: '4px 8px' }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '210px 1fr', gap: 14, flex: 1, minHeight: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderRight: '1px solid var(--border)', paddingRight: 10, overflowY: 'auto' }}>
            <button
              type="button"
              onClick={startNew}
              style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', marginBottom: 4 }}
            >
              + Novo Usuário
            </button>
            {users.map((u) => (
              <div
                key={u.id}
                onClick={() => pickUser(u)}
                style={{
                  padding: '7px 9px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: !creating && selectedId === u.id ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
                  border: !creating && selectedId === u.id ? '1px solid rgba(56, 189, 248, 0.4)' : '1px solid transparent',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 12.5 }}>{u.username}</strong>
                  {u.is_superuser && <span style={{ fontSize: 9.5, background: '#762BEB', color: '#fff', padding: '1px 5px', borderRadius: 4 }}>SUPER</span>}
                </div>
                <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                  {u.display_name || 'Sem nome'} {!u.active && '• Inativo'}
                </div>
              </div>
            ))}
          </div>

          <div style={{ overflowY: 'auto', paddingRight: 4 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Login (Username)</label>
                <input style={inputSt} value={username} disabled={!creating} onChange={(e) => setUsername(e.target.value)} placeholder="ex: operador1" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Nome de Exibição</label>
                <input style={inputSt} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="ex: João NOC" />
              </div>
            </div>

            <div style={{ marginBottom: 10 }}>
              <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>
                {creating ? 'Senha (mín. 4 caracteres)' : 'Nova Senha (deixe em branco para manter)'}
              </label>
              <input type="password" style={inputSt} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              <div style={{ display: 'flex', gap: 18 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                  <input type="checkbox" checked={isSuperuser} onChange={(e) => setIsSuperuser(e.target.checked)} style={{ width: 'auto' }} />
                  <span><strong>Superuser</strong> (acesso total a todos os tenants e configurações)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                  <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} style={{ width: 'auto' }} />
                  <span>Ativo</span>
                </label>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: isSuperuser ? 'not-allowed' : 'pointer', opacity: isSuperuser ? 0.7 : 1 }}>
                <input
                  type="checkbox"
                  checked={isSuperuser || canAccessVault}
                  disabled={isSuperuser}
                  onChange={(e) => setCanAccessVault(e.target.checked)}
                  style={{ width: 'auto' }}
                />
                <span>🔐 Acesso ao Cofre Técnico, Terminal SSH Web e WinBox v4 Web</span>
              </label>
            </div>

            {!isSuperuser && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: '#38bdf8', marginBottom: 6 }}>
                  Visibilidade e Permissão por Tenant
                </div>
                {tenants.length === 0 ? (
                  <div style={{ fontSize: 11, color: '#64748b' }}>Nenhum Tenant cadastrado ainda.</div>
                ) : (
                  <div style={{ border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden' }}>
                    {tenants.map((t) => {
                      const lvl = perms[t.id] || ''
                      return (
                        <div
                          key={t.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '6px 10px',
                            borderBottom: '1px solid var(--border)',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ width: 9, height: 9, borderRadius: '50%', background: t.color || '#38bdf8' }} />
                            <span>{t.name}</span>
                          </div>
                          <select
                            value={lvl}
                            onChange={(e) => setPerms((prev) => ({ ...prev, [t.id]: e.target.value as '' | 'read' | 'write' }))}
                            style={{ ...inputSt, width: 170 }}
                          >
                            <option value="">🚫 Sem Acesso (Oculto)</option>
                            <option value="read">👁️ Somente Leitura</option>
                            <option value="write">✏️ Leitura e Escrita</option>
                          </select>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {msg && (
              <div style={{ fontSize: 12, color: msg.startsWith('Erro') ? '#f87171' : '#34d399', marginBottom: 8 }}>
                {msg}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              {!creating && selectedId && selectedId !== currentUser.id ? (
                <button
                  type="button"
                  onClick={removeUser}
                  style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, cursor: 'pointer' }}
                >
                  Excluir Usuário
                </button>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={save}
                style={{ background: '#15803d', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 16px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                {creating ? 'Criar Usuário' : 'Salvar Permissões'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

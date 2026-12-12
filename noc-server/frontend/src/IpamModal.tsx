import { useEffect, useMemo, useRef, useState } from 'react'
import { FloatingModal } from './FloatingModal'

interface PrefixItem {
  id: number
  network_name: string
  cidr: string
  family: number
  parent_id?: number | null
  description: string
  vlan_id: number
  status: string
  used_count: number
  total_hosts: string
}

interface HostItem {
  id?: number
  ip: string
  source: 'device' | 'manual'
  hostname: string
  description: string
  status: string
  device_id?: number | null
  device_status?: string
}

interface PrefixHostsResp {
  prefix_id: number
  cidr: string
  bits: number
  network_name: string
  family: number
  description: string
  vlan_id: number
  status: string
  total_hosts: string
  hosts: HostItem[]
  grid?: string[]
}

interface DeviceCardDetail {
  id: number
  name: string
  primary_ip: string
  device_type: string
  vendor: string
  model: string
  location: string
  notes: string
  status: string
  latency_ms: number
  packet_loss: number
}

interface Props {
  canWrite: boolean
  onOpenDevice: (deviceId: number) => void
  onClose: () => void
}

const inp: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12
}

function parseCidrBigInt(cidr: string, family: number): { net: bigint; bits: number; maxBits: number } | null {
  const [ipStr, bitsStr] = cidr.split('/')
  const bits = Number(bitsStr)
  if (!ipStr || Number.isNaN(bits)) return null
  if (family === 4) {
    const parts = ipStr.split('.').map(Number)
    if (parts.length !== 4 || parts.some((x) => Number.isNaN(x) || x < 0 || x > 255)) return null
    let val = 0n
    for (const p of parts) val = (val << 8n) | BigInt(p)
    const mask = bits === 0 ? 0n : (~0n << BigInt(32 - bits)) & 0xffffffffn
    return { net: val & mask, bits, maxBits: 32 }
  }
  const halves = ipStr.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : []
  const missing = 8 - (left.length + right.length)
  if (missing < 0) return null
  const full = [...left, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...right]
  if (full.length !== 8) return null
  let val = 0n
  for (const seg of full) {
    const n = parseInt(seg, 16)
    if (Number.isNaN(n) || n < 0 || n > 0xffff) return null
    val = (val << 16n) | BigInt(n)
  }
  const allOnes = (1n << 128n) - 1n
  const mask = bits === 0 ? 0n : (allOnes << BigInt(128 - bits)) & allOnes
  return { net: val & mask, bits, maxBits: 128 }
}

function cidrContains(parent: { net: bigint; bits: number; maxBits: number }, child: { net: bigint; bits: number; maxBits: number }): boolean {
  if (parent.maxBits !== child.maxBits || parent.bits >= child.bits) return false
  const shift = BigInt(parent.maxBits - parent.bits)
  return (parent.net >> shift) === (child.net >> shift)
}

interface TreeNode {
  item: PrefixItem
  children: TreeNode[]
}

export function IpamModal({ canWrite, onOpenDevice, onClose }: Props) {
  const [prefixes, setPrefixes] = useState<PrefixItem[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [detail, setDetail] = useState<PrefixHostsResp | null>(null)
  const [familyFilter, setFamilyFilter] = useState<'all' | '4' | '6'>('all')
  const [search, setSearch] = useState('')
  const [checkedIds, setCheckedIds] = useState<number[]>([])
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const [collapsedNodes, setCollapsedNodes] = useState<Record<number, boolean>>({})

  const [newNet, setNewNet] = useState('Core')
  const [newCidr, setNewCidr] = useState('')
  const [newVlan, setNewVlan] = useState(0)
  const [newDesc, setNewDesc] = useState('')

  const [addrModal, setAddrModal] = useState<{ ip: string; hostname: string; description: string; status: string; id?: number } | null>(null)
  const [deviceCard, setDeviceCard] = useState<DeviceCardDetail | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const gridWrapRef = useRef<HTMLDivElement>(null)
  const [gridCols, setGridCols] = useState(16)

  useEffect(() => {
    const el = gridWrapRef.current
    if (!el) return
    const updateCols = () => {
      const w = el.clientWidth
      if (w > 120) {
        setGridCols(Math.max(4, Math.floor((w - 22) / 37)))
      }
    }
    updateCols()
    const ro = new ResizeObserver(updateCols)
    ro.observe(el)
    return () => ro.disconnect()
  }, [detail?.prefix_id])

  const loadPrefixes = () => {
    fetch('/api/ipam/prefixes')
      .then((r) => r.json())
      .then((list: PrefixItem[]) => {
        const arr = Array.isArray(list) ? list : []
        setPrefixes(arr)
        if (arr.length > 0 && (selectedId == null || !arr.some((p) => p.id === selectedId))) {
          setSelectedId(arr[0].id)
        } else if (arr.length === 0) {
          setSelectedId(null)
          setDetail(null)
        }
      })
      .catch(() => {})
  }

  const loadHosts = (id: number) => {
    fetch(`/api/ipam/prefixes/${id}/hosts`)
      .then((r) => r.json())
      .then((d: PrefixHostsResp) => setDetail(d))
      .catch(() => {})
  }

  useEffect(() => {
    loadPrefixes()
  }, [])

  useEffect(() => {
    if (selectedId != null) {
      setDeviceCard(null)
      loadHosts(selectedId)
    }
  }, [selectedId])

  const openDeviceCard = (devId: number) => {
    fetch(`/api/devices/${devId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.id) setDeviceCard(d)
      })
      .catch(() => {})
  }

  const createPrefix = () => {
    if (!newCidr.trim()) return
    setMsg(null)
    fetch('/api/ipam/prefixes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network_name: newNet.trim() || 'Default',
        cidr: newCidr.trim(),
        vlan_id: newVlan,
        description: newDesc.trim()
      })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao criar prefixo')
        setNewCidr('')
        setNewDesc('')
        setMsg(`✓ Prefixo ${d.cidr} cadastrado`)
        loadPrefixes()
        if (d.id) setSelectedId(d.id)
      })
      .catch((e) => setMsg(`❌ ${e instanceof Error ? e.message : 'Erro'}`))
  }

  const splitPrefix = (p: PrefixItem) => {
    const maxB = p.family === 6 ? 128 : 32
    const currentB = Number(p.cidr.split('/')[1] || 24)
    const suggested = Math.min(maxB, currentB + 1)
    const raw = window.prompt(`Dividir ${p.cidr} em qual máscara? (atual /${currentB}, máximo /${Math.min(maxB, currentB + 8)}):`, String(suggested))
    if (!raw) return
    const targetLen = Number(raw)
    if (!Number.isInteger(targetLen) || targetLen <= currentB || targetLen > maxB) {
      window.alert('Tamanho de prefixo inválido')
      return
    }
    const delParent = window.confirm('Remover o prefixo pai após dividir? (OK = remover pai, Cancelar = manter pai como container)')
    fetch(`/api/ipam/prefixes/${p.id}/split`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_prefix_len: targetLen, delete_parent: delParent })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao dividir')
        setMsg(`✓ ${p.cidr} dividido em ${d.created?.length || 0} sub-redes`)
        loadPrefixes()
      })
      .catch((e) => setMsg(`❌ ${e instanceof Error ? e.message : 'Erro'}`))
  }

  const summarizeSelected = () => {
    if (checkedIds.length < 2) return
    const delSrc = window.confirm(`Sumarizar ${checkedIds.length} prefixos selecionados.\nRemover os prefixos originais após sumarizar? (OK = substituir, Cancelar = manter ambos)`)
    fetch('/api/ipam/prefixes/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix_ids: checkedIds, delete_source: delSrc })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao sumarizar')
        setCheckedIds([])
        setMsg(`✓ Sumarizado em ${d.cidr}`)
        loadPrefixes()
        if (d.id) setSelectedId(d.id)
      })
      .catch((e) => setMsg(`❌ ${e instanceof Error ? e.message : 'Erro'}`))
  }

  const saveAddress = () => {
    if (!detail || !addrModal) return
    fetch(`/api/ipam/prefixes/${detail.prefix_id}/addresses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(addrModal)
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao salvar IP')
        setAddrModal(null)
        loadHosts(detail.prefix_id)
        loadPrefixes()
      })
      .catch((e) => window.alert(e instanceof Error ? e.message : 'Erro'))
  }

  const q = search.trim().toLowerCase()
  const filteredPrefixes = useMemo(() => {
    return prefixes.filter((p) => {
      if (familyFilter === '4' && p.family !== 4) return false
      if (familyFilter === '6' && p.family !== 6) return false
      if (!q) return true
      return `${p.cidr} ${p.network_name} ${p.description} vlan${p.vlan_id}`.toLowerCase().includes(q)
    })
  }, [prefixes, familyFilter, q])

  const folderTrees = useMemo(() => {
    const byFolder = new Map<string, PrefixItem[]>()
    for (const p of filteredPrefixes) {
      const folder = p.network_name || 'Default'
      const arr = byFolder.get(folder) || []
      arr.push(p)
      byFolder.set(folder, arr)
    }

    const result: { folder: string; roots: TreeNode[] }[] = []
    for (const [folder, items] of byFolder.entries()) {
      const parsed = new Map<number, { net: bigint; bits: number; maxBits: number } | null>()
      for (const it of items) parsed.set(it.id, parseCidrBigInt(it.cidr, it.family))

      const nodeMap = new Map<number, TreeNode>()
      for (const it of items) nodeMap.set(it.id, { item: it, children: [] })

      const roots: TreeNode[] = []
      for (const it of items) {
        const myP = parsed.get(it.id)
        let bestParent: PrefixItem | null = null
        let bestBits = -1
        if (myP) {
          for (const cand of items) {
            if (cand.id === it.id) continue
            const cp = parsed.get(cand.id)
            if (cp && cidrContains(cp, myP) && cp.bits > bestBits) {
              bestBits = cp.bits
              bestParent = cand
            }
          }
        }
        const node = nodeMap.get(it.id)!
        if (bestParent) {
          nodeMap.get(bestParent.id)!.children.push(node)
        } else {
          roots.push(node)
        }
      }
      result.push({ folder, roots })
    }
    return result.sort((a, b) => a.folder.localeCompare(b.folder))
  }, [filteredPrefixes])

  const hostMap = new Map<string, HostItem>()
  if (detail?.hosts) {
    for (const h of detail.hosts) hostMap.set(h.ip, h)
  }

  const renderTreeNode = (node: TreeNode, depth: number) => {
    const p = node.item
    const sel = p.id === selectedId
    const chk = checkedIds.includes(p.id)
    const hasChildren = node.children.length > 0
    const isCollapsed = Boolean(collapsedNodes[p.id])

    return (
      <div key={p.id}>
        <div
          onClick={() => setSelectedId(p.id)}
          style={{
            marginLeft: depth * 14,
            padding: '6px 8px',
            borderRadius: 6,
            cursor: 'pointer',
            background: sel ? 'rgba(56, 189, 248, 0.16)' : 'var(--noc-input, #0f172a)',
            border: `1px solid ${sel ? '#38bdf8' : 'var(--noc-border, #1e293b)'}`,
            marginBottom: 4
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setCollapsedNodes((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                  }}
                  style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0, fontSize: 10, width: 12 }}
                >
                  {isCollapsed ? '▸' : '▾'}
                </button>
              ) : (
                <span style={{ width: 12, textAlign: 'center', fontSize: 10, color: '#475569' }}>{depth > 0 ? '└' : '•'}</span>
              )}
              {canWrite && (
                <input
                  type="checkbox"
                  checked={chk}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    setCheckedIds((prev) => (e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)))
                  }}
                  title="Selecionar para sumarização"
                />
              )}
              <strong style={{ fontSize: 12, fontFamily: 'JetBrains Mono, monospace', color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.cidr}
              </strong>
            </div>
            <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: p.family === 6 ? '#3b0764' : '#0c4a6e', color: p.family === 6 ? '#d8b4fe' : '#7dd3fc', fontWeight: 700, flexShrink: 0 }}>
              v{p.family}
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: '#94a3b8', marginTop: 3, paddingLeft: 17 }}>
            <span>{p.vlan_id > 0 ? `VLAN ${p.vlan_id}` : p.description || (hasChildren ? `${node.children.length} sub-rede(s)` : 'Sub-rede')}</span>
            <span style={{ color: p.used_count > 0 ? '#4ade80' : '#64748b', fontWeight: 600 }}>
              {p.used_count} / {p.total_hosts}
            </span>
          </div>
          {canWrite && sel && (
            <div style={{ display: 'flex', gap: 6, marginTop: 5, paddingLeft: 17 }} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => splitPrefix(p)}
                style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 4, padding: '2px 7px', fontSize: 10, cursor: 'pointer' }}
              >
                ✂️ Dividir
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm(`Excluir prefixo ${p.cidr}?`)) return
                  fetch(`/api/ipam/prefixes/${p.id}`, { method: 'DELETE' }).then(loadPrefixes)
                }}
                style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 4, padding: '2px 7px', fontSize: 10, cursor: 'pointer' }}
              >
                🗑
              </button>
            </div>
          )}
        </div>
        {hasChildren && !isCollapsed && node.children.map((ch) => renderTreeNode(ch, depth + 1))}
      </div>
    )
  }

  return (
    <FloatingModal
      title="🌐 IPAM — Gestão de Redes & Prefixos (IPv4 / IPv6)"
      titleColor="#38bdf8"
      initialWidth={1200}
      initialHeight={720}
      minWidth={680}
      minHeight={420}
      zIndex={142}
      initialMaximized={true}
      onClose={onClose}
    >
      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '350px 1fr', gap: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, borderRight: '1px solid var(--noc-border, #1e293b)', paddingRight: 12, gap: 8 }}>
          {canWrite && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 11.5, color: '#38bdf8' }}>+ Cadastrar Rede / Prefixo</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 6 }}>
                <input style={inp} placeholder="Rede / Pasta (ex: IP · Públicos)" value={newNet} onChange={(e) => setNewNet(e.target.value)} />
                <input type="number" min={0} style={inp} placeholder="VLAN" value={newVlan || ''} onChange={(e) => setNewVlan(Number(e.target.value) || 0)} />
              </div>
              <input style={inp} placeholder="CIDR (ex: 45.185.112.0/22 ou 2804:1234::/48)" value={newCidr} onChange={(e) => setNewCidr(e.target.value)} />
              <div style={{ display: 'flex', gap: 6 }}>
                <input style={{ ...inp, flex: 1 }} placeholder="Descrição (opcional)" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
                <button type="button" onClick={createPrefix} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}>
                  Criar
                </button>
              </div>
            </div>
          )}

          {msg && <div style={{ fontSize: 11.5, color: msg.includes('❌') ? '#f87171' : '#34d399' }}>{msg}</div>}

          <div style={{ display: 'flex', gap: 6 }}>
            <input style={{ ...inp, flex: 1 }} placeholder="Filtrar CIDR, rede ou VLAN..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <select style={{ ...inp, width: 84 }} value={familyFilter} onChange={(e) => setFamilyFilter(e.target.value as 'all' | '4' | '6')}>
              <option value="all">Todos</option>
              <option value="4">IPv4</option>
              <option value="6">IPv6</option>
            </select>
          </div>

          {canWrite && checkedIds.length >= 2 && (
            <button
              type="button"
              onClick={summarizeSelected}
              style={{ background: '#7e22ce', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
            >
              🧬 Sumarizar {checkedIds.length} prefixos selecionados
            </button>
          )}

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {folderTrees.map(({ folder, roots }) => {
              const fCollapsed = Boolean(collapsedFolders[folder])
              return (
                <div key={folder}>
                  <button
                    type="button"
                    onClick={() => setCollapsedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }))}
                    style={{
                      width: '100%',
                      background: 'transparent',
                      border: 'none',
                      padding: '4px 2px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      color: '#cbd5e1',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                      textAlign: 'left',
                      marginBottom: 4
                    }}
                  >
                    <span style={{ fontSize: 10, color: '#94a3b8' }}>{fCollapsed ? '▸' : '▾'}</span>
                    <span>📁 {folder}</span>
                  </button>
                  {!fCollapsed && roots.map((r) => renderTreeNode(r, 0))}
                </div>
              )
            })}
            {folderTrees.length === 0 && (
              <div style={{ padding: 18, textAlign: 'center', color: '#64748b', fontSize: 11.5 }}>
                Nenhum prefixo encontrado.
              </div>
            )}
          </div>
        </div>

        <div ref={gridWrapRef} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto', paddingRight: 4 }}>
          {!detail ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 13 }}>
              Selecione um prefixo à esquerda para visualizar a colmeia de endereços e hosts detectados.
            </div>
          ) : (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                <div>
                  <strong style={{ fontSize: 16, fontFamily: 'JetBrains Mono, monospace', color: '#38bdf8' }}>{detail.cidr}</strong>
                  <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 2 }}>
                    Rede: <strong>{detail.network_name}</strong> · Total: <strong>{detail.total_hosts}</strong> · Em uso: <strong style={{ color: '#4ade80' }}>{detail.hosts.length}</strong>
                  </div>
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => setAddrModal({ ip: '', hostname: '', description: '', status: 'reserved' })}
                    style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                  >
                    + Reservar / Alocar IP
                  </button>
                )}
              </div>

              {deviceCard && (
                <div style={{ marginBottom: 14, padding: 12, borderRadius: 8, background: 'var(--noc-input, #0f172a)', border: '1px solid #38bdf8', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 9, height: 9, borderRadius: '50%', background: deviceCard.status === 'up' ? '#22c55e' : '#ef4444' }} />
                      <strong style={{ fontSize: 14, color: '#f8fafc' }}>{deviceCard.name}</strong>
                      <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: '#38bdf8' }}>{deviceCard.primary_ip}</span>
                      <span style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 4, background: deviceCard.status === 'up' ? '#14532d' : '#7f1d1d', color: '#fff', fontWeight: 700 }}>
                        {deviceCard.status.toUpperCase()}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                      {[deviceCard.device_type, deviceCard.vendor, deviceCard.model, deviceCard.location ? `📍 ${deviceCard.location}` : '', deviceCard.latency_ms > 0 ? `${deviceCard.latency_ms.toFixed(1)} ms` : ''].filter(Boolean).join(' · ')}
                    </div>
                    {deviceCard.notes && (
                      <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>{deviceCard.notes}</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenDevice(deviceCard.id)
                        onClose()
                      }}
                      style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                    >
                      ⚙️ Abrir Propriedades
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeviceCard(null)}
                      style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 15 }}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11, marginBottom: 12 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: '#16a34a' }} /> Device UP</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: '#dc2626' }} /> Device DOWN</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: '#d97706' }} /> Reservado / Manual</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: '#1e293b', border: '1px solid #334155' }} /> Livre</span>
              </div>

              {detail.grid && detail.grid.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#cbd5e1', marginBottom: 8 }}>
                    🐝 Colmeia de Endereços ({detail.grid.length} IPs · {gridCols} colunas)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {(() => {
                      const rows: string[][] = []
                      for (let i = 0; i < detail.grid.length; i += gridCols) {
                        rows.push(detail.grid.slice(i, i + gridCols))
                      }
                      return rows.map((row, rIdx) => (
                        <div key={rIdx} style={{ display: 'flex', gap: 3, marginLeft: rIdx % 2 === 1 ? 18 : 0 }}>
                          {row.map((ip, cIdx) => {
                            const h = hostMap.get(ip)
                            const idx = rIdx * gridCols + cIdx
                            const isNetOrBcast = detail.bits <= 30 && (idx === 0 || idx === detail.grid!.length - 1)
                            const lastOct = ip.split('.').pop() || ip
                            let bg = '#0f172a'
                            let border = '#334155'
                            let fg = '#64748b'
                            if (h?.source === 'device') {
                              bg = h.device_status === 'down' ? '#7f1d1d' : '#14532d'
                              border = h.device_status === 'down' ? '#ef4444' : '#22c55e'
                              fg = '#f8fafc'
                            } else if (h?.source === 'manual') {
                              bg = '#78350f'
                              border = '#f59e0b'
                              fg = '#fef3c7'
                            } else if (isNetOrBcast) {
                              bg = '#1e293b'
                              border = '#475569'
                              fg = '#94a3b8'
                            }
                            return (
                              <div
                                key={ip}
                                title={
                                  h
                                    ? `${ip} — ${h.hostname || h.status} (${h.source === 'device' ? 'Device' : 'Manual'})`
                                    : isNetOrBcast
                                      ? `${ip} (Rede/Broadcast)`
                                      : `${ip} — Livre (clique para reservar)`
                                }
                                onClick={() => {
                                  if (h?.source === 'device' && h.device_id) {
                                    openDeviceCard(h.device_id)
                                  } else if (canWrite && !isNetOrBcast) {
                                    setAddrModal({
                                      id: h?.id,
                                      ip,
                                      hostname: h?.hostname || '',
                                      description: h?.description || '',
                                      status: h?.status || 'reserved'
                                    })
                                  }
                                }}
                                style={{
                                  width: 34,
                                  height: 30,
                                  borderRadius: 7,
                                  background: bg,
                                  border: `1px solid ${border}`,
                                  color: fg,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: 10,
                                  fontWeight: h ? 700 : 500,
                                  fontFamily: 'JetBrains Mono, monospace',
                                  cursor: h?.device_id || (canWrite && !isNetOrBcast) ? 'pointer' : 'default',
                                  userSelect: 'none'
                                }}
                              >
                                .{lastOct}
                              </div>
                            )
                          })}
                        </div>
                      ))
                    })()}
                  </div>
                </div>
              )}

              <div>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#cbd5e1', marginBottom: 6 }}>
                  📋 Endereços Ocupados / Reservados ({detail.hosts.length})
                </div>
                <div style={{ border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                    <thead>
                      <tr style={{ background: 'var(--noc-input, #0f172a)', color: '#94a3b8', textAlign: 'left' }}>
                        <th style={{ padding: '6px 8px' }}>IP</th>
                        <th style={{ padding: '6px 8px' }}>Origem</th>
                        <th style={{ padding: '6px 8px' }}>Hostname / Device</th>
                        <th style={{ padding: '6px 8px' }}>Descrição</th>
                        <th style={{ padding: '6px 8px', textAlign: 'right' }}>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.hosts.map((h) => (
                        <tr key={`${h.source}-${h.ip}`} style={{ borderTop: '1px solid var(--noc-border, #1e293b)' }}>
                          <td style={{ padding: '6px 8px', fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}>{h.ip}</td>
                          <td style={{ padding: '6px 8px' }}>
                            {h.source === 'device' ? (
                              <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: h.device_status === 'down' ? '#7f1d1d' : '#14532d', color: '#fff' }}>
                                DEVICE ({(h.device_status || 'up').toUpperCase()})
                              </span>
                            ) : (
                              <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: '#78350f', color: '#fde68a' }}>
                                {h.status.toUpperCase()}
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '6px 8px', fontWeight: 600 }}>{h.hostname || '-'}</td>
                          <td style={{ padding: '6px 8px', color: '#94a3b8' }}>{h.description || '-'}</td>
                          <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                            {h.source === 'device' && h.device_id ? (
                              <button
                                type="button"
                                onClick={() => openDeviceCard(h.device_id!)}
                                style={{ background: '#1e293b', color: '#38bdf8', border: '1px solid #334155', borderRadius: 4, padding: '2px 7px', cursor: 'pointer', fontSize: 10.5 }}
                              >
                                Ver Card
                              </button>
                            ) : (
                              canWrite && h.id && (
                                <button
                                  type="button"
                                  onClick={() => fetch(`/api/ipam/addresses/${h.id}`, { method: 'DELETE' }).then(() => { loadHosts(detail.prefix_id); loadPrefixes() })}
                                  style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 4, padding: '2px 7px', cursor: 'pointer', fontSize: 10.5 }}
                                >
                                  Liberar
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      ))}
                      {detail.hosts.length === 0 && (
                        <tr>
                          <td colSpan={5} style={{ padding: 14, textAlign: 'center', color: '#64748b' }}>
                            Nenhum IP em uso ou reservado neste prefixo.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {addrModal && detail && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 160 }}
          onClick={() => setAddrModal(null)}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 16, width: 380, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#38bdf8' }}>Reservar / Editar IP em {detail.cidr}</strong>
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input style={inp} placeholder="Endereço IP (IPv4 ou IPv6)" value={addrModal.ip} onChange={(e) => setAddrModal({ ...addrModal, ip: e.target.value })} />
              <input style={inp} placeholder="Hostname / Descrição curta" value={addrModal.hostname} onChange={(e) => setAddrModal({ ...addrModal, hostname: e.target.value })} />
              <input style={inp} placeholder="Observações" value={addrModal.description} onChange={(e) => setAddrModal({ ...addrModal, description: e.target.value })} />
              <select style={inp} value={addrModal.status} onChange={(e) => setAddrModal({ ...addrModal, status: e.target.value })}>
                <option value="reserved">Reservado</option>
                <option value="active">Ativo</option>
                <option value="dhcp">Pool DHCP</option>
              </select>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" onClick={() => setAddrModal(null)} style={{ background: 'transparent', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button type="button" onClick={saveAddress} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}>
                  Salvar IP
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </FloatingModal>
  )
}

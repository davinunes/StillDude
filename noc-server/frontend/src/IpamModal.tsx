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
  grid_page?: number
  grid_total_pages?: number
  grid_slice_cidr?: string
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

interface IpamFolder {
  id: number
  name: string
  description: string
  prefix_count: number
}

export function IpamModal({ canWrite, onOpenDevice, onClose }: Props) {
  const [folders, setFolders] = useState<IpamFolder[]>([])
  const [prefixes, setPrefixes] = useState<PrefixItem[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const v = Number(localStorage.getItem('noc_ipam_selected_id') || 0)
    return v > 0 ? v : null
  })
  const [detail, setDetail] = useState<PrefixHostsResp | null>(null)
  const [gridPage, setGridPage] = useState(0)
  const [familyFilter, setFamilyFilter] = useState<'all' | '4' | '6'>('all')
  const [search, setSearch] = useState('')
  const [checkedIds, setCheckedIds] = useState<number[]>([])
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const [collapsedNodes, setCollapsedNodes] = useState<Record<number, boolean>>({})

  const [newNet, setNewNet] = useState('Default')
  const [newCidr, setNewCidr] = useState('')
  const [newVlan, setNewVlan] = useState(0)
  const [newDesc, setNewDesc] = useState('')

  const [addrModal, setAddrModal] = useState<{ ip: string; hostname: string; description: string; status: string; id?: number } | null>(null)
  const [editPrefix, setEditPrefix] = useState<{ id: number; network_name: string; cidr: string; vlan_id: number; description: string; status: string } | null>(null)
  const [folderModal, setFolderModal] = useState<{ id?: number; name: string; description: string } | null>(null)
  const [splitModal, setSplitModal] = useState<{
    prefix: PrefixItem
    mode: 'single' | 'all'
    subCidr: string
    subDesc: string
    subVlan: number
    subStatus: string
    newLen: number
    deleteParent: boolean
  } | null>(null)
  const [deviceCard, setDeviceCard] = useState<DeviceCardDetail | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const gridWrapRef = useRef<HTMLDivElement>(null)
  const [gridCols, setGridCols] = useState(16)
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768)
  const [mobileTab, setMobileTab] = useState<'list' | 'detail'>('list')

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    const el = gridWrapRef.current
    if (!el) return
    const updateCols = () => {
      const w = el.clientWidth
      if (w > 120) {
        setGridCols(Math.max(4, Math.floor((w - 36) / 34)))
      }
    }
    updateCols()
    const ro = new ResizeObserver(updateCols)
    ro.observe(el)
    return () => ro.disconnect()
  }, [detail?.prefix_id])

  const loadFolders = () => {
    fetch('/api/ipam/folders')
      .then((r) => r.json())
      .then((list: IpamFolder[]) => {
        const arr = Array.isArray(list) ? list : []
        setFolders(arr)
        if (arr.length > 0 && !arr.some((f) => f.name === newNet)) {
          setNewNet(arr[0].name)
        }
      })
      .catch(() => {})
  }

  const loadPrefixes = () => {
    loadFolders()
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

  const loadHosts = (id: number, page = 0) => {
    fetch(`/api/ipam/prefixes/${id}/hosts?page=${page}`)
      .then((r) => r.json())
      .then((d: PrefixHostsResp) => {
        setDetail(d)
        setGridPage(d.grid_page ?? page)
      })
      .catch(() => {})
  }

  useEffect(() => {
    loadPrefixes()
  }, [])

  useEffect(() => {
    if (selectedId != null) {
      localStorage.setItem('noc_ipam_selected_id', String(selectedId))
      setDeviceCard(null)
      setGridPage(0)
      loadHosts(selectedId, 0)
    }
  }, [selectedId])

  const openDeviceCard = (devId: number) => {
    fetch(`/api/devices/${devId}`)
      .then((r) => r.json())
      .then((d) => {
        const dev = d?.device ?? d
        if (dev?.id) setDeviceCard(dev)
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
    const baseAddr = p.cidr.split('/')[0]
    const defaultSubLen = p.family === 4 ? Math.min(maxB, currentB + 4) : Math.min(maxB, currentB + 16)
    setSplitModal({
      prefix: p,
      mode: 'single',
      subCidr: `${baseAddr}/${defaultSubLen}`,
      subDesc: p.description || '',
      subVlan: p.vlan_id || 0,
      subStatus: 'active',
      newLen: Math.min(maxB, currentB + 1),
      deleteParent: false
    })
  }

  const submitSplit = () => {
    if (!splitModal) return
    const p = splitModal.prefix
    setMsg(null)
    const payload =
      splitModal.mode === 'single'
        ? {
            sub_cidr: splitModal.subCidr.trim(),
            description: splitModal.subDesc.trim(),
            vlan_id: Number(splitModal.subVlan) || 0,
            status: splitModal.subStatus || 'active'
          }
        : {
            new_prefix_len: Number(splitModal.newLen),
            delete_parent: splitModal.deleteParent
          }
    fetch(`/api/ipam/prefixes/${p.id}/split`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao dividir')
        setSplitModal(null)
        setMsg(
          splitModal.mode === 'single'
            ? `✓ Sub-rede ${d.created?.[0] || ''} criada dentro de ${p.cidr}`
            : `✓ ${p.cidr} dividido em ${d.created?.length || 0} sub-redes`
        )
        loadPrefixes()
        if (d.id) setSelectedId(d.id)
      })
      .catch((e) => setMsg(`❌ ${e instanceof Error ? e.message : 'Erro'}`))
  }

  const saveFolder = () => {
    if (!folderModal || !folderModal.name.trim()) return
    setMsg(null)
    const isEdit = Boolean(folderModal.id)
    fetch(isEdit ? `/api/ipam/folders/${folderModal.id}` : '/api/ipam/folders', {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: folderModal.name.trim(), description: folderModal.description.trim() })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao salvar pasta')
        const savedName = folderModal.name.trim()
        setFolderModal(null)
        setNewNet(savedName)
        setMsg(`✓ Pasta "${savedName}" salva`)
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
        loadHosts(detail.prefix_id, gridPage)
        loadPrefixes()
      })
      .catch((e) => window.alert(e instanceof Error ? e.message : 'Erro'))
  }

  const saveEditPrefix = () => {
    if (!editPrefix) return
    setMsg(null)
    fetch(`/api/ipam/prefixes/${editPrefix.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network_name: editPrefix.network_name.trim() || 'Default',
        cidr: editPrefix.cidr.trim(),
        vlan_id: Number(editPrefix.vlan_id) || 0,
        description: editPrefix.description.trim(),
        status: editPrefix.status || 'active'
      })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao editar prefixo')
        const editedId = editPrefix.id
        setEditPrefix(null)
        setMsg(`✓ Prefixo ${d.cidr} atualizado`)
        loadPrefixes()
        if (detail?.prefix_id === editedId) loadHosts(editedId, gridPage)
      })
      .catch((e) => setMsg(`❌ ${e instanceof Error ? e.message : 'Erro'}`))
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

    for (const f of folders) {
      if (!q && familyFilter === 'all' && !byFolder.has(f.name)) {
        byFolder.set(f.name, [])
      }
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
  }, [filteredPrefixes, folders, q, familyFilter])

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
          onClick={() => {
            setSelectedId(p.id)
            if (isMobile) setMobileTab('detail')
          }}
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
              <strong style={{ fontSize: 12, fontFamily: 'JetBrains Mono, monospace', color: 'var(--noc-text, #e2e8f0)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.cidr}
              </strong>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              {p.vlan_id > 0 && (
                <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: '#1e293b', color: '#fbbf24', border: '1px solid #475569', fontWeight: 600 }}>
                  V{p.vlan_id}
                </span>
              )}
              <span
                style={{
                  fontSize: 9.5,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: p.status === 'container' ? '#3b0764' : p.status === 'reserved' ? '#78350f' : p.status === 'deprecated' ? '#334155' : '#14532d',
                  color: p.status === 'container' ? '#e9d5ff' : p.status === 'reserved' ? '#fde68a' : p.status === 'deprecated' ? '#cbd5e1' : '#86efac',
                  fontWeight: 700
                }}
              >
                {p.status === 'container' ? 'Container' : p.status === 'reserved' ? 'Reserv.' : p.status === 'deprecated' ? 'Obsol.' : 'Ativo'}
              </span>
              <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 4, background: p.family === 6 ? '#3b0764' : '#0c4a6e', color: p.family === 6 ? '#d8b4fe' : '#7dd3fc', fontWeight: 700 }}>
                v{p.family}
              </span>
            </div>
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
                onClick={() =>
                  setEditPrefix({
                    id: p.id,
                    network_name: p.network_name,
                    cidr: p.cidr,
                    vlan_id: p.vlan_id,
                    description: p.description,
                    status: p.status || 'active'
                  })
                }
                style={{ background: '#1e293b', color: '#fcd34d', border: '1px solid #334155', borderRadius: 4, padding: '2px 7px', fontSize: 10, cursor: 'pointer' }}
              >
                ✏️ Editar
              </button>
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
      minWidth={isMobile ? 300 : 680}
      minHeight={420}
      zIndex={142}
      initialMaximized={true}
      onClose={onClose}
    >
      {isMobile && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
          <button
            type="button"
            onClick={() => setMobileTab('list')}
            style={{
              flex: 1,
              padding: '7px 10px',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              background: mobileTab === 'list' ? '#0284c7' : 'var(--noc-input, #0f172a)',
              color: mobileTab === 'list' ? '#fff' : 'var(--noc-text, #e2e8f0)',
              border: `1px solid ${mobileTab === 'list' ? '#38bdf8' : 'var(--noc-border, #334155)'}`
            }}
          >
            📁 Prefixos ({prefixes.length})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('detail')}
            style={{
              flex: 1,
              padding: '7px 10px',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              background: mobileTab === 'detail' ? '#0284c7' : 'var(--noc-input, #0f172a)',
              color: mobileTab === 'detail' ? '#fff' : 'var(--noc-text, #e2e8f0)',
              border: `1px solid ${mobileTab === 'detail' ? '#38bdf8' : 'var(--noc-border, #334155)'}`
            }}
          >
            🐝 Colmeia {detail ? `(${detail.cidr})` : ''}
          </button>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '350px 1fr', gap: 14 }}>
        <div style={{ display: isMobile && mobileTab !== 'list' ? 'none' : 'flex', flexDirection: 'column', minHeight: 0, borderRight: isMobile ? 'none' : '1px solid var(--noc-border, #1e293b)', paddingRight: isMobile ? 0 : 12, gap: 8 }}>
          {canWrite && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 700, fontSize: 11.5, color: '#38bdf8' }}>+ Cadastrar Sub-rede</span>
                <button
                  type="button"
                  onClick={() => setFolderModal({ name: '', description: '' })}
                  style={{ background: '#1e293b', color: '#fcd34d', border: '1px solid #334155', borderRadius: 5, padding: '2px 8px', fontSize: 10.5, fontWeight: 600, cursor: 'pointer' }}
                >
                  📁 + Nova Pasta
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 82px', gap: 6 }}>
                <select style={inp} value={newNet} onChange={(e) => setNewNet(e.target.value)} title="Pasta de destino">
                  {folders.length === 0 && <option value="Default">Default</option>}
                  {folders.map((f) => (
                    <option key={f.id} value={f.name}>
                      📁 {f.name}
                    </option>
                  ))}
                </select>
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
              const fObj = folders.find((f) => f.name === folder)
              return (
                <div key={folder}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, marginBottom: 4 }}>
                    <button
                      type="button"
                      onClick={() => setCollapsedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }))}
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        padding: '4px 2px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        color: 'var(--noc-text, #cbd5e1)',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: 'pointer',
                        textAlign: 'left'
                      }}
                    >
                      <span style={{ fontSize: 10, color: '#94a3b8' }}>{fCollapsed ? '▸' : '▾'}</span>
                      <span>📁 {folder}</span>
                    </button>
                    {canWrite && fObj && (
                      <div style={{ display: 'flex', gap: 3 }}>
                        <button
                          type="button"
                          title="Renomear pasta"
                          onClick={() => setFolderModal({ id: fObj.id, name: fObj.name, description: fObj.description || '' })}
                          style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 11, padding: '2px 4px' }}
                        >
                          ✏️
                        </button>
                        {roots.length === 0 && (
                          <button
                            type="button"
                            title="Excluir pasta vazia"
                            onClick={() => {
                              if (!window.confirm(`Excluir pasta "${fObj.name}"?`)) return
                              fetch(`/api/ipam/folders/${fObj.id}`, { method: 'DELETE' })
                                .then(async (r) => {
                                  const d = await r.json().catch(() => ({}))
                                  if (!r.ok) throw new Error(d.error || 'Erro ao excluir pasta')
                                  loadPrefixes()
                                })
                                .catch((e) => setMsg(`❌ ${e instanceof Error ? e.message : 'Erro'}`))
                            }}
                            style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 11, padding: '2px 4px' }}
                          >
                            🗑
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {!fCollapsed && roots.map((r) => renderTreeNode(r, 0))}
                  {!fCollapsed && roots.length === 0 && (
                    <div style={{ fontSize: 10.5, color: '#64748b', paddingLeft: 18, marginBottom: 4 }}>Pasta vazia</div>
                  )}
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

        <div ref={gridWrapRef} style={{ display: isMobile && mobileTab !== 'detail' ? 'none' : 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto', paddingRight: 4 }}>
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
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() =>
                        setEditPrefix({
                          id: detail.prefix_id,
                          network_name: detail.network_name,
                          cidr: detail.cidr,
                          vlan_id: detail.vlan_id,
                          description: detail.description,
                          status: detail.status || 'active'
                        })
                      }
                      style={{ background: '#1e293b', color: '#fcd34d', border: '1px solid #334155', borderRadius: 6, padding: '6px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                    >
                      ✏️ Editar Rede / Prefixo
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddrModal({ ip: '', hostname: '', description: '', status: 'reserved' })}
                      style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                    >
                      + Reservar / Alocar IP
                    </button>
                  </div>
                )}
              </div>

              {deviceCard && (
                <div style={{ position: 'sticky', top: 0, zIndex: 25, marginBottom: 14, padding: 12, borderRadius: 8, background: 'var(--noc-input, #0f172a)', border: '1px solid #38bdf8', boxShadow: '0 8px 24px rgba(0,0,0,0.45)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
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

              {detail.grid && detail.grid.length > 0 && (() => {
                const CHILD_COLORS = ['#38bdf8', '#c084fc', '#f472b6', '#2dd4bf', '#fb923c', '#818cf8']
                const detailParsed = parseCidrBigInt(detail.cidr, detail.family)
                const childSubnets = detailParsed
                  ? prefixes
                      .filter((p) => p.id !== detail.prefix_id && p.family === detail.family)
                      .map((p) => ({ p, parsed: parseCidrBigInt(p.cidr, p.family) }))
                      .filter((x): x is { p: PrefixItem; parsed: { net: bigint; bits: number; maxBits: number } } =>
                        Boolean(x.parsed && cidrContains(detailParsed, x.parsed) && x.parsed.bits > detailParsed.bits)
                      )
                      .sort((a, b) => a.parsed.bits - b.parsed.bits || a.p.cidr.localeCompare(b.p.cidr))
                      .map((x, idx) => ({ ...x, color: CHILD_COLORS[idx % CHILD_COLORS.length] }))
                  : []

                const findChildSubnet = (ipStr: string) => {
                  if (childSubnets.length === 0) return null
                  const ipParsed = parseCidrBigInt(`${ipStr}/${detail.family === 6 ? 128 : 32}`, detail.family)
                  if (!ipParsed) return null
                  let best: (typeof childSubnets)[number] | null = null
                  for (const cs of childSubnets) {
                    if (cidrContains(cs.parsed, ipParsed)) {
                      if (!best || cs.parsed.bits > best.parsed.bits) best = cs
                    }
                  }
                  return best
                }

                const rows: string[][] = []
                for (let i = 0; i < detail.grid.length; i += gridCols) {
                  rows.push(detail.grid.slice(i, i + gridCols))
                }

                return (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: '#cbd5e1' }}>
                      🐝 Colmeia de Endereços ({detail.grid_slice_cidr || detail.cidr} · {detail.grid.length} IPs · {gridCols} colunas)
                    </div>
                    {(detail.grid_total_pages ?? 1) > 1 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          disabled={gridPage <= 0}
                          onClick={() => loadHosts(detail.prefix_id, Math.max(0, gridPage - 1))}
                          style={{ background: '#1e293b', color: gridPage <= 0 ? '#475569' : '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '3px 8px', fontSize: 11, cursor: gridPage <= 0 ? 'default' : 'pointer' }}
                        >
                          ◀ Anterior
                        </button>
                        <span style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'JetBrains Mono, monospace' }}>
                          Bloco {gridPage + 1} / {detail.grid_total_pages}
                        </span>
                        <button
                          type="button"
                          disabled={gridPage >= (detail.grid_total_pages ?? 1) - 1}
                          onClick={() => loadHosts(detail.prefix_id, Math.min((detail.grid_total_pages ?? 1) - 1, gridPage + 1))}
                          style={{ background: '#1e293b', color: gridPage >= (detail.grid_total_pages ?? 1) - 1 ? '#475569' : '#e2e8f0', border: '1px solid #334155', borderRadius: 5, padding: '3px 8px', fontSize: 11, cursor: gridPage >= (detail.grid_total_pages ?? 1) - 1 ? 'default' : 'pointer' }}
                        >
                          Próxima ▶
                        </button>
                      </div>
                    )}
                  </div>
                  {childSubnets.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                      <span style={{ fontSize: 10.5, color: '#94a3b8' }}>Sub-redes filhas:</span>
                      {childSubnets.map((cs) => (
                        <button
                          key={cs.p.id}
                          type="button"
                          onClick={() => setSelectedId(cs.p.id)}
                          title={`Abrir sub-rede ${cs.p.cidr}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            background: 'rgba(15, 23, 42, 0.9)',
                            color: '#e2e8f0',
                            border: `1px solid ${cs.color}`,
                            boxShadow: `0 0 8px ${cs.color}44`,
                            borderRadius: 5,
                            padding: '2px 8px',
                            fontSize: 10.5,
                            fontFamily: 'JetBrains Mono, monospace',
                            cursor: 'pointer'
                          }}
                        >
                          <span style={{ width: 8, height: 8, borderRadius: 2, background: cs.color }} />
                          <span>{cs.p.cidr}</span>
                          {cs.p.vlan_id > 0 && <span style={{ color: '#fbbf24' }}>V{cs.p.vlan_id}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                  {(detail.grid_total_pages ?? 1) > 1 && detail.hosts.length > 0 && (() => {
                    const baseParts = detail.cidr.split('/')[0].split('.').map(Number)
                    if (baseParts.length !== 4) return null
                    const baseU32 = ((baseParts[0] << 24) | (baseParts[1] << 16) | (baseParts[2] << 8) | baseParts[3]) >>> 0
                    const sliceMap = new Map<number, { label: string; count: number }>()
                    for (const h of detail.hosts) {
                      const hp = h.ip.split('.').map(Number)
                      if (hp.length !== 4) continue
                      const hU32 = ((hp[0] << 24) | (hp[1] << 16) | (hp[2] << 8) | hp[3]) >>> 0
                      const pageIdx = Math.floor((hU32 - baseU32) / 256)
                      if (pageIdx >= 0 && pageIdx < (detail.grid_total_pages ?? 1)) {
                        const prev = sliceMap.get(pageIdx)
                        sliceMap.set(pageIdx, { label: `${hp[0]}.${hp[1]}.${hp[2]}.0/24`, count: (prev?.count || 0) + 1 })
                      }
                    }
                    const slices = Array.from(sliceMap.entries()).sort((a, b) => a[0] - b[0]).slice(0, 16)
                    if (slices.length === 0) return null
                    return (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
                        <span style={{ fontSize: 10.5, color: '#94a3b8' }}>Blocos ocupados:</span>
                        {slices.map(([pg, info]) => (
                          <button
                            key={pg}
                            type="button"
                            onClick={() => loadHosts(detail.prefix_id, pg)}
                            style={{
                              background: pg === gridPage ? '#0284c7' : '#0f172a',
                              color: pg === gridPage ? '#fff' : '#38bdf8',
                              border: `1px solid ${pg === gridPage ? '#38bdf8' : '#334155'}`,
                              borderRadius: 4,
                              padding: '2px 7px',
                              fontSize: 10.5,
                              fontFamily: 'JetBrains Mono, monospace',
                              cursor: 'pointer'
                            }}
                          >
                            {info.label} ({info.count})
                          </button>
                        ))}
                      </div>
                    )
                  })()}
                  <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', paddingBottom: 22, paddingLeft: 2 }}>
                    {rows.map((row, rIdx) => (
                      <div key={rIdx} style={{ display: 'flex', alignItems: 'flex-start', marginTop: rIdx === 0 ? 0 : -15 }}>
                        {row.map((ip, cIdx) => {
                          const h = hostMap.get(ip)
                          const idx = rIdx * gridCols + cIdx
                          const isNetOrBcast = detail.bits <= 30 && (idx === 0 || idx === detail.grid!.length - 1)
                          const lastOct = ip.split('.').pop() || ip
                          const cs = findChildSubnet(ip)
                          let bg = 'var(--noc-input, #0f172a)'
                          let border = 'var(--noc-border, #334155)'
                          let fg = 'var(--noc-muted, #64748b)'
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
                                (h
                                  ? `${ip} — ${h.hostname || h.status} (${h.source === 'device' ? 'Device' : 'Manual'})`
                                  : isNetOrBcast
                                    ? `${ip} (Rede/Broadcast)`
                                    : `${ip} — Livre (clique para reservar)`) +
                                (cs ? ` • Sub-rede: ${cs.p.cidr}` : '')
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
                                position: 'relative',
                                width: 42,
                                height: 34,
                                flexShrink: 0,
                                marginLeft: cIdx === 0 ? 0 : -8,
                                marginTop: cIdx % 2 === 1 ? 19 : 0,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: fg,
                                fontSize: 10,
                                fontWeight: h ? 700 : 500,
                                fontFamily: 'JetBrains Mono, monospace',
                                cursor: h?.device_id || (canWrite && !isNetOrBcast) ? 'pointer' : 'default',
                                userSelect: 'none',
                                zIndex: 1
                              }}
                            >
                              <svg
                                viewBox="0 0 42 34"
                                width={42}
                                height={34}
                                style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
                              >
                                <polygon
                                  points="10,1.5 32,1.5 40.5,17 32,32.5 10,32.5 1.5,17"
                                  fill={bg}
                                  stroke={border}
                                  strokeWidth={1.2}
                                />
                              </svg>
                              <span style={{ position: 'relative', zIndex: 1 }}>.{lastOct}</span>
                            </div>
                          )
                        })}
                      </div>
                    ))}
                    {childSubnets.length > 0 && (() => {
                      const perimeterPaths = childSubnets.map((cs) => {
                        const cellSet = new Set<number>()
                        detail.grid!.forEach((ipStr, i) => {
                          const ipP = parseCidrBigInt(`${ipStr}/${detail.family === 6 ? 128 : 32}`, detail.family)
                          if (ipP && cidrContains(cs.parsed, ipP)) cellSet.add(i)
                        })
                        if (cellSet.size === 0) return null
                        const parts: string[] = []
                        const hasCell = (r: number, c: number) => {
                          if (r < 0 || c < 0 || c >= gridCols) return false
                          const ni = r * gridCols + c
                          return ni < detail.grid!.length && cellSet.has(ni)
                        }
                        cellSet.forEach((idx) => {
                          const r = Math.floor(idx / gridCols)
                          const c = idx % gridCols
                          const x0 = c * 34
                          const y0 = r * 38 + (c % 2 === 1 ? 19 : 0)
                          const v: [number, number][] = [
                            [x0 + 10, y0 + 0.5],
                            [x0 + 32, y0 + 0.5],
                            [x0 + 41.5, y0 + 17],
                            [x0 + 32, y0 + 33.5],
                            [x0 + 10, y0 + 33.5],
                            [x0 + 0.5, y0 + 17]
                          ]
                          const odd = c % 2 === 1
                          const neighbors: [number, number][] = [
                            [r - 1, c],
                            [odd ? r : r - 1, c + 1],
                            [odd ? r + 1 : r, c + 1],
                            [r + 1, c],
                            [odd ? r + 1 : r, c - 1],
                            [odd ? r : r - 1, c - 1]
                          ]
                          for (let e = 0; e < 6; e++) {
                            const [nr, nc] = neighbors[e]
                            if (!hasCell(nr, nc)) {
                              const p1 = v[e]
                              const p2 = v[(e + 1) % 6]
                              parts.push(`M${p1[0]} ${p1[1]}L${p2[0]} ${p2[1]}`)
                            }
                          }
                        })
                        return { id: cs.p.id, color: cs.color, d: parts.join(' ') }
                      }).filter((x): x is { id: number; color: string; d: string } => Boolean(x && x.d))
                      if (perimeterPaths.length === 0) return null
                      return (
                        <svg
                          width={gridCols * 34 + 10}
                          height={rows.length * 38 + 24}
                          style={{ position: 'absolute', top: 0, left: 2, pointerEvents: 'none', zIndex: 5, overflow: 'visible' }}
                        >
                          {perimeterPaths.map((pp) => (
                            <path
                              key={pp.id}
                              d={pp.d}
                              fill="none"
                              stroke={pp.color}
                              strokeWidth={2.5}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{ filter: `drop-shadow(0 0 4px ${pp.color}99)` }}
                            />
                          ))}
                        </svg>
                      )
                    })()}
                  </div>
                </div>
                )
              })()}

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
          onMouseDown={(e) => { if (e.target === e.currentTarget) setAddrModal(null) }}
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
      {editPrefix && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 160 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setEditPrefix(null) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 16, width: 400, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#fcd34d' }}>✏️ Editar Rede / Sub-rede</strong>
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ fontSize: 11, color: '#94a3b8' }}>Pasta</label>
              <select style={inp} value={editPrefix.network_name} onChange={(e) => setEditPrefix({ ...editPrefix, network_name: e.target.value })}>
                {!folders.some((f) => f.name === editPrefix.network_name) && (
                  <option value={editPrefix.network_name}>{editPrefix.network_name}</option>
                )}
                {folders.map((f) => (
                  <option key={f.id} value={f.name}>📁 {f.name}</option>
                ))}
              </select>
              <label style={{ fontSize: 11, color: '#94a3b8' }}>CIDR (IPv4 ou IPv6)</label>
              <input style={inp} placeholder="CIDR (ex: 10.0.0.0/24)" value={editPrefix.cidr} onChange={(e) => setEditPrefix({ ...editPrefix, cidr: e.target.value })} />
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 11, color: '#94a3b8' }}>VLAN</label>
                  <input style={inp} type="number" placeholder="VLAN" value={editPrefix.vlan_id || ''} onChange={(e) => setEditPrefix({ ...editPrefix, vlan_id: Number(e.target.value) || 0 })} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 11, color: '#94a3b8' }}>Status</label>
                  <select style={inp} value={editPrefix.status} onChange={(e) => setEditPrefix({ ...editPrefix, status: e.target.value })}>
                    <option value="active">Ativo</option>
                    <option value="container">Container</option>
                    <option value="reserved">Reservado</option>
                    <option value="deprecated">Obsoleto</option>
                  </select>
                </div>
              </div>
              <label style={{ fontSize: 11, color: '#94a3b8' }}>Descrição</label>
              <input style={inp} placeholder="Descrição" value={editPrefix.description} onChange={(e) => setEditPrefix({ ...editPrefix, description: e.target.value })} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" onClick={() => setEditPrefix(null)} style={{ background: 'transparent', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button type="button" onClick={saveEditPrefix} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}>
                  Salvar Alterações
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {folderModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 160 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setFolderModal(null) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 16, width: 380, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#fcd34d' }}>{folderModal.id ? '✏️ Renomear Pasta' : '📁 Nova Pasta IPAM'}</strong>
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ fontSize: 11, color: '#94a3b8' }}>Nome da Pasta</label>
              <input style={inp} placeholder="Ex: IP · Públicos, Backbone, Clientes" value={folderModal.name} onChange={(e) => setFolderModal({ ...folderModal, name: e.target.value })} />
              <label style={{ fontSize: 11, color: '#94a3b8' }}>Descrição (opcional)</label>
              <input style={inp} placeholder="Descrição" value={folderModal.description} onChange={(e) => setFolderModal({ ...folderModal, description: e.target.value })} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" onClick={() => setFolderModal(null)} style={{ background: 'transparent', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button type="button" onClick={saveFolder} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}>
                  Salvar Pasta
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {splitModal && (() => {
        const p = splitModal.prefix
        const maxB = p.family === 6 ? 128 : 32
        const curB = Number(p.cidr.split('/')[1] || 24)
        const baseAddr = p.cidr.split('/')[0]
        const stepChoices = p.family === 4
          ? [1, 2, 3, 4, 5, 6].map((d) => curB + d).filter((b) => b <= maxB)
          : [4, 8, 16, 32].map((d) => curB + d).filter((b) => b <= maxB)
        return (
          <div
            style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 160 }}
            onMouseDown={(e) => { if (e.target === e.currentTarget) setSplitModal(null) }}
          >
            <div
              style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 16, width: 440, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
              onClick={(e) => e.stopPropagation()}
            >
              <strong style={{ fontSize: 14, color: '#93c5fd' }}>✂️ Dividir / Criar Sub-rede em {p.cidr}</strong>
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <button
                  type="button"
                  onClick={() => setSplitModal({ ...splitModal, mode: 'single' })}
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 6,
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: splitModal.mode === 'single' ? '#0284c7' : '#0f172a',
                    color: splitModal.mode === 'single' ? '#fff' : '#94a3b8',
                    border: `1px solid ${splitModal.mode === 'single' ? '#38bdf8' : '#334155'}`
                  }}
                >
                  ➕ Criar 1 Sub-rede Dentro
                </button>
                <button
                  type="button"
                  onClick={() => setSplitModal({ ...splitModal, mode: 'all' })}
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 6,
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: splitModal.mode === 'all' ? '#7e22ce' : '#0f172a',
                    color: splitModal.mode === 'all' ? '#fff' : '#94a3b8',
                    border: `1px solid ${splitModal.mode === 'all' ? '#a855f7' : '#334155'}`
                  }}
                >
                  ✂️ Dividir em Blocos Iguais
                </button>
              </div>

              {splitModal.mode === 'single' ? (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>
                    Cria uma sub-rede específica dentro de <strong>{p.cidr}</strong> (pasta <strong>{p.network_name}</strong>):
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {stepChoices.map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setSplitModal({ ...splitModal, subCidr: `${baseAddr}/${b}` })}
                        style={{ background: '#1e293b', color: '#7dd3fc', border: '1px solid #334155', borderRadius: 4, padding: '2px 7px', fontSize: 10.5, cursor: 'pointer' }}
                      >
                        /{b}
                      </button>
                    ))}
                  </div>
                  <label style={{ fontSize: 11, color: '#94a3b8' }}>CIDR da Sub-rede</label>
                  <input style={inp} placeholder={`Ex: ${baseAddr}/${Math.min(maxB, curB + 4)}`} value={splitModal.subCidr} onChange={(e) => setSplitModal({ ...splitModal, subCidr: e.target.value })} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div style={{ flex: 1 }}>
                      <label style={{ fontSize: 11, color: '#94a3b8' }}>VLAN</label>
                      <input style={inp} type="number" value={splitModal.subVlan || ''} onChange={(e) => setSplitModal({ ...splitModal, subVlan: Number(e.target.value) || 0 })} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <label style={{ fontSize: 11, color: '#94a3b8' }}>Status</label>
                      <select style={inp} value={splitModal.subStatus} onChange={(e) => setSplitModal({ ...splitModal, subStatus: e.target.value })}>
                        <option value="active">Ativo</option>
                        <option value="reserved">Reservado</option>
                        <option value="container">Container</option>
                      </select>
                    </div>
                  </div>
                  <label style={{ fontSize: 11, color: '#94a3b8' }}>Descrição</label>
                  <input style={inp} placeholder="Descrição da sub-rede" value={splitModal.subDesc} onChange={(e) => setSplitModal({ ...splitModal, subDesc: e.target.value })} />
                </div>
              ) : (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>
                    Divide todo o bloco <strong>{p.cidr}</strong> em sub-redes iguais (máximo 256 blocos):
                  </div>
                  <label style={{ fontSize: 11, color: '#94a3b8' }}>Nova máscara (atual /{curB})</label>
                  <select style={inp} value={splitModal.newLen} onChange={(e) => setSplitModal({ ...splitModal, newLen: Number(e.target.value) })}>
                    {Array.from({ length: Math.min(8, maxB - curB) }, (_, i) => curB + i + 1).map((b) => (
                      <option key={b} value={b}>
                        /{b} ({1 << (b - curB)} sub-redes)
                      </option>
                    ))}
                  </select>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#cbd5e1', cursor: 'pointer', marginTop: 4 }}>
                    <input type="checkbox" checked={splitModal.deleteParent} onChange={(e) => setSplitModal({ ...splitModal, deleteParent: e.target.checked })} />
                    Remover prefixo pai após dividir (desmarcado = manter como Container)
                  </label>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                <button type="button" onClick={() => setSplitModal(null)} style={{ background: 'transparent', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button type="button" onClick={submitSplit} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}>
                  Confirmar
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </FloatingModal>
  )
}

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { StillDudeLogo } from './StillDudeLogo'
import { APP_VERSION } from './version'

const PIX_KEY = 'add68b02-adfc-49a8-be03-9f24d2dfe86c'
const PIX_DESC = 'Contribuicao projeto StillDude'
const GITHUB_URL = 'https://github.com/davinunes/StillDude'
const WIKI_URL = 'https://github.com/davinunes/StillDude/blob/main/docs/WIKI_FAQ.md'

function tlv(id: string, val: string): string {
  const len = String(val.length).padStart(2, '0')
  return `${id}${len}${val}`
}

function crc16ccitt(payload: string): string {
  let crc = 0xffff
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff
      } else {
        crc = (crc << 1) & 0xffff
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

function buildPixPayload(key: string, desc: string): string {
  const gui = tlv('00', 'br.gov.bcb.pix')
  const k = tlv('01', key)
  const d = tlv('02', desc.slice(0, 40))
  const mai = tlv('26', gui + k + d)
  const body =
    tlv('00', '01') +
    mai +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('58', 'BR') +
    tlv('59', 'DIGITAL INNOVATION TEC') +
    tlv('60', 'BRASILIA') +
    tlv('62', tlv('05', 'STILLDUDE')) +
    '6304'
  return body + crc16ccitt(body)
}

export function AboutModal({ onClose }: { onClose: () => void }) {
  const [qrUrl, setQrUrl] = useState<string>('')
  const [copied, setCopied] = useState<string | null>(null)
  const pixCode = buildPixPayload(PIX_KEY, PIX_DESC)

  useEffect(() => {
    QRCode.toDataURL(pixCode, {
      width: 170,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrUrl)
      .catch(() => {})
  }, [pixCode])

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopied(label)
    window.setTimeout(() => setCopied(null), 2200)
  }

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.8)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1400,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 680,
          maxWidth: '95vw',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 12,
          padding: 22,
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12.5,
          lineHeight: 1.55,
          boxShadow: '0 24px 64px rgba(0,0,0,0.7)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <StillDudeLogo size={40} />
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--noc-text, #f8fafc)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Still<span style={{ color: '#22D3EE' }}>Dude</span> — NOC Topology</span>
                <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: 'rgba(34, 211, 238, 0.16)', color: '#22D3EE', border: '1px solid rgba(34, 211, 238, 0.35)', fontFamily: 'JetBrains Mono, monospace' }}>
                  {APP_VERSION}
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#A855F7', fontWeight: 600 }}>
                Sucessor Espiritual do The Dude • Engenharia Colaborativa Humano + IA
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}
          >
            ✕
          </button>
        </div>

        <div style={{ background: 'var(--noc-input, rgba(15, 23, 42, 0.75))', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 14, marginBottom: 12 }}>
          <p style={{ margin: '0 0 8px 0' }}>
            O <strong>StillDude</strong> nasceu como um <strong>sucessor espiritual do The Dude da MikroTik</strong>, após a própria fabricante divulgar a descontinuidade definitiva da ferramenta. O objetivo é preservar a agilidade visual da topologia em mapas, a descoberta SNMP e a compatibilidade com bancos <code>dude.db</code>, trazendo uma arquitetura moderna em <strong>Go + SQLite WAL + React/SVG + Docker</strong> com métricas 64-bit, DDM multi-vendor, RBAC por Tenant, Terminal SSH Web, WinBox v4 Web e Navegador Remoto.
          </p>
          <p style={{ margin: 0, color: '#cbd5e1' }}>
            Neste projeto, o <strong>desenvolvedor atuou como Arquiteto de Software e Redes</strong> — definindo a visão do produto, regras reais de operação de provedor/NOC e validação em campo — enquanto <strong>toda a codificação, refatoração e testes foram assistidos por Inteligência Artificial (Antigravity / Gemini)</strong>, demonstrando na prática a velocidade e precisão da engenharia assistida por IA.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          <div style={{ background: 'rgba(15, 23, 42, 0.75)', border: '1px solid #1e293b', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 11, color: '#38bdf8', fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>
              Créditos & Idealização
            </div>
            <div style={{ fontWeight: 600, color: '#f8fafc' }}>Digital Innovation Tecnologia</div>
            <div style={{ fontSize: 11.5, color: '#94a3b8' }}>CNPJ: 61.733.714/0001-01</div>
            <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
              Créditos ao sócio idealizador e patrocinador da iniciativa.
            </div>
          </div>

          <div style={{ background: 'rgba(15, 23, 42, 0.75)', border: '1px solid #1e293b', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 11, color: '#38bdf8', fontWeight: 700, textTransform: 'uppercase' }}>
              Links Oficiais
            </div>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'block', background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '6px 10px', textDecoration: 'none', fontWeight: 600, fontSize: 12, textAlign: 'center' }}
            >
              🔗 Repositório Oficial no GitHub
            </a>
            <a
              href={WIKI_URL}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'block', background: '#312e81', color: '#e0e7ff', border: '1px solid #4f46e5', borderRadius: 6, padding: '6px 10px', textDecoration: 'none', fontWeight: 600, fontSize: 12, textAlign: 'center' }}
            >
              📖 Wiki & FAQ do StillDude
            </a>
          </div>
        </div>

        <div style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: 8, padding: 14, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          {qrUrl && (
            <div style={{ background: '#fff', padding: 6, borderRadius: 8, flexShrink: 0 }}>
              <img src={qrUrl} alt="QR Code PIX StillDude" style={{ display: 'block', width: 145, height: 145 }} />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#34d399', marginBottom: 4 }}>
              ☕ Apoie o Projeto StillDude via PIX
            </div>
            <div style={{ fontSize: 11.5, color: '#cbd5e1', marginBottom: 8 }}>
              Se o StillDude está ajudando a manter sua rede no ar, considere apoiar a evolução contínua do projeto!
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>
              Chave PIX (Aleatória): <code style={{ color: '#f8fafc', userSelect: 'all' }}>{PIX_KEY}</code>
              <br />
              Descrição no QR Code: <code style={{ color: '#a7f3d0' }}>{PIX_DESC}</code>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => copyText(PIX_KEY, 'Chave PIX copiada!')}
                style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
              >
                📋 Copiar Chave PIX
              </button>
              <button
                type="button"
                onClick={() => copyText(pixCode, 'PIX Copia e Cola copiado!')}
                style={{ background: '#1e293b', color: '#6ee7b7', border: '1px solid #059669', borderRadius: 6, padding: '6px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
              >
                📋 Copiar PIX Copia e Cola
              </button>
              {copied && <span style={{ fontSize: 11.5, color: '#34d399', alignSelf: 'center', fontWeight: 600 }}>✓ {copied}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

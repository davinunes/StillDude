export type ThemeMode = 'dark' | 'light'

export interface ThemeTokens {
  bg: string
  headerBg: string
  panelBg: string
  inputBg: string
  border: string
  text: string
  muted: string
  gridDot: string
  nodeFill: string
  linkBoxFill: string
  linkIdle: string
  submapFill: string
  submapText: string
  staticFill: string
  staticText: string
  networkFill: string
  networkText: string
  groupFill: string
  groupTitleBg: string
  groupTitleText: string
}

export const THEMES: Record<ThemeMode, ThemeTokens> = {
  dark: {
    bg: '#060b16',
    headerBg: '#091122',
    panelBg: '#0b1220',
    inputBg: '#0f172a',
    border: '#334155',
    text: '#e2e8f0',
    muted: '#94a3b8',
    gridDot: '#1e293b',
    nodeFill: '#091122',
    linkBoxFill: 'rgba(15, 23, 42, 0.92)',
    linkIdle: '#475569',
    submapFill: '#0f172a',
    submapText: '#c7d2fe',
    staticFill: '#0f172a',
    staticText: '#cbd5e1',
    networkFill: '#082f49',
    networkText: '#a5f3fc',
    groupFill: 'rgba(15, 23, 42, 0.35)',
    groupTitleBg: '#091122',
    groupTitleText: '#93c5fd'
  },
  light: {
    bg: '#f1f5f9',
    headerBg: '#ffffff',
    panelBg: '#ffffff',
    inputBg: '#f8fafc',
    border: '#cbd5e1',
    text: '#0f172a',
    muted: '#475569',
    gridDot: '#cbd5e1',
    nodeFill: '#ffffff',
    linkBoxFill: 'rgba(255, 255, 255, 0.94)',
    linkIdle: '#64748b',
    submapFill: '#eef2ff',
    submapText: '#3730a3',
    staticFill: '#f8fafc',
    staticText: '#334155',
    networkFill: '#ecfeff',
    networkText: '#0e7490',
    groupFill: 'rgba(59, 130, 246, 0.08)',
    groupTitleBg: '#ffffff',
    groupTitleText: '#1d4ed8'
  }
}

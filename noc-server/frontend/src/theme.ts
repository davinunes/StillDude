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
    bg: '#080817',
    headerBg: '#0c0c20',
    panelBg: '#101027',
    inputBg: '#141432',
    border: '#272752',
    text: '#F1F5F9',
    muted: '#94A3B8',
    gridDot: '#1e1e42',
    nodeFill: '#101027',
    linkBoxFill: 'rgba(16, 16, 39, 0.94)',
    linkIdle: '#475569',
    submapFill: '#141436',
    submapText: '#c7d2fe',
    staticFill: '#101027',
    staticText: '#cbd5e1',
    networkFill: '#0a2540',
    networkText: '#67E8F9',
    groupFill: 'rgba(16, 16, 39, 0.42)',
    groupTitleBg: '#101027',
    groupTitleText: '#22D3EE'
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

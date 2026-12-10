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
  submapStroke: string
  staticFill: string
  staticText: string
  networkFill: string
  networkText: string
  trafficText: string
  lagStroke: string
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
    submapStroke: '#818cf8',
    staticFill: '#101027',
    staticText: '#cbd5e1',
    networkFill: '#0a2540',
    networkText: '#67E8F9',
    trafficText: '#38bdf8',
    lagStroke: '#a855f7',
    groupFill: 'rgba(16, 16, 39, 0.42)',
    groupTitleBg: '#101027',
    groupTitleText: '#22D3EE'
  },
  light: {
    bg: '#E2E8F0',
    headerBg: '#F1F5F9',
    panelBg: '#F8FAFC',
    inputBg: '#FFFFFF',
    border: '#94A3B8',
    text: '#0F172A',
    muted: '#475569',
    gridDot: '#CBD5E1',
    nodeFill: '#FFFFFF',
    linkBoxFill: 'rgba(255, 255, 255, 0.96)',
    linkIdle: '#475569',
    submapFill: '#FFFFFF',
    submapText: '#1E40AF',
    submapStroke: '#2563EB',
    staticFill: '#FFFFFF',
    staticText: '#1E293B',
    networkFill: '#FFFFFF',
    networkText: '#0369A1',
    trafficText: '#0369A1',
    lagStroke: '#7E22CE',
    groupFill: 'rgba(37, 99, 235, 0.08)',
    groupTitleBg: '#FFFFFF',
    groupTitleText: '#1D4ED8'
  }
}

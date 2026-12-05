export function StillDudeLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" style={{ flexShrink: 0, display: 'block' }}>
      <defs>
        <linearGradient id="sdRingUi" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="50%" stopColor="#762BEB" />
          <stop offset="100%" stopColor="#D946EF" />
        </linearGradient>
        <linearGradient id="sdMoonUi" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A855F7" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.95" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="29" fill="#080817" stroke="url(#sdRingUi)" strokeWidth="3.2" />
      <circle cx="32" cy="32" r="24" fill="none" stroke="#762BEB" strokeOpacity="0.4" strokeWidth="1" />
      <path d="M23 19 A16 16 0 0 0 43 43 A12.5 12.5 0 0 1 23 19 Z" fill="url(#sdMoonUi)" />
      <path d="M28 16 A15 15 0 0 0 46 38 A12 12 0 0 1 28 16 Z" fill="url(#sdMoonUi)" fillOpacity="0.85" />
      <circle cx="13" cy="24" r="3" fill="#22D3EE" />
      <circle cx="49" cy="18" r="3.2" fill="#D946EF" />
      <circle cx="50" cy="43" r="2.8" fill="#67E8F9" />
      <circle cx="22" cy="52" r="2.8" fill="#A855F7" />
    </svg>
  )
}

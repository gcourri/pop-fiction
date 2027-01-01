import { INSTRUMENTS } from '../lib/instruments'

/** Le symbole Offbit : un égaliseur fait de six pastilles, une par couleur d'instrument. */
const DOTS = [[16, 83], [49, 83], [49, 50], [49, 17], [82, 83], [82, 50]] as const
const dots = DOTS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={15.5} fill={INSTRUMENTS[i].color} />)

/** Symbole seul : en haut du site sur téléphone. */
export function OffbitMark({ className = 'h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 1 98 98" className={`block w-auto shrink-0 ${className}`} role="img" aria-label="Offbit">
      {dots}
    </svg>
  )
}

/** Symbole et mot, à la couleur du texte. Les lettres sont dessinées, la ligne de base est à y = 0. */
export function OffbitLogo({ className = 'h-6' }: { className?: string }) {
  return (
    <svg viewBox="-107 -92 385 98" className={`block w-auto shrink-0 ${className}`} role="img" aria-label="Offbit">
      <g transform="translate(-105 -84) scale(.84)">{dots}</g>
      <g fill="none" stroke="currentColor" strokeWidth={14}>
        <circle cx={27} cy={-27} r={20} />
        <path d="M74 0V-62Q74 -79 91 -79H98M61 -47H96" />
        <path d="M114 0V-62Q114 -79 131 -79H138M101 -47H136" />
        <path d="M157 0V-86" />
        <circle cx={177} cy={-27} r={20} />
        <path d="M220 0V-54" />
        <path d="M249 -70V-24Q249 -7 265 -7H272M236 -47H272" />
      </g>
      <circle cx={220} cy={-74} r={9} fill="currentColor" />
    </svg>
  )
}

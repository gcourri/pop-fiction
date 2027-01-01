import { Check, ChevronDown } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import type { Band, useBands } from '../lib/bands'
import { useDropdown } from '../lib/useDropdown'
import { Logo } from './ui'

/** Le logo du groupe, ou son nom écrit s'il n'en a pas. */
function BandName({ band, logo }: { band: Band; logo: string }) {
  if (band.name === 'Pop Fiction') return <Logo className={logo} />
  return <span className="truncate font-display text-[19px] leading-tight font-semibold tracking-[-0.035em]">{band.name}</span>
}

/** Le groupe affiché. La flèche et le menu n'existent que si la personne joue dans plusieurs groupes. */
export default function BandMenu({ bands, band, choose, boxed = false }: ReturnType<typeof useBands> & { boxed?: boolean }) {
  const { open, setOpen, ref } = useDropdown<HTMLDivElement>()
  const navigate = useNavigate()
  const size = boxed ? 'h-[52px]' : 'h-[40px]'
  const several = bands.length > 1
  const box = `flex min-h-11 w-full min-w-0 items-center gap-2 ${boxed ? 'rounded-xl px-3' : 'justify-center'} ${boxed && several ? 'justify-between bg-card' : ''}`

  if (!several) return <Link to="/" className={box} aria-label={`${band.name}, accueil`}><BandName band={band} logo={size} /></Link>
  return (
    <div className="relative min-w-0" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className={box} aria-haspopup="menu" aria-expanded={open} aria-label={`${band.name}, changer de groupe`}>
        <BandName band={band} logo={size} />
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} strokeWidth={2.4} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label="Mes groupes" className={`menu-in absolute z-40 mt-2 overflow-hidden rounded-xl bg-card py-1 shadow-[0_12px_32px_-12px_rgba(13,13,12,0.45)] ${boxed ? 'left-0 w-full' : 'left-1/2 -ml-30 w-60'}`}>
          {bands.map((b) => (
            <button
              key={b.id}
              role="menuitemradio"
              aria-checked={b.id === band.id}
              onClick={() => {
                choose(b.id)
                setOpen(false)
                navigate('/')
              }}
              className={`flex min-h-13 w-full min-w-0 items-center justify-between gap-3 px-4 text-left hover:bg-accent-soft ${b.id === band.id ? '' : 'text-muted hover:text-ink'}`}
            >
              <BandName band={b} logo="h-[28px]" />
              {b.id === band.id && <Check className="h-4 w-4 shrink-0" strokeWidth={2.4} aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

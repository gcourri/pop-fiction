import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { contrast, LIMITS, PRESETS, sameTheme, savedTheme, saveTheme, tryTheme, useTrial, type SiteTheme } from '../../lib/theme'
import { Button, Card, Notice, PageTitle } from '../../components/ui'

const COLORS: { k: 'paper' | 'glow' | 'accent' | 'ink'; label: string }[] = [
  { k: 'paper', label: 'Fond' },
  { k: 'glow', label: 'Lumière' },
  { k: 'accent', label: 'Accent' },
  { k: 'ink', label: 'Texte' },
]
const DOSES: { k: 'light' | 'glass' | 'round'; label: string; unit: string }[] = [
  { k: 'light', label: 'Force de la lumière', unit: ' %' },
  { k: 'glass', label: 'Présence des cases', unit: ' %' },
  { k: 'round', label: 'Arrondi des cases', unit: ' px' },
]

/** On règle, tout le site change en direct sur cet appareil ; le groupe ne le voit qu'après « Enregistrer ». */
export default function AdminColors() {
  const trial = useTrial()
  const t = trial ?? savedTheme()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const set = (next: SiteTheme | null) => {
    setMsg(null)
    tryTheme(next)
  }

  async function save() {
    setBusy(true)
    const problem = await saveTheme(t)
    setBusy(false)
    setMsg(problem ? { kind: 'error', text: problem } : { kind: 'ok', text: 'Enregistré pour tout le groupe.' })
  }

  const hard = [contrast(t.ink, t.paper) < 4.5 && 'le texte', contrast(t.accent, t.paper) < 3 && 'l’accent'].filter(Boolean)

  return (
    <div>
      <Link to="/admin" className="mb-2 inline-flex min-h-9 items-center gap-1 text-muted hl"><ChevronLeft className="h-4 w-4" aria-hidden /> Admin</Link>
      <PageTitle>Couleurs</PageTitle>

      <h2 className="kicker-label px-0.5">Point de départ</h2>
      <div className="mt-2 mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PRESETS.map((p) => (
          <button key={p.name} onClick={() => set(p.theme)} aria-pressed={sameTheme(p.theme, t)}
            className={`glass flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-sm ${sameTheme(p.theme, t) ? 'glass-on' : 'text-muted'}`}>
            <span className="flex shrink-0 overflow-hidden rounded-full border border-line" aria-hidden>
              {[p.theme.paper, p.theme.glow, p.theme.accent].map((c) => <i key={c} className="h-4 w-2" style={{ background: c }} />)}
            </span>
            {p.name}
          </button>
        ))}
      </div>

      <h2 className="kicker-label px-0.5">Ta combinaison</h2>
      <Card className="mt-2">
        <div className="grid grid-cols-4 gap-2">
          {COLORS.map(({ k, label }) => (
            <label key={k} className="flex min-w-0 cursor-pointer flex-col items-center gap-1.5 text-center text-sm">
              <input type="color" value={t[k]} onChange={(e) => set({ ...t, [k]: e.target.value })} aria-label={label} className="swatch h-11 w-11 cursor-pointer" />
              {label}
              <span className="text-[10px] text-muted uppercase">{t[k]}</span>
            </label>
          ))}
        </div>
        <div className="mt-5 flex flex-col gap-3">
          {DOSES.map(({ k, label, unit }) => (
            <label key={k} className="block text-sm">
              <span className="flex justify-between"><span>{label}</span><span className="text-muted">{t[k]}{unit}</span></span>
              <input type="range" min={LIMITS[k][0]} max={LIMITS[k][1]} step={1} value={t[k]} onChange={(e) => set({ ...t, [k]: Number(e.target.value) })} className="mt-1 h-8 w-full accent-(--color-accent)" />
            </label>
          ))}
        </div>
        {hard.length > 0 && <p className="mt-3 text-sm text-amber-300" role="status">Difficile à lire : {hard.join(' et ')} se {hard.length > 1 ? 'confondent' : 'confond'} avec le fond.</p>}
      </Card>

      {msg && <div className="mt-3"><Notice kind={msg.kind}>{msg.text}</Notice></div>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={busy || !trial} onClick={save}>Enregistrer pour le groupe</Button>
        <Button variant="secondary" disabled={busy || !trial} onClick={() => set(null)}>Annuler l’essai</Button>
      </div>
      <p className="mt-3 text-sm text-muted">Promène-toi sur le site pour juger : ton essai te suit, et toi seul le vois.</p>
    </div>
  )
}

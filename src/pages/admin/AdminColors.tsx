import { ChevronLeft, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { applyColors, DEFAULT_COLORS, normalizeColors, rememberColors, type SiteColors } from '../../lib/theme'
import { Button, Card, Notice, PageTitle, Spinner } from '../../components/ui'

export default function AdminColors() {
  const [colors, setColors] = useState<SiteColors | null>(null)
  const saved = useRef<SiteColors | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    supabase.from('settings').select('color_dark, color_light, color_outline').eq('id', 1).single().then(({ data }) => {
      const d = data as { color_dark: string; color_light: string; color_outline: string } | null
      const c = d ? normalizeColors({ dark: d.color_dark, light: d.color_light, outline: d.color_outline ?? DEFAULT_COLORS.outline }) : DEFAULT_COLORS
      saved.current = c
      setColors(c)
      applyColors(c)
    })
    // En quittant la page sans enregistrer, on remet les couleurs enregistrées.
    return () => { if (saved.current) applyColors(saved.current) }
  }, [])

  if (!colors) return <Spinner />

  const change = (k: keyof SiteColors) => (e: { target: { value: string } }) => {
    const next = { ...colors, [k]: e.target.value }
    setColors(next)
    applyColors(next) // aperçu en direct sur tout le site
    setMsg(null)
  }

  async function save(c: SiteColors) {
    setBusy(true)
    setMsg(null)
    const { data, error } = await supabase.from('settings').update({ color_dark: c.dark, color_light: c.light, color_outline: c.outline }).eq('id', 1).select('id')
    setBusy(false)
    if (error || !data?.length) return setMsg({ kind: 'error', text: 'Couleurs refusées. Seul un admin peut les changer.' })
    saved.current = c
    setColors(c)
    rememberColors(c)
    setMsg({ kind: 'ok', text: 'Couleurs enregistrées pour tout le monde.' })
  }

  const isDefault = colors.dark === DEFAULT_COLORS.dark && colors.light === DEFAULT_COLORS.light && colors.outline === DEFAULT_COLORS.outline
  const dirty = saved.current && (colors.dark !== saved.current.dark || colors.light !== saved.current.light || colors.outline !== saved.current.outline)

  return (
    <div>
      <Link to="/admin" className="mb-2 inline-flex min-h-11 items-center gap-1 text-muted hl"><ChevronLeft className="h-4 w-4" aria-hidden /> Admin</Link>
      <PageTitle>Couleurs</PageTitle>
      <Card>
        <div className="flex flex-col gap-4">
          <Swatch label="Fonds" hint="Fonds des boutons, onglets et éléments sélectionnés" value={colors.dark} onChange={change('dark')} />
          <Swatch label="Texte" hint="Textes et liens colorés" value={colors.light} onChange={change('light')} />
          <Swatch label="Contours et icônes" hint="Contours, icônes, barre de lecture, voiles au survol et animations" value={colors.outline} onChange={change('outline')} />

          <div className="rounded-lg border border-line bg-paper p-3">
            <p className="mb-2 text-sm text-muted">Aperçu</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-12 w-12 items-center justify-center rounded-full border border-outline/60 bg-accent-soft text-accent-dark"><Play className="h-6 w-6" aria-hidden /></span>
              <span className="flex min-h-11 items-center rounded border border-outline/60 bg-accent-soft px-4 font-semibold text-accent-dark">Concert sélectionné</span>
              <span className="rounded border border-outline/70 bg-accent-soft px-2.5 py-0.5 text-sm font-semibold text-accent-dark">Veto</span>
            </div>
          </div>

          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !dirty} onClick={() => save(colors)}>Enregistrer</Button>
            <Button variant="secondary" disabled={busy || isDefault} onClick={() => save(DEFAULT_COLORS)}>Couleurs d’origine</Button>
          </div>
          <p className="text-sm text-muted">Les couleurs changent en direct pendant que tu les choisis. Elles ne s’appliquent aux autres qu’après « Enregistrer ».</p>
        </div>
      </Card>
    </div>
  )
}

function Swatch({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (e: { target: { value: string } }) => void }) {
  return (
    <label className="flex items-center gap-3">
      <input type="color" value={value} onChange={onChange} className="h-11 w-14 shrink-0 cursor-pointer rounded border border-line bg-transparent p-0.5" />
      <span className="min-w-0">
        <span className="block font-semibold">{label} <span className="font-normal text-muted">{value.toUpperCase()}</span></span>
        <span className="block text-sm text-muted">{hint}</span>
      </span>
    </label>
  )
}

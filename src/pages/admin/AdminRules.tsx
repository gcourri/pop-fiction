import { ChevronLeft } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { yesNeeded, type Settings } from '../../lib/types'
import { Button, Card, Field, Notice, PageTitle, Spinner } from '../../components/ui'

export default function AdminRules() {
  const [form, setForm] = useState<{ majority: string; vetoes: string; period: string; delay: string; window: string } | null>(null)
  const [members, setMembers] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    Promise.all([
      supabase.from('settings').select('majority_ratio, vetoes_per_member, veto_period_days, repropose_delay_days, veto_window_days').eq('id', 1).single(),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('active', true),
    ]).then(([s, p]) => {
      const d = s.data as Settings | null
      if (!d) return setMsg({ kind: 'error', text: 'Impossible de charger les règles.' })
      setForm({
        majority: String(Math.round(Number(d.majority_ratio) * 100)),
        vetoes: String(d.vetoes_per_member),
        period: String(d.veto_period_days),
        delay: String(d.repropose_delay_days),
        window: String(d.veto_window_days ?? 7),
      })
      setMembers(p.count ?? 0)
    })
  }, [])

  if (!form) return msg ? <Notice kind="error">{msg.text}</Notice> : <Spinner />

  const pct = Number(form.majority)
  const needed = Number.isFinite(pct) ? yesNeeded(pct / 100, members) : 0
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const { data, error } = await supabase
      .from('settings')
      .update({
        majority_ratio: Number(form!.majority) / 100,
        vetoes_per_member: Number(form!.vetoes),
        veto_period_days: Number(form!.period),
        repropose_delay_days: Number(form!.delay),
        veto_window_days: Number(form!.window),
      })
      .eq('id', 1)
      .select('id')
    setBusy(false)
    if (error) return setMsg({ kind: 'error', text: 'Valeurs refusées : vérifie qu’elles sont dans les limites indiquées.' })
    if (!data?.length) return setMsg({ kind: 'error', text: 'Seul un admin peut modifier les règles.' })
    setMsg({ kind: 'ok', text: 'Règles enregistrées. Elles s’appliquent aux prochains morceaux proposés.' })
  }

  return (
    <div>
      <Link to="/admin" className="mb-2 inline-flex min-h-11 items-center gap-1 text-muted hover:underline"><ChevronLeft className="h-4 w-4" aria-hidden /> Admin</Link>
      <PageTitle>Règles</PageTitle>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <div>
            <Field label="Majorité (en %)" type="number" inputMode="numeric" min={0} max={99} required value={form.majority} onChange={set('majority')}
              hint="Un morceau est validé si les Oui dépassent strictement ce pourcentage des Oui + Non. « Sans avis » ne compte ni pour ni contre. 50 = plus de Oui que de Non." />
            {members > 0 && needed > 0 && (
              <p className="mt-2 rounded-xl bg-accent-soft px-3 py-2">
                Exemple : si les {members} membre{members > 1 ? 's' : ''} actif{members > 1 ? 's' : ''} votent Oui ou Non, il faut au moins <strong>{needed} oui</strong>.
              </p>
            )}
          </div>
          <Field label="Vetos par membre" type="number" inputMode="numeric" min={0} max={10} required value={form.vetoes} onChange={set('vetoes')}
            hint="Nombre de vetos que chaque membre peut poser sur la période ci-dessous (0 à 10)." />
          <Field label="Délai pour poser un veto (jours)" type="number" inputMode="numeric" min={1} max={30} required value={form.window} onChange={set('window')}
            hint="Quand un morceau est validé, ceux qui ont voté Non ont ce délai pour poser un veto (1 à 30). Le morceau entre dans la bibliothèque à la fin du délai. Une validation par l’admin n’a pas de délai." />
          <Field label="Période des vetos (jours)" type="number" inputMode="numeric" min={1} max={365} required value={form.period} onChange={set('period')}
            hint="Par exemple 60 : chaque membre retrouve ses vetos 60 jours après les avoir utilisés." />
          <Field label="Délai avant de reproposer un morceau écarté (jours)" type="number" inputMode="numeric" min={0} max={1000} required value={form.delay} onChange={set('delay')}
            hint="Un morceau refusé ou bloqué ne peut pas être reproposé avant ce délai (0 = tout de suite)." />
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <p className="text-muted">Les morceaux déjà en vote gardent la majorité en vigueur au moment où ils ont été proposés.</p>
          <div><Button type="submit" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button></div>
        </form>
      </Card>
    </div>
  )
}

import { useState, type FormEvent } from 'react'
import { resetMemberLook, useMemberLook } from '../lib/memberLook'
import { baseInitials } from '../lib/members'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import { Avatar, Button, Card, Field, Notice, PageTitle } from '../components/ui'
import { AdminPinForm } from './admin/AdminLock'
import { Link } from 'react-router-dom'

export default function ProfilePage() {
  const me = useMe()
  const { refreshProfile, adminState } = useAuth()
  const [name, setName] = useState(me.display_name)
  const [instruments, setInstruments] = useState(me.instruments)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: name.trim(), instruments: instruments.trim() })
      .eq('id', me.id)
    setBusy(false)
    setMsg(error ? { kind: 'error', text: 'Enregistrement impossible. Réessaie.' } : { kind: 'ok', text: 'C’est enregistré.' })
    if (!error) refreshProfile()
  }

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Mon profil</PageTitle>

      <DotEditor />

      <Card>
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field label="Nom affiché" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
          <Field
            label="Instrument(s) ou rôle"
            value={instruments}
            onChange={(e) => setInstruments(e.target.value)}
            placeholder="chant, guitare"
            maxLength={120}
          />
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <Button type="submit" disabled={busy}>Enregistrer</Button>
        </form>
      </Card>

      {adminState !== 'not_admin' && adminState !== 'unknown' && (
        <Card>
          <h2 className="mb-2 text-base font-semibold">Code admin</h2>
          {adminState === 'unlocked' ? (
            <AdminPinForm first={false} />
          ) : adminState === 'locked' ? (
            <p className="text-muted">Pour changer ton code, <Link to="/admin" className="font-semibold text-accent-dark">saisis d’abord ton code actuel</Link> sur cet appareil.</p>
          ) : (
            <AdminPinForm first />
          )}
        </Card>
      )}

      <p className="text-muted">
        Membre depuis le {formatDate(me.joined_at)}
        {me.role === 'admin' && ' · admin'}
      </p>
    </div>
  )
}

const SWATCHES = ['#b7a3f0', '#f29a82', '#8ec5f0', '#edbe6a', '#8fcb8a', '#f0a3c8', '#7fd6cf', '#c9b48f', '#a9b4cc', '#e5e18a']

/** Ma pastille : couleur et initiales (2 caractères max), ou automatique. */
function DotEditor() {
  const me = useMe()
  const { refreshProfile } = useAuth()
  const look = useMemberLook()
  const autoLabel = baseInitials(me.display_name).slice(0, 3) || '?'
  const [color, setColor] = useState<string | null>(me.dot_color ?? null)
  const [label, setLabel] = useState(me.dot_label ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const shownColor = color ?? (me.dot_color ? undefined : look.color(me.id)) ?? '#4b5563'
  const shownLabel = label.trim() || (me.dot_label ? autoLabel : look.label(me.id) ?? autoLabel)
  const dirty = (color ?? null) !== (me.dot_color ?? null) || (label.trim() || null) !== (me.dot_label ?? null)

  async function save(next: { color: string | null; label: string | null }) {
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.from('profiles').update({ dot_color: next.color, dot_label: next.label }).eq('id', me.id)
    setBusy(false)
    if (error) return setMsg({ kind: 'error', text: 'Pastille refusée : 1 ou 2 caractères, sans espace.' })
    setMsg({ kind: 'ok', text: 'Ta pastille est enregistrée.' })
    resetMemberLook()
    refreshProfile()
  }

  return (
    <Card>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={me.display_name} size={64} color={shownColor} label={shownLabel} />
          <div className="min-w-0">
            <h2 className="font-semibold">Ma pastille</h2>
            <p className="text-sm text-muted">La même partout sur le site.</p>
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">Couleur</p>
          <div className="flex flex-wrap items-center gap-2">
            {SWATCHES.map((c) => (
              <button key={c} type="button" onClick={() => { setColor(c); setMsg(null) }} aria-label={`Couleur ${c}`} aria-pressed={shownColor === c}
                className="round h-9 w-9 rounded-full" style={{ background: c, boxShadow: shownColor === c ? '0 0 0 2px var(--color-card), 0 0 0 4px var(--color-ink)' : undefined }} />
            ))}
            <label className="ov flex h-9 cursor-pointer items-center gap-2 rounded border border-line px-2 text-sm text-muted">
              <input type="color" value={shownColor} onChange={(e) => { setColor(e.target.value); setMsg(null) }} className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0" />
              Autre
            </label>
          </div>
        </div>
        <Field label="Initiales (2 caractères max)" value={label} maxLength={2} placeholder={autoLabel.slice(0, 2)}
          onChange={(e) => { setLabel(e.target.value.replace(/\s/g, '')); setMsg(null) }}
          hint="Laisse vide pour garder les initiales de ton nom." />
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy || !dirty} onClick={() => save({ color, label: label.trim() || null })}>Enregistrer</Button>
          {(me.dot_color || me.dot_label) && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setColor(null); setLabel(''); save({ color: null, label: null }) }}>Automatique</Button>
          )}
        </div>
      </div>
    </Card>
  )
}

import { useState, type FormEvent } from 'react'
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

      <div className="flex items-center gap-4">
        <Avatar id={me.id} name={me.display_name} size={64} />
        <p className="text-sm text-muted">Ta pastille : tes initiales sur ta couleur, la même partout sur le site.</p>
      </div>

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
          <h2 className="mb-2 text-lg font-semibold">🔒 Code admin</h2>
          {adminState === 'unlocked' ? (
            <AdminPinForm first={false} />
          ) : adminState === 'locked' ? (
            <p className="text-muted">Pour changer ton code, <Link to="/admin" className="font-semibold text-accent">saisis d’abord ton code actuel</Link> sur cet appareil.</p>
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

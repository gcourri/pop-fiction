import { useState, type FormEvent } from 'react'
import { resetMemberLook, useMemberLook } from '../lib/memberLook'
import { baseInitials } from '../lib/members'
import { instrument, mainInstrument, withMain, type Instrument } from '../lib/instruments'
import InstrumentPicker from '../components/InstrumentPicker'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import { Avatar, Button, Card, Field, Notice, PageTitle } from '../components/ui'
import { AdminPinForm } from './admin/AdminLock'
import { Link } from 'react-router-dom'

const RIGHT_LABEL = { repertoire: 'le répertoire', repetitions: 'les répétitions', concerts: 'les concerts' }

export default function ProfilePage() {
  const me = useMe()
  const { refreshProfile, adminState } = useAuth()
  const [name, setName] = useState(me.display_name)
  const look = useMemberLook()
  const [main, setMain] = useState<Instrument | null>(me.instruments ? mainInstrument(me.instruments) : null)
  const [label, setLabel] = useState(me.dot_label ?? '')
  const auto = baseInitials(name).slice(0, 3) || '?'
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: name.trim(), dot_label: label.trim() || null, ...(main && { instruments: withMain(main, me.instruments) }) })
      .eq('id', me.id)
    setBusy(false)
    setMsg(error ? { kind: 'error', text: 'Enregistrement impossible. Les initiales font 1 ou 2 caractères, sans espace.' } : { kind: 'ok', text: 'C’est enregistré.' })
    if (!error) {
      resetMemberLook()
      refreshProfile()
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Mon profil</PageTitle>

      <Card>
        <form onSubmit={save} className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={name} size={60} color={main ? instrument(main).color : undefined} label={label.trim() || (me.dot_label ? auto : look.label(me.id) ?? auto)} />
            <p className="text-muted">Ta pastille prend la couleur de ton instrument, partout sur le site.</p>
          </div>
          <Field label="Nom affiché" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
          <InstrumentPicker value={main} onChange={setMain} />
          <Field label="Initiales (2 caractères max)" value={label} maxLength={2} placeholder={auto.slice(0, 2)} onChange={(e) => setLabel(e.target.value.replace(/\s/g, ''))} hint="Laisse vide pour garder les initiales de ton nom." />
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
        {me.role === 'member' && Boolean(me.rights?.length) && ` · tu gères ${me.rights!.map((r) => RIGHT_LABEL[r]).join(' et ').replace(' et ', me.rights!.length > 2 ? ', ' : ' et ')}`}
      </p>
    </div>
  )
}

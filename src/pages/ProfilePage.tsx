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

  async function uploadPhoto(file: File) {
    if (file.size > 3 * 1024 * 1024) return setMsg({ kind: 'error', text: 'Photo trop lourde (3 Mo maximum).' })
    setBusy(true)
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${me.id}/avatar-${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type })
    if (!error) {
      const { data } = supabase.storage.from('avatars').getPublicUrl(path)
      await supabase.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', me.id)
      await refreshProfile()
    }
    setBusy(false)
    setMsg(error ? { kind: 'error', text: 'La photo n’a pas pu être envoyée (JPG, PNG ou WebP).' } : { kind: 'ok', text: 'Photo mise à jour.' })
  }

  async function removePhoto() {
    await supabase.from('profiles').update({ avatar_url: null }).eq('id', me.id)
    refreshProfile()
  }

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Mon profil</PageTitle>

      <Card className="flex items-center gap-4">
        <Avatar name={me.display_name} url={me.avatar_url} size={72} />
        <div className="flex flex-col gap-1">
          <label className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent hover:underline">
            {me.avatar_url ? 'Changer la photo' : 'Ajouter une photo'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={(e) => e.target.files?.[0] && uploadPhoto(e.target.files[0])}
            />
          </label>
          {me.avatar_url && (
            <button onClick={removePhoto} className="min-h-11 text-left text-muted hover:underline">Retirer la photo</button>
          )}
        </div>
      </Card>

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

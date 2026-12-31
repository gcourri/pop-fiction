/** Interrupteur Privé / Public (page publique du site), pour l'admin. */
export default function PublicSwitch({ on, busy, onToggle }: { on: boolean; busy?: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      disabled={busy}
      role="switch"
      aria-checked={on}
      aria-label="Visible sur la page publique"
      title={on ? 'Visible sur la page publique — toucher pour rendre privé' : 'Réservé au groupe — toucher pour partager sur la page publique'}
      className={`flex min-h-8 shrink-0 items-center gap-2 rounded-sm border px-2.5 text-xs font-medium transition-colors duration-500 disabled:opacity-60 ${on ? 'border-green-700 bg-green-950/60 text-green-300' : 'border-line text-muted'}`}
    >
      <span className={`relative h-4 w-7 rounded-full transition-colors ${on ? 'bg-green-600' : 'bg-line'}`} aria-hidden>
        <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${on ? 'left-3.5' : 'left-0.5'}`} />
      </span>
      {on ? 'Public' : 'Privé'}
    </button>
  )
}

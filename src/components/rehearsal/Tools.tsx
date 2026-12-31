import { MessageCircle, Pencil } from 'lucide-react'
import { Link } from 'react-router-dom'
import { threadKey } from '../../lib/chat'

/** Discuter, et modifier pour l'admin. */
export default function Tools({ id, unread, onEdit }: { id: string; unread: boolean; onEdit?: () => void }) {
  const b = 'relative flex h-10 w-10 items-center justify-center rounded-md text-ink'
  return (
    <span className="-mr-2 flex shrink-0">
      <Link to={`/discussions/${threadKey('repetition', id)}`} className={b} aria-label={unread ? 'Discussion, nouveaux messages' : 'Discussion'} title="Discussion">
        <MessageCircle className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
        {unread && <span className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full bg-ink" aria-hidden />}
      </Link>
      {onEdit && <button onClick={onEdit} className={b} aria-label="Modifier la répétition" title="Modifier le lieu, la date"><Pencil className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden /></button>}
    </span>
  )
}


import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMemberLook } from '../lib/memberLook'
import { baseInitials } from '../lib/members'
import { DotFace } from './MemberDot'
import { LOGO_PATH, LOGO_VIEWBOX } from './logoPath'

/** Logo Pop Fiction, à la couleur du texte.
 *  La hauteur se règle avec une classe h-… ; la largeur suit. */
export function Logo({ className = 'h-11' }: { className?: string }) {
  return (
    <svg viewBox={LOGO_VIEWBOX} className={`block w-auto ${className}`} role="img" aria-label="Pop Fiction">
      <path fill="currentColor" d={LOGO_PATH} />
    </svg>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-paper disabled:opacity-40',
  secondary: 'bg-box text-ink hover:bg-ink/10 disabled:opacity-60',
  ghost: 'text-accent-dark hover:bg-accent-soft disabled:opacity-60',
  danger: 'bg-box text-red-400 hover:bg-red-950/50 disabled:opacity-60',
}
const BASE =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold'

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />
}

export function ButtonLink({
  to,
  variant = 'primary',
  className = '',
  children,
}: {
  to: string
  variant?: Variant
  className?: string
  children: ReactNode
}) {
  return (
    <Link to={to} className={`${BASE} ${VARIANTS[variant]} ${className}`}>
      {children}
    </Link>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl bg-card p-4 ${className}`}>{children}</section>
}

/** Le même titre en haut de chaque page, avec son bouton à droite. */
export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
      <h1 className="title text-[1.75rem]!">{children}</h1>
      {action}
    </div>
  )
}

export function EmptyState({
  title,
  text,
  action,
}: {
  title: string
  text?: string
  action?: ReactNode
}) {
  return (
    <div className="rounded-xl bg-card px-4 py-8 text-center">
      <p className="name text-lg">{title}</p>
      {text && <p className="mt-1 text-muted">{text}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

export function Field({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block font-medium">{label}</span>
      <input
        className="min-h-9 w-full rounded-md border border-transparent bg-box px-3 py-2 text-base text-ink placeholder:text-muted/70 focus:border-outline"
        {...props}
      />
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  )
}

/** Pastille d'un membre : ses initiales sur la couleur de son instrument. */
export function Avatar({ id, name, size = 40, color, label }: { id?: string; name: string; size?: number; color?: string; label?: string }) {
  const look = useMemberLook()
  const c = color ?? (id ? look.color(id) : undefined) ?? '#c3c3bb'
  const l = label ?? (id ? look.label(id) : undefined) ?? (baseInitials(name).slice(0, 2) || '?')
  return (
    <DotFace label={l} color={c} size={size} />
  )
}

export function Spinner({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-12 text-muted" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-accent" />
      {label}
    </div>
  )
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'ok'; children: ReactNode }) {
  const styles = {
    info: 'bg-accent-soft text-ink',
    error: 'bg-red-950/50 text-red-300 border border-red-900',
    ok: 'bg-green-950/50 text-green-300 border border-green-900',
  }
  return (
    <p className={`rounded-xl px-3 py-2 ${styles[kind]}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  )
}

/** Choix entre deux ou trois vues : la vue ouverte est la case blanche. */
export function Segmented<T extends string>({ value, options, onChange, label, className = '' }: { value: T; options: { key: T; label: ReactNode }[]; onChange: (k: T) => void; label?: string; className?: string }) {
  return (
    <div className={`flex rounded-[10px] bg-ink/[0.08] p-[3px] ${className}`} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} role="tab" aria-selected={value === o.key} onClick={() => onChange(o.key)} className={`h-9 flex-1 rounded-md px-2 font-semibold whitespace-nowrap ${value === o.key ? 'bg-card text-ink' : 'text-muted hover:text-ink'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

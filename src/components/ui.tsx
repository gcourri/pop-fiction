import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMemberLook } from '../lib/memberLook'
import { baseInitials, inkOn } from '../lib/members'
import { LOGO_PATH, LOGO_VIEWBOX } from './logoPath'

/** Logo « Pop Fiction » manuscrit, entouré d'une « bulle » : un trait framboise à angles vifs
 *  qui suit la silhouette du logo à distance (bleu nuit entre les deux).
 *  La hauteur se règle avec une classe h-… ; la largeur suit. */
export function Logo({ className = 'h-11' }: { className?: string }) {
  const id = `bulle${useId().replace(/:/g, '')}`
  return (
    <svg viewBox={LOGO_VIEWBOX} className={`block w-auto overflow-visible text-ink ${className}`} role="img" aria-label="Pop Fiction">
      <defs>
        <filter id={id} filterUnits="userSpaceOnUse" x="-300" y="-300" width="3500" height="2000">
          <feMorphology in="SourceAlpha" operator="dilate" radius="120" result="o" />
          <feMorphology in="SourceAlpha" operator="dilate" radius="80" result="i" />
          <feComposite in="o" in2="i" operator="out" result="bord" />
          <feFlood style={{ floodColor: 'var(--color-rec)' }} />
          <feComposite in2="bord" operator="in" result="trait" />
          <feMerge>
            <feMergeNode in="trait" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <path fill="currentColor" d={LOGO_PATH} filter={`url(#${id})`} />
    </svg>
  )
}

/** Ancien logo (texte jaune en capitales, ombre rouge), gardé de côté au cas où. */
export function LogoTexte({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block font-logo text-[1.7rem] leading-none tracking-wide text-gold uppercase ${className}`}
      style={{ textShadow: '2px 2px 0 var(--color-accent), 3px 3px 0 #000' }}
    >
      Pop Fiction
    </span>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const VARIANTS: Record<Variant, string> = {
  primary: 'ov border border-outline/60 bg-accent-soft text-accent-dark disabled:opacity-60',
  secondary: 'bg-card text-ink border border-line hover:bg-accent-soft disabled:opacity-60',
  ghost: 'text-accent-dark hover:bg-accent-soft disabled:opacity-60',
  danger: 'bg-card text-red-400 border border-red-900 hover:bg-red-950/50 disabled:opacity-60',
}
const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-base font-semibold transition-colors'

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
  return <section className={`rounded-2xl border border-line bg-card p-4 shadow-sm ${className}`}>{children}</section>
}

export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h1 className="font-display text-2xl font-bold sm:text-3xl">{children}</h1>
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
    <div className="rounded-2xl border border-dashed border-line bg-card/60 px-4 py-8 text-center">
      <p className="text-lg font-semibold">{title}</p>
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
        className="min-h-11 w-full rounded-xl border border-line bg-field px-3 py-2 text-base text-ink placeholder:text-muted/70 focus:border-outline"
        {...props}
      />
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  )
}

/** Pastille d'un membre : ses initiales sur sa couleur, la même partout sur le site. */
export function Avatar({ id, name, size = 40, color, label }: { id?: string; name: string; size?: number; color?: string; label?: string }) {
  const look = useMemberLook()
  const c = color ?? (id ? look.color(id) : undefined) ?? '#4b5563'
  const l = label ?? (id ? look.label(id) : undefined) ?? (baseInitials(name).slice(0, 2) || '?')
  return (
    <span
      style={{ width: size, height: size, fontSize: size * (l.length > 2 ? 0.32 : 0.4), background: c, color: inkOn(c) }}
      className="inline-flex shrink-0 items-center justify-center round rounded-full font-bold"
      aria-hidden
    >
      {l}
    </span>
  )
}

export function Spinner({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-12 text-muted" role="status">
      <span className="h-5 w-5 animate-spin round rounded-full border-2 border-line border-t-accent" />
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

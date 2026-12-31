import { useState, type RefObject } from 'react'

/** Code à chiffres, une case par chiffre. Un seul vrai champ, invisible, posé sur les cases : clavier, collage et effacement marchent normalement. */
export default function CodeBoxes({ value, onChange, label, length = 4, bad = false, disabled, autoFocus, input, visible = false }: {
  value: string
  onChange: (v: string) => void
  label: string
  length?: number
  bad?: boolean
  disabled?: boolean
  autoFocus?: boolean
  input?: RefObject<HTMLInputElement | null>
  /** Montrer les chiffres : code qu'on choisit pour quelqu'un d'autre. */
  visible?: boolean
}) {
  const [focus, setFocus] = useState(false)
  return (
    <div className="relative flex justify-center gap-2.5">
      {Array.from({ length }, (_, i) => (
        <span key={i} aria-hidden className={`flex h-16 w-14 items-center justify-center rounded-lg border-[1.5px] bg-ink/[0.05] transition-colors duration-300 ${length > 4 ? 'max-[400px]:w-10' : ''} ${bad ? 'border-red-400' : focus && i === Math.min(value.length, length - 1) ? 'border-ink' : 'border-transparent'}`}>
          {i < value.length && (visible ? <span className="name text-2xl">{value[i]}</span> : <span className="h-3 w-3 rounded-full bg-ink" />)}
        </span>
      ))}
      <input
        ref={input}
        aria-label={label}
        aria-invalid={bad || undefined}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={length}
        autoFocus={autoFocus}
        readOnly={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, length))}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
      />
    </div>
  )
}

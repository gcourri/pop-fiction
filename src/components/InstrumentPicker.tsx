import { Check } from 'lucide-react'
import { INSTRUMENTS, type Instrument } from '../lib/instruments'

/** L'instrument principal : six cases de couleur. Il donne sa couleur à la pastille. */
export default function InstrumentPicker({ value, onChange, label = 'Instrument principal' }: { value: Instrument | null; onChange: (k: Instrument) => void; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label}>
      <p className="mb-1.5 font-semibold">{label}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {INSTRUMENTS.map((x) => {
          const on = value === x.key
          return (
            <button key={x.key} type="button" role="radio" aria-checked={on} onClick={() => onChange(x.key)}
              className="name flex h-16 flex-col justify-between rounded-xl p-2.5 text-left text-[#0d0d0c]"
              style={{ background: x.color, boxShadow: on ? '0 0 0 2px var(--color-card), 0 0 0 4px var(--color-ink)' : undefined }}>
              <span className="h-4">{on && <Check className="h-4 w-4" strokeWidth={2.6} aria-hidden />}</span>
              {x.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

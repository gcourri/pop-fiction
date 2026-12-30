import { instrument, mainInstrument } from './instruments'

export interface MemberColor {
  id: string
  display_name: string
  /** Ses instruments, le principal en premier : c'est lui qui donne la couleur. */
  instruments?: string | null
  /** Initiales choisies par le membre (1 ou 2 caractères, sinon calculées). */
  dot_label?: string | null
}

/** La couleur d'un membre est celle de son instrument principal, même s'il fait autre chose sur un morceau. */
export const colorMap = (members: MemberColor[]) => new Map(members.map((m) => [m.id, instrument(mainInstrument(m.instruments)).color]))

/** Initiales sur les espaces et les traits d'union : « Jean-Pierre » → « JP ». */
export function baseInitials(name: string) {
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((p) => p[0]!.toUpperCase())
    .join('')
}

/**
 * Petite étiquette unique par membre pour les pastilles. Si deux membres auraient les mêmes
 * initiales (Jean-Pierre et Jean-Pascal → « JP »), on ajoute les lettres suivantes du dernier
 * mot jusqu'à ce qu'elles diffèrent : « JPi » et « JPa ».
 */
export function memberLabels(members: MemberColor[]) {
  const out = new Map<string, string>()
  const groups = new Map<string, MemberColor[]>()
  for (const m of members) {
    if (m.dot_label) {
      out.set(m.id, m.dot_label)
      continue
    }
    const k = baseInitials(m.display_name) || '?'
    groups.set(k, [...(groups.get(k) ?? []), m])
  }
  for (const [k, list] of groups) {
    if (list.length === 1) {
      out.set(list[0]!.id, k)
      continue
    }
    const last = (m: MemberColor) => (m.display_name.split(/[\s-]+/).filter(Boolean).pop() ?? '').toLowerCase()
    let n = 1
    let labels = list.map((m) => k + last(m).slice(1, 1 + n))
    while (new Set(labels).size < labels.length && n < 4) {
      n++
      labels = list.map((m) => k + last(m).slice(1, 1 + n))
    }
    if (new Set(labels).size < labels.length) labels = list.map((_, i) => `${k}${i + 1}`)
    list.forEach((m, i) => out.set(m.id, labels[i]!))
  }
  return out
}

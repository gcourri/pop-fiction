/** Couleur fixe par membre (même ordre partout : par nom), pour reconnaître chacun d'un coup d'œil. */
const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#4b5563', '#65a30d', '#7c2d12']

export interface MemberColor {
  id: string
  display_name: string
}

export function colorMap(members: MemberColor[]) {
  const sorted = [...members].sort((a, b) => a.display_name.localeCompare(b.display_name) || a.id.localeCompare(b.id))
  return new Map(sorted.map((m, i) => [m.id, PALETTE[i % PALETTE.length]!]))
}

/** Initiales sur les espaces et les traits d'union : « Jean-Pierre » → « JP ». */
function baseInitials(name: string) {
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

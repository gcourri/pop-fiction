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

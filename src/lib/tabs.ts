/** Une couleur par onglet : boutons à toucher, réponse choisie, chiffres et onglet ouvert.
 *  Un rectangle = l'onglet ; un rond = une personne (couleur de son instrument).
 *  Répétitions a le bleu, la moins portée : ses cases contiennent beaucoup de pastilles. */
export const TAB_COLOR = {
  '/': '#7cc3f7',
  '/votes': '#ff8062',
  '/morceaux': '#86d493',
  '/concerts': '#ffca45',
  '/discussions': '#b7a2fa',
} as const
export type Tab = keyof typeof TAB_COLOR

/** L'onglet d'une page ; la fiche d'un morceau est dans le Répertoire. Profil et Admin n'en ont pas. */
export function tabOf(path: string): Tab | undefined {
  if (path === '/') return '/'
  if (path.startsWith('/morceau')) return '/morceaux'
  return (Object.keys(TAB_COLOR) as Tab[]).find((t) => t !== '/' && path.startsWith(t))
}

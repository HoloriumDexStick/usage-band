import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Limit } from '../types'

// ── Réglages faciles à modifier ─────────────────────────────────────────
const SEUIL_ORANGE = 75 // % à partir duquel la jauge passe à l'orange
const SEUIL_ROUGE = 90 // % à partir duquel la jauge passe au rouge
const FUSEAU = 'Europe/Paris' // fuseau horaire des dates de réinitialisation
const AFFICHER_BANDEAU = true // bandeau au-dessus de la zone de saisie
const AFFICHER_BARRE_ETAT = false // résumé texte dans la barre d'état (en double du bandeau)
const RAFRAICHIR_MS = 60_000 // mise à jour du compte à rebours et du rythme
// ────────────────────────────────────────────────────────────────────────

const limits = atom({ plugin: 'usage-band', key: 'limits' } as const, [], { shape: 'limits-1' })
const now = atom({ plugin: 'usage-band', key: 'now' } as const, 0)
const isHidden = atom({ plugin: 'usage-band', key: 'isHidden' } as const, false)

const HEURE = 3_600_000
const FENETRES: Record<string, { titre: string; court: string; duree: number }> = {
  five_hour: { titre: 'Session actuelle', court: 'Session', duree: 5 * HEURE },
  seven_day: { titre: 'Cette semaine', court: 'Semaine', duree: 7 * 24 * HEURE },
}

type Teinte = 'success' | 'warning' | 'error' | 'subtle'
type Rythme = { texte: string; teinte: Teinte }

const pad = (n: number) => String(n).padStart(2, '0')
const pct = (p: number) => `${Math.round(p)} %`
const teinte = (p: number): Teinte => (p >= SEUIL_ROUGE ? 'error' : p >= SEUIL_ORANGE ? 'warning' : 'success')

function parts(ms: number): { jour: string; heure: string } {
  try {
    const d = new Date(ms)
    const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, weekday: 'short', day: 'numeric', month: 'short' }).format(d)
    const heure = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit' }).format(d).replace(':', 'h')
    return { jour, heure }
  } catch {
    const d = new Date(ms)
    return { jour: `${d.getDate()}/${pad(d.getMonth() + 1)}`, heure: `${pad(d.getHours())}h${pad(d.getMinutes())}` }
  }
}

function duree(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000))
  const j = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  if (j > 0) return `${j} j ${h} h`
  return h > 0 ? `${h} h ${pad(min % 60)}` : `${min} min`
}

function quand(ms: number, t: number): string {
  const p = parts(ms)
  return ms - t < 20 * HEURE && p.jour === parts(t).jour ? `à ${p.heure}` : `${p.jour} à ${p.heure}`
}

/** Où en est la fenêtre dans le temps (0–100 %), ou null sans date de réinitialisation. */
function ecoule(l: Limit, t: number): number | null {
  const f = FENETRES[l.kind]
  if (!f || !l.resetsAt) return null
  const reste = Date.parse(l.resetsAt) - t
  return Math.min(100, Math.max(0, 100 * (1 - reste / f.duree)))
}

function rythme(l: Limit, t: number): Rythme {
  const used = l.percentUsed
  const fin = l.resetsAt ? Date.parse(l.resetsAt) : null
  if (used >= 100) return { texte: fin ? `Limite atteinte · retour ${quand(fin, t)}` : 'Limite atteinte', teinte: 'error' }
  const e = ecoule(l, t)
  if (e === null || fin === null) return { texte: '', teinte: 'subtle' }
  if (used < 1) return { texte: 'Pas encore utilisée', teinte: 'subtle' }
  if (e < 4) return { texte: 'Fenêtre qui démarre', teinte: 'subtle' }
  const debut = fin - (FENETRES[l.kind]?.duree ?? 0)
  const parMs = used / (t - debut) // % par milliseconde au rythme actuel
  const atteinte = t + (100 - used) / parMs
  if (atteinte < fin) {
    return {
      texte: `À ce rythme, limite ${quand(atteinte, t)}`,
      teinte: atteinte - t < (l.kind === 'five_hour' ? HEURE : 24 * HEURE) ? 'error' : 'warning',
    }
  }
  const projete = (used / e) * 100
  if (projete > 80) return { texte: 'Rythme soutenu, ça passe juste', teinte: 'warning' }
  if (used > e) return { texte: 'Un peu en avance, ça passe', teinte: 'success' }
  return { texte: 'Rythme tranquille', teinte: 'success' }
}

function reinit(l: Limit, t: number): string {
  if (!l.resetsAt) return ''
  const fin = Date.parse(l.resetsAt)
  return l.kind === 'five_hour' ? `Réinit. dans ${duree(fin - t)}` : `Réinit. ${quand(fin, t)}`
}

const ordre = (list: Limit[]) =>
  ['five_hour', 'seven_day'].map(k => list.find(l => l.kind === k)).filter((l): l is Limit => !!l)

function ligneEtat(list: Limit[], t: number): string {
  const l = ordre(list)
  if (l.length === 0) return 'Utilisation : en attente'
  return l.map(x => `${FENETRES[x.kind]?.court ?? x.kind} ${pct(x.percentUsed)}`).join(' · ')
}

async function refresh($: EngineInterface, list?: Limit[]) {
  const t = Date.now()
  await update($, now, () => t)
  if (list) {
    await update($, limits, () => list.map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt })))
  }
  const cur = await read($, limits)
  const hidden = await read($, isHidden)
  $.ui.status(AFFICHER_BARRE_ETAT && !hidden ? ligneEtat(cur, t) : undefined)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'utilisation', description: "Afficher / masquer le bandeau d'utilisation Claude" })
    const u = await $.session.usage()
    await refresh($, u.rateLimits)
    $.clock.every(RAFRAICHIR_MS, () => void refresh($))
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await refresh($, e.rateLimits)
    return next(e)
  })

  on('command.run', { command: 'utilisation' }, async $ => {
    const hidden = !(await read($, isHidden))
    await update($, isHidden, () => hidden)
    await refresh($)
    return { text: hidden ? "Bandeau d'utilisation masqué (/utilisation pour le réafficher)." : "Bandeau d'utilisation affiché." }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!AFFICHER_BANDEAU || e.props.hasSurvey || (await read($, isHidden))) return next(e)
    const list = ordre(await read($, limits))
    const t = (await read($, now)) || Date.now()
    const { Box, Text } = $.ui.resolve(e)
    const isTerm = e.surface === 'terminal'
    const hBar = isTerm ? 1 : 0.25
    const piste = isTerm ? 'userMessageBackground' : 'promptBorder'

    if (list.length === 0) {
      return (
        <Text dimColor size="footnote">
          Utilisation Claude : les jauges apparaissent après la première réponse.
        </Text>
      )
    }

    const jauge = (l: Limit) => {
      const used = Math.min(100, Math.max(0, l.percentUsed))
      const e2 = ecoule(l, t)
      // Partie « attendue » : le temps écoulé de la fenêtre, en fond discret derrière la jauge.
      const attendu = e2 === null ? 0 : Math.max(0, Math.round(e2) - Math.round(used))
      const r = rythme(l, t)
      return (
        <Box key={l.kind} flexDirection="column" flexGrow={1} flexShrink={1} gap="xs" minWidth={0}>
          <Box justifyContent="space-between" alignItems="center" gap="sm">
            <Text size="footnote" weight="medium">
              {FENETRES[l.kind]?.titre ?? l.kind}
            </Text>
            <Text size="footnote" weight="semibold" tabular color={teinte(used)}>
              {pct(l.percentUsed)}
            </Text>
          </Box>
          <Box width="100%" height={hBar} backgroundColor={piste} overflow="hidden">
            <Box width={`${Math.round(used)}%`} height={hBar} backgroundColor={teinte(used)} />
            {attendu > 0 && <Box width={`${attendu}%`} height={hBar} backgroundColor="subtle" />}
          </Box>
          <Box justifyContent="space-between" gap="sm">
            <Text size="caption" dimColor tabular maxLines={1}>
              {reinit(l, t)}
            </Text>
            {r.texte !== '' &&
              (r.teinte === 'subtle' || r.teinte === 'success' ? (
                <Text size="caption" dimColor maxLines={1}>
                  {r.texte}
                </Text>
              ) : (
                <Text size="caption" color={r.teinte} maxLines={1}>
                  {r.texte}
                </Text>
              ))}
          </Box>
        </Box>
      )
    }

    return <Box gap={isTerm ? 3 : 'lg'}>{list.map(jauge)}</Box>
  })
}

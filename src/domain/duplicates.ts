/**
 * Equipas e ligas (Definições › Dados): which teams or leagues look like the same one logged under
 * two names, and whether a name can be added as an alias. Spec: docs/specs/domain.md#teams-and-leagues.
 */

import { sameName, tidyName } from './names'
import { teamNamesMatch } from './slipImport'

export type EntityKind = 'team' | 'league'

export interface AliasEntry {
  id: string
  alias: string
}

/** A team or league with what the Dados screen shows about it. */
export interface NamedEntity {
  id: string
  name: string
  aliases: readonly AliasEntry[]
  /** Events that use it. */
  events: number
}

export interface DuplicatePair {
  /** Stable for the pair whatever its order, so a dismissal sticks. */
  key: string
  /** Suggested to keep: the one with more events (the older name on a tie). */
  keep: NamedEntity
  other: NamedEntity
}

// ---------------------------------------------------------------------------------------------
// League names

/** Words with the same meaning in the languages slips come in, mapped to one ("liga" → "league"). */
const LEAGUE_SYNONYMS: Readonly<Record<string, string>> = {
  liga: 'league',
  ligue: 'league',
  lega: 'league',
  campeoes: 'champions',
  campeones: 'champions',
  campioni: 'champions',
  taca: 'cup',
  copa: 'cup',
  coppa: 'cup',
  coupe: 'cup',
  pokal: 'cup',
  conferencia: 'conference',
  mundial: 'world',
  europeia: 'europa',
  europe: 'europa',
}

/** Small words dropped before comparing ("Liga dos Campeões" → league, champions). */
const LEAGUE_STOPWORDS: ReadonlySet<string> = new Set([
  'a',
  'da',
  'das',
  'de',
  'del',
  'des',
  'di',
  'do',
  'dos',
  'la',
  'le',
  'of',
  'the',
])

/** The words of a league name, as compared: no accents or case, synonyms mapped, small words dropped. */
export function leagueTokens(name: string): string[] {
  const words = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  const kept = words.filter((word) => !LEAGUE_STOPWORDS.has(word))
  return (kept.length > 0 ? kept : words).map((word) => LEAGUE_SYNONYMS[word] ?? word)
}

/**
 * Whether two league names look like the same competition: the same words in any order
 * ("Liga dos Campeões UEFA" and "UEFA Champions League"), or every word of one, at least two, in
 * the other ("Champions League" and "UEFA Champions League"). A number only in one of them
 * ("Premier League 2") keeps them apart.
 */
export function leagueNamesMatch(a: string, b: string): boolean {
  const ta = new Set(leagueTokens(a))
  const tb = new Set(leagueTokens(b))
  if (ta.size === 0 || tb.size === 0) return false
  const [small, large] = ta.size <= tb.size ? [ta, tb] : [tb, ta]
  if (![...small].every((word) => large.has(word))) return false
  if (small.size === large.size) return true
  const extra = [...large].filter((word) => !small.has(word))
  return small.size >= 2 && !extra.some((word) => /\d/.test(word))
}

// ---------------------------------------------------------------------------------------------
// Duplicates

function namesOf(entity: NamedEntity): string[] {
  return [entity.name, ...entity.aliases.map((a) => a.alias)]
}

/** Whether two teams or leagues look like the same one, comparing their names and aliases. */
export function looksLikeSame(kind: EntityKind, a: NamedEntity, b: NamedEntity): boolean {
  const match = kind === 'team' ? teamNamesMatch : leagueNamesMatch
  return namesOf(a).some((x) => namesOf(b).some((y) => match(x, y)))
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

/** The one to keep by default: more events, then the shorter name, then the first given. */
function keepFirst(a: NamedEntity, b: NamedEntity): boolean {
  if (a.events !== b.events) return a.events > b.events
  return tidyName(a.name).length <= tidyName(b.name).length
}

/**
 * Pairs that look like the same team or league, those with the most events first; pairs in
 * `dismissed` ("Não são a mesma") are left out.
 */
export function findDuplicates(
  kind: EntityKind,
  entities: readonly NamedEntity[],
  dismissed: ReadonlySet<string> = new Set(),
): DuplicatePair[] {
  const pairs: DuplicatePair[] = []
  for (let i = 0; i < entities.length; i++) {
    for (let j = i + 1; j < entities.length; j++) {
      const a = entities[i]!
      const b = entities[j]!
      const key = pairKey(a.id, b.id)
      if (dismissed.has(key) || !looksLikeSame(kind, a, b)) continue
      pairs.push(keepFirst(a, b) ? { key, keep: a, other: b } : { key, keep: b, other: a })
    }
  }
  return pairs.sort(
    (x, y) =>
      y.keep.events + y.other.events - (x.keep.events + x.other.events) ||
      x.keep.name.localeCompare(y.keep.name),
  )
}

// ---------------------------------------------------------------------------------------------
// Aliases

/**
 * Why `alias` cannot be added to `entity`, as a translation key, or null when it can. Names are
 * compared ignoring case and extra spaces.
 */
export function aliasProblem(
  alias: string,
  entity: NamedEntity,
  entities: readonly NamedEntity[],
): string | null {
  if (!tidyName(alias)) return 'errors.emptyName'
  if (namesOf(entity).some((name) => sameName(name, alias))) return 'data.alias.already'
  const others = entities.filter((e) => e.id !== entity.id)
  if (others.some((e) => sameName(e.name, alias))) return 'data.alias.otherName'
  if (others.some((e) => e.aliases.some((a) => sameName(a.alias, alias)))) {
    return 'data.alias.otherAlias'
  }
  return null
}

/** Entities whose name or an alias contains `query` (ignoring case, accents and extra spaces). */
export function filterEntities<T extends NamedEntity>(entities: readonly T[], query: string): T[] {
  const fold = (s: string) => tidyName(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const q = fold(query)
  if (!q) return [...entities]
  return entities.filter((e) => namesOf(e).some((name) => fold(name).includes(q)))
}

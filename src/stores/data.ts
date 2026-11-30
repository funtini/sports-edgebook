import { ref } from 'vue'
import { defineStore } from 'pinia'
import { aliasProblem, type EntityKind, type NamedEntity } from '@/domain/duplicates'
import { idSchema } from '@/domain/schemas'
import { UserError } from '@/lib/errors'
import { allPages, cleanName, requireSupabase, unwrap } from './client'
import { useReferenceStore } from './reference'

/** A team on the Dados screen, with its league's name. */
export interface DataTeam extends NamedEntity {
  league: string | null
}

export type DataLeague = NamedEntity

/** What a merge did: events moved to the kept one, and same games joined (teams only). */
export interface MergeResult {
  events: number
  joined: number
}

const ALIAS_TABLE = { team: 'team_aliases', league: 'league_aliases' } as const
const OWNER_COLUMN = { team: 'team_id', league: 'league_id' } as const

/** Postgres errors the merge functions raise on purpose, and the message each one shows. */
const MERGE_ERRORS: Record<string, string> = {
  merge_teams_play_each_other: 'data.merge.playEachOther',
  merge_not_found: 'data.merge.notFound',
}

function mergeError(e: unknown): unknown {
  const key = MERGE_ERRORS[(e as { message?: string } | null)?.message ?? '']
  return key ? new UserError(key) : e
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/**
 * Equipas e ligas (Definições › Dados): every team and league with its aliases and event count,
 * merging two of them, and adding or removing aliases. Spec: docs/specs/domain.md#teams-and-leagues.
 */
export const useDataStore = defineStore('data', () => {
  const teams = ref<DataTeam[]>([])
  const leagues = ref<DataLeague[]>([])

  async function load() {
    const db = requireSupabase()
    const [teamRows, leagueRows, teamAliases, leagueAliases, events] = await Promise.all([
      allPages<{ id: string; name: string; league_id: string | null }>((from, to) =>
        db.from('teams').select('id, name, league_id').order('name').range(from, to),
      ),
      allPages<{ id: string; name: string }>((from, to) =>
        db.from('leagues').select('id, name').order('name').range(from, to),
      ),
      allPages<{ id: string; team_id: string; alias: string }>((from, to) =>
        db.from('team_aliases').select('id, team_id, alias').order('alias').range(from, to),
      ),
      allPages<{ id: string; league_id: string; alias: string }>((from, to) =>
        db.from('league_aliases').select('id, league_id, alias').order('alias').range(from, to),
      ),
      allPages<{ home_team_id: string; away_team_id: string; league_id: string | null }>(
        (from, to) =>
          db.from('events').select('home_team_id, away_team_id, league_id').range(from, to),
      ),
    ])
    const count = new Map<string, number>()
    const add = (id: string | null) => id && count.set(id, (count.get(id) ?? 0) + 1)
    for (const e of events) {
      add(e.home_team_id)
      add(e.away_team_id)
      add(e.league_id)
    }
    const leagueName = new Map(leagueRows.map((l) => [l.id, l.name]))
    leagues.value = leagueRows.map((l) => ({
      id: l.id,
      name: l.name,
      aliases: leagueAliases
        .filter((a) => a.league_id === l.id)
        .map(({ id, alias }) => ({ id, alias })),
      events: count.get(l.id) ?? 0,
    }))
    teams.value = teamRows.map((t) => ({
      id: t.id,
      name: t.name,
      league: (t.league_id && leagueName.get(t.league_id)) || null,
      aliases: teamAliases
        .filter((a) => a.team_id === t.id)
        .map(({ id, alias }) => ({ id, alias })),
      events: count.get(t.id) ?? 0,
    }))
  }

  function listOf(kind: EntityKind): NamedEntity[] {
    return kind === 'team' ? teams.value : leagues.value
  }

  /**
   * Joins `sourceId` into `targetId` in one transaction (`merge_teams` / `merge_leagues`): its events
   * move, same games are joined, its name becomes an alias, and it is deleted. Reloads the lists.
   */
  async function merge(kind: EntityKind, sourceId: string, targetId: string): Promise<MergeResult> {
    const source = idSchema.parse(sourceId)
    const target = idSchema.parse(targetId)
    if (source === target) throw new UserError('data.merge.same')
    const db = requireSupabase()
    const response =
      kind === 'team'
        ? await db.rpc('merge_teams', {
            source_id: source,
            target_id: target,
            time_zone: browserTimeZone(),
          })
        : await db.rpc('merge_leagues', { source_id: source, target_id: target })
    let result: Partial<MergeResult>
    try {
      result = unwrap<Partial<MergeResult>>(response) ?? {}
    } catch (e) {
      throw mergeError(e)
    }
    // The logging form's suggestions must stop offering the deleted one.
    const reference = useReferenceStore()
    if (kind === 'team') reference.teams = reference.teams.filter((t) => t.id !== source)
    else reference.leagues = reference.leagues.filter((l) => l.id !== source)
    await load()
    return { events: result.events ?? 0, joined: result.joined ?? 0 }
  }

  /** Adds `alias` to a team or league, unless it is already its name or another one's. */
  async function addAlias(kind: EntityKind, entityId: string, alias: string): Promise<void> {
    const id = idSchema.parse(entityId)
    const entity = listOf(kind).find((e) => e.id === id)
    if (!entity) throw new UserError('data.merge.notFound')
    const problem = aliasProblem(alias, entity, listOf(kind))
    if (problem) throw new UserError(problem)
    const clean = cleanName(alias)
    const created = unwrap<{ id: string; alias: string }>(
      await requireSupabase()
        .from(ALIAS_TABLE[kind])
        .insert({ [OWNER_COLUMN[kind]]: id, alias: clean })
        .select('id, alias')
        .single(),
    )
    entity.aliases = [...entity.aliases, created].sort((a, b) => a.alias.localeCompare(b.alias))
  }

  async function removeAlias(kind: EntityKind, entityId: string, aliasId: string): Promise<void> {
    const id = idSchema.parse(aliasId)
    unwrap(await requireSupabase().from(ALIAS_TABLE[kind]).delete().eq('id', id))
    const entity = listOf(kind).find((e) => e.id === entityId)
    if (entity) entity.aliases = entity.aliases.filter((a) => a.id !== id)
  }

  return { teams, leagues, load, merge, addAlias, removeAlias }
})

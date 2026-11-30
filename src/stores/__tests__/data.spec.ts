import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { argsOf, fakeSupabase, has, type Responder } from './fakeSupabase'
import { useDataStore } from '../data'
import { useReferenceStore } from '../reference'

const mocked = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return mocked.client
  },
}))

function setup(respond: Responder) {
  const fake = fakeSupabase(respond)
  mocked.client = fake.client
  return fake.queries
}

const SPORTING = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e51'
const SCP = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e52'
const RIO_AVE = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e53'
const LIGA = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e54'

const rows: Record<string, unknown[]> = {
  teams: [
    { id: RIO_AVE, name: 'Rio Ave', league_id: LIGA },
    { id: SPORTING, name: 'Sporting', league_id: LIGA },
    { id: SCP, name: 'Sporting Clube Portugal', league_id: null },
  ],
  leagues: [{ id: LIGA, name: 'Liga Portugal' }],
  team_aliases: [{ id: 'a1', team_id: SPORTING, alias: 'Sporting CP' }],
  league_aliases: [],
  events: [
    { home_team_id: SPORTING, away_team_id: RIO_AVE, league_id: LIGA },
    { home_team_id: RIO_AVE, away_team_id: SCP, league_id: null },
  ],
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('data store', () => {
  it('loads teams and leagues with their aliases and event counts', async () => {
    setup((q) => ({ data: rows[q.table] ?? [] }))
    const store = useDataStore()
    await store.load()

    expect(store.teams.map((t) => [t.name, t.events, t.league, t.aliases.length])).toEqual([
      ['Rio Ave', 2, 'Liga Portugal', 0],
      ['Sporting', 1, 'Liga Portugal', 1],
      ['Sporting Clube Portugal', 1, null, 0],
    ])
    expect(store.leagues).toEqual([{ id: LIGA, name: 'Liga Portugal', aliases: [], events: 1 }])
  })

  it('merges two teams in one database call, then reloads', async () => {
    const queries = setup((q) =>
      q.table === 'rpc:merge_teams'
        ? { data: { events: 1, joined: 0 } }
        : { data: rows[q.table] ?? [] },
    )
    const reference = useReferenceStore()
    reference.teams = [{ id: SCP }, { id: SPORTING }] as never

    const result = await useDataStore().merge('team', SCP, SPORTING)

    expect(result).toEqual({ events: 1, joined: 0 })
    const call = argsOf(queries[0]!, 'rpc')![0] as Record<string, string>
    expect(call).toMatchObject({ source_id: SCP, target_id: SPORTING })
    expect(typeof call.time_zone).toBe('string')
    expect(reference.teams.map((t) => t.id)).toEqual([SPORTING])
    expect(queries.some((q) => q.table === 'teams')).toBe(true)
  })

  it('merges leagues without a time zone', async () => {
    const other = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e55'
    const queries = setup((q) =>
      q.table === 'rpc:merge_leagues' ? { data: { events: 3 } } : { data: [] },
    )
    expect(await useDataStore().merge('league', other, LIGA)).toEqual({ events: 3, joined: 0 })
    expect(argsOf(queries[0]!, 'rpc')).toEqual([{ source_id: other, target_id: LIGA }])
  })

  it('explains a merge the database refuses', async () => {
    setup(() => ({ error: { message: 'merge_teams_play_each_other', code: '23514' } }))
    await expect(useDataStore().merge('team', SCP, SPORTING)).rejects.toThrow(
      'data.merge.playEachOther',
    )
  })

  it('refuses to merge a team into itself without querying', async () => {
    const queries = setup(() => ({}))
    await expect(useDataStore().merge('team', SCP, SCP)).rejects.toThrow('data.merge.same')
    expect(queries).toHaveLength(0)
  })

  it('adds an alias, and refuses one that is another team’s name', async () => {
    const queries = setup((q) =>
      has(q, 'insert')
        ? { data: { id: 'a2', alias: 'Sporting Lisbon' } }
        : { data: rows[q.table] ?? [] },
    )
    const store = useDataStore()
    await store.load()
    queries.length = 0

    await store.addAlias('team', SPORTING, '  Sporting   Lisbon ')
    expect(queries[0]!.table).toBe('team_aliases')
    expect(argsOf(queries[0]!, 'insert')).toEqual([{ team_id: SPORTING, alias: 'Sporting Lisbon' }])
    expect(store.teams[1]!.aliases.map((a) => a.alias)).toEqual(['Sporting CP', 'Sporting Lisbon'])

    await expect(store.addAlias('team', SPORTING, 'rio ave')).rejects.toThrow(
      'data.alias.otherName',
    )
    expect(queries).toHaveLength(1)
  })

  it('removes a league alias', async () => {
    const queries = setup(() => ({ data: [] }))
    const store = useDataStore()
    store.leagues = [
      {
        id: LIGA,
        name: 'Liga Portugal',
        events: 0,
        aliases: [{ id: SCP, alias: 'Primeira Liga' }],
      },
    ]
    await store.removeAlias('league', LIGA, SCP)
    expect(queries[0]!.table).toBe('league_aliases')
    expect(has(queries[0]!, 'delete')).toBe(true)
    expect(store.leagues[0]!.aliases).toEqual([])
  })
})

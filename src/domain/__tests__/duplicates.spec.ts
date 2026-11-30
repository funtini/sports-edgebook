import { describe, expect, it } from 'vitest'
import {
  aliasProblem,
  filterEntities,
  findDuplicates,
  leagueNamesMatch,
  leagueTokens,
  looksLikeSame,
  pairKey,
  type NamedEntity,
} from '../duplicates'

const entity = (id: string, name: string, events = 0, aliases: string[] = []): NamedEntity => ({
  id,
  name,
  events,
  aliases: aliases.map((alias, i) => ({ id: `${id}-a${i}`, alias })),
})

describe('leagueTokens', () => {
  it('drops accents, case and small words, and maps words across languages', () => {
    expect(leagueTokens('Liga dos Campeões UEFA')).toEqual(['league', 'champions', 'uefa'])
    expect(leagueTokens('Taça de Portugal')).toEqual(['cup', 'portugal'])
    expect(leagueTokens('Copa del Rey')).toEqual(['cup', 'rey'])
  })
})

describe('leagueNamesMatch', () => {
  it('matches the same words in any order, in Portuguese or English', () => {
    expect(leagueNamesMatch('Liga dos Campeões UEFA', 'UEFA Champions League')).toBe(true)
    expect(leagueNamesMatch('Liga dos Campeões', 'Champions League')).toBe(true)
    expect(leagueNamesMatch('Taça de Portugal', 'Portugal Cup')).toBe(true)
  })

  it('matches a name of two or more words inside a longer one', () => {
    expect(leagueNamesMatch('Champions League', 'UEFA Champions League')).toBe(true)
    expect(leagueNamesMatch('Premier League', 'English Premier League')).toBe(true)
  })

  it('keeps apart one shared word, a number only in one, and different competitions', () => {
    expect(leagueNamesMatch('Liga', 'Liga Portugal')).toBe(false)
    expect(leagueNamesMatch('Premier League', 'Premier League 2')).toBe(false)
    expect(leagueNamesMatch('Liga Europa', 'Liga dos Campeões')).toBe(false)
    expect(leagueNamesMatch('', 'Liga')).toBe(false)
  })
})

describe('looksLikeSame', () => {
  it('compares teams with the slip import rule, including aliases', () => {
    expect(
      looksLikeSame('team', entity('a', 'Sporting'), entity('b', 'Sporting Clube Portugal')),
    ).toBe(true)
    expect(looksLikeSame('team', entity('a', 'Man Utd'), entity('b', 'Manchester United'))).toBe(
      true,
    )
    expect(looksLikeSame('team', entity('a', 'Benfica'), entity('b', 'Porto'))).toBe(false)
    expect(
      looksLikeSame(
        'team',
        entity('a', 'Benfica', 0, ['Lisbon Eagles']),
        entity('b', 'Lisbon Eagles'),
      ),
    ).toBe(true)
  })

  it('compares leagues with the league rule', () => {
    expect(
      looksLikeSame(
        'league',
        entity('a', 'Liga dos Campeões UEFA'),
        entity('b', 'UEFA Champions League'),
      ),
    ).toBe(true)
  })
})

describe('findDuplicates', () => {
  const teams = [
    entity('t1', 'Sporting Clube Portugal', 2),
    entity('t2', 'Benfica', 30),
    entity('t3', 'Sporting', 12),
    entity('t4', 'SL Benfica', 1),
    entity('t5', 'Porto', 20),
  ]

  it('pairs look-alikes, keeping the one with more events, busiest pairs first', () => {
    const pairs = findDuplicates('team', teams)
    expect(pairs.map((p) => [p.keep.name, p.other.name])).toEqual([
      ['Benfica', 'SL Benfica'],
      ['Sporting', 'Sporting Clube Portugal'],
    ])
    expect(pairs[1]!.key).toBe('t1:t3')
  })

  it('leaves out dismissed pairs', () => {
    const pairs = findDuplicates('team', teams, new Set([pairKey('t4', 't2')]))
    expect(pairs.map((p) => p.keep.name)).toEqual(['Sporting'])
  })

  it('keeps the shorter name on a tie', () => {
    const [pair] = findDuplicates('league', [
      entity('l1', 'UEFA Champions League', 3),
      entity('l2', 'Champions League', 3),
    ])
    expect(pair!.keep.name).toBe('Champions League')
  })
})

describe('aliasProblem', () => {
  const sporting = entity('t1', 'Sporting', 0, ['Sporting CP'])
  const all = [sporting, entity('t2', 'Benfica', 0, ['SLB']), entity('t3', 'Porto')]

  it('accepts a new name', () => {
    expect(aliasProblem('Sporting Lisbon', sporting, all)).toBeNull()
  })

  it('rejects an empty name, its own names, another one’s name or alias', () => {
    expect(aliasProblem('  ', sporting, all)).toBe('errors.emptyName')
    expect(aliasProblem(' sporting  cp', sporting, all)).toBe('data.alias.already')
    expect(aliasProblem('SPORTING', sporting, all)).toBe('data.alias.already')
    expect(aliasProblem('porto', sporting, all)).toBe('data.alias.otherName')
    expect(aliasProblem('slb', sporting, all)).toBe('data.alias.otherAlias')
  })
})

describe('filterEntities', () => {
  it('finds by name or alias, ignoring case and accents', () => {
    const all = [
      entity('a', 'Marítimo'),
      entity('b', 'Sporting', 0, ['Sporting CP']),
      entity('c', 'Porto'),
    ]
    expect(filterEntities(all, 'mariti').map((e) => e.id)).toEqual(['a'])
    expect(filterEntities(all, ' cp ').map((e) => e.id)).toEqual(['b'])
    expect(filterEntities(all, '')).toHaveLength(3)
  })
})

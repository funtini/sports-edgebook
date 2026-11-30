import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIDENCE_ANCHORS } from '../confidence'
import type { ImportContext } from '../slipImport'
import { quickSavePlan, slipWarnings } from '../slipQueue'
import type { SlipLeg, SlipRead } from '../slipRead'

const KICKOFF = '2026-11-02T20:00:00Z'

const leg = (over: Partial<SlipLeg> = {}): SlipLeg => ({
  rawText: 'Benfica - Porto · 1X2 · Benfica',
  homeTeam: 'Benfica',
  awayTeam: 'Porto',
  league: 'Liga Portugal',
  kickoffAt: KICKOFF,
  timing: 'pre',
  market: 'result',
  betType: '1x2',
  period: 'FT',
  selection: 'home',
  line: null,
  odd: 1.8,
  status: null,
  unsure: [],
  ...over,
})

const single = (over: Partial<SlipRead> = {}): SlipRead => ({
  kind: 'single',
  bookmaker: 'Betano',
  stake: 10,
  totalOdd: 1.8,
  status: 'pending',
  legs: [leg()],
  ...over,
})

const multiple = (over: Partial<SlipRead> = {}): SlipRead => ({
  ...single(),
  kind: 'multiple',
  totalOdd: 3.6,
  legs: [
    leg(),
    leg({ homeTeam: 'Braga', awayTeam: 'Vitória', rawText: 'Braga - Vitória', odd: 2 }),
  ],
  ...over,
})

const benfica = {
  id: 'e1',
  kickoff_at: KICKOFF,
  home_team: { id: 't1', name: 'Benfica' },
  away_team: { id: 't2', name: 'Porto' },
  league: null,
}

const context = (over: Partial<ImportContext> = {}): ImportContext => ({
  events: [],
  teams: [],
  leagues: [],
  aliases: [],
  predictions: [],
  anchors: DEFAULT_CONFIDENCE_ANCHORS,
  now: new Date('2026-11-02T10:00:00Z'),
  ...over,
})

describe('slipWarnings', () => {
  it('has none for a slip read with no doubts, new events included', () => {
    expect(slipWarnings(single(), context(), 10)).toEqual([])
    expect(slipWarnings(multiple(), context(), 10)).toEqual([])
  })

  it('has none when a leg links to an existing event', () => {
    expect(slipWarnings(single(), context({ events: [benfica] as never }), 10)).toEqual([])
  })

  it('flags unsure and missing fields, and a missing stake', () => {
    expect(slipWarnings(single({ legs: [leg({ unsure: ['odd'] })] }), context(), 10)).toEqual([
      'unsure',
    ])
    expect(slipWarnings(single({ legs: [leg({ market: null })] }), context(), 10)).toEqual([
      'field',
    ])
    expect(slipWarnings(single({ stake: null }), context(), 10)).toEqual(['stake'])
  })

  it('flags an undated leg, which must be confirmed', () => {
    expect(slipWarnings(single({ legs: [leg({ kickoffAt: null })] }), context(), 10)).toEqual([
      'field',
      'unsure',
    ])
  })

  it('flags a leg that is already one of the owner’s predictions', () => {
    const ctx = context({
      events: [benfica] as never,
      predictions: [
        {
          id: 'p1',
          event_id: 'e1',
          market: 'result',
          bet_type: '1x2',
          period: 'FT',
          selection: 'home',
          line: null,
          odd: 1.8,
          confidence: 3,
          is_punter: true,
        },
      ],
    })
    expect(slipWarnings(single(), ctx, 10)).toEqual(['duplicate'])
    expect(slipWarnings(multiple(), ctx, 10)).toEqual(['duplicate'])
  })

  it('flags an event question', () => {
    const sporting = {
      ...benfica,
      home_team: { id: 't3', name: 'Sporting' },
      away_team: { id: 't4', name: 'Moreirense' },
    }
    const read = single({
      legs: [
        leg({ homeTeam: 'Sporting CP', awayTeam: 'Rio Ave', rawText: 'Sporting CP - Rio Ave' }),
      ],
    })
    expect(slipWarnings(read, context({ events: [sporting] as never }), 10)).toContain('question')
  })
})

describe('quickSavePlan', () => {
  it('needs every confidence, and saves with the chosen ones', () => {
    const read = multiple()
    expect(quickSavePlan(read, context(), 10, [4, null]).canSave).toBe(false)
    const plan = quickSavePlan(read, context(), 10, [4, 2])
    expect(plan.canSave).toBe(true)
    expect(plan.rows.predictions.map((p) => p.confidence)).toEqual([4, 2])
    expect(plan.rows.multiple?.stakeUnits).toBe(1)
    expect(plan.rows.multiple?.bookmaker).toBe('Betano')
  })

  it('keeps the multiple, or only its predictions', () => {
    const plan = quickSavePlan(multiple(), context(), 10, [3, 3], 'predictions')
    expect(plan.canSave).toBe(true)
    expect(plan.rows.multiple).toBeNull()
    expect(plan.rows.predictions.every((p) => !p.isPunter && p.stakeUnits == null)).toBe(true)
  })

  it('saves a single as the real bet', () => {
    const plan = quickSavePlan(single(), context(), 10, [5])
    expect(plan.rows.predictions[0]).toMatchObject({ isPunter: true, stakeUnits: 1, confidence: 5 })
  })
})

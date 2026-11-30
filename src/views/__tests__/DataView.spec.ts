import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import { argsOf, fakeSupabase, has, type Query } from '@/stores/__tests__/fakeSupabase'
import { DISMISSED_DUPLICATES_KEY } from '@/lib/preferences'
import DataView from '../DataView.vue'

const mocked = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return mocked.client
  },
}))

const SPORTING = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e51'
const SCP = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e52'
const RIO_AVE = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e53'
const UCL = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e54'
const UCL_EN = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e55'

function setup(): Query[] {
  let teams = [
    { id: RIO_AVE, name: 'Rio Ave', league_id: null },
    { id: SPORTING, name: 'Sporting', league_id: null },
    { id: SCP, name: 'Sporting Clube Portugal', league_id: null },
  ]
  const events = [
    { home_team_id: SPORTING, away_team_id: RIO_AVE, league_id: UCL },
    { home_team_id: SPORTING, away_team_id: RIO_AVE, league_id: UCL },
    { home_team_id: RIO_AVE, away_team_id: SCP, league_id: UCL_EN },
  ]
  const fake = fakeSupabase((q) => {
    if (q.table === 'rpc:merge_teams') {
      teams = teams.filter((t) => t.id !== SCP)
      return { data: { events: 1, joined: 0 } }
    }
    if (has(q, 'insert')) return { data: { id: 'a9', alias: 'Sporting Lisbon' } }
    const data: Record<string, unknown[]> = {
      teams,
      leagues: [
        { id: UCL, name: 'Liga dos Campeões UEFA' },
        { id: UCL_EN, name: 'UEFA Champions League' },
      ],
      team_aliases: [],
      league_aliases: [],
      events,
    }
    return { data: data[q.table] ?? [] }
  })
  mocked.client = fake.client
  return fake.queries
}

async function render() {
  const wrapper = mount(DataView, {
    global: { plugins: [PrimeVue, ToastService], stubs: { RouterLink: RouterLinkStub } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const button = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll('button').find((b) => b.text().startsWith(label))!

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
})

describe('DataView', () => {
  it('suggests a duplicate team and merges it into the one with more events', async () => {
    const queries = setup()
    const wrapper = await render()

    const suggestions = wrapper.findAll('[data-slot="duplicate"]')
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0]!.text()).toContain('Sporting')
    expect(suggestions[0]!.find('[aria-pressed="true"]').text()).toContain('2 eventos')

    await suggestions[0]!.get('[data-action="merge-suggestion"]').trigger('click')
    const dialog = wrapper.get('[data-merge-dialog]')
    expect(dialog.get('[data-slot="merge-consequence"]').text()).toContain(
      '«Sporting Clube Portugal» deixa de existir: o seu evento passa para «Sporting»',
    )
    await dialog.get('[data-action="merge"]').trigger('click')
    await flushPromises()

    const call = queries.find((q) => q.table === 'rpc:merge_teams')!
    expect(argsOf(call, 'rpc')![0]).toMatchObject({ source_id: SCP, target_id: SPORTING })
    expect(wrapper.find('[data-merge-dialog]').exists()).toBe(false)
    expect(wrapper.findAll('[data-slot="entity"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-slot="duplicate"]')).toHaveLength(0)
  })

  it('lets the owner keep the other name instead', async () => {
    const queries = setup()
    const wrapper = await render()
    const suggestion = wrapper.get('[data-slot="duplicate"]')
    await button(suggestion as never, 'Sporting Clube Portugal').trigger('click')
    await suggestion.get('[data-action="merge-suggestion"]').trigger('click')
    await wrapper.get('[data-action="merge"]').trigger('click')
    await flushPromises()

    const call = queries.find((q) => q.table === 'rpc:merge_teams')!
    expect(argsOf(call, 'rpc')![0]).toMatchObject({ source_id: SPORTING, target_id: SCP })
  })

  it('forgets a suggestion marked as not the same, on this device', async () => {
    setup()
    const wrapper = await render()
    await button(wrapper, 'Não são a mesma').trigger('click')
    expect(wrapper.findAll('[data-slot="duplicate"]')).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem(DISMISSED_DUPLICATES_KEY)!)).toHaveLength(1)
  })

  it('shows league duplicates written in two languages', async () => {
    setup()
    const wrapper = await render()
    await button(wrapper, 'Ligas').trigger('click')
    const suggestion = wrapper.get('[data-slot="duplicate"]')
    expect(suggestion.text()).toContain('Liga dos Campeões UEFA')
    expect(suggestion.text()).toContain('UEFA Champions League')
  })

  it('adds an alternative name from a row', async () => {
    const queries = setup()
    const wrapper = await render()
    const row = wrapper
      .findAll('[data-slot="entity"]')
      .find((r) => r.text().startsWith('Sporting2'))!
    await row.get('button').trigger('click')
    const panel = wrapper.get('[data-slot="entity-panel"]')
    await panel.get('input').setValue('Sporting Lisbon')
    await panel.get('form').trigger('submit')
    await flushPromises()

    const insert = queries.find((q) => has(q, 'insert'))!
    expect(insert.table).toBe('team_aliases')
    expect(wrapper.get('[data-slot="alias"]').text()).toBe('Sporting Lisbon')
  })
})

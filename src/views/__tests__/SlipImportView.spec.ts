import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import { fakeSupabase, has, type Query } from '@/stores/__tests__/fakeSupabase'
import type { SlipRead } from '@/domain/slipRead'
import SlipImportView from '../SlipImportView.vue'

type Invoke = (name: string, options: unknown) => Promise<{ data: unknown; error: unknown }>

const mocked = vi.hoisted(() => ({ client: null as unknown, push: vi.fn<(to: unknown) => void>() }))
vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return mocked.client
  },
}))
vi.mock('vue-router', async (original) => ({
  ...(await original<typeof import('vue-router')>()),
  useRouter: () => ({ push: mocked.push }),
}))
// jsdom has no canvas: the shrinking is the browser's job.
vi.mock('@/lib/slipImage', () => ({
  SLIP_IMAGE_TYPES: ['image/png', 'image/jpeg', 'image/webp'],
  prepareSlipImage: vi.fn<() => Promise<{ base64: string; url: string }>>(async () => ({
    base64: 'AAAA',
    url: 'blob:slip',
  })),
}))

const settingsRow = {
  user_id: 'u',
  unit_value: 10,
  currency: 'EUR',
  starting_bankroll_units: null,
  confidence_anchors: { '1': 0.4, '2': 0.55, '3': 0.65, '4': 0.75, '5': 0.85 },
  odds_bands: [1.5, 1.8, 2.2, 3, 5],
}

const read: SlipRead = {
  kind: 'single',
  bookmaker: 'Betano',
  stake: 10,
  totalOdd: 1.9,
  status: 'pending',
  legs: [
    {
      rawText: 'Benfica - Porto · Mais de 2,5',
      homeTeam: 'Benfica',
      awayTeam: 'Porto',
      league: null,
      kickoffAt: '2026-11-02T20:00:00Z',
      timing: 'pre',
      market: 'goals',
      betType: 'total',
      period: 'FT',
      selection: 'over',
      line: 2.5,
      odd: 1.9,
      status: null,
      unsure: [],
    },
  ],
}

function setup(invoke: Mock<Invoke>) {
  const fake = fakeSupabase((q) =>
    q.table === 'user_settings' ? { data: settingsRow } : { data: [] },
  )
  Object.assign(fake.client, { functions: { invoke } })
  mocked.client = fake.client
}

const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))

function render(props: { from?: 'predictions' | 'multiples' } = {}) {
  const wrapper = mount(SlipImportView, {
    props,
    global: {
      plugins: [PrimeVue, ToastService],
      stubs: { RouterLink: RouterLinkStub },
    },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

async function choose(wrapper: VueWrapper, type = 'image/png') {
  const input = wrapper.find('[data-gallery-input]')
  const file = new File(['x'], 'slip.png', { type })
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

beforeEach(() => {
  setActivePinia(createPinia())
  mocked.push.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('SlipImportView', () => {
  it('starts on Enviar and says the image is not stored', () => {
    setup(vi.fn<Invoke>())
    const wrapper = render()
    expect(wrapper.find('[data-drop-zone]').text()).toContain(
      'Escolhe uma ou mais imagens de boletins',
    )
    expect(wrapper.text()).toContain('A imagem não é guardada.')
  })

  it('rejects a file that is not PNG, JPEG or WebP', async () => {
    const invoke = vi.fn<Invoke>()
    setup(invoke)
    const wrapper = render()
    await choose(wrapper, 'image/gif')
    await flushPromises()
    expect(wrapper.text()).toContain('Escolhe uma imagem PNG, JPEG ou WebP.')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('shows the read’s error with "Tentar outra vez", and opens the window when it works', async () => {
    const context = { json: () => Promise.resolve({ error: 'read_failed' }) }
    const invoke = vi
      .fn<Invoke>()
      .mockResolvedValueOnce({ data: null, error: { context } })
      .mockResolvedValueOnce({ data: read, error: null })
    setup(invoke)
    const wrapper = render()

    await choose(wrapper)
    expect(wrapper.find('[data-stage="reading"]').text()).toContain('A ler o boletim…')
    await flushPromises()
    expect(wrapper.find('[data-stage="failed"]').text()).toContain(
      'Não foi possível ler o boletim desta imagem.',
    )
    expect(wrapper.find('[data-other-image]').exists()).toBe(true)

    await wrapper.find('[data-retry]').trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-slip-confirm]').exists()).toBe(true)
    expect(wrapper.find('[data-save]').text()).toBe('Registar prognóstico')
  })

  it('goes back to Enviar on Cancelar', async () => {
    setup(vi.fn<Invoke>().mockResolvedValue({ data: read, error: null }))
    const wrapper = render()
    await choose(wrapper)
    await flushPromises()
    const cancel = wrapper
      .findAll('[data-slip-confirm] button')
      .find((b) => b.text() === 'Cancelar')!
    await cancel.trigger('click')
    expect(wrapper.find('[data-slip-confirm]').exists()).toBe(false)
    expect(wrapper.find('[data-drop-zone]').exists()).toBe(true)
  })

  it('goes back to Múltiplas, and to Guardadas after saving a multiple, when opened from there', async () => {
    const read2: SlipRead = {
      ...read,
      kind: 'multiple',
      legs: [read.legs[0]!, { ...read.legs[0]!, selection: 'under' }],
    }
    setup(vi.fn<Invoke>().mockResolvedValue({ data: read2, error: null }))
    const wrapper = render({ from: 'multiples' })
    const back = wrapper.findComponent(RouterLinkStub)
    expect(back.props('to')).toEqual({ name: 'multiples' })
    expect(back.text()).toBe('Múltiplas')

    await choose(wrapper)
    await flushPromises()
    wrapper.findComponent({ name: 'SlipConfirm' }).vm.$emit('saved', {
      predictions: 2,
      multiple: true,
      upgraded: false,
    })
    expect(mocked.push).toHaveBeenCalledWith({ name: 'multiples', query: { vista: 'guardadas' } })
  })

  describe('several images', () => {
    const multipleRead: SlipRead = {
      ...read,
      kind: 'multiple',
      totalOdd: 3.8,
      legs: [
        read.legs[0]!,
        {
          ...read.legs[0]!,
          homeTeam: 'Braga',
          awayTeam: 'Vitória',
          rawText: 'Braga - Vitória · Mais de 2,5',
          odd: 2,
        },
      ],
    }
    const unsureRead: SlipRead = {
      ...read,
      legs: [{ ...read.legs[0]!, homeTeam: 'Sporting', awayTeam: 'Rio Ave', unsure: ['odd'] }],
    }

    let queries: Query[] = []
    function setupQueue(invoke: Mock<Invoke>) {
      let n = 0
      const fake = fakeSupabase((q) => {
        if (q.table === 'user_settings') return { data: settingsRow }
        if (has(q, 'insert') && has(q, 'single')) return { data: { id: `${q.table}-${++n}` } }
        return { data: [] }
      })
      Object.assign(fake.client, { functions: { invoke } })
      mocked.client = fake.client
      queries = fake.queries
    }

    async function chooseMany(wrapper: VueWrapper, count: number) {
      const input = wrapper.find('[data-gallery-input]')
      const files = Array.from(
        { length: count },
        (_, i) => new File(['x'], `slip-${i}.png`, { type: 'image/png' }),
      )
      Object.defineProperty(input.element, 'files', { value: files, configurable: true })
      await input.trigger('change')
    }

    const inserts = (table: string) => queries.filter((q) => q.table === table && has(q, 'insert'))

    it('reads every image into a queue, each with its state', async () => {
      const failed = { context: { json: () => Promise.resolve({ error: 'read_failed' }) } }
      const invoke = vi
        .fn<Invoke>()
        .mockResolvedValueOnce({ data: read, error: null })
        .mockResolvedValueOnce({ data: unsureRead, error: null })
        .mockResolvedValueOnce({ data: null, error: failed })
      setupQueue(invoke)
      const wrapper = render()
      expect(wrapper.find('[data-gallery-input]').attributes('multiple')).toBeDefined()

      await chooseMany(wrapper, 3)
      await flushPromises()
      expect(invoke).toHaveBeenCalledTimes(3)
      expect(wrapper.find('[data-slip-confirm]').exists()).toBe(false)
      const rows = wrapper.findAll('[data-queue-item]')
      expect(rows.map((row) => row.attributes('data-queue-item'))).toEqual([
        'ready',
        'ready',
        'failed',
      ])
      expect(rows[0]!.text()).toContain('Sem avisos')
      expect(rows[1]!.text()).toContain('Campos a confirmar')
      expect(rows[2]!.text()).toContain('Não foi possível ler o boletim desta imagem.')
      expect(wrapper.find('[data-count-line]').text()).toBe(
        '1 sem avisos · 1 com avisos · 1 com erro',
      )
      expect(wrapper.find('[data-save-clean]').text()).toBe('Registar 1 sem avisos')

      // Tentar outra vez reads it again; Tirar da fila drops it.
      invoke.mockResolvedValueOnce({ data: read, error: null })
      await rows[2]!.find('[data-retry]').trigger('click')
      await flushPromises()
      expect(invoke).toHaveBeenCalledTimes(4)
      expect(wrapper.find('[data-save-clean]').text()).toBe('Registar 2 sem avisos')
      await wrapper.findAll('[data-queue-item]')[1]!.find('[data-remove]').trigger('click')
      expect(wrapper.findAll('[data-queue-item]')).toHaveLength(2)
    })

    it('logs the slips without warnings with only the confidences chosen', async () => {
      const invoke = vi
        .fn<Invoke>()
        .mockResolvedValueOnce({ data: read, error: null })
        .mockResolvedValueOnce({ data: multipleRead, error: null })
      setupQueue(invoke)
      const wrapper = render()
      await chooseMany(wrapper, 2)
      await flushPromises()

      await wrapper.find('[data-save-clean]').trigger('click')
      const sheet = wrapper.find('[data-quick-save]')
      expect(sheet.findAll('[data-quick-slip]')).toHaveLength(2)
      expect(sheet.findAll('[data-quick-leg]')).toHaveLength(3)
      expect(sheet.find('[data-missing]').text()).toBe('Falta escolher 3 confianças')
      expect(sheet.find('[data-save]').attributes('disabled')).toBeDefined()

      const four = sheet.find('[data-confidence-all]').findAll('button')[3]!
      await four.trigger('click')
      expect(sheet.find('[data-missing]').text()).toBe('Tudo pronto para registar.')
      await sheet.find('[data-save]').trigger('click')
      await flushPromises()

      const predictions = inserts('predictions')
      expect(predictions).toHaveLength(3)
      expect(inserts('multiples')).toHaveLength(1)
      expect(mocked.push).toHaveBeenCalledWith({ name: 'today' })
    })

    it('reviews one by one, with "Registar e seguinte" and "Rever depois"', async () => {
      const invoke = vi
        .fn<Invoke>()
        .mockResolvedValueOnce({ data: unsureRead, error: null })
        .mockResolvedValueOnce({ data: read, error: null })
      setupQueue(invoke)
      const wrapper = render({ from: 'multiples' })
      await chooseMany(wrapper, 2)
      await flushPromises()

      await wrapper.find('[data-review-one]').trigger('click')
      await flushPromises()
      let window = wrapper.find('[data-slip-confirm]')
      expect(window.find('[data-position]').text()).toBe('1 de 2')
      expect(window.find('[data-save]').text()).toBe('Registar e seguinte')

      // Rever depois: back to the queue, nothing saved.
      const later = window.findAll('button').find((b) => b.text() === 'Rever depois')!
      await later.trigger('click')
      expect(wrapper.find('[data-slip-confirm]').exists()).toBe(false)

      await wrapper.findAll('[data-queue-item]')[0]!.find('[data-review]').trigger('click')
      await flushPromises()
      wrapper.findComponent({ name: 'SlipConfirm' }).vm.$emit('saved', {
        predictions: 1,
        multiple: false,
        upgraded: false,
      })
      await flushPromises()
      // The next slip opens on its own, its context reloaded after the save; it is the last one.
      window = wrapper.find('[data-slip-confirm]')
      expect(window.find('[data-position]').text()).toBe('1 de 1')
      expect(window.find('[data-save]').text()).toBe('Registar prognóstico')
      expect(wrapper.findAll('[data-queue-item]')[0]!.attributes('data-queue-item')).toBe('saved')

      wrapper.findComponent({ name: 'SlipConfirm' }).vm.$emit('saved', {
        predictions: 1,
        multiple: false,
        upgraded: false,
      })
      await flushPromises()
      expect(mocked.push).toHaveBeenCalledWith({ name: 'multiples', query: {} })
    })
  })
})

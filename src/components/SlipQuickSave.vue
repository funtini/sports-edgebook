<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import AppIcon from './AppIcon.vue'
import SegmentedControl from './SegmentedControl.vue'
import { slipGames, type QueueItem } from './slipQueue'
import { useLocale } from '@/composables/useLocale'
import { CONFIDENCE_LEVELS, type ConfidenceLevel } from '@/domain/confidence'
import { formatDecimal, formatEuros } from '@/domain/money'
import type { SaveAs } from '@/domain/slipImport'

/** What the owner chose for one slip in "Registar sem avisos". */
export interface QuickSaveEntry {
  id: number
  /** By leg position. */
  confidences: (ConfidenceLevel | null)[]
  saveAs: SaveAs
}

/**
 * "Registar sem avisos" (docs/specs/slip-import.md#several-images): the slips read with no doubts,
 * leg by leg, with only the confidence to choose. A modal on desktop, a full-screen sheet on phone.
 */
const props = defineProps<{
  items: readonly QueueItem[]
  saving: boolean
  /** Translation key of a failed save. */
  error: string | null
}>()
const emit = defineEmits<{ cancel: []; save: [entries: QuickSaveEntry[]] }>()

const { t, intlLocale, message } = useLocale()

const confidences = ref<Record<number, (ConfidenceLevel | null)[]>>(
  Object.fromEntries(props.items.map((item) => [item.id, item.read!.legs.map(() => null)])),
)
const saveAs = ref<Record<number, SaveAs>>(
  Object.fromEntries(props.items.map((item) => [item.id, 'multiple' as SaveAs])),
)
const all = ref<ConfidenceLevel | null>(null)

function setAll(level: ConfidenceLevel) {
  all.value = level
  for (const id of Object.keys(confidences.value)) {
    confidences.value[Number(id)] = confidences.value[Number(id)]!.map(() => level)
  }
}

const saveAsOptions = computed(() =>
  (['multiple', 'predictions'] as const).map((value) => ({
    value,
    label: t(`slipImport.saveAs.${value}`),
  })),
)

const missing = computed(() =>
  Object.values(confidences.value).reduce(
    (n, levels) => n + levels.filter((level) => level == null).length,
    0,
  ),
)

function detail(item: QueueItem): string {
  const read = item.read!
  const parts: string[] = []
  if (read.bookmaker) parts.push(read.bookmaker)
  if (read.stake != null && read.stake > 0)
    parts.push(formatEuros(read.stake, {}, intlLocale.value))
  if (read.totalOdd != null) parts.push(`@ ${formatDecimal(read.totalOdd, intlLocale.value)}`)
  return parts.join(' · ')
}

function save() {
  if (missing.value > 0 || props.saving) return
  emit(
    'save',
    props.items.map((item) => ({
      id: item.id,
      confidences: [...confidences.value[item.id]!],
      saveAs: item.read!.kind === 'multiple' ? saveAs.value[item.id]! : 'multiple',
    })),
  )
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && !props.saving) emit('cancel')
}
onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  document.body.style.overflow = 'hidden'
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex bg-black/50 lg:items-center lg:justify-center lg:p-6"
    data-quick-save
  >
    <div
      class="flex h-full w-full flex-col bg-eb-bg lg:h-[min(860px,100%)] lg:max-w-[760px] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-eb-border lg:shadow-xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-save-title"
    >
      <header
        class="flex items-center justify-between gap-3 border-b border-eb-border bg-eb-surface px-4 py-2"
      >
        <h2 id="quick-save-title" class="m-0 text-lg font-bold">
          {{ t('slipImport.queue.quick.title') }}
        </h2>
        <button
          type="button"
          class="flex size-11 items-center justify-center rounded-xl text-eb-muted hover:bg-eb-surface-2"
          :aria-label="t('slipImport.confirm.close')"
          :disabled="saving"
          @click="emit('cancel')"
        >
          <AppIcon name="x" class="size-5" />
        </button>
      </header>

      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 lg:p-5">
        <p class="m-0 text-sm text-eb-muted">{{ t('slipImport.queue.quick.hint') }}</p>

        <!-- One tap sets every leg; each leg can still be changed below. -->
        <section
          class="flex flex-col gap-2 rounded-2xl border border-eb-border bg-eb-surface p-4"
          data-confidence-all
        >
          <h3 class="m-0 text-[13px] font-semibold text-eb-muted">
            {{ t('slipImport.queue.quick.all') }}
          </h3>
          <div
            class="grid grid-cols-5 gap-2"
            role="group"
            :aria-label="t('slipImport.queue.quick.all')"
          >
            <button
              v-for="level in CONFIDENCE_LEVELS"
              :key="level"
              type="button"
              class="flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border-[1.5px] px-0.5 transition-colors"
              :class="
                all === level
                  ? 'border-eb-accent bg-eb-accent text-eb-on-accent'
                  : 'border-eb-border bg-eb-surface text-eb-text hover:bg-eb-surface-2'
              "
              :aria-pressed="all === level"
              @click="setAll(level)"
            >
              <span class="text-lg leading-none font-bold">{{ level }}</span>
              <span class="text-center text-[11px] leading-tight font-semibold">{{
                t(`confidence.${level}`)
              }}</span>
            </button>
          </div>
        </section>

        <section
          v-for="item in items"
          :key="item.id"
          class="flex flex-col gap-3 rounded-2xl border border-eb-border bg-eb-surface p-4"
          data-quick-slip
        >
          <div class="flex items-center gap-3">
            <img
              v-if="item.image"
              :src="item.image.url"
              alt=""
              class="size-11 shrink-0 rounded-lg border border-eb-border object-cover object-top"
            />
            <div class="flex min-w-0 flex-col">
              <span class="truncate text-[15px] font-bold">{{
                item.read!.kind === 'multiple'
                  ? t('slipImport.queue.multiple', { n: item.read!.legs.length })
                  : t('slipImport.queue.single')
              }}</span>
              <span class="truncate text-[13px] text-eb-muted">{{ detail(item) }}</span>
            </div>
          </div>

          <ul class="m-0 flex list-none flex-col gap-3 p-0">
            <li
              v-for="(leg, i) in item.read!.legs"
              :key="i"
              class="flex flex-col gap-2 border-t border-eb-border pt-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4"
              data-quick-leg
            >
              <div class="flex min-w-0 flex-col">
                <span class="truncate text-sm font-semibold">{{
                  slipGames({ ...item.read!, legs: [leg] })
                }}</span>
                <span class="text-[13px] text-eb-muted">
                  {{ leg.rawText }}
                  <span v-if="leg.odd != null" class="font-semibold text-eb-text tabular-nums">
                    · {{ formatDecimal(leg.odd, intlLocale) }}</span
                  >
                </span>
              </div>
              <div
                class="grid shrink-0 grid-cols-5 gap-1.5 lg:w-[260px]"
                role="group"
                :aria-label="t('logging.confidence')"
              >
                <button
                  v-for="level in CONFIDENCE_LEVELS"
                  :key="level"
                  type="button"
                  class="min-h-11 rounded-xl border-[1.5px] text-base font-bold transition-colors"
                  :class="
                    confidences[item.id]![i] === level
                      ? 'border-eb-accent bg-eb-accent text-eb-on-accent'
                      : 'border-eb-border bg-eb-surface text-eb-text hover:bg-eb-surface-2'
                  "
                  :aria-pressed="confidences[item.id]![i] === level"
                  :aria-label="
                    t('slipImport.queue.quick.confidence', {
                      level,
                      label: t(`confidence.${level}`),
                    })
                  "
                  :title="t(`confidence.${level}`)"
                  @click="confidences[item.id]![i] = level"
                >
                  {{ level }}
                </button>
              </div>
            </li>
          </ul>

          <div v-if="item.read!.kind === 'multiple'" class="flex flex-col gap-1.5">
            <span class="text-[13px] font-semibold text-eb-muted">{{
              t('slipImport.saveAs.title')
            }}</span>
            <SegmentedControl
              v-model="saveAs[item.id]!"
              :options="saveAsOptions"
              :label="t('slipImport.saveAs.title')"
            />
            <p class="m-0 text-[13px] text-eb-muted">
              {{ t(`slipImport.saveAs.${saveAs[item.id]}Hint`) }}
            </p>
          </div>
        </section>
      </div>

      <footer
        class="sticky bottom-0 flex flex-col gap-2 border-t border-eb-border bg-eb-surface px-4 py-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <Message v-if="error" severity="error">{{ message(error) }}</Message>
        <p v-else class="m-0 text-[13px] text-eb-muted" data-missing>
          {{
            missing > 0
              ? t('slipImport.queue.quick.missing', { n: missing }, missing)
              : t('slipImport.queue.quick.ready')
          }}
        </p>
        <div class="flex gap-2 lg:shrink-0">
          <Button
            type="button"
            :label="t('slipImport.confirm.cancel')"
            severity="secondary"
            outlined
            class="min-h-12 flex-1 lg:flex-none"
            :disabled="saving"
            @click="emit('cancel')"
          />
          <Button
            type="button"
            :label="t('slipImport.queue.quick.save', { n: items.length }, items.length)"
            class="min-h-12 flex-[2] !font-bold lg:flex-none"
            :disabled="missing > 0 || saving"
            :loading="saving"
            data-save
            @click="save"
          />
        </div>
      </footer>
    </div>
  </div>
</template>

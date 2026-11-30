<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { isClean, slipGames, type QueueItem } from './slipQueue'
import { useLocale } from '@/composables/useLocale'
import { formatDecimal, formatEuros } from '@/domain/money'

/**
 * The import queue (docs/specs/slip-import.md#several-images): one row per image, with its
 * thumbnail, what was read and its state. A ready row opens the confirmation window.
 */
defineProps<{ items: readonly QueueItem[] }>()
const emit = defineEmits<{ review: [id: number]; retry: [id: number]; remove: [id: number] }>()

const { t, intlLocale, message } = useLocale()

function title(item: QueueItem): string {
  if (!item.read) return item.file.name
  return item.read.kind === 'multiple'
    ? t('slipImport.queue.multiple', { n: item.read.legs.length })
    : slipGames(item.read)
}

function detail(item: QueueItem): string {
  const read = item.read
  if (!read) return ''
  const parts: string[] = []
  if (read.kind === 'multiple') parts.push(slipGames(read))
  if (read.bookmaker) parts.push(read.bookmaker)
  if (read.stake != null && read.stake > 0)
    parts.push(formatEuros(read.stake, {}, intlLocale.value))
  if (read.totalOdd != null) parts.push(`@ ${formatDecimal(read.totalOdd, intlLocale.value)}`)
  return parts.join(' · ')
}

type Tone = 'muted' | 'pos' | 'amber' | 'neg'
function badge(item: QueueItem): { label: string; tone: Tone } {
  switch (item.state) {
    case 'waiting':
      return { label: t('slipImport.queue.state.waiting'), tone: 'muted' }
    case 'reading':
      return { label: t('slipImport.queue.state.reading'), tone: 'muted' }
    case 'failed':
      return { label: t('slipImport.queue.state.failed'), tone: 'neg' }
    case 'saved':
      return { label: t('slipImport.queue.state.saved'), tone: 'pos' }
    default:
      return isClean(item)
        ? { label: t('slipImport.queue.state.clean'), tone: 'pos' }
        : { label: t('slipImport.queue.state.warnings'), tone: 'amber' }
  }
}

const TONES: Record<Tone, string> = {
  muted: 'bg-eb-surface-2 text-eb-muted',
  pos: 'bg-eb-pos-soft text-eb-pos',
  amber: 'bg-eb-amber-soft text-eb-amber',
  neg: 'bg-eb-neg-soft text-eb-neg',
}
</script>

<template>
  <ul class="m-0 flex list-none flex-col gap-2 p-0" data-slip-queue>
    <li
      v-for="item in items"
      :key="item.id"
      class="flex items-center gap-3 rounded-2xl border bg-eb-surface p-2.5 pr-1"
      :class="item.state === 'failed' ? 'border-eb-neg/40' : 'border-eb-border'"
      :data-queue-item="item.state"
    >
      <button
        type="button"
        class="flex min-h-14 min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
        :disabled="item.state !== 'ready'"
        :aria-label="
          item.state === 'ready' ? `${t('slipImport.queue.review')}: ${title(item)}` : undefined
        "
        data-review
        @click="emit('review', item.id)"
      >
        <span
          class="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-eb-border bg-eb-surface-2"
        >
          <img
            v-if="item.image"
            :src="item.image.url"
            alt=""
            class="size-full object-cover object-top"
            :class="{ 'opacity-50': item.state === 'saved' }"
          />
          <AppIcon v-else name="image" class="size-5 text-eb-muted" />
          <span
            v-if="item.state === 'saved'"
            class="absolute inset-0 flex items-center justify-center text-eb-pos"
          >
            <AppIcon name="check" class="size-6" stroke-width="3" />
          </span>
        </span>
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="truncate text-[15px] font-semibold">{{ title(item) }}</span>
          <span v-if="item.state === 'failed'" class="text-[13px] text-eb-neg">
            {{ message(item.error ?? 'slipImport.errors.unavailable') }}
          </span>
          <template v-else>
            <span
              aria-hidden="true"
              class="self-start rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap lg:hidden"
              :class="TONES[badge(item).tone]"
              >{{ badge(item).label }}</span
            >
            <span v-if="detail(item)" class="truncate text-[13px] text-eb-muted">{{
              detail(item)
            }}</span>
            <span
              v-if="item.state === 'ready' && item.warnings.length > 0"
              class="truncate text-[13px] text-eb-amber"
              data-warnings
            >
              {{ item.warnings.map((w) => t(`slipImport.queue.warning.${w}`)).join(' · ') }}
            </span>
          </template>
          <span
            v-if="item.state === 'reading'"
            class="mt-1 block h-1 w-full overflow-hidden rounded-full bg-eb-surface-2"
          >
            <span class="block h-full w-1/3 animate-pulse rounded-full bg-eb-accent" />
          </span>
        </span>
        <span
          class="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap max-lg:sr-only"
          :class="TONES[badge(item).tone]"
          :role="item.state === 'reading' ? 'status' : undefined"
          >{{ badge(item).label }}</span
        >
        <AppIcon
          v-if="item.state === 'ready'"
          name="chevron-right"
          class="hidden size-4 shrink-0 text-eb-muted lg:block"
        />
      </button>
      <button
        v-if="item.state === 'failed'"
        type="button"
        class="flex size-11 shrink-0 items-center justify-center rounded-xl text-eb-accent-text hover:bg-eb-surface-2"
        :aria-label="t('slipImport.retry')"
        :title="t('slipImport.retry')"
        data-retry
        @click="emit('retry', item.id)"
      >
        <AppIcon name="swap" class="size-5" />
      </button>
      <button
        v-if="item.state !== 'saved' && item.state !== 'reading'"
        type="button"
        class="flex size-11 shrink-0 items-center justify-center rounded-xl text-eb-muted hover:bg-eb-surface-2"
        :aria-label="t('slipImport.queue.remove')"
        :title="t('slipImport.queue.remove')"
        data-remove
        @click="emit('remove', item.id)"
      >
        <AppIcon name="x" class="size-5" />
      </button>
      <span v-else class="size-11 shrink-0" aria-hidden="true" />
    </li>
  </ul>
</template>

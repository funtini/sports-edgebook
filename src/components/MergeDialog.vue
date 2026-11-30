<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import AppIcon from './AppIcon.vue'
import { useLocale } from '@/composables/useLocale'
import {
  filterEntities,
  looksLikeSame,
  type EntityKind,
  type NamedEntity,
} from '@/domain/duplicates'
import { userMessage } from '@/lib/errors'
import { useDataStore, type MergeResult } from '@/stores/data'

/**
 * "Juntar" (Definições › Dados): joins two teams or two leagues. Opened from a suggested duplicate
 * (both given) or from a row's "Juntar com…" (`second` picked here first). The owner chooses which
 * name stays; nothing is written before "Juntar". A sheet on phone, a modal from 640px.
 */
const props = defineProps<{
  kind: EntityKind
  entities: readonly NamedEntity[]
  first: NamedEntity
  second?: NamedEntity
}>()

const emit = defineEmits<{
  close: []
  merged: [result: MergeResult, source: NamedEntity, target: NamedEntity]
}>()

const store = useDataStore()
const { t, message } = useLocale()

const other = ref<NamedEntity | null>(props.second ?? null)
const query = ref('')
const keepId = ref<string>(props.first.id)
const saving = ref(false)
const error = ref<string | null>(null)

/** Candidates for "Com qual?": look-alikes first, then the rest by name; at most 8. */
const candidates = computed(() => {
  const rest = props.entities.filter((e) => e.id !== props.first.id)
  const found = filterEntities(rest, query.value)
  const alike = found.filter((e) => looksLikeSame(props.kind, props.first, e))
  return [...alike, ...found.filter((e) => !alike.includes(e))].slice(0, 8)
})

const pair = computed(() => (other.value ? [props.first, other.value] : []))
const target = computed(() => pair.value.find((e) => e.id === keepId.value) ?? null)
const source = computed(() => pair.value.find((e) => e.id !== keepId.value) ?? null)

function pick(entity: NamedEntity) {
  other.value = entity
  // The one with more events stays by default.
  keepId.value = entity.events > props.first.events ? entity.id : props.first.id
}

async function merge() {
  if (!source.value || !target.value) return
  error.value = null
  saving.value = true
  try {
    const result = await store.merge(props.kind, source.value.id, target.value.id)
    emit('merged', result, source.value, target.value)
  } catch (e) {
    error.value = userMessage(e, 'data.merge.failed')
  } finally {
    saving.value = false
  }
}

function close() {
  if (!saving.value) emit('close')
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}

const panel = ref<HTMLElement | null>(null)
onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  panel.value?.focus()
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-end bg-black/50 sm:items-center sm:justify-center sm:p-6"
    data-merge-dialog
    @click.self="close"
  >
    <div
      ref="panel"
      class="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-eb-bg outline-none sm:max-h-[min(760px,100%)] sm:max-w-[520px] sm:rounded-2xl sm:border sm:border-eb-border sm:shadow-xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="merge-title"
      tabindex="-1"
    >
      <header
        class="flex items-start justify-between gap-3 border-b border-eb-border bg-eb-surface px-4 py-3"
      >
        <div class="min-w-0">
          <h2 id="merge-title" class="m-0 text-lg font-bold">
            {{ t(`data.merge.title.${kind}`) }}
          </h2>
          <p class="m-0 text-[15px] font-semibold break-words text-eb-muted">{{ first.name }}</p>
        </div>
        <button
          type="button"
          class="flex size-11 shrink-0 items-center justify-center rounded-xl text-eb-muted hover:bg-eb-surface-2"
          :aria-label="t('data.merge.cancel')"
          @click="close"
        >
          <AppIcon name="x" class="size-5" />
        </button>
      </header>

      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <!-- Step 1, from a row: which one to join it with. -->
        <template v-if="!other">
          <label for="merge-search" class="text-[13px] font-semibold text-eb-muted">
            {{ t('data.merge.pickOther') }}
          </label>
          <InputText
            id="merge-search"
            v-model="query"
            :placeholder="t(`data.search.${kind}`)"
            class="min-h-11 w-full"
            autocomplete="off"
          />
          <ul class="m-0 flex list-none flex-col gap-1.5 p-0" data-slot="merge-candidates">
            <li v-for="entity in candidates" :key="entity.id">
              <button
                type="button"
                class="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-eb-border bg-eb-surface px-3.5 py-2 text-left hover:border-eb-accent"
                @click="pick(entity)"
              >
                <span class="min-w-0 font-semibold break-words">{{ entity.name }}</span>
                <span class="shrink-0 text-[13px] text-eb-muted tabular-nums">
                  {{ t('data.events', { n: entity.events }, entity.events) }}
                </span>
              </button>
            </li>
            <li v-if="candidates.length === 0" class="py-2 text-sm text-eb-muted">
              {{ t('data.noMatch') }}
            </li>
          </ul>
        </template>

        <!-- Step 2: which name stays, and what joining does. -->
        <template v-else>
          <p class="m-0 text-[13px] font-semibold text-eb-muted" id="merge-keep">
            {{ t('data.merge.keepQuestion') }}
          </p>
          <div class="flex flex-col gap-2" role="group" aria-labelledby="merge-keep">
            <button
              v-for="entity in pair"
              :key="entity.id"
              type="button"
              :aria-pressed="keepId === entity.id"
              :class="[
                'flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left',
                keepId === entity.id
                  ? 'border-eb-accent bg-eb-accent-soft'
                  : 'border-eb-border bg-eb-surface',
              ]"
              @click="keepId = entity.id"
            >
              <span class="flex min-w-0 flex-col">
                <span class="text-[15px] font-semibold break-words">{{ entity.name }}</span>
                <span class="text-[13px] text-eb-muted tabular-nums">
                  {{ t('data.events', { n: entity.events }, entity.events) }}
                  <template v-if="entity.aliases.length">
                    ·
                    {{
                      t('data.aliasCount', { n: entity.aliases.length }, entity.aliases.length)
                    }}</template
                  >
                </span>
              </span>
              <span
                v-if="keepId === entity.id"
                class="flex shrink-0 items-center gap-1 text-[13px] font-bold text-eb-accent-text"
              >
                <AppIcon name="check" class="size-4" />
                {{ t('data.merge.stays') }}
              </span>
            </button>
          </div>
          <div
            v-if="source && target"
            class="rounded-xl border border-eb-amber bg-eb-amber-soft px-3 py-2.5 text-sm"
            data-slot="merge-consequence"
          >
            <p class="m-0">
              {{
                t(
                  'data.merge.consequence',
                  { source: source.name, target: target.name, n: source.events },
                  source.events,
                )
              }}
            </p>
            <p v-if="kind === 'team'" class="m-0 mt-1">{{ t('data.merge.sameGames') }}</p>
            <p class="m-0 mt-1 font-semibold">{{ t('data.merge.irreversible') }}</p>
          </div>
          <button
            v-if="!second"
            type="button"
            class="min-h-11 self-start rounded-xl px-2 text-sm font-semibold text-eb-accent-text hover:bg-eb-accent-soft"
            @click="other = null"
          >
            {{ t('data.merge.pickAnother') }}
          </button>
        </template>

        <Message v-if="error" severity="error">{{ message(error) }}</Message>
      </div>

      <footer class="flex gap-2 border-t border-eb-border bg-eb-surface px-4 py-3">
        <Button
          type="button"
          :label="t('data.merge.cancel')"
          severity="secondary"
          outlined
          class="min-h-12 flex-1"
          :disabled="saving"
          @click="close"
        />
        <Button
          type="button"
          :label="t('data.merge.confirm')"
          class="min-h-12 flex-[2] !font-bold"
          :loading="saving"
          :disabled="!source || !target"
          data-action="merge"
          @click="merge"
        />
      </footer>
    </div>
  </div>
</template>

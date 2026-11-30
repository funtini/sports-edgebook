<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import { useToast } from 'primevue/usetoast'
import AppIcon from '@/components/AppIcon.vue'
import MergeDialog from '@/components/MergeDialog.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import { useLocale } from '@/composables/useLocale'
import {
  filterEntities,
  findDuplicates,
  type DuplicatePair,
  type EntityKind,
  type NamedEntity,
} from '@/domain/duplicates'
import { userMessage } from '@/lib/errors'
import { DISMISSED_DUPLICATES_KEY, readStored, writeStored } from '@/lib/preferences'
import { useDataStore, type DataTeam, type MergeResult } from '@/stores/data'

/**
 * Equipas e ligas (Definições › Dados, docs/specs/ui.md#equipas-e-ligas): every team and league,
 * suggested duplicates with "Juntar", and each one's alternative names.
 */
const store = useDataStore()
const toast = useToast()
const { t, message } = useLocale()

const kind = ref<EntityKind>('team')
const query = ref('')
const loading = ref(true)
const error = ref<string | null>(null)
/** The row open for its aliases. */
const openId = ref<string | null>(null)
const newAlias = ref('')
const aliasError = ref<string | null>(null)
const aliasBusy = ref(false)
/** "Juntar" in progress: from a suggestion (both) or a row (first only). */
const merging = ref<{ first: NamedEntity; second?: NamedEntity } | null>(null)

/** Suggestions the owner said are not the same ("Não são a mesma"), per device. */
const dismissed = ref<Set<string>>(readDismissed())
function readDismissed(): Set<string> {
  try {
    const stored: unknown = JSON.parse(readStored(DISMISSED_DUPLICATES_KEY) ?? '[]')
    return new Set(Array.isArray(stored) ? stored.filter((k) => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

const kindOptions = computed(() =>
  (['team', 'league'] as const).map((value) => ({
    value,
    label: `${t(`data.tab.${value}`)} · ${(value === 'team' ? store.teams : store.leagues).length}`,
  })),
)

const entities = computed<NamedEntity[]>(() =>
  kind.value === 'team' ? store.teams : store.leagues,
)
const shown = computed(() => filterEntities(entities.value, query.value))
const duplicates = computed(() => findDuplicates(kind.value, entities.value, dismissed.value))
/** The one kept in each suggestion, chosen by tapping a name; starts as the suggested one. */
const keepChoice = ref<Record<string, string>>({})

function keptOf(pair: DuplicatePair): NamedEntity {
  return keepChoice.value[pair.key] === pair.other.id ? pair.other : pair.keep
}

function meta(entity: NamedEntity): string {
  const parts = [t('data.events', { n: entity.events }, entity.events)]
  const league = (entity as DataTeam).league
  if (kind.value === 'team' && league) parts.unshift(league)
  if (entity.aliases.length) {
    parts.push(t('data.aliasCount', { n: entity.aliases.length }, entity.aliases.length))
  }
  return parts.join(' · ')
}

function switchKind(value: EntityKind) {
  kind.value = value
  openId.value = null
  query.value = ''
}

function toggle(entity: NamedEntity) {
  openId.value = openId.value === entity.id ? null : entity.id
  newAlias.value = ''
  aliasError.value = null
}

function dismiss(pair: DuplicatePair) {
  dismissed.value = new Set([...dismissed.value, pair.key])
  writeStored(DISMISSED_DUPLICATES_KEY, JSON.stringify([...dismissed.value]))
}

function mergeSuggestion(pair: DuplicatePair) {
  const kept = keptOf(pair)
  merging.value = { first: kept, second: kept === pair.keep ? pair.other : pair.keep }
}

function onMerged(result: MergeResult, source: NamedEntity, target: NamedEntity) {
  merging.value = null
  openId.value = target.id
  const detail = [t('data.merge.moved', { n: result.events }, result.events)]
  if (result.joined) detail.push(t('data.merge.joined', { n: result.joined }, result.joined))
  toast.add({
    severity: 'success',
    summary: t('data.merge.done', { source: source.name, target: target.name }),
    detail: detail.join(' · '),
    life: 4000,
  })
}

async function addAlias(entity: NamedEntity) {
  aliasError.value = null
  aliasBusy.value = true
  try {
    await store.addAlias(kind.value, entity.id, newAlias.value)
    newAlias.value = ''
  } catch (e) {
    aliasError.value = userMessage(e, 'data.alias.saveFailed')
  } finally {
    aliasBusy.value = false
  }
}

async function removeAlias(entity: NamedEntity, aliasId: string) {
  aliasError.value = null
  try {
    await store.removeAlias(kind.value, entity.id, aliasId)
  } catch (e) {
    aliasError.value = userMessage(e, 'data.alias.removeFailed')
  }
}

onMounted(async () => {
  try {
    await store.load()
  } catch (e) {
    error.value = userMessage(e, 'data.loadFailed')
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="mx-auto flex max-w-2xl flex-col gap-4 lg:max-w-[1100px]">
    <RouterLink
      :to="{ name: 'settings' }"
      class="-mt-2 -mb-2 flex min-h-11 items-center gap-1 self-start text-[15px] font-semibold text-eb-accent-text"
    >
      <AppIcon name="chevron-left" class="size-[18px]" />
      {{ t('app.nav.settings') }}
    </RouterLink>
    <div>
      <h1 class="m-0 text-[22px] font-bold tracking-tight">{{ t('data.title') }}</h1>
      <p class="m-0 mt-1 text-sm text-eb-muted">{{ t('data.intro') }}</p>
    </div>

    <SegmentedControl
      :model-value="kind"
      :options="kindOptions"
      :label="t('data.tabs')"
      class="lg:max-w-[420px]"
      @update:model-value="switchKind"
    />

    <p v-if="loading" class="text-center text-eb-muted">{{ t('common.loading') }}</p>
    <Message v-else-if="error" severity="error">{{ message(error) }}</Message>

    <!-- Phone: duplicates, then the list. Desktop: the list on the left, duplicates on the right. -->
    <div
      v-else
      class="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start lg:gap-6"
    >
      <section
        class="flex flex-col gap-3 rounded-2xl border p-4 sm:p-5 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1"
        :class="
          duplicates.length ? 'border-eb-amber bg-eb-amber-soft' : 'border-eb-border bg-eb-surface'
        "
        data-slot="duplicates"
      >
        <div>
          <h2 class="m-0 text-[17px] font-bold">
            {{ t('data.duplicates.title') }}
            <span v-if="duplicates.length" class="tabular-nums">· {{ duplicates.length }}</span>
          </h2>
          <p class="m-0 mt-1 text-sm text-eb-muted">
            {{ duplicates.length ? t('data.duplicates.help') : t(`data.duplicates.none.${kind}`) }}
          </p>
        </div>
        <article
          v-for="pair in duplicates"
          :key="pair.key"
          class="flex flex-col gap-2 rounded-xl border border-eb-border bg-eb-surface p-3"
          data-slot="duplicate"
        >
          <p class="m-0 text-[13px] font-semibold text-eb-muted">
            {{ t('data.duplicates.pick') }}
          </p>
          <button
            v-for="entity in [pair.keep, pair.other]"
            :key="entity.id"
            type="button"
            :aria-pressed="keptOf(pair).id === entity.id"
            :class="[
              'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3 py-1.5 text-left',
              keptOf(pair).id === entity.id
                ? 'border-eb-accent bg-eb-accent-soft'
                : 'border-eb-border bg-eb-surface',
            ]"
            @click="keepChoice = { ...keepChoice, [pair.key]: entity.id }"
          >
            <span class="flex min-w-0 flex-col">
              <span class="font-semibold break-words">{{ entity.name }}</span>
              <span class="text-[13px] text-eb-muted tabular-nums">{{ meta(entity) }}</span>
            </span>
            <span
              v-if="keptOf(pair).id === entity.id"
              class="flex shrink-0 items-center gap-1 text-[13px] font-bold text-eb-accent-text"
            >
              <AppIcon name="check" class="size-4" />
              {{ t('data.merge.stays') }}
            </span>
          </button>
          <div class="flex gap-2">
            <Button
              type="button"
              :label="t('data.duplicates.notSame')"
              severity="secondary"
              text
              class="min-h-11 flex-1 !px-2 !text-sm whitespace-nowrap"
              @click="dismiss(pair)"
            />
            <Button
              type="button"
              :label="t('data.duplicates.merge')"
              class="min-h-11 flex-1 !font-bold"
              data-action="merge-suggestion"
              @click="mergeSuggestion(pair)"
            />
          </div>
        </article>
      </section>

      <section
        class="flex flex-col gap-3 rounded-2xl border border-eb-border bg-eb-surface p-4 sm:p-5 lg:col-start-1 lg:row-start-1"
      >
        <label for="data-search" class="sr-only">{{ t(`data.search.${kind}`) }}</label>
        <span class="relative">
          <AppIcon
            name="search"
            class="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-eb-muted"
          />
          <InputText
            id="data-search"
            v-model="query"
            :placeholder="t(`data.search.${kind}`)"
            class="min-h-11 w-full !pl-10"
            autocomplete="off"
          />
        </span>
        <p v-if="entities.length === 0" class="m-0 py-2 text-sm text-eb-muted">
          {{ t(`data.empty.${kind}`) }}
        </p>
        <p v-else-if="shown.length === 0" class="m-0 py-2 text-sm text-eb-muted">
          {{ t('data.noMatch') }}
        </p>
        <ul class="m-0 flex list-none flex-col p-0" data-slot="entities">
          <li
            v-for="entity in shown"
            :key="entity.id"
            class="border-b border-eb-border last:border-0"
            data-slot="entity"
          >
            <button
              type="button"
              class="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left"
              :aria-expanded="openId === entity.id"
              @click="toggle(entity)"
            >
              <span class="flex min-w-0 flex-col">
                <span class="text-[15px] font-semibold break-words">{{ entity.name }}</span>
                <span class="text-[13px] text-eb-muted tabular-nums">{{ meta(entity) }}</span>
              </span>
              <AppIcon
                name="chevron-down"
                class="size-[18px] shrink-0 text-eb-muted transition-transform"
                :class="openId === entity.id && 'rotate-180'"
              />
            </button>

            <div
              v-if="openId === entity.id"
              class="mb-3 flex flex-col gap-3 rounded-xl bg-eb-surface-2 p-3"
              data-slot="entity-panel"
            >
              <div>
                <h3 class="m-0 text-[13px] font-semibold text-eb-muted">
                  {{ t('data.alias.title') }}
                </h3>
                <p class="m-0 mt-0.5 text-[13px] text-eb-muted">
                  {{ t('data.alias.help', { name: entity.name }) }}
                </p>
              </div>
              <ul v-if="entity.aliases.length" class="m-0 flex list-none flex-wrap gap-2 p-0">
                <li
                  v-for="alias in entity.aliases"
                  :key="alias.id"
                  class="flex items-center rounded-full border border-eb-border bg-eb-surface pl-3 text-sm font-semibold"
                  data-slot="alias"
                >
                  {{ alias.alias }}
                  <button
                    type="button"
                    class="flex size-11 items-center justify-center rounded-full text-eb-muted hover:text-eb-neg"
                    :aria-label="t('data.alias.remove', { alias: alias.alias })"
                    @click="removeAlias(entity, alias.id)"
                  >
                    <AppIcon name="x" class="size-4" />
                  </button>
                </li>
              </ul>
              <p v-else class="m-0 text-sm text-eb-muted">{{ t('data.alias.none') }}</p>
              <form class="flex gap-2" @submit.prevent="addAlias(entity)">
                <label :for="`alias-${entity.id}`" class="sr-only">{{
                  t('data.alias.label')
                }}</label>
                <InputText
                  :id="`alias-${entity.id}`"
                  v-model="newAlias"
                  :placeholder="t(`data.alias.placeholder.${kind}`)"
                  class="min-h-11 min-w-0 flex-1"
                  autocomplete="off"
                />
                <Button
                  type="submit"
                  :label="t('data.alias.add')"
                  severity="secondary"
                  outlined
                  class="min-h-11"
                  :loading="aliasBusy"
                  :disabled="!newAlias.trim()"
                />
              </form>
              <Message v-if="aliasError" severity="error">{{ message(aliasError) }}</Message>
              <Button
                type="button"
                :label="t('data.merge.open')"
                severity="secondary"
                outlined
                class="min-h-11 self-start"
                data-action="merge-with"
                @click="merging = { first: entity }"
              />
            </div>
          </li>
        </ul>
      </section>
    </div>

    <MergeDialog
      v-if="merging"
      :kind="kind"
      :entities="entities"
      :first="merging.first"
      :second="merging.second"
      @close="merging = null"
      @merged="onMerged"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import ProgressBar from 'primevue/progressbar'
import { useToast } from 'primevue/usetoast'
import AppIcon from '@/components/AppIcon.vue'
import SlipConfirm, { type SlipContext } from '@/components/SlipConfirm.vue'
import SlipQueueList from '@/components/SlipQueueList.vue'
import SlipQuickSave, { type QuickSaveEntry } from '@/components/SlipQuickSave.vue'
import { isClean, MAX_QUEUE, PARALLEL_READS, type QueueItem } from '@/components/slipQueue'
import { useLocale } from '@/composables/useLocale'
import { quickSavePlan, slipWarnings } from '@/domain/slipQueue'
import type { SlipRead } from '@/domain/slipRead'
import { UserError, userMessage } from '@/lib/errors'
import { prepareSlipImage, SLIP_IMAGE_TYPES, type PreparedSlipImage } from '@/lib/slipImage'
import { usePredictionsStore } from '@/stores/predictions'
import { useSettingsStore } from '@/stores/settings'
import { useSlipImportStore, type ImportSaved } from '@/stores/slipImport'

/**
 * Importar aposta (docs/specs/slip-import.md, ui.md#importar): Enviar, A ler, then the
 * confirmation window. Several images at once go through a queue (#several-images). The images
 * only live in this screen, for the length of the import.
 */
const props = withDefaults(
  defineProps<{
    /** Where the import was opened from, and goes back to. */
    from?: 'predictions' | 'multiples'
  }>(),
  { from: 'predictions' },
)

const store = useSlipImportStore()
const predictions = usePredictionsStore()
const settings = useSettingsStore()
const router = useRouter()
const toast = useToast()
const { t, message } = useLocale()

type Stage = 'pick' | 'reading' | 'failed' | 'confirm' | 'queue'
const stage = ref<Stage>('pick')
const image = shallowRef<PreparedSlipImage | null>(null)
const read = shallowRef<SlipRead | null>(null)
const context = shallowRef<SlipContext | null>(null)
const bookmakers = ref<string[]>([])
const error = ref<string | null>(null)
const dragging = ref(false)

const galleryInput = ref<HTMLInputElement | null>(null)
const ACCEPT = SLIP_IMAGE_TYPES.join(',')

function dropImage() {
  if (image.value) URL.revokeObjectURL(image.value.url)
  image.value = null
}
onBeforeUnmount(() => {
  dropImage()
  for (const item of queue.value) if (item.image) URL.revokeObjectURL(item.image.url)
})

function reset() {
  dropImage()
  read.value = null
  context.value = null
  error.value = null
  stage.value = 'pick'
}

function chooseAnother() {
  reset()
  galleryInput.value?.click()
}

async function start(file: File | undefined) {
  if (!file) return
  reset()
  stage.value = 'pick'
  if (!(SLIP_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    error.value = 'slipImport.wrongType'
    return
  }
  stage.value = 'reading'
  try {
    image.value = await prepareSlipImage(file)
  } catch (e) {
    console.error(e)
    error.value = 'slipImport.imageFailed'
    stage.value = 'failed'
    return
  }
  await readSlip()
}

async function readSlip() {
  if (!image.value) return
  stage.value = 'reading'
  error.value = null
  try {
    const slip = await store.read(image.value.base64)
    const [loaded, used] = await Promise.all([
      store.loadContext(slip).catch((e: unknown) => {
        throw new UserError(userMessage(e, 'slipImport.loadFailed'))
      }),
      predictions.listBookmakers().catch((e: unknown) => {
        console.error(e)
        return [] as string[]
      }),
      settings.ensureLoaded(),
    ])
    read.value = slip
    context.value = loaded as SlipContext
    bookmakers.value = used
    stage.value = 'confirm'
  } catch (e) {
    error.value = userMessage(e, 'slipImport.errors.unavailable')
    stage.value = 'failed'
  }
}

/** One image goes straight to its window; several, or any added to a queue, go to the queue. */
function startFiles(files: File[]) {
  if (files.length === 0) return
  if (files.length === 1 && stage.value !== 'queue') {
    void start(files[0])
    return
  }
  enqueue(files)
}

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  startFiles(files)
}

function onDrop(event: DragEvent) {
  dragging.value = false
  startFiles([...(event.dataTransfer?.files ?? [])])
}

function summaryOf(result: ImportSaved, kind: SlipRead['kind'] | undefined): string {
  const n = result.predictions
  return result.multiple
    ? t('slipImport.saved.multiple', { n })
    : result.upgraded
      ? t('slipImport.saved.upgrade')
      : kind === 'multiple'
        ? t('slipImport.saved.predictions', { n }, n)
        : t('slipImport.saved.single')
}

/** Back where the import was opened from; to Guardadas when a multiple was saved from Múltiplas. */
function leave(savedMultiple: boolean) {
  if (props.from === 'multiples') {
    void router.push({ name: 'multiples', query: savedMultiple ? { vista: 'guardadas' } : {} })
  } else {
    void router.push({ name: 'today' })
  }
}

// ---------------------------------------------------------------------------------------------
// Several images: the queue (docs/specs/slip-import.md#several-images)

const queue = shallowRef<QueueItem[]>([])
let nextId = 1
/** Slips saved from this queue: a context loaded before the last save is reloaded before use. */
const savedCount = ref(0)
const savedMultiple = ref(false)
const reviewing = ref<number | null>(null)
const quickOpen = ref(false)
const quickSaving = ref(false)
const quickError = ref<string | null>(null)
const opening = ref(false)

const itemOf = (id: number) => queue.value.find((item) => item.id === id)
function patch(id: number, changes: Partial<QueueItem>) {
  queue.value = queue.value.map((item) => (item.id === id ? { ...item, ...changes } : item))
}

const counts = computed(() => {
  const items = queue.value
  return {
    reading: items.filter((i) => i.state === 'waiting' || i.state === 'reading').length,
    clean: items.filter(isClean).length,
    warnings: items.filter((i) => i.state === 'ready' && i.warnings.length > 0).length,
    failed: items.filter((i) => i.state === 'failed').length,
    saved: items.filter((i) => i.state === 'saved').length,
  }
})
const countLine = computed(() =>
  (['reading', 'clean', 'warnings', 'failed', 'saved'] as const)
    .filter((key) => counts.value[key] > 0)
    .map((key) => t(`slipImport.queue.count.${key}`, { n: counts.value[key] }, counts.value[key]))
    .join(' · '),
)
const cleanItems = computed(() => queue.value.filter(isClean))
const reviewItem = computed(() => (reviewing.value != null ? itemOf(reviewing.value) : undefined))
const ready = computed(() => queue.value.filter((item) => item.state === 'ready'))

function enqueue(files: File[]) {
  const room = MAX_QUEUE - queue.value.filter((item) => item.state !== 'saved').length
  error.value = files.length > room ? 'slipImport.queue.tooMany' : null
  const added: QueueItem[] = files.slice(0, Math.max(room, 0)).map((file) => ({
    id: nextId++,
    file,
    image: null,
    state: 'waiting',
    read: null,
    context: null,
    contextAt: 0,
    warnings: [],
    error: null,
  }))
  if (stage.value !== 'queue') {
    reset()
    stage.value = 'queue'
  }
  queue.value = [...queue.value, ...added]
  pump()
}

/** Starts waiting reads until `PARALLEL_READS` are running. */
function pump() {
  let running = queue.value.filter((item) => item.state === 'reading').length
  for (const item of queue.value) {
    if (running >= PARALLEL_READS) return
    if (item.state !== 'waiting') continue
    running++
    void readItem(item.id)
  }
}

async function loadItemContext(slip: SlipRead): Promise<SlipContext> {
  return (await store.loadContext(slip).catch((e: unknown) => {
    throw new UserError(userMessage(e, 'slipImport.loadFailed'))
  })) as SlipContext
}

async function readItem(id: number) {
  patch(id, { state: 'reading', error: null })
  try {
    let item = itemOf(id)
    if (!item) return
    if (!(SLIP_IMAGE_TYPES as readonly string[]).includes(item.file.type)) {
      throw new UserError('slipImport.wrongType')
    }
    if (!item.image) {
      try {
        patch(id, { image: await prepareSlipImage(item.file) })
      } catch (e) {
        console.error(e)
        throw new UserError('slipImport.imageFailed')
      }
    }
    item = itemOf(id)
    if (!item?.image) return
    const slip = await store.read(item.image.base64)
    await settings.ensureLoaded()
    const at = savedCount.value
    const context = await loadItemContext(slip)
    if (!itemOf(id)) return
    patch(id, {
      state: 'ready',
      read: slip,
      context,
      contextAt: at,
      warnings: slipWarnings(slip, context, settings.unitValue),
    })
  } catch (e) {
    if (itemOf(id)) {
      patch(id, { state: 'failed', error: userMessage(e, 'slipImport.errors.unavailable') })
    }
  } finally {
    pump()
  }
}

function retryItem(id: number) {
  patch(id, { state: 'waiting', error: null })
  pump()
}

function removeItem(id: number) {
  const item = itemOf(id)
  if (!item) return
  if (item.image) URL.revokeObjectURL(item.image.url)
  queue.value = queue.value.filter((other) => other.id !== id)
  afterChange()
}

/** Reloads a ready slip's context when a slip was saved since, and checks it again. */
async function refresh(id: number): Promise<QueueItem | undefined> {
  const item = itemOf(id)
  if (!item?.read || item.state !== 'ready') return item
  if (item.context && item.contextAt === savedCount.value) return item
  const at = savedCount.value
  const context = await loadItemContext(item.read)
  patch(id, {
    context,
    contextAt: at,
    warnings: slipWarnings(item.read, context, settings.unitValue),
  })
  return itemOf(id)
}

async function openReview(id: number) {
  if (opening.value) return
  opening.value = true
  error.value = null
  try {
    if (bookmakers.value.length === 0) {
      bookmakers.value = await predictions.listBookmakers().catch((e: unknown) => {
        console.error(e)
        return [] as string[]
      })
    }
    const item = await refresh(id)
    if (item?.state === 'ready') reviewing.value = id
  } catch (e) {
    error.value = userMessage(e, 'slipImport.loadFailed')
  } finally {
    opening.value = false
  }
}

/** The next ready slip after `id`, going round; undefined when none is left. */
function nextReady(id: number): QueueItem | undefined {
  const items = queue.value
  const at = items.findIndex((item) => item.id === id)
  const order = [...items.slice(at + 1), ...items.slice(0, Math.max(at, 0))]
  return order.find((item) => item.state === 'ready' && item.id !== id)
}

const reviewPosition = computed(() => {
  const id = reviewing.value
  const open = queue.value.filter((item) => item.state !== 'saved')
  const n = open.findIndex((item) => item.id === id)
  return n < 0 ? undefined : { n: n + 1, total: open.length }
})

function reviewSaved(result: ImportSaved) {
  const id = reviewing.value
  if (id == null) return
  const item = itemOf(id)
  toast.add({ severity: 'success', summary: summaryOf(result, item?.read?.kind), life: 2500 })
  if (result.multiple) savedMultiple.value = true
  savedCount.value++
  const next = nextReady(id)
  patch(id, { state: 'saved' })
  reviewing.value = null
  if (afterChange()) return
  if (next) void openReview(next.id)
}

function closeReview() {
  reviewing.value = null
}

async function quickSave(entries: QuickSaveEntry[]) {
  quickSaving.value = true
  quickError.value = null
  let saved = 0
  let skipped = 0
  try {
    for (const entry of entries) {
      const item = await refresh(entry.id)
      if (!item?.read || !item.context || item.state !== 'ready') continue
      // A slip saved just before may have made this one ask something: it stays for review.
      if (item.warnings.length > 0) {
        skipped++
        continue
      }
      const plan = quickSavePlan(
        item.read,
        item.context,
        settings.unitValue,
        entry.confidences,
        entry.saveAs,
      )
      if (!plan.canSave) {
        skipped++
        continue
      }
      const result = await store.save(plan.rows)
      if (result.multiple) savedMultiple.value = true
      savedCount.value++
      saved++
      patch(entry.id, { state: 'saved' })
    }
  } catch (e) {
    quickError.value = userMessage(e, 'slipImport.queue.quick.failed')
    return
  } finally {
    quickSaving.value = false
  }
  quickOpen.value = false
  if (saved > 0) {
    toast.add({
      severity: 'success',
      summary: t('slipImport.queue.done', { n: saved }, saved),
      detail: skipped > 0 ? t('slipImport.queue.skipped', { n: skipped }, skipped) : undefined,
      life: 3000,
    })
  }
  afterChange()
}

function openQuick() {
  quickError.value = null
  quickOpen.value = true
}

/**
 * After a save or a removal: when every slip left is saved, the import ends and goes back; when
 * nothing is left, back to Enviar. True when the queue ended.
 */
function afterChange(): boolean {
  const items = queue.value
  const saved = items.filter((item) => item.state === 'saved').length
  if (items.length > 0 && saved === items.length) {
    toast.add({
      severity: 'success',
      summary: t('slipImport.queue.done', { n: saved }, saved),
      life: 3000,
    })
    leave(savedMultiple.value)
    return true
  }
  if (items.length === 0) {
    stage.value = 'pick'
    return true
  }
  return false
}

function cancel() {
  reset()
}

function saved(result: ImportSaved) {
  toast.add({ severity: 'success', summary: summaryOf(result, read.value?.kind), life: 3000 })
  reset()
  leave(result.multiple)
}
</script>

<template>
  <div class="mx-auto flex max-w-xl flex-col gap-4 lg:max-w-[760px]">
    <RouterLink
      :to="{ name: from }"
      class="inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-eb-accent-text no-underline"
    >
      <AppIcon name="chevron-left" class="size-4" />
      {{ t(from === 'multiples' ? 'slipImport.backMultiples' : 'slipImport.back') }}
    </RouterLink>
    <h1 class="m-0 text-[22px] font-bold tracking-tight lg:text-[26px]">
      {{ t('slipImport.title') }}
    </h1>

    <input
      ref="galleryInput"
      type="file"
      :accept="ACCEPT"
      multiple
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      data-gallery-input
      @change="onFile"
    />

    <!-- Enviar -->
    <template v-if="stage === 'pick'">
      <div
        class="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-10 text-center transition-colors"
        :class="dragging ? 'border-eb-accent bg-eb-accent-soft' : 'border-eb-border bg-eb-surface'"
        data-drop-zone
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <AppIcon name="image" class="size-9 text-eb-muted" />
        <p class="m-0 text-base font-semibold">{{ t('slipImport.dropZone') }}</p>
        <p class="m-0 text-[13px] text-eb-muted">{{ t('slipImport.dropZoneTypes') }}</p>
        <!-- One button: on a phone the system picker already offers the camera and the gallery. -->
        <Button
          type="button"
          class="mt-1 min-h-12 w-full max-w-sm lg:w-auto"
          data-choose-image
          @click="galleryInput?.click()"
        >
          <AppIcon name="image" class="size-4" />
          {{ t('slipImport.chooseImage') }}
        </Button>
      </div>
      <Message v-if="error" severity="error">{{ message(error) }}</Message>
      <p class="m-0 text-center text-[13px] text-eb-muted">{{ t('slipImport.notStored') }}</p>
    </template>

    <!-- A ler, and a failed read -->
    <section
      v-else-if="stage === 'reading' || stage === 'failed'"
      class="flex flex-col gap-3 rounded-2xl border border-eb-border bg-eb-surface p-4"
      :data-stage="stage"
    >
      <img
        v-if="image"
        :src="image.url"
        :alt="t('slipImport.slipImage')"
        class="max-h-72 self-center rounded-xl border border-eb-border object-contain"
      />
      <template v-if="stage === 'reading'">
        <p class="m-0 text-sm font-semibold" role="status">{{ t('slipImport.reading') }}</p>
        <ProgressBar mode="indeterminate" class="!h-1.5" />
      </template>
      <template v-else>
        <Message severity="error">{{ message(error ?? 'slipImport.errors.unavailable') }}</Message>
        <div class="flex flex-col gap-2 lg:flex-row">
          <Button
            v-if="image"
            type="button"
            :label="t('slipImport.retry')"
            class="min-h-12"
            data-retry
            @click="readSlip"
          />
          <Button
            type="button"
            :label="t('slipImport.otherImage')"
            severity="secondary"
            outlined
            class="min-h-12"
            data-other-image
            @click="chooseAnother"
          />
        </div>
      </template>
    </section>

    <!-- Several images: the queue -->
    <template v-else-if="stage === 'queue'">
      <section
        class="flex flex-col gap-3 rounded-2xl border border-eb-border bg-eb-surface p-4"
        data-queue-summary
        @dragover.prevent
        @drop.prevent="onDrop"
      >
        <div class="flex flex-col gap-0.5">
          <h2 class="m-0 text-base font-bold">
            {{ t('slipImport.queue.summary', { n: queue.length }, queue.length) }}
          </h2>
          <p class="m-0 text-[13px] text-eb-muted" role="status" data-count-line>
            {{ countLine }}
          </p>
        </div>
        <div class="flex flex-col gap-2 lg:flex-row">
          <Button
            v-if="cleanItems.length > 0"
            type="button"
            class="min-h-12 !font-bold"
            :label="t('slipImport.queue.saveClean', { n: cleanItems.length })"
            :disabled="opening"
            data-save-clean
            @click="openQuick"
          />
          <Button
            v-if="ready.length > 0"
            type="button"
            class="min-h-12"
            :label="t('slipImport.queue.reviewOne')"
            :severity="cleanItems.length > 0 ? 'secondary' : undefined"
            :outlined="cleanItems.length > 0"
            :loading="opening"
            data-review-one
            @click="openReview(ready[0]!.id)"
          />
        </div>
      </section>
      <Message v-if="error" severity="error">{{ message(error) }}</Message>

      <SlipQueueList :items="queue" @review="openReview" @retry="retryItem" @remove="removeItem" />

      <button
        type="button"
        class="flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-eb-border bg-transparent text-sm font-semibold text-eb-accent-text hover:bg-eb-surface"
        data-add-images
        @click="galleryInput?.click()"
      >
        <AppIcon name="plus" class="size-4" />
        {{ t('slipImport.queue.addImages') }}
      </button>
      <p class="m-0 text-center text-[13px] text-eb-muted">{{ t('slipImport.notStored') }}</p>

      <SlipConfirm
        v-if="reviewItem?.read && reviewItem.context && reviewItem.image"
        :key="reviewItem.id"
        :read="reviewItem.read"
        :context="reviewItem.context"
        :image-url="reviewItem.image.url"
        :bookmakers="bookmakers"
        :unit-value="settings.unitValue"
        :position="reviewPosition"
        :has-next="nextReady(reviewItem.id) != null"
        @cancel="closeReview"
        @saved="reviewSaved"
      />
      <SlipQuickSave
        v-if="quickOpen"
        :items="cleanItems"
        :saving="quickSaving"
        :error="quickError"
        @cancel="quickOpen = false"
        @save="quickSave"
      />
    </template>

    <SlipConfirm
      v-if="stage === 'confirm' && read && context && image"
      :read="read"
      :context="context"
      :image-url="image.url"
      :bookmakers="bookmakers"
      :unit-value="settings.unitValue"
      @cancel="cancel"
      @saved="saved"
    />
  </div>
</template>

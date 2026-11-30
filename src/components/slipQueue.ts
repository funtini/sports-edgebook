import type { SlipContext } from './SlipConfirm.vue'
import type { SlipWarning } from '@/domain/slipQueue'
import type { SlipRead } from '@/domain/slipRead'
import type { PreparedSlipImage } from '@/lib/slipImage'

/** At most this many images go in one queue, so a batch stays within the daily read limit. */
export const MAX_QUEUE = 20
/** Reads running at the same time. */
export const PARALLEL_READS = 3

/** One image in the import queue (docs/specs/slip-import.md#several-images). */
export interface QueueItem {
  id: number
  file: File
  /** The shrunk image, once prepared; its URL is the thumbnail. */
  image: PreparedSlipImage | null
  state: 'waiting' | 'reading' | 'failed' | 'ready' | 'saved'
  read: SlipRead | null
  context: SlipContext | null
  /** How many slips had been saved when `context` was loaded: older contexts are reloaded. */
  contextAt: number
  /** Empty on a ready slip "sem avisos". */
  warnings: SlipWarning[]
  /** Translation key of a failed read. */
  error: string | null
}

/** A ready slip with no warnings: it can be saved from "Registar sem avisos". */
export const isClean = (item: QueueItem) => item.state === 'ready' && item.warnings.length === 0

/** "Benfica – Porto" for a single, the first legs' games for a multiple. */
export function slipGames(read: SlipRead): string {
  return read.legs
    .map((leg) => [leg.homeTeam, leg.awayTeam].filter(Boolean).join(' – ') || leg.rawText)
    .join(' · ')
}

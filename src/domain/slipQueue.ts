import type { ConfidenceLevel } from './confidence'
import {
  buildImportPlan,
  slipChoiceFromRead,
  type ImportContext,
  type ImportPlan,
  type LegChoice,
  type SaveAs,
} from './slipImport'
import type { SlipRead } from './slipRead'

/**
 * Importing several slips at once (docs/specs/slip-import.md#several-images): what the queue shows
 * for each read slip, and the plan of a slip saved from "Registar sem avisos".
 */

/** Why a slip needs the confirmation window before it can be saved. */
export type SlipWarning =
  /** A leg's event needs an answer ("É o mesmo jogo?"). */
  | 'question'
  /** A required field could not be read. */
  | 'field'
  /** The reading was unsure about a field ("Campos a confirmar"). */
  | 'unsure'
  /** No stake was read. */
  | 'stake'
  /** A leg is already one of the owner's predictions (reused, made the real bet, or logged). */
  | 'duplicate'
  /** A multiple with fewer legs than a multiple takes. */
  | 'legs'

/** The order warnings are listed in. */
export const SLIP_WARNINGS: readonly SlipWarning[] = [
  'question',
  'field',
  'unsure',
  'stake',
  'duplicate',
  'legs',
]

/** Any confidence: warnings do not depend on it, it only fills the plan. */
const SOME_CONFIDENCE: ConfidenceLevel = 3

/**
 * What stops a read slip from being saved straight from the queue. An empty list means the slip is
 * "sem avisos": only the confidences are missing, which the owner always chooses.
 */
export function slipWarnings(
  read: SlipRead,
  context: ImportContext,
  unitValue: number,
): SlipWarning[] {
  const slip = slipChoiceFromRead(read, unitValue)
  const choices: LegChoice[] = read.legs.map(() => ({ confidence: SOME_CONFIDENCE }))
  const plan = buildImportPlan(read, slip, choices, context)
  const warnings = new Set<SlipWarning>()
  for (const leg of plan.legs) {
    for (const missing of leg.missing) {
      if (missing.kind === 'question') warnings.add('question')
      else if (missing.kind === 'field') warnings.add('field')
      else if (missing.kind === 'already_logged') warnings.add('duplicate')
    }
    if (leg.unsure.length > 0) warnings.add('unsure')
    if (leg.duplicate.kind !== 'none') warnings.add('duplicate')
  }
  if (slip.stakeUnits == null || !(slip.stakeUnits > 0)) warnings.add('stake')
  if (plan.tooFewLegs || plan.legs.length === 0) warnings.add('legs')
  if (plan.nothingToSave) warnings.add('duplicate')
  return SLIP_WARNINGS.filter((warning) => warnings.has(warning))
}

/**
 * The plan of a slip "sem avisos" saved from the queue: the slip as read, with the confidence the
 * owner chose for each leg (by position) and, for a multiple, how to save it.
 */
export function quickSavePlan(
  read: SlipRead,
  context: ImportContext,
  unitValue: number,
  confidences: readonly (ConfidenceLevel | null)[],
  saveAs: SaveAs = 'multiple',
): ImportPlan {
  const slip = { ...slipChoiceFromRead(read, unitValue), saveAs }
  const choices: LegChoice[] = read.legs.map((_, i) => ({ confidence: confidences[i] ?? null }))
  return buildImportPlan(read, slip, choices, context)
}

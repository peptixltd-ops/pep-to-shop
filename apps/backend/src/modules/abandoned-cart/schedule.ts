import { STEP_DELAY_MS, type ReminderStep } from "./money"
import { canSendReminder } from "./capture"

export type SchedulableCart = {
  opted_in_at?: Date | string | null
  unsubscribed_at?: Date | string | null
  recovered_at?: Date | string | null
  updated_at?: Date | string | null
  created_at?: Date | string | null
  step1_sent_at?: Date | string | null
  step2_sent_at?: Date | string | null
  step3_sent_at?: Date | string | null
}

function asTime(value: Date | string | null | undefined): number | null {
  if (!value) return null
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : null
}

export function abandonmentStartedAt(cart: SchedulableCart): number | null {
  return asTime(cart.updated_at) ?? asTime(cart.opted_in_at) ?? asTime(cart.created_at)
}

export function nextDueStep(cart: SchedulableCart, now = new Date()): ReminderStep | null {
  if (!canSendReminder(cart)) return null
  const started = abandonmentStartedAt(cart)
  if (started == null) return null
  const elapsed = now.getTime() - started
  if (!cart.step1_sent_at && elapsed >= STEP_DELAY_MS[1]) return 1
  if (cart.step1_sent_at && !cart.step2_sent_at && elapsed >= STEP_DELAY_MS[2]) return 2
  if (cart.step2_sent_at && !cart.step3_sent_at && elapsed >= STEP_DELAY_MS[3]) return 3
  return null
}

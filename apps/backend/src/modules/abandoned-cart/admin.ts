import { discountedGbp, STEP_DELAY_MS, STEP_DISCOUNT_PERCENT, type ReminderStep } from "./money"
import { nextDueStep } from "./schedule"
import type { AbandonedCartItem } from "./models/abandoned-cart"

export type AdminCartRow = {
  id: string
  email: string
  customer_name?: string | null
  cart_id?: string | null
  items?: AbandonedCartItem[] | string | null
  subtotal_gbp?: number | null
  shipping_gbp?: number | null
  total_gbp?: number | null
  opted_in_at?: Date | string | null
  recovered_at?: Date | string | null
  unsubscribed_at?: Date | string | null
  created_at?: Date | string | null
  updated_at?: Date | string | null
  step1_sent_at?: Date | string | null
  step2_sent_at?: Date | string | null
  step3_sent_at?: Date | string | null
  step1_stripe_url?: string | null
  step2_stripe_url?: string | null
  step3_stripe_url?: string | null
}

export function parseItems(raw: AdminCartRow["items"]): AbandonedCartItem[] {
  if (Array.isArray(raw)) return raw
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

export function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function reminderStepSent(cart: AdminCartRow): number {
  if (cart.step3_sent_at) return 3
  if (cart.step2_sent_at) return 2
  if (cart.step1_sent_at) return 1
  return 0
}

export function cartStatus(cart: AdminCartRow): "recovered" | "unsubscribed" | "opted_out" | "open" {
  if (cart.recovered_at) return "recovered"
  if (cart.unsubscribed_at) return "unsubscribed"
  if (!cart.opted_in_at) return "opted_out"
  return "open"
}

export function nextReminderStep(cart: AdminCartRow): ReminderStep | null {
  if (cart.recovered_at || cart.unsubscribed_at || !cart.opted_in_at) return null
  if (!cart.step1_sent_at) return 1
  if (!cart.step2_sent_at) return 2
  if (!cart.step3_sent_at) return 3
  return null
}

export function summariseAdminCart(cart: AdminCartRow) {
  const items = parseItems(cart.items)
  const total = Number(cart.total_gbp) || 0
  const sent = reminderStepSent(cart)
  const next = nextReminderStep(cart)
  const started = cart.updated_at || cart.opted_in_at || cart.created_at
  return {
    id: cart.id,
    email: cart.email,
    customer_name: cart.customer_name || null,
    cart_id: cart.cart_id || null,
    items,
    items_count: items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0),
    subtotal_gbp: Number(cart.subtotal_gbp) || 0,
    shipping_gbp: Number(cart.shipping_gbp) || 0,
    total_gbp: total,
    discount_10_gbp: discountedGbp(total, 10),
    discount_20_gbp: discountedGbp(total, 20),
    opted_in: Boolean(cart.opted_in_at),
    opted_in_at: iso(cart.opted_in_at),
    recovered: Boolean(cart.recovered_at),
    recovered_at: iso(cart.recovered_at),
    unsubscribed: Boolean(cart.unsubscribed_at),
    unsubscribed_at: iso(cart.unsubscribed_at),
    created_at: iso(cart.created_at),
    updated_at: iso(cart.updated_at),
    reminder_step: sent,
    step1_sent_at: iso(cart.step1_sent_at),
    step2_sent_at: iso(cart.step2_sent_at),
    step3_sent_at: iso(cart.step3_sent_at),
    stripe_links: {
      step1: cart.step1_stripe_url || null,
      step2: cart.step2_stripe_url || null,
      step3: cart.step3_stripe_url || null,
    },
    status: cartStatus(cart),
    next_step: next,
    next_step_at:
      next && started
        ? new Date(new Date(started).getTime() + STEP_DELAY_MS[next]).toISOString()
        : null,
    due_step: nextDueStep(cart),
  }
}

export const REMINDER_STEPS: Array<{ step: ReminderStep; label: string; discount: number }> = [
  { step: 1, label: "1 hour · full price", discount: STEP_DISCOUNT_PERCENT[1] },
  { step: 2, label: "24 hours · 10% off", discount: STEP_DISCOUNT_PERCENT[2] },
  { step: 3, label: "72 hours · 20% off", discount: STEP_DISCOUNT_PERCENT[3] },
]

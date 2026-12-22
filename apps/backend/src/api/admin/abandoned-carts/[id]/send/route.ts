import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ABANDONED_CART_MODULE } from "../../../../../modules/abandoned-cart"
import { reminderEmailsEnabled, type ReminderStep } from "../../../../../modules/abandoned-cart/money"
import { findPaidOrCompletedOrder } from "../../../../../modules/abandoned-cart/recover"
import { sendAbandonedCartNow, sentField, type AbandonedCartRecord } from "../../../../../modules/abandoned-cart/send"
import { stripeUrlField } from "../../../../../modules/abandoned-cart/stripe"
import { nextReminderStep, type AdminCartRow } from "../../../../../modules/abandoned-cart/admin"

type AbandonedCartService = {
  retrieveAbandonedCart: (id: string) => Promise<AbandonedCartRecord & AdminCartRow>
  updateAbandonedCarts: (data: Record<string, unknown>) => Promise<unknown>
}

function parseStep(value: unknown): ReminderStep | null {
  const step = Number(value)
  if (step === 1 || step === 2 || step === 3) return step
  return null
}

/**
 * POST /admin/abandoned-carts/:id/send  { step?: 1|2|3 }
 * Manual reminder send. Still requires ABANDONED_CART_EMAILS_ENABLED=true.
 * Stripe Payment Links stay server-side and fall back to Pondok checkout.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!reminderEmailsEnabled()) {
    res.status(409).json({ message: "Reminder emails are off until ABANDONED_CART_EMAILS_ENABLED=true." })
    return
  }
  const service = req.scope.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
  const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  let cart: AbandonedCartRecord & AdminCartRow
  try {
    cart = await service.retrieveAbandonedCart(req.params.id)
  } catch {
    res.status(404).json({ message: "Basket not found." })
    return
  }
  const asked = parseStep((req.body as { step?: unknown } | undefined)?.step)
  const step = asked || nextReminderStep(cart)
  if (!step) {
    res.status(400).json({ message: "All 3 reminders have already been sent, or this basket cannot receive reminders." })
    return
  }

  const result = await sendAbandonedCartNow(cart, step, {
    log: (message) => console.warn(message),
    markRecovered: async (id) => {
      await service.updateAbandonedCarts({ id, recovered_at: new Date() })
    },
    saveStripeUrl: async (id, reminderStep, url) => {
      await service.updateAbandonedCarts({ id, [stripeUrlField(reminderStep)]: url })
    },
    markSent: async (id, reminderStep) => {
      await service.updateAbandonedCarts({ id, [sentField(reminderStep)]: new Date() })
    },
    findPaidOrder: (row) => findPaidOrCompletedOrder(pg, row),
  })

  if (!result.sent) {
    const messages: Record<string, string> = {
      disabled: "Reminder emails are off until ABANDONED_CART_EMAILS_ENABLED=true.",
      unsubscribed: "This customer has unsubscribed from reminders.",
      recovered: "This basket has already been recovered.",
      not_opted_in: "This basket did not opt in to reminders.",
      already_sent: `Reminder ${step} has already been sent for this basket.`,
    }
    res.status(400).json({ message: messages[result.reason] || result.reason, reason: result.reason })
    return
  }

  res.json({ ok: true, id: cart.id, step: result.step, stripe: result.stripe, sent_at: new Date().toISOString() })
}

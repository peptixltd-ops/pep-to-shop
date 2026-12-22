import { canSendReminder } from "./capture"
import { reminderEmailsEnabled, STEP_DISCOUNT_PERCENT, type ReminderStep } from "./money"
import { findPaidOrCompletedOrder, type RecoverableCart } from "./recover"
import { nextDueStep } from "./schedule"
import { getOrCreateStripePaymentLink, stripeUrlField, type StripeLinkCart } from "./stripe"
import { renderAbandonedCartEmail } from "./templates"
import { sendAbandonedCartEmail } from "./mail"
import type { AbandonedCartItem } from "./models/abandoned-cart"

export type AbandonedCartRecord = RecoverableCart &
  StripeLinkCart & {
    customer_name?: string | null
    items: AbandonedCartItem[]
    subtotal_gbp: number
    shipping_gbp: number
    total_gbp: number
    unsubscribe_token: string
    opted_in_at?: Date | string | null
    unsubscribed_at?: Date | string | null
    recovered_at?: Date | string | null
    updated_at?: Date | string | null
    created_at?: Date | string | null
    step1_sent_at?: Date | string | null
    step2_sent_at?: Date | string | null
    step3_sent_at?: Date | string | null
  }

export type SendDeps = {
  now?: Date
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  log?: (message: string) => void
  markRecovered: (id: string) => Promise<void>
  saveStripeUrl: (id: string, step: ReminderStep, url: string) => Promise<void>
  markSent: (id: string, step: ReminderStep) => Promise<void>
  findPaidOrder: (cart: RecoverableCart) => Promise<{ id: string; reason: string } | null>
  sendEmail?: typeof sendAbandonedCartEmail
}

export function sentField(step: ReminderStep): "step1_sent_at" | "step2_sent_at" | "step3_sent_at" {
  return step === 1 ? "step1_sent_at" : step === 2 ? "step2_sent_at" : "step3_sent_at"
}

export async function sendAbandonedCartNow(
  cart: AbandonedCartRecord,
  step: ReminderStep,
  deps: SendDeps,
): Promise<{ sent: boolean; step?: ReminderStep; reason: string; stripe: boolean }> {
  const env = deps.env || process.env
  if (!reminderEmailsEnabled(env)) return { sent: false, reason: "disabled", stripe: false }
  if (!canSendReminder(cart)) {
    if (cart.unsubscribed_at) return { sent: false, reason: "unsubscribed", stripe: false }
    if (cart.recovered_at) return { sent: false, reason: "recovered", stripe: false }
    return { sent: false, reason: "not_opted_in", stripe: false }
  }
  if (cart[sentField(step)]) return { sent: false, reason: "already_sent", stripe: false }

  const paid = await deps.findPaidOrder(cart)
  if (paid) {
    await deps.markRecovered(cart.id)
    return { sent: false, reason: `paid_order:${paid.reason}`, stripe: false }
  }

  const stripe = await getOrCreateStripePaymentLink({
    cart,
    step,
    apiKey: env.STRIPE_ABANDONED_CART_API_KEY,
    fetchImpl: deps.fetchImpl,
    log: deps.log,
  })
  if (stripe.url && !stripe.cached) {
    await deps.saveStripeUrl(cart.id, step, stripe.url)
  }

  const rendered = renderAbandonedCartEmail({
    step,
    cart: {
      customer_name: cart.customer_name,
      email: cart.email,
      items: cart.items || [],
      subtotal_gbp: Number(cart.subtotal_gbp) || 0,
      shipping_gbp: Number(cart.shipping_gbp) || 0,
      total_gbp: Number(cart.total_gbp) || 0,
      unsubscribe_token: cart.unsubscribe_token,
    },
    stripeUrl: stripe.url,
  })

  const send = deps.sendEmail || sendAbandonedCartEmail
  await send(
    { to: cart.email, subject: rendered.subject, html: rendered.html, text: rendered.text },
    env,
    deps.fetchImpl,
  )
  await deps.markSent(cart.id, step)
  return { sent: true, step, reason: `sent_step_${step}_${STEP_DISCOUNT_PERCENT[step]}`, stripe: Boolean(stripe.url) }
}

export async function processAbandonedCart(
  cart: AbandonedCartRecord,
  deps: SendDeps,
): Promise<{ sent: boolean; step?: ReminderStep; reason: string; stripe: boolean }> {
  const env = deps.env || process.env
  if (!reminderEmailsEnabled(env)) return { sent: false, reason: "disabled", stripe: false }
  if (!canSendReminder(cart)) {
    if (cart.unsubscribed_at) return { sent: false, reason: "unsubscribed", stripe: false }
    if (cart.recovered_at) return { sent: false, reason: "recovered", stripe: false }
    return { sent: false, reason: "not_opted_in", stripe: false }
  }

  const paid = await deps.findPaidOrder(cart)
  if (paid) {
    await deps.markRecovered(cart.id)
    return { sent: false, reason: `paid_order:${paid.reason}`, stripe: false }
  }

  const step = nextDueStep(cart, deps.now || new Date())
  if (!step) return { sent: false, reason: "not_due", stripe: false }

  const stripe = await getOrCreateStripePaymentLink({
    cart,
    step,
    apiKey: env.STRIPE_ABANDONED_CART_API_KEY,
    fetchImpl: deps.fetchImpl,
    log: deps.log,
  })
  if (stripe.url && !stripe.cached) {
    await deps.saveStripeUrl(cart.id, step, stripe.url)
  }

  const rendered = renderAbandonedCartEmail({
    step,
    cart: {
      customer_name: cart.customer_name,
      email: cart.email,
      items: cart.items || [],
      subtotal_gbp: Number(cart.subtotal_gbp) || 0,
      shipping_gbp: Number(cart.shipping_gbp) || 0,
      total_gbp: Number(cart.total_gbp) || 0,
      unsubscribe_token: cart.unsubscribe_token,
    },
    stripeUrl: stripe.url,
  })

  const send = deps.sendEmail || sendAbandonedCartEmail
  await send(
    { to: cart.email, subject: rendered.subject, html: rendered.html, text: rendered.text },
    env,
    deps.fetchImpl,
  )
  await deps.markSent(cart.id, step)
  return { sent: true, step, reason: `sent_step_${step}_${STEP_DISCOUNT_PERCENT[step]}`, stripe: Boolean(stripe.url) }
}

export { findPaidOrCompletedOrder, stripeUrlField }

import { discountedPence, STEP_DISCOUNT_PERCENT, stripeAbandonedCartKey, type ReminderStep } from "./money"

export const STRIPE_API_BASE = "https://api.stripe.com/v1"
export const STRIPE_VERSION = "2024-06-20"
export const STRIPE_PRODUCT_LABEL = "Pondok Peptides order"
export const STRIPE_THANK_YOU =
  "Thank you for your order with Pondok Peptides. Your payment has been received and we will email you when your order is dispatched. All products are supplied for laboratory research use only."

export type StripeLinkCart = {
  id: string
  cart_id?: string | null
  email: string
  total_gbp: number
  step1_stripe_url?: string | null
  step2_stripe_url?: string | null
  step3_stripe_url?: string | null
}

export type StripeLinkResult = {
  url: string | null
  cached: boolean
  fallback: boolean
  error?: string
}

type FetchLike = typeof fetch

export function sanitizeStripeError(message: string): string {
  return String(message || "")
    .replace(/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .slice(0, 400)
}

export function encodeStripeForm(data: Record<string, unknown>, prefix = ""): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue
    const name = prefix ? `${prefix}[${key}]` : key
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item && typeof item === "object") {
          const nested = encodeStripeForm(item as Record<string, unknown>, `${name}[${index}]`)
          if (nested) parts.push(nested)
        } else {
          parts.push(`${encodeURIComponent(`${name}[${index}]`)}=${encodeURIComponent(String(item))}`)
        }
      })
    } else if (typeof value === "object") {
      const nested = encodeStripeForm(value as Record<string, unknown>, name)
      if (nested) parts.push(nested)
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`)
    }
  }
  return parts.filter(Boolean).join("&")
}

export function cachedStripeUrl(cart: StripeLinkCart, step: ReminderStep): string | null {
  const url = step === 1 ? cart.step1_stripe_url : step === 2 ? cart.step2_stripe_url : cart.step3_stripe_url
  return url && String(url).trim() ? String(url).trim() : null
}

export function stripeUrlField(step: ReminderStep): "step1_stripe_url" | "step2_stripe_url" | "step3_stripe_url" {
  return step === 1 ? "step1_stripe_url" : step === 2 ? "step2_stripe_url" : "step3_stripe_url"
}

export function withPrefilledEmail(url: string, email: string): string {
  const trimmed = String(email || "").trim()
  if (!trimmed) return url
  const join = url.includes("?") ? "&" : "?"
  return `${url}${join}prefilled_email=${encodeURIComponent(trimmed)}`
}

export function buildPricePayload(amountPence: number) {
  return {
    currency: "gbp",
    unit_amount: amountPence,
    product_data: { name: STRIPE_PRODUCT_LABEL },
  }
}

export function buildPaymentLinkPayload(input: {
  priceId: string
  cartId: string
  email: string
  step: ReminderStep
  discountPercent: number
  totalGbp: number
  amountPence: number
}) {
  const metadata = {
    pondok_cart_id: String(input.cartId).slice(0, 500),
    reminder_step: String(input.step),
    discount_percent: String(input.discountPercent),
    customer_email: String(input.email).slice(0, 500),
    cart_total_gbp: Number(input.totalGbp).toFixed(2),
    amount_gbp: (input.amountPence / 100).toFixed(2),
    source: "pondok_abandoned_cart_email",
  }
  return {
    line_items: [{ price: input.priceId, quantity: 1 }],
    metadata,
    payment_intent_data: {
      metadata,
      description: `Pondok Peptides abandoned cart - ${input.email}`.slice(0, 500),
    },
    submit_type: "pay",
    shipping_address_collection: { allowed_countries: ["GB"] },
    billing_address_collection: "auto",
    phone_number_collection: { enabled: "true" },
    restrictions: { completed_sessions: { limit: 1 } },
    after_completion: {
      type: "hosted_confirmation",
      hosted_confirmation: { custom_message: STRIPE_THANK_YOU.slice(0, 500) },
    },
  }
}

async function stripeRequest(
  key: string,
  path: string,
  body: Record<string, unknown>,
  idempotencyKey: string,
  fetchImpl: FetchLike,
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(`${STRIPE_API_BASE}/${path.replace(/^\//, "")}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Stripe-Version": STRIPE_VERSION,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": idempotencyKey,
    },
    body: encodeStripeForm(body),
  })
  const text = await response.text()
  let data: Record<string, unknown> = {}
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    data = {}
  }
  if (!response.ok) {
    const error = data.error && typeof data.error === "object" ? (data.error as { message?: string }) : null
    throw new Error(sanitizeStripeError(error?.message || `Stripe HTTP ${response.status}`))
  }
  return data
}

export async function getOrCreateStripePaymentLink(input: {
  cart: StripeLinkCart
  step: ReminderStep
  apiKey?: string
  fetchImpl?: FetchLike
  log?: (message: string) => void
}): Promise<StripeLinkResult> {
  const cached = cachedStripeUrl(input.cart, input.step)
  if (cached) return { url: cached, cached: true, fallback: false }

  const key = (input.apiKey ?? stripeAbandonedCartKey()).trim()
  if (!key) {
    return { url: null, cached: false, fallback: true, error: "Stripe abandoned-cart key is not set." }
  }

  const discountPercent = STEP_DISCOUNT_PERCENT[input.step]
  const amountPence = discountedPence(input.cart.total_gbp, discountPercent)
  if (amountPence < 30) {
    return { url: null, cached: false, fallback: true, error: "Cart total is below the Stripe GBP minimum." }
  }

  const fetchImpl = input.fetchImpl || fetch
  const cartRef = input.cart.cart_id || input.cart.id
  try {
    const price = await stripeRequest(
      key,
      "prices",
      buildPricePayload(amountPence),
      `pondok-ac-price-${cartRef}-${input.step}-${amountPence}`,
      fetchImpl,
    )
    const priceId = String(price.id || "")
    if (!priceId) throw new Error("Stripe price response did not include an id.")

    const link = await stripeRequest(
      key,
      "payment_links",
      buildPaymentLinkPayload({
        priceId,
        cartId: cartRef,
        email: input.cart.email,
        step: input.step,
        discountPercent,
        totalGbp: input.cart.total_gbp,
        amountPence,
      }),
      `pondok-ac-link-${cartRef}-${input.step}-${amountPence}`,
      fetchImpl,
    )
    const rawUrl = String(link.url || "")
    if (!rawUrl) throw new Error("Stripe payment link response did not include a URL.")
    return { url: withPrefilledEmail(rawUrl, input.cart.email), cached: false, fallback: false }
  } catch (error) {
    const message = sanitizeStripeError(error instanceof Error ? error.message : String(error))
    input.log?.(`Abandoned-cart Stripe link skipped for cart ${cartRef} step ${input.step}: ${message}`)
    return { url: null, cached: false, fallback: true, error: message }
  }
}

import { randomBytes } from "node:crypto"
import type { AbandonedCartItem } from "./models/abandoned-cart"

export type CaptureItemInput = {
  sku?: string | null
  title?: string | null
  variant?: string | null
  quantity?: number | null
  unit_price_gbp?: number | null
  price?: number | null
}

export type CapturePayload = {
  email?: unknown
  customer_name?: unknown
  cart_id?: unknown
  session_id?: unknown
  items?: unknown
  subtotal_gbp?: unknown
  shipping_gbp?: unknown
  total_gbp?: unknown
  opted_in?: unknown
}

export type AssessedCapture =
  | { action: "ignore"; reason: "not_opted_in" | "empty_cart" }
  | { action: "reject"; error: string }
  | {
      action: "capture"
      email: string
      customer_name: string | null
      cart_id: string | null
      session_id: string | null
      items: AbandonedCartItem[]
      subtotal_gbp: number
      shipping_gbp: number
      total_gbp: number
      opted_in: true
    }
  | {
      action: "withdraw"
      email: string | null
      session_id: string | null
      cart_id: string | null
    }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function newToken(): string {
  return randomBytes(24).toString("hex")
}

export function normalizeEmail(value: unknown): string | null {
  const email = String(value || "")
    .trim()
    .toLowerCase()
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return null
  return email
}

function asMoney(value: unknown): number | null {
  if (value == null || value === "") return null
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0) return null
  return Math.round(amount * 100) / 100
}

function asId(value: unknown): string | null {
  const id = String(value || "").trim()
  if (!id || id.length > 120) return null
  return id
}

function parseItems(raw: unknown): AbandonedCartItem[] | null {
  if (!Array.isArray(raw)) return null
  const items: AbandonedCartItem[] = []
  for (const row of raw) {
    if (!row || typeof row !== "object") return null
    const item = row as CaptureItemInput
    const quantity = Number(item.quantity)
    const unit = asMoney(item.unit_price_gbp ?? item.price)
    const title = String(item.title || "").trim()
    if (!title || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 || unit == null) {
      return null
    }
    items.push({
      sku: item.sku ? String(item.sku).slice(0, 80) : null,
      title: title.slice(0, 180),
      variant: item.variant ? String(item.variant).slice(0, 80) : null,
      quantity,
      unit_price_gbp: unit,
    })
  }
  return items
}

export function assessCapturePayload(body: CapturePayload): AssessedCapture {
  const optedIn = body.opted_in === true || body.opted_in === "true" || body.opted_in === 1
  const email = normalizeEmail(body.email)
  const sessionId = asId(body.session_id)
  const cartId = asId(body.cart_id)

  if (!optedIn) {
    return { action: "withdraw", email, session_id: sessionId, cart_id: cartId }
  }
  if (!email) return { action: "reject", error: "A valid email is required." }

  const items = parseItems(body.items)
  if (!items) return { action: "reject", error: "Basket items are invalid." }
  if (!items.length) return { action: "ignore", reason: "empty_cart" }

  const subtotal =
    asMoney(body.subtotal_gbp) ??
    Math.round(items.reduce((sum, item) => sum + item.unit_price_gbp * item.quantity, 0) * 100) / 100
  const shipping = asMoney(body.shipping_gbp) ?? 0
  const total = asMoney(body.total_gbp) ?? Math.round((subtotal + shipping) * 100) / 100
  if (total <= 0) return { action: "reject", error: "Basket total is invalid." }

  const name = String(body.customer_name || "")
    .trim()
    .slice(0, 120)

  return {
    action: "capture",
    email,
    customer_name: name || null,
    cart_id: cartId,
    session_id: sessionId,
    items,
    subtotal_gbp: subtotal,
    shipping_gbp: shipping,
    total_gbp: total,
    opted_in: true,
  }
}

export function canSendReminder(cart: {
  opted_in_at?: Date | string | null
  unsubscribed_at?: Date | string | null
  recovered_at?: Date | string | null
}): boolean {
  return Boolean(cart.opted_in_at) && !cart.unsubscribed_at && !cart.recovered_at
}

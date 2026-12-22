import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ABANDONED_CART_MODULE } from "../../../modules/abandoned-cart"
import { assessCapturePayload, newToken } from "../../../modules/abandoned-cart/capture"

type CartRow = {
  id: string
  email: string
  session_id?: string | null
  cart_id?: string | null
  recovered_at?: Date | string | null
  unsubscribed_at?: Date | string | null
  recovery_token: string
  unsubscribe_token: string
}

type AbandonedCartService = {
  listAbandonedCarts: (filters?: Record<string, unknown>, config?: { take?: number }) => Promise<CartRow[]>
  createAbandonedCarts: (data: Record<string, unknown>) => Promise<CartRow>
  updateAbandonedCarts: (data: Record<string, unknown>) => Promise<unknown>
}

function missingTable(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /abandoned_cart/i.test(message) && /does not exist|42P01/i.test(message)
}

async function findActive(service: AbandonedCartService, sessionId: string | null, email: string | null) {
  if (sessionId) {
    const bySession = await service.listAbandonedCarts({ session_id: sessionId }, { take: 10 })
    const active = bySession.find((row) => !row.recovered_at && !row.unsubscribed_at)
    if (active) return active
  }
  if (email) {
    const byEmail = await service.listAbandonedCarts({ email }, { take: 10 })
    return byEmail.find((row) => !row.recovered_at && !row.unsubscribed_at) || null
  }
  return null
}

/** POST /store/abandoned-carts — capture or withdraw a consented basket snapshot. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const assessed = assessCapturePayload((req.body || {}) as Record<string, unknown>)
  if (assessed.action === "reject") {
    res.status(400).json({ ok: false, error: assessed.error })
    return
  }

  const service = req.scope.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
  try {
    if (assessed.action === "ignore") {
      res.json({ ok: true, ignored: assessed.reason })
      return
    }

    if (assessed.action === "withdraw") {
      const existing = await findActive(service, assessed.session_id, assessed.email)
      if (existing) {
        await service.updateAbandonedCarts({ id: existing.id, opted_in_at: null })
      }
      res.json({ ok: true, captured: false })
      return
    }

    const existing = await findActive(service, assessed.session_id, assessed.email)
    const snapshot = {
      email: assessed.email,
      customer_name: assessed.customer_name,
      cart_id: assessed.cart_id,
      session_id: assessed.session_id,
      items: assessed.items,
      subtotal_gbp: assessed.subtotal_gbp,
      shipping_gbp: assessed.shipping_gbp,
      total_gbp: assessed.total_gbp,
      currency: "gbp",
      opted_in_at: new Date(),
    }

    if (existing) {
      await service.updateAbandonedCarts({ id: existing.id, ...snapshot })
      res.json({ ok: true, captured: true, id: existing.id })
      return
    }

    const created = await service.createAbandonedCarts({
      ...snapshot,
      recovery_token: newToken(),
      unsubscribe_token: newToken(),
    })
    res.json({ ok: true, captured: true, id: created.id })
  } catch (error) {
    if (missingTable(error)) {
      res.status(503).json({ ok: false, error: "Abandoned-cart storage is not ready." })
      return
    }
    res.status(500).json({ ok: false, error: "Could not save the basket reminder." })
  }
}

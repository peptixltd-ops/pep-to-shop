import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ABANDONED_CART_MODULE } from "../../../../modules/abandoned-cart"

type CartRow = {
  id: string
  unsubscribe_token: string
  unsubscribed_at?: Date | string | null
}

type AbandonedCartService = {
  listAbandonedCarts: (filters?: Record<string, unknown>, config?: { take?: number }) => Promise<CartRow[]>
  updateAbandonedCarts: (data: Record<string, unknown>) => Promise<unknown>
}

function tokenFrom(req: MedusaRequest): string {
  const query = String(req.query?.token || "").trim()
  if (query) return query
  const body = (req.body || {}) as { token?: unknown }
  return String(body.token || "").trim()
}

async function unsubscribe(req: MedusaRequest, res: MedusaResponse, write: boolean) {
  const token = tokenFrom(req)
  if (!token) {
    res.status(400).json({ valid: false, error: "Missing unsubscribe token." })
    return
  }
  const service = req.scope.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
  const rows = await service.listAbandonedCarts({ unsubscribe_token: token }, { take: 1 })
  const cart = rows[0]
  if (!cart) {
    res.status(404).json({ valid: false, error: "Invalid or expired link." })
    return
  }
  if (cart.unsubscribed_at) {
    res.json({ valid: false, reason: "already_unsubscribed", success: true })
    return
  }
  if (write) {
    await service.updateAbandonedCarts({ id: cart.id, unsubscribed_at: new Date(), opted_in_at: null })
    res.json({ valid: true, success: true })
    return
  }
  res.json({ valid: true })
}

/** GET /store/abandoned-carts/unsubscribe?token=... — one-click unsubscribe. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await unsubscribe(req, res, true)
}

/** POST /store/abandoned-carts/unsubscribe — confirm unsubscribe. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  await unsubscribe(req, res, true)
}

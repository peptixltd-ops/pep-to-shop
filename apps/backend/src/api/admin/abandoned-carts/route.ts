import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ABANDONED_CART_MODULE } from "../../../modules/abandoned-cart"

type AbandonedCartService = {
  listAbandonedCarts: (
    filters?: Record<string, unknown>,
    config?: { take?: number; skip?: number; order?: Record<string, "ASC" | "DESC"> },
  ) => Promise<Array<Record<string, unknown>>>
}

/** GET /admin/abandoned-carts — inspect captured basket snapshots. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
  const take = Math.min(100, Math.max(1, Number(req.query.limit) || 50))
  const skip = Math.max(0, Number(req.query.offset) || 0)
  try {
    const carts = await service.listAbandonedCarts({}, { take, skip, order: { updated_at: "DESC" } })
    res.json({
      abandoned_carts: carts.map((cart) => ({
        ...cart,
        recovery_token: undefined,
        unsubscribe_token: cart.unsubscribe_token ? "[set]" : null,
      })),
      count: carts.length,
      limit: take,
      offset: skip,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/abandoned_cart/i.test(message) && /does not exist|42P01/i.test(message)) {
      res.status(503).json({ message: "Abandoned-cart storage is not ready." })
      return
    }
    throw error
  }
}

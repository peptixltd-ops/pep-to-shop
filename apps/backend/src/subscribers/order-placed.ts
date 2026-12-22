import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ABANDONED_CART_MODULE } from "../modules/abandoned-cart"

type AbandonedCartService = {
  listAbandonedCarts: (
    filters?: Record<string, unknown>,
    config?: { take?: number },
  ) => Promise<Array<{ id: string; email: string; cart_id?: string | null; recovered_at?: Date | string | null }>>
  updateAbandonedCarts: (data: Record<string, unknown>) => Promise<unknown>
}

/**
 * Order receipt for a checkout the customer just placed. One message, written
 * to the outbox. It is not used for imported historical orders.
 * Matching abandoned-cart snapshots are marked recovered so reminders stop.
 */
export default async function orderPlacedHandler({ event, container }: SubscriberArgs<{ id: string }>) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const notification = container.resolve(Modules.NOTIFICATION)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "email", "display_id", "total", "metadata"],
    filters: { id: event.data.id },
  })
  const order = data[0]
  if (!order?.email) return
  if (order.metadata?.imported_from_shopify) return

  try {
    const carts = container.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
    const email = String(order.email).trim().toLowerCase()
    const matches = await carts.listAbandonedCarts({ email }, { take: 20 })
    const cartId = typeof order.metadata?.cart_id === "string" ? order.metadata.cart_id : ""
    for (const cart of matches) {
      if (cart.recovered_at) continue
      if (cartId && cart.cart_id && cart.cart_id !== cartId && cart.email !== email) continue
      await carts.updateAbandonedCarts({ id: cart.id, recovered_at: new Date() })
    }
  } catch {
    /* Recovery marking must not block the order receipt. */
  }

  await notification.createNotifications({
    to: order.email,
    channel: "email",
    template: "order.placed",
    data: {
      order_id: order.id,
      display_id: order.display_id,
      total: order.total,
      allow_send: false,
    },
  })
}

export const config: SubscriberConfig = {
  event: "order.placed",
}

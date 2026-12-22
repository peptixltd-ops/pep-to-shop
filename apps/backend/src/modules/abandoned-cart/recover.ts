type Pg = { raw: (sql: string, bindings?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }

export type RecoverableCart = {
  id: string
  email: string
  cart_id?: string | null
  opted_in_at?: Date | string | null
  created_at?: Date | string | null
}

function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * A matching live order or a captured/authorised Wallid (or other) payment
 * means the customer already checked out and must not receive a reminder.
 */
export async function findPaidOrCompletedOrder(
  pg: Pg,
  cart: RecoverableCart,
): Promise<{ id: string; reason: string } | null> {
  const email = String(cart.email || "")
    .trim()
    .toLowerCase()
  if (!email) return null
  const since = asDate(cart.opted_in_at) || asDate(cart.created_at) || new Date(0)
  const cartId = String(cart.cart_id || "").trim()

  const { rows } = await pg.raw(
    `
    select o.id, o.status, o.email, o.metadata, o.created_at,
      coalesce((
        select sum(p.amount)
        from order_payment_collection opc
        join payment p on p.payment_collection_id = opc.payment_collection_id
          and p.deleted_at is null
          and p.canceled_at is null
          and p.captured_at is not null
        where opc.order_id = o.id and opc.deleted_at is null
      ), 0) as captured,
      coalesce((
        select sum(pc.authorized_amount)
        from order_payment_collection opc
        join payment_collection pc on pc.id = opc.payment_collection_id and pc.deleted_at is null
        where opc.order_id = o.id and opc.deleted_at is null
      ), 0) as authorised
    from "order" o
    where o.deleted_at is null
      and o.canceled_at is null
      and o.status <> 'canceled'
      and coalesce(o.is_draft_order, false) = false
      and (
        lower(o.email) = ?
        or (? <> '' and o.metadata->>'cart_id' = ?)
      )
      and o.created_at >= ?
    order by o.created_at desc
    limit 8
    `,
    [email, cartId, cartId, since],
  )

  for (const row of rows || []) {
    const captured = Number(row.captured) || 0
    const authorised = Number(row.authorised) || 0
    const metadata = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {}
    const wallid = String(metadata.wallid_status || metadata.payment_status || "").toLowerCase()
    if (captured > 0) return { id: String(row.id), reason: "captured_payment" }
    if (authorised > 0) return { id: String(row.id), reason: "authorised_payment" }
    if (["paid", "completed", "succeeded", "captured"].includes(wallid)) {
      return { id: String(row.id), reason: "wallid_paid" }
    }
    if (row.status && String(row.status) !== "canceled") {
      return { id: String(row.id), reason: "completed_order" }
    }
  }
  return null
}

export function orderMatchesCart(
  order: { email?: string | null; cart_id?: string | null },
  cart: { email?: string | null; cart_id?: string | null },
): boolean {
  const orderEmail = String(order.email || "")
    .trim()
    .toLowerCase()
  const cartEmail = String(cart.email || "")
    .trim()
    .toLowerCase()
  if (orderEmail && cartEmail && orderEmail === cartEmail) return true
  const orderCart = String(order.cart_id || "").trim()
  const savedCart = String(cart.cart_id || "").trim()
  return Boolean(orderCart && savedCart && orderCart === savedCart)
}

export function isPaidOrderSnapshot(order: {
  captured?: number
  authorised?: number
  wallid_status?: string | null
  status?: string | null
  canceled?: boolean
}): boolean {
  if (order.canceled) return false
  if ((Number(order.captured) || 0) > 0) return true
  if ((Number(order.authorised) || 0) > 0) return true
  const wallid = String(order.wallid_status || "").toLowerCase()
  if (["paid", "completed", "succeeded", "captured"].includes(wallid)) return true
  return Boolean(order.status && order.status !== "canceled")
}

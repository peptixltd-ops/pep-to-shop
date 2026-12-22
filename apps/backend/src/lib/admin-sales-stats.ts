/**
 * Sales dashboard figures for Pondok Peptides.
 * Paid, non-cancelled, non-draft orders only. Day boundaries are Europe/London.
 */
import {
  parseCustomRange,
  resolveRange,
  STATS_RANGES,
  type CustomRange,
  type RangeKey,
} from "./admin-stats"
import { UK_POSTCODE_AREA_NAMES, ukPostcodeArea } from "./uk-postcode"

type Pg = { raw: (sql: string, bindings?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }

const TZ = "Europe/London"
const DAY = 86_400_000

export type SalesSummary = {
  revenue: number
  orders: number
  aov: number
  items: number
  customers: number
  new_customers: number
  returning_customers: number
  refunds: number
  refund_orders: number
  net_revenue: number
  shipping_collected: number
  discounts: number
}

export type SalesPoint = {
  key: string
  revenue: number
  orders: number
  prev_revenue: number | null
  prev_orders: number | null
}

export type SalesGroup = { label: string; orders: number; revenue: number }

export type UkHeatmapPayload = {
  areas: Array<{ code: string; name: string; orders: number; revenue: number }>
  mapped_orders: number
  mapped_revenue: number
  unmapped_orders: number
  unmapped_revenue: number
  outside_uk: Array<{ country: string; name: string; orders: number; revenue: number }>
  outside_uk_orders: number
  total_orders: number
}

export type SalesStats = {
  range: string
  generated_at: string
  granularity: "hour" | "day" | "month"
  period: { start: string; end: string }
  previous_period: { start: string; end: string } | null
  current: SalesSummary
  previous: SalesSummary | null
  series: SalesPoint[]
  top_products_by_revenue: Array<{ name: string; units: number; revenue: number }>
  top_products_by_units: Array<{ name: string; units: number; revenue: number }>
  fulfilment: { not_fulfilled: number; shipped: number; delivered: number }
  awaiting_dispatch: { orders: number; oldest: string | null }
  payment_methods: SalesGroup[]
  shipping_methods: SalesGroup[]
  countries: SalesGroup[]
  cities: SalesGroup[]
  uk_heatmap: UkHeatmapPayload
  discounts: {
    orders_with_discount: number
    share: number
    total: number
    codes: Array<{ code: string; orders: number; amount: number }>
  }
}

type SalesOrder = {
  id: string
  created_at: Date
  email: string | null
  customer_id: string | null
  paid: number
  refunded: number
  shipping: number
  discount: number
  items: number
  city: string | null
  postal_code: string | null
  country_code: string | null
  payment_label: string
  shipping_label: string
  fulfilment: "not_fulfilled" | "shipped" | "delivered"
  products: Array<{ name: string; units: number; revenue: number }>
  discount_codes: Array<{ code: string; amount: number }>
}

const COUNTRY = new Intl.DisplayNames(["en"], { type: "region" })

function money(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

function dayKey(d: Date) {
  return d.toLocaleDateString("en-CA", { timeZone: TZ })
}

function hourKey(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
    })
      .formatToParts(d)
      .map((part) => [part.type, part.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}`
}

function monthKey(d: Date) {
  return dayKey(d).slice(0, 7)
}

function countryName(code: string) {
  try {
    return COUNTRY.of(code.toUpperCase()) || code.toUpperCase()
  } catch {
    return code.toUpperCase()
  }
}

export function paymentMethodLabel(providerId: string | null | undefined, metadata?: Record<string, unknown> | null): string {
  const provider = String(providerId || "").toLowerCase()
  const meta = metadata || {}
  if (meta.abandoned_cart_recovery || meta.stripe_payment_link || /stripe/.test(provider)) return "Stripe recovery link"
  if (/wallid/.test(provider)) return "Pay by bank (Wallid)"
  if (/niftipay/.test(provider)) return "Card (NiftiPay)"
  if (/sandbox/.test(provider)) return "Sandbox"
  if (meta.imported_from_shopify) return "Shopify import"
  if (provider) return provider.replace(/^pp_/, "").replace(/_/g, " ")
  return "Unknown"
}

function emptySummary(): SalesSummary {
  return {
    revenue: 0,
    orders: 0,
    aov: 0,
    items: 0,
    customers: 0,
    new_customers: 0,
    returning_customers: 0,
    refunds: 0,
    refund_orders: 0,
    net_revenue: 0,
    shipping_collected: 0,
    discounts: 0,
  }
}

function summarise(orders: SalesOrder[], firstPaidAt: Map<string, number>): SalesSummary {
  const summary = emptySummary()
  const customers = new Set<string>()
  const newCustomers = new Set<string>()
  const returning = new Set<string>()
  for (const order of orders) {
    summary.revenue += order.paid
    summary.orders += 1
    summary.items += order.items
    summary.refunds += order.refunded
    if (order.refunded > 0) summary.refund_orders += 1
    summary.shipping_collected += order.shipping
    summary.discounts += order.discount
    const key = (order.customer_id || order.email || order.id).toLowerCase()
    customers.add(key)
    const first = firstPaidAt.get(key)
    if (first != null && first < order.created_at.getTime()) returning.add(key)
    else newCustomers.add(key)
  }
  summary.revenue = money(summary.revenue)
  summary.refunds = money(summary.refunds)
  summary.shipping_collected = money(summary.shipping_collected)
  summary.discounts = money(summary.discounts)
  summary.net_revenue = money(summary.revenue - summary.refunds)
  summary.aov = summary.orders ? money(summary.revenue / summary.orders) : 0
  summary.customers = customers.size
  summary.new_customers = newCustomers.size
  summary.returning_customers = returning.size
  return summary
}

function groupBy(orders: SalesOrder[], labelOf: (order: SalesOrder) => string): SalesGroup[] {
  const map = new Map<string, SalesGroup>()
  for (const order of orders) {
    const label = labelOf(order) || "Unknown"
    const row = map.get(label) || { label, orders: 0, revenue: 0 }
    row.orders += 1
    row.revenue = money(row.revenue + order.paid)
    map.set(label, row)
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders)
}

function topProducts(orders: SalesOrder[], by: "revenue" | "units") {
  const map = new Map<string, { name: string; units: number; revenue: number }>()
  for (const order of orders) {
    for (const product of order.products) {
      const row = map.get(product.name) || { name: product.name, units: 0, revenue: 0 }
      row.units += product.units
      row.revenue = money(row.revenue + product.revenue)
      map.set(product.name, row)
    }
  }
  return [...map.values()]
    .sort((a, b) => (by === "revenue" ? b.revenue - a.revenue || b.units - a.units : b.units - a.units || b.revenue - a.revenue))
    .slice(0, 8)
}

function heatmap(orders: SalesOrder[]): UkHeatmapPayload {
  const areas = new Map<string, { code: string; name: string; orders: number; revenue: number }>()
  const outside = new Map<string, { country: string; name: string; orders: number; revenue: number }>()
  let mapped_orders = 0
  let mapped_revenue = 0
  let unmapped_orders = 0
  let unmapped_revenue = 0
  let outside_uk_orders = 0
  for (const order of orders) {
    const country = String(order.country_code || "gb").toLowerCase()
    if (country && country !== "gb" && country !== "uk") {
      const row = outside.get(country) || { country, name: countryName(country), orders: 0, revenue: 0 }
      row.orders += 1
      row.revenue = money(row.revenue + order.paid)
      outside.set(country, row)
      outside_uk_orders += 1
      continue
    }
    const code = ukPostcodeArea(order.postal_code)
    if (!code) {
      unmapped_orders += 1
      unmapped_revenue = money(unmapped_revenue + order.paid)
      continue
    }
    const row = areas.get(code) || { code, name: UK_POSTCODE_AREA_NAMES[code] || code, orders: 0, revenue: 0 }
    row.orders += 1
    row.revenue = money(row.revenue + order.paid)
    areas.set(code, row)
    mapped_orders += 1
    mapped_revenue = money(mapped_revenue + order.paid)
  }
  return {
    areas: [...areas.values()].sort((a, b) => b.orders - a.orders || b.revenue - a.revenue),
    mapped_orders,
    mapped_revenue,
    unmapped_orders,
    unmapped_revenue,
    outside_uk: [...outside.values()].sort((a, b) => b.orders - a.orders),
    outside_uk_orders,
    total_orders: orders.length,
  }
}

function seriesFor(
  current: SalesOrder[],
  previous: SalesOrder[] | null,
  start: Date,
  end: Date,
  granularity: SalesStats["granularity"],
): SalesPoint[] {
  const keyOf = (d: Date) => (granularity === "hour" ? hourKey(d) : granularity === "month" ? monthKey(d) : dayKey(d))
  const keys: string[] = []
  if (granularity === "hour") {
    for (let t = start.getTime(); t <= end.getTime(); t += 3_600_000) keys.push(hourKey(new Date(t)))
  } else if (granularity === "month") {
    const cursor = new Date(start)
    while (cursor.getTime() <= end.getTime()) {
      keys.push(monthKey(cursor))
      cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    }
  } else {
    for (let t = start.getTime(); t <= end.getTime() + DAY; t += DAY) {
      const key = dayKey(new Date(Math.min(t, end.getTime())))
      if (!keys.includes(key)) keys.push(key)
      if (key === dayKey(end)) break
    }
  }
  const unique = [...new Set(keys)]
  const bucket = (orders: SalesOrder[]) => {
    const map = new Map<string, { revenue: number; orders: number }>()
    for (const order of orders) {
      const key = keyOf(order.created_at)
      const row = map.get(key) || { revenue: 0, orders: 0 }
      row.revenue = money(row.revenue + order.paid)
      row.orders += 1
      map.set(key, row)
    }
    return map
  }
  const cur = bucket(current)
  const prev = previous ? bucket(previous) : null
  const prevKeys = prev ? [...prev.keys()].sort() : []
  return unique.map((key, index) => {
    const now = cur.get(key) || { revenue: 0, orders: 0 }
    const earlier = prev ? prev.get(prevKeys[index] || "") || { revenue: 0, orders: 0 } : null
    return {
      key,
      revenue: now.revenue,
      orders: now.orders,
      prev_revenue: earlier ? earlier.revenue : null,
      prev_orders: earlier ? earlier.orders : null,
    }
  })
}

async function safeRaw(pg: Pg, sql: string, bindings?: unknown[]) {
  try {
    return await pg.raw(sql, bindings)
  } catch {
    return { rows: [] as Array<Record<string, unknown>> }
  }
}

async function loadSalesOrders(pg: Pg): Promise<SalesOrder[]> {
  const { rows } = await pg.raw(`
    select o.id, o.created_at, o.email, o.customer_id, o.metadata, o.version,
      o.shipping_address_id,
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
      ), 0) as authorised,
      coalesce((
        select (s.totals->>'current_order_total')::numeric
        from order_summary s
        where s.order_id = o.id and s.version = o.version and s.deleted_at is null
        limit 1
      ), 0) as summary_total,
      coalesce((
        select (s.totals->>'shipping_total')::numeric
        from order_summary s
        where s.order_id = o.id and s.version = o.version and s.deleted_at is null
        limit 1
      ), 0) as shipping_total,
      coalesce((
        select (s.totals->>'discount_total')::numeric
        from order_summary s
        where s.order_id = o.id and s.version = o.version and s.deleted_at is null
        limit 1
      ), 0) as discount_total
    from "order" o
    where o.deleted_at is null
      and o.canceled_at is null
      and o.status <> 'canceled'
      and coalesce(o.is_draft_order, false) = false
  `)

  const paidRows = rows
    .map((row) => {
      const captured = Number(row.captured) || 0
      const authorised = Number(row.authorised) || 0
      const summary = Number(row.summary_total) || 0
      const metadata = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {}
      const imported = Boolean(metadata.imported_from_shopify)
      const paid = captured > 0 ? captured : authorised > 0 ? authorised : imported ? summary : 0
      return { row, metadata, paid }
    })
    .filter((entry) => entry.paid > 0)

  if (!paidRows.length) return []

  const ids = paidRows.map((entry) => String(entry.row.id))
  const addressIds = paidRows.map((entry) => entry.row.shipping_address_id).filter(Boolean).map(String)

  const [addresses, items, payments, refunds, shipping, discounts, fulfilments] = await Promise.all([
    addressIds.length
      ? safeRaw(
          pg,
          `select id, city, postal_code, country_code from order_address where id = any(?) and deleted_at is null`,
          [addressIds],
        )
      : Promise.resolve({ rows: [] as Array<Record<string, unknown>> }),
    safeRaw(
      pg,
      `select oi.order_id, oi.quantity, oi.unit_price, oi.shipped_quantity, oi.delivered_quantity,
              li.title, li.product_title, li.variant_title
       from order_item oi
       join order_line_item li on li.id = oi.item_id and li.deleted_at is null
       join "order" o on o.id = oi.order_id
       where oi.order_id = any(?) and oi.deleted_at is null and oi.version = o.version`,
      [ids],
    ),
    safeRaw(
      pg,
      `select opc.order_id, p.provider_id, p.amount, p.metadata
       from order_payment_collection opc
       join payment p on p.payment_collection_id = opc.payment_collection_id
         and p.deleted_at is null and p.canceled_at is null
       where opc.order_id = any(?) and opc.deleted_at is null
       order by p.captured_at desc nulls last, p.created_at desc`,
      [ids],
    ),
    safeRaw(
      pg,
      `select opc.order_id, coalesce(sum(r.amount), 0) as refunded
       from order_payment_collection opc
       join payment p on p.payment_collection_id = opc.payment_collection_id and p.deleted_at is null
       join refund r on r.payment_id = p.id and r.deleted_at is null
       where opc.order_id = any(?) and opc.deleted_at is null
       group by opc.order_id`,
      [ids],
    ),
    safeRaw(
      pg,
      `select os.order_id, sm.name, sm.amount
       from order_shipping os
       join order_shipping_method sm on sm.id = os.shipping_method_id and sm.deleted_at is null
       join "order" o on o.id = os.order_id
       where os.order_id = any(?) and os.deleted_at is null and os.version = o.version`,
      [ids],
    ),
    safeRaw(
      pg,
      `select oi.order_id, adj.code, adj.amount
       from order_item oi
       join order_line_item_adjustment adj on adj.item_id = oi.item_id
       join "order" o on o.id = oi.order_id
       where oi.order_id = any(?) and oi.deleted_at is null and oi.version = o.version`,
      [ids],
    ),
    safeRaw(
      pg,
      `select of.order_id, f.shipped_at, f.delivered_at, f.canceled_at
       from order_fulfillment of
       join fulfillment f on f.id = of.fulfillment_id and f.deleted_at is null
       where of.order_id = any(?) and of.deleted_at is null`,
      [ids],
    ),
  ])

  const addressById = new Map(addresses.rows.map((row) => [String(row.id), row]))
  const itemsByOrder = new Map<string, typeof items.rows>()
  for (const row of items.rows) {
    const list = itemsByOrder.get(String(row.order_id)) || []
    list.push(row)
    itemsByOrder.set(String(row.order_id), list)
  }
  const paymentByOrder = new Map<string, Record<string, unknown>>()
  for (const row of payments.rows) {
    if (!paymentByOrder.has(String(row.order_id))) paymentByOrder.set(String(row.order_id), row)
  }
  const refundByOrder = new Map(refunds.rows.map((row) => [String(row.order_id), money(row.refunded)]))
  const shippingByOrder = new Map<string, Record<string, unknown>>()
  for (const row of shipping.rows) {
    if (!shippingByOrder.has(String(row.order_id))) shippingByOrder.set(String(row.order_id), row)
  }
  const discountsByOrder = new Map<string, Array<{ code: string; amount: number }>>()
  for (const row of discounts.rows) {
    const list = discountsByOrder.get(String(row.order_id)) || []
    list.push({ code: String(row.code || "Discount"), amount: money(row.amount) })
    discountsByOrder.set(String(row.order_id), list)
  }
  const fulfilmentByOrder = new Map<string, { shipped: boolean; delivered: boolean }>()
  for (const row of fulfilments.rows) {
    if (row.canceled_at) continue
    const current = fulfilmentByOrder.get(String(row.order_id)) || { shipped: false, delivered: false }
    if (row.delivered_at) current.delivered = true
    if (row.shipped_at) current.shipped = true
    fulfilmentByOrder.set(String(row.order_id), current)
  }

  return paidRows.map(({ row, metadata, paid }) => {
    const id = String(row.id)
    const address = row.shipping_address_id ? addressById.get(String(row.shipping_address_id)) : undefined
    const lineItems = itemsByOrder.get(id) || []
    const products = lineItems.map((item) => {
      const title = String(item.product_title || item.title || "Item")
      const variant = item.variant_title ? ` · ${item.variant_title}` : ""
      const units = Number(item.quantity) || 0
      const revenue = money((Number(item.unit_price) || 0) * units)
      return { name: `${title}${variant}`, units, revenue }
    })
    const shippedQty = lineItems.reduce((sum, item) => sum + (Number(item.shipped_quantity) || 0), 0)
    const deliveredQty = lineItems.reduce((sum, item) => sum + (Number(item.delivered_quantity) || 0), 0)
    const fulfilmentState = fulfilmentByOrder.get(id)
    const fulfilment: SalesOrder["fulfilment"] = fulfilmentState?.delivered || deliveredQty > 0
      ? "delivered"
      : fulfilmentState?.shipped || shippedQty > 0
        ? "shipped"
        : "not_fulfilled"
    const payment = paymentByOrder.get(id)
    const paymentMeta =
      payment?.metadata && typeof payment.metadata === "object" ? (payment.metadata as Record<string, unknown>) : metadata
    const ship = shippingByOrder.get(id)
    return {
      id,
      created_at: new Date(String(row.created_at)),
      email: row.email == null ? null : String(row.email),
      customer_id: row.customer_id == null ? null : String(row.customer_id),
      paid: money(paid),
      refunded: refundByOrder.get(id) || 0,
      shipping: money(row.shipping_total || ship?.amount || 0),
      discount: money(row.discount_total),
      items: products.reduce((sum, product) => sum + product.units, 0),
      city: address?.city ? String(address.city) : null,
      postal_code: address?.postal_code ? String(address.postal_code) : null,
      country_code: address?.country_code ? String(address.country_code) : "gb",
      payment_label: paymentMethodLabel(payment ? String(payment.provider_id || "") : null, paymentMeta),
      shipping_label: ship?.name ? String(ship.name) : "No shipping method",
      fulfilment,
      products,
      discount_codes: discountsByOrder.get(id) || [],
    }
  })
}

function inWindow(order: SalesOrder, start: Date, end: Date) {
  const time = order.created_at.getTime()
  return time >= start.getTime() && time <= end.getTime()
}

export async function computeStats(pg: Pg, range: RangeKey, custom?: CustomRange, now = new Date()): Promise<SalesStats> {
  const orders = await loadSalesOrders(pg)
  const firstOrder = orders.length ? new Date(Math.min(...orders.map((order) => order.created_at.getTime()))) : undefined
  const window = resolveRange(range, now, firstOrder, custom)
  const current = orders.filter((order) => inWindow(order, window.start, window.end))
  const previousOrders = window.prev
    ? orders.filter((order) => order.created_at.getTime() >= window.prev!.start.getTime() && order.created_at.getTime() < window.prev!.end.getTime())
    : null

  const firstPaidAt = new Map<string, number>()
  for (const order of orders) {
    const key = (order.customer_id || order.email || order.id).toLowerCase()
    const existing = firstPaidAt.get(key)
    if (existing == null || order.created_at.getTime() < existing) firstPaidAt.set(key, order.created_at.getTime())
  }

  const spanDays = Math.max(1, Math.round((window.end.getTime() - window.start.getTime()) / DAY))
  const granularity: SalesStats["granularity"] =
    range === "today" || range === "yesterday" ? "hour" : spanDays > 90 ? "month" : "day"

  const awaiting = orders.filter((order) => order.fulfilment === "not_fulfilled")
  const oldest = awaiting.length
    ? new Date(Math.min(...awaiting.map((order) => order.created_at.getTime()))).toISOString()
    : null

  const discountCodes = new Map<string, { code: string; orders: number; amount: number }>()
  let ordersWithDiscount = 0
  let discountTotal = 0
  for (const order of current) {
    if (order.discount > 0 || order.discount_codes.length) ordersWithDiscount += 1
    discountTotal += order.discount
    const seen = new Set<string>()
    for (const entry of order.discount_codes) {
      const row = discountCodes.get(entry.code) || { code: entry.code, orders: 0, amount: 0 }
      row.amount = money(row.amount + entry.amount)
      if (!seen.has(entry.code)) {
        row.orders += 1
        seen.add(entry.code)
      }
      discountCodes.set(entry.code, row)
    }
  }

  return {
    range,
    generated_at: now.toISOString(),
    granularity,
    period: { start: window.start.toISOString(), end: window.end.toISOString() },
    previous_period: window.prev ? { start: window.prev.start.toISOString(), end: window.prev.end.toISOString() } : null,
    current: summarise(current, firstPaidAt),
    previous: previousOrders ? summarise(previousOrders, firstPaidAt) : null,
    series: seriesFor(current, previousOrders, window.start, window.end, granularity),
    top_products_by_revenue: topProducts(current, "revenue"),
    top_products_by_units: topProducts(current, "units"),
    fulfilment: {
      not_fulfilled: current.filter((order) => order.fulfilment === "not_fulfilled").length,
      shipped: current.filter((order) => order.fulfilment === "shipped").length,
      delivered: current.filter((order) => order.fulfilment === "delivered").length,
    },
    awaiting_dispatch: { orders: awaiting.length, oldest },
    payment_methods: groupBy(current, (order) => order.payment_label),
    shipping_methods: groupBy(current, (order) => order.shipping_label),
    countries: groupBy(current, (order) => countryName(order.country_code || "gb")),
    cities: groupBy(
      current.filter((order) => order.city),
      (order) => String(order.city),
    ).slice(0, 10),
    uk_heatmap: heatmap(current),
    discounts: {
      orders_with_discount: ordersWithDiscount,
      share: current.length ? Math.round((ordersWithDiscount / current.length) * 1000) / 10 : 0,
      total: money(discountTotal),
      codes: [...discountCodes.values()].sort((a, b) => b.amount - a.amount),
    },
  }
}

export function parseStatsQuery(query: Record<string, unknown>, now = new Date()) {
  const asked = String(query.range || "30d") as RangeKey
  const range = STATS_RANGES.includes(asked) ? asked : "30d"
  if (range === "custom") {
    const parsed = parseCustomRange(query.from, query.to, now)
    if (!parsed.ok) return parsed
    return { ok: true as const, range, custom: parsed.value }
  }
  return { ok: true as const, range, custom: undefined }
}

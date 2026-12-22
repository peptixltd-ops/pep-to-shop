/**
 * Date ranges and paid-order loading for the admin analytics dashboard.
 * Day boundaries are Europe/London. Cancelled orders, unpaid orders, and
 * draft orders are excluded. Pondok has no separate test-order filter.
 */
const TZ = "Europe/London"
const DAY = 86_400_000

export type RangeKey = "today" | "yesterday" | "7d" | "30d" | "90d" | "ytd" | "all" | "custom"
export type CustomRange = { from: string; to: string }
export const STATS_RANGES: RangeKey[] = ["today", "yesterday", "7d", "30d", "90d", "ytd", "all", "custom"]

const CUSTOM_MIN = "2020-01-01"
const CUSTOM_MAX_DAYS = 3660
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY)
const isRealDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s

export function parseCustomRange(from: unknown, to: unknown, now = new Date()): { ok: true; value: CustomRange } | { ok: false; error: string } {
  const f = typeof from === "string" ? from.trim() : "", t = typeof to === "string" ? to.trim() : ""
  if (!isRealDate(f) || !isRealDate(t)) return { ok: false, error: "Please give both dates as real dates (from and to, format YYYY-MM-DD)." }
  const today = dayKey(now)
  if (f < CUSTOM_MIN) return { ok: false, error: "The start date is too far back." }
  if (f > today) return { ok: false, error: "The start date is in the future." }
  if (f > t) return { ok: false, error: "The start date must be on or before the end date." }
  const tt = t > today ? today : t
  if (daysBetween(f, tt) + 1 > CUSTOM_MAX_DAYS) return { ok: false, error: "That date range is too long." }
  return { ok: true, value: { from: f, to: tt } }
}

const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ })

function tzOffsetMs(at: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at.getTime() / 1000) * 1000
}

function londonMidnight(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number)
  const guess = new Date(Date.UTC(y, m - 1, d))
  return new Date(guess.getTime() - tzOffsetMs(guess))
}

const addDays = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export function resolveRange(range: RangeKey, now = new Date(), firstOrder?: Date, custom?: CustomRange) {
  const today = dayKey(now)
  let start: Date
  let prev: { start: Date; end: Date } | null
  if (range === "today") {
    start = londonMidnight(today)
    prev = { start: londonMidnight(addDays(today, -1)), end: start }
  } else if (range === "yesterday") {
    start = londonMidnight(addDays(today, -1))
    const end = londonMidnight(today)
    prev = { start: londonMidnight(addDays(today, -2)), end: start }
    return { start, end: new Date(end.getTime() - 1), prev }
  } else if (range === "ytd") {
    const yearStart = `${today.slice(0, 4)}-01-01`
    start = londonMidnight(yearStart)
    const days = daysBetween(yearStart, today) + 1
    prev = { start: londonMidnight(addDays(yearStart, -days)), end: start }
  } else if (range === "custom" && custom) {
    const n = daysBetween(custom.from, custom.to) + 1
    start = londonMidnight(custom.from)
    const endOfDay = new Date(londonMidnight(addDays(custom.to, 1)).getTime() - 1)
    prev = { start: londonMidnight(addDays(custom.from, -n)), end: start }
    return { start, end: custom.to >= today ? now : endOfDay, prev }
  } else if (range === "7d" || range === "30d" || range === "90d") {
    const n = range === "7d" ? 7 : range === "30d" ? 30 : 90
    start = londonMidnight(addDays(today, -(n - 1)))
    prev = { start: londonMidnight(addDays(today, -(2 * n - 1))), end: start }
  } else {
    start = firstOrder ? londonMidnight(dayKey(firstOrder)) : londonMidnight(today)
    prev = null
  }
  return { start, end: now, prev }
}

export type PaidOrderRow = {
  id: string
  created_at: Date
  email: string | null
  customer_id: string | null
  paid: number
}

type Pg = { raw: (sql: string, bindings?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }

/**
 * Paid orders for revenue, AOV, repeat rate, and LTV.
 * A payment counts when it is captured, or authorised on a completed checkout
 * that has not been cancelled. Draft and unpaid orders stay out.
 */
export async function loadPaidOrders(pg: Pg): Promise<PaidOrderRow[]> {
  const { rows } = await pg.raw(`
    select o.id, o.created_at, o.email, o.customer_id,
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
      o.metadata as metadata
    from "order" o
    where o.deleted_at is null
      and o.canceled_at is null
      and o.status <> 'canceled'
      and coalesce(o.is_draft_order, false) = false
  `)

  return rows
    .map((row) => {
      const captured = Number(row.captured) || 0
      const authorised = Number(row.authorised) || 0
      const summary = Number(row.summary_total) || 0
      const metadata = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {}
      const imported = Boolean(metadata.imported_from_shopify)
      const paid = captured > 0 ? captured : authorised > 0 ? authorised : imported ? summary : 0
      return {
        id: String(row.id),
        created_at: new Date(String(row.created_at)),
        email: row.email == null ? null : String(row.email),
        customer_id: row.customer_id == null ? null : String(row.customer_id),
        paid,
      }
    })
    .filter((row) => row.paid > 0)
}

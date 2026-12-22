import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ABANDONED_CART_MODULE } from "../../../modules/abandoned-cart"
import { summariseAdminCart, type AdminCartRow } from "../../../modules/abandoned-cart/admin"
import { reminderEmailsEnabled, stripeAbandonedCartKey } from "../../../modules/abandoned-cart/money"

type Filter = "open" | "recovered" | "opted_in" | "all"

type AbandonedCartService = {
  listAbandonedCarts: (
    filters?: Record<string, unknown>,
    config?: { take?: number; skip?: number; order?: Record<string, "ASC" | "DESC"> },
  ) => Promise<AdminCartRow[]>
}

function missingTable(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /abandoned_cart/i.test(message) && /does not exist|42P01/i.test(message)
}

/** GET /admin/abandoned-carts — Pondok basket snapshots with KPI summary. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
  const q = req.query as Record<string, string | undefined>
  const filter = (["open", "recovered", "opted_in", "all"].includes(q.filter || "") ? q.filter : "all") as Filter
  const days = [30, 90, 365].includes(Number(q.days)) ? Number(q.days) : 90
  const take = Math.min(200, Math.max(1, Number(q.limit) || 100))
  try {
    const carts = await service.listAbandonedCarts({}, { take: 500, order: { updated_at: "DESC" } })
    const since = Date.now() - days * 86_400_000
    const rows = carts
      .map((cart) => summariseAdminCart(cart))
      .filter((row) => {
        const stamp = row.updated_at || row.created_at
        return !stamp || new Date(stamp).getTime() >= since
      })

    const captured = rows.length
    const optedIn = rows.filter((row) => row.opted_in)
    const recovered = rows.filter((row) => row.recovered)
    const emailsSent = rows.reduce((sum, row) => sum + row.reminder_step, 0)
    const recoveredAfterEmail = recovered.filter((row) => row.reminder_step > 0)
    const recoveredRevenue = recoveredAfterEmail.reduce((sum, row) => sum + row.total_gbp, 0)
    const emailed = rows.filter((row) => row.reminder_step > 0).length

    let list = rows
    if (filter === "open") list = rows.filter((row) => row.status === "open")
    if (filter === "recovered") list = recovered
    if (filter === "opted_in") list = optedIn

    const emailsEnabled = reminderEmailsEnabled()
    res.json({
      filter,
      days,
      abandoned_carts: list.slice(0, take),
      carts: list.slice(0, take),
      count: list.length,
      summary: {
        captured_baskets: captured,
        opted_in: optedIn.length,
        recovered: recovered.length,
        emails_sent: emailsSent,
        recovery_rate: emailed ? Math.round((recoveredAfterEmail.length / emailed) * 1000) / 10 : null,
        recovered_revenue: Math.round(recoveredRevenue * 100) / 100,
        open_baskets: rows.filter((row) => row.status === "open").length,
        potential_value: Math.round(rows.filter((row) => row.status === "open").reduce((sum, row) => sum + row.total_gbp, 0) * 100) / 100,
      },
      email_sending: {
        enabled: emailsEnabled,
        stripe_configured: Boolean(stripeAbandonedCartKey()),
        from: process.env.EMAIL_FROM || "info@pondokpeptides.com",
        from_name: process.env.EMAIL_FROM_NAME || "Pondok Peptides",
      },
      flow: {
        steps: [
          { step: 1, label: "1 hour · full price", discount: 0, sent: rows.filter((row) => row.step1_sent_at).length },
          { step: 2, label: "24 hours · 10% off", discount: 10, sent: rows.filter((row) => row.step2_sent_at).length },
          { step: 3, label: "72 hours · 20% off", discount: 20, sent: rows.filter((row) => row.step3_sent_at).length },
        ],
      },
    })
  } catch (error) {
    if (missingTable(error)) {
      res.status(503).json({ message: "Abandoned-cart storage is not ready." })
      return
    }
    throw error
  }
}

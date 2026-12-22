import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { computeStats, parseStatsQuery } from "../../../lib/admin-sales-stats"

/**
 * GET /admin/stats?range=today|yesterday|7d|30d|90d|ytd|all
 * GET /admin/stats?range=custom&from=YYYY-MM-DD&to=YYYY-MM-DD
 * UK calendar days, both ends inclusive. Paid Pondok orders only.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const parsed = parseStatsQuery(req.query as Record<string, unknown>)
  if (!parsed.ok) {
    res.status(400).json({ message: parsed.error })
    return
  }
  const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  try {
    res.json(await computeStats(pg, parsed.range, parsed.custom))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/does not exist|42P01/i.test(message)) {
      res.status(503).json({ message: "Sales statistics storage is not ready." })
      return
    }
    throw error
  }
}

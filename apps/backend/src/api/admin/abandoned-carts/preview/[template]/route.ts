import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { renderPreviewEmail } from "../../../../../modules/abandoned-cart/templates"
import type { ReminderStep } from "../../../../../modules/abandoned-cart/money"

function parseStep(value: unknown): ReminderStep | null {
  const raw = String(value || "").trim()
  if (raw === "1" || raw === "reminder_1" || raw === "step1") return 1
  if (raw === "2" || raw === "reminder_2" || raw === "step2") return 2
  if (raw === "3" || raw === "reminder_3" || raw === "step3") return 3
  return null
}

/** GET /admin/abandoned-carts/preview/:template — Pondok reminder HTML. Sends nothing. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const step = parseStep(req.params.template)
  if (!step) {
    res.status(404).json({ message: "Unknown reminder email." })
    return
  }
  const rendered = renderPreviewEmail(step)
  if (String(req.query.format || "") === "json") {
    res.json({ step, ...rendered })
    return
  }
  res.setHeader("content-type", "text/html; charset=utf-8")
  res.status(200).send(rendered.html)
}

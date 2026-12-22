import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { renderPreviewEmail } from "../../../../modules/abandoned-cart/templates"
import type { ReminderStep } from "../../../../modules/abandoned-cart/money"

function parseStep(value: unknown): ReminderStep | null {
  const step = Number(value)
  if (step === 1 || step === 2 || step === 3) return step
  return null
}

/** GET /admin/abandoned-carts/preview?step=1|2|3 — HTML preview of a reminder template. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const step = parseStep(req.query.step)
  if (!step) {
    res.status(400).json({ message: "step must be 1, 2, or 3." })
    return
  }
  const rendered = renderPreviewEmail(step)
  const format = String(req.query.format || "html")
  if (format === "json") {
    res.json({ step, ...rendered })
    return
  }
  res.setHeader("content-type", "text/html; charset=utf-8")
  res.status(200).send(rendered.html)
}

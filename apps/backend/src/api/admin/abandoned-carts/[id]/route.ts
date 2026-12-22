import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ABANDONED_CART_MODULE } from "../../../../modules/abandoned-cart"
import { REMINDER_STEPS, summariseAdminCart, type AdminCartRow } from "../../../../modules/abandoned-cart/admin"
import { reminderEmailsEnabled, stripeAbandonedCartKey } from "../../../../modules/abandoned-cart/money"

type AbandonedCartService = {
  retrieveAbandonedCart: (id: string) => Promise<AdminCartRow>
}

/** GET /admin/abandoned-carts/:id — one Pondok basket with reminder timeline. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
  try {
    const cart = await service.retrieveAbandonedCart(req.params.id)
    if (!cart) {
      res.status(404).json({ message: "Basket not found." })
      return
    }
    const row = summariseAdminCart(cart)
    const started = row.updated_at || row.opted_in_at || row.created_at
    const timeline = REMINDER_STEPS.map((step) => {
      const sentAt = step.step === 1 ? row.step1_sent_at : step.step === 2 ? row.step2_sent_at : row.step3_sent_at
      const stripeUrl = step.step === 1 ? row.stripe_links.step1 : step.step === 2 ? row.stripe_links.step2 : row.stripe_links.step3
      return {
        step: step.step,
        label: step.label,
        discount: step.discount,
        due_at: started ? new Date(new Date(started).getTime() + (step.step === 1 ? 3_600_000 : step.step === 2 ? 86_400_000 : 259_200_000)).toISOString() : null,
        status: sentAt ? "sent" : row.recovered ? "stopped" : row.unsubscribed ? "stopped" : "scheduled",
        sent_at: sentAt,
        stripe_url: stripeUrl,
        stripe_status: stripeUrl ? "generated" : stripeAbandonedCartKey() ? "not_generated" : "fallback_checkout",
      }
    })
    res.json({
      cart: {
        ...row,
        timeline,
        checkout_url: `${String(process.env.STOREFRONT_URL || "https://www.pondokpeptides.com").replace(/\/$/, "")}/checkout`,
      },
      email_sending: {
        enabled: reminderEmailsEnabled(),
        stripe_configured: Boolean(stripeAbandonedCartKey()),
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/not found|does not exist/i.test(message)) {
      res.status(404).json({ message: "Basket not found." })
      return
    }
    throw error
  }
}

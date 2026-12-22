import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ABANDONED_CART_MODULE } from "../modules/abandoned-cart"
import { reminderEmailsEnabled, type ReminderStep } from "../modules/abandoned-cart/money"
import { findPaidOrCompletedOrder } from "../modules/abandoned-cart/recover"
import { processAbandonedCart, sentField, type AbandonedCartRecord } from "../modules/abandoned-cart/send"
import { stripeUrlField } from "../modules/abandoned-cart/stripe"

type AbandonedCartService = {
  listAbandonedCarts: (
    filters?: Record<string, unknown>,
    config?: { take?: number },
  ) => Promise<AbandonedCartRecord[]>
  updateAbandonedCarts: (data: Record<string, unknown>) => Promise<unknown>
}

export default async function abandonedCartRemindersJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!reminderEmailsEnabled()) {
    logger.info("Abandoned-cart reminders are disabled (ABANDONED_CART_EMAILS_ENABLED is not true).")
    return
  }

  const service = container.resolve(ABANDONED_CART_MODULE) as unknown as AbandonedCartService
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const carts = await service.listAbandonedCarts({}, { take: 200 })
  let sent = 0
  for (const cart of carts) {
    try {
      const result = await processAbandonedCart(cart, {
        log: (message) => logger.warn(message),
        markRecovered: async (id) => {
          await service.updateAbandonedCarts({ id, recovered_at: new Date() })
        },
        saveStripeUrl: async (id, step: ReminderStep, url: string) => {
          await service.updateAbandonedCarts({ id, [stripeUrlField(step)]: url })
        },
        markSent: async (id, step: ReminderStep) => {
          await service.updateAbandonedCarts({ id, [sentField(step)]: new Date() })
        },
        findPaidOrder: (row) => findPaidOrCompletedOrder(pg, row),
      })
      if (result.sent) sent += 1
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn(`Abandoned-cart reminder failed for ${cart.id}: ${message}`)
    }
  }
  logger.info(`Abandoned-cart reminder job finished. Sent ${sent} message(s).`)
}

export const config = {
  name: "abandoned-cart-reminders",
  schedule: "*/15 * * * *",
}

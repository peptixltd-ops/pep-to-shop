export const STEP_DELAY_MS = {
  1: 60 * 60 * 1000,
  2: 24 * 60 * 60 * 1000,
  3: 72 * 60 * 60 * 1000,
} as const

export const STEP_DISCOUNT_PERCENT = {
  1: 0,
  2: 10,
  3: 20,
} as const

export type ReminderStep = 1 | 2 | 3

export function gbpToPence(amountGbp: number): number {
  return Math.round(Number(amountGbp) * 100)
}

export function penceToGbp(pence: number): number {
  return Math.round(pence) / 100
}

/** Apply the step discount to a saved GBP cart total and round to the nearest penny. */
export function discountedPence(totalGbp: number, discountPercent: number): number {
  const pence = gbpToPence(totalGbp)
  const kept = 100 - Number(discountPercent)
  return Math.round((pence * kept) / 100)
}

export function discountedGbp(totalGbp: number, discountPercent: number): number {
  return penceToGbp(discountedPence(totalGbp, discountPercent))
}

export function formatGbp(amountGbp: number): string {
  return `£${Number(amountGbp).toFixed(2)}`
}

export function reminderEmailsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.ABANDONED_CART_EMAILS_ENABLED || "").trim().toLowerCase() === "true"
}

export function stripeAbandonedCartKey(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.STRIPE_ABANDONED_CART_API_KEY || "").trim()
}

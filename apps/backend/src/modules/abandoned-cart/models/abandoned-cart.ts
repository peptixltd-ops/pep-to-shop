import { model } from "@medusajs/framework/utils"

export type AbandonedCartItem = {
  sku?: string | null
  title: string
  variant?: string | null
  quantity: number
  unit_price_gbp: number
}

const AbandonedCart = model.define("abandoned_cart", {
  id: model.id().primaryKey(),
  email: model.text(),
  customer_name: model.text().nullable(),
  cart_id: model.text().nullable(),
  session_id: model.text().nullable(),
  items: model.json<AbandonedCartItem[]>(),
  subtotal_gbp: model.float(),
  shipping_gbp: model.float(),
  total_gbp: model.float(),
  currency: model.text().default("gbp"),
  opted_in_at: model.dateTime().nullable(),
  recovery_token: model.text(),
  unsubscribe_token: model.text(),
  unsubscribed_at: model.dateTime().nullable(),
  recovered_at: model.dateTime().nullable(),
  step1_sent_at: model.dateTime().nullable(),
  step2_sent_at: model.dateTime().nullable(),
  step3_sent_at: model.dateTime().nullable(),
  step1_stripe_url: model.text().nullable(),
  step2_stripe_url: model.text().nullable(),
  step3_stripe_url: model.text().nullable(),
})

export default AbandonedCart

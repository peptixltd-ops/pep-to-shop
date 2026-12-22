import { assessCapturePayload, canSendReminder } from "../capture"
import { discountedGbp, discountedPence, reminderEmailsEnabled } from "../money"
import { nextDueStep } from "../schedule"
import {
  buildPaymentLinkPayload,
  buildPricePayload,
  cachedStripeUrl,
  encodeStripeForm,
  getOrCreateStripePaymentLink,
  sanitizeStripeError,
  withPrefilledEmail,
} from "../stripe"
import { processAbandonedCart, type AbandonedCartRecord } from "../send"
import { isPaidOrderSnapshot, orderMatchesCart } from "../recover"
import { renderAbandonedCartEmail, SAMPLE_PREVIEW_CART } from "../templates"

const HOUR = 60 * 60 * 1000

function baseCart(overrides: Partial<AbandonedCartRecord> = {}): AbandonedCartRecord {
  return {
    id: "acart_1",
    email: "alex.morgan@example.com",
    customer_name: "Alex Morgan",
    cart_id: "cart_123",
    items: SAMPLE_PREVIEW_CART.items,
    subtotal_gbp: 119,
    shipping_gbp: 4.95,
    total_gbp: 123.95,
    unsubscribe_token: "unsub_token",
    opted_in_at: new Date("2026-12-20T10:00:00Z"),
    unsubscribed_at: null,
    recovered_at: null,
    updated_at: new Date("2026-12-20T10:00:00Z"),
    created_at: new Date("2026-12-20T10:00:00Z"),
    step1_sent_at: null,
    step2_sent_at: null,
    step3_sent_at: null,
    step1_stripe_url: null,
    step2_stripe_url: null,
    step3_stripe_url: null,
    ...overrides,
  }
}

describe("opt-in capture", () => {
  const items = [{ title: "Retatrutide", variant: "10mg", quantity: 1, unit_price_gbp: 59 }]

  it("never captures or sends when the checkbox is unticked", () => {
    expect(
      assessCapturePayload({
        email: "alex.morgan@example.com",
        opted_in: false,
        items,
        total_gbp: 59,
      }),
    ).toEqual({
      action: "withdraw",
      email: "alex.morgan@example.com",
      session_id: null,
      cart_id: null,
    })
    expect(canSendReminder({ opted_in_at: null, unsubscribed_at: null, recovered_at: null })).toBe(false)
    expect(nextDueStep({ opted_in_at: null, updated_at: new Date(Date.now() - 3 * HOUR) })).toBeNull()
  })

  it("captures a consented basket with email and items", () => {
    const assessed = assessCapturePayload({
      email: "Alex.Morgan@Example.com",
      customer_name: "Alex Morgan",
      opted_in: true,
      session_id: "session_abc12345",
      items,
      subtotal_gbp: 59,
      shipping_gbp: 4.95,
      total_gbp: 63.95,
    })
    expect(assessed.action).toBe("capture")
    if (assessed.action === "capture") {
      expect(assessed.email).toBe("alex.morgan@example.com")
      expect(assessed.total_gbp).toBe(63.95)
    }
  })
})

describe("three-step timing and GBP penny rounding", () => {
  const started = new Date("2026-12-20T10:00:00Z")

  it("schedules email 1 at 1 hour, email 2 at 24 hours, and email 3 at 72 hours", () => {
    const cart = baseCart({ updated_at: started, opted_in_at: started })
    expect(nextDueStep(cart, new Date(started.getTime() + 59 * 60 * 1000))).toBeNull()
    expect(nextDueStep(cart, new Date(started.getTime() + HOUR))).toBe(1)
    expect(nextDueStep({ ...cart, step1_sent_at: started }, new Date(started.getTime() + 23 * HOUR))).toBeNull()
    expect(nextDueStep({ ...cart, step1_sent_at: started }, new Date(started.getTime() + 24 * HOUR))).toBe(2)
    expect(
      nextDueStep(
        { ...cart, step1_sent_at: started, step2_sent_at: started },
        new Date(started.getTime() + 71 * HOUR),
      ),
    ).toBeNull()
    expect(
      nextDueStep(
        { ...cart, step1_sent_at: started, step2_sent_at: started },
        new Date(started.getTime() + 72 * HOUR),
      ),
    ).toBe(3)
  })

  it("applies 0%, 10%, and 20% and rounds to the nearest penny", () => {
    expect(discountedPence(123.95, 0)).toBe(12395)
    expect(discountedGbp(123.95, 0)).toBe(123.95)
    expect(discountedPence(123.95, 10)).toBe(11156)
    expect(discountedGbp(123.95, 10)).toBe(111.56)
    expect(discountedPence(123.95, 20)).toBe(9916)
    expect(discountedGbp(123.95, 20)).toBe(99.16)
    expect(discountedPence(10.01, 10)).toBe(901)
  })
})

describe("Stripe Payment Links", () => {
  it("builds the prices and payment_links payloads and appends prefilled_email", () => {
    expect(buildPricePayload(11156)).toEqual({
      currency: "gbp",
      unit_amount: 11156,
      product_data: { name: "Pondok Peptides order" },
    })
    const payload = buildPaymentLinkPayload({
      priceId: "price_123",
      cartId: "cart_123",
      email: "alex.morgan@example.com",
      step: 2,
      discountPercent: 10,
      totalGbp: 123.95,
      amountPence: 11156,
    })
    expect(payload.line_items).toEqual([{ price: "price_123", quantity: 1 }])
    expect(payload.shipping_address_collection).toEqual({ allowed_countries: ["GB"] })
    expect(payload.phone_number_collection).toEqual({ enabled: "true" })
    expect(payload.restrictions).toEqual({ completed_sessions: { limit: 1 } })
    expect(payload.metadata.pondok_cart_id).toBe("cart_123")
    expect(payload.metadata.reminder_step).toBe("2")
    expect(payload.metadata.discount_percent).toBe("10")
    expect(payload.after_completion.hosted_confirmation.custom_message).toMatch(/Pondok Peptides/)
    expect(encodeStripeForm(payload)).toContain("shipping_address_collection%5Ballowed_countries%5D%5B0%5D=GB")
    expect(withPrefilledEmail("https://buy.stripe.com/test_abc", "alex.morgan@example.com")).toBe(
      "https://buy.stripe.com/test_abc?prefilled_email=alex.morgan%40example.com",
    )
  })

  it("reuses a cached URL for the same cart and step", async () => {
    const fetchImpl = jest.fn()
    const result = await getOrCreateStripePaymentLink({
      cart: baseCart({ step2_stripe_url: "https://buy.stripe.com/cached?prefilled_email=alex.morgan%40example.com" }),
      step: 2,
      apiKey: "sk_test_dummy",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result).toEqual({
      url: "https://buy.stripe.com/cached?prefilled_email=alex.morgan%40example.com",
      cached: true,
      fallback: false,
    })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(cachedStripeUrl(baseCart({ step1_stripe_url: "https://buy.stripe.com/one" }), 1)).toBe(
      "https://buy.stripe.com/one",
    )
  })

  it("falls back when the key is unset or Stripe errors, and never logs the key", async () => {
    const missing = await getOrCreateStripePaymentLink({
      cart: baseCart(),
      step: 1,
      apiKey: "",
    })
    expect(missing.fallback).toBe(true)
    expect(missing.url).toBeNull()

    const logs: string[] = []
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: { message: "Invalid API Key provided: sk_test_secretvalue" } }),
    })
    const failed = await getOrCreateStripePaymentLink({
      cart: baseCart(),
      step: 1,
      apiKey: "sk_test_secretvalue",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      log: (message) => logs.push(message),
    })
    expect(failed.fallback).toBe(true)
    expect(failed.url).toBeNull()
    expect(logs.join(" ")).not.toContain("sk_test_secretvalue")
    expect(sanitizeStripeError("Bearer sk_live_abcd1234 failed")).not.toContain("sk_live_abcd1234")
  })
})

describe("send suppression", () => {
  const enabled = { ABANDONED_CART_EMAILS_ENABLED: "true" }

  it("does not send when the customer never opted in", async () => {
    const sendEmail = jest.fn()
    const result = await processAbandonedCart(baseCart({ opted_in_at: null }), {
      env: enabled,
      sendEmail,
      markRecovered: jest.fn(),
      saveStripeUrl: jest.fn(),
      markSent: jest.fn(),
      findPaidOrder: async () => null,
      now: new Date("2026-12-20T12:00:00Z"),
    })
    expect(result).toEqual({ sent: false, reason: "not_opted_in", stripe: false })
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("does not send after a paid or completed order", async () => {
    const sendEmail = jest.fn()
    const markRecovered = jest.fn()
    const result = await processAbandonedCart(baseCart(), {
      env: enabled,
      sendEmail,
      markRecovered,
      saveStripeUrl: jest.fn(),
      markSent: jest.fn(),
      findPaidOrder: async () => ({ id: "order_1", reason: "captured_payment" }),
      now: new Date("2026-12-20T12:00:00Z"),
    })
    expect(result.sent).toBe(false)
    expect(result.reason).toBe("paid_order:captured_payment")
    expect(markRecovered).toHaveBeenCalledWith("acart_1")
    expect(sendEmail).not.toHaveBeenCalled()
    expect(isPaidOrderSnapshot({ captured: 10, status: "pending" })).toBe(true)
    expect(orderMatchesCart({ email: "Alex.Morgan@example.com" }, { email: "alex.morgan@example.com" })).toBe(true)
  })

  it("does not send after unsubscribe", async () => {
    const sendEmail = jest.fn()
    const result = await processAbandonedCart(baseCart({ unsubscribed_at: new Date() }), {
      env: enabled,
      sendEmail,
      markRecovered: jest.fn(),
      saveStripeUrl: jest.fn(),
      markSent: jest.fn(),
      findPaidOrder: async () => null,
      now: new Date("2026-12-20T12:00:00Z"),
    })
    expect(result).toEqual({ sent: false, reason: "unsubscribed", stripe: false })
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("still renders a reminder without a Pay by Card button when Stripe falls back", async () => {
    const sendEmail = jest.fn().mockResolvedValue({ delivered: false, transport: "log" })
    const result = await processAbandonedCart(baseCart(), {
      env: { ...enabled, STRIPE_ABANDONED_CART_API_KEY: "" },
      sendEmail,
      markRecovered: jest.fn(),
      saveStripeUrl: jest.fn(),
      markSent: jest.fn(),
      findPaidOrder: async () => null,
      now: new Date("2026-12-20T12:00:00Z"),
    })
    expect(result.sent).toBe(true)
    expect(result.stripe).toBe(false)
    const html = sendEmail.mock.calls[0][0].html as string
    expect(html).toContain("Return to Pondok Peptides checkout")
    expect(html).not.toContain("Pay by Card Now")
    expect(html).toContain("Oxford Research Syndicate Ltd")
    expect(html).not.toMatch(/UK Peptide Labs|UKPL|Oxford Research Peptides/)
  })
})

describe("templates and safety flag", () => {
  it("keeps scheduled sending off unless the env flag is exactly true", () => {
    expect(reminderEmailsEnabled({})).toBe(false)
    expect(reminderEmailsEnabled({ ABANDONED_CART_EMAILS_ENABLED: "false" })).toBe(false)
    expect(reminderEmailsEnabled({ ABANDONED_CART_EMAILS_ENABLED: "true" })).toBe(true)
  })

  it("renders Pondok Peptides previews with a sample Pay by Card button", () => {
    const email = renderAbandonedCartEmail({
      step: 3,
      cart: SAMPLE_PREVIEW_CART,
      stripeUrl: "https://buy.stripe.com/preview?prefilled_email=alex.morgan%40example.com",
    })
    expect(email.subject).toMatch(/20%/)
    expect(email.html).toContain("Pay by Card Now")
    expect(email.html).toContain("£99.16")
    expect(email.html).toContain("Unsubscribe from basket reminders")
    expect(email.text).toContain("laboratory research")
  })
})

import { resolveRange } from "../admin-stats"
import { paymentMethodLabel } from "../admin-sales-stats"
import { ukPostcodeArea } from "../uk-postcode"
import { summariseAdminCart } from "../../modules/abandoned-cart/admin"

describe("sales dashboard helpers", () => {
  it("reads the UK postcode area from common formats", () => {
    expect(ukPostcodeArea("SW1A 1AA")).toBe("SW")
    expect(ukPostcodeArea("b11aa")).toBe("B")
    expect(ukPostcodeArea("EC1A 1BB")).toBe("EC")
    expect(ukPostcodeArea("not-a-postcode")).toBeNull()
  })

  it("labels Pondok payment methods including Wallid and Stripe recovery links", () => {
    expect(paymentMethodLabel("pp_wallid_wallid")).toBe("Pay by bank (Wallid)")
    expect(paymentMethodLabel("pp_niftipay_niftipay")).toBe("Card (NiftiPay)")
    expect(paymentMethodLabel("pp_sandbox_sandbox")).toBe("Sandbox")
    expect(paymentMethodLabel("pp_stripe_stripe")).toBe("Stripe recovery link")
    expect(paymentMethodLabel(null, { imported_from_shopify: true })).toBe("Shopify import")
  })

  it("resolves yesterday as the previous UK calendar day", () => {
    const now = new Date("2026-12-22T15:00:00Z")
    const window = resolveRange("yesterday", now)
    expect(window.start.toISOString()).toBe("2026-12-21T00:00:00.000Z")
    expect(window.end.toISOString()).toBe("2026-12-21T23:59:59.999Z")
  })
})

describe("abandoned cart admin summary", () => {
  it("exposes 10% and 20% totals and the next reminder step", () => {
    const row = summariseAdminCart({
      id: "acart_1",
      email: "alex.morgan@example.com",
      customer_name: "Alex Morgan",
      items: [{ title: "Retatrutide", quantity: 1, unit_price_gbp: 59 }],
      subtotal_gbp: 119,
      shipping_gbp: 4.95,
      total_gbp: 123.95,
      opted_in_at: "2026-12-20T10:00:00Z",
      created_at: "2026-12-20T10:00:00Z",
      updated_at: "2026-12-20T10:00:00Z",
      step1_sent_at: "2026-12-20T11:00:00Z",
    })
    expect(row.discount_10_gbp).toBe(111.56)
    expect(row.discount_20_gbp).toBe(99.16)
    expect(row.reminder_step).toBe(1)
    expect(row.next_step).toBe(2)
    expect(row.status).toBe("open")
  })
})

import type { AbandonedCartItem } from "./models/abandoned-cart"
import { discountedGbp, formatGbp, STEP_DISCOUNT_PERCENT, type ReminderStep } from "./money"

export type TemplateCart = {
  customer_name?: string | null
  email: string
  items: AbandonedCartItem[]
  subtotal_gbp: number
  shipping_gbp: number
  total_gbp: number
  unsubscribe_token: string
}

export type RenderedEmail = {
  subject: string
  html: string
  text: string
}

const INK = "#061D2B"
const PRIMARY = "#486748"
const ACCENT = "#98C598"
const MIST = "#E7F4F9"
const MUTED = "#59656E"
const BORDER = "#DAE3E6"

export const SAMPLE_PREVIEW_CART: TemplateCart = {
  customer_name: "Alex Morgan",
  email: "alex.morgan@example.com",
  items: [
    { sku: "reta-10", title: "Retatrutide", variant: "10mg", quantity: 1, unit_price_gbp: 59 },
    { sku: "bpc-tb500-mix", title: "BPC-157 / TB-500 Mix", variant: "20mg blend", quantity: 1, unit_price_gbp: 60 },
  ],
  subtotal_gbp: 119,
  shipping_gbp: 4.95,
  total_gbp: 123.95,
  unsubscribe_token: "preview-unsubscribe-token",
}

export const SAMPLE_STRIPE_URL =
  "https://buy.stripe.com/test_pondok_preview?prefilled_email=alex.morgan%40example.com"

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function storefrontUrl(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.STOREFRONT_URL || env.NEXT_PUBLIC_SITE_URL || "https://www.pondokpeptides.com").replace(/\/$/, "")
}

function greeting(name?: string | null): string {
  const first = String(name || "")
    .trim()
    .split(/\s+/)[0]
  return first ? `Hello ${first},` : "Hello,"
}

function copyFor(step: ReminderStep) {
  if (step === 1) {
    return {
      subject: "Your Pondok Peptides basket is still waiting",
      preview: "Your research basket is saved. Complete checkout when you are ready.",
      heading: "Your basket is still here",
      intro:
        "You left a few laboratory research items in your Pondok Peptides basket. They are still reserved in this reminder, at the original total.",
    }
  }
  if (step === 2) {
    return {
      subject: "A 10% thank-you on your Pondok Peptides basket",
      preview: "Your saved basket now includes 10% off the original total.",
      heading: "Still thinking it over?",
      intro:
        "Your Pondok Peptides basket is still saved. This reminder includes 10% off the original GBP total if you would like to complete the order.",
    }
  }
  return {
    subject: "Last reminder: 20% off your Pondok Peptides basket",
    preview: "Final reminder with 20% off the original basket total.",
    heading: "A final reminder for your basket",
    intro:
      "This is the last reminder for your saved Pondok Peptides basket. It includes 20% off the original GBP total.",
  }
}

function itemRows(items: AbandonedCartItem[]): string {
  return items
    .map((item) => {
      const label = item.variant ? `${item.title} · ${item.variant}` : item.title
      const line = item.unit_price_gbp * item.quantity
      return `<tr>
        <td style="padding:10px 0;border-bottom:1px solid ${BORDER};font-size:14px;color:${INK};">${escapeHtml(label)} × ${item.quantity}</td>
        <td style="padding:10px 0;border-bottom:1px solid ${BORDER};font-size:14px;color:${INK};text-align:right;">${formatGbp(line)}</td>
      </tr>`
    })
    .join("")
}

function itemLines(items: AbandonedCartItem[]): string {
  return items
    .map((item) => {
      const label = item.variant ? `${item.title} · ${item.variant}` : item.title
      return `- ${label} × ${item.quantity}: ${formatGbp(item.unit_price_gbp * item.quantity)}`
    })
    .join("\n")
}

export function renderAbandonedCartEmail(input: {
  step: ReminderStep
  cart: TemplateCart
  stripeUrl?: string | null
  checkoutUrl?: string
  unsubscribeUrl?: string
}): RenderedEmail {
  const copy = copyFor(input.step)
  const discount = STEP_DISCOUNT_PERCENT[input.step]
  const discounted = discountedGbp(input.cart.total_gbp, discount)
  const checkoutUrl = input.checkoutUrl || `${storefrontUrl()}/checkout`
  const unsubscribeUrl =
    input.unsubscribeUrl || `${storefrontUrl()}/unsubscribe?token=${encodeURIComponent(input.cart.unsubscribe_token)}`
  const stripeUrl = input.stripeUrl || ""
  const payBlock = stripeUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:24px auto 8px;border-collapse:collapse;">
        <tr><td align="center" style="padding:0 0 10px;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.4;color:${INK};">Prefer to pay by card? Use the secure card payment link below.</td></tr>
        <tr><td align="center" bgcolor="${PRIMARY}" style="border-radius:4px;background:${PRIMARY};">
          <a href="${escapeHtml(stripeUrl)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 28px;font-family:Inter,Arial,sans-serif;font-size:15px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#ffffff;text-decoration:none;">Pay by Card Now – ${formatGbp(discounted)}</a>
        </td></tr>
        ${discount ? `<tr><td align="center" style="padding:8px 0 0;font-family:Inter,Arial,sans-serif;font-size:13px;color:${MUTED};">Includes your ${discount}% reminder discount</td></tr>` : ""}
        <tr><td align="center" style="padding:6px 0 0;font-family:Inter,Arial,sans-serif;font-size:12px;color:${MUTED};">Secure card payment. UK delivery address required.</td></tr>
      </table>`
    : ""

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${MIST};">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(copy.preview)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${MIST};">
    <tr><td align="center" style="padding:28px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid ${BORDER};">
        <tr><td style="padding:28px 28px 12px;text-align:center;">
          <div style="font-family:Syne,Arial,sans-serif;font-size:28px;font-weight:700;color:${INK};">Pondok Peptides</div>
          <div style="margin-top:8px;font-family:Inter,Arial,sans-serif;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${PRIMARY};">Laboratory research use only</div>
        </td></tr>
        <tr><td style="padding:8px 28px 0;font-family:Inter,Arial,sans-serif;color:${INK};">
          <h1 style="margin:0 0 12px;font-family:Syne,Arial,sans-serif;font-size:26px;line-height:1.25;">${escapeHtml(copy.heading)}</h1>
          <p style="margin:0 0 12px;font-size:15px;line-height:1.55;">${escapeHtml(greeting(input.cart.customer_name))}</p>
          <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:${MUTED};">${escapeHtml(copy.intro)}</p>
        </td></tr>
        <tr><td style="padding:0 28px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            ${itemRows(input.cart.items)}
            <tr>
              <td style="padding:12px 0 4px;font-size:14px;color:${MUTED};">Goods</td>
              <td style="padding:12px 0 4px;font-size:14px;color:${INK};text-align:right;">${formatGbp(input.cart.subtotal_gbp)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:14px;color:${MUTED};">UK shipping</td>
              <td style="padding:4px 0;font-size:14px;color:${INK};text-align:right;">${input.cart.shipping_gbp === 0 ? "Free" : formatGbp(input.cart.shipping_gbp)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0 4px;font-size:15px;font-weight:700;color:${INK};">Original total</td>
              <td style="padding:8px 0 4px;font-size:15px;font-weight:700;color:${INK};text-align:right;">${formatGbp(input.cart.total_gbp)}</td>
            </tr>
            ${
              discount
                ? `<tr>
              <td style="padding:4px 0 12px;font-size:15px;font-weight:700;color:${PRIMARY};">Total with ${discount}% off</td>
              <td style="padding:4px 0 12px;font-size:15px;font-weight:700;color:${PRIMARY};text-align:right;">${formatGbp(discounted)}</td>
            </tr>`
                : ""
            }
          </table>
        </td></tr>
        <tr><td style="padding:8px 28px 8px;">${payBlock}</td></tr>
        <tr><td align="center" style="padding:8px 28px 24px;">
          <a href="${escapeHtml(checkoutUrl)}" style="font-family:Inter,Arial,sans-serif;font-size:14px;color:${PRIMARY};">Return to Pondok Peptides checkout</a>
        </td></tr>
        <tr><td style="padding:20px 28px;background:${INK};color:#ffffff;font-family:Inter,Arial,sans-serif;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.16em;text-transform:uppercase;color:${ACCENT};">For laboratory research use only</p>
          <p style="margin:0 0 10px;font-size:12px;line-height:1.5;color:rgba(255,255,255,0.82);">All products are supplied strictly for in-vitro laboratory research purposes only. Not for human or veterinary consumption, injection, ingestion or use in food, drugs, cosmetics or household products. Products are not intended to diagnose, treat, cure or prevent any disease.</p>
          <p style="margin:0 0 4px;font-size:12px;color:#ffffff;">Oxford Research Syndicate Ltd</p>
          <p style="margin:0 0 4px;font-size:12px;color:rgba(255,255,255,0.75);">Trading as Pondok Peptides · Company No. 17207898</p>
          <p style="margin:0 0 4px;font-size:12px;color:rgba(255,255,255,0.75);">131A Movers Lane, Barking, IG11 7UQ, United Kingdom</p>
          <p style="margin:0 0 12px;font-size:12px;color:rgba(255,255,255,0.75);">Registered in England &amp; Wales · info@pondokpeptides.com</p>
          <p style="margin:0;font-size:12px;"><a href="${escapeHtml(unsubscribeUrl)}" style="color:${ACCENT};">Unsubscribe from basket reminders</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  const text = [
    "Pondok Peptides",
    copy.heading,
    "",
    greeting(input.cart.customer_name),
    copy.intro,
    "",
    itemLines(input.cart.items),
    `Goods: ${formatGbp(input.cart.subtotal_gbp)}`,
    `UK shipping: ${input.cart.shipping_gbp === 0 ? "Free" : formatGbp(input.cart.shipping_gbp)}`,
    `Original total: ${formatGbp(input.cart.total_gbp)}`,
    discount ? `Total with ${discount}% off: ${formatGbp(discounted)}` : "",
    "",
    stripeUrl ? `Pay by Card Now: ${stripeUrl}` : "",
    `Return to checkout: ${checkoutUrl}`,
    "",
    "All products are supplied strictly for in-vitro laboratory research purposes only. Not for human or veterinary use.",
    "Oxford Research Syndicate Ltd, trading as Pondok Peptides, Company No. 17207898",
    "131A Movers Lane, Barking, IG11 7UQ, United Kingdom",
    `Unsubscribe: ${unsubscribeUrl}`,
  ]
    .filter((line) => line !== "")
    .join("\n")

  return { subject: copy.subject, html, text }
}

export function renderPreviewEmail(step: ReminderStep): RenderedEmail {
  return renderAbandonedCartEmail({
    step,
    cart: SAMPLE_PREVIEW_CART,
    stripeUrl: SAMPLE_STRIPE_URL,
  })
}

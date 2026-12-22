import { appendFileSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { sanitizeStripeError } from "./stripe"

export type OutboundEmail = {
  to: string
  subject: string
  html: string
  text: string
}

export async function sendAbandonedCartEmail(
  message: OutboundEmail,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<{ delivered: boolean; transport: string }> {
  const from = env.EMAIL_FROM || "info@pondokpeptides.com"
  const fromName = env.EMAIL_FROM_NAME || "Pondok Peptides"
  const apiKey = String(env.RESEND_API_KEY || "").trim()
  const outbox = env.EMAIL_OUTBOX || `${process.cwd()}/data/email-outbox.jsonl`

  if (apiKey) {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${fromName} <${from}>`,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    })
    if (!response.ok) {
      const body = await response.text()
      throw new Error(sanitizeStripeError(`Resend HTTP ${response.status}: ${body}`))
    }
    return { delivered: true, transport: "resend" }
  }

  mkdirSync(dirname(outbox), { recursive: true })
  appendFileSync(
    outbox,
    `${JSON.stringify({
      at: new Date().toISOString(),
      from: `${fromName} <${from}>`,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      delivered: false,
      transport: "log",
      template: "abandoned-cart",
    })}\n`,
  )
  return { delivered: false, transport: "log" }
}

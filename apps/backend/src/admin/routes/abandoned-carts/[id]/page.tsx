import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useParams } from "react-router-dom"

type Cart = {
  id: string
  email: string
  customer_name: string | null
  items: Array<{ title: string; variant?: string | null; quantity: number; unit_price_gbp: number }>
  subtotal_gbp: number
  shipping_gbp: number
  total_gbp: number
  discount_10_gbp: number
  discount_20_gbp: number
  status: string
  recovered: boolean
  unsubscribed: boolean
  opted_in: boolean
  created_at: string | null
  updated_at: string | null
  next_step: number | null
  checkout_url: string
  stripe_links: { step1: string | null; step2: string | null; step3: string | null }
  timeline: Array<{
    step: number
    label: string
    discount: number
    status: string
    due_at: string | null
    sent_at: string | null
    stripe_url: string | null
    stripe_status: string
  }>
}

const gbp = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(n || 0)
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }) : "—"

const AbandonedCartDetail = () => {
  const { id } = useParams<{ id: string }>()
  const [cart, setCart] = useState<Cart | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [sending, setSending] = useState(false)

  const load = () => {
    if (!id) return
    fetch(`/admin/abandoned-carts/${id}`, { credentials: "include" })
      .then(async (response) => {
        const json = await response.json()
        if (!response.ok) throw new Error(json.message || "Basket not found.")
        setCart(json.cart)
        setEnabled(Boolean(json.email_sending?.enabled))
        setError("")
      })
      .catch((err: Error) => setError(err.message))
  }

  useEffect(() => { load() }, [id])

  const send = async (step?: number) => {
    if (!id) return
    setSending(true)
    setNotice("")
    try {
      const response = await fetch(`/admin/abandoned-carts/${id}/send`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(step ? { step } : {}),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.message || "Could not send.")
      setNotice(`Reminder ${json.step} sent${json.stripe ? " with a Stripe Payment Link" : " with the Pondok checkout link"}.`)
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send.")
    } finally {
      setSending(false)
    }
  }

  if (error && !cart) return <Text className="text-ui-fg-error">{error}</Text>
  if (!cart) return <Text className="text-ui-fg-muted">Loading…</Text>

  return (
    <div className="flex flex-col gap-y-4">
      <div>
        <a href="/app/abandoned-carts" className="text-ui-fg-interactive text-sm">← Abandoned carts</a>
        <div className="mt-2 flex flex-wrap items-center gap-x-3">
          <Heading level="h1">{cart.customer_name || cart.email}</Heading>
          {cart.recovered ? <Badge color="green">Recovered</Badge>
            : cart.unsubscribed ? <Badge color="grey">Unsubscribed</Badge>
            : cart.opted_in ? <Badge color="orange">Open</Badge>
            : <Badge color="grey">Opted out</Badge>}
        </div>
        <Text size="small" className="text-ui-fg-muted">{cart.email} · Last activity {when(cart.updated_at)} · Started {when(cart.created_at)}</Text>
      </div>

      {error ? <Text className="text-ui-fg-error">{error}</Text> : null}
      {notice ? <Text className="text-ui-fg-subtle">{notice}</Text> : null}

      <Container className="flex flex-col gap-y-3 p-4">
        <Heading level="h2">Items</Heading>
        {cart.items.map((item, index) => (
          <div key={index} className="flex justify-between gap-x-4">
            <Text size="small">{item.title}{item.variant ? ` — ${item.variant}` : ""} × {item.quantity}</Text>
            <Text size="small">{gbp(item.unit_price_gbp * item.quantity)}</Text>
          </div>
        ))}
        <div className="flex justify-between border-t border-ui-border-base pt-2">
          <Text size="small">Goods</Text>
          <Text size="small">{gbp(cart.subtotal_gbp)}</Text>
        </div>
        <div className="flex justify-between">
          <Text size="small">UK shipping</Text>
          <Text size="small">{cart.shipping_gbp === 0 ? "Free" : gbp(cart.shipping_gbp)}</Text>
        </div>
        <div className="flex justify-between">
          <Text weight="plus">Original total</Text>
          <Text weight="plus">{gbp(cart.total_gbp)}</Text>
        </div>
        <div className="flex justify-between">
          <Text size="small">Total with 10% off</Text>
          <Text size="small">{gbp(cart.discount_10_gbp)}</Text>
        </div>
        <div className="flex justify-between">
          <Text size="small">Total with 20% off</Text>
          <Text size="small">{gbp(cart.discount_20_gbp)}</Text>
        </div>
        <div>
          <a href={cart.checkout_url} target="_blank" rel="noreferrer"><Button variant="secondary" size="small">Open Pondok checkout</Button></a>
        </div>
      </Container>

      <Container className="flex flex-col gap-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <Heading level="h2">Reminder sequence</Heading>
          {cart.next_step && !cart.recovered && !cart.unsubscribed ? (
            <Button size="small" disabled={!enabled || sending} onClick={() => send(cart.next_step || undefined)}>
              Send reminder {cart.next_step}
            </Button>
          ) : null}
        </div>
        {!enabled ? <Text size="small" className="text-ui-fg-muted">Manual send stays off until ABANDONED_CART_EMAILS_ENABLED=true.</Text> : null}
        {cart.timeline.map((step) => (
          <div key={step.step} className="flex items-center justify-between gap-x-3 border-b border-ui-border-base pb-2 last:border-0">
            <div>
              <Text size="small" weight="plus">{step.label}</Text>
              <Text size="xsmall" className="text-ui-fg-muted block">
                {step.status === "sent" ? `Sent ${when(step.sent_at)}` : step.status === "stopped" ? "Stopped" : `Due from ${when(step.due_at)}`}
              </Text>
              <Text size="xsmall" className="text-ui-fg-muted block">
                Stripe Payment Link: {step.stripe_status === "generated" ? "generated" : step.stripe_status === "fallback_checkout" ? "not generated · falls back to Pondok checkout" : "not generated yet"}
              </Text>
              {step.stripe_url ? <Text size="xsmall" className="text-ui-fg-muted block break-all">{step.stripe_url}</Text> : null}
            </div>
            <div className="flex items-center gap-x-2">
              <Badge size="2xsmall" color={step.status === "sent" ? "green" : step.status === "scheduled" ? "blue" : "grey"}>{step.status}</Badge>
              {cart.opted_in && !cart.recovered && !cart.unsubscribed && step.status !== "sent" ? (
                <Button size="small" variant="secondary" disabled={!enabled || sending} onClick={() => send(step.step)}>Send now</Button>
              ) : null}
              <Button size="small" variant="transparent" onClick={() => window.open(`/admin/abandoned-carts/preview/${step.step}`, "_blank")}>Preview</Button>
            </div>
          </div>
        ))}
      </Container>
    </div>
  )
}

export default AbandonedCartDetail

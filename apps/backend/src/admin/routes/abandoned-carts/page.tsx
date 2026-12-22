import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ShoppingBag } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Select, Table, Text } from "@medusajs/ui"
import { useEffect, useMemo, useState } from "react"

type Filter = "open" | "recovered" | "opted_in" | "all"

type Row = {
  id: string
  email: string
  customer_name: string | null
  items_count: number
  total_gbp: number
  opted_in: boolean
  reminder_step: number
  status: "recovered" | "unsubscribed" | "opted_out" | "open"
  created_at: string | null
  updated_at: string | null
}

type Payload = {
  summary: {
    captured_baskets: number
    opted_in: number
    recovered: number
    emails_sent: number
    recovery_rate: number | null
    recovered_revenue: number
  }
  email_sending: { enabled: boolean; stripe_configured: boolean; from: string; from_name: string }
  flow: { steps: Array<{ step: number; label: string; discount: number; sent: number }> }
  carts: Row[]
}

const gbp = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(n || 0)
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }) : "—"

const PREVIEWS = [
  { value: "1", label: "Preview: 1 hour · full price" },
  { value: "2", label: "Preview: 24 hours · 10% off" },
  { value: "3", label: "Preview: 72 hours · 20% off" },
]

const AbandonedCartsPage = () => {
  const [filter, setFilter] = useState<Filter>("all")
  const [days, setDays] = useState("90")
  const [preview, setPreview] = useState("1")
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    fetch(`/admin/abandoned-carts?filter=${filter}&days=${days}`, { credentials: "include", signal: controller.signal })
      .then(async (response) => {
        const json = await response.json()
        if (!response.ok) throw new Error(json.message || "Could not load abandoned carts.")
        setData(json)
        setError("")
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message)
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [filter, days])

  const ready = data?.email_sending.enabled ?? false
  const summary = data?.summary
  const previewSrc = useMemo(() => `/admin/abandoned-carts/preview/${preview}`, [preview])

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <Heading level="h1">Abandoned Carts</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Pondok Peptides baskets saved after the shopper opted in on pondokpeptides.com. Times are UK time.
            </Text>
          </div>
          {data ? <Badge color={ready ? "green" : "grey"}>{ready ? "Reminder emails: on" : "Reminder emails: off"}</Badge> : null}
        </div>
        <div className="grid grid-cols-2 divide-x lg:grid-cols-6">
          {[
            ["Captured baskets", summary ? String(summary.captured_baskets) : "—", "Saved after opt-in"],
            ["Opted in", summary ? String(summary.opted_in) : "—", "Eligible for reminders"],
            ["Recovered", summary ? String(summary.recovered) : "—", "Later placed a paid order"],
            ["Emails sent", summary ? String(summary.emails_sent) : "—", "Reminder steps recorded"],
            ["Recovery rate", summary ? (summary.recovery_rate == null ? "—" : `${summary.recovery_rate}%`) : "—", "Recovered after a reminder"],
            ["Recovered revenue", summary ? gbp(summary.recovered_revenue) : "—", "Basket value after reminder"],
          ].map(([label, value, hint]) => (
            <div key={label} className="flex flex-col gap-y-1 px-6 py-4">
              <Text size="small" leading="compact" className="text-ui-fg-subtle">{label}</Text>
              <Heading level="h2">{value}</Heading>
              <Text size="xsmall" className="text-ui-fg-muted">{hint}</Text>
            </div>
          ))}
        </div>
      </Container>

      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div>
            <Heading level="h2">Reminder email sequence</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Sent from {data?.email_sending.from_name || "Pondok Peptides"} &lt;{data?.email_sending.from || "info@pondokpeptides.com"}&gt;.
              Checkout stays on Wallid. Stripe Payment Links are created only on the server when a reminder is sent.
            </Text>
          </div>
          <div className="flex items-center gap-x-2">
            <div className="w-[260px]">
              <Select value={preview} onValueChange={setPreview}>
                <Select.Trigger><Select.Value /></Select.Trigger>
                <Select.Content>
                  {PREVIEWS.map((item) => <Select.Item key={item.value} value={item.value}>{item.label}</Select.Item>)}
                </Select.Content>
              </Select>
            </div>
            <Button size="small" variant="secondary" onClick={() => window.open(previewSrc, "_blank")}>Open preview</Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 px-6 py-4 md:grid-cols-3">
          {(data?.flow.steps || PREVIEWS.map((item, i) => ({ step: i + 1, label: item.label, discount: i === 0 ? 0 : i === 1 ? 10 : 20, sent: 0 }))).map((step) => (
            <div key={step.step} className="bg-ui-bg-subtle flex flex-col gap-y-1 rounded-lg px-4 py-3">
              <Text size="xsmall" className="text-ui-fg-muted">Reminder {step.step}</Text>
              <Text size="small" weight="plus">{step.label}</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">{step.sent} sent</Text>
            </div>
          ))}
        </div>
        <div className="px-6 py-4">
          <iframe title="Pondok Peptides reminder preview" src={previewSrc} className="h-[640px] w-full rounded-md border border-ui-border-base bg-white" />
        </div>
      </Container>

      {data && !ready ? (
        <Container className="py-3">
          <Text size="small" className="text-ui-fg-subtle">
            Automatic reminder emails are not switched on. Baskets are still tracked below. Sending stays off until ABANDONED_CART_EMAILS_ENABLED=true.
          </Text>
        </Container>
      ) : null}

      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-x-2">
            <div className="w-[200px]">
              <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                <Select.Trigger><Select.Value /></Select.Trigger>
                <Select.Content>
                  <Select.Item value="all">All baskets</Select.Item>
                  <Select.Item value="open">Open</Select.Item>
                  <Select.Item value="opted_in">Opted in</Select.Item>
                  <Select.Item value="recovered">Recovered</Select.Item>
                </Select.Content>
              </Select>
            </div>
            <div className="w-[150px]">
              <Select value={days} onValueChange={setDays}>
                <Select.Trigger><Select.Value /></Select.Trigger>
                <Select.Content>
                  <Select.Item value="30">Last 30 days</Select.Item>
                  <Select.Item value="90">Last 90 days</Select.Item>
                  <Select.Item value="365">Last year</Select.Item>
                </Select.Content>
              </Select>
            </div>
          </div>
        </div>

        {error ? (
          <div className="px-6 py-6"><Text className="text-ui-fg-error">{error}</Text></div>
        ) : loading ? (
          <div className="px-6 py-6"><Text className="text-ui-fg-subtle">Loading…</Text></div>
        ) : !data?.carts.length ? (
          <div className="px-6 py-10 text-center"><Text className="text-ui-fg-subtle">No baskets match this view.</Text></div>
        ) : (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Updated</Table.HeaderCell>
                <Table.HeaderCell>Customer</Table.HeaderCell>
                <Table.HeaderCell>Items</Table.HeaderCell>
                <Table.HeaderCell className="text-right">Value</Table.HeaderCell>
                <Table.HeaderCell>Opt-in</Table.HeaderCell>
                <Table.HeaderCell>Reminder</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {data.carts.map((cart) => (
                <Table.Row key={cart.id} className="cursor-pointer" onClick={() => { window.location.href = `/app/abandoned-carts/${cart.id}` }}>
                  <Table.Cell>
                    <div className="flex flex-col">
                      <span>{when(cart.updated_at)}</span>
                      <Text size="xsmall" className="text-ui-fg-muted">Created {when(cart.created_at)}</Text>
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="flex flex-col">
                      <Text size="small" weight="plus">{cart.customer_name || cart.email}</Text>
                      {cart.customer_name ? <Text size="xsmall" className="text-ui-fg-muted">{cart.email}</Text> : null}
                    </div>
                  </Table.Cell>
                  <Table.Cell>{cart.items_count}</Table.Cell>
                  <Table.Cell className="text-right">{gbp(cart.total_gbp)}</Table.Cell>
                  <Table.Cell>{cart.opted_in ? "Opted in" : "No"}</Table.Cell>
                  <Table.Cell>{cart.reminder_step ? `Step ${cart.reminder_step} sent` : "None yet"}</Table.Cell>
                  <Table.Cell>
                    {cart.status === "recovered" ? <Badge color="green" size="2xsmall">Recovered</Badge>
                      : cart.status === "unsubscribed" ? <Badge color="grey" size="2xsmall">Unsubscribed</Badge>
                      : cart.status === "opted_out" ? <Badge color="grey" size="2xsmall">Opted out</Badge>
                      : <Badge color="orange" size="2xsmall">Open</Badge>}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Abandoned Carts", icon: ShoppingBag })
export default AbandonedCartsPage

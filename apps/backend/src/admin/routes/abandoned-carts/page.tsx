import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ShoppingCart } from "@medusajs/icons"
import { Button, Container, Heading, Table, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"

type CartRow = {
  id: string
  email: string
  customer_name?: string | null
  total_gbp: number
  opted_in_at?: string | null
  recovered_at?: string | null
  unsubscribed_at?: string | null
  step1_sent_at?: string | null
  step2_sent_at?: string | null
  step3_sent_at?: string | null
}

const AbandonedCartsPage = () => {
  const [rows, setRows] = useState<CartRow[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    fetch("/admin/abandoned-carts", { credentials: "include" })
      .then(async (response) => {
        const json = await response.json()
        if (!response.ok) throw new Error(json.message || "Could not load abandoned carts.")
        setRows(json.abandoned_carts || [])
      })
      .catch((err: Error) => setError(err.message))
  }, [])

  return (
    <div className="flex flex-col gap-y-4">
      <Container className="px-6 py-4">
        <Heading level="h1">Abandoned carts</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Pondok Peptides basket reminders. Sending stays off until ABANDONED_CART_EMAILS_ENABLED=true.
        </Text>
        <div className="mt-4 flex gap-2">
          <Button size="small" variant="secondary" onClick={() => window.open("/admin/abandoned-carts/preview?step=1", "_blank")}>
            Preview email 1
          </Button>
          <Button size="small" variant="secondary" onClick={() => window.open("/admin/abandoned-carts/preview?step=2", "_blank")}>
            Preview email 2
          </Button>
          <Button size="small" variant="secondary" onClick={() => window.open("/admin/abandoned-carts/preview?step=3", "_blank")}>
            Preview email 3
          </Button>
        </div>
      </Container>
      <Container className="px-6 py-4">
        {error && <Text className="text-ui-fg-error">{error}</Text>}
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Email</Table.HeaderCell>
              <Table.HeaderCell>Name</Table.HeaderCell>
              <Table.HeaderCell>Total</Table.HeaderCell>
              <Table.HeaderCell>Opted in</Table.HeaderCell>
              <Table.HeaderCell>Status</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row) => (
              <Table.Row key={row.id}>
                <Table.Cell>{row.email}</Table.Cell>
                <Table.Cell>{row.customer_name || "—"}</Table.Cell>
                <Table.Cell>£{Number(row.total_gbp).toFixed(2)}</Table.Cell>
                <Table.Cell>{row.opted_in_at ? new Date(row.opted_in_at).toLocaleString("en-GB") : "No"}</Table.Cell>
                <Table.Cell>
                  {row.recovered_at
                    ? "Recovered"
                    : row.unsubscribed_at
                      ? "Unsubscribed"
                      : row.step3_sent_at
                        ? "Step 3 sent"
                        : row.step2_sent_at
                          ? "Step 2 sent"
                          : row.step1_sent_at
                            ? "Step 1 sent"
                            : "Waiting"}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Abandoned carts",
  icon: ShoppingCart,
})

export default AbandonedCartsPage

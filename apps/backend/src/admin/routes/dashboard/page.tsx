import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ChartBar } from "@medusajs/icons"
import { Container, Heading, Text } from "@medusajs/ui"
import { TrafficPanel } from "./traffic-panel"

const DashboardPage = () => {
  return (
    <div className="flex flex-col gap-y-4">
      <Container className="px-6 py-4">
        <Heading level="h1">Dashboard</Heading>
        <Text size="small" className="text-ui-fg-subtle">Pondok Peptides</Text>
      </Container>
      <TrafficPanel />
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Dashboard",
  icon: ChartBar,
})

export default DashboardPage

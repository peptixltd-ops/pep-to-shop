import { MedusaService } from "@medusajs/framework/utils"
import AbandonedCart from "./models/abandoned-cart"

class AbandonedCartModuleService extends MedusaService({
  AbandonedCart,
}) {}

export default AbandonedCartModuleService

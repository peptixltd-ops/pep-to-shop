import { NextResponse } from "next/server";
import { medusa } from "@/lib/medusa-cart";

export const dynamic = "force-dynamic";

/** Same-origin capture. Forwards a consented basket snapshot to Medusa. */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const result = await medusa("/store/abandoned-carts", {
      method: "POST",
      body: JSON.stringify(body),
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ ok: true, captured: false });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { medusa } from "@/lib/medusa-cart";

export const dynamic = "force-dynamic";

async function forward(token: string, method: "GET" | "POST") {
  const path =
    method === "GET"
      ? `/store/abandoned-carts/unsubscribe?token=${encodeURIComponent(token)}`
      : "/store/abandoned-carts/unsubscribe";
  return medusa(path, {
    method,
    body: method === "POST" ? JSON.stringify({ token }) : undefined,
  });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  if (!token) return NextResponse.json({ valid: false, error: "Missing unsubscribe token." }, { status: 400 });
  try {
    const result = await forward(token, "GET");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid or expired link.";
    return NextResponse.json({ valid: false, error: message }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const token = String(body.token || "");
  if (!token) return NextResponse.json({ error: "Missing unsubscribe token." }, { status: 400 });
  try {
    const result = await forward(token, "POST");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to unsubscribe.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

import { NextRequest } from "next/server";
import { clampAmount, getRates, isCurrency, isMode } from "@/lib/rates";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const from = params.get("from");
  if (!isCurrency(from)) {
    return Response.json({ error: "Use from=GBP, from=USD or from=CAD." }, { status: 400 });
  }
  const modeParam = params.get("mode") ?? "send";
  if (!isMode(modeParam)) {
    return Response.json({ error: "Use mode=send or mode=receive." }, { status: 400 });
  }
  const amount = clampAmount(Number(params.get("amount")), modeParam);
  const data = await getRates(from, modeParam, amount);
  return Response.json(data, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" },
  });
}

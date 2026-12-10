import { NextResponse } from "next/server";
import { checkStorageHealth } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await checkStorageHealth();
  return NextResponse.json(health, {
    status: health.dbOk ? 200 : 500,
  });
}

import { NextResponse } from "next/server";
import { getCurrentUser, setLockCookie } from "@/lib/auth";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  await setLockCookie(true);
  return NextResponse.json({ locked: true });
}

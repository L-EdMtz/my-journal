import { NextResponse } from "next/server";
import { findUserRecoveryInfoByUsername } from "@/lib/repo";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const username =
      typeof body.username === "string" ? body.username.trim().toLowerCase() : "";

    if (!username) {
      return NextResponse.json(
        { error: "Ingresa tu nombre de usuario." },
        { status: 400 }
      );
    }

    const info = await findUserRecoveryInfoByUsername(username);
    if (!info) {
      return NextResponse.json(
        { error: "No encontramos una cuenta con ese usuario." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      username: info.username,
      displayName: info.displayName,
      hasRecoveryCode: Boolean(info.recoveryCodeHash),
      securityQuestion:
        info.securityQuestion && info.securityAnswerHash
          ? info.securityQuestion
          : null,
    });
  } catch (error) {
    console.error("Recovery lookup error:", error);
    return NextResponse.json(
      { error: "No se pudo consultar la cuenta." },
      { status: 500 }
    );
  }
}

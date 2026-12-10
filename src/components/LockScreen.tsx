"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Lock, LogOut, Unlock } from "lucide-react";
import type { AuthUser } from "@/lib/auth";

interface LockScreenProps {
  user: AuthUser;
  onUnlock: () => void;
  onLogout: () => void;
}

export default function LockScreen({
  user,
  onUnlock,
  onLogout,
}: LockScreenProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password || checking) return;
    setError(null);
    setChecking(true);

    try {
      const res = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Contraseña incorrecta.");
        setChecking(false);
        return;
      }

      setPassword("");
      onUnlock();
    } catch {
      setError("No se pudo verificar tu contraseña.");
      setChecking(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 desk-surface flex items-center justify-center p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="Cuaderno bloqueado"
    >
      <div className="w-full max-w-sm">
        <div
          className="paper-sheet rounded-r-2xl rounded-l-md overflow-hidden"
          style={{ borderLeft: "6px solid var(--accent)" }}
        >
          <div className="p-7 sm:p-8 relative">
            <div
              className="pointer-events-none absolute inset-3 rounded-lg border border-dashed opacity-50"
              style={{ borderColor: "var(--rule-color)" }}
            />

            <div className="relative z-10 text-center">
              <div
                className="mx-auto mb-4 w-12 h-12 rounded-full flex items-center justify-center border"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  borderColor: "var(--rule-color)",
                  color: "var(--accent)",
                }}
              >
                <Lock className="w-5 h-5" />
              </div>

              <h2
                className="font-serif-paper text-2xl font-medium"
                style={{ color: "var(--ink-primary)" }}
              >
                Cuaderno cerrado
              </h2>
              <p
                className="mt-1 text-sm font-serif-paper italic"
                style={{ color: "var(--ink-secondary)" }}
              >
                {user.displayName} (@{user.username})
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-3.5 text-left">
                <div>
                  <label
                    htmlFor="unlock-password"
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    Tu contraseña para volver a abrir
                  </label>
                  <div className="relative">
                    <input
                      ref={inputRef}
                      id="unlock-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Ingresa tu contraseña"
                      className="w-full pl-3.5 pr-11 py-2.5 text-base sm:text-sm rounded-lg border outline-none"
                      style={{
                        backgroundColor: "var(--paper-bg)",
                        borderColor: "var(--rule-color)",
                        color: "var(--ink-primary)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={
                        showPassword
                          ? "Ocultar contraseña"
                          : "Mostrar contraseña"
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded cursor-pointer"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="text-xs px-3 py-2 rounded-lg border"
                    style={{
                      backgroundColor: "rgba(180, 62, 50, 0.08)",
                      borderColor: "rgba(180, 62, 50, 0.25)",
                      color: "#9A342A",
                    }}
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={checking}
                  className="w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Unlock className="w-4 h-4" />
                  {checking ? "Abriendo..." : "Desbloquear cuaderno"}
                </button>
              </form>

              <button
                type="button"
                onClick={onLogout}
                className="mt-5 inline-flex items-center gap-1.5 text-xs py-1.5 px-3 rounded-md cursor-pointer hover:opacity-80"
                style={{ color: "var(--ink-muted)" }}
              >
                <LogOut className="w-3.5 h-3.5" />
                Cambiar de cuenta
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

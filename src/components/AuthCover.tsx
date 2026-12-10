"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Eye, EyeOff, Feather, Lock, User } from "lucide-react";

type AuthMode = "login" | "register";

export default function AuthCover() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { username, password }
          : { username, displayName, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Ocurrió un error. Intenta de nuevo.");
        setSubmitting(false);
        return;
      }

      router.refresh();
    } catch {
      setError("No se pudo conectar con el servidor local.");
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-dvh flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-md">
        {/* Notebook cover card */}
        <div
          className="paper-sheet rounded-r-2xl rounded-l-md overflow-hidden"
          style={{
            borderLeft: "6px solid var(--accent)",
          }}
        >
          {/* Inner subtle stitched frame */}
          <div className="p-7 sm:p-9 relative">
            <div
              className="pointer-events-none absolute inset-3 rounded-lg border border-dashed opacity-50"
              style={{ borderColor: "var(--rule-color)" }}
            />

            <div className="relative z-10">
              {/* Emblem & Title */}
              <div className="text-center mb-7">
                <div
                  className="mx-auto mb-3.5 w-12 h-12 rounded-full flex items-center justify-center border"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--rule-color)",
                    color: "var(--accent)",
                  }}
                >
                  <Feather className="w-5 h-5" />
                </div>
                <h1
                  className="font-serif-paper text-3xl font-medium tracking-tight"
                  style={{ color: "var(--ink-primary)" }}
                >
                  Mi Cuaderno
                </h1>
                <p
                  className="mt-1.5 text-sm font-serif-paper italic"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Un espacio tranquilo y privado para tus días
                </p>
              </div>

              {/* Mode Switcher */}
              <div
                className="grid grid-cols-2 p-1 rounded-lg mb-6 border"
                style={{
                  backgroundColor: "var(--paper-sidebar)",
                  borderColor: "var(--rule-color)",
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError(null);
                  }}
                  className="py-2 text-xs font-medium rounded-md transition-all cursor-pointer"
                  style={
                    mode === "login"
                      ? {
                          backgroundColor: "var(--paper-bg)",
                          color: "var(--ink-primary)",
                          boxShadow: "0 1px 3px rgba(45, 34, 22, 0.08)",
                        }
                      : { color: "var(--ink-secondary)" }
                  }
                >
                  Abrir mi diario
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setError(null);
                  }}
                  className="py-2 text-xs font-medium rounded-md transition-all cursor-pointer"
                  style={
                    mode === "register"
                      ? {
                          backgroundColor: "var(--paper-bg)",
                          color: "var(--ink-primary)",
                          boxShadow: "0 1px 3px rgba(45, 34, 22, 0.08)",
                        }
                      : { color: "var(--ink-secondary)" }
                  }
                >
                  Crear cuenta nueva
                </button>
              </div>

              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="username"
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    Usuario
                  </label>
                  <div className="relative">
                    <User
                      className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                      style={{ color: "var(--ink-muted)" }}
                    />
                    <input
                      id="username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ej. ana.gomez"
                      className="w-full pl-9 pr-3 py-2.5 text-base sm:text-sm rounded-lg border outline-none transition-colors"
                      style={{
                        backgroundColor: "var(--paper-bg)",
                        borderColor: "var(--rule-color)",
                        color: "var(--ink-primary)",
                      }}
                    />
                  </div>
                </div>

                {mode === "register" && (
                  <div>
                    <label
                      htmlFor="displayName"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      ¿Cómo quieres que aparezca tu nombre?{" "}
                      <span style={{ color: "var(--ink-muted)" }}>
                        (opcional)
                      </span>
                    </label>
                    <div className="relative">
                      <BookOpen
                        className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                        style={{ color: "var(--ink-muted)" }}
                      />
                      <input
                        id="displayName"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="ej. Ana"
                        className="w-full pl-9 pr-3 py-2.5 text-base sm:text-sm rounded-lg border outline-none transition-colors"
                        style={{
                          backgroundColor: "var(--paper-bg)",
                          borderColor: "var(--rule-color)",
                          color: "var(--ink-primary)",
                        }}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="password"
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    Contraseña
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                      style={{ color: "var(--ink-muted)" }}
                    />
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full pl-9 pr-10 py-2.5 text-base sm:text-sm rounded-lg border outline-none transition-colors"
                      style={{
                        backgroundColor: "var(--paper-bg)",
                        borderColor: "var(--rule-color)",
                        color: "var(--ink-primary)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? "Ocultar contraseña"
                          : "Mostrar contraseña"
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded cursor-pointer"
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
                  <div
                    role="alert"
                    className="text-xs px-3 py-2.5 rounded-lg border"
                    style={{
                      backgroundColor: "rgba(180, 62, 50, 0.08)",
                      borderColor: "rgba(180, 62, 50, 0.25)",
                      color: "#9A342A",
                    }}
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white transition-opacity cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  {submitting
                    ? "Abriendo cuaderno..."
                    : mode === "login"
                      ? "Entrar a mi cuaderno"
                      : "Crear mi cuaderno privado"}
                </button>
              </form>

              <p
                className="mt-6 text-center text-[11px] leading-relaxed"
                style={{ color: "var(--ink-muted)" }}
              >
                Cada cuenta mantiene sus páginas y fotos completamente privadas
                y separadas.
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

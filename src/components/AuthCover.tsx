"use client";

import { FormEvent, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  Feather,
  HelpCircle,
  KeyRound,
  Lock,
  ShieldCheck,
  User,
} from "lucide-react";

type AuthMode = "login" | "register" | "recover";

const PRESET_QUESTIONS = [
  "¿Cómo se llamaba tu primera mascota?",
  "¿En qué ciudad naciste?",
  "¿Cuál es tu libro o película favorita?",
  "¿Cuál era tu apodo de la infancia?",
];

interface LookupResult {
  username: string;
  displayName: string;
  hasRecoveryCode: boolean;
  securityQuestion: string | null;
}

export default function AuthCover() {
  const [mode, setMode] = useState<AuthMode>("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Optional security question on registration
  const [securityQuestion, setSecurityQuestion] = useState("");
  const [securityAnswer, setSecurityAnswer] = useState("");

  // Recovery flow state
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [recoveryMethod, setRecoveryMethod] = useState<"code" | "question">(
    "code"
  );
  const [recoverySecret, setRecoverySecret] = useState("");
  const [newPassword, setNewPassword] = useState("");

  // Post-register / post-reset recovery code screen
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setLookup(null);
    setRecoverySecret("");
    setNewPassword("");
  }

  async function handleLoginOrRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { username, password }
          : {
              username,
              displayName,
              password,
              securityQuestion: securityQuestion.trim() || undefined,
              securityAnswer: securityAnswer.trim() || undefined,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(
          data.error || `Error del servidor (${res.status}). Intenta de nuevo.`
        );
        setSubmitting(false);
        return;
      }

      if (mode === "register" && data.recoveryCode) {
        setIssuedCode(String(data.recoveryCode));
        setSubmitting(false);
        return;
      }

      window.location.assign("/");
    } catch {
      setError("No se pudo conectar con el servidor.");
      setSubmitting(false);
    }
  }

  async function handleLookupUser(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/recover/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "No encontramos esa cuenta.");
        setSubmitting(false);
        return;
      }

      const result: LookupResult = data;
      setLookup(result);
      if (!result.hasRecoveryCode && result.securityQuestion) {
        setRecoveryMethod("question");
      } else {
        setRecoveryMethod("code");
      }
      setSubmitting(false);
    } catch {
      setError("No se pudo conectar con el servidor.");
      setSubmitting(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!lookup) return;
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/recover/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: lookup.username,
          method: recoveryMethod,
          secret: recoverySecret,
          newPassword,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "No se pudo restablecer la contraseña.");
        setSubmitting(false);
        return;
      }

      if (data.newRecoveryCode) {
        setIssuedCode(String(data.newRecoveryCode));
        setSubmitting(false);
        return;
      }

      window.location.assign("/");
    } catch {
      setError("No se pudo conectar con el servidor.");
      setSubmitting(false);
    }
  }

  async function copyIssuedCode() {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  // Screen shown right after creating account or resetting password
  if (issuedCode) {
    return (
      <main className="min-h-dvh flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md">
          <div
            className="paper-sheet rounded-r-2xl rounded-l-md overflow-hidden"
            style={{ borderLeft: "6px solid var(--accent)" }}
          >
            <div className="p-7 sm:p-9 text-center">
              <div
                className="mx-auto mb-3.5 w-12 h-12 rounded-full flex items-center justify-center border"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  borderColor: "var(--rule-color)",
                  color: "var(--accent)",
                }}
              >
                <ShieldCheck className="w-5 h-5" />
              </div>

              <h1
                className="font-serif-paper text-2xl font-medium"
                style={{ color: "var(--ink-primary)" }}
              >
                Guarda tu código de recuperación
              </h1>
              <p
                className="mt-2 text-xs leading-relaxed"
                style={{ color: "var(--ink-secondary)" }}
              >
                Si algún día olvidas tu contraseña, podrás recuperar tu cuaderno
                usando este código único. Anótalo o guárdalo en un lugar seguro:
              </p>

              <div
                className="mt-5 p-4 rounded-xl border flex items-center justify-between gap-2"
                style={{
                  backgroundColor: "var(--paper-sidebar)",
                  borderColor: "var(--rule-color)",
                }}
              >
                <code
                  className="text-lg sm:text-xl font-mono font-semibold tracking-wider select-all"
                  style={{ color: "var(--ink-primary)" }}
                >
                  {issuedCode}
                </code>
                <button
                  type="button"
                  onClick={() => void copyIssuedCode()}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 cursor-pointer shrink-0"
                  style={{
                    backgroundColor: "var(--paper-bg)",
                    borderColor: "var(--rule-color)",
                    color: "var(--accent)",
                  }}
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => window.location.assign("/")}
                className="mt-6 w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white cursor-pointer"
                style={{ backgroundColor: "var(--accent)" }}
              >
                Ya lo guardé, abrir mi cuaderno
              </button>
            </div>
          </div>
        </div>
      </main>
    );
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
          <div className="p-7 sm:p-9 relative">
            <div
              className="pointer-events-none absolute inset-3 rounded-lg border border-dashed opacity-50"
              style={{ borderColor: "var(--rule-color)" }}
            />

            <div className="relative z-10">
              {/* Emblem & Title */}
              <div className="text-center mb-6">
                <div
                  className="mx-auto mb-3.5 w-12 h-12 rounded-full flex items-center justify-center border"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--rule-color)",
                    color: "var(--accent)",
                  }}
                >
                  {mode === "recover" ? (
                    <KeyRound className="w-5 h-5" />
                  ) : (
                    <Feather className="w-5 h-5" />
                  )}
                </div>
                <h1
                  className="font-serif-paper text-3xl font-medium tracking-tight"
                  style={{ color: "var(--ink-primary)" }}
                >
                  {mode === "recover" ? "Recuperar acceso" : "Mi Cuaderno"}
                </h1>
                <p
                  className="mt-1.5 text-sm font-serif-paper italic"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  {mode === "recover"
                    ? "Restablece tu contraseña sin perder tus páginas"
                    : "Un espacio tranquilo y privado para tus días"}
                </p>
              </div>

              {mode !== "recover" ? (
                <>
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
                      onClick={() => switchMode("login")}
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
                      onClick={() => switchMode("register")}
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

                  {/* Login / Register Form */}
                  <form onSubmit={handleLoginOrRegister} className="space-y-4">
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
                          Nombre para mostrar{" "}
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
                            mode === "login"
                              ? "current-password"
                              : "new-password"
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

                    {mode === "register" && (
                      <div
                        className="p-3 rounded-xl border space-y-2.5"
                        style={{
                          backgroundColor: "var(--paper-sidebar)",
                          borderColor: "var(--rule-color)",
                        }}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-medium">
                          <HelpCircle
                            className="w-3.5 h-3.5"
                            style={{ color: "var(--accent)" }}
                          />
                          <span style={{ color: "var(--ink-secondary)" }}>
                            Pregunta de seguridad{" "}
                            <span style={{ color: "var(--ink-muted)" }}>
                              (opcional, útil si olvidas tu clave)
                            </span>
                          </span>
                        </div>
                        <select
                          value={securityQuestion}
                          onChange={(e) => setSecurityQuestion(e.target.value)}
                          aria-label="Pregunta de seguridad"
                          className="w-full px-3 py-2 text-base sm:text-xs rounded-lg border outline-none"
                          style={{
                            backgroundColor: "var(--paper-bg)",
                            borderColor: "var(--rule-color)",
                            color: "var(--ink-primary)",
                          }}
                        >
                          <option value="">Ninguna por ahora</option>
                          {PRESET_QUESTIONS.map((q) => (
                            <option key={q} value={q}>
                              {q}
                            </option>
                          ))}
                        </select>
                        {securityQuestion && (
                          <input
                            type="text"
                            value={securityAnswer}
                            onChange={(e) => setSecurityAnswer(e.target.value)}
                            placeholder="Tu respuesta secreta"
                            required
                            className="w-full px-3 py-2 text-base sm:text-xs rounded-lg border outline-none"
                            style={{
                              backgroundColor: "var(--paper-bg)",
                              borderColor: "var(--rule-color)",
                              color: "var(--ink-primary)",
                            }}
                          />
                        )}
                      </div>
                    )}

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

                    {mode === "login" && (
                      <div className="text-center pt-1">
                        <button
                          type="button"
                          onClick={() => switchMode("recover")}
                          className="text-xs underline underline-offset-4 cursor-pointer hover:opacity-80"
                          style={{ color: "var(--ink-secondary)" }}
                        >
                          ¿Olvidaste tu contraseña?
                        </button>
                      </div>
                    )}
                  </form>
                </>
              ) : !lookup ? (
                /* Recovery Step 1: Lookup username */
                <form onSubmit={handleLookupUser} className="space-y-4">
                  <div>
                    <label
                      htmlFor="recover-username"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      ¿Cuál es tu usuario?
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                        style={{ color: "var(--ink-muted)" }}
                      />
                      <input
                        id="recover-username"
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="ej. ana.gomez"
                        className="w-full pl-9 pr-3 py-2.5 text-base sm:text-sm rounded-lg border outline-none"
                        style={{
                          backgroundColor: "var(--paper-bg)",
                          borderColor: "var(--rule-color)",
                          color: "var(--ink-primary)",
                        }}
                      />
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
                    className="w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    {submitting ? "Buscando cuenta..." : "Continuar"}
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="w-full py-2 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Volver a iniciar sesión
                  </button>
                </form>
              ) : (
                /* Recovery Step 2: Verify code or security question */
                <form onSubmit={handleResetPassword} className="space-y-4">
                  <div
                    className="p-3 rounded-lg border text-xs"
                    style={{
                      backgroundColor: "var(--paper-sidebar)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    Recuperando cuenta de{" "}
                    <strong style={{ color: "var(--ink-primary)" }}>
                      {lookup.displayName}
                    </strong>{" "}
                    (@{lookup.username})
                  </div>

                  {!lookup.hasRecoveryCode && !lookup.securityQuestion ? (
                    <div
                      className="text-xs p-3.5 rounded-lg border leading-relaxed"
                      style={{
                        backgroundColor: "rgba(180, 62, 50, 0.06)",
                        borderColor: "rgba(180, 62, 50, 0.22)",
                        color: "var(--ink-primary)",
                      }}
                    >
                      Esta cuenta aún no tiene código ni pregunta de seguridad
                      configurada. Pide a un <strong>administrador</strong> que
                      restablezca tu contraseña desde el panel de{" "}
                      <em>Gestionar usuarios</em>.
                    </div>
                  ) : (
                    <>
                      {lookup.hasRecoveryCode && lookup.securityQuestion && (
                        <div
                          className="grid grid-cols-2 p-1 rounded-lg border"
                          style={{
                            backgroundColor: "var(--paper-sidebar)",
                            borderColor: "var(--rule-color)",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setRecoveryMethod("code");
                              setRecoverySecret("");
                              setError(null);
                            }}
                            className="py-1.5 text-xs font-medium rounded-md cursor-pointer"
                            style={
                              recoveryMethod === "code"
                                ? {
                                    backgroundColor: "var(--paper-bg)",
                                    color: "var(--ink-primary)",
                                  }
                                : { color: "var(--ink-secondary)" }
                            }
                          >
                            Código único
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRecoveryMethod("question");
                              setRecoverySecret("");
                              setError(null);
                            }}
                            className="py-1.5 text-xs font-medium rounded-md cursor-pointer"
                            style={
                              recoveryMethod === "question"
                                ? {
                                    backgroundColor: "var(--paper-bg)",
                                    color: "var(--ink-primary)",
                                  }
                                : { color: "var(--ink-secondary)" }
                            }
                          >
                            Pregunta secreta
                          </button>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="recovery-secret"
                          className="block text-xs font-medium mb-1.5"
                          style={{ color: "var(--ink-secondary)" }}
                        >
                          {recoveryMethod === "code"
                            ? "Código de recuperación (XXXX-XXXX-XXXX)"
                            : lookup.securityQuestion}
                        </label>
                        <input
                          id="recovery-secret"
                          type="text"
                          required
                          value={recoverySecret}
                          onChange={(e) => setRecoverySecret(e.target.value)}
                          placeholder={
                            recoveryMethod === "code"
                              ? "Ej. K7M9-P2QX-48RT"
                              : "Escribe tu respuesta"
                          }
                          className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-lg border outline-none"
                          style={{
                            backgroundColor: "var(--paper-bg)",
                            borderColor: "var(--rule-color)",
                            color: "var(--ink-primary)",
                          }}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="new-password"
                          className="block text-xs font-medium mb-1.5"
                          style={{ color: "var(--ink-secondary)" }}
                        >
                          Nueva contraseña
                        </label>
                        <input
                          id="new-password"
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Mínimo 6 caracteres"
                          className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-lg border outline-none"
                          style={{
                            backgroundColor: "var(--paper-bg)",
                            borderColor: "var(--rule-color)",
                            color: "var(--ink-primary)",
                          }}
                        />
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
                        className="w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-60"
                        style={{ backgroundColor: "var(--accent)" }}
                      >
                        {submitting
                          ? "Actualizando..."
                          : "Cambiar contraseña y entrar"}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="w-full py-2 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Volver a iniciar sesión
                  </button>
                </form>
              )}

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

"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { AuthUser, UserRole } from "@/lib/auth";
import type { AdminUserSummary } from "@/lib/repo";

interface AccountModalProps {
  user: AuthUser;
  onClose: () => void;
  onDisplayNameUpdated: (nextName: string) => void;
}

const PRESET_QUESTIONS = [
  "¿Cómo se llamaba tu primera mascota?",
  "¿En qué ciudad naciste?",
  "¿Cuál es tu libro o película favorita?",
  "¿Cuál era tu apodo de la infancia?",
];

export default function AccountModal({
  user,
  onClose,
  onDisplayNameUpdated,
}: AccountModalProps) {
  const isAdmin = user.role === "admin";
  const [tab, setTab] = useState<"account" | "users">("account");

  // My Account state
  const [displayName, setDisplayName] = useState(user.displayName);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [securityQuestion, setSecurityQuestion] = useState("");
  const [securityAnswer, setSecurityAnswer] = useState("");
  const [hasRecoveryCode, setHasRecoveryCode] = useState(false);
  const [freshCode, setFreshCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  const [accountErr, setAccountErr] = useState<string | null>(null);
  const [busyAccount, setBusyAccount] = useState(false);

  // Admin Users state
  const [usersList, setUsersList] = useState<AdminUserSummary[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newUserDisplay, setNewUserDisplay] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>("user");
  const [adminMsg, setAdminMsg] = useState<string | null>(null);
  const [adminErr, setAdminErr] = useState<string | null>(null);
  const [adminGeneratedCode, setAdminGeneratedCode] = useState<{
    username: string;
    code: string;
  } | null>(null);

  // Per-user inline actions
  const [resetTargetId, setResetTargetId] = useState<number | null>(null);
  const [resetPassValue, setResetPassValue] = useState("");
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/account")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.security) {
          setHasRecoveryCode(Boolean(data.security.hasRecoveryCode));
          setSecurityQuestion(data.security.securityQuestion || "");
        }
      })
      .catch(() => {});
  }, []);

  async function loadAdminUsers() {
    if (!isAdmin) return;
    setLoadingUsers(true);
    setAdminErr(null);
    try {
      const res = await fetch("/api/admin/users");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAdminErr(data.error || "No se pudo cargar la lista de usuarios.");
        return;
      }
      setUsersList(data.users ?? []);
    } catch {
      setAdminErr("Error de conexión al cargar usuarios.");
    } finally {
      setLoadingUsers(false);
    }
  }

  useEffect(() => {
    if (tab === "users" && isAdmin) {
      void loadAdminUsers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, isAdmin]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setAccountMsg(null);
    setAccountErr(null);
    setBusyAccount(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "profile", displayName }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAccountErr(data.error || "No se pudo guardar el nombre.");
      } else {
        onDisplayNameUpdated(data.displayName);
        setAccountMsg("Nombre actualizado.");
      }
    } finally {
      setBusyAccount(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setAccountMsg(null);
    setAccountErr(null);
    setBusyAccount(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "password",
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAccountErr(data.error || "No se pudo cambiar la contraseña.");
      } else {
        setCurrentPassword("");
        setNewPassword("");
        setAccountMsg("Contraseña actualizada correctamente.");
      }
    } finally {
      setBusyAccount(false);
    }
  }

  async function handleRegenerateOwnCode() {
    setAccountMsg(null);
    setAccountErr(null);
    setBusyAccount(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "regenerate_code" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAccountErr(data.error || "No se pudo generar el código.");
      } else {
        setFreshCode(data.recoveryCode);
        setHasRecoveryCode(true);
        setAccountMsg("Nuevo código generado. Guárdalo en un lugar seguro.");
      }
    } finally {
      setBusyAccount(false);
    }
  }

  async function handleSaveSecurityQuestion(e: FormEvent) {
    e.preventDefault();
    setAccountMsg(null);
    setAccountErr(null);
    setBusyAccount(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "security_question",
          securityQuestion,
          securityAnswer,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAccountErr(data.error || "No se pudo guardar la pregunta.");
      } else {
        setSecurityAnswer("");
        setAccountMsg(
          securityQuestion
            ? "Pregunta de seguridad guardada."
            : "Pregunta de seguridad desactivada."
        );
      }
    } finally {
      setBusyAccount(false);
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setAdminMsg(null);
    setAdminErr(null);
    setAdminGeneratedCode(null);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          displayName: newUserDisplay,
          password: newUserPass,
          role: newUserRole,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAdminErr(data.error || "No se pudo crear el usuario.");
        return;
      }

      setUsersList((prev) => [...prev, data.user]);
      if (data.recoveryCode) {
        setAdminGeneratedCode({
          username: data.user.username,
          code: data.recoveryCode,
        });
      }
      setNewUsername("");
      setNewUserDisplay("");
      setNewUserPass("");
      setNewUserRole("user");
      setAdminMsg(`Usuario @${data.user.username} creado.`);
    } catch {
      setAdminErr("Error de conexión.");
    }
  }

  async function handleAdminResetPassword(target: AdminUserSummary) {
    setAdminMsg(null);
    setAdminErr(null);
    const res = await fetch(`/api/admin/users/${target.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reset_password",
        newPassword: resetPassValue,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAdminErr(data.error || "No se pudo restablecer la contraseña.");
      return;
    }
    setResetTargetId(null);
    setResetPassValue("");
    setAdminMsg(`Contraseña de @${target.username} restablecida.`);
  }

  async function handleAdminNewCode(target: AdminUserSummary) {
    setAdminMsg(null);
    setAdminErr(null);
    const res = await fetch(`/api/admin/users/${target.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "regenerate_code" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAdminErr(data.error || "No se pudo generar el código.");
      return;
    }
    setAdminGeneratedCode({
      username: target.username,
      code: data.recoveryCode,
    });
    setUsersList((prev) =>
      prev.map((u) =>
        u.id === target.id ? { ...u, hasRecoveryCode: true } : u
      )
    );
  }

  async function handleAdminToggleRole(target: AdminUserSummary) {
    setAdminMsg(null);
    setAdminErr(null);
    const nextRole: UserRole = target.role === "admin" ? "user" : "admin";
    const res = await fetch(`/api/admin/users/${target.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "role", role: nextRole }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAdminErr(data.error || "No se pudo cambiar el rol.");
      return;
    }
    setUsersList((prev) =>
      prev.map((u) => (u.id === target.id ? { ...u, role: nextRole } : u))
    );
    setAdminMsg(
      `@${target.username} ahora es ${nextRole === "admin" ? "administrador" : "usuario"}.`
    );
  }

  async function handleAdminDeleteUser(target: AdminUserSummary) {
    setAdminMsg(null);
    setAdminErr(null);
    const res = await fetch(`/api/admin/users/${target.id}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAdminErr(data.error || "No se pudo eliminar la cuenta.");
      return;
    }
    setUsersList((prev) => prev.filter((u) => u.id !== target.id));
    setDeleteTargetId(null);
    setAdminMsg(`Cuenta @${target.username} eliminada.`);
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Cuenta y gestión de usuarios"
    >
      <div
        className="paper-sheet w-full max-w-2xl max-h-[90dvh] rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          className="px-5 sm:px-6 py-4 border-b flex items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--paper-sidebar)",
            borderColor: "var(--rule-color)",
          }}
        >
          <div>
            <h2
              className="font-serif-paper text-xl font-medium"
              style={{ color: "var(--ink-primary)" }}
            >
              {isAdmin ? "Cuenta y usuarios" : "Mi cuenta y seguridad"}
            </h2>
            <p className="text-xs" style={{ color: "var(--ink-muted)" }}>
              @{user.username} · {isAdmin ? "Administrador" : "Usuario"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-2 rounded-lg cursor-pointer hover:opacity-75"
            style={{ color: "var(--ink-secondary)" }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        {isAdmin && (
          <div
            className="px-5 sm:px-6 pt-3 pb-2 border-b flex gap-2"
            style={{ borderColor: "var(--rule-color)" }}
          >
            <button
              type="button"
              onClick={() => setTab("account")}
              className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              style={
                tab === "account"
                  ? {
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent)",
                    }
                  : { color: "var(--ink-secondary)" }
              }
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Mi cuenta y recuperación
            </button>
            <button
              type="button"
              onClick={() => setTab("users")}
              className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              style={
                tab === "users"
                  ? {
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent)",
                    }
                  : { color: "var(--ink-secondary)" }
              }
            >
              <Users className="w-3.5 h-3.5" />
              Gestionar usuarios
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {tab === "account" ? (
            <>
              {accountErr && (
                <div
                  className="text-xs px-3 py-2.5 rounded-lg border"
                  style={{
                    backgroundColor: "rgba(180, 62, 50, 0.08)",
                    borderColor: "rgba(180, 62, 50, 0.25)",
                    color: "#9A342A",
                  }}
                >
                  {accountErr}
                </div>
              )}
              {accountMsg && (
                <div
                  className="text-xs px-3 py-2.5 rounded-lg border"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--rule-color)",
                    color: "var(--ink-primary)",
                  }}
                >
                  {accountMsg}
                </div>
              )}

              {/* Profile Name */}
              <form onSubmit={handleSaveProfile} className="space-y-2.5">
                <h3
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--ink-muted)" }}
                >
                  Nombre en tu cuaderno
                </h3>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                    className="flex-1 px-3 py-2 text-base sm:text-sm rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <button
                    type="submit"
                    disabled={busyAccount}
                    className="px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    Guardar nombre
                  </button>
                </div>
              </form>

              {/* Recovery Code */}
              <div
                className="p-4 rounded-xl border space-y-3"
                style={{
                  backgroundColor: "var(--paper-sidebar)",
                  borderColor: "var(--rule-color)",
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3
                      className="text-sm font-medium flex items-center gap-1.5"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      <KeyRound
                        className="w-4 h-4"
                        style={{ color: "var(--accent)" }}
                      />
                      Código de recuperación personal
                    </h3>
                    <p
                      className="text-xs mt-1 leading-relaxed"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      {hasRecoveryCode
                        ? "Tienes un código activo. Si lo perdiste, genera uno nuevo (el anterior dejará de funcionar)."
                        : "Aún no tienes código de recuperación. Genera uno ahora para poder restablecer tu contraseña si la olvidas."}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAccount}
                    onClick={() => void handleRegenerateOwnCode()}
                    className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 cursor-pointer"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--accent)",
                    }}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {hasRecoveryCode ? "Regenerar" : "Generar código"}
                  </button>
                </div>

                {freshCode && (
                  <div
                    className="p-3 rounded-lg border flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--accent)",
                    }}
                  >
                    <code
                      className="text-base font-mono font-semibold tracking-wider select-all"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {freshCode}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyText(freshCode)}
                      className="px-2.5 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer"
                      style={{ color: "var(--accent)" }}
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedCode ? "Copiado" : "Copiar"}
                    </button>
                  </div>
                )}
              </div>

              {/* Security Question */}
              <form
                onSubmit={handleSaveSecurityQuestion}
                className="space-y-2.5"
              >
                <h3
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--ink-muted)" }}
                >
                  Pregunta de seguridad (recuperación alternativa)
                </h3>
                <select
                  value={securityQuestion}
                  onChange={(e) => setSecurityQuestion(e.target.value)}
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-lg border outline-none"
                  style={{
                    backgroundColor: "var(--paper-bg)",
                    borderColor: "var(--rule-color)",
                    color: "var(--ink-primary)",
                  }}
                >
                  <option value="">Sin pregunta de seguridad</option>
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
                    placeholder="Nueva respuesta secreta"
                    required
                    className="w-full px-3 py-2 text-base sm:text-sm rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  />
                )}
                <button
                  type="submit"
                  disabled={busyAccount}
                  className="px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer"
                  style={{
                    backgroundColor: "var(--paper-sidebar)",
                    borderColor: "var(--rule-color)",
                    color: "var(--ink-primary)",
                  }}
                >
                  Guardar pregunta
                </button>
              </form>

              {/* Change Password */}
              <form
                onSubmit={handleChangePassword}
                className="space-y-2.5 pt-2 border-t"
                style={{ borderColor: "var(--rule-color)" }}
              >
                <h3
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--ink-muted)" }}
                >
                  Cambiar contraseña
                </h3>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Contraseña actual"
                    className="px-3 py-2 text-base sm:text-sm rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Nueva contraseña (mín. 6)"
                    className="px-3 py-2 text-base sm:text-sm rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAccount}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  Actualizar contraseña
                </button>
              </form>
            </>
          ) : (
            /* ADMIN: Manage Users Tab */
            <div className="space-y-5">
              {adminErr && (
                <div
                  className="text-xs px-3 py-2.5 rounded-lg border"
                  style={{
                    backgroundColor: "rgba(180, 62, 50, 0.08)",
                    borderColor: "rgba(180, 62, 50, 0.25)",
                    color: "#9A342A",
                  }}
                >
                  {adminErr}
                </div>
              )}
              {adminMsg && (
                <div
                  className="text-xs px-3 py-2.5 rounded-lg border"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--rule-color)",
                    color: "var(--ink-primary)",
                  }}
                >
                  {adminMsg}
                </div>
              )}

              {adminGeneratedCode && (
                <div
                  className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2"
                  style={{
                    backgroundColor: "var(--paper-sidebar)",
                    borderColor: "var(--accent)",
                  }}
                >
                  <div className="text-xs">
                    <span style={{ color: "var(--ink-secondary)" }}>
                      Código de recuperación para{" "}
                      <strong>@{adminGeneratedCode.username}</strong>:
                    </span>
                    <div
                      className="font-mono text-base font-semibold tracking-wider mt-0.5 select-all"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {adminGeneratedCode.code}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(adminGeneratedCode.code)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 cursor-pointer"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--accent)",
                    }}
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCode ? "Copiado" : "Copiar"}
                  </button>
                </div>
              )}

              {/* Create User Form */}
              <form
                onSubmit={handleCreateUser}
                className="p-4 rounded-xl border space-y-3"
                style={{
                  backgroundColor: "var(--paper-sidebar)",
                  borderColor: "var(--rule-color)",
                }}
              >
                <h3
                  className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Crear nuevo usuario
                </h3>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Usuario (ej. maria)"
                    className="px-3 py-2 text-base sm:text-xs rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <input
                    type="text"
                    value={newUserDisplay}
                    onChange={(e) => setNewUserDisplay(e.target.value)}
                    placeholder="Nombre visible (opcional)"
                    className="px-3 py-2 text-base sm:text-xs rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newUserPass}
                    onChange={(e) => setNewUserPass(e.target.value)}
                    placeholder="Contraseña inicial (mín. 6)"
                    className="px-3 py-2 text-base sm:text-xs rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                    className="px-3 py-2 text-base sm:text-xs rounded-lg border outline-none"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    <option value="user">Rol: Usuario normal</option>
                    <option value="admin">Rol: Administrador</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  Crear cuenta
                </button>
              </form>

              {/* Users List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3
                    className="text-xs font-semibold uppercase tracking-wider"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    Cuentas registradas ({usersList.length})
                  </h3>
                  <span
                    className="text-[11px]"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    El contenido de cada diario sigue siendo privado
                  </span>
                </div>

                {loadingUsers ? (
                  <p
                    className="text-xs py-4 text-center"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    Cargando usuarios...
                  </p>
                ) : (
                  usersList.map((u) => {
                    const isSelf = u.id === user.id;
                    return (
                      <div
                        key={u.id}
                        className="p-3.5 rounded-xl border space-y-2.5"
                        style={{
                          backgroundColor: "var(--paper-bg)",
                          borderColor: "var(--rule-color)",
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className="font-serif-paper font-medium text-sm"
                                style={{ color: "var(--ink-primary)" }}
                              >
                                {u.displayName}
                              </span>
                              <span
                                className="text-[10px] px-2 py-0.5 rounded-full font-medium"
                                style={
                                  u.role === "admin"
                                    ? {
                                        backgroundColor: "var(--accent-soft)",
                                        color: "var(--accent)",
                                      }
                                    : {
                                        backgroundColor: "var(--paper-sidebar)",
                                        color: "var(--ink-secondary)",
                                      }
                                }
                              >
                                {u.role === "admin" ? "Admin" : "Usuario"}
                              </span>
                              {isSelf && (
                                <span
                                  className="text-[10px]"
                                  style={{ color: "var(--ink-muted)" }}
                                >
                                  (Tú)
                                </span>
                              )}
                            </div>
                            <p
                              className="text-[11px] mt-0.5"
                              style={{ color: "var(--ink-muted)" }}
                            >
                              @{u.username} · {u.entryCount}{" "}
                              {u.entryCount === 1 ? "página" : "páginas"}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTargetId(
                                  resetTargetId === u.id ? null : u.id
                                );
                                setResetPassValue("");
                              }}
                              className="px-2.5 py-1 rounded-md text-[11px] border cursor-pointer"
                              style={{
                                borderColor: "var(--rule-color)",
                                color: "var(--ink-secondary)",
                              }}
                            >
                              Cambiar clave
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleAdminNewCode(u)}
                              title="Generar nuevo código de recuperación"
                              className="px-2.5 py-1 rounded-md text-[11px] border cursor-pointer"
                              style={{
                                borderColor: "var(--rule-color)",
                                color: "var(--ink-secondary)",
                              }}
                            >
                              Código
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleAdminToggleRole(u)}
                              title="Cambiar entre Admin y Usuario"
                              className="p-1.5 rounded-md border cursor-pointer"
                              style={{
                                borderColor: "var(--rule-color)",
                                color:
                                  u.role === "admin"
                                    ? "var(--accent)"
                                    : "var(--ink-muted)",
                              }}
                            >
                              <Shield className="w-3.5 h-3.5" />
                            </button>

                            {!isSelf &&
                              (deleteTargetId === u.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleAdminDeleteUser(u)
                                    }
                                    className="px-2 py-1 rounded text-[11px] text-white cursor-pointer"
                                    style={{ backgroundColor: "#9A342A" }}
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTargetId(null)}
                                    className="px-2 py-1 rounded text-[11px] cursor-pointer"
                                    style={{ color: "var(--ink-secondary)" }}
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTargetId(u.id)}
                                  aria-label={`Eliminar a ${u.username}`}
                                  className="p-1.5 rounded-md border cursor-pointer"
                                  style={{
                                    borderColor: "var(--rule-color)",
                                    color: "#9A342A",
                                  }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ))}
                          </div>
                        </div>

                        {resetTargetId === u.id && (
                          <div className="flex flex-col sm:flex-row gap-2 pt-1">
                            <input
                              type="password"
                              minLength={6}
                              value={resetPassValue}
                              onChange={(e) =>
                                setResetPassValue(e.target.value)
                              }
                              placeholder={`Nueva contraseña para @${u.username} (mín. 6)`}
                              className="flex-1 px-3 py-1.5 text-base sm:text-xs rounded-lg border outline-none"
                              style={{
                                backgroundColor: "var(--paper-sidebar)",
                                borderColor: "var(--rule-color)",
                                color: "var(--ink-primary)",
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => void handleAdminResetPassword(u)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
                              style={{ backgroundColor: "var(--accent)" }}
                            >
                              Guardar clave
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

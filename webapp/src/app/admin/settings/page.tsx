"use client";

import { FormEvent, useState } from "react";
import { KeyRound, Mail, CheckCircle2, AlertCircle } from "lucide-react";
import { api, getSession, saveSession } from "@/lib/api";

export default function AdminSettingsPage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  async function changeEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = getSession();
    if (!session) return;
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    setSavingEmail(true);
    try {
      const user = await api.updateEmail(String(form.get("email")), String(form.get("senha")), session.token);
      saveSession(session.token, user);
      setMessage("E-mail do administrador atualizado com sucesso.");
      setError("");
      formEl.reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar o e-mail.");
      setMessage("");
    } finally {
      setSavingEmail(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = getSession();
    if (!session) return;
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    setSavingPassword(true);
    try {
      await api.updatePassword(String(form.get("senha_atual")), String(form.get("nova_senha")), session.token);
      setMessage("Palavra-passe atualizada com sucesso.");
      setError("");
      formEl.reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar a palavra-passe.");
      setMessage("");
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <section className="max-w-2xl space-y-6 sm:space-y-8">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">Configurações da Conta</h2>
        <p className="mt-1 text-xs sm:text-sm text-slate-600">
          Faça a gestão das credenciais de acesso do painel administrativo.
        </p>
      </div>

      {message && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm font-semibold text-emerald-800">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 p-4 text-sm font-semibold text-red-700">
          <AlertCircle className="h-5 w-5 text-red-500 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Formulário de E-mail */}
      <form onSubmit={changeEmail} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-sky-600" />
          <h3 className="text-base sm:text-lg font-bold text-slate-900">Alterar E-mail</h3>
        </div>
        <p className="text-xs text-slate-500">Introduza o novo e-mail e a palavra-passe atual para confirmar.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs sm:text-sm font-semibold text-slate-700">
            Novo E-mail
            <input
              required
              type="email"
              name="email"
              placeholder="admin@empresa.com"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-base sm:text-sm shadow-sm outline-none focus:border-sky-500 focus:bg-white"
            />
          </label>
          <label className="block text-xs sm:text-sm font-semibold text-slate-700">
            Palavra-passe Atual
            <input
              required
              type="password"
              name="senha"
              placeholder="••••••••"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-base sm:text-sm shadow-sm outline-none focus:border-sky-500 focus:bg-white"
            />
          </label>
        </div>
        <button
          disabled={savingEmail}
          className="w-full sm:w-auto rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition"
        >
          {savingEmail ? "A atualizar…" : "Guardar Novo E-mail"}
        </button>
      </form>

      {/* Formulário de Palavra-passe */}
      <form onSubmit={changePassword} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-sky-600" />
          <h3 className="text-base sm:text-lg font-bold text-slate-900">Alterar Palavra-passe</h3>
        </div>
        <p className="text-xs text-slate-500">Utilize uma palavra-passe forte com pelo menos 8 caracteres.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs sm:text-sm font-semibold text-slate-700">
            Palavra-passe Atual
            <input
              required
              type="password"
              name="senha_atual"
              placeholder="••••••••"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-base sm:text-sm shadow-sm outline-none focus:border-sky-500 focus:bg-white"
            />
          </label>
          <label className="block text-xs sm:text-sm font-semibold text-slate-700">
            Nova Palavra-passe
            <input
              required
              minLength={8}
              type="password"
              name="nova_senha"
              placeholder="Mínimo 8 caracteres"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-base sm:text-sm shadow-sm outline-none focus:border-sky-500 focus:bg-white"
            />
          </label>
        </div>
        <button
          disabled={savingPassword}
          className="w-full sm:w-auto rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition"
        >
          {savingPassword ? "A alterar…" : "Atualizar Palavra-passe"}
        </button>
      </form>
    </section>
  );
}

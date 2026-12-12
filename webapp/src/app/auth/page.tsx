"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { api, saveSession, SessionUser } from "@/lib/api";
import logoSalu from "@/fotos/Salú (2).png";
import { LoadingModal } from "@/components/ui/LoadingModal";
import { SuccessModal } from "@/components/ui/SuccessModal";

export default function AuthPage() {
  return (
    <Suspense fallback={<main className="flex min-h-screen items-center justify-center bg-slate-50 px-5"><div className="text-slate-600">A carregar…</div></main>}>
      <AuthPageContent />
    </Suspense>
  );
}

function AuthPageContent() {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("login");
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [loadingSubmessage, setLoadingSubmessage] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [debugLink, setDebugLink] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [registeredPassword, setRegisteredPassword] = useState("");
  const [registerName, setRegisterName] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [showResetConfirmPassword, setShowResetConfirmPassword] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const qMode = searchParams.get("mode");
    const qToken = searchParams.get("token");
    if (qMode === "reset" || qToken) {
      setMode("reset");
      if (qToken) setResetToken(qToken);
    } else if (qMode === "register") {
      setMode("register");
    }
  }, [searchParams]);

  function resolveRedirectTarget(tipoPerfil: string): string {
    const rawNext = searchParams.get("next");
    if (rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")) {
      return rawNext;
    }
    return tipoPerfil === "Administrador"
      ? "/admin/dashboard"
      : tipoPerfil === "Empresa"
      ? "/company/dashboard"
      : "/candidate/dashboard";
  }

  function passwordRequirements(senha: string) {
    return [
      { label: "Pelo menos 8 caracteres", valid: senha.length >= 8 },
      { label: "Uma letra maiúscula", valid: /[A-Z]/.test(senha) },
      { label: "Uma letra minúscula", valid: /[a-z]/.test(senha) },
      { label: "Um número", valid: /\d/.test(senha) },
      { label: "Um carácter especial", valid: /[^A-Za-z0-9]/.test(senha) },
    ];
  }

  function validatePassword(senha: string): string {
    const bytes = new TextEncoder().encode(senha).length;
    if (bytes > 72) {
      return "A palavra-passe não pode exceder 72 bytes. Use uma senha mais curta.";
    }
    const emFalta = passwordRequirements(senha).filter((requirement) => !requirement.valid);
    if (emFalta.length) {
      return `A palavra-passe deve cumprir os seguintes requisitos: ${emFalta.map((requirement) => requirement.label.toLowerCase()).join(", ")}.`;
    }
    return "";
  }

  const currentPasswordRequirements = passwordRequirements(registerPassword);
  const passwordIsStrong = registerPassword.length > 0 && currentPasswordRequirements.every((requirement) => requirement.valid) && !validatePassword(registerPassword);
  const passwordsMatch = confirmPassword.length > 0 && registerPassword === confirmPassword;
  const registerEmailIsValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registerEmail);
  const isRegistrationFormValid = Boolean(registerName.trim()) && registerEmailIsValid && passwordIsStrong && passwordsMatch;
  const resetRequirements = passwordRequirements(resetPassword);
  const resetPasswordIsStrong = resetPassword.length > 0 && resetRequirements.every((requirement) => requirement.valid) && !validatePassword(resetPassword);
  const resetPasswordsMatch = resetConfirmPassword.length > 0 && resetPassword === resetConfirmPassword;
  const isResetFormValid = Boolean(resetToken.trim()) && resetPasswordIsStrong && resetPasswordsMatch;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccessMessage("");
    setDebugLink("");

    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "");
    const senha = String(data.get("senha") || "");

    try {
      if (mode === "forgot") {
        setLoading(true);
        setLoadingMessage("A enviar link de recuperação…");
        setLoadingSubmessage("Aguarde enquanto processamos o seu pedido.");
        const res = await api.requestPasswordReset(email);
        setSuccessMessage(res.message);
        if (res.debug_token && process.env.NODE_ENV !== "production") {
          setDebugLink(`/auth?mode=reset&token=${res.debug_token}`);
        }
        return;
      }

      if (mode === "reset") {
        const tokenVal = String(data.get("token") || resetToken);
        const novaSenha = resetPassword;
        if (novaSenha !== resetConfirmPassword) {
          setError("As palavras-passe não coincidem. Confirme a nova palavra-passe.");
          return;
        }
        const pwError = validatePassword(novaSenha);
        if (pwError) {
          setError(pwError);
          return;
        }
        setLoading(true);
        setLoadingMessage("A redefinir palavra-passe…");
        setLoadingSubmessage("A sua segurança é a nossa prioridade.");
        const res = await api.resetPassword(tokenVal, novaSenha);
        setSuccessMessage(res.message);
        setLoading(false);
        setMode("login");
        return;
      }

      if (mode === "register") {
        const confirmarSenha = String(data.get("confirmar_senha") || "");
        if (senha !== confirmarSenha) {
          setError("As palavras-passe não coincidem. Por favor, confirme a sua senha.");
          return;
        }
        const passwordError = validatePassword(senha);
        if (passwordError) {
          setError(passwordError);
          return;
        }
        setLoading(true);
        setLoadingMessage("A criar a sua conta…");
        setLoadingSubmessage("Estamos a preparar o seu perfil na plataforma É Salú.");
        setRegisteredEmail(email);
        setRegisteredPassword(senha);
        await api.register({
          nome: String(data.get("nome")),
          email,
          senha,
          tipo_perfil: String(data.get("tipo_perfil")),
        });
        // Show success modal after registration before redirecting
        setLoading(false);
        setShowSuccessModal(true);
        return;
      }

      // Login
      setLoading(true);
      setLoadingMessage("A iniciar sessão…");
      setLoadingSubmessage("A verificar as suas credenciais.");
      const tokenData = await api.login(email, senha);
      const user: SessionUser = tokenData.usuario;
      saveSession(tokenData.access_token, user);
      setLoadingMessage("Sessão iniciada!");
      setLoadingSubmessage("A carregar o seu painel de controlo…");
      router.push(resolveRedirectTarget(user.tipo_perfil));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ocorreu um erro inesperado.");
      setLoading(false);
    }
  }

  async function handleSuccessModalAction() {
    // After account creation, do auto-login
    setShowSuccessModal(false);
    const loginEmail = registeredEmail;
    const loginPassword = registeredPassword;
    if (!loginEmail || !loginPassword) {
      setMode("login");
      return;
    }
    try {
      setLoading(true);
      setLoadingMessage("A entrar na sua nova conta…");
      setLoadingSubmessage("Bem-vindo à plataforma É Salú!");
      const tokenData = await api.login(loginEmail, loginPassword);
      const user: SessionUser = tokenData.usuario;
      saveSession(tokenData.access_token, user);
      router.push(resolveRedirectTarget(user.tipo_perfil));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Conta criada, mas não foi possível iniciar sessão automaticamente.");
      setMode("login");
      setLoading(false);
    }
  }

  return (
    <>
      {/* Loading overlay modal */}
      <LoadingModal
        isOpen={loading}
        message={loadingMessage}
        submessage={loadingSubmessage}
      />

      {/* Account created success modal */}
      <SuccessModal
        isOpen={showSuccessModal}
        title="Conta criada com sucesso!"
        message="A sua conta na plataforma É Salú foi criada. Verifique o seu e-mail para o e-mail de boas-vindas."
        submessage="Clique em 'Entrar na minha conta' para aceder ao seu painel."
        onClose={() => { setShowSuccessModal(false); setMode("login"); }}
        actionLabel="Entrar na minha conta"
        onAction={handleSuccessModalAction}
      />

      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-8">
        <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
          <Link href="/" className="inline-flex" aria-label="Página inicial da Salú">
            <Image src={logoSalu} alt="É Salú" priority className="h-16 w-auto" />
          </Link>

          <h1 className="mt-6 text-2xl font-bold text-slate-950">
            {mode === "login" && "Entre na sua conta"}
            {mode === "register" && "Crie a sua conta"}
            {mode === "forgot" && "Recuperar palavra-passe"}
            {mode === "reset" && "Definir nova palavra-passe"}
          </h1>

          <p className="mt-2 text-sm text-slate-600">
            {mode === "login" && "Aceda às vagas e acompanhe o seu processo de recrutamento."}
            {mode === "register" && "Junte-se à plataforma como candidato ou recrutador."}
            {mode === "forgot" && "Indique o seu e-mail para receber um link de redefinição."}
            {mode === "reset" && "Defina uma nova palavra-passe forte. O link recebido expira em 15 minutos."}
          </p>

          {successMessage && (
            <div className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800 border border-emerald-200">
              {successMessage}
              {debugLink && (
                <div className="mt-2 pt-2 border-t border-emerald-200">
                  <span className="text-xs text-emerald-600 block mb-1">Ambiente Local (Atalho):</span>
                  <Link
                    href={debugLink}
                    onClick={() => { setSuccessMessage(""); setDebugLink(""); }}
                    className="font-semibold underline text-emerald-800 text-xs hover:text-emerald-950"
                  >
                    Clique aqui para preencher o formulário de redefinição automaticamente
                  </Link>
                </div>
              )}
            </div>
          )}

          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode === "register" && (
              <>
                <label className="block text-sm font-medium text-slate-700">
                  Nome completo
                  <input required name="nome" value={registerName} onChange={(event) => setRegisterName(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-sky-500 focus:outline-none" />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Tipo de Perfil
                  <select name="tipo_perfil" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-sky-500 focus:outline-none">
                    <option value="Candidato">Candidato</option>
                    <option value="Empresa">Empresa (Recrutador)</option>
                  </select>
                </label>
              </>
            )}

            {(mode === "login" || mode === "forgot") && (
              <label className="block text-sm font-medium text-slate-700">
                E-mail
                <input required type="email" name="email" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-sky-500 focus:outline-none" />
              </label>
            )}

            {mode === "register" && (
              <label className="block text-sm font-medium text-slate-700">
                E-mail
                <input required type="email" name="email" value={registerEmail} onChange={(event) => setRegisterEmail(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-sky-500 focus:outline-none" />
                {registerEmail && !registerEmailIsValid && <span className="mt-1 block text-xs text-red-600">Insira um e-mail válido.</span>}
              </label>
            )}

            {mode === "login" && (
              <div>
                <label className="block text-sm font-medium text-slate-700">Palavra-passe</label>
                <input
                  required
                  type="password"
                  name="senha"
                  placeholder="••••••••"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>
            )}

            {mode === "register" && (
              <>
                <div>
                  <label className="block text-sm font-medium text-slate-700" htmlFor="register-password">Palavra-passe</label>
                  <div className="relative mt-1">
                    <input required id="register-password" type={showRegisterPassword ? "text" : "password"} name="senha" value={registerPassword} onChange={(event) => setRegisterPassword(event.target.value)} placeholder="Crie uma palavra-passe forte" aria-describedby="password-requirements" className="w-full rounded-md border border-slate-300 px-3 py-2 pr-11 text-slate-900 focus:border-sky-500 focus:outline-none" />
                    <button type="button" onClick={() => setShowRegisterPassword((visible) => !visible)} aria-label={showRegisterPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-sky-700">
                      {showRegisterPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                  <ul id="password-requirements" aria-live="polite" className="mt-2 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
                    {currentPasswordRequirements.map((requirement) => (
                      <li key={requirement.label} className={`flex items-center gap-1.5 ${requirement.valid ? "text-emerald-700" : "text-slate-500"}`}>
                        {requirement.valid ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <X className="h-3.5 w-3.5" aria-hidden="true" />}
                        {requirement.label}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700" htmlFor="confirm-password">Confirmar palavra-passe</label>
                  <div className="relative mt-1">
                    <input required id="confirm-password" type={showConfirmPassword ? "text" : "password"} name="confirmar_senha" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Repita a palavra-passe" aria-describedby={confirmPassword ? "confirm-password-message" : undefined} className={`w-full rounded-md border px-3 py-2 pr-11 text-slate-900 focus:outline-none ${confirmPassword && !passwordsMatch ? "border-red-400 focus:border-red-500" : "border-slate-300 focus:border-sky-500"}`} />
                    <button type="button" onClick={() => setShowConfirmPassword((visible) => !visible)} aria-label={showConfirmPassword ? "Ocultar confirmação da palavra-passe" : "Mostrar confirmação da palavra-passe"} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-sky-700">
                      {showConfirmPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                  {confirmPassword && <p id="confirm-password-message" role={passwordsMatch ? undefined : "alert"} className={`mt-1 text-xs ${passwordsMatch ? "text-emerald-700" : "text-red-600"}`}>{passwordsMatch ? "As palavras-passe coincidem." : "As palavras-passe não coincidem."}</p>}
                </div>
              </>
            )}

            {mode === "reset" && (
              <>
                <label className="block text-sm font-medium text-slate-700">
                  Token de Recuperação
                  <input
                    required
                    name="token"
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Cole aqui o token recebido"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                </label>
                <div>
                  <label className="block text-sm font-medium text-slate-700" htmlFor="reset-password">Nova palavra-passe</label>
                  <div className="relative mt-1"><input required id="reset-password" type={showResetPassword ? "text" : "password"} name="nova_senha" value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} placeholder="Crie uma palavra-passe forte" aria-describedby="reset-password-requirements" className="w-full rounded-md border border-slate-300 px-3 py-2 pr-11 text-slate-900 focus:border-sky-500 focus:outline-none" /><button type="button" onClick={() => setShowResetPassword((visible) => !visible)} aria-label={showResetPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-sky-700">{showResetPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></div>
                  <ul id="reset-password-requirements" aria-live="polite" className="mt-2 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">{resetRequirements.map((requirement) => <li key={requirement.label} className={`flex items-center gap-1.5 ${requirement.valid ? "text-emerald-700" : "text-slate-500"}`}>{requirement.valid ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}{requirement.label}</li>)}</ul>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700" htmlFor="reset-confirm-password">Confirmar nova palavra-passe</label>
                  <div className="relative mt-1"><input required id="reset-confirm-password" type={showResetConfirmPassword ? "text" : "password"} value={resetConfirmPassword} onChange={(event) => setResetConfirmPassword(event.target.value)} placeholder="Repita a nova palavra-passe" className={`w-full rounded-md border px-3 py-2 pr-11 text-slate-900 focus:outline-none ${resetConfirmPassword && !resetPasswordsMatch ? "border-red-400 focus:border-red-500" : "border-slate-300 focus:border-sky-500"}`} /><button type="button" onClick={() => setShowResetConfirmPassword((visible) => !visible)} aria-label={showResetConfirmPassword ? "Ocultar confirmação da palavra-passe" : "Mostrar confirmação da palavra-passe"} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-sky-700">{showResetConfirmPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></div>
                  {resetConfirmPassword && <p role={resetPasswordsMatch ? undefined : "alert"} className={`mt-1 text-xs ${resetPasswordsMatch ? "text-emerald-700" : "text-red-600"}`}>{resetPasswordsMatch ? "As palavras-passe coincidem." : "As palavras-passe não coincidem."}</p>}
                </div>
              </>
            )}

            {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700 border border-red-200">{error}</p>}

            <button
              disabled={loading || (mode === "register" && !isRegistrationFormValid) || (mode === "reset" && !isResetFormValid)}
              className="w-full rounded-md bg-sky-600 py-2.5 text-sm font-bold text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              {mode === "login" ? "Entrar" : mode === "register" ? "Criar conta" : mode === "forgot" ? "Enviar link de recuperação" : "Redefinir palavra-passe"}
            </button>

            {mode === "login" && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => { setMode("forgot"); setError(""); setSuccessMessage(""); }}
                  className="text-xs font-semibold text-slate-500 hover:text-sky-700 hover:underline transition"
                >
                  Esqueceu-se da palavra-passe?
                </button>
              </div>
            )}
          </form>

          <div className="mt-6 flex flex-col space-y-2 border-t border-slate-100 pt-4 text-sm">
            {mode === "login" && (
              <button
                onClick={() => { setMode("register"); setError(""); setSuccessMessage(""); }}
                className="text-left font-semibold text-sky-700 hover:underline"
              >
                Ainda não tem conta? Registe-se
              </button>
            )}

            {mode !== "login" && (
              <button
                onClick={() => { setMode("login"); setError(""); setSuccessMessage(""); }}
                className="text-left font-semibold text-sky-700 hover:underline"
              >
                Já tem conta? Voltar ao login
              </button>
            )}
          </div>
        </section>
      </main>
    </>
  );
}

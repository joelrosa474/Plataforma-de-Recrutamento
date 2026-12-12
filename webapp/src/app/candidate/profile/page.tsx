"use client";

import { FormEvent, ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, BriefcaseBusiness, CheckCircle2, ExternalLink, Github, Linkedin, MapPin, Pencil, ShieldCheck, Tags, User } from "lucide-react";
import { api, getSession, saveSession, SessionUser } from "@/lib/api";

function MissingValue({ children = "Não informado" }: { children?: string }) {
  return <span className="text-sm italic text-slate-400">{children}</span>;
}

export default function CandidateProfilePage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const session = getSession();
    if (!session) { setLoadingProfile(false); return; }
    api.myProfile(session.token).then(setUser).catch((e: Error) => setError(e.message)).finally(() => setLoadingProfile(false));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = getSession();
    if (!session) return;
    const form = new FormData(event.currentTarget);
    const nome = String(form.get("nome")).trim();
    if (nome.length < 2) { setError("Indique um nome com pelo menos 2 caracteres."); return; }
    setSaving(true); setError("");
    try {
      const updated = await api.updateProfile({
        nome,
        localizacao: String(form.get("localizacao")).trim() || null,
        experiencia: String(form.get("experiencia")).trim() || null,
        competencias: String(form.get("competencias")).split(",").map((item) => item.trim()).filter(Boolean),
        linkedin_url: String(form.get("linkedin_url")).trim() || null,
        github_url: String(form.get("github_url")).trim() || null,
        perfil_publico_talentos: form.get("perfil_publico_talentos") === "on",
      }, session.token);
      setUser(updated); saveSession(session.token, updated); setEditing(false); setMessage("Perfil actualizado com sucesso.");
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível actualizar o perfil."); } finally { setSaving(false); }
  }

  if (!getSession()) return <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6"><section className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8"><User className="mx-auto h-10 w-10 text-slate-300" /><h1 className="mt-3 text-xl font-bold text-slate-900">Aceda à sua conta</h1><p className="mt-1 text-sm text-slate-500">Entre para consultar e gerir as suas informações profissionais.</p><Link href="/auth" className="mt-5 inline-block rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-sky-700">Entrar na conta →</Link></section></div>;

  return <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10"><section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="border-b border-sky-100 bg-gradient-to-r from-sky-50 to-white p-5 sm:p-8"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div className="flex items-center gap-3"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-600 text-lg font-bold text-white">{user?.nome?.charAt(0).toUpperCase() ?? "U"}</div><div><p className="text-xs font-bold uppercase tracking-wider text-sky-700">Meu perfil</p><h1 className="text-xl font-bold text-slate-950 sm:text-2xl">{user?.nome ?? "Perfil profissional"}</h1><p className="mt-0.5 text-sm text-slate-600">{user?.email}</p></div></div>{!loadingProfile && user && !editing && <button onClick={() => { setError(""); setMessage(""); setEditing(true); }} className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-sky-700"><Pencil className="h-4 w-4" />Editar perfil</button>}</div></div>
    <div className="p-5 sm:p-8">{message && <Notice success>{message}</Notice>}{error && <Notice>{error}</Notice>}{loadingProfile ? <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-500">A carregar os dados do seu perfil…</div> : !user ? null : editing ? <ProfileForm user={user} saving={saving} onSubmit={submit} onCancel={() => { setError(""); setEditing(false); }} /> : <ProfileView user={user} />}</div>
  </section></div>;
}

function Notice({ success = false, children }: { success?: boolean; children: string }) { const Icon = success ? CheckCircle2 : AlertCircle; return <div className={`mb-5 flex items-center gap-2 rounded-xl border p-3.5 text-sm font-semibold ${success ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}><Icon className="h-5 w-5 shrink-0" />{children}</div>; }
function ProfileView({ user }: { user: SessionUser }) { const skills = user.competencias ?? []; return <div className="grid gap-5 md:grid-cols-2"><article className="rounded-2xl border border-slate-200 p-5 md:col-span-2"><div className="flex items-center gap-2 text-slate-900"><BriefcaseBusiness className="h-5 w-5 text-sky-600" /><h2 className="font-bold">Resumo profissional</h2></div><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{user.experiencia || <MissingValue>Adicione um resumo da sua experiência profissional.</MissingValue>}</p></article><article className="rounded-2xl border border-slate-200 p-5"><div className="flex items-center gap-2 text-slate-900"><Tags className="h-5 w-5 text-sky-600" /><h2 className="font-bold">Competências</h2></div><div className="mt-3 flex flex-wrap gap-2">{skills.length ? skills.map((skill) => <span key={skill} className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800">{skill}</span>) : <MissingValue>Sem competências registadas.</MissingValue>}</div></article><article className="rounded-2xl border border-slate-200 p-5"><div className="flex items-center gap-2 text-slate-900"><MapPin className="h-5 w-5 text-sky-600" /><h2 className="font-bold">Localização</h2></div><p className="mt-3 text-sm text-slate-700">{user.localizacao || <MissingValue />}</p></article><article className="rounded-2xl border border-slate-200 p-5 md:col-span-2"><h2 className="font-bold text-slate-900">Perfis profissionais</h2><div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">{user.linkedin_url && <ProfileLink href={user.linkedin_url} icon={<Linkedin className="h-4 w-4" />}>LinkedIn</ProfileLink>}{user.github_url && <ProfileLink href={user.github_url} icon={<Github className="h-4 w-4" />}>GitHub ou portfólio</ProfileLink>}{!user.linkedin_url && !user.github_url && <MissingValue>Adicione links para os seus perfis profissionais.</MissingValue>}</div></article><article className="rounded-2xl border border-sky-100 bg-sky-50/50 p-5 md:col-span-2"><div className="flex items-center gap-2 text-slate-900"><ShieldCheck className="h-5 w-5 text-sky-600" /><h2 className="font-bold">Banco de talentos</h2></div><p className="mt-2 text-sm text-slate-700">{user.perfil_publico_talentos ? "O seu perfil pode ser encontrado por empresas registadas." : "O seu perfil não está visível no Banco de Talentos."}</p></article></div>; }
function ProfileLink({ href, icon, children }: { href: string; icon: ReactNode; children: string }) { return <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-sky-700 transition hover:border-sky-300 hover:bg-sky-50">{icon}{children}<ExternalLink className="h-3.5 w-3.5" /></a>; }
function ProfileForm({ user, saving, onSubmit, onCancel }: { user: SessionUser; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) { const field = "mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-base text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-1 focus:ring-sky-500 sm:text-sm"; return <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2"><div className="sm:col-span-2"><h2 className="text-lg font-bold text-slate-950">Editar perfil</h2><p className="mt-1 text-sm text-slate-600">Actualize as suas informações e guarde quando terminar.</p></div><label className="text-sm font-semibold text-slate-800">Nome completo *<input required minLength={2} maxLength={100} name="nome" defaultValue={user.nome} className={field} /></label><label className="text-sm font-semibold text-slate-800">Localização<input maxLength={120} name="localizacao" defaultValue={user.localizacao ?? ""} placeholder="Ex.: Luanda" className={field} /></label><label className="sm:col-span-2 text-sm font-semibold text-slate-800">E-mail da conta<input disabled value={user.email} className="mt-1.5 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm text-slate-500" /></label><label className="sm:col-span-2 text-sm font-semibold text-slate-800">Resumo de experiência profissional<textarea name="experiencia" maxLength={4000} rows={5} defaultValue={user.experiencia ?? ""} placeholder="Descreva as suas experiências e funções anteriores..." className={field} /></label><label className="sm:col-span-2 text-sm font-semibold text-slate-800">Competências e habilidades <span className="font-normal text-slate-500">(separadas por vírgula)</span><input name="competencias" defaultValue={user.competencias?.join(", ") ?? ""} placeholder="Ex.: React, Excel, Gestão de equipas" className={field} /></label><label className="text-sm font-semibold text-slate-800">Perfil do LinkedIn<input type="url" name="linkedin_url" defaultValue={user.linkedin_url ?? ""} placeholder="https://linkedin.com/in/..." className={field} /></label><label className="text-sm font-semibold text-slate-800">GitHub ou portfólio<input type="url" name="github_url" defaultValue={user.github_url ?? ""} placeholder="https://..." className={field} /></label><label className="sm:col-span-2 flex cursor-pointer items-start gap-3 rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-sm text-slate-700"><input type="checkbox" name="perfil_publico_talentos" defaultChecked={user.perfil_publico_talentos ?? false} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500" /><span><strong className="text-slate-900">Participar no Banco de Talentos</strong><br />Autoriza empresas registadas a encontrarem o seu perfil profissional.</span></label><div className="flex flex-col-reverse gap-3 pt-2 sm:col-span-2 sm:flex-row sm:justify-end"><button type="button" onClick={onCancel} disabled={saving} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60">Cancelar</button><button disabled={saving} className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60">{saving ? "A guardar…" : "Guardar alterações"}</button></div></form>; }

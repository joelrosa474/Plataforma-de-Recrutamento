"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileDown, Sparkles, MapPin, Mail, Calendar, CalendarDays, FileText, CheckCircle, Clock, ChevronDown, ChevronUp, CircleAlert, Lightbulb, ClipboardList, Medal, Search, SlidersHorizontal } from "lucide-react";
import { api, ApiApplication, ApiJob, getSession, SessionUser } from "@/lib/api";

const ALLOWED_PHASE_OPTIONS: Record<ApiApplication["fase_atual"], ApiApplication["fase_atual"][]> = {
  Triagem: ["Triagem", "Entrevista", "Reprovado"],
  Entrevista: ["Entrevista", "Contratado", "Reprovado"],
  Contratado: ["Contratado"],
  Reprovado: ["Reprovado"],
};

function toLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CompanyCandidatesPage() {
  const [jobs, setJobs] = useState<ApiJob[]>([]);
  const [jobId, setJobId] = useState("");
  const [apps, setApps] = useState<ApiApplication[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [profiles, setProfiles] = useState<Record<number, SessionUser>>({});
  const requestedProfiles = useRef<Set<number>>(new Set());
  const [error, setError] = useState("");
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [candidateSearch, setCandidateSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState<"todas" | ApiApplication["fase_atual"]>("todas");
  const [matchFilter, setMatchFilter] = useState<"todos" | "alto" | "medio" | "baixo" | "pendente">("todos");
  const [sortBy, setSortBy] = useState<"ranking" | "recentes" | "nome">("ranking");

  useEffect(() => {
    const session = getSession();
    if (!session) {
      setError("Entre com uma conta de empresa para consultar candidatos.");
      return;
    }
    api.myJobs(session.token)
      .then((items) => {
        setJobs(items);
        if (items[0]) setJobId(String(items[0].id));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    const session = getSession();
    if (!session || !jobId) return;
    let active = true;
    setLoadingApps(true);
    setApps([]);
    setError("");
    api.applicationsByJob(Number(jobId), session.token)
      .then((items) => {
        if (active) setApps(items);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoadingApps(false);
      });
    return () => {
      active = false;
    };
  }, [jobId]);

  // Fallback caso a API não traga os dados embutidos
  useEffect(() => {
    const session = getSession();
    if (!session) return;
    apps.forEach((app) => {
      if (!app.candidato && !requestedProfiles.current.has(app.candidato_id)) {
        requestedProfiles.current.add(app.candidato_id);
        api.candidateProfile(app.candidato_id, session.token)
          .then((profile) => setProfiles((curr) => ({ ...curr, [app.candidato_id]: profile })))
          .catch(() => undefined);
      }
    });
  }, [apps]);

  async function changePhase(app: ApiApplication, phase: ApiApplication["fase_atual"]) {
    const session = getSession();
    if (!session || phase === app.fase_atual) return;
    setError("");
    try {
      const updated = await api.updateApplicationPhase(app.id, phase, session.token);
      setApps((items) => items.map((item) => (item.id === updated.id ? { ...item, fase_atual: updated.fase_atual } : item)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar a fase.");
    }
  }

  async function downloadCV(app: ApiApplication) {
    const session = getSession();
    if (!session) return;
    setDownloadingId(app.id);
    setError("");
    try {
      const blob = await api.downloadResume(app.id, session.token);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = app.curriculo_nome || `curriculo_candidato_${app.candidato_id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível descarregar o ficheiro do currículo.");
    } finally {
      setDownloadingId(null);
    }
  }

  const [expandedFeedbackId, setExpandedFeedbackId] = useState<number | null>(null);
  const [schedulingId, setSchedulingId] = useState<number | null>(null);
  const [interviewAt, setInterviewAt] = useState("");
  const [interviewLink, setInterviewLink] = useState("");
  const [interviewNotes, setInterviewNotes] = useState("");
  const [scheduling, setScheduling] = useState(false);
  const [guideId, setGuideId] = useState<number | null>(null);
  const [generatingGuide, setGeneratingGuide] = useState<number | null>(null);
  const [savingGuide, setSavingGuide] = useState(false);

  async function generateGuide(app: ApiApplication) {
    const session = getSession(); if (!session) return;
    setGeneratingGuide(app.id); setError("");
    try { const updated = await api.generateInterviewGuide(app.id, session.token); setApps((items) => items.map((item) => item.id === app.id ? { ...item, ...updated } : item)); setGuideId(app.id); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível gerar o roteiro."); }
    finally { setGeneratingGuide(null); }
  }

  async function saveGuide(app: ApiApplication) {
    const session = getSession(); if (!session || !app.roteiro_entrevista || app.roteiro_entrevista.length === 0) return;
    setSavingGuide(true);
    setError("");
    try { const updated = await api.saveInterviewGuide(app.id, app.roteiro_entrevista, session.token); setApps((items) => items.map((item) => item.id === app.id ? { ...item, ...updated } : item)); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível guardar a avaliação."); }
    finally { setSavingGuide(false); }
  }

  function updateGuide(appId: number, index: number, field: "nota" | "observacao", value: string) {
    setApps((items) => items.map((app) => app.id !== appId || !app.roteiro_entrevista ? app : { ...app, roteiro_entrevista: app.roteiro_entrevista.map((question, questionIndex) => questionIndex !== index ? question : { ...question, [field]: field === "nota" ? (value ? Number(value) : null) : value }) }));
  }

  async function scheduleInterview(app: ApiApplication) {
    const session = getSession();
    if (!session || !interviewAt) return;
    setScheduling(true);
    setError("");
    try {
      const updated = await api.scheduleInterview(app.id, { entrevista_data: new Date(interviewAt).toISOString(), entrevista_link: interviewLink || undefined, entrevista_notas: interviewNotes || undefined }, session.token);
      setApps((items) => items.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
      setSchedulingId(null);
      setInterviewAt(""); setInterviewLink(""); setInterviewNotes("");
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível agendar a entrevista."); }
    finally { setScheduling(false); }
  }

  const rankedApplications = useMemo(() => {
    const byRanking = [...apps].sort((a, b) => {
      const scoreA = a.match_score ?? -1;
      const scoreB = b.match_score ?? -1;
      return scoreB - scoreA || new Date(b.data_aplicacao).getTime() - new Date(a.data_aplicacao).getTime();
    });
    const rankById = new Map(byRanking.map((app, index) => [app.id, index + 1]));
    const search = candidateSearch.trim().toLocaleLowerCase();
    const filtered = apps.filter((app) => {
      const candidato = app.candidato || profiles[app.candidato_id];
      const nameAndProfile = [candidato?.nome, candidato?.email, candidato?.localizacao, ...(candidato?.competencias ?? [])]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase();
      const score = app.match_score;
      const matchesSearch = !search || nameAndProfile.includes(search);
      const matchesPhase = phaseFilter === "todas" || app.fase_atual === phaseFilter;
      const matchesScore = matchFilter === "todos"
        || (matchFilter === "pendente" && score === null)
        || (matchFilter === "alto" && score !== null && score >= 80)
        || (matchFilter === "medio" && score !== null && score >= 60 && score < 80)
        || (matchFilter === "baixo" && score !== null && score < 60);
      return matchesSearch && matchesPhase && matchesScore;
    });
    filtered.sort((a, b) => {
      if (sortBy === "nome") {
        const nameA = (a.candidato || profiles[a.candidato_id])?.nome ?? "";
        const nameB = (b.candidato || profiles[b.candidato_id])?.nome ?? "";
        return nameA.localeCompare(nameB, "pt");
      }
      if (sortBy === "recentes") return new Date(b.data_aplicacao).getTime() - new Date(a.data_aplicacao).getTime();
      return (rankById.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rankById.get(b.id) ?? Number.MAX_SAFE_INTEGER);
    });
    return filtered.map((app) => ({ app, rank: rankById.get(app.id) ?? 0 }));
  }, [apps, candidateSearch, matchFilter, phaseFilter, profiles, sortBy]);

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-950">Gestão de Candidatos (ATS)</h1>
        <p className="mt-1 text-slate-600">Acompanhe a triagem inteligente e o avanço das candidaturas nas suas vagas.</p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-red-50 p-4 text-sm font-medium text-red-700 border border-red-200">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-4 xl:flex-row xl:items-end">
        <label className="block max-w-md w-full text-sm font-medium text-slate-700">
          Filtrar por Vaga:
          <select
            value={jobId}
            onChange={(e) => setJobId(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
          >
            <option value="">Selecione uma vaga</option>
            {jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.titulo} ({job.status})
              </option>
            ))}
          </select>
        </label>
        <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="block text-sm font-medium text-slate-700">Pesquisar candidato
            <span className="relative mt-1 block"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={candidateSearch} onChange={(event) => setCandidateSearch(event.target.value)} placeholder="Nome ou competência" className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm shadow-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500" /></span>
          </label>
          <label className="block text-sm font-medium text-slate-700">Fase
            <select value={phaseFilter} onChange={(event) => setPhaseFilter(event.target.value as typeof phaseFilter)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"><option value="todas">Todas as fases</option><option value="Triagem">Triagem</option><option value="Entrevista">Entrevista</option><option value="Contratado">Contratado</option><option value="Reprovado">Reprovado</option></select>
          </label>
          <label className="block text-sm font-medium text-slate-700">Match IA
            <select value={matchFilter} onChange={(event) => setMatchFilter(event.target.value as typeof matchFilter)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"><option value="todos">Todos os níveis</option><option value="alto">Alta aderência (80%+)</option><option value="medio">Aderência média (60–79%)</option><option value="baixo">Baixa aderência (&lt;60%)</option><option value="pendente">Análise pendente</option></select>
          </label>
          <label className="block text-sm font-medium text-slate-700">Ordenar por
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"><option value="ranking">Ranking de match</option><option value="recentes">Mais recentes</option><option value="nome">Nome (A–Z)</option></select>
          </label>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loadingApps ? (
          <div className="p-12 text-center text-sm text-slate-500">
            A carregar candidaturas…
          </div>
        ) : jobId && apps.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-base font-semibold text-slate-700">Nenhuma candidatura registada</p>
            <p className="mt-1 text-sm text-slate-500">Assim que candidatos se candidatarem a esta vaga, aparecerão listados aqui.</p>
          </div>
        ) : !jobId ? (
          <p className="p-8 text-sm text-slate-500">Selecione uma vaga acima para consultar os candidatos.</p>
        ) : rankedApplications.length === 0 ? (
          <div className="p-12 text-center"><SlidersHorizontal className="mx-auto h-10 w-10 text-slate-300" /><p className="mt-3 text-base font-semibold text-slate-700">Nenhum candidato corresponde aos filtros</p><button type="button" onClick={() => { setCandidateSearch(""); setPhaseFilter("todas"); setMatchFilter("todos"); }} className="mt-3 text-sm font-semibold text-sky-700 hover:underline">Limpar filtros</button></div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rankedApplications.map(({ app, rank }) => {
              const candidato = app.candidato || profiles[app.candidato_id];
              const score = app.match_score;
              const hasCV = app.tem_curriculo ?? true;
              const isFeedbackOpen = expandedFeedbackId === app.id;
              const analysis = app.analise_match_ia;

              return (
                <article key={app.id} className="p-4 sm:p-6 hover:bg-slate-50/50 transition">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${rank <= 3 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`} title="Posição no ranking por percentagem de match"><Medal className="h-3.5 w-3.5" /> #{rank} no ranking</span>
                        <h2 className="text-lg font-bold text-slate-950">
                          {candidato?.nome ?? `Candidato #${app.candidato_id}`}
                        </h2>
                        {score !== null && score !== undefined ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              score >= 80
                                ? "bg-emerald-100 text-emerald-800"
                                : score >= 60
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            <Sparkles className="h-3 w-3" />
                            Match IA: {score.toFixed(0)}% {score >= 80 ? "· Alta Aderência" : score >= 60 ? "· Aderência Média" : "· Baixa Aderência"}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 animate-pulse">
                            <Clock className="h-3 w-3" />
                            IA a analisar currículo em background…
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
                        {candidato?.email && (
                          <span className="flex items-center gap-1">
                            <Mail className="h-3.5 w-3.5" />
                            {candidato.email}
                          </span>
                        )}
                        {candidato?.localizacao && (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {candidato.localizacao}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {new Date(app.data_aplicacao).toLocaleDateString("pt-AO")}
                        </span>
                      </div>

                      {candidato?.competencias && candidato.competencias.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {candidato.competencias.map((skill) => (
                            <span key={skill} className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="grid gap-2 pt-1 text-xs sm:grid-cols-3">
                        <RankingDetail title="Competências correspondentes" items={analysis?.competencias_alinhadas ?? []} tone="emerald" emptyLabel="A análise de IA ainda não identificou competências." />
                        <RankingDetail title="Requisitos em falta" items={analysis?.requisitos_em_falta ?? []} tone="amber" emptyLabel="Sem requisitos pendentes identificados." />
                        <div className="rounded-lg border border-violet-100 bg-violet-50/60 p-2.5"><p className="flex items-center gap-1 font-bold text-violet-950"><Lightbulb className="h-3.5 w-3.5" /> Recomendação da IA</p><p className="mt-1 leading-relaxed text-slate-700">{analysis?.recomendacao ?? (app.feedback_ia ? "Consulte o parecer da IA para mais detalhes." : "A análise está a ser processada.")}</p></div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {app.fase_atual !== "Contratado" && app.fase_atual !== "Reprovado" && (
                        <button type="button" onClick={() => { setSchedulingId(schedulingId === app.id ? null : app.id); setInterviewAt(toLocalDatetimeInput(app.entrevista_data)); setInterviewLink(app.entrevista_link ?? ""); setInterviewNotes(app.entrevista_notas ?? ""); }} className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100"><CalendarDays className="h-3.5 w-3.5" />{app.entrevista_data ? "Reagendar entrevista" : "Agendar entrevista"}</button>
                      )}
                      <button type="button" onClick={() => (app.roteiro_entrevista && app.roteiro_entrevista.length > 0) ? setGuideId(guideId === app.id ? null : app.id) : void generateGuide(app)} disabled={generatingGuide === app.id} className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"><ClipboardList className="h-3.5 w-3.5" />{generatingGuide === app.id ? "A gerar…" : (app.roteiro_entrevista && app.roteiro_entrevista.length > 0) ? "Roteiro de entrevista" : "Gerar roteiro IA"}</button>
                      {app.feedback_ia && (
                        <button
                          type="button"
                          onClick={() => setExpandedFeedbackId(isFeedbackOpen ? null : app.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50/70 px-3.5 py-2 text-xs font-semibold text-purple-700 shadow-sm transition hover:bg-purple-100 hover:border-purple-300"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-purple-600" />
                          {isFeedbackOpen ? "Ocultar Parecer IA" : "Ver Parecer da IA"}
                          {isFeedbackOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                      )}

                      {hasCV && (
                        <button
                          type="button"
                          onClick={() => downloadCV(app)}
                          disabled={downloadingId === app.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-sky-700 disabled:opacity-50"
                          title="Descarregar currículo original em PDF"
                        >
                          <FileDown className="h-4 w-4 text-sky-600" />
                          {downloadingId === app.id ? "A descarregar…" : "Ver Currículo (PDF)"}
                        </button>
                      )}

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-500">Fase:</span>
                        <select
                          value={app.fase_atual}
                          disabled={app.fase_atual === "Contratado" || app.fase_atual === "Reprovado"}
                          onChange={(e) => changePhase(app, e.target.value as ApiApplication["fase_atual"])}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm outline-none focus:border-sky-500 disabled:bg-slate-100 disabled:text-slate-500"
                        >
                          {ALLOWED_PHASE_OPTIONS[app.fase_atual].map((phase) => (
                            <option key={phase} value={phase}>{phase}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {isFeedbackOpen && app.feedback_ia && (
                    <div className="mt-4 rounded-xl border border-purple-100 bg-gradient-to-br from-purple-50/70 via-indigo-50/40 to-slate-50 p-4 text-xs text-slate-800 shadow-inner">
                      <div className="flex items-center justify-between pb-2 border-b border-purple-100 mb-2.5">
                        <div className="flex items-center gap-2 font-bold text-purple-950">
                          <Sparkles className="h-4 w-4 text-purple-600" />
                          <span>Parecer Técnico da Inteligência Artificial (Google Gemini)</span>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-md bg-purple-100/80 px-2 py-0.5 text-[11px] font-bold text-purple-900">
                          Compatibilidade: {score?.toFixed(0)}%
                        </span>
                      </div>
                      <p className="whitespace-pre-line leading-relaxed text-slate-700">{app.feedback_ia}</p>

                      {analysis && (
                        <div className="mt-4 grid gap-3 lg:grid-cols-2">
                          <ExplanationList
                            title="Competências alinhadas"
                            items={analysis.competencias_alinhadas}
                            className="border-emerald-100 bg-emerald-50/60 text-emerald-950"
                            emptyLabel="Nenhuma competência foi identificada com segurança."
                          />
                          <ExplanationList
                            title="Requisitos a confirmar"
                            items={analysis.requisitos_em_falta}
                            className="border-amber-100 bg-amber-50/60 text-amber-950"
                            emptyLabel="Não foram identificados requisitos pendentes."
                          />
                          <ExplanationList
                            title="Evidências no currículo"
                            items={analysis.evidencias_experiencia}
                            className="border-sky-100 bg-sky-50/60 text-sky-950 lg:col-span-2"
                            emptyLabel="Sem evidências adicionais extraídas."
                          />
                          <div className="rounded-lg border border-violet-100 bg-violet-50/60 p-3 lg:col-span-2">
                            <p className="flex items-center gap-1.5 font-bold text-violet-950"><Lightbulb className="h-3.5 w-3.5" /> Recomendação da IA</p>
                            <p className="mt-1.5 leading-relaxed text-slate-700">{analysis.recomendacao}</p>
                          </div>
                          <p className="flex items-start gap-1.5 text-[11px] text-slate-500 lg:col-span-2"><CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> A IA apoia a análise; a decisão de recrutamento deve ser sempre humana.</p>
                        </div>
                      )}
                    </div>
                  )}
                  {schedulingId === app.id && (
                    <form onSubmit={(event) => { event.preventDefault(); void scheduleInterview(app); }} className="mt-4 grid gap-3 rounded-xl border border-sky-100 bg-sky-50/60 p-4 sm:grid-cols-2">
                      <label className="text-xs font-bold text-slate-700">Data e hora *<input required type="datetime-local" value={interviewAt} onChange={(event) => setInterviewAt(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" /></label>
                      <label className="text-xs font-bold text-slate-700">Link da reunião (opcional)<input type="url" value={interviewLink} onChange={(event) => setInterviewLink(event.target.value)} placeholder="https://meet.google.com/..." className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" /></label>
                      <label className="text-xs font-bold text-slate-700 sm:col-span-2">Notas para o candidato (opcional)<textarea value={interviewNotes} onChange={(event) => setInterviewNotes(event.target.value)} rows={2} placeholder="Ex.: entrevista online com duração prevista de 45 minutos." className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" /></label>
                      <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setSchedulingId(null)} className="rounded-lg px-3 py-2 text-xs font-bold text-slate-600 hover:bg-white">Cancelar</button><button disabled={scheduling} className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50">{scheduling ? "A agendar…" : "Confirmar entrevista"}</button></div>
                    </form>
                  )}
                  {guideId === app.id && app.roteiro_entrevista && (
                    <section className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
                      <div className="flex items-start justify-between gap-3"><div><h3 className="flex items-center gap-2 text-sm font-bold text-indigo-950"><ClipboardList className="h-4 w-4" /> Roteiro de entrevista assistido por IA</h3><p className="mt-1 text-xs text-slate-600">Edite livremente as perguntas e registe a avaliação. A decisão é sempre humana.</p></div><button type="button" onClick={() => void generateGuide(app)} disabled={generatingGuide === app.id} className="text-xs font-bold text-indigo-700 hover:text-indigo-900">Gerar novamente</button></div>
                      <div className="mt-4 space-y-3">{app.roteiro_entrevista.map((question, index) => <div key={`${question.pergunta}-${index}`} className="rounded-lg border border-white bg-white p-3"><p className="text-sm font-bold text-slate-900">{index + 1}. {question.pergunta}</p><p className="mt-1 text-xs text-slate-600"><strong>Critério:</strong> {question.criterio_avaliacao}</p><div className="mt-3 grid gap-2 sm:grid-cols-[120px_1fr]"><label className="text-xs font-semibold text-slate-700">Nota (1–5)<select value={question.nota ?? ""} onChange={(event) => updateGuide(app.id, index, "nota", event.target.value)} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"><option value="">—</option>{[1,2,3,4,5].map((score) => <option key={score} value={score}>{score}</option>)}</select></label><label className="text-xs font-semibold text-slate-700">Observação<textarea value={question.observacao ?? ""} onChange={(event) => updateGuide(app.id, index, "observacao", event.target.value)} rows={2} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm font-normal" placeholder="Registe evidências da resposta…" /></label></div></div>)}</div>
                      <div className="mt-4 flex justify-end"><button type="button" onClick={() => void saveGuide(app)} disabled={savingGuide} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50">{savingGuide ? "A guardar…" : "Guardar avaliação"}</button></div>
                    </section>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function ExplanationList({ title, items, className, emptyLabel }: { title: string; items: string[]; className: string; emptyLabel: string }) {
  return (
    <div className={`rounded-lg border p-3 ${className}`}>
      <p className="font-bold">{title}</p>
      {items.length > 0 ? (
        <ul className="mt-1.5 list-disc space-y-1 pl-4 leading-relaxed text-slate-700">
          {items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
        </ul>
      ) : <p className="mt-1.5 text-slate-600">{emptyLabel}</p>}
    </div>
  );
}

function RankingDetail({ title, items, tone, emptyLabel }: { title: string; items: string[]; tone: "emerald" | "amber"; emptyLabel: string }) {
  const styles = tone === "emerald"
    ? "border-emerald-100 bg-emerald-50/60 text-emerald-950"
    : "border-amber-100 bg-amber-50/60 text-amber-950";
  return (
    <div className={`rounded-lg border p-2.5 ${styles}`}>
      <p className="font-bold">{title}</p>
      {items.length > 0 ? <p className="mt-1 leading-relaxed text-slate-700">{items.join(" · ")}</p> : <p className="mt-1 leading-relaxed text-slate-600">{emptyLabel}</p>}
    </div>
  );
}

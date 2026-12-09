"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FileDown, Lightbulb, Medal, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { api, ApiApplication, ApiJob, getSession } from "@/lib/api";

type MatchFilter = "todos" | "alto" | "medio" | "baixo" | "pendente";

export default function CompanyRankingPage() {
  const params = useSearchParams();
  const [jobs, setJobs] = useState<ApiJob[]>([]);
  const [jobId, setJobId] = useState(params.get("jobId") ?? "");
  const [apps, setApps] = useState<ApiApplication[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<MatchFilter>("todos");
  const [sort, setSort] = useState<"ranking" | "recentes" | "nome">("ranking");
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  useEffect(() => {
    const session = getSession(); if (!session) return;
    api.myJobs(session.token).then((items) => { setJobs(items); if (!jobId && items[0]) setJobId(String(items[0].id)); }).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    const session = getSession(); if (!session || !jobId) return;
    setLoading(true); setError("");
    api.applicationsByJob(Number(jobId), session.token).then(setApps).catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
  }, [jobId]);

  const ranked = useMemo(() => {
    const ordered = [...apps].sort((a, b) => (b.match_score ?? -1) - (a.match_score ?? -1) || new Date(b.data_aplicacao).getTime() - new Date(a.data_aplicacao).getTime());
    const positions = new Map(ordered.map((app, index) => [app.id, index + 1]));
    const term = search.trim().toLocaleLowerCase();
    const visible = apps.filter((app) => {
      const candidate = app.candidato;
      const text = [candidate?.nome, candidate?.email, candidate?.localizacao, ...(candidate?.competencias ?? [])].filter(Boolean).join(" ").toLocaleLowerCase();
      const score = app.match_score;
      const eligible = filter === "todos" || (filter === "pendente" && score === null) || (filter === "alto" && score !== null && score >= 80) || (filter === "medio" && score !== null && score >= 60 && score < 80) || (filter === "baixo" && score !== null && score < 60);
      return eligible && (!term || text.includes(term));
    });
    visible.sort((a, b) => sort === "nome" ? (a.candidato?.nome ?? "").localeCompare(b.candidato?.nome ?? "", "pt") : sort === "recentes" ? new Date(b.data_aplicacao).getTime() - new Date(a.data_aplicacao).getTime() : (positions.get(a.id) ?? 0) - (positions.get(b.id) ?? 0));
    return visible.map((app) => ({ app, position: positions.get(app.id) ?? 0 }));
  }, [apps, filter, search, sort]);

  async function download(app: ApiApplication) {
    const session = getSession(); if (!session) return;
    setDownloadingId(app.id);
    try { const blob = await api.downloadResume(app.id, session.token); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = app.curriculo_nome ?? `curriculo_${app.candidato_id}.pdf`; document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível abrir o currículo."); }
    finally { setDownloadingId(null); }
  }

  return <section className="space-y-6">
    <header><p className="text-sm font-bold uppercase tracking-wider text-violet-700">Triagem assistida</p><h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">Ranking de Candidatos</h1><p className="mt-1 text-slate-600">Compare candidaturas por aderência à vaga. A decisão final é sempre humana.</p></header>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">{error}</div>}
    <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-4">
      <Field label="Vaga"><select value={jobId} onChange={(e) => setJobId(e.target.value)}><option value="">Selecione uma vaga</option>{jobs.map((job) => <option key={job.id} value={job.id}>{job.titulo}</option>)}</select></Field>
      <Field label="Pesquisar"><span className="relative block"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome ou competência" className="pl-9" /></span></Field>
      <Field label="Nível de match"><select value={filter} onChange={(e) => setFilter(e.target.value as MatchFilter)}><option value="todos">Todos</option><option value="alto">Alto (80%+)</option><option value="medio">Médio (60–79%)</option><option value="baixo">Baixo (&lt;60%)</option><option value="pendente">Pendente</option></select></Field>
      <Field label="Ordenar"><select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="ranking">Melhor match</option><option value="recentes">Mais recentes</option><option value="nome">Nome (A–Z)</option></select></Field>
    </div>
    {loading ? <Empty text="A calcular ranking…" /> : !jobId ? <Empty text="Selecione uma vaga para consultar o ranking." /> : ranked.length === 0 ? <Empty text="Nenhum candidato corresponde aos filtros." /> : <div className="space-y-4">{ranked.map(({ app, position }) => <RankingCard key={app.id} app={app} position={position} downloading={downloadingId === app.id} onDownload={() => download(app)} />)}</div>}
  </section>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="text-sm font-semibold text-slate-700">{label}<div className="mt-1 [&_input]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:border-slate-300 [&_input]:py-2 [&_input]:pr-3 [&_input]:text-sm [&_select]:w-full [&_select]:rounded-lg [&_select]:border [&_select]:border-slate-300 [&_select]:px-3 [&_select]:py-2 [&_select]:text-sm">{children}</div></label>; }
function Empty({ text }: { text: string }) { return <div className="rounded-xl border border-slate-200 bg-white p-12 text-center"><SlidersHorizontal className="mx-auto h-10 w-10 text-slate-300" /><p className="mt-3 font-semibold text-slate-700">{text}</p></div>; }
function RankingCard({ app, position, downloading, onDownload }: { app: ApiApplication; position: number; downloading: boolean; onDownload: () => void }) {
  const candidate = app.candidato; const analysis = app.analise_match_ia; const score = app.match_score;
  return <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><div className="flex flex-wrap gap-2"><span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${position <= 3 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}><Medal className="h-3.5 w-3.5" />#{position} no ranking</span>{score === null ? <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-700">Análise pendente</span> : <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800"><Sparkles className="h-3.5 w-3.5" />{score.toFixed(0)}% match</span>}</div><h2 className="mt-3 text-xl font-bold text-slate-950">{candidate?.nome ?? `Candidato #${app.candidato_id}`}</h2><p className="mt-1 text-sm text-slate-600">{candidate?.localizacao ?? "Localização não informada"} · {candidate?.experiencia ?? "Perfil profissional em actualização"}</p></div>{app.tem_curriculo !== false && <button type="button" onClick={onDownload} disabled={downloading} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><FileDown className="h-4 w-4 text-sky-600" />{downloading ? "A abrir…" : "Consultar currículo"}</button>}</div><div className="mt-4 grid gap-3 md:grid-cols-3"><Detail title="Competências correspondentes" items={analysis?.competencias_alinhadas ?? []} tone="emerald" empty="Aguardando análise da IA." /><Detail title="Requisitos em falta" items={analysis?.requisitos_em_falta ?? []} tone="amber" empty="Aguardando análise da IA." /><div className="rounded-lg border border-violet-100 bg-violet-50/60 p-3"><p className="flex items-center gap-1.5 font-bold text-violet-950"><Lightbulb className="h-4 w-4" />Recomendação da IA</p><p className="mt-1.5 text-sm leading-relaxed text-slate-700">{analysis?.recomendacao ?? app.feedback_ia ?? "A análise será apresentada quando estiver concluída."}</p></div></div><div className="mt-3 flex flex-wrap gap-1.5">{(candidate?.competencias ?? []).map((skill) => <span key={skill} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{skill}</span>)}</div></article>;
}
function Detail({ title, items, tone, empty }: { title: string; items: string[]; tone: "emerald" | "amber"; empty: string }) { return <div className={`rounded-lg border p-3 ${tone === "emerald" ? "border-emerald-100 bg-emerald-50/60" : "border-amber-100 bg-amber-50/60"}`}><p className="font-bold text-slate-900">{title}</p>{items.length ? <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-slate-700">{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul> : <p className="mt-1.5 text-sm text-slate-600">{empty}</p>}</div>; }

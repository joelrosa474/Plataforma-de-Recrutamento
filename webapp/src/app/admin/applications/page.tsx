"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Search,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  BrainCircuit,
  Sparkles,
  Download,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  FileText,
} from "lucide-react";
import { AdminCandidaturaItem, api, getSession } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";

const PAGE_SIZE = 20;

function AdminApplicationsContent() {
  const searchParams = useSearchParams();
  const initialFalhas = searchParams.get("falhas") === "1";

  const [items, setItems] = useState<AdminCandidaturaItem[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    falhas_ia: 0,
    triagem: 0,
    entrevista: 0,
    contratado: 0,
    reprovado: 0,
  });
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState("todas");
  const [onlyFailures, setOnlyFailures] = useState(initialFalhas);
  const [retriagingId, setRetriagingId] = useState<number | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);

  useEffect(() => {
    setOnlyFailures(searchParams.get("falhas") === "1");
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadApplications = useCallback(() => {
    const session = getSession();
    if (!session) return;
    setLoading(true);
    api
      .adminApplications(
        {
          busca: debouncedSearch || undefined,
          fase_atual: phaseFilter !== "todas" ? phaseFilter : undefined,
          apenas_falhas_ia: onlyFailures,
          pagina: page,
          tamanho: PAGE_SIZE,
        },
        session.token,
      )
      .then((data) => {
        setItems(data.items);
        setTotalFiltered(data.total);
        setCounts(data.contagens);
        setError("");
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [debouncedSearch, phaseFilter, onlyFailures, page]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  async function handleRetriageSingle(item: AdminCandidaturaItem) {
    const session = getSession();
    if (!session) return;
    setRetriagingId(item.id);
    setError("");
    try {
      const res = await api.retriageAdminApplication(item.id, session.token);
      if (res.status === "ATUALIZADA") {
        setSuccessMsg(
          `Candidatura #${item.id} (${item.candidato_nome}) re-triada: ${res.score_anterior ?? "-"}% → ${res.score_novo ?? "-"}%.`,
        );
      } else {
        setSuccessMsg(`Candidatura #${item.id} ignorada: ${res.motivo || "sem alterações"}.`);
      }
      setTimeout(() => setSuccessMsg(""), 5000);
      loadApplications();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao re-executar triagem IA.");
    } finally {
      setRetriagingId(null);
    }
  }

  async function handleRetriageBatch() {
    const session = getSession();
    if (!session) return;
    setBatchRunning(true);
    setError("");
    try {
      const res = await api.retriageAdminFailures(session.token);
      setSuccessMsg(
        `Re-triagem em lote concluída: ${res.atualizadas} atualizada(s), ${res.ignoradas} ignorada(s) de ${res.processadas} processada(s).`,
      );
      setTimeout(() => setSuccessMsg(""), 6000);
      loadApplications();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao executar re-triagem em lote.");
    } finally {
      setBatchRunning(false);
    }
  }

  function handleExportCsv() {
    downloadCsv(
      "candidaturas_admin.csv",
      ["ID", "Candidato", "E-mail", "Vaga", "Empresa", "Fase", "Match Score", "Fallback IA", "Data"],
      items.map((item) => [
        item.id,
        item.candidato_nome,
        item.candidato_email,
        item.vaga_titulo,
        item.empresa_nome || "",
        item.fase_atual,
        item.match_score ?? "",
        item.is_fallback_ia ? "Sim" : "Não",
        item.data_aplicacao || "",
      ]),
    );
  }

  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Candidaturas &amp; Triagem IA</h2>
          <p className="mt-1 text-sm text-slate-500">
            Supervisione pontuações de compatibilidade, documentos rejeitados e recupere falhas de triagem da IA.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {counts.falhas_ia > 0 && (
            <button
              type="button"
              disabled={batchRunning}
              onClick={handleRetriageBatch}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
            >
              <Sparkles className={`h-4 w-4 ${batchRunning ? "animate-spin" : ""}`} />
              {batchRunning ? "A re-triar…" : `Re-triar falhas (${counts.falhas_ia})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={items.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-slate-400" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={loadApplications}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-sky-600" : "text-slate-400"}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <div
          onClick={() => {
            setPhaseFilter("todas");
            setOnlyFailures(false);
            setPage(1);
          }}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            phaseFilter === "todas" && !onlyFailures ? "border-sky-500 bg-sky-50/50 shadow-sm" : "border-slate-200 bg-white"
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.total}</p>
        </div>
        <div
          onClick={() => {
            setOnlyFailures((prev) => !prev);
            setPage(1);
          }}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            onlyFailures ? "border-amber-500 bg-amber-50/70 shadow-sm" : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex items-center gap-1.5 text-amber-600">
            <AlertTriangle className="h-3.5 w-3.5" />
            <p className="text-xs font-semibold uppercase tracking-wider">Falhas IA</p>
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.falhas_ia}</p>
        </div>
        <div
          onClick={() => {
            setPhaseFilter("Triagem");
            setOnlyFailures(false);
            setPage(1);
          }}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            phaseFilter === "Triagem" && !onlyFailures ? "border-sky-500 bg-sky-50/50 shadow-sm" : "border-slate-200 bg-white"
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-600">Triagem</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.triagem}</p>
        </div>
        <div
          onClick={() => {
            setPhaseFilter("Entrevista");
            setOnlyFailures(false);
            setPage(1);
          }}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            phaseFilter === "Entrevista" && !onlyFailures ? "border-sky-500 bg-sky-50/50 shadow-sm" : "border-slate-200 bg-white"
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-600">Entrevista</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.entrevista}</p>
        </div>
        <div
          onClick={() => {
            setPhaseFilter("Contratado");
            setOnlyFailures(false);
            setPage(1);
          }}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            phaseFilter === "Contratado" && !onlyFailures ? "border-emerald-500 bg-emerald-50/50 shadow-sm" : "border-slate-200 bg-white"
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">Contratado</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.contratado}</p>
        </div>
        <div
          onClick={() => {
            setPhaseFilter("Reprovado");
            setOnlyFailures(false);
            setPage(1);
          }}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            phaseFilter === "Reprovado" && !onlyFailures ? "border-slate-500 bg-slate-100/70 shadow-sm" : "border-slate-200 bg-white"
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Reprovado</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.reprovado}</p>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Pesquisar por candidato, e-mail, vaga ou empresa..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-4 text-sm text-slate-800 placeholder-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={onlyFailures}
            onChange={(e) => {
              setOnlyFailures(e.target.checked);
              setPage(1);
            }}
            className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
          />
          Apenas falhas de triagem IA (50%)
        </label>
      </div>

      {/* Lista */}
      <div className="space-y-3">
        {items.map((item) => {
          const canRetriage =
            item.tem_curriculo && item.fase_atual !== "Contratado" && item.fase_atual !== "Reprovado";

          return (
            <article
              key={item.id}
              className={`rounded-xl border p-5 shadow-sm transition-all ${
                item.is_fallback_ia ? "border-amber-200 bg-amber-50/30" : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono text-slate-400">#{item.id}</span>
                    <h3 className="font-bold text-slate-900">{item.candidato_nome}</h3>
                    <span className="text-xs text-slate-500">({item.candidato_email})</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      {item.fase_atual}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        item.is_fallback_ia
                          ? "bg-amber-100 text-amber-800 border border-amber-200"
                          : "bg-sky-50 text-sky-700 border border-sky-200"
                      }`}
                    >
                      Match: {item.match_score !== null && item.match_score !== undefined ? `${item.match_score}%` : "N/A"}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600">
                    Vaga: <strong className="text-slate-800">{item.vaga_titulo}</strong>
                    {item.empresa_nome ? ` · Empresa: ${item.empresa_nome}` : ""}
                    {item.data_aplicacao ? ` · ${new Date(item.data_aplicacao).toLocaleDateString("pt-PT")}` : ""}
                  </p>

                  {item.feedback_ia && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg p-2.5 mt-2">
                      {item.feedback_ia}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end lg:self-start">
                  <button
                    type="button"
                    disabled={!canRetriage || retriagingId === item.id}
                    onClick={() => handleRetriageSingle(item)}
                    title={
                      !item.tem_curriculo
                        ? "Ficheiro PDF não disponível em disco"
                        : item.fase_atual === "Contratado" || item.fase_atual === "Reprovado"
                          ? "Candidaturas em fase final não são re-triadas"
                          : "Re-executar triagem de IA"
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-40 transition-colors"
                  >
                    <BrainCircuit className={`h-3.5 w-3.5 ${retriagingId === item.id ? "animate-spin" : ""}`} />
                    {retriagingId === item.id ? "A analisar…" : "Re-triar IA"}
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-sky-600 mb-2" />
            A carregar candidaturas...
          </div>
        )}

        {!loading && items.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
            <FileText className="mx-auto h-8 w-8 text-slate-300 mb-2" />
            <p className="text-base font-semibold text-slate-800">Nenhuma candidatura encontrada</p>
            <p className="mt-1 text-sm text-slate-500">
              Ajuste os filtros aplicados ou verifique mais tarde.
            </p>
          </div>
        )}
      </div>

      {totalFiltered > PAGE_SIZE && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <span className="text-slate-600">
            Página <strong>{page}</strong> de <strong>{totalPages}</strong> ({totalFiltered} candidaturas)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronLeft className="h-4 w-4" /> Anterior
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Seguinte <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminApplicationsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">A carregar candidaturas…</div>}>
      <AdminApplicationsContent />
    </Suspense>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import {
  History,
  Search,
  RefreshCw,
  AlertCircle,
  Download,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { api, AuditLogItem, getSession } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";

const PAGE_SIZE = 25;

const ACTION_LABELS: Record<string, string> = {
  alterar_perfil: "Alteração de perfil",
  suspender_utilizador: "Suspensão de conta",
  reativar_utilizador: "Reativação de conta",
  verificar_empresa: "Verificação de empresa",
  revogar_verificacao_empresa: "Revogação de empresa",
  excluir_utilizador: "Exclusão de utilizador",
  moderar_status_vaga: "Moderação de vaga",
  excluir_vaga: "Exclusão de vaga",
  retriar_candidatura_ia: "Re-triagem IA",
  retriar_lote_ia: "Re-triagem IA em lote",
};

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("todas");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadLogs = useCallback(() => {
    const session = getSession();
    if (!session) return;
    setLoading(true);
    api
      .adminAuditLogs(
        {
          busca: debouncedSearch || undefined,
          acao: actionFilter !== "todas" ? actionFilter : undefined,
          pagina: page,
          tamanho: PAGE_SIZE,
        },
        session.token,
      )
      .then((data) => {
        setLogs(data.items);
        setTotal(data.total);
        setError("");
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [debouncedSearch, actionFilter, page]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  function handleExportCsv() {
    downloadCsv(
      "auditoria_admin.csv",
      ["ID", "Data", "Administrador", "Ação", "Tipo Alvo", "Alvo", "Motivo", "Detalhes"],
      logs.map((log) => [
        log.id,
        log.data_criacao,
        log.admin_email,
        ACTION_LABELS[log.acao] || log.acao,
        log.alvo_tipo,
        log.alvo_nome || `#${log.alvo_id ?? ""}`,
        log.motivo || "",
        log.detalhes ? JSON.stringify(log.detalhes) : "",
      ]),
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Registo de Auditoria</h2>
          <p className="mt-1 text-sm text-slate-500">
            Histórico imutável de todas as decisões administrativas, moderações e alterações de acesso.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-slate-400" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-sky-600" : "text-slate-400"}`} />
            Atualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
          <span>{error}</span>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Pesquisar por administrador, alvo ou motivo..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-4 text-sm text-slate-800 placeholder-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-500">Ação:</label>
          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          >
            <option value="todas">Todas as ações</option>
            {Object.entries(ACTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabela */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-6 py-4">Data / Hora</th>
                <th className="px-6 py-4">Administrador</th>
                <th className="px-6 py-4">Ação</th>
                <th className="px-6 py-4">Alvo</th>
                <th className="px-6 py-4">Motivo / Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="px-6 py-4 text-xs text-slate-500 whitespace-nowrap">
                    {new Date(log.data_criacao).toLocaleString("pt-PT")}
                  </td>
                  <td className="px-6 py-4 font-medium text-slate-800">{log.admin_email}</td>
                  <td className="px-6 py-4">
                    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      {ACTION_LABELS[log.acao] || log.acao}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-slate-700">
                    <span className="text-xs uppercase text-slate-400 mr-1.5">{log.alvo_tipo}</span>
                    <span className="font-medium">{log.alvo_nome || `#${log.alvo_id ?? "-"}`}</span>
                  </td>
                  <td className="px-6 py-4 text-xs text-slate-600 max-w-md">
                    {log.motivo && <p className="text-slate-800">{log.motivo}</p>}
                    {log.detalhes && (
                      <p className="mt-0.5 text-slate-400 font-mono text-[11px] break-all">
                        {JSON.stringify(log.detalhes)}
                      </p>
                    )}
                    {!log.motivo && !log.detalhes && <span className="text-slate-400">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {loading && (
          <div className="p-12 text-center text-sm text-slate-500">
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-sky-600 mb-2" />
            A carregar registo de auditoria...
          </div>
        )}

        {!loading && logs.length === 0 && (
          <div className="p-12 text-center">
            <History className="mx-auto h-8 w-8 text-slate-300 mb-2" />
            <p className="text-base font-semibold text-slate-800">Nenhum evento registado</p>
            <p className="mt-1 text-sm text-slate-500">
              As ações administrativas futuras aparecerão aqui automaticamente.
            </p>
          </div>
        )}
      </div>

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <span className="text-slate-600">
            Página <strong>{page}</strong> de <strong>{totalPages}</strong> ({total} registos)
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

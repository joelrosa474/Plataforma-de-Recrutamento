"use client";

import { Suspense, useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Shield,
  Building2,
  User,
  Trash2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Download,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Ban,
  Check,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import { api, getSession, SessionUser } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";

const PAGE_SIZE = 20;

function AdminUsersContent() {
  const searchParams = useSearchParams();
  const initialEstado = searchParams.get("estado") || "todos";

  const [users, setUsers] = useState<SessionUser[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    candidatos: 0,
    empresas: 0,
    administradores: 0,
    empresas_pendentes: 0,
    suspensos: 0,
  });
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("todos");
  const [accountStateFilter, setAccountStateFilter] = useState<string>(initialEstado);
  const [userToDelete, setUserToDelete] = useState<SessionUser | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<number | null>(null);

  // Modal de suspensão ou revogação
  const [actionModal, setActionModal] = useState<{
    kind: "suspend" | "revoke_verification";
    user: SessionUser;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");

  const session = getSession();

  useEffect(() => {
    const paramEstado = searchParams.get("estado") || "todos";
    setAccountStateFilter(paramEstado);
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadUsers = useCallback(() => {
    const currentSession = getSession();
    if (!currentSession) return;
    setLoading(true);
    api
      .adminUsers(
        {
          busca: debouncedSearch || undefined,
          tipo_perfil: roleFilter !== "todos" ? roleFilter : undefined,
          estado_conta: accountStateFilter !== "todos" ? accountStateFilter : undefined,
          pagina: page,
          tamanho: PAGE_SIZE,
        },
        currentSession.token,
      )
      .then((data) => {
        setUsers(data.items);
        setTotalFiltered(data.total);
        setCounts({
          total: data.contagens.total,
          candidatos: data.contagens.candidatos,
          empresas: data.contagens.empresas,
          administradores: data.contagens.administradores,
          empresas_pendentes: data.contagens.empresas_pendentes ?? 0,
          suspensos: data.contagens.suspensos ?? 0,
        });
        setError("");
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [debouncedSearch, roleFilter, accountStateFilter, page]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  function handleRoleFilterChange(newRole: string) {
    setRoleFilter(newRole);
    setPage(1);
  }

  function handleStateFilterChange(newState: string) {
    setAccountStateFilter(newState);
    setPage(1);
  }

  async function handleRoleChange(user: SessionUser, newRole: string) {
    if (!session || user.tipo_perfil === newRole) return;
    setUpdatingUserId(user.id);
    setError("");
    try {
      await api.updateAdminUserRole(user.id, newRole, session.token);
      setSuccessMsg(`Perfil de ${user.nome} atualizado para "${newRole}".`);
      setTimeout(() => setSuccessMsg(""), 4000);
      loadUsers();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao alterar tipo de perfil.");
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleToggleStatus(user: SessionUser, ativo: boolean, motivo?: string) {
    const currentSession = getSession();
    if (!currentSession) return;
    setUpdatingUserId(user.id);
    setError("");
    try {
      await api.updateAdminUserStatus(user.id, ativo, motivo, currentSession.token);
      setSuccessMsg(ativo ? `Conta de ${user.nome} reativada.` : `Conta de ${user.nome} suspensa.`);
      setActionModal(null);
      setActionReason("");
      setTimeout(() => setSuccessMsg(""), 4000);
      loadUsers();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao atualizar estado da conta.");
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleToggleVerification(user: SessionUser, verified: boolean, motivo?: string) {
    const currentSession = getSession();
    if (!currentSession) return;
    setUpdatingUserId(user.id);
    setError("");
    try {
      await api.updateAdminCompanyVerification(user.id, verified, motivo, currentSession.token);
      setSuccessMsg(
        verified
          ? `Empresa ${user.nome} verificada com sucesso.`
          : `Verificação da empresa ${user.nome} revogada.`,
      );
      setActionModal(null);
      setActionReason("");
      setTimeout(() => setSuccessMsg(""), 4000);
      loadUsers();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao atualizar verificação da empresa.");
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleDeleteUser() {
    if (!session || !userToDelete) return;
    setDeletingUser(true);
    setError("");
    try {
      await api.deleteAdminUser(userToDelete.id, session.token);
      setSuccessMsg(`Utilizador ${userToDelete.nome} removido com sucesso.`);
      setUserToDelete(null);
      setTimeout(() => setSuccessMsg(""), 4000);
      loadUsers();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao excluir utilizador.");
    } finally {
      setDeletingUser(false);
    }
  }

  function handleExportCsv() {
    downloadCsv(
      "utilizadores_plataforma.csv",
      ["ID", "Nome", "E-mail", "Perfil", "Estado", "Empresa Verificada", "Localização"],
      users.map((u) => [
        u.id,
        u.nome,
        u.email,
        u.tipo_perfil,
        u.ativo === false ? "Suspenso" : "Ativo",
        u.tipo_perfil === "Empresa" ? (u.empresa_verificada === false ? "Pendente" : "Verificada") : "N/A",
        u.localizacao || "",
      ]),
    );
  }

  const getRoleBadge = (role: string) => {
    switch (role) {
      case "Administrador":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "Empresa":
        return "bg-purple-50 text-purple-700 border-purple-200";
      case "Candidato":
      default:
        return "bg-sky-50 text-sky-700 border-sky-200";
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Gestão de Utilizadores</h2>
          <p className="mt-1 text-sm text-slate-500">
            Controle de acessos, verificação de empresas, suspensão e gestão de contas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={users.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-slate-400" />
            Exportar CSV
          </button>
          <button
            onClick={loadUsers}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-sky-600" : "text-slate-400"}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <div
          onClick={() => {
            handleRoleFilterChange("todos");
            handleStateFilterChange("todos");
          }}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            roleFilter === "todos" && accountStateFilter === "todos"
              ? "border-sky-500 bg-sky-50/50 shadow-sm"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Todos</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.total}</p>
        </div>
        <div
          onClick={() => handleRoleFilterChange("Candidato")}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            roleFilter === "Candidato" ? "border-sky-500 bg-sky-50/50 shadow-sm" : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-sky-600">
            <User className="h-3.5 w-3.5" />
            <p className="text-xs font-semibold uppercase tracking-wider">Candidatos</p>
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.candidatos}</p>
        </div>
        <div
          onClick={() => handleRoleFilterChange("Empresa")}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            roleFilter === "Empresa" ? "border-purple-500 bg-purple-50/50 shadow-sm" : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-purple-600">
            <Building2 className="h-3.5 w-3.5" />
            <p className="text-xs font-semibold uppercase tracking-wider">Empresas</p>
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.empresas}</p>
        </div>
        <div
          onClick={() => handleRoleFilterChange("Administrador")}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            roleFilter === "Administrador" ? "border-amber-500 bg-amber-50/50 shadow-sm" : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-amber-600">
            <Shield className="h-3.5 w-3.5" />
            <p className="text-xs font-semibold uppercase tracking-wider">Admins</p>
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.administradores}</p>
        </div>
        <div
          onClick={() => handleStateFilterChange(accountStateFilter === "pendentes_verificacao" ? "todos" : "pendentes_verificacao")}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            accountStateFilter === "pendentes_verificacao"
              ? "border-indigo-500 bg-indigo-50/60 shadow-sm"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-indigo-600">
            <ShieldAlert className="h-3.5 w-3.5" />
            <p className="text-xs font-semibold uppercase tracking-wider">Pendentes</p>
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.empresas_pendentes}</p>
        </div>
        <div
          onClick={() => handleStateFilterChange(accountStateFilter === "suspensos" ? "todos" : "suspensos")}
          className={`cursor-pointer rounded-xl border p-4 transition-all ${
            accountStateFilter === "suspensos"
              ? "border-red-500 bg-red-50/60 shadow-sm"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-red-600">
            <Ban className="h-3.5 w-3.5" />
            <p className="text-xs font-semibold uppercase tracking-wider">Suspensos</p>
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-900">{counts.suspensos}</p>
        </div>
      </div>

      {/* Alertas */}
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

      {/* Barra de Filtros e Busca */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Pesquisar por nome, e-mail ou localização..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-4 text-sm text-slate-800 placeholder-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Perfil:</label>
            <select
              value={roleFilter}
              onChange={(e) => handleRoleFilterChange(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="todos">Todos ({counts.total})</option>
              <option value="Candidato">Candidatos ({counts.candidatos})</option>
              <option value="Empresa">Empresas ({counts.empresas})</option>
              <option value="Administrador">Administradores ({counts.administradores})</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Estado:</label>
            <select
              value={accountStateFilter}
              onChange={(e) => handleStateFilterChange(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="todos">Todos</option>
              <option value="ativos">Ativos</option>
              <option value="suspensos">Suspensos ({counts.suspensos})</option>
              <option value="pendentes_verificacao">Empresas Pendentes ({counts.empresas_pendentes})</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tabela de Utilizadores */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-6 py-4">Utilizador</th>
                <th className="px-6 py-4">Perfil / Cargo</th>
                <th className="px-6 py-4">Estado</th>
                <th className="px-6 py-4">Localização</th>
                <th className="px-6 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((user) => {
                const isCurrentAdmin = session?.user.id === user.id;
                const isActive = user.ativo !== false;
                const isVerifiedCompany = user.empresa_verificada !== false;
                const initials = user.nome
                  .split(" ")
                  .filter(Boolean)
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();

                return (
                  <tr key={user.id} className={`hover:bg-slate-50/70 transition-colors ${!isActive ? "bg-red-50/30" : ""}`}>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700 border border-slate-200">
                          {initials}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">{user.nome}</span>
                            {isCurrentAdmin && (
                              <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                                Você
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-slate-500">{user.email}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${getRoleBadge(user.tipo_perfil)}`}>
                          {user.tipo_perfil}
                        </span>
                        {!isCurrentAdmin && (
                          <select
                            disabled={updatingUserId === user.id}
                            value={user.tipo_perfil}
                            onChange={(e) => handleRoleChange(user, e.target.value)}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 hover:border-slate-300 focus:border-sky-500 focus:outline-none"
                            title="Alterar perfil do utilizador"
                          >
                            <option value="Candidato">Mudar para Candidato</option>
                            <option value="Empresa">Mudar para Empresa</option>
                            <option value="Administrador">Mudar para Administrador</option>
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col gap-1 items-start">
                        <span
                          title={!isActive && user.motivo_suspensao ? `Motivo: ${user.motivo_suspensao}` : undefined}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            isActive
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-red-100 text-red-700 border border-red-200"
                          }`}
                        >
                          {isActive ? "Ativo" : "Suspenso"}
                        </span>
                        {user.tipo_perfil === "Empresa" && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              isVerifiedCompany
                                ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                                : "bg-amber-50 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {isVerifiedCompany ? "Verificada" : "Aguarda verificação"}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      {user.localizacao ? (
                        <span>{user.localizacao}</span>
                      ) : (
                        <span className="text-slate-400 italic">Não informada</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {user.tipo_perfil === "Empresa" && (
                          <>
                            {isVerifiedCompany ? (
                              <button
                                type="button"
                                disabled={updatingUserId === user.id}
                                onClick={() => {
                                  setActionReason("");
                                  setActionModal({ kind: "revoke_verification", user });
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-amber-50 hover:text-amber-700 transition-colors"
                                title="Revogar verificação da empresa"
                              >
                                <ShieldAlert className="h-3.5 w-3.5" /> Revogar
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={updatingUserId === user.id}
                                onClick={() => handleToggleVerification(user, true)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
                                title="Aprovar e verificar empresa"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" /> Verificar
                              </button>
                            )}
                            <Link
                              href={`/admin/moderation?empresa_id=${user.id}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                              title="Ver vagas desta empresa"
                            >
                              Vagas <ExternalLink className="h-3 w-3" />
                            </Link>
                          </>
                        )}

                        {!isCurrentAdmin ? (
                          <>
                            {isActive ? (
                              <button
                                type="button"
                                disabled={updatingUserId === user.id}
                                onClick={() => {
                                  setActionReason("");
                                  setActionModal({ kind: "suspend", user });
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors"
                                title="Suspender conta"
                              >
                                <Ban className="h-3.5 w-3.5" /> Suspender
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={updatingUserId === user.id}
                                onClick={() => handleToggleStatus(user, true)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
                                title="Reativar conta"
                              >
                                <Check className="h-3.5 w-3.5" /> Reativar
                              </button>
                            )}

                            <button
                              onClick={() => setUserToDelete(user)}
                              className="inline-flex items-center gap-1 rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                              title="Excluir utilizador"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Protegido</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {loading && (
          <div className="p-12 text-center text-sm text-slate-500">
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-sky-600 mb-2" />
            Carregando utilizadores...
          </div>
        )}

        {!loading && users.length === 0 && (
          <div className="p-12 text-center">
            <p className="text-base font-semibold text-slate-800">Nenhum utilizador encontrado</p>
            <p className="mt-1 text-sm text-slate-500">
              {debouncedSearch || roleFilter !== "todos" || accountStateFilter !== "todos"
                ? "Tente ajustar os termos de pesquisa ou remover os filtros aplicados."
                : "Ainda não existem utilizadores registados na plataforma."}
            </p>
          </div>
        )}
      </div>

      {/* Paginação */}
      {totalFiltered > PAGE_SIZE && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <span className="text-slate-600">
            Página <strong>{page}</strong> de <strong>{totalPages}</strong> ({totalFiltered} registos)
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

      {/* Modal de Suspensão ou Revogação */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">
              {actionModal.kind === "suspend"
                ? `Suspender conta de ${actionModal.user.nome}`
                : `Revogar verificação de ${actionModal.user.nome}`}
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              {actionModal.kind === "suspend"
                ? "O utilizador deixará de conseguir iniciar sessão e aceder à plataforma, mantendo o histórico preservado."
                : "A empresa deixará de poder publicar novas vagas ou pesquisar no Banco de Talentos até ser verificada novamente."}
            </p>
            <label className="mt-4 block text-xs font-semibold text-slate-700">
              Motivo (opcional)
              <textarea
                rows={3}
                maxLength={500}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Descreva o motivo desta decisão administrativa..."
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800 outline-none focus:border-sky-500 focus:bg-white"
              />
            </label>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={updatingUserId === actionModal.user.id}
                onClick={() =>
                  actionModal.kind === "suspend"
                    ? handleToggleStatus(actionModal.user, false, actionReason)
                    : handleToggleVerification(actionModal.user, false, actionReason)
                }
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {updatingUserId === actionModal.user.id ? "A guardar…" : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Exclusão */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600 mb-4">
              <Trash2 className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Excluir Utilizador</h3>
            <p className="mt-2 text-sm text-slate-600">
              Tem a certeza de que deseja excluir o utilizador{" "}
              <strong className="text-slate-800">{userToDelete.nome}</strong> ({userToDelete.email})?
              Esta ação removerá permanentemente a conta, candidaturas e currículos associados.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDeleteUser}
                disabled={deletingUser}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {deletingUser ? "A excluir…" : "Confirmar Exclusão"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">A carregar utilizadores…</div>}>
      <AdminUsersContent />
    </Suspense>
  );
}

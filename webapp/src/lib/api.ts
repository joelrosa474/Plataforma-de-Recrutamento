export type ApiJob = {
  id: number;
  empresa_id: number;
  titulo: string;
  descricao: string;
  status: "Aberta" | "Fechada" | "Pausada";
  requisitos: string[];
  localizacao?: string | null;
  modalidade?: string | null;
  area?: string | null;
  data_criacao: string;
};
export type RecommendedJob = ApiJob & { match_score: number; motivos: string[] };

export type ApiApplication = {
  id: number;
  vaga_id: number;
  candidato_id: number;
  fase_atual: "Triagem" | "Entrevista" | "Contratado" | "Reprovado";
  match_score: number | null;
  vaga_titulo?: string | null;
  vaga_localizacao?: string | null;
  vaga_modalidade?: string | null;
  vaga_status?: string | null;
  feedback_ia?: string | null;
  analise_match_ia?: {
    competencias_alinhadas: string[];
    requisitos_em_falta: string[];
    evidencias_experiencia: string[];
    recomendacao: string;
  } | null;
  curriculo_nome?: string | null;
  entrevista_data?: string | null;
  entrevista_link?: string | null;
  entrevista_notas?: string | null;
  roteiro_entrevista?: { pergunta: string; criterio_avaliacao: string; nota?: number | null; observacao?: string }[] | null;
  tem_curriculo?: boolean;
  data_aplicacao: string;
  candidato?: {
    id: number;
    nome: string;
    email: string;
    localizacao?: string | null;
    competencias?: string[];
    experiencia?: string | null;
    linkedin_url?: string | null;
    github_url?: string | null;
  } | null;
};

export type JobPage = { items: ApiJob[]; total: number; pagina: number; tamanho: number };
export type MetricItem = { label: string; total: number };

export type SystemHealth = {
  banco_dados_ok: boolean;
  ia_estado: "operacional" | "contingencia" | "desativada" | string;
  ia_chave_configurada: boolean;
  ia_modelo_principal: string;
  ia_modelo_secundario: string;
  ia_em_cooldown: boolean;
  ia_cooldown_restante_segundos: number;
  candidaturas_fallback_ia: number;
  email_ativo: boolean;
  email_provedor: string;
};

export type DailyTrendItem = { data: string; vagas: number; candidaturas: number };

export type AdminSummary = {
  usuarios: number;
  empresas: number;
  candidatos: number;
  empresas_pendentes?: number;
  usuarios_suspensos?: number;
  vagas: number;
  candidaturas: number;
  triagens_ia_total?: number;
  media_match_score?: number;
  taxa_triagem_ia?: number;
  compatibilidade_alta?: number;
  compatibilidade_media?: number;
  compatibilidade_baixa?: number;
  vagas_abertas?: number;
  vagas_pausadas?: number;
  vagas_fechadas?: number;
  vagas_por_modalidade?: MetricItem[];
  top_areas?: MetricItem[];
  candidaturas_por_fase?: MetricItem[];
  novas_vagas_7d?: number;
  novas_candidaturas_7d?: number;
  serie_30d?: DailyTrendItem[];
  saude_sistema?: SystemHealth;
};

export type AdminCandidaturaItem = {
  id: number;
  vaga_id: number;
  vaga_titulo: string;
  empresa_nome?: string | null;
  candidato_id: number;
  candidato_nome: string;
  candidato_email: string;
  fase_atual: "Triagem" | "Entrevista" | "Contratado" | "Reprovado" | string;
  match_score?: number | null;
  feedback_ia?: string | null;
  curriculo_nome?: string | null;
  tem_curriculo: boolean;
  is_fallback_ia: boolean;
  data_aplicacao?: string | null;
};

export type AdminApplicationsPage = {
  items: AdminCandidaturaItem[];
  total: number;
  pagina: number;
  tamanho: number;
  contagens: {
    total: number;
    falhas_ia: number;
    triagem: number;
    entrevista: number;
    contratado: number;
    reprovado: number;
  };
};

export type AdminRetriageResult = {
  status: string;
  motivo?: string | null;
  score_anterior?: number | null;
  score_novo?: number | null;
};

export type AdminBatchRetriageResult = {
  processadas: number;
  atualizadas: number;
  ignoradas: number;
  detalhes: Array<Record<string, unknown>>;
};

export type AdminUsersPage = {
  items: SessionUser[];
  total: number;
  pagina: number;
  tamanho: number;
  contagens: {
    total: number;
    candidatos: number;
    empresas: number;
    administradores: number;
    empresas_pendentes?: number;
    suspensos?: number;
  };
};

export type AuditLogItem = {
  id: number;
  admin_id?: number | null;
  admin_email: string;
  acao: string;
  alvo_tipo: string;
  alvo_id?: number | null;
  alvo_nome?: string | null;
  motivo?: string | null;
  detalhes?: Record<string, unknown> | null;
  data_criacao: string;
};

export type AuditLogPage = {
  items: AuditLogItem[];
  total: number;
  pagina: number;
  tamanho: number;
};

export type AdminJobsPage = {
  items: AdminJob[];
  total: number;
  pagina: number;
  tamanho: number;
  contagens: {
    total: number;
    abertas: number;
    pausadas: number;
    fechadas: number;
  };
};
export type AdminJob = {
  id: number;
  empresa_id?: number | null;
  empresa_nome?: string | null;
  empresa_email?: string | null;
  titulo: string;
  descricao: string;
  status: "Aberta" | "Fechada" | "Pausada";
  requisitos: string[];
  localizacao?: string | null;
  modalidade?: string | null;
  area?: string | null;
  data_criacao?: string | null;
  total_candidaturas: number;
};
export type Notification = { id: number; titulo: string; mensagem: string; lida: boolean; data_criacao: string };

export type SessionUser = {
  id: number;
  nome: string;
  email: string;
  tipo_perfil: string;
  localizacao?: string | null;
  experiencia?: string | null;
  competencias?: string[];
  linkedin_url?: string | null;
  github_url?: string | null;
  perfil_publico_talentos?: boolean;
  ativo?: boolean;
  empresa_verificada?: boolean;
  motivo_suspensao?: string | null;
};
export type Talent = Pick<SessionUser, "id" | "nome" | "email" | "localizacao" | "experiencia" | "competencias" | "linkedin_url" | "github_url">;
export type TalentPage = { items: Talent[]; total: number; pagina: number; tamanho: number };

export type ApiFieldError = { loc?: Array<string | number>; msg?: string; type?: string };

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly requestId?: string,
    public readonly fields?: ApiFieldError[],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type ClientSession = { token?: string; user: SessionUser };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const session = getSession();
  const headers = new Headers(init?.headers);
  if (session?.token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${session.token}`);
  }
  const options: RequestInit = {
    credentials: "include", // Envia cookies HttpOnly quando suportados pelo browser
    ...init,
    headers,
  };
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, options);
  } catch {
    throw new ApiError(
      "Não foi possível ligar ao servidor. Verifique a sua ligação e tente novamente.",
      "network_error",
      0,
    );
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const error = payload?.error;
    const fields: ApiFieldError[] | undefined = error?.fields;
    let message: string = error?.message ?? payload?.detail ?? "Não foi possível concluir a operação.";
    if (Array.isArray(fields) && fields.length > 0 && fields[0]?.msg) {
      const firstLoc = fields[0].loc?.filter((p) => p !== "body").join(".");
      const cleanedMsg = String(fields[0].msg).replace(/^Value error,\s*/i, "");
      message = firstLoc ? `${firstLoc}: ${cleanedMsg}` : cleanedMsg;
    }
    throw new ApiError(
      message,
      error?.code ?? "request_failed",
      error?.status ?? response.status,
      error?.request_id ?? response.headers.get("X-Request-Id") ?? undefined,
      fields,
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  register: (data: { nome: string; email: string; senha: string; tipo_perfil: string }) =>
    request<SessionUser>("/api/auth/registrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  login: async (email: string, senha: string) => {
    const body = new URLSearchParams({ username: email, password: senha });
    return request<{ access_token: string; token_type: string; usuario: SessionUser }>("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  },
  logout: () => {
    clearSession();
    return request<{ message: string }>("/api/auth/logout", { method: "POST" });
  },
  requestPasswordReset: (email: string) =>
    request<{ message: string; debug_token?: string; debug_reset_link?: string }>("/api/auth/recuperar-senha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, nova_senha: string) =>
    request<{ message: string }>("/api/auth/redefinir-senha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, nova_senha }),
    }),
  listJobs: () => request<ApiJob[]>("/api/vagas/"),
  searchJobs: (filters: { termo?: string; localizacao?: string; modalidade?: string; area?: string; pagina?: number } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, String(value)); });
    return request<JobPage>(`/api/vagas/busca?${params.toString()}`);
  },
  recommendedJobs: (token?: string) => request<RecommendedJob[]>("/api/vagas/recomendadas", { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  getJob: (id: number) => request<ApiJob>(`/api/vagas/${id}`),
  myJobs: (token?: string) => request<ApiJob[]>("/api/vagas/minhas", { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  createJob: (data: Pick<ApiJob, "titulo" | "descricao" | "requisitos" | "localizacao" | "modalidade" | "area">, token?: string) =>
    request<ApiJob>("/api/vagas/", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) }),
  updateJob: (id: number, data: Pick<ApiJob, "titulo" | "descricao" | "requisitos" | "localizacao" | "modalidade" | "area">, token?: string) => request<ApiJob>(`/api/vagas/${id}`, { method: "PUT", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) }),
  pauseJob: (id: number, token?: string) => request<ApiJob>(`/api/vagas/${id}/pausar`, { method: "PUT", headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  reopenJob: (id: number, token?: string) => request<ApiJob>(`/api/vagas/${id}/reabrir`, { method: "PUT", headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  closeJob: (id: number, token?: string) =>
    request<ApiJob>(`/api/vagas/${id}/fechar`, { method: "PUT", headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  deleteJob: (id: number, token?: string) => request<void>(`/api/vagas/${id}`, { method: "DELETE", headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  apply: (jobId: number, resume: File, token?: string) => {
    const body = new FormData();
    body.append("vaga_id", String(jobId));
    body.append("curriculo_pdf", resume);
    return request<ApiApplication>("/api/candidaturas/", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body });
  },
  myApplications: (token?: string) => request<ApiApplication[]>("/api/candidaturas/minhas", { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  applicationsByJob: (jobId: number, token?: string) => request<ApiApplication[]>(`/api/candidaturas/vaga/${jobId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  downloadResume: async (applicationId: number, token?: string): Promise<Blob> => {
    const authToken = token || getSession()?.token;
    let res: Response;
    try {
      res = await fetch(`${API_URL}/api/candidaturas/${applicationId}/curriculo`, {
        credentials: "include",
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
      });
    } catch {
      throw new ApiError("Não foi possível ligar ao servidor. Verifique a sua ligação e tente novamente.", "network_error", 0);
    }
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      const error = err?.error;
      throw new ApiError(
        error?.message ?? err?.detail ?? "Não foi possível descarregar o currículo.",
        error?.code ?? "resume_download_failed",
        error?.status ?? res.status,
        error?.request_id ?? res.headers.get("X-Request-Id") ?? undefined,
        error?.fields,
      );
    }
    return res.blob();
  },
  updateApplicationPhase: (id: number, fase_atual: ApiApplication["fase_atual"], token?: string) => request<ApiApplication>(`/api/candidaturas/${id}/fase`, { method: "PUT", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ fase_atual }) }),
  scheduleInterview: (id: number, data: { entrevista_data: string; entrevista_link?: string; entrevista_notas?: string }, token?: string) => request<ApiApplication>(`/api/candidaturas/${id}/entrevista`, { method: "PUT", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) }),
  generateInterviewGuide: (id: number, token?: string) => request<ApiApplication>(`/api/candidaturas/${id}/roteiro-entrevista`, { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  saveInterviewGuide: (id: number, roteiro_entrevista: NonNullable<ApiApplication["roteiro_entrevista"]>, token?: string) => request<ApiApplication>(`/api/candidaturas/${id}/roteiro-entrevista`, { method: "PUT", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ roteiro_entrevista }) }),
  myProfile: (token?: string) => request<SessionUser>("/api/auth/me", { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  updateProfile: (data: Pick<SessionUser, "nome" | "localizacao" | "experiencia" | "competencias" | "linkedin_url" | "github_url" | "perfil_publico_talentos">, token?: string) => request<SessionUser>("/api/auth/me", { method: "PUT", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) }),
  candidateProfile: (id: number, token?: string) => request<SessionUser>(`/api/auth/candidatos/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  searchTalents: (filters: { termo?: string; localizacao?: string; pagina?: number } = {}, token?: string) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, String(value)); });
    return request<TalentPage>(`/api/talentos/?${params.toString()}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  },
  updateEmail: (email: string, senha_atual: string, token?: string) => request<SessionUser>("/api/auth/me/email", { method: "PUT", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ email, senha_atual }) }),
  updatePassword: (senha_atual: string, nova_senha: string, token?: string) => request<void>("/api/auth/me/senha", { method: "PUT", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ senha_atual, nova_senha }) }),
  deleteAccount: (senha_atual: string, token?: string) => request<void>("/api/auth/me", { method: "DELETE", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ senha_atual }) }),
  adminSummary: (token?: string) => request<AdminSummary>("/api/admin/resumo", { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  adminUsers: (
    filters: { busca?: string; tipo_perfil?: string; estado_conta?: string; pagina?: number; tamanho?: number } = {},
    token?: string,
  ) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        params.set(key, String(value));
      }
    });
    const qs = params.toString();
    return request<AdminUsersPage>(`/api/admin/usuarios${qs ? `?${qs}` : ""}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
  updateAdminUserRole: (id: number, tipo_perfil: string, token?: string) =>
    request<SessionUser>(`/api/admin/usuarios/${id}/perfil`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ tipo_perfil }),
    }),
  updateAdminUserStatus: (id: number, ativo: boolean, motivo?: string, token?: string) =>
    request<SessionUser>(`/api/admin/usuarios/${id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ativo, motivo: motivo?.trim() || undefined }),
    }),
  updateAdminCompanyVerification: (id: number, empresa_verificada: boolean, motivo?: string, token?: string) =>
    request<SessionUser>(`/api/admin/usuarios/${id}/verificacao`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ empresa_verificada, motivo: motivo?.trim() || undefined }),
    }),
  adminAuditLogs: (
    filters: { busca?: string; acao?: string; pagina?: number; tamanho?: number } = {},
    token?: string,
  ) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        params.set(key, String(value));
      }
    });
    const qs = params.toString();
    return request<AuditLogPage>(`/api/admin/auditoria${qs ? `?${qs}` : ""}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
  adminApplications: (
    filters: { busca?: string; fase_atual?: string; apenas_falhas_ia?: boolean; vaga_id?: number; pagina?: number; tamanho?: number } = {},
    token?: string,
  ) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "" && value !== false) {
        params.set(key, String(value));
      }
    });
    const qs = params.toString();
    return request<AdminApplicationsPage>(`/api/admin/candidaturas${qs ? `?${qs}` : ""}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
  retriageAdminApplication: (id: number, token?: string) =>
    request<AdminRetriageResult>(`/api/admin/candidaturas/${id}/re-triar`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
  retriageAdminFailures: (token?: string) =>
    request<AdminBatchRetriageResult>("/api/admin/candidaturas/re-triar-falhas", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
  deleteAdminUser: (id: number, token?: string) =>
    request<void>(`/api/admin/usuarios/${id}`, {
      method: "DELETE",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
  adminJobs: (
    filters: { busca?: string; status?: string; empresa_id?: number; pagina?: number; tamanho?: number } = {},
    token?: string,
  ) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        params.set(key, String(value));
      }
    });
    const qs = params.toString();
    return request<AdminJobsPage>(`/api/admin/vagas${qs ? `?${qs}` : ""}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
  updateAdminJobStatus: (id: number, status: AdminJob["status"], motivo?: string, token?: string) =>
    request<AdminJob>(`/api/admin/vagas/${id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ status, motivo: motivo?.trim() || undefined }),
    }),
  deleteAdminJob: (id: number, motivo?: string, token?: string) => {
    const qs = motivo?.trim() ? `?motivo=${encodeURIComponent(motivo.trim())}` : "";
    return request<void>(`/api/admin/vagas/${id}${qs}`, {
      method: "DELETE",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
  notifications: (token?: string) => request<Notification[]>("/api/notificacoes/", { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  readNotification: (id: number, token?: string) => request<Notification>(`/api/notificacoes/${id}/lida`, { method: "PUT", headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  readAllNotifications: (token?: string) => request<void>("/api/notificacoes/ler-todas", { method: "PUT", headers: token ? { Authorization: `Bearer ${token}` } : {} }),
  notificationsStreamUrl: (token?: string) => `${API_URL}/api/notificacoes/stream${token ? `?token=${encodeURIComponent(token)}` : ""}`,
};

export function getSession(): ClientSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem("rh-session");
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as { token?: string; user?: SessionUser };
    return stored.user ? { token: stored.token || undefined, user: stored.user } : null;
  } catch {
    window.localStorage.removeItem("rh-session");
    return null;
  }
}

export function saveSession(token: string | undefined, user: SessionUser) {
  if (typeof window === "undefined") return;
  const existing = getSession();
  const tokenToSave = token || existing?.token;
  window.localStorage.setItem("rh-session", JSON.stringify({ token: tokenToSave, user }));
  window.dispatchEvent(new Event("rh-session-updated"));
}

export function clearSession() {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem("rh-session");
    window.dispatchEvent(new Event("rh-session-updated"));
  }
}

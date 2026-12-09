import json
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, case, func, or_
from sqlalchemy.orm import Session, aliased

from src.adapters.api.dependencies import get_current_admin
from src.adapters.api.auth_router import UsuarioResponse, email_service
from src.adapters.api.candidaturas_router import ai_screener, storage_service
from src.adapters.api.notificacoes_router import criar_notificacao
from src.application.services.retriagem_service import is_fallback_feedback, re_triar_candidatura
from src.application.use_cases.autenticacao import AutenticacaoUseCase
from src.infrastructure.database.config import check_db_health, get_db
from src.infrastructure.database.models import (
    AuditLogModel,
    CandidaturaModel,
    NotificacaoModel,
    UsuarioModel,
    VagaModel,
)
from src.infrastructure.repositories.usuario_repository_sqlalchemy import UsuarioRepositorySQLAlchemy

router = APIRouter(prefix="/api/admin", tags=["Administração"])


def _escape_like(valor: str) -> str:
    return valor.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if isinstance(dt, datetime) and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def registrar_auditoria(
    db: Session,
    admin: object,
    acao: str,
    alvo_tipo: str,
    alvo_id: Optional[int],
    alvo_nome: Optional[str],
    motivo: Optional[str] = None,
    detalhes: Optional[dict] = None,
) -> AuditLogModel:
    """Regista uma ação administrativa na tabela audit_logs (sem dar commit isolado)."""
    motivo_limpo = (motivo or "").strip() or None
    item = AuditLogModel(
        admin_id=getattr(admin, "id", None),
        admin_email=getattr(admin, "email", None) or "sistema",
        acao=acao,
        alvo_tipo=alvo_tipo,
        alvo_id=alvo_id,
        alvo_nome=alvo_nome,
        motivo=motivo_limpo,
        detalhes_json=json.dumps(detalhes, ensure_ascii=False) if detalhes else None,
        data_criacao=datetime.now(timezone.utc),
    )
    db.add(item)
    return item


class MetricItem(BaseModel):
    label: str
    total: int


class DailyTrendItem(BaseModel):
    data: str
    vagas: int
    candidaturas: int


class SystemHealthResponse(BaseModel):
    banco_dados_ok: bool
    ia_estado: str  # "operacional" | "contingencia" | "desativada"
    ia_chave_configurada: bool
    ia_modelo_principal: str
    ia_modelo_secundario: str
    ia_em_cooldown: bool
    ia_cooldown_restante_segundos: int = 0
    candidaturas_fallback_ia: int = 0
    email_ativo: bool
    email_provedor: str


class ResumoAdmin(BaseModel):
    usuarios: int
    empresas: int
    candidatos: int
    empresas_pendentes: int = 0
    usuarios_suspensos: int = 0
    vagas: int
    candidaturas: int
    # Métricas de IA (Gemini Screener)
    triagens_ia_total: int = 0
    media_match_score: float = 0.0
    taxa_triagem_ia: float = 0.0
    compatibilidade_alta: int = 0
    compatibilidade_media: int = 0
    compatibilidade_baixa: int = 0
    # Distribuição de vagas
    vagas_abertas: int = 0
    vagas_pausadas: int = 0
    vagas_fechadas: int = 0
    vagas_por_modalidade: list[MetricItem] = []
    top_areas: list[MetricItem] = []
    # Candidaturas por fase
    candidaturas_por_fase: list[MetricItem] = []
    # Atividade recente (7 dias e série de 30 dias)
    novas_vagas_7d: int = 0
    novas_candidaturas_7d: int = 0
    serie_30d: list[DailyTrendItem] = []
    # Saúde real do sistema
    saude_sistema: SystemHealthResponse


class UsuariosContagens(BaseModel):
    total: int
    candidatos: int
    empresas: int
    administradores: int
    empresas_pendentes: int = 0
    suspensos: int = 0


class AdminUsuariosPage(BaseModel):
    items: list[UsuarioResponse]
    total: int
    pagina: int
    tamanho: int
    contagens: UsuariosContagens


class VagasContagens(BaseModel):
    total: int
    abertas: int
    pausadas: int
    fechadas: int


class AdminVagaResponse(BaseModel):
    id: int
    empresa_id: Optional[int] = None
    empresa_nome: Optional[str] = None
    empresa_email: Optional[str] = None
    titulo: str
    descricao: str
    status: str
    requisitos: list[str] = []
    localizacao: Optional[str] = None
    modalidade: Optional[str] = None
    area: Optional[str] = None
    data_criacao: Optional[datetime] = None
    total_candidaturas: int = 0


class AdminVagasPage(BaseModel):
    items: list[AdminVagaResponse]
    total: int
    pagina: int
    tamanho: int
    contagens: VagasContagens


class AtualizarStatusVagaRequest(BaseModel):
    status: str
    motivo: Optional[str] = Field(default=None, max_length=500)


class AtualizarPerfilUsuarioRequest(BaseModel):
    tipo_perfil: str


class AtualizarStatusUsuarioRequest(BaseModel):
    ativo: bool
    motivo: Optional[str] = Field(default=None, max_length=500)


class VerificarEmpresaRequest(BaseModel):
    empresa_verificada: bool
    motivo: Optional[str] = Field(default=None, max_length=500)


class AuditLogItemResponse(BaseModel):
    id: int
    admin_id: Optional[int] = None
    admin_email: str
    acao: str
    alvo_tipo: str
    alvo_id: Optional[int] = None
    alvo_nome: Optional[str] = None
    motivo: Optional[str] = None
    detalhes: Optional[dict] = None
    data_criacao: datetime


class AuditLogPage(BaseModel):
    items: list[AuditLogItemResponse]
    total: int
    pagina: int
    tamanho: int


@router.get("/resumo", response_model=ResumoAdmin)
def resumo(_: object = Depends(get_current_admin), db: Session = Depends(get_db)):
    sete_dias_atras = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=7)

    # Contagens gerais
    total_usuarios = db.query(func.count(UsuarioModel.id)).scalar() or 0
    total_empresas = db.query(func.count(UsuarioModel.id)).filter(UsuarioModel.tipo_perfil == "Empresa").scalar() or 0
    total_candidatos = db.query(func.count(UsuarioModel.id)).filter(UsuarioModel.tipo_perfil == "Candidato").scalar() or 0
    empresas_pendentes = (
        db.query(func.count(UsuarioModel.id))
        .filter(UsuarioModel.tipo_perfil == "Empresa", UsuarioModel.empresa_verificada == 0)
        .scalar()
        or 0
    )
    usuarios_suspensos = db.query(func.count(UsuarioModel.id)).filter(UsuarioModel.ativo == 0).scalar() or 0
    total_vagas = db.query(func.count(VagaModel.id)).scalar() or 0
    total_candidaturas = db.query(func.count(CandidaturaModel.id)).scalar() or 0

    # Métricas da IA agregadas diretamente em SQL
    ia_total, ia_avg, comp_alta, comp_media, comp_baixa = (
        db.query(
            func.count(CandidaturaModel.id),
            func.avg(CandidaturaModel.match_score),
            func.sum(case((CandidaturaModel.match_score >= 70, 1), else_=0)),
            func.sum(case((and_(CandidaturaModel.match_score >= 40, CandidaturaModel.match_score < 70), 1), else_=0)),
            func.sum(case((CandidaturaModel.match_score < 40, 1), else_=0)),
        )
        .filter(CandidaturaModel.match_score.isnot(None))
        .one()
    )
    triagens_ia_total = int(ia_total or 0)
    media_match_score = round(float(ia_avg or 0.0), 1) if triagens_ia_total > 0 else 0.0
    taxa_triagem_ia = round((triagens_ia_total / total_candidaturas * 100), 1) if total_candidaturas > 0 else 0.0

    fallback_50_count = (
        db.query(func.count(CandidaturaModel.id))
        .filter(
            CandidaturaModel.match_score == 50.0,
            or_(
                CandidaturaModel.feedback_ia.like("Nao foi possivel gerar%"),
                CandidaturaModel.feedback_ia.like("Analise automatica desativada%"),
            ),
        )
        .scalar()
        or 0
    )

    # Distribuição de Vagas por status
    vagas_abertas = db.query(func.count(VagaModel.id)).filter(VagaModel.status == "Aberta").scalar() or 0
    vagas_pausadas = db.query(func.count(VagaModel.id)).filter(VagaModel.status == "Pausada").scalar() or 0
    vagas_fechadas = db.query(func.count(VagaModel.id)).filter(VagaModel.status == "Fechada").scalar() or 0

    # Distribuição por Modalidade
    mod_results = (
        db.query(VagaModel.modalidade, func.count(VagaModel.id))
        .filter(VagaModel.modalidade.isnot(None))
        .group_by(VagaModel.modalidade)
        .all()
    )
    vagas_por_modalidade = [
        MetricItem(label=m or "Não especificado", total=count)
        for m, count in mod_results if count > 0
    ]

    # Top Áreas Profissionais
    area_results = (
        db.query(VagaModel.area, func.count(VagaModel.id))
        .filter(VagaModel.area.isnot(None))
        .group_by(VagaModel.area)
        .order_by(func.count(VagaModel.id).desc())
        .limit(5)
        .all()
    )
    top_areas = [
        MetricItem(label=a or "Geral", total=count)
        for a, count in area_results if count > 0
    ]

    # Candidaturas por Fase do ATS
    fase_results = (
        db.query(CandidaturaModel.fase_atual, func.count(CandidaturaModel.id))
        .group_by(CandidaturaModel.fase_atual)
        .all()
    )
    candidaturas_por_fase = [
        MetricItem(label=f or "Triagem", total=count)
        for f, count in fase_results if count > 0
    ]

    # Atividade nos últimos 7 dias
    novas_vagas_7d = db.query(func.count(VagaModel.id)).filter(VagaModel.data_criacao >= sete_dias_atras).scalar() or 0
    novas_candidaturas_7d = (
        db.query(func.count(CandidaturaModel.id))
        .filter(CandidaturaModel.data_aplicacao >= sete_dias_atras)
        .scalar()
        or 0
    )

    # Série temporal dos últimos 30 dias (compatível com SQLite e PostgreSQL)
    hoje_utc = datetime.now(timezone.utc).date()
    inicio_30d_date = hoje_utc - timedelta(days=29)
    inicio_30d_dt = datetime.combine(inicio_30d_date, datetime.min.time())

    vagas_30d_rows = db.query(VagaModel.data_criacao).filter(VagaModel.data_criacao >= inicio_30d_dt).all()
    cands_30d_rows = db.query(CandidaturaModel.data_aplicacao).filter(CandidaturaModel.data_aplicacao >= inicio_30d_dt).all()

    vagas_por_dia: dict[str, int] = {}
    for (dt,) in vagas_30d_rows:
        if isinstance(dt, datetime):
            key = (_as_utc(dt) or dt).date().isoformat()
            vagas_por_dia[key] = vagas_por_dia.get(key, 0) + 1

    cands_por_dia: dict[str, int] = {}
    for (dt,) in cands_30d_rows:
        if isinstance(dt, datetime):
            key = (_as_utc(dt) or dt).date().isoformat()
            cands_por_dia[key] = cands_por_dia.get(key, 0) + 1

    serie_30d = []
    for offset in range(30):
        dia_str = (inicio_30d_date + timedelta(days=offset)).isoformat()
        serie_30d.append(
            DailyTrendItem(
                data=dia_str,
                vagas=vagas_por_dia.get(dia_str, 0),
                candidaturas=cands_por_dia.get(dia_str, 0),
            )
        )

    ia_status = ai_screener.status_operacional()
    email_status = email_service.status_operacional()

    return {
        "usuarios": total_usuarios,
        "empresas": total_empresas,
        "candidatos": total_candidatos,
        "empresas_pendentes": empresas_pendentes,
        "usuarios_suspensos": usuarios_suspensos,
        "vagas": total_vagas,
        "candidaturas": total_candidaturas,
        "triagens_ia_total": triagens_ia_total,
        "media_match_score": media_match_score,
        "taxa_triagem_ia": taxa_triagem_ia,
        "compatibilidade_alta": int(comp_alta or 0),
        "compatibilidade_media": int(comp_media or 0),
        "compatibilidade_baixa": int(comp_baixa or 0),
        "vagas_abertas": vagas_abertas,
        "vagas_pausadas": vagas_pausadas,
        "vagas_fechadas": vagas_fechadas,
        "vagas_por_modalidade": vagas_por_modalidade,
        "top_areas": top_areas,
        "candidaturas_por_fase": candidaturas_por_fase,
        "novas_vagas_7d": novas_vagas_7d,
        "novas_candidaturas_7d": novas_candidaturas_7d,
        "serie_30d": serie_30d,
        "saude_sistema": SystemHealthResponse(
            banco_dados_ok=check_db_health(),
            ia_estado=ia_status["estado"],
            ia_chave_configurada=ia_status["chave_configurada"],
            ia_modelo_principal=ia_status["modelo_principal"],
            ia_modelo_secundario=ia_status["modelo_secundario"],
            ia_em_cooldown=ia_status["em_cooldown"],
            ia_cooldown_restante_segundos=ia_status["cooldown_restante_segundos"],
            candidaturas_fallback_ia=int(fallback_50_count),
            email_ativo=email_status["ativo"],
            email_provedor=email_status["provedor"],
        ),
    }


@router.get("/usuarios", response_model=AdminUsuariosPage)
def listar_usuarios(
    busca: Optional[str] = Query(default=None, max_length=100),
    tipo_perfil: Optional[str] = Query(default=None),
    estado_conta: Optional[str] = Query(default=None),  # "ativos" | "suspensos" | "pendentes_verificacao"
    pagina: int = Query(default=1, ge=1),
    tamanho: int = Query(default=20, ge=1, le=100),
    _: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    repo = UsuarioRepositorySQLAlchemy(db)
    base_query = db.query(UsuarioModel)

    if busca and busca.strip():
        termo = f"%{_escape_like(busca.strip())}%"
        base_query = base_query.filter(
            or_(
                UsuarioModel.nome.ilike(termo, escape="\\"),
                UsuarioModel.email.ilike(termo, escape="\\"),
                UsuarioModel.localizacao.ilike(termo, escape="\\"),
            )
        )

    role_counts_rows = (
        base_query.with_entities(UsuarioModel.tipo_perfil, func.count(UsuarioModel.id))
        .group_by(UsuarioModel.tipo_perfil)
        .all()
    )
    role_map = {perfil: int(cnt) for perfil, cnt in role_counts_rows}
    pendentes_cnt = (
        base_query.filter(UsuarioModel.tipo_perfil == "Empresa", UsuarioModel.empresa_verificada == 0).count()
    )
    suspensos_cnt = base_query.filter(UsuarioModel.ativo == 0).count()
    contagens = UsuariosContagens(
        total=sum(role_map.values()),
        candidatos=role_map.get("Candidato", 0),
        empresas=role_map.get("Empresa", 0),
        administradores=role_map.get("Administrador", 0),
        empresas_pendentes=pendentes_cnt,
        suspensos=suspensos_cnt,
    )

    filtered_query = base_query
    if tipo_perfil and tipo_perfil != "todos":
        filtered_query = filtered_query.filter(UsuarioModel.tipo_perfil == tipo_perfil)
    if estado_conta == "suspensos":
        filtered_query = filtered_query.filter(UsuarioModel.ativo == 0)
    elif estado_conta == "ativos":
        filtered_query = filtered_query.filter(UsuarioModel.ativo == 1)
    elif estado_conta == "pendentes_verificacao":
        filtered_query = filtered_query.filter(
            UsuarioModel.tipo_perfil == "Empresa",
            UsuarioModel.empresa_verificada == 0,
        )

    total = filtered_query.count()
    usuarios = (
        filtered_query.order_by(UsuarioModel.id.desc())
        .offset((pagina - 1) * tamanho)
        .limit(tamanho)
        .all()
    )

    return AdminUsuariosPage(
        items=[UsuarioResponse.model_validate(repo._to_entity(item), from_attributes=True) for item in usuarios],
        total=total,
        pagina=pagina,
        tamanho=tamanho,
        contagens=contagens,
    )


@router.put("/usuarios/{usuario_id}/perfil", response_model=UsuarioResponse)
def atualizar_perfil_usuario(
    usuario_id: int,
    request: AtualizarPerfilUsuarioRequest,
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    if request.tipo_perfil not in {"Candidato", "Empresa", "Administrador"}:
        raise HTTPException(status_code=400, detail="Tipo de perfil inválido.")
    admin_id = getattr(current_admin, "id", None)
    if admin_id and admin_id == usuario_id and request.tipo_perfil != "Administrador":
        raise HTTPException(status_code=400, detail="Não é permitido alterar o próprio perfil de administrador.")
    usuario = db.query(UsuarioModel).filter(UsuarioModel.id == usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Utilizador não encontrado.")

    if (usuario.email or "").strip().lower() in AutenticacaoUseCase._admin_emails() and request.tipo_perfil != "Administrador":
        raise HTTPException(
            status_code=400,
            detail="Este e-mail pertence à configuração ADMIN_EMAILS e não pode ser rebaixado manualmente.",
        )

    perfil_anterior = usuario.tipo_perfil
    usuario.tipo_perfil = request.tipo_perfil
    if request.tipo_perfil != "Empresa":
        usuario.empresa_verificada = 1

    registrar_auditoria(
        db,
        current_admin,
        acao="alterar_perfil",
        alvo_tipo="usuario",
        alvo_id=usuario.id,
        alvo_nome=f"{usuario.nome} ({usuario.email})",
        detalhes={"de": perfil_anterior, "para": request.tipo_perfil},
    )
    db.commit()
    db.refresh(usuario)
    return UsuarioRepositorySQLAlchemy(db)._to_entity(usuario)


@router.put("/usuarios/{usuario_id}/status", response_model=UsuarioResponse)
def atualizar_status_usuario(
    usuario_id: int,
    request: AtualizarStatusUsuarioRequest,
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    admin_id = getattr(current_admin, "id", None)
    if admin_id and admin_id == usuario_id and not request.ativo:
        raise HTTPException(status_code=400, detail="Não é permitido suspender a própria conta de administrador.")

    usuario = db.query(UsuarioModel).filter(UsuarioModel.id == usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Utilizador não encontrado.")

    motivo_limpo = (request.motivo or "").strip() or None
    usuario.ativo = 1 if request.ativo else 0
    usuario.motivo_suspensao = None if request.ativo else motivo_limpo

    registrar_auditoria(
        db,
        current_admin,
        acao="reativar_utilizador" if request.ativo else "suspender_utilizador",
        alvo_tipo="usuario",
        alvo_id=usuario.id,
        alvo_nome=f"{usuario.nome} ({usuario.email})",
        motivo=motivo_limpo,
        detalhes={"ativo": request.ativo},
    )
    db.commit()
    db.refresh(usuario)
    return UsuarioRepositorySQLAlchemy(db)._to_entity(usuario)


@router.put("/usuarios/{usuario_id}/verificacao", response_model=UsuarioResponse)
def atualizar_verificacao_empresa(
    usuario_id: int,
    request: VerificarEmpresaRequest,
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    usuario = db.query(UsuarioModel).filter(UsuarioModel.id == usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Utilizador não encontrado.")
    if usuario.tipo_perfil != "Empresa":
        raise HTTPException(status_code=400, detail="Apenas contas de Empresa possuem estado de verificação.")

    motivo_limpo = (request.motivo or "").strip() or None
    usuario.empresa_verificada = 1 if request.empresa_verificada else 0

    if request.empresa_verificada:
        criar_notificacao(
            db,
            usuario.id,
            "Conta de empresa verificada",
            "A sua empresa foi verificada pela administração e já pode publicar vagas e consultar o Banco de Talentos.",
        )
    else:
        msg = "A verificação da sua empresa foi revogada pela administração."
        if motivo_limpo:
            msg += f" Motivo: {motivo_limpo}"
        criar_notificacao(db, usuario.id, "Verificação da empresa revogada", msg)

    registrar_auditoria(
        db,
        current_admin,
        acao="verificar_empresa" if request.empresa_verificada else "revogar_verificacao_empresa",
        alvo_tipo="usuario",
        alvo_id=usuario.id,
        alvo_nome=f"{usuario.nome} ({usuario.email})",
        motivo=motivo_limpo,
        detalhes={"empresa_verificada": request.empresa_verificada},
    )
    db.commit()
    db.refresh(usuario)
    return UsuarioRepositorySQLAlchemy(db)._to_entity(usuario)


@router.delete("/usuarios/{usuario_id}", status_code=204)
def deletar_usuario(
    usuario_id: int,
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    admin_id = getattr(current_admin, "id", None)
    if admin_id and admin_id == usuario_id:
        raise HTTPException(status_code=400, detail="Não é permitido excluir a própria conta de administrador.")
    usuario = db.query(UsuarioModel).filter(UsuarioModel.id == usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Utilizador não encontrado.")

    alvo_nome = f"{usuario.nome} ({usuario.email})"
    alvo_perfil = usuario.tipo_perfil

    paths_candidato = (
        db.query(CandidaturaModel.curriculo_path)
        .filter(CandidaturaModel.candidato_id == usuario_id, CandidaturaModel.curriculo_path.isnot(None))
        .all()
    )
    vagas_da_empresa = db.query(VagaModel.id).filter(VagaModel.empresa_id == usuario_id).all()
    vaga_ids = [v[0] for v in vagas_da_empresa]
    paths_empresa = []
    if vaga_ids:
        paths_empresa = (
            db.query(CandidaturaModel.curriculo_path)
            .filter(CandidaturaModel.vaga_id.in_(vaga_ids), CandidaturaModel.curriculo_path.isnot(None))
            .all()
        )
    paths_para_remover = {p for (p,) in (paths_candidato + paths_empresa) if p}

    db.query(NotificacaoModel).filter(NotificacaoModel.usuario_id == usuario_id).delete(synchronize_session=False)
    db.query(CandidaturaModel).filter(CandidaturaModel.candidato_id == usuario_id).delete(synchronize_session=False)

    if vaga_ids:
        db.query(CandidaturaModel).filter(CandidaturaModel.vaga_id.in_(vaga_ids)).delete(synchronize_session=False)
        db.query(VagaModel).filter(VagaModel.empresa_id == usuario_id).delete(synchronize_session=False)

    registrar_auditoria(
        db,
        current_admin,
        acao="excluir_utilizador",
        alvo_tipo="usuario",
        alvo_id=usuario_id,
        alvo_nome=alvo_nome,
        detalhes={"tipo_perfil": alvo_perfil, "vagas_removidas": len(vaga_ids)},
    )
    db.delete(usuario)
    db.commit()

    for caminho in paths_para_remover:
        storage_service.remover_arquivo(caminho)


@router.get("/vagas", response_model=AdminVagasPage)
def listar_vagas(
    busca: Optional[str] = Query(default=None, max_length=100),
    status_vaga: Optional[str] = Query(default=None, alias="status"),
    empresa_id: Optional[int] = Query(default=None, ge=1),
    pagina: int = Query(default=1, ge=1),
    tamanho: int = Query(default=20, ge=1, le=100),
    _: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    base_query = db.query(VagaModel).outerjoin(UsuarioModel, VagaModel.empresa_id == UsuarioModel.id)

    if empresa_id is not None:
        base_query = base_query.filter(VagaModel.empresa_id == empresa_id)

    if busca and busca.strip():
        termo = f"%{_escape_like(busca.strip())}%"
        base_query = base_query.filter(
            or_(
                VagaModel.titulo.ilike(termo, escape="\\"),
                UsuarioModel.nome.ilike(termo, escape="\\"),
                VagaModel.area.ilike(termo, escape="\\"),
                VagaModel.localizacao.ilike(termo, escape="\\"),
            )
        )

    status_rows = (
        base_query.with_entities(VagaModel.status, func.count(VagaModel.id))
        .group_by(VagaModel.status)
        .all()
    )
    status_map = {st: int(cnt) for st, cnt in status_rows}
    contagens = VagasContagens(
        total=sum(status_map.values()),
        abertas=status_map.get("Aberta", 0),
        pausadas=status_map.get("Pausada", 0),
        fechadas=status_map.get("Fechada", 0),
    )

    filtered_query = base_query
    if status_vaga and status_vaga != "todas":
        filtered_query = filtered_query.filter(VagaModel.status == status_vaga)

    total = filtered_query.count()
    results = (
        filtered_query.outerjoin(CandidaturaModel, VagaModel.id == CandidaturaModel.vaga_id)
        .with_entities(
            VagaModel,
            UsuarioModel.nome.label("empresa_nome"),
            UsuarioModel.email.label("empresa_email"),
            func.count(CandidaturaModel.id).label("total_candidaturas"),
        )
        .group_by(VagaModel.id, UsuarioModel.nome, UsuarioModel.email)
        .order_by(VagaModel.id.desc())
        .offset((pagina - 1) * tamanho)
        .limit(tamanho)
        .all()
    )

    items = [
        AdminVagaResponse(
            id=vaga.id,
            empresa_id=vaga.empresa_id,
            empresa_nome=emp_nome or (f"Empresa #{vaga.empresa_id}" if vaga.empresa_id else "Empresa não atribuída"),
            empresa_email=emp_email,
            titulo=vaga.titulo,
            descricao=vaga.descricao,
            status=vaga.status,
            requisitos=vaga.get_requisitos_list(),
            localizacao=vaga.localizacao,
            modalidade=vaga.modalidade,
            area=vaga.area,
            data_criacao=vaga.data_criacao,
            total_candidaturas=total_cand or 0,
        )
        for vaga, emp_nome, emp_email, total_cand in results
    ]

    return AdminVagasPage(
        items=items,
        total=total,
        pagina=pagina,
        tamanho=tamanho,
        contagens=contagens,
    )


@router.put("/vagas/{vaga_id}/status", response_model=AdminVagaResponse)
def atualizar_status_vaga(
    vaga_id: int,
    request: AtualizarStatusVagaRequest,
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    if request.status not in {"Aberta", "Pausada", "Fechada"}:
        raise HTTPException(status_code=400, detail="Estado de vaga inválido")
    vaga = db.query(VagaModel).filter(VagaModel.id == vaga_id).first()
    if not vaga:
        raise HTTPException(status_code=404, detail="Vaga não encontrada")

    status_anterior = vaga.status
    vaga.status = request.status

    motivo_limpo = (request.motivo or "").strip()
    if vaga.empresa_id and status_anterior != request.status:
        msg = f"O estado da vaga '{vaga.titulo}' foi alterado pela administração para '{request.status}'."
        if motivo_limpo:
            msg += f" Motivo: {motivo_limpo}"
        criar_notificacao(db, vaga.empresa_id, f"Vaga {request.status} pela moderação", msg)

    registrar_auditoria(
        db,
        current_admin,
        acao="moderar_status_vaga",
        alvo_tipo="vaga",
        alvo_id=vaga.id,
        alvo_nome=vaga.titulo,
        motivo=motivo_limpo or None,
        detalhes={"de": status_anterior, "para": request.status},
    )

    db.commit()
    db.refresh(vaga)

    empresa = db.query(UsuarioModel).filter(UsuarioModel.id == vaga.empresa_id).first() if vaga.empresa_id else None
    total_cand = db.query(func.count(CandidaturaModel.id)).filter(CandidaturaModel.vaga_id == vaga.id).scalar() or 0

    return AdminVagaResponse(
        id=vaga.id,
        empresa_id=vaga.empresa_id,
        empresa_nome=empresa.nome if empresa else (f"Empresa #{vaga.empresa_id}" if vaga.empresa_id else "Empresa não atribuída"),
        empresa_email=empresa.email if empresa else None,
        titulo=vaga.titulo,
        descricao=vaga.descricao,
        status=vaga.status,
        requisitos=vaga.get_requisitos_list(),
        localizacao=vaga.localizacao,
        modalidade=vaga.modalidade,
        area=vaga.area,
        data_criacao=vaga.data_criacao,
        total_candidaturas=total_cand,
    )


@router.delete("/vagas/{vaga_id}", status_code=204)
def deletar_vaga_admin(
    vaga_id: int,
    motivo: Optional[str] = Query(default=None, max_length=500),
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    vaga = db.query(VagaModel).filter(VagaModel.id == vaga_id).first()
    if not vaga:
        raise HTTPException(status_code=404, detail="Vaga não encontrada.")

    titulo_vaga = vaga.titulo
    paths_para_remover = {
        p
        for (p,) in db.query(CandidaturaModel.curriculo_path)
        .filter(CandidaturaModel.vaga_id == vaga_id, CandidaturaModel.curriculo_path.isnot(None))
        .all()
        if p
    }

    motivo_limpo = (motivo or "").strip()
    if vaga.empresa_id:
        msg = f"A sua vaga '{titulo_vaga}' foi removida pela moderação da plataforma."
        if motivo_limpo:
            msg += f" Motivo: {motivo_limpo}"
        criar_notificacao(db, vaga.empresa_id, "Vaga removida pela moderação", msg)

    registrar_auditoria(
        db,
        current_admin,
        acao="excluir_vaga",
        alvo_tipo="vaga",
        alvo_id=vaga_id,
        alvo_nome=titulo_vaga,
        motivo=motivo_limpo or None,
        detalhes={"empresa_id": vaga.empresa_id},
    )

    db.query(CandidaturaModel).filter(CandidaturaModel.vaga_id == vaga_id).delete(synchronize_session=False)
    db.delete(vaga)
    db.commit()

    for caminho in paths_para_remover:
        storage_service.remover_arquivo(caminho)


@router.get("/auditoria", response_model=AuditLogPage)
def listar_auditoria(
    busca: Optional[str] = Query(default=None, max_length=100),
    acao: Optional[str] = Query(default=None),
    pagina: int = Query(default=1, ge=1),
    tamanho: int = Query(default=25, ge=1, le=100),
    _: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    query = db.query(AuditLogModel)
    if acao and acao != "todas":
        query = query.filter(AuditLogModel.acao == acao)
    if busca and busca.strip():
        termo = f"%{_escape_like(busca.strip())}%"
        query = query.filter(
            or_(
                AuditLogModel.admin_email.ilike(termo, escape="\\"),
                AuditLogModel.alvo_nome.ilike(termo, escape="\\"),
                AuditLogModel.motivo.ilike(termo, escape="\\"),
                AuditLogModel.acao.ilike(termo, escape="\\"),
            )
        )

    total = query.count()
    rows = query.order_by(AuditLogModel.id.desc()).offset((pagina - 1) * tamanho).limit(tamanho).all()

    items: list[AuditLogItemResponse] = []
    for row in rows:
        detalhes_dict = None
        if row.detalhes_json:
            try:
                parsed = json.loads(row.detalhes_json)
                if isinstance(parsed, dict):
                    detalhes_dict = parsed
            except Exception:
                detalhes_dict = None
        items.append(
            AuditLogItemResponse(
                id=row.id,
                admin_id=row.admin_id,
                admin_email=row.admin_email,
                acao=row.acao,
                alvo_tipo=row.alvo_tipo,
                alvo_id=row.alvo_id,
                alvo_nome=row.alvo_nome,
                motivo=row.motivo,
                detalhes=detalhes_dict,
                data_criacao=_as_utc(row.data_criacao) or datetime.now(timezone.utc),
            )
        )

    return AuditLogPage(items=items, total=total, pagina=pagina, tamanho=tamanho)


class CandidaturasContagens(BaseModel):
    total: int
    falhas_ia: int
    triagem: int
    entrevista: int
    contratado: int
    reprovado: int


class AdminCandidaturaItem(BaseModel):
    id: int
    vaga_id: int
    vaga_titulo: str
    empresa_nome: Optional[str] = None
    candidato_id: int
    candidato_nome: str
    candidato_email: str
    fase_atual: str
    match_score: Optional[float] = None
    feedback_ia: Optional[str] = None
    curriculo_nome: Optional[str] = None
    tem_curriculo: bool = False
    is_fallback_ia: bool = False
    data_aplicacao: Optional[datetime] = None


class AdminCandidaturasPage(BaseModel):
    items: list[AdminCandidaturaItem]
    total: int
    pagina: int
    tamanho: int
    contagens: CandidaturasContagens


class AdminRetriageResult(BaseModel):
    status: str
    motivo: Optional[str] = None
    score_anterior: Optional[float] = None
    score_novo: Optional[float] = None


class AdminBatchRetriageResult(BaseModel):
    processadas: int
    atualizadas: int
    ignoradas: int
    detalhes: list[dict] = []


@router.get("/candidaturas", response_model=AdminCandidaturasPage)
def listar_candidaturas_admin(
    busca: Optional[str] = Query(default=None, max_length=100),
    fase_atual: Optional[str] = Query(default=None),
    apenas_falhas_ia: bool = Query(default=False),
    vaga_id: Optional[int] = Query(default=None, ge=1),
    pagina: int = Query(default=1, ge=1),
    tamanho: int = Query(default=20, ge=1, le=100),
    _: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    candidato_alias = aliased(UsuarioModel)
    empresa_alias = aliased(UsuarioModel)

    base_query = (
        db.query(CandidaturaModel)
        .join(VagaModel, CandidaturaModel.vaga_id == VagaModel.id)
        .join(candidato_alias, CandidaturaModel.candidato_id == candidato_alias.id)
        .outerjoin(empresa_alias, VagaModel.empresa_id == empresa_alias.id)
    )

    if vaga_id is not None:
        base_query = base_query.filter(CandidaturaModel.vaga_id == vaga_id)

    if busca and busca.strip():
        termo = f"%{_escape_like(busca.strip())}%"
        base_query = base_query.filter(
            or_(
                VagaModel.titulo.ilike(termo, escape="\\"),
                candidato_alias.nome.ilike(termo, escape="\\"),
                candidato_alias.email.ilike(termo, escape="\\"),
                empresa_alias.nome.ilike(termo, escape="\\"),
            )
        )

    fase_rows = (
        base_query.with_entities(CandidaturaModel.fase_atual, func.count(CandidaturaModel.id))
        .group_by(CandidaturaModel.fase_atual)
        .all()
    )
    fase_map = {fase: int(cnt) for fase, cnt in fase_rows}
    falhas_cnt = base_query.filter(
        CandidaturaModel.match_score == 50.0,
        or_(
            CandidaturaModel.feedback_ia.like("Nao foi possivel gerar%"),
            CandidaturaModel.feedback_ia.like("Analise automatica desativada%"),
        ),
    ).count()

    contagens = CandidaturasContagens(
        total=sum(fase_map.values()),
        falhas_ia=falhas_cnt,
        triagem=fase_map.get("Triagem", 0),
        entrevista=fase_map.get("Entrevista", 0),
        contratado=fase_map.get("Contratado", 0),
        reprovado=fase_map.get("Reprovado", 0),
    )

    filtered_query = base_query
    if fase_atual and fase_atual != "todas":
        filtered_query = filtered_query.filter(CandidaturaModel.fase_atual == fase_atual)
    if apenas_falhas_ia:
        filtered_query = filtered_query.filter(
            CandidaturaModel.match_score == 50.0,
            or_(
                CandidaturaModel.feedback_ia.like("Nao foi possivel gerar%"),
                CandidaturaModel.feedback_ia.like("Analise automatica desativada%"),
            ),
        )

    total = filtered_query.count()
    rows = (
        filtered_query.with_entities(
            CandidaturaModel,
            VagaModel.titulo.label("vaga_titulo"),
            empresa_alias.nome.label("empresa_nome"),
            candidato_alias.nome.label("candidato_nome"),
            candidato_alias.email.label("candidato_email"),
        )
        .order_by(CandidaturaModel.id.desc())
        .offset((pagina - 1) * tamanho)
        .limit(tamanho)
        .all()
    )

    items = [
        AdminCandidaturaItem(
            id=cand.id,
            vaga_id=cand.vaga_id,
            vaga_titulo=vaga_titulo,
            empresa_nome=emp_nome,
            candidato_id=cand.candidato_id,
            candidato_nome=cand_nome,
            candidato_email=cand_email,
            fase_atual=cand.fase_atual,
            match_score=cand.match_score,
            feedback_ia=cand.feedback_ia,
            curriculo_nome=cand.curriculo_nome,
            tem_curriculo=bool(cand.curriculo_path and storage_service.arquivo_existe(cand.curriculo_path)),
            is_fallback_ia=(cand.match_score == 50.0 and is_fallback_feedback(cand.feedback_ia)),
            data_aplicacao=_as_utc(cand.data_aplicacao),
        )
        for cand, vaga_titulo, emp_nome, cand_nome, cand_email in rows
    ]

    return AdminCandidaturasPage(
        items=items,
        total=total,
        pagina=pagina,
        tamanho=tamanho,
        contagens=contagens,
    )


@router.post("/candidaturas/re-triar-falhas", response_model=AdminBatchRetriageResult)
def retriar_falhas_ia_admin(
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    if not ai_screener.client:
        raise HTTPException(status_code=503, detail="Motor de IA desativado (GEMINI_API_KEY não configurada).")

    candidaturas = (
        db.query(CandidaturaModel)
        .filter(
            CandidaturaModel.match_score == 50.0,
            CandidaturaModel.fase_atual.notin_(["Contratado", "Reprovado"]),
            or_(
                CandidaturaModel.feedback_ia.like("Nao foi possivel gerar%"),
                CandidaturaModel.feedback_ia.like("Analise automatica desativada%"),
            ),
        )
        .order_by(CandidaturaModel.id.asc())
        .limit(25)
        .all()
    )

    atualizadas = 0
    ignoradas = 0
    detalhes = []

    for cand in candidaturas:
        vaga = db.query(VagaModel).filter(VagaModel.id == cand.vaga_id).first()
        if not vaga:
            ignoradas += 1
            detalhes.append({"candidatura_id": cand.id, "status": "IGNORADA", "motivo": "Vaga não encontrada"})
            continue

        res = re_triar_candidatura(db=db, candidatura=cand, vaga=vaga, ai=ai_screener, storage=storage_service)
        if res.get("status") == "ATUALIZADA":
            atualizadas += 1
        else:
            ignoradas += 1
        detalhes.append({"candidatura_id": cand.id, **res})

    if candidaturas:
        registrar_auditoria(
            db,
            current_admin,
            acao="retriar_lote_ia",
            alvo_tipo="candidatura",
            alvo_id=None,
            alvo_nome=f"{len(candidaturas)} candidatura(s)",
            detalhes={"processadas": len(candidaturas), "atualizadas": atualizadas, "ignoradas": ignoradas},
        )
        db.commit()

    return AdminBatchRetriageResult(
        processadas=len(candidaturas),
        atualizadas=atualizadas,
        ignoradas=ignoradas,
        detalhes=detalhes,
    )


@router.post("/candidaturas/{candidatura_id}/re-triar", response_model=AdminRetriageResult)
def retriar_candidatura_admin(
    candidatura_id: int,
    current_admin: object = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    if not ai_screener.client:
        raise HTTPException(status_code=503, detail="Motor de IA desativado (GEMINI_API_KEY não configurada).")

    cand = db.query(CandidaturaModel).filter(CandidaturaModel.id == candidatura_id).first()
    if not cand:
        raise HTTPException(status_code=404, detail="Candidatura não encontrada.")

    vaga = db.query(VagaModel).filter(VagaModel.id == cand.vaga_id).first()
    if not vaga:
        raise HTTPException(status_code=404, detail="Vaga associada não encontrada.")

    resultado = re_triar_candidatura(db=db, candidatura=cand, vaga=vaga, ai=ai_screener, storage=storage_service)
    if resultado.get("status") == "ATUALIZADA":
        registrar_auditoria(
            db,
            current_admin,
            acao="retriar_candidatura_ia",
            alvo_tipo="candidatura",
            alvo_id=cand.id,
            alvo_nome=vaga.titulo,
            detalhes={
                "score_anterior": resultado.get("score_anterior"),
                "score_novo": resultado.get("score_novo"),
            },
        )
        db.commit()

    return AdminRetriageResult(**resultado)

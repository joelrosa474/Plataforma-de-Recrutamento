import json
import logging
from datetime import datetime, timezone
from typing import Any, List, Optional

from fastapi import APIRouter, HTTPException, File, Form, UploadFile, Depends, BackgroundTasks
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from src.domain.entities.candidatura import Candidatura
from src.application.use_cases.realizar_candidatura import RealizarCandidaturaUseCase
from src.infrastructure.repositories.candidatura_repository_sqlalchemy import CandidaturaRepositorySQLAlchemy
from src.infrastructure.repositories.vaga_repository_sqlalchemy import VagaRepositorySQLAlchemy
from src.infrastructure.ai.gemini_screener_adapter import GeminiScreenerAdapter
from src.application.services.pdf_service import PDFService
from src.application.services.storage_service import StorageService
from src.infrastructure.database.config import get_db, SessionLocal
from src.infrastructure.database.models import VagaModel, CandidaturaModel, UsuarioModel
from src.adapters.api.notificacoes_router import criar_notificacao
from src.adapters.api.dependencies import get_current_user, get_current_candidato, get_current_empresa
from src.infrastructure.email.email_service import EmailService

logger = logging.getLogger("rh_api")
router = APIRouter(prefix="/api/candidaturas", tags=["Candidaturas"])

storage_service = StorageService()
ai_screener = GeminiScreenerAdapter()
email_service = EmailService()


def carregar_analise_match(valor: Optional[str]) -> Optional[dict[str, Any]]:
    if not valor:
        return None
    try:
        analise = json.loads(valor)
        return analise if isinstance(analise, dict) else None
    except (json.JSONDecodeError, TypeError):
        return None


def carregar_roteiro_entrevista(valor: Optional[str]) -> Optional[list[dict[str, Any]]]:
    if not valor:
        return None
    try:
        roteiro = json.loads(valor)
        return roteiro if isinstance(roteiro, list) else None
    except (json.JSONDecodeError, TypeError):
        return None


def get_candidaturas_use_case(db: Session = Depends(get_db)):
    candidatura_repo = CandidaturaRepositorySQLAlchemy(db)
    vaga_repo = VagaRepositorySQLAlchemy(db)
    return RealizarCandidaturaUseCase(candidatura_repo=candidatura_repo, vaga_repo=vaga_repo, ai_screener=ai_screener)


def executar_triagem_ia_background(candidatura_id: int, curriculo_texto: str, vaga_id: int, candidato_id: int):
    """Worker em background: verifica se o documento é um CV; se não for, reprova automaticamente.
    Se for CV válido, executa a triagem inteligente normal com Gemini."""
    db = SessionLocal()
    try:
        candidatura_repo = CandidaturaRepositorySQLAlchemy(db)
        vaga_repo = VagaRepositorySQLAlchemy(db)
        use_case = RealizarCandidaturaUseCase(candidatura_repo=candidatura_repo, vaga_repo=vaga_repo, ai_screener=ai_screener)

        vaga = vaga_repo.buscar_por_id(vaga_id)
        candidato = db.query(UsuarioModel).filter(UsuarioModel.id == candidato_id).first()
        empresa = db.query(UsuarioModel).filter(UsuarioModel.id == vaga.empresa_id).first() if vaga and vaga.empresa_id else None
        nome_empresa = empresa.nome if empresa and empresa.nome else "Empresa Recrutadora"

        # ── PASSO 1: Verificar se o documento submetido é um currículo vitae ──────
        e_curriculo, motivo_ia = ai_screener.verificar_se_e_curriculo(curriculo_texto)

        if not e_curriculo:
            logger.warning(
                f"[Candidatura {candidatura_id}] Documento nao reconhecido como CV. "
                f"Motivo IA: {motivo_ia}. Reprovando automaticamente."
            )

            # Reprovar a candidatura automaticamente
            candidatura_reprovada = use_case.candidatura_repo.buscar_por_id(candidatura_id)
            if candidatura_reprovada:
                candidatura_reprovada.fase_atual = "Reprovado"
                candidatura_reprovada.match_score = 0.0
                candidatura_reprovada.feedback_ia = (
                    f"Documento invalido: o ficheiro submetido nao foi identificado como um curriculo vitae. "
                    f"Analise da IA: {motivo_ia}"
                )
                use_case.candidatura_repo.salvar(candidatura_reprovada)
                db.commit()

            # Notificar o candidato na plataforma
            criar_notificacao(
                db,
                candidato_id,
                "Candidatura reprovada — documento invalido",
                f"O documento que submeteu para a vaga '{vaga.titulo if vaga else 'N/A'}' nao foi reconhecido "
                f"como um curriculo vitae e a candidatura foi reprovada automaticamente. "
                f"Por favor, submeta um CV em formato PDF."
            )
            db.commit()

            # Notificar o candidato por e-mail sobre a reprovação
            if candidato and candidato.email and vaga:
                try:
                    email_service.enviar_notificacao_candidatura(
                        candidato.email,
                        candidato.nome or "Candidato",
                        vaga.titulo,
                        "Reprovado",
                        nome_empresa=nome_empresa
                    )
                    logger.info(f"E-mail de reprovacao por documento invalido enviado para {candidato.email}")
                except Exception as err:
                    logger.error(f"Erro ao enviar e-mail de reprovacao ao candidato {candidato.email}: {err}")

            # Notificar o recrutador por e-mail com alerta detalhado
            if empresa and empresa.email and vaga:
                try:
                    email_service.enviar_alerta_documento_invalido(
                        email_recrutador=empresa.email,
                        nome_empresa=nome_empresa,
                        titulo_vaga=vaga.titulo,
                        nome_candidato=candidato.nome if candidato else "Candidato",
                        email_candidato=candidato.email if candidato else "N/A",
                        motivo_ia=motivo_ia
                    )
                    logger.info(f"E-mail de alerta de documento invalido enviado ao recrutador {empresa.email}")
                except Exception as err:
                    logger.error(f"Erro ao enviar alerta ao recrutador {empresa.email}: {err}")

            # Notificar o recrutador na plataforma
            if vaga and vaga.empresa_id:
                criar_notificacao(
                    db,
                    vaga.empresa_id,
                    "Documento invalido submetido — candidato reprovado",
                    f"{candidato.nome if candidato else 'Um candidato'} submeteu um documento que nao e um CV "
                    f"para a vaga '{vaga.titulo}'. A candidatura foi automaticamente reprovada."
                )
                db.commit()

            return  # Encerra aqui — não executa a triagem normal

        # ── PASSO 2: Documento é CV válido — executar triagem inteligente normal ──
        candidatura = use_case.processar_triagem_ia(candidatura_id=candidatura_id, curriculo_texto=curriculo_texto)
        if candidatura:
            db.commit()
            if vaga:
                score_msg = f"{candidatura.match_score:.0f}%" if candidatura.match_score is not None else "N/A"
                recomendacao = ""
                if isinstance(candidatura.analise_match_ia, dict) and candidatura.analise_match_ia.get("recomendacao"):
                    recomendacao = f" Sugestão: {candidatura.analise_match_ia['recomendacao']}"
                criar_notificacao(
                    db,
                    vaga.empresa_id,
                    "Triagem de IA Concluída",
                    f"A IA concluiu a análise de uma candidatura para a vaga '{vaga.titulo}'. Match: {score_msg} (Fase atual: {candidatura.fase_atual}).{recomendacao}"
                )
                db.commit()
    except Exception as e:
        logger.error(f"Falha na execução em background da triagem de IA para candidatura {candidatura_id}: {e}")
        db.rollback()
    finally:
        db.close()


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


class MinhaCandidaturaResponse(Candidatura):
    vaga_titulo: Optional[str] = None
    vaga_localizacao: Optional[str] = None
    vaga_modalidade: Optional[str] = None
    vaga_status: Optional[str] = None


class CandidatoResumo(BaseModel):
    id: int
    nome: str
    email: str
    localizacao: Optional[str] = None
    competencias: List[str] = []
    experiencia: Optional[str] = None
    linkedin_url: Optional[str] = None
    github_url: Optional[str] = None


class CandidaturaDetalhadaResponse(BaseModel):
    id: int
    vaga_id: int
    candidato_id: int
    fase_atual: str
    match_score: Optional[float] = None
    feedback_ia: Optional[str] = None
    analise_match_ia: Optional[dict[str, Any]] = None
    curriculo_nome: Optional[str] = None
    entrevista_data: Optional[datetime] = None
    entrevista_link: Optional[str] = None
    entrevista_notas: Optional[str] = None
    roteiro_entrevista: Optional[list[dict[str, Any]]] = None
    tem_curriculo: bool = False
    data_aplicacao: datetime
    candidato: Optional[CandidatoResumo] = None


@router.post("/", response_model=Candidatura)
async def aplicar_para_vaga(
    background_tasks: BackgroundTasks,
    vaga_id: int = Form(...),
    curriculo_pdf: UploadFile = File(...),
    current_user = Depends(get_current_candidato),
    db: Session = Depends(get_db),
    use_case: RealizarCandidaturaUseCase = Depends(get_candidaturas_use_case)
):
    try:
        file_bytes = await curriculo_pdf.read()
        PDFService.validate_pdf_file(curriculo_pdf.filename or "", curriculo_pdf.content_type or "", file_bytes)
        curriculo_texto = PDFService.extract_text_from_pdf(file_bytes)
        if not curriculo_texto or len(curriculo_texto.strip()) < 30:
            raise ValueError(
                "O PDF do currículo não contém texto legível suficiente (pode ser uma imagem escaneada ou estar protegido). "
                "Por favor envie um currículo em formato PDF com texto pesquisável."
            )

        vaga = use_case.vaga_repo.buscar_por_id(vaga_id)
        if not vaga or vaga.status != "Aberta":
            raise ValueError("Vaga não encontrada ou não está aberta para novas candidaturas.")
        if any(c.vaga_id == vaga_id for c in use_case.candidatura_repo.buscar_por_candidato(current_user.id)):
            raise ValueError("Já existe uma candidatura sua para esta vaga.")

        # Salva o arquivo de forma segura através do StorageService
        saved_path, clean_name = storage_service.salvar_curriculo(
            file_bytes=file_bytes,
            original_filename=curriculo_pdf.filename or "curriculo.pdf",
            vaga_id=vaga_id,
            candidato_id=current_user.id
        )

        # Salva candidatura imediatamente sem aguardar o tempo de resposta da IA
        try:
            candidatura = use_case.aplicar_para_vaga(
                vaga_id=vaga_id,
                candidato_id=current_user.id,
                curriculo_texto=curriculo_texto,
                curriculo_path=saved_path,
                curriculo_nome=clean_name,
                processar_ia=False  # IA será processada em background
            )
        except Exception:
            storage_service.remover_arquivo(saved_path)
            raise

        # Dispara a análise inteligente com Gemini em segundo plano
        background_tasks.add_task(
            executar_triagem_ia_background,
            candidatura.id,
            curriculo_texto,
            vaga_id,
            current_user.id
        )

        # Notifica imediatamente a empresa
        vaga = use_case.vaga_repo.buscar_por_id(vaga_id)
        if vaga and vaga.empresa_id:
            criar_notificacao(db, vaga.empresa_id, "Nova candidatura recebida", f"{current_user.nome} candidatou-se à vaga {vaga.titulo}.")
            db.commit()

            # Dispara confirmação imediata por e-mail para o candidato com o nome da empresa recrutadora
            empresa = db.query(UsuarioModel).filter(UsuarioModel.id == vaga.empresa_id).first()
            nome_empresa = empresa.nome if empresa and empresa.nome else "Empresa Recrutadora"
            background_tasks.add_task(
                email_service.enviar_confirmacao_candidatura,
                current_user.email,
                current_user.nome or "Candidato",
                vaga.titulo,
                nome_empresa=nome_empresa
            )

        return candidatura
    except ValueError as e:
        message = str(e)
        if message == "Já existe uma candidatura sua para esta vaga.":
            raise HTTPException(status_code=409, detail={"code": "duplicate_application", "message": message})
        if message == "Vaga não encontrada ou não está aberta para novas candidaturas.":
            raise HTTPException(status_code=409, detail={"code": "job_unavailable", "message": message})
        if "PDF" in message or "currículo" in message or "10 MB" in message:
            raise HTTPException(status_code=422, detail={"code": "invalid_resume_file", "message": message})
        raise HTTPException(status_code=400, detail={"code": "invalid_application", "message": message})
    except Exception:
        logger.exception("Erro ao aplicar para vaga")
        raise HTTPException(
            status_code=500,
            detail={"code": "application_processing_failed", "message": "Não foi possível processar a candidatura. Tente novamente."},
        )


@router.get("/vaga/{vaga_id}", response_model=List[CandidaturaDetalhadaResponse])
def listar_candidatos_da_vaga(
    vaga_id: int,
    current_user = Depends(get_current_empresa),
    db: Session = Depends(get_db),
    use_case: RealizarCandidaturaUseCase = Depends(get_candidaturas_use_case)
):
    vaga = use_case.vaga_repo.buscar_por_id(vaga_id)
    if not vaga or vaga.empresa_id != current_user.id:
        raise HTTPException(status_code=404, detail="Vaga não encontrada")

    candidaturas_model = db.query(CandidaturaModel).filter(CandidaturaModel.vaga_id == vaga_id).order_by(CandidaturaModel.id.desc()).all()

    # Otimização contra problema N+1: busca todos os candidatos em uma única query
    candidato_ids = list({c.candidato_id for c in candidaturas_model})
    usuarios_map = {}
    if candidato_ids:
        usuarios = db.query(UsuarioModel).filter(UsuarioModel.id.in_(candidato_ids)).all()
        usuarios_map = {u.id: u for u in usuarios}

    resultado: List[CandidaturaDetalhadaResponse] = []
    for c in candidaturas_model:
        user = usuarios_map.get(c.candidato_id)
        candidato_resumo = None
        if user:
            candidato_resumo = CandidatoResumo(
                id=user.id,
                nome=user.nome,
                email=user.email,
                localizacao=user.localizacao,
                competencias=user.get_competencias_list(),
                experiencia=user.experiencia,
                linkedin_url=user.linkedin_url,
                github_url=user.github_url
            )

        tem_curriculo = storage_service.arquivo_existe(c.curriculo_path)
        resultado.append(CandidaturaDetalhadaResponse(
            id=c.id,
            vaga_id=c.vaga_id,
            candidato_id=c.candidato_id,
            fase_atual=c.fase_atual,
            match_score=c.match_score,
            feedback_ia=c.feedback_ia,
            analise_match_ia=carregar_analise_match(c.analise_match_ia),
            curriculo_nome=c.curriculo_nome,
            entrevista_data=_as_utc(c.entrevista_data),
            entrevista_link=c.entrevista_link,
            entrevista_notas=c.entrevista_notas,
            roteiro_entrevista=carregar_roteiro_entrevista(c.roteiro_entrevista),
            tem_curriculo=tem_curriculo,
            data_aplicacao=_as_utc(c.data_aplicacao) or c.data_aplicacao,
            candidato=candidato_resumo
        ))

    return resultado


@router.get("/minhas", response_model=List[MinhaCandidaturaResponse])
def listar_minhas_candidaturas(
    current_user = Depends(get_current_candidato),
    db: Session = Depends(get_db),
    use_case: RealizarCandidaturaUseCase = Depends(get_candidaturas_use_case),
):
    candidaturas = use_case.listar_candidaturas_do_candidato(current_user.id)
    vaga_ids = list({c.vaga_id for c in candidaturas})
    vagas_map = {}
    if vaga_ids:
        vagas_map = {v.id: v for v in db.query(VagaModel).filter(VagaModel.id.in_(vaga_ids)).all()}
    return [
        MinhaCandidaturaResponse(
            **c.model_dump(),
            vaga_titulo=vagas_map[c.vaga_id].titulo if c.vaga_id in vagas_map else None,
            vaga_localizacao=vagas_map[c.vaga_id].localizacao if c.vaga_id in vagas_map else None,
            vaga_modalidade=vagas_map[c.vaga_id].modalidade if c.vaga_id in vagas_map else None,
            vaga_status=vagas_map[c.vaga_id].status if c.vaga_id in vagas_map else None,
        )
        for c in candidaturas
    ]


@router.get("/{candidatura_id}/curriculo")
def descarregar_curriculo(
    candidatura_id: int,
    current_user = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    candidatura = db.query(CandidaturaModel).filter(CandidaturaModel.id == candidatura_id).first()
    if not candidatura:
        raise HTTPException(status_code=404, detail="Candidatura não encontrada")

    vaga = db.query(VagaModel).filter(VagaModel.id == candidatura.vaga_id).first()

    # Validação de autorização: Candidato que se candidatou, Empresa dona da vaga ou Admin
    eh_candidato = (current_user.id == candidatura.candidato_id)
    eh_empresa_dona = (vaga and vaga.empresa_id == current_user.id)
    eh_admin = (current_user.tipo_perfil == "Administrador")

    if not (eh_candidato or eh_empresa_dona or eh_admin):
        raise HTTPException(status_code=403, detail="Não tem permissão para descarregar este currículo.")

    if not storage_service.arquivo_existe(candidatura.curriculo_path):
        raise HTTPException(status_code=404, detail="O ficheiro do currículo não se encontra disponível no servidor.")

    nome_ficheiro = candidatura.curriculo_nome or "curriculo.pdf"
    return FileResponse(
        path=candidatura.curriculo_path,
        filename=nome_ficheiro,
        media_type="application/pdf"
    )


class AtualizarFaseRequest(BaseModel):
    fase_atual: str


class AgendarEntrevistaRequest(BaseModel):
    entrevista_data: datetime
    entrevista_link: Optional[str] = Field(default=None, max_length=500)
    entrevista_notas: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("entrevista_data")
    @classmethod
    def validar_data_futura(cls, valor: datetime) -> datetime:
        if valor.tzinfo is None:
            raise ValueError("Indique a data e hora da entrevista com fuso horário.")
        if valor <= datetime.now(timezone.utc):
            raise ValueError("A entrevista deve ser agendada para uma data futura.")
        return valor

    @field_validator("entrevista_link")
    @classmethod
    def validar_link(cls, valor: Optional[str]) -> Optional[str]:
        if not valor:
            return None
        link = valor.strip()
        if not link.startswith(("https://", "http://")):
            raise ValueError("O link da entrevista deve começar com http:// ou https://")
        return link


class GuardarRoteiroEntrevistaRequest(BaseModel):
    roteiro_entrevista: List[dict[str, Any]] = Field(min_length=1, max_length=8)


@router.put("/{candidatura_id}/fase", response_model=Candidatura)
def atualizar_fase(
    candidatura_id: int,
    request: AtualizarFaseRequest,
    background_tasks: BackgroundTasks,
    current_user = Depends(get_current_empresa),
    db: Session = Depends(get_db),
    use_case: RealizarCandidaturaUseCase = Depends(get_candidaturas_use_case)
):
    candidatura = use_case.candidatura_repo.buscar_por_id(candidatura_id)
    vaga = use_case.vaga_repo.buscar_por_id(candidatura.vaga_id) if candidatura else None
    if not vaga or vaga.empresa_id != current_user.id:
        raise HTTPException(status_code=404, detail="Candidatura não encontrada")
    if request.fase_atual not in {"Triagem", "Entrevista", "Contratado", "Reprovado"}:
        raise HTTPException(status_code=400, detail="Fase inválida")
    try:
        atualizada = use_case.atualizar_fase(candidatura_id, request.fase_atual)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if atualizada:
        if request.fase_atual == "Reprovado":
            msg_notif = f"A sua candidatura para '{vaga.titulo}' foi encerrada (Estado: Reprovado)."
        else:
            msg_notif = f"A sua candidatura avançou para: {request.fase_atual}."
        criar_notificacao(db, atualizada.candidato_id, "Atualização de candidatura", msg_notif)
        db.commit()

        # Dispara e-mail transacional ao candidato notificando a nova fase com nome da empresa
        candidato = db.query(UsuarioModel).filter(UsuarioModel.id == atualizada.candidato_id).first()
        if candidato and candidato.email:
            nome_empresa = getattr(current_user, "nome", None)
            if not nome_empresa and vaga and vaga.empresa_id:
                empresa = db.query(UsuarioModel).filter(UsuarioModel.id == vaga.empresa_id).first()
                nome_empresa = empresa.nome if empresa else None
            nome_empresa = nome_empresa or "Empresa Recrutadora"

            background_tasks.add_task(
                email_service.enviar_notificacao_candidatura,
                candidato.email,
                candidato.nome or "Candidato",
                vaga.titulo,
                request.fase_atual,
                nome_empresa=nome_empresa
            )

    return atualizada


@router.put("/{candidatura_id}/entrevista", response_model=Candidatura)
def agendar_entrevista(
    candidatura_id: int,
    request: AgendarEntrevistaRequest,
    background_tasks: BackgroundTasks,
    current_user=Depends(get_current_empresa),
    db: Session = Depends(get_db),
    use_case: RealizarCandidaturaUseCase = Depends(get_candidaturas_use_case),
):
    candidatura = use_case.candidatura_repo.buscar_por_id(candidatura_id)
    vaga = use_case.vaga_repo.buscar_por_id(candidatura.vaga_id) if candidatura else None
    if not vaga or vaga.empresa_id != current_user.id:
        raise HTTPException(status_code=404, detail="Candidatura não encontrada")
    if candidatura.fase_atual in {"Contratado", "Reprovado"}:
        raise HTTPException(status_code=400, detail="Não é possível agendar entrevista para uma candidatura finalizada.")

    if candidatura.fase_atual == "Triagem":
        candidatura.avancar_fase("Entrevista")
    entrevista_utc = request.entrevista_data.astimezone(timezone.utc)
    candidatura.entrevista_data = entrevista_utc.replace(tzinfo=None)
    candidatura.entrevista_link = request.entrevista_link
    candidatura.entrevista_notas = request.entrevista_notas
    atualizada = use_case.candidatura_repo.salvar(candidatura)
    data_formatada = entrevista_utc.strftime("%d/%m/%Y às %H:%M UTC")
    criar_notificacao(db, atualizada.candidato_id, "Entrevista agendada", f"A sua entrevista para '{vaga.titulo}' foi agendada para {data_formatada}.")
    db.commit()
    candidato = db.query(UsuarioModel).filter(UsuarioModel.id == atualizada.candidato_id).first()
    if candidato and candidato.email:
        nome_empresa = getattr(current_user, "nome", None)
        if not nome_empresa and vaga and vaga.empresa_id:
            empresa = db.query(UsuarioModel).filter(UsuarioModel.id == vaga.empresa_id).first()
            nome_empresa = empresa.nome if empresa else None
        nome_empresa = nome_empresa or "Empresa Recrutadora"

        background_tasks.add_task(
            email_service.enviar_convite_entrevista,
            candidato.email,
            candidato.nome or "Candidato",
            vaga.titulo,
            data_formatada,
            request.entrevista_link,
            request.entrevista_notas,
            nome_empresa=nome_empresa
        )
    return atualizada


@router.post("/{candidatura_id}/roteiro-entrevista", response_model=Candidatura)
def gerar_roteiro_entrevista(candidatura_id: int, current_user=Depends(get_current_empresa), use_case: RealizarCandidaturaUseCase = Depends(get_candidaturas_use_case), db: Session = Depends(get_db)):
    candidatura = use_case.candidatura_repo.buscar_por_id(candidatura_id)
    vaga = use_case.vaga_repo.buscar_por_id(candidatura.vaga_id) if candidatura else None
    if not vaga or vaga.empresa_id != current_user.id:
        raise HTTPException(status_code=404, detail="Candidatura não encontrada")
    candidato = db.query(UsuarioModel).filter(UsuarioModel.id == candidatura.candidato_id).first()
    perfil = f"Competências: {', '.join(candidato.get_competencias_list()) if candidato else 'não informado'}. Experiência: {candidato.experiencia if candidato else 'não informada'}."
    analise = carregar_analise_match(db.query(CandidaturaModel.analise_match_ia).filter(CandidaturaModel.id == candidatura_id).scalar())
    candidatura.roteiro_entrevista = ai_screener.gerar_roteiro_entrevista(vaga.descricao, vaga.requisitos, perfil, analise)
    return use_case.candidatura_repo.salvar(candidatura)


@router.put("/{candidatura_id}/roteiro-entrevista", response_model=Candidatura)
def guardar_roteiro_entrevista(candidatura_id: int, request: GuardarRoteiroEntrevistaRequest, current_user=Depends(get_current_empresa), use_case: RealizarCandidaturaUseCase = Depends(get_candidaturas_use_case)):
    candidatura = use_case.candidatura_repo.buscar_por_id(candidatura_id)
    vaga = use_case.vaga_repo.buscar_por_id(candidatura.vaga_id) if candidatura else None
    if not vaga or vaga.empresa_id != current_user.id:
        raise HTTPException(status_code=404, detail="Candidatura não encontrada")
    candidatura.roteiro_entrevista = request.roteiro_entrevista
    return use_case.candidatura_repo.salvar(candidatura)

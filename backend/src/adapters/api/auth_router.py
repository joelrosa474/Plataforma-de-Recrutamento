import os
import hashlib
import logging
from typing import List, Literal, Optional
from fastapi import APIRouter, HTTPException, Depends, Response, BackgroundTasks, Request
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy.orm import Session

from src.domain.entities.usuario import Usuario
from src.application.use_cases.autenticacao import AutenticacaoUseCase
from src.infrastructure.repositories.usuario_repository_sqlalchemy import UsuarioRepositorySQLAlchemy
from src.infrastructure.database.config import get_db
from src.adapters.api.dependencies import get_current_user, get_current_empresa
from src.infrastructure.security.hasher import Hasher
from src.infrastructure.security.jwt_service import JWTService
from src.infrastructure.security.rate_limiter import AuthRateLimiter
from src.infrastructure.database.models import VagaModel, CandidaturaModel
from src.infrastructure.email.email_service import EmailService

logger = logging.getLogger("rh_api")
router = APIRouter(prefix="/api/auth", tags=["Autenticação"])
RATE_LIMITER = AuthRateLimiter(max_attempts=5, window_seconds=60)
PASSWORD_RESET_RATE_LIMITER = AuthRateLimiter(max_attempts=3, window_seconds=15 * 60)
email_service = EmailService()


def _is_production() -> bool:
    return (
        os.getenv("APP_ENV", "development").strip().lower() == "production"
        or bool(os.getenv("RENDER"))
        or bool(os.getenv("VERCEL"))
    )


def _debug_reset_tokens_enabled() -> bool:
    """Nunca expõe tokens fora do desenvolvimento local explicitamente autorizado."""
    return (
        os.getenv("APP_ENV", "development").strip().lower() == "development"
        and os.getenv("ENABLE_DEBUG_RESET_TOKENS", "false").strip().lower() in {"1", "true", "yes"}
    )


def get_auth_use_case(db: Session = Depends(get_db)):
    repo = UsuarioRepositorySQLAlchemy(db)
    return AutenticacaoUseCase(usuario_repo=repo)


class RegistroRequest(BaseModel):
    nome: str = Field(min_length=2, max_length=100)
    email: EmailStr
    senha: str = Field(min_length=8, max_length=72)
    tipo_perfil: Literal["Candidato", "Empresa"]

    @field_validator("nome")
    @classmethod
    def validar_nome(cls, valor: str) -> str:
        nome = valor.strip()
        if not nome:
            raise ValueError("O nome é obrigatório.")
        return nome

    @field_validator("senha")
    @classmethod
    def validar_senha(cls, valor: str) -> str:
        return Hasher.validar_senha_forte(valor)


class UsuarioResponse(BaseModel):
    id: int
    nome: str
    email: str
    tipo_perfil: str
    localizacao: str | None = None
    experiencia: str | None = None
    competencias: List[str] = []
    linkedin_url: str | None = None
    github_url: str | None = None
    perfil_publico_talentos: bool = False
    ativo: bool = True
    empresa_verificada: bool = True
    motivo_suspensao: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str
    usuario: UsuarioResponse


class AtualizarPerfilRequest(BaseModel):
    nome: str = Field(min_length=2, max_length=100)
    localizacao: str | None = Field(default=None, max_length=120)
    experiencia: str | None = Field(default=None, max_length=4000)
    competencias: List[str] = Field(default_factory=list, max_length=50)
    linkedin_url: str | None = Field(default=None, max_length=500)
    github_url: str | None = Field(default=None, max_length=500)
    perfil_publico_talentos: Optional[bool] = None

    @field_validator("nome")
    @classmethod
    def validar_nome(cls, valor: str) -> str:
        nome = valor.strip()
        if not nome:
            raise ValueError("O nome é obrigatório")
        return nome

    @field_validator("linkedin_url", "github_url")
    @classmethod
    def validar_url_perfil(cls, valor: str | None) -> str | None:
        if not valor or not valor.strip():
            return None
        link = valor.strip()
        if not link.startswith(("https://", "http://")):
            raise ValueError("O URL deve começar com http:// ou https://")
        return link


class AtualizarEmailRequest(BaseModel):
    email: EmailStr
    senha_atual: str = Field(min_length=1)


class AtualizarSenhaRequest(BaseModel):
    senha_atual: str = Field(min_length=1)
    nova_senha: str = Field(min_length=8, max_length=72)

    @field_validator("nova_senha")
    @classmethod
    def validar_nova_senha_bytes(cls, valor: str) -> str:
        return Hasher.validar_senha_forte(valor)


class ExcluirContaRequest(BaseModel):
    senha_atual: str


class RecuperarSenhaRequest(BaseModel):
    email: EmailStr


class RedefinirSenhaRequest(BaseModel):
    token: str
    nova_senha: str = Field(min_length=8, max_length=72)

    @field_validator("nova_senha")
    @classmethod
    def validar_redefinir_senha_bytes(cls, valor: str) -> str:
        return Hasher.validar_senha_forte(valor)


@router.post("/registrar", response_model=UsuarioResponse)
def registrar(
    request: RegistroRequest,
    background_tasks: BackgroundTasks,
    use_case: AutenticacaoUseCase = Depends(get_auth_use_case)
):
    try:
        usuario_criado = use_case.registrar(
            nome=request.nome,
            email=request.email,
            senha_plana=request.senha,
            tipo_perfil=request.tipo_perfil
        )

        # Dispara e-mail de boas-vindas da plataforma É Salú em segundo plano
        background_tasks.add_task(
            email_service.enviar_boas_vindas,
            usuario_criado.email,
            usuario_criado.nome,
            usuario_criado.tipo_perfil
        )
        logger.info(f"Agendado e-mail de boas-vindas para o novo utilizador {usuario_criado.email} ({usuario_criado.tipo_perfil})")

        return usuario_criado
    except ValueError as e:
        message = str(e)
        if message == "Email já cadastrado.":
            raise HTTPException(
                status_code=409,
                detail={"code": "email_already_exists", "message": message},
            )
        raise HTTPException(status_code=400, detail={"code": "invalid_registration", "message": message})


@router.post("/login", response_model=TokenResponse)
def login(
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    use_case: AutenticacaoUseCase = Depends(get_auth_use_case)
):
    email_normalizado = (form_data.username or "").strip().lower()
    client_key = email_normalizado or "unknown"
    if not RATE_LIMITER.allow(client_key):
        raise HTTPException(status_code=429, detail="Muitas tentativas de login. Tente novamente mais tarde.")

    try:
        token = use_case.login(email=email_normalizado, senha_plana=form_data.password)
        usuario = use_case.usuario_repo.buscar_por_email(email_normalizado)
        if not usuario:
            raise ValueError("Utilizador não encontrado.")

        # Configura Cookie HttpOnly Seguro para Produção
        is_prod = _is_production()
        response.set_cookie(
            key="rh_access_token",
            value=token,
            httponly=True,
            secure=True if is_prod else False,
            # O frontend e a API podem estar em domínios diferentes em produção.
            # SameSite=None permite o envio controlado pelo CORS; Secure é obrigatório.
            samesite="none" if is_prod else "lax",
            max_age=86400,
            path="/"
        )

        return {"access_token": token, "token_type": "bearer", "usuario": usuario}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError:
        raise HTTPException(status_code=401, detail="Email ou senha incorretos.")


@router.post("/logout")
def logout(response: Response):
    """Limpa o cookie de sessão HttpOnly."""
    is_prod = _is_production()
    response.delete_cookie(
        key="rh_access_token",
        path="/",
        secure=True if is_prod else False,
        samesite="none" if is_prod else "lax"
    )
    return {"message": "Sessão terminada com sucesso"}


@router.post("/recuperar-senha")
def solicitar_recuperacao_senha(
    request: RecuperarSenhaRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):
    """Gera token temporário e assinado para recuperação de palavra-passe e despacha e-mail transacional."""
    email = request.email.strip().lower()
    client_ip = http_request.client.host if http_request.client else "unknown"
    if not PASSWORD_RESET_RATE_LIMITER.allow(f"{client_ip}:{email}"):
        logger.warning("password_reset_rate_limited", extra={"client_ip": client_ip})
        raise HTTPException(status_code=429, detail="Foram solicitados demasiados links. Tente novamente dentro de alguns minutos.")

    repo = UsuarioRepositorySQLAlchemy(db)
    user = repo.buscar_por_email(email)
    
    # Prevenção contra enumeração de usuários: sempre responde com mensagem genérica positiva
    msg = "Se o endereço estiver registado na nossa plataforma, enviámos um link com instruções para redefinir a palavra-passe."
    
    if not user:
        return {"message": msg}

    token = JWTService.criar_token_recuperacao_senha(user.id, user.senha_hash or "")
    logger.info("password_reset_requested", extra={"user_id": user.id, "client_ip": client_ip})

    frontend_url = os.getenv("FRONTEND_URL", "http://localhost:3000").rstrip("/")
    reset_link = f"{frontend_url}/auth?mode=reset&token={token}"

    # Dispara e-mail em background sem bloquear o retorno HTTP
    background_tasks.add_task(
        email_service.enviar_recuperacao_senha,
        user.email,
        user.nome,
        reset_link
    )

    payload = {"message": msg}
    # Apenas desenvolvimento local e configuração explícita: nunca em staging/produção.
    if _debug_reset_tokens_enabled():
        payload["debug_token"] = token
        payload["debug_reset_link"] = f"/auth?mode=reset&token={token}"

    return payload


@router.post("/redefinir-senha")
def redefinir_senha(request: RedefinirSenhaRequest, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """Aplica nova senha a partir de token assinado e válido."""
    try:
        user_id, pwh_prefix = JWTService.verificar_token_recuperacao_senha(request.token)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    repo = UsuarioRepositorySQLAlchemy(db)
    user = repo.buscar_por_id(user_id)
    if not user:
        raise HTTPException(status_code=400, detail="Utilizador não encontrado.")

    current_fp = hashlib.sha256((user.senha_hash or "").encode("utf-8")).hexdigest()[:16]
    if current_fp != pwh_prefix:
        raise HTTPException(status_code=400, detail="Este link de recuperação expirou ou já foi utilizado.")

    try:
        user.senha_hash = Hasher.gerar_hash(request.nova_senha)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    repo.salvar(user)
    logger.info("password_reset_completed", extra={"user_id": user.id})
    background_tasks.add_task(email_service.enviar_alerta_alteracao_senha, user.email, user.nome)
    return {"message": "Palavra-passe redefinida com sucesso. Pode agora iniciar sessão com as novas credenciais."}


@router.get("/me", response_model=UsuarioResponse)
def meu_perfil(current_user = Depends(get_current_user)):
    return current_user


@router.put("/me", response_model=UsuarioResponse)
def atualizar_meu_perfil(request: AtualizarPerfilRequest, current_user = Depends(get_current_user), db: Session = Depends(get_db)):
    current_user.nome = request.nome.strip()
    if not current_user.nome:
        raise HTTPException(status_code=400, detail="O nome é obrigatório")
    current_user.localizacao = request.localizacao
    current_user.experiencia = request.experiencia
    current_user.competencias = request.competencias
    current_user.linkedin_url = request.linkedin_url
    current_user.github_url = request.github_url
    if request.perfil_publico_talentos is not None:
        current_user.perfil_publico_talentos = request.perfil_publico_talentos
    return UsuarioRepositorySQLAlchemy(db).salvar(current_user)


@router.get("/candidatos/{candidato_id}", response_model=UsuarioResponse)
def perfil_candidato(candidato_id: int, current_user = Depends(get_current_empresa), db: Session = Depends(get_db)):
    candidato = UsuarioRepositorySQLAlchemy(db).buscar_por_id(candidato_id)
    if not candidato or candidato.tipo_perfil != "Candidato":
        raise HTTPException(status_code=404, detail="Candidato não encontrado")
    candidatura_da_empresa = (
        db.query(CandidaturaModel)
        .join(VagaModel, CandidaturaModel.vaga_id == VagaModel.id)
        .filter(CandidaturaModel.candidato_id == candidato_id, VagaModel.empresa_id == current_user.id)
        .first()
    )
    if not candidatura_da_empresa:
        if not candidato.perfil_publico_talentos:
            raise HTTPException(status_code=403, detail="Este candidato não autorizou a consulta do perfil no Banco de Talentos.")
        if not getattr(current_user, "empresa_verificada", True):
            raise HTTPException(status_code=403, detail="A sua empresa aguarda verificação da administração para consultar o Banco de Talentos.")
    return candidato


@router.put("/me/email", response_model=UsuarioResponse)
def atualizar_email(request: AtualizarEmailRequest, current_user = Depends(get_current_user), db: Session = Depends(get_db)):
    repo = UsuarioRepositorySQLAlchemy(db)
    email = request.email.strip().lower()
    if not Hasher.verificar_senha(request.senha_atual, current_user.senha_hash):
        raise HTTPException(status_code=400, detail={"code": "invalid_current_password", "message": "Palavra-passe atual incorreta"})
    if current_user.tipo_perfil != "Administrador" and email in AutenticacaoUseCase._admin_emails():
        raise HTTPException(status_code=403, detail={"code": "forbidden_email", "message": "Não é permitido alterar para este endereço de e-mail."})
    existente = repo.buscar_por_email(email)
    if existente and existente.id != current_user.id:
        raise HTTPException(status_code=409, detail={"code": "email_already_exists", "message": "Este e-mail já está em uso"})
    current_user.email = email
    try:
        return repo.salvar(current_user)
    except ValueError:
        raise HTTPException(status_code=409, detail={"code": "email_already_exists", "message": "Este e-mail já está em uso"})


@router.put("/me/senha", status_code=204)
def atualizar_senha(request: AtualizarSenhaRequest, current_user = Depends(get_current_user), db: Session = Depends(get_db)):
    if not Hasher.verificar_senha(request.senha_atual, current_user.senha_hash):
        raise HTTPException(status_code=400, detail="Palavra-passe atual incorreta")
    try:
        current_user.senha_hash = Hasher.gerar_hash(request.nova_senha)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    UsuarioRepositorySQLAlchemy(db).salvar(current_user)


@router.delete("/me", status_code=204)
def excluir_conta(request: ExcluirContaRequest, current_user = Depends(get_current_user), db: Session = Depends(get_db)):
    if not Hasher.verificar_senha(request.senha_atual, current_user.senha_hash):
        raise HTTPException(status_code=400, detail="Palavra-passe atual incorreta")
    if db.query(VagaModel).filter(VagaModel.empresa_id == current_user.id).first():
        raise HTTPException(status_code=409, detail="Feche ou elimine as vagas da empresa antes de eliminar a conta")
    if db.query(CandidaturaModel).filter(CandidaturaModel.candidato_id == current_user.id).first():
        raise HTTPException(status_code=409, detail="Não é possível eliminar uma conta com candidaturas registadas")
    UsuarioRepositorySQLAlchemy(db).deletar(current_user.id)

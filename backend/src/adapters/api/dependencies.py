import hashlib
from typing import Optional
from fastapi import Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer
from jose import jwt, JWTError
from sqlalchemy.orm import Session
from src.infrastructure.security.jwt_service import SECRET_KEY, ALGORITHM
from src.infrastructure.database.config import get_db
from src.infrastructure.repositories.usuario_repository_sqlalchemy import UsuarioRepositorySQLAlchemy

# OAuth2 com a URL do endpoint de login para uso no Swagger (auto_error=False para permitir cookies)
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def get_current_user(
    request: Request,
    bearer_token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Credenciais inválidas ou sessão expirada.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    # Prioriza Bearer explícito quando enviado; caso contrário usa o cookie HttpOnly
    token = bearer_token or request.cookies.get("rh_access_token")

    if not token:
        raise credentials_exception

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("type") != "access":
            raise credentials_exception
        raw_user_id = payload.get("sub")
        if raw_user_id is None:
            raise credentials_exception
        uid = int(raw_user_id)
        token_pwh = payload.get("pwh")
    except (JWTError, ValueError, TypeError):
        raise credentials_exception

    usuario_repo = UsuarioRepositorySQLAlchemy(db)
    user = usuario_repo.buscar_por_id(uid)
    if user is None:
        raise credentials_exception
    if token_pwh is not None:
        current_pwh = hashlib.sha256((user.senha_hash or "").encode("utf-8")).hexdigest()[:16]
        if token_pwh != current_pwh:
            raise credentials_exception
    if not getattr(user, "ativo", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A sua conta encontra-se suspensa pela administração.",
        )
    return user


def get_current_empresa(current_user = Depends(get_current_user)):
    if current_user.tipo_perfil != "Empresa":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas utilizadores do tipo Empresa podem realizar esta ação."
        )
    return current_user


def get_current_verified_empresa(current_user = Depends(get_current_empresa)):
    if not getattr(current_user, "empresa_verificada", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A sua empresa aguarda verificação da administração para realizar esta ação."
        )
    return current_user


def get_current_candidato(current_user = Depends(get_current_user)):
    if current_user.tipo_perfil != "Candidato":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Apenas candidatos podem realizar esta ação.")
    return current_user


def get_current_admin(current_user = Depends(get_current_user)):
    if current_user.tipo_perfil != "Administrador":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Apenas administradores podem realizar esta ação.")
    return current_user

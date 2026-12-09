from pydantic import BaseModel
from typing import Optional

class Usuario(BaseModel):
    id: Optional[int] = None
    nome: str
    email: str
    senha_hash: str
    tipo_perfil: str # 'Candidato', 'Empresa', 'Administrador'
    localizacao: Optional[str] = None
    experiencia: Optional[str] = None
    competencias: list[str] = []
    linkedin_url: Optional[str] = None
    github_url: Optional[str] = None
    perfil_publico_talentos: bool = False
    ativo: bool = True
    empresa_verificada: bool = True
    motivo_suspensao: Optional[str] = None

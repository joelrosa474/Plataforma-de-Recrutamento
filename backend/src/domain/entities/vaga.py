from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime, timezone

class Vaga(BaseModel):
    id: Optional[int] = None
    empresa_id: Optional[int] = None
    titulo: str
    descricao: str
    status: str = "Aberta"  # Aberta, Fechada, Pausada
    requisitos: List[str] = Field(default_factory=list)
    localizacao: Optional[str] = None
    modalidade: Optional[str] = None
    area: Optional[str] = None
    data_criacao: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def fechar_vaga(self):
        self.status = "Fechada"

    def pausar_vaga(self):
        self.status = "Pausada"

    def reabrir_vaga(self):
        self.status = "Aberta"

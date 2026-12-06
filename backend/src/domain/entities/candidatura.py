from pydantic import BaseModel, Field
from typing import Any, Optional
from datetime import datetime, timezone

VALID_FASES = {"Triagem", "Entrevista", "Contratado", "Reprovado"}
VALID_TRANSICOES = {
    "Triagem": {"Entrevista", "Reprovado"},
    "Entrevista": {"Contratado", "Reprovado"},
}


class Candidatura(BaseModel):
    id: Optional[int] = None
    vaga_id: int
    candidato_id: int
    fase_atual: str = "Triagem" # Triagem, Entrevista, Contratado, Reprovado
    match_score: Optional[float] = None
    feedback_ia: Optional[str] = None
    analise_match_ia: Optional[dict[str, Any]] = None
    curriculo_path: Optional[str] = None
    curriculo_nome: Optional[str] = None
    entrevista_data: Optional[datetime] = None
    entrevista_link: Optional[str] = None
    entrevista_notas: Optional[str] = None
    roteiro_entrevista: Optional[list[dict[str, Any]]] = None
    data_aplicacao: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def avancar_fase(self, nova_fase: str):
        if nova_fase not in VALID_FASES:
            raise ValueError(f"Fase inválida: {nova_fase}")
        fase_atual = self.fase_atual
        if fase_atual in {"Contratado", "Reprovado"}:
            raise ValueError("Transição de fase inválida: a candidatura já foi finalizada.")
        if nova_fase not in VALID_TRANSICOES.get(fase_atual, set()):
            raise ValueError("Transição de fase inválida.")
        self.fase_atual = nova_fase

    def registrar_score(self, score: float, feedback: Optional[str] = None, analise_match_ia: Optional[dict[str, Any]] = None):
        self.match_score = score
        if feedback is not None:
            self.feedback_ia = feedback
        if analise_match_ia is not None:
            self.analise_match_ia = analise_match_ia

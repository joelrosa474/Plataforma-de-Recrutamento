import json
import logging
from typing import Optional
from sqlalchemy.orm import Session

from src.application.ports.ai_screener_port import AIScreenerPort
from src.application.services.pdf_service import PDFService
from src.application.services.storage_service import StorageService
from src.infrastructure.database.models import CandidaturaModel, VagaModel

logger = logging.getLogger("rh_api")

FALLBACK_FEEDBACK_PREFIXES = (
    "Nao foi possivel gerar a justificativa detalhada",
    "Analise automatica desativada",
)


def is_fallback_feedback(feedback: Optional[str]) -> bool:
    if not feedback:
        return False
    return feedback.startswith(FALLBACK_FEEDBACK_PREFIXES)


def extrair_texto_curriculo(candidatura: CandidaturaModel, storage: StorageService) -> str:
    """Tenta extrair o texto do PDF em armazenamento. Retorna string vazia se não encontrar."""
    if not candidatura.curriculo_path:
        return ""
    if not storage.arquivo_existe(candidatura.curriculo_path):
        logger.warning(f"Ficheiro de currículo não encontrado: {candidatura.curriculo_path}")
        return ""
    try:
        with open(candidatura.curriculo_path, "rb") as f:
            file_bytes = f.read()
        texto = PDFService.extract_text_from_pdf(file_bytes)
        return texto or ""
    except Exception as exc:
        logger.error(f"Falha ao ler PDF '{candidatura.curriculo_path}': {exc}")
        return ""


def re_triar_candidatura(
    db: Session,
    candidatura: CandidaturaModel,
    vaga: VagaModel,
    ai: AIScreenerPort,
    storage: StorageService,
    dry_run: bool = False,
) -> dict:
    """Re-executa a triagem de IA para uma candidatura mantendo a fase atual (decisão humana)."""
    fase_anterior = candidatura.fase_atual
    if fase_anterior in ("Contratado", "Reprovado"):
        return {"status": "IGNORADA", "motivo": f"Fase final '{fase_anterior}' — não alterada"}

    texto = extrair_texto_curriculo(candidatura, storage)
    if not texto.strip():
        return {"status": "IGNORADA", "motivo": "PDF sem texto extraível ou não encontrado"}

    score, feedback, analise = ai.avaliar_candidatura(
        curriculo_texto=texto,
        vaga_descricao=vaga.descricao or "",
        vaga_requisitos=vaga.get_requisitos_list(),
        vaga_titulo=vaga.titulo or "",
    )

    nova_fase = fase_anterior

    if dry_run:
        return {
            "status": "DRY-RUN",
            "score_anterior": candidatura.match_score,
            "score_novo": round(score, 1),
            "fase_anterior": fase_anterior,
            "nova_fase": nova_fase,
            "feedback_preview": feedback[:100] + "…" if len(feedback) > 100 else feedback,
        }

    score_anterior = candidatura.match_score

    if is_fallback_feedback(feedback):
        return {
            "status": "IGNORADA",
            "motivo": "Instabilidade ou ausência da IA — registo anterior preservado",
        }

    candidatura.match_score = round(float(score), 1)
    candidatura.feedback_ia = feedback
    candidatura.analise_match_ia = json.dumps(analise, ensure_ascii=False) if analise else None
    candidatura.fase_atual = nova_fase
    db.commit()

    return {
        "status": "ATUALIZADA",
        "score_anterior": score_anterior,
        "score_novo": candidatura.match_score,
        "fase_anterior": fase_anterior,
        "nova_fase": nova_fase,
    }

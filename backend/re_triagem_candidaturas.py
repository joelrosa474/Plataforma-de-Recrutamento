"""
re_triagem_candidaturas.py
--------------------------
Script de manutenção: re-executa a triagem de IA para candidaturas que ficaram
com o score padrão de 50% por falha ou indisponibilidade temporária da API.

Uso:
    cd backend
    python re_triagem_candidaturas.py

    # Apenas ver o que seria processado (sem alterar nada):
    python re_triagem_candidaturas.py --dry-run

    # Re-triar candidatura específica:
    python re_triagem_candidaturas.py --id 5
"""

import argparse
import os
import sys
from dotenv import load_dotenv

# Carrega variáveis de ambiente do backend
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

# Adiciona o backend ao PYTHONPATH
sys.path.insert(0, os.path.dirname(__file__))

from src.application.services.retriagem_service import extrair_texto_curriculo as _extrair_texto, re_triar_candidatura as _re_triar
from src.application.services.storage_service import StorageService
from src.infrastructure.ai.gemini_screener_adapter import GeminiScreenerAdapter
from src.infrastructure.database.config import SessionLocal
from src.infrastructure.database.models import CandidaturaModel, UsuarioModel, VagaModel

storage = StorageService()
ai = GeminiScreenerAdapter()


def extrair_texto_curriculo(candidatura: CandidaturaModel) -> str:
    return _extrair_texto(candidatura, storage)


def re_triar_candidatura(db, candidatura: CandidaturaModel, vaga: VagaModel, dry_run: bool) -> dict:
    return _re_triar(db=db, candidatura=candidatura, vaga=vaga, ai=ai, storage=storage, dry_run=dry_run)


def main():
    parser = argparse.ArgumentParser(description="Re-triagem de candidaturas com score padrão 50%")
    parser.add_argument("--dry-run", action="store_true", help="Simula sem alterar a base de dados")
    parser.add_argument("--id", type=int, default=None, help="Re-triar apenas a candidatura com este ID")
    parser.add_argument("--all", action="store_true", help="Re-triar TODAS as candidaturas, mesmo as que nao tem score 50")
    args = parser.parse_args()

    if not ai.client:
        print("[ERRO FATAL] GEMINI_API_KEY não configurada. Defina-a no backend/.env.")
        sys.exit(1)

    db = SessionLocal()
    try:
        query = db.query(CandidaturaModel)

        if args.id:
            query = query.filter(CandidaturaModel.id == args.id)
        elif not args.all:
            query = query.filter(
                CandidaturaModel.match_score == 50.0,
                CandidaturaModel.fase_atual.notin_(["Contratado", "Reprovado"]),
            )

        candidaturas = query.order_by(CandidaturaModel.id).all()

        if not candidaturas:
            print("Nenhuma candidatura encontrada com os critérios especificados.")
            return

        modo = "DRY-RUN (simulação)" if args.dry_run else "REAL (vai alterar a BD)"
        print(f"\n{'='*60}")
        print(f"RE-TRIAGEM DE CANDIDATURAS — Modo: {modo}")
        print(f"Modelo Gemini: {ai.model_name}")
        print(f"Candidaturas a processar: {len(candidaturas)}")
        print(f"{'='*60}\n")

        for cand in candidaturas:
            vaga = db.query(VagaModel).filter(VagaModel.id == cand.vaga_id).first()
            candidato = db.query(UsuarioModel).filter(UsuarioModel.id == cand.candidato_id).first()

            print(f"[ID {cand.id:>4}] Candidato: {candidato.nome if candidato else 'N/A':<30} | Vaga: {vaga.titulo if vaga else 'N/A'}")

            if not vaga:
                print("  [IGNORADA] Vaga não encontrada.\n")
                continue

            resultado = re_triar_candidatura(db, cand, vaga, dry_run=args.dry_run)
            status = resultado.get("status")

            if status == "IGNORADA":
                print(f"  [IGNORADA] {resultado.get('motivo')}")
            elif status == "DRY-RUN":
                print(f"  [SIMULAÇÃO] Score: {resultado['score_anterior']}% → {resultado['score_novo']}%")
                print(f"  [SIMULAÇÃO] Fase:  {resultado['fase_anterior']} → {resultado['nova_fase']}")
                print(f"  [SIMULAÇÃO] Parecer: {resultado['feedback_preview']}")
            else:
                print(f"  [OK] Score actualizado: {resultado['score_novo']}%")
                print(f"  [OK] Fase: {resultado['fase_anterior']} → {resultado['nova_fase']}")
            print()

        print(f"{'='*60}")
        if args.dry_run:
            print("Simulação concluída. Nenhuma alteração foi feita na base de dados.")
            print("Para aplicar, corra sem o flag --dry-run.")
        else:
            print("Re-triagem concluída. Todas as candidaturas foram actualizadas.")
        print(f"{'='*60}\n")

    finally:
        db.close()


if __name__ == "__main__":
    main()

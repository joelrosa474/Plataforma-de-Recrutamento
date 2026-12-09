import os
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.adapters.api import admin_router, dependencies
from src.application.use_cases.autenticacao import AutenticacaoUseCase
from src.domain.entities.usuario import Usuario
from src.infrastructure.database.config import Base
from src.infrastructure.database.models import (
    AuditLogModel,
    CandidaturaModel,
    NotificacaoModel,
    UsuarioModel,
    VagaModel,
)
from src.infrastructure.repositories.usuario_repository_memory import UsuarioRepositoryMemory
from src.infrastructure.repositories.usuario_repository_sqlalchemy import UsuarioRepositorySQLAlchemy
from src.infrastructure.security.hasher import Hasher


class _FakeAIScreener:
    client = object()

    def status_operacional(self):
        return {
            "estado": "operacional",
            "chave_configurada": True,
            "modelo_principal": "gemini-test",
            "modelo_secundario": "gemini-backup",
            "em_cooldown": False,
            "cooldown_restante_segundos": 0,
        }

    def avaliar_candidatura(self, curriculo_texto: str, vaga_descricao: str, vaga_requisitos: list[str], vaga_titulo: str = ""):
        return 78.5, "Bom alinhamento tecnico identificado.", {
            "competencias_alinhadas": ["Python"],
            "requisitos_em_falta": [],
            "evidencias_experiencia": ["Experiencia comprovada"],
            "recomendacao": "Convidar para entrevista.",
        }


class TestAdminPanel(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = SessionLocal()

        self.repo = UsuarioRepositorySQLAlchemy(self.db)
        self.admin = self.repo.salvar(
            Usuario(
                nome="Admin Teste",
                email="admin@plataforma.pt",
                senha_hash=Hasher.gerar_hash("Senha@Forte123"),
                tipo_perfil="Administrador",
                ativo=True,
                empresa_verificada=True,
            )
        )
        self.empresa = self.repo.salvar(
            Usuario(
                nome="Empresa Alfa",
                email="alfa@empresa.pt",
                senha_hash=Hasher.gerar_hash("Senha@Forte123"),
                tipo_perfil="Empresa",
                ativo=True,
                empresa_verificada=False,
            )
        )
        self.candidato = self.repo.salvar(
            Usuario(
                nome="Joao Candidato",
                email="joao@candidato.pt",
                senha_hash=Hasher.gerar_hash("Senha@Forte123"),
                tipo_perfil="Candidato",
                ativo=True,
                empresa_verificada=True,
            )
        )

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_rota_retriagem_em_lote_precede_rota_dinamica(self):
        post_paths = [
            route.path
            for route in admin_router.router.routes
            if "POST" in getattr(route, "methods", set())
        ]
        self.assertLess(
            post_paths.index("/api/admin/candidaturas/re-triar-falhas"),
            post_paths.index("/api/admin/candidaturas/{candidatura_id}/re-triar"),
        )

    def test_resumo_sql_agregacoes_saude_e_serie_30d(self):
        vaga = VagaModel(
            empresa_id=self.empresa.id,
            titulo="Backend Python",
            descricao="Desenvolvimento de APIs",
            requisitos='["Python"]',
            status="Aberta",
            data_criacao=datetime.now(timezone.utc),
        )
        self.db.add(vaga)
        self.db.commit()
        self.db.refresh(vaga)

        self.db.add(
            CandidaturaModel(
                vaga_id=vaga.id,
                candidato_id=self.candidato.id,
                fase_atual="Triagem",
                match_score=50.0,
                feedback_ia="Nao foi possivel gerar a justificativa detalhada devido a uma instabilidade temporaria na API.",
                data_aplicacao=datetime.now(timezone.utc),
            )
        )
        self.db.commit()

        with patch.object(admin_router, "check_db_health", return_value=True), patch.object(
            admin_router, "ai_screener", _FakeAIScreener()
        ):
            res = admin_router.resumo(self.admin, self.db)

        self.assertEqual(res["usuarios"], 3)
        self.assertEqual(res["empresas_pendentes"], 1)
        self.assertEqual(res["triagens_ia_total"], 1)
        self.assertEqual(res["media_match_score"], 50.0)
        self.assertEqual(res["saude_sistema"].candidaturas_fallback_ia, 1)
        self.assertTrue(res["saude_sistema"].banco_dados_ok)
        self.assertEqual(res["saude_sistema"].ia_estado, "operacional")
        self.assertEqual(len(res["serie_30d"]), 30)
        self.assertEqual(res["serie_30d"][-1].vagas, 1)
        self.assertEqual(res["serie_30d"][-1].candidaturas, 1)

    def test_paginacao_e_filtros_usuarios_e_vagas(self):
        page_emp = admin_router.listar_usuarios(
            busca="Alfa",
            tipo_perfil="Empresa",
            estado_conta="pendentes_verificacao",
            pagina=1,
            tamanho=10,
            _=self.admin,
            db=self.db,
        )
        self.assertEqual(page_emp.total, 1)
        self.assertEqual(page_emp.items[0].id, self.empresa.id)
        self.assertEqual(page_emp.contagens.empresas_pendentes, 1)

        vaga = VagaModel(
            empresa_id=self.empresa.id,
            titulo="Contabilista Senior",
            descricao="Contabilidade geral",
            requisitos='["Contabilidade"]',
            status="Aberta",
        )
        self.db.add(vaga)
        self.db.commit()

        page_vagas = admin_router.listar_vagas(
            busca="Contabilista",
            status_vaga="Aberta",
            empresa_id=self.empresa.id,
            pagina=1,
            tamanho=10,
            _=self.admin,
            db=self.db,
        )
        self.assertEqual(page_vagas.total, 1)
        self.assertEqual(page_vagas.items[0].titulo, "Contabilista Senior")

    def test_suspensao_bloqueia_login_e_verificacao_controla_empresa(self):
        # Empresa pendente é bloqueada por get_current_verified_empresa
        with self.assertRaises(HTTPException) as ctx:
            dependencies.get_current_verified_empresa(self.empresa)
        self.assertEqual(ctx.exception.status_code, 403)

        # Admin aprova verificação -> notificação + auditoria
        atualizada = admin_router.atualizar_verificacao_empresa(
            self.empresa.id,
            admin_router.VerificarEmpresaRequest(empresa_verificada=True),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertTrue(atualizada.empresa_verificada)
        self.assertEqual(dependencies.get_current_verified_empresa(atualizada).id, self.empresa.id)
        self.assertEqual(
            self.db.query(NotificacaoModel).filter(NotificacaoModel.usuario_id == self.empresa.id).count(),
            1,
        )

        # Suspensão bloqueia login e registra auditoria
        suspensa = admin_router.atualizar_status_usuario(
            self.candidato.id,
            admin_router.AtualizarStatusUsuarioRequest(ativo=False, motivo="Atividade suspeita"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertFalse(suspensa.ativo)
        self.assertEqual(suspensa.motivo_suspensao, "Atividade suspeita")

        auth_uc = AutenticacaoUseCase(self.repo)
        with self.assertRaisesRegex(PermissionError, "Atividade suspeita"):
            auth_uc.login(self.candidato.email, "Senha@Forte123")

        audit_page = admin_router.listar_auditoria(busca=None, acao="suspender_utilizador", pagina=1, tamanho=10, _=self.admin, db=self.db)
        self.assertEqual(audit_page.total, 1)
        self.assertEqual(audit_page.items[0].motivo, "Atividade suspeita")

    def test_admin_emails_nao_pode_ser_rebaixado_manualmente(self):
        with patch.dict(os.environ, {"ADMIN_EMAILS": "admin@plataforma.pt"}, clear=False):
            outro_admin = self.repo.salvar(
                Usuario(
                    nome="Outro Admin",
                    email="outro@plataforma.pt",
                    senha_hash=Hasher.gerar_hash("Senha@Forte123"),
                    tipo_perfil="Administrador",
                )
            )
            with self.assertRaises(HTTPException) as ctx:
                admin_router.atualizar_perfil_usuario(
                    self.admin.id,
                    admin_router.AtualizarPerfilUsuarioRequest(tipo_perfil="Empresa"),
                    current_admin=outro_admin,
                    db=self.db,
                )
            self.assertEqual(ctx.exception.status_code, 400)

    def test_moderacao_e_exclusao_vaga_notificam_empresa_e_limpam_pdfs(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pdf_path = os.path.join(tmpdir, "cv_teste.pdf")
            with open(pdf_path, "wb") as f:
                f.write(b"%PDF-1.4 mock")

            vaga = VagaModel(
                empresa_id=self.empresa.id,
                titulo="Gestor Comercial",
                descricao="Vendas B2B",
                requisitos='["CRM"]',
                status="Aberta",
            )
            self.db.add(vaga)
            self.db.commit()
            self.db.refresh(vaga)

            self.db.add(
                CandidaturaModel(
                    vaga_id=vaga.id,
                    candidato_id=self.candidato.id,
                    fase_atual="Triagem",
                    curriculo_path=pdf_path,
                    curriculo_nome="cv_teste.pdf",
                )
            )
            self.db.commit()

            admin_router.atualizar_status_vaga(
                vaga.id,
                admin_router.AtualizarStatusVagaRequest(status="Pausada", motivo="Revisão de requisitos"),
                current_admin=self.admin,
                db=self.db,
            )

            admin_router.deletar_vaga_admin(
                vaga.id,
                motivo="Duplicada",
                current_admin=self.admin,
                db=self.db,
            )

            self.assertFalse(os.path.exists(pdf_path))
            notifs = self.db.query(NotificacaoModel).filter(NotificacaoModel.usuario_id == self.empresa.id).all()
            self.assertEqual(len(notifs), 2)
            self.assertTrue(any("Revisão de requisitos" in n.mensagem for n in notifs))
            self.assertTrue(any("Duplicada" in n.mensagem for n in notifs))
            self.assertEqual(self.db.query(AuditLogModel).count(), 2)

    def test_retriagem_ia_admin_individual_e_em_lote(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            storage = admin_router.StorageService() if hasattr(admin_router, "StorageService") else None
            # Cria PDF no base_dir do storage_service com limpeza ao final
            fake_storage = type(admin_router.storage_service)(base_dir=tmpdir)
            pdf_path, nome_limpo = fake_storage.salvar_curriculo(b"%PDF-1.4 fake", "cv.pdf", 1, self.candidato.id)

            vaga = VagaModel(
                empresa_id=self.empresa.id,
                titulo="Engenheiro de Software",
                descricao="Desenvolvimento Python e FastAPI",
                requisitos='["Python", "FastAPI"]',
                status="Aberta",
            )
            self.db.add(vaga)
            self.db.commit()
            self.db.refresh(vaga)

            cand = CandidaturaModel(
                vaga_id=vaga.id,
                candidato_id=self.candidato.id,
                fase_atual="Triagem",
                match_score=50.0,
                feedback_ia="Nao foi possivel gerar a justificativa detalhada devido a uma instabilidade temporaria na API.",
                curriculo_path=pdf_path,
                curriculo_nome=nome_limpo,
            )
            self.db.add(cand)
            self.db.commit()
            self.db.refresh(cand)

            with patch.object(admin_router, "storage_service", fake_storage), patch.object(
                admin_router, "ai_screener", _FakeAIScreener()
            ), patch(
                "src.application.services.retriagem_service.PDFService.extract_text_from_pdf",
                return_value="Experiencia solida em Python e FastAPI em projetos reais.",
            ):
                lote = admin_router.retriar_falhas_ia_admin(current_admin=self.admin, db=self.db)

            self.assertEqual(lote.processadas, 1)
            self.assertEqual(lote.atualizadas, 1)
            self.db.refresh(cand)
            self.assertEqual(cand.match_score, 78.5)
            self.assertEqual(cand.fase_atual, "Triagem")

    def test_nova_empresa_inicia_pendente_verificacao_no_registro(self):
        mem_repo = UsuarioRepositoryMemory()
        auth_uc = AutenticacaoUseCase(mem_repo)
        empresa = auth_uc.registrar("Nova Startup", "nova@startup.pt", "Senha@Forte123", "Empresa")
        candidato = auth_uc.registrar("Novo Candidato", "cand@startup.pt", "Senha@Forte123", "Candidato")
        self.assertFalse(empresa.empresa_verificada)
        self.assertTrue(candidato.empresa_verificada)


if __name__ == "__main__":
    unittest.main()

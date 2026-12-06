import os
import unittest
from unittest.mock import patch

from src.infrastructure.email.email_service import EmailService
from src.infrastructure.security.hasher import Hasher
from src.infrastructure.security.jwt_service import JWTService
from src.infrastructure.security.rate_limiter import AuthRateLimiter


class TestSecurity(unittest.TestCase):
    def test_rate_limiter_blocks_after_limit(self):
        limiter = AuthRateLimiter(max_attempts=2, window_seconds=60)
        key = "127.0.0.1"

        self.assertTrue(limiter.allow(key))
        self.assertTrue(limiter.allow(key))
        self.assertFalse(limiter.allow(key))

    def test_rate_limiter_normalizes_case_and_whitespace(self):
        limiter = AuthRateLimiter(max_attempts=2, window_seconds=60)
        self.assertTrue(limiter.allow("User@Test.com"))
        self.assertTrue(limiter.allow(" user@test.com "))
        self.assertFalse(limiter.allow("USER@TEST.COM"))

    def test_hasher_verificar_senha_handles_invalid_hash_safely(self):
        self.assertFalse(Hasher.verificar_senha("qualquer", ""))
        self.assertFalse(Hasher.verificar_senha("qualquer", "hash_invalido"))

    def test_jwt_types_are_distinct(self):
        access = JWTService.decodificar_token(JWTService.criar_token_acesso({"sub": "1"}))
        reset = JWTService.decodificar_token(JWTService.criar_token_recuperacao_senha(1, "abc"))
        self.assertEqual(access.get("type"), "access")
        self.assertEqual(reset.get("type"), "password_reset")

    def test_email_service_respects_smtp_use_tls_false_and_escapes_html(self):
        with patch.dict(os.environ, {"SMTP_USE_TLS": "false"}, clear=False):
            svc = EmailService()
            self.assertFalse(svc.use_tls)

        svc = EmailService()
        with patch.object(svc, "enviar_email", return_value=True) as mock_send:
            svc.enviar_alerta_documento_invalido(
                email_recrutador="rh@empresa.com",
                nome_empresa="Empresa <X>",
                titulo_vaga="Vaga <script>alert(1)</script>",
                nome_candidato="Ana",
                email_candidato="ana@x.com",
                motivo_ia="<img src=x onerror=alert(1)>",
            )
            html_body = mock_send.call_args[0][2]
            self.assertNotIn("<script>", html_body)
            self.assertNotIn("<img src=x", html_body)
            self.assertIn("&lt;script&gt;", html_body)


if __name__ == "__main__":
    unittest.main()

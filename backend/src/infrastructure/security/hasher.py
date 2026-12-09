import re

from passlib.context import CryptContext

# bcrypt aceita no máximo 72 bytes e pode truncar palavras-passe longas.
# bcrypt_sha256 aplica SHA-256 antes do bcrypt, preservando compatibilidade
# de verificação com os hashes bcrypt já existentes no banco.
pwd_context = CryptContext(schemes=["bcrypt_sha256", "bcrypt"], deprecated="auto")
MAX_PASSWORD_BYTES = 72


def validar_senha_forte(senha: str) -> str:
    """Valida a política de palavra-passe antes de gerar o hash."""
    if not isinstance(senha, str):
        raise ValueError("A palavra-passe é obrigatória.")

    erros = []
    if len(senha) < 8:
        erros.append("ter pelo menos 8 caracteres")
    if not re.search(r"[A-Z]", senha):
        erros.append("incluir uma letra maiúscula")
    if not re.search(r"[a-z]", senha):
        erros.append("incluir uma letra minúscula")
    if not re.search(r"\d", senha):
        erros.append("incluir um número")
    if not re.search(r"[^A-Za-z0-9]", senha):
        erros.append("incluir um carácter especial")
    if len(senha.encode("utf-8")) > MAX_PASSWORD_BYTES:
        erros.append("não exceder 72 bytes")

    if erros:
        raise ValueError("A palavra-passe deve " + ", ".join(erros) + ".")
    return senha


class Hasher:
    validar_senha_forte = staticmethod(validar_senha_forte)

    @staticmethod
    def verificar_senha(senha_plana: str, senha_hash: str) -> bool:
        if not senha_hash or not isinstance(senha_plana, str):
            return False
        try:
            return pwd_context.verify(senha_plana, senha_hash)
        except (ValueError, TypeError):
            return False

    @staticmethod
    def gerar_hash(senha: str) -> str:
        validar_senha_forte(senha)
        return pwd_context.hash(senha)

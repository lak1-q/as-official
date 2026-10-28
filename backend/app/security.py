import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone

import jwt

from .config import settings

_SCRYPT = {"n": 2**14, "r": 8, "p": 1, "dklen": 32}


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, digest_hex = stored.split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), **_SCRYPT)
    return hmac.compare_digest(digest.hex(), digest_hex)


def password_stamp(password_hash: str) -> str:
    """Отпечаток текущего пароля для токена: после смены пароля старые токены перестают действовать.
    Хеш уже солёный, а отпечаток — лишь его короткая свёртка, поэтому о пароле он ничего не раскрывает."""
    return hashlib.sha256(password_hash.encode()).hexdigest()[:16]


def create_token(user_id: int, password_hash: str) -> str:
    expires = datetime.now(timezone.utc) + timedelta(days=settings.token_ttl_days)
    claims = {"sub": str(user_id), "pwd": password_stamp(password_hash), "exp": expires}
    return jwt.encode(claims, settings.secret_key, algorithm="HS256")


def decode_token(token: str) -> tuple[int, str] | None:
    """Возвращает (id пользователя, отпечаток пароля) или None, если токен недействителен."""
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
        return int(payload["sub"]), str(payload["pwd"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None

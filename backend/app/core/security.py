from datetime import datetime, timedelta, timezone
from uuid import UUID

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from .config import auth_secret

_hasher = PasswordHasher()
_dummy_hash = _hasher.hash("not-a-real-user-password")
_algorithm = "HS256"


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (InvalidHashError, VerificationError, VerifyMismatchError):
        return False


def dummy_verify(password: str) -> None:
    verify_password(_dummy_hash, password)


def issue_token(user_id: UUID) -> tuple[str, datetime]:
    expires_at = datetime.now(timezone.utc) + timedelta(hours=12)
    token = jwt.encode(
        {"sub": str(user_id), "exp": expires_at},
        auth_secret(),
        algorithm=_algorithm,
    )
    return token, expires_at


def read_token(token: str) -> UUID:
    payload = jwt.decode(token, auth_secret(), algorithms=[_algorithm],
                         options={"require": ["exp", "sub"]})
    return UUID(payload["sub"])

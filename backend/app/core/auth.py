from datetime import datetime
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from .security import dummy_verify, hash_password, issue_token, read_token, verify_password

_LOCAL_PUNCTUATION = frozenset("!#$%&'*+-/=?^_`{|}~.")


def clean_email(value: str) -> str:
    """Validate address grammar and normalize whitespace/case."""
    email = value.strip().lower()
    local, at, domain = email.partition("@")
    if len(email) > 254 or not at or "@" in domain or not local or len(local) > 64:
        raise ValueError("邮箱格式不正确")
    if local.startswith(".") or local.endswith(".") or ".." in local:
        raise ValueError("邮箱格式不正确")
    if any(not (ch.isalnum() or ch in _LOCAL_PUNCTUATION) for ch in local):
        raise ValueError("邮箱格式不正确")

    labels = domain.split(".")
    if len(labels) < 2:
        raise ValueError("邮箱格式不正确")
    for label in labels:
        if not label or len(label) > 63:
            raise ValueError("邮箱格式不正确")
        if label.startswith("-") or label.endswith("-"):
            raise ValueError("邮箱格式不正确")
        if any(not (ch.isalnum() or ch == "-") for ch in label):
            raise ValueError("邮箱格式不正确")
    tld = labels[-1]
    if len(tld) < 2 or not all(ch.isalpha() for ch in tld):
        raise ValueError("邮箱格式不正确")
    return email


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=120)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize(cls, value: str) -> str:
        return clean_email(value)


class Registration(Credentials):
    password: str = Field(min_length=10, max_length=128)


class Token(BaseModel):
    access_token: str
    expires_at: datetime


class Actor(BaseModel, frozen=True):
    user_id: UUID


async def session_dependency(request: Request):
    async with request.app.state.session_factory.begin() as session:
        yield session


async def actor(credentials: HTTPAuthorizationCredentials | None = Depends(HTTPBearer(auto_error=False))):
    if credentials:
        try:
            return Actor(user_id=read_token(credentials.credentials))
        except (jwt.PyJWTError, ValueError, KeyError):
            pass
    raise HTTPException(401, "请重新登录")


async def register(session: AsyncSession, data: Registration) -> Actor:
    digest = await run_in_threadpool(hash_password, data.password)
    uid = await session.scalar(text("""
        INSERT INTO users(email,password_hash) VALUES (:email,:digest)
        ON CONFLICT (email) DO NOTHING RETURNING id
    """), {"email": data.email, "digest": digest})
    if uid is None:
        raise HTTPException(409, "邮箱已注册")
    return Actor(user_id=uid)


async def login(session: AsyncSession, data: Credentials) -> Actor:
    row = (await session.execute(text(
        "SELECT id,password_hash FROM users WHERE email=:email"
    ), {"email": data.email})).first()
    if not row:
        await run_in_threadpool(dummy_verify, data.password)
    elif await run_in_threadpool(verify_password, row.password_hash, data.password):
        return Actor(user_id=row.id)
    raise HTTPException(401, "邮箱或密码错误")


def token(user: Actor) -> Token:
    encoded, expires = issue_token(user.user_id)
    return Token(access_token=encoded, expires_at=expires)

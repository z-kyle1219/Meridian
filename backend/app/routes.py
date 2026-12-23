from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from .core import auth
from .modules.persona import service
from .modules.persona.schemas import Batch, Intake, Patch, Profile, Queue

router = APIRouter()
DB = Annotated[AsyncSession, Depends(auth.session_dependency)]
User = Annotated[auth.Actor, Depends(auth.actor)]


@router.post("/auth/register", status_code=201)
async def register(db: DB, data: auth.Registration) -> auth.Token:
    user = await auth.register(db, data)
    await service.initialize(db, user)
    return auth.token(user)


@router.post("/auth/login")
async def login(db: DB, data: auth.Credentials) -> auth.Token:
    return auth.token(await auth.login(db, data))


@router.get("/persona")
async def profile(db: DB, user: User) -> Profile:
    return await service.get_profile(db, user)


@router.post("/persona/intake", status_code=201)
async def intake(db: DB, user: User, data: Patch) -> Intake:
    return await service.intake(db, user, data)


@router.get("/persona/candidates")
async def candidates(db: DB, user: User) -> Queue:
    return await service.candidates(db, user)


@router.post("/persona/decisions")
async def decide(db: DB, user: User, data: Batch) -> Profile:
    return await service.decide(db, user, data)

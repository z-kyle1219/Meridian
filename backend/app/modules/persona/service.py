from uuid import uuid4
from fastapi import HTTPException

from . import repository as repo
from .schemas import Batch, Fields, Intake, Patch, Profile, Queue


async def initialize(db, user):
    await repo.initialize(db, user)


async def get_profile(db, user, lock=False) -> Profile:
    row = await repo.profile(db, user, lock)
    if not row:
        raise HTTPException(401, "请重新登录")
    return Profile.model_validate(row)


async def intake(db, user, data: Patch) -> Intake:
    profile = await get_profile(db, user, lock=True)
    source = uuid4()
    payload = data.model_dump(mode="json", exclude_unset=True)
    candidate = await repo.insert(db, user, source, profile.revision, payload)
    return Intake(intake_id=source, revision=profile.revision,
                  candidates=await repo.pending(db, user, [candidate]))


async def candidates(db, user) -> Queue:
    profile = await get_profile(db, user, lock=True)
    return Queue(revision=profile.revision, candidates=await repo.pending(db, user))


async def decide(db, user, batch: Batch) -> Profile:
    profile = await get_profile(db, user, lock=True)
    if any(d.action == "CONFIRM" for d in batch.decisions) and profile.revision != batch.revision:
        raise HTTPException(409, "档案已更新，请重新核对")
    decisions = {d.id: d for d in batch.decisions}
    if len(decisions) != len(batch.decisions):
        raise HTTPException(422, "候选重复")
    rows = await repo.pending(db, user, list(decisions))
    if len(rows) != len(decisions):
        raise HTTPException(404, "待核对记录不存在")
    changes = {}
    for row in rows:
        decision = decisions[row.id]
        payload = row.payload
        if decision.action == "REJECT":
            if decision.edited_payload:
                raise HTTPException(422, "拒绝时不能编辑")
            await repo.resolve(db, user, row.id, "REJECTED", payload)
            continue
        if row.base_revision != profile.revision:
            raise HTTPException(409, "候选已过期，请重新提交资料")
        if decision.edited_payload:
            payload = payload | decision.edited_payload.model_dump(mode="json", exclude_unset=True)
        if changes.keys() & payload.keys():
            raise HTTPException(409, "同一字段有多个候选，请分开处理")
        changes.update(payload)
        await repo.resolve(db, user, row.id, "CONFIRMED", payload)
    if changes:
        fields = profile.model_dump(mode="json", include=set(Fields.model_fields))
        await repo.save(db, user, fields | changes)
    return await get_profile(db, user)

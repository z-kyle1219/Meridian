from uuid import uuid4, uuid5

from fastapi import HTTPException
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from ..persona.service import get_context
from . import repository, storage
from .render import RenderUnavailable, render
from .schemas import Bullet, Version

async def history(db, actor):
    return await repository.history(db, actor)


async def get_version(db, actor, version_id) -> Version:
    row = await repository.get(db, actor, version_id)
    if row is None:
        raise HTTPException(404, "简历版本不存在")
    return row


async def download(factory, actor, version_id):
    async with factory() as db:
        reference = await repository.pdf_reference(db, actor, version_id)
    if reference is None:
        raise HTTPException(404, "简历版本不存在")
    try:
        return await run_in_threadpool(storage.read, version_id)
    except OSError as exc:
        raise HTTPException(503, "简历 PDF 暂不可用") from exc


async def create(factory, actor, items, parent_id):
    if not 1 <= len(items) <= 200:
        raise HTTPException(422, "简历须包含 1 至 200 个条目，请调整项目选择")
    version_id = uuid4()
    try:
        pdf, pages = await run_in_threadpool(render, items)
        await run_in_threadpool(storage.write, version_id, pdf)
    except (RenderUnavailable, OSError) as exc:
        raise HTTPException(503, "PDF 渲染不可用，请检查 Typst 和中文字体") from exc
    async with factory.begin() as db:
        try:
            return await repository.insert(db, actor, version_id, items, parent_id, pages)
        except Exception:
            await db.rollback()
            await run_in_threadpool(storage.path(version_id).unlink, missing_ok=True)
            raise


async def generate(factory, actor, data):
    async with factory() as db:
        await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
        parent = await get_version(db, actor, data.parent_version_id) if data.parent_version_id else None
        context = await get_context(db, actor, data.project_ids)
    profile = context.profile
    selected = set(data.project_ids) if data.project_ids is not None else None
    if selected is not None and selected - {project.id for project in profile.projects}:
        raise HTTPException(404, "项目不存在")
    items = {}

    def add(source_type, source_id, key, value, section, project_id=None):
        item_id = uuid5(source_id, f"{source_type}:{key}")
        items[item_id] = Bullet(item_id=item_id, source_type=source_type, source_id=source_id,
                                text=value, section=section, project_id=project_id)

    for field, label in (("school", "学校"), ("major", "专业"), ("grade", "年级"),
                         ("city", "期望城市"), ("github_url", "GitHub")):
        value = getattr(profile, field)
        if value:
            section = "education" if field in {"school", "major", "grade"} else "header"
            add("PROFILE", actor.user_id, field, f"{label}：{value}", section)
    for field, label, section in (("target_directions", "求职方向", "header"),
                                  ("campus_experiences", "校园经历", "campus")):
        for value in getattr(profile, field):
            add("PROFILE", actor.user_id, f"{field}:{value}", f"{label}：{value}", section)
    scan_tags = {}
    for fact in context.code:
        scan_tags.setdefault(fact.project_id, set()).update(fact.skill_tags)
    for project in profile.projects:
        if selected is not None and project.id not in selected:
            continue
        lines = [project.name, project.role, project.description]
        if project.tech_stack:
            lines.append("技术栈：" + "、".join(project.tech_stack))
        elif tags := scan_tags.get(project.id):
            names = {"sqlite": "SQLite", "sqlite3": "SQLite", "openai": "OpenAI SDK",
                     "openai sdk": "OpenAI SDK", "python": "Python", "fastapi": "FastAPI",
                     "redis": "Redis", "numpy": "NumPy"}
            labels = sorted({names.get(tag.lower(), tag) for tag in tags}, key=str.casefold)
            lines.append("代码涉及：" + "、".join(labels[:8]))
        add("PROJECT", project.id, "overview", "\n".join(line for line in lines if line), "projects", project.id)
        for action in project.actions:
            add("PROJECT", project.id, f"action:{action}", f"{project.name} · {action}", "projects", project.id)
        for key, value in project.metrics.items():
            add("PROJECT", project.id, f"metric:{key}", f"{project.name} · {key}：{value}", "projects", project.id)
    if parent:
        for item in parent.items:
            project_id = item.project_id or (item.source_id if item.source_type == "PROJECT" else None)
            if item.is_locked and item.source_type != "REPO_SCAN" and (
                selected is None or project_id is None or project_id in selected
            ):
                items[item.item_id] = item
    return await create(factory, actor, list(items.values()), data.parent_version_id)


async def save(factory, actor, parent_id, data):
    async with factory() as db:
        parent = await get_version(db, actor, parent_id)
    previous = {item.item_id: item for item in parent.items}
    if data.unlocked_item_ids - {item.item_id for item in parent.items if item.is_locked}:
        raise HTTPException(422, "解锁条目不存在或未锁定")
    items = []
    seen = set()
    for edit in data.items:
        old = previous.get(edit.item_id)
        if old is None or edit.item_id in seen:
            raise HTTPException(422, "简历条目不存在或重复")
        if old.is_locked and edit.is_locked and edit.text != old.text and edit.item_id not in data.unlocked_item_ids:
            raise HTTPException(409, "请先解锁再编辑条目")
        seen.add(edit.item_id)
        items.append(old.model_copy(update={"text": edit.text, "is_locked": edit.is_locked}))
    retained_or_unlocked = seen | data.unlocked_item_ids
    if any(item.is_locked and item.item_id not in retained_or_unlocked for item in parent.items):
        raise HTTPException(409, "请先解锁再移除条目")
    return await create(factory, actor, items, parent_id)

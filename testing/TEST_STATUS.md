# Meridian 最新验收状态快照（TEST_STATUS）

> **维护规则**：本文件仅反映**最近一次**完整验收的即时快照，每次验收后**整表覆盖更新**，严禁追加历史流水账。对应的原始命令输出保存在本地 `testing/runs/` 目录。

---

## 1. 当前交付位置

| 维度 | 当前状态 |
|---|---|
| 所属阶段 | `Phase 1`（最小闭环） |
| 当前所处切片 | `Slice 2`（代码已提交 `ed3f34e`；文字 PDF 与对话 L1–L4 PASS，扫描 PDF L2 PASS，视觉 API L4 未验证） |
| 下一目标切片 | `Slice 3`（GitHub 浅克隆与 ZIP 绑定、Python AST 静态解析候选核对） |
| 数据库 Alembic Head | `0003_projects`（单 head，回退至 `0002_profile_intake` 再升级校验通过） |
| 最近验收时间 | `2026-12-24 01:24 (UTC+8)` |

---

## 2. 最近一次四层门禁执行结果

| 层级与门禁项 | 执行状态 | 结果摘要 | 原始输出文件（本地 `testing/runs/`） |
|---|---|---|---|
| **迁移校验** · Alembic 升降级 | PASS | `downgrade 0002_profile_intake` → `upgrade head` 退出码 `0`，`projects.source_change_id` 复合外键生效 | `testing/runs/latest-alembic.log` |
| **L1 + L2** · Pytest 契约集 | PASS | `14 passed, 0 failed, 0 skipped`（`test_skeleton.py` + `test_cors.py` + `test_persona.py`） | `testing/runs/latest-pytest.log` |
| **L3** · 前端类型与生产构建 | PASS | `tsc --noEmit && vite build` 退出码 `0`（31 modules transformed） | `testing/runs/latest-frontend-build.log` |
| **L4** · 真依赖端到端冒烟 | PARTIAL | 文字 PDF 与对话 L4 PASS（真实中文 PDF + `.env` DeepSeek 在线抽取 `PROFILE`/`PROJECT` 候选、链接归一化与批量确认回显）；扫描 PDF L2 PASS，视觉 API L4 未验证（未配置 `JD_VISION_*`） | `testing/runs/latest-live-smoke.log` |

---

## 3. Phase 1 切片通过总表

| 切片 | 状态 | 备注 |
|---|---|---|
| Slice 0 · PG16/Redis/Alembic/Health | PASS | 已提交（`e340e03`） |
| Slice 1 · 账号鉴权/跳过建档/手填确认 | PASS | 已提交（`ee3fed7`） |
| Slice 2 · 两轮左聊/PDF 导入/项目卡片 | PARTIAL | 已提交（`ed3f34e`）：文字 PDF 与对话 L4 PASS，扫描 PDF L2 PASS，视觉 API L4 未验证（依据 `TEST_PLAN` 待补视觉真模型冒烟后转 PASS） |
| Slice 3 · 仓库绑定与 Python AST | PENDING | 尚未开始 |
| Slice 4 · 母版简历/锁定项/Typst PDF | PENDING | 尚未开始 |
| Slice 5 · JD 核对/定制简历与缺口 | PENDING | 尚未开始 |
| Slice 6 · 摸底面/岗位面/双角色追问 | PENDING | 尚未开始 |
| Slice 7 · 异步复盘/盲区确认/选题闭环 | PENDING | 尚未开始 |

---

## 4. 当前已知风险与待办事项

1. **视觉 OCR 实机配置提示**：扫描版 PDF（有效字符 `< 50`）的逐页 PNG 转码与多模态调用分支已在 L2 通过接口契约验证；本地 `.env` 当前仅配置了文本模型 `DEEPSEEK_API_KEY`，尚未填写 `JD_VISION_API_KEY` / `JD_VISION_MODEL`，真实上传纯图片扫描件时会按预期降级返回 `503` 提示配置视觉模型或手填。
2. **v0.1 遗留文件待独立清理**：`backend/app/` 根目录、`frontend/src/pages/` 及 `backend/tests/` 下仍存留部分 v0.1 遗留代码与旧单测（且 `backend/app/core/auth.py` 仍引用了 `backend/app/auth.py` 中的 `clean_email`）。建议单独做一个清理 commit：先把 `clean_email` 及其邮箱语法测试迁入新版 `core`，再将 v0.1 死代码与旧单测成对移除。

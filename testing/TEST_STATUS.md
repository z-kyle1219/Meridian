# Meridian 最新验收状态快照（TEST_STATUS）

> **维护规则**：本文件仅反映**最近一次**完整验收的即时快照，每次验收后**整表覆盖更新**，严禁追加历史流水账。对应的原始命令输出保存在本地 `testing/runs/` 目录。

---

## 1. 当前交付位置

| 维度 | 当前状态 |
|---|---|
| 所属阶段 | `Phase 1`（最小闭环） |
| 当前所处切片 | `Slice 6`（摸底面、岗位面、双角色追问与 ARQ/Redis/SSE） |
| 下一目标切片 | `Slice 7`（异步复盘、盲区确认与选题闭环） |
| 数据库 Alembic Head | `0008_interviews` |

---

## 2. 最近一次四层门禁执行结果

| 层级与门禁项 | 执行状态 | 结果摘要 | 原始输出文件（本地 `testing/runs/`） |
|---|---|---|---|
| **迁移校验** · Alembic 升降级 | PASS | 独立测试库含真实面试场次（`mock_sessions=6`, `interview_turns=10`）验证 `0008_interviews → 0007_jd_preview_constraints → 0008_interviews` 单 head 通过 | `testing/runs/latest-alembic.log` |
| **L1 + L2** · Pytest 全量契约集 | PASS | `29 passed, 1 skipped`（跳过项为 L4 真依赖测试），覆盖 `BASELINE_AUDIT`/`JD_TARGETED`、空考点 422、幂等键 202/409、3 次拦截切题、12 轮上限、脏模型 JSON 防护、主动结束丢弃迟到异步、真实 ARQ 入队、Redis Pub/Sub + SSE 实时流及 Redis 断连降级 | `testing/runs/latest-pytest.log` |
| **L3** · 前端类型与生产构建 | PARTIAL | `tsc --noEmit && vite build` 通过（已切换为带鉴权 `fetch` SSE 订阅 + 断线自动重连与 `GET` 兜底），待浏览器交互验收 | `testing/runs/latest-frontend-build.log` |
| **L4** · 真依赖端到端冒烟 | PARTIAL | Redis 6379 上 ARQ 入队与 Pub/Sub SSE 实时推送已实测通过；Slice 6 真模型 L4 冒烟与视觉模型待补验 | `testing/runs/latest-live-smoke.log` |

---

## 3. Phase 1 切片通过总表

| 切片 | 状态 | 备注 |
|---|---|---|
| Slice 0 · PG16/Redis/Alembic/Health | PASS | 已提交（`e340e03`） |
| Slice 1 · 账号鉴权/跳过建档/手填确认 | PASS | 已提交（`ee3fed7`） |
| Slice 2 · 两轮左聊/PDF 导入/项目卡片 | PARTIAL | 已提交（`ed3f34e`）：文字 PDF 与对话 L4 PASS，扫描 PDF L2 PASS，视觉 API L4 未验证（待配置 `JD_VISION_*` 后补验） |
| Slice 3 · 仓库绑定与 Python AST | PARTIAL | 已提交（`2a1fc5f`），浏览器验收仍待确认 |
| Slice 4 · 母版简历/锁定项/Typst PDF | PARTIAL | 已提交（`81f4780`），接口与真实渲染器验证通过，待浏览器与容器验收 |
| Slice 5 · JD 核对/定制简历与缺口 | PARTIAL | 已提交（`09107fd`），迁移、全量测试及构建通过，待浏览器及视觉模型联调 |
| Slice 6 · 摸底面/岗位面/双角色追问 | PARTIAL | `0008_interviews` 升降级、ARQ + Redis Pub/Sub + 前端 SSE、L1+L2 全量（29 passed）及 L3 前端构建通过；待真模型 L4 冒烟与浏览器交互验收 |
| Slice 7 · 异步复盘/盲区确认/选题闭环 | PENDING | 尚未开始 |

---

## 4. 当前已知风险与待办事项

1. **视觉 OCR 实机配置提示（Slice 2/5 遗留）**：本地 `.env` 尚未填写 `JD_VISION_API_KEY` / `JD_VISION_MODEL`，纯图片扫描件 PDF 与截图 JD 的真实视觉 API（L4）待配齐后补验。
2. **独立 ARQ Worker 部署开关**：本地单进程开发默认启用内置补偿器（`MERIDIAN_EMBEDDED_WORKER=1`）；独立启动 ARQ Worker（`python -m arq backend.app.workers.interview.WorkerSettings`）时可设置 `MERIDIAN_EMBEDDED_WORKER=0`。
3. **浏览器交互与真模型 L4 验收**：Slice 3–6 前端构建均已通过，待统一进行浏览器端交互、401 过期恢复与 Slice 6 真模型 L4 冒烟。

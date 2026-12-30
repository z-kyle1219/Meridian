# Meridian 最新验收状态快照（TEST_STATUS）

> **维护规则**：本文件仅反映**最近一次**完整验收的即时快照，每次验收后**整表覆盖更新**，严禁追加历史流水账。对应的原始命令输出保存在本地 `testing/runs/` 目录。

---

## 1. 当前交付位置

| 维度 | 当前状态 |
|---|---|
| 所属阶段 | `Phase 2` 长期记忆、微日记与成长画像（推进中） |
| 当前所处切片 | `Slice P2-4` 跨时区日聚合热力图、自述 vs 实测成长画像与认知演进回忆（PASS） |
| 下一目标切片 | `Slice P2-3` 盲区专项复测闭环（`POST /persona/spots/{id}/verify` → `VERIFYING` → `REGRESSION_DRILL` → `MASTERED`） |
| 数据库 Alembic Head | `0012_memory_embed_changes`（Slice P2-4 无新增迁移） |

---

## 2. 最近一次四层门禁执行结果

| 层级与门禁项 | 执行状态 | 结果摘要 | 原始输出文件（本地 `testing/runs/`） |
|---|---|---|---|
| **迁移校验** · Alembic 单 Head 校验 | PASS | 独立测试库 `meridian_test` 确认单 Head `0012_memory_embed_changes (head)`（本切片无 DDL 迁移变更；上一迁移 `0012_memory_embed_changes → 0011_prep_logs_and_memories → 0012_memory_embed_changes` 已通过） | `testing/runs/latest-alembic.log` |
| **L1 + L2** · Pytest 全量契约集 | PASS | `39 passed, 2 skipped in 35.30s`（含新增 P2-4 契约用例：跨零点时区边界分桶 `Asia/Shanghai` vs `UTC`、非法 IANA 时区与越界 `days` 的 422 拦截、零面试诚实展示「暂无实测」、记忆替代演进链与完成面试后的实测分数联动） | `testing/runs/latest-pytest.log` |
| **L3** · 前端构建、静态红线与实屏验证 | PASS | `tsc --noEmit && vite build` 退出码 `0`；静态架构红线 `0 violations`；热力图已升级为 GitHub 原生 52 周正方形日历网格（Sun–Sat 对齐、月份/周几坐标轴、5 阶绿色四分位色阶） | `testing/runs/latest-frontend-build.log` |
| **L4** · 真依赖端到端冒烟 | PASS | 真实 DeepSeek 微日记抽取、模拟面试与 JD → 中文 PDF 冒烟历史记录完整（本切片为纯确定性聚合逻辑，不引入新外部真依赖） | `testing/runs/latest-live-smoke.log` |

---

## 3. Phase 2 切片推进总表

| 切片 | 状态 | 备注 |
|---|---|---|
| Slice P2-1 · 微日记/补录日期/异步抽取/记忆确认/房间 04 | PASS | `0011_prep_logs_and_memories`、`POST/GET /persona/logs`、`GET /persona/memories`、后台抽取 Worker 与房间 04 基础流通过 |
| Slice P2-2 · 1024 维向量化/余弦检索/记忆替代与撤回 | PASS | `0012_memory_embed_changes`、`pgvector` `<=>` 余弦召回与标签降级、`POST /persona/memories/{id}/changes`（`SUPERSEDE` / `RETRACT`）与抽屉 Diff 核对通过 |
| Slice P2-4 · 跨时区日聚合热力图、成长画像与认知演进回忆 | PASS | `GET /api/v1/persona/activity`、`GET /api/v1/persona/portrait`、PostgreSQL `pg_timezone_names` + `AT TIME ZONE` 分桶、Stitch 1:1 落地的 `GrowthPortraitPanel.tsx` 通过 |
| Slice P2-3 · 盲区复测闭环（`VERIFYING` → `REGRESSION_DRILL` → `MASTERED`） | PENDING | 下一步推进盲区专项复测与掌握度闭环 |

---

## 4. 当前已知风险与待办事项

1. **视觉 OCR 实机配置提示（Phase 1 遗留）**：本地 `.env` 中 `JD_VISION_MODEL=deepseek-flash` 需确认上游支持多模态图片输入后再补验纯图片扫描件 PDF 与截图 JD 的 L4 冒烟。
2. **下一步切片**：进入 **Slice P2-3**（盲区专项复测：`POST /api/v1/persona/spots/{id}/verify` → `VERIFYING` → `REGRESSION_DRILL` 模式面试 → 通过后自动点亮 `MASTERED`）。

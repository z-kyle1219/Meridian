# Meridian 最新验收状态快照（TEST_STATUS）

> **维护规则**：本文件仅反映**最近一次**完整验收的即时快照，每次验收后**整表覆盖更新**，严禁追加历史流水账。对应的原始命令输出保存在本地 `testing/runs/` 目录。

---

## 1. 当前交付位置

| 维度 | 当前状态 |
|---|---|
| 所属阶段 | `Phase 2` 长期记忆与个人成长空间（含 `Slice P2-8` 全部通过） |
| 当前所处切片 | `Slice P2-8` 常驻伴侣「拾光」（DIY 命名、无快捷键、智能意图分流与多意图拆分、网站向导、长期记忆问答与持久化会话）（PASS） |
| 下一目标切片 | 个人空间 DIY 人生积木（新年愿景 / MBTI / 兴趣爱好 / 氛围换肤），或开启 `Phase 3` 多语言扫描与一页排版（待定） |
| 数据库 Alembic Head | `0016_companion_chat`（带数据回退 `0016_companion_chat → 0015_media_and_images → 0016_companion_chat` 已通过） |

---

## 2. 最近一次四层门禁执行结果

| 层级与门禁项 | 执行状态 | 结果摘要 | 原始输出文件（本地 `testing/runs/`） |
|---|---|---|---|
| **迁移校验** · Alembic 单 Head 与带数据回退 | PASS | 独立测试库 `meridian_test` 写入本切片数据后完成 `0016_companion_chat → 0015_media_and_images → 0016_companion_chat` 无损升降级，确认单 Head `0016_companion_chat (head)` | `testing/runs/latest-alembic.log` |
| **L1 + L2** · Pytest 全量契约集 | PASS | `51 passed, 2 skipped`（新增 `test_companion.py` 3 条全链路契约用例，覆盖单句多意图拆分与 `APPLY/DISMISS` 幂等防重 `409`、编辑载荷确认、网站向导/长期记忆问答、畸形模型输出降级不抛 `500`、模型不可达 `503` 回滚、DIY 改名、跨租户 `404` 及清空对话孤立图回收与资产保护） | `testing/runs/latest-pytest.log` |
| **L3** · 前端构建、静态红线与双视口实屏验证 | PASS | `tsc --noEmit && vite build` 退出码 `0`；静态架构红线 `0 violations`；真实浏览器 `1440×900` 与 `768×806` 双视口实屏巡检通过（验证「拾光」侧栏、DIY 改名「星标」持久化、真实模型回复、旧两轮抽屉已彻底移除、零控制台报错、零 4xx/5xx，并修复刷新消息排序、伴侣称呼提示词与空态残留文案） | `testing/runs/latest-frontend-build.log` |
| **L4** · 真依赖端到端冒烟 | PASS | 实屏巡检已验证真实 DeepSeek 伴侣对话返回 `201 Created` 并完整输出 4 个空间介绍；其余沿用既有真实抽取、模拟面试与中文 PDF 冒烟记录 | `testing/runs/latest-live-smoke.log` |

---

## 3. Phase 2 切片推进总表

| 切片 | 状态 | 备注 |
|---|---|---|
| Slice P2-1 · 微日记/补录日期/异步抽取/记忆确认/房间 04 | PASS | `0011_prep_logs_and_memories`、`POST/GET /persona/logs`、`GET /persona/memories` 与后台抽取 Worker 通过 |
| Slice P2-2 · 1024 维向量化/余弦检索/记忆替代与撤回 | PASS | `0012_memory_embed_changes`、`pgvector` `<=>` 余弦召回与标签降级、`POST /persona/memories/{id}/changes` 通过 |
| Slice P2-4 · 跨时区日聚合热力图、成长画像与认知演进回忆 | PASS | `GET /api/v1/persona/activity`、`GET /api/v1/persona/portrait` 与 `GrowthPortraitPanel.tsx` 通过 |
| Slice P2-3 · 盲区复测闭环（`VERIFYING` → `REGRESSION_DRILL` → `MASTERED`） | PASS | `0013_regression_drill`、`POST /persona/spots/{id}/verify` 与复测通过/失败契约用例通过 |
| Slice P2-5 · 个人空间骨架、冷启动引导、去任务化与成长记录编辑/删除 | PASS | `0014_personal_space`、`PATCH/DELETE /persona/logs/{id}`、`GET /interviews`、`auto_confirm=true`、「我的空间」双 Tab、时间胶囊/心情写作框、AI 就地轻确认与全局「+ 记一笔 / AI 整理箱」通过 |
| Slice P2-6 · 全足迹聚合成长时间轴与名片作品集卡片墙 | PASS | `GrowthTimeline.tsx` 五源足迹聚合与多维筛选、`ProfileProjectsPage.tsx` 名片+技能云+作品集卡片墙、`IntakeAssistantDrawer.tsx` 按需唤起抽屉与面试历史回看通过 |
| Slice P2-7 · 统一受控图片资产、成长记录 9 图与名片/作品集视觉化 | PASS | `0015_media_and_images`、`core/storage.py`、`POST/GET/DELETE /media/images`、`PATCH /persona/projects/{id}`、`AuthImage`、`ImageLightbox`、成长记录最多 9 图（点击/拖拽/粘贴）与名片头像/封面、作品集封面图全部通过 |
| Slice P2-8 · 常驻伴侣「拾光」与智能意图分流 | PASS | `0016_companion_chat`、`companion_messages`、`companion_name` DIY 命名、`GET/POST/DELETE /persona/companion/messages`、动作卡 `APPLY/DISMISS`、`CompanionDrawer.tsx`、`ActionCardList.tsx`、移除旧版 `IntakeAssistantDrawer.tsx` 全部通过 |

---

## 4. 当前已知风险与待办事项

1. **视觉 OCR 实机配置提示（Phase 1 遗留）**：本地 `.env` 中 `JD_VISION_MODEL=deepseek-flash` 需确认上游支持多模态图片输入后再补验纯图片扫描件 PDF 与截图 JD 的 L4 冒烟。
2. **下一阶段**：`Slice P2-8` 已完成验收，随时可准备独立 Git 提交，或继续推进个人空间 DIY（新年愿景 / MBTI / 兴趣爱好 / 氛围换肤）。

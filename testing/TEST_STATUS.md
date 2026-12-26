# Meridian 最新验收状态快照（TEST_STATUS）

> **维护规则**：本文件仅反映**最近一次**完整验收的即时快照，每次验收后**整表覆盖更新**，严禁追加历史流水账。对应的原始命令输出保存在本地 `testing/runs/` 目录。

---

## 1. 当前交付位置

| 维度 | 当前状态 |
|---|---|
| 所属阶段 | `Phase 1`（最小闭环） |
| 当前所处切片 | `Slice 5`（JD 核对与定制简历） |
| 下一目标切片 | `Slice 6`（模拟面试） |
| 数据库 Alembic Head | `0007_jd_preview_constraints` |

---

## 2. 最近一次四层门禁执行结果

| 层级与门禁项 | 执行状态 | 结果摘要 | 原始输出文件（本地 `testing/runs/`） |
|---|---|---|---|
| **迁移校验** · Alembic 升降级 | PASS | 独立测试库含 15 条 `TAILORED`（含 2 条手改子版本）验证 `0007 → 0005 → 0007` 单 head 通过 | `testing/runs/latest-alembic.log` |
| **L1 + L2** · Pytest 全量契约集 | PASS | `24 passed, 1 skipped`（跳过项为 L4 真依赖测试），覆盖 JD 核对、透明 PNG 铺白底、JD 422 文案、手改定制简历重算分及租户隔离 | `testing/runs/latest-pytest.log` |
| **L3** · 前端类型与生产构建 | PARTIAL | `tsc --noEmit && vite build` 通过（含 401 自动登出与显式 JD 载荷），待浏览器交互验收 | `testing/runs/latest-frontend-build.log` |
| **L4** · 真依赖端到端冒烟 | PARTIAL | 含真实 DeepSeek 文本 JD 与 Typst 中文定制 PDF 的全量运行 24 项通过，截图视觉模型待验证 | `testing/runs/latest-live-smoke.log` |

---

## 3. Phase 1 切片通过总表

| 切片 | 状态 | 备注 |
|---|---|---|
| Slice 0 · PG16/Redis/Alembic/Health | PASS | 已提交（`e340e03`） |
| Slice 1 · 账号鉴权/跳过建档/手填确认 | PASS | 已提交（`ee3fed7`） |
| Slice 2 · 两轮左聊/PDF 导入/项目卡片 | PARTIAL | 已提交（`ed3f34e`）：文字 PDF 与对话 L4 PASS，扫描 PDF L2 PASS，视觉 API L4 未验证（待配置 `JD_VISION_*` 后补验） |
| Slice 3 · 仓库绑定与 Python AST | PARTIAL | 已提交（`2a1fc5f`），浏览器验收仍待确认 |
| Slice 4 · 母版简历/锁定项/Typst PDF | PARTIAL | 接口与真实渲染器验证通过，待浏览器与容器验收 |
| Slice 5 · JD 核对/定制简历与缺口 | PARTIAL | 迁移、全量测试及构建通过，待浏览器及真实依赖联调 |
| Slice 6 · 摸底面/岗位面/双角色追问 | PENDING | 尚未开始 |
| Slice 7 · 异步复盘/盲区确认/选题闭环 | PENDING | 尚未开始 |

---

## 4. 当前已知风险与待办事项

1. **视觉 OCR 实机配置提示（Slice 2 遗留）**：本地 `.env` 尚未填写 `JD_VISION_API_KEY` / `JD_VISION_MODEL`，纯图片扫描件 PDF 的真实视觉 API（L4）待后续与 Slice 5 截图识别一并配齐补验。
2. **老扫描记录提示**：开发库 `meridian` 中此前已跑完的旧扫描记录也会通过兼容清洗自动去掉 `_` 私有函数与 `scripts/` 杂项；若希望获得完整的 `import` 技术栈标签（如 `FastAPI / SQLite / OpenAI SDK`），在页面上对该项目重新点一次「开始静态扫描」即可。

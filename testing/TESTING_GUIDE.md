# Meridian 测试实施规范（TESTING_GUIDE）

本规范约束测试代码组织、防作弊硬门禁、测试数据库操作与结果落盘方式。设计目标与阶段判据见 [TEST_PLAN.md](TEST_PLAN.md)，最新验收状态见 [TEST_STATUS.md](TEST_STATUS.md)。

---

## 1. 四条防失真硬红线（验收必查）

1. **禁止绕过 HTTP 路由交差**：切片级契约测试（L2）必须通过 FastAPI `TestClient`（或异步 `httpx.AsyncClient`）走完整鉴权、路由校验、Service、Repository 到 `meridian_test` 数据库，严禁仅直接调用 Python `service.*` 函数代替接口测试。
2. **外部模型与解析器必测脏输入**：凡调用 `llm_gateway`、文件解析或外部 CLI 的能力，除正常固定响应外，必须包含至少 1 条畸形输入测试（如无 `https://` 链接、`"无"/"暂无"/"null"` 占位词、字符串与数组混返、全空提取 `{}`、超限文件），断言返回预期状态码或清洗结果，绝不出现未捕获的 `500`。
3. **前端联合类型穷举、静态红线与真数据实屏自检门禁**：凡新增或修改 DTO 字段、多态类型（如 `Candidate.kind`），前端 TypeScript 必须定义对应的可辨识联合类型并按 `kind` 分支处理渲染、编辑与提交，严禁把 `kind` 硬编码为单一字面量；每次前端改动必须通过 `npm run build`（`tsc --noEmit && vite build`）及 `verify_gate.ps1` 静态架构扫描（禁裸 `fetch`、禁硬编码色值、禁 emoji 图标）；凡涉及页面布局或样式改动，交付前必须经内置浏览器**灌入真实长中文数据（非空页面）**实屏巡检截屏自查，核对防土味铁律（短词标签/长句列表、亮色 ≤5%、嵌套 ≤2 层、零控制台报错）。
4. **先落盘真实运行证据，再更新状态快照**：任何测试未在本地生成对应的 `testing/runs/latest-*.log` 原始输出前，禁止在 [TEST_STATUS.md](TEST_STATUS.md) 中标记为通过；涉及外部依赖（真实 `.env` 模型、Git、Typst、Redis/SSE）的切片在提交前必须至少跑通 1 次 L4 真依赖冒烟。

---

## 2. 测试数据库与迁移规范

- **强制测试库隔离**：L2/L4 测试只能连接独立数据库 `meridian_test`。所有涉及数据库的 fixture 必须校验 `database_url().database == "meridian_test"`，不满足时拒绝执行，严禁指向开发库 `meridian` 跑自动化测试。
- **数据隔离方式**：每个测试用例使用随机生成的独立账号（如 `f"{uuid4()}@example.org"`）校验多租户边界，不依赖全局预置种子用户，不在测试中调用 `Base.metadata.create_all`。
- **Alembic 回退验证**：每次新增或修改 `backend/alembic/versions/` 下的迁移脚本，必须在 `meridian_test` 上带数据完整执行：
  1. `alembic upgrade head`，并运行本切片测试写入新增表/新增枚举类型的数据（含父子引用等关联记录）
  2. `alembic downgrade <上一切片末尾 revision>`（覆盖本切片全部新增迁移，而非仅相邻单个文件）
  3. `alembic upgrade head`，并重新运行测试确认恢复正常
  确认单 head、外键约束生效且 `downgrade` 不级联删除 `vector` 等共享扩展。

---

## 3. 测试文件布局、命名与 Mock 规范

### 3.1 目录与文件范围
Meridian 新架构测试统一位于 `backend/tests/`，按核心层与业务模块划分：

| 文件名 | 覆盖范围 |
|---|---|
| `backend/tests/test_skeleton.py` | 数据库连通性、`pgvector` 扩展、`/health` 正常与断库 `503` |
| `backend/tests/test_cors.py` | 本地前端源白名单与预检请求头（`Authorization`、`Idempotency-Key`） |
| `backend/tests/test_persona.py` | 账号鉴权、档案/项目/仓库/盲区/记忆候选流、并发锁与快照一致性 |
| `backend/tests/test_media.py` | *（随 Slice P2-7 引入）* 受控图片上传、魔数/体积校验、跨租户隔离、成长记录 9 图上限、名片/项目封面联动与孤立文件清理 |
| `backend/tests/test_companion.py` | *（随 Slice P2-8 引入）* 常驻伴侣「拾光」持久化对话、多意图分流与动作卡幂等确认、DIY 命名、清空对话孤立图回收及脏输出降级 |
| `backend/tests/test_resume.py` | *（随 Slice 4 引入）* JD 预览核对、母版/定制版不可变历史、锁定项与 Typst PDF |
| `backend/tests/test_interview.py` | *（随 Slice 6 引入）* 开场选题、双角色路由、幂等提交键、SSE 与异步复盘 |

### 3.2 用例命名与依赖注入模式
- **用例函数命名**：`test_<业务动作或场景>_<预期结果或防护约束>`（例如 `test_dirty_llm_output_sanitization_never_500s`、`test_race_and_rollback`）。
- **禁止默认参数早绑定陷阱**：Service 层接收可替换模型/外部提取器时，默认参数必须写为 `extractor=None`，在函数体内执行 `active = extractor or default_extractor`，确保测试通过 `monkeypatch.setattr(module, "default_extractor", fake_fn)` 在完整 HTTP 调用链上生效。

---

## 4. 标准执行与 `testing/runs/` 落盘约定

`testing/runs/` 存放最新一次真实命令输出（已被 `.gitignore` 忽略具体日志，仅保留 `.gitkeep`），统一使用固定覆盖文件名避免磁盘堆积：

| 门禁项 | 标准落盘文件 | 通过标准 |
|---|---|---|
| Alembic 升降级校验 | `testing/runs/latest-alembic.log` | `downgrade` → `upgrade head` 退出码为 `0`，单 head |
| 后端契约与单元测试（L1 + L2） | `testing/runs/latest-pytest.log` | `pytest` 全量执行全部 `PASSED`，`0 skipped`，退出码 `0` |
| 前端类型与生产构建（L3） | `testing/runs/latest-frontend-build.log` | `npm run build`（含 `tsc --noEmit`）退出码 `0` |
| 真依赖端到端冒烟（L4） | `testing/runs/latest-live-smoke.log` | 连接真实 `.env` 依赖与 `meridian_test` 跑通本切片核心闭环，退出码 `0` |

Windows PowerShell 下统一通过一键门禁脚本执行并自动落盘（脚本自动加载 `.env.meridian.local`、校验 `meridian_test` 隔离并隐藏敏感信息）：

```powershell
# 常规交付（含迁移脚本变更时必传 -DowngradeTo <上一切片末尾 revision>）
.\scripts\verify_gate.ps1 -DowngradeTo 0007_jd_preview_constraints

# 提交前追加 L4 真依赖端到端冒烟
.\scripts\verify_gate.ps1 -DowngradeTo 0007_jd_preview_constraints -WithLiveSmoke
```

---

## 5. 切片交付前 5 项防复发自检清单（逐条附证据）

每次切片开发完成、准备向用户汇报“已完成/可提交”前，**必须在最终回复中逐条列出以下 5 项的核对结果与真实证据**（若某项对本切片确实不适用，须写明不适用原因）。严禁只写一句“已全部自检通过”一笔带过：

| # | 自检项 | 汇报时必须附上的真实证据 |
|---|---|---|
| 1 | **带数据回退** | 写明回退前 `meridian_test` 已写入本切片新数据（含关联子记录）的数量、执行回退的起止版本（`head → 上一切片起点 → head`）及退出码 |
| 2 | **新路由与前端载荷** | 写明本切片新增路由挂载了哪个专属 422 `APIRoute`（未掉入全局默认报错文案），以及前端提交表单是否全部使用显式字段白名单（未用 `{ ...obj }` 整包透传给 `extra="forbid"` 接口） |
| 3 | **派生值联动** | 写明主数据编辑、删除或状态流转后，哪些派生字段（分数、缺口、计数、状态徽章、摘要等）已同步重算或明确标注为静态快照 |
| 4 | **恶意/边界输入用例** | 点名至少 1 个本切片新增的脏数据或边界测试用例函数名（如纯空格、坏格式/透明图、畸形模型 JSON、跨账号 UUID、非法状态跳转） |
| 5 | **小白视角核对** | 写明已核对的页面交互细节：报错提示是否明确可操作、401 登录过期或接口失败时页面是否会卡死、展示给用户核对的信息是否精简可读 |

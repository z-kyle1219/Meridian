# AGENTS.md · Meridian 协作与验收总入口

本文件是 AI Agent 进入仓库的唯一导航入口。所有规范采用**单向引用**，严禁在多份文档间复制表结构、接口字段或历史流水账。

## 1. 唯一事实源导航（必读指针）

| 领域 | 唯一事实源文档 | 何时必须读取 |
|---|---|---|
| 模块边界、交付切片与资源红线 | [docs/01_architecture_and_phases.md](docs/01_architecture_and_phases.md) | 规划任务、新增模块/依赖、跨模块调用前 |
| PostgreSQL 表结构、锁顺序与迁移规则 | [docs/02_database_schema.md](docs/02_database_schema.md) | 编写 SQL、Repository、确认事务或 Alembic 迁移前 |
| DTO 签名、HTTP 路由与面试状态机契约 | [docs/03_api_and_dto_contracts.md](docs/03_api_and_dto_contracts.md) | 定义 Pydantic Schema、路由、前端 TS 类型或异步任务前 |
| 前端五层架构、视觉系统与交互流规范 | [docs/04_frontend_architecture_and_design.md](docs/04_frontend_architecture_and_design.md) | 调整页面布局、样式变量、新增前端组件/Hook/API 客户端前 |
| 测试分层设计与各阶段闭环验收判据 | [testing/TEST_PLAN.md](testing/TEST_PLAN.md) | 开始任一切片开发前（确认预期闭环行为） |
| 测试编写红线、命令模板与落盘规范 | [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) | 编写或运行测试、执行真依赖冒烟前 |
| 当前所处切片与最近一次验收快照 | [testing/TEST_STATUS.md](testing/TEST_STATUS.md) | 每次会话开始时读取；每次验收完成后**整表覆盖更新** |

> **架构目录边界**：旧版 v0.1 已归档于 Git 标签 `v0.1-hackathon` 与分支 `legacy/main-v0.1`，主分支已清理旧版同步/SQLite 代码与旧单测。现役与新增代码仅允许进入 `backend/app/main.py`、`backend/app/routes.py`、`backend/app/core/`、`backend/app/modules/`、`backend/app/workers/`、`backend/alembic/`、`backend/tests/` 以及 `frontend/src/main.tsx`、`frontend/src/meridian.*`（及其后续拆分模块），严禁从旧分支原样拷回同步阻塞或 SQLite 代码。

## 2. 切片推进强制工作流

1. **开工前对齐**：读取 [testing/TEST_STATUS.md](testing/TEST_STATUS.md) 确认当前切片进度，对照 [docs/01_architecture_and_phases.md](docs/01_architecture_and_phases.md) 与 [testing/TEST_PLAN.md](testing/TEST_PLAN.md) 列出本切片涉及的迁移、接口、前端状态分支与验收闭环。禁止提前创建后续切片的表、路由、DTO 或占位任务。
2. **实现与自检**：严格遵循 [docs/01_architecture_and_phases.md](docs/01_architecture_and_phases.md) 的模块调用边界、[docs/02_database_schema.md](docs/02_database_schema.md) 的确认事务与锁顺序、[docs/03_api_and_dto_contracts.md](docs/03_api_and_dto_contracts.md) 的 DTO 契约，以及 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) §1 的防失真红线。
3. **分层门禁验收**：按 [testing/TEST_PLAN.md](testing/TEST_PLAN.md) 确定本次变更适用的测试层级，再按 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) 执行对应门禁并在 `testing/runs/` 留证（仅文档变更免跑测试门禁；涉及迁移脚本变更时必跑回退校验）。
4. **快照更新与交付**：凭 `testing/runs/` 中的真实结果**覆盖更新** [testing/TEST_STATUS.md](testing/TEST_STATUS.md)，检查 `git diff`，按 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) §5 逐条附上交付自检证据，并向用户汇报执行命令、验证结果、剩余风险与拟提交范围。

## 3. 文档维护铁律

- **静动分离**：[testing/TEST_PLAN.md](testing/TEST_PLAN.md) 与 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) 为长期静态规范，只在架构或测试制度变更时修订，**严禁写入任何日期、进度、修复日记或运行结果**。
- **只覆盖不追加**：[testing/TEST_STATUS.md](testing/TEST_STATUS.md) 只反映当前时刻的最新一次验收状态，每次更新直接替换对应区块，**严禁追加历史记录**；真实运行日志统一存放在本地 `testing/runs/` 目录。

## 4. 交付硬阻断（未满足严禁汇报完成）

1. **一键门禁必跑**：非纯文档变更交付前，必须执行 `.\scripts\verify_gate.ps1`（涉及迁移脚本必传 `-DowngradeTo <上一切片末尾 revision>`；涉及外部真依赖提交前加 `-WithLiveSmoke`）且退出码为 `0`，确保 `testing/runs/latest-*.log` 为本次新落盘结果，并覆盖更新 [testing/TEST_STATUS.md](testing/TEST_STATUS.md)。涉及前端 UI/布局变更时，交付前须额外完成真实浏览器逐屏截屏自查。
2. **严禁假测试凑数**：切片交付必须包含经 FastAPI HTTP 路由落库 `meridian_test` 的 L2 契约用例及至少 1 条脏输入/边界用例，严禁仅以纯函数或 Schema 单测交差。
3. **受阻即停**：若因数据库、`.env`、网络或沙盒限制无法跑通 L2/L4，必须立即停止并报告阻塞原因，严禁降级为 mock 或纯单测后宣布完成。
4. **5 项交卷格式（缺项视为未完成）**：非纯文档变更的最终回复必须逐条附真实证据（细则见 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) §5）：① 带数据回退 ② 新路由与前端载荷 ③ 派生值联动 ④ 恶意/边界输入用例函数名 ⑤ 小白视角核对。
5. **文档变更强制二次自检（缺项视为未完成）**：凡修改 `docs/`、`testing/` 或 `AGENTS.md`，汇报完成前必须通读 `git diff` 并逐条核对以下 3 项（在回复中明示核对结论，发现问题当场修完再交卷）：
   - **单向引用去重**：资源上限只归 `01`、表结构与外键约束只归 `02`、DTO/路由/状态码只归 `03`、前端交互与目录只归 `04`、验收断言只归 `TEST_PLAN`，严禁跨文档复制同一套规格。
   - **契约与边界无歧义**：每个新增或修改的接口/字段必须写明正常态、跨租户/不存在（`404`）、冲突/被引用（`409`）、非法/损坏/超限输入（`413/415/422`）及删除/清空后的联动清理规则，禁止出现“返回 A 或 B”“酌情处理”等模糊表述。
   - **静动分离合规**：`TEST_PLAN.md` 与 `TESTING_GUIDE.md` 不含日期、进度或运行结果；`TEST_STATUS.md` 只覆盖不追加，且未跑门禁绝不标记为 `PASS`。

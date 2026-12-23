# AGENTS.md · Meridian 协作与验收总入口

本文件是 AI Agent 进入仓库的唯一导航入口。所有规范采用**单向引用**，严禁在多份文档间复制表结构、接口字段或历史流水账。

## 1. 唯一事实源导航（必读指针）

| 领域 | 唯一事实源文档 | 何时必须读取 |
|---|---|---|
| 模块边界、交付切片与资源红线 | [docs/01_architecture_and_phases.md](docs/01_architecture_and_phases.md) | 规划任务、新增模块/依赖、跨模块调用前 |
| PostgreSQL 表结构、锁顺序与迁移规则 | [docs/02_database_schema.md](docs/02_database_schema.md) | 编写 SQL、Repository、确认事务或 Alembic 迁移前 |
| DTO 签名、HTTP 路由与面试状态机契约 | [docs/03_api_and_dto_contracts.md](docs/03_api_and_dto_contracts.md) | 定义 Pydantic Schema、路由、前端 TS 类型或异步任务前 |
| 测试分层设计与各阶段闭环验收判据 | [testing/TEST_PLAN.md](testing/TEST_PLAN.md) | 开始任一切片开发前（确认预期闭环行为） |
| 测试编写红线、命令模板与落盘规范 | [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) | 编写或运行测试、执行真依赖冒烟前 |
| 当前所处切片与最近一次验收快照 | [testing/TEST_STATUS.md](testing/TEST_STATUS.md) | 每次会话开始时读取；每次验收完成后**整表覆盖更新** |

> **历史代码边界提示**：仓库当前处于 Meridian（PostgreSQL 16 + 模块化单体）重建期，旧版 v0.1 已归档于 Git 标签 `v0.1-hackathon` 与分支 `legacy/main-v0.1`。严禁模仿或引用 `backend/app/` 根目录及 `frontend/src/pages/`、`frontend/src/components/` 下尚未清理的 v0.1 同步/SQLite 遗留文件；现役与新增代码仅允许进入 `backend/app/main.py`、`backend/app/routes.py`、`backend/app/core/`、`backend/app/modules/`、`backend/app/workers/`、`backend/alembic/`、`backend/tests/` 以及 `frontend/src/main.tsx`、`frontend/src/meridian.*`（及其后续拆分模块）。

## 2. 切片推进强制工作流

1. **开工前对齐**：读取 [testing/TEST_STATUS.md](testing/TEST_STATUS.md) 确认当前切片进度，对照 [docs/01_architecture_and_phases.md](docs/01_architecture_and_phases.md) 与 [testing/TEST_PLAN.md](testing/TEST_PLAN.md) 列出本切片涉及的迁移、接口、前端状态分支与验收闭环。禁止提前创建后续切片的表、路由、DTO 或占位任务。
2. **实现与自检**：严格遵循 [docs/01_architecture_and_phases.md](docs/01_architecture_and_phases.md) 的模块调用边界、[docs/02_database_schema.md](docs/02_database_schema.md) 的确认事务与锁顺序、[docs/03_api_and_dto_contracts.md](docs/03_api_and_dto_contracts.md) 的 DTO 契约，以及 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) §1 的防失真红线。
3. **分层门禁验收**：按 [testing/TEST_PLAN.md](testing/TEST_PLAN.md) 确定本次变更适用的测试层级，再按 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) 执行对应门禁并在 `testing/runs/` 留证（仅文档变更免跑测试门禁；涉及迁移脚本变更时必跑回退校验）。
4. **快照更新与交付**：凭 `testing/runs/` 中的真实结果**覆盖更新** [testing/TEST_STATUS.md](testing/TEST_STATUS.md)，检查 `git diff`，向用户汇报执行命令、验证结果、剩余风险与拟提交范围。

## 3. 文档维护铁律

- **静动分离**：[testing/TEST_PLAN.md](testing/TEST_PLAN.md) 与 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) 为长期静态规范，只在架构或测试制度变更时修订，**严禁写入任何日期、进度、修复日记或运行结果**。
- **只覆盖不追加**：[testing/TEST_STATUS.md](testing/TEST_STATUS.md) 只反映当前时刻的最新一次验收状态，每次更新直接替换对应区块，**严禁追加历史记录**；真实运行日志统一存放在本地 `testing/runs/` 目录。

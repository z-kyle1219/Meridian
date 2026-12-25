# Meridian

面向技术类求职者的实证型求职工作台：**建档与项目核对 → 母版与岗位定制简历 → 项目实证模拟面试 → 复盘盲区与长期记忆闭环**。

所有进入正式画像、简历与面试选题的资产均须经用户显式核对确认（`PENDING_USER -> CONFIRMED`），严禁模型推断或编造未验证的事实与数字。

---

## 文档导航（单一事实源）

| 主题 | 文档 |
|---|---|
| 协作入口与切片推进流程 | [AGENTS.md](AGENTS.md) |
| 模块化单体边界、交付切片与资源约束 | [docs/01_architecture_and_phases.md](docs/01_architecture_and_phases.md) |
| PostgreSQL 16 + pgvector 表结构与确认事务 | [docs/02_database_schema.md](docs/02_database_schema.md) |
| DTO 边界、HTTP 接口清单与面试状态机协议 | [docs/03_api_and_dto_contracts.md](docs/03_api_and_dto_contracts.md) |
| 测试总计划、实施规范与最新验收快照 | [testing/TEST_PLAN.md](testing/TEST_PLAN.md) · [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md) · [testing/TEST_STATUS.md](testing/TEST_STATUS.md) |

> 历史版本归档：黑客松原型（v0.1 SQLite 版）已归档于 Git 标签 `v0.1-hackathon` 与分支 `legacy/main-v0.1`。

---

## 本地开发启动

### 1. 环境变量配置

在仓库根目录准备两份本地配置文件（均已被 `.gitignore` 忽略）：

- `.env.meridian.local`（数据库与鉴权密钥）：
  ```ini
  POSTGRES_PASSWORD=<至少16位强密码>
  MERIDIAN_PG_PORT=15432
  MERIDIAN_AUTH_SECRET=<至少32字符随机密钥>
  ```
- `.env`（可从 [.env.example](.env.example) 复制，配置模型密钥）：
  ```ini
  DEEPSEEK_API_KEY=<你的 DeepSeek API Key>
  DEEPSEEK_MODEL=deepseek-chat
  DEEPSEEK_BASE_URL=https://api.deepseek.com

  # 可选：扫描版 PDF 简历逐页 OCR 与后续 JD 截图识别
  JD_VISION_API_KEY=
  JD_VISION_MODEL=
  JD_VISION_BASE_URL=
  ```

### 2. 启动基础设施与数据库迁移

```powershell
# 启动 PostgreSQL 16 (pgvector) 与 Redis
docker compose --env-file .env.meridian.local up -d

# 安装 Python 依赖并升级开发库表结构
uv sync
.\.venv\Scripts\python.exe -m alembic upgrade head
```

### 3. 启动后端与前端（端口已统一对齐）

- **后端 API**（默认监听 `http://127.0.0.1:18140`，自动加载 `.env` 与 `.env.meridian.local`）：
  ```powershell
  .\scripts\run_dev.ps1
  ```
  健康检查：`http://127.0.0.1:18140/health` · OpenAPI 文档：`http://127.0.0.1:18140/docs`

- **前端工作台**（默认监听 `http://127.0.0.1:18141`，自动将 `/api` 与 `/health` 代理至 `127.0.0.1:18140`）：
  ```powershell
  cd frontend
  npm install
  npm run dev
  ```
  浏览器打开 `http://127.0.0.1:18141` 即可注册、登录并使用左聊右表建档与 PDF 导入。

---

## 测试与门禁验证

详细红线与落盘规则见 [testing/TESTING_GUIDE.md](testing/TESTING_GUIDE.md)：

```powershell
# 后端契约与单元测试（需将 MERIDIAN_DATABASE_URL 指向独立的 meridian_test 测试库）
.\.venv\Scripts\python.exe -m pytest -v

# 前端 TypeScript 类型检查与生产构建
cd frontend
npm run build
```
  母版简历导出需要 Typst CLI 和中文字体。将 Typst 加入 PATH，或在启动前设置 `MERIDIAN_TYPST_BIN` 为可执行文件绝对路径、`MERIDIAN_TYPST_FONT_DIR` 为 Noto CJK 字体目录。`run_dev.ps1` 也会自动发现项目 `.tmp/typst-0.13.1/` 下的 Windows CLI 和字体。升级数据库后请保留私有 PDF 目录 `.tmp/meridian-resumes/`，可通过 `MERIDIAN_RESUME_DIR` 指定持久化目录。

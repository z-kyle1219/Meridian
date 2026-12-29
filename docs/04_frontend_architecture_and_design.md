# Meridian 前端架构与视觉设计规范

本规范是 Meridian 前端工程与视觉系统的唯一事实源。后端 DTO 字段与路由契约见 [接口契约](03_api_and_dto_contracts.md)，此处不重复抄录字段定义；交付阶段边界见 [架构与交付阶段](01_architecture_and_phases.md)。

> **视觉设计源**：基于 Stitch Design 项目 [Meridian AI Career Workspace](https://stitch.google.com/projects/3058362392434840138) 定稿（官方主题：**墨森实验室 · Forest Ink & Kinetic Mint**）。

---

## 1. 视觉与设计系统（Design Tokens）

全局样式变量统一沉淀在 `frontend/src/styles/tokens.css`，业务组件**严禁硬编码十六进制色值、字号或阴影**；换肤或切换深色模式只改 Token 变量。

### 1.1 配色语义（Forest Ink & Kinetic Mint，预留 Dark 变量）

| 语义角色 | CSS 变量 | 基准值 | 使用边界 |
|---|---|---|---|
| 深森主色 / 侧栏与锚点 | `--color-forest` / `--color-forest-hover` | `#0B2820` / `#133C30` | 左侧导航栏底色、主按钮、考官裁决深色卡片、激活态胶囊 |
| 荧光薄荷 / AI 信号 | `--color-mint` / `--color-mint-soft` / `--color-mint-ink` | `#10E88A` / `#DDFCEE` / `#065F3E` | AI 实时追问高亮、仓库扫描已确认、面试 `PASS` 反馈、匹配分高亮 |
| 动能酸橙 / 徽章计数 | `--color-lime` | `#C5FF55` | 右上角「待核对」数字计数器、关键高亮徽标 |
| 警示 / 待核对与盲区 | `--color-amber` / `--color-amber-soft` | `#92400E` / `#FEF3C7` | 待核对提示、知识盲区严重度标签、草稿提醒 |
| 错误 / 危险操作 | `--color-rose` / `--color-rose-soft` | `#B91C1C` / `#FEE2E2` | 接口报错、评估失败重试框、结束面试/删除警告 |
| 雾白画布与次级内凹 | `--surface-mist` / `--surface-sage` | `#F4F8F6` / `#E9F2ED` | 主工作区通透底色、输入框/次级胶囊背景 |
| 雕塑感 Bento 卡片 | `--surface-card` | `#FFFFFF` | 主内容卡片与滑出抽屉，配 `1px solid #D6E4DD` 细描边 |
| 墨色正文与辅助文字 | `--text-ink` / `--text-subink` | `#0F241E` / `#4D665E` | 高对比正文与次级说明 |
| 细描边与遮罩 | `--border-hairline` / `--border-rail` / `--scrim` | `#D6E4DD` / `#1D5242` / `rgba(11,40,32,0.40)` | 卡片细线、深森侧栏分割线、抽屉毛玻璃遮罩 |

### 1.2 字体、圆角、层次与动效

- **字体栈**：标题用 `Outfit`，中文与正文用 `Plus Jakarta Sans` + `Noto Sans SC` / `"Microsoft YaHei"`，技术栈标签、分数、深度（`深度 2/3`）与指标统一用 `JetBrains Mono` + `font-variant-numeric: tabular-nums`。
- **圆角阶梯（Sculpted Bento & Floating Pill）**：代码标签 `6px–8px`、侧栏导航/输入框/紧凑条目行 `12px`、Bento 主卡片 `16px`、按钮/模式切换/状态胶囊与「待核对」按钮 `9999px`。
- **层次原则**：浅雾画布上的 Bento 卡片使用 `1px` 细描边 + 轻墨绿投影 `0 4px 20px rgba(11, 40, 32, 0.04)`；滑出抽屉配 `backdrop-filter: blur(2px)` 遮罩与 `-16px 0 40px rgba(11, 40, 32, 0.16)`。
- **动效节奏**：控件状态切换 `140ms ease-out`，抽屉滑入 `240ms cubic-bezier(0.2, 0, 0, 1)`，收起 `160ms`。

---

## 2. 信息架构与交互流

彻底废除单页纵向堆叠，采用 **固定壳层（AppShell）+ 独立工作房间 + 全局待核对抽屉**：

### 2.1 左侧深森导航栏（固定宽度 `256px`）

| 导航房间 | 归属阶段 | 核心职责与主视图构成 |
|---|---|---|
| **① 档案与项目** | Phase 1 | 左：两轮 AI 建档对话 + 紧凑简历 PDF 导入卡片（含 OCR 原文纠错）；右：已确认求职档案摘要 + 项目经历卡片（含 GitHub/ZIP 静态扫描绑定与状态） |
| **② 简历与岗位** | Phase 1 | 左：母版/定制版本切换、PDF 页数提示与下载、**按分组折叠/紧凑展示的简历条目列表**（行内提供锁/编辑/删除小图标，点编辑才展开输入框，禁止满屏摊开大文本框）；右：目标岗位 JD 卡片、投递状态、匹配分与一键生成定制简历 |
| **③ 模拟面试** | Phase 1 | 主区：摸底面/岗位面开场、当前考点与深度指示（如 `深度 2/3`）、对话式问答流、深森底色行内考官裁决与得分卡片、评估失败可重试提示与作答框；侧栏：已确认知识盲区列表 |
| **④ 成长画像与记忆** | Phase 2 预留 | 底部置灰/锁定占位项（标注 Phase 2），待 Phase 2 开发时直接挂入微日记、时间线、复测与成长画像页面，不改动 Phase 1 房间结构 |

### 2.2 顶部栏（固定高度 `64px`）与全局「待核对抽屉」

- 顶部栏左侧显示当前房间名称与状态胶囊，右侧常驻深森底 + 酸橙计数徽章的全局 **「待核对」** 胶囊按钮及账号退出入口。
- **核心交互原则**：Meridian 中 AI 产出的任何候选（`PROFILE` / `PROJECT` / `REPO_SCAN` / `BLIND_SPOT`，及 Phase 2 `MEMORY`）必须经用户确认才写入正式画像。无论用户身处哪个房间，只要有新候选产出，右上角数字即时刷新；点击后从屏幕右侧滑出半屏抽屉，支持按来源逐条**确认入库 / 修改后确认 / 拒绝**，关闭抽屉即无缝回到原工作进度。

---

## 3. 前端五层目录边界与开发铁律

前端采用 **五层职责分离**（与后端 `Router / Service / Repository / Model` 严格对应），目录规划如下：

```text
frontend/src/
  main.tsx                       # 应用入口（挂载 React + 引入 tokens.css）
  styles/
    tokens.css                   # [5. Design Tokens 层] 全局颜色、字体、间距、圆角、动效变量
    base.css                     # 基础 Reset、排版与表单通用规则
  types/                         # [1. Types 层] 对应后端 Pydantic DTO 的强类型定义与联合类型
    persona.ts
    resume.ts
    interview.ts
  api/                           # [2. API Client 层] 只管 HTTP/SSE 通信与 401 统一拦截
    client.ts                    # apiFetch、request、鉴权头、401 过期事件
    persona.ts
    resume.ts
    interview.ts
  components/ui/                 # [4. UI 层 · 通用积木] 无业务逻辑基础组件
    Button.tsx / Card.tsx / Badge.tsx / Drawer.tsx / EmptyState.tsx / Alert.tsx
  layouts/
    AppShell.tsx                 # 深森左侧导航 + 顶部栏 + 全局待核对抽屉挂载点
  features/                      # 按业务域内聚 Hooks + 专属组件 + 页面
    auth/                        # 登录/注册视图与鉴权 Hook
    persona/                     # [3. Hooks] usePersona.ts + 建档对话/PDF/项目卡片/待核对抽屉
    resume/                      # [3. Hooks] useResume.ts + 紧凑条目编辑器/JD 面板
    interview/                   # [3. Hooks] useInterview.ts + 沉浸式面试间/盲区侧栏
```

### 强约束铁律（代码审查与交付必查）

1. **单向依赖红线**：`Pages/Components` → `Hooks` → `API Client` → `Types`。**严禁**在 UI 组件中直接调用 `fetch` 或拼接 `/api/v1/` 路径；**严禁**在 `api/` 层读写 React state。
2. **文件体量红线**：单文件原则上不超过 **300 行**（复杂表单或抽屉必须拆分子组件），禁止再次将多个业务房间塞进同一个巨型文件。
3. **显式字段白名单与联合类型穷举**：提交给后端 `extra="forbid"` 接口的请求体必须在 `api/` 或 `hooks/` 中显式构造白名单字段，严禁 `{ ...obj }` 整包透传；多态类型（如 `Candidate.kind`）必须使用可辨识联合类型并穷举分支。
4. **样式零硬编码、Tailwind + Lucide 图标与三条防土味铁律**：
   - 前端样式采用 **Tailwind CSS**（在 `frontend/tailwind.config.js` 中把语义色映射到 `styles/tokens.css` 变量）+ **`lucide-react` 矢量图标**（经 `components/ui/Icons.tsx` 统一导出），禁止在 `tokens.css` 以外硬编码 `#xxxxxx` 色值，禁止用 emoji 代替操作图标。
   - **防土味铁律 ①（短词用标签，长句用列表）**：超过 6 个字的中文严禁套 Chip 边框，一律用无框轻文本列表（默认露 2～3 条，其余折叠）。
   - **防土味铁律 ②（高饱和亮色 5% 原则）**：`--color-mint` / `--color-lime` 等高饱和强调色一整屏面积不超过 5%（仅用于主按钮、激活点、计数徽标、通过状态），严禁给列表或长句加亮色边框。
   - **防土味铁律 ③（同屏边框嵌套 ≤ 2 层）**：卡片内优先用浅底色（`--surface-mist` / `--surface-sage`）与留白分层，禁止白卡套彩框再套灰框；列表重复操作默认隐藏、悬停显现；空态克制，禁止满屏“未填写”。
5. **三层前端交付门禁**：
   - **静态架构红线**（`verify_gate.ps1` 自动扫描）：`tsc --noEmit && vite build` 零报错；禁止在 `features/` / `layouts/` 裸写 `fetch(`；禁止在 `tokens.css` 以外硬编码 `#xxxxxx` 色值；禁止 UI 代码出现 emoji 操作图标。
   - **设计稿对齐红线**：凡有 Stitch 定稿页面，必须直接读取 Stitch 画布源码（Tailwind 结构）1:1 还原排版、留白与信息密度，禁止凭感觉退回普通表单堆砌。
   - **真数据 + 真浏览器实屏自检**：凡改动前端 UI/布局，交付前必须通过内置浏览器打开本地站点，**塞入真实长中文数据（长岗位名、多条长句 JD、多项目）而非空页面**逐屏截屏自查，必要时配合 Stitch `design-critique` 或 Mobbin 参考复核，自修干净后再交付。

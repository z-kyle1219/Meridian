# Meridian 服务契约与面试协议

按 [开发阶段](01_architecture_and_phases.md) 引入接口，字段约束服从 [数据库规范](02_database_schema.md)。以下为目标契约。

## Pydantic 边界

使用 Pydantic v2，禁止额外字段。下表为模型签名，Id 表示 UUID，? 表示可空，列表默认空。每个公开方法首参为服务端生成的 Actor(user_id Id)，不接受客户端传入归属。输出为只读 DTO，禁止返回 ORM、数据库连接、内部文件路径或模型提示词。

| 模型 | 字段和约束 |
|---|---|
| Evidence | source_type str，source_id Id，item_key str，同一来源内稳定 |
| MediaAsset | id Id，purpose Literal['LOG_ATTACHMENT','PROFILE_AVATAR','PROFILE_COVER','PROJECT_COVER']，mime_type str，byte_size int，width int?，height int?，url str（`/api/v1/media/{id}`），created_at ts |
| Project | id Id，name str，role str?，description str，tech_stack list[str]，actions list[str]，metrics dict[str,str]，cover_media_id Id?，cover_url str? |
| Profile | revision int，school、major、grade 各 str? 最长 64，github_url HttpUrl?，city str?，bio str?（最长 240），companion_name str?（最长 24，空值时默认「拾光」），avatar_media_id Id?，avatar_url str?，cover_media_id Id?，cover_url str?，target_directions list[str]，campus_experiences list[str]，projects list[Project] |
| CompanionActionCard | card_id Id，intent Literal['GROWTH_LOG','PROFILE_UPDATE','PROJECT_ADD','PROJECT_UPDATE']，summary str，payload dict，status Literal['PENDING','APPLIED','DISMISSED']，target_project_id Id? |
| CompanionMessage | id Id，role Literal['user','assistant']，content str，images list[MediaAsset]，action_cards list[CompanionActionCard]，created_at ts |
| Candidate | id Id，kind Literal，evidence Evidence，payload 按 kind 判别，confirmation_status 枚举，base_revision int? |
| Decision | kind，id Id，action CONFIRM 或 REJECT，edited_payload 可选且仅确认时允许，禁止改归属和来源 |
| Spot | id Id，skill_tag str，severity int 1 至 5，status，expected_standard str，action_item str，evidence Evidence |
| Context | profile Profile，spots list[Spot]，code list[CodeFact]，Phase 2 增 memories list[Memory] |
| CodeFact / Memory | 共同含 evidence Evidence、content str、skill_tags list[str]，代码另含 project_id Id，记忆另含 evidence_weight Decimal |
| JD | id Id，job_title str，company_name str?，raw_text str，required、preferred、focus 各 list[str]，application_status str，created_at ts，updated_at ts |
| Bullet | item_id Id，text str，source_type str，source_id Id，is_locked bool=false |
| Resume | id Id，resume_type，parent_version_id Id?，target_jd_id Id?，items list[Bullet]，match_score int?，gaps、risks 各 list[str] |
| Verdict | result PASS、INTERCEPT、SKIP，is_rote bool，diagnosis str，evidence list[Evidence]，score int 0 至 100 或空 |
| Review | session_id Id，summary str，turns list[TurnEvidence]，每项含轮次 ID、话题、深度、问答与 Verdict |

Candidate 的 kind 对应 profile_changes.kind 或 REPO_SCAN、BLIND_SPOT、MEMORY。按种类定位唯一存储表。档案变更只接收 Profile 中的基础字段，项目只接收 Project 的可编辑字段。候选内容须验证来源，禁止以任意 JSON 更新正式列。

| 公开调用 | 消费者与约束 |
|---|---|
| persona.get_context(actor, project_ids, skill_tags) → Context | resume、interview 使用。数据库只取本人已确认有效数据，不提供关闭确认过滤的参数 |
| persona.propose(actor, evidence, kind, payload) → Candidate | 各抽取入口按来源去重，重复任务返回原结果，拒绝过的提议不得重新入队 |
| persona.decide(actor, revision, decisions) → Profile | 用户核对入口，统一处理修改、拒绝及快照刷新 |
| resume.get_version(actor, version_id) → Resume | interview 读取指定版本，禁止自动换成最新版 |
| resume.get_jd(actor, jd_id) → JD | interview 和日记关联校验，要求 JD 与定制版一致 |
| interview.get_review(actor, session_id) → Review | 仅结束后供复盘任务读取，向 persona 逐项提议 |
| persona.recall(actor, query, limit) → list[Memory] | Phase 2 启用，与 get_context 共享确认过滤 |

## HTTP 清单

除 `GET /health` 外统一前缀 `/api/v1`。健康检查与注册登录公开，其余使用 Bearer 鉴权。JSON 使用 snake_case，文件用 multipart，时间带时区。创建返回 201，异步受理 202，读取或修改 200。错误体含 code、message、request_id。401 未登录，404 资源不存在或不属本人，409 版本或状态冲突，422 输入无效，429 超额，503 依赖不可用。

| Phase 1 方法与路径 | 请求 → 响应 |
|---|---|
| GET /health | 实际数据库探测 → status、database，不泄露连接信息 |
| POST /auth/register、POST /auth/login | email、password → access_token、expires_at |
| GET /persona | → Profile、persona_snapshot、待确认数量 |
| POST /persona/intake | chat 文本、PDF 或手填字段 → 可编辑原文及候选列表 |
| POST /persona/projects | 手填经历或暂存仓库引用 → PROJECT 候选 |
| POST /persona/projects/{id}/repos | GitHub URL 或 ZIP → repo_id、scan_status |
| GET /persona/repos/{id} | → 扫描状态及待核对摘要 |
| GET /persona/candidates | → revision、待审 Candidate 列表 |
| POST /persona/decisions | revision、decisions → 最新 Profile |
| GET /persona/spots | → 已确认 Spot 列表 |
| POST /jds/preview | 截图或文字 → preview_id、可编辑原文、解析要求 |
| POST /jds、GET /jds、GET /jds/{id} | 核对后保存 JD、列举或读取 |
| PATCH /jds/{id} | application_status → 最新状态 |
| POST /resumes | resume_type、parent_version_id?、target_jd_id?、project_ids → Resume |
| POST /resumes/{id}/versions | 修改后的 items → 新 Resume，父版本取路径 ID |
| GET /resumes、GET /resumes/{id}、GET /resumes/{id}/pdf | 历史列表、版本详情或 application/pdf |
| POST /interviews | session_mode、resume_version_id、target_jd_id? → session_id、首题 |
| GET /interviews/{id} | → 已提交轮次、当前题、结束时间、总结、复盘状态 |
| POST /interviews/{id}/answers | turn_index、user_answer、必填 Idempotency-Key UUID → 已受理轮次 |
| POST /interviews/{id}/end | → ended_at、extraction_status，可重复调用 |
| GET /interviews/{id}/events | → text/event-stream |

Phase 2 新增：
- 成长记录：`POST /persona/logs`（raw_content、log_type?、mood_tag?、related_jd_id?、happened_at?、is_pinned?、image_media_ids?，按输入顺序去重且上限 9 张，超限返回 `422`），`GET /persona/logs`、`GET /persona/logs/{id}` 返回成长时间轴、置顶标记、配图列表（`images: list[MediaAsset]`）与抽取状态；`PATCH /persona/logs/{id}` 编辑原文、分类、心情、发生时间、置顶标记或配图列表（不重复触发 AI 抽取，非本人返回 `404`）；`DELETE /persona/logs/{id}` 删除记录并清理关联未确认候选与不再被引用的孤立图片，保留已确认长期记忆（非本人返回 `404`）。
- 受控图片资产（Slice P2-7，挂专属 `MediaRoute` 统一返回可读 `422` 文案）：`POST /media/images`（`multipart/form-data`，字段 `file` 与可选 `purpose`，默认 `LOG_ATTACHMENT`）校验真实图片魔数与可解码性（非法格式或损坏图返回 `415`）及体积上限（超限返回 `413`），写入私有存储与 `user_media` 并返回 `201` + `MediaAsset`；`GET /media/{id}` 经 Bearer 鉴权校验归属后输出原始图片流（`Cache-Control: private, max-age=3600`、`X-Content-Type-Options: nosniff`，跨账号或不存在返回 `404`）；`DELETE /media/{id}` 校验归属，若仍被档案/项目/日志/伴侣消息引用返回 `409`，未引用则删除记录与私有文件并返回 `204`（跨账号或不存在返回 `404`）。所有绑定 `media_id` 的业务接口均校验归属本人且存在（跨账号或不存在统一返回 `404`）。
- 记忆与去任务化直生效：`GET /persona/memories` 读取有效记忆，`POST /persona/memories/{id}/changes` 提议撤回或替代。手填档案（`POST /persona/intake` 手填模式，支持 `companion_name`、`avatar_media_id` 与 `cover_media_id`，传 `null` 清空或恢复默认）、手填项目（`POST /persona/projects`，支持 `cover_media_id`）与手动修改记忆（`POST /persona/memories/{id}/changes`）支持可选参数 `auto_confirm: bool = false`：默认 `false` 保持待确认行为；前端用户亲手提交时传 `true`，在同一数据库事务内写入审计轨迹、更新正式记录、重算快照并递增 `revision`，并在替换/清空头像或封面后回收旧孤立图片。另增 `PATCH /persona/projects/{id}` 直接编辑已确认项目基础字段或 `cover_media_id`（传 `null` 清空），同一事务内写入 `profile_changes` 审计、重算快照、递增 `revision` 并回收旧孤立封面图，返回更新后的 `Project`（非本人返回 `404`）。
- 常驻伴侣「拾光」与意图分流（Slice P2-8，挂专属 `CompanionRoute` 统一返回可读 `422` 文案）：`GET /persona/companion/messages?limit=40`（`limit` 范围 `1..100`，越界返回 `422`）按时间正序返回当前用户最近 N 条 `CompanionMessage`；`POST /persona/companion/messages`（请求体 `message: str` 非纯空格且 1..4000 字、`image_media_ids?: list[Id]` 去重且上限 9 张，越界或空消息返回 `422`，引用他人/不存在图片返回 `404`）结合近期对话、已确认档案/作品集摘要、召回长期记忆与近期成长记录调用模型完成意图分流（单句可拆出多张 `PENDING` 动作卡，亦支持纯 `MEMORY_QA` 长期记忆问答总结与 `SITE_GUIDE` 网站功能介绍；模型不可达时事务回滚并返回 `503` 且不残留孤立用户消息，畸形模型输出清洗降级为纯文本回复绝不抛 `500`），同事务落库 `user` 与 `assistant` 消息并返回 `201` + `{user_message, assistant_message}`；`POST /persona/companion/messages/{message_id}/cards/{card_id}`（请求体 `action: APPLY|DISMISS`、`edited_payload?: dict` 仅 `APPLY` 时允许，`DISMISS` 附带 `edited_payload` 返回 `422`）校验归属与存在（跨账号或不存在返回 `404`）、校验卡片仍为 `PENDING`（非 `PENDING` 重复提交返回 `409`），`APPLY` 时在事务内按 `intent` 写入对应正式记录（`GROWTH_LOG` 创建成长记录、`PROFILE_UPDATE`/`PROJECT_ADD` 经 `auto_confirm=true` 生效、`PROJECT_UPDATE` 更新指定已确认项目且目标不存在返回 `404`）并将卡片置为 `APPLIED`，`DISMISS` 仅置为 `DISMISSED` 不改正式表，返回 `200` + 更新后的 `CompanionMessage`；`DELETE /persona/companion/messages` 清空当前用户全部伴侣消息并回收仅被对话引用的孤立图片，返回 `204`，绝不删除已确认正式资产。
- 聚合视图与历史面试：`GET /persona/activity` 接收时区与日期范围返回日聚合；`GET /persona/portrait` 返回自述/实测成长画像与认知演进；`GET /interviews` 返回当前用户的历史模拟面试摘要列表（session_id、session_mode、target_jd_id、overall_score、summary、started_at、ended_at），供成长时间轴聚合与面试回看。
- 盲区复测（Slice P2-3）：`POST /persona/spots/{id}/verify` 提议 VERIFYING，确认后通过原开场接口传 REGRESSION_DRILL 与 spot_ids，简历可空。

Phase 3 增加 `POST /persona/transcriptions` 音频转待核对文本，`GET /resumes/{id}/diff?base_id=…` 返回按 item_id 对齐的差异。多语言扫描及一页渲染沿用现有接口。

## LangGraph State

```text
session_id, langgraph_thread_id, session_mode, resume_version_id?, target_jd_id?
topic_queue: list[Topic]       # 剩余话题，不含 current_topic
current_topic: Topic | None    # skill_topic + evidence_ids
turn_index: 1..12
probe_depth: 1..3
intercept_count: int           # 同一话题累计，不随深度清零
verdict: Verdict | None
end_requested: bool
```

1. 初始化时按严重程度选 1 至 2 个已确认未解决盲区，补入简历、项目或 JD 考点，去重后最多 4 个，通常 3 至 4 个。不足时按实际数量，空集返回 422。回归面仅取指定 VERIFYING 项。保存 initial_topics 后取首项，以深度 1 出题。
2. Shadow Critic 读取当前问题、回答、代码依据及深度，逐层检查实际实现、压力故障、架构权衡。每层都检查是否脱离项目。无代码时标明依据不足。Interviewer 只接收必要上下文、诊断和路由目标，负责自然追问。Python 决定转移，模型不能自行改分支。
3. 明确不会走 SKIP。INTERCEPT 累计小于 3 时同层换问法，第 3 次强制切题并在复盘中提议盲区。PASS 在前两层递增深度，第 3 层通过后切题。切题才清零拦截次数。轮次按问题递增。
4. 每次发题前检查主动结束、已答满 12 轮、当前话题完成且队列为空。任一成立进入 closing_node。第 12 题必须允许回答。结束时停止出题，保存总结、ended_at 和 PENDING，零有效答案时得分为空。提前结束保留未答题，不计分。
5. ARQ 复盘以 session_id 去重。裁决、总结和日志原件只作证据。复盘失败可重试，不重新开场。下一场只使用已确认的更新。

## 并发、断线与验收

mock_sessions 与 interview_turns 是唯一事实源。LangGraph 禁用持久化 Checkpointer，按业务表重放恢复。手填 intake 响应返回服务端生成的 intake_id。

POST answers 落库后投递 ARQ，返回 202。Worker 提交结果后通过 Redis Pub/Sub 按 session_id 发布变更通知。SSE 经鉴权订阅并回读业务表。通知不持久化，断线、超时或 Redis 故障时客户端 GET 场次补齐。

提交答案时锁场次，校验归属、轮号和结束状态。同键同内容返回原结果，键复用但内容不同或该轮已被其他键回答返回 409。先提交答案再调用模型，模型期间不持有数据库锁。落裁决与下一题时再次锁场次，校验仍开放且本轮无裁决，在同一事务中保存。若提前结束已提交，丢弃迟到结果。恢复时从 initial_topics 和已存裁决重放纯路由，已答未裁决才补处理，已有题直接读取。数据库唯一约束保证单次落库，外部模型请求可能重试。

SSE 通过带鉴权的 fetch 订阅。事件 question、answered、closed、review_ready 仅在提交后发布，携带 session_id、turn_index 和事件类型作为稳定去重键。断线后重订阅并 GET 场次补齐状态。订阅不得触发生成。error 只携带错误码与 request_id。

契约测试至少覆盖跨账号引用、待确认数据不可召回、同批确认回滚、锁定项重生成、同键并发、裁决前进程中断、连续三次拦截、最后话题继续追问、第十二轮结束及提前结束与迟到响应竞态。

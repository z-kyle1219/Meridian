# Meridian 数据库规范

对应 [阶段计划](01_architecture_and_phases.md) 与 [服务契约](03_api_and_dto_contracts.md)。目标为 PostgreSQL 16 + pgvector。共 13 张核心表和 1 张候选变更辅助表。下列为最终结构，按切片逐步落地。

## 记法与公共约束

每表隐含 `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`。除 users 和 interview_turns 外均含 `user_id UUID NOT NULL REFERENCES users(id)` 和 UNIQUE(user_id,id)。轮次归属经场次确定。默认非空，? 表示可空，= 后为默认值。时间类型 ts 为 TIMESTAMPTZ，created_at 默认 now()，updated_at 写入时刷新。数组及 JSON 集合默认空集合。枚举用同名 PostgreSQL 类型或等价 CHECK，confirmation_status 固定用 PostgreSQL 枚举。

```sql
CREATE TYPE confirmation_status AS ENUM ('PENDING_USER','CONFIRMED','REJECTED');
```

下文“确认列”完整定义为 `confirmation_status confirmation_status NOT NULL DEFAULT 'PENDING_USER'`。任务状态 task 取 PENDING、PROCESSING、DONE、FAILED，默认 PENDING。每个异步任务在所属表增加 lease_until ts?、attempts int=0，按状态和租约建索引。提交结果时校验 attempts 和租约，过期执行者不得覆盖重试结果。

所有指向用户资产的普通 FK 均用 (user_id,引用列) 指向目标 (user_id,id)，默认 RESTRICT，引用列建同序索引。多态来源由 Service 校验所属用户和存在性。以下 I 表示 B-tree 索引，U 表示唯一约束。

## Phase 1 基础资料

### users

email varchar(120) UNIQUE，password_hash varchar(255)，nickname varchar(64)?，created_at ts。邮箱写入前去空格并小写，禁止空串。

### user_profiles

user_id UNIQUE，school VARCHAR(64)?，major VARCHAR(64)?，grade VARCHAR(64)?，github_url TEXT?，city varchar(32)?，bio text?（个人名片一句话介绍，Phase 2 迁移 `0014` 增补），companion_name varchar(24)?（常驻伴侣 DIY 名称，Phase 2 迁移 `0016` 增补，空值时默认呈现「拾光」），avatar_media_id uuid?（个人头像，Phase 2 迁移 `0015` 增补，复合外键 `(user_id, avatar_media_id)` 指向 `user_media(user_id, id)`），cover_media_id uuid?（名片顶部封面图，Phase 2 迁移 `0015` 增补，复合外键 `(user_id, cover_media_id)` 指向 `user_media(user_id, id)`），target_directions text[]，campus_experiences JSONB 数组，persona_snapshot JSONB 对象，revision bigint=0，updated_at ts。注册创建空档案。revision 为用户所有正式画像变更的并发版本。

### profile_changes（辅助）

手填建档时服务端生成 UUID intake_id 作为 source_id，同批条目共享该 ID，以 item_key 区分。

kind text（PROFILE、PROJECT、REPO、ASSESSMENT、SPOT_UPDATE、ACTIVITY），target_id uuid?，payload JSONB，source_type text，source_id uuid，item_key text，base_revision bigint，确认列，created_at ts，decided_at ts?。U(user_id,source_type,source_id,item_key)，I(user_id,confirmation_status,created_at)。新建时 target_id 可空。payload 按 kind 白名单校验，保存确认后的最终内容。ACTIVITY 在 Phase 2 加入。ASSESSMENT 保存实测依据，不把未审核评分写入快照。

### projects

name varchar(100)，role text?，description text，tech_stack text[]，actions JSONB 数组，metrics JSONB 对象，cover_media_id uuid?（项目封面图/成果截图，Phase 2 迁移 `0015` 增补，复合外键 `(user_id, cover_media_id)` 指向 `user_media(user_id, id)`），source_change_id uuid FK profile_changes，created_at ts，updated_at ts。I(user_id,updated_at)。只存正式经历，同名不自动合并。

### project_repos

project_id uuid FK projects，project_name varchar(100)，source_type varchar(20)（GITHUB_URL、ZIP_UPLOAD），repo_url text，scan_status task，ast_skeleton JSONB，code_red_flags JSONB，scanned_at ts?，确认列。I(user_id,project_id,confirmation_status)。手填经历只进 projects。冷启动上传先暂存文件引用和项目候选，确认项目后建仓库行。每次重扫新增记录，完成且确认后才可使用，每个来源取最新已确认结果。

## Phase 1 简历域

### target_jds

company_name varchar(100)?，job_title varchar(100)，source_type varchar(20)（SCREENSHOT、TEXT），screenshot_url text?，raw_text text，parsed_requirements JSONB，application_status varchar(20)=SAVED（另有 APPLIED、INTERVIEWING、REJECTED、OFFER），created_at ts，updated_at ts（Phase 2 迁移 `0014` 增补，投递状态变更时刷新，供成长时间轴记录面试/Offer 节点时间）。I(user_id,application_status,created_at)。截图来源必须有原图引用。预览核对后才入表，修订要求时另存新记录。

### resume_versions

resume_type varchar(20)（MASTER、TAILORED），parent_version_id uuid? 自引用，target_jd_id uuid? FK target_jds，match_score smallint?（0 至 100），structured_content JSONB，gap_and_risk_report JSONB，pdf_url text?，created_at ts。I(user_id,created_at)。MASTER 的 JD 和评分为空，TAILORED 必须绑定 JD 和父版本。首次定制父版本为母版，后续保存引用直接前版。条目含稳定 item_id、source_type、source_id、text、is_locked=false。生成前复制锁定项，只有用户显式解锁才可重写。渲染完成后插入，禁止原地修改内容。

## Phase 1 面试域

### mock_sessions

session_mode text（BASELINE_AUDIT、JD_TARGETED，Phase 2 增 REGRESSION_DRILL），target_jd_id uuid? FK target_jds，resume_version_id uuid? FK resume_versions，langgraph_thread_id text UNIQUE，initial_topics JSONB 数组，overall_score smallint?（0 至 100），summary text?，started_at ts=now()，ended_at ts?，extraction_status task? 默认 NULL。I(user_id,started_at)。仅岗位面必填 JD，其余无 JD。前两种模式必填简历。结束时间不早于开始，结束事务同时置 PENDING，未结束不调度。

### interview_turns

session_id uuid FK mock_sessions(id)，turn_index smallint（1 至 12），skill_topic text，probe_depth smallint（1 至 3），interviewer_question text，user_answer text?，critic_verdict JSONB?，answer_key uuid?，created_at ts，answered_at ts?。U(session_id,turn_index)，U(session_id,answer_key)。答案、提交键与提交时间同时为空或同时存在。裁决只能关联已答轮次。部分唯一索引 (session_id) WHERE answered_at IS NULL。

## persona 长期资产

### blind_spots（Phase 1）

skill_tag text，category text（TECH_DEPTH、ARCHITECTURE、PROJECT_TRUTH、EXPRESSION），status text=UNRESOLVED（另有 VERIFYING、MASTERED、RETRACTED），severity smallint（1 至 5），hit_count int=1（正数），source_type text，source_id uuid，item_key text，failure_quote text，expected_standard text，action_item text，resolved_by_source_type text?，resolved_by_source_id uuid?，resolution_note text?，created_at ts，updated_at ts，resolved_at ts?，确认列。U(user_id,source_type,source_id,item_key)，I(user_id,confirmation_status,status,severity)。已有盲区的命中、撤回和复测通过 profile_changes 提议。MASTERED 必须有解决证据及时间。

### prep_logs（Phase 2）

log_type text?（DAILY_PREP、REAL_INTERVIEW、CODE_UPDATE、REFLECTION），raw_content text，mood_tag text?（心情/状态标签，如 BREAKTHROUGH、REFLECTION、CONFUSED、CHARGING 等），is_pinned boolean=false（Phase 2 迁移 `0014` 增补，成长时间轴高光置顶），image_media_ids uuid[]（Phase 2 迁移 `0015` 增补，默认空数组，CHECK 长度 `<= 9`，由 Service 校验每项均属本人 `user_media` 且去重），related_jd_id uuid? FK target_jds，extraction_status task，happened_at ts=now()，created_at ts。I(user_id,happened_at)。未分类时允许空值，原文直接展示，支持编辑与删除（删除记录或移除配图时清理关联的未确认候选与不再被引用的孤立图片资产，保留已确认长期记忆），活动统计取已确认 ACTIVITY 候选与有效记录。

### user_media（Phase 2 迁移 `0015_media_and_images`）

purpose text（`LOG_ATTACHMENT`、`PROFILE_AVATAR`、`PROFILE_COVER`、`PROJECT_COVER`），storage_key text UNIQUE（私有存储相对键，严禁对外暴露），mime_type varchar(32)（仅 `image/png`、`image/jpeg`、`image/webp`），byte_size int（正整数且 `<= 5242880`），width smallint?，height smallint?，created_at ts。I(user_id,purpose,created_at)。所有个人空间图片均经此表登记与归属校验；引用检查覆盖 `user_profiles`、`projects`、`prep_logs` 与 `companion_messages`；当关联记录删除、去图或替换清空时，若 `user_media` 不再被任何表引用，事务提交后同步删除数据库行与本地私有文件。

### companion_messages（Phase 2 迁移 `0016_companion_chat`）

role varchar(16)（CHECK 仅 `user`、`assistant`），content text（非空），image_media_ids uuid[]（默认空数组，CHECK 长度 `<= 9`，由 Service 校验每项均属本人 `user_media` 且去重），action_cards JSONB（默认 `[]`，仅 `assistant` 消息携带结构化动作卡数组，每项含 `card_id`、`intent`、`summary`、`payload`、`status`、`target_project_id?`），created_at ts。I(user_id,created_at DESC)。单一伴侣对话流按 `user_id` 强隔离持久化；清空对话仅删除本表行并回收仅被本表引用的孤立 `user_media`，绝不触碰已确认正式资产。

### prep_memories（Phase 2）

memory_type text，content text，embedding VECTOR(1024)?，embedding_status task? 默认 NULL，skill_tags text[]，related_project uuid? FK projects，source_type text，source_id uuid，item_key text，evidence_weight numeric(2,1)（1.0、0.8、0.5、0.2），temporal_mode text（POINT、INTERVAL、ONGOING），valid_from ts，valid_until ts?，is_retracted boolean=false，superseded_by uuid? 自引用，created_at ts，确认列。U(user_id,source_type,source_id,item_key)，I(user_id,confirmation_status,valid_from)，GIN(skill_tags)。结束须晚于开始。禁止自指。确认替代时锁旧行，校验新行同属本人且无环，在同一事务关闭旧区间并关联新行。拒绝不动旧行。向量化只在确认后入队，失败仍可按标签查询。

## 读取与确认事务

resume、interview 和 persona_snapshot 对盲区、记忆及扫描结果统一通过 persona Service 查询。每条查询在数据库层过滤，禁止先取全量再由模型筛选。记忆示例采用 SQLAlchemy 命名参数。

```sql
SELECT id, content FROM prep_memories
WHERE confirmation_status = 'CONFIRMED'
  AND user_id = :user_id AND NOT is_retracted AND superseded_by IS NULL
  AND valid_from <= now() AND (valid_until IS NULL OR valid_until > now());
```

盲区选题额外限定 UNRESOLVED、VERIFYING，仓库限定 DONE。向量检索额外限定 embedding 非空，按余弦距离升序。快照仅从正式资料和已确认依据计算，禁止用原始日记或未核对裁决直接聚合。

确认时先锁 user_profiles，再按 ID 排序锁候选。核对归属、待确认状态与客户端 revision，过期变更要求重新核对。批次全成或全退。拒绝只标 REJECTED。确认写入正式记录、重算快照并递增 revision，提交后投递派生任务。

## Alembic 顺序

1. 只针对空白新版库。配置异步连接和单一 metadata。首版仅执行 `CREATE EXTENSION IF NOT EXISTS vector` 与 users 建表，检查扩展权限。禁止 create_all、旧库 stamp、SQLite 读入及兼容分支。
2. 随 [切片](01_architecture_and_phases.md) 增加 revision。先建档案、确认类型和候选，再建项目及仓库。母版先建无 JD 版本表，下一片建 target_jds 再补定制字段和约束。随后建场次、轮次及盲区。枚举值随使用方引入。
3. Phase 2 才建日志、记忆、复测约束、受控图片资产表（`0015_media_and_images`）与伴侣会话表（`0016_companion_chat`）。Phase 3 复用扫描和渲染字段，确有结构变化再迁移。
4. 每版审阅生成 SQL，独立空测试库运行 `alembic upgrade head`，检查单 head、外键、默认值、越权引用和重复提交。仅在一次性测试库做回退再升级。禁止回退时级联删除共享扩展。

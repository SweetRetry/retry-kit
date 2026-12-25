# Backend

## API 约定

- 业务接口放在所在平台的 API 层，Cloudflare 上是 TanStack Start 的 server function 与 server route，其他平台是独立的 Hono 应用。
- 有独立 Hono 时，前端框架的服务端能力只做 BFF，克制使用，只为当前前端聚合、持有服务端凭据、裁剪数据。
- 路径是资源加 HTTP 方法，非 CRUD 操作用子资源（`POST /orders/{id}/cancel`）。
- 成功直接返回资源，用语义 2xx，不包 `{ success, data }`；`204` 无响应体。
- 失败用 4xx 与 5xx，错误体是 `{ code, message, issues?, traceId? }`，只经一个 helper 构造。
- `issues` 只在校验失败时出现，形如 `[{ path, message }]`。
- 错误体不含堆栈、SQL、内部主机名和校验库的原始错误。
- 可重试的 `POST` 由调用方带幂等键或由唯一约束兜底。
- 不加版本前缀，以新增字段或新资源路径兼容演进。
- 客户端只按 `code` 与 `status` 分支，不解析 `message`。
- 无权知道资源是否存在时返回 `404`，不用 `403` 泄漏存在性。

## 选型

平台原生服务优先，平台没有时用 Supabase 或通用方案。Cloudflare 上经 Void 使用平台能力，Void 没有的再直接用 binding。日志见 [observability.md](observability.md)。

| 能力 | Cloudflare | Vercel | 通用机器 |
| --- | --- | --- | --- |
| 运行时 | TanStack Start + `voidPlugin()`，API 用 server route，与前端同一个 Worker | Node 24，Hono | Node 24，Hono |
| 数据库 | `void/db`（D1），有需求时切到 Supabase PG（经 Hyperdrive） | Supabase PG | Supabase PG |
| 队列 | `void/queues` | Vercel Queues（public beta） | pg-boss |
| 文件 | `void/storage`（R2） | Vercel Blob | Supabase Storage，代码只写 S3 API |
| 限流 | Rate Limiting binding | Vercel Firewall | `hono-rate-limiter` |
| Redis | 不使用 | Upstash，必要时引入 | Upstash，必要时引入 |
| AI | `void/ai` | AI SDK，经 Vercel AI Gateway | AI SDK |
| 定时任务 | `crons/`（Void） | Vercel Cron | pg-boss `schedule()` |
| 邮件 | `void/email` | Resend | Resend |

共用 Drizzle、Better Auth（应用要有账号时再加）与 Vitest。

- 只在接口提供给外部客户时输出 OpenAPI。
- 业务配额记在数据库里，不算限流。
- Void 部署到自己的 Cloudflare 账号，提交 `void.config.ts` 与 `void.lock.json`；回滚不撤销 migration，migration 要兼容上一版代码。
- Cloudflare 上 API 要服务外部客户端或独立扩缩时，拆成用 Hono 写的单独 Worker，经 service binding 调用。

## 数据库

- Drizzle 管理全部 schema，包括 Better Auth 的表；变更只走 migration。
- D1 需要交互式事务或 PostgreSQL 能力时迁到 Supabase PG。
- 连 Supabase 时，常驻进程用 session pooler（5432）或 direct，无服务器环境用 transaction pooler（6543）并关闭预处理语句。
- 集成测试缺少连接配置就跳过，不自行启动容器。

## DuckDB

默认不用。它是分析引擎，不是业务库，只在以下情况引入：

- 用 SQL 直接查 CSV、JSON、Parquet 文件，或把这些文件与 PostgreSQL 联查。
- 报表的大范围扫描与聚合已拖慢业务库，加索引或物化视图仍不够。先导出为 Parquet，再用 DuckDB 查。

引入后：

- Node 用 `@duckdb/node-api`，不用已弃用的 `duckdb` 包。它是原生模块，不能在 Workers 里运行，Cloudflare 项目只在本地脚本或 CI 里用。
- 进程之间共享 Parquet，不共享 `.duckdb` 文件：一个进程以读写模式打开后，其他进程连只读都打不开。需要多进程写入时用 PostgreSQL，不为此架设 Quack 服务。
- 库里的表都能从源数据重建，不进 Drizzle schema 与 migration。
- 连业务库用 `ATTACH ... (TYPE postgres, READ_ONLY)`，凭据走环境变量或 DuckDB secret，不写进连接串，连接失败时报错可能带出完整连接串。
- DuckDB 的 SQL 能读写本机文件和访问网络，不执行用户或模型生成的 SQL，除非放在隔离环境里。

## pg-boss

- 选它是因为入队能和业务写入放在同一个事务里，事务内传 `{ db: fromDrizzle(tx, sql) }`。
- 触发器或非 Node 写入方用 SQL 直接 `INSERT` 进 `pgboss.job` 入队。
- 每个 worker 进程只建一个 `PgBoss` 实例并只 `start()` 一次。
- 默认轮询只用事务级锁，可以走 transaction pooler；开 `useListenNotify` 后监听连接必须用 session pooler 或 direct。
- 需要低延迟的队列才开 `notify: true`。
- 历史与审计靠队列的保留期（`deleteAfterSeconds`），不另建历史表。
- 任务可能执行两次，handler 必须幂等。

## Redis

默认不用。只在以下情况引入，并在 `docs/architecture.md` 写明原因：

- 跨实例的高频缓存或限流计数。
- 队列负载已在拖慢业务库，表现为 pg-boss 的积压或 vacuum 告警持续出现、队列表死元组堆积、连接被 worker 占满。此时队列整体迁到 BullMQ，事务内入队改为 outbox，Redis 用固定计费或自建实例，不用按请求计费的 Upstash。

## 环境变量

- Node 应用在 `src/env.ts` 用 Zod 校验，由入口显式传给下游；Void 项目在 `env.ts` 声明、经 `void/env` 读取，本地只认根目录 `.env`。
- 变量与 secret 由平台 CLI 管理：Cloudflare 用 `void secret put`，Vercel 用 `vercel env`（本地 `vercel env pull`）。
- 通用机器本地放 `.env.local`，生产变量列在相邻的 `.env.example`。
- AI provider 的 key 未配置时，相关 endpoint 返回 `503`。

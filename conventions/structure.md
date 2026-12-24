# Structure

Turborepo + pnpm workspace。

```text
apps/              可部署的应用
packages/          有多个消费者的共享代码
docs/              见「资料落点」
scripts/           机械检查、构建与 Agent 自定义工具
AGENTS.md          Agent 入口
CONTEXT.md         项目术语
DESIGN.md          设计规范
```

## 归属规则

- `apps/*` 拥有进程入口与业务模块；鉴权、schema 与 migration 属于承载 API 的应用。
- 已有多个消费者才建 package，不为潜在复用拆包。
- 只经 package 的公开 `exports` 使用能力。
- package 不启动进程级资源，不校验环境变量。
- 自管入口的应用（Hono、Node）以入口为 composition root，读取环境变量、装配资源、注册关停。
- 同类装配在应用间复制，不提取公共启动函数。

## 应用内的边界

- 业务代码按产品领域归到 feature，看起来通用不是放进共享目录的理由；没有领域归属的代码才进共享目录。
- `src/` 顶层目录用固定清单，从 `routes`、`features`、`components`、`hooks`、`lib`、`effects`、`server` 里取需要的。清单写在 [layout.js](examples/scripts/layout.js) 这类检查里，新增目录先改清单。
- 依赖单向：路由组合 feature，feature 使用共享代码。反向导入与循环依赖一律不允许。
- feature 之间只导入需要的部件，不导入对方的页面。
- 一层目录混着多种职责、难以按名字找到目标时，按职责分子目录，数量上限见[文件与目录体积](tooling.md#文件与目录体积)。

## 命名

目录已表达领域时，文件名只写具体职责：`canvas-commands/generation-handlers.ts`，不写 `canvas-commands/canvas-command-generation-handlers.ts`。

Agent 列目录、搜文件时必然读到路径，不一定读过规则文档。不知道就会改错的约束，优先放进路径。以下是默认，按项目取用：

| 后缀 | 约束 | 靠什么保持为真 |
| --- | --- | --- |
| `.server.*`、`.client.*` | 只在服务端或浏览器运行；应用混有两种环境时才需要 | TanStack Start 的 import protection；Next.js 不认后缀，用 `import 'server-only'` 与 `'client-only'` |
| `.functions.ts` | `createServerFn` 的定义处；server function 多到需要单独找时才分 | ast-grep 规则 |
| `.gen.*` | 生成产物，改生成器而不改它 | 重新生成会覆盖，lint 与体积检查按后缀排除 |

- 新增后缀前看两点：不知道它会不会改错，有没有检查让它保持为真。缺检查就先补检查，否则文件改了用途后会误导 Agent。`.hot.ts` 只在项目有专门针对它的性能检查时成立。
- 环境约束用后缀还是 `server/` 目录看项目现状，同一仓库只用一种。新项目用后缀，框架默认就拦；已按目录分好的保留目录，不为统一改名，在 `importProtection.client.files` 列出 `**/*.server.*` 与 `**/server/**`，自定义值会覆盖默认值。
- `createServerFn` 在客户端只剥掉 handler。同文件导出的辅助函数用到服务端模块时，用 `createServerOnlyFn` 包裹，否则服务端代码会进客户端包。

## 资料落点

| 内容 | 位置 |
| --- | --- |
| 系统结构、类型与 lint 和测试都表达不了的取舍、偏离默认栈的理由 | `docs/architecture.md` |
| 未定型的计划 | `docs/future/`，写明问题、候选方案与推进条件 |
| 需要判断的工程规则 | `docs/rules/`，由评审把关 |
| 系统说明与使用知识 | `docs/` |
| 项目术语 | `CONTEXT.md`，只存当前定义，易混词用 `_Avoid_` 列出 |

## 规则的写法

- 每条规则都能据此做出一个决定，并写清边界与例外。
- 取值离散的领域列全可选值，并配越界禁令。
- 同一约束只说一次，API 能力查文档与类型，不复制。
- 强制约束不写成文字：能写成类型或测试的写成类型或测试，其余写成 `scripts/` 里的检查并接入 `pnpm verify`。

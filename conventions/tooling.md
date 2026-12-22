# Tooling

## 选型

| 能力 | 选择 |
| --- | --- |
| 语言 | TypeScript 7（原生 `tsc`） |
| 日常类型检查 | tsrs，门禁仍用 `tsc` |
| 运行时 | Node.js 24 |
| 校验 | Zod v4，前后端共用 |
| 包管理 | pnpm 12，`packageManager` 锁定版本 |
| 构建编排 | Turborepo |
| 平台 CLI | Cloudflare 用 void，Vercel 用 vercel CLI |
| Lint | oxlint，界面规则经 `@shadcn/lint` 插件 |
| 结构规则与检索 | ast-grep |
| AST 脚本 | oxc-parser |
| 类型感知 codemod | ts-morph |
| 格式化 | oxfmt，含 Markdown |
| 统一入口 | Vite+（`vp fmt`、`vp lint`、`vp test`），配置集中在 `vite.config.ts` |
| Markdown 结构 | markdownlint-cli2，只补 oxfmt 管不到的规则 |
| 死代码 | knip |
| 测试 | Vitest，端到端 Playwright |
| 整站爬取检查 | SiteOne Crawler，无浏览器查死链、响应头、TLS、HTML 结构 |
| 整站运行时审计 | Unlighthouse，按路由跑 Lighthouse |
| Git hooks | lefthook |
| 共享配置 | `typescript-config` 包 |

## Zod v4

只写 v4 API：

- 格式校验用 `z.email()`、`z.iso.datetime()` 这类顶层函数，不用 `z.string().email()` 格式链。
- `z.record()` 同时传 key 与 value 的 schema，key 不穷尽时用 `z.partialRecord()`。
- 不用 `.deepPartial()` 方法。
- 错误消息用 `error`，不用 `message`。
- `.default()` 的值匹配 output 类型，需经过 transform 时用 `.prefault()`。
- 环境变量解析用 `z.stringbool()` 与 `z.coerce.*`。

## 门禁

`pnpm verify` 是唯一的全量验证入口，依次跑格式、lint、规则检查、Markdown、typecheck、test、build、knip。

- 规则检查只放零判断余地的机械门禁，其余交给验收与评审，不写启发式正则。
- 会误报的信号（复杂度、嵌套深度、参数个数、改动热点、修复次数、同改）只用来给评审排阅读顺序，不阻断；量法见 `simplify-code` skill。
- 报错写明怎么改，只写禁止会让 Agent 换一种方式绕过。
- 存量违规多时用棘轮：按文件记录现有数量，新增就失败，减少后锁定更低的基线。
- 豁免只对一行生效，写明规则名与理由。
- 每改一步只检查改动文件与受影响的测试，宣布完成前跑一次 `pnpm verify`；多个 Agent 并行时，全部结束后只跑一次。
- 改动中途的类型检查用 `tsrs --noEmit`，`pnpm verify` 与 CI 仍跑 `tsc`。tsrs 是钉住同一 TypeScript 提交的 Rust 移植，更快、内存更省，但不是官方实现，所以基准留给 `tsc`。它的 major.minor 与项目 `typescript` 对齐；不开 `--fast`，该预设的检查器设置与 `tsc` 有文档记载的差异。
- 检查脚本放 `scripts/`，pre-commit 传 `--staged` 检查暂存内容，`pnpm verify` 检查全部已跟踪文件。
- 同一文件只由一个工具写入：oxfmt 先排版，markdownlint 只检查。

## 规则与 codemod

机械约束落在能表达它的最低一级，不越级：

1. oxlint 现成规则（含 `@shadcn/lint`）能判定的直接开启，例如循环依赖与[禁用 effect](rules/effects.md)。
2. 单个语法形状的禁止或批量改写写成 ast-grep 规则，例如 Zod v3 的格式链。豁免用 `ast-grep-ignore` 并写明规则名。
3. 需要跨节点计数或跨文件汇总的检查用 oxc-parser 写进 `scripts/`，例如棘轮基线与注释计数。
4. 判定或改写依赖类型与符号引用时才用 ts-morph，例如跨文件重命名、移动导出、按参数类型改调用。

- 查调用点与代码形状用 ast-grep，不用文本 grep 拼正则。
- 只写不读按同一顺序拦。tsc `noUnusedLocals`、oxlint `no-unused-vars` 与 `no-unused-private-class-members` 管局部变量和私有字段，另开默认关闭的 `no-useless-assignment` 拦被覆盖的赋值；`const [, setX] = useState()` 这类形状写 ast-grep 规则。跨文件的类型属性用 ts-morph 按引用的 `isWriteAccess` 出报告，只排评审顺序，不阻断，因为序列化、落库与第三方库的读取不留引用。
- ts-morph 只写 codemod 与报告，不进 `pnpm verify`。它加载整个项目的类型，慢；自带的是 JS 版 TypeScript 6，类型结论可能与 TS 7 原生 `tsc` 不一致，codemod 跑完用项目 `tsc` 复核。
- codemod 一次迁移全部调用方，与它产出的改动同一个 PR 提交，评审可以重跑。

## 文件体积

Agent 按文件整体读入与改写，单文件越大越占上下文、越容易改出遗漏。5000 token、500 行是前端 TS 项目的起点，按语言与工程实测调整。

- token 是硬上限，超出阻断提交；行数是软上限，超出只警告。
- token 用离线 tokenizer（`gpt-tokenizer` 的 `o200k_base`）计数，不调用模型 API。
- 超限时按职责拆分文件，不靠压缩格式、删注释或改成长行绕过。

## Git hooks

hook 是 `pnpm verify` 的前置子集，不替代 CI。

| 阶段 | 内容 |
| --- | --- |
| pre-commit | staged 文件跑 oxfmt 并重新入 stage，再跑 markdownlint、规则检查与文件体积检查 |
| commit-msg | 英文 Conventional Commits，细则见 [rules/git.md](rules/git.md) |
| pre-push | typecheck 与 test |

- 先写后查：格式化完成并重新入 stage 后，其余检查再并行运行，否则检查的不是最终提交的内容。
- pre-commit 只放秒级检查，慢的放 pre-push；提交一慢，`--no-verify` 就会成为习惯。
- 通过 `package.json` 的 `"prepare": "lefthook install"` 让依赖安装自动同步全部阶段钩子，避免新 clone 漏装 `commit-msg`；非 Node 仓库在 `AGENTS.md` 里要求克隆后执行一次 `lefthook install`。

## CI

- push 与 PR 到 main 时运行，同一 ref 新运行取消旧运行。
- `pnpm install --frozen-lockfile`，启用 pnpm 缓存。
- `pnpm verify` 与端到端并行；PR 额外复用 `commit-msg` 校验脚本检查本次 PR 提交，兜底 `--no-verify`。
- 有界面的项目在预览部署就绪后跑整站检查。两者依赖部署地址，不进 `pnpm verify`。
  - `siteone-crawler --ci` 阻断合并，404、5xx、critical 用默认阈值 0；存量项目先用 `--ci-baseline` 只拦退化。
  - `unlighthouse-ci` 只出报告，存为 CI artifact，不阻断合并。

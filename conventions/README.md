# Conventions

Retry 的技术选型与适用边界。

| 文档 | 内容 | 强度 |
| --- | --- | --- |
| [frontend.md](frontend.md) | 框架、UI 基座、状态、表单、按场景的库 | 选型，默认可偏离 |
| [backend.md](backend.md) | API 与错误约定、按部署目标的服务端选型 | 约定必需，选型默认可偏离 |
| [structure.md](structure.md) | 目录组织、归属规则、依赖边界、资料落点 | 约定必需 |
| [observability.md](observability.md) | trace、log、metric | 约定必需 |
| [tooling.md](tooling.md) | TS 工具链、Zod、门禁、规则与 codemod、文件体积、hooks、CI、整站审计 | 门禁必需，选型默认可偏离 |
| [rules/testing.md](rules/testing.md) | 测试取舍、层级与 Mock、不应存在的测试、完成说明 | 硬性条款必需，按风险条款需判断 |
| [rules/effects.md](rules/effects.md) | 状态归属与副作用起因、竞态、同步层、禁用 effect 的 lint | 约定必需 |
| [rules/comments.md](rules/comments.md) | 注释的取舍与存量清理 | 约定必需 |
| [rules/git.md](rules/git.md) | Commit 信息、钩子拦截、CI 兜底与线性合入 | 约定必需 |

## 约定

- 选型是默认倾向，框架原生能力够用时优先原生，偏离时在 PR 里写明理由。
- 同一项目内同一能力不并存两个库，要换时整体迁移。
- 这里只写方法与原则，检查脚本留在各项目里按实际工程实现；配置只在它本身就是规则时写进来。
- 版本只记主版本，以 `package.json` 与 lockfile 为准。
- 界面实现约束看 `sweet-mode` skill，不在这里重复。

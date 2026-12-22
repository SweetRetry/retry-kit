# Git

提交历史是给人与后来的 Agent 读的，所有项目统一用机械门禁约束，不靠口头提醒。

## Commit 信息

使用英文 Conventional Commits，格式为 `<type>(<scope>): <subject>`，破坏性变更在冒号前加 `!`。

- `type` 取 `feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`；存在自动化部署记录提交的仓库可额外允许 `deploy`。
- `scope` 可选，仅用小写字母、数字及 `._/-`，标明模块、领域或服务。
- `subject` 用可打印 ASCII 英文编写，祈使句、小写开头、不以句号结尾；禁止中文、CJK 字符、全角标点与 emoji。默认上限 72 字符，描述较长的工程仓不超过 100 字符。
- 正文可选，与标题间空一行，每行不超过 100 字符，同样禁用中文、CJK、全角标点与 emoji，写清楚原因而非复述 diff。
- 放行 Git 自动生成的 `Merge ...`、`Revert "..."`、`fixup!`、`squash!`、`amend!` 消息。
- 校验脚本由 lefthook 的 `commit-msg` 阶段运行，违规时阻断并打印错误行、原因与合规示例；CI 复用同一脚本，见 [tooling.md](../tooling.md#ci)。
- 校验脚本先丢弃 `git commit -v` 剪刀线（`# -+ >8 -+`）以下的内容与 `#` 注释行，避免把 diff 中的中文误判为提交信息。

## 分支与合入

- 保持线性提交历史：将 `dev` 或功能分支合入 `main` 前，先基于最新 `origin/main` 执行 `git rebase`，重跑仓库全量验证，再以 `git merge --ff-only` 快进 `main`，不产生 merge commit。
- 推送 `main` 始终使用常规快进推送；若 rebase 改写了已推送的共享分支（如 `origin/dev`），推送前必须先确认允许 `--force-with-lease`。
- 已合入的本地与远端临时分支及时清理；删除前核实是否为直接祖先或经 rebase/cherry-pick 等价合入（如用 `git cherry` 确认），仍有未合入补丁的分支默认保留。

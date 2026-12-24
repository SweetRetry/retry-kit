# Retry Kit

每个新 clone 执行一次 `lefthook install`。

## 仓库结构

- `skills/<领域>/<skill>/`：可单独安装的 skill。下文以 Skill 开头的各节只约束这里。
- `conventions/`：技术选型与工程约定，不是 skill。每篇写清选什么与适用边界，同一能力只留一个方案，另一方案只在有不可替代的能力时保留并写明那项能力。机器能判断的约束写进 `conventions/examples/`，不写成文字。
- skill 内不引用 `conventions/`：skill 单独安装后看不到它。
- `global/AGENTS.md`：全局 Agent 指令的副本，不是生效文件。

## 指令设计

只保留会改变模型决策的指令；删除默认行为、重复语义、可由环境直接查得的事实和非必要示例。

## Commit 约定

使用英文 Conventional Commits，scope 取 skill 名、`conventions` 或 `repo`。其余格式由 `scripts/check-commit-msg.sh` 检查，被拒时按报错改。

## Skill 独立

每个 skill 单独安装、单独触发，description、正文与 reference 都不提及其他 skill。需要另一项能力的步骤时，把用到的部分写进本 skill；划定范围时只写排除的任务，不写交给谁。

## Skill 结构

- `name`、`display_name` 和一级标题用英文，按需资料放在该 skill 的 `references/`。
- 只能显式调用的 skill 要在两个宿主各配一次：`SKILL.md` 的 `disable-model-invocation: true`，`agents/openai.yaml` 的 `policy.allow_implicit_invocation: false`。
- 新增、改名、删除 skill 或改变其能力时，同步 [README.md](README.md) 的条目。
- 修改 `image-prompt` 或 `video-prompt` 前先读 [prompt-skill-principles.md](skills/media/prompt-skill-principles.md)。
- `scripts/check-skills.sh` 在 pre-commit 检查目录名与 `name` 一致、两个宿主策略一致、README 条目齐全，以及 `SKILL.md` 不超过 500 行。

## Skill 反馈闭环

用户修正 skill 输出时，先判断反馈是否揭示可复用的决策缺口：当次素材、审美或交付偏好只用于修正当前输出；可复用缺口同时进入以下 loop：

1. **定位**：找到产生问题的决策步骤及其现有判断依据。
2. **抽象**：把可复用反馈改写为判断原则、决策顺序或质量门槛；不得把当次案例的题材、角色、时长或数量直接固化为通用规则。
3. **对齐**：抽象方向存在多种解释时，先用一句话向用户复述核心再写入；用户已明确确认时直接执行。
4. **回写**：把原则放到对应 `SKILL.md` 的真实决策点，使用最小改动，避免新建重复章节，保留工作树中无关改动。
5. **验证**：使用已有校验器检查改动；行为规则变更时，用触发反馈的原始任务和一个无关任务做决策级检查，前者必须改变错误决策，后者不得复制本次答案。仅在验收需要时运行完整任务。
6. **再迭代**：验证仍暴露同一决策缺口时，回到“定位”；同一思路失败两次即停止该修补思路并说明卡点；继续可独立完成的当前输出，不绕过批准或重复无增量尝试。

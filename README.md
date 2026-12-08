# Retry Kit

Retry 的个人工具箱：面向 Agent 的可复用 skill、个人设计语言，以及技术选型与工程约定。skill 放在 `skills/`，按职责领域分组；其余内容各占一个顶层目录。

## 目录

```text
skills/            Agent skill，按职责领域分组
  engineering/     代码质量审查
  learning/        对话中的术语学习
  media/           AIGC 图片与视频创作
  research/        联网调研
  web-design/      界面设计、文案与原型
design/            Retry 个人设计语言（不是 skill）
conventions/       技术选型与工程约定（不是 skill）
```

## Skills

### Engineering

- `find-edgecases`：审查重复、中断、超时、新旧版本并存等可达条件下，系统停在违反不变量且无法自愈的终态。
- `simplify-code`：审查并移除不改变行为的复杂度，顺带修复预期明确的 bug。
- `state-graph`：把多个参与者并发读写同一份状态的逻辑建成小模型，穷举所有执行顺序，画成白话中文状态图，标出走向违规或卡死的最短路径，并用有无保护机制的两张图对照。
- `raise-ambition`：动手前把任务抬高一层，找出真正要的结果、顶尖做法、跨领域技巧、反方攻击与不靠自我判断的验收，改写成可执行 prompt，等用户确认后再执行。
- `codex-review`：从 Claude 手动调用本机 Codex CLI 审查改动，只读运行、追问续接同一会话以节省额度，并逐条核实 Codex 的发现。

### Learning

- `name-domain-terms`：用户用自己的话描述、逼近或误用专业名词时，主动说出术语、给出一句话定义与差别，之后沿用。

### Media

以下 skill 全部只能显式调用。修改 `image-prompt`、`video-prompt` 或 `fight-prompt` 前先读 [skills/media/prompt-skill-principles.md](skills/media/prompt-skill-principles.md)。

- `film-pipeline`：按立项、故事、资产、镜头、生成装配、后期六个阶段推进 10 分钟以内 AIGC 短片或系列制作，R2V 参考生视频优先，后期用 FFmpeg 处理基础拼接、字卡与字幕。
- `image-prompt`：按主体、构图、色彩光影、材质肌理、风格美学五层编写单张图片的生成或编辑 prompt。
- `video-prompt`：按六层与模型可兑现的时间粒度编写单次生成、编辑或延长视频的 prompt，R2V 优先。
- `fight-prompt`：编写冷热兵器、拳脚、机甲、超凡法术与巨物战的视频 prompt。
- `video-edit`：把一批无序视频素材剪成一条成片，或按意见修改已有成片。
- `image-reverse`：反推参考图为复刻 prompt 或可迁移的风格规则 JSON。
- `sprite-motion`：用生图素材做游戏风动效短视频。
- `design-reference`：从 Pinterest 采样一类视觉设计，两轮评级剔除低质，对比精选与平庸的手法，产出按文字、色彩、质感、构图、概念拆解的参考页。
- `promotion-design`：设计促销物料与网站营销组件，按字与素材的组合关系、文字处理、配色、质感和概念逐层决策，输出带参数的 HTML/CSS 或分层画面描述。

### Research

- `fast-research`：按问题宽度定规模，宽问题拆 3-5 个角度并行派 worker，每个限 8-12 步、只认一手来源，停滞即取消、最多补查一轮，报告开头两句给结论并内联链接、标注冲突。

### Web Design

- `sass-ux-writing`：结合代码行为与产品形态编写或改写 SaaS 界面文案，统一术语，删去零增量废话并去除 AI 腔、营销套话与翻译腔。
- `design-md-creator`：通过逐轮访谈确定品牌立场、视觉物理层、组件动作语法、文案语调与界面分型，创建或更新 `DESIGN.md`。
- `ui-prototyping`：先改需求与动线，再用临时可交互原型比较尚未定案的 UI 方案或视觉取值；模板内置 shadcn 风格组件与 Alpine，改既有界面时以现状为基线候选。
- `sweet-mode`：Tailwind + shadcn/ui 界面规范，层级、布局、表面、字体、尺寸稳定、微交互与动效的取值、禁令、验收与扫描脚本；面向原则，作为原型定案后实现的硬约束。

### 外部 Skills（按需使用，不在本仓库手写维护）

以下能力的 source of truth 是各自上游；本仓库只记录其适用范围，不复制、改写或维护规则。

- [Vercel Web Design Guidelines](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md)：审查 UI 代码的 Web Interface Guidelines、accessibility、UX 与实现质量。
- [Emil Kowalski Skills](https://emilkowal.ski/skill)：design engineering、动画设计、动画审查与 UI library 选择。
- [Matt Pocock Skills](https://github.com/mattpocock/skills)：可组合的工程工作流，覆盖需求对齐、调试、TDD、规格与架构改进。
- [Impeccable](https://github.com/pbakaus/impeccable)：面向 AI coding agent 的设计工作流，覆盖视觉 critique、a11y / responsive audit、motion 与浏览器迭代。

## Design

`design/` 是 Retry 的个人设计语言，不是 skill。

- `DESIGN.md`：代码表达不了的设计判断，包括气质、辨识点、文案语气与颜色、字体、布局、组件的用法。
- `theme.css`：视觉取值的唯一来源，接入方式与 shadcn 组件差异写在文件头的注释与该文件内的规则里。

## Conventions

`conventions/` 记录前端、后端、目录组织、可观测性、工具链、测试与注释的约定，只写方法与原则，入口见 [conventions/README.md](conventions/README.md)。视觉取值不在这里，归 `design/`。

## 维护约定

以下约定适用于 `skills/`；`design/` 与仓库级规则见 [AGENTS.md](AGENTS.md)。

- 每个 skill 使用独立目录，位于 `skills/<领域>/<skill>/`，目录名与 `SKILL.md` 中的 `name` 一致；`name`、`display_name` 和一级标题统一使用英文。
- skill 专属的按需资料放在该 skill 的 `references/`。
- 保持 skill 职责独立，避免通过目录分层掩盖能力重叠。
- 显式调用策略按宿主配置：Claude Code 使用 `SKILL.md` 的 `disable-model-invocation: true`；Codex 使用 `agents/openai.yaml` 的 `policy.allow_implicit_invocation: false`。两者不能互相替代；修改后检查显式可调用、隐式不触发。
- 用户反馈驱动的修改遵循 [AGENTS.md](AGENTS.md) 中的反馈闭环。

## Claude Code

把 `skills/<领域>/<skill>/` 整个目录复制或链接到项目级 `.claude/skills/<skill>/` 或用户级 `~/.claude/skills/<skill>/`，领域目录不参与安装路径。带有 `disable-model-invocation: true` 的 skill 不会被 Claude 自动加载，只能由用户通过 `/skill-name` 调用。

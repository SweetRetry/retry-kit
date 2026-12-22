# Retry Kit

Retry 的个人工具箱：面向 Agent 的可复用 skill，以及技术选型与工程约定。skill 放在 `skills/`，按职责领域分组；其余内容各占一个顶层目录。

## 目录

```text
skills/            Agent skill，按职责领域分组
  engineering/     代码质量审查、Agent 就绪审计与 Web 性能
  learning/        对话中的术语学习
  media/           AIGC 图片与视频创作
  research/        联网调研
  web-design/      界面设计、文案与原型
conventions/       技术选型与工程约定（不是 skill）
global/            全局 Agent 指令的副本
```

## Skills

### Engineering

- `find-edgecases`：审查重复、中断、超时、新旧版本并存等可达条件下，系统停在违反不变量且无法自愈的终态。
- `simplify-code`：脚本量出行数、嵌套、分支、改动热点、修复次数与同改，先审流程设计，再审代码设计，排成逐步可验证、行为不变的简化步骤。
- `state-graph`：把多个参与者并发读写同一份状态的逻辑建成小模型，穷举所有执行顺序，画成白话中文状态图，标出走向违规或卡死的最短路径，并用有无保护机制的两张图对照。
- `raise-ambition`：动手前把任务抬高一层，找出真正要的结果、顶尖做法、跨领域技巧、反方攻击与不靠自我判断的验收，改写成可执行 prompt，等用户确认后再执行。
- `web-perf`：在生产构建上定基线，把不达标的 Core Web Vitals 拆到阶段定位瓶颈，从分包、依赖、压缩缓存、资源优先级与主线程中选杠杆，逐项前后对比；脚本跑 Lighthouse 中位数并按 sourcemap 把产物体积归到依赖包。
- `agent-readiness`：审计仓库能否让 Agent 不靠人盯就交付，脚本盘点会被照抄的抑制与吞错、测试依赖的被忽略夹具、回滚与修复痕迹和规则文件里的失效引用，在新 clone 里冷启动实测，按约束层级把反复出现的纠正上推进 API、类型与门禁，并以现用模型为基准给每条 Agent 规则判上推、改写、保留或删除。
- `codex-review`：从 Claude 手动调用本机 Codex CLI 审查改动，只读运行、追问续接同一会话以节省额度，并逐条核实 Codex 的发现。

### Learning

- `name-domain-terms`：用户用自己的话描述、逼近或误用专业名词时，主动说出术语、给出一句话定义与差别，之后沿用。

### Media

以下 skill 全部只能显式调用。修改 `image-prompt` 或 `video-prompt` 前先读 [skills/media/prompt-skill-principles.md](skills/media/prompt-skill-principles.md)。

- `film-pipeline`：按立项、故事、资产、镜头、生成装配、后期六个阶段推进 10 分钟以内 AIGC 短片或系列制作，R2V 参考生视频优先，后期用 FFmpeg 处理基础拼接、字卡与字幕。
- `image-prompt`：按主体、构图、色彩光影、材质肌理、风格美学五层编写单张图片的生成或编辑 prompt。
- `video-prompt`：按六层与模型可兑现的时间粒度编写单次生成、编辑或延长视频的 prompt，R2V 优先，内置冷热兵器、拳脚、机甲、超凡法术与巨物战的动作分支。
- `video-edit`：把一批无序视频素材剪成一条成片，或按意见修改已有成片。
- `image-reverse`：反推参考图为复刻 prompt 或可迁移的风格规则 JSON。
- `sprite-motion`：用生图素材做游戏风动效短视频。

### Research

- `fast-research`：按问题宽度定规模，宽问题拆 3-5 个角度并行派 worker，每个限 8-12 步、只认一手来源，停滞即取消、最多补查一轮，报告开头两句给结论并内联链接、标注冲突。

### Web Design

- `brand-system`：从品牌内核全维度定义或升级 Web 应用的视觉与体验系统（空间密度、色彩与光效、材质与质感、字体排版、形状图标、动效微交互与语气），通过可渲染品牌切片选型，沉淀为精简 `DESIGN.md` 与可执行样式 Token。
- `sass-ux-writing`：结合代码行为与产品形态编写或改写 SaaS 界面文案，统一术语，删去零增量废话并去除 AI 腔、营销套话与翻译腔。
- `design-reference`：从 Pinterest 采样一类视觉设计，两轮评级剔除低质，对比精选与平庸的手法标签和图层组合，产出按文字、色彩、质感、构图、概念拆解的参考页。
- `promotion-design`：设计促销物料与网站营销组件，按字与素材的组合关系、文字处理、配色、质感和概念逐层决策，输出带参数的 HTML/CSS 或分层画面描述。
- `ui-prototyping`：先改需求与动线，再用临时可交互原型比较尚未定案的页面或组件级 UI 方案与局部视觉参数；模板内置 shadcn 风格组件与 Alpine，改既有界面时以现状为基线候选。
- `sweet-mode`：Tailwind + shadcn/ui 通用界面工程规范，层级、布局、表面 Token、字体可读性、尺寸稳定、微交互与动效的底线、验收与扫描脚本；与品牌审美解耦，作为实现阶段的硬约束。

## Conventions

`conventions/` 记录前端、后端、目录组织、可观测性、工具链、测试、注释与 Git 的约定，只写方法与原则，入口见 [conventions/README.md](conventions/README.md)。

## 维护约定

以下约定适用于 `skills/`。仓库级规则见 [AGENTS.md](AGENTS.md)。

- 每个 skill 使用独立目录，位于 `skills/<领域>/<skill>/`，目录名与 `SKILL.md` 中的 `name` 一致；`name`、`display_name` 和一级标题统一使用英文。
- skill 专属的按需资料放在该 skill 的 `references/`。
- 保持 skill 职责独立，避免通过目录分层掩盖能力重叠。
- 显式调用策略按宿主配置：Claude Code 使用 `SKILL.md` 的 `disable-model-invocation: true`；Codex 使用 `agents/openai.yaml` 的 `policy.allow_implicit_invocation: false`。两者不能互相替代；修改后检查显式可调用、隐式不触发。
- 用户反馈驱动的修改遵循 [AGENTS.md](AGENTS.md) 中的反馈闭环。

## Claude Code

把 `skills/<领域>/<skill>/` 整个目录复制或链接到项目级 `.claude/skills/<skill>/` 或用户级 `~/.claude/skills/<skill>/`，领域目录不参与安装路径。带有 `disable-model-invocation: true` 的 skill 不会被 Claude 自动加载，只能由用户通过 `/skill-name` 调用。

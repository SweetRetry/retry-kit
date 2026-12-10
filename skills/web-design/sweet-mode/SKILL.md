---
name: sweet-mode
description: Tailwind + shadcn/ui 通用界面工程规范：层级、布局、表面 Token、字体可读性、尺寸稳定、微交互与动效的底线、验收与扫描脚本；与品牌审美解耦，编写或修改界面时作为硬约束落地。
disable-model-invocation: true
---

# Sweet Mode

`references/` 中的类名、Token、阈值与禁令都是硬约束。编写或修改界面时全部遵守。

## 1. 对齐项目锚点

`references/` 中的 `globals.css` 与 `packages/ui` 指目标项目里的对应位置。动手前先确认三处锚点：

- **样式入口与设计规范**：找到定义颜色、圆角、字号、字体族与表面配方的样式入口及项目 `DESIGN.md`（如有）。视觉风格与所有阶梯以项目定义为准，`references/` 中的 px 值只作缺省。缺少语义 Token 时，在样式入口补充，业务代码只消费语义名。
- **同类先例**：编写控件、确认流程、加载与报错反馈、空态、页头或界面文案前，先搜索项目里的同类实现并沿用。同一对象全应用只用一个名称。只有语义不同时才新增变体。
- **组件库**：找到 `packages/ui` 或 `components/ui`。圆角、表面、按压反馈等外观只在组件变体中修改，调用点只负责布局。使用下表组件前先对照基线，未达标时先改变体再写调用点。

| 组件 | 基线 |
| --- | --- |
| Button | 加载态锁宽高（`resilience.md` §1）。纯图标按钮满足热区与可访问名（`interaction.md` §1、`icon.md` §1）。按压与过渡按 `motion.md` §3–§5。 |
| Card | 边界与抬升手段按样式入口与组件变体统一，不将阴影、明度差与外框多层叠加。 |
| Skeleton | 使用 `bg-muted`。 |
| Dialog / AlertDialog / Sheet | 打开落焦与关闭回焦按 `interaction.md` §1。退出期冻结内容按 `resilience.md` §5。缓动与时长按 `motion.md` §3。 |
| Popover / DropdownMenu / Tooltip | 展开方向按 `motion.md` §4。相邻 Tooltip 即时切换按 `interaction.md` §1。菜单触发的弹窗挂在菜单外（`resilience.md` §5）。 |

## 2. 按需读取规则

新建页面、重组布局或整页审查时，先读 [hierarchy.md](references/hierarchy.md)、[layout.md](references/layout.md)、[surface.md](references/surface.md) 与 [typography.md](references/typography.md)，再按下表补读当前视图涉及的专项文件；局部修改只读改动触及的文件（含联动项，如带删除弹窗的表格同时触及字形、韧性与微交互）：

| 触及内容 | 必读文件 |
| --- | --- |
| 信息取舍、折叠浮层载体、菜单工具栏编排或整页截图验收 | [hierarchy.md](references/hierarchy.md) |
| 间距、容器宽度、12 栏网格、控件尺寸、对齐或分区边界 | [layout.md](references/layout.md) |
| 语义色与表面层级、状态展现、同心圆角或 `z-index` 层叠 | [surface.md](references/surface.md) |
| 标题与正文字阶、字重或金额、计数、时间等数字展示 | [typography.md](references/typography.md) |
| 按钮开关、表单校验、键盘焦点、Toast / 报错反馈或提交防重 | [interaction.md](references/interaction.md) |
| 过渡动画、微交互手感、浮层进退场或 `prefers-reduced-motion` | [motion.md](references/motion.md) |
| 骨架屏与保旧刷新、卡片等高、空态缺失、防溢出或退场冻结 | [resilience.md](references/resilience.md) |
| 图标与文字取舍、纯图标按钮、图标库或自绘空态 / 领域 SVG | [icon.md](references/icon.md) |

新建页面或重组信息时，写代码前先列一张**字段去留表**：

1. 列出当前场景可用的每个字段与操作，逐项判为**呈现**、**延后**或**删除**。
2. 判为呈现的条目，写出它满足 `hierarchy.md` §2 的哪一条判据。写不出的改为延后或删除。
3. 判为延后的条目，写明承载它的披露载体。
4. 按这张表定好主次与披露层次，同时标出本视图做微交互工艺的 1–2 个核心触点（`motion.md` §1–§2），再选组件和样式。

只修改当前任务触及的范围。范围外的既有违规记入交付，不顺手修改。

## 3. 打磨

新建页面或重组信息时，首次渲染后截一张图，对着这张图按以下顺序逐个维度打磨，全部改完再截一张确认。后一个维度不推翻前一个的结论。需要推翻时，退回那个维度重做。

1. **对齐轴**：检查 `layout.md` 对齐与光学对齐。
2. **间距节奏**：检查 `layout.md` 间距。
3. **标题层级**：检查 `typography.md` 字阶。
4. **正文可读性**：检查 `typography.md` 字阶、`layout.md` 宽度与 `surface.md` §2 次要文字。
5. **元数据位置**：检查 `hierarchy.md` §1 单字段单位置与 `layout.md` 对齐。

每个维度用一句话记录改了什么。没有可改处时，写出截图里支持该判断的观察。页面打不开时按 §4 记为未检查。

## 4. 验收

验收只覆盖改动触及的 reference 小节与改动影响的渲染状态，每步执行一次。只用现成可达的页面、数据与登录态。

1. **静态扫描**。运行以下命令，修复到输出为空：

   ```bash
   node <skill 目录>/scripts/ui-guardrails.js --changed <目标项目路径>
   ```

   `--changed` 只扫描相对 `HEAD` 的改动。改动已提交时传入分支起点（例如 `--changed=main`）。脚本自动跳过组件库、第三方、测试与 skill 目录。组件库外观按 §1 基线表核对。任意圆角、任意间距、内联 style 与 CSS 色值人工核对。

2. **渲染检查**。开发服务器能直接打开改动页面时，用浏览器工具在 375×812 与 1280×800 两个视口各截一张整页图。
   - 查看截图，按 `hierarchy.md` §4 逐项检验，并核对横向溢出、文字截断与同排高度。
   - 需要交互才能到达的状态，操作到位后再截图。
   - 页面要登录、要后端数据或没有浏览器工具而打不开时，渲染检查记为未检查，交付原因与没看到的状态。

3. **交互核对**。改动涉及交互或动效时，在渲染检查的同一次会话里把改动的触点操作一遍，核对 `interaction.md` §1 的键盘主流程与浮层落焦、回焦。`prefers-reduced-motion` 读代码核对。

改动触及的每个小节写一条结论并附证据。已修复的项写 `file:line` 与改法。通过的项写截图或操作记录里的观察。没执行的检查写未检查与原因。

交付内容包括：改动位置、字段去留表与打磨记录（新建页面或重组信息时）、各小节结论、扫描输出与截图路径，以及范围外的违规。

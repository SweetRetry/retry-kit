---
name: design-reference
description: 从 Pinterest 采样一类视觉设计（促销物料、包装、海报等），两轮评级剔除低质，对比精选与平庸的手法标签和图层组合，产出按文字、色彩、质感、构图、概念拆解的学习型参考页；已有素材库只需整理、或只做单张图反推时不触发。
disable-model-invocation: true
---

# Design Reference

目标是回答一个问题：这一类设计里，好作品比普通作品多做了什么。结论来自精选与平庸两组的对比，不来自对精选的单独描述。只看精选得到的是品类共性，比如促销图都有大数字和截止时间，这些不能区分好坏。

工作目录放在 scratchpad。用户要保留的结果在交付时复制到用户指定的位置，未指定时用 `~/Documents/<品类>-reference/`。

## 1. 定查询词

写 8 到 10 个英文查询词，覆盖品类的成品形态（poster、banner、social post、packaging）和常见场景词（black friday、launch、event）。

页面和界面类查询词（landing page、UI、e-commerce page）产出的多是模板与样机。促销那次的三个此类查询都没有产出精选，所以只在用户明确要研究界面时使用，并且同时补足平面形态的查询词。

完成标准是查询词清单写定。

## 2. 抓取

```bash
python3 scripts/refs.py --out <dir> fetch --per-query 70 "<q1>" "<q2>" ...
python3 scripts/refs.py --out <dir> sheets
```

`fetch` 写出 `pins.json` 和 `pins/<id>.jpg`，每张图编号为 `Q<查询序号>-<序号>`，跨查询重复的图只保留一份。`sheets` 按查询生成每张 24 格、带编号的接触表 `sheets/Q<n>_<k>.jpg`。

完成标准是每个查询都有 50 张以上缩略图，或者已经翻到结果末页。随机打开一张接触表，确认编号可读。

## 3. 两轮评级

把接触表分给 subagent 评级，每个 subagent 负责 4 张以内，评级说明见 [references/briefs.md](references/briefs.md)。第二轮换一批新的 subagent，两轮互不可见。各自的结果写入 `grades/r1_<k>.json` 和 `grades/r2_<k>.json`，然后运行：

```bash
python3 scripts/refs.py --out <dir> score
```

计分规则是 A 记 2 分，B 记 1 分，C 记 0 分，两轮相加。3 分及以上为精选，1 到 2 分为平庸。

有的评审会给整张接触表打同一个等级，这种结果无效。检查方法是看同一张接触表内的等级分布，全部相同时先打开这张表看一眼。素材确实都和品类无关时，整表判 C 有效，在结论里记下这个查询词跑偏了；否则换一个 subagent 重评。

完成标准是 `score` 输出的 missing grades 为 0。脚本还会输出精选率、两轮一致率和每个查询的精选数。促销那次的精选率是 9.6%，一致率是 77%。精选率超过 25% 时，说明评级太松，需要重评。

精选率低于 5%，或者过半查询词没有产出精选时，说明这个来源在该品类上质量不够。此时停在这一步，向用户报告精选率和每个查询词的精选数，说明来源不适合，不进入打标。暗色界面那次的精选率是 4.4%。

## 4. 手法打标

```bash
python3 scripts/refs.py --out <dir> sample
```

这一步写出 `sample.json`，内容是全部精选，加上随机抽取的平庸作品，数量约为精选的 2.4 倍。对两组图片逐张打标，标签表和打标说明见 [references/taxonomy.md](references/taxonomy.md) 和 [references/briefs.md](references/briefs.md)。打标的 subagent 不知道图片属于哪一组。结果合并为 `tags.json`，键为编号。

完成标准是 `sample.json` 里的每个编号都在 `tags.json` 中有记录。

## 5. 组合拆解

对每张精选拆解图层，看字和实物素材怎样叠在一起，说明见 [references/briefs.md](references/briefs.md)。结果合并为 `comp.json`。促销那次 71% 的精选都把字和实物素材组合在一起。纯文字的拆法只覆盖剩下的不到三成。

完成标准是每张精选都有 layers、relation 和 recipe。

## 6. 对比统计

```bash
python3 scripts/refs.py --out <dir> stats
```

输出包括两组各自的标签频率和差值，按差值排序；还有共现表，列出两组频率接近的标签在各组里最常和什么一起出现。

结论按以下规则写：

- **差值大的标签是区分好坏的手法。** 每条结论都写上两组的百分比，例如“字与主体穿插，精选 44%，平庸 23%”。
- **频率接近的标签要看共现。** 同一个手法用在不同的搭配里，效果可能完全不同。促销那次的撞色就是这样，两组占比是 21% 对 27%，但精选里的撞色有 46% 配巨字，平庸里的撞色有 43% 配平面色块。结论写成“什么条件下好看”。
- **平庸组明显更多的标签写成要避开的做法**，同样带上数字。

完成标准是差值前 10 的标签和每个频率接近的高频标签都写成了结论。

## 7. 参考页

按 [references/page.md](references/page.md) 的结构生成参考页，发布为 Artifact，再按其中的检查项逐项验证。

交付时复制以下内容：`pins/`、`elite/`（精选按编号重命名）、`sheets/`、`grades/`、`pins.json`、`tags.json`、`comp.json`、参考页源码，以及一份说明各文件用途的 README。

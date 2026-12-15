# 测量与读数

## Lighthouse

- 一次冷加载，一种设备，默认模拟节流：先不节流地加载，再用模型推算慢网慢机下的时间。它用来复现、归因和对比回归。分数权重随版本变，所以对比指标，不对比分数。
- 只比同一版本、同一预设、同一节流方式、同一台机器的结果。跑的时候机器上不开其他重负载。
- `lh.mjs` 默认真实节流（devtools），因为模拟节流对客户端渲染页面会严重低估 LCP。真实节流的离散范围偏大时，把次数加到 7 到 9 次。
- 13.x 的诊断项是 insight（`*-insight`）。`lh.mjs` 列出未通过的项，明细在 `--keep` 保存的 JSON 的 `audits['<id>'].details` 里。未通过只说明命中规则，要看明细里的耗时与字节有没有落在最大阶段上。按阶段对应着读：
  - TTFB：`document-latency-insight`（重定向、服务器响应、HTML 压缩）。
  - 加载延迟：`lcp-discovery-insight`（LCP 资源能否从 HTML 直接发现、是否被 lazy、有没有 `fetchpriority`），`network-dependency-tree-insight`（关键请求链）。
  - 加载耗时：`image-delivery-insight`、`cache-insight`、`modern-http-insight`。
  - 渲染延迟与主线程：`render-blocking-insight`、`font-display-insight`、`unused-javascript`、`legacy-javascript-insight`、`duplicated-javascript-insight`、`third-parties-insight`、`forced-reflow-insight`、`dom-size-insight`。
  - CLS：`cls-culprits-insight`。
- 量第三方脚本的代价：加 `-- --blocked-url-patterns=*第三方域名*` 再跑一组，两组的差就是它的成本。

## Trace

- Chrome DevTools MCP 可用时由你自己录：打开页面，用开始录制的工具带 reload 录一次加载，再按第 2 步的最大阶段挑对应 insight 取明细，例如 LCP 分阶段、文档延迟、渲染阻塞。工具名以当前 MCP 列出的为准。
- 不可用时请用户在 DevTools 性能面板录，导出 trace 文件交给你，或者把 Insights 侧栏的内容贴过来。
- 录制条件：CPU 用校准后的 mid-tier mobile 预设（Settings > Throttling > Calibrate），用户多为低端机时用 low-tier；网络 Slow 4G；测首访时勾选 Disable cache。
- INP：录制中做真实交互。看 Interactions 轨道里最长的那次，展开三段。长任务在 Main 轨道用 Bottom-up 找自身耗时最多的函数，定位到 `文件:行号`。
- CLS：看 Layout shifts 轨道，点开位移看移动的节点和原因。
- Network 面板：Priority 列里 LCP 图片应为 High；Initiator 链看谁发起了请求；瀑布图里的空隙说明资源被发现得晚。
- Coverage 面板：首屏结束时未执行字节占比高的 chunk 是懒加载候选。

## 现场数据

- 有足够流量的 URL 或 origin 可以用 PageSpeed Insights 或 CrUX API 查 p75，数据是 28 天滚动窗口，改动上线后要等窗口滚过去才看得到效果。按月走势看 [CrUX Vis](https://cruxvis.withgoogle.com)。
- RUM 用 `web-vitals` 的 attribution 构建上报：LCP 分阶段与 LCP 元素、INP 三段与交互目标、CLS 最大位移源。项目没有上报而用户关心 INP 时，提议加上，它是以后每次改动的证据来源。

## 读数

- 离散范围大时先找来源再比较：TTFB 自身离散大说明服务端不稳；A/B 实验、广告和推荐位每次内容不同；机器负载变化。消掉来源或固定它，再测。
- 排除测错对象：Lighthouse 每次清浏览器缓存，但服务端与 CDN 缓存会变热，第一次常是离群值；本地 preview 的压缩与缓存头和线上 CDN 不同；登录态与未登录走的是不同页面。

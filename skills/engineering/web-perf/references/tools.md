# 按问题选工具

只收 skill 自带脚本、Lighthouse 与 DevTools 做不到的事。参数随版本变，用前跑 `--help` 或读当前文档。

- **整站扫路由**：[Unlighthouse](https://unlighthouse.dev) 顺着 sitemap 与链接爬全站，按路由跑 Lighthouse，同一模板的动态路由合并采样，用来找出最差的几个路由，再交给 `lh.mjs` 精测。`npx unlighthouse --site <url>` 出报告。先确认它是否默认节流，未节流的分数偏乐观。
- **Agent 自己录 trace**：[Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) 录性能 trace，按名字取单个 insight 的明细，不必请用户手动录。它的 Lighthouse 工具不含性能类，性能只走 trace。
- **Safari、Firefox 用户占比高**：[sitespeed.io](https://www.sitespeed.io) 驱动真实的多种浏览器反复测，出逐帧录屏与 HAR。Lighthouse 只有 Chrome。
- **依赖替代**：[e18e CLI](https://github.com/e18e/cli) 的 `npx @e18e/cli analyze` 按社区维护的 module-replacements 清单，列出能换成原生 API 或更小实现的依赖。这份清单是自己写不出来的知识。
- **Next.js 路由模块**：`next analyze` 按路由区分服务端与客户端模块，能回答某个路由为什么带上了某个包。16.1 到 16.3 叫 `next experimental-analyze`，webpack 构建用 `@next/bundle-analyzer`。
- **Vite 8 与 Rolldown 的引入链**：构建时临时设 `build.rolldownOptions.devtools: { mode: 'report' }`（有 SSR 时写在 `environments.client` 下），报告写进 `node_modules/.rolldown/report/<产物目录>/`，不进部署产物。先读 `entry.md` 的索引再按需打开：`graph.md` 列出延迟某个模块能从首屏移走的保留体积，`via` 是要切断的那条引入；`packages.md` 列重复版本。`module-graph.json` 只用脚本筛，不整份读。体积是压缩前的，只用来排候选，效果以 `bundle.mjs` 与 `lh.mjs` 为准。该选项是实验性的，查完就删。不用同类的 `bundleAnalyzerPlugin`，它的 Markdown 报告有几 MB，还会写进部署目录。

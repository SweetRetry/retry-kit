# 分包与依赖

## sourcemap

体积归因靠 sourcemap。只为分析而开时用 hidden：生成 `.map`，但产物里不写 `sourceMappingURL`，浏览器拿不到。

| 打包器 | 配置 |
| --- | --- |
| Vite | `build.sourcemap: 'hidden'` |
| webpack、Rspack | `devtool: 'hidden-source-map'` |
| Next.js | `productionBrowserSourceMaps: true`，会公开 map，只在本地分析构建里开 |

- 生产环境要 map 做错误定位时，构建后上传到错误监控，再从部署产物里删掉。部署前用 `find <产物目录> -name '*.map'` 查，部署后对 `<js 地址>.map` 发请求应得到 404。
- 归因里 `[unmapped]` 占比高，说明某个插件没有传递 sourcemap。先补全 map，再相信归因。

## 读归因

对首屏 chunk 里的每个大包，按顺序问：

1. 首屏用到它吗？没用到就把引用它的组件或路由改成动态 import。在交互意图出现时预取（hover、focus、进入视口），首次点击不用等下载。
2. 是整包进来的吗？只用了几个函数却占满体积，原因通常是 barrel 文件、`import *`、CJS 包无法 tree-shake、包没有声明 `sideEffects`。改成深路径导入，或换 ESM 版本。
3. 有更轻或原生的替代吗？问题工具见 [tools.md](tools.md) 里的依赖替代。
4. 标了 DUPLICATE：用 `pnpm why <包>` 找出谁引入了旧版本，升级引入方，或用 `overrides` 统一版本。
5. `legacy-javascript-insight` 未通过：把 browserslist 或构建 target 调到用户实际使用的浏览器，删掉多余的 polyfill 与转译。
6. 大块数据（语言包、图标全集、JSON）：按需加载，只发当前语言和用到的图标。

## 分包

- 路由级拆分是框架默认，保留它。每次改分包后用 `lh.mjs` 看各路由的启动请求列表，确认没有多出 chunk。
- 手写分组只用于多数路由共用、体积大、很少变的依赖，比如框架运行时和 UI 库。它们单独成 chunk，跨部署命中缓存。应用代码每次部署都变，不和它们混在一起。
- 分组按「被哪些入口静态引用」划。只在懒加载里用的库一旦进了共享 vendor 分组，就会被拉进首屏。
- 启动请求里出现几十个几 KB 的 chunk 时，每个都付请求开销，压缩率也差。设最小 chunk 体积把它们合并，参照 Next.js granular chunking 的 20 KB 下限。
- 同一模块打进多个 chunk（`bundle.mjs` 的 Modules emitted into more than one chunk）：抽成共享 chunk，或检查动态 import 的边界是否划错。
- 配置项名称随版本变。Vite 8 起由 Rolldown 打包，`manualChunks` 已废弃，替代配置以锁定版本的官方文档为准。

# 传输与运行

## 压缩

- 先查现状：`curl -sI -H 'Accept-Encoding: zstd, br, gzip' <url>`，HTML、JS、CSS、SVG、JSON 各取一个，看 `content-encoding` 与 `vary: accept-encoding`。
- 文本资源必须压缩。图片、woff2、视频本身已压缩，不再压。
- 托管平台多数按 `Accept-Encoding` 自动压缩，响应头已经是 br 或 zstd 就不加构建插件。自管源站时，静态资源在构建时预压最高档 brotli，压缩时间只花一次。
- 动态 HTML 用低档 brotli 或 zstd，压缩耗时会计入 TTFB。
- zstd 由 Chrome 123+、Firefox 126+、Safari 26.3（仅限 26.3 及以上系统）支持。按请求头协商，其余浏览器回退 br 或 gzip。

## 缓存

- 带 hash 的资源：`Cache-Control: public, max-age=31536000, immutable`。
- HTML：`no-cache`，每次重新验证；CDN 层用 `s-maxage` 配 `stale-while-revalidate`。
- 不带 hash 的静态资源：短缓存加重新验证，能改名带 hash 就改。
- `bf-cache` 未通过时（常见原因是 `Cache-Control: no-store` 或 `unload` 监听），前进后退不能瞬时恢复页面。

## 资源优先级

- LCP 图片直接写在 HTML 里，加 `fetchpriority="high"`，不加 `loading="lazy"`。首屏以下的图片和 iframe 加 lazy。
- preload 只给发现得晚的关键资源，比如 CSS 背景做的 LCP 图和首屏字体。每多一个 preload，就多一个和 LCP 抢带宽的请求。
- preconnect 只给首屏必需的跨域源，控制在两三个以内。
- TTFB 长且平台支持 103 Early Hints 时，用它让浏览器在 HTML 生成期间先拉关键资源。

## 图片与字体

- 图片用 AVIF 或 WebP。`srcset` 与 `sizes` 让手机不下载桌面尺寸。写 `width`、`height` 或 `aspect-ratio` 预留空间。框架有图片组件或 CDN 有图片变换时用它们。
- 字体用 woff2。中文字体动辄几 MB，按 `unicode-range` 切子集，或正文用系统字体。`font-display` 用 `swap`，要零位移时用 `optional`。用 `size-adjust` 等度量覆盖让回退字体与网络字体尺寸对齐，减少 CLS。只 preload 首屏用到的那一个字重。

## 第三方脚本

- 先量代价，方法见 [measure.md](measure.md)。
- 加 `async` 或 `defer`。聊天窗、视频嵌入这类大件先放外观占位（facade），点击后再加载。统计脚本放到 load 之后。

## 主线程与 INP

- 拆长任务：在循环和多步处理之间 `await scheduler.yield()`，不支持的浏览器回退到 `setTimeout`。
- 交互先给视觉反馈，重活放到下一帧之后。
- 长列表做虚拟化。屏外的大块内容加 `content-visibility: auto`。
- 布局的读和写分开，不在循环里读 `offsetWidth` 之后马上写样式。
- hydration 太重：减少首屏需要水合的客户端组件，只让交互部分在客户端运行。
- Node SSR 的 TTFB 高：用 `node --cpu-prof` 录服务端 CPU profile，拖进 DevTools 性能面板找渲染热点；能缓存的 HTML 放 CDN；流式渲染让首字节先出去。

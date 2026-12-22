# Effects

界面是状态的函数。effect 让代码因为“状态变了”而运行，于是丢掉两个信息：谁引起的，结果归谁。竞态、闭包过期、漏清理和连锁更新都由此而来，编译和测试却常常照样通过，Agent 收不到纠错信号，还会照抄已有写法。

所以不逐个修 effect，而是守住两条：每个事实只有一个所有者，每个副作用只有一个明确的起因。业务代码不写 `useEffect`、`useLayoutEffect`、`useInsertionEffect`。

## 判断顺序

依次问，停在第一个答得上的。越靠前，剩下的状态和代码越少。

1. **这个 state 该存在吗？** 能由现有的 props、state 或缓存算出来，就删掉它，在渲染期算。选中项只存 id，不存对象副本。
2. **谁引起了这个副作用？** 说得出是哪个动作，就写进那个动作的处理函数。
3. **这个事实或生命周期归谁？** 交给所有者管理，组件只读，见下表。
4. **都不是？** 才是真正的同步，写进[同步层](#同步层)。

| 所有者 | 典型场景 | 写法 |
| --- | --- | --- |
| 服务端 | 取数、轮询 | 路由 loader 或 TanStack Query，参数进 `queryKey`，轮询用 `refetchInterval` |
| URL | 筛选、分页、当前标签 | 路由的 search params，不在 state 里留副本 |
| 父组件 | 子组件向上同步 state | state 提到父组件 |
| 组件身份 | 换了对象要清空 state | 父组件传 `key` |
| 浏览器或外部 store | 在线状态、媒体查询 | `useSyncExternalStore` |
| 长连接 | WebSocket、SSE | 在组件外建一个连接，消息写进 store 或 Query 缓存 |
| DOM 节点 | 测量、聚焦、observer、挂第三方控件 | ref 回调并返回 cleanup；回调保持同一引用，否则每次渲染都重跑 |
| 应用 | 初始化、页面浏览埋点 | 应用入口、路由事件 |

## 起因写在明处

```tsx
// 不要：submitted 是伪装成状态的动作，提交后 draft 再变就会重复下单
useEffect(() => {
  if (submitted) createOrder(draft).then((order) => navigate(order.id))
}, [submitted, draft])

// 要：提交这个动作自己带着数据
const create = useMutation({
  mutationFn: createOrder,
  onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
})
const submit = () => create.mutate(draft, { onSuccess: (order) => navigate(order.id) })
```

- 请求返回、定时器到期、推送到达也是起因，和用户动作一样走 action。
- 一个动作要改多处状态时，在同一个 action 里一次改完，不让状态之间互相触发。
- 数据一致性写在 `useMutation` 的回调里，组件卸载后仍会执行；跳转与通知写在 `mutate` 的回调里，用户离开后不再执行。
- 多步流程用带 `status` 的可辨识联合，当前状态下不合法的动作直接忽略，不用几个布尔值拼。
- 跨组件联动写成有名字的 action，不建全局事件总线。总线的订阅者和 effect 一样看不出起因。

## 竞态

竞态是多个异步写入者争同一个事实，又没人规定谁算数。去掉 effect 只减少写入者，处理函数里 `await` 之后直接写状态，慢的旧响应照样覆盖新结果。按顺序选，能不共享就不排队：

| 顺序 | 办法 | 做法 |
| --- | --- | --- |
| 1 | 不共享 | 每组参数一个 `queryKey`，各写各的缓存，`queryFn` 透传 `signal` |
| 2 | 只准一个进入 | action 开头同步检查并写入 `status`，不只靠按钮 `disabled` 或 `isPending` |
| 3 | 排队 | 都要生效的写入，`useMutation` 设相同的 `scope.id` |
| 4 | 丢弃过期结果 | 新请求中止旧请求，`await` 之后检查 `signal.aborted` 再写；推送带递增版本号，不比当前新就丢弃 |

乐观更新多了一个写入者，`onMutate` 先 `cancelQueries` 再改缓存，失败回滚，结束后 `invalidateQueries`。

```ts
let current: AbortController | undefined

export const useGeneration = create<GenerationStore>()((set) => ({
  state: { status: 'idle' },
  generate: async (prompt) => {
    current?.abort()
    const request = (current = new AbortController())
    set({ state: { status: 'running' } })
    try {
      const image = await requestImage(prompt, request.signal)
      if (!request.signal.aborted) set({ state: { status: 'done', image } })
    } catch (error) {
      if (!request.signal.aborted) set({ state: { status: 'failed', error } })
    }
  },
}))
```

以上只管一个标签页。中止请求不会撤回服务端已执行的写入，写接口仍要幂等键、唯一约束或版本号兜底，见 [backend.md](../backend.md#api-约定)。

## 同步层

`src/effects/` 是唯一能导入 effect 的目录。只收一种代码：组件存在期间，要让一个不归 React 管、又没有声明式接口的系统跟着 props 或 state 走，例如把 `zoom` 推给地图 SDK，或按间隔执行动作的定时器。

```ts
import { useEffect, useEffectEvent } from 'react'

export function useInterval(onTick: () => void, delay: number | null) {
  const tick = useEffectEvent(onTick)
  useEffect(() => {
    if (delay === null) return
    const id = setInterval(() => tick(), delay)
    return () => clearInterval(id)
  }, [delay])
}
```

- 一个文件一个 hook，一个 hook 一个外部系统，按系统命名。不收 `useMount`、`useUpdateEffect` 这类按时机命名的 hook，也不用库里的，它们只是给 effect 换名字。
- 调用方只传值和处理函数，不传依赖数组。处理函数经 `useEffectEvent` 读最新值。
- cleanup 完整撤销 setup。这里不取数，也不同步 `setState`。
- Agent 新增文件前，先说明前三问为什么都答不上，并取得人工确认。
- 业务代码不用 `oxlint-disable` 绕过，需要同步就进这一层。

## Lint

用 oxlint 现成的 `no-restricted-imports`，不写自定义规则。报错直接给出改法，Agent 据此自行改正：

```json
{
  "plugins": ["react"],
  "rules": {
    "no-restricted-imports": ["error", {
      "paths": [{
        "name": "react",
        "importNames": ["default", "useEffect", "useLayoutEffect", "useInsertionEffect"],
        "message": "依次判断：能算出来的删掉 state，在渲染期算；由某个动作引起的写进它的处理函数；取数用 TanStack Query，重置用 key，订阅用 useSyncExternalStore，绑定 DOM 用 ref 回调。都不是才用 src/effects/ 里的 hook。其他 React API 与类型用具名导入。"
      }]
    }],
    "react/set-state-in-effect": "error"
  },
  "overrides": [
    {
      "files": ["**/src/effects/**"],
      "rules": { "no-restricted-imports": "off" }
    },
    {
      "files": ["**/components/ui/**"],
      "rules": { "no-restricted-imports": "off", "react/set-state-in-effect": "off" }
    }
  ]
}
```

- 默认导入一起禁，命名空间导入会被同一条规则拦下，否则 `React.useEffect` 能绕过。
- `components/ui/` 只放 shadcn/ui 生成的文件，按第三方代码放行。生成到 `hooks/` 的 `use-mobile` 不在其内，用 `useSyncExternalStore` 订阅 `matchMedia` 重写。
- 项目已有 `no-restricted-imports` 时合并 `paths`，后一份配置会整体覆盖前一份。
- 存量多时按 [tooling.md](../tooling.md#门禁) 的棘轮收敛，用 `eslint-plugin-react-you-might-not-need-an-effect`（可作 oxlint 的 `jsPlugins`）按误用类型分类。

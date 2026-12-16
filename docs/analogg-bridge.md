# Pixkin ↔ analogg 本地桥协议 (protocol 1)

Pixkin 在本机开一个只监听 `127.0.0.1` 的 HTTP 服务。两个 app 互不依赖，各自单独运行都正常。

- analogg → Pixkin：告诉宠物有几个 agent 对话在 **waiting / error / done / idle**，以及 **summon**（长按旋钮）。宠物怎么反应由宠物自己决定。
- Pixkin → analogg：告诉 analogg **宠物长什么样（`pet`）以及当前动作（`action`）**，analogg 据此在条屏上画像素版。

## 1. 找到 Pixkin

端口默认 **47815**；被占用时依次尝试 47816 … 47824。Pixkin 启动后会把实际端口写进发现文件 `bridge.json`（退出时删除）：

| 系统 | 路径 |
| --- | --- |
| Windows | `%APPDATA%\io.github.jiayanliu.pixkin\bridge.json` |
| macOS | `~/Library/Application Support/io.github.jiayanliu.pixkin/bridge.json` |
| Linux | `~/.local/share/io.github.jiayanliu.pixkin/bridge.json` |

```json
{"app":"pixkin","protocol":1,"port":47815,"pid":12345}
```

推荐做法：读 `bridge.json` 取端口；读不到就试 47815 … 47824，用 `GET /v1/hello` 确认 `app == "pixkin"`。文件可能是上次崩溃遗留的，所以连接失败时要重新发现。

## 2. 请求规则（防网页乱戳）

- 所有路由都必须带请求头 `X-Pixkin-Client: <任意非空字符串>`，例如 `X-Pixkin-Client: analogg`。缺少 → `403`。
- 任何带 `Origin` 头的请求（即来自浏览器网页）一律 `403`。不处理 CORS 预检（`OPTIONS`）。analogg 是原生 app，不要发 `Origin`。
- `Host` 必须是 `127.0.0.1` / `localhost`（带不带端口都行）。
- 请求体 UTF-8 JSON，整个请求最大约 16 KB。读超时 2 秒。每个连接只处理一个请求（响应带 `Connection: close`）。
- 错误响应格式：`{"ok":false,"error":"..."}`；状态码：`400` JSON 不合法、`403` 校验失败、`404` 路径不存在、`405` 方法不对、`413` 请求太大。

## 3. 路由

### `GET /v1/hello`

```json
{"app":"pixkin","protocol":1,"version":"0.1.0"}
```

### `POST /v1/agents` — 推送 agent 数量

```json
{"waiting":2,"error":0,"done":1,"idle":3,"source":"analogg"}
```

- 缺的字段按 0；负数按 0；多余字段忽略；`source`（字符串）可选。
- 字段类型不是数字 / 不是 JSON 对象 → `400`。数量上限 9999。
- 成功：`200 {"ok":true}`。

宠物的反应（供参考，行为可能调整）：

| 变化 | 宠物 |
| --- | --- |
| `done` 增加 | 开心跳一下，冒 ✓ |
| `error` 增加 | 担心地抖一抖，冒 !；`error>0` 期间每约 30 秒再轻轻担心一次 |
| `waiting` 增加 | 挥手招呼，气泡显示数量；`waiting>0` 期间每约 20 秒重复，睡着也会被叫醒 |
| 全 0 | 恢复平常的行为 |

宠物拖拽中不会被打断，反应之间至少隔 1.5 秒。第一次收到数据时的 `done` 只当作基线，不触发开心。

### `POST /v1/summon` — 召唤

无需请求体（有也会被忽略）。宠物醒来、挥手并冒出 ♪。成功：`200 {"ok":true}`。

### `GET /v1/pet` — 宠物当前样子和动作

```json
{"pet":"penguin","name":"企鹅","style":"painted","action":"idle","seq":42,"updatedMs":1760000000000}
```

- `pet`：宠物 id（不含 `art-` / `v-` / `hd-` 前缀），目前的画风 `painted` 宠物有 `penguin` `bat` `pirate` `fish`。
- `name`：显示名；`style`：`painted` / `vector` / `hd` / `mono`。
- `action`：见下表。
- `seq`：每次 pet / name / style / action 有变化就加 1（Pixkin 重启后从 0 开始）。`updatedMs`：最近一次变化的 Unix 毫秒时间戳。
- Pixkin 刚启动、前端还没汇报前返回默认值（`penguin` / `idle` / `seq 0`）。

**建议轮询间隔：1 秒**（`seq` 没变就不用重画）。

## 4. action 名称

| action | 含义 |
| --- | --- |
| `idle` | 发呆、眨眼、东张西望、打哈欠、侧身、坐着、害羞 |
| `walk` | 走路 |
| `sleep` | 睡觉 |
| `happy` | 开心、吃东西、被摸、转圈、完成任务 |
| `hop` | 被拖着走、跳起、下落或受惊 |
| `call` | 挥手叫你（有对话在等你 / 被召唤） |
| `error` | 担心（有 agent 出错） |
| `listen` / `think` | analogg 自己的动作名，Pixkin 目前不会输出，收到未知值请当作 `idle` |

## 5. 推送频率与"失联"

- 数量**变化时立刻推**，并且**没变化也每 15 秒推一次**当心跳。
- Pixkin 超过 **60 秒**没收到 `/v1/agents` 就认为 analogg 不在了，丢掉旧数字、恢复平常行为（所以别只在变化时推）。
- 全 0 也要推（表示"一切平静"）。

## 6. Pixkin 没开时

连接被拒绝（connection refused）/ 超时 = Pixkin 没在运行。analogg 不要报错、不要弹窗：条屏上画**静态的蛋**，并继续低频（例如每 5 秒）重新发现；连上后再切到宠物。推送失败直接丢弃，不需要排队重发。

## 7. 手动试

```bash
node scripts/fake-analogg.mjs hello
node scripts/fake-analogg.mjs pet
node scripts/fake-analogg.mjs agents 2 0 1 3     # waiting error done idle
node scripts/fake-analogg.mjs summon
node scripts/fake-analogg.mjs demo               # 依次演示各场景
```

或者用 curl：

```bash
curl -H "X-Pixkin-Client: test" http://127.0.0.1:47815/v1/pet
curl -H "X-Pixkin-Client: test" -d '{"waiting":2}' http://127.0.0.1:47815/v1/agents
```

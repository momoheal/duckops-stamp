# TapTap H5 登录换票契约

## H5 → 游戏后端

| 项目 | 约定 |
| --- | --- |
| 请求 | `POST /api/taptap/login`，使用公网 HTTPS。云函数可使用其他路径，前端按完整 URL 配置。 |
| 前端配置 | 构建时设置 `VITE_TAPTAP_LOGIN_URL`。这个变量只放公开接口地址。 |
| 请求头 | `Content-Type: application/json`。首次登录没有现成会话，前端不发送 Cookie 或 Authorization。 |
| 请求体 | `{"code":"<tap.login 返回的 code>"}`。`code` 是必填的非空字符串，原样传递。 |
| 成功响应 | HTTP `200`，JSON `{"token":"<游戏后端签发的会话>","expiresAt":<Unix 毫秒时间戳>}`。 |
| 会话 | `token` 是非空字符串，前端把它当作不透明值。`expiresAt` 是服务器计算的未来时间，使用整数毫秒。仓库示例服务签发一小时会话，自建服务可使用自己的会话有效期。 |
| 响应头 | JSON 响应使用 `Content-Type: application/json`，包含会话的响应使用 `Cache-Control: no-store`。 |

跨域部署时，从服务端配置读取允许来源列表。收到白名单中的 `Origin` 时，预检返回 `204`，允许 `POST` 和 `Content-Type`。预检、成功及错误响应都回显这个来源，并带 `Vary: Origin`。缺少 `Origin` 或来源不在名单内时，返回 `403`，省略 `Access-Control-Allow-Origin`，请求不会进入换票流程。前端直接请求最终 HTTPS 地址，接口需要直接返回 JSON。

仓库示例服务读取 `TAPTAP_H5_ORIGINS`。每个来源填写 `https://`、主机及实际使用的非默认端口，多个来源用逗号分隔。填写时省略路径、查询串和末尾斜杠，使用精确来源。新变量未定义时会读取旧的 `TAPTAP_H5_ORIGIN`。如果显式把新变量置空，白名单为空，服务可以启动和健康检查，换票被拒绝。更新托管环境变量后重启或重新部署后端即可生效。

## 真机查找与验证 Origin

1. 用 TapTap 客户端扫码打开 H5 自测包，连接游戏页面的调试器。Android 按官方流程开启 USB 和游戏内调试、运行 `adb forward tcp:9229 tcp:9229`，从 Chrome `chrome://inspect/#devices` 找到游戏页面。iOS 在设备开启网页检查器，从 Mac Safari 的「开发」菜单选择游戏运行容器。进入游戏页面的 Console 执行 `location.origin`，记录页面来源供对照。 [TapTap 真机调试指南](https://developer.taptap.cn/minigameapidoc/dev/dev-support/debugging/)
2. 在 Network 面板启用保留日志，点击游戏内的 TapTap 登录，找到换票地址对应的 `OPTIONS`。展开 **Request Headers → Origin**，复制该请求头的完整值。这是白名单的依据，尤其应区分扫码自测容器和正式运行容器。即使白名单为空、预检返回 `403`，仍可读取收到的 `Origin`。如果宿主未开放 Network 面板，可从 HTTPS 网关或云函数入口的请求日志读 `OPTIONS` 的 `Origin`，日志只记录方法、路径、状态和 `Origin`。提供实际值即可，避免分享含临时凭证或会话的请求体、响应体或完整 HAR。
3. 将实测的有效 HTTPS 来源加入 `TAPTAP_H5_ORIGINS`，重启后端，再用同一个 H5 自测包复验。预检应返回 `204`，`Access-Control-Allow-Origin` 应与请求头一致，随后应能看到 POST。若请求头缺失或是字面值 `null`，保留拒绝策略，提供系统、TapTap 客户端版本、自测包编号及脱敏的请求头，核对宿主运行环境。上线前在正式容器复测来源，按实际使用范围收紧白名单。

填入实际地址和来源后，可从终端核对预检。`$h5Origin` 使用从请求头读到的值。

```powershell
curl.exe -i -X OPTIONS $env:VITE_TAPTAP_LOGIN_URL `
  -H "Origin: $h5Origin" `
  -H 'Access-Control-Request-Method: POST' `
  -H 'Access-Control-Request-Headers: content-type'
```

## 游戏后端 → TapTap

服务端向国内区 `GET https://cloud-miniapp.tapapis.cn/auth/v1/jscode2session` 发送下列查询参数。使用 URL 参数编码，凭证和上游请求 URL 都不要写入日志。 [TapTap 换票接口](https://developer.taptap.cn/minigameapidoc/dev/server/login/code2Session/)

| 上游参数 | 来源 |
| --- | --- |
| `appid` | 服务端环境变量中的 MiniApp ID |
| `secret` | 服务端环境变量中的 MiniApp Secret |
| `js_code` | H5 请求中的 `code` |
| `grant_type` | 固定为 `authorization_code` |

先判断上游 JSON 是否带错误码，再检查成功响应中的 `openid` 和 `session_key`。以 `openid` 识别小游戏玩家，再签发游戏自己的会话。`unionid` 在账号绑定条件满足时才返回。小游戏密钥和 `session_key` 仅供服务端使用，H5 成功响应只需 `token` 和 `expiresAt`。 [TapTap 换票接口](https://developer.taptap.cn/minigameapidoc/dev/server/login/code2Session/) · [小游戏登录态管理](https://developer.taptap.cn/minigameapidoc/dev/tutorial/open-capabilities/login-management/)

## 错误和超时

| 游戏后端 HTTP 状态 | 游戏后端响应 | 前端处理 |
| --- | --- | --- |
| `400` | `{}` | 请求缺少有效的 `code`，提示登录未完成。 |
| `401` | `{}` 或 `{"errcode":1040029}` | 凭证失效。前端根据 HTTP 状态重新调用 `tap.login`，获取新凭证后重试一次。 |
| `403`、`404`、`405`、`415` | `{}` | 来源、路由、方法或媒体类型错误，提示登录未完成。CORS 拦截时浏览器可能只报告网络错误。 |
| `429` | `{}` 或 `{"errcode":1045011}` | 调用频繁，前端根据 HTTP 状态提示稍后重试，本次停止自动重试。 |
| `500`、`502` 或 `504` | `{}` | 后端内部错误、上游不可用或超时。客户端等待约 600 毫秒，取新凭证重试一次。 |

`401`、`429` 等是游戏后端对 H5 的 HTTP 状态约定。`errcode` 可省略。TapTap 的换票文档错误码表列 `1040029`，同一页的响应示例用 `40029`，服务端 API 说明列 `1045011` 为请求频繁。示例后端识别这些返回并转换为相应 HTTP 状态，未识别的上游失败走 `502`。前端保留对旧响应的兼容，并在网络中断、CORS 拦截、请求被重定向或请求超时时取新凭证重试一次。HTTP `200` 返回空白令牌、过期时间或无效 JSON 时，前端会提示会话无效。 [TapTap 服务端错误码](https://developer.taptap.cn/minigameapidoc/dev/server/server-api/#接口错误码) · [TapTap 换票错误返回](https://developer.taptap.cn/minigameapidoc/dev/server/login/code2Session/#错误返回) · [TapTap 换票错误码表](https://developer.taptap.cn/minigameapidoc/dev/server/login/code2Session/#错误码)

- `tap.login` 传入 `timeout: 10000`（毫秒）。若宿主没有回调，前端在 11 秒时结束等待。SDK 返回失败时显示反馈，由玩家再次点击登录。文档中的 `errno` 属于 SDK 回调，和后端 JSON 的 `errcode` 分开。 [tap.login 参数和回调](https://developer.taptap.cn/minigameapidoc/dev/api/open-api/login/tap.login/)
- 一次 H5 换票请求最多等待 **10 秒**，包含读取响应体。后端访问 TapTap 的建议超时为 **8 秒**，仓库示例服务使用该值。一次自动重试重新计算超时。`code` 有效期 **5 分钟**且只能使用一次，所以客户端每次换票重试前都重新取凭证，后端也不要重放同一个 `code`。 [TapTap 登录凭证](https://developer.taptap.cn/minigameapidoc/dev/api/open-api/login/tap.login/) · [登录态管理](https://developer.taptap.cn/minigameapidoc/dev/tutorial/open-capabilities/login-management/)

## 前端调用顺序

大厅按钮调用 `loginWithTapTap()`。该函数通过 `tap.login({ timeout: 10000, success, fail })` 取凭证。成功回调中的 `code` 立即以 JSON 请求体提交给 `VITE_TAPTAP_LOGIN_URL`。收到 `token` 和 `expiresAt` 后，游戏在当前页面内存中保留会话并显示「已登录 TapTap」。返回前台时调用 `tap.checkSession`，宿主会话失效或游戏会话到期时显示重新登录入口。 [前端实现](../src/game/taptap-login.ts) · [tap.checkSession](https://developer.taptap.cn/minigameapidoc/dev/api/open-api/login/tap.checkSession/)

## 本地联调

1. 从 `three-game/` 启动 H5 开发模式。在下面命令中，`.test` 地址仅用于浏览器请求拦截。和真实后端联调时，把它换成实际 HTTPS 地址。环境变量变更后需重启 Vite 或重新构建 H5 包。

   ```powershell
   $env:VITE_TAPTAP_LOGIN_URL = 'https://duckops-login.test/api/taptap/login'
   npm run dev -- --mode taptap-h5
   ```

2. 普通浏览器没有 TapTap 宿主。要验收前端流程，可在 Playwright 中用 `page.addInitScript` 注入测试用 `globalThis.tap`，让 `login` 依次调用 `success({ code: 'local-1' })`、`success({ code: 'local-2' })`。用 `page.route` 拦截上面的 `.test` 地址，先返回 `502 {}` 或 `401 {}`，再返回 `200` 和 `{ token: 'local-session', expiresAt: Date.now() + 60000 }`。确认两次 POST 的 `code` 不同。另测 `429 {}` 有提示且不自动重试，`200` 缺少合法会话字段时显示错误。模拟跨域预检时返回上节规定的 CORS 头。
3. 后端在宿主之外可先测试非法 JSON、缺失 `code`、预检和错误映射。最终验收用真实 HTTPS 地址运行 `npm run build:taptap-h5`，在 TapTap 客户端打开 H5 自测包，使用宿主生成的全新 `code`，确认游戏显示「已登录 TapTap」。本地模拟通过只表明 H5 与约定的响应兼容。

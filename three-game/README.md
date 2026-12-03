# 鸭鸭鸭行动 3D

独立的浏览器游戏，使用 Three.js 正交相机以 45° 俯视显示战区。大厅可进入新手行动或正式战区。

## 本地启动

在本目录执行：

```powershell
npm ci
npm run dev
```

打开 [http://localhost:5174/](http://localhost:5174/)。浏览器需支持 WebGL 2。运行 `npm run typecheck` 检查类型，运行 `npm run build` 生成本项目的 `dist/`。

电脑端用 WASD 移动，鼠标瞄准，左键开火，E 搜索，Esc 暂停。触屏用左摇杆移动，右摇杆瞄准和开火。

3D 版的仓库、排行榜和语言设置从独立的浏览器存储键读取。切换域名、端口或浏览器会使用该环境下的存档。

## TapTap H5 登录

自建云函数或已有后端请按 [H5 登录换票契约](docs/taptap-login-contract.md) 实现。契约包含请求、响应、错误码、超时和本地联调。下面的部署说明适用于仓库内的 Node.js 示例服务。

用 `npm run build:taptap-h5` 生成 H5 包。构建时通过 `VITE_TAPTAP_LOGIN_URL` 指定登录服务的完整 HTTPS 地址，内置服务的路径是 `/api/taptap/login`。本地浏览器可查看大厅布局，真实授权需在 TapTap 客户端打开 H5 自测包。

换票服务可独立部署。将 `server/` 设为服务根目录，使用 Node.js 22 或更新版本运行 `npm start`。在 HTTPS 反向代理中将 `/api/taptap/login` 转发给该服务，健康检查可使用 `GET /healthz`。服务端配置以下环境变量。

- `TAPTAP_MINIAPP_ID` 和 `TAPTAP_MINIAPP_SECRET` 使用开发者后台的小游戏应用标识和密钥。小游戏换票参数 `appid` 取 MiniApp ID。
- `TAPTAP_SESSION_SIGNING_KEY` 使用服务端生成的独立高熵密钥，至少 32 字节。
- `TAPTAP_H5_ORIGINS` 是逗号分隔的 HTTPS 来源白名单，填写真机请求中读到的 `Origin`。留空时服务可启动并通过健康检查，换票请求返回 `403`。旧配置 `TAPTAP_H5_ORIGIN` 在新变量未定义时仍可使用。见 [真机查找与验证 Origin](docs/taptap-login-contract.md#真机查找与验证-origin)。
- `PORT` 使用托管平台分配的端口。TapTap 云引擎的 `LEANCLOUD_APP_PORT` 也可直接识别。本地默认 `8787`。

大厅按钮调用 `tap.login`，服务通过 `code2Session` 验证一次性凭证，返回一小时有效的游戏会话。小游戏密钥、签名密钥和 TapTap 返回的 `session_key` 均留在服务端。游戏保留当前页面的会话，重新打开页面时可以再次登录。回到前台时通过 `tap.checkSession` 检查状态。

[小游戏登录态管理](https://developer.taptap.cn/minigameapidoc/dev/tutorial/open-capabilities/login-management/) · [换票接口](https://developer.taptap.cn/minigameapidoc/dev/server/login/code2Session/) · [按钮设计规范](https://developer.taptap.cn/docs/design/)

## Android APK

Android 版用 Capacitor 将同一个 3D 网页构建放进应用，包名为 `com.duckops.extraction3d`。手机上的游戏存档保存在应用内。从本目录运行 `npm ci` 和 `npm run android:sync`，将当前网页构建同步到 Android 工程。

使用 JDK 21 和 Android SDK 36。在 Windows 上，从 `android/` 运行以下命令构建签名发布包。

```powershell
$signing = Join-Path $env:LOCALAPPDATA 'DuckOps3D/Signing/keystore.properties'
.\gradlew.bat assembleRelease "-PduckopsSigningProperties=$signing"
```

`duckopsSigningProperties` 指向仓库外的 Java properties 文件，包含 `storeFile`、`storePassword`、`keyAlias` 和 `keyPassword`。升级版本时沿用同一签名，并递增 `android/app/build.gradle` 的 `versionCode`。签名包输出为 `android/app/build/outputs/apk/release/app-release.apk`（从 3D 工程目录算起）。

## 当前范围

首个里程碑覆盖完整的新手行动。项目也包含原 TypeScript 工程的六张正式战区，其通关与视觉细节需逐图核对。冰火空军基地、Quick 的附加规则、逐图 3D 美术细化和微信构建列在 [版本基线](BASELINE.md)。

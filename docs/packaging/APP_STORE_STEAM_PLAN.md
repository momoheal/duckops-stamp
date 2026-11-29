# 鸭鸭鸭行动 3D · App Store 与 Steam 打包计划

## 仓库基线

| 入口 | 当前可运行内容 | 构建和资源 |
| --- | --- | --- |
| 根目录 `鸭鸭鸭行动-3D版.html` | 浏览器直接打开的 3D 单文件 | 与审计时的 `three-game/dist/index.html` 相同，SHA-256 为 `4DF1676B00781989FF799962034D733B8DCF87A6831A36E2CDB93D379C16841B` |
| `three-game/` | React、Vite、Three.js 3D 项目，运行时需 WebGL 2 | `npm run build` 产出中文单文件，`npm run build:en` 产出英文单文件。CSS、JavaScript 和游戏美术内联，音效与音乐在运行时合成。编译依赖仓库内的隐私页原始文档。 |
| 根目录项目 | React、Vite 2D 版 | 根目录 `npm run build` 产出 `dist/index.html`，并从 `public/` 复制资源（当前有 11 个 MP3）。根目录 `index.html` 是源码入口。 |
| `three-game/android/` | 已有 Capacitor 8 Android 壳 | 现用包名 `com.duckops.extraction3d`，已有 Android 签名流程。本任务的 iOS 壳在独立目录。 |
| `minigame-opt/`、`optimized/` | 现有小游戏与优化版构建 | 各有独立入口，沿用当前构建路径。 |

工作环境为 Windows x64、Node 24.19.0、npm 11.17.0。工作分支为 `main`，审计开始时有 33 条已修改或未追踪记录，包含多轮游戏和文档改动。打包以工作区中的 3D 源码为准，不要求先提交。分发基线选用 3D 版，网页、Steam 和 iOS 的存档各自位于本地容器，默认互不迁移。仓库现有版权声明应随分发产物保留。

复审时 `main` 与 `origin/main` 指向 `42215e4`，Git 状态中只有未追踪的 `docs/packaging/`、`packaging/` 和 `scripts/`。根目录 3D 单文件与 `three-game/dist/index.html` 的 SHA-256 仍与上表一致，本轮重新构建的 Steam 中文 Web 载荷也得到相同校验值。根工程 2D 构建使用独立的 `dist/` 与音乐资源，已通过本地 HTTP 和 Chrome 验证大厅及 11 个音乐资源请求。

## 渠道与产物

| 渠道 | 推荐路线 | 提交前提与包格式 |
| --- | --- | --- |
| Steam · Windows x64 | Electron 本地游戏窗口与 SteamPipe 单一 Windows depot | Steamworks 合作伙伴入驻，填写税务、收款资料，完成 Steam Direct 费用并取得 AppID 和 DepotID。将解包目录作为 SteamPipe 内容，启动项为 `DuckOps3D.exe`。ZIP 用于本地验收和交接，Steam 安装由客户端完成。 |
| App Store · iPhone / iPad | Capacitor 8.6 + Swift Package Manager，离线加载 3D 单文件 | 在 macOS 上使用符合 App Store Connect 当期要求的 Xcode/SDK。创建 Apple Developer Program 团队与 App Store Connect 记录，注册 Bundle ID。使用 Apple Distribution 和对应的分发描述文件，或由 Xcode 自动管理。归档为 `.xcarchive`，导出 App Store 分发 `.ipa`。 |
| Mac App Store · Apple Silicon | 由同一个 iOS/iPadOS App 在 App Store Connect 开启 Apple Silicon Mac 可用性，先测试触屏替代、键鼠和窗口缩放 | 此路径沿用 iOS 构建，不单独产出 macOS `.pkg`，也不覆盖 Intel Mac。发布前根据 Mac 真机验证保留或关闭该渠道。 |
| 原生 Mac App Store · 后续 | 若需要独立 macOS 产品，再增加 Electron MAS 构建和 App Sandbox 配置 | 原生 MAS 需独立 QA，发布使用对应的 macOS 标识和描述文件、Apple Distribution 与 Mac Installer Distribution 签名及 `.pkg`。当前渠道优先复用 iOS 兼容发布。 |

Apple Developer Program 标价为每年 99 美元或当地货币价格。当前 iOS 工作流以 Xcode 26 / iOS 26 SDK 起步，正式提交前应复核最低要求与下一次生效日期。Apple 的最低功能审核仍适用于本地打包游戏，准备离线玩法、触控与完整流程供审核。 [Apple 会员](https://developer.apple.com/programs/whats-included/) · [上传构建](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/) · [SDK 要求](https://developer.apple.com/news/upcoming-requirements/) · [审核准则](https://developer.apple.com/app-store/review/guidelines/)

Steam Direct 通常每应用 100 美元。首批发布需规划首次支付后至少 30 天和公开 Coming Soon 页面至少两周，以及商店页面与构建审核。Windows 签名作为独立分发信誉措施，SteamPipe 的安装内容可先用未签名 EXE 做本地及内部测试。Steamworks SDK 的 SteamPipe 工具用于上传，成就、Steam Cloud、Overlay 等运行时功能可后续接入。 [Steam 入驻](https://partner.steamgames.com/doc/gettingstarted/onboarding) · [SteamPipe](https://partner.steamgames.com/doc/sdk/uploading) · [Steamworks SDK](https://partner.steamgames.com/doc/sdk)

在 Apple Silicon 上运行 iOS 版的开关与原生 MAS 证书路径分开验证。 [Apple Silicon 可用性](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/manage-availability-of-iphone-and-ipad-apps-on-macs-with-apple-silicon/) · [Electron MAS 签名](https://www.electronjs.org/docs/latest/tutorial/mac-app-store-submission-guide) · [App Store 描述文件](https://developer.apple.com/help/account/provisioning-profiles/create-an-app-store-provisioning-profile/)

## 前置条件与发布缺口

| 项目 | 需要谁处理 | 状态 |
| --- | --- | --- |
| Apple Developer Program、Team ID、最终 Bundle ID、App Store Connect 应用记录 | 用户或发布负责人 | 待提供。现有 Bundle ID 是构建基线，需确认它在发布团队下可用。 |
| macOS/Xcode 主机或 macOS CI、iPhone/iPad 与 Apple Silicon Mac QA | 发布环境 | 本机是 Windows。macOS 编译、签名、归档与真机验证待执行。 |
| Apple Distribution 证书、描述文件或自动签名权限 | 用户或发布负责人 | 待配置在 macOS 钥匙串或 CI Secret。无需向聊天、仓库或脚本提交私钥。 |
| Apple 隐私/支持 URL、问卷和年龄评级 | 用户或发布负责人 | 可复用 `docs/appstore/` 草稿，先替换主体和联系方式，再验证公共 HTTPS 地址。按最终 SDK 与依赖核对隐私清单、数据披露和出口合规。 |
| Steamworks 入驻、AppID、DepotID、上传权限与 Steam Guard | 用户或发布负责人 | 待提供。先用 SteamPipe Preview 验证映射，再由负责人决定上传与发布分支。 |
| Windows 签名与干净机器验证 | 发布负责人或测试人员 | Authenticode 为可选的独立分发签名；签名证书未提供。需在不同 GPU 和干净 Windows 环境复核。 |
| 两端商店图、正式设备截图、语言与标题确认 | 发布、设计 | 现有图标和截图可作为起点。交付尺寸见素材清单，正式截图从目标安装包采集。 |
| 第三方依赖和美术、音频、商标发布权核对 | 发布负责人 | 审计时确认工程使用第三方运行时依赖并包含自有版权声明。公开发布前补齐许可与素材权利复核。 |

## 里程碑

1. 固定本地可复现基线。审计依赖与产物、建立独立壳、生成图标、锁定依赖。
2. 完成 Windows 安装内容和离线冒烟测试，准备 SteamPipe VDF。Apple 侧生成并同步 Xcode 工程。
3. 在 macOS 编译未签名模拟器构建，实测 iPhone/iPad 和 Apple Silicon，再生成已签名的 TestFlight IPA。Steam 在获授权后做内部 depot 安装和更新验证。
4. 更新素材、隐私/支持、商店文案、年龄评级和平台问卷，由发布负责人提交审核并安排发行。

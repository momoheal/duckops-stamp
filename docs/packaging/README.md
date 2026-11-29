# 本地打包与交接

发布基线使用 `three-game`。建议使用 Node 24 和 npm。默认从当前源文件快照和锁文件构建网页载荷，临时构建有自己的 `node_modules`。生成文件集中于 `packaging/dist/`，源码工程与现有单文件无需覆盖。

## Windows x64 和 SteamPipe

在仓库根目录运行。

```powershell
& ./scripts/build-steam.ps1
# 若只核对已有的三维 dist，可跳过网页重建
& ./scripts/build-steam.ps1 -ReuseDist
# 获得真实 ID 后生成可用的 Preview 配置
& ./scripts/build-steam.ps1 -AppId $env:STEAM_APP_ID -DepotId $env:STEAM_WINDOWS_DEPOT_ID
```

可指定 `-Locale en` 或 `-SkipZip`。运行 `packaging/dist/steam/DuckOps3D-win32-x64/DuckOps3D.exe` 可直接验收。分发时保留整个目录。F11 切换全屏。Steam 发行使用这个目录作为 Windows x64 depot，从 Steamworks 设置同名 EXE 启动项。

将 Valve 后台下载的 Steamworks SDK 解压到仓库外。在 SDK 的 `tools/ContentBuilder` 工具链中，将生成的 `app_build.vdf` 绝对路径传给 SteamCMD 的 `+run_app_build`。两份 VDF 必须与其生成位置的相对目录结构一起保留。模板默认 `Preview=1`，先检查内容和映射，确认后由有权限的发布负责人将配置用于内部的实际上传测试。发布构建中不放测试用 `steam_appid.txt`，也不内置账号或 SDK 运行时 DLL。成就与 Cloud 待取得 AppID 后独立接入。 [SteamPipe 手册](https://partner.steamgames.com/doc/sdk/uploading)

Electron 用本地、自定义安全源离线加载 HTML。渲染进程没有 Node 或通用 IPC 入口，弹窗与外部导航被禁用。安装后的本地存档属于 Electron 用户数据目录，跨版本使用同名应用时保留。

## iOS 和 Apple Silicon Mac

Windows 或 macOS 上生成、刷新 iOS 工程与离线资源。

```sh
node scripts/prepare-appstore.mjs en --source-zip
```

脚本默认使用英文构建，可传 `zh`。Xcode 工程在 `packaging/apple/ios/App/App.xcodeproj`。当前 iPhone/iPad 壳使用 Capacitor 与 SPM，Bundle ID 为 `com.duckops.extraction3d`。最终身份需与 Apple 上的应用记录和团队一致。静态项目交接 ZIP 含同步后的 `ios/` 目录，签名构建应在完整仓库内运行下列脚本。

在 macOS 上选好符合 App Store Connect 当前要求的 Xcode，先构建无签名模拟器 App。

```sh
bash scripts/build-appstore.sh simulator en
```

真机 QA 后，从配置好签名钥匙串和 Apple 团队的 macOS 环境运行归档与 IPA 导出。

```sh
export APPLE_TEAM_ID='<configured team ID>'
export APP_BUILD_NUMBER=1
export APP_VERSION=0.1.0
bash scripts/build-appstore.sh archive en
```

脚本只做本地归档和导出。它依靠 Xcode 的自动签名与已登录团队。IPA 和归档位于 `packaging/dist/apple/`，测试和上传由发布负责人执行。发布前核对 iPhone/iPad 的 WebGL 2、性能、触控、离线与本地存档。Apple Silicon Mac 可用性另做验证后由 App Store Connect 控制。独立的原生 Mac App Store 包属于后续渠道。 [Capacitor iOS](https://capacitorjs.com/docs/ios) · [Apple 发布准备](https://developer.apple.com/app-store/submitting/)

状态和已产出文件见 [构建产物清单](BUILD_MANIFEST.md)，账号和发布依赖见 [发布计划](APP_STORE_STEAM_PLAN.md)。

## 本地交付校验

生成 Windows ZIP 和 iOS 源码 ZIP 后，在仓库根目录用 Python 3.11 或更新版本运行。

```sh
python scripts/verify-store-packages.py
```

脚本检查 ZIP 完整性与内容、Windows EXE 架构和 SteamPipe Preview 路径、iOS 工程与离线资源，并输出两个交接包的 SHA-256。每次重建后用输出刷新清单。SteamCMD 安装验证和 Xcode 签名验证各自在目标环境执行。

# 构建产物清单

路径相对于仓库根目录。构建产物位于被 Git 忽略的 `packaging/dist/`，可从锁定的依赖和构建脚本重建。

| 批次 | 文件或目录 | 用途 | 状态 |
| --- | --- | --- | --- |
| 1 | `鸭鸭鸭行动-3D版.html`、`three-game/dist/index.html` | 当前 3D 单文件构建基线 | 审计时两者 SHA-256 一致，2,913,063 字节 |
| 1 | `dist/index.html`、`dist/music/` | 根工程 2D 构建基线 | 审计时 HTML 1,588,628 字节，目录含 11 个 MP3 |
| 1 | `three-game/dist-en/index.html` | 既有英文 3D 网页产物 | 审计时 2,344,841 字节，发布应从当前源重建 |
| 1 | `docs/packaging/APP_STORE_STEAM_PLAN.md` | 渠道路线、前提和里程碑 | 已写盘 |
| 1 | `packaging/steam/package.json`、`packaging/apple/package.json` | 独立 Electron 与 Capacitor 工具链 | 已写盘 |
| 2 | `scripts/build-steam.ps1`、`scripts/stage-release-web.mjs`、`packaging/steam/main.cjs` 与锁文件 | 快照构建 3D，生成 Windows x64 离线 EXE 和 SteamPipe 内容 | 源码、脚本与锁文件已写盘 |
| 2 | `packaging/steam/steam-pipe/*.vdf.in` | Steamworks SDK ContentBuilder 的 App/Depot 预览模板 | 已写盘。正式 ID、账号与 SDK 检查待发布环境 |
| 2 | `scripts/export-store-icons.py`、`packaging/assets/`、`docs/packaging/ASSETS.md` | 多尺寸 Windows/client 图标及两端素材交接表 | 已生成 |
| 3 | `scripts/prepare-appstore.mjs`、`scripts/build-appstore.sh`、`packaging/apple/capacitor.config.json` 与锁文件 | 同步 Web 载荷，或在 macOS 上编译/签名归档 | Windows 准备流程已跑通。Xcode 执行待 macOS |
| 3 | `packaging/apple/ios/App/App.xcodeproj`、`CapApp-SPM/` 与 App 图标、启动页 | iPhone/iPad Xcode 工程，使用 Capacitor 8.6.0 | 已生成并同步 |
| 3 | `packaging/dist/apple/DuckOps3D-iOS-source.zip` | 含当前英文 Web 载荷的 iOS 原生源码交接件 | 已生成，2,425,738 字节 |
| 3 | `docs/packaging/README.md` | 复现、安装验收与签名交接命令 | 已写盘 |
| 4 | `packaging/dist/steam/DuckOps3D-win32-x64/` | Windows x64 Steam depot，入口 `DuckOps3D.exe` | 已从锁文件重建并实测，可本地运行，未签名 |
| 4 | `packaging/dist/steam/DuckOps3D-win32-x64.zip` 和 `.zip.sha256` | Windows 安装内容交接、完整性校验 | 已生成并验证 ZIP 内容，160,313,002 字节 |
| 4 | `packaging/dist/steam/steam-pipe/*.vdf.in` | Windows 构建旁的 SteamPipe 配置模板 | 已生成。须填入真实 AppID 和 DepotID 后用 SteamCMD Preview 验证 |
| 4 | `packaging/dist/steam/smoke-range.png` | Windows EXE 离线进入靶场的截图 | 已生成，位于 Steam depot 目录之外 |
| 4 | `scripts/prepare-appstore.mjs --source-zip` | 可重复生成 iOS 交接 ZIP | 已在 Windows 实际执行并验证，归档含 Xcode 工程、离线 HTML、图标与版权声明 |
| 5 | `scripts/verify-store-packages.py`、`docs/packaging/README.md` | 使用 Python 标准库校验可分发文件、SteamPipe 模板和源工程载荷 | 已写盘，对本批重建产物校验通过 |
| 5 | `packaging/dist/steam/DuckOps3D-win32-x64.zip`、`packaging/dist/apple/DuckOps3D-iOS-source.zip` | 从当前源码重新生成两端交接包 | 两包均已刷新并验证，当前校验值如下 |
| 5 | `packaging/dist/steam/smoke-range.png`、现有根工程 `dist/` | 复测实际 Windows EXE，并核对独立 2D 发布物 | EXE 离线大厅、靶场与本地存档通过。2D 大厅和 11 个音乐资源请求通过 |

## 产物校验

| 文件名 | SHA-256 |
| --- | --- |
| `DuckOps3D-win32-x64.zip` | `03fd6b73a60a606739f455031dbf1078e02a1918867cebde775c3c082614df24` |
| `DuckOps3D-iOS-source.zip` | `2d96268e757a5d01ca91a1d539939d1820dfd51fd251c5c8dc0d76885f1adcfb` |

- Windows x64 从实际打包的 EXE 测试。离线打开大厅、进入靶场、增加敌人、本地存档跨刷新保留，以及渲染进程的 Node 隔离均通过。测试使用本机软件渲染，其他 GPU、Steam 客户端 depot 安装与更新待验收。
- 3D 源工程 `npm run typecheck` 通过，中文和英文均完成独立 Vite 构建。原有 2D、3D 网页发布产物保持原样。
- iOS ZIP 内容和完整性已验证，Xcode 原生编译、签名、IPA、TestFlight 与 Apple Silicon 兼容性待 macOS 环境。SteamPipe Preview 与上传待真实发布 ID 和权限。当前无商店上传记录。

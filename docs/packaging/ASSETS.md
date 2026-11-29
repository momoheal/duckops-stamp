# 分发素材清单

## 已生成

| 素材 | 规格 | 来源及用途 |
| --- | --- | --- |
| `docs/appstore/app-icon-1024.png` | 1024×1024 RGB PNG，实底 | 仓库的图标主稿，构建时复制到 iOS AppIcon 资产集。 |
| `packaging/assets/duckops.ico` | 16、24、32、48、64、128、256 px | 从主稿生成，用于 EXE 图标。 |
| `packaging/assets/steam-icon-256.png`、`steam-icon-512.png` | 256×256、512×512，RGB PNG | Steam 客户端图标候选和 Electron 窗口图标。256 px 版也用于 iOS 启动画面。 |
| `docs/appstore/screenshots/` | 2556×1179 或 1179×2556 | 现有构图参考，正式提交使用目标设备的当前构建重截。 |

`python scripts/export-store-icons.py` 用 Pillow 从同一主稿重建 Windows/client 图标。iOS 在 Windows 上同步了图标及资产目录，尚需用 Xcode 编译检查。

## 发布前补齐

| 渠道 | 素材 | 尺寸与交付要求 |
| --- | --- | --- |
| App Store | iPhone 游戏截图 | 以 App Store Connect 当前必填设备槽为准。现有大屏候选规格包括横屏 2556×1179、2622×1206，各设备槽最多 10 张。 |
| App Store | iPad 13 英寸游戏截图 | iPad 目标已启用，准备对应设备的原生截图，例如横屏 2752×2064。 |
| Steam 商店 | Header / Small / Main / Vertical | 920×430、462×174、1232×706、748×896。使用游戏主视觉和可辨认的游戏标题。 |
| Steam 商店 | 游戏截图 | 至少 5 张，优先从 Windows 程序采集 1920×1080 或更高的 16:9 实机画面。 |
| Steam 库 | Library Capsule / Header | 600×900、920×430。 |
| Steam 库 | Hero / Logo | 3840×1240 纯画面，另有透明 PNG 标识，宽 1280 px 或高 720 px。 |

Apple 截图尺寸会随设备槽和 SDK 更新。Steam 图标与商店胶囊属于不同资产，尺寸一致的 Header 也应在对应字段确认。 [Apple 截图规格](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) · [Steam 商店图](https://partner.steamgames.com/doc/store/assets/standard) · [Steam 库素材](https://partner.steamgames.com/doc/store/assets/libraryassets) · [Steam 客户端图标](https://partner.steamgames.com/doc/store/assets/community)

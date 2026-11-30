# 鸭鸭鸭行动 3D —— 微信小游戏工程

Three.js 版《鸭鸭鸭行动》的微信小游戏构建产物。用微信开发者工具直接**导入本目录**即可运行（appid 已填好 `wxfa61141e3915d930`）。

## 目录结构

```
three-game/minigame/
├── game.js              # 构建产物（IIFE 单文件，~1.38MB，含 Three.js 与全部内联图标）
├── game.json            # 小游戏配置：横屏 landscape、不显示状态栏
├── project.config.json  # 开发者工具项目配置（compileType=game，appid 已填）
└── README.md
```

源码不在本目录里，在 `three-game/src/minigame/`（适配层 + 入口 + Canvas UI），游戏核心复用 `three-game/src/game/`，与网页版完全同一套代码。

## 构建与类型检查（在 three-game/ 目录下）

```
npm run build:minigame     # 产出 minigame/game.js（vite --config vite.config.minigame.ts）
npm run typecheck:minigame # tsc --noEmit（含 src/minigame）
```

注意 `vite.config.minigame.ts` 里 `emptyOutDir: false`——game.json 与 game.js 同目录，不能被构建清空。

## 导入步骤

1. 微信开发者工具 → 项目 → 导入 → 目录选 `three-game/minigame/`
2. AppID 会自动读到 `wxfa61141e3915d930`（用户已认证的正式 appid，替换其上旧版本）
3. 编译运行。工具版本建议 ≥ 1.06.2xxx，基础库 ≥ 3.0
4. 真机预览：工具栏「预览」扫码

## 当前实现范围（最小可玩闭环）

- **菜单**：Canvas 自绘，标题 + 配装三选（跑刀/突击/重装，资金不足自动降级）+ 开始行动 + 教学训练 + 选择战区 + 操作说明 + 声音开关 + 余额显示。背景跑 3D 演示局。
- **战区选择**：列出 map.ts 全部 7 个战局地图（vehicleRange 载具试验场走教学场通道，也从菜单进——选它再点开始行动即进入试玩场）。锁定的图按 `requiredExtracts` 灰显并提示解锁条件。
- **一局完整战局**：进场 → 触屏双摇杆（左移右瞄，拉满开火）→ 搜刮/战斗 → 撤离或阵亡/超时 MIA。HUD（血条/弹药/背包/小地图/虚拟按键）由 render.ts 的 overlay 模式绘制，暂停按钮在右上角小地图旁，已避开右上角胶囊区域。
- **结算页**：Canvas 自绘（存活时间/击杀/带出物资/得分/余额/新纪录提示）→ 再来一局 / 返回菜单。
- **暂停**：点暂停按钮或切后台自动暂停；继续 / 重开 / 退出。
- **存档**：走 storage.ts（localStorage shim → wx.setStorageSync），资金、撤离次数、战绩、仓库物资返还规则与网页版 App.tsx 完全一致。
- **音频**：Sfx/Music 全运行时合成（WebAudio shim → wx.createWebAudioContext），无 mp3 资源依赖。

## 未实现（留待下一版）

- React 大厅深度系统：军械库、武器博物馆、仓库管理、三套配装 UI、角色选择、天赋升级
- 激励视频广告（复活/金币）、开放数据域排行榜、分享卡片
- 菜单只保留必要入口，避免死路；仓库物资在撤离后照常返还到存档（下版 UI 直接可用）

## overlay 技术选型说明

小游戏只有一张上屏 canvas，不能像网页版那样叠两张 DOM canvas：

1. 第 1 张 `wx.createCanvas()` 上屏，交给 Three.js（`WorldRenderer3D`，WebGL2）
2. 第 2 张 `wx.createCanvas()` 是离屏 canvas，2D context，承载 `Renderer(canvas, true)` 的 HUD overlay 与菜单 UI
3. 每帧把离屏 canvas 作为 `THREE.CanvasTexture`，用同一个 WebGL 上下文以正交相机 fullscreen quad 叠加渲染（`autoClear=false` 一次性 pass）。代价是每帧一次全屏纹理上传，中端机可接受；若后续掉帧，可改为只在上屏 canvas 上跑 2D、3D 降级为逐帧 drawImage（不推荐）或拆分 HUD 局部刷新。

## 已知限制与风险（需真机验证）

1. **Three.js r187 要求 WebGL2**。开发者工具和安卓微信基本都支持；iOS 微信在较新版本（8.0.40+）才支持 WebGL2，老版本微信会初始化失败——目前失败时白屏（未做 2D 降级，下一版可加 try/catch fallback）。**务必真机预览验证 iOS**。
2. `weaponIconDataUrl` 是 SVG data URL，微信 Image 不支持 SVG → 武器图标自动回退为 emoji 占位（render.ts 原生降级路径），属预期表现。
3. `complete` / `naturalWidth` 属性在部分基础库版本的 wx.createImage 上可能缺失 → 图标回退 emoji，不影响功能。
4. `requestAnimationFrame` 使用小游戏原生实现（比 setTimeout 稳定）。
5. 横屏锁定 landscape；左上/右上角安全区（胶囊按钮）未做精细化避让，暂停按钮位置已避开胶囊正下方区域，真机如有遮挡再微调 touchLayout。
6. 每帧全屏 HUD 纹理上传有一定开销，低端安卓机如掉帧，render.ts 自带画质自适应（quality 降档）会缓解。

## 浏览器 API 泄漏排查结论

`src/game/` 全量 grep 过：`document/window/navigator/matchMedia/localStorage/Image` 的使用点全部由 `src/minigame/adapter.ts` 的 shim 覆盖（含 three 需要的 `createElementNS`、`navigator.userAgent`、canvas 事件监听）。构建产物 grep 无 `import.meta`、无外链 URL（仅剩 w3.org 命名空间字符串与注释性 URL，无网络请求）。

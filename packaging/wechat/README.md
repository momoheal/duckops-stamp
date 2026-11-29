# 《鸭鸭鸭行动》3D 版微信小游戏准备

本目录面向 [three-game](../../three-game/) 的微信小游戏发行。当前提供横屏和导入配置模板、迁移评估与工序。缺少可运行的 `game.js`、平台适配层和构建脚本，当前无法导入运行或上传。两端概览见 [小程序与 TapTap 打包准备](../../docs/release/05-小程序与TapTap打包准备.md)。

## 技术评估

**现有网页产物无法直接接入，部分源码有条件可移植。** 3D 网页入口用 `ReactDOM.createRoot` 和浏览器 DOM，Vite 与 `vite-plugin-singlefile` 输出单文件 `three-game/dist/index.html`。微信小游戏启动的是 `game.js`，运行时缺少浏览器 DOM，改扩展名或解包 HTML 都无法补齐依赖。适配层可以承接画布、事件和平台 API，React DOM 菜单与 CSS 界面仍要迁移。可先移植游戏规则、地图数据及可复用的 Three.js 场景逻辑，由小游戏上屏 Canvas 渲染。 [腾讯云开发者社区的微信小游戏运行环境与 Adapter 说明](https://developer.cloud.tencent.com/article/1160763)

- [ ] **渲染。** 当前 Three.js 声明为 `^0.187.0`，`WebGLRenderer` 要求 WebGL 2。先用官方示例工程验证 `wx.createCanvas()` 得到的上屏画布以及真实 WebGL 2 上下文，跑通目标版本 Three.js 的场景、纹理、重绘和上下文丢失恢复。目标 iOS/Android 客户端若无法提供 WebGL 2，现有渲染器无法在该范围直接运行，需要调整支持范围或改造渲染方案。 [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)
- [ ] **画布与界面。** [GameView.tsx](../../three-game/src/components/GameView.tsx) 使用 WebGL 场景和 2D HUD 两张叠放画布，[render.ts](../../three-game/src/game/render.ts) 与 [terrain3d.ts](../../three-game/src/game/terrain3d.ts) 还会创建 2D 画布。将 HUD 在离屏画布绘制后合成到上屏 WebGL，或改为 WebGL 绘制；把进入关卡、暂停和结算等必要 React DOM 页面迁为画布 UI，再补军械库等页面和预览。适配横屏、安全区、像素比和画布尺寸。
- [ ] **帧循环、输入与生命周期。** 将 `requestAnimationFrame` 和取消调度接到小游戏可用的帧接口，将触摸事件归一化为游戏动作，覆盖多点触控与取消。重新映射有支持的键盘输入，将依赖浏览器事件的控制改为可触控完成。用 `wx.onHide` / `wx.onShow` 处理暂停、清理输入及恢复，避免回前台重复启动帧循环。
- [ ] **存档与音频。** [游戏存档](../../three-game/src/game/storage.ts) 和 [语言偏好](../../three-game/src/i18n.ts) 目前使用 `localStorage`，接入 `wx.getStorageSync` / `wx.setStorageSync` 并验证空存档、旧格式和失败处理。音效和程序化配乐当前依赖浏览器 `AudioContext`，验证平台 WebAudio 能力及节点支持，必要时导出音频资源并改用小游戏音频 API。
- [ ] **激励广告。** 2D 版在 [config.ts](../../src/minigame/config.ts) 定义广告位与奖励参数，在 [ads.ts](../../src/minigame/ads.ts) 调用 `wx.createRewardedVideoAd`。3D 版尚无激励广告入口和接口。若发行版启用广告，需开通并配置该 AppID 的真实广告位，补奖励流程、完整播放才发奖、提前关闭及加载失败处理，并更新隐私披露。

## 前置条件与当前状态

- 从微信公众平台确认将承载 3D 版的真实小游戏 AppID、主体、开发成员和上传权限。2D 版按项目交接信息处于备案审核中，3D 版计划使用哪个 AppID、能否沿用备案及是否须变更申报，均待按实际主体、游戏名、内容和后台状态核对。
- 准备微信开发者工具、可用的目标基础库及 iOS/Android 微信真机。提审前核对小游戏备案及适用的资质、隐私保护指引、商店素材与审核状态；若涉及广告或内购，按实际发行模式核对附加条件。 [微信公众平台](https://mp.weixin.qq.com/) · [现有微信提审自查材料](../../docs/wechat/05-提审前自查清单.md)

## 后续构建与导入

1. 用开发者工具的新建小游戏示例完成 WebGL 2 小样验证。通过后，给 3D 源码建立以小游戏入口启动的独立 JS 构建目标，导出到本目录的 `dist/`，根目录生成 `game.js`，资源随需要单独输出。此步骤待实现，当前的网页构建命令只生成 HTML。
2. 将本目录的 `game.json` 和 `project.config.json` 复制到 `dist/`。在输出副本中，将 `appid` 的 `REPLACE_WITH_WECHAT_MINIGAME_APPID` 替换成确认后的真实 AppID，保持 `compileType: "game"` 与横屏设置。基础库版本以工具选定并在真机验证为准。
3. 在微信开发者工具选择「小游戏」，导入包含 `game.js` 和两份配置的 `packaging/wechat/dist/`。先预览，再在 iOS/Android 真机验证横屏、触控、音频、前后台切换、一次完整撤离结算和重启后的存档。检查首包、资源体积和工具预检，有必要再配置分包。
4. 用有权限的开发者账号上传开发版本。确认版本与备案、隐私说明及商店素材一致后，在后台提交审核。

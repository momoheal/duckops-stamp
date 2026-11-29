# 《鸭鸭鸭行动》3D 版 TapTap 小游戏准备

本目录对应 [three-game](../../three-game/) 的普通 Tap 小游戏包体，沿用 [00-跨平台发行准备](../../docs/release/00-跨平台发行准备.md#taptap) 的发行判断。官方同时提供 H5、APK 和 TapTap 制造等独立入口。当前只有项目配置模板和实施清单，缺少 `game.js`、Tap 运行时适配、登录服务端、构建和打包产物。 [TapTap 开发者服务](https://developer.taptap.cn/agents/)

## 技术评估与实施待办

**网页 HTML 和微信 `wx.*` 适配器都无法直接运行。** Tap 小游戏真机的 JS 环境没有浏览器 `window`、BOM 或 DOM，运行入口为 `game.js`。可移植候选是 3D 游戏规则、数据和可用的场景逻辑。React DOM 菜单和原网页的 WebGL 场景与 2D HUD 叠层需要迁移到 Tap 画布体系。 [Tap 小游戏运行环境和工程结构](https://developer.taptap.cn/minigameapidoc/dev/tutorial/overview/)

- [ ] 用 `tap.createCanvas()` 和目标 Three.js 版本做上屏渲染小样，并在 Android/iOS 真机验证 WebGL 2。Tap 的通用 Canvas 上下文 API 页列出 WebGL 1，另有 WebGL 2 支持说明；普通 JS 工程仍须验证目标运行库、上下文和机型。若只能得到 WebGL 1，现有 Three.js 渲染器无法运行。小样通过后，再做 HUD 离屏合成或 WebGL 绘制、最小菜单与单关完整流程。 [Canvas 上下文](https://developer.taptap.cn/minigameapidoc/dev/api/render/canvas/RenderingContext/) · [Tap WebGL 2 支持说明](https://developer.taptap.cn/minigameapidoc/dev/tutorial/performance/runtime/webGL-rendering/) · [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)
- [ ] 实现独立的 Tap 适配，覆盖帧调度、多点触控和取消、横屏与安全区、音效及配乐、前后台暂停恢复，并用平台同步存储承接游戏存档和语言偏好。验证重启回读、数据格式、异常写入和前后台切换。
- [ ] 接入 `tap.login()`，把临时凭证提交给开发者服务端，由服务端调用 `code2Session` 兑换并签发业务登录态。MiniApp 密钥和 `session_key` 只留在服务端。验证首次登录、过期和失败重试，按实际数据流更新隐私披露。商店游戏 ID 和小游戏登录所需 MiniApp ID 按后台各自字段确认。 [Tap 登录态管理](https://developer.taptap.cn/minigameapidoc/dev/tutorial/open-capabilities/login-management/) · [服务端凭证兑换](https://developer.taptap.cn/minigameapidoc/dev/server/login/code2Session/)
- [ ] 若发行版启用激励广告，先在后台确认该应用可用的广告能力和广告位，再接入播放、发奖、失败和恢复流程，补隐私披露。3D 版还没有广告接口，2D 微信广告调用只能作为交互参考。 [Tap 小游戏开发文档导航](https://developer.taptap.cn/minigameapidoc/quick-start/document-guide/)

## 模板、打包与自测

1. 确认开发者主体、游戏条目、普通小游戏能力、项目/上传权限，并准备 TapTap 小游戏打包工具、真机与可用的小游戏运行库。
2. 待独立构建目标实现后，在 `packaging/taptap/dist/` 输出根级 `game.js` 和资源，复制本目录两份配置。运行时清单为 [game.json](./game.json)，已声明横屏。 [Tap 小游戏运行时配置](https://developer.taptap.cn/minigameapidoc/dev/dev-support/config/)
3. [project.config.json](./project.config.json) 只写入官方示例已确认的字段。**TODO** 在当前工具生成一个普通 JS 小游戏示例，核对项目标识、运行库版本、分包和工具专用字段的实际配置位置及格式；由工具填写所需字段，模板只合并已验证的配置。导入包含入口、配置和资源的 `dist/`，使用工具预检并导出指定 ZIP。包体及首包大小口径沿用原发行文档的待确认项，以当前工具预检和后台要求为准。 [Tap 工程配置示例](https://developer.taptap.cn/minigameapidoc/dev/tutorial/overview/) · [TapTap 创建小游戏与包体上传](https://developer.taptap.cn/minigameapidoc/quick-start/guide/creation-improvement/) · [TapTap 小游戏审核规范](https://developer.taptap.cn/minigameapidoc/tap-operation/operation-standards/review-standards/)
4. 从开发者后台「商店 → 小游戏管理 → 包体管理」上传开发版本并扫码自测。验收登录、横屏和多点触控、暂停恢复、存档、音频、一局完整撤离及结算。完成前置备案、主体与权属核对、隐私和商店物料，按当前后台核实无内购版的版号口径与适用的实名防沉迷要求，再提交审核。3D 版的实际账号、备案和审核状态待核实。 [TapTap 小游戏前置备案](https://developer.taptap.cn/minigameapidoc/quick-start/guide/pre-filing/)

## 内容合规待办

TapTap 内容规范限制现金符号及暗示真实货币交易的内容。发行版统一将余额和价格显示为「金币」，将战利品与撤离统计显示为「价值」，同步调整英文翻译和无障碍标签。将「折现」等文案改为与游戏内兑换规则一致的表述。使用修正后的 TapTap 真机版重截商店图并复核封面、录屏和宣传文案。 [TapTap 小游戏内容规范](https://developer.taptap.cn/minigameapidoc/tap-operation/operation-standards/content-standards/)

以下为本次在 `three-game/src`（包括 `i18n.ts`）查到的 `¥` 命中行，覆盖显示和翻译逻辑。

| 文件 | 命中行 | 待检查界面或用途 |
| --- | --- | --- |
| [Armory.tsx](../../three-game/src/components/Armory.tsx#L145) | 145、196、200、201、219、233、234、267、337、363、373 | 军械库余额、单价、买卖、升级、改装及购买无障碍标签 |
| [LevelPicker.tsx](../../three-game/src/components/LevelPicker.tsx#L43) | 43 | 选关推荐预算 |
| [Menus.tsx](../../three-game/src/components/Menus.tsx#L239) | 239、323、429、481、516、518、519、529 | 装备费、出击预算、背包价值、训练及正式结算 |
| [TacticalLobby.tsx](../../three-game/src/components/TacticalLobby.tsx#L160) | 160、170 | 大厅预算和可用余额 |
| [ThermalKnob.tsx](../../three-game/src/components/ThermalKnob.tsx#L167) | 167 | 预算旋钮无障碍读值 |
| [WeaponMuseum.tsx](../../three-game/src/components/WeaponMuseum.tsx#L55) | 55、96 | 武器博物馆余额和改装单价 |
| [ZoneReel.tsx](../../three-game/src/components/ZoneReel.tsx#L20) | 20 | 战区卡片推荐预算 |
| [game.ts](../../three-game/src/game/game.ts#L1417) | 1417、1888、2076 | 丢弃提示、撤离成功横幅、稀有物资提示 |
| [render.ts](../../three-game/src/game/render.ts#L794) | 794、812、2208、2743 | 战斗 HUD、背包总值和物品价值 |
| [i18n.ts](../../three-game/src/i18n.ts#L74) | 74、79、106、109、196、198 | 英文词条匹配、符号检测与 `Coins` 替换逻辑 |

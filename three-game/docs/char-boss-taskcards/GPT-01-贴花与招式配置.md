# GPT 任务卡 01：预警地面贴花 + BOSS 招式循环配置

执行者：Codex（模型必须是 gpt-6.2-sol）。派发与验收：Claude。
工作目录：`duck-extraction-shooter-game/three-game/`
背景方案：`docs/角色与BOSS优化-2026-12-03.md`（重点看 L4、M3 两节）。

## 任务一：预警地面贴花（M3 素材）

产出 4 张 128×128 的透明 PNG，放在 `src/assets/decals/`：

| 文件名 | 内容 | 用途 |
| --- | --- | --- |
| `decal-crack.png` | 中心放射状地面裂纹，5–7 条主裂缝带分叉 | 震地 slam 落地后残留 |
| `decal-crater.png` | 浅冲击坑：深色坑心、浅色溅射边、几块碎石 | 冲锋、汽油弹落点 |
| `decal-nest.png` | 俯视的草窝或蛋巢：环形干草，里面 3 枚蛋 | 孵巢鸭后召唤点 |
| `decal-anchor.png` | 锚形警示标记：锚图形，外圈有断续警示环 | 铁钩船长的锚雷 |

要求：

- **风格**：平涂卡通，2–3 个色阶，无渐变噪点，无照片质感，边缘干净。与游戏里的低多边形卡通画面一致。
- **颜色**：裂纹、冲击坑、蛋巢使用中性的暖灰、土褐色，便于渲染时再整体染色。锚雷标记用 `#c7a462`（黄铜色）加深海蓝 `#223746`。
- **构图**：图案居中，四周留出 8px 以上的透明边，背景完全透明。
- **生成方式**：用可复现的程序生成（推荐 Python + Pillow，本机已有 Pillow 12.3），脚本放到 `scripts/gen-decals.py`，能一条命令重新生成全部 4 张。不要用照片素材，不要用来源不明的图片。
- **体积**：4 张合计不超过 40 KB。
- 只产出图片和脚本，**不要**把它们接入渲染代码（接入由 Claude 做）。

## 任务二：BOSS 招式循环配置（L4）

只改 `src/game/data.ts` 里各 BOSS 的 `encounter`，以及 `src/i18n.ts` 的对应英文。只用现有 9 种招式（`charge`、`pulse`、`slam`、`summon`、`strafe`、`napalm`、`scan`、`icewall`、`mines`）。

| BOSS（type） | `skillCycle` | `skillLabels`（中文招式名） |
| --- | --- | --- |
| 鹅老大 `goose` | slam → charge → slam → summon | slam 震地践踏、charge 鹅王冲撞、summon 呼叫小弟 |
| 铁钩船长 `harborBoss` | charge → mines → charge → slam | charge 铁钩冲撞、mines 抛锚布雷、slam 甲板重踏 |
| 炉心监工 `foundryBoss` | pulse → napalm → pulse → charge | pulse 炉心热浪、napalm 熔渣泼洒、charge 熔炉冲锋 |
| 孵巢鸭后 `broodQueen` | summon → mines → summon → pulse | summon 孵巢爆发、mines 蛋雷、pulse 孢子冲击 |
| 霜羽元帅 `frostMarshal` | pulse → icewall → pulse → mines | pulse 霜环爆发、icewall 冰墙封锁、mines 冰霜地雷 |
| 铁壁统领 `ironGuard` | charge → slam → strafe | charge 铁壁冲锋、slam 重甲震地、strafe 重机枪压制 |

要求：

- 已有的 `skill`、`skillName`、`hitText`、`ringColor`、`summon`、`phases` 等字段保持不变，只新增或补全 `skillCycle` 和 `skillLabels`。
- 如果某个 BOSS 的循环里加入了 `summon`，但它原本没有 `summon` 字段（例如鹅老大），补一个保守的配置：`summon: { types: ['bandit','chicken'], counts: [2, 3] }`，并在汇报里说明。
- `warning`（玩家看到的打法提示）按新的循环补一句，说明新增招式怎么躲，语气与原文一致。
- `i18n.ts` 为所有新增的中文招式名和提示补上英文翻译，格式与第 119–129 行一致。
- **不准修改**：任何 `phases` 里的数值（windup、cooldown、damage、range）、武器数据、掉落、`frontArmor`、敌人属性。

## 禁止事项

- 不改 `src/game/game.ts`、`render3d.ts`、`render.ts`、`cel-shading.ts`、`terrain3d.ts`、任何 `components/`、`index.css`（这些文件 Claude 正在改）。
- 不 git commit、push、stash、checkout、reset。
- 不部署，不动 `dist/` 以外的构建产物。

## 验收标准（Claude 会逐项核对）

1. `src/assets/decals/` 下 4 张 PNG 存在，128×128，带 alpha，背景透明，合计不超过 40 KB；`scripts/gen-decals.py` 可重新生成。
2. `git diff src/game/data.ts` 只出现 `skillCycle`、`skillLabels`、`warning`、新增 `summon` 的改动行；`phases` 数值零改动。
3. `npm run typecheck`、`npm run build`、`npm run typecheck:minigame` 三条退出码都是 0。若失败的报错位于上面禁止修改的文件里（Claude 可能正在改），记下报错原文，30 秒后重跑一次，并在汇报里说明。
4. 汇报写入 `docs/char-boss-taskcards/GPT-01-汇报.md`：改了哪些文件、data.ts 改动行数、4 张图的尺寸和字节数、三条命令的退出码。

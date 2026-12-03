# GPT 任务卡 01b：贴花返工（打回）

执行者：Codex gpt-6.2-sol。验收：Claude。
工作目录：`duck-extraction-shooter-game/three-game/`

GPT-01 的 4 张贴花中，裂纹、蛋巢、锚雷构图合格，但有两处要返工。预览图：`docs/art-ui-pass/char-boss/audit/GPT01-decals-preview.png`。

## 打回原因

1. **`decal-crater.png` 不合格**：坑是横向的杏仁形，中间还有一道弧线，整体读起来像一只眼睛，不像冲击坑。
   - 改为近圆形（宽高比 0.85–1.0）的浅坑：中心深色、向外渐浅的 2–3 圈色阶、不规则的锯齿状溅射边，外围有 4–6 块碎石。
   - 坑内不要出现任何横向弧线或“眼睑”形状。
2. **四张图边缘都是硬锯齿**：游戏是平滑卡通渲染，贴花会被放大到 100–200 像素，锯齿会很明显。
   - 改为 4 倍超采样绘制（512×512）后用 LANCZOS 缩小到 128×128，让边缘抗锯齿。
   - 色阶数量和配色保持不变，仍然是平涂风格。

## 要求

- 只修改 `scripts/gen-decals.py`，然后重新生成 `src/assets/decals/` 下的 4 张图。
- 尺寸、文件名、透明背景、至少 8px 透明边距的要求不变；4 张合计仍不超过 40 KB。
- 不改其他任何文件。不 git commit / push / stash / reset。不需要跑 npm 构建（只改图片）。

## 汇报

追加到 `docs/char-boss-taskcards/GPT-01-汇报.md` 末尾，新开「01b 返工」小节：每张图的尺寸、字节数，以及你如何确认冲击坑不再像眼睛。

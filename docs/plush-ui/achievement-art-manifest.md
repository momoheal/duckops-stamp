# 毛绒头像与成就美术清单

适用分支为 codex/style-plush。头像和徽章由内置 ImageGen 生成，按原规格导出。

## 写入记录

- **头像与微信头像**　3 张角色头像和微信母版、发布尺寸均已写入。
- **成就图标**　已写入 8 / 8 项。每项两份 PNG 字节一致。
- **3D 头像图集**　两张图集按原坐标拼装并写回。
- **游戏 UI**　成就面板已接入 8 张内联图标。显示尺寸为 56×56，锁定图标仅降低饱和度。毛绒分支补接原有成就规则、存档和结算。
- **本地构建**　npx tsc --noEmit 和 npm run build 均通过。dist/index.html 已复制到用户指定的本地路径。

## 成就图标

每张 PNG 分别存于 three-game/src/assets/achievements/ 和 art_assets/achievements/。

| 游戏内 ID | 成就 | 文件名 | 画面 | 尺寸 | 两份文件的 MD5 |
| --- | --- | --- | --- | --- | --- |
| `first-extract` | 第一次回家 | `achievement-first-extract.png` | 黄鸭走向发出暖光的绿色撤离门 | 512×512 | `90a13c7151bd1054ddf68b7468c52954` |
| `quick-extract` | 速战速撤 | `achievement-quickextract.png` | 秒表旁冲刺的黄鸭 | 512×512 | `308f3eed44b5f3a08a9249b4a1f6fbe6` |
| `single-item` | 只此一件 | `achievement-singleitem.png` | 一件单独的红色切面战利品 | 512×512 | `83b3c435aa94e2461f5eebd25fd55e84` |
| `low-health` | 命悬一线 | `achievement-lowhealth.png` | 绷带与红心上的低血量心跳线 | 512×512 | `2709d33e7c5a6f48e33f55aae7e62e02` |
| `empty-loadout` | 空手起家 | `achievement-emptyloadout.png` | 掀开盖子且空无一物的军绿色背包 | 512×512 | `c39d397c4dc6d566149f560880afa98d` |
| `no-kills` | 和平撤离 | `achievement-nokills.png` | 叼着橄榄枝的白鸽 | 512×512 | `0f3039057cf2a02945fe5ab33fdbacba` |
| `red-loot` | 大红到手 | `achievement-redloot.png` | 带金色扣件的红色毡布宝箱 | 512×512 | `5fe6c0b15b06a2db03813cd4af61a2fc` |
| `boss-extract` | 首领猎手 | `achievement-bossExtract.png` | 顶着金色王冠的深色首领头盔 | 512×512 | `289c4e514067d5e66dd87b80604e24e4` |

## 头像与图集

| 文件路径 | 画面与切片 | 像素尺寸 | MD5 |
| --- | --- | --- | --- |
| `three-game/src/assets/operator-duck.webp` | 军绿头盔与背心的黄鸭，暖棕背景 | 512×512 | `91de4156656cc63f1a5aee4b29bd592b` |
| `three-game/src/assets/operator-scout.webp` | 橙色头带的浅蓝侦察鸭，深青背景 | 512×512 | `4b3fb19567be44480fda000a9b14ba35` |
| `three-game/src/assets/operator-tank.webp` | 厚头盔、护目镜和深绿背心的白鸭 | 512×512 | `40ea125715d43f7f6ce0fde0b4ef7801` |
| `art_assets/wechat-avatar-plush-1024.png` | 与黄鸭角色头像同源的直角母版 | 1024×1024 | `a65a22d81d1274cf0b29f85858ccb17a` |
| `art_assets/wechat-avatar.png` | 从 1024 直角母版缩小的微信头像 | 144×144 | `60b029b34a91b792a66baabf74ad762d` |
| `three-game/src/assets/portraits.webp` | 3×2，单格 512×512。上排 duck、tank、scout，下排 goose、harborBoss、foundryBoss。 | 1536×1024 | `9850f18c245fd04f5e982f7ccae3b86e` |
| `three-game/src/assets/boss-portraits.webp` | 2×2，单格 627×627。上排 broodQueen、frostMarshal，下排 ironGuard、duckKing。 | 1254×1254 | `0d48a9f2e8230372b8bf9059a932a210` |

## 产出文件校验

相对路径以毛绒 worktree 根目录为基准。

| 文件路径 | MD5 |
| --- | --- |
| `three-game/src/assets/operator-duck.webp` | `91de4156656cc63f1a5aee4b29bd592b` |
| `three-game/src/assets/operator-scout.webp` | `4b3fb19567be44480fda000a9b14ba35` |
| `three-game/src/assets/operator-tank.webp` | `40ea125715d43f7f6ce0fde0b4ef7801` |
| `art_assets/wechat-avatar-plush-1024.png` | `a65a22d81d1274cf0b29f85858ccb17a` |
| `art_assets/wechat-avatar.png` | `60b029b34a91b792a66baabf74ad762d` |
| `three-game/src/assets/achievements/achievement-first-extract.png` | `90a13c7151bd1054ddf68b7468c52954` |
| `art_assets/achievements/achievement-first-extract.png` | `90a13c7151bd1054ddf68b7468c52954` |
| `three-game/src/assets/portraits.webp` | `9850f18c245fd04f5e982f7ccae3b86e` |
| `three-game/src/assets/boss-portraits.webp` | `0d48a9f2e8230372b8bf9059a932a210` |
| `three-game/src/assets/achievements/achievement-quickextract.png` | `308f3eed44b5f3a08a9249b4a1f6fbe6` |
| `art_assets/achievements/achievement-quickextract.png` | `308f3eed44b5f3a08a9249b4a1f6fbe6` |
| `three-game/src/assets/achievements/achievement-singleitem.png` | `83b3c435aa94e2461f5eebd25fd55e84` |
| `art_assets/achievements/achievement-singleitem.png` | `83b3c435aa94e2461f5eebd25fd55e84` |
| `three-game/src/assets/achievements/achievement-lowhealth.png` | `2709d33e7c5a6f48e33f55aae7e62e02` |
| `art_assets/achievements/achievement-lowhealth.png` | `2709d33e7c5a6f48e33f55aae7e62e02` |
| `three-game/src/assets/achievements/achievement-emptyloadout.png` | `c39d397c4dc6d566149f560880afa98d` |
| `art_assets/achievements/achievement-emptyloadout.png` | `c39d397c4dc6d566149f560880afa98d` |
| `three-game/src/assets/achievements/achievement-nokills.png` | `0f3039057cf2a02945fe5ab33fdbacba` |
| `art_assets/achievements/achievement-nokills.png` | `0f3039057cf2a02945fe5ab33fdbacba` |
| `three-game/src/assets/achievements/achievement-redloot.png` | `5fe6c0b15b06a2db03813cd4af61a2fc` |
| `art_assets/achievements/achievement-redloot.png` | `5fe6c0b15b06a2db03813cd4af61a2fc` |
| `three-game/src/assets/achievements/achievement-bossExtract.png` | `289c4e514067d5e66dd87b80604e24e4` |
| `art_assets/achievements/achievement-bossExtract.png` | `289c4e514067d5e66dd87b80604e24e4` |
| `three-game/src/App.tsx` | `654199e92361428ae6b2fdee696b0799` |
| `three-game/src/components/Achievements.tsx` | `9fd6d149c6feba871e01a9235daeaecc` |
| `three-game/src/components/Menus.tsx` | `dee970955e5dedd80c6c5cf2118a5f5d` |
| `three-game/src/game/achievements.ts` | `0da2a20935b3c73213efbd839058b4f7` |
| `three-game/src/game/data.ts` | `21f6294a8dfa9880492044d34b810c09` |
| `three-game/src/game/game.ts` | `9d8cceca7b07cd3eb4e4e0223b734e14` |
| `three-game/src/game/storage.ts` | `c1fad1f457cfa0647011a54ff462af44` |
| `three-game/src/plush-ui.css` | `cbe8536f0cfe0542f71fbd70d62d587f` |
| `three-game/dist/index.html` | `c4c4f4f3241a99960de4071bb5a5e0e8` |
| `C:/Users/admin/Documents/duck3d-style-plush/index.html` | `c4c4f4f3241a99960de4071bb5a5e0e8` |

## 生成提示摘要

- 角色和图集切片以原头像为构图与身份参考，以现有毛绒封面为材质参考。保留姿态、服饰、配色与背景，加入软毡纤维、圆润缝合边和奶油色针脚。
- 徽章使用奶油色圆形毡垫和褐色环形缝线。八张图分别按表中图案制作，保持相同底色、比例和软布光影，保留可在 56 像素下辨识的图形。

## 浏览器验证

在 Chromium 中直接打开本地副本。8 个不同的内嵌 PNG 均解码成功，原图为 512×512，所有图标均显示为 56×56。测试里的 7 个未解锁条目只应用饱和度滤镜。浏览器未报告 404、失败请求或页面错误。

<details>
<summary>内置 ImageGen 实际生成提示（18 张原图）</summary>

**operator-duck**

Use case: style-transfer. Square game character portrait for DuckOps' plush visual edition. Rebuild the first input as a real handcrafted wool-felt and soft stuffed cloth collectible photographed in a game icon studio. The second input, if present, is material and lighting reference only. Visible short wool fibres on all surfaces, tiny cream running stitches, pillowy rounded seams, soft bead-like or embroidered details, soft controlled shadows, and warm rim light. Match the source frame/pose, dominant background hues, and character silhouette. Head and chest fill the square with helmet/headband fully readable, no frame, no lettering or logos. Corners remain square and the opaque background reaches all four edges. A cheerful yellow duck with the same military olive padded helmet and olive tactical vest, warm brown background, friendly determined embroidered brows and open soft orange bill. Match the three-quarter direction and framing in input one. Input three is the small WeChat icon identity reference. This output also becomes the 1024-square WeChat master.

**operator-scout**

Use case: style-transfer. Square game character portrait for DuckOps' plush visual edition. Rebuild the first input as a real handcrafted wool-felt and soft stuffed cloth collectible photographed in a game icon studio. The second input, if present, is material and lighting reference only. Visible short wool fibres on all surfaces, tiny cream running stitches, pillowy rounded seams, soft bead-like or embroidered details, soft controlled shadows, and warm rim light. Match the source frame/pose, dominant background hues, and character silhouette. Head and chest fill the square with helmet/headband fully readable, no frame, no lettering or logos. Corners remain square and the opaque background reaches all four edges. Keep the original sky-blue duck scout, orange trailing headband, short blue crest, teal tactical vest and deep slate/teal background.

**operator-tank**

Use case: style-transfer. Square game character portrait for DuckOps' plush visual edition. Rebuild the first input as a real handcrafted wool-felt and soft stuffed cloth collectible photographed in a game icon studio. The second input, if present, is material and lighting reference only. Visible short wool fibres on all surfaces, tiny cream running stitches, pillowy rounded seams, soft bead-like or embroidered details, soft controlled shadows, and warm rim light. Match the source frame/pose, dominant background hues, and character silhouette. Head and chest fill the square with helmet/headband fully readable, no frame, no lettering or logos. Corners remain square and the opaque background reaches all four edges. Keep the cream-white duck tank operator, green padded helmet and ear protection, soft olive-tinted wide goggles, thick forest-green tactical vest, and deep dark olive background. Render goggle band and case as felt with stitched rims; keep muted lens sheen.

**first-extract**

Use case: stylized-concept. One square 512-use achievement icon for this game. Material reference is attached but the icon is a new composition. Full bleed warm ivory/cream short wool felt background, warm soft light. One centered round cream padded felt medallion occupying about 84% of the square, a neat single ring of thick taupe running stitches 8% inside its edge, soft seams and sculpted textiles. Inside, build a simple readable symbol from raised felt appliqué, occupying the inner 62%: a tiny yellow duck in an olive soft helmet walking toward a sage-green open doorway with warm honey light. Bold silhouette at 56px, olive/sage/gold palette, no text, no numbers, no borders except the round stitches, no watermark, no extraneous icons. Square opaque canvas corners.

**goose**

Use case: style-transfer. Reimagine first square input, a specific DuckOps character tile, as a genuine cute handcrafted soft stuffed wool-felt collectible. The second input is the plush material and lighting reference only. Preserve exact original character identity, three-quarter pose, head/chest studio crop, colors, camera, original direction and background hues. Character: white goose in side three-quarter profile, longer neck, layered cream felt plumage, dark olive background, determined brow, long warm orange beak. Plush rounded seams, short felt nap even on gear, cream running stitches at seams, embroidered details, careful soft material highlights, cozy game art. One bust in one square, full-bleed opaque backdrop, crisp original character silhouette, no extra characters, no text, no decorative frames.

**harborBoss**

Use case: style-transfer. Reimagine first square input, a specific DuckOps character tile, as a genuine cute handcrafted soft stuffed wool-felt collectible. The second input is the plush material and lighting reference only. Preserve exact original character identity, three-quarter pose, head/chest studio crop, colors, camera, original direction and background hues. Character: pale blue-gray duck captain, ivory navy cap with embroidered gold anchor, bold red neckerchief, midnight teal canvas and dark teal harbor background. Plush rounded seams, short felt nap even on gear, cream running stitches at seams, embroidered details, careful soft material highlights, cozy game art. One bust in one square, full-bleed opaque backdrop, crisp original character silhouette, no extra characters, no text, no decorative frames.

**foundryBoss**

Use case: style-transfer. Reimagine first square input, a specific DuckOps character tile, as a genuine cute handcrafted soft stuffed wool-felt collectible. The second input is the plush material and lighting reference only. Preserve exact original character identity, three-quarter pose, head/chest studio crop, colors, camera, original direction and background hues. Character: cream duck foundry foreman in padded rusty brown helmet and orange safety goggles, worn dark apron, warm burnt sienna background. Plush rounded seams, short felt nap even on gear, cream running stitches at seams, embroidered details, careful soft material highlights, cozy game art. One bust in one square, full-bleed opaque backdrop, crisp original character silhouette, no extra characters, no text, no decorative frames.

**broodQueen**

Use case: style-transfer. Reimagine first square input, a specific DuckOps character tile, as a genuine cute handcrafted soft stuffed wool-felt collectible. The second input is the plush material and lighting reference only. Preserve exact original character identity, three-quarter pose, head/chest studio crop, colors, camera, original direction and background hues. Character: cream hen queen with moss-green woven leafy headpiece, speckled eggs and tiny blossoms, green feather mantle, softly blurred earthy green woods. Plush rounded seams, short felt nap even on gear, cream running stitches at seams, embroidered details, careful soft material highlights, cozy game art. One bust in one square, full-bleed opaque backdrop, crisp original character silhouette, no extra characters, no text, no decorative frames.

**frostMarshal**

Use case: style-transfer. Reimagine first square input, a specific DuckOps character tile, as a genuine cute handcrafted soft stuffed wool-felt collectible. The second input is the plush material and lighting reference only. Preserve exact original character identity, three-quarter pose, head/chest studio crop, colors, camera, original direction and background hues. Character: white and pale lavender duck in plush blue winter marshal helmet with icy blue textile crystal, navy scarf and ivory shearling collar, snowy blue-gray mountains. Plush rounded seams, short felt nap even on gear, cream running stitches at seams, embroidered details, careful soft material highlights, cozy game art. One bust in one square, full-bleed opaque backdrop, crisp original character silhouette, no extra characters, no text, no decorative frames.

**ironGuard**

Use case: style-transfer. Reimagine first square input, a specific DuckOps character tile, as a genuine cute handcrafted soft stuffed wool-felt collectible. The second input is the plush material and lighting reference only. Preserve exact original character identity, three-quarter pose, head/chest studio crop, colors, camera, original direction and background hues. Character: white duck within dark gunmetal padded segmented felt armour and dark helmet with mustard amber visor, round soft plates, warm gray-purple industrial backdrop. Plush rounded seams, short felt nap even on gear, cream running stitches at seams, embroidered details, careful soft material highlights, cozy game art. One bust in one square, full-bleed opaque backdrop, crisp original character silhouette, no extra characters, no text, no decorative frames.

**duckKing**

Use case: style-transfer. Reimagine first square input, a specific DuckOps character tile, as a genuine cute handcrafted soft stuffed wool-felt collectible. The second input is the plush material and lighting reference only. Preserve exact original character identity, three-quarter pose, head/chest studio crop, colors, camera, original direction and background hues. Character: golden yellow duck king with raised stitched gold crown and red gems, deep cranberry velvet cape with snowy fur trim and gold appliqué, warm burgundy throne room. Plush rounded seams, short felt nap even on gear, cream running stitches at seams, embroidered details, careful soft material highlights, cozy game art. One bust in one square, full-bleed opaque backdrop, crisp original character silhouette, no extra characters, no text, no decorative frames.

**quick-extract**

Use case: precise-object-edit. Create one distinct square achievement artwork in the exact plush medal series as the input. Replace only the central illustration. Preserve the reference's circular cream padded medallion, warm ivory felt full-bleed background and square corners, outer padding, positioning and scale, taupe circular running stitch ring, texture, lighting, and soft shadow. Central illustration: A gray-green stopwatch with a cream dial and only two thick embroidered hands/minimal ticks, alongside a tiny yellow duck in olive helmet visibly running forward. Add one or two fabric motion lines for movement. Clock and duck should form a compact shape. Make it layered rounded raised wool-felt appliqué with visible texture, readable at 56 pixels. No text, numbers, watermarks, logos or panels.

**single-item**

Use case: precise-object-edit. Create one distinct square achievement artwork in the exact plush medal series as the input. Replace only the central illustration. Preserve the reference's circular cream padded medallion, warm ivory felt full-bleed background and square corners, outer padding, positioning and scale, taupe circular running stitch ring, texture, lighting, and soft shadow. Central illustration: One solo red faceted diamond-shaped loot jewel, stitched from bold tomato and cherry felt panels. Tiny cream glints sewn onto the jewel only. No chest, no extra pieces, one dominant red item. Make it layered rounded raised wool-felt appliqué with visible texture, readable at 56 pixels. No text, numbers, watermarks, logos or panels.

**low-health**

Use case: precise-object-edit. Create one distinct square achievement artwork in the exact plush medal series as the input. Replace only the central illustration. Preserve the reference's circular cream padded medallion, warm ivory felt full-bleed background and square corners, outer padding, positioning and scale, taupe circular running stitch ring, texture, lighting, and soft shadow. Central illustration: A low-health red felt heart with a short cream zigzag ECG pulse embroidered across its surface, with a crossed pair of oatmeal cloth bandage strips slightly behind it. A clear pulse and a bold red silhouette. Make it layered rounded raised wool-felt appliqué with visible texture, readable at 56 pixels. No text, numbers, watermarks, logos or panels.

**empty-loadout**

Use case: precise-object-edit. Create one distinct square achievement artwork in the exact plush medal series as the input. Replace only the central illustration. Preserve the reference's circular cream padded medallion, warm ivory felt full-bleed background and square corners, outer padding, positioning and scale, taupe circular running stitch ring, texture, lighting, and soft shadow. Central illustration: One open empty olive fabric backpack viewed in three-quarter angle, with the flap folded back and readable dark olive empty interior, soft strap, tan stitches, small mustard buckle. No other objects. Make it layered rounded raised wool-felt appliqué with visible texture, readable at 56 pixels. No text, numbers, watermarks, logos or panels.

**no-kills**

Use case: precise-object-edit. Create one distinct square achievement artwork in the exact plush medal series as the input. Replace only the central illustration. Preserve the reference's circular cream padded medallion, warm ivory felt full-bleed background and square corners, outer padding, positioning and scale, taupe circular running stitch ring, texture, lighting, and soft shadow. Central illustration: A white felt dove in gentle flight facing right, carrying one small muted sage olive branch in its beak. Sew on large wing feathers and use a thin taupe textile shadow for legibility. Make it layered rounded raised wool-felt appliqué with visible texture, readable at 56 pixels. No text, numbers, watermarks, logos or panels.

**red-loot**

Use case: precise-object-edit. Create one distinct square achievement artwork in the exact plush medal series as the input. Replace only the central illustration. Preserve the reference's circular cream padded medallion, warm ivory felt full-bleed background and square corners, outer padding, positioning and scale, taupe circular running stitch ring, texture, lighting, and soft shadow. Central illustration: One substantial tomato red wool-felt treasure chest with curved closed lid, warm brass-colored felt bands and single bold brass applique clasp, three-quarter view. No gemstone outside it. Make it layered rounded raised wool-felt appliqué with visible texture, readable at 56 pixels. No text, numbers, watermarks, logos or panels.

**boss-extract**

Use case: precise-object-edit. Create one distinct square achievement artwork in the exact plush medal series as the input. Replace only the central illustration. Preserve the reference's circular cream padded medallion, warm ivory felt full-bleed background and square corners, outer padding, positioning and scale, taupe circular running stitch ring, texture, lighting, and soft shadow. Central illustration: One dark charcoal/olive boss helmet and an unmistakable golden-yellow felt crown perched on top, with a muted red crown gem. Front three-quarter angle and bold thick forms. Make it layered rounded raised wool-felt appliqué with visible texture, readable at 56 pixels. No text, numbers, watermarks, logos or panels.

</details>


# 鸭鸭鸭行动字体子集

三款字体均从作者/维护方的官方仓库取得，按 SIL Open Font License 1.1 发布。完整版权声明与授权文本随文件保留，并写入 woff2 的 `name` 表（name ID 13），因此单文件 HTML 嵌入字体时也携带授权。

| 用途 | 上游字体 | 项目 CSS family | 授权证据 |
| --- | --- | --- | --- |
| 数字 | Rajdhani Bold | `DuckOps Numbers` | [Google Fonts OFL](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/rajdhani/OFL.txt) |
| 中文标题 | 站酷庆科黄油体 | `DuckOps Display` | [Google Fonts OFL](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/zcoolqingkehuangyou/OFL.txt) |
| 正文 | 思源黑体 CN Regular | `DuckOps Text SC` | [Adobe OFL](https://github.com/adobe-fonts/source-han-sans/blob/a4f7cf94edfb9d7ffbdfc4841de276358bd7e0f2/LICENSE.txt) |

子集属于修改版本。思源的上游授权保留了 `Source` 名称，三个子集因此统一改成项目名称；没有修改轮廓造型。字体版权仍归各自作者，子集继续受 OFL 1.1 约束，可随游戏嵌入及商业分发，不得单独出售字体。

## 重建

从 `three-game/` 执行：

```powershell
python -m pip install "fonttools[woff]"
python scripts/subset-fonts.py
```

脚本使用项目现有 TypeScript 解析器提取 `src/` 中实际字符串、模板字面量与 JSX 文案，排除注释。正文覆盖这些文案中的全部汉字；标题提取组件文案及数据中的 `name`、`short`、`title`、`label` 字段。数值字体只保留实际使用的拉丁字符、数字及货币符号。新增文案后重跑，避免新字回退到系统字体。Emoji、图示符号和用户动态输入允许使用系统回退字体。

脚本固定上游 commit，并校验源字体 SHA256；完整字体只缓存在操作系统临时目录，不进入仓库或构建。重建后更新 `manifest.json`，包含文件字节数、base64 嵌入字节数和字符数；base64 总体积超过 400,000 B 时会报错。

## 样式接入

在 `src/index.css` 最上方导入 `./assets/fonts/fonts.css`，再使用：

```css
--font-num: "DuckOps Numbers", "DuckOps Text SC", sans-serif;
--font-title: "DuckOps Display", "DuckOps Text SC", sans-serif;
--font-body: "DuckOps Text SC", sans-serif;
```

这些是静态字体：数字使用 700，标题和正文使用 400；浏览器可为现有较粗样式合成粗体，不再额外嵌入多个中文字重。Canvas 文字也应使用相同 family，并在首次正式绘制或截图前等待字体加载。

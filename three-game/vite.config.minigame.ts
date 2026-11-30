import path from "path";
import { fileURLToPath } from "url";
import { defineConfig } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 微信小游戏构建配置：
 *   npm run build:minigame
 * 产出 three-game/minigame/game.js（IIFE 单文件，Three.js 与全部小图标
 * 以 base64 内联，无任何运行时外部资源依赖）。
 * 注意 emptyOutDir 必须为 false——game.json / project.config.json 与
 * game.js 同目录，不能被清掉。
 */
export default defineConfig({
  build: {
    outDir: "minigame",
    emptyOutDir: false,
    // target 必须是 es2017：微信开发者工具的解析器不支持 ES2020 的 ??（空值合并）
    // 和 ?.（可选链）语法，上传/预览编译会报 "Unexpected token ?"。
    // es2017 与 2D 版构建兼容水位一致，esbuild 会把 ES2018+ 语法全部降级。
    target: "es2017",
    minify: true,
    sourcemap: false,
    assetsInlineLimit: 100_000_000,
    lib: {
      entry: path.resolve(__dirname, "src/minigame/main.ts"),
      formats: ["iife"],
      name: "DuckOps3D",
      fileName: () => "game.js",
    },
    rollupOptions: {
      output: {
        // 强制单 chunk，小游戏只认一个 game.js 入口
        inlineDynamicImports: true,
      },
    },
  },
});

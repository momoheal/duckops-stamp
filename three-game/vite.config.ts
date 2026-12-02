import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    // English submission build ships with a static <title>DuckOps</title>;
    // the Chinese build keeps the original title.
    {
      name: 'duckops-title',
      transformIndexHtml(html: string) {
        return mode === 'english' ? html.replace(/<title>[^<]*<\/title>/, '<title>DuckOps</title>') : html;
      },
    },
  ],
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(__dirname), path.resolve(__dirname, "../docs/release/taptap-privacy")],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
}));

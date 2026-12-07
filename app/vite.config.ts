import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// `/app` (슬래시 없음)도 dApp 페이지로 보낸다. 빌드 결과는 `/app/index.html`이다.
function appRoute(): Plugin {
  const rewrite = (url: string | undefined) =>
    url === "/app" || url?.startsWith("/app?") ? url.replace("/app", "/app/") : url;
  return {
    name: "staple-app-route",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        req.url = rewrite(req.url);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        req.url = rewrite(req.url);
        next();
      });
    },
  };
}

// 하위 경로에 올릴 때(GitHub Pages: /<저장소 이름>/) STPL_BASE로 준다. 기본은 루트.
const base = process.env.STPL_BASE ?? "/";

export default defineConfig({
  base,
  plugins: [react(), appRoute()],
  define: { global: "globalThis" },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        landing: resolve(__dirname, "index.html"),
        app: resolve(__dirname, "app/index.html"),
      },
    },
  },
});

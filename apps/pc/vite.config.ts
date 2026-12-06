import path from "node:path";

import vue from "@vitejs/plugin-vue";
import autoImport from "unplugin-auto-import/vite";
import { ElementPlusResolver } from "unplugin-vue-components/resolvers";
import components from "unplugin-vue-components/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    vue(),
    autoImport({
      resolvers: [ElementPlusResolver()],
    }),
    components({
      resolvers: [ElementPlusResolver()],
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: {
      "/api/ai/voice/live": {
        target: process.env.API_TARGET || "http://localhost:8080",
        ws: true,
      },
      "/api": process.env.API_TARGET || "http://localhost:8080",
    },
  },
});
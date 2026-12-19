import path from "node:path";

import vue from "@vitejs/plugin-vue";
import autoImport from "unplugin-auto-import/vite";
import IconsResolver from "unplugin-icons/resolver";
import Icons from "unplugin-icons/vite";
import { ElementPlusResolver } from "unplugin-vue-components/resolvers";
import components from "unplugin-vue-components/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    vue(),
    Icons({
      compiler: "vue3",
    }),
    autoImport({
      resolvers: [ElementPlusResolver(), IconsResolver()],
    }),
    components({
      resolvers: [ElementPlusResolver(), IconsResolver()],
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "element-plus": path.resolve(__dirname, "./node_modules/element-plus"),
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
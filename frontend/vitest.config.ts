import path from "node:path";
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: "jsdom",
      globals: false,
    },
    resolve: {
      alias: {
        "@call-calendar/api-client": path.resolve(__dirname, "../packages/api-client/src/index.ts"),
      },
    },
  }),
);

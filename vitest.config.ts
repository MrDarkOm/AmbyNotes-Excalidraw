import path from "node:path"
import {
  PLUGIN_ROOT,
  createHostNodeModulesPlugin,
  resolveHostDir,
} from "./scripts/resolve-host.mjs"

const hostDir = resolveHostDir()
// These packages take React from the host, so Node must not load them by itself.
const ownPackages = path.join(PLUGIN_ROOT, "node_modules").replaceAll(/[^\w/]/gu, ".")

export default {
  plugins: [createHostNodeModulesPlugin(hostDir)],
  resolve: {
    alias: [
      {
        find: "@amby/plugin-api/testing",
        replacement: path.join(hostDir, "src/components/workspace/plugins/plugin-api-testing.ts"),
      },
      {
        find: "@amby/plugin-api",
        replacement: path.join(hostDir, "src/components/workspace/plugins/plugin-api-runtime.ts"),
      },
      {
        find: "@",
        replacement: path.join(hostDir, "src"),
      },
    ],
  },
  server: {
    fs: {
      allow: [PLUGIN_ROOT, hostDir],
    },
  },
  test: {
    environment: "node",
    server: { deps: { inline: [new RegExp(ownPackages, "u")] } },
    testTimeout: 20_000,
    setupFiles: [path.join(hostDir, "vitest.setup.ts")],
    include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"],
  },
}

import { spawnSync } from "node:child_process"
import console from "node:console"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import process from "node:process"

import { PLUGIN_ROOT, hostBin, resolveHostDir } from "./resolve-host.mjs"

function runOrExit(command, args, { env = process.env, cwd = PLUGIN_ROOT } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: "inherit",
  })
  if (result.error) {
    throw result.error
  }
  process.exit(result.status ?? 1)
}

function runTypecheck(hostDir, extraArgs) {
  const tscBin = hostBin("tsc", hostDir)
  const tempDir = mkdtempSync(path.join(tmpdir(), "amby-excalidraw-tsc-"))
  const tempConfig = path.join(tempDir, "tsconfig.json")
  const toPosix = (p) => p.split(path.sep).join("/")

  const config = {
    extends: toPosix(path.join(PLUGIN_ROOT, "tsconfig.json")),
    compilerOptions: {
      types: ["node"],
      typeRoots: [toPosix(path.join(hostDir, "node_modules/@types"))],
      paths: {
        "@amby/plugin-api": [toPosix(path.join(hostDir, "packages/plugin-api/src/index.ts"))],
        "@amby/plugin-api/testing": [
          toPosix(path.join(hostDir, "packages/plugin-api/src/testing.ts")),
        ],
        "@/*": [toPosix(path.join(hostDir, "src/*"))],
        react: [toPosix(path.join(hostDir, "node_modules/@types/react/index.d.ts"))],
        "react-dom": [toPosix(path.join(hostDir, "node_modules/@types/react-dom/index.d.ts"))],
        "react-dom/*": [toPosix(path.join(hostDir, "node_modules/@types/react-dom/*"))],
        "react/jsx-runtime": [
          toPosix(path.join(hostDir, "node_modules/@types/react/jsx-runtime.d.ts")),
        ],
        "react/jsx-dev-runtime": [
          toPosix(path.join(hostDir, "node_modules/@types/react/jsx-dev-runtime.d.ts")),
        ],
        semver: [toPosix(path.join(hostDir, "node_modules/@types/semver/index.d.ts"))],
        "*": [
          toPosix(path.join(PLUGIN_ROOT, "node_modules/*")),
          toPosix(path.join(hostDir, "node_modules/*")),
          toPosix(path.join(hostDir, "node_modules/@types/*")),
        ],
      },
    },
    include: [
      toPosix(path.join(PLUGIN_ROOT, "src/**/*")),
      toPosix(path.join(PLUGIN_ROOT, "tests/**/*")),
      toPosix(path.join(PLUGIN_ROOT, "manifest.json")),
      toPosix(path.join(PLUGIN_ROOT, "versions.json")),
      toPosix(path.join(hostDir, "src/vite-env.d.ts")),
    ],
  }

  writeFileSync(tempConfig, JSON.stringify(config, null, 2), "utf8")
  try {
    const result = spawnSync(tscBin, ["-p", tempConfig, "--noEmit", ...extraArgs], {
      cwd: PLUGIN_ROOT,
      env: { ...process.env, AMBY_HOST_DIR: hostDir },
      stdio: "inherit",
    })
    if (result.error) throw result.error
    process.exit(result.status ?? 1)
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

const [tool, ...extraArgs] = process.argv.slice(2)
if (!tool) {
  console.error(
    "Usage: node scripts/run-tool.mjs <typecheck|test|test-watch|lint|format|format-check> [args...]",
  )
  process.exit(1)
}

const hostDir = resolveHostDir()
const env = {
  ...process.env,
  AMBY_HOST_DIR: hostDir,
  // CommonJS packages of the plugin find React of the host here.
  NODE_PATH: path.join(hostDir, "node_modules"),
}

switch (tool) {
  case "typecheck":
    runTypecheck(hostDir, extraArgs)
    break
  case "test":
    runOrExit(hostBin("vitest", hostDir), ["run", ...extraArgs], { env })
    break
  case "test-watch":
    runOrExit(hostBin("vitest", hostDir), [...extraArgs], { env })
    break
  case "lint":
    runOrExit(hostBin("eslint", hostDir), [".", "--max-warnings", "0", ...extraArgs], { env })
    break
  case "format":
    runOrExit(hostBin("prettier", hostDir), ["--write", ".", ...extraArgs], { env })
    break
  case "format-check":
    runOrExit(hostBin("prettier", hostDir), ["--check", ".", ...extraArgs], { env })
    break
  default:
    console.error(`Unknown tool: ${tool}`)
    process.exit(1)
}

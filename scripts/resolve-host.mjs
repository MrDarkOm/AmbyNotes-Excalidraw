import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import process from "node:process"
import { fileURLToPath, pathToFileURL } from "node:url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export const PLUGIN_ROOT = path.resolve(__dirname, "..")

export function readHostRef() {
  return JSON.parse(readFileSync(path.join(PLUGIN_ROOT, "amby-host.json"), "utf8"))
}

/**
 * Resolves the local `amby-notes` host checkout directory.
 * Uses `AMBY_HOST_DIR` when set, otherwise defaults to `../amby-notes`.
 */
export function resolveHostDir({ requireNodeModules = true } = {}) {
  const configured = (process.env.AMBY_HOST_DIR ?? "").trim()
  const hostDir = configured
    ? path.resolve(PLUGIN_ROOT, configured)
    : path.resolve(PLUGIN_ROOT, "../amby-notes")

  const pluginApiEntry = path.join(hostDir, "packages/plugin-api/src/index.ts")
  if (!existsSync(pluginApiEntry)) {
    const hostRef = readHostRef()
    throw new Error(
      `Amby Notes host checkout not found at ${hostDir} (missing packages/plugin-api/src/index.ts).\n` +
        `Check out ${hostRef.repo} at ref "${hostRef.ref}" to ../amby-notes or set AMBY_HOST_DIR.`,
    )
  }

  if (requireNodeModules && !existsSync(path.join(hostDir, "node_modules"))) {
    throw new Error(
      `Host node_modules missing at ${path.join(hostDir, "node_modules")}.\n` +
        `Run \`npm ci\` inside ${hostDir} first.`,
    )
  }

  return hostDir
}

export function createHostRequire(hostDir = resolveHostDir()) {
  return createRequire(path.join(hostDir, "package.json"))
}

/**
 * Dynamically imports a package from the host checkout's `node_modules`.
 */
export async function hostImport(specifier, hostDir = resolveHostDir()) {
  const hostRequire = createHostRequire(hostDir)
  try {
    const resolved = hostRequire.resolve(specifier)
    return await import(pathToFileURL(resolved).href)
  } catch (err) {
    // Fallback for pure-ESM packages whose exports only declare an `import` entry.
    const parts = specifier.startsWith("@")
      ? [specifier.split("/").slice(0, 2).join("/"), specifier.split("/").slice(2).join("/")]
      : [specifier.split("/")[0], specifier.split("/").slice(1).join("/")]
    const [pkgName, subpath] = parts
    const pkgDir = path.join(hostDir, "node_modules", pkgName)
    const pkgJsonPath = path.join(pkgDir, "package.json")
    if (!existsSync(pkgJsonPath)) throw err
    const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"))
    const exportKey = subpath ? `./${subpath}` : "."
    const target = pkg.exports?.[exportKey]
    const entry =
      typeof target === "string"
        ? target
        : (target?.import?.default ??
          target?.import ??
          target?.default ??
          (exportKey === "." ? (pkg.module ?? pkg.main) : null))
    if (typeof entry !== "string") throw err
    return await import(pathToFileURL(path.resolve(pkgDir, entry)).href)
  }
}

export function hostBin(name, hostDir = resolveHostDir()) {
  const binPath = path.join(hostDir, "node_modules", ".bin", name)
  if (!existsSync(binPath)) {
    throw new Error(`Host binary "${name}" not found at ${binPath}. Run \`npm ci\` in ${hostDir}.`)
  }
  return binPath
}

/**
 * Vite plugin that resolves bare npm specifiers of the plugin's own files against the host
 * checkout's `node_modules`. Excalidraw and what it needs come from this repository; only React is
 * taken from the host for them as well.
 */
export function createHostNodeModulesPlugin(hostDir = resolveHostDir()) {
  const fakeHostImporter = path.join(hostDir, "__amby_plugin_host_importer__.ts")
  const pluginPrefix = PLUGIN_ROOT + path.sep
  const ownPackages = path.join(PLUGIN_ROOT, "node_modules") + path.sep
  return {
    name: "amby-plugin-host-node-modules",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer) return null
      const cleanImporter = importer.split("?")[0]
      if (!cleanImporter.startsWith(pluginPrefix)) return null
      if (
        source.startsWith(".") ||
        source.startsWith("/") ||
        source.startsWith("\0") ||
        source.startsWith("node:") ||
        source.startsWith("@/") ||
        source === "@amby/plugin-api" ||
        source.startsWith("@amby/plugin-api/")
      ) {
        return null
      }
      const own = cleanImporter.startsWith(ownPackages) || source.startsWith("@excalidraw/")
      if (own && !/^react(?:-dom)?(?:\/|$)/u.test(source)) return null
      return this.resolve(source, fakeHostImporter, { ...options, skipSelf: true })
    },
  }
}

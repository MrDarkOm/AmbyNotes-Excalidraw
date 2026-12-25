import { Buffer } from "node:buffer"
import console from "node:console"
import crypto from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { pathToFileURL } from "node:url"

import {
  PLUGIN_ROOT,
  createHostNodeModulesPlugin,
  hostImport,
  resolveHostDir,
} from "./resolve-host.mjs"

const SRC_ROOT = path.join(PLUGIN_ROOT, "src")
const ENTRY = path.join(SRC_ROOT, "main.tsx")
const EDITOR = path.join(SRC_ROOT, "sketch-editor.tsx")
const STYLES = path.join(SRC_ROOT, "styles.css")
const MANIFEST_FILE = path.join(PLUGIN_ROOT, "manifest.json")
const VERSIONS_FILE = path.join(PLUGIN_ROOT, "versions.json")
const PACKAGE_JSON_FILE = path.join(PLUGIN_ROOT, "package.json")

const TRUSTED_PUBLIC_KEY_PLACEHOLDER = "0".repeat(64)
const EXCALIDRAW_DIST = path.join(PLUGIN_ROOT, "node_modules/@excalidraw/excalidraw/dist/prod")
/** The npm package of Excalidraw comes without its license text. */
const EXCALIDRAW_LICENSE = path.join(PLUGIN_ROOT, "licenses/excalidraw.txt")

/** Chinese glyphs, 12 MB: such text keeps the font of the system. */
const FONTS_LEFT_OUT = new Set(["Xiaolai"])

const STRICT_SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u

export const PLUGIN_API_VERSION = 1

export function readRepoManifest() {
  return JSON.parse(readFileSync(MANIFEST_FILE, "utf8"))
}

export function readVersionsMap() {
  return JSON.parse(readFileSync(VERSIONS_FILE, "utf8"))
}

export function readPackageJson() {
  return JSON.parse(readFileSync(PACKAGE_JSON_FILE, "utf8"))
}

export function validateRepoMetadata({
  manifest = readRepoManifest(),
  versions = readVersionsMap(),
  pkg = readPackageJson(),
  expectedTag,
} = {}) {
  if (manifest.id !== "amby.excalidraw") {
    throw new Error(
      `manifest.json id must be "amby.excalidraw", got ${JSON.stringify(manifest.id)}`,
    )
  }
  if (typeof manifest.version !== "string" || !STRICT_SEMVER_RE.test(manifest.version)) {
    throw new Error(
      `manifest.json version must be strict SemVer (X.Y.Z), got ${JSON.stringify(manifest.version)}`,
    )
  }
  if (
    typeof manifest.minAppVersion !== "string" ||
    !STRICT_SEMVER_RE.test(manifest.minAppVersion)
  ) {
    throw new Error(
      `manifest.json minAppVersion must be strict SemVer, got ${JSON.stringify(manifest.minAppVersion)}`,
    )
  }
  if (
    manifest.maxAppVersion !== undefined &&
    (typeof manifest.maxAppVersion !== "string" || !STRICT_SEMVER_RE.test(manifest.maxAppVersion))
  ) {
    throw new Error(
      `manifest.json maxAppVersion must be strict SemVer when set, got ${JSON.stringify(manifest.maxAppVersion)}`,
    )
  }
  if (manifest.apiVersion !== PLUGIN_API_VERSION) {
    throw new Error(
      `manifest.json apiVersion must be ${PLUGIN_API_VERSION}, got ${JSON.stringify(manifest.apiVersion)}`,
    )
  }
  if (pkg.version !== manifest.version) {
    throw new Error(
      `package.json version (${pkg.version}) does not match manifest.json version (${manifest.version})`,
    )
  }
  if (versions[manifest.version] !== manifest.minAppVersion) {
    throw new Error(
      `versions.json["${manifest.version}"] (${versions[manifest.version]}) must equal manifest.json minAppVersion (${manifest.minAppVersion})`,
    )
  }
  if (expectedTag !== undefined && expectedTag !== manifest.version) {
    throw new Error(
      `Release tag "${expectedTag}" must equal manifest.json version "${manifest.version}" (strict SemVer, no "v" prefix)`,
    )
  }
  return { manifest, versions, pkg }
}

export function rustTrustedPublicKeyHex(hostDir = resolveHostDir()) {
  const rustFile = path.join(hostDir, "src-tauri/src/package_manager/verification.rs")
  const source = readFileSync(rustFile, "utf8")
  const match = /pub const OFFICIAL_ED25519_PUBLIC_KEY_HEX: &str =\s*"([0-9a-f]{64})"/.exec(source)
  if (!match) throw new Error(`Cannot read the trusted public key from ${rustFile}`)
  return match[1]
}

export async function loadHostSigningModule(hostDir = resolveHostDir()) {
  const signingFile = path.join(hostDir, "scripts/module-signing-key.mjs")
  return import(pathToFileURL(signingFile).href)
}

export function sha256Hex(content) {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex")
}

export function canonicalManifestBytes(manifest) {
  const sortedChecksums = {}
  for (const k of Object.keys(manifest.checksums || {}).sort()) {
    sortedChecksums[k] = manifest.checksums[k]
  }

  const payload = {}
  if (manifest.apiVersion !== undefined) {
    payload.apiVersion = manifest.apiVersion
  }
  payload.checksums = sortedChecksums
  payload.entry = manifest.entry
  payload.formatVersion = manifest.formatVersion
  payload.id = manifest.id
  payload.kind = manifest.kind
  if (manifest.maxAppVersion !== undefined) {
    payload.maxAppVersion = manifest.maxAppVersion
  }
  payload.minAppVersion = manifest.minAppVersion
  payload.name = manifest.name
  payload.permissions = manifest.permissions
  payload.publisher = manifest.publisher
  if (manifest.style !== undefined) {
    payload.style = manifest.style
  }
  payload.version = manifest.version

  return Buffer.from(JSON.stringify(payload), "utf8")
}

export async function signManifest(unsignedManifest, signingKeyHex, keyId) {
  const bytes = canonicalManifestBytes(unsignedManifest)
  const privBytes = Uint8Array.from(Buffer.from(signingKeyHex, "hex"))
  const key = await crypto.subtle.importKey("pkcs8", privBytes, { name: "Ed25519" }, false, [
    "sign",
  ])
  const sigBuffer = await crypto.subtle.sign("Ed25519", key, bytes)
  const sigHex = Buffer.from(sigBuffer).toString("hex")

  return {
    ...unsignedManifest,
    signature: {
      keyId,
      sig: `ed25519:${sigHex}`,
    },
  }
}

export async function verifyManifestSignature(signedManifest, expectedPublicKeyHex, expectedKeyId) {
  if (!signedManifest?.signature) return false
  if (expectedKeyId && signedManifest.signature.keyId !== expectedKeyId) return false
  if (
    !expectedPublicKeyHex ||
    expectedPublicKeyHex === TRUSTED_PUBLIC_KEY_PLACEHOLDER ||
    !/^[0-9a-f]{64}$/i.test(expectedPublicKeyHex)
  ) {
    return false
  }
  const sig = signedManifest.signature.sig
  if (typeof sig !== "string" || !sig.startsWith("ed25519:")) return false
  const sigHex = sig.slice("ed25519:".length)
  if (!/^[0-9a-f]{128}$/i.test(sigHex)) return false

  const bytes = canonicalManifestBytes(signedManifest)
  const pubBytes = Uint8Array.from(Buffer.from(expectedPublicKeyHex, "hex"))
  const sigBytes = Uint8Array.from(Buffer.from(sigHex, "hex"))
  const key = await crypto.subtle.importKey("raw", pubBytes, { name: "Ed25519" }, false, ["verify"])
  return crypto.subtle.verify("Ed25519", key, sigBytes, bytes)
}

/**
 * Excalidraw asks a server for its fonts. Put them into the file, so that a drawing looks the same
 * offline and opening one tells nobody.
 */
function inlineFonts() {
  return {
    name: "excalidraw-inline-fonts",
    async transform(code, id) {
      if (!id.replaceAll("\\", "/").includes("@excalidraw/excalidraw/dist/prod")) return null
      const fonts = new Map()
      for (const [literal, , file, family] of code.matchAll(
        /(["'`])(?:\.?\/)?(fonts\/(\w+)\/[\w-]+\.woff2)\1/gu,
      )) {
        if (!FONTS_LEFT_OUT.has(family)) fonts.set(literal, file)
      }
      if (fonts.size === 0) return null
      let result = code
      for (const [literal, file] of fonts) {
        const font = await readFile(path.join(EXCALIDRAW_DIST, file))
        const url = `data:font/woff2;base64,${font.toString("base64")}`
        result = result.replaceAll(literal, () => JSON.stringify(url))
      }
      return { code: result, map: null }
    },
  }
}

/** The license texts of everything from npm that ended up in the file: they must travel with it. */
function licenseBanner(moduleIds) {
  const roots = new Set()
  for (const id of moduleIds) {
    const match = /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//u.exec(id.replaceAll("\\", "/"))
    if (match && existsSync(path.join(match[1], "package.json"))) roots.add(match[1])
  }
  const packages = new Map()
  for (const root of roots) {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
    const file = readdirSync(root).find((name) => /^licen[cs]e(?!-MPL)/iu.test(name))
    let text = file ? readFileSync(path.join(root, file), "utf8") : ""
    if (pkg.name === "@excalidraw/excalidraw") text = readFileSync(EXCALIDRAW_LICENSE, "utf8")
    const author = typeof pkg.author === "string" ? pkg.author : pkg.author?.name
    const source = pkg.homepage ?? pkg.repository?.url ?? pkg.repository ?? ""
    packages.set(
      pkg.name,
      `${pkg.name} ${pkg.version} (${pkg.license ?? "see below"}) ${source}\n` +
        (text || (author ? `Author: ${author}\n` : "")),
    )
  }
  if (packages.size === 0) return ""
  const notices = [...packages].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, notice]) => notice)
  const text = [
    "Excalidraw, modified for Amby. This file contains the following software:",
    ...notices.map((notice) => notice.trim()),
  ].join("\n\n----\n\n")
  return `/*!\n${text.replaceAll("*/", "* /")}\n*/\n`
}

/** Builds one ESM file without imports: React and `@amby/plugin-api` come from the running app. */
async function bundle({ entry, fileName, hostDir }) {
  const [{ build }, { default: react }, { sharedModuleImports }] = await Promise.all([
    hostImport("vite", hostDir),
    hostImport("@vitejs/plugin-react", hostDir),
    import(pathToFileURL(path.join(hostDir, "packages/plugin-api/shared-module-imports.mjs")).href),
  ])
  const result = await build({
    configFile: false,
    root: PLUGIN_ROOT,
    logLevel: "error",
    mode: "production",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [react(), sharedModuleImports(), createHostNodeModulesPlugin(hostDir), inlineFonts()],
    build: {
      write: false,
      sourcemap: false,
      minify: true,
      cssCodeSplit: false,
      lib: { entry, formats: ["es"], fileName: () => fileName },
      // `build.minify` leaves the spaces of an ES library in place.
      rolldownOptions: { output: { codeSplitting: false, minify: true } },
    },
  })
  const files = (Array.isArray(result) ? result : [result]).flatMap(({ output }) => output)
  const chunks = files.filter((file) => file.type === "chunk")
  if (chunks.length !== 1) throw new Error(`${fileName} was split into ${chunks.length} files`)
  const assets = files.filter((file) => file.type === "asset")
  const extra = assets.filter((file) => !file.fileName.endsWith(".css"))
  if (extra.length > 0) {
    throw new Error(`Not in the package: ${extra.map((file) => file.fileName).join(", ")}`)
  }
  return {
    code: licenseBanner(Object.keys(chunks[0].modules)) + chunks[0].code,
    css: assets.map(({ source }) => source.toString()),
  }
}

/**
 * Builds the `.amby-pkg`: a small entry that Amby reads at every start, the editor as a second file
 * that the entry loads on demand, and the styles.
 */
export async function buildPackage({
  hostDir = resolveHostDir(),
  outDir = path.join(PLUGIN_ROOT, "dist"),
  unsigned = false,
  signingKeyHex,
  keyId,
  expectedPublicKeyHex,
  pluginVersion,
  minAppVersion,
  maxAppVersion,
} = {}) {
  const { manifest: repoManifest } = validateRepoMetadata()
  const resolvedVersion = pluginVersion ?? repoManifest.version
  const resolvedMinAppVersion = minAppVersion ?? repoManifest.minAppVersion
  const resolvedMaxAppVersion = maxAppVersion ?? repoManifest.maxAppVersion

  const signingMod = await loadHostSigningModule(hostDir)
  const resolvedKeyId = keyId ?? signingMod.OFFICIAL_KEY_ID
  const resolvedExpectedPublicKey = expectedPublicKeyHex ?? rustTrustedPublicKeyHex(hostDir)

  let resolvedSigningKey = null
  if (!unsigned) {
    resolvedSigningKey = signingKeyHex ?? signingMod.loadSigningKeyHex()
    const derivedPub = signingMod.publicKeyHexFromPrivate(resolvedSigningKey)
    if (resolvedExpectedPublicKey === TRUSTED_PUBLIC_KEY_PLACEHOLDER) {
      throw new Error("Refusing to sign the package against placeholder public key")
    }
    if (derivedPub !== resolvedExpectedPublicKey) {
      throw new Error(
        "Signing key does not match the expected trusted public key in amby-notes; refusing to build.",
      )
    }
  }

  if (!existsSync(EXCALIDRAW_DIST)) {
    throw new Error("Excalidraw is not installed. Run `npm ci` in this repository first.")
  }
  const { buildTailwindUtilities } = await import(
    pathToFileURL(path.join(hostDir, "packages/plugin-api/build-tailwind.mjs")).href
  )
  // Vite takes the kind of a build from here: another value would bundle development code.
  const previousNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = "production"
  let parts
  try {
    parts = await Promise.all([
      bundle({ entry: ENTRY, fileName: "index.js", hostDir }),
      bundle({ entry: EDITOR, fileName: "editor.js", hostDir }),
      buildTailwindUtilities({
        pluginId: repoManifest.id,
        content: [
          path.join(SRC_ROOT, "**/*.{ts,tsx}"),
          "!" + path.join(SRC_ROOT, "**/*.test.{ts,tsx}"),
        ],
      }),
    ])
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousNodeEnv
  }
  const [entry, editor, utilities] = parts
  const files = {
    "index.js": entry.code,
    "editor.js": editor.code,
    // The library first, then the rules that change it.
    "styles.css": [...editor.css, utilities, readFileSync(STYLES, "utf8")].join("\n"),
  }

  const checksums = {}
  let installedSize = 0
  for (const [relPath, content] of Object.entries(files)) {
    checksums[relPath] = sha256Hex(content)
    installedSize += Buffer.byteLength(content, "utf8")
  }

  const unsignedManifest = {
    formatVersion: 1,
    id: repoManifest.id,
    name: repoManifest.name,
    version: resolvedVersion,
    publisher: repoManifest.author,
    kind: "official",
    apiVersion: PLUGIN_API_VERSION,
    minAppVersion: resolvedMinAppVersion,
    ...(resolvedMaxAppVersion ? { maxAppVersion: resolvedMaxAppVersion } : {}),
    entry: "index.js",
    style: "styles.css",
    permissions: ["ui-panel", "read-notes", "write-notes", "vault.read", "vault.write"],
    contributions: { fileHandlers: [".excalidraw", ".sketch"] },
    data: {
      namespace: "excalidraw",
      uninstallPolicy: "preserve",
    },
    checksums,
  }

  let finalManifest = unsignedManifest
  if (!unsigned) {
    finalManifest = await signManifest(unsignedManifest, resolvedSigningKey, resolvedKeyId)
    const verified = await verifyManifestSignature(
      finalManifest,
      resolvedExpectedPublicKey,
      resolvedKeyId,
    )
    if (!verified) {
      throw new Error("Self-verification failed for built amby.excalidraw package")
    }
  }

  const pkgPayload = {
    formatVersion: 1,
    manifest: finalManifest,
    files,
  }

  mkdirSync(outDir, { recursive: true })
  const filename = unsigned
    ? `${repoManifest.id}-${resolvedVersion}.unsigned.amby-pkg`
    : `${repoManifest.id}-${resolvedVersion}.amby-pkg`
  const packagePath = path.join(outDir, filename)
  const jsonStr = JSON.stringify(pkgPayload)
  writeFileSync(packagePath, jsonStr, "utf8")

  const downloadSize = Buffer.byteLength(jsonStr, "utf8")
  const sha256 = sha256Hex(jsonStr)

  return {
    filename,
    packagePath,
    manifest: finalManifest,
    files,
    sha256,
    downloadSize,
    installedSize,
    unsigned,
  }
}

/**
 * Verifies a built signed `.amby-pkg` archive on disk: structure, manifest version bounds,
 * SHA-256 checksums, and Ed25519 signature against the host's trusted official public key.
 * Refuses unsigned packages.
 */
export async function verifyBuiltPackage(
  packagePath,
  {
    hostDir = resolveHostDir(),
    expectedId,
    expectedVersion,
    expectedMinAppVersion,
    expectedMaxAppVersion,
    trustedKeyId,
    trustedPublicKeyHex,
  } = {},
) {
  const { manifest: repoManifest } = validateRepoMetadata()
  const signingMod = await loadHostSigningModule(hostDir)
  const id = expectedId ?? repoManifest.id
  const version = expectedVersion ?? repoManifest.version
  const minAppVersion = expectedMinAppVersion ?? repoManifest.minAppVersion
  const maxAppVersion = expectedMaxAppVersion ?? repoManifest.maxAppVersion
  const keyId = trustedKeyId ?? signingMod.OFFICIAL_KEY_ID
  const publicKeyHex = trustedPublicKeyHex ?? rustTrustedPublicKeyHex(hostDir)

  if (!existsSync(packagePath)) {
    throw new Error(`Package file does not exist: ${packagePath}`)
  }
  const raw = JSON.parse(readFileSync(packagePath, "utf8"))
  if (!raw || raw.formatVersion !== 1 || !raw.manifest || !raw.files) {
    throw new Error(`Invalid .amby-pkg structure in ${packagePath}`)
  }

  const { manifest, files } = raw
  if (manifest.formatVersion !== 1) {
    throw new Error(`Unsupported manifest formatVersion: ${manifest.formatVersion}`)
  }
  if (manifest.id !== id) {
    throw new Error(`Unexpected package id: expected ${id}, got ${manifest.id}`)
  }
  if (manifest.kind !== "official" || manifest.publisher !== "Amby") {
    throw new Error(
      `Package must be an official Amby package (got kind=${manifest.kind}, publisher=${manifest.publisher})`,
    )
  }
  if (manifest.apiVersion !== PLUGIN_API_VERSION) {
    throw new Error(
      `Unexpected package apiVersion: expected ${PLUGIN_API_VERSION}, got ${manifest.apiVersion}`,
    )
  }
  if (
    manifest.version !== version ||
    manifest.minAppVersion !== minAppVersion ||
    manifest.maxAppVersion !== maxAppVersion
  ) {
    throw new Error(
      `Package version mismatch: expected version=${version} min=${minAppVersion} max=${maxAppVersion}, ` +
        `got version=${manifest.version} min=${manifest.minAppVersion} max=${manifest.maxAppVersion}`,
    )
  }

  const declared = Object.keys(manifest.checksums ?? {}).sort()
  const actual = Object.keys(files).sort()
  if (declared.length === 0 || JSON.stringify(declared) !== JSON.stringify(actual)) {
    throw new Error("Package file list does not match manifest checksums")
  }
  if (!files[manifest.entry]) {
    throw new Error(`Package entry file missing: ${manifest.entry}`)
  }
  if (manifest.style !== undefined && typeof files[manifest.style] !== "string") {
    throw new Error(`Package style file missing: ${manifest.style}`)
  }
  for (const relPath of declared) {
    const computed = sha256Hex(files[relPath])
    if (computed.toLowerCase() !== String(manifest.checksums[relPath]).toLowerCase()) {
      throw new Error(`Checksum mismatch for ${relPath}`)
    }
  }

  const sigOk = await verifyManifestSignature(manifest, publicKeyHex, keyId)
  if (!sigOk) {
    throw new Error(`Invalid, missing, or untrusted Ed25519 signature in ${packagePath}`)
  }

  return manifest
}

async function runCli() {
  const args = process.argv.slice(2)

  const checkTagIndex = args.indexOf("--check-tag")
  if (checkTagIndex !== -1) {
    const tag = args[checkTagIndex + 1]
    if (!tag) {
      throw new Error("Usage: node scripts/build-package.mjs --check-tag <X.Y.Z>")
    }
    const { manifest } = validateRepoMetadata({ expectedTag: tag })
    console.log(
      `Metadata OK for release tag ${tag} (${manifest.id}, minAppVersion=${manifest.minAppVersion}, apiVersion=${manifest.apiVersion})`,
    )
    return
  }

  const verifyIndex = args.indexOf("--verify")
  if (verifyIndex !== -1) {
    const targetPath = args[verifyIndex + 1]
    if (!targetPath) {
      throw new Error("Usage: node scripts/build-package.mjs --verify <path-to-.amby-pkg>")
    }
    const manifest = await verifyBuiltPackage(path.resolve(targetPath))
    console.log(
      `Verified official package ${manifest.id}@${manifest.version} (key ${manifest.signature.keyId})`,
    )
    return
  }

  const unsigned = args.includes("--unsigned")
  const outDirIndex = args.indexOf("--out-dir")
  const outDir =
    outDirIndex !== -1 && args[outDirIndex + 1]
      ? path.resolve(args[outDirIndex + 1])
      : path.join(PLUGIN_ROOT, "dist")

  const built = await buildPackage({ outDir, unsigned })
  console.log(`Built ${built.filename}${unsigned ? " (unsigned — not for release)" : ""}`)
  console.log(`  SHA-256:   ${built.sha256}`)
  console.log(`  Download:  ${built.downloadSize} bytes`)
  console.log(`  Installed: ${built.installedSize} bytes`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error("Package build failed:", err.message)
    process.exit(1)
  })
}

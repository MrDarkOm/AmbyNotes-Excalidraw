import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, beforeAll, expect, it } from "vitest"
import repoManifest from "../manifest.json"

const builder = await import(
  /* @vite-ignore */
  pathToFileURL(path.resolve(import.meta.dirname, "../scripts/build-package.mjs")).href
)
const { generateKeyPair } = await builder.loadHostSigningModule()
const keys = generateKeyPair()
const trust = { trustedPublicKeyHex: keys.publicKeyHex, trustedKeyId: "test" }

let dir: string
let built: { packagePath: string; files: Record<string, string> }

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "amby-excalidraw-pkg-"))
  built = await builder.buildPackage({
    outDir: dir,
    signingKeyHex: keys.privateKeyHex,
    keyId: "test",
    expectedPublicKeyHex: keys.publicKeyHex,
  })
}, 60_000)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it("keeps the editor out of the entry, which Amby reads at every start", () => {
  expect(Object.keys(built.files).sort()).toEqual(["editor.js", "index.js", "styles.css"])
  expect(built.files["index.js"].length).toBeLessThan(100_000)
  expect(built.files["index.js"]).toMatch(/load\(["`]editor\.js["`]\)/u)
  expect(built.files["editor.js"]).toContain("SketchEditor")
})

it("carries the fonts inside, except the Chinese one", () => {
  const editor = built.files["editor.js"]
  expect(editor.match(/data:font\/woff2;base64,/gu)!.length).toBeGreaterThan(15)
  expect(editor).not.toMatch(/fonts\/(?!Xiaolai)\w+\/[\w-]+\.woff2/u)
})

it("says that Excalidraw is modified and carries its license", () => {
  expect(repoManifest.name).toBe("Excalidraw")
  expect(repoManifest.description).toContain("modified for Amby")
  const editor = built.files["editor.js"]
  expect(editor.startsWith("/*!\nExcalidraw, modified for Amby.")).toBe(true)
  expect(editor).toContain("Copyright (c) 2020 Excalidraw")
  expect(editor).toMatch(/^roughjs [\d.]+ \(MIT\)/mu)
})

it("is signed, and a changed package is refused", async () => {
  const manifest = await builder.verifyBuiltPackage(built.packagePath, trust)
  expect(manifest).toMatchObject({ id: "amby.excalidraw", version: repoManifest.version })
  await expect(builder.verifyBuiltPackage(built.packagePath)).rejects.toThrow("signature")

  const changed = JSON.parse(readFileSync(built.packagePath, "utf8"))
  changed.files["editor.js"] += "\n"
  const changedPath = path.join(dir, "changed.amby-pkg")
  writeFileSync(changedPath, JSON.stringify(changed))
  await expect(builder.verifyBuiltPackage(changedPath, trust)).rejects.toThrow("Checksum mismatch")
})

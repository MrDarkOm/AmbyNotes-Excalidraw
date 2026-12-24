import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

const PLUGIN_ROOT = path.resolve(import.meta.dirname, "..")
const SRC_ROOT = path.join(PLUGIN_ROOT, "src")

const FORBIDDEN_HOST_SINGLETON_PACKAGES = new Set([
  "react-i18next",
  "i18next",
  "@tauri-apps/api/event",
  "@tiptap/pm/state",
  "@tiptap/pm/view",
])

function walkAllSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkAllSourceFiles(full))
    } else if (/\.(ts|tsx|js|jsx|mts|mjs)$/u.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

function escapesPluginRepo(importerFile: string, specifier: string): boolean {
  if (specifier.startsWith("@/")) return true
  if (specifier.startsWith(".")) {
    const resolved = path.resolve(path.dirname(importerFile), specifier)
    return resolved !== PLUGIN_ROOT && !resolved.startsWith(PLUGIN_ROOT + path.sep)
  }
  return false
}

function collectSpecifiers(
  file: string,
  includeViMocks: boolean,
): Array<{ specifier: string; line: number; valueImport: boolean }> {
  const sourceText = readFileSync(file, "utf8")
  const sf = ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") || file.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const found: Array<{ specifier: string; line: number; valueImport: boolean }> = []

  const record = (specifier: string, node: ts.Node, valueImport: boolean) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    found.push({ specifier, line: line + 1, valueImport })
  }

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause
      const hasValue =
        !clause ||
        (!clause.isTypeOnly &&
          (Boolean(clause.name) ||
            (clause.namedBindings !== undefined &&
              (ts.isNamespaceImport(clause.namedBindings) ||
                clause.namedBindings.elements.some((el) => !el.isTypeOnly)))))
      record(node.moduleSpecifier.text, node, hasValue)
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const hasValue =
        !node.isTypeOnly &&
        (!node.exportClause ||
          !ts.isNamedExports(node.exportClause) ||
          node.exportClause.elements.some((el) => !el.isTypeOnly))
      record(node.moduleSpecifier.text, node, hasValue)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      record(node.arguments[0].text, node, true)
    } else if (
      includeViMocks &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "vi" &&
      (node.expression.name.text === "mock" || node.expression.name.text === "doMock") &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      record(node.arguments[0].text, node, true)
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      record(node.argument.literal.text, node, false)
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return found
}

describe("plugin boundary", () => {
  it("forbids any file under src/ from importing @/... or escaping the plugin repo", () => {
    const violations: string[] = []

    for (const file of walkAllSourceFiles(SRC_ROOT)) {
      const isTestOrSupport =
        /\.test\.(ts|tsx|js|jsx|mts|mjs)$/u.test(file) || /\.test-support\.(ts|tsx)$/u.test(file)
      for (const { specifier, line, valueImport } of collectSpecifiers(file, true)) {
        if (escapesPluginRepo(file, specifier)) {
          violations.push(`${path.relative(PLUGIN_ROOT, file)}:${line} imports "${specifier}"`)
        } else if (!isTestOrSupport && specifier === "@amby/plugin-api/testing") {
          violations.push(
            `${path.relative(PLUGIN_ROOT, file)}:${line} runtime file imports "${specifier}"`,
          )
        } else if (
          !isTestOrSupport &&
          valueImport &&
          FORBIDDEN_HOST_SINGLETON_PACKAGES.has(specifier)
        ) {
          violations.push(
            `${path.relative(PLUGIN_ROOT, file)}:${line} runtime file imports host singleton "${specifier}"`,
          )
        }
      }
    }

    expect(violations).toEqual([])
  })
})

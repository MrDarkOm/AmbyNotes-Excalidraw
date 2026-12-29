import { expect, it } from "vitest"
import { resources } from "./locales/resources"
import { sceneDefaults, settingFields, sketchSettings } from "./sketch-settings"

const defaults = () => Object.fromEntries(settingFields.map((field) => [field.key, field.default]))

it("changes nothing about a drawing that was saved with its own grid", () => {
  const applied = sceneDefaults(sketchSettings(defaults()), {
    gridModeEnabled: true,
    objectsSnapModeEnabled: true,
  })
  expect(applied).not.toHaveProperty("gridModeEnabled")
  expect(applied).not.toHaveProperty("objectsSnapModeEnabled")
  expect(applied).not.toHaveProperty("exportScale")
})

it("sets the tools, the export and the grid of a new drawing as chosen", () => {
  const values = {
    ...defaults(),
    grid: true,
    snap: true,
    fontFamily: "code",
    fontSize: 28,
    strokeWidth: "4",
    strokeStyle: "dashed",
    roughness: "0",
    fillStyle: "hachure",
    exportBackground: false,
    exportScale: "3",
  }
  expect(sceneDefaults(sketchSettings(values), {})).toMatchObject({
    gridModeEnabled: true,
    objectsSnapModeEnabled: true,
    currentItemFontFamily: 8,
    currentItemFontSize: 28,
    currentItemStrokeWidth: 4,
    currentItemStrokeStyle: "dashed",
    currentItemRoughness: 0,
    currentItemFillStyle: "hachure",
    exportBackground: false,
    exportScale: 3,
  })
})

it("has every text of the settings in every language", () => {
  const keys = settingFields.flatMap((field) => [
    field.label,
    field.section ?? "",
    ...(field.type === "select" ? field.options.map((option) => option.label) : []),
  ])
  for (const [language, bundle] of Object.entries(resources)) {
    for (const key of keys) {
      const text = key
        .split(".")
        .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], bundle)
      // Font names and "1x" are written the same everywhere.
      if (key.includes(".")) expect(text, `${language} ${key}`).toBeTruthy()
    }
  }
})

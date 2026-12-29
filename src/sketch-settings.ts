import type { PluginSettingField } from "@amby/plugin-api"

/** Excalidraw's ids of the fonts it offers for new text. */
const FONTS = { hand: 5, normal: 6, code: 8 } as const

const option = (value: string, label = `settings.${value}`) => ({ value, label })

export const settingFields: readonly PluginSettingField[] = [
  {
    key: "theme",
    section: "settings.sections.look",
    type: "select",
    label: "settings.theme",
    default: "app",
    options: [option("app", "settings.themeApp"), option("light"), option("dark")],
  },
  {
    key: "grid",
    section: "settings.sections.drawings",
    type: "toggle",
    label: "settings.grid",
    default: false,
  },
  {
    key: "snap",
    section: "settings.sections.drawings",
    type: "toggle",
    label: "settings.snap",
    default: false,
  },
  {
    key: "fontFamily",
    section: "settings.sections.text",
    type: "select",
    label: "settings.fontFamily",
    default: "hand",
    options: [
      option("hand", "Excalifont"),
      option("normal", "Nunito"),
      option("code", "Comic Shanns"),
    ],
  },
  {
    key: "fontSize",
    section: "settings.sections.text",
    type: "number",
    label: "settings.fontSize",
    default: 20,
    min: 8,
    max: 200,
  },
  {
    key: "strokeWidth",
    section: "settings.sections.lines",
    type: "select",
    label: "settings.strokeWidth",
    default: "2",
    options: [
      option("1", "settings.thin"),
      option("2", "settings.medium"),
      option("4", "settings.thick"),
    ],
  },
  {
    key: "strokeStyle",
    section: "settings.sections.lines",
    type: "select",
    label: "settings.strokeStyle",
    default: "solid",
    options: [option("solid"), option("dashed"), option("dotted")],
  },
  {
    key: "roughness",
    section: "settings.sections.lines",
    type: "select",
    label: "settings.roughness",
    default: "1",
    options: [
      option("0", "settings.neat"),
      option("1", "settings.sketchy"),
      option("2", "settings.rough"),
    ],
  },
  {
    key: "fillStyle",
    section: "settings.sections.lines",
    type: "select",
    label: "settings.fillStyle",
    default: "solid",
    options: [option("solid"), option("hachure"), option("cross-hatch", "settings.crossHatch")],
  },
  {
    key: "exportBackground",
    section: "settings.sections.export",
    type: "toggle",
    label: "settings.exportBackground",
    default: true,
  },
  {
    key: "exportDark",
    section: "settings.sections.export",
    type: "toggle",
    label: "settings.exportDark",
    default: false,
  },
  {
    key: "exportScale",
    section: "settings.sections.export",
    type: "select",
    label: "settings.exportScale",
    default: "auto",
    options: [
      option("auto", "settings.auto"),
      option("1", "1x"),
      option("2", "2x"),
      option("3", "3x"),
    ],
  },
  {
    key: "exportScene",
    section: "settings.sections.export",
    type: "toggle",
    label: "settings.exportScene",
    default: false,
  },
]

export interface SketchSettings {
  theme: "app" | "light" | "dark"
  grid: boolean
  snap: boolean
  /** What Excalidraw's appState starts with, whatever the drawing says. */
  appState: Record<string, unknown>
}

/** From the values Amby read, which fit the fields; without them, the defaults of the fields. */
export function sketchSettings(values?: Record<string, unknown>): SketchSettings {
  const value = {
    ...Object.fromEntries(settingFields.map((field) => [field.key, field.default])),
    ...values,
  }
  return {
    theme: value.theme as SketchSettings["theme"],
    grid: value.grid === true,
    snap: value.snap === true,
    appState: {
      currentItemFontFamily: FONTS[value.fontFamily as keyof typeof FONTS],
      currentItemFontSize: value.fontSize,
      currentItemStrokeWidth: Number(value.strokeWidth),
      currentItemStrokeStyle: value.strokeStyle,
      currentItemRoughness: Number(value.roughness),
      currentItemFillStyle: value.fillStyle,
      exportBackground: value.exportBackground,
      exportWithDarkMode: value.exportDark,
      exportEmbedScene: value.exportScene,
      ...(value.exportScale === "auto" ? {} : { exportScale: Number(value.exportScale) }),
    },
  }
}

/** Grid and snapping are a drawing's own once it says so; the setting is for one that does not. */
export function sceneDefaults(
  settings: SketchSettings,
  saved: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...settings.appState,
    ...("gridModeEnabled" in saved ? {} : { gridModeEnabled: settings.grid }),
    ...("objectsSnapModeEnabled" in saved ? {} : { objectsSnapModeEnabled: settings.snap }),
  }
}

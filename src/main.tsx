import type { DocumentEditorProps, ExtensionApi, ModuleDefinition } from "@amby/plugin-api"
import * as React from "react"
import manifest from "../manifest.json"
import { resources } from "./locales/resources"
import { SKETCH_PLUGIN_ID } from "./sketch-constants"
import { settingFields, sketchSettings, type SketchSettings } from "./sketch-settings"

type EditorPart = typeof import("./sketch-editor")

/** Null until read: the editor takes its starting state once. */
function useSketchSettings(api: ExtensionApi): SketchSettings | null {
  const [settings, setSettings] = React.useState<SketchSettings | null>(() =>
    // An Amby that cannot draw the fields has nothing saved to read.
    typeof api.settings?.values === "function" ? null : sketchSettings(),
  )
  React.useEffect(() => {
    if (typeof api.settings?.values !== "function") return
    let current = true
    const read = () =>
      api.settings.values(settingFields).then(
        (values) => current && setSettings(sketchSettings(values)),
        () => current && setSettings((known) => known ?? sketchSettings()),
      )
    void read()
    const stop = api.settings.onChange(() => void read())
    return () => {
      current = false
      stop()
    }
  }, [api])
  return settings
}

const plugin: ModuleDefinition = {
  settingFields,
  manifest: {
    formatVersion: 1,
    id: SKETCH_PLUGIN_ID,
    name: manifest.name,
    version: manifest.version,
    publisher: "Amby",
    kind: "official",
    minAppVersion: manifest.minAppVersion,
    permissions: ["ui-panel", "read-notes", "write-notes", "vault.read", "vault.write"],
    contributions: {
      fileHandlers: [".excalidraw", ".sketch"],
    },
    data: {
      namespace: "excalidraw",
      uninstallPolicy: "preserve",
    },
  },
  activate: (api) => {
    for (const [language, bundle] of Object.entries(resources)) {
      api.i18n.addResources(language, bundle)
    }
    api.documentEditors.register({
      layer: "sketch",
      load: async () => {
        // Amby reads this file at every start, the editor only when the first drawing opens. A build
        // drops the import, so the editor stays out of this file.
        const { SketchEditor }: EditorPart = import.meta.env.DEV
          ? await import("./sketch-editor")
          : await api.package.load<EditorPart>("editor.js")
        const Editor = (props: DocumentEditorProps) => {
          const settings = useSketchSettings(api)
          return settings ? (
            <SketchEditor {...props} readFile={api.readFile} settings={settings} />
          ) : null
        }
        return { default: Editor }
      },
    })
    api.files.register({
      extension: ".excalidraw",
      moduleId: SKETCH_PLUGIN_ID,
      viewKind: "sketch",
    })
    api.files.register({
      extension: ".sketch",
      moduleId: SKETCH_PLUGIN_ID,
      viewKind: "sketch",
    })
  },
}

export default plugin

import type { DocumentEditorProps, ModuleDefinition } from "@amby/plugin-api"
import manifest from "../manifest.json"
import { resources } from "./locales/resources"
import { SKETCH_PLUGIN_ID } from "./sketch-constants"

type EditorPart = typeof import("./sketch-editor")

const plugin: ModuleDefinition = {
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
        const Editor = (props: DocumentEditorProps) => (
          <SketchEditor {...props} readFile={api.readFile} />
        )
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

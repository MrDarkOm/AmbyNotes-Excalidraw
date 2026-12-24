# Amby Notes — Excalidraw (`amby.excalidraw`)

Official plugin for [Amby Notes](https://github.com/MrDarkOm/amby-notes): draw by hand in `.excalidraw` files, with cards that show your notes. The editor is [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT).

The file format, saving, recovery and conflicts belong to Amby; this repository holds the editor, its texts and styles, and the package build.

## Local development

1. Check out `MrDarkOm/amby-notes` next to this repository and run `npm ci` in both. For another checkout set `AMBY_HOST_DIR=/path/to/amby-notes`. React, the plugin API and all tools come from there; only Excalidraw is installed here.
2. Checks: `npm run typecheck`, `lint`, `format:check`, `test`, `build:unsigned`, or all of them with `npm run verify`.
3. Run it inside Amby: `npm run dev` or `npm run tauri dev` in `amby-notes` finds `../AmbyNotes-Excalidraw` by itself. For another place set `AMBY_DEV_PLUGINS=/path/to/AmbyNotes-Excalidraw`. Then install Excalidraw in Settings → Plugins, or open a drawing.

## The package

- `index.js`: the entry. Amby reads it at every start, so the editor must stay out of it.
- `editor.js`: Excalidraw and the editor, loaded with `api.package.load("editor.js")` when the first drawing opens.
- `styles.css`: the styles of Excalidraw, then the utilities and `src/styles.css`.

The fonts are inside `editor.js`, so drawings look the same offline and nothing is asked from a server. Xiaolai (Chinese, 12 MB) is left out: such text uses the font of the system.

## Releases

Versions are independent of the app and follow SemVer without a `v`. The Actions secret `AMBY_MODULE_SIGNING_KEY` must hold the official key; never commit or print it.

1. Update `version` and `minAppVersion` in `manifest.json`, `version` in `package.json`, and add the pair to `versions.json`.
2. Run `npm run verify` and commit on `main`.
3. Push a tag with the exact version. The `Release` workflow checks, builds, signs and publishes the package.

## License

GNU Affero General Public License v3.0 only. See [LICENSE](LICENSE).

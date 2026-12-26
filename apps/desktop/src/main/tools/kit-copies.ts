// What the gate tool carries of its checkout besides the two definitions (app-update T8.9, W-33's M2 half;
// docs/app-updates.md §9.5 "P8's sell-gate values, the M2 half"): every file of `model-manifests/` and of `app-skills/`,
// and `apps/desktop/package.json`, each as its text, taken in at build time through Vite's import.meta.glob (`?raw`: the
// file's text, embedded; nothing reads the checkout at run time). The globs and nothing else: assert-commercial-drive.ts
// reads them, and tests/helpers/kit-release.ts answers this module whole when it builds a tool for a test Kit. Each export
// maps a file's glob key (its path from this folder, as Vite spells a relative pattern's match) to its text. Vite's glob
// leaves out dot files and node_modules/; the paths below climb from src/main/tools to the checkout's top.

/** Vite's import.meta.glob in the one form used here (the form assert-commercial-drive.ts uses for the definitions). */
interface RawGlob {
  glob(pattern: string, options: { readonly eager: true; readonly import: 'default'; readonly query: '?raw' }): Readonly<Record<string, unknown>>
}

/** Every file under the checkout's model-manifests/ (runtime-sources.yaml too: the gate leaves it to the definitions). */
export const MODEL_MANIFESTS = (import.meta as unknown as RawGlob).glob('../../../../../model-manifests/**/*', { eager: true, import: 'default', query: '?raw' })

/** Every file under the checkout's app-skills/. */
export const APP_SKILLS = (import.meta as unknown as RawGlob).glob('../../../../../app-skills/**/*', { eager: true, import: 'default', query: '?raw' })

/** The checkout's apps/desktop/package.json: its `version` is the version the tool was built for. */
export const DESKTOP_PACKAGE = (import.meta as unknown as RawGlob).glob('../../../package.json', { eager: true, import: 'default', query: '?raw' })

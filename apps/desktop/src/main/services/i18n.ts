import {
  resolveUiLanguage,
  t,
  type DataPlace,
  type MessageKey,
  type MessageParams,
  type UiLanguage,
  type UiLanguageSetting
} from '../../shared/i18n'

// Main-process UI language (i18n record §3.2 D-L3, §3.3 D-L5): a cached RESOLVED
// language for everything the main process emits to the user (transient errors,
// notices, dialog titles — never strings persisted to the DB, which stay canonical
// English per D-L4).
//
// Lifecycle: initialized from `app.getLocale()` once Electron is ready (the best
// guess while settings are unreadable), then re-resolved from the real
// `AppSettings.uiLanguage` whenever settings become readable (plaintext startup,
// after unlock/create) and whenever a settings patch changes `uiLanguage`. The OS
// locale is cached alongside so 'system' keeps resolving without touching Electron —
// which also keeps this module testable in plain node.

let osLocale = 'en'
let language: UiLanguage = 'en'
// #1146: where this start's data lies. Until `initBackend` has decided it, the texts read as on a drive.
let dataPlace: DataPlace = 'drive'

/** Set the OS locale (from `app.getLocale()`, valid after whenReady) and resolve as 'system'. */
export function initMainI18n(locale: string | null | undefined): void {
  osLocale = locale && locale.length > 0 ? locale : 'en'
  language = resolveUiLanguage('system', osLocale)
}

/** Re-resolve from the user's setting (call when settings become readable or change). */
export function applyUiLanguageSetting(setting: UiLanguageSetting): void {
  language = resolveUiLanguage(setting, osLocale)
}

/** The currently cached resolved language (diagnostics/tests). */
export function mainUiLanguage(): UiLanguage {
  return language
}

/** Set where the data lies (#1146): `initBackend` calls it once per start, before anything there can throw. */
export function setMainDataPlace(place: DataPlace): void {
  dataPlace = place
}

/** Where the data lies: what `tMain` words its texts by, and what the failure state tells the gate. */
export function mainDataPlace(): DataPlace {
  return dataPlace
}

/** Translate a main-side EMISSION (D-L5), worded for where the data lies. Persisted strings must NOT go through this. */
export function tMain(key: MessageKey, params?: MessageParams): string {
  return t(language, key, params, dataPlace)
}

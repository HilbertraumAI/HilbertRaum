import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import {
  isUiLanguage,
  resolveUiLanguage,
  t,
  tCount,
  type CountMessageKey,
  type DataPlace,
  type MessageKey,
  type MessageParams,
  type UiLanguage,
  type UiLanguageSetting
} from '@shared/i18n'
import type { DataPlaceInfo } from '@shared/types'

// Renderer-side language resolution (i18n record §3.2, D-L2/D-L3) — the theme.ts
// pattern: settings live in the possibly-encrypted DB and are unreadable pre-unlock,
// so the gate resolves from a localStorage MIRROR of the last resolved language
// (a UI preference, not user data — the ChatScreen list-collapse precedent), falling
// back to `navigator.language`. Once settings load (and on every Settings patch),
// `applyLanguageSetting` re-resolves, updates `<html lang>`, and rewrites the mirror.

/** localStorage key mirroring the last RESOLVED language (a registered `UiLanguage` code). */
export const UI_LANGUAGE_STORAGE_KEY = 'hilbertraum.uiLanguage'

/** The mirrored language, or null when there is none or this build doesn't register it (a
 *  newer build's language, junk): the gate then follows the OS locale. */
function readMirror(): UiLanguage | null {
  try {
    const value = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY)
    return isUiLanguage(value) ? value : null
  } catch {
    return null
  }
}

function writeMirror(lang: UiLanguage): void {
  try {
    window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, lang)
  } catch {
    /* mirror is best-effort — worst case the next gate follows the OS language */
  }
}

// #1146: where this start's data lies, as main told it with the first workspace state. The provider holds it for every
// screen; this copy serves the one text rendered outside the provider (main.tsx's last-resort error screen). In memory
// only, never mirrored like the language: the same computer can start from a drive today and without one tomorrow.
let toldPlace: DataPlace = 'drive'

/** Where the data lies, for a lookup outside the provider: `drive` until main has told it. */
export function currentDataPlace(): DataPlace {
  return toldPlace
}

/** Pre-unlock language: the mirror if present, else the OS (browser) locale. */
export function resolvePreUnlockLanguage(): UiLanguage {
  return readMirror() ?? resolveUiLanguage('system', navigator.language)
}

export interface I18n {
  /** The resolved language everything currently renders in. */
  lang: UiLanguage
  t: (key: MessageKey, params?: MessageParams) => string
  tCount: (keyBase: CountMessageKey, count: number, params?: MessageParams) => string
  /**
   * Re-resolve from a (possibly changed) `AppSettings.uiLanguage`: called when
   * settings load after unlock and when the Settings picker patches the value.
   * Updates `<html lang>` + the localStorage mirror alongside the rendered language.
   */
  applyLanguageSetting: (setting: UiLanguageSetting) => void
  /** Where the data lies (#1146), or null before main has told it (`t` then words a text as on a drive). */
  dataPlace: DataPlaceInfo | null
  /** Take over what main told: `t`/`tCount` show the `@computer` form of a text while the data is on the computer. */
  applyDataPlace: (info: DataPlaceInfo) => void
}

function applyResolved(setting: UiLanguageSetting): UiLanguage {
  const lang = resolveUiLanguage(setting, navigator.language)
  document.documentElement.lang = lang
  writeMirror(lang)
  return lang
}

function bind(
  lang: UiLanguage,
  dataPlace: DataPlaceInfo | null,
  appliers: Pick<I18n, 'applyLanguageSetting' | 'applyDataPlace'>
): I18n {
  const place = dataPlace?.place
  return {
    lang,
    t: (key, params) => t(lang, key, params, place),
    tCount: (keyBase, count, params) => tCount(lang, keyBase, count, params, place),
    dataPlace,
    ...appliers
  }
}

function tellPlace(info: DataPlaceInfo): void {
  toldPlace = info.place
}

// Default value so components render standalone (component tests without the
// provider): a working ENGLISH binding. applyLanguageSetting still maintains
// <html lang> + the mirror, but cannot re-render — only the provider can.
const I18nContext = createContext<I18n>(
  bind('en', null, {
    applyLanguageSetting: (setting) => {
      applyResolved(setting)
    },
    applyDataPlace: tellPlace
  })
)

/** The bound `t`/`tCount` + resolved language + the setting applier. */
export function useT(): I18n {
  return useContext(I18nContext)
}

export function I18nProvider({ children }: { children: ReactNode }): JSX.Element {
  // Initial language = the pre-unlock resolution, so the gate (and the first paint)
  // is already in the right language with zero stored state on a German OS.
  const [lang, setLang] = useState<UiLanguage>(resolvePreUnlockLanguage)
  const [dataPlace, setDataPlace] = useState<DataPlaceInfo | null>(null)

  // Keep <html lang> in step with whatever is rendered (the pre-unlock value too).
  // The mirror is only written on an explicit applyLanguageSetting — a resolved
  // SETTING — never from the pre-unlock guess.
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  // Identity-stable applier (audit FE-5): it only needs the (stable) `setLang`, so a
  // useCallback([]) keeps its reference constant across renders. Consumers that list it in an
  // effect's deps (App.tsx's policy/settings effect) therefore no longer re-fire purely because
  // the UI language changed — the feedback path the previous useMemo([lang]) created.
  const applyLanguageSetting = useCallback(
    (setting: UiLanguageSetting) => setLang(applyResolved(setting)),
    []
  )

  // #1146: identity-stable for the same reason.
  const applyDataPlace = useCallback((info: DataPlaceInfo) => {
    tellPlace(info)
    setDataPlace(info)
  }, [])

  // `value` still re-binds on `lang` so `t`/`tCount` render in the current language (and on the place, told once per
  // start); only the appliers' identity is pinned.
  const value = useMemo(
    () => bind(lang, dataPlace, { applyLanguageSetting, applyDataPlace }),
    [lang, dataPlace, applyLanguageSetting, applyDataPlace]
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

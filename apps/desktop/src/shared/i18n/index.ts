import { en } from './en'
import { de } from './de'
import { es } from './es'
import { fr } from './fr'
import { it } from './it'
import { nl } from './nl'
import { pl } from './pl'
import { tr } from './tr'
import { ru } from './ru'
import { uk } from './uk'
import {
  UI_LANGUAGE_CODES,
  placedKeyFor,
  pluralKeyFor,
  resolveUiLanguageIn,
  uiLanguageInfo,
  type ComputerForm,
  type DataPlace,
  type UiCatalog,
  type UiLanguage,
  type UiLanguageSetting
} from './languages'

// Hand-rolled, typed i18n for the registered UI languages (i18n record §3.1, D-L1, D-L9):
// synchronous flat-catalog lookup with `{name}` interpolation and plural forms chosen by
// each language's own rule (`languages.ts` holds the registry).
// Importable from BOTH processes (like `shared/types.ts`); no dependency, no async
// resource loading, nothing fetched at runtime — the catalogs are bundled statically.
//
// Fallback contract (D-L8 keeps the existing English test assertions authoritative):
// an unknown key or a missing interpolation param falls back to the ENGLISH string
// (worst case the raw key), never to an exception or an empty render.

export { en } from './en'
export { de } from './de'
export {
  UI_LANGUAGES,
  UI_LANGUAGE_CODES,
  cldrPlural,
  isUiLanguage,
  isUiLanguageSetting,
  placedKeyFor,
  pluralKeyFor,
  resolveUiLanguageIn,
  uiLanguageInfo
} from './languages'
export type {
  CatalogFor,
  CatalogKeyFor,
  DataPlace,
  PluralCategory,
  UiCatalog,
  UiLanguage,
  UiLanguageInfo,
  UiLanguageSetting
} from './languages'

/** Every key a catalog holds, derived from the English source-of-truth catalog: the message keys and their second
 *  forms (`<key>@computer`, #1146). */
export type CatalogKey = keyof typeof en

/** Every key a caller may name. The `@computer` forms are left out: only the lookups below pick them, by the place. */
export type MessageKey = Exclude<CatalogKey, `${string}${ComputerForm}${string}`>

/** Interpolation params for `{name}` placeholders. */
export type MessageParams = Record<string, string | number>

/** The bases of the complete `<base>.one` / `<base>.other` pairs among `Keys`. */
type CountBaseOf<Keys extends string> = {
  [K in Keys]: K extends `${infer Base}.one` ? (`${Base}.other` extends Keys ? Base : never) : never
}[Keys]

/**
 * Key bases usable with `tCount`: keys that exist as a complete
 * `<base>.one` / `<base>.other` pair in the catalog.
 */
export type CountMessageKey = CountBaseOf<MessageKey>

/** Every plural base a catalog holds, the `@computer` ones included. */
export type CatalogCountKey = CountBaseOf<CatalogKey>

// One catalog per registered language, each checked against its own required key set
// (`UiCatalog`). Leaving a registered code out of this map is a compile error.
const CATALOGS: { readonly [C in UiLanguage]: UiCatalog<C> } = { en, de, es, fr, it, nl, pl, tr, ru, uk }

/** `lang`'s catalog as a plain string map, for a lookup by a computed key. */
function catalogOf(lang: UiLanguage): Record<string, string> {
  return CATALOGS[lang]
}

/**
 * `lang`'s own entry for `key`, or `undefined`. Own properties only: a plain read would find
 * an inherited member (`toString`, `__proto__`) for a cast key and hand `interpolate` a
 * function or an object instead of taking the unknown-key path.
 */
function entryOf(lang: UiLanguage, key: string): string | undefined {
  const catalog = catalogOf(lang)
  return Object.hasOwn(catalog, key) ? catalog[key] : undefined
}

/**
 * The key `base` is looked up under with the data at `place` (#1146): its `@computer` form where English has one. English
 * decides for every language, because the typecheck holds the catalogs to its key set.
 */
function placed(base: string, place: DataPlace): string {
  return placedKeyFor(base, place, (key) => Object.hasOwn(en, key))
}

/** Dev-only diagnostics for fallbacks; never throws, silent in production builds. */
function warnDev(message: string): void {
  try {
    if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') return
    console.warn(`[i18n] ${message}`)
  } catch {
    /* diagnostics only */
  }
}

/** Replace `{name}` placeholders; flags placeholders that had no param supplied. */
function interpolate(
  template: string,
  params?: MessageParams
): { text: string; missingParam: boolean } {
  let missingParam = false
  const text = template.replace(/\{(\w+)\}/g, (raw, name: string) => {
    const value = params?.[name]
    if (value === undefined) {
      missingParam = true
      return raw
    }
    return String(value)
  })
  return { text, missingParam }
}

/**
 * Look up `key` in `lang`'s catalog and interpolate `params`. Synchronous by design
 * (D-L8). Falls back to the English string on an unknown key or a missing param
 * (unresolved placeholders there stay literal — visible, never a crash).
 *
 * `place` is where the app's data lies (#1146): with `computer`, a text that has an `@computer` form shows that form.
 * The bound lookups pass it (`tMain` in main, `useT()` in the renderer). Left out it is `drive`, the text as it stands
 * under its key: what `t('en', …)` stores in the database never depends on the place.
 */
export function t(lang: UiLanguage, key: MessageKey, params?: MessageParams, place: DataPlace = 'drive'): string {
  const shown = placed(key, place)
  return render(lang, shown, shown, params)
}

/**
 * The lookup behind `t` and `tCount`. `englishKey` is the key the English fallback
 * reads: `key` itself for `t`; for `tCount` the English form of the same count, because
 * a plural form English does not have (Russian `.few`) has no English entry.
 */
function render(
  lang: UiLanguage,
  key: string,
  englishKey: string,
  params?: MessageParams
): string {
  const localized = entryOf(lang, key)
  if (localized === undefined) {
    // Unreachable for real keys (typecheck enforces catalog parity) — runtime guard
    // for casts/persisted junk.
    warnDev(`unknown message key '${key}'`)
  } else {
    const result = interpolate(localized, params)
    if (!result.missingParam) return result.text
    // Missing-param diagnostic for EVERY language (full-audit 2026-07-11 CODE-45): it used
    // to fire only on the non-EN path, so on the EN dev/CI default a forgotten param
    // shipped a literal '{name}' silently. Rendering is unchanged — EN still falls through
    // to the English interpolation below (same text, placeholder left visibly literal);
    // non-EN still falls back to the English string.
    warnDev(
      `missing param for '${key}' (${lang})${lang === 'en' ? '' : ' — falling back to English'}`
    )
  }
  const english = entryOf('en', englishKey)
  if (english === undefined) return key
  return interpolate(english, params).text
}

/**
 * Plural-aware lookup: renders the form of `<keyBase>` that `lang`'s plural rule selects
 * for `count` (D-L1). English and German keep the exact `count === 1` rule (`.one` for
 * exactly 1, else `.other`), so two variants suffice for them; a language with more
 * forms carries them in its catalog as `<keyBase>.few` / `.many`. `{count}` is always
 * available as a param (a caller may pass its own pre-formatted `count`). `place` as in `t`.
 */
export function tCount(
  lang: UiLanguage,
  keyBase: CountMessageKey,
  count: number,
  params?: MessageParams,
  place: DataPlace = 'drive'
): string {
  const base = placed(keyBase, place)
  const keyIn = (language: UiLanguage): string => {
    const catalog = catalogOf(language)
    return pluralKeyFor(uiLanguageInfo(language), base, count, (key) =>
      Object.hasOwn(catalog, key)
    )
  }
  return render(lang, keyIn(lang), keyIn('en'), { count, ...params })
}

/**
 * Resolve the effective UI language from the setting + an OS locale (D-L2): an explicit
 * registered language wins. 'system' (or a value this build does not know) follows the
 * OS locale's primary subtag — `de`, `de-AT`, `de_CH`, … mean German — when that
 * language is registered, and is English otherwise. Tolerates null/empty locales
 * (→ English).
 */
export function resolveUiLanguage(
  setting: UiLanguageSetting,
  osLocale: string | null | undefined
): UiLanguage {
  return resolveUiLanguageIn(UI_LANGUAGE_CODES, setting, osLocale)
}

import { afterEach, describe, it, expect } from 'vitest'
import {
  applyUiLanguageSetting,
  initMainI18n,
  mainDataPlace,
  mainUiLanguage,
  setMainDataPlace,
  tMain
} from '../../src/main/services/i18n'
import { t, UI_LANGUAGE_CODES } from '../../src/shared/i18n'

// Phase 39 — the main process's cached resolved language (i18n record §3.2 D-L3 /
// §3.3 D-L5): OS-locale guess until settings are readable, then the real setting;
// tMain() localizes ephemeral emissions like the gate's wrong-password message.
// Plain-node testable: the module never touches Electron (the locale is passed in).

describe('main-process i18n cache', () => {
  it('initializes from the OS locale (the pre-settings guess)', () => {
    initMainI18n('de-AT')
    expect(mainUiLanguage()).toBe('de')
    initMainI18n('en-US')
    expect(mainUiLanguage()).toBe('en')
    initMainI18n(undefined)
    expect(mainUiLanguage()).toBe('en')
  })

  it('re-resolves from the setting once readable; "system" keeps using the cached OS locale', () => {
    initMainI18n('de-DE')
    applyUiLanguageSetting('en') // user chose English on a German OS
    expect(mainUiLanguage()).toBe('en')
    applyUiLanguageSetting('system') // back to following the (cached) OS locale
    expect(mainUiLanguage()).toBe('de')
  })

  it('tMain localizes the wrong-password emission; English stays byte-identical (D-L5)', () => {
    initMainI18n('en-US')
    // The exact pre-i18n literal — the unlock gate copy must not move in English.
    expect(tMain('main.workspace.wrongPassword')).toBe(
      "That password didn't unlock your workspace. Check it and try again."
    )
    applyUiLanguageSetting('de')
    expect(tMain('main.workspace.wrongPassword')).toBe(
      'Dieses Passwort hat deinen Arbeitsbereich nicht entsperrt. Prüf es und versuch es noch einmal.'
    )
    // Reset for any later test in this worker (module-level cache).
    initMainI18n('en-US')
  })

  // #1146: main's own texts (refusals, dialogs) name the place the start found, in whatever language is set later.
  describe('where the data lies', () => {
    afterEach(() => {
      setMainDataPlace('drive')
      initMainI18n('en-US')
    })

    it('until the start has decided it, a text reads as on a drive', () => {
      expect(mainDataPlace()).toBe('drive')
      expect(tMain('main.workspace.exists')).toBe(t('en', 'main.workspace.exists', undefined, 'drive'))
    })

    it('with the data on the computer, tMain names the computer, through a change of language too', () => {
      setMainDataPlace('computer')
      expect(tMain('main.workspace.exists')).toBe(
        'A workspace already exists on this computer, so no new one was created. Unlock it with its password.'
      )
      applyUiLanguageSetting('de')
      expect(tMain('main.download.notEnoughSpace', { needed: '5 GB', free: '1 GB' })).toBe(
        t('de', 'main.download.notEnoughSpace', { needed: '5 GB', free: '1 GB' }, 'computer')
      )
      expect(tMain('main.workspace.exists')).toContain('Auf diesem Computer')
    })
  })

  // Chromium's `app.getLocale()` can report a bare language ('ru'), the way the main process
  // starts before settings are readable: each registered language starts main in that language.
  it.each(UI_LANGUAGE_CODES.filter((code) => code !== 'en'))(
    'an OS locale of %s starts main in that language, and tMain speaks it',
    (code) => {
      try {
        initMainI18n(code)
        expect(mainUiLanguage()).toBe(code)
        expect(tMain('main.workspace.wrongPassword')).toBe(t(code, 'main.workspace.wrongPassword'))
        expect(tMain('main.workspace.wrongPassword')).not.toBe(t('en', 'main.workspace.wrongPassword'))
      } finally {
        initMainI18n('en-US')
      }
    }
  )
})

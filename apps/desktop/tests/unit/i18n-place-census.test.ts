import { describe, it, expect } from 'vitest'
import { en, UI_LANGUAGE_CODES, type UiLanguage } from '../../src/shared/i18n'
import { catalogOf } from '../helpers/i18n-catalogs'

// #1146: a text that names the drive as the place of the user's data is false when the data is on the computer. Such a
// text has a second form, `<key>@computer`, which the lookups show there (`shared/i18n`). This census holds every catalog
// to that: a text that names a drive has a computer form, or it stands on one of the lists below with the reason why not.
//
// Each language is searched for its own word, not for the English one: a translation may say "drive" where English says
// "on disk" or names no place at all. What a word search cannot see is a text that names the place in other words.

type Catalog = Readonly<Record<string, string>>

/** Whole words only, for the languages where the word also begins or ends other words (French "sélecteur"). */
const words = (...forms: string[]): RegExp => new RegExp(`(?<!\\p{L})(?:${forms.join('|')})(?!\\p{L})`, 'iu')

/** How each language says "drive" (and "disk", where a catalog uses that word for it). */
const DRIVE_WORDS: { readonly [C in UiLanguage]: RegExp } = {
  en: words('drives?'),
  de: /laufwerk|datenträger/i,
  es: words('unidad(?:es)?', 'discos?'),
  fr: words('disques?', 'lecteurs?'),
  it: words('unità', 'disc(?:o|hi)'),
  nl: /schijf|schijven/i,
  pl: /dysk|nośnik/i,
  tr: /sürücü|disk/i,
  ru: /диск|накопител/i,
  uk: /диск|накопичувач/i
}

/** Texts that name a drive in English and keep their wording wherever the data is. */
const KEEPS: readonly { readonly reason: string; readonly keys: readonly string[] }[] = [
  {
    reason: 'they say where the data is, and the screen picks them by the place',
    keys: [
      'gate.place.onComputer',
      'gate.place.onComputerNew',
      'gate.place.computerAlso',
      'privacy.data.place.drive',
      'privacy.data.place.computerOtherDrive'
    ]
  },
  {
    reason: 'the question where to keep the data: it names the other drive the app was started from, with the data not there yet',
    keys: [
      'gate.place.drive.label',
      'gate.place.drive.off',
      'gate.place.drive.tooSmall',
      'gate.place.computer.detail',
      'gate.place.working',
      'gate.place.error.notWritable',
      'gate.place.error.other',
      'gate.place.done.text'
    ]
  },
  {
    reason: 'drives in general, or the drive a knowledge-pack file lies on',
    keys: [
      'models.noChecksum.hint',
      'models.download.withdrawn',
      'settings.network.hint',
      'settings.developer.hint',
      'privacy.network.hint',
      'privacy.protection.plainWarning',
      'skills.import.error.absolutePath',
      'main.zim.articleUnavailable',
      'chat.article.unavailable',
      'packs.state.missingTitle'
    ]
  },
  {
    reason: 'shown only where a policy file turned something off, and only a prepared drive has one (a policy that could not be read has its own text, without a drive: models.downloads.policyUnread)',
    keys: ['models.downloads.blockedByPolicy', 'settings.localApi.policyOff', 'main.download.policyDisabled']
  },
  {
    reason: 'speed and free space of the storage: a computer’s own storage is a drive too',
    keys: [
      'models.usesSpace',
      'perf.verdict.notChecked',
      'perf.tile.drive',
      'perf.rating.slowDrive',
      'perf.step.drive',
      'perf.observed.hint',
      'diag.bench.driveWrite',
      'main.benchmark.warnDriveProbe',
      'main.benchmark.warnSpeedSkipped'
    ]
  },
  {
    reason: 'a Diagnostics row about a drive’s own record, whose value says so where there is none',
    keys: ['diag.app.driveVersion', 'diag.app.noInstallMarker', 'diag.paths.prepared']
  },
  {
    reason: 'said only with the data on a drive: on the computer the download keeps its general text (downloads.ts)',
    keys: ['main.download.fileTooBigForDrive']
  },
  {
    reason: 'a drive that is used on several computers: with the data on the computer the Performance screen leaves them out (DataPlaceTexts.test.tsx)',
    keys: ['perf.others.title', 'perf.others.hint', 'perf.others.none', 'perf.model.perDrive']
  },
  {
    reason: 'only a damaged app gets here, because it brings its own download lists; what the text advises is for a drive set up with the scripts',
    keys: [
      'docs.scan.ocrMissingOffline',
      'docs.photo.ocrMissingOffline',
      'main.ocr.noSources',
      'main.ocr.sourcesMismatch',
      'main.engine.unverifiablePlaceholder'
    ]
  },
  {
    reason: 'shown only on a prepared drive',
    keys: [
      'main.workspace.schemaUnreadable',
      'main.workspace.newerInProgress',
      'main.dialog.helperBlocked.text',
      'main.dialog.goBackBlocked.text'
    ]
  }
]

/**
 * Texts that name a drive in one other sense only: these words are left out of the search, in every language, and any
 * other drive in the same text counts, so "on this drive" cannot come back beside them.
 */
const KEEPS_WORDS: readonly { readonly reason: string; readonly keys: readonly string[]; readonly words: { readonly [C in UiLanguage]: string } }[] = [
  {
    reason: 'the way for a drive somebody set up with the scripts, beside the download for everybody else',
    keys: ['docs.scan.ocrMissing', 'main.task.needsOcr'],
    words: {
      en: 'a drive you set up yourself',
      de: 'einem selbst eingerichteten Laufwerk',
      es: 'una unidad que hayas configurado tú',
      fr: 'un disque que vous avez préparé vous-même',
      it: 'un’unità che hai configurato tu',
      nl: 'een schijf die je zelf hebt ingesteld',
      pl: 'samodzielnie skonfigurowanym dysku',
      tr: 'sürücüyü kendiniz kurduysanız',
      ru: 'вы настраивали диск сами',
      uk: 'ви самі налаштовували диск'
    }
  },
  {
    reason: 'the speed of the storage: a computer’s own storage is a drive too',
    keys: ['models.verifyAllHint'],
    words: {
      en: 'a slow drive',
      de: 'einem langsamen Laufwerk',
      es: 'una unidad lenta',
      fr: 'un disque lent',
      it: 'un’unità lenta',
      nl: 'een trage schijf',
      pl: 'powolnym dysku',
      tr: 'yavaş bir sürücüde',
      ru: 'медленном диске',
      uk: 'повільному диску'
    }
  }
]

/**
 * Excused as a group, so a new `updates.*` text that names a drive passes here undecided: update import, staging, the card
 * after an update and "Go back" show on a prepared drive only, and their texts for the other cases say "computer".
 */
const DRIVE_ONLY_PREFIX = 'updates.'
/** `updates.*` texts that show everywhere, with the data on the computer too: decided one by one like any other text. */
const SHOWN_EVERYWHERE: readonly string[] = ['updates.support.what']

/** Texts that name a drive only in the languages listed, not in English. */
const KEEPS_IN: readonly { readonly reason: string; readonly keys: Readonly<Record<string, readonly UiLanguage[]>> }[] = [
  {
    reason: 'English says "on disk": the storage a file lies on, wherever that is',
    keys: {
      'models.tech.sizeOnDisk': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'models.verifyTitle': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'perf.model.line.one': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'perf.model.line.other': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'packs.removeBody': ['de', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'translate.file.err.noPath': ['de', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'main.ingest.sourceMissing': ['fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'main.docs.previewGone': ['fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'main.docs.exportGone': ['fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'],
      'settings.workspace.plaintextHint': ['de']
    }
  },
  {
    reason: 'the question where to keep the data, English "an external disk": drives of that kind in general',
    keys: { 'gate.place.drive.detail': ['es', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'] }
  },
  {
    reason: 'Turkish uses one word for a drive and for a graphics driver',
    keys: { 'diag.gpu.tryHint': ['tr'] }
  }
]

/** Computer forms that may name a drive: here it is the one the app was started from, which must not be pulled out. */
const FORMS_NAMING_A_DRIVE: readonly string[] = ['gate.unlock.sessionNotClosed@computer']

const MARK = '@computer'

interface CensusLists {
  /** Keys excused in every language. */
  readonly keeps: readonly string[]
  /** Keys excused in the named languages only. */
  readonly keepsIn: Readonly<Record<string, readonly string[]>>
  /** Keys that may name a drive in these words only, by language. */
  readonly keepsWords: Readonly<Record<string, Readonly<Record<string, string>>>>
  /** Computer forms that may name a drive. */
  readonly forms: readonly string[]
}

/** The key English holds `key`'s text under: a plural form English does not have (`.few`, `.many`) goes with `.other`. */
function englishKeyOf(key: string, english: Catalog): string {
  return Object.hasOwn(english, key) ? key : key.replace(/\.[^.]+$/, '.other')
}

/** Whether `key`'s text has a computer form. In a plural the mark stands on the base, before the form's own name. */
function hasComputerForm(key: string, english: Catalog): boolean {
  const plural = /^(.+)\.(one|other)$/.exec(key)
  return Object.hasOwn(english, `${key}${MARK}`) || (plural !== null && Object.hasOwn(english, `${plural[1]}${MARK}.${plural[2]}`))
}

/** Everything the census finds wrong: a text without its form, a form that still names the drive, a stale list entry. */
function placeProblems(
  catalogs: Readonly<Record<string, Catalog>>,
  drive: Readonly<Record<string, RegExp>>,
  { keeps, keepsIn, keepsWords, forms }: CensusLists
): string[] {
  const english = catalogs.en
  const problems: string[] = []
  const naming = new Set<string>()
  for (const [language, catalog] of Object.entries(catalogs)) {
    for (const [key, text] of Object.entries(catalog)) {
      if (!drive[language].test(text)) continue
      const listed = englishKeyOf(key, english)
      naming.add(listed)
      const words = keepsWords[listed]?.[language]
      if (key.includes(MARK)) {
        if (!forms.includes(key)) problems.push(`${language}: ${key} still names a drive`)
      } else if (words !== undefined) {
        if (drive[language].test(text.replace(words, ''))) problems.push(`${language}: ${key} names a drive besides “${words}”`)
      } else if (
        !(key.startsWith(DRIVE_ONLY_PREFIX) && !SHOWN_EVERYWHERE.includes(key)) &&
        !hasComputerForm(listed, english) &&
        !keeps.includes(listed) &&
        !(keepsIn[listed] ?? []).includes(language)
      ) {
        problems.push(`${language}: ${key} names a drive and has no computer form`)
      }
    }
  }
  const all = [...keeps, ...Object.keys(keepsIn), ...Object.keys(keepsWords), ...forms]
  for (const key of all) {
    if (!naming.has(key)) problems.push(`stale entry ${key}: no text of that key names a drive`)
    else if (!forms.includes(key) && hasComputerForm(key, english)) problems.push(`stale entry ${key}: it has a computer form`)
    if (all.indexOf(key) !== all.lastIndexOf(key)) problems.push(`${key} is listed twice`)
  }
  return problems
}

const catalogs: Record<string, Catalog> = Object.fromEntries(UI_LANGUAGE_CODES.map((code) => [code, catalogOf(code)]))

describe('every text that names a drive is true with the data on the computer, or is on a list (#1146)', () => {
  it('has a computer form or a reviewed reason, in every language', () => {
    expect(
      placeProblems(catalogs, DRIVE_WORDS, {
        keeps: KEEPS.flatMap(({ keys }) => keys),
        keepsIn: Object.fromEntries(KEEPS_IN.flatMap(({ keys }) => Object.entries(keys))),
        keepsWords: Object.fromEntries(KEEPS_WORDS.flatMap(({ keys, words }) => keys.map((key) => [key, words]))),
        forms: FORMS_NAMING_A_DRIVE
      }),
      'give the text a `<key>@computer` form (every catalog), or list it with the reason why it stays'
    ).toEqual([])
  })

  // A pattern that misses its own language's word would let every text through. Every catalog names the drive nearly
  // everywhere English does, so a pattern that finds few of those texts is wrong.
  it.each(UI_LANGUAGE_CODES)('%s: the search finds the language’s own word for a drive', (code) => {
    const named = Object.keys(en).filter((key) => key in catalogs[code] && DRIVE_WORDS.en.test(catalogs.en[key]))
    const found = named.filter((key) => DRIVE_WORDS[code].test(catalogs[code][key]))
    expect(named.length).toBeGreaterThan(0)
    expect(found.length / named.length).toBeGreaterThan(0.95)
  })
})

describe('the census on fixture catalogs (what it must catch)', () => {
  const word = { en: DRIVE_WORDS.en, ru: DRIVE_WORDS.ru }
  const english: Catalog = {
    'docs.stays': 'Everything stays on this drive.',
    'docs.stays@computer': 'Everything stays on this computer.',
    'docs.pages.one': '{count} page read on this drive',
    'docs.pages.other': '{count} pages read on this drive',
    'docs.pages@computer.one': '{count} page read on this computer',
    'docs.pages@computer.other': '{count} pages read on this computer',
    'perf.speed': 'Drive speed',
    'docs.add': 'Not installed. Add it on a drive you set up yourself.',
    'docs.gone': 'The file is gone.'
  }
  const russian: Catalog = {
    ...english,
    'docs.stays': 'Все остается на этом диске.',
    'docs.pages.one': '{count} страница на этом диске',
    'docs.pages.few': '{count} страницы на этом диске',
    'docs.pages.other': '{count} страницы на этом диске',
    'perf.speed': 'Скорость диска',
    'docs.add': 'Не установлено. Если вы настраивали диск сами, добавьте.'
  }
  const lists: CensusLists = {
    keeps: ['perf.speed'],
    keepsIn: {},
    keepsWords: { 'docs.add': { en: 'a drive you set up yourself', ru: 'вы настраивали диск сами' } },
    forms: []
  }

  it.each<[string, Catalog, Catalog, CensusLists, string[]]>([
    ['nothing in a complete pair of catalogs, plural forms included', english, russian, lists, []],
    [
      'a text without a computer form',
      { ...english, 'docs.new': 'Kept on this drive.' },
      russian,
      lists,
      ['en: docs.new names a drive and has no computer form']
    ],
    [
      'a translation that names the drive where English does not',
      english,
      { ...russian, 'docs.gone': 'Файла нет на диске.' },
      lists,
      ['ru: docs.gone names a drive and has no computer form']
    ],
    [
      'a computer form that still names the drive',
      english,
      { ...russian, 'docs.stays@computer': 'Все остается на этом диске.' },
      lists,
      ['ru: docs.stays@computer still names a drive']
    ],
    [
      'an entry whose text got its computer form',
      { ...english, 'perf.speed@computer': 'Storage speed' },
      russian,
      lists,
      ['stale entry perf.speed: it has a computer form']
    ],
    [
      'an entry whose text names no drive any more',
      { ...english, 'perf.speed': 'Speed' },
      { ...russian, 'perf.speed': 'Скорость' },
      lists,
      ['stale entry perf.speed: no text of that key names a drive']
    ],
    [
      'the place beside the words a text may keep',
      english,
      { ...russian, 'docs.add': 'На этом диске его нет. Если вы настраивали диск сами, добавьте.' },
      lists,
      ['ru: docs.add names a drive besides “вы настраивали диск сами”']
    ],
    [
      'a language that is not on a one-language entry',
      english,
      { ...russian, 'docs.gone': 'Файла нет на диске.' },
      { ...lists, keepsIn: { 'docs.gone': ['uk'] } },
      ['ru: docs.gone names a drive and has no computer form']
    ]
  ])('%s', (_what, enCatalog, ruCatalog, given, problems) => {
    expect(placeProblems({ en: enCatalog, ru: ruCatalog }, word, given)).toEqual(problems)
  })
})

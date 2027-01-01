import type { en } from './en'

// The GERMAN catalog. Typed against the English source-of-truth catalog, so a missing,
// stale, or extra key is a `npm run typecheck` failure — no partial catalogs, ever
// (i18n record §3.1, D-L1). The other catalogs (`es.ts`, `fr.ts`, `it.ts`, `nl.ts`, `pl.ts`,
// `tr.ts`, `ru.ts`, `uk.ts`) are typed `UiCatalog<'<code>'>` instead (D-L10), which adds their
// language's extra plural forms and leaves out `packExport.*`; for German that type is this
// same `Record<CatalogKey, string>`.
//
// Style (i18n record §3.5, D-L7): informal „du", lowercase „du/dein" mid-sentence,
// consistently — including errors and the gate. The copy ADAPTS the friendly spec-§11.4
// tone rather than translating literally. The product name "HilbertRaum" is
// never translated (D-L4 note); language names in the picker stay untranslated.
//
// Glossary (§3.5) — keep terms consistent across ALL German copy:
//   workspace                  → Arbeitsbereich
//   drive                      → Laufwerk
//   vault / encrypted workspace→ verschlüsselter Arbeitsbereich
//   model                      → Modell (AI model → KI-Modell)
//   document                   → Dokument
//   re-index                   → neu indexieren
//   offline                    → offline
//   "Ask my documents"         → „Meine Dokumente fragen"
//   lock / unlock              → sperren / entsperren
//   password                   → Passwort
//   settings                   → Einstellungen
//   demo mode                  → Demo-Modus (hyphenated everywhere, #829)
//   plaintext (developer) mode → unverschlüsselt (Entwickler)
//   data folder                → Datenordner (#1146)
//   user account               → Benutzerkonto (#1146)
//
// EP-1 review glossary (P5 native pass — MIRROR of the canonical record in
// design-guidelines §7; change BOTH together):
//   evidence                   → Nachweis(e) — das SUBSTANTIV „Beleg“ ist verboten; das
//                                Verb „belegen“ ist die sanktionierte Form, wo es um
//                                Gestütztheit geht („Geprüft — belegt“, „Er allein belegt
//                                nicht …“)
//   review (the artifact)      → Prüfung (evidence review → Nachweis-Prüfung)
//   review item                → Prüfpunkt
//   evidence pack              → Nachweispaket
//   citation / source marker   → Quellenverweis (nie „Quellenangabe“/„Zitat“)
//   whole-document provenance  → Herkunft aus einer Gesamtdokument-Analyse; die Negation
//                                ist immer „keine satzgenauen Quellenverweise“
//   direct excerpt             → direkter Auszug
//   source (document)          → Quelle / Quelldokument
//   reviewer                   → Prüfer (label) / die prüfende Person (prose)
//   mark ready / reopen        → Prüfung abschließen / Prüfung wieder öffnen
//   outdated                   → veraltet
//   review creation            → „Anlegen der Prüfung“ (die ANTWORT ist „erstellt“ —
//                                nie mischen)

export const de: Record<keyof typeof en, string> = {
  // ---- App shell ----
  'nav.aria': 'Hauptnavigation',
  'nav.home': 'Start',
  'nav.chat': 'Chat',
  // 'Dokumente'/'Einstellungen' are plain strings. Soft hyphens (U+00AD) were once added here for
  // narrow-rail break points but were REMOVED in bad4eaf ("unbreak rail labels"). Do NOT re-add
  // them: the marketing walker (renderer/preview/preview.tsx) matches nav labels by exact
  // textContent, so a soft hyphen would silently break its navigation. rail-labels.test.ts +
  // i18n.test.ts also pin the plain values.
  'nav.documents': 'Dokumente',
  'nav.translate': 'Übersetzen',
  'nav.images': 'Bilder',
  'nav.models': 'KI-Modell',
  'nav.performance': 'Leistung',
  'nav.settings': 'Einstellungen',
  'app.lockNow': 'Jetzt sperren',
  'app.lockNowTitle': 'Arbeitsbereich wieder verschlüsseln und sperren',
  'app.noticeDetails': 'Details',
  // #530: the engine notice leads to the AI Model screen, where the engine banner names the fix.
  'app.noticeGoToModels': 'KI-Modell öffnen',
  'app.fatal.title': 'Die App konnte nicht starten',
  'app.loadingWorkspace': 'Arbeitsbereich wird geladen…',
  'app.loadingScreen': 'Wird geladen…',

  // ---- Error boundary (ErrorBoundary.tsx — audit FE-1) ----
  'errorBoundary.title': 'Auf diesem Bildschirm ist etwas schiefgelaufen',
  'errorBoundary.body':
    'Dieser Bildschirm ist auf ein unerwartetes Problem gestoßen. Deine Arbeit und deine Daten ' +
    'sind sicher — es ist nichts verloren gegangen. Versuch es noch einmal oder geh zurück zum Start.',
  'errorBoundary.retry': 'Noch einmal versuchen',
  'errorBoundary.home': 'Zum Start',
  'errorBoundary.app.title': 'Die App ist auf ein Problem gestoßen',
  'errorBoundary.app.body':
    'Etwas Unerwartetes ist passiert. Deine Daten auf dem Laufwerk sind sicher. Lade neu, um ' +
    'fortzufahren.',
  'errorBoundary.app.body@computer':
    'Etwas Unerwartetes ist passiert. Deine Daten auf diesem Computer sind sicher. Lade neu, um ' +
    'fortzufahren.',
  'errorBoundary.app.reload': 'Neu laden',

  // ---- Home ----
  'home.headline.ready': 'Bereit zum Chatten.',
  'home.headline.starting': 'Gleich bereit…',
  'home.headline.almost': 'Fast fertig eingerichtet.',
  'home.lead':
    'Ein privater KI-Arbeitsbereich, komplett offline. Deine Fragen, Dokumente und ' +
    'Chat-Verläufe bleiben auf diesem Gerät.',
  // {folder} ist der wörtliche Ordnername auf dem Laufwerk (nicht übersetzt); die UI hebt ihn fett hervor.
  'home.preflight.continue':
    'Du kannst trotzdem fortfahren. Wenn sich die App nicht öffnet, findest du die ' +
    'Anleitung zur Fehlerbehebung im Ordner {folder} auf dem Laufwerk.',
  'home.preflight.continue@computer':
    'Du kannst trotzdem fortfahren. Wenn sich die App nicht öffnet, sieh in der Anleitung zur ' +
    'Fehlerbehebung in der HilbertRaum-Dokumentation nach.',
  // §5 item 22 (a): DREI Meldungen, weil es drei verschiedene Sachverhalte sind. Die mittlere
  // trägt bewusst keine Aktion — eine Prüfung läuft bereits.
  'home.moved.restored':
    'HilbertRaum wurde zuletzt an einem anderen Computer benutzt. Die Werte für diesen Computer ' +
    'stammen aus einer früheren Prüfung vom {when} — gerade eben wurde nichts gemessen.',
  'home.moved.restoredUndated':
    'HilbertRaum wurde zuletzt an einem anderen Computer benutzt. Die Werte für diesen Computer ' +
    'stammen aus einer früheren Prüfung — gerade eben wurde nichts gemessen.',
  'home.moved.measuring':
    'Dieser Computer wurde noch nicht geprüft. Eine Prüfung läuft im Hintergrund; der ' +
    'Leistungs-Bildschirm zeigt die Werte, sobald sie fertig ist.',
  'home.moved.owed': 'Dieser Computer wurde noch nicht geprüft, daher gibt es keine Werte dafür.',
  'home.checking': 'Wird geprüft…',
  'home.workspace.label': 'Arbeitsbereich',
  'home.workspace.encrypted':
    'Verschlüsselt — bei geschlossener App mit deinem Passwort gesperrt',
  'home.workspace.plaintext': 'Unverschlüsselt (Entwicklermodus)',
  'home.workspace.badgeProtected': 'Geschützt',
  'home.workspace.badgeDeveloper': 'Entwickler',
  'home.model.label': 'KI-Modell',
  'home.model.fallbackName': 'Dein Modell',
  'home.model.running': '{model} läuft auf diesem Gerät',
  'home.model.selected': '{model} ist ausgewählt — es wird möglicherweise noch geladen',
  'home.model.none': 'Noch kein Modell ausgewählt',
  'home.model.badgeRunning': 'Läuft',
  'home.model.badgeStarting': 'Startet',
  'home.model.badgeNeedsModel': 'Braucht ein Modell',
  'home.model.open': 'KI-Modell öffnen',
  // #530: the model row names an engine that cannot run, and no longer calls the demo runtime "running".
  'home.model.engineCannotRun': 'Die KI-Engine kann auf diesem Computer nicht laufen — die Antworten sind simuliert',
  'home.model.badgeEngine': 'Läuft nicht',
  'home.model.demo': '{model} läuft im Demo-Modus — die Antworten sind simuliert',
  'home.model.badgeDemo': 'Demo-Modus',
  'home.model.choose': 'Modell auswählen',
  'home.docs.label': 'Dokumente',
  'home.docs.none': 'Noch keine Dokumente — füge welche hinzu, um Fragen dazu zu stellen',
  'home.docsReady.one': '{count} Dokument bereit für deine Fragen',
  'home.docsReady.other': '{count} Dokumente bereit für deine Fragen',
  'home.docs.badgeReady': 'Bereit',
  'home.docs.badgeNone': 'Noch keine',
  'home.docs.add': 'Dokumente hinzufügen',
  'home.packs.label': 'Wissenspakete',
  'home.packsReady.one': '{count} Wissenspaket bereit für deine Fragen',
  'home.packsReady.other': '{count} Wissenspakete bereit für deine Fragen',
  'home.packs.none': 'Noch keine Pakete — füge eine Offline-Wikipedia hinzu, um allgemeine Fragen zu stellen',
  'home.packs.noneReady': 'Kein Paket ist bereit für Fragen — sieh unter Dokumente nach',
  'home.packs.badgeNoneReady': 'Keines bereit',
  'home.packs.add': 'Pakete hinzufügen',
  'home.packs.open': 'Wissenspakete öffnen',
  'home.actions.startChat': 'Chat starten',
  'home.actions.askDocs': 'Meine Dokumente fragen',

  // ---- Chat ----
  'chat.title': 'Chat',
  'chat.noModel.startingTitle': 'Das KI-Modell startet',
  'chat.noModel.title': 'Es läuft gerade kein Modell',
  'chat.noModel.hintBefore':
    'Chat und Dokument-Fragen brauchen ein geladenes Modell. Öffne den KI-Modell-Bereich, ' +
    'wähle ein heruntergeladenes Modell und wähle dann ',
  'chat.noModel.hintAction': 'Dieses Modell verwenden',
  'chat.noModel.hintAfter':
    '. Alles bleibt lokal — nichts wird heruntergeladen oder ins Internet gesendet.',
  'chat.noModel.stillLoading':
    'Wenn du die App gerade erst geöffnet hast, wird dein ausgewähltes Modell ' +
    'möglicherweise noch geladen — es geht hier automatisch weiter, sobald es bereit ist.',
  'chat.noModel.starting':
    'Dein Modell wird gestartet — große Modelle brauchen einen Moment zum Laden. Es geht ' +
    'hier automatisch weiter, sobald es bereit ist.',
  'chat.noModel.startingProgress':
    'Dein Modell wird gestartet — die Modelldatei ({gb} GB) wird gelesen, bisher etwa {pct}\u00A0%. ' +
    'Es geht hier automatisch weiter, sobald es bereit ist.',
  'chat.noModel.open': 'KI-Modell öffnen',
  'chat.noModel.recheck': 'Erneut prüfen',
  'chat.empty.title': 'Stell eine Frage — oder frag deine Dokumente.',
  'chat.empty.lineDocuments': 'Antworten kommen aus deinen Dokumenten und nennen ihre Quellen.',
  'chat.empty.lineChat':
    'Antworten kommen vom Modell auf diesem Laufwerk — nichts verlässt dieses Gerät.',
  'chat.empty.lineChat@computer':
    'Antworten kommen vom Modell auf diesem Computer — nichts verlässt dieses Gerät.',
  'chat.empty.fillTitle': 'Text ins Eingabefeld übernehmen',
  'chat.empty.addDocs': 'Dokumente hinzufügen, um Fragen dazu zu stellen',
  // Zwei Beispielsätze: der reine Chat hat keine Dokumente, daher allgemeine Fragen;
  // der Modus „Meine Dokumente fragen“ behält dokumentbezogene Beispiele. ChatScreen wählt je Modus.
  'chat.exampleChat.explain': 'Erkläre ein Konzept einfach',
  'chat.exampleChat.draftEmail': 'Hilf mir, eine höfliche E-Mail zu schreiben',
  'chat.exampleChat.brainstorm': 'Sammle Ideen für ein Projekt',
  'chat.example.summarize': 'Fasse dieses Dokument zusammen',
  'chat.example.paymentTerms': 'Welche Zahlungsbedingungen gelten?',
  'chat.example.indemnity': 'Finde jede Erwähnung von „Haftungsfreistellung“',
  'chat.modeAria': 'Chat-Modus',
  'chat.mode.chat': 'Chat',
  'chat.mode.documents': 'Meine Dokumente fragen',
  'chat.listShow': 'Unterhaltungsliste einblenden',
  // Der dezente Kopfzeilen-Hinweis (#36): welches Modell antwortet und ob es auf der
  // Grafikkarte oder dem Prozessor läuft. „Kompatibilitätsmodus“ ist derselbe freundliche
  // Begriff wie in der Laufzeit-Meldung — CPU ist normal, nie „GPU kaputt“.
  'chat.runtime.gpu': '{model} · GPU ({name})',
  'chat.runtime.cpu': '{model} · CPU',
  'chat.runtime.cpuCompat': '{model} · CPU (Kompatibilitätsmodus)',
  'chat.runtime.demo': '{model} · Demo-Modus',
  'chat.runtime.title':
    'Das KI-Modell, das in diesem Chat antwortet, und ob es auf der Grafikkarte (GPU) oder ' +
    'dem Prozessor (CPU) läuft. Details: Einstellungen → Diagnose.',
  'chat.runtime.compatTitle':
    'Der Kompatibilitätsmodus ist aus Stabilitätsgründen aktiv – Antworten laufen auf dem ' +
    'Prozessor und können langsamer sein. Unter Einstellungen → Diagnose kannst du die ' +
    'Grafikkarte erneut versuchen.',
  'chat.convOptions': 'Optionen der Unterhaltung',
  'chat.saveConversation': 'Diese Unterhaltung speichern',
  'chat.savedTo': 'Gespeichert unter {path}',
  'chat.copied': 'Kopiert',
  // CH-5 (#148): auch ein fehlgeschlagenes Kopieren bekommt eine Rückmeldung.
  'chat.copyFailed': 'Konnte nicht in die Zwischenablage kopieren',
  // CH-12 (#148): zugänglicher Name des per Tastatur scrollbaren Verlaufsbereichs.
  'chat.transcript.label': 'Gesprächsverlauf',
  'chat.stopped': 'Gestoppt – die Antwort ist möglicherweise unvollständig',
  // #39: die ruhige einmalige Aufwärm-Zeile unter der ersten ausstehenden Antwort.
  'chat.warmup.hint':
    'Die erste Antwort dauert etwas länger – das Modell wärmt sich auf. Spätere Antworten kommen schneller.',
  'chat.scopeNotice': 'Antwort nur aus {titles}',
  'chat.cancelDocTask': 'Dokumentaufgabe abbrechen',
  'chat.placeholder.documents': 'Frag deine Dokumente…',
  'chat.placeholder.chat': 'Nachricht…',
  'chat.send.ask': 'Fragen',
  'chat.send.send': 'Senden',
  'chat.composer.stop': 'Stopp',

  // ---- Chat: conversation list ----
  'chat.list.title': 'Unterhaltungen',
  'chat.list.aria': 'Unterhaltungsverlauf',
  'chat.list.newChat': '+ Neuer Chat',
  'chat.list.newDocQa': '+ Neues Dokument-Q&A',
  'chat.list.hide': 'Unterhaltungsliste ausblenden',
  'chat.list.empty': 'Noch keine Unterhaltungen.',
  'chat.list.docMeta': 'Dokumente',
  'chat.list.otherGroup': 'Sonstige / Bibliothek',
  'chat.list.rowOptionsAria': 'Optionen für Unterhaltung „{title}“',
  'chat.search.placeholder': 'Unterhaltungen durchsuchen…',
  'chat.search.aria': 'Unterhaltungen durchsuchen',
  'chat.search.resultsAria': 'Suchergebnisse',
  'chat.search.resultsFor': 'Ergebnisse für „{query}“',
  'chat.search.noMatches': 'Ich habe nichts gefunden. Formulier es anders.',
  'chat.search.count.one': '{count} Treffer',
  'chat.search.count.other': '{count} Treffer',
  'chat.group.today': 'Heute',
  'chat.group.yesterday': 'Gestern',
  'chat.group.last7days': 'Letzte 7 Tage',
  'chat.group.earlier': 'Früher',
  'chat.delete.menuItem': 'Unterhaltung löschen',
  'chat.delete.title': 'Diese Unterhaltung löschen?',
  'chat.delete.confirm': 'Löschen',
  'chat.delete.body':
    '„{title}“ und die zugehörigen Nachrichten werden dauerhaft von diesem Laufwerk entfernt.',
  'chat.delete.body@computer':
    '„{title}“ und die zugehörigen Nachrichten werden dauerhaft von diesem Computer entfernt.',

  // ---- Chat: answer depth ----
  'chat.depth.trigger': 'Antwortdetail: {label}',
  'chat.depth.fast': 'Schnell',
  'chat.depth.balanced': 'Ausgewogen',
  'chat.depth.deep': 'Gründlich',
  'chat.depth.fastHint': 'Kurze Antworten auf den Punkt',
  'chat.depth.balancedHint': 'Der Standard für den Alltag',
  'chat.depth.deepHint': 'Denkt das Problem vor dem Antworten durch — dauert länger',

  // ---- Chat: skill picker + per-message glyph (skills plan §10/§15) ----
  'chat.skill.trigger': 'Skill: {label}',
  'chat.skill.none': 'Kein Skill',
  'chat.skill.suggested': 'Vorschlag: {title} – nutzen?',
  'chat.skill.suggestedHint': 'Vorschlag: {title}',
  'chat.skill.used': 'Skill: {title}',
  'chat.skill.usedTitle': 'Diese Antwort wurde vom Skill „{title}“ geprägt.',
  // S13c (D3) – eine automatisch angewandte Antwort: sichtbar („Beantwortet mit …“) + umkehrbar
  // (ein Klick beantwortet dieselbe Frage ohne den Skill neu). Nie eine stille Überraschung.
  'chat.skill.autoFired': 'Beantwortet mit {title}',
  'chat.skill.autoFiredTitle':
    'Die App hat den Skill „{title}“ automatisch auf diese Antwort angewandt. Du kannst dir auch ' +
    'ohne ihn antworten lassen.',
  'chat.skill.answerWithout': 'Ohne ihn antworten',
  // AUD-01: Der Rückgängig-Weg beantwortet den Turn neu und löscht dabei diese Antwort — der
  // Fremdschlüssel der Nachricht reißt die Nachweis-Prüfung mit. Die Schaltfläche wird deshalb
  // DEAKTIVIERT statt versteckt und erklärt beim Darüberfahren, warum.
  'chat.skill.answerWithoutBlockedByReview':
    'Zu dieser Antwort gibt es eine Nachweis-Prüfung. Eine neue Antwort würde die Prüfung mit ihren Entscheidungen und Notizen löschen.',
  // SKA-38 (Skills-Audit 2026-07-03, U6): das Glyph-Label, wenn der Skill einer markierten Antwort
  // später GELÖSCHT wurde – die Herkunft (und der Rückgängig-Weg) bleiben, ehrlich beschriftet.
  'chat.skill.removed': '(entfernter Skill)',
  // #80 (Welle R80) — das anklickbare Skill-Angebot an einer Antwort: die antwortende Engine
  // konnte die gefragte FORM nicht liefern; ein Klick beantwortet dieselbe Frage mit dem
  // genannten Skill neu. Der Klick IST die Zustimmung — nichts startet automatisch (S13b/D4).
  // `offer.model` ist die Herkunftsmarkierung NUR für ein Angebot aus der begrenzten lokalen
  // Modell-Klassifikation (die deterministische Regel braucht keine — der Hinweistext der
  // Antwort erklärt sie bereits).
  'chat.skill.offer.lead': 'Das sieht nach einer Aufgabe für einen Skill aus.',
  'chat.skill.offer.run': '„{title}“ für diese Frage ausführen',
  'chat.skill.offer.model': 'Vom lokalen Modell vorgeschlagen',
  // #132: der angebotene Skill wurde nach dem Angebot deaktiviert/entfernt – der Knopf wird mit
  // diesem ehrlichen Hinweis deaktiviert, statt stillschweigend ohne den Skill neu zu antworten.
  'chat.skill.offer.unavailable':
    'Dieser Skill ist deaktiviert oder wurde entfernt – aktiviere ihn unter Skills, um ihn auszuführen.',
  // U3 (audit §4.3): ein Skill gilt jetzt standardmäßig PRO TURN – das × am Chip verwirft die Wahl und
  // eine gespeicherte Vorgabe, die Checkbox im Menü ist die ausdrückliche Zustimmung, die Wahl als
  // Vorgabe des Gesprächs zu behalten. Nichts bleibt still über Turns hinweg gesetzt.
  'chat.skill.clear': 'Skill {title} entfernen',
  'chat.skill.keep': 'Für dieses Gespräch behalten',
  // #46 – die Info-Karte bei der ersten Auswahl: was der Skill tut / braucht / nicht kann – gesagt
  // im Moment der Auswahl statt hinterher entdeckt. Erscheint einmal pro Skill (danach öffnet das ⓘ
  // neben der Auswahl sie bei Bedarf erneut).
  'chat.skill.infoButton': 'Über „{title}“',
  'chat.skill.info.close': 'Erklärung ausblenden',
  'chat.skill.info.needsLabel': 'Braucht:',
  'chat.skill.info.limitsLabel': 'Zu beachten:',
  'chat.skill.info.perTurn':
    'Gilt für deine Fragen in diesem Chat, bis du ihn änderst oder entfernst – „Für dieses Gespräch behalten“ speichert ihn darüber hinaus.',
  'chat.skill.info.learnMore': 'Mehr erfahren',
  // Tier-2-Tool-Lauf – die ruhige Aktion im Verlauf + Statuszeile + Bestätigungsdialog (skills plan §12.2/§15, S11b)
  'chat.skill.tool.extractTransactions': 'Transaktionen extrahieren',
  'chat.skill.tool.validateBalances': 'Salden prüfen',
  'chat.skill.tool.categorize': 'Kategorisieren',
  'chat.skill.tool.summarize': 'Geldfluss zusammenfassen',
  'chat.skill.tool.exportCsv': 'Als CSV exportieren',
  'chat.skill.tool.extractInvoice': 'Rechnung einlesen',
  'chat.skill.tool.validateInvoiceTotals': 'Beträge prüfen',
  'chat.skill.tool.exportInvoiceCsv': 'Als CSV exportieren',
  'chat.skill.tool.exportInvoiceJson': 'Als JSON exportieren',
  'chat.skill.tool.exportInvoiceXml': 'Als XML exportieren',
  'chat.skill.tool.redactDocument': 'Personenbezogene Daten schwärzen',
  'chat.skill.tool.applyDocumentEdits': 'Textänderungen anwenden',
  // Die nach einem Kategorisieren-Lauf in den Verlauf eingespielte Aufschlüsselungsfrage (Phase 33, Q3).
  'chat.skill.categorize.breakdownQuestion': 'Schlüssle meine Ausgaben nach Kategorie auf.',
  // Die nach einem „Geldfluss zusammenfassen“-Lauf eingespielte Frage — analyse-, aber nicht
  // kategorieförmig, damit der Bankanalyse-Handler die Ein-/Ausgaben-Summen (nicht die Kategorie-
  // Aufschlüsselung) liefert. Die Zahlen bleiben im Hauptprozess; der Lauf-Status trägt keine Beträge.
  'chat.skill.summarize.question': 'Fasse meine Einnahmen und Ausgaben zusammen.',
  'chat.skill.run.running.one': 'Läuft: {tool} für {count} Dokument…',
  'chat.skill.run.running.other': 'Läuft: {tool} für {count} Dokumente…',
  // U-1: Statuszeile mit dem Zieldokument (`{document}` löst der Renderer aus seiner eigenen
  // Dokumentliste auf – der Titel verlässt nie den IPC-Zustand). Fällt sonst auf die Zählform zurück.
  'chat.skill.run.runningOn': 'Läuft: {tool} für {document}…',
  // U-1: die Zieldokument-Auswahl der Lauf-Leiste (Bereich mit >1 Dokument) + die Ein-Dokument-Anzeige.
  'chat.skill.run.chooseDocument': 'Zieldokument auswählen',
  'chat.skill.run.thisDocument': 'dieses Dokument',
  'chat.skill.run.cancel': 'Abbrechen',
  'chat.skill.run.done.one': '{count} Transaktion extrahiert.',
  'chat.skill.run.done.other': '{count} Transaktionen extrahiert.',
  'chat.skill.run.done.categorize.one': '{count} Transaktion kategorisiert.',
  'chat.skill.run.done.categorize.other': '{count} Transaktionen kategorisiert.',
  'chat.skill.run.done.summarize.one': '{count} Transaktion zusammengefasst.',
  'chat.skill.run.done.summarize.other': '{count} Transaktionen zusammengefasst.',
  'chat.skill.run.done.export.one': '{count} Zeile gespeichert.',
  'chat.skill.run.done.export.other': '{count} Zeilen gespeichert.',
  'chat.skill.run.done.reconciled': 'Die Salden stimmen überein.',
  'chat.skill.run.done.unreconciled.one':
    '{count} Zeile stimmt nicht überein – prüfe sie, bevor du dich darauf verlässt.',
  'chat.skill.run.done.unreconciled.other':
    '{count} Zeilen stimmen nicht überein – prüfe sie, bevor du dich darauf verlässt.',
  'chat.skill.run.done.unchecked': 'Es war kein laufender Saldo zum Abgleichen abgedruckt.',
  'chat.skill.run.done.extractInvoice.one': '{count} Position extrahiert.',
  'chat.skill.run.done.extractInvoice.other': '{count} Positionen extrahiert.',
  'chat.skill.run.done.invoiceReconciled': 'Die Rechnungsbeträge stimmen überein.',
  'chat.skill.run.done.invoiceUnreconciled.one':
    '{count} Betrag stimmt nicht überein – prüfe ihn, bevor du dich darauf verlässt.',
  'chat.skill.run.done.invoiceUnreconciled.other':
    '{count} Beträge stimmen nicht überein – prüfe sie, bevor du dich darauf verlässt.',
  'chat.skill.run.done.invoiceUnchecked': 'Es waren keine Beträge zum Abgleichen abgedruckt.',
  'chat.skill.run.done.redacted.one':
    'Geschwärzte Kopie gespeichert – {count} Eintrag verborgen. Nach bestem Bemühen, keine Garantie – prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.redacted.other':
    'Geschwärzte Kopie gespeichert – {count} Einträge verborgen. Nach bestem Bemühen, keine Garantie – prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.redactedClean':
    'Keine personenbezogenen Daten erkannt; Kopie gespeichert. Nach bestem Bemühen, keine Garantie – prüfe sie, bevor du sie weitergibst.',
  // Phase 7 (D78): der eingeschränkte Lauf – kein Modell aktiv, daher nur die regelbasierte Offline-Erkennung.
  'chat.skill.run.done.redactedFloor.one':
    'Geschwärzte Kopie gespeichert – {count} Eintrag verborgen (nur regelbasierte Offline-Erkennung, kein Modell aktiv). Prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.redactedFloor.other':
    'Geschwärzte Kopie gespeichert – {count} Einträge verborgen (nur regelbasierte Offline-Erkennung, kein Modell aktiv). Prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.redactedCleanFloor':
    'Keine personenbezogenen Daten erkannt (nur regelbasierte Offline-Erkennung, kein Modell aktiv); Kopie gespeichert. Prüfe sie, bevor du sie weitergibst.',
  // #134: der Suchlauf hat seine Vorschlagsgrenze erreicht – ein sehr großes Dokument.
  'chat.skill.run.done.redactedCapped.one':
    'Geschwärzte Kopie gespeichert – {count} Eintrag verborgen. Dieses Dokument ist sehr groß, die automatische Erkennung hat an ihrer Grenze gestoppt – spätere Einträge können sichtbar sein. Prüfe die ganze Kopie, bevor du sie weitergibst.',
  'chat.skill.run.done.redactedCapped.other':
    'Geschwärzte Kopie gespeichert – {count} Einträge verborgen. Dieses Dokument ist sehr groß, die automatische Erkennung hat an ihrer Grenze gestoppt – spätere Einträge können sichtbar sein. Prüfe die ganze Kopie, bevor du sie weitergibst.',
  // Phase 8 (D76/D78): gezielte Änderungen – N Änderungen angewendet (alle gefunden), eine Teil-Variante,
  // wenn ein Teil des gesuchten Textes nicht gefunden und übersprungen wurde, und der Kein-Treffer-Fall.
  'chat.skill.run.done.edited.one': '{count} Änderung angewendet und eine bearbeitete Kopie gespeichert. Prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.edited.other': '{count} Änderungen angewendet und eine bearbeitete Kopie gespeichert. Prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.editedPartial.one': '{count} Änderung angewendet; ein Teil des gesuchten Textes wurde nicht gefunden und übersprungen. Bearbeitete Kopie gespeichert – prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.editedPartial.other': '{count} Änderungen angewendet; ein Teil des gesuchten Textes wurde nicht gefunden und übersprungen. Bearbeitete Kopie gespeichert – prüfe sie, bevor du sie weitergibst.',
  'chat.skill.run.done.editedNone': 'Kein gesuchter Text wurde gefunden – es wurde nichts geändert und keine Kopie gespeichert.',
  // #134: der Suchlauf hat seine Vorschlagsgrenze erreicht – spätere Stellen wurden womöglich nie gesehen.
  'chat.skill.run.done.editedCapped.one':
    '{count} Änderung angewendet. Dieses Dokument ist sehr groß, die Suche nach zu ändernden Stellen hat an ihrer Grenze gestoppt – prüfe die Kopie; spätere Stellen können unverändert sein.',
  'chat.skill.run.done.editedCapped.other':
    '{count} Änderungen angewendet. Dieses Dokument ist sehr groß, die Suche nach zu ändernden Stellen hat an ihrer Grenze gestoppt – prüfe die Kopie; spätere Stellen können unverändert sein.',
  'chat.skill.run.failedGeneric': 'Das hat nicht geklappt. Es wurde nichts geändert.',
  'chat.skill.run.error.unavailable': 'Dieses Werkzeug ist nicht verfügbar.',
  'chat.skill.run.error.needsExtraction': 'Lies das Dokument zuerst mit der Schaltfläche „{button}“ ein, dann führe dieses Werkzeug aus.',
  'chat.skill.run.error.persistFailed': 'Das konnte nicht gespeichert werden. Es wurde nichts geändert.',
  'chat.skill.run.error.exportWriteFailed': 'Die Datei konnte nicht gespeichert werden. Es wurde nichts geändert.',
  // Phase 8 (D76): die Document-Edit-Absagen – für Änderungen gibt es keine regelbasierte Grundlage, daher
  // lehnt ein fehlendes Modell oder eine fehlende Anweisung sauber ab (nie stillschweigend nichts).
  'chat.skill.run.error.needsModel': 'Starte zuerst ein Modell – gezielte Änderungen brauchen ein laufendes Modell, um den zu ändernden Text zu finden.',
  'chat.skill.run.error.needsInstruction': 'Sag zuerst, was geändert werden soll (zum Beispiel „ersetze X durch Y“), dann führe dies erneut aus.',
  'chat.skill.run.error.editFailed': 'Die Änderungen konnten nicht abgeschlossen werden. Es wurde nichts geändert.',
  // #620: das Modell ist während einer Schwärzung ausgefallen (Absturz, hängt, Fehler), oder ein Teil des
  // Dokuments ist zu lang für sein Kontextfenster. Es wird nichts gespeichert.
  'chat.skill.run.error.redactionModelStopped':
    'Das KI-Modell hat aufgehört, bevor die Schwärzung fertig war. Es wurde nichts gespeichert. Starte sie noch einmal – wenn das öfter passiert, starte das Modell im Bildschirm „KI-Modell“ neu.',
  'chat.skill.run.error.redactionTooLong':
    'Teile dieses Dokuments sind zu lang für das Kontextfenster des aktuellen Modells. Es wurde nichts gespeichert. Wähle im Bildschirm „KI-Modell“ eine größere Kontextgröße und starte das Modell neu, dann starte die Schwärzung noch einmal.',
  'chat.skill.run.cancelled': 'Gestoppt. Es wurde nichts gespeichert.',
  // SKA-40 (Skills-Audit 2026-07-03, U6): der Status ließ sich nach mehreren Fehlern nicht mehr prüfen –
  // eine beschriftete, schließbare Zeile statt einer still verschwundenen Ausführung.
  'chat.skill.run.stateUnknown': 'Diese Funktion ließ sich nicht prüfen – das Ergebnis ist evtl. unvollständig.',
  // SKA-6: ein ruhiger Hinweis, wenn eine Funktion gerade in einem ANDEREN Chat arbeitet (sie läuft
  // dort weiter und wird dort angezeigt; hier nur ein unaufdringlicher Präsenzhinweis). Inhaltsfrei.
  'chat.skill.run.otherChatBusy': 'Eine Funktion arbeitet gerade in einem anderen Chat.',
  // U-2: die Ein-Klick-Folgeaktion in der Ergebniszeile nach dem Extrahieren. Die KI-Kategorisierung
  // wird hier vom Nutzer ausgelöst, nicht still im Hintergrund. Inhaltsfrei (benennt eine Aktion).
  'chat.skill.run.categorizeOffer': 'Transaktionen kategorisieren',
  'chat.skill.run.dismiss': 'Schließen',
  'chat.skill.confirm.title': 'Dieses Tool ausführen?',
  'chat.skill.confirm.body': 'Dabei wird aus deinen Dokumenten eine Datei erstellt oder exportiert.',
  // #261: Die Bestätigung nennt das Dokument, für das sie ausgeführt wird.
  'chat.skill.confirm.target': 'Dokument: {document}',
  // #45: Die Bestätigung der Dokument-Werkzeuge (Schwärzen/Bearbeiten) nennt das AUSGABE-Format
  // VOR dem Lauf — vorher war die .docx-behält-Format / alles-andere-wird-.txt-Klippe erst im
  // Speichern-Dialog sichtbar.
  'chat.skill.confirm.outputDocx': 'Die gespeicherte Kopie behält das Word-Format (.docx) dieses Dokuments.',
  // #129: die Schwärzungs-Reichweite – benennt, was die automatische Maskierung nicht erreichen kann.
  'chat.skill.confirm.redactionScope':
    'Die Maskierung erfasst den Text des Dokuments (einschließlich Kopf- und Fußzeilen, Fußnoten, Kommentaren und nachverfolgten Änderungen) und entfernt Autoren-Metadaten und Linkziele. Bilder, gescannte Seiten und eingebettete Objekte werden nicht geprüft – prüfe die gespeicherte Kopie, bevor du sie weitergibst.',
  'chat.skill.confirm.outputText':
    'Die gespeicherte Kopie wird reiner Text (.txt) – Layout und Formatierung des Originals bleiben nicht erhalten.',
  'chat.skill.confirm.outputMatrix':
    'Word-Dokumente (.docx) behalten ihr Format; PDFs und andere Formate werden als Textkopie (.txt) gespeichert.',
  'chat.skill.confirm.ok': 'Ausführen',

  // ---- Chat: transcript + message actions ----
  'chat.role.user': 'Du',
  'chat.role.assistant': 'HilbertRaum',
  'chat.thinking': 'Denkt nach…',
  'chat.actions.tryAgain': 'Noch einmal',
  // #613: unter der letzten Frage, wenn sie keine Antwort bekam (Fehler, Absturz, Stopp vor dem ersten
  // Wort) — stellt dieselbe Frage erneut, ohne sie ein zweites Mal in die Unterhaltung zu schreiben.
  'chat.actions.sendAgain': 'Noch einmal senden',
  'chat.actions.copy': 'Kopieren',
  'chat.actions.save': 'Speichern',
  'chat.actions.saveTitle': 'Diese Unterhaltung als Datei speichern (bleibt lokal)',
  // Result-Tables §4 (Phase 2): nur bei Antworten mit angehängter Ergebnistabelle sichtbar.
  'chat.actions.exportCsv': 'Als CSV exportieren',
  'chat.actions.exportCsvTitle': 'Die Tabelle dieser Antwort als CSV-Datei speichern (bleibt lokal)',
  // #286: die Werkzeugleiste pro Codeblock in einer Antwort (Kopieren + Speichern).
  'chat.code.copy': 'Kopieren',
  'chat.code.copyTitle': 'Diesen Codeblock in die Zwischenablage kopieren',
  'chat.code.save': 'Speichern',
  'chat.code.saveTitle': 'Diesen Codeblock als .{ext}-Datei speichern (bleibt lokal)',

  // ---- Chat: Kontext-Komprimierung (context-compaction plan §5.1–§5.3) ----
  'chat.compaction.inProgress': 'Frühere Nachrichten werden zusammengefasst, um Platz zu schaffen…',
  // U5 (Audit §3.6): das Pendant für einen erschöpfenden Skill-Handler, der vor seiner
  // (deterministischen) Antwort das ganze Dokument liest — damit die Wartezeit nicht wie ein Hänger wirkt.
  'chat.analysis.inProgress': 'Das ganze Dokument wird gelesen…',
  'chat.compaction.markerLabel': 'Frühere Nachrichten zusammengefasst',
  'chat.compaction.viewSummary': 'Zusammenfassung der früheren Nachrichten anzeigen',
  'chat.context.label': 'Speicher',
  // RD-3-Glossar: deutscher Plural ist „Token", nicht „Tokens" (full-audit 2026-07-11 CODE-43).
  'chat.context.usageTooltip':
    'Speicher für dieses Gespräch: {pct}\u00A0% belegt (etwa {used} von {window} Token).',
  'chat.context.willSummarize': 'Bei vollem Speicher werden ältere Nachrichten automatisch zusammengefasst, um Platz zu schaffen.',
  // Ehrliches Signal (§L0): erscheint bei einer Antwort, die an einer Token-Grenze abgeschnitten wurde.
  // #498: die Beschriftung nennt KEINE Ursache mehr; der Tooltip wird über `Message.truncatedCause`
  // gewählt, damit „Kontextgröße erhöhen“ nur dort steht, wo wirklich der Kontext ausging.
  // #290: Geschwindigkeitszeile unter einer fertigen Antwort (nur diese Sitzung, nie gespeichert).
  'chat.speed.line': '{tps} Token/s · {ttft} s bis zum ersten Token · {tokens} Token',
  'chat.speed.hint':
    'Wie schnell diese Antwort entstanden ist: Decodier-Geschwindigkeit der KI-Engine, Wartezeit bis zum ersten Wort und Anzahl der erzeugten Token. Nur für Antworten aus dieser Sitzung.',
  'chat.truncated.label': 'Antwort abgeschnitten',
  'chat.endedEarly.label': 'Antwort gestoppt',
  'chat.endedEarly.hint.model': 'Das KI-Modell wurde beendet oder gewechselt, bevor diese Antwort fertig war.',
  'chat.endedEarly.hint.user': 'Du hast diese Antwort gestoppt, bevor sie fertig war.',
  'chat.endedEarly.hint.lock':
    'Der Arbeitsbereich wurde gesperrt oder die App geschlossen, bevor diese Antwort fertig war.',
  'chat.unanswered.model': 'Nicht beantwortet – das KI-Modell wurde beendet.',
  'chat.unanswered.user': 'Nicht beantwortet – du hast die Antwort gestoppt.',
  'chat.unanswered.lock': 'Nicht beantwortet – der Arbeitsbereich wurde gesperrt oder die App geschlossen.',
  'chat.truncated.hint.context':
    'Dem Modell ging der Platz aus, um diese Antwort zu beenden. Bitte es fortzufahren, beginne einen neuen Chat oder erhöhe die Kontextgröße im Bereich „KI-Modell“.',
  'chat.truncated.hint.cap':
    'Diese Dokumentantwort hat die feste Länge erreicht, die die App für eine einzelne Antwort zulässt. Bitte das Modell, dort fortzufahren, wo es aufgehört hat.',
  'chat.truncated.hint.repeat':
    'Das Modell hat angefangen, sich zu wiederholen, deshalb hat die App diese Antwort gestoppt. ' +
    'Frage noch einmal oder grenze deine Frage ein.',

  // ---- Chat: document scope ----
  'chat.scope.none': 'Noch keine Dokumente · Dokumente hinzufügen',
  'chat.scope.stopAsking': '{title} nicht mehr fragen',
  'chat.scope.askToo': '{title} auch fragen',
  'chat.scope.removedDoc': 'Entferntes Dokument',

  // ---- Chat: sources ----
  'chat.sources.toggle': 'Quellen ({count})',
  // Zitatmarker, NUR zur Anzeige (#28 / Beta-Feedback-Plan Phase 1, D68): intern bleibt der Index
  // stabil `S{n}` (im Prompt-Vertrag und in citations_json); „S“ läse sich aber als „Seite“, daher
  // zeigt die DE-Oberfläche „Q{n}“ (Quelle).
  'chat.sources.marker': 'Q{n}',
  'chat.sources.page': 'Seite {page}',
  // Ganz-Dokument-Provenienz (Phase 5, FE-B / F11): die „Quellen“ einer Baum-/Kapp-/
  // Extrakt-Antwort sind die genutzten Dokument-Abschnitte (Herkunft), keine 1:1 zitierten
  // Auszüge. Bewusst breitenneutral — die Abdeckungsanzeige daneben sagt „ganzes Dokument“ /
  // „Anfang“ / „teilweise“.
  // .one/.other-Paare via tCount — „1 Abschnitte" bei Ein-Abschnitt-Dokumenten (CODE-8).
  'chat.sources.wholeDoc.one': 'Aus dem Dokument entnommen — {count} Abschnitt',
  'chat.sources.wholeDoc.other': 'Aus dem Dokument entnommen — {count} Abschnitte',
  'chat.sources.wholeDocCaption': 'Abgedeckte Abschnitte',
  'chat.sources.sections.one': '{count} Dokumentabschnitt',
  'chat.sources.sections.other': '{count} Dokumentabschnitte',
  'chat.sources.sectionsCaption': 'Dokumentabschnitte',
  'chat.sources.more.one': 'und {count} weiterer Abschnitt',
  'chat.sources.more.other': 'und {count} weitere Abschnitte',

  // ---- Chat: dictation ----
  'chat.dictation.start': 'Nachricht diktieren',
  // #497 — siehe en.ts.
  'chat.dictation.unavailable': 'Spracheingabe ist nicht installiert',
  'chat.dictation.unavailableSystem': 'Spracheingabe ist auf diesem Computer nicht verfügbar',
  'chat.dictation.needsModel':
    'Zum Diktieren fehlt das Sprachmodell. Du kannst es im Bereich „KI-Modell“ hinzufügen.',
  // #527 — siehe en.ts.
  'chat.dictation.needsEngine':
    'Zum Diktieren fehlt die Sprach-Engine. Du kannst sie im Bereich „KI-Modell“ installieren.',
  'chat.dictation.needsModelAndEngine':
    'Zum Diktieren fehlen das Sprachmodell und die Sprach-Engine. Du kannst beide im Bereich ' +
    '„KI-Modell“ hinzufügen.',
  'chat.dictation.engineUnsupported':
    'Spracheingabe ist auf diesem Computer noch nicht verfügbar: Die App kann die nötige Sprach-Engine hier nicht installieren.',
  'chat.dictation.getModel': 'Sprachmodell holen',
  'chat.dictation.getEngine': 'Sprach-Engine holen',
  'chat.dictation.setUp': 'Spracheingabe einrichten',
  'chat.dictation.stop': 'Diktat beenden und Text einfügen',
  'chat.dictation.transcribing': 'Deine Sprache wird in Text umgewandelt',
  'chat.dictation.noSpeech': 'Es wurde keine Sprache erkannt — versuch es noch einmal.',
  // #497 — siehe en.ts.
  'chat.dictation.silent':
    'Am Mikrofon ist kein Ton angekommen. Prüf, ob es stummgeschaltet ist und ob HilbertRaum es ' +
    'laut Systemeinstellungen verwenden darf, und versuch es dann noch einmal.',
  // #497 Folge-Hinweis — siehe en.ts.
  'chat.dictation.noSignal':
    'Am Mikrofon kommt kein Ton an — prüf, ob es stummgeschaltet ist und ob das richtige Eingabegerät ausgewählt ist.',
  'chat.dictation.micBlocked':
    'Das Mikrofon konnte nicht verwendet werden. Prüf die Mikrofon-Einstellungen deines ' +
    'Systems und versuch es dann noch einmal.',

  // ---- Documents ----
  'docs.title': 'Dokumente',
  'docs.lead':
    'Importiere Dokumente, um Fragen dazu zu stellen. Jede Datei wird in deinen ' +
    'Arbeitsbereich kopiert und für die Suche vorbereitet — alles bleibt auf diesem ' +
    'Laufwerk. Frag über den Modus „Meine Dokumente fragen“ im Chat.',
  'docs.lead@computer':
    'Importiere Dokumente, um Fragen dazu zu stellen. Jede Datei wird in deinen Arbeitsbereich ' +
    'kopiert und für die Suche vorbereitet — alles bleibt auf diesem Computer. Frag über den ' +
    'Modus „Meine Dokumente fragen“ im Chat.',
  'docs.status.queued': 'Wartet',
  'docs.status.extracting': 'Liest',
  'docs.status.preparing': 'Bereitet vor',
  'docs.status.indexed': 'Bereit',
  'docs.status.failed': 'Fehlgeschlagen',
  'docs.status.deleted': 'Gelöscht',
  'docs.status.transcribing': 'Transkribiert…',
  'docs.task.summaryBusy': 'Fasst zusammen…',
  'docs.task.translationBusy': 'Übersetzt…',
  'docs.task.compareBusy': 'Vergleicht…',
  'docs.task.ocrBusy': 'Liest den Scan…',
  'docs.task.treeBusy': 'Erstellt einen Tiefenindex…',
  'docs.task.extractBusy': 'Sucht nach Details…',
  'docs.task.summaryBusyTitle': 'Die Zusammenfassung wird geschrieben',
  'docs.task.translationBusyTitle': 'Die Übersetzung wird geschrieben',
  'docs.task.compareBusyTitle': 'Der Vergleich wird geschrieben',
  'docs.task.ocrBusyTitle': 'Die gescannten Seiten werden gelesen',
  'docs.task.treeBusyTitle': 'Für das ganze Dokument wird ein Tiefenindex erstellt',
  'docs.task.extractBusyTitle':
    'Das ganze Dokument wird durchsucht, damit es „Liste alle…“-Fragen beantworten kann',
  'docs.task.categorizeBusy': 'Kategorisiert Umsätze…',
  'docs.task.categorizeBusyTitle': 'Die Umsätze des Kontoauszugs werden kategorisiert',
  // OCR-R P1 (FE-4/FE-5): der letzte Schritt der OCR-Aufgabe ist die minutenlange
  // Neu-Indexierung, kein Seitenlesen — das Beschäftigt-Label wechselt hierauf, sobald der
  // letzte Schritt erreicht ist (der Zähler behält „Seiten + 1“). Nach einem Abbrechen-Klick
  // zeigt der Knopf das ehrliche „wenn möglich“ — ein Abbruch während der Neu-Indexierung
  // wird bewusst ignoriert (der GAP-7-Vertrag).
  'docs.task.ocrFinishing': 'Wird abgeschlossen — der Text wird durchsuchbar gemacht…',
  'docs.task.stopping': 'Wird gestoppt, wenn möglich…',
  'docs.error.noSupported': 'In dieser Auswahl wurden keine unterstützten Dokumente gefunden.',
  'docs.removedDocFallback': 'einem entfernten Dokument',
  'docs.provenance.compareBefore': 'Vergleich von ',
  'docs.provenance.compareMiddle': ' und ',
  'docs.provenance.translatedBefore': 'Übersetzt aus ',
  // German provenance copy reviewed in the D-L7 pass (2026-06-14).
  'docs.provenance.summaryBefore': 'Zusammenfassung von ',
  'docs.provenance.generatedBefore': 'Erzeugt aus ',
  // #340 Tier-2: ein aus einem Wissenspaket gespeicherter Artikel — die Quelle ist das Archiv.
  'docs.provenance.articleBefore': 'Gespeichert aus dem Wissenspaket ',
  'docs.provenance.articleUnknownArchive': '(Name unbekannt)',
  'docs.import.busy': 'Wird importiert…',
  'docs.import.files': 'Dateien importieren',
  'docs.import.folder': 'Ordner importieren',
  // #274: the folder walk was cut by its budget — the count is a lower bound, not the folder.
  'docs.import.walkCut.one':
    'Der Ordner war zu groß, um vollständig durchsucht zu werden – {count} Element wurde gezählt.',
  'docs.import.walkCut.other':
    'Der Ordner war zu groß, um vollständig durchsucht zu werden – {count} Elemente wurden gezählt.',
  'docs.refresh': 'Aktualisieren',
  'docs.loading': 'Dokumente werden geladen…',
  'docs.askSelected': 'Diese Dokumente fragen ({count})',
  'docs.askSelectedTitle': 'Ein Dokument-Q&A nur mit den ausgewählten Dokumenten öffnen',
  'docs.compareBtn': 'Vergleichen (2)',
  'docs.compareBtnTitle':
    'Einen Vergleich der beiden ausgewählten Dokumente mit dem lokalen Modell schreiben — ' +
    'nichts verlässt dieses Laufwerk',
  'docs.compareBtnTitle@computer':
    'Einen Vergleich der beiden ausgewählten Dokumente mit dem lokalen Modell schreiben — nichts ' +
    'verlässt diesen Computer',
  'docs.reindexAll': 'Alle neu indexieren ({count})',
  'docs.reindexAllTitle':
    'Jedes Dokument neu indexieren, das mit einem anderen Suchmodell indexiert wurde',
  // .one/.other-Paare via tCount — „1 Dokumente neu indexieren?" war doppelt falsch
  // (full-audit 2026-07-11 CODE-8; Adjektiv-Endungen beachten).
  'docs.reindexAllConfirm.title.one': '{count} Dokument neu indexieren?',
  'docs.reindexAllConfirm.title.other': '{count} Dokumente neu indexieren?',
  'docs.reindexAllConfirm.body':
    'Dabei wird jedes veraltete Dokument nacheinander neu eingelesen und neu eingebettet. ' +
    'Das kann mehrere Minuten dauern und beansprucht den Prozessor stark – du kannst ' +
    'weiterarbeiten, aber Antworten sind bis zum Abschluss möglicherweise langsamer.',
  'docs.reindexAllConfirm.confirm': 'Alle neu indexieren',
  'docs.retryAllFailed': 'Alle erneut versuchen ({count})',
  'docs.retryAllFailedTitle': 'Jedes Dokument neu indexieren, dessen Indexierung fehlgeschlagen ist',
  'docs.retryAllConfirm.title.one': '{count} fehlgeschlagenes Dokument erneut versuchen?',
  'docs.retryAllConfirm.title.other': '{count} fehlgeschlagene Dokumente erneut versuchen?',
  'docs.retryAllConfirm.body':
    'Dabei wird jedes fehlgeschlagene Dokument nacheinander neu eingelesen und neu eingebettet. ' +
    'Das kann mehrere Minuten dauern und beansprucht den Prozessor stark – du kannst ' +
    'weiterarbeiten, aber Antworten sind bis zum Abschluss möglicherweise langsamer. ' +
    'Dokumente, die erneut fehlschlagen, bleiben auf diesem Tab.',
  'docs.retryAllConfirm.confirm': 'Alle erneut versuchen',
  'docs.reindexAllProgress': 'Indexiere {done} von {total} neu…',
  'docs.reindexAllCancel': 'Abbrechen',
  'docs.reindexAllCancelled': 'Neu-Indexierung gestoppt – {done} von {total} erledigt.',
  // Plural-Paar ({done} → tCounts {count}) — „1 Dokumente neu indexiert." (CODE-8).
  'docs.reindexAllDone.one': '{count} Dokument neu indexiert.',
  'docs.reindexAllDone.other': '{count} Dokumente neu indexiert.',
  'docs.reindexAllPartial':
    '{done} von {total} neu indexiert – {failed} fehlgeschlagen. Fehlgeschlagene Dokumente bleiben ' +
    'unter „Braucht Aufmerksamkeit“.',
  'docs.supported.base':
    'Unterstützt: TXT, Markdown, PDF, DOCX, CSV — Audioaufnahmen (WAV, MP3, FLAC, OGG), die ' +
    'lokal transkribiert werden',
  'docs.supported.ocrExtra': ' sowie Fotos von Seiten (PNG, JPG), die lokal gelesen werden',
  'docs.preparing': 'Deine Dokumente werden vorbereitet, damit du Fragen dazu stellen kannst…',
  'docs.empty.title': 'Noch keine Dokumente',
  'docs.empty.line':
    'Importiere Dateien, um Fragen dazu zu stellen — alles bleibt auf diesem Laufwerk.',
  'docs.empty.line@computer':
    'Importiere Dateien, um Fragen dazu zu stellen — alles bleibt auf diesem Computer.',
  'docs.selectAria': '{title} zum Fragen auswählen',
  'docs.selectTitle': 'Auswählen, um nur ausgewählte Dokumente zu fragen',
  'docs.selectAllAria': 'Alle Dokumente auswählen',
  'docs.selectAllTitle': 'Alle sichtbaren Dokumente auswählen oder die Auswahl aufheben',
  'docs.meta.sectionsCount.one': '{count} Abschnitt',
  'docs.meta.sectionsCount.other': '{count} Abschnitte',
  'docs.meta.summary': 'Zusammenfassung',
  // Die Dateiart vorn in der Metazeile einer Dokumentzeile (documents/format.tsx `friendlyMimeLabel`):
  // reiner Text und der Rückfall für Audio-, Bild- und Texttypen ohne Formatnamen.
  'docs.meta.type.text': 'Text',
  'docs.meta.type.audio': 'Audio',
  'docs.meta.type.image': 'Bild',
  'docs.scan.ocrOffer': 'Nutze „Durchsuchbar machen (OCR)“ in dieser Zeile, um die Seiten zu lesen.',
  // #410: zuerst der In-App-Download (die Schaltfläche steht unter dem Hinweis der Zeile).
  'docs.scan.ocrMissing':
    'Zum Durchsuchbar-Machen fehlen die OCR-Dateien. Lade sie unten herunter — oder ergänze sie ' +
    'auf einem selbst eingerichteten Laufwerk mit „fetch-runtime --family ocr“.',
  'docs.scan.ocrMissingOffline':
    'Zum Durchsuchbar-Machen fehlen die OCR-Dateien auf diesem Laufwerk. Um sie zu ergänzen, ' +
    'die Laufwerk-Einrichtung mit „--with-assets“ erneut ausführen oder nur die OCR-Dateien ' +
    'mit „fetch-runtime --family ocr“ holen.',
  'docs.photo.ocrMissing':
    'Lade unten die OCR-Dateien herunter und nutze dann „Erneut versuchen“, um dieses Foto zu ' +
    'lesen.',
  'docs.photo.ocrMissingOffline':
    'Ergänze die OCR-Dateien mit der Laufwerk-Einrichtung („fetch-runtime --family ocr“) und ' +
    'nutze dann „Erneut versuchen“, um dieses Foto zu lesen.',
  'docs.photo.ocrReady':
    'Die Texterkennung ist jetzt bereit — nutze „Erneut versuchen“, um dieses Foto zu lesen.',
  // Scan-Zeile + Banner, wenn die OCR-Dateien da sind, aber die Erkennung nicht startet (#232, #1137).
  'docs.scan.ocrUnavailable':
    'Zum Durchsuchbar-Machen wird die Texterkennung (OCR) benötigt, die nicht gestartet werden ' +
    'konnte.',
  'docs.ocr.unavailableBanner':
    'Die Texterkennung (OCR) konnte nicht gestartet werden. Fotos werden ohne lesbaren Text ' +
    'gespeichert und gescannte PDFs können nicht durchsuchbar gemacht werden, bis das behoben ' +
    'ist.',
  'docs.stale.banner':
    'Dieses Dokument wurde mit einem anderen Suchmodell vorbereitet — indexiere es neu, ' +
    'damit Antworten es finden können.',
  'docs.preview': 'Vorschau',
  'docs.previewBusy': 'Wird geöffnet…',
  'docs.previewTitle': 'Den extrahierten Text lesen (nur Ansicht; nichts verlässt die App)',
  'docs.cancel': 'Abbrechen',
  'docs.cancelOcrTitle': 'Das Lesen des Scans stoppen',
  'docs.cancelTaskTitle': 'Die Aufgabe stoppen',
  // full-audit 2026-07-11 F2-Rider (CODE-6-Anschluss): der Aufgaben-Store hat das Abfragen nach
  // wiederholten Fehlern aufgegeben — die Zeile zeigt einen benannten, schließbaren Zustand
  // (die SKA-40-Behandlung) statt eines bis zum Neustart festhängenden Beschäftigt/Abbrechen-Paars.
  'docs.task.stateUnknown': 'Diese Aufgabe ließ sich nicht prüfen – vielleicht läuft sie noch.',
  'docs.task.dismiss': 'Schließen',
  'docs.makeSearchable': 'Durchsuchbar machen (OCR)',
  'docs.makeSearchableTitle':
    'Die gescannten Seiten mit lokaler Texterkennung lesen — nichts verlässt dieses Laufwerk',
  'docs.makeSearchableTitle@computer':
    'Die gescannten Seiten mit lokaler Texterkennung lesen — nichts verlässt diesen Computer',
  // Das explizite D33-Redo (OCR-R P1 FE-2): ein bereits erkanntes PDF kann erneut gelesen
  // werden (bessere Dateien / ein schlechter erster Durchlauf) — anders als „Neu indexieren“,
  // das die gespeicherte Erkennung WEITERVERWENDET.
  'docs.makeSearchableAgain': 'Erneut lesen (OCR)',
  'docs.makeSearchableAgainPhotoTitle': 'Das Foto erneut mit der lokalen Texterkennung lesen',
  'docs.makeSearchableAgainTitle':
    'Die lokale Texterkennung erneut ausführen und die gespeicherte Erkennung ersetzen — ' +
    '„Neu indexieren“ verwendet sie weiter',
  'docs.summarize': 'Zusammenfassen',
  'docs.summarizeAgain': 'Erneut zusammenfassen',
  'docs.translate': 'Übersetzen',
  'docs.translateNoModel': 'Übersetzungsmodell holen…',
  'docs.translateNoModelTitle':
    'Zum Übersetzen wird das Übersetzungsmodell benötigt — lade es im KI-Modell-Bereich herunter',
  'docs.export': 'Exportieren',
  // #90: Original-Export für IMPORTIERTE Dokumente (generierte behalten das Text-"Exportieren"
  // oben). Die Warnung ist die Dokumente-Stimme des §24.3-Verschlüsselungsgrenze-Texts
  // (review.export.encryptionWarning, wortgleich).
  'docs.exportOriginal': 'Originaldatei exportieren',
  'docs.exportOriginal.gone':
    'Die gespeicherte Kopie dieser Datei fehlt und kann daher nicht exportiert werden.',
  'docs.exportOriginalConfirm.title': 'Originaldatei exportieren?',
  'docs.exportOriginal.warning':
    'Diese exportierte Datei liegt außerhalb des verschlüsselten HilbertRaum-Arbeitsbereichs und ist nicht durch dein Arbeitsbereich-Passwort geschützt.',
  'docs.reindex': 'Neu indexieren',
  'docs.reindexBusy': 'Wird neu indexiert…',
  'docs.reindexTitle': 'Die gespeicherte Kopie erneut lesen und vorbereiten',
  // #194: Rückmeldung für die Aktionen an einem einzelnen Dokument (siehe en.ts).
  'docs.reindexDone': '„{title}“ neu indexiert.',
  'docs.delete': 'Löschen',
  'docs.deleteBusy': 'Wird gelöscht…',
  'docs.deleteDone': '„{title}“ gelöscht.',
  // Aktionen für eine fehlgeschlagene Zeile (§11.6): kein Vorschau-Knopf (es gibt keinen Text),
  // sondern Entfernen und — nur wenn ein erneuter Versuch helfen kann — „Erneut versuchen".
  'docs.failed.remove': 'Entfernen',
  'docs.failed.removeTitle': 'Diesen fehlgeschlagenen Import aus der Liste entfernen',
  'docs.failed.retry': 'Erneut versuchen',
  'docs.failed.lead': 'Diese Datei konnte nicht verarbeitet werden.',
  // #573 — siehe en.ts.
  'docs.backToChat': 'Zurück zum Chat',
  'docs.failed.retryTitle': 'Diese Datei noch einmal einlesen und vorbereiten',
  'docs.moreActions': 'Weitere Aktionen für {title}',
  'docs.audioConfirm.title': 'Große Audiodateien importieren?',
  'docs.audioConfirm.confirm': 'Importieren und transkribieren',
  'docs.audioConfirm.contains.one': 'Diese Auswahl enthält {count} Audioaufnahme ({size}).',
  'docs.audioConfirm.contains.other': 'Diese Auswahl enthält {count} Audioaufnahmen ({size}).',
  'docs.audioConfirm.body':
    'Jede Aufnahme wird in deinen Arbeitsbereich kopiert und lokal transkribiert — eine lange ' +
    'Aufnahme kann eine Weile dauern. Du kannst die App währenddessen weiter verwenden.',
  'docs.deleteConfirm.title': '„{title}“ löschen?',
  'docs.deleteConfirm.body':
    'Das entfernt das Dokument, seinen extrahierten Text und seinen Suchindex dauerhaft ' +
    'aus deinem Arbeitsbereich. Die Originaldatei außerhalb des Arbeitsbereichs bleibt ' +
    'unberührt.',
  'docs.translateModal.title': '„{title}“ übersetzen',
  'docs.translateModal.aria': '{title} übersetzen',
  'docs.translateModal.hint':
    'Das lokale Modell schreibt eine übersetzte Kopie als neues Dokument — durchsuchbar ' +
    'und befragbar wie jeder Import, und nichts verlässt dieses Laufwerk. Maschinelle ' +
    'Übersetzungen können Fehler enthalten.',
  'docs.translateModal.hint@computer':
    'Das lokale Modell schreibt eine übersetzte Kopie als neues Dokument — durchsuchbar und ' +
    'befragbar wie jeder Import, und nichts verlässt diesen Computer. Maschinelle Übersetzungen ' +
    'können Fehler enthalten.',
  'docs.translateModal.from': 'Von',
  'docs.translateModal.to': 'Nach',
  'docs.translateModal.start': 'Übersetzen',
  'docs.translateModal.sameLang': 'Wähle zwei verschiedene Sprachen.',
  'docs.previewModal.aria': 'Vorschau von {title}',
  'docs.previewModal.hint':
    'Extrahierter Text (nur Ansicht) — darauf basieren Dokumentsuche und Antworten.',
  'docs.previewModal.ocrInfo.one':
    'Erkannter Text (OCR) — {count} Seite. Die Erkennung kann Fehler enthalten.',
  'docs.previewModal.ocrInfo.other':
    'Erkannter Text (OCR) — {count} Seiten. Die Erkennung kann Fehler enthalten.',
  'docs.previewModal.ocrInfoPhoto':
    'Aus diesem Foto erkannter Text (OCR). Die Erkennung kann Fehler enthalten.',
  'docs.previewModal.ocrInfoPartial':
    'Erkannter Text (OCR) auf {count} von {total} Seiten. Die Erkennung kann Fehler enthalten.',
  'docs.previewModal.ocrInfoNone.one':
    'Die Texterkennung (OCR) hat {count} gescannte Seite gelesen und darauf keinen Text ' +
    'gefunden.',
  'docs.previewModal.ocrInfoNone.other':
    'Die Texterkennung (OCR) hat {count} gescannte Seiten gelesen und darauf keinen Text ' +
    'gefunden.',
  'docs.ocr.unsure.page': 'Die Texterkennung war bei dieser Seite unsicher.',
  'docs.ocr.unsure.onlyRecognized': 'Die Texterkennung war bei der einzigen erkannten Seite unsicher.',
  'docs.ocr.unsure.photo': 'Die Texterkennung war bei diesem Foto unsicher.',
  'docs.ocr.unsure.some': 'Die Texterkennung war auf {count} der {total} erkannten Seiten unsicher.',
  'docs.ocr.unsure.all': 'Die Texterkennung war auf allen {count} erkannten Seiten unsicher.',
  'docs.ocr.scannedPages': 'Gescannte Seiten noch ohne lesbaren Text: {count} von {total}.',
  'docs.ocr.scannedPagesNeedsOcr': 'Zum Lesen werden die OCR-Dateien benötigt (Bildschirm KI-Modell).',
  'docs.ocr.unsure.causes':
    'Unscharfe, schiefe oder handschriftliche Vorlagen werden schlecht erkannt, ebenso andere ' +
    'Sprachen als Deutsch und Englisch.',
  'docs.previewModal.summary': 'Zusammenfassung',
  'docs.previewModal.generatedBy': 'Erstellt von {model}',
  'docs.previewModal.truncated':
    'Dieses Dokument ist lang — die Zusammenfassung deckt den Anfang ab. Der Rest bleibt ' +
    'durchsuchbar und im Chat befragbar.',
  'docs.previewModal.beginningNote':
    'Hinweis: Diese Zusammenfassung deckt nur den Anfang des Dokuments ab.',
  'docs.previewModal.regenerate': 'Neu erstellen',
  'docs.previewModal.copy': 'Kopieren',
  'docs.previewModal.save': 'Speichern',
  'docs.previewModal.copied': 'Zusammenfassung kopiert',
  'docs.previewModal.copyFailed': 'Kopieren in die Zwischenablage nicht möglich',
  'docs.previewModal.savedTo': 'Zusammenfassung gespeichert unter {path}',
  'docs.previewModal.noText': 'Aus diesem Dokument konnte kein Text extrahiert werden.',
  'docs.previewModal.documentText': 'Dokumenttext',
  'docs.previewModal.page': 'Seite {page}',
  'docs.previewModal.showMore': 'Mehr anzeigen',
  'docs.previewModal.loadingMore': 'Wird geladen…',
  'docs.previewModal.segmentProgress': '{shown} von {total} werden angezeigt',

  // ---- Tiefenindex + Abdeckung (whole-document-analysis plan §5.2) — D-L7-Review ausstehend ----
  'docs.deepIndex.build': 'Tiefenindex erstellen',
  'docs.deepIndex.reindexFirst': 'Für Tiefenindex neu indexieren',
  'docs.deepIndex.ready': 'Tief indexiert',
  'docs.deepIndex.readyTitle':
    'Ein Tiefenindex für das ganze Dokument ist fertig — Zusammenfassungen und ' +
    'Listen-Antworten können alles abdecken',
  'coverage.relevance': 'Basiert auf den relevantesten Passagen — nicht auf dem ganzen Dokument',
  'coverage.relevance.counted': 'Basiert auf Abschnitten: {covered} von {total}',
  'coverage.capped.whole': 'Deckt das ganze Dokument ab',
  'coverage.capped.beginning': 'Deckt den Anfang des Dokuments ab',
  'coverage.capped.beginningSeveral': 'Deckt nicht alle Dokumente vollständig ab',
  'coverage.capped.wholeSeveral': 'Deckt alle Dokumente vollständig ab',
  'coverage.tree.whole': 'Deckt das ganze Dokument ab (tief indexiert)',
  'coverage.tree.beginning': 'Deckt den Anfang des Dokuments ab — es war zu groß, um es vollständig zu lesen',
  'coverage.tree.partial': 'Tiefenindex läuft — {covered} von {total} Abschnitten',
  'coverage.tree.pending': 'Noch kein Tiefenindex',
  'coverage.depth': 'Detailgrad: {label}',
  'coverage.tier.1': 'Überblick',
  'coverage.tier.2': 'Abschnitt für Abschnitt',
  'coverage.tier.3': 'Ausführlich (volle Abdeckung)',
  'coverage.tier.hint.1': 'Am schnellsten — der gespeicherte Überblick',
  'coverage.tier.hint.2': 'Ein ausführlicherer Durchgang über die Abschnitte',
  'coverage.tier.hint.3': 'Die meisten Details, über das ganze Dokument',
  'coverage.tierSelect.trigger': 'Detailgrad: {label}',
  // Abdeckung einer „Liste alle X"-Antwort (Phase 3). Vollständig über die durchsuchten
  // Abschnitte — NIE „komplett" (H7). „Ganzes Dokument" nur, wenn alles indexiert ist.
  // D-L7-Review ausstehend.
  // U1 (audit §2.3 / ux-10): entschärft von „Jeder Treffer …", das die Vollständigkeit der EXTRAKTION
  // überzeichnete. „Gelesen" ist die ehrliche Aussage — jeder Abschnitt wurde GELESEN, ohne zu behaupten,
  // jeder Treffer sei erfasst.
  'coverage.extract.whole': 'Im ganzen Dokument gelesen — durchsuchte Abschnitte: {scanned}',
  'coverage.extract.wholeUnparsed':
    'Im ganzen Dokument gelesen — durchsuchte Abschnitte: {scanned}, nicht lesbar: {unparsed}',
  'coverage.extract.sections': 'Durchsuchte Abschnitte: {scanned}',
  'coverage.extract.sectionsUnparsed': 'Durchsuchte Abschnitte: {scanned}, nicht lesbar: {unparsed}',

  // ---- „Liste alle X"-Antwort (Phase 3) — D-L7-Review ausstehend ----
  'analysis.kind.generic': 'Einträge',
  'analysis.kind.date': 'Daten',
  'analysis.kind.amount': 'Beträge',
  'analysis.kind.party': 'Parteien',
  'analysis.kind.obligation': 'Pflichten',
  'analysis.listing.coverageWhole':
    'Das ganze Dokument durchsucht — gefundene {kind}: {count}; durchsuchte Abschnitte: ' +
    '{scanned}{unparsed}:',
  'analysis.listing.coverageSections':
    'Suchergebnis — gefundene {kind}: {count}; durchsuchte Abschnitte: {scanned}{unparsed}:',
  'analysis.listing.empty': 'Keine {kind} gefunden — durchsuchte Abschnitte: {scanned}{unparsed}.',
  'analysis.listing.unparsedSuffix': ' ({k} nicht lesbar)',
  'analysis.listing.item': '- {value} (×{count})',
  'analysis.listing.caveat':
    'Diese Liste ist vollständig über die durchsuchten Abschnitte — nicht garantiert komplett ' +
    '(ein kleines Modell kann einen Eintrag übersehen, und sehr ähnliche Einträge werden ' +
    'zusammengefasst).',
  'analysis.listing.refPage': 'S. {n}',
  'analysis.listing.refSection': 'Abschnitt {n}',
  // #50: eine leere Liste, in der die meisten Abschnitte nicht lesbar waren, ist fast immer
  // ein fehlgeschlagener Extraktionslauf — aktiv sagen und den Weg zeigen (wie wholeDocHint).
  // Anführungszeichen „…“ (Katalog-Konvention; full-audit 2026-07-11 CODE-25).
  'analysis.listing.unparsedHint':
    '**Hinweis:** Die meisten Abschnitte konnten beim Indexieren dieses Dokuments nicht ' +
    'gelesen werden — dieses Ergebnis ist daher unzuverlässig. Öffne „Dokumente“ und führe ' +
    '„Tiefenindex erstellen“ erneut aus — nicht lesbare Abschnitte werden dabei erneut ' +
    'versucht (ein größeres Modell hilft).',
  'analysis.listing.unparsedHintAmountSkill':
    'Für Kontoauszüge liest der Kontoauszug-Skill im Skill-Menü des Chats die Beträge exakt.',
  // #54: eine Aggregations-Frage (kategorisieren / gruppieren / Summe pro Kategorie) wird
  // bewusst von der Ganzdokument-Liste beantwortet (nie eine verlustbehaftete Top-k-Summe,
  // #37) — aber die Liste kann Werte nur ZÄHLEN, nicht gruppieren oder aufsummieren. Die
  // Formabweichung zuerst sagen und auf den Weg zeigen, der es kann.
  'analysis.listing.aggregationHint':
    '**Hinweis:** Du hast nach Kategorien oder Summen gefragt — diese Antwort kann aber nur ' +
    'die im Dokument gefundenen Werte auflisten, mit ihrer Häufigkeit. Gruppieren oder ' +
    'aufsummieren kann sie nicht.',
  'analysis.listing.aggregationHintAmountSkill':
    'Für Kontoauszüge aktiviere den Kontoauszug-Skill im Skill-Menü des Chats und frage ' +
    'erneut — er ordnet die Transaktionen Kategorien zu und summiert jede Kategorie exakt auf.',
  // #37/#38: der Router hat eine Frage zum ganzen Dokument erkannt (auflisten / zählen /
  // kategorisieren / Summe pro Kategorie), aber es gibt keinen Tiefenindex im Umfang — die
  // Antwort darunter stammt aus der Relevanzsuche. Das AKTIV sagen und den Weg zeigen — der
  // Abdeckungsbruch allein („Basiert auf 5 von 25 Abschnitten") geht unter einer plausibel
  // aussehenden Summe zu leicht unter.
  // Anführungszeichen „…“ (CODE-25 — das :657-Präzedenz-Vorkommen, mitkorrigiert).
  // #641: nur noch, wenn die Antwort wirklich Abschnitte ausgelassen hat, und sie verspricht nur,
  // was der Tiefenindex einer Chat-Antwort hinzufügt — eine Liste aus allen Abschnitten, keine
  // „vollständige Antwort“.
  'analysis.wholeDocHint':
    '**Hinweis:** Diese Antwort basiert nur auf den relevantesten Abschnitten und kann daher ' +
    'Einträge übersehen. Für eine Liste aus allen Abschnitten öffne „Dokumente“, wähle ' +
    '„Tiefenindex erstellen“ für das Dokument und frage dann erneut.',
  // #641: dieselbe Ehrlichkeit für eine Frage nach „allen“ X, die auch der Tiefenindex nicht
  // beantworten kann (eine Erklär-Bitte oder etwas, das er nicht erfasst) — daher kein Rat dazu.
  'analysis.partialAnswerHint':
    '**Hinweis:** Diese Antwort basiert nur auf den relevantesten Abschnitten und kann daher ' +
    'Einträge übersehen.',
  // #649: eine Summe aus einem ganz gelesenen Dokument rechnet das Modell selbst — und ein kleines Modell
  // verrechnet sich dabei auch mit allen Abschnitten vor sich (design-guidelines §11.24). So formuliert,
  // dass es auch stimmt, wenn das Dokument die Summe nennt und das Modell sie nur abliest.
  'analysis.wholeReadSumHint':
    '**Hinweis:** Summen rechnet das Modell selbst aus und kann dabei Posten übersehen oder sich ' +
    'verrechnen. Prüfe jede Summe anhand der Quellen.',
  'analysis.wholeDocBeginningOnly':
    '**Hinweis:** Das Dokument war zu lang, um es ganz zu lesen, daher deckt diese Antwort nur ' +
    'seinen Anfang ab. Wenn du etwas aus dem späteren Teil suchst, frag direkt nach diesem Detail.',
  'analysis.newerExtractorNote':
    '_Diese Zahlen hat eine neuere Version von HilbertRaum gelesen. Sie werden so angezeigt, wie die ' +
    'neuere Version sie gelesen hat._',

  // ---- Kontoauszug-Auswertung (full-doc-skills Plan §3.1, Phase 2) ----
  // Die deterministische Antwort über das ganze Dokument, die der Analyse-Handler aus der
  // extrahierten Buchungstabelle erzeugt (0 Modellaufrufe). Beträge/Daten/Währung sind Inhalt
  // und werden unverändert als Parameter durchgereicht.
  'skills.bankAnalysis.count': 'Ich habe den ganzen Auszug gelesen. Buchungen: **{count}**.',
  // U1 (audit §2.3): die ehrlich abgesicherte Kopfzeile (du-Form). Jeder Abschnitt wurde gelesen, aber
  // **{dropped}** Zeile(n) mit einer Zahl ließen sich nicht als Buchung erfassen — also nicht zwingend alle.
  'skills.bankAnalysis.countPartial':
    'Gelesene Buchungen: **{count}**. Zeilen mit einer Zahl, die ich nicht als Buchung erfassen ' +
    'konnte: **{dropped}** — es sind also vielleicht nicht alle Buchungen. Prüf diese Zeilen im ' +
    'Dokument.',
  // U1 (audit §2.3): die CONTRADICTED-D56-Kopfzeile — keine „ganzer Auszug"-Behauptung über einem Text, der
  // sagt, dass die aufgedruckten Salden nicht aufgehen (behebt den Selbstwiderspruch der alten Kopfzeile).
  'skills.bankAnalysis.countContradicted':
    'Gelesene Buchungen: **{count}**. Die aufgedruckten Salden dieses Auszugs gehen damit nicht auf ' +
    '— ich kann daher nicht bestätigen, dass das alle sind.',
  // U1 (audit §2.3 / ux-11): der leere Fall ist keine Sackgasse mehr — es liegt am Leser, nicht am Dokument,
  // und der nächste Schritt wird genannt (OCR bei einem Scan; sonst ist das Layout evtl. nicht maschinenlesbar).
  'skills.bankAnalysis.empty':
    'Ich habe das ganze Dokument durchsucht, konnte aber keine Buchungen daraus lesen. Die Zeilen liegen ' +
    'vielleicht als gescanntes Bild oder in einem ungewöhnlichen Layout vor, dem mein Leser nicht folgen kann. ' +
    'Wenn es ein Scan ist, lass zuerst OCR (Texterkennung) darüberlaufen; sonst ist das Layout womöglich nicht ' +
    'maschinenlesbar — öffne den Auszug und lies die Zahlen direkt.',
  'skills.bankAnalysis.couldNotRead':
    'Ich konnte diesen Auszug nicht lesen und kann ihn daher nicht auswerten.',
  'skills.bankAnalysis.unreconciledHeading':
    'Bitte diese Zeilen zuerst prüfen — ihr gedruckter Saldo stimmt nicht mit den Beträgen überein:',
  'skills.bankAnalysis.unreconciledItem': '- {date} · {description} · {amount} {currency}',
  'skills.bankAnalysis.totals':
    'Eingänge: **{inAmount} {currency}** · Ausgänge: **{outAmount} {currency}** · Saldoänderung: **{netAmount} {currency}**.',
  'skills.bankAnalysis.noCurrency':
    'Diese Buchungen verwenden mehr als eine Währung, daher gibt es keinen einzelnen Gesamtbetrag — eine Summe müsste je Währung getrennt werden.',
  // Completeness gate (§3.5, D56) — der WIDERSPRUCH-Fall: Der Auszug macht eine Saldo-AUSSAGE, die den
  // gelesenen Buchungen widerspricht (ein Zeilensaldo passt nicht, oder gedruckter Anfangs-/Endsaldo geht
  // nicht auf). Die Lesung ist fragwürdig, daher verweigere ich eine womöglich falsche/unvollständige Summe.
  'skills.bankAnalysis.incompleteNoTotal':
    'Ich kann nicht bestätigen, dass ich den ganzen Auszug erfasst habe — die gedruckten Salden gehen mit ' +
    'den gelesenen Buchungen nicht auf, daher könnten die Zahlen falsch gelesen oder unvollständig sein. ' +
    'Damit ich dir keinen womöglich falschen Gesamtbetrag nenne, gebe ich hier keine Summe an; bitte ' +
    'prüf die Zahlen im geöffneten Auszug selbst.',
  'skills.bankAnalysis.categoryHeading': 'Nach Kategorie:',
  'skills.bankAnalysis.categoryItem': '- {category}: {amount} {currency} ({count})',
  'skills.bankAnalysis.categoryAssisted':
    '_Die Kategorien sind modellgestützt — eine Zuordnung kann falsch sein, die Summen oben bleiben davon unberührt._',
  'skills.bankAnalysis.categoryRuleBased':
    '_Dies ist eine schnelle regelbasierte Gruppierung (ohne Modell). Für eine reichhaltigere, modellgestützte Aufschlüsselung nutze die Schaltfläche „Kategorisieren“._',
  // Lokalisierte ANZEIGE-Labels für die feste Kategorienmenge (Phase 33). Der GESPEICHERTE Bezeichner
  // bleibt der kanonische englische Name (Enum / Modell-gestützt-Erkennung hängen daran); nur die
  // Anzeige der Aufschlüsselung wird übersetzt. Ein unbekannter Name fällt auf den Bezeichner zurück.
  'skills.bankCategory.Groceries': 'Lebensmittel',
  'skills.bankCategory.Dining': 'Restaurants',
  'skills.bankCategory.Transport': 'Transport',
  'skills.bankCategory.Utilities': 'Nebenkosten',
  'skills.bankCategory.Rent': 'Miete',
  'skills.bankCategory.Insurance': 'Versicherung',
  'skills.bankCategory.Subscriptions': 'Abonnements',
  'skills.bankCategory.Health': 'Gesundheit',
  'skills.bankCategory.Shopping': 'Einkäufe',
  'skills.bankCategory.Income': 'Einkommen',
  'skills.bankCategory.Transfer': 'Überweisung',
  'skills.bankCategory.Fees': 'Gebühren',
  'skills.bankCategory.Cash': 'Bargeld',
  'skills.bankCategory.Tax': 'Steuern',
  'skills.bankCategory.Spending': 'Ausgaben',
  'skills.bankCategory.Uncategorized': 'Nicht kategorisiert',
  'skills.bankAnalysis.caveat':
    'Diese Zahlen sind die im Auszug gedruckten Beträge, gelesen über das ganze Dokument — ' +
    'nichts davon wird aus Fließtext zusammengerechnet oder erfunden.',
  // Completeness gate (§3.5, D56) — der UNGEPRÜFTE Fall: Der Auszug druckt KEINEN Anfangs-/Endsaldo, der
  // bestätigt, dass ich jede Zeile erfasst habe, aber es WIDERSPRICHT dem Gelesenen auch nichts. Also gebe
  // ich eine klar GEKENNZEICHNETE Summe der gelesenen Zeilen an — keinen geprüften Auszugssaldo.
  'skills.bankAnalysis.unverifiedCaveat':
    'Diese Zahlen sind die Summe aller Buchungen, die ich im ganzen Dokument gelesen habe ' +
    '(insgesamt: **{count}**). Der Auszug enthält keinen Anfangs- und Endsaldo, daher kann ich nicht ' +
    'bestätigen, dass das alle Buchungen sind — versteh sie als Summe der angezeigten Zeilen, nicht ' +
    'als geprüften Auszugssaldo. Nichts davon wird aus Fließtext zusammengerechnet oder erfunden.',
  // R5 (Audit §5.7): der eine ehrliche Datumshinweis — nur angehängt, wenn das Dokument keinen Hinweis auf
  // tag- vs. monatszuerst gab und die Daten daher tagzuerst gelesen wurden (die de-AT-Voreinstellung).
  // Assistenzstimme in DU-Form (Plan §0). Inhaltsfrei.
  'skills.bankAnalysis.dateOrderCaveat':
    'Ein Hinweis zu den Daten: Dieser Auszug zeigt nicht, ob sie tag- oder monatszuerst gemeint sind, daher ' +
    'habe ich sie tagzuerst gelesen (Tag.Monat.Jahr) — ein Datum wie 03.05. kann also der 3. Mai oder der ' +
    '5. März sein. Prüf jedes Datum, auf das es ankommt, am Dokument nach.',
  // Eine begrenzte Buchungsliste, damit „zeig mir die Buchungen“ beantwortbar ist (Beträge unverändert).
  'skills.bankAnalysis.transactionsHeading': 'Buchungen:',
  'skills.bankAnalysis.transactionItem': '- {date} · {description} · {amount} {currency}',
  // W4 (Audit §3.3): benenne die ECHTEN Wege statt einer selbstbezüglichen Sackgasse. Der alte Text bat
  // darum, „den Auszug als CSV zu exportieren“ — der Bank-Handler hatte aber keinen Format-Modus und löste
  // dieselbe Vorlage erneut aus (Endlosschleife). Jetzt zeigt er auf den Export-Knopf der Aktionsleiste (mit
  // seinem echten Namen, für eine gespeicherte Datei) UND auf die neue Inline-Ausgabe direkt im Chat. Du-Form.
  'skills.bankAnalysis.transactionsMore':
    '… und **{count}** weitere. Um jede Zeile zu sehen, nutze den Knopf **Als CSV exportieren** in der ' +
    'Aktionsleiste, um den ganzen Auszug zu speichern, oder frag hier im Chat einfach nach dem Auszug als CSV oder JSON.',
  // W4 (Audit §8.1): der deterministische Zahlen-Nachtrag UNTER einer grounded-data-Modellantwort, damit ein
  // Falschzitat des Modells sofort durch die Ein-/Ausgänge/Saldoänderung des Parsers widerlegt wird. Beträge unverändert.
  // SKA-4 (W6, Audit §4.5): Die Ein-/Ausgänge/Saldoänderung sind BERECHNETE Summen (summarizeCashflow), NICHT
  // im Dokument gedruckte Zahlen — daher „berechnet“ statt „wörtlich aus dem Dokument“ (das gilt nur für den
  // Rechnungs-Nachtrag, dessen Netto/Steuer/Brutto gedruckte Beträge sind; diesen NICHT ändern).
  'skills.bankAnalysis.figureEcho': 'Aus den eingelesenen Buchungen berechnete Summen: {figures}.',
  'skills.bankAnalysis.figureEchoIn': 'Eingang {amount} {currency}',
  'skills.bankAnalysis.figureEchoOut': 'Ausgang {amount} {currency}',
  'skills.bankAnalysis.figureEchoNet': 'Saldoänderung {amount} {currency}',
  // W4 (Audit §3.3): der ehrliche Einleitungstext für die Inline-JSON/CSV-Ausgabe des Auszugs. Die CSV-
  // Variante nennt, was im CSV fehlt (Zusammenfassung + Salden), gemäß der §3.6-Ehrlichkeit.
  'skills.bankAnalysis.formatIntro':
    'Hier ist der Auszug als {format}, ausschließlich aus den gelesenen Beträgen erstellt — nichts aus Fließtext zusammengerechnet oder erfunden:',
  'skills.bankAnalysis.formatIntroCsv':
    'Hier ist der Auszug als CSV — nur die Buchungszeilen, aus den gelesenen Beträgen erstellt (nichts aus ' +
    'Fließtext zusammengerechnet oder erfunden). Die Geldfluss-Zusammenfassung und die Anfangs-/Endsalden ' +
    'sind nicht im CSV enthalten; frag nach dem Auszug als JSON, um auch die zu bekommen.',
  // Result-tables Phase 1.5: ein eigenes Kategorien-Set aus dem Prompt braucht das lokale Modell
  // (die deterministischen Regeln kennen nur ihren festen Satz) — ehrlich ablehnen statt still mit
  // einer anderen Taxonomie zu antworten. Das erkannte Set wird zurückgespiegelt.
  'skills.bankAnalysis.customCategoriesNeedModel':
    'Um die Buchungen in deine eigenen Kategorien ({categories}) einzuordnen, brauche ich ein laufendes ' +
    'lokales Modell — die eingebauten Schnellregeln kennen nur ihren festen Satz. Starte ein Modell und ' +
    'frag dann erneut.',
  // Phase 1.6: eine per Name referenzierte Taxonomie-CSV — ehrliche Ablehnung mit Dateiname, nie ein
  // stiller Rückfall auf die feste Taxonomie.
  'skills.bankAnalysis.customTaxonomyNotFound':
    'Ich konnte „{name}“ nicht in deinen Dokumenten finden. Importiere die Datei zuerst (Dokumente → ' +
    'Dateien importieren) und frag dann erneut.',
  'skills.bankAnalysis.customTaxonomyUnparseable':
    'Ich habe „{name}“ gelesen, konnte es aber nicht als Kategorienliste verwenden. Erwartet wird eine ' +
    'Kategorie pro Zeile — ein Label, optional gefolgt von Stichworten nach einem Semikolon (z. B. ' +
    '„Kinder;Schule, Kita, Taschengeld“).',
  // Result-Tables §5 (Phase 3): Ehrlichkeitshinweis unter einer Antwort mit modellbefüllten
  // ZUSATZSPALTEN — ein abgeleiteter Wert ist ein Label, nie eine Parser-Zahl.
  'skills.bankAnalysis.derivedColumnsNote':
    '_Die Spalte(n) {columns} wurden vom lokalen Modell aus der Beschreibung der jeweiligen Buchung ' +
    'befüllt — leer, wo es sich nicht sicher war. Alle Beträge stammen aus dem deterministischen Parser ' +
    'und bleiben unverändert._',

  // ---- Rechnungsauswertung (full-doc-skills Plan §3.1, Phase 4 / D49) ----
  // Die deterministische Antwort über das ganze Dokument, die der Analyse-Handler aus der
  // extrahierten Rechnung erzeugt (0 Modellaufrufe). Beträge/Daten/Währung sind Inhalt und werden
  // unverändert als Parameter durchgereicht.
  'skills.invoiceAnalysis.count': 'Ich habe die ganze Rechnung gelesen. Positionen: **{count}**.',
  // U1 (audit §2.3): die ehrlich abgesicherte Kopfzeile (du-Form) — jeder Abschnitt gelesen, aber
  // **{dropped}** Zeile(n) mit einer Zahl ließen sich nicht erfassen, also nicht zwingend die ganze Rechnung.
  'skills.invoiceAnalysis.countPartial':
    'Gelesene Positionen: **{count}**. Zeilen mit einer Zahl, die ich nicht als Position erfassen ' +
    'konnte: **{dropped}** — es sind also vielleicht nicht alle Positionen. Prüf diese Zeilen im ' +
    'Dokument.',
  // U1 (audit §2.3 / ux-11): der leere Fall nennt einen nächsten Schritt statt in einer Sackgasse zu enden.
  'skills.invoiceAnalysis.empty':
    'Ich habe das ganze Dokument durchsucht, konnte aber keine Positionen oder Beträge daraus lesen. Die ' +
    'Zahlen liegen vielleicht als gescanntes Bild oder in einem ungewöhnlichen Layout vor, dem mein Leser ' +
    'nicht folgen kann. Wenn es ein Scan ist, lass zuerst OCR (Texterkennung) darüberlaufen; sonst ist das ' +
    'Layout womöglich nicht maschinenlesbar — öffne die Rechnung und lies die Zahlen direkt.',
  'skills.invoiceAnalysis.couldNotRead':
    'Ich konnte diese Rechnung nicht lesen und kann sie daher nicht auswerten.',
  'skills.invoiceAnalysis.unreconciledHeading':
    'Bitte diese Beträge zuerst prüfen — sie stimmen nicht überein:',
  'skills.invoiceAnalysis.checkLineItemsSumToNet': 'die Positionen ergeben nicht den gedruckten Nettobetrag',
  'skills.invoiceAnalysis.checkNetPlusTaxIsGross': 'netto plus Steuer ergibt nicht den gedruckten Bruttobetrag',
  'skills.invoiceAnalysis.checkTaxMatchesRate': 'der Steuerbetrag passt nicht zum angegebenen Steuersatz',
  'skills.invoiceAnalysis.unreconciledItem': '- {check}',
  'skills.invoiceAnalysis.totalsHeading': 'Beträge, genau wie gedruckt:',
  // SKA-21 (W6): {value} ist „{amount} {currency}“ oder nur der Betrag, wenn die Währung unbekannt/gemischt
  // ist (eine gemischte Rechnung ohne Kopf-Währung stempelt KEINEN Code statt dem von lineItems[0] — und
  // kein hängendes Leerzeichen). Wird von `amountText` im Handler gebaut.
  'skills.invoiceAnalysis.net': '- Netto: **{value}**',
  'skills.invoiceAnalysis.tax': '- Steuer: **{value}**',
  'skills.invoiceAnalysis.taxWithRate': '- Steuer ({rate}\u00A0%): **{value}**',
  'skills.invoiceAnalysis.gross': '- Bruttobetrag (Zahlbetrag): **{value}**',
  'skills.invoiceAnalysis.positionsHeading': 'Positionen:',
  'skills.invoiceAnalysis.positionItem': '- {description} · {amount} {currency}',
  'skills.invoiceAnalysis.positionsMore':
    '… und **{count}** weitere — bitte mich, die Rechnung als CSV zu exportieren, um alle Positionen zu sehen.',
  'skills.invoiceAnalysis.formatIntro':
    'Hier ist die Rechnung als {format}, ausschließlich aus den gelesenen Beträgen erstellt — nichts aus Fließtext zusammengerechnet oder erfunden:',
  // §3.6-low (W4): CSV enthält NUR die Positionen — Kopf + Beträge fehlen (die sind in JSON/XML). Der alte
  // Text sagte „die Rechnung als CSV“, ohne zu nennen, was im CSV fehlt; jetzt ehrlich benannt.
  'skills.invoiceAnalysis.formatIntroCsv':
    'Hier ist die Rechnung als CSV — nur die Positionen, aus den gelesenen Beträgen erstellt (nichts aus ' +
    'Fließtext zusammengerechnet oder erfunden). Der Kopf (Lieferant, Rechnungsnummer, Daten) und die ' +
    'Beträge sind nicht im CSV enthalten; frag nach der Rechnung als JSON oder XML, um auch die zu bekommen.',
  'skills.invoiceAnalysis.noTotals':
    'Die Rechnung druckt keinen Netto-, Steuer- oder Bruttobetrag, den ich lesen konnte.',
  'skills.invoiceAnalysis.caveat':
    'Diese Zahlen sind die auf der Rechnung gedruckten Beträge, gelesen über das ganze Dokument — ' +
    'nichts davon wird aus Fließtext zusammengerechnet oder erfunden.',
  // R5 (Audit §5.7): der eine ehrliche Datumshinweis — nur angehängt, wenn die Rechnung keinen Hinweis auf
  // tag- vs. monatszuerst gab. Assistenzstimme in DU-Form (Plan §0). Inhaltsfrei.
  'skills.invoiceAnalysis.dateOrderCaveat':
    'Ein Hinweis zu den Daten: Diese Rechnung zeigt nicht, ob sie tag- oder monatszuerst gemeint sind, daher ' +
    'habe ich sie tagzuerst gelesen (Tag.Monat.Jahr) — ein Datum wie 03.05. kann also der 3. Mai oder der ' +
    '5. März sein. Prüf jedes Datum, auf das es ankommt, am Dokument nach.',
  // W3 (Audit §3.1): die geladenen Kopffelder als kleiner Details-Block, damit die Fragen nach Lieferant /
  // Rechnungsnummer / Datum auch auf dem deterministischen Template-Pfad beantwortet werden. Werte sind
  // Dokumentinhalt und werden unverändert als Parameter durchgereicht. Du-Form.
  'skills.invoiceAnalysis.detailsHeading': 'Details, wie gedruckt:',
  'skills.invoiceAnalysis.detailVendor': '- Lieferant: {vendor}',
  // P3 (invoice-hardening-2026-07-04): der Rechnungsempfänger, nur aus einer beschrifteten Zeile gelesen.
  'skills.invoiceAnalysis.detailRecipient': '- Empfänger (Rechnungsempfänger): {recipient}',
  'skills.invoiceAnalysis.detailInvoiceNumber': '- Rechnungsnummer: {number}',
  'skills.invoiceAnalysis.detailInvoiceDate': '- Rechnungsdatum: {date}',
  'skills.invoiceAnalysis.detailDueDate': '- Fälligkeitsdatum: {date}',
  // W3 (Audit §8.1): der deterministische Zahlen-Nachtrag UNTER einer grounded-data-Modellantwort, damit ein
  // Falschzitat des Modells sofort durch die Zahlen des Parsers widerlegt wird. Beträge unverändert.
  'skills.invoiceAnalysis.figureEcho': 'Beträge wie eingelesen, wörtlich aus dem Dokument: {figures}.',
  // SKA-21 (W6): {value} ist „{amount} {currency}“ oder nur der Betrag bei einer gemischten Rechnung ohne
  // Kopf-Währung (kein irreführender lineItems[0]-Code, kein hängendes Leerzeichen) — von `amountText` gebaut.
  'skills.invoiceAnalysis.figureEchoNet': 'Netto {value}',
  'skills.invoiceAnalysis.figureEchoTax': 'Steuer {value}',
  'skills.invoiceAnalysis.figureEchoGross': 'Brutto {value}',
  // invoice-hardening-2026-07-04 P2: das Abgleich-GATE. Bei einem widersprüchlichen Summen-Check ersetzt
  // das Template die selbstbewusste Beträge-Überschrift durch die ungeprüfte Variante samt Hinweis, und
  // der grounded-data-Zahlen-Nachtrag wird durch die Unterdrückungs-Notiz ersetzt. Du-Form.
  'skills.invoiceAnalysis.totalsHeadingUnverified':
    'Beträge wie gedruckt — **sie gehen nicht auf**, behandle sie also als ungeprüft:',
  'skills.invoiceAnalysis.unreconciledCaveat':
    'Diese gedruckten Beträge widersprechen einander — meist heißt das, dass das Dokument nicht sauber ' +
    'gelesen werden konnte (ein Scan, ein Bild-PDF oder ein ungewöhnliches Layout). Verlass dich auf ' +
    'keine dieser Zahlen, ohne das Originaldokument zu prüfen.',
  'skills.invoiceAnalysis.figureEchoSuppressed':
    'Die eingelesenen Summen wiederhole ich hier nicht: Sie stimmen weder untereinander noch mit den ' +
    'Positionen überein — sie als verlässliche Beträge zu zitieren wäre irreführend. Prüf das ' +
    'Originaldokument.',
  // invoice-hardening-2026-07-04 P3: die Glyphen-Salat-Fälle. `unreadableLayout` = die Verweigerung bei
  // verwürfeltem Text UND widersprüchlichen/leeren Zahlen (nach dem Geometrie-Neuversuch);
  // `textQualityCaveat` = der Hinweis im seltenen verwürfelt-aber-stimmig-Fall. Du-Form.
  'skills.invoiceAnalysis.unreadableLayout':
    'Der Text dieses Dokuments lässt sich nicht sauber auslesen — die Zeichen kommen verwürfelt (Glyphe ' +
    'für Glyphe) heraus; meist ist das ein Bild-PDF oder ein ungewöhnlich kodiertes PDF. Ich konnte keine ' +
    'verlässlichen Positionen oder Beträge daraus lesen und zitiere deshalb keine Zahlen. Wenn es ein ' +
    'Scan ist, lass zuerst OCR (Texterkennung) darüberlaufen; sonst öffne die Rechnung und lies die ' +
    'Zahlen direkt.',
  'skills.invoiceAnalysis.textQualityCaveat':
    'Ein Hinweis: Teile des Dokumenttexts kamen verwürfelt (Glyphe für Glyphe) heraus. Die Beträge oben ' +
    'gehen zwar auf, aber prüf alles Wichtige am Originaldokument nach.',

  // Full-doc-skills Phase 3 (§3.2/D45): Hinweis bei Verweigerung einer Teilantwort.
  'skills.analysis.refusePartial':
    'Das kann ich nur genau über das ganze Dokument beantworten, und dieses ist noch nicht ' +
    'vollständig indexiert. Öffne den Dokumente-Bildschirm, wähle „Neu indexieren“ und frage dann erneut.',

  // W2 Weiterleitung bei falscher Dokumentanzahl (Audit §2.1). Eine Werkzeug-/Ganzdokument-Skill liest
  // jeweils EIN Dokument, daher lässt sich ein Bereich mit mehreren Dokumenten nicht vollständig
  // auswerten. Statt still auf wenige Textpassagen zurückzufallen, grenzt die App auf das am besten
  // passende Dokument ein (mit dem ehrlichen `scopeNarrowed`-Hinweis) oder bittet dich zu wählen.
  // Deterministisch, inhaltsfrei (Titel + Anzahl, kein Dokumenttext), kein Modellaufruf. Du-Form.
  'skills.analysis.scopeNarrowed':
    'Ich habe nur **{title}** ausgewertet. Weitere Dokumente im Bereich, die ich nicht gelesen habe: ' +
    '{count}. Um ein anderes auszuwerten, wähle genau dieses Dokument aus (oder nenne die Datei in ' +
    'deiner Frage) und frage erneut.',
  // Kein eindeutig bestes Dokument (0 oder mehrere Treffer): bitte um die Auswahl EINES Dokuments.
  'skills.analysis.selectOne':
    'Für eine vollständige Auswertung brauche ich ein einzelnes Dokument — im Moment sind {count} im ' +
    'Bereich, daher sehe ich nur einige Passagen daraus. Wähle ein Dokument aus (oder nenne die Datei in ' +
    'deiner Frage) und frage erneut.',
  // what-changed-Vergleich braucht GENAU zwei Dokumente; bitte um deren Auswahl (Audit §3.4).
  'skills.analysis.selectTwo':
    'Für einen Vergleich wähle bitte genau **zwei** Dokumente (oder zwei Versionen) aus. Im Moment ' +
    'im Bereich: {count}. Wähle die beiden zu vergleichenden aus und frage erneut.',

  // Antwort der Schwärzungs-Weiterleitung: eine Aktions-Skill verweist auf ihre eigene Schaltfläche
  // statt eine Top-k-Antwort zu erzeugen. Deterministisch + inhaltsfrei (kein Modellaufruf, kein
  // Dokumentzugriff); `{button}` ist die Beschriftung aus der SkillRunBar.
  'skills.redactionRouting.answer':
    'Um dieses Dokument zu schwärzen, klicke direkt über dem Eingabefeld auf die Schaltfläche **{button}** und ' +
    'wähle anschließend, wo die Kopie gespeichert werden soll. Sie läuft vollständig auf diesem ' +
    'Gerät und maskiert klar erkennbare personenbezogene Daten – E-Mail-Adressen, Telefonnummern, ' +
    'IBANs, Datumsangaben und Links – und liest dabei das ganze Dokument. Es ist ein bestmöglicher ' +
    'erster Durchlauf, keine Garantie: Namen oder ungewöhnliche Formate erkennt sie nicht – prüfe ' +
    'die gespeicherte Kopie, bevor du sie teilst.',
  // U-1: dieselbe Weiterleitungsantwort, wenn MEHR ALS EIN Dokument im Bereich liegt. Das Werkzeug
  // schwärzt jeweils ein Dokument, daher bleibt die Antwort ehrlich und verweist auf die Zielauswahl
  // der Schaltfläche – inhaltsfrei (die Anzahl steuert den Text; hier erscheint kein Dokumenttitel).
  'skills.redactionRouting.answerMulti':
    'Um ein Dokument zu schwärzen, klicke direkt über dem Eingabefeld auf die Schaltfläche **{button}**, wähle ' +
    'aus, welches Dokument geschwärzt werden soll, und lege anschließend fest, wo die Kopie ' +
    'gespeichert werden soll. Sie verarbeitet jeweils ein Dokument, läuft vollständig auf diesem ' +
    'Gerät und maskiert klar erkennbare personenbezogene Daten – E-Mail-Adressen, Telefonnummern, ' +
    'IBANs, Kartennummern, Datumsangaben und Links – und liest dabei das ganze Dokument. Es ist ein ' +
    'bestmöglicher erster Durchlauf, keine Garantie: Namen oder ungewöhnliche Formate erkennt sie ' +
    'nicht – prüfe die gespeicherte Kopie, bevor du sie teilst.',
  // U2 Vorschau (Audit §3.4): eine INFORMATIVE Frage ("welche personenbezogenen Daten…") über ein einzelnes
  // Dokument liefert die deterministischen Anzahlen je Kategorie (NUR Anzahlen – nie ein erkannter Wert)
  // statt der Weiterleitung auf die Schaltfläche. Dieselben Offline-Detektoren wie das Werkzeug; kein Schreiben.
  'skills.redactionRouting.scan':
    'Ich habe das ganze Dokument nach klar erkennbaren personenbezogenen Daten durchsucht. Gefunden – ' +
    'E-Mail-Adressen: {email}, Telefonnummern: {phone}, IBANs: {iban}, Kartennummern: {card}, ' +
    'Datumsangaben: {date}, Links: {url}. Das ist eine bestmögliche Mustererkennung: Namen, Adressen ' +
    'oder ungewöhnliche Formate erkennt sie nicht – sieh das als Untergrenze, nicht als vollständige ' +
    'Liste. Für eine geschwärzte Kopie klicke direkt über dem Eingabefeld auf die Schaltfläche **{button}** und ' +
    'wähle, wo die Kopie gespeichert werden soll.',
  // Antwort der Bearbeitungs-Weiterleitung (Phase 8, #23): eine Aktions-Skill verweist auf ihre eigene
  // Schaltfläche, statt den Text neu zu erzeugen (was halluziniert). Deterministisch + inhaltsfrei.
  'skills.editRouting.answer':
    'Um diese Änderungen vorzunehmen, klicke direkt über dem Eingabefeld auf die Schaltfläche ' +
    '**{button}** und wähle anschließend, wo die bearbeitete Kopie gespeichert werden soll. Sie ' +
    'läuft vollständig auf diesem Gerät und wendet nur die genauen Suchen-und-Ersetzen-Änderungen ' +
    'an, die du angegeben hast – überall dort, wo der Text wörtlich gefunden wird, und lässt alles ' +
    'andere unverändert. Sie schreibt das Dokument nie neu, kann also nichts erfinden oder ' +
    'umformulieren. Ein Word-Dokument behält sein .docx-Format; andere Formate werden als einfacher ' +
    'Text (.txt) gespeichert. Prüfe die Kopie, bevor du sie teilst.',
  // U-1: dieselbe Antwort, wenn MEHR ALS EIN Dokument im Bereich liegt. Das Werkzeug bearbeitet jeweils
  // ein Dokument, daher verweist die Antwort auf die Zielauswahl der Schaltfläche.
  'skills.editRouting.answerMulti':
    'Um diese Änderungen vorzunehmen, klicke direkt über dem Eingabefeld auf die Schaltfläche ' +
    '**{button}**, wähle aus, welches Dokument bearbeitet werden soll, und lege anschließend fest, ' +
    'wo die bearbeitete Kopie gespeichert werden soll. Sie verarbeitet jeweils ein Dokument, läuft ' +
    'vollständig auf diesem Gerät und wendet nur die genauen Suchen-und-Ersetzen-Änderungen an, die ' +
    'du angegeben hast – überall dort, wo der Text wörtlich gefunden wird, und lässt alles andere ' +
    'unverändert. Sie schreibt das Dokument nie neu. Ein Word-Dokument behält sein .docx-Format; ' +
    'andere Formate werden als einfacher Text (.txt) gespeichert. Prüfe die Kopie, bevor du sie ' +
    'teilst.',

  // ---- Models ----
  'models.title': 'KI-Modell',
  'models.library.title': 'Modellbibliothek',
  'models.library.view': 'Ansicht der Modellbibliothek',
  'models.library.onDrive': 'Installiert',
  'models.library.browse': 'Modelle entdecken',
  'models.library.search': 'Modelle suchen',
  'models.library.searchPlaceholder': 'Name, Familie oder Variante…',
  'models.library.task': 'Aufgabe',
  'models.library.allTasks': 'Alle Aufgaben',
  'models.library.family': 'Familie',
  'models.library.allFamilies': 'Alle Familien',
  // #313 — a family selected before the view/task change no longer applies stays the rendered
  // value, marked instead of silently dropped or swapped.
  'models.library.familyNotInView': '{name} (nicht in dieser Ansicht)',
  'models.library.resetFamily': 'Alle Familien',
  'models.library.noFamilyForTask': 'Keine {family}-Modelle passen zu dieser Aufgabe.',
  'models.library.noFamilyOnDrive.one':
    'Es sind keine {family}-Modelle installiert. Modelle entdecken zeigt {count} Modell.',
  'models.library.noFamilyOnDrive.other':
    'Es sind keine {family}-Modelle installiert. Modelle entdecken zeigt {count} Modelle.',
  'models.library.chat': 'Chat',
  'models.library.translation': 'Übersetzung',
  'models.library.images': 'Bilder',
  'models.library.voice': 'Spracheingabe',
  'models.newerApp.heading': 'Neuere HilbertRaum-Version nötig',
  'models.newerApp.badge': 'Neuere App nötig',
  'models.newerApp.hint':
    'Dieses Modell braucht eine neuere Version von HilbertRaum. Um es zu nutzen, installiere das ' +
    'Update unter Einstellungen → Updates.',
  'models.library.memory': 'Mindestarbeitsspeicher: {size}',
  'models.library.clear': 'Filter zurücksetzen',
  'models.library.showVariants': 'Alle Varianten anzeigen ({count})',
  'models.library.hideVariants': 'Weniger Varianten anzeigen ({count})',
  'models.library.results.one': '{count} passende Variante',
  'models.library.results.other': '{count} passende Varianten',
  'models.library.noMatches': 'Keine Modelle passen zu diesen Filtern. Versuche eine andere Suche oder setze die Filter zurück.',
  'models.library.noneInstalled': 'Es sind noch keine Modelle einsatzbereit.',
  'models.library.onlyActive': 'Dein installiertes Modell steht oben. Im Katalog findest du weitere Modelle.',
  'models.library.noAlternatives': 'Dieser Katalog enthält keine weiteren Modelle.',
  'models.library.download': 'Aktueller Modelldownload',
  'models.lead':
    'Das KI-Modell beantwortet deine Fragen, vollständig auf diesem Gerät. Alles wird vor ' +
    'der Verwendung geprüft, und nichts wird ohne deine ausdrückliche Bestätigung ' +
    'heruntergeladen.',
  'models.loadError': 'Modelle konnten nicht geladen werden: {error}',
  'models.checking':
    'Modell-Dateien werden geprüft… Die erste Prüfung nach dem Hinzufügen oder ' +
    'Aktualisieren eines Modells kann bei großen Dateien ein paar Minuten dauern; danach ' +
    'wird das Ergebnis gemerkt und es geht sofort.',
  'models.checkingProgress': 'Modell {n} von {m} wird geprüft: {name} — {pct}\u00A0%',
  'models.state.installed': 'Installiert',
  'models.state.missing': 'Nicht heruntergeladen',
  'models.state.checksumFailed': 'Nicht prüfbar',
  'models.state.noChecksum': 'Keine Prüfsumme',
  'models.state.unsupported': 'Nicht unterstützt',
  'models.state.notRecommended': 'Nicht empfohlen',
  'models.state.ready': 'Bereit',
  'models.state.running': 'Läuft',
  'models.noChecksum.hint':
    'Für dieses Modell ist keine Prüfsumme hinterlegt. Es läuft deshalb nur im Entwicklermodus auf ' +
    'einem Laufwerk, dessen Richtlinie ungeprüfte Modelle erlaubt.',
  'models.badge.notResponding': 'Reagiert nicht',
  'models.notRespondingHint': 'Das KI-Modell antwortet nicht mehr. Ein Neustart behebt das meistens.',
  'models.restart': 'Neu starten',
  'models.hint.embeddings': 'Bereitet deine Dokumente vor, damit du Fragen dazu stellen kannst.',
  'models.hint.reranker': 'Verbessert, welche Dokumentpassagen für Antworten verwendet werden.',
  'models.hint.transcriber':
    'Wandelt Audioaufnahmen in durchsuchbaren Text um — und schaltet die 🎤 Spracheingabe im Chat frei.',
  'models.hint.translation': 'Übersetzt deine Dokumente und Texte zwischen Sprachen — vollständig offline.',
  'models.hint.vision': 'Beantwortet deine Fragen zu jeweils einem Bild. PDFs liest es nicht, und Scans macht es nicht durchsuchbar.',
  'models.hint.small': 'Klein und flott — schnelle Antworten auf fast jedem Gerät.',
  'models.hint.balanced': 'Ausgewogen — läuft gut auf den meisten Laptops.',
  'models.hint.large': 'Groß — stärkste Antworten; braucht einen leistungsstarken Rechner.',
  'models.usesSpace': 'Belegt {size} Speicherplatz auf dem Laufwerk',
  'models.downloads.blockedByPolicy':
    'Downloads sind durch die Richtlinie dieses Laufwerks deaktiviert.',
  'models.downloads.policyUnread':
    'HilbertRaum konnte nicht prüfen, ob Downloads erlaubt sind, deshalb sind sie vorerst ' +
    'deaktiviert. Öffne diesen Bildschirm noch einmal.',
  'models.downloads.enableInSettings':
    'Für Downloads schalte in den Einstellungen „Internetzugriff für Downloads und Updates erlauben“ ' +
    'ein.',
  'models.download.verifying': 'Die heruntergeladene Datei wird geprüft…',
  'models.download.progress': 'Wird heruntergeladen… {pct}\u00A0% ({received} von {total})',
  'models.download.progressNoTotal': 'Wird heruntergeladen… bisher {received}',
  'models.download.cancel': 'Download abbrechen',
  'models.download.cancelled':
    'Download abgebrochen — ein erneuter Start setzt fort, wo er aufgehört hat.',
  'models.download.stoppedNetworkOff':
    'Angehalten, weil der Internetzugriff ausgeschaltet wurde — ist er wieder an, setzt ein erneuter Start fort, wo er aufgehört hat.',
  'models.download.unverifiedBefore':
    'Heruntergeladen, aber das Manifest dieses Modells hat noch keine echte Prüfsumme, ' +
    'daher bleibt die Datei ungeprüft. Erzeuge eine mit ',
  'models.download.unverifiedAfter': '.',
  'models.download.otherRunning':
    'Es läuft bereits ein Download — Modelle werden einzeln heruntergeladen',
  'models.download.titled': '{name} herunterladen ({size})',
  'models.download.resume': 'Download fortsetzen',
  'models.download.start': 'Herunterladen',
  // F2: Ein fehlgeschlagener oder ungeprüfter Download behält ein benanntes Ergebnis mit
  // eigenen Wiederherstellungsaktionen über der Ergebnisliste (design-guidelines §15).
  'models.download.failed': 'Der Download von {name} ist fehlgeschlagen.',
  'models.download.retry': 'Download erneut versuchen',
  'models.download.dismiss': 'Ausblenden',
  'models.download.retryUnavailable':
    'Dieses Modell wird hier nicht mehr zum Download angeboten und kann aus diesem Ergebnis ' +
    'nicht erneut gestartet werden. Blende es aus oder suche das Modell in der Bibliothek.',
  // #314: Die Aktualisierung hat die Datei bereits gefunden — ein erneuter Download wäre unnötig.
  'models.download.retryInstalled': 'Bereits installiert.',
  // #196: Der Anbieter hat genau diese Datei entfernt.
  'models.download.withdrawn':
    'Nicht mehr zum Download verfügbar: Der Anbieter hat genau diese Datei entfernt ' +
    '({reason}). Bereits auf einem Laufwerk vorhandene Kopien funktionieren weiterhin und ' +
    'bleiben verifizierbar.',
  // In-App-Engine-(llama.cpp + whisper.cpp)-Installer-Banner — sichtbar, wenn eine Engine fehlt.
  'models.engine.title': 'KI-Engine installieren',
  'models.engine.explain':
    'Modelle laufen in einem eingebauten Demo-Modus (sichtbar simulierte Antworten), bis die ' +
    'KI-Engine installiert ist; die Spracheingabe braucht die Sprach-Engine. Installiere die ' +
    'Engines einmal — starte dann ein Modell für echte Antworten.',
  'models.engine.install': 'KI-Engine installieren',
  'models.engine.retry': 'Erneut versuchen',
  // #530: an engine that IS on the drive but cannot run here (the OS refused it). "it" is the engine
  // named in the title (German: „sie“ — die Engine). Commands live in the docs, never here.
  'models.engineProblem.title': 'Die KI-Engine kann auf diesem Computer nicht laufen',
  'models.engineProblem.voiceTitle': 'Die Sprach-Engine kann auf diesem Computer nicht laufen.',
  'models.engineProblem.libraryMissingPackage': 'Eine Systembibliothek, die sie braucht, fehlt: {library}. Installiere das Paket {debPackage} (Ubuntu, Debian, Linux Mint) oder {rpmPackage} (Fedora) über deine Softwareverwaltung oder ein Terminal und wähle dann „Erneut prüfen“.',
  'models.engineProblem.libraryMissing': 'Eine Systembibliothek, die sie braucht, fehlt: {library}. Installiere sie über deine Softwareverwaltung oder ein Terminal und wähle dann „Erneut prüfen“.',
  'models.engineProblem.systemTooOldLinux': 'Sie braucht ein neueres Linux: Ubuntu 22.04, Debian 12, Fedora 36 oder neuer.',
  'models.engineProblem.systemTooOldMac': 'Sie braucht eine neuere macOS-Version. Aktualisiere macOS und wähle dann „Erneut prüfen“.',
  'models.engineProblem.systemTooOld': 'Sie braucht eine neuere Version des Betriebssystems.',
  'models.engineProblem.vcRuntimeMissing': 'Windows fehlt das Microsoft Visual C++ Redistributable (x64), das sie braucht. Installiere es und wähle dann „Erneut prüfen“.',
  'models.engineProblem.filesDamaged':
    'Einige ihrer Dateien fehlen oder sind beschädigt. In der Anleitung zur Fehlerbehebung ' +
    'steht, wie du sie neu einrichtest.',
  // #532: derselbe Fall, wenn dieser Bereich die Engine neu installieren kann (das Laufwerk erlaubt den Download).
  'models.engineProblem.filesDamagedReinstall':
    'Einige ihrer Dateien fehlen oder sind beschädigt. Installiere sie neu, um die Dateien zu ' +
    'ersetzen.',
  'models.engineProblem.pinTitle': 'Die Dateien der neuen KI-Engine sind beschädigt',
  'models.engineProblem.pinVoiceTitle': 'Die Dateien der neuen Sprach-Engine sind beschädigt.',
  'models.engineProblem.pinKeepsWorking':
    'Bis dahin arbeitet HilbertRaum mit der bisherigen Engine weiter.',
  // #532: eine frische, per SHA-256 geprüfte Kopie lädt trotzdem nicht — daher keine zweite Neuinstallation.
  'models.engineProblem.filesDamagedAfterInstall': 'Sie wurde gerade installiert und kann trotzdem nicht starten, ihre Dateien sind also wahrscheinlich nicht die Ursache. In der Anleitung zur Fehlerbehebung steht, was du sonst prüfen kannst.',
  'models.engineProblem.filesDamagedAfterInstallWin': 'Sie wurde gerade installiert und kann trotzdem nicht starten, ihre Dateien sind also wahrscheinlich nicht die Ursache. Auch ein veraltetes Microsoft Visual C++ Redistributable (x64) kann das auslösen: Installiere das aktuelle und wähle dann „Erneut prüfen“.',
  // #1026: eine frische Kopie, der seither eine Datei fehlt; die Neuinstallation wird wieder angeboten.
  'models.engineProblem.filesMissingAfterInstall': 'Sie wurde gerade installiert, und schon fehlt eine ihrer Dateien oder ist beschädigt. Vielleicht hat ein Sicherheitsprogramm auf diesem Computer (zum Beispiel ein Virenscanner) die Datei entfernt oder verändert. Wenn ja, lass zuerst die Dateien der Engine in diesem Programm zu. Installiere die Engine dann neu.',
  'models.engineProblem.reinstall': 'KI-Engine neu installieren',
  'models.engineProblem.voiceReinstall': 'Sprach-Engine neu installieren',
  'models.engineProblem.reinstalled': 'Die KI-Engine wurde neu installiert.',
  'models.engineProblem.voiceReinstalled': 'Die Sprach-Engine wurde neu installiert.',
  // #516: ein ruhiger Hinweis für eine Engine auf dem Laufwerk, die älter ist als die Version dieser App.
  'models.engineUpdate.title': 'Für die KI-Engine ist ein Update verfügbar',
  'models.engineUpdate.voiceTitle': 'Für die Sprach-Engine ist ein Update verfügbar',
  'models.engineUpdate.bothTitle': 'Für die KI-Engine und die Sprach-Engine sind Updates verfügbar',
  'models.engineUpdate.explain':
    'Die installierte Version ist älter, als diese App erwartet. Das Update lädt zuerst die ' +
    'neue Version herunter; dann pausieren die Modelle für einige Sekunden, während die Dateien ' +
    'ersetzt werden, und das ausgewählte Modell startet wieder.',
  'models.engineUpdate.update': 'Aktualisieren',
  'models.engineUpdate.done': 'Die KI-Engine wurde aktualisiert.',
  'models.engineUpdate.voiceDone': 'Die Sprach-Engine wurde aktualisiert.',
  'models.engineUpdate.bothDone': 'Die KI-Engine und die Sprach-Engine wurden aktualisiert.',
  'models.engineProblem.blocked': 'Die Windows-Sicherheit hat sie blockiert (intelligente App-Steuerung oder dein Virenschutz). In der Anleitung zur Fehlerbehebung steht, was du tun kannst.',
  'models.engineProblem.processorUnsupported': 'Sie braucht einen Prozessor mit AVX2. Der Prozessor dieses Computers unterstützt das nicht.',
  'models.engineProblem.demoNote': 'Bis dahin antworten Modelle im Demo-Modus — die Antworten sind simuliert.',
  'models.engineProblem.check': 'Erneut prüfen',
  'models.engineProblem.checking': 'Wird geprüft…',
  'models.engineProblem.stillFailing': 'Sie kann immer noch nicht starten. Prüf, ob die Installation abgeschlossen ist, und versuch es dann noch einmal.',
  'models.engineProblem.fixed': 'Die KI-Engine läuft wieder.',
  'models.engineProblem.voiceFixed': 'Die Sprach-Engine läuft wieder.',
  'models.engine.progress': 'KI-Engine wird heruntergeladen… {pct}\u00A0%',
  'models.engine.downloadingNoTotal': 'KI-Engine wird heruntergeladen…',
  'models.engine.verifying': 'KI-Engine wird geprüft…',
  'models.engine.extracting': 'KI-Engine wird entpackt…',
  'models.engineConfirm.chatEngine': 'KI-Engine (llama.cpp)',
  'models.engineConfirm.voiceEngine': 'Sprach-Engine (whisper.cpp)',
  'models.engineConfirm.safetyNet': 'Ausweichversion nur für den Prozessor',
  'models.engineConfirm.version': 'Version',
  'models.engineConfirm.total': 'Gesamtgröße',
  'models.engineConfirm.licenseIncludes': '{license}, enthält {bundled}',
  'models.engineConfirm.hint':
    'Jede Datei wird von der angezeigten Adresse heruntergeladen und vor der Verwendung mit ihrer ' +
    'erwarteten Prüfsumme verglichen. Nichts über dich oder deine Dokumente wird gesendet.',
  'models.engineConfirm.updateNote':
    'Dein Modell antwortet weiter, solange der Download läuft. Nur während die Dateien ersetzt ' +
    'werden, pausiert es einige Sekunden.',
  // Hinweis nur zur Sprach-Engine: die Chat-Engine ist installiert (Chat funktioniert echt);
  // nur die optionale Sprach-Engine (whisper.cpp) fehlt — daher ein ruhiger Info-Hinweis, kein
  // „Demo-Modus“-Alarm. Nutzt dieselben Download-Job-Schlüssel (Fortschritt/Wiederholen/Richtlinie).
  'models.voiceEngine.title': 'Sprachdiktat hinzufügen (optional)',
  'models.voiceEngine.explain':
    'Chat- und Dokumentantworten funktionieren bereits. Die Sprach-Engine ist optional — ' +
    'installiere sie nur, wenn du Nachrichten per Mikrofon diktieren möchtest.',
  'models.voiceEngine.install': 'Sprach-Engine installieren',
  // #339 P8-2: ein ruhiger Hinweis (leichter als die beiden Engine-Banner oben) für die
  // OPTIONALEN Wissenspaket-Werkzeuge (kiwix_tools) — nur sichtbar, solange
  // `missingOptionalFamilies` sie nennt. „Installieren…“ öffnet denselben Bestätigungsdialog
  // wie der Hinweis im Wissenspakete-Panel (`KnowledgePackToolsDialog.tsx`).
  'models.packTools.row': 'Wissenspaket-Werkzeuge: nicht installiert',
  'models.packTools.install': 'Installieren…',
  // #410: die ruhige OCR-Zeile und der In-App-Download der OCR-Dateien.
  'models.ocr.row': 'Texterkennung für Scans und Fotos (optional)',
  'models.ocr.rowOrientation':
    'Damit quer liegende Scans richtig herum gelesen werden, fehlt noch eine OCR-Datei (optional)',
  'ocr.install.action': 'OCR-Dateien herunterladen',
  'ocr.install.actionTitle':
    'Die Sprachdateien der Texterkennung (OCR) für Scans und Fotos herunterladen',
  'ocr.install.confirm.title': 'OCR-Dateien herunterladen?',
  'ocr.install.confirm.explain':
    'Die Texterkennung (OCR) liest gescannte PDFs und fotografierte Seiten auf diesem Computer. ' +
    'Dafür braucht sie die unten genannten Dateien — sonst wird nichts heruntergeladen, und ' +
    'deine Dokumente verlassen diesen Computer nie.',
  'ocr.install.confirm.languages': 'Dateien',
  'ocr.install.confirm.hint':
    'Jede Datei wird vor der Nutzung mit ihrer erwarteten Prüfsumme verglichen.',
  'ocr.install.confirm.start': 'Herunterladen',
  'ocr.install.lang.deu': 'Deutsch',
  'ocr.install.lang.eng': 'Englisch',
  'ocr.install.lang.osd': 'Seitenausrichtung (dreht quer liegende Seiten richtig herum)',
  'ocr.install.starting': 'Download wird gestartet…',
  'ocr.install.progress': 'OCR-Dateien werden heruntergeladen… {pct}\u00A0%',
  'ocr.install.verifying': 'OCR-Dateien werden geprüft…',
  'ocr.install.activating': 'Texterkennung wird gestartet…',
  'ocr.install.failed': 'Die OCR-Dateien konnten nicht installiert werden.',
  'ocr.install.retry': 'OCR-Download erneut versuchen',
  'ocr.install.cancel': 'OCR-Download abbrechen',
  'ocr.install.alreadyPresent':
    'Die OCR-Dateien sind bereits installiert. Starte HilbertRaum neu, um sie zu nutzen.',
  'ocr.install.outcome.activated': 'Die Texterkennung ist bereit — kein Neustart nötig.',
  'ocr.install.outcome.restartRequired':
    'Die OCR-Dateien sind da. Starte HilbertRaum neu, um die neuen Sprachdateien zu nutzen.',
  'ocr.install.outcome.unchanged':
    'Die OCR-Dateien sind da. Wenn die Texterkennung trotzdem nicht angeboten wird, starte ' +
    'HilbertRaum neu.',
  'models.ram.needs': 'Braucht mindestens {min} GB RAM',
  'models.ram.machine': ' — dieser Computer hat etwa {ram} GB',
  'models.ram.advice': '. Wähle ein kleineres Modell — die Qualität bleibt top.',
  'models.badge.active': 'Aktiv',
  'models.badge.recommended': 'Empfohlen für diesen Computer',
  'models.badge.ramNeeded': 'Braucht ≥{min} GB RAM',
  'models.automatic.installed':
    'Installiert — wird automatisch verwendet. Es gibt nichts zu starten.',
  'models.automatic.notInstalled':
    'Wird nach der Installation automatisch verwendet — keine Einrichtung nötig.',
  // #527 — siehe en.ts.
  'models.transcriber.engineUnsupported':
    'Auf diesem Computer kann die App die Sprach-Engine noch nicht installieren — dieses ' +
    'Modell ermöglicht hier deshalb weder Spracheingabe noch Audio-Import.',
  'models.vision.installed':
    'Installiert — der Bereich „Bilder“ wählt sein KI-Bildmodell automatisch aus. Hier gibt es ' +
    'nichts zu starten.',
  'models.vision.notInstalled':
    'Wird nach der Installation automatisch im Bereich „Bilder“ verwendet — keine Einrichtung nötig.',
  'models.vision.goToImages': 'Zu den Bildern',
  'models.translation.installed':
    'Installiert — wird automatisch zum Übersetzen verwendet. Hier gibt es nichts zu starten.',
  'models.translation.notInstalled':
    'Wird nach der Installation automatisch zum Übersetzen verwendet — keine Einrichtung nötig.',
  // Beta #27 (D70): „Auswählen“ + „Modell starten“ zu EINER primären Aktion pro Karte
  // zusammengefasst — sie macht dies zum aktiven Modell UND startet es, damit ein neuer Nutzer
  // genau einen klaren Weg zum Chatten hat. Die alten Schlüssel models.select / models.startRuntime
  // / models.startTitle wurden zurückgezogen.
  'models.use': 'Dieses Modell verwenden',
  'models.useTitle': 'Als dein Modell festlegen und starten, damit du chatten kannst',
  'models.stopRuntime': 'Modell stoppen',
  'models.answeringNote':
    'Gerade wird eine Antwort geschrieben. Wenn du das Modell beendest oder wechselst, endet sie – der bisherige Text bleibt erhalten.',
  'models.startMock': 'Im Demo-Modus testen',
  'models.starting': 'Wird gestartet…',
  'models.startingTitle': 'Dieses Modell wird geladen — bei großen Modellen kann das etwas dauern',
  'models.startMockTitle':
    'Noch keine Modell-Datei — teste die App im Demo-Modus, mit sichtbar simulierten Antworten',
  'models.tech.summary': 'Technische Details',
  'models.tech.id': 'Modell-ID',
  'models.tech.family': 'Familie',
  'models.tech.format': 'Format',
  'models.tech.runtime': 'Laufzeit',
  'models.tech.license': 'Lizenz',
  'models.tech.sizeOnDisk': 'Größe auf dem Laufwerk',
  'models.tech.minRam': 'Minimaler RAM',
  'models.tech.recRam': 'Empfohlener RAM',
  'models.tech.context': 'Kontextfenster',
  // RD-3: deutscher Plural ist „Token“ (wie `models.context.autoResolved` unten), nicht „Tokens“.
  // Ein Pluralpaar (UI-Sprachen-Welle): „Token“ ist im Deutschen in Singular und Plural gleich.
  'models.tech.contextValue.one': '{count} Token',
  'models.tech.contextValue.other': '{count} Token',
  'models.tech.file': 'Datei',
  // ---- Kontextgrößen-Auswahl (Nutzerbericht 2026-07-04 — der Abschneide-Hinweis verweist hierher) ----
  'models.context.title': 'Kontextgröße',
  'models.context.label': 'Kontextfenster für Antworten:',
  'models.context.auto': 'Automatisch — empfohlene Größe des Modells',
  // Issue #43: „Automatisch“ nennt die aufgelöste Zahl für das aktive Modell — sie ist oft
  // die größte Wahl in der Liste, und ein unbeschriftetes „Automatisch“ wirkte wie ein
  // kleiner Standardwert.
  'models.context.autoResolved.one': 'Automatisch — empfohlene Größe des Modells ({count} Token)',
  'models.context.autoResolved.other': 'Automatisch — empfohlene Größe des Modells ({count} Token)',
  'models.context.bigWarning':
    'Sehr große Kontextfenster brauchen viel zusätzlichen Arbeitsspeicher, während das Modell ' +
    'läuft. Auf kleineren Geräten startet das Modell dann möglicherweise nicht oder antwortet ' +
    'deutlich langsamer — wähle in dem Fall eine kleinere Größe oder „Automatisch“.',
  'models.context.hint':
    'Ein größerer Kontext lässt eine Unterhaltung oder eine Dokument-Antwort mehr Text auf einmal ' +
    'nutzen, braucht aber mehr Arbeitsspeicher und kann Antworten verlangsamen. Wird beim ' +
    'nächsten Modellstart wirksam.',
  'models.context.restartHint':
    'Gerade läuft ein Modell — stoppe und starte es, damit die neue Größe wirkt.',
  'models.verifyTitle':
    'Die Datei auf dem Laufwerk neu hashen und mit ihrer SHA-256-Prüfsumme vergleichen ' +
    '(umgeht den Zwischenspeicher)',
  'models.verifying': 'Wird geprüft…',
  'models.verify': 'Prüfsumme prüfen',
  // #382 — siehe en.ts.
  'models.verifyAll': 'Alle Modelldateien prüfen',
  'models.verifyingAll': 'Alle Modelldateien werden geprüft…',
  'models.verifyAllTitle': 'Jede Modelldatei erneut gegen ihre SHA-256-Prüfsumme prüfen',
  'models.verifyAllHint':
    'Jedes Modell wird beim Start geprüft. Hiermit werden stattdessen alle Modelldateien ' +
    'geprüft — auf einem langsamen Laufwerk kann das mehrere Minuten dauern. Du kannst ' +
    'jederzeit abbrechen; bereits geprüfte Dateien bleiben geprüft.',
  // #420 — siehe en.ts.
  'models.verifyAllStop': 'Prüfung abbrechen',
  'models.verifyAllStopping': 'Wird abgebrochen…',
  'models.confirm.title': '{name} herunterladen?',
  'models.confirm.start': 'Download starten',
  'models.confirm.size': 'Größe',
  'models.confirm.license': 'Lizenz',
  'models.confirm.from': 'Quelle',
  'models.confirm.readLicense': 'Lizenz lesen',
  'models.confirm.hint':
    'Die heruntergeladene Datei wird vor der Verwendung geprüft. Das ist die einzige ' +
    'Netzwerkanfrage der App — nichts über dich oder deine Dokumente wird gesendet.',
  'models.confirm.licenseAck':
    'Ich habe die Lizenzbedingungen dieses Modells gelesen und akzeptiere sie',
  'models.empty.title': 'Keine Modell-Manifeste gefunden',
  'models.empty.lineBefore': 'Lege YAML-Manifeste unter ',
  'models.empty.lineAfter': ' ab.',
  'models.section.yourModel': 'Dein KI-Modell',
  'models.section.docSearch': 'Dokumentsuche',

  // ---- Settings ----
  'settings.title': 'Einstellungen',
  'settings.tabsAria': 'Einstellungsbereiche',
  'settings.tab.general': 'Allgemein',
  'settings.tab.privacy': 'Privatsphäre & Daten',
  'settings.tab.skills': 'Skills',
  'settings.tab.diagnostics': 'Diagnose (erweitert)',
  'settings.tab.updates': 'Updates',
  'settings.loading': 'Einstellungen werden geladen…',
  'settings.saved': 'Gespeichert',
  // CODE-7 (full-audit 2026-07-11): ein abgelehntes Speichern darf nie stumm bleiben.
  'settings.saveFailed': 'Diese Einstellung konnte nicht gespeichert werden. Bitte versuch es erneut.',
  'settings.network.title': 'Privatsphäre & Offline-Modus',
  'settings.network.allow': 'Internetzugriff für Downloads und Updates erlauben',
  'settings.network.hint':
    'Standardmäßig an, damit eine frische Installation gleich Modelle herunterladen kann. ' +
    'Ausgeschaltet stellt die App keinerlei Internetverbindung her. Eingeschaltet ermöglicht ' +
    'es Downloads für Modelle, die KI-Engine, die optionalen Wissenspaket-Werkzeuge und die ' +
    'optionalen Texterkennungs-Dateien (OCR) — ' +
    'jeder Download fragt zuerst nach deiner Bestätigung, und eine Laufwerksrichtlinie ' +
    'kann Downloads ganz deaktiviert lassen. Deine Fragen und Dokumente verlassen dieses ' +
    'Gerät in keinem Fall.',
  'settings.appearance.title': 'Erscheinungsbild',
  'settings.appearance.aria': 'Farbschema',
  'settings.appearance.system': 'System',
  'settings.appearance.light': 'Hell',
  'settings.appearance.dark': 'Dunkel',
  'settings.appearance.hint':
    '„System“ folgt der Hell/Dunkel-Einstellung deines Betriebssystems. Der Sperrbildschirm ' +
    'folgt immer dem System.',
  'settings.language.title': 'Sprache',
  'settings.language.aria': 'Sprache',
  'settings.language.system': 'System',
  'settings.language.hint':
    '„System“ folgt der Sprache deines Betriebssystems, wenn HilbertRaum sie anbietet, ' +
    'sonst Englisch. Änderungen gelten sofort.',
  'settings.performance.title': 'Leistung',
  'settings.performance.gpu': 'Grafikbeschleunigung verwenden',
  'settings.performance.gpuHint':
    'Nutzt deine Grafikkarte, um Antworten zu beschleunigen, wenn sie verfügbar ist. ' +
    'Schalte das nur aus, wenn dir Stabilitätsprobleme auffallen — alles funktioniert so ' +
    'oder so weiter.',
  // Schritt 4-4 (Wave-4-Entscheidung (a)): Opt-in des „cpu-hi“-Rerank-Profils. Keine Zahl im
  // Text — die genaue Thread-Schwelle ist eine interne Feineinstellung, keine Nutzerangabe.
  'settings.performance.rerankWideScope': 'Mehr Passagen aus Wissenspaketen neu bewerten',
  'settings.performance.rerankWideScopeHint':
    'Langsamer pro Frage. Nur auf einem Computer mit ausreichend Prozessor-Threads und ' +
    'installiertem Modell zur Neubewertung nutzbar; ein Computer mit nutzbarer Grafikkarte ' +
    'bewertet ohnehin bereits jede Passage neu.',
  'settings.performance.autoStart':
    'Das ausgewählte Modell beim Start der App automatisch laden',
  'settings.performance.autoStartHint':
    'Standardmäßig an. Das im KI-Modell-Bereich ausgewählte Modell wird beim Start im ' +
    'Hintergrund geladen (bei verschlüsselten Arbeitsbereichen nach dem Entsperren), damit ' +
    'der Chat ohne weitere Klicks bereit ist.',
  // ---- Einstellungen: Chat / Kontext-Komprimierung (context-compaction plan §5.4) ----
  'settings.chat.title': 'Chat',
  'settings.chatCompaction.label': 'Ältere Nachrichten zusammenfassen, um Kontext freizugeben',
  'settings.chatCompaction.help':
    'Standardmäßig an. Wenn eine lange Unterhaltung an die Kontextgrenze des Modells stößt, ' +
    'werden die älteren Nachrichten einmalig zu einer kompakten Notiz zusammengefasst — auf ' +
    'diesem Laufwerk gespeichert — statt unbemerkt verworfen zu werden. Schalte es aus, um nur ' +
    'die neuesten Nachrichten zu behalten, die hineinpassen.',
  'settings.chatCompaction.help@computer':
    'Standardmäßig an. Wenn eine lange Unterhaltung an die Kontextgrenze des Modells stößt, ' +
    'werden die älteren Nachrichten einmalig zu einer kompakten Notiz zusammengefasst — auf ' +
    'diesem Computer gespeichert — statt unbemerkt verworfen zu werden. Schalte es aus, um nur ' +
    'die neuesten Nachrichten zu behalten, die hineinpassen.',
  'settings.developer.title': 'Entwickler',
  'settings.developer.toggle':
    'Entwicklermodus (erlaubt unverschlüsselten Arbeitsbereich, ungeprüfte Modelle)',
  'settings.developer.hint':
    'Standardmäßig aus. Entwickler-Builds zählen immer als Entwickler. Die ' +
    'Laufwerksrichtlinie hat Vorrang: Auf einem kommerziellen Laufwerk bleiben ungeprüfte ' +
    'Modelle unabhängig von dieser Einstellung abgelehnt.',
  'settings.workspace.title': 'Arbeitsbereich',
  'settings.workspace.mode': 'Modus',
  'settings.workspace.modeEncrypted': 'Verschlüsselt',
  'settings.workspace.modePlaintext': 'Unverschlüsselt (Entwickler)',
  // RD-3-Glossar: „Token", nicht „Tokens" (CODE-43).
  'settings.workspace.contextTokens': 'Kontext-Token',
  // Ohne Override folgt das gestartete Fenster der Modell-Empfehlung.
  'settings.workspace.contextAuto': 'Automatisch (Modell-Standard) — änderbar im Bereich „KI-Modell“',
  'settings.workspace.encryptedHint':
    'Dieser Arbeitsbereich ist im gesperrten Zustand verschlüsselt. Mit „Jetzt sperren“ in ' +
    'der Seitenleiste verschlüsselst und sperrst du ihn sofort; beim Beenden sperrt er ' +
    'sich automatisch.',
  'settings.workspace.plaintextHint':
    'Unverschlüsselter Entwickler-Arbeitsbereich — die Daten liegen unverschlüsselt auf dem ' +
    'Laufwerk. Der verschlüsselte Modus ist der Standard der Kaufversion.',
  'settings.changePassword.title': 'Passwort ändern',
  'settings.changePassword.hint':
    'Wähle ein neues Passwort für diesen Arbeitsbereich. Du verwendest es ab dem nächsten ' +
    'Entsperren. Es kann nicht wiederhergestellt oder zurückgesetzt werden — wähle also ' +
    'etwas, das du dir merkst.',
  'settings.changePassword.current': 'Aktuelles Passwort',
  'settings.changePassword.new': 'Neues Passwort',
  'settings.changePassword.confirm': 'Neues Passwort bestätigen',
  'settings.changePassword.busy':
    'Deine Dokumente werden mit dem neuen Passwort gesichert… Bei einer großen Bibliothek ' +
    'kann das ein paar Minuten dauern.',
  'settings.changePassword.failed':
    'Etwas ist schiefgelaufen. Dein aktuelles Passwort funktioniert weiterhin.',
  'settings.changePassword.submit': 'Passwort ändern',
  'settings.changePassword.submitBusy': 'Wird geändert…',
  'settings.changePassword.toast': 'Passwort geändert',

  // ---- Skills (settings/SkillsTab.tsx, Skills-Plan §15) ----
  'skills.intro': 'Skills bringen der KI bei, eine bestimmte Aufgabe zu erledigen. Sie ergänzen ihre Antworten um Hinweise – sie greifen nie auf das Internet oder andere Ordner auf deinem Computer zu.',
  // #46 – die Was/Braucht/Grenzen-Zeilen der Info-Karte bei der ersten Skill-Auswahl
  // (`shared/skill-info.ts`). Je EIN ruhiger Satz, destilliert aus user-guide §9 und
  // known-limitations.md.
  'skills.info.meeting-protocol.what':
    'Formt die nächste Antwort zu einem sauberen Besprechungsprotokoll – Entscheidungen, Aufgaben und offene Fragen.',
  'skills.info.meeting-protocol.needs':
    'Das Transkript oder die Notizen im Umfang dieses Chats (Datei anhängen oder Text einfügen).',
  'skills.info.meeting-protocol.limits':
    'Arbeitet mit einem Dokument auf einmal und hält nur fest, was in den Notizen tatsächlich steht.',
  'skills.info.contract-brief.what':
    'Fasst einen Vertrag verständlich zusammen – Parteien, Termine, Pflichten, Kernpunkte und Fragen, die du stellen solltest.',
  'skills.info.contract-brief.needs': 'Den Vertrag im Umfang dieses Chats.',
  'skills.info.contract-brief.limits': 'Eine Lesehilfe für ein Dokument auf einmal – keine Rechtsberatung.',
  'skills.info.deadline-obligation-finder.what':
    'Findet Fristen, Kündigungs-, Verlängerungs- und Zahlungstermine sowie die Pflichten dahinter.',
  'skills.info.deadline-obligation-finder.needs': 'Das Dokument im Umfang dieses Chats.',
  'skills.info.deadline-obligation-finder.limits':
    'Liest ein Dokument auf einmal; prüfe kritische Termine vor dem Handeln am Original.',
  'skills.info.what-changed.what':
    'Vergleicht zwei Fassungen eines Dokuments und nennt die Änderungen, die zählen – kein roher Zeilenvergleich.',
  'skills.info.what-changed.needs': 'Genau zwei Dokumente (oder Fassungen) im Umfang dieses Chats.',
  'skills.info.what-changed.limits':
    'Mit mehr oder weniger als zwei Dokumenten im Umfang kann er nicht vergleichen und antwortet normal.',
  'skills.info.share-safe-review.what':
    'Prüft ein Dokument vor dem Teilen – sichtbare sensible Angaben und praktische Risiken beim Weitergeben.',
  'skills.info.share-safe-review.needs': 'Das Dokument im Umfang dieses Chats.',
  'skills.info.share-safe-review.limits':
    'Nur beratend – er erklärt ein Dokument nie für anonymisiert oder sicher zur Veröffentlichung.',
  'skills.info.invoice.what':
    'Liest eine Rechnung mit exakter, nachprüfbarer Extraktion – Positionen und Summen, Summenprüfung, CSV/JSON/XML-Export.',
  'skills.info.invoice.needs':
    'Ein rechnungsartiges Dokument im Umfang; seine Aktionen erscheinen als Schaltflächen direkt über dem Eingabefeld.',
  'skills.info.invoice.limits':
    'Eine Rechnung auf einmal; eine nicht prüfbare Summe wird ehrlich als ungeprüft benannt.',
  'skills.info.bank-statement.what':
    'Liest einen Kontoauszug mit exakter, nachprüfbarer Extraktion – Transaktionen, Kategorien, Saldenprüfung, CSV-Export.',
  'skills.info.bank-statement.needs':
    'Ein auszugsartiges Dokument im Umfang; seine Aktionen erscheinen als Schaltflächen direkt über dem Eingabefeld.',
  'skills.info.bank-statement.limits':
    'Ein Auszug auf einmal; das Kategorisieren braucht ein laufendes Modell.',
  'skills.info.document-redaction.what':
    'Speichert eine geschwärzte Kopie eines Dokuments – regelbasierte Erkennung von E-Mails, Nummern und Daten plus vom Modell gefundene Namen und Adressen.',
  'skills.info.document-redaction.needs':
    'Das Dokument im Umfang; die Schaltfläche „Personenbezogene Daten schwärzen“ erscheint direkt über dem Eingabefeld.',
  'skills.info.document-redaction.limits':
    'Bestmöglich, nie eine Garantie – ohne laufendes Modell greift nur die regelbasierte Erkennung; Word bleibt .docx, andere Formate werden als .txt gespeichert.',
  'skills.info.document-edit.what':
    'Wendet exakte Suchen-und-Ersetzen-Änderungen an und speichert eine bearbeitete Kopie – dein Dokument wird nie umgeschrieben.',
  'skills.info.document-edit.needs':
    'Ein laufendes Modell, das Dokument im Umfang und deine Anweisung (z. B. „ersetze X durch Y“); die Schaltfläche „Textänderungen anwenden“ erscheint direkt über dem Eingabefeld.',
  'skills.info.document-edit.limits':
    'Nicht wörtlich gefundener Text wird übersprungen und gemeldet; Word bleibt .docx, andere Formate werden als .txt gespeichert.',
  // S13c (D4) – der globale Auto-Anwenden-Schalter, standardmäßig aus. Der Hinweis erklärt klar, was
  // das Einschalten bewirkt und dass jeder automatisch angewandte Skill sichtbar + umkehrbar bleibt.
  'skills.autoFire.title': 'Passenden Skill automatisch anwenden',
  'skills.autoFire.toggle': 'Passenden Skill automatisch anwenden',
  'skills.autoFire.hint':
    'Wenn eingeschaltet, darf die App einen eindeutig passenden App-Skill von sich aus auf eine ' +
    'Antwort anwenden, damit du ihn nicht selbst wählen musst. Nur App-Skills, nie selbst erstellte ' +
    'oder importierte. Du siehst immer, welcher Skill verwendet wurde, und kannst dir für diese ' +
    'Antwort auch ohne ihn antworten lassen. Standardmäßig aus.',
  'skills.autoFire.on': 'Automatische Skills an',
  'skills.autoFire.off': 'Automatische Skills aus',
  // SH-8 (#149): fehlgeschlagenes Speichern der Auto-Skills-Einstellung – nicht die Ladefehler-Meldung.
  'skills.autoFire.saveFailed': 'Die Einstellung für automatische Skills konnte nicht gespeichert werden.',
  'skills.import': 'Skill importieren…',
  'skills.import.menuAria': 'Einen Skill importieren',
  'skills.import.fromFile': 'Aus einer Datei (.skill.zip)…',
  'skills.import.fromFolder': 'Aus einem Ordner…',
  'skills.loading': 'Skills werden geladen…',
  'skills.loadFailed': 'Skills konnten nicht geladen werden.',
  // SKA-32: Hinweis auf Reconcile-Fehler (nur die Anzahl — nie ein Ordnername; §22-M1).
  'skills.reconcile.folderErrors.one':
    '{count} Skill-Ordner konnte nicht gelesen werden und wird übersprungen. Seine SKILL.md fehlt, ist ungültig oder nicht lesbar.',
  'skills.reconcile.folderErrors.other':
    '{count} Skill-Ordner konnten nicht gelesen werden und werden übersprungen. Jeder Ordner braucht eine gültige SKILL.md.',
  'skills.reconcile.needsNewerApp.one':
    '{count} Skill wurde für eine neuere Version von HilbertRaum erstellt und wird ' +
    'übersprungen. Um ihn zu nutzen, aktualisiere zuerst HilbertRaum (Einstellungen → Updates).',
  'skills.reconcile.needsNewerApp.other':
    '{count} Skills wurden für eine neuere Version von HilbertRaum erstellt und werden ' +
    'übersprungen. Um sie zu nutzen, aktualisiere zuerst HilbertRaum (Einstellungen → Updates).',
  'skills.empty.title': 'Noch keine Skills',
  'skills.empty.line': 'Skills bringen der KI bei, eine bestimmte Aufgabe zu erledigen. Füge einen hinzu, um zu starten.',
  'skills.trusted.app': 'App',
  'skills.trusted.user': 'Von dir',
  'skills.row.enableLabel': 'Aktiviert',
  'skills.row.on': 'Skill an',
  'skills.row.off': 'Skill aus',
  // full-audit 2026-07-11 CODE-37: Fehlermeldungen je Aktion — ein fehlgeschlagenes
  // Umschalten/Löschen/Exportieren zeigte vorher das unpassende „Skills konnten nicht geladen werden."
  'skills.row.onFailed': 'Dieser Skill konnte nicht eingeschaltet werden.',
  'skills.row.offFailed': 'Dieser Skill konnte nicht ausgeschaltet werden.',
  'skills.dup.chip': 'Doppelter Name',
  'skills.dup.title': 'Ein anderer installierter Skill nutzt diesen Namen. Es kann immer nur einer aktiv sein.',
  'skills.unavailable.chip': 'Dateien fehlen',
  'skills.unavailable.title': 'Die Dateien dieses Skills sind nicht mehr vorhanden.',
  'skills.incompatible.chip': 'Neuere App nötig',
  'skills.incompatible.title':
    'Dieser Skill braucht eine neuere Version von HilbertRaum. Um ihn zu nutzen, installiere das ' +
    'Update unter Einstellungen → Updates.',
  'skills.review.chip': 'Prüfen',
  'skills.warn.title': 'Prüfe, was dieser Skill darf',
  'skills.warn.body': 'Von dir erstellt oder importiert. Prüfe, was er darf, bevor du dich darauf verlässt.',
  'skills.warn.ack': 'Verstanden',
  'skills.menu.aria': 'Skill-Aktionen',
  'skills.menu.export': 'Exportieren…',
  'skills.menu.delete': 'Löschen',
  'skills.export.done': 'Skill exportiert',
  'skills.export.failed': 'Dieser Skill konnte nicht exportiert werden.', // CODE-37
  'skills.delete.title': 'Diesen Skill löschen?',
  'skills.delete.body':
    'Damit wird der Skill aus HilbertRaum entfernt. Chats, die ihn bereits genutzt haben, ' +
    'funktionieren weiter.',
  'skills.delete.confirm': 'Löschen',
  'skills.delete.done': 'Skill gelöscht',
  'skills.delete.failed': 'Dieser Skill konnte nicht gelöscht werden.', // CODE-37
  'skills.detail.aria': 'Skill-Details',
  'skills.detail.version': 'Version',
  'skills.detail.author': 'Autor',
  'skills.detail.language': 'Sprache',
  'skills.detail.kind': 'Typ',
  'skills.kind.instruction': 'Anleitung',
  'skills.kind.tool': 'Nutzt Werkzeuge',
  'skills.tool.note':
    'Dieser Skill ergänzt nur Hinweise. Diese Version von HilbertRaum führt die beschriebenen ' +
    'Werkzeuge nicht aus.',
  'skills.tool.note.active':
    'Wenn du darum bittest, kann dieser Skill zugelassene lokale Werkzeuge auf einem von dir gewählten Dokument ausführen. Nur-Lese-Werkzeuge können auch automatisch laufen, um deine Frage zu beantworten; alles, was schreibt oder eine Datei exportiert, fragt dich immer zuerst. Und sie sehen dabei jeweils nur dieses eine Dokument.',
  'skills.perm.heading': 'Was dieser Skill darf',
  'skills.perm.canTitle': 'Dieser Skill kann:',
  'skills.perm.cannotTitle': 'Dieser Skill kann nicht:',
  'skills.perm.can.instructions': 'Anweisungen zu KI-Antworten hinzufügen',
  'skills.perm.can.documents': 'Nur von dir gewählte Dokumente lesen',
  'skills.perm.can.tools': 'Zugelassene lokale Werkzeuge nutzen, wenn du darum bittest',
  'skills.perm.cannot.network': 'Auf das Internet zugreifen',
  'skills.perm.cannot.files': 'Andere Ordner auf deinem Computer lesen',
  'skills.perm.cannot.scripts': 'Skripte ausführen oder Software installieren',
  'skills.tech.summary': 'Technische Details',
  'skills.tech.id': 'Skill-Id',
  'skills.tech.installId': 'Installations-Id',
  'skills.tech.source': 'Quelle',
  'skills.tech.permissions': 'Berechtigungen',
  'skills.import.title': 'Diesen Skill hinzufügen?',
  'skills.import.confirm': 'Skill hinzufügen',
  'skills.import.added': 'Skill hinzugefügt',
  'skills.import.failedTitle': 'Dieser Skill kann nicht hinzugefügt werden',
  'skills.import.failed': 'Dieser Skill konnte nicht hinzugefügt werden.',
  'skills.import.collision': 'Ein Skill mit diesem Namen ist bereits installiert. Hinzufügen ersetzt ihn.',
  'skills.import.collisionApp': 'Ein App-Skill nutzt diesen Namen bereits. Dein Skill wird hinzugefügt, bleibt aber aus, solange der App-Skill an ist.',
  'skills.import.upgrade': 'Aktualisiert die installierte Version ({from} → {to}).',
  'skills.import.replace': 'Ersetzt die installierte Version ({version}).',
  'skills.import.downgrade': 'Dies ist älter als die installierte Version ({installed}).',
  'skills.import.downgradeBlocked': 'Eine ältere Version zu installieren erfordert den Entwicklermodus. Aktiviere ihn unter Einstellungen → Allgemein, um dies zuzulassen.',
  // Strukturelle Import-Fehlergründe, lokalisiert aus dem inhaltsfreien Code der Vorschau (I2).
  'skills.import.error.notFound': 'Der ausgewählte Skill konnte nicht gefunden werden.',
  'skills.import.error.notZipOrFolder': 'Ein Skill muss eine .skill.zip-Datei oder ein Ordner mit SKILL.md sein.',
  'skills.import.error.unreadableZip': 'Das Skill-Paket konnte nicht als gültiges ZIP-Archiv gelesen werden.',
  'skills.import.error.encryptedZip': 'Das Skill-Paket nutzt ein nicht unterstütztes (verschlüsseltes oder ZIP64-) ZIP-Format.',
  'skills.import.error.unsupportedCompression': 'Das Skill-Paket nutzt eine nicht unterstützte Komprimierungsmethode.',
  'skills.import.error.pathTraversal': 'Das Paket enthält eine Datei, deren Pfad aus dem Paketordner ausbricht.',
  'skills.import.error.absolutePath': 'Das Paket enthält eine Datei mit einem absoluten oder Laufwerksbuchstaben-Pfad.',
  'skills.import.error.invalidPath': 'Das Paket enthält eine Datei mit einem ungültigen Pfad.',
  'skills.import.error.symlink': 'Das Paket enthält einen symbolischen Link, was nicht erlaubt ist.',
  'skills.import.error.tooDeep': 'Das Paket verschachtelt Ordner tiefer als erlaubt.',
  'skills.import.error.pathTooLong': 'Das Paket enthält einen zu langen Dateipfad.',
  'skills.import.error.tooManyFiles': 'Das Paket enthält mehr Dateien als erlaubt.',
  'skills.import.error.tooLarge': 'Das Paket ist größer als erlaubt.',
  'skills.import.error.fileTooLarge': 'Eine Datei im Paket ist größer als erlaubt.',
  'skills.import.error.duplicatePath': 'Das Paket enthält zwei Dateien, die auf denselben Pfad verweisen.',
  'skills.import.error.badExtension': 'Das Paket enthält einen nicht erlaubten Dateityp.',
  'skills.import.error.nestedArchive': 'Das Paket enthält ein eingebettetes Archiv, was nicht erlaubt ist.',
  'skills.import.error.noSkillMd': 'Das Paket enthält keine SKILL.md-Datei.',
  'skills.import.error.invalidManifest': 'Das Skill-Manifest ist ungültig.',
  'skills.import.error.idMismatch': 'Die Skill-ID ist kein gültiger Name.',
  'skills.import.error.downgradeBlocked': 'Eine neuere Version dieses Skills ist bereits installiert. Aktiviere den Entwicklermodus, um eine ältere Version zu installieren.',
  'skills.import.error.appReadOnly': 'Von der App bereitgestellte Skills können nicht geändert oder gelöscht werden.',
  'skills.import.error.locked': 'Entsperre den Arbeitsbereich, um Skills zu verwalten.',
  // SKA-35: Hinweise der Import-Vorschau, lokalisiert über den stabilen Code + app-feste Parameter
  // ({field} = fester Frontmatter-Feldname, {max}/{value} = App-Konstanten — nie Skill-Inhalt).
  'skills.import.note.permissionNotString': 'Die Berechtigung "{field}" ist kein Textwert; der Standard "{value}" wird verwendet.',
  'skills.import.note.permissionUnrecognized': 'Die Berechtigung "{field}" hat einen unbekannten Wert; der Standard "{value}" wird verwendet.',
  'skills.import.note.permissionClamped': 'Der Skill fordert mehr "{field}"-Zugriff an, als diese App erlaubt; er wird auf "{value}" begrenzt.',
  'skills.import.note.listInvalid': 'Die Liste "{field}" ist ungültig und wird ignoriert.',
  'skills.import.note.listItemsTooLong': 'Einige Einträge in "{field}" sind zu lang und werden ignoriert.',
  'skills.import.note.listTruncated': '"{field}" hat mehr Einträge als erlaubt; nur die ersten {max} werden übernommen.',
  'skills.import.note.languageInvalid': 'Das Feld "language" ist kein gültiges Sprachkürzel; "en" wird verwendet.',
  'skills.import.note.allowedToolsIgnored':
    'Die deklarierten Werkzeuge werden bei einem Anleitungs-Skill ignoriert (diese Version von ' +
    'HilbertRaum führt sie nicht aus).',
  'skills.import.note.analysisInvalid': 'Das Feld "analysis" hat einen unbekannten Wert und wird ignoriert.',
  'skills.import.note.analysisIgnoredForTool': 'Das Feld "analysis" wird bei einem Werkzeug-Skill ignoriert (die App bestimmt sein Ganzdokument-Verhalten).',
  'skills.import.note.triggersInvalid': 'Der Block "triggers" ist ungültig und wird ignoriert.',
  'skills.import.note.autoFireInvalid': 'Das Feld "triggers.autoFire" muss true oder false sein; es wird als false behandelt.',
  'skills.import.note.localizedInvalid': 'Der Block "localized" ist ungültig und wird ignoriert.',
  'skills.import.note.localizedLocaleInvalid': 'Ein "localized"-Eintrag hat einen ungültigen Sprachschlüssel und wird ignoriert.',
  'skills.import.note.localizedEntryInvalid': 'Ein "localized"-Eintrag ist ungültig und wird ignoriert.',
  'skills.import.note.localizedTitleIgnored': 'Ein übersetzter Titel wurde ignoriert (er muss eine kurze einzelne Zeile sein).',
  'skills.import.note.localizedDescriptionIgnored': 'Eine übersetzte Beschreibung wurde ignoriert (sie muss eine kurze einzelne Zeile sein).',
  'skills.import.note.localizedTooMany': 'Der Block "localized" hat mehr Sprachen als erlaubt; nur die ersten {max} werden übernommen.',
  'skills.import.note.trustIgnored': 'Ein "trust"-Feld im Skill wird ignoriert; die App vergibt Vertrauen selbst.',
  'skills.import.note.manifestJsonConflict': 'Das Feld "{field}" in der beigelegten manifest.json weicht von SKILL.md ab; SKILL.md gilt.',
  'skills.replace.title': 'Stattdessen diesen Skill nutzen?',
  'skills.replace.body': 'Ein anderer Skill mit diesem Namen ist an. Wenn du diesen einschaltest, wird der andere ausgeschaltet.',
  'skills.replace.confirm': 'Einschalten',

  // ---- Settings → Privacy & data tab ----
  'privacy.offlineOn': '● Offline-Modus: AN',
  'privacy.offlineOff': '○ Netzwerkzugriff aktiviert',
  'privacy.statement.offline':
    'Der Offline-Modus ist an. HilbertRaum führt das KI-Modell auf diesem Computer aus. Deine ' +
    'Fragen, Dokumente, Embeddings und Chat-Verläufe bleiben lokal.',
  'privacy.statement.online':
    'HilbertRaum führt das KI-Modell auf diesem Computer aus. Deine Fragen, Dokumente, Embeddings ' +
    'und Chat-Verläufe bleiben lokal — auch mit aktiviertem Internetzugriff nutzen nur Downloads ' +
    '(Modelle, die KI-Engine, die optionalen Wissenspaket-Werkzeuge und die optionalen ' +
    'Texterkennungs-Dateien (OCR)) das Netzwerk.',
  'privacy.statement.noUploads':
    'Diese App sendet deine Daten an keine Cloud-KI-Anbieter. Es gibt keine Uploads von ' +
    'Fragen, Dokumenten oder Embeddings, keine Telemetrie, keine Analytik und keine ' +
    'Fehlerberichte an externe Server.',
  'privacy.network.title': 'Aktueller Netzwerkstatus',
  'privacy.networkState.noPolicy': 'Der Offline-Modus ist an.',
  'privacy.networkState.disabledByPolicy': 'Netzwerkzugriff durch Richtlinie deaktiviert.',
  'privacy.networkState.offDefault':
    'Der Offline-Modus ist an (Internetzugriff ist in den Einstellungen ausgeschaltet).',
  'privacy.networkState.enabled':
    'Internetzugriff ist für Downloads aktiviert: Modelle, die KI-Engine, die optionalen ' +
    'Wissenspaket-Werkzeuge und die optionalen Texterkennungs-Dateien (OCR).',
  'privacy.network.noFiles': 'Keine Fragen oder Dateien verlassen dieses Gerät.',
  'privacy.network.effective': 'Effektiver Zustand',
  'privacy.network.effectiveOffline': 'Offline (keine Internetzugriffe)',
  'privacy.network.effectiveAllowed': 'Netzwerk erlaubt',
  'privacy.network.byPolicy': 'Durch Richtlinie erlaubt',
  'privacy.network.policyYes': 'Ja',
  'privacy.network.policyNo': 'Nein (durch Richtlinie deaktiviert)',
  'privacy.network.yourSetting': 'Deine Einstellung',
  'privacy.network.settingAllowed': 'Internetzugriff erlaubt',
  'privacy.network.settingOff': 'Aus',
  'privacy.network.telemetry': 'Telemetrie',
  'privacy.network.telemetryValue':
    'Nichts verlässt dieses Gerät — es gibt kein Tracking, das man abschalten müsste',
  'privacy.network.hint':
    'Die App warnt vor jeder Internetaktion. Sie lädt einzig KI-Modelle, die KI-Engine, die ' +
    'optionalen Wissenspaket-Werkzeuge und die optionalen Texterkennungs-Dateien (OCR) ' +
    'herunter — jeweils erst nach deiner Bestätigung ' +
    'und jeweils vor der Nutzung geprüft. Das ist standardmäßig an und über den ' +
    'Allgemein-Tab abschaltbar. Eine Laufwerksrichtlinie kann das komplett deaktivieren. Die ' +
    'lokale API weiter unten ist eine getrennte, freiwillige Funktion, die nie ins Internet geht.',
  'privacy.data.title': 'Wo deine Daten liegen',
  'privacy.data.driveRoot': 'Laufwerksstamm',
  'privacy.data.driveRoot@computer': 'Datenordner',
  'privacy.data.workspace': 'Arbeitsbereich',
  'privacy.data.models': 'Modelle',
  'privacy.data.logs': 'Logs',
  'privacy.data.loading': 'Pfade werden geladen…',
  'privacy.data.hint':
    'Importierte Dokumente, extrahierter Text, Embeddings, Chat-Verläufe, erzeugte Ausgaben ' +
    'und die meisten Einstellungen liegen lokal in deinem Arbeitsbereich. Zum Löschen ' +
    'entfernst du den Arbeitsbereich-Ordner.',
  'privacy.data.place.drive': 'Deine Daten liegen auf dem Laufwerk, von dem HilbertRaum läuft.',
  'privacy.data.place.computer': 'Deine Daten liegen auf diesem Computer, in deinem Benutzerkonto.',
  'privacy.data.place.computerOtherDrive':
    'Deine Daten liegen auf diesem Computer, in deinem Benutzerkonto. Sie liegen nicht auf dem ' +
    'Laufwerk, von dem du HilbertRaum gestartet hast.',
  'privacy.data.settingsFolder':
    'Auf jedem Computer, an dem du HilbertRaum nutzt, bleibt außerdem ein Ordner mit den ' +
    'Anzeige-Einstellungen der App in deinem Benutzerkonto. Er enthält keine Chats und keine ' +
    'Dokumente.',
  'privacy.logs.title': 'Nur lokale Logs',
  'privacy.logs.hintBefore':
    'Debug- und Diagnose-Logs werden in eine rotierende Datei im Logs-Ordner oben ' +
    'geschrieben und ',
  'privacy.logs.never': 'niemals hochgeladen',
  'privacy.logs.hintAfter': '. Die Diagnose überträgt nichts von diesem Gerät.',
  'privacy.protection.title': 'Arbeitsbereich-Schutz',
  'privacy.protection.encryptedBefore': 'Dein Arbeitsbereich ist im ',
  'privacy.protection.encryptedWord': 'verschlüsselten',
  'privacy.protection.encryptedAfter': ' Modus.',
  'privacy.protection.plainBefore': 'Dein Arbeitsbereich ist im ',
  'privacy.protection.plainWord': 'unverschlüsselten Entwicklermodus',
  'privacy.protection.plainAfter':
    '. Dateien werden für schnellere Entwicklung unverschlüsselt gespeichert.',
  'privacy.protection.plainWarning':
    'Der unverschlüsselte Entwicklermodus ist nicht der Standard der Kaufversion. ' +
    'Kommerzielle Laufwerke verwenden den verschlüsselten Modus — Schlüssel aus dem ' +
    'Passwort abgeleitet, nichts unverschlüsselt gespeichert. Lege keine sensiblen ' +
    'Dokumente im unverschlüsselten Modus auf einem geteilten oder Wechsellaufwerk ab.',

  // ---- Einstellungen → Datenschutz → Karte „Lokale API“ (Local-API-Welle P4) ----
  'settings.localApi.title': 'Lokale API',
  'settings.localApi.lead':
    'Andere Programme auf diesem Computer können Text an dein KI-Modell schicken und die ' +
    'Antworten lesen. Das ist aus, bis du es einschaltest.',
  'settings.localApi.toggle': 'Anderen Apps auf diesem Computer erlauben, mein KI-Modell zu nutzen',
  'settings.localApi.hint':
    'Die Verbindung verlässt diesen Computer nie — es wird nichts ins Internet gesendet.',
  'settings.localApi.policyOff': 'Durch die Richtlinie deines Laufwerks deaktiviert.',
  'settings.localApi.confirm.title': 'Anderen Apps erlauben, dein Modell zu nutzen?',
  'settings.localApi.confirm.what':
    'Andere Programme auf diesem Computer können dann Text an dein KI-Modell schicken und ' +
    'dessen Antworten lesen.',
  'settings.localApi.confirm.boundary':
    'Diese Programme sehen deine Dokumente, Dateien und Unterhaltungen nicht, und über ' +
    'HilbertRaum verlässt nichts diesen Computer. HilbertRaum kann aber nicht steuern, was ein ' +
    'verbundenes Programm mit den erhaltenen Antworten macht — prüfe vor dem Verbinden, ob eine ' +
    'App ihre Daten speichert oder synchronisiert.',
  'settings.localApi.confirm.persists': 'Das bleibt an, bis du es ausschaltest.',
  'settings.localApi.confirm.neverStored':
    'Anfragen anderer Apps werden beantwortet und danach vergessen — sie landen weder im ' +
    'Chatverlauf noch in den Protokollen.',
  'settings.localApi.confirm.ack': 'Ich habe verstanden, was andere Apps dann tun können.',
  'settings.localApi.confirm.cta': 'Einschalten',
  'settings.localApi.connect.title': 'Andere App verbinden',
  'settings.localApi.connect.hint':
    'Füge diese beiden Werte in die App ein, die du verbinden willst. Die meisten Apps nennen ' +
    'sie „Base URL“ und „API-Key“.',
  'settings.localApi.connect.address': 'Serveradresse',
  'settings.localApi.connect.key': 'Zugangsschlüssel',
  'settings.localApi.connect.copy': 'Kopieren',
  'settings.localApi.connect.copyAddressAria': 'Serveradresse kopieren',
  'settings.localApi.connect.copyKeyAria': 'Zugangsschlüssel kopieren',
  'settings.localApi.connect.copiedAddress': 'Serveradresse kopiert.',
  'settings.localApi.connect.copiedKey':
    'Kopiert — wird in einer Minute automatisch geleert. Der Zwischenablageverlauf oder die ' +
    'Synchronisierung von Windows kann trotzdem Kopien behalten.',
  'settings.localApi.connect.copyFailed': 'Kopieren nicht möglich. Bitte erneut versuchen.',
  'settings.localApi.connect.noKey':
    'Solange kein Schlüssel verlangt wird, brauchst du keinen Zugangsschlüssel.',
  'settings.localApi.model.running': 'Ein Modell läuft — andere Apps bekommen Antworten.',
  'settings.localApi.model.stopped':
    'Es läuft kein Modell — andere Apps bekommen eine Fehlermeldung, bis du eines startest.',
  'settings.localApi.status.port': 'Erreichbar über Port {port}.',
  'settings.localApi.status.served.one': '{count} Anfrage bisher beantwortet.',
  'settings.localApi.status.served.other': '{count} Anfragen bisher beantwortet.',
  'settings.localApi.status.off': 'Läuft nicht.',
  'settings.localApi.busyWarning':
    'Gerade nutzt eine App dein Modell. Wenn du gleichzeitig hier chattest, wird beides ' +
    'langsamer — dein eigener Chat hat immer Vorrang.',
  'settings.localApi.preemptedWarning':
    'Deine eigene Nutzung von HilbertRaum hat gerade die Anfrage einer App unterbrochen. Die ' +
    'App kann es einfach erneut versuchen.',
  'settings.localApi.token.toggle': 'Zugangsschlüssel verlangen',
  'settings.localApi.token.hint': 'Empfohlen: eingeschaltet lassen.',
  'settings.localApi.token.confirm.title': 'Zugangsschlüssel ausschalten?',
  'settings.localApi.token.confirm.body':
    'Ohne Zugangsschlüssel kann jedes Programm auf diesem Computer dein KI-Modell ungefragt ' +
    'nutzen. Lass ihn an, außer eine App kann wirklich keinen Schlüssel eingeben.',
  'settings.localApi.token.confirm.cta': 'Ausschalten',
  'settings.localApi.token.regenerate': 'Neuen Schlüssel erstellen',
  'settings.localApi.token.regenerate.title': 'Neuen Zugangsschlüssel erstellen?',
  'settings.localApi.token.regenerate.body':
    'Apps mit dem alten Schlüssel funktionieren nicht mehr, bis du den neuen Schlüssel dort ' +
    'einfügst.',
  'settings.localApi.token.regenerate.cta': 'Neuen Schlüssel erstellen',
  'settings.localApi.token.regenerated': 'Neuer Zugangsschlüssel erstellt.',
  'settings.localApi.token.regenerateFailed':
    'Neuer Schlüssel konnte nicht erstellt werden. Bitte erneut versuchen.',
  'settings.localApi.port.label': 'Portnummer',
  'settings.localApi.port.hint':
    'Ändere das nur, wenn ein anderes Programm diese Nummer schon benutzt. Zwischen 1024 und ' +
    '65535.',
  'settings.localApi.error.portInUse':
    'Ein anderes Programm auf diesem Computer benutzt diese Nummer bereits — das kann auch ' +
    'bedeuten, dass sich ein anderes Programm als HilbertRaum ausgibt. Füge deinen ' +
    'Zugangsschlüssel deshalb nirgends ein, bevor das geklärt ist. Ändere die Nummer (zum ' +
    'Beispiel {suggestion}) und schalte wieder ein; war eine App schon verbunden, trage dort ' +
    'auch die neue Serveradresse ein.',
  'settings.localApi.error.startFailed':
    'Die lokale API konnte nicht gestartet werden. Details stehen im Tab „Diagnose“.',

  // ---- Settings → Diagnostics tab ----
  'diag.localOnly': 'Nur lokale Diagnose. Nichts hiervon wird jemals hochgeladen.',
  'diag.localApi.label': 'Lokale API',
  'diag.localApi.off': 'Aus',
  'diag.localApi.running': 'An · Port {port} · {served} beantwortet, {rejected} abgelehnt',
  'diag.localApi.portInUse': 'Aus — die Portnummer ist bereits belegt',
  'diag.localApi.startFailed': 'Aus — Start nicht möglich',
  'diag.audit.runtime_started': 'Modell gestartet',
  'diag.audit.runtime_stopped': 'Modell gestoppt',
  'diag.audit.runtime_crashed': 'Modell unerwartet beendet',
  'diag.audit.runtime_fallback': 'Kompatibilitätsmodus',
  'diag.audit.model_selected': 'Modell ausgewählt',
  'diag.audit.model_verified': 'Modell-Prüfsumme geprüft',
  'diag.audit.model_download_started': 'Download gestartet',
  'diag.audit.model_download_verified': 'Download verifiziert',
  'diag.audit.model_download_failed': 'Download fehlgeschlagen',
  'diag.audit.engine_install_started': 'Download von Engine oder Werkzeugen gestartet',
  'diag.audit.engine_install_finished': 'Engine oder Werkzeuge installiert',
  'diag.audit.engine_install_failed': 'Installation von Engine oder Werkzeugen fehlgeschlagen',
  'diag.audit.engine_install_file_started': 'Installation der Engine aus einer Datei gestartet',
  'diag.audit.ocr_install_started': 'Download der OCR-Dateien gestartet',
  'diag.audit.ocr_install_finished': 'OCR-Dateien installiert',
  'diag.audit.ocr_install_failed': 'Installation der OCR-Dateien fehlgeschlagen',
  'diag.audit.document_imported': 'Dokument importiert',
  'diag.audit.document_reindexed': 'Dokument neu indexiert',
  'diag.audit.document_deleted': 'Dokument gelöscht',
  'diag.audit.document_task_completed': 'Dokumentaufgabe abgeschlossen',
  'diag.audit.document_task_failed': 'Dokumentaufgabe fehlgeschlagen',
  'diag.audit.document_exported': 'Dokument exportiert',
  'diag.audit.summary_exported': 'Zusammenfassung exportiert',
  'diag.audit.conversation_deleted': 'Unterhaltung gelöscht',
  'diag.audit.conversation_exported': 'Unterhaltung exportiert',
  'diag.audit.message_table_exported': 'Antwort-Tabelle exportiert',
  'diag.audit.code_block_exported': 'Codeblock als Datei gespeichert',
  'diag.audit.workspace_created': 'Arbeitsbereich erstellt',
  'diag.audit.workspace_unlocked': 'Arbeitsbereich entsperrt',
  'diag.audit.workspace_locked': 'Arbeitsbereich gesperrt',
  'diag.audit.workspace_unlock_failed': 'Entsperrversuch fehlgeschlagen',
  'diag.audit.workspace_lock_failed': 'Sperrversuch fehlgeschlagen (Arbeitsbereich blieb geöffnet)',
  'diag.audit.workspace_password_changed': 'Arbeitsbereich-Passwort geändert',
  'diag.audit.workspace_working_copy_lost': 'Letzte Änderungen verloren',
  'diag.audit.settings_changed': 'Einstellungen geändert',
  'diag.audit.local_api_toggled': 'Lokale API ein- oder ausgeschaltet',
  'diag.audit.policy_warning': 'Richtlinien-Hinweis',
  'diag.audit.offline_guard_violation': 'Netzwerkversuch bemerkt',
  'diag.audit.collection_created': 'Projekt erstellt',
  'diag.audit.collection_renamed': 'Projekt umbenannt',
  'diag.audit.collection_archived': 'Projektarchiv geändert',
  'diag.audit.collection_deleted': 'Projekt gelöscht',
  'diag.audit.documents_added_to_collection': 'Dokumente zu einem Bereich oder Projekt hinzugefügt',
  'diag.audit.documents_removed_from_collection': 'Dokumente aus einem Bereich oder Projekt entfernt',
  'diag.audit.document_lifecycle_changed': 'Dokumentstatus geändert',
  'diag.audit.skill_imported': 'Skill importiert',
  'diag.audit.skill_deleted': 'Skill gelöscht',
  'diag.audit.skill_enabled': 'Skill aktiviert',
  'diag.audit.skill_disabled': 'Skill deaktiviert',
  'diag.audit.skill_run_started': 'Skill-Tool gestartet',
  'diag.audit.skill_run_done': 'Skill-Tool abgeschlossen',
  'diag.audit.skill_run_failed': 'Skill-Tool fehlgeschlagen',
  'diag.audit.evidence_review_created': 'Nachweis-Prüfung erstellt',
  'diag.audit.evidence_review_ready': 'Nachweis-Prüfung als fertig markiert',
  'diag.audit.evidence_review_deleted': 'Nachweis-Prüfung gelöscht',
  'diag.audit.evidence_pack_exported': 'Nachweispaket exportiert',
  'diag.audit.knowledge_pack_added': 'Wissenspaket hinzugefügt',
  'diag.audit.knowledge_pack_removed': 'Wissenspaket entfernt',
  'diag.audit.knowledge_pack_article_saved': 'Wissenspaket-Artikel als Dokument gespeichert',
  'diag.audit.update_staged': 'Update vorbereitet',
  'diag.audit.update_applied': 'Update installiert',
  'diag.audit.update_rolled_back': 'Vorherige Version wiederhergestellt',
  'diag.accel.gpuFallbackName': 'Grafikkarte',
  'diag.accel.gpu': '{name} (GPU)',
  'diag.accel.mock': 'Eingebauter Demo-Modus',
  // #530: the technical detail (library name, exit code) is shown here only (guidelines §7).
  'diag.app.engine': 'KI-Engine',
  'diag.app.voiceEngine': 'Sprach-Engine',
  'diag.engine.cannotRun': 'Kann nicht laufen — {reason}',
  'diag.engine.reason.libraryMissing': 'eine Systembibliothek fehlt',
  'diag.engine.reason.systemTooOld': 'das System ist zu alt',
  'diag.engine.reason.filesDamaged': 'Engine-Dateien fehlen oder sind beschädigt',
  'diag.engine.reason.filesDamagedAfterInstall': 'Engine-Dateien direkt nach einer frischen Installation als beschädigt gemeldet',
  'diag.engine.reason.vcRuntimeMissing': 'Visual-C++-Laufzeit fehlt',
  'diag.engine.reason.blocked': 'von der Windows-Sicherheit blockiert',
  'diag.engine.reason.processorUnsupported': 'der Prozessor hat kein AVX2',
  'diag.accel.cpu': 'CPU',
  'diag.accel.gpuAvailable': '{name} (GPU verfügbar)',
  'diag.app.title': 'App & Laufzeit',
  'diag.app.version': 'App-Version',
  'diag.app.driveVersion': 'Auf dem Laufwerk vermerkte Version',
  'diag.app.driveVersionNone': 'nicht vermerkt',
  'diag.app.stagedUpdate': 'Vorbereitetes Update',
  'diag.app.stagedUpdateNone': 'keines',
  'diag.app.stagedUpdateInProgress': 'Update noch nicht abgeschlossen',
  'diag.app.lastUpdate': 'Letzter Update-Versuch',
  'diag.app.unknown': 'unbekannt',
  'diag.app.selectedModel': 'Ausgewähltes Modell',
  'diag.app.noneSelected': 'keins ausgewählt',
  'diag.app.profile': 'Hardware-Profil',
  'diag.app.runtime': 'Laufzeit',
  'diag.app.unknownModel': 'unbekanntes Modell',
  'diag.app.onPort': ' auf 127.0.0.1:{port}',
  'diag.app.healthy': 'in Ordnung',
  'diag.app.unhealthy': 'gestört',
  'diag.app.runtimeRunning': 'Läuft — {model}{onPort} ({health})',
  'diag.app.stopped': 'Gestoppt',
  'diag.app.acceleration': 'Beschleunigung',
  'diag.app.runtimeBuild': 'Laufzeit-Build',
  'diag.app.noInstallMarker': 'kein Installations-Marker (manuell bestücktes Laufwerk)',
  // #516: Engines auf dem Laufwerk, die nicht der Version dieser App entsprechen. Die Namen bleiben technisch.
  'diag.app.engineVersions': 'Engine-Versionen',
  'diag.engineVersion.older': '{engine} {installed}, diese App erwartet {pinned}',
  'diag.engineVersion.newer': '{engine} {installed}, neuer als von dieser App erwartet ({pinned})',
  'diag.engineVersion.unknown': '{engine}: keine Version vermerkt, diese App erwartet {pinned}',
  'diag.engineVersion.cpuNet': '{engine} CPU-Ausweichversion',
  'diag.gpu.compat':
    'Kompatibilitätsmodus aktiv: Antworten nutzen die CPU — das funktioniert auf jedem ' +
    'Gerät.',
  'diag.gpu.tryHint':
    'Wenn du deinen Grafiktreiber aktualisiert hast, kannst du es erneut mit der ' +
    'Grafikkarte versuchen.',
  'diag.gpu.offHint':
    'Die Grafikbeschleunigung ist in den Einstellungen ausgeschaltet — schalte sie dort ' +
    'wieder ein, um die Grafikkarte zu verwenden.',
  'diag.gpu.tryAgain': 'GPU erneut versuchen',
  // CODE-27 (full-audit 2026-07-11): die Fehlerzeile des erneuten GPU-Versuchs.
  'diag.gpu.tryFailed': 'Der erneute Versuch mit der Grafikkarte hat nicht geklappt: {error}',
  'diag.refresh': 'Aktualisieren',
  // ---- Leistungs-Bildschirm (PerformanceScreen.tsx) ----
  'perf.title': 'Leistung',
  'perf.lead':
    'Wie schnell dieser Computer dein KI-Modell ausführt, gemessen auf diesem Gerät. Nichts wird irgendwohin gesendet.',
  'perf.card.title': 'Dieser Computer',
  'perf.checkedAt': 'Geprüft {when}',
  'perf.notChecked': 'Noch nicht geprüft',
  'perf.otherMachine':
    'Dieses Ergebnis wurde auf einem anderen Computer gemessen. Prüfe erneut, um diesen zu messen.',
  // Die erste Zeile des kopierten Berichts, wenn das Ergebnis NICHT von diesem Rechner stammt.
  'perf.report.otherComputer': 'Anderer Computer: {cpu}, {ram} GB RAM',
  'perf.verdict.speed': 'Führt {model} mit etwa {tps} Token pro Sekunde aus.',
  // perf.basis.* stehen im Dativ nach "zum" — sie werden nur in diesem Satz verwendet.
  'perf.verdict.noSpeed':
    '{model} passt am besten zum {basis} dieses Computers. Die Geschwindigkeit wird gemessen, sobald ein Modell gelaufen ist.',
  'perf.basis.discrete': 'Grafikspeicher',
  'perf.basis.unified': 'gemeinsamen Speicher',
  'perf.basis.cpu': 'Arbeitsspeicher',
  'perf.recommendation.atCheckTime': 'Empfohlen zum Zeitpunkt der Prüfung',
  'perf.recommendation.next': 'Empfohlen für den nächsten Start',
  'perf.recommendation.nextOnThisComputer': 'Empfohlen für den nächsten Start auf diesem Computer',
  'perf.verdict.noRecommendation': 'Noch kein Modell im Katalog passt zu diesem Computer.',
  'perf.verdict.notChecked':
    'Eine kurze Prüfung misst Arbeitsspeicher, Laufwerksgeschwindigkeit und, sobald ein Modell läuft, die Generierungsgeschwindigkeit.',
  'perf.verdict.driveFast': 'Modellstarts sind schnell.',
  'perf.verdict.driveSlow': 'Modellstarts sind langsam.',
  'perf.tile.speed': 'Geschwindigkeit',
  'perf.tile.speed.unit': 'Token / Sek.',
  'perf.tile.speed.sub': 'Gemessen mit {model} am {when}',
  'perf.tile.speed.approx': 'Ungefähr: gezählte Chunks, nicht die Laufzeit-Messung',
  // #291: das Fenster, über das eine Chunk-basierte Zahl gilt (die Laufzeit-Messung nutzt
  // `diag.bench.tokensOver`).
  'perf.tile.speed.chunks': '{chunks} Chunks',
  'perf.tile.speed.none': 'Noch nicht gemessen',
  'perf.tile.speed.noneHint': 'Starte ein Modell und prüfe dann erneut',
  'perf.tile.memory': 'Arbeitsspeicher',
  'perf.tile.memory.unit': 'GB RAM',
  'perf.tile.memory.unified': 'Gemeinsamer Speicher',
  'perf.tile.memory.unifiedSub': 'Von Prozessor und Grafikkernen gemeinsam genutzt',
  'perf.model.title': 'Dein Modell',
  'perf.model.line.one': '{model} · {size} GB auf dem Laufwerk · Kontext von {context} Token',
  'perf.model.line.other': '{model} · {size} GB auf dem Laufwerk · Kontext von {context} Token',
  'perf.model.lineNoSize.one': '{model} · Kontext von {context} Token',
  'perf.model.lineNoSize.other': '{model} · Kontext von {context} Token',
  'perf.model.none': 'Noch kein Modell ausgewählt. Wähle eines auf dem KI-Modell-Bildschirm.',
  'perf.model.need': 'Belegt {need} GB mit diesem Kontext.',
  'perf.model.needEstimate':
    'Braucht mindestens {need} GB für die Gewichte, plus den Kontext-Cache, den der erste Start misst.',
  'perf.model.gpu': 'Passt in den Grafikspeicher ({budget} GB): alle {layers} Schichten auf der GPU.',
  'perf.model.gpuEstimate': 'Sollte in den Grafikspeicher passen ({budget} GB).',
  'perf.model.partial':
    'Der Grafikspeicher fasst {budget} GB: {gpuLayers} von {layers} Schichten auf der GPU, etwa {spill} GB laufen aus dem RAM. Antworten langsamer.',
  // `{margin}` ist `FIT_TARGET_MARGIN_MB` in GB (shared/performance-rules.ts), nie ein
  // Literal — PR #303 Audit DR4.
  'perf.model.partialFree':
    '{gpuLayers} von {layers} Schichten auf der GPU, etwa {spill} GB laufen aus dem RAM: Beim Start des Modells waren nur {free} GB der {budget} GB der Karte frei, und die Laufzeit hält {margin} GB Sicherheitsreserve. Antworten langsamer. Starte das Modell neu, sobald die Karte frei ist.',
  'perf.model.partialMargin':
    '{gpuLayers} von {layers} Schichten auf der GPU, etwa {spill} GB laufen aus dem RAM. Die Karte war frei ({free} von {budget} GB), aber die Laufzeit reserviert zusätzlich {working} GB Arbeitspuffer und {margin} GB Sicherheitsreserve und verschiebt ganze Schichten von der Karte, wenn die Summe knapp wird. Antworten langsamer.',
  'perf.model.partialMarginNoWorking':
    '{gpuLayers} von {layers} Schichten auf der GPU, etwa {spill} GB laufen aus dem RAM. Die Karte war frei ({free} von {budget} GB), aber die Laufzeit reserviert zusätzlich Arbeitspuffer und {margin} GB Sicherheitsreserve und verschiebt ganze Schichten von der Karte, wenn die Summe knapp wird. Antworten langsamer.',
  'perf.model.partialEstimate':
    'Der Grafikspeicher fasst {budget} GB: etwa {spill} GB werden aus dem RAM laufen. Antworten langsamer.',
  'perf.model.cpu': 'Läuft auf dem Prozessor aus dem RAM ({budget} GB).',
  'perf.model.cpuEstimate': 'Wird auf dem Prozessor aus dem RAM laufen ({budget} GB).',
  'perf.model.unified': 'Passt in den gemeinsamen Speicher ({ram} GB, bis zu {budget} GB für das Modell verfügbar).',
  'perf.model.unifiedEstimate': 'Sollte in den gemeinsamen Speicher passen ({ram} GB, bis zu {budget} GB für das Modell verfügbar).',
  'perf.model.tooLarge': 'Zu groß für diesen Computer ({budget} GB verfügbar). Wähle ein kleineres Modell.',
  // Schätzung: nennt den Computer, auf dem gemessen wird (PR #303 Audit L8).
  'perf.model.unknown': 'Wo das Modell landet, wird beim ersten Start auf diesem Computer gemessen.',
  // Ein Start wurde beobachtet, das Log sagte aber nichts (Owner-Entscheidung (c)).
  'perf.model.unknownObserved': 'Die Laufzeit hat nicht gemeldet, wo das Modell gelandet ist.',
  // Ein Datensatz pro Modell liegt auf dem LAUFWERK, nicht auf dem Computer.
  'perf.model.perDrive':
    'Das Laufwerk behält einen Datensatz pro Modell, ein Start auf einem anderen Computer ersetzt also den hier gemessenen.',
  'perf.model.measuredOther.one':
    'Früher mit einem Kontext von {context} Token am {when} gemessen; die Schätzung oben gilt für die aktuellen Einstellungen.',
  'perf.model.measuredOther.other':
    'Früher mit einem Kontext von {context} Token am {when} gemessen; die Schätzung oben gilt für die aktuellen Einstellungen.',
  'perf.model.runningOnCard': 'Läuft gerade auf der Grafikkarte.',
  'perf.model.choose': 'Kleineres Modell wählen',
  'perf.models.title': 'Modelle auf diesem Computer',
  'perf.models.hint':
    'Chat und Übersetzung teilen sich die Grafikkarte. Bilder, Dokumentsuche und Sprache laufen absichtlich auf dem Prozessor, sie kosten also RAM, keinen Grafikspeicher.',
  'perf.role.chat': 'Chat',
  'perf.role.translation': 'Übersetzung',
  'perf.role.vision': 'Bilder',
  'perf.role.reranker': 'Dokumentsuche (Ranking)',
  'perf.role.embeddings': 'Dokumentsuche (Index)',
  'perf.role.transcriber': 'Sprache',
  'perf.models.row': '{model} · {size} GB',
  'perf.models.rowNoSize': '{model}',
  'perf.models.none': 'Kein Modell dafür installiert.',
  'perf.models.device.gpu': 'Grafikkarte',
  'perf.models.device.cpu': 'Prozessor, absichtlich',
  'perf.models.device.processor': 'Prozessor',
  'perf.models.loaded': 'jetzt geladen',
  'perf.models.notLoaded': 'nicht geladen',
  'perf.models.notOnDrive': 'nicht installiert',
  'perf.models.damaged': 'Dateiprüfung nicht bestanden',
  'perf.models.noChecksum': 'keine Prüfsumme hinterlegt',
  'perf.models.lifetime.session': 'bleibt geladen',
  'perf.models.lifetime.idle': 'wird bei Leerlauf entladen',
  'perf.models.lifetime.per-use': 'läuft nur während der Arbeit',
  'perf.models.split': '{gpuLayers} von {layers} Schichten auf der Karte',
  'perf.models.card': 'Grafikkarte: Chat {chat} GB + Übersetzung {translation} GB, von {vram} GB.',
  'perf.models.cardChat': 'Grafikkarte: Chat {chat} GB, von {vram} GB.',
  'perf.models.cardReranker': 'Grafikkarte: Ranking {reranker} GB, von {vram} GB.',
  'perf.models.cardBoth':
    'Beide sind gerade auf der Karte. Das später gestartete bekam den Rest und läuft langsamer; stoppe und starte es, sobald das andere entladen ist.',
  'perf.models.ram': 'Alles gleichzeitig geladen braucht etwa {sum} GB von {ram} GB RAM.',
  'perf.models.memory': 'Alles gleichzeitig geladen braucht etwa {sum} GB von den {budget} GB gemeinsamem Speicher, die Modellen zur Verfügung stehen.',
  'perf.models.ramTooMuch': 'Zu viel auf einmal',
  'perf.models.ramOk': 'Passt',
  'perf.place.gpu': 'Auf der GPU',
  'perf.place.partial': 'Teils auf der GPU',
  'perf.place.cpu': 'Auf dem Prozessor',
  'perf.place.tooLarge': 'Zu groß',
  'perf.place.unknown': 'Nicht gemessen',
  'perf.tile.graphics': 'Grafikspeicher',
  'perf.tile.graphics.unit': 'GB VRAM',
  'perf.tile.graphics.none': 'Keine nutzbare Grafikkarte. Modelle laufen auf dem Prozessor.',
  // #530: an engine the OS refused never enumerated anything — no "no graphics card" verdict.
  'perf.tile.graphics.engine': 'Die KI-Engine kann auf diesem Computer nicht laufen, deshalb ließ sich die Grafikkarte nicht prüfen.',
  'perf.tile.graphics.off': 'Grafikbeschleunigung ist aus. Modelle laufen auf dem Prozessor.',
  'perf.tile.graphics.small': 'Unter {min} GB: Modelle laufen auf dem Prozessor.',
  'perf.tile.graphics.integrated': 'Integriert, gemeinsamer Speicher: Modelle laufen auf dem Prozessor.',
  'perf.tile.graphics.unitShared': 'GB gemeinsam',
  'perf.tile.graphics.notRecorded': 'Diese Prüfung hat die Grafikkarte nicht erfasst.',
  'perf.rating.usable': 'Nutzbar',
  'perf.rating.small': 'Klein',
  'perf.rating.integrated': 'Integriert',
  'perf.rating.notRecorded': 'Nicht erfasst',
  'perf.rating.none': 'Keine',
  // #530: die Grafikkarte ließ sich nicht prüfen (die Engine, die die Prüfung startet, wurde abgewiesen).
  'perf.rating.unknown': 'Unbekannt',
  'perf.others.subGpu': '{cpu}, {ram} GB RAM, {vram} GB VRAM · {when}',
  'perf.tile.drive': 'Laufwerk',
  'perf.tile.drive.unit': 'MB/s lesen',
  'perf.tile.drive.load': 'Aus einem Modellstart am {when}, {gb} GB gelesen',
  'perf.tile.drive.hash': 'Aus einer Dateiprüfung am {when}, {gb} GB gelesen',
  'perf.tile.drive.none': 'Noch nicht gemessen',
  // N4: eine vollständige Dateiprüfung misst sie ebenfalls.
  'perf.tile.drive.noneHint': 'Wird beim ersten Modellstart oder bei der ersten Dateiprüfung gemessen',
  'perf.rating.good': 'Gut',
  'perf.rating.slow': 'Langsam',
  'perf.rating.fast': 'Schnell',
  'perf.rating.pending': 'Ausstehend',
  'perf.rating.approx': 'Ungefähr',
  'perf.rating.slowDrive': 'Langsames Laufwerk',
  'perf.profile.TINY': 'Klein',
  'perf.profile.LITE': 'Leicht',
  'perf.profile.BALANCED': 'Ausgewogen',
  'perf.profile.PRO': 'Pro',
  'perf.profile.UNKNOWN': 'Unbekannt',
  'perf.check': 'Diesen Computer prüfen',
  'perf.checkAgain': 'Erneut prüfen',
  'perf.running': 'Läuft…',
  'perf.startAndMeasure': '{model} starten und messen',
  'perf.contextSize': 'Kontextgröße ändern',
  'perf.copy': 'Bericht kopieren',
  'perf.autoNote': 'Läuft auf jedem Computer beim ersten Mal von selbst.',
  'perf.failed': 'Prüfung fehlgeschlagen: {error}',
  'perf.loadFailed': 'Die aktuellen Werte konnten nicht gelesen werden: {error}',
  'perf.retry': 'Erneut versuchen',
  'perf.step.system': 'Hardware erkannt',
  // N5: die Kachel daneben zeigt „MB/s lesen“ — der Schritt darf nicht „Schreiben“ heißen.
  'perf.step.drive': 'Laufwerksgeschwindigkeit',
  'perf.step.speed': 'Generierungsgeschwindigkeit mit {model}',
  'perf.step.speedSkipped': 'Generierungsgeschwindigkeit (kein Modell läuft, übersprungen)',
  'perf.step.hint': 'Etwa eine halbe Minute. Du kannst die App weiter benutzen.',
  // #438: eine von der App selbst gestartete Prüfung sendet ihre Schritte an niemanden — statt
  // einer auf Schritt 1 eingefrorenen Liste diese eine Zeile, in derselben Live-Region.
  'perf.running.background': 'Dieser Computer wird im Hintergrund geprüft.',
  // #437: der Schrittzustand steckt jetzt im Text, nicht nur in der CSS-Klasse.
  'perf.step.state.done': '{step}: fertig',
  'perf.step.state.active': '{step}: läuft',
  'perf.step.state.todo': '{step}: wartet',
  'perf.observed.title': 'Während der Arbeit beobachtet',
  // Die Zeilen sind Sitzungs-Latches, die Lese-Messwerte dahinter werden aber zusätzlich in den
  // Benchmark-Datensätzen gespeichert (Laufwerkskachel oben) — L8.
  'perf.observed.hint':
    'Echte Werte aus dem normalen Gebrauch, kein Test-Prompt. Diese Zeilen gelten für diese Sitzung; die gezeigten Lesegeschwindigkeiten werden zusätzlich bei den Laufwerkswerten oben gespeichert.',
  'perf.observed.none': 'In dieser Sitzung noch nichts beobachtet. Frag das Modell etwas oder starte es.',
  'perf.observed.answer': 'Letzte Antwort: {tps} Token / Sek., erstes Token nach {ttft} s',
  'perf.observed.answerSub': '{model}, {when}, {tokens} Token',
  'perf.observed.load': 'Modellstart: {seconds} s',
  'perf.observed.loadSub': '{model}, {gb} GB mit {mbps} MB/s gelesen',
  'perf.observed.check': 'Dateiprüfung: {seconds} s',
  'perf.observed.checkSub': 'Vollständige Dateiprüfung von {model} am {when}, {gb} GB gelesen',
  'perf.observed.oncePerModel': 'Einmal pro Modell',
  'perf.others.title': 'Andere Computer, an denen dieses Laufwerk benutzt wurde',
  'perf.others.hint':
    'Jeder Computer behält sein eigenes Ergebnis, damit das empfohlene Modell zum Gerät passt, nicht zum Laufwerk.',
  'perf.others.none': 'Noch keine. Schließe das Laufwerk an einen anderen Computer an, und es prüft sich selbst.',
  'perf.others.row': '{tps} Token / Sek. mit {model}',
  'perf.others.rowNoSpeed': '{model} empfohlen, Geschwindigkeit nicht gemessen',
  'perf.others.sub': '{cpu}, {ram} GB RAM · {when}',
  // §5 item 22 (d): Dauer der Lesemessung in der Zeile eines anderen Computers. ZWEI Schlüssel —
  // eine `checksum`-Messung ist eine vollständige Dateiprüfung, kein Modellstart.
  'perf.others.load': 'Modellstart {seconds} s',
  'perf.others.check': 'Dateiprüfung {seconds} s',
  'perf.footer': 'Der vollständige technische Bericht mit allen Rohwerten bleibt unter Einstellungen, Diagnose.',
  'perf.footerLink': 'Diagnose öffnen',
  'perf.unknownModel': 'dem geladenen Modell',
  'perf.unknownCpu': 'Unbekannte CPU',
  'diag.bench.title': 'Hardware-Benchmark',
  // §5 item 22 (b) (2026-09-08): Diese Karte zeigt die Rohwerte für eine Support-Nachricht; die
  // Antwort und die Aktion liegen im Leistungs-Bildschirm.
  'diag.bench.hint':
    'Die Rohwerte der letzten Prüfung auf diesem Computer, für eine Support-Nachricht. Der ' +
    'Leistungs-Bildschirm erklärt, was sie bedeuten, und führt eine neue Prüfung aus. Alles ' +
    'wird offline gemessen — keine Daten verlassen dein Gerät.',
  'diag.bench.empty':
    'Auf diesem Computer wurde noch keine Prüfung ausgeführt. Öffne den Leistungs-Bildschirm, ' +
    'um eine zu starten.',
  // `diag.bench.profile` / `.noMatch` bleiben in Gebrauch — der Kopier-Bericht des
  // Leistungs-Bildschirms nutzt beide.
  'diag.bench.profile': 'Zugewiesenes Profil',
  'diag.bench.noMatch': 'Kein passendes Modell',
  'diag.bench.ram': 'RAM',
  'diag.bench.cpu': 'CPU',
  // Ein Pluralpaar, damit ein Ein-Kern-Rechner „(1 Kern)“ liest (UI-languages owner call D-11 (a)).
  'diag.bench.cores.one': ' ({count} Kern)',
  'diag.bench.cores.other': ' ({count} Kerne)',
  'diag.bench.osArch': 'OS / Architektur',
  'diag.bench.gpu': 'GPU',
  'diag.bench.notDetected': 'nicht erkannt',
  // #108 (F-35-Auflösung): die Seitencache-Lesezahl der Sonde wird nicht mehr angezeigt —
  // diese Zeile zeigt die ehrliche effektive Lesegeschwindigkeit, gemessen an echten
  // Multi-GB-Lesevorgängen (Modellstart oder vollständige Dateiprüfung).
  'diag.bench.effectiveRead': 'Gemessene Lesegeschwindigkeit',
  'diag.bench.effectiveReadNone': 'noch nicht gemessen — der Start eines Modells misst sie',
  'diag.bench.effectiveReadLoad': 'aus einem Modellstart am {when}, {gb} GB gelesen',
  'diag.bench.effectiveReadHash': 'aus einer Dateiprüfung am {when}, {gb} GB gelesen',
  'diag.bench.driveWrite': 'Laufwerk schreiben',
  'diag.bench.notMeasured': 'nicht gemessen',
  // RD-3-Glossar: „Token", nicht „Tokens" — steht auf Diagnose direkt neben
  // models.tech.contextValue („{count} Token") (CODE-43).
  'diag.bench.tokens': 'Decodier-Geschwindigkeit (Token / Sek.)',
  'diag.bench.tokensNotMeasured': 'nicht gemessen (starte zuerst ein Modell)',
  'diag.bench.tokensModel': 'gemessen mit dem geladenen Modell {model}',
  // #291: das Decodier-Fenster, über das die Laufzeit-Messung gilt.
  'diag.bench.tokensOver': 'über {tokens} Token',
  // #291: der Chunk-Zähl-Notweg (und jedes Ergebnis, das vor der Basis-Angabe gespeichert wurde).
  'diag.bench.tokensApprox': 'ungefähr – gezählte Chunks, nicht die Laufzeit-Messung',
  'diag.bench.lastRun': 'Letzter Lauf',
  'diag.system.title': 'System',
  'diag.system.osPlatform': 'OS / Plattform',
  'diag.system.freeSpace': 'Freier Speicher',
  // #122: der Platzbedarf von workspace/images/ — sichtbar dort, wo Speicher berichtet wird.
  'diag.system.imagesSize': 'Größe des Bildverlaufs',
  'diag.system.loadFailed':
    'Systemdetails konnten noch nicht geladen werden. Öffne den Tab noch einmal.',
  'diag.paths.title': 'Pfade',
  'diag.paths.prepared': 'Laufwerk für HilbertRaum eingerichtet',
  'diag.paths.yes': 'Ja',
  'diag.paths.noFallback': 'Nein. Deine Daten liegen im App-Daten-Ordner dieses Computers.',
  'diag.paths.noStartFolder':
    'Nein. Deine Daten liegen in dem Ordner, in dem die Startdatei liegt.',
  'diag.paths.startedFrom': 'Gestartet aus',
  'diag.paths.writable': 'Beschreibbar',
  'diag.paths.no': 'Nein',
  'diag.paths.loadFailed':
    'Ordner- und Arbeitsbereich-Details konnten noch nicht geladen werden. Öffne den Tab noch ' +
    'einmal.',
  'diag.activity.title': 'Aktivität',
  'diag.activity.hint':
    'Eine lokale Aufzeichnung dessen, was die App getan hat — Modell-Starts, Downloads, ' +
    'Dokument-Importe, Arbeitsbereich-Ereignisse. Sie bleibt in deinem Arbeitsbereich ' +
    '(verschlüsselt, wenn er es ist) und wird nie hochgeladen. Sie enthält nie Chat-Text ' +
    'oder Dokumentinhalte.',
  'diag.activity.show': 'Aktivität anzeigen',
  'diag.activity.hide': 'Aktivität ausblenden',
  'diag.activity.export': 'In Datei exportieren…',
  'diag.activity.savedTo': 'Aktivitätslog gespeichert unter {path}',
  'diag.activity.filterShow': 'Anzeigen',
  'diag.activity.filterAll': 'Alle Aktivitäten',
  'diag.activity.loading': 'Wird geladen…',
  'diag.activity.empty':
    'Noch nichts aufgezeichnet — Aktivität erscheint hier, während du die App verwendest.',
  'diag.activity.earlier': 'Frühere Aktivität anzeigen',
  'diag.logs.title': 'Aktuelle Logs',
  'diag.logs.hintBefore': 'Das Ende von ',
  'diag.logs.hintAfter':
    ' auf diesem Gerät. Logs bleiben lokal und werden nie hochgeladen; sie enthalten ' +
    'keine Dokumentinhalte und keinen Chat-Text.',
  'diag.logs.show': 'Logs anzeigen',
  'diag.logs.hide': 'Logs ausblenden',
  'diag.logs.empty': '(Log ist leer)',
  'diag.logs.save': 'In Datei speichern…',
  'diag.logs.savedTo': 'Logs gespeichert unter {path}',
  // Kopieren der Diagnose-Karten (Details an den Support weitergeben).
  'diag.copy': 'Kopieren',
  'diag.copyTitle': 'Diese Details in die Zwischenablage kopieren',
  'diag.copied': 'In die Zwischenablage kopiert',
  'diag.copyFailed': 'Kopieren in die Zwischenablage nicht möglich',

  // ---- Shared components' built-in copy ----
  'common.dismiss': 'Ausblenden',
  'common.close': 'Schließen',
  'common.cancel': 'Abbrechen',
  'common.remove': 'Entfernen',
  'common.apply': 'Übernehmen',
  'common.labelValue': '{label}: {value}',
  'common.percent': '{pct}\u00A0%',
  'common.newerVersionText':
    'Dieser Text stammt aus einer neueren Version von HilbertRaum, und diese Version kann ihn nicht ' +
    'anzeigen.',
  'indicator.offline': 'Lokal · Offline',
  'indicator.online': 'Lokal · Downloads erlaubt',
  'indicator.offlineDetail':
    'Alles bleibt auf diesem Laufwerk. Es wird keine Internetverbindung verwendet.',
  'indicator.offlineDetail@computer':
    'Alles bleibt auf diesem Computer. Es wird keine Internetverbindung verwendet.',
  'indicator.onlineDetail': 'Downloads erlaubt — Chats und Dokumente bleiben lokal.',
  // Kurzlabels für die Anzeige am Fuß der App-Leiste (§12.1 #2) — die volle „Lokal · …"-Form
  // ist zu breit für die 100px-Leiste; die Leiste zeigt nur den effektiven Zustand
  // (Symbol + ein Wort), die volle Beruhigung steht im Tooltip.
  'indicator.short.offline': 'Offline',
  'indicator.short.online': 'Downloads an',
  'indicator.withLocalApi': '{state} · API an',
  'indicator.localApiDetail':
    'Andere Apps auf diesem Computer können dein Modell nutzen. Nichts verlässt diesen Computer.',

  // ---- Shared password copy ----
  'password.mismatch': 'Die Passwörter stimmen nicht überein.',
  'password.show': 'Passwort anzeigen',
  'password.hide': 'Passwort verbergen',
  'password.strength.tooShort': 'Zu kurz',
  'password.strength.weak': 'Schwach',
  'password.strength.okay': 'Okay',
  'password.strength.strong': 'Stark',
  'password.strength.veryStrong': 'Sehr stark',
  'password.strength.minHint': 'Verwende mindestens {min} Zeichen.',
  'password.strength.longerHint':
    'Länger ist stärker — 12 oder mehr Zeichen oder ein paar zusammenhanglose Wörter ' +
    'funktionieren gut.',

  // ---- Workspace gate ----
  'gate.passwordPlaceholder': 'Passwort',
  'gate.unlock.title': 'Arbeitsbereich entsperren',
  'gate.unlock.hint':
    'Gib dein Passwort ein, um den Arbeitsbereich dieses Laufwerks zu öffnen. Alles bleibt ' +
    'auf diesem Laufwerk.',
  'gate.unlock.hint@computer':
    'Gib dein Passwort ein, um den Arbeitsbereich auf diesem Computer zu öffnen. Alles bleibt ' +
    'auf diesem Computer.',
  'gate.unlock.submit': 'Entsperren',
  'gate.unlock.submitBusy': 'Wird entsperrt…',
  'gate.unlock.workingCopyLost':
    'Die Arbeitsdatei des Arbeitsbereichs auf dem Laufwerk wurde entfernt oder beschädigt. Dein ' +
    'Arbeitsbereich bleibt so erhalten, wie er beim letzten Sperren oder Schließen der App war; ' +
    'Änderungen seitdem sind verloren.',
  'gate.unlock.workingCopyLost@computer':
    'Die Arbeitsdatei des Arbeitsbereichs auf diesem Computer wurde entfernt oder beschädigt. ' +
    'Dein Arbeitsbereich bleibt so erhalten, wie er beim letzten Sperren oder Schließen der App ' +
    'war; Änderungen seitdem sind verloren.',
  'gate.unlock.sessionNotClosed':
    'HilbertRaum hat deinen Arbeitsbereich beim letzten Schließen nicht gesperrt, zum Beispiel weil ' +
    'das Laufwerk entfernt wurde, der Computer keinen Strom mehr hatte oder die App zwangsweise ' +
    'beendet wurde. Dein Arbeitsbereich öffnet sich so, wie er beim letzten Sperren war; falls du ' +
    'seitdem etwas geändert hast, ist es verloren. Beende HilbertRaum beim nächsten Mal, bevor du ' +
    'das Laufwerk entfernst.',
  'gate.unlock.sessionNotClosed@computer':
    'HilbertRaum hat deinen Arbeitsbereich beim letzten Schließen nicht gesperrt, zum Beispiel ' +
    'weil der Computer keinen Strom mehr hatte oder die App zwangsweise beendet wurde. Dein ' +
    'Arbeitsbereich öffnet sich so, wie er beim letzten Sperren war; falls du seitdem etwas ' +
    'geändert hast, ist es verloren. Beende HilbertRaum beim nächsten Mal, bevor du den Computer ' +
    'herunterfährst oder das Laufwerk entfernst, von dem du es gestartet hast.',
  'gate.unlock.sessionNotClosedFull':
    'HilbertRaum konnte deinen Arbeitsbereich beim letzten Schließen nicht sperren, weil das ' +
    'Laufwerk voll war. Dein Arbeitsbereich öffnet sich so, wie er beim letzten Sperren war; falls ' +
    'du seitdem etwas geändert hast, ist es verloren. Stell sicher, dass auf dem Laufwerk Platz frei ' +
    'ist, bevor du weitermachst: Sonst kann auch das nächste Sperren deine Änderungen nicht ' +
    'speichern.',
  'gate.unlock.sessionNotClosedFull@computer':
    'HilbertRaum konnte deinen Arbeitsbereich beim letzten Schließen nicht sperren, weil auf ' +
    'diesem Computer kein Speicherplatz mehr frei war. Dein Arbeitsbereich öffnet sich so, wie ' +
    'er beim letzten Sperren war; falls du seitdem etwas geändert hast, ist es verloren. Stell ' +
    'sicher, dass auf diesem Computer Platz frei ist, bevor du weitermachst: Sonst kann auch das ' +
    'nächste Sperren deine Änderungen nicht speichern.',
  'gate.unlock.encryptedFileMissing':
    'Die verschlüsselte Datei des Arbeitsbereichs fehlte auf dem Laufwerk, deshalb hat HilbertRaum ' +
    'die unverschlüsselte Kopie behalten, die deine letzte Sitzung hinterlassen hat. Entsperre ' +
    'jetzt, um sie wieder zu verschlüsseln, und finde dann heraus, was die Datei entfernt hat, zum ' +
    'Beispiel ein Synchronisations- oder Aufräumprogramm.',
  'gate.unlock.encryptedFileMissing@computer':
    'Die verschlüsselte Datei des Arbeitsbereichs fehlte auf diesem Computer, deshalb hat ' +
    'HilbertRaum die unverschlüsselte Kopie behalten, die deine letzte Sitzung hinterlassen hat. ' +
    'Entsperre jetzt, um sie wieder zu verschlüsseln, und finde dann heraus, was die Datei ' +
    'entfernt hat, zum Beispiel ein Synchronisations- oder Aufräumprogramm.',
  'gate.welcome.title': 'Willkommen',
  'gate.welcome.intro':
    'Das ist dein privater KI-Arbeitsbereich. Chatte mit einem KI-Modell und stelle Fragen ' +
    'zu deinen Dokumenten — alles läuft von diesem Laufwerk.',
  'gate.welcome.intro@computer':
    'Das ist dein privater KI-Arbeitsbereich. Chatte mit einem KI-Modell und stelle Fragen zu ' +
    'deinen Dokumenten — alles läuft auf diesem Computer.',
  'gate.welcome.stays': 'Alles bleibt auf diesem Laufwerk.',
  'gate.welcome.stays@computer': 'Alles bleibt auf diesem Computer.',
  'gate.welcome.staysRest': 'Kein Internet, kein Konto, kein Tracking.',
  'gate.welcome.start': 'Los geht’s',
  'gate.finishing.title': 'Alles wird eingerichtet…',
  'gate.finishing.hint':
    'Wir schauen kurz nach, was schon auf diesem Laufwerk ist. Der erste Blick auf eine ' +
    'große KI-Modell-Datei kann ein paar Minuten dauern.',
  'gate.finishing.hint@computer':
    'Wir schauen kurz nach, was schon auf diesem Computer ist. Der erste Blick auf eine große ' +
    'KI-Modell-Datei kann ein paar Minuten dauern.',
  'gate.finishing.progress': 'KI-Modell {n} von {m} wird geprüft: {name} — {pct}\u00A0%',
  'gate.finishing.skip': 'Überspringen — direkt zur App',
  'gate.starter.title': 'Eine letzte Sache',
  'gate.starter.noModel':
    'Auf diesem Laufwerk ist noch kein KI-Modell installiert — der Chat braucht eines zum ' +
    'Antworten. Du kannst jetzt eines hinzufügen oder jederzeit später über den ' +
    'KI-Modell-Bereich.',
  'gate.starter.noModel@computer':
    'Auf diesem Computer ist noch kein KI-Modell installiert — der Chat braucht eines zum ' +
    'Antworten. Du kannst jetzt eines hinzufügen oder jederzeit später über den ' +
    'KI-Modell-Bereich.',
  'gate.starter.optional':
    'Ein Modell herunterzuladen ist optional und fragt immer zuerst nach deiner ' +
    'Bestätigung. Deine Dokumente und Chats nutzen das Internet so oder so nie.',
  'gate.starter.skip': 'Vorerst überspringen',
  'gate.starter.addDocuments': 'Dokumente hinzufügen',
  'gate.starter.chooseModel': 'Wähle dein KI-Modell',
  'gate.create.title': 'Erstelle dein Passwort',
  'gate.create.hint':
    'Dieses Passwort schützt alles in deinem Arbeitsbereich — Dokumente, Chats und ' +
    'Notizen — auf diesem Laufwerk. Es kann nicht wiederhergestellt oder zurückgesetzt ' +
    'werden — wähle also etwas, das du dir merkst.',
  'gate.create.hint@computer':
    'Dieses Passwort schützt alles in deinem Arbeitsbereich — Dokumente, Chats und Notizen — auf ' +
    'diesem Computer. Es kann nicht wiederhergestellt oder zurückgesetzt werden — wähle also ' +
    'etwas, das du dir merkst.',
  'gate.create.plaintextToggle':
    'Unverschlüsselten Entwickler-Arbeitsbereich verwenden (keine Verschlüsselung)',
  'gate.create.plaintextWarning':
    'Der unverschlüsselte Modus speichert deine Daten ohne Verschlüsselung auf diesem ' +
    'Laufwerk. Verwende ihn nur für die Entwicklung.',
  'gate.create.plaintextWarning@computer':
    'Der unverschlüsselte Modus speichert deine Daten ohne Verschlüsselung auf diesem Computer. ' +
    'Verwende ihn nur für die Entwicklung.',
  'gate.create.confirmPlaceholder': 'Passwort bestätigen',
  'gate.create.back': 'Zurück',
  'gate.create.submit': 'Arbeitsbereich erstellen',
  'gate.create.submitBusy': 'Wird erstellt…',
  'gate.error.generic': 'Etwas ist schiefgelaufen. Bitte versuch es noch einmal.',
  // #1024: der Start des Backends ist fehlgeschlagen.
  'gate.startFailed.notWritable':
    'HilbertRaum kann nicht auf dieses Laufwerk schreiben und konnte deshalb nicht starten. Prüf, ob das Laufwerk ' +
    'schreibgeschützt ist (manche USB-Sticks und SD-Karten haben einen kleinen Schreibschutzschalter) und ob du darauf ' +
    'Ordner anlegen darfst. Starte die App dann neu.',
  'gate.startFailed.notWritable@computer':
    'HilbertRaum kann nicht in seinen Datenordner auf diesem Computer schreiben und konnte ' +
    'deshalb nicht starten. Prüf, ob du im App-Daten-Ordner deines Benutzerkontos Ordner anlegen ' +
    'darfst. Starte die App dann neu.',
  'gate.startFailed.full':
    'Das Laufwerk ist voll, deshalb konnte HilbertRaum nicht starten. Gib auf dem Laufwerk Speicherplatz frei und ' +
    'starte die App dann neu.',
  'gate.startFailed.full@computer':
    'Auf diesem Computer ist kein Speicherplatz mehr frei, deshalb konnte HilbertRaum nicht ' +
    'starten. Gib Speicherplatz frei und starte die App dann neu.',
  'gate.startFailed.other':
    'Beim Start von HilbertRaum ist etwas schiefgelaufen. Prüf, ob das Laufwerk noch angeschlossen ist und ob darauf ' +
    'geschrieben werden kann, und starte die App dann neu.',
  'gate.startFailed.other@computer':
    'Beim Start von HilbertRaum ist etwas schiefgelaufen. Prüf, ob auf diesem Computer ' +
    'Speicherplatz frei ist und ob HilbertRaum in seinen Datenordner schreiben darf, und starte ' +
    'die App dann neu.',
  'gate.startFailed.help':
    'Wenn das immer wieder passiert, sieh in der Anleitung zur Fehlerbehebung im Ordner docs auf dem Laufwerk nach.',
  'gate.startFailed.help@computer':
    'Wenn das immer wieder passiert, sieh in der Anleitung zur Fehlerbehebung in der ' +
    'HilbertRaum-Dokumentation nach.',
  'gate.startFailed.code': 'Fehlercode: {code}',
  'gate.startFailed.copyDetails': 'Details für den Support kopieren',
  'gate.place.onComputer':
    'Dein Arbeitsbereich liegt in deinem Benutzerkonto auf diesem Computer, nicht auf dem ' +
    'Laufwerk, von dem du HilbertRaum gestartet hast.',
  'gate.place.onComputerNew':
    'Dein Arbeitsbereich wird in deinem Benutzerkonto auf diesem Computer gespeichert, nicht auf ' +
    'dem Laufwerk, von dem du HilbertRaum gestartet hast.',
  'gate.place.computerAlso':
    'Auf diesem Computer liegt außerdem ein eigener HilbertRaum-Arbeitsbereich. Wenn du ' +
    'HilbertRaum von diesem Laufwerk startest, öffnet es stattdessen den Arbeitsbereich des ' +
    'Laufwerks. Um den anderen zu öffnen, beende HilbertRaum zuerst, kopiere dann die App-Datei ' +
    'in einen Ordner auf diesem Computer, zum Beispiel auf den Desktop, und starte sie dort.',
  'gate.place.title': 'Wo soll HilbertRaum deine Daten speichern?',
  'gate.place.intro':
    'HilbertRaum speichert deine Chats, deine Dokumente und die KI-Modelle an einem Ort.',
  'gate.place.drive.detail':
    'In {folder}. HilbertRaum legt dort seine Ordner und Dateien an. Auf einem USB-Stick oder ' +
    'einer externen Festplatte kommen deine Daten dann mit der App an andere {system}-Computer ' +
    'mit.',
  'gate.place.drive.detailHoldsWorkspace':
    'In {folder}. In diesem Ordner liegt bereits ein HilbertRaum-Arbeitsbereich. Wenn du ihn ' +
    'wählst, öffnet HilbertRaum diesen Arbeitsbereich.',
  'gate.place.drive.label': 'Neben der App, auf diesem Laufwerk',
  'gate.place.drive.off':
    'Um deine Daten auf diesem Laufwerk zu speichern, leg die App-Datei unter dem Namen {name} ' +
    'in einen neuen, leeren Ordner auf dem Laufwerk und starte sie dort.',
  'gate.place.drive.tooSmall':
    'Auf diesem Laufwerk ist zu wenig Speicherplatz frei: {free} sind frei, HilbertRaum braucht ' +
    'mindestens {needed}.',
  'gate.place.computer.detail':
    'Auf dem Laufwerk liegt dann nur die App. Deine Daten bleiben auf diesem Computer und ' +
    'wandern nicht mit dem Laufwerk mit.',
  'gate.place.computer.label': 'In meinem Benutzerkonto auf diesem Computer',
  'gate.place.later':
    'Später lässt sich das in der App nicht mehr umstellen: HilbertRaum verschiebt keine Daten ' +
    'von einem Ort an den anderen.',
  'gate.place.working': 'Laufwerk wird eingerichtet…',
  'gate.place.error.notWritable':
    'HilbertRaum kann nicht in {folder} schreiben und kann deine Daten deshalb dort nicht ' +
    'speichern. Prüf, ob das Laufwerk schreibgeschützt ist (manche USB-Sticks und SD-Karten ' +
    'haben einen kleinen Schreibschutzschalter) und ob du dort Ordner anlegen darfst. Versuch es ' +
    'dann noch einmal oder wähle diesen Computer.',
  'gate.place.error.other':
    'Das Laufwerk konnte nicht eingerichtet werden. Versuch es noch einmal oder wähle diesen ' +
    'Computer.',
  'gate.place.done.text':
    'Das Laufwerk ist eingerichtet. Beende HilbertRaum und starte es noch einmal auf demselben ' +
    'Weg. Dann speichert es deine Daten auf diesem Laufwerk.',
  'gate.place.done.quit': 'HilbertRaum beenden',
  'gate.updates.link': 'Updates und Hilfe…',
  'gate.updates.title': 'Updates und Hilfe',
  'gate.updates.intro':
    'Hier kannst du ein Update installieren, ohne deinen Arbeitsbereich zu entsperren.',
  'updates.version.title': 'Diese Version',
  'updates.version.number': 'Version',
  'updates.version.date': 'Datum dieser Version',
  'updates.version.supportUntil': 'Sicherheitsupdates mindestens bis Ende {supportEnd}.',
  'updates.install.title': 'Update installieren',
  'updates.install.hint':
    'Diese Version sucht nicht im Internet nach Updates. Du installierst sie aus einer Datei.',
  'updates.import.button': 'Update aus Datei installieren…',
  'updates.run.checking': 'Es wird geprüft, ob sich hier ein Update installieren lässt…',
  'updates.run.choosing': 'Wähle die Update-Datei in dem Fenster aus, das sich geöffnet hat.',
  'updates.run.copying': 'Das Update wird auf dieses Laufwerk kopiert und geprüft… {pct}\u00A0%',
  'updates.run.keepWorking': 'Du kannst währenddessen weiterarbeiten.',
  'updates.run.stopping': 'Wird abgebrochen…',
  'updates.run.committing': 'Wird abgeschlossen…',
  'updates.run.cancelled': 'Abgebrochen. Es wurde nichts installiert.',
  'updates.run.busy':
    'HilbertRaum ist noch mit den Update-Dateien auf diesem Laufwerk beschäftigt. Versuch es gleich ' +
    'noch einmal.',
  'updates.run.expired':
    'Diese Bestätigung gilt nicht mehr, deshalb wurde nichts installiert. Um neu zu beginnen, wähle ' +
    '„Update aus Datei installieren…“.',
  'updates.run.failed':
    'Ein Update lässt sich gerade nicht aus einer Datei installieren. Starte HilbertRaum neu und ' +
    'versuch es dann noch einmal.',
  'updates.drive.sweeping':
    'HilbertRaum prüft gerade die Update-Dateien auf diesem Laufwerk. Bis das fertig ist, lässt sich ' +
    'kein Update installieren oder entfernen.',
  'updates.drive.folderNotReal':
    'Der Ordner „updates“ auf diesem Laufwerk ist kein normaler Ordner (sondern eine Verknüpfung ' +
    'oder eine Datei), deshalb lassen sich hier keine Updates installieren. Um das zu ändern, ' +
    'benenne ihn im Dateimanager um.',
  'updates.policy.maxVersion':
    'Deine Organisation erlaubt auf diesem Laufwerk Updates bis Version {maxVersion}.',
  'updates.staged.title': 'Vorbereitetes Update',
  'updates.staged.version': 'Version {version} von HilbertRaum',
  'updates.staged.issued': 'Datum dieses Updates: {date}',
  'updates.staged.summaryTitle': 'Über dieses Update',
  'updates.staged.discard': 'Dieses Update nicht installieren',
  'updates.staged.discardHint':
    'Damit wird das vorbereitete Update von diesem Laufwerk entfernt. Deine Update-Datei bleibt ' +
    'unverändert.',
  'updates.staged.discarded': 'Das vorbereitete Update wurde von diesem Laufwerk entfernt.',
  'updates.offer.ready.text':
    'Version {version} von HilbertRaum ist auf diesem Laufwerk vorbereitet. Um sie zu installieren, ' +
    'wähle „Neu starten und aktualisieren“.',
  'updates.offer.ready.help':
    'Bevor etwas installiert wird, prüft HilbertRaum das vorbereitete Update und sagt dir, was als ' +
    'Nächstes passiert. Wenn du dieses Update nicht möchtest, wähle „Dieses Update nicht ' +
    'installieren“: Das vorbereitete Update wird dann von diesem Laufwerk entfernt, und deine ' +
    'Update-Datei bleibt unverändert.',
  'updates.offer.ready.helpNoDiscard':
    'Bevor etwas installiert wird, prüft HilbertRaum das vorbereitete Update und sagt dir, was als ' +
    'Nächstes passiert. Wenn du dieses Update nicht möchtest, kannst du es unter Einstellungen → ' +
    'Updates (oder vor dem Entsperren unter „Updates und Hilfe“) entfernen: Wähle dort „Dieses ' +
    'Update nicht installieren“.',
  'updates.offer.ready.button': 'Neu starten und aktualisieren',
  'updates.offer.olderThanDrive.title': 'Auf diesem Laufwerk liegt eine neuere Version von HilbertRaum',
  'updates.offer.olderThanDrive.text':
    'Auf diesem Laufwerk liegt bereits Version {version} von HilbertRaum. Diese Kopie ist die ältere ' +
    'Version {runningVersion} und sollte deshalb nicht mit diesem Laufwerk verwendet werden.',
  'updates.offer.olderThanDrive.help':
    'Beende HilbertRaum und doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“.',
  'updates.offer.continue.text':
    'Auf diesem Laufwerk wurde ein Update begonnen, das noch nicht abgeschlossen ist. Um es ' +
    'abzuschließen, wähle „Update fortsetzen“.',
  'updates.offer.continue.help':
    'HilbertRaum schließt sich dann, um das Update abzuschließen, und öffnet sich von selbst wieder. ' +
    'Du kannst auch HilbertRaum beenden und auf dem Laufwerk auf „Start HilbertRaum“ doppelklicken: ' +
    'Auch das setzt das Update fort.',
  'updates.offer.continue.button': 'Update fortsetzen',
  'updates.offer.continue.stillFinish':
    'Auf diesem Laufwerk wurde bereits ein Update begonnen. Du kannst es noch abschließen.',
  'updates.arrive.title': 'So bekommst du Updates',
  'updates.arrive.listed':
    'Neue Versionen findest du unter {address}. Falls diese Seite nicht erreichbar ist: ' +
    '{releasesAddress}.',
  'updates.arrive.announce':
    'Wichtige Updates kündigen wir per E-Mail an. Wenn du dieses Laufwerk nicht direkt bei uns ' +
    'gekauft hast, melde dich unter {registration} an, um von Sicherheitsupdates zu erfahren. Dafür ' +
    'genügt eine E-Mail-Adresse.',
  'updates.notice.help': 'Was du tun kannst',
  'updates.notice.details': 'Details für den Support',
  'updates.reminder.dismiss': 'Für 6 Monate ausblenden',
  'updates.import.notAvailable.text':
    'Diese Kopie von HilbertRaum kann keine Update-Dateien installieren.',
  'updates.import.notAvailable.help':
    'Wenn du eine neuere Version möchtest, lade sie dort herunter, wo du diese Kopie bekommen hast, ' +
    'und verwende den neuen Download anstelle dieser Kopie.',
  'updates.import.tooNew.text':
    'Diese Update-Datei ist zu neu für Version {runningVersion} von HilbertRaum und lässt sich ' +
    'deshalb nicht direkt installieren.',
  'updates.import.tooNew.help':
    'Installiere zuerst ein Zwischen-Update. Die passende Update-Datei für deine Version findest du ' +
    'unter {address}/from/{runningVersion}.',
  'updates.import.damaged.text':
    'Diese Update-Datei ist beschädigt oder wurde nicht vollständig heruntergeladen, deshalb wurde ' +
    'nichts installiert. Dein Arbeitsbereich ist unverändert.',
  'updates.import.damaged.help':
    'Lade die Update-Datei noch einmal herunter. Wenn du sie von einem USB-Stick oder aus einem ' +
    'Netzwerkordner kopiert hast, kopiere sie noch einmal. Wähle dann „Update aus Datei ' +
    'installieren…“.',
  'updates.import.notGenuine.text':
    'Die Signatur dieser Datei ist ungültig. HilbertRaum kann deshalb nicht bestätigen, dass sie ein ' +
    'echtes HilbertRaum-Update ist. Es wurde nichts installiert. Dein Arbeitsbereich ist unverändert.',
  'updates.import.notGenuine.help':
    'Lösche diese Datei und lade die Update-Datei unter {address} herunter.',
  'updates.import.unknownSigner.text':
    'Version {runningVersion} von HilbertRaum kennt die Signatur dieser Update-Datei nicht, deshalb ' +
    'lässt sich die Datei nicht direkt installieren. Vielleicht ist sie für eine neuere Version von ' +
    'HilbertRaum gemacht.',
  'updates.import.unknownSigner.help':
    'Installiere zuerst das Zwischen-Update: Lade die passende Update-Datei für deine Version unter ' +
    '{address}/from/{runningVersion} herunter. Wenn du nicht sicher bist, woher diese Datei stammt, ' +
    'verwende sie nicht.',
  'updates.import.forNewerHilbertRaum.text':
    'Das ist eine HilbertRaum-Datei, aber Version {runningVersion} von HilbertRaum kann sie nicht ' +
    'verwenden. Eine neuere Version kann das vielleicht.',
  'updates.import.forNewerHilbertRaum.help':
    'Für eine neuere Version such die passende Update-Datei für deine Version unter ' +
    '{address}/from/{runningVersion}.',
  'updates.import.notAnUpdate.text':
    'Diese Datei ist keine Update-Datei für HilbertRaum, deshalb wurde nichts installiert.',
  'updates.import.notAnUpdate.help':
    'Wähle die Update-Datei für HilbertRaum: Ihr Name beginnt normalerweise mit HilbertRaum_Update. ' +
    'Um es noch einmal zu versuchen, wähle „Update aus Datei installieren…“.',
  'updates.import.wrongChannel.text':
    'Diese Update-Datei gehört nicht zu den regulären HilbertRaum-Updates (vielleicht ist es eine ' +
    'Testversion), deshalb lässt sie sich hier nicht installieren.',
  'updates.import.wrongChannel.help':
    'Lade die reguläre Update-Datei unter {address} herunter und installiere diese.',
  'updates.import.needsInBetween.text':
    'Dieses Update lässt sich auf Version {runningVersion} von HilbertRaum nicht direkt ' +
    'installieren. Es setzt Version {minUpgradeFrom} oder neuer voraus.',
  'updates.import.needsInBetween.help':
    'Installiere zuerst das Zwischen-Update und danach dieses. Die passende Update-Datei für deine ' +
    'Version findest du unter {address}/from/{runningVersion}.',
  'updates.import.sameOrOlder.text':
    'Diese Update-Datei enthält Version {version} von HilbertRaum. Das ist nicht neuer als das, was ' +
    'auf diesem Laufwerk schon vorhanden ist, deshalb gibt es nichts zu installieren. Du verwendest ' +
    'Version {runningVersion}.',
  'updates.import.sameOrOlder.help':
    'Wenn du eine neuere Version als {runningVersion} suchst, sieh unter {address} nach.',
  'updates.import.aboveMaxVersion.text':
    'Deine Organisation erlaubt auf diesem Laufwerk Updates nur bis Version {maxVersion}. Diese ' +
    'Update-Datei enthält Version {version} und lässt sich deshalb nicht installieren.',
  'updates.import.aboveMaxVersion.help':
    'Wenn du Version {version} brauchst, wende dich an deine IT-Betreuung. Sonst installiere ein ' +
    'Update bis Version {maxVersion}.',
  'updates.import.cantCheckLinuxFloor.text':
    'HilbertRaum konnte nicht prüfen, was dieses Update unter Linux voraussetzt, deshalb wurde ' +
    'nichts installiert.',
  'updates.import.cantCheckLinuxFloor.help':
    'Starte HilbertRaum neu und versuch es noch einmal. Wenn das nicht hilft, such die passende ' +
    'Update-Datei für deine Version unter {address}/from/{runningVersion}.',
  'updates.import.osTooOld.text':
    'Dieses Update braucht {required} oder neuer. Dieser Computer hat {installed}, deshalb lässt ' +
    'sich das Update auf diesem Computer nicht installieren.',
  'updates.import.osTooOld.help':
    'Du kannst Version {runningVersion} von HilbertRaum auf diesem Computer weiter verwenden. Um das ' +
    'Update zu installieren, muss zuerst das System dieses Computers aktualisiert werden. Mehr dazu ' +
    'unter {address}/from/{runningVersion}.',
  'updates.import.otherSystemFloor.text':
    'Nach diesem Update braucht HilbertRaum auf diesem Laufwerk mindestens: {systems}. Ein Computer ' +
    'mit einem älteren System kann die neue Version nicht von diesem Laufwerk starten.',
  'updates.import.otherSystemFloor.help':
    'Wenn du dieses Laufwerk auch an einem Computer mit einem älteren System verwendest, ' +
    'aktualisiere zuerst dessen System. Wenn das nicht geht, installiere dieses Update besser nicht.',
  'updates.system.win32': 'Windows-Version {version}',
  'updates.system.darwin': 'macOS {version}',
  'updates.system.linux': 'Linux mit glibc {version}',
  'updates.import.issuedInFuture.text':
    'Diese Update-Datei trägt das Datum {date}. Laut dem Datum dieses Computers liegt das in der ' +
    'Zukunft.',
  'updates.import.issuedInFuture.help':
    'Prüf Datum und Uhrzeit dieses Computers und korrigiere sie in den Einstellungen dieses ' +
    'Computers, falls sie falsch sind. Das Update wird deswegen nicht abgelehnt.',
  'updates.import.oldFile.text':
    'Diese Update-Datei ist vom {date}. Laut dem Datum dieses Computers ist das mehr als ein Jahr ' +
    'her, deshalb gibt es vielleicht ein neueres Update.',
  'updates.import.oldFile.help':
    'Sieh zuerst unter {address} nach, ob es eine neuere Update-Datei gibt. Wenn du genau diese ' +
    'Datei verwenden willst, wähle „Diese Datei trotzdem verwenden“. Wenn das Datum dieses Computers ' +
    'falsch ist, korrigiere es in den Einstellungen dieses Computers.',
  'updates.import.oldFile.confirm': 'Diese Datei trotzdem verwenden',
  'updates.import.downloadIncomplete.text':
    'Diese Update-Datei ist unvollständig: Der Download oder das Kopieren wurde vor dem Ende ' +
    'abgebrochen. Es wurde nichts installiert. Dein Arbeitsbereich ist unverändert.',
  'updates.import.downloadIncomplete.help':
    'Lade die Update-Datei noch einmal herunter und warte, bis der Download fertig ist. Wenn du sie ' +
    'von einem USB-Stick oder aus einem Netzwerkordner kopiert hast, kopiere sie noch einmal. Wähle ' +
    'dann „Update aus Datei installieren…“.',
  'updates.import.noHelper.text':
    'Diese Update-Datei enthält nicht, was für die Installation auf dem System dieses Computers ' +
    'nötig ist, deshalb wurde nichts installiert. Vielleicht ist es die Datei für ein anderes System.',
  'updates.import.noHelper.help':
    'Lade die Update-Datei für alle Systeme unter {address} herunter und wähle diese aus.',
  'updates.import.pathTooLong.text':
    'Der HilbertRaum-Ordner liegt auf diesem Laufwerk zu tief in anderen Ordnern, deshalb kann ' +
    'Windows dieses Update nicht installieren. Es wurde nichts installiert. Dein Arbeitsbereich ist ' +
    'unverändert.',
  'updates.import.pathTooLong.help':
    'Beende HilbertRaum. Verschiebe den ganzen HilbertRaum-Ordner mit allem darin weiter nach oben ' +
    'auf dem Laufwerk, am besten direkt auf das Laufwerk. Starte HilbertRaum dann von dort und ' +
    'versuch es noch einmal.',
  'updates.drive.readOnly.text':
    'HilbertRaum kann nicht auf dieses Laufwerk schreiben, deshalb lässt sich das Update nicht ' +
    'installieren. Dein Arbeitsbereich ist unverändert.',
  'updates.drive.readOnly.help':
    'Prüf, ob das Laufwerk schreibgeschützt ist (manche USB-Sticks und SD-Karten haben einen kleinen ' +
    'Schreibschutzschalter) und ob du darauf Ordner anlegen darfst, und versuch es dann noch einmal. ' +
    'Wenn dieser Computer das Schreiben auf USB-Laufwerke nicht erlaubt, nimm einen anderen Computer ' +
    'oder wende dich an deine IT-Betreuung.',
  'updates.import.fileTooBigForDrive.text':
    'Dieses Laufwerk kann keine so große Datei speichern, wie dieses Update sie enthält. Deshalb ' +
    'lässt sich das Update hier nicht installieren. Es wurde nichts installiert. Dein Arbeitsbereich ' +
    'ist unverändert.',
  'updates.import.fileTooBigForDrive.help':
    'Das passiert bei Laufwerken im Format FAT32, das keine einzelne Datei ab 4 GB speichern kann. ' +
    'HilbertRaum müsste auf einem Laufwerk im Format exFAT eingerichtet werden. Formatiere dieses ' +
    'Laufwerk nicht neu, bevor du alles, was darauf gespeichert ist, an einen anderen Ort kopiert ' +
    'hast: Beim Formatieren wird das Laufwerk gelöscht.',
  'updates.import.cantReadFile.text':
    'Die Update-Datei ließ sich nicht lesen, deshalb wurde nichts installiert. Dein Arbeitsbereich ' +
    'ist unverändert.',
  'updates.import.cantReadFile.help':
    'Wenn die Datei auf einem USB-Stick oder in einem Netzwerkordner liegt, prüf, ob er noch ' +
    'verbunden ist. Wenn ein anderes Programm die Datei gerade verwenden könnte, schließ dieses ' +
    'Programm. Es kann helfen, die Update-Datei zuerst in einen Ordner auf diesem Computer zu ' +
    'kopieren. Wähle dann „Update aus Datei installieren…“.',
  'updates.import.cantWriteDrive.text':
    'HilbertRaum konnte im Ordner „updates“ auf diesem Laufwerk nichts ändern. Dein Arbeitsbereich ' +
    'ist unverändert.',
  'updates.import.cantWriteDrive.help':
    'Prüf, ob das Laufwerk noch angeschlossen und nicht schreibgeschützt ist, und versuch es dann ' +
    'noch einmal. Wenn das immer wieder passiert, blockiert vielleicht ein Sicherheitsprogramm auf ' +
    'diesem Computer (zum Beispiel ein Virenscanner) Änderungen auf dem Laufwerk: Versuch es an ' +
    'einem anderen Computer oder wende dich an deine IT-Betreuung.',
  'updates.import.inProgress.text':
    'Auf diesem Laufwerk wurde ein Update begonnen, das noch nicht abgeschlossen ist. Es muss zuerst ' +
    'abgeschlossen werden.',
  'updates.import.inProgress.help':
    'Wähle „Update fortsetzen“. Du kannst auch HilbertRaum beenden und auf dem Laufwerk auf „Start ' +
    'HilbertRaum“ doppelklicken: Auch das setzt das Update fort.',
  'updates.policy.managed.text':
    'Updates für dieses Laufwerk werden von deiner Organisation verwaltet.',
  'updates.policy.managed.help': 'Wende dich für Updates auf diesem Laufwerk an deine IT-Betreuung.',
  'updates.policy.invalid.text':
    'Die Richtlinie dieses Laufwerks enthält einen ungültigen Wert für Updates, deshalb lassen sich ' +
    'hier keine Updates installieren.',
  'updates.policy.invalid.help':
    'Wende dich an deine IT-Betreuung, damit sie die Richtlinie korrigiert. Wenn du dieses Laufwerk ' +
    'selbst verwaltest, korrigiere den Eintrag updates in der Datei config/policy.json auf dem ' +
    'Laufwerk.',
  'updates.drive.full.text':
    'Auf diesem Laufwerk ist nicht genug Speicherplatz für das Update frei. Dein Arbeitsbereich ist ' +
    'unverändert.',
  'updates.drive.full.sizes':
    'Das Update braucht mindestens {required} freien Speicherplatz. Auf diesem Laufwerk sind {free} ' +
    'frei.',
  'updates.drive.full.help':
    'Gib auf diesem Laufwerk Speicherplatz frei und versuch es dann noch einmal. Lösche dabei nicht ' +
    'den Ordner „workspace“: Er enthält deine Dokumente und Chats.',
  'updates.drive.syncedFolder.text':
    'Der HilbertRaum-Ordner wird mit einem Online-Speicherdienst synchronisiert (zum Beispiel ' +
    'OneDrive, iCloud oder Dropbox), deshalb lassen sich hier keine Updates installieren. Es wurde ' +
    'nichts installiert. Dein Arbeitsbereich ist unverändert.',
  'updates.drive.syncedFolder.help':
    'Beende HilbertRaum. Verschiebe den ganzen HilbertRaum-Ordner mit allem darin auf ein ' +
    'USB-Laufwerk oder in einen Ordner auf diesem Computer, der nicht synchronisiert wird. Starte ' +
    'HilbertRaum dann von dort und versuch es noch einmal.',
  'updates.import.notADrive.text':
    'Diese Kopie von HilbertRaum läuft nicht von einem Laufwerk, das für HilbertRaum eingerichtet ' +
    'wurde. Deshalb kann sie keine Update-Dateien installieren.',
  'updates.import.notADrive.help':
    'Wenn du ein solches Laufwerk hast, beende diese Kopie und doppelklicke auf dem Laufwerk auf ' +
    '„Start HilbertRaum“. Installiere das Update dann dort. Sonst lade die neue Version unter ' +
    '{address}/from/{runningVersion} herunter und verwende sie anstelle dieser Kopie.',
  'updates.import.macCacheCopy.title': 'Starte HilbertRaum vom Laufwerk',
  'updates.import.macCacheCopy.text':
    'Diese Kopie von HilbertRaum wurde von diesem Computer gestartet, nicht von deinem Laufwerk. ' +
    'Deshalb kann sie den Arbeitsbereich auf deinem Laufwerk nicht öffnen. Das passiert zum ' +
    'Beispiel, wenn HilbertRaum über das Dock statt vom Laufwerk geöffnet wird.',
  'updates.import.macCacheCopy.help':
    'Beende HilbertRaum und doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“. Wenn du ' +
    'stattdessen einen Arbeitsbereich auf diesem Computer wählst, ist er von dem auf deinem Laufwerk ' +
    'getrennt, und auf dem Laufwerk wird nichts geändert.',
  'updates.import.macCacheCopy.quit': 'HilbertRaum beenden',
  'updates.import.macCacheCopy.useComputer':
    'Stattdessen einen Arbeitsbereich auf diesem Computer verwenden',
  'updates.restart.damagedOnDrive.text':
    'Das auf diesem Laufwerk vorbereitete Update ist beschädigt oder unvollständig und lässt sich ' +
    'deshalb nicht installieren. Dein Arbeitsbereich ist unverändert.',
  'updates.restart.damagedOnDrive.help':
    'Wenn du die Update-Datei nicht mehr hast, kannst du sie unter {address} herunterladen. Wenn das ' +
    'immer wieder passiert, verändert vielleicht ein Sicherheitsprogramm auf diesem Computer (zum ' +
    'Beispiel ein Virenscanner) Dateien auf dem Laufwerk: Versuch es an einem anderen Computer oder ' +
    'wende dich an deine IT-Betreuung. Um das Update zu installieren, brauchst du noch einmal die ' +
    'Update-Datei: Wähle unter Einstellungen → Updates „Update aus Datei installieren…“.',
  'updates.restart.taskRunning.text.ocr':
    'Wenn du jetzt aktualisierst, wird das Lesen des Scans abgebrochen, und die bisher gelesenen ' +
    'Seiten gehen verloren.',
  'updates.restart.taskRunning.text.translation':
    'Wenn du jetzt aktualisierst, wird die Übersetzung abgebrochen, und der bisher übersetzte Teil ' +
    'geht verloren.',
  'updates.restart.taskRunning.text.several':
    'Wenn du jetzt aktualisierst, werden die laufenden und wartenden Dokumentaufgaben abgebrochen, ' +
    'und ihre bisherige Arbeit geht verloren.',
  'updates.restart.taskRunning.help':
    'Um diese Arbeit zu behalten, wähle „Erst fertig werden lassen“. Dabei wird nichts geändert, und ' +
    'du kannst das Update noch einmal starten, wenn die Aufgabe fertig ist.',
  'updates.restart.taskRunning.wait': 'Erst fertig werden lassen',
  'updates.restart.taskRunning.proceed': 'Trotzdem aktualisieren',
  'updates.restart.unsaved.text': 'Wenn du jetzt aktualisierst, gehen diese Änderungen verloren.',
  'updates.restart.unsaved.help':
    'Prüf, ob das Laufwerk noch angeschlossen ist und freien Speicherplatz hat, und wähle dann ' +
    '„Erneut versuchen“. Wenn du „Update abbrechen“ wählst, bleibt HilbertRaum geöffnet, und es wird ' +
    'nichts geändert; du kannst das Update später noch einmal starten.',
  'updates.restart.unsaved.cancel': 'Update abbrechen',
  'updates.restart.unsaved.proceed': 'Trotzdem aktualisieren',
  'updates.restart.checking': 'Das vorbereitete Update wird geprüft… {pct}\u00A0%',
  'updates.restart.expired':
    'Diese Bestätigung gilt nicht mehr, deshalb wurde nichts geändert. Starte das Update noch einmal.',
  'updates.restart.failed':
    'Das Update lässt sich gerade nicht starten. Starte HilbertRaum neu und versuch es dann noch ' +
    'einmal.',
  'updates.restart.recheckLead':
    'Das vorbereitete Update lässt sich auf diesem Computer gerade nicht installieren. Es bleibt auf ' +
    'diesem Laufwerk vorbereitet.',
  'updates.restart.dialog.title': 'HilbertRaum jetzt neu starten?',
  'updates.restart.dialog.text':
    'HilbertRaum schließt sich jetzt, um das Update zu installieren, und öffnet sich danach von ' +
    'selbst wieder. Das kann einige Minuten dauern. In dieser Zeit ist kein HilbertRaum-Fenster ' +
    'geöffnet, und nichts auf dem Bildschirm zeigt an, dass das Update läuft; das ist normal. Trenne ' +
    'das Laufwerk nicht vom Computer, bis HilbertRaum wieder geöffnet ist.',
  'updates.restart.dialog.help':
    'Wenn sich HilbertRaum nach dieser Zeit nicht wieder geöffnet hat, doppelklicke auf dem Laufwerk ' +
    'auf „Start HilbertRaum“.',
  'updates.restart.dialog.mac':
    'Auf einem Mac öffnet sich beim ersten Start der neuen Version ein Terminal-Fenster und entpackt ' +
    'sie. Lass dieses Fenster geöffnet.',
  'updates.restart.dialog.notNow': 'Nicht jetzt',
  'updates.restart.notDriveApp.text':
    'Diese Kopie von HilbertRaum ist nicht die, die „Start HilbertRaum“ auf diesem Laufwerk öffnet. ' +
    'Deshalb kann sie das Update nicht installieren. Es wurde nichts geändert.',
  'updates.restart.notDriveApp.help':
    'Beende diese Kopie und doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“. Installiere ' +
    'das Update dann dort.',
  'updates.goBack.title': 'Vorherige Version',
  'updates.goBack.text':
    'Version {version} von HilbertRaum liegt noch auf diesem Laufwerk. Wenn Version {runningVersion} ' +
    'nicht so funktioniert, wie sie soll, kannst du zu Version {version} zurückkehren.',
  'updates.goBack.button': 'Zurück zu Version {version}',
  'updates.goBack.checking': 'Es wird geprüft, ob HilbertRaum hier zurückkehren kann…',
  'updates.goBack.busy':
    'HilbertRaum ist noch mit Dateien auf diesem Laufwerk beschäftigt. Versuch es gleich noch einmal.',
  'updates.goBack.expired':
    'Diese Bestätigung gilt nicht mehr, deshalb wurde nichts geändert. Starte die Rückkehr noch ' +
    'einmal.',
  'updates.goBack.failed':
    'HilbertRaum kann gerade nicht zurückkehren. Starte HilbertRaum neu und versuch es dann noch ' +
    'einmal.',
  'updates.goBack.dialog.title': 'Zu Version {version} zurückkehren?',
  'updates.goBack.dialog.text':
    'HilbertRaum schließt sich jetzt, um zur vorherigen Version zurückzukehren, und öffnet sich ' +
    'danach von selbst wieder. Das kann einige Minuten dauern. In dieser Zeit ist kein ' +
    'HilbertRaum-Fenster geöffnet, und nichts auf dem Bildschirm zeigt an, dass der Vorgang läuft; ' +
    'das ist normal. Trenne das Laufwerk nicht vom Computer, bis HilbertRaum wieder geöffnet ist.',
  'updates.goBack.dialog.kept':
    'Dabei kehren nur HilbertRaum selbst und seine eigenen Dateien auf dem Laufwerk (zum Beispiel ' +
    'seine Anleitungen und seine Modellliste) zu Version {version} zurück. Wenn du eine dieser ' +
    'Dateien geändert hast, bleibt sie, wie sie ist. Dein Arbeitsbereich mit deinen Dokumenten und ' +
    'Chats bleibt unverändert auf dem Laufwerk, ebenso deine Modelle und die KI-Engine.',
  'updates.goBack.dialog.cost':
    'Die Rückkehr gilt für das ganze Laufwerk: Jedes System darauf (Windows, Mac, Linux) hat danach ' +
    'Version {version}. Die neuen Funktionen von Version {runningVersion} sind dann nicht mehr ' +
    'vorhanden. Deine Modelle bleiben auf dem Laufwerk, aber ein Modell, das nur Version ' +
    '{runningVersion} verwenden kann, lässt sich nicht verwenden. Um Version {runningVersion} später ' +
    'wieder zu installieren, brauchst du ihre Update-Datei.',
  'updates.goBack.dialog.mac':
    'Auf einem Mac kann sich beim ersten erneuten Start der vorherigen Version ein Terminal-Fenster ' +
    'öffnen und sie entpacken. Lass dieses Fenster geöffnet.',
  'updates.goBack.taskRunning.text.ocr':
    'Wenn du jetzt zu Version {version} zurückkehrst, wird das Lesen des Scans abgebrochen, und die ' +
    'bisher gelesenen Seiten gehen verloren.',
  'updates.goBack.taskRunning.text.translation':
    'Wenn du jetzt zu Version {version} zurückkehrst, wird die Übersetzung abgebrochen, und der ' +
    'bisher übersetzte Teil geht verloren.',
  'updates.goBack.taskRunning.text.several':
    'Wenn du jetzt zu Version {version} zurückkehrst, werden die laufenden und wartenden ' +
    'Dokumentaufgaben abgebrochen, und ihre bisherige Arbeit geht verloren.',
  'updates.goBack.taskRunning.help':
    'Um diese Arbeit zu behalten, wähle „Erst fertig werden lassen“. Dabei wird nichts geändert, und ' +
    'du kannst zur vorherigen Version zurückkehren, wenn die Aufgabe fertig ist.',
  'updates.goBack.proceed': 'Trotzdem zurückkehren',
  'updates.goBack.unsaved.text':
    'Wenn du jetzt zu Version {version} zurückkehrst, gehen diese Änderungen verloren.',
  'updates.goBack.unsaved.help':
    'Prüf, ob das Laufwerk noch angeschlossen ist und freien Speicherplatz hat, und wähle dann ' +
    '„Erneut versuchen“. Wenn du „Nicht jetzt“ wählst, bleibt HilbertRaum geöffnet, und es wird ' +
    'nichts geändert; du kannst später zur vorherigen Version zurückkehren.',
  'updates.goBack.refusedLead':
    'HilbertRaum kann gerade nicht zu Version {version} zurückkehren. Du verwendest weiter Version ' +
    '{runningVersion}.',
  'updates.goBack.notDriveApp.text':
    'Diese Kopie von HilbertRaum ist nicht die, die „Start HilbertRaum“ auf diesem Laufwerk öffnet. ' +
    'Deshalb kann sie nicht zu Version {version} zurückkehren. Es wurde nichts geändert.',
  'updates.goBack.notDriveApp.help':
    'Beende diese Kopie und doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“. Kehre dann ' +
    'von dort aus zur vorherigen Version zurück.',
  'updates.goBack.blocked.text':
    'Die Rückkehr zu Version {version} konnte auf diesem Computer nicht gestartet werden. Vielleicht ' +
    'wird sie von einem Sicherheitsprogramm auf diesem Computer (zum Beispiel einem Virenscanner) ' +
    'blockiert. Dein Arbeitsbereich ist unverändert.',
  'updates.goBack.blocked.help':
    'Du kannst es auf diesem Computer noch einmal versuchen, insgesamt bis zu dreimal. Starte danach ' +
    'diesen Computer neu und starte HilbertRaum vom Laufwerk, um es ein weiteres Mal zu versuchen. ' +
    'Wenn die Rückkehr weiterhin nicht startet, verwende dieses Laufwerk an einem anderen Computer: ' +
    'Starte HilbertRaum dort vom Laufwerk und kehre dort zur vorherigen Version zurück. Oder wende ' +
    'dich an deine IT-Betreuung.',
  'updates.goBack.ioError.text':
    'Die Rückkehr zu Version {version} konnte nicht abgeschlossen werden, weil sich Dateien auf ' +
    'diesem Laufwerk nicht ändern ließen. Du verwendest Version {runningVersion}. Dein ' +
    'Arbeitsbereich ist unverändert.',
  'updates.goBack.ioError.help':
    'Prüf, ob das Laufwerk noch angeschlossen ist, nicht schreibgeschützt ist und freien ' +
    'Speicherplatz hat. Wenn das immer wieder passiert, blockiert vielleicht ein Sicherheitsprogramm ' +
    'auf diesem Computer (zum Beispiel ein Virenscanner) Änderungen auf dem Laufwerk: Versuch es an ' +
    'einem anderen Computer oder wende dich an deine IT-Betreuung. Um es noch einmal zu versuchen, ' +
    'kehre noch einmal zu Version {version} zurück: unter Einstellungen → Updates (oder vor dem ' +
    'Entsperren unter „Updates und Hilfe“).',
  'updates.goBack.timeout.text':
    'Die Rückkehr zu Version {version} ist noch nicht abgeschlossen, weil sich HilbertRaum nicht ' +
    'rechtzeitig geschlossen hat. Dein Arbeitsbereich ist unverändert.',
  'updates.goBack.timeout.help':
    'Um die Rückkehr abzuschließen, wähle „Rückkehr zu Version {version} fortsetzen“. Wenn du diese ' +
    'Schaltfläche nicht siehst, schließe zuerst diese Meldung. Wenn das nicht hilft, starte diesen ' +
    'Computer neu und doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“: Auch das setzt die ' +
    'Rückkehr fort.',
  'updates.goBack.synced.text':
    'Der HilbertRaum-Ordner wird mit einem Online-Speicherdienst synchronisiert (zum Beispiel ' +
    'OneDrive, iCloud oder Dropbox), deshalb kann HilbertRaum hier nicht zu Version {version} ' +
    'zurückkehren. Du verwendest Version {runningVersion}. Dein Arbeitsbereich ist unverändert.',
  'updates.goBack.synced.help':
    'Beende HilbertRaum. Verschiebe den ganzen HilbertRaum-Ordner mit allem darin auf ein ' +
    'USB-Laufwerk oder in einen Ordner auf diesem Computer, der nicht synchronisiert wird. Starte ' +
    'HilbertRaum dann von dort und versuch es noch einmal.',
  'updates.goBack.continue.text':
    'Die Rückkehr zu Version {version} wurde auf diesem Laufwerk begonnen und ist noch nicht ' +
    'abgeschlossen. Um sie abzuschließen, wähle „Rückkehr zu Version {version} fortsetzen“.',
  'updates.goBack.continue.help':
    'HilbertRaum schließt sich dann, um die Rückkehr abzuschließen, und öffnet sich von selbst ' +
    'wieder. Du kannst auch HilbertRaum beenden und auf dem Laufwerk auf „Start HilbertRaum“ ' +
    'doppelklicken: Auch das setzt die Rückkehr fort.',
  'updates.goBack.continue.button': 'Rückkehr zu Version {version} fortsetzen',
  'updates.goBack.continue.dialog.title': 'Rückkehr jetzt fortsetzen?',
  'updates.goBack.blocked.textNoVersion':
    'Die Rückkehr zur vorherigen Version konnte auf diesem Computer nicht gestartet werden. ' +
    'Vielleicht wird sie von einem Sicherheitsprogramm auf diesem Computer (zum Beispiel einem ' +
    'Virenscanner) blockiert. Dein Arbeitsbereich ist unverändert.',
  'updates.goBack.timeout.textNoVersion':
    'Die Rückkehr zur vorherigen Version ist noch nicht abgeschlossen, weil sich HilbertRaum nicht ' +
    'rechtzeitig geschlossen hat. Dein Arbeitsbereich ist unverändert.',
  'updates.goBack.timeout.helpNoVersion':
    'Um die Rückkehr abzuschließen, wähle „Rückkehr fortsetzen“. Wenn du diese Schaltfläche nicht ' +
    'siehst, schließe zuerst diese Meldung. Wenn das nicht hilft, starte diesen Computer neu und ' +
    'doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“: Auch das setzt die Rückkehr fort.',
  'updates.goBack.continue.textNoVersion':
    'Die Rückkehr zur vorherigen Version wurde auf diesem Laufwerk begonnen und ist noch nicht ' +
    'abgeschlossen. Um sie abzuschließen, wähle „Rückkehr fortsetzen“.',
  'updates.goBack.continue.buttonNoVersion': 'Rückkehr fortsetzen',
  'updates.goBack.inProgress.helpNoVersion':
    'Wähle „Rückkehr fortsetzen“. Du kannst auch HilbertRaum beenden und auf dem Laufwerk auf „Start ' +
    'HilbertRaum“ doppelklicken: Auch das setzt die Rückkehr fort.',
  'updates.goBack.inProgress.text':
    'Die Rückkehr zur vorherigen Version wurde auf diesem Laufwerk begonnen und ist noch nicht ' +
    'abgeschlossen. Sie muss zuerst abgeschlossen werden.',
  'updates.goBack.inProgress.help':
    'Wähle „Rückkehr zu Version {version} fortsetzen“. Du kannst auch HilbertRaum beenden und auf ' +
    'dem Laufwerk auf „Start HilbertRaum“ doppelklicken: Auch das setzt die Rückkehr fort.',
  'updates.goBack.continue.stillFinish':
    'Auf diesem Laufwerk wurde bereits die Rückkehr zur vorherigen Version begonnen. Du kannst sie ' +
    'noch abschließen.',
  'updates.outcome.helperBlocked.text':
    'Das Update konnte auf diesem Computer nicht gestartet werden. Vielleicht wird es von einem ' +
    'Sicherheitsprogramm auf diesem Computer (zum Beispiel einem Virenscanner) blockiert. Dein ' +
    'Arbeitsbereich ist unverändert.',
  'updates.outcome.helperBlocked.help':
    'Du kannst es auf diesem Computer noch einmal versuchen, insgesamt bis zu dreimal. Starte danach ' +
    'diesen Computer neu und starte HilbertRaum vom Laufwerk, um es ein weiteres Mal zu versuchen. ' +
    'Wenn das Update weiterhin nicht startet, verwende dieses Laufwerk an einem anderen Computer: ' +
    'Starte HilbertRaum dort vom Laufwerk und schließe das Update ab. Oder wende dich an deine ' +
    'IT-Betreuung, damit sie HilbertRaum erlaubt, seine Updates auf diesem Computer zu installieren.',
  'updates.outcome.helperBlocked.retry': 'Auf diesem Computer erneut versuchen',
  'updates.outcome.ioError.text':
    'Das Update konnte nicht abgeschlossen werden, weil sich Dateien auf diesem Laufwerk während des ' +
    'Updates nicht ändern ließen. Du verwendest Version {runningVersion}. Dein Arbeitsbereich ist ' +
    'unverändert.',
  'updates.outcome.ioError.help':
    'Prüf, ob das Laufwerk noch angeschlossen ist, nicht schreibgeschützt ist und freien ' +
    'Speicherplatz hat. Wenn das immer wieder passiert, blockiert vielleicht ein Sicherheitsprogramm ' +
    'auf diesem Computer (zum Beispiel ein Virenscanner) Änderungen auf dem Laufwerk: Versuch es an ' +
    'einem anderen Computer oder wende dich an deine IT-Betreuung. Um es noch einmal zu versuchen, ' +
    'brauchst du noch einmal die Update-Datei: Wähle unter Einstellungen → Updates (oder vor dem ' +
    'Entsperren unter „Updates und Hilfe“) „Update aus Datei installieren…“.',
  'updates.outcome.timeout.text':
    'Das Update ist noch nicht abgeschlossen, weil sich HilbertRaum nicht rechtzeitig geschlossen ' +
    'hat. Dein Arbeitsbereich ist unverändert.',
  'updates.outcome.timeout.help':
    'Um das Update abzuschließen, wähle „Update fortsetzen“. Wenn du diese Schaltfläche nicht ' +
    'siehst, schließe zuerst diese Meldung. Wenn das nicht hilft, starte diesen Computer neu und ' +
    'doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“: Auch das setzt das Update fort.',
  'updates.outcome.fallback.text':
    'Version {version} von HilbertRaum ist nicht richtig gestartet, deshalb läuft HilbertRaum wieder ' +
    'mit Version {runningVersion}. Dein Arbeitsbereich ist unverändert.',
  'updates.outcome.fallback.help':
    'Du kannst es noch einmal versuchen: Wähle „Erneut versuchen“ und nimm dann noch einmal die ' +
    'Update-Datei. Wenn die neue Version auch dann nicht startet, verhindern das vielleicht die ' +
    'Sicherheitseinstellungen des Computers: Versuch es an einem anderen Computer oder wende dich an ' +
    'deine IT-Betreuung.',
  'updates.outcome.fallback.retry': 'Erneut versuchen',
  'updates.outcome.fallbackAgain.text':
    'Version {version} von HilbertRaum ist erneut nicht richtig gestartet, deshalb läuft HilbertRaum ' +
    'wieder mit Version {runningVersion}. Dein Arbeitsbereich ist unverändert.',
  'updates.outcome.fallbackAgain.help':
    'Vielleicht verhindern die Sicherheitseinstellungen des Computers, dass die neue Version ' +
    'startet. Wende dich an deine IT-Betreuung, damit sie HilbertRaum auf dem Computer zulässt, oder ' +
    'installiere das Update an einem anderen Computer aus seiner Update-Datei. Beachte: Nach dem ' +
    'Update startet HilbertRaum von diesem Laufwerk nur an Computern, die die neue Version zulassen.',
  'updates.outcome.blocked.text':
    'Die Sicherheitseinstellungen des Computers haben verhindert, dass Version {version} von ' +
    'HilbertRaum startet. Du verwendest Version {runningVersion}. Dein Arbeitsbereich ist ' +
    'unverändert.',
  'updates.outcome.blocked.help':
    'Wende dich an deine IT-Betreuung, damit sie HilbertRaum auf dem Computer zulässt, oder ' +
    'installiere das Update an einem anderen Computer aus seiner Update-Datei. Beachte: Nach dem ' +
    'Update startet HilbertRaum von diesem Laufwerk nur an Computern, die die neue Version zulassen.',
  'updates.outcome.restored.text':
    'Die Dateien von Version {version} von HilbertRaum fehlten auf diesem Laufwerk, deshalb wurde ' +
    'stattdessen Version {runningVersion} gestartet.',
  'updates.outcome.restored.help':
    'Vielleicht hat ein Sicherheitsprogramm auf einem Computer (zum Beispiel ein Virenscanner) die ' +
    'Dateien entfernt. Wenn du die Update-Datei nicht mehr hast, kannst du sie unter {address} ' +
    'herunterladen. Um Version {version} wieder zu installieren, brauchst du noch einmal die ' +
    'Update-Datei: Wähle unter Einstellungen → Updates (oder vor dem Entsperren unter „Updates und ' +
    'Hilfe“) „Update aus Datei installieren…“.',
  'updates.outcome.incomplete.text':
    'Version {version} von HilbertRaum wurde nicht installiert, weil das vorbereitete Update ' +
    'unvollständig war: Es enthielt HilbertRaum nicht für jedes System auf diesem Laufwerk (Windows, ' +
    'Mac, Linux), oder eine seiner Dateien fehlte auf dem Laufwerk oder war beschädigt. Dein ' +
    'Arbeitsbereich ist unverändert.',
  'updates.outcome.incomplete.help':
    'Installiere das Update noch einmal aus seiner Update-Datei. Nimm die Update-Datei für alle ' +
    'Systeme: Wenn deine nur für ein System ist, lade zuerst die passende unter {address} herunter. ' +
    'Wähle dann unter Einstellungen → Updates (oder vor dem Entsperren unter „Updates und Hilfe“) ' +
    '„Update aus Datei installieren…“.',
  'updates.outcome.wentBack.text':
    'HilbertRaum läuft wieder mit Version {runningVersion}, wie du es gewählt hast.',
  'updates.outcome.wentBack.help':
    'Um Version {version} später wieder zu installieren, nimm ihre Update-Datei: Wähle unter ' +
    'Einstellungen → Updates (oder vor dem Entsperren unter „Updates und Hilfe“) „Update aus Datei ' +
    'installieren…“.',
  'updates.outcome.unknownResult.text':
    'Der letzte Update-Versuch auf diesem Laufwerk endete auf eine Weise, die diese Version von ' +
    'HilbertRaum nicht kennt ({code}).',
  'updates.outcome.unknownResult.help':
    'Dieses Ergebnis hat wahrscheinlich eine neuere Version von HilbertRaum geschrieben, und Version ' +
    '{runningVersion} kann es nicht erklären. Um eine neuere Version zu installieren, nimm ihre ' +
    'Update-Datei: Wähle unter Einstellungen → Updates (oder vor dem Entsperren unter „Updates und ' +
    'Hilfe“) „Update aus Datei installieren…“.',
  'updates.outcome.updated.text': 'HilbertRaum wurde auf Version {version} aktualisiert.',
  'updates.outcome.updated.help':
    'Du musst nichts weiter tun. Das Update gilt für das ganze Laufwerk: Jedes System darauf ' +
    '(Windows, Mac, Linux) hat jetzt Version {version}. Der erste Start an einem Computer kann etwas ' +
    'länger dauern als sonst.',
  'updates.outcome.updated.helpWithNews':
    'Das Update gilt für das ganze Laufwerk: Jedes System darauf (Windows, Mac, Linux) hat jetzt ' +
    'Version {version}. Der erste Start an einem Computer kann etwas länger dauern als sonst. Nach ' +
    'dem Ausblenden dieser Meldung kannst du die hier genannten Downloads weiterhin im ' +
    'KI-Modell-Bereich starten.',
  'updates.engine.text': 'Dieses Update bringt auch eine neue KI-Engine mit.',
  'updates.engine.how':
    'HilbertRaum kann sie einmalig herunterladen, wofür Internetzugriff nötig ist, oder du ' +
    'installierst sie aus einer Datei. Bis dahin arbeitet HilbertRaum mit der bisherigen Engine ' +
    'weiter.',
  'updates.engine.interrupted':
    'Die Installation der neuen KI-Engine wurde beim letzten Mal nicht abgeschlossen. HilbertRaum ' +
    'hat die unvollständige Kopie entfernt und arbeitet mit der bisherigen Engine weiter. Du kannst ' +
    'die Installation noch einmal starten.',
  'updates.engine.download': 'KI-Engine herunterladen',
  'updates.engine.fromFile': 'KI-Engine aus Datei installieren…',
  'updates.engine.installing':
    'Die neue KI-Engine wird installiert… Du kannst währenddessen weiterarbeiten.',
  'updates.engine.confirm.note':
    'Dein Modell antwortet weiter, solange die neue Engine installiert wird. Nur wenn HilbertRaum zu ' +
    'ihr wechselt, pausiert es einige Sekunden.',
  'updates.engine.confirm.perSystem':
    'Die Engine wird nur für das System dieses Computers installiert. Wenn dieses Laufwerk ' +
    'HilbertRaum auch für ein anderes System (Windows, Mac, Linux) enthält, bietet HilbertRaum die ' +
    'Engine für dieses System an, wenn du das Laufwerk an einem solchen Computer verwendest.',
  'updates.engine.confirm.fileHint':
    'Jede Datei, die du auswählst, wird auf das Laufwerk kopiert und vor der Verwendung mit ihrer ' +
    'erwarteten Prüfsumme verglichen. Deine eigenen Dateien werden nicht verändert, und es ist kein ' +
    'Internetzugriff nötig.',
  'updates.engine.confirm.fileHow':
    'Lade die hier aufgeführten Dateien an einem anderen Computer von den gezeigten Adressen ' +
    'herunter und bring sie unverändert an diesen Computer. Wähle sie dann alle auf einmal in dem ' +
    'Fenster aus, das sich als Nächstes öffnet.',
  'updates.engine.file.copying': 'KI-Engine-Dateien werden auf das Laufwerk kopiert… {pct}\u00A0%',
  'updates.engine.file.cancel': 'Installation abbrechen',
  'updates.engine.file.wrongFile.text':
    '{file} gehört nicht zu den KI-Engine-Dateien, die diese Version von HilbertRaum braucht. ' +
    'Deshalb wurde nichts installiert. Deine Dateien wurden nicht verändert.',
  'updates.engine.file.wrongFile.textMany':
    'Diese Dateien gehören nicht zu den KI-Engine-Dateien, die diese Version von HilbertRaum ' +
    'braucht, deshalb wurde nichts installiert: {files}. Deine Dateien wurden nicht verändert.',
  'updates.engine.file.wrongFile.help':
    'Lade die Dateien an einem anderen Computer noch einmal herunter, von den Adressen, die ' +
    'HilbertRaum für die KI-Engine aufführt, und ändere oder entpacke sie nicht. Eine Datei für eine ' +
    'andere Version von HilbertRaum oder für ein anderes System (Windows, Mac, Linux) passt nicht. ' +
    'Wähle danach wieder alle Dateien auf einmal aus.',
  'updates.engine.file.missing':
    'Die KI-Engine wurde nicht installiert, weil diese Dateien in deiner Auswahl gefehlt haben: ' +
    '{files}',
  'updates.engine.file.missing.help':
    'Von diesem Versuch wurde nichts behalten. Wähle alle Dateien, die für die KI-Engine aufgeführt ' +
    'sind, auf einmal im selben Fenster aus.',
  'updates.engine.file.ignored':
    'Diese Dateien wurden nicht verwendet, weil sie nicht zu den KI-Engine-Dateien gehören, die ' +
    'diese Version von HilbertRaum braucht: {files}. Deine Dateien wurden nicht verändert.',
  'updates.engine.file.locked':
    'Die KI-Engine wurde nicht installiert, weil der Arbeitsbereich gesperrt war. Entsperre ihn und ' +
    'versuch es noch einmal.',
  'updates.engine.file.alreadyRunning':
    'Die KI-Engine wird bereits installiert. Warte, bis das abgeschlossen ist.',
  'updates.engine.file.notOffered':
    'Im Moment gibt es keine KI-Engine zu installieren, deshalb wurde nichts geändert.',
  'updates.engine.file.placeholderHash':
    'Diese Version von HilbertRaum hat keine Prüfsumme für die KI-Engine-Dateien. Deshalb lässt sich ' +
    'keine Datei prüfen, und die Engine lässt sich nicht aus einer Datei installieren.',
  'updates.engine.file.incomplete':
    'Die KI-Engine-Dateien wurden geprüft, aber die Engine ließ sich daraus nicht entpacken und ' +
    'wurde deshalb nicht installiert. Bitte versuch es noch einmal.',
  'updates.engine.file.fileMissing':
    'Eine kopierte KI-Engine-Datei war nicht mehr auf dem Laufwerk, als HilbertRaum sie prüfen ' +
    'wollte. Deshalb wurde die Engine nicht installiert. Prüf, ob das Laufwerk noch angeschlossen ' +
    'ist, und versuch es dann noch einmal. Wenn das immer wieder passiert, entfernt vielleicht ein ' +
    'Sicherheitsprogramm auf diesem Computer (zum Beispiel ein Virenscanner) die Datei.',
  'updates.engine.file.copy':
    'Eine der gewählten Dateien ließ sich nicht lesen oder nicht auf das Laufwerk kopieren, deshalb ' +
    'wurde die Engine nicht installiert. Deine Dateien wurden nicht verändert. Prüf, ob sich die ' +
    'Dateien öffnen lassen und ob das Laufwerk noch angeschlossen und nicht schreibgeschützt ist, ' +
    'und versuch es dann noch einmal.',
  'updates.engine.file.install':
    'Die KI-Engine ließ sich nicht installieren, weil sich Dateien auf diesem Laufwerk nicht ändern ' +
    'ließen. Prüf, ob das Laufwerk noch angeschlossen und nicht schreibgeschützt ist, und versuch es ' +
    'dann noch einmal.',
  'updates.engine.file.internal':
    'Bei der Installation der KI-Engine ist etwas schiefgelaufen, deshalb wurde sie nicht ' +
    'installiert. Bitte versuch es noch einmal.',
  'updates.engine.file.voice.wrongFile.text':
    '{file} gehört nicht zu den Sprach-Engine-Dateien, die diese Version von HilbertRaum braucht. ' +
    'Deshalb wurde nichts installiert. Deine Dateien wurden nicht verändert.',
  'updates.engine.file.voice.wrongFile.textMany':
    'Diese Dateien gehören nicht zu den Sprach-Engine-Dateien, die diese Version von HilbertRaum ' +
    'braucht, deshalb wurde nichts installiert: {files}. Deine Dateien wurden nicht verändert.',
  'updates.engine.file.voice.wrongFile.help':
    'Lade die Dateien an einem anderen Computer noch einmal herunter, von den Adressen, die ' +
    'HilbertRaum für die Sprach-Engine aufführt, und ändere oder entpacke sie nicht. Eine Datei für ' +
    'eine andere Version von HilbertRaum oder für ein anderes System (Windows, Mac, Linux) passt ' +
    'nicht. Wähle danach wieder alle Dateien auf einmal aus.',
  'updates.engine.file.voice.missing':
    'Die Sprach-Engine wurde nicht installiert, weil diese Dateien in deiner Auswahl gefehlt haben: ' +
    '{files}',
  'updates.engine.file.voice.missing.help':
    'Von diesem Versuch wurde nichts behalten. Wähle alle Dateien, die für die Sprach-Engine ' +
    'aufgeführt sind, auf einmal im selben Fenster aus.',
  'updates.engine.file.voice.ignored':
    'Diese Dateien wurden nicht verwendet, weil sie nicht zu den Sprach-Engine-Dateien gehören, die ' +
    'diese Version von HilbertRaum braucht: {files}. Deine Dateien wurden nicht verändert.',
  'updates.engine.file.voice.locked':
    'Die Sprach-Engine wurde nicht installiert, weil der Arbeitsbereich gesperrt war. Entsperre ihn ' +
    'und versuch es noch einmal.',
  'updates.engine.file.voice.alreadyRunning':
    'Es läuft bereits eine Installation. Warte, bis sie abgeschlossen ist, und versuch es dann noch ' +
    'einmal.',
  'updates.engine.file.voice.busy':
    'Die Sprach-Engine wird gerade verwendet (zum Beispiel für einen Import oder ein Diktat). ' +
    'Versuch die Installation noch einmal, wenn das abgeschlossen ist.',
  'updates.engine.file.voice.notOffered':
    'Im Moment gibt es keine Sprach-Engine zu installieren, deshalb wurde nichts geändert.',
  'updates.engine.file.voice.placeholderHash':
    'Diese Version von HilbertRaum hat keine Prüfsumme für die Sprach-Engine-Dateien. Deshalb lässt ' +
    'sich keine Datei prüfen, und die Engine lässt sich nicht aus einer Datei installieren.',
  'updates.engine.file.voice.incomplete':
    'Die Sprach-Engine-Dateien wurden geprüft, aber die Engine ließ sich daraus nicht entpacken und ' +
    'wurde deshalb nicht installiert. Bitte versuch es noch einmal.',
  'updates.engine.file.voice.fileMissing':
    'Eine kopierte Sprach-Engine-Datei war nicht mehr auf dem Laufwerk, als HilbertRaum sie prüfen ' +
    'wollte. Deshalb wurde die Engine nicht installiert. Prüf, ob das Laufwerk noch angeschlossen ' +
    'ist, und versuch es dann noch einmal. Wenn das immer wieder passiert, entfernt vielleicht ein ' +
    'Sicherheitsprogramm auf diesem Computer (zum Beispiel ein Virenscanner) die Datei.',
  'updates.engine.file.voice.install':
    'Die Sprach-Engine ließ sich nicht installieren, weil sich Dateien auf diesem Laufwerk nicht ' +
    'ändern ließen. Prüf, ob das Laufwerk noch angeschlossen und nicht schreibgeschützt ist, und ' +
    'versuch es dann noch einmal.',
  'updates.engine.file.voice.internal':
    'Bei der Installation der Sprach-Engine ist etwas schiefgelaufen, deshalb wurde sie nicht ' +
    'installiert. Bitte versuch es noch einmal.',
  'updates.engine.voice.installing':
    'Die neue Sprach-Engine wird installiert… Du kannst währenddessen weiterarbeiten.',
  'updates.engine.voice.copying': 'Sprach-Engine-Dateien werden auf das Laufwerk kopiert… {pct}\u00A0%',
  'updates.engine.voice.fromFile': 'Sprach-Engine aus Datei installieren…',
  'updates.after.newModels.title.one': '{count} neues Modell ist verfügbar',
  'updates.after.newModels.title.other': '{count} neue Modelle sind verfügbar',
  'updates.after.newModels.item': '{name} ({size})',
  'updates.after.newModels.how':
    'Du findest sie im KI-Modell-Bereich unter „Modelle entdecken“; dort kannst du sie herunterladen.',
  'updates.after.newModels.needsInternet': 'Für den Download eines Modells ist Internetzugriff nötig.',
  'updates.after.models.title': 'Änderungen bei deinen Modellen',
  'updates.after.models.redownload':
    '{name} muss nach dem Update neu heruntergeladen werden ({size}, Internetzugriff nötig).',
  'updates.after.models.redownloadNoSize':
    '{name} muss nach dem Update neu heruntergeladen werden (Internetzugriff nötig).',
  'updates.after.models.redownloadHint':
    'Ein Modell, das neu heruntergeladen werden muss, braucht in dieser Version von HilbertRaum ' +
    'andere Dateien als die auf diesem Laufwerk und kann nicht verwendet werden, bis sie ' +
    'heruntergeladen sind. Du kannst sie im KI-Modell-Bereich herunterladen: beim Modell unter ' +
    '„Installiert“ oder, wenn es dort nicht aufgeführt ist, unter „Modelle entdecken“.',
  'updates.after.models.withdrawn':
    '{name} ist nicht mehr zum Download verfügbar. Die Kopie auf diesem Laufwerk funktioniert ' +
    'weiterhin.',
  'updates.after.models.shadowed':
    'HilbertRaum enthält jetzt ein Modell mit derselben ID wie deine eigene Modelldefinition {id} ' +
    'und verwendet seine eigene. Um deine weiter zu verwenden, speichere sie unter einer anderen ID.',
  'updates.outcome.appDamaged.text':
    'HilbertRaum für {systems} auf diesem Laufwerk ist beschädigt oder unvollständig.',
  'updates.outcome.appDamaged.help':
    'Um das zu reparieren, kehre unter Einstellungen → Updates zu Version {version} zurück und ' +
    'installiere Version {runningVersion} danach noch einmal aus ihrer Update-Datei. Wenn du diese ' +
    'Datei nicht mehr hast, kannst du sie unter {address} herunterladen.',
  'updates.outcome.appDamaged.helpNoGoBack':
    'HilbertRaum kann das von hier aus nicht reparieren. Vielleicht verändert ein ' +
    'Sicherheitsprogramm auf diesem Computer (zum Beispiel ein Virenscanner) Dateien auf dem ' +
    'Laufwerk: Versuch es an einem anderen Computer oder wende dich an deine IT-Betreuung.',
  'updates.lastAttempt.label': 'Letzter Update-Versuch',
  'updates.lastAttempt.applied': 'Version {version} wurde installiert.',
  'updates.lastAttempt.fallback': 'Version {version} ist nicht richtig gestartet.',
  'updates.lastAttempt.wentBack':
    'HilbertRaum ist von Version {version} zur vorherigen Version zurückgekehrt.',
  'updates.lastAttempt.incomplete':
    'Version {version} wurde nicht installiert: Das vorbereitete Update war unvollständig.',
  'updates.lastAttempt.timeout': 'Das Update (Version {version}) ist noch nicht abgeschlossen.',
  'updates.lastAttempt.ioError':
    'Das Update (Version {version}) konnte nicht abgeschlossen werden: Dateien auf dem Laufwerk ' +
    'ließen sich nicht ändern.',
  'updates.lastAttempt.syncedFolder':
    'Version {version} wurde nicht installiert: Der HilbertRaum-Ordner wurde mit einem ' +
    'Online-Speicherdienst synchronisiert.',
  'updates.lastAttempt.helperBlocked': 'Das Update (Version {version}) konnte nicht gestartet werden.',
  'updates.lastAttempt.blocked':
    'Die Sicherheitseinstellungen eines Computers haben verhindert, dass Version {version} startet.',
  'updates.lastAttempt.restored':
    'Die Dateien von Version {version} fehlten auf dem Laufwerk, und die vorherige Version wurde ' +
    'gestartet.',
  'updates.lastAttempt.unknown':
    'Version {version}: ein Ergebnis, das diese Version von HilbertRaum nicht kennt ({code}).',
  'updates.lastAttempt.goBackBlocked':
    'Die Rückkehr von Version {runningVersion} zur vorherigen Version konnte nicht gestartet werden.',
  'updates.lastAttempt.goBackIoError':
    'Die Rückkehr von Version {runningVersion} zur vorherigen Version konnte nicht abgeschlossen ' +
    'werden: Dateien auf dem Laufwerk ließen sich nicht ändern.',
  'updates.lastAttempt.goBackTimeout':
    'Die Rückkehr von Version {runningVersion} zur vorherigen Version ist noch nicht abgeschlossen.',
  'updates.lastAttempt.goBackSynced':
    'HilbertRaum ist nicht von Version {runningVersion} zur vorherigen Version zurückgekehrt: Der ' +
    'HilbertRaum-Ordner wurde mit einem Online-Speicherdienst synchronisiert.',
  'updates.lastAttempt.none': 'Keiner',
  'updates.reminder.age.text.one':
    'Laut dem Datum dieses Computers ist diese Version von HilbertRaum {count} Monat alt. Neuere ' +
    'Versionen, falls es welche gibt, findest du unter {address}/from/{runningVersion}.',
  'updates.reminder.age.text.other':
    'Laut dem Datum dieses Computers ist diese Version von HilbertRaum {count} Monate alt. Neuere ' +
    'Versionen, falls es welche gibt, findest du unter {address}/from/{runningVersion}.',
  'updates.reminder.age.help':
    'Öffne diese Adresse in einem Browser, auf einem beliebigen Gerät, und sieh nach, ob es eine ' +
    'neuere Version als deine ({runningVersion}) gibt. Wenn ja, folge den Schritten auf dieser ' +
    'Seite. Wenn das Datum dieses Computers falsch ist, korrigiere es in den Einstellungen dieses ' +
    'Computers.',
  'updates.reminder.supportEnded.text':
    'Laut dem Datum dieses Computers ist der beim Kauf genannte Supportzeitraum abgelaufen: Er lief ' +
    'bis Ende {supportEnd}. HilbertRaum funktioniert weiter wie bisher. Neuere Versionen, falls es ' +
    'welche gibt, findest du unter {address}/from/{runningVersion}.',
  'updates.reminder.supportEnded.help':
    'Öffne diese Adresse in einem Browser, auf einem beliebigen Gerät, und sieh nach, ob es eine ' +
    'neuere Version als deine ({runningVersion}) gibt. Wenn das Datum dieses Computers falsch ist, ' +
    'korrigiere es in den Einstellungen dieses Computers. Wenn es eine neuere Version gibt, lade ' +
    'ihre Update-Datei herunter und wähle dann unter Einstellungen → Updates „Update aus Datei ' +
    'installieren…“.',
  'updates.reminder.supportEndedLongAgo.text.one':
    'Laut dem Datum dieses Computers ({today}) ist diese Version von HilbertRaum {count} Jahr alt, ' +
    'und der beim Kauf genannte Supportzeitraum ist abgelaufen: Er lief bis Ende {supportEnd}. Wenn ' +
    'das Datum falsch ist, korrigiere es in den Einstellungen dieses Computers. HilbertRaum ' +
    'funktioniert weiter wie bisher. Neuere Versionen, falls es welche gibt, findest du unter ' +
    '{address}/from/{runningVersion}.',
  'updates.reminder.supportEndedLongAgo.text.other':
    'Laut dem Datum dieses Computers ({today}) ist diese Version von HilbertRaum {count} Jahre alt, ' +
    'und der beim Kauf genannte Supportzeitraum ist abgelaufen: Er lief bis Ende {supportEnd}. Wenn ' +
    'das Datum falsch ist, korrigiere es in den Einstellungen dieses Computers. HilbertRaum ' +
    'funktioniert weiter wie bisher. Neuere Versionen, falls es welche gibt, findest du unter ' +
    '{address}/from/{runningVersion}.',
  'updates.reminder.supportEndedLongAgo.help':
    'Öffne diese Adresse in einem Browser, auf einem beliebigen Gerät, und sieh nach, ob es eine ' +
    'neuere Version als deine ({runningVersion}) gibt. Wenn ja, lade ihre Update-Datei herunter. ' +
    'Wähle dann unter Einstellungen → Updates „Update aus Datei installieren…“.',
  'updates.policy.unreadable.text':
    'Die Richtliniendatei dieses Laufwerks (config/policy.json) fehlt oder lässt sich nicht lesen. ' +
    'Updates lassen sich weiterhin installieren.',
  'updates.policy.unreadable.help':
    'Wenn deine Organisation dieses Laufwerk verwaltet, sag deiner IT-Betreuung Bescheid: Eine ' +
    'Regel, die Updates einschränkt, gilt dann vielleicht nicht mehr. Wenn niemand dieses Laufwerk ' +
    'für dich verwaltet, kannst du es so weiterverwenden.',
  'updates.notice.reference': 'Referenz: {code}',
  'updates.notice.moreHelp':
    'Weitere Hilfe: {address}. Falls diese Seite nicht erreichbar ist: {releasesAddress}.',
  'updates.notice.linuxStartFile':
    'Unter Linux ist „Start HilbertRaum“ die Datei start-hilbertraum.sh auf dem Laufwerk. Wenn ein ' +
    'Doppelklick sie nur in einem Texteditor öffnet, klicke mit der rechten Maustaste darauf und wähle ' +
    '„Als Anwendung ausführen“. Dabei öffnet sich auch ein Terminal-Fenster: Lass es geöffnet, solange ' +
    'HilbertRaum läuft.',
  'updates.support.copy': 'Update-Details für den Support kopieren',
  'updates.support.what':
    'Die Details sind einfacher Text auf Englisch: die Referenz der Meldung, aus der du sie ' +
    'kopierst, falls es eine gibt; die Versionen von HilbertRaum und vom System dieses Computers; ' +
    'die HilbertRaum-Versionen auf diesem Laufwerk und der Zustand seiner „Start ' +
    'HilbertRaum“-Dateien; das Ende des Supportzeitraums dieses Laufwerks und seine Richtlinie für ' +
    'Updates; ob ein Update vorbereitet oder noch nicht abgeschlossen ist und wie die letzten ' +
    'Update-Versuche ausgegangen sind; der freie Speicherplatz auf diesem Laufwerk und ob es sich ' +
    'beschreiben lässt; und die letzten Zeilen des Update-Protokolls (Starts, Entsperrversuche und ' +
    'Update-Schritte mit ihren Uhrzeiten). Die Protokollzeilen und die Ergebnisse stammen aus ' +
    'Dateien auf diesem Laufwerk. Was diese Version von HilbertRaum selbst schreibt, dort und in den ' +
    'übrigen Details, enthält keine Dateipfade, keinen Benutzer- oder Computernamen und weder deine ' +
    'Dokumente noch deine Chats noch deine Passwörter. Auch ein anderes Programm oder eine Person ' +
    'kann in diese Dateien geschrieben haben: HilbertRaum entfernt aus ihren Zeilen die ' +
    'Benutzernamen und Ordner dieses Computers, die es erkennt, so gut es geht, aber Teile eines ' +
    'Pfads, ein Dateiname oder ein Name können stehen bleiben.',
  'updates.support.what@computer':
    'Die Details sind einfacher Text auf Englisch: die Referenz der Meldung, aus der du sie ' +
    'kopierst, falls es eine gibt, und die Versionen von HilbertRaum und vom System dieses ' +
    'Computers. Sie enthalten keine Dateipfade, keinen Benutzer- oder Computernamen und weder ' +
    'deine Dokumente noch deine Chats noch deine Passwörter.',
  'updates.support.contact': 'Füge sie in eine Nachricht an den Support ein: {contact}',

  // ---- Main-process strings (Phase 41, §3.3 two-rule boundary) ----
  // Persist-canonical set (D-L4): the DB keeps the ENGLISH value; these German values
  // are what the renderer display map shows instead.
  'main.ingest.pdfScanDetected':
    'Dieses PDF sieht aus wie ein Scan — es enthält noch keinen lesbaren Text.',
  'main.ingest.audioNeedsTranscriber':
    'Für den Audio-Import wird das Transkriptionsmodell benötigt — lade es im ' +
    'KI-Modell-Bereich herunter.',
  'main.ingest.audioNeedsEngine':
    'Für den Audio-Import wird die Sprach-Engine benötigt — installiere sie im KI-Modell-Bereich.',
  'main.ingest.audioNeedsModelAndEngine':
    'Für den Audio-Import werden das Transkriptionsmodell und die Sprach-Engine benötigt — ' +
    'füge beide im KI-Modell-Bereich hinzu.',
  'main.ingest.audioEngineUnsupported':
    'Audio-Import ist auf diesem Betriebssystem noch nicht verfügbar: Die App kann die nötige ' +
    'Sprach-Engine hier nicht installieren.',
  'main.ingest.audioUnreadable':
    'Diese Audiodatei konnte nicht gelesen werden. Wandle sie in WAV oder MP3 um und ' +
    'importiere sie noch einmal.',
  'main.ingest.audioTranscriptionFailed':
    'Die Aufnahme konnte nicht transkribiert werden. Indexiere dieses Dokument neu, um es ' +
    'noch einmal zu versuchen.',
  // #530: persist-canonical (display-mapped) — never the loader's raw line, which holds the drive path.
  'main.ingest.engineCannotRun': 'Die KI-Engine kann auf diesem Computer nicht laufen, deshalb konnte dieses Dokument nicht indexiert werden. Im Bereich „KI-Modell“ steht, was zu tun ist — versuch es danach erneut.',
  'main.ingest.engineLibraryMissing': 'Die KI-Engine kann auf diesem Computer nicht laufen, weil die Systembibliothek {library} fehlt. Im Bereich „KI-Modell“ steht, wie du das behebst — versuch es danach erneut.',
  'main.ingest.voiceEngineCannotRun': 'Die Sprach-Engine kann auf diesem Computer nicht laufen, deshalb konnte diese Aufnahme nicht transkribiert werden. Im Bereich „KI-Modell“ steht, was zu tun ist — indexiere das Dokument danach neu.',
  'main.ingest.voiceModelPathUnsupported':
    'Unter Windows kann die Sprach-Engine das Transkriptionsmodell nicht öffnen, weil ein Ordner- ' +
    'oder Dateiname im Pfad des Modells einen Umlaut, einen Akzent oder ein anderes ' +
    'Nicht-ASCII-Zeichen enthält. Lege das Modell unter einem Pfad ohne solche Zeichen ab, passe ' +
    'seinen Eintrag im Manifest des Modells an und indexiere das Dokument danach neu.',
  // #634: das Suchmodell (der E5-Embedder) ist ausgefallen — gewählt nach der Art des Fehlers, nie
  // nach seinem Text (der Text eines Startfehlers nennt die Modelldatei mit absolutem Pfad).
  'main.ingest.searchModelTimeout':
    'Das Suchmodell hat nicht rechtzeitig geantwortet, deshalb konnte dieses Dokument nicht ' +
    'indexiert werden. Versuch es noch einmal.',
  'main.ingest.searchModelCannotStart':
    'Das Suchmodell konnte nicht starten, deshalb konnte dieses Dokument nicht indexiert werden. ' +
    'Wähle im Bereich „KI-Modell“ „Alle Modelldateien prüfen“ — versuch es danach erneut.',
  'main.ingest.searchModelFailed':
    'Beim Suchmodell ist ein Fehler aufgetreten, deshalb konnte dieses Dokument nicht indexiert ' +
    'werden. Versuch es noch einmal.',
  'main.ingest.imageNeedsOcr':
    'Für den Foto-Import werden die Texterkennungs-Dateien (OCR) benötigt, die auf diesem ' +
    'Laufwerk fehlen.',
  'main.ingest.imageNeedsOcr@computer':
    'Für den Foto-Import werden die Texterkennungs-Dateien (OCR) benötigt, die nicht ' +
    'installiert sind.',
  'main.ingest.imageNoText':
    'In diesem Foto wurde kein lesbarer Text gefunden. Versuch es mit einem schärferen, ' +
    'näheren Bild der Seite.',
  'main.ingest.imageOcrFailed':
    'Dieses Foto konnte nicht gelesen werden. Indexiere es neu, um es noch einmal zu versuchen.',
  // OCR-Dateien vorhanden, aber die Erkennung startet nicht: eine Lücke in der App oder eine
  // beschädigte Sprachdatei, der Text nennt daher keine Ursache (#232, #1137).
  'main.ingest.imageOcrUnavailable':
    'Die Texterkennung (OCR) konnte nicht gestartet werden, deshalb wurde dieses Foto ohne ' +
    'lesbaren Text gespeichert. Versuch es erneut, sobald OCR verfügbar ist.',
  'main.ingest.sourceMissing': 'Die Quelldatei wurde nicht gefunden.',
  'main.ingest.interrupted':
    'Die Indexierung wurde unterbrochen, bevor sie fertig war. Indexiere neu, um es noch ' +
    'einmal zu versuchen.',
  'main.ingest.fileTooLarge':
    'Diese Datei ist zu groß, um sie sicher zu importieren. Teile sie in kleinere Dateien ' +
    'auf und versuche es noch einmal.',
  'main.ingest.tooManyChunks':
    'Dieses Dokument ist zu groß, um es vollständig zu indexieren. Teile es in kleinere ' +
    'Dateien auf und importiere die Teile.',
  'main.ingest.parseTimeout':
    'Diese Datei hat zu lange gebraucht und wurde übersprungen. Sie ist möglicherweise ' +
    'beschädigt oder extrem groß.',
  // Interpolierter persist-kanonischer Text ({ext}); kein Exakt-Match — die Display-Map
  // im Renderer erkennt ihn per Vorlagen-Regex und setzt {ext} sprachabhängig ein.
  'main.ingest.unsupportedType':
    'Dieser Dateityp wird nicht unterstützt ({ext}). Versuch TXT, PDF, DOCX, CSV oder ein ' +
    'unterstütztes Audioformat.',
  'main.rag.noContext':
    'Dazu habe ich in deinen Dokumenten nichts gefunden. Formuliere deine Frage anders oder ' +
    'prüf, welche Dokumente du gerade fragst.',
  'main.rag.reindexNeeded':
    'Deine Dokumente brauchen eine kurze Neuindexierung, bevor sie durchsucht werden können ' +
    '— sie wurden mit einem anderen Suchmodell indexiert. Öffne den Dokumente-Bereich und ' +
    'wähle „Neu indexieren“.',
  'main.chat.docTaskBusy':
    'Eine Dokumentaufgabe läuft gerade. Du kannst sie abbrechen oder warten, bis sie fertig ' +
    'ist, bevor du chattest.',
  'main.chat.defaultTitle': 'Neuer Chat',
  // EP-1 Phase 1 — siehe en.ts: Anzeige-Übersetzung des persist-kanonischen Standardtitels.
  'main.evidenceReviews.defaultTitle': 'Nachweis-Prüfung',
  'main.benchmark.warnTiny':
    'Dieses Gerät eignet sich am besten für das kleinste, schnellste Modell. Größere ' +
    'Modelle laufen möglicherweise langsam.',
  'main.benchmark.warnUnknown':
    'Wir konnten diese Hardware nicht vollständig erkennen und haben deshalb ein sicheres, ' +
    'leichtes Modell gewählt. Du kannst jederzeit ein größeres Modell ausprobieren.',
  'main.benchmark.warnDriveProbe':
    'Die Laufwerksgeschwindigkeit konnte nicht gemessen werden, die Empfehlung nutzt daher ' +
    'nur RAM und CPU.',
  'main.benchmark.warnSlowDrive':
    'Dieses Laufwerk ist eher langsam. Modelle funktionieren trotzdem, das Laden kann aber ' +
    'länger dauern.',
  'main.benchmark.warnSlowDrive@computer':
    'Dieser Computer liest Dateien eher langsam. Modelle funktionieren trotzdem, das Laden kann ' +
    'aber länger dauern.',
  'main.benchmark.warnSpeedSkipped':
    'Die Textgeschwindigkeit wurde diesmal nicht gemessen, weil das Modell mit etwas anderem ' +
    'beschäftigt war. Das Profil unten nutzt nur RAM, CPU und Laufwerksgeschwindigkeit — ' +
    'führe den Benchmark noch einmal aus, wenn nichts anderes das Modell nutzt.',
  'main.benchmark.warnSlowRead':
    'Das Lesen von diesem Laufwerk lag bei etwa {mbps} MB/s. Beim Modellstart wird die ganze ' +
    'Modelldatei mit dieser Geschwindigkeit gelesen, Modellstarts dauern auf diesem Laufwerk ' +
    'daher lange.',
  'main.benchmark.warnSlowRead@computer':
    'Das Lesen von Dateien lag auf diesem Computer bei etwa {mbps} MB/s. Beim Modellstart wird ' +
    'die ganze Modelldatei mit dieser Geschwindigkeit gelesen, Modellstarts dauern daher lange.',
  'main.benchmark.warnVeryLowTokens':
    'Die Textgenerierung war mit dem geladenen Modell ({model}) sehr langsam, daher wurde ' +
    'das zugewiesene Profil eine Stufe herabgesetzt. Wenn dieses Modell größer ist als das ' +
    'empfohlene, starte das empfohlene Modell und führe den Benchmark erneut aus.',
  'main.benchmark.warnRecommendationLowered':
    'Die Textgenerierung lag mit dem geladenen Modell ({model}) bei etwa {tps} Tokens pro ' +
    'Sekunde, daher wurde die Modell-Empfehlung eine Größenstufe herabgesetzt, damit ' +
    'Antworten auf diesem Computer schnell bleiben.',

  // Emission set (D-L5): localized at the emission site via tMain().
  'main.benchmark.locked': 'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um den Benchmark auszuführen.',
  'main.benchmark.lockedDuringRun':
    'Der Arbeitsbereich wurde während des Benchmarks gesperrt, daher wurde das Ergebnis nicht ' +
    'gespeichert. Führe den Benchmark noch einmal aus.',
  // #236: die native Rückfrage, bevor ein http(s)-Link aus einer Antwort oder einem
  // Modell-Manifest im Browser geöffnet wird.
  'main.dialog.openLink.title': 'Diesen Link im Browser öffnen?',
  'main.dialog.openLink.message': 'Diesen Link im Browser öffnen?',
  'main.dialog.openLink.site': 'Website: {site}',
  'main.dialog.openLink.truncated': 'Der Link ist hier gekürzt — nicht angezeigte Zeichen: {hidden}.',
  'main.dialog.openLink.credentials':
    'Die Adresse enthält einen Benutzernamen — geöffnet wird die Website in der Zeile „Website“.',
  'main.dialog.openLink.hint':
    'Dieser Link stammt aus einer Antwort oder einem Modell-Manifest, nicht von HilbertRaum. ' +
    'Dein Browser verbindet sich mit dieser Website.',
  'main.dialog.openLink.open': 'Öffnen',
  'main.dialog.openLink.cancel': 'Abbrechen',
  'main.dialog.unsavedReview.title':
    'Einige Änderungen an der Prüfung konnten nicht gespeichert werden.',
  'main.dialog.unsavedReview.message':
    'Einige Änderungen an der Prüfung konnten nicht gespeichert werden.',
  'main.dialog.unsavedReview.detail':
    'Wenn du jetzt schließt, gehen sie verloren. Prüfe, ob das Laufwerk noch angeschlossen ist und ' +
    'freien Speicherplatz hat, und versuch es dann erneut.',
  'main.dialog.unsavedReview.detail@computer':
    'Wenn du jetzt schließt, gehen sie verloren. Prüfe, ob auf diesem Computer Speicherplatz ' +
    'frei ist, und versuch es dann erneut.',
  'main.dialog.unsavedReview.tryAgain': 'Erneut versuchen',
  'main.dialog.unsavedReview.keepOpen': 'Offen lassen',
  'main.dialog.unsavedReview.closeAnyway': 'Trotzdem schließen',
  'main.dialog.taskRunning.title': 'Eine Dokumentaufgabe ist noch nicht fertig.',
  'main.dialog.taskRunning.message': 'Eine Dokumentaufgabe ist noch nicht fertig.',
  'main.dialog.taskRunning.detailOcr':
    'Wenn du jetzt schließt, wird das Lesen des Scans abgebrochen, und die bisher gelesenen Seiten ' +
    'gehen verloren.',
  'main.dialog.taskRunning.detailTranslation':
    'Wenn du jetzt schließt, wird die Übersetzung abgebrochen, und der bisher übersetzte Teil geht ' +
    'verloren.',
  'main.dialog.taskRunning.detailSeveral':
    'Wenn du jetzt schließt, werden die laufenden und wartenden Dokumentaufgaben abgebrochen, und ' +
    'ihre bisherige Arbeit geht verloren.',
  'main.dialog.taskRunning.keepOpen': 'Offen lassen',
  'main.dialog.taskRunning.closeAnyway': 'Trotzdem schließen',
  'main.workspace.wrongPassword':
    'Dieses Passwort hat deinen Arbeitsbereich nicht entsperrt. Prüf es und versuch es ' +
    'noch einmal.',
  'main.workspace.openFailed': 'Der Arbeitsbereich konnte nicht geöffnet werden.',
  'main.workspace.vaultDamaged':
    'Dein Passwort ist richtig, aber die Daten des Arbeitsbereichs auf dem Laufwerk sind ' +
    'beschädigt und konnten nicht geöffnet werden. Das Passwort erneut einzugeben hilft ' +
    'nicht. Lege keinen neuen Arbeitsbereich an — lass die Dateien unverändert und stelle ' +
    'den Ordner „workspace“ aus einem Backup wieder her.',
  'main.workspace.vaultDamaged@computer':
    'Dein Passwort ist richtig, aber die Daten des Arbeitsbereichs auf diesem Computer sind ' +
    'beschädigt und konnten nicht geöffnet werden. Das Passwort erneut einzugeben hilft nicht. ' +
    'Lege keinen neuen Arbeitsbereich an — lass die Dateien unverändert und stelle den Ordner ' +
    '„workspace“ aus einem Backup wieder her.',
  'main.workspace.schemaUnreadable':
    'Dein Passwort ist richtig, aber diese Version von HilbertRaum kann den Arbeitsbereich nicht ' +
    'lesen. Wahrscheinlich wurde er zuletzt mit einer neueren Version benutzt. Dein Arbeitsbereich ' +
    'ist unverändert. Um ihn zu öffnen, installiere die neuere Version: Wähle „Update aus Datei ' +
    'installieren…“. Wenn du keine Update-Datei dafür hast, kannst du eine unter ' +
    '{address}/from/{version} herunterladen. Wenn auf diesem Laufwerk nie eine neuere Version ' +
    'benutzt wurde, lass die Dateien unverändert und sieh in der Anleitung zur Fehlerbehebung im ' +
    'Ordner docs auf dem Laufwerk nach.',
  'main.workspace.schemaUnreadableNoImport':
    'Dein Passwort ist richtig, aber diese Version von HilbertRaum kann den Arbeitsbereich nicht ' +
    'lesen. Wahrscheinlich wurde er zuletzt mit einer neueren Version benutzt. Dein ' +
    'Arbeitsbereich ist unverändert. Um ihn zu öffnen, brauchst du die neuere Version. Wenn auf ' +
    'diesem Laufwerk nie eine neuere Version benutzt wurde, lass die Dateien unverändert und sieh ' +
    'in der Anleitung zur Fehlerbehebung im Ordner docs auf dem Laufwerk nach.',
  'main.workspace.schemaUnreadableNoImport@computer':
    'Dein Passwort ist richtig, aber diese Version von HilbertRaum kann den Arbeitsbereich nicht ' +
    'lesen. Wahrscheinlich wurde er zuletzt mit einer neueren Version benutzt. Dein ' +
    'Arbeitsbereich ist unverändert. Um ihn zu öffnen, brauchst du die neuere Version. Wenn auf ' +
    'diesem Computer nie eine neuere Version benutzt wurde, lass die Dateien unverändert und ' +
    'sieh in der Anleitung zur Fehlerbehebung in der HilbertRaum-Dokumentation nach.',
  'main.workspace.vaultMissing':
    'Dein Passwort ist richtig, aber die verschlüsselte Datei des Arbeitsbereichs fehlt auf dem ' +
    'Laufwerk, und es ist keine Kopie übrig, aus der sie sich wiederherstellen ließe. Lege keinen ' +
    'neuen Arbeitsbereich an. Lege die Datei an ihren Platz zurück oder stelle den Ordner ' +
    '„workspace“ aus einem Backup wieder her.',
  'main.workspace.vaultMissing@computer':
    'Dein Passwort ist richtig, aber die verschlüsselte Datei des Arbeitsbereichs fehlt auf ' +
    'diesem Computer, und es ist keine Kopie übrig, aus der sie sich wiederherstellen ließe. ' +
    'Lege keinen neuen Arbeitsbereich an. Lege die Datei an ihren Platz zurück oder stelle den ' +
    'Ordner „workspace“ aus einem Backup wieder her.',
  'main.workspace.descriptorMissing':
    'Die Datei mit dem Schlüssel deines Arbeitsbereichs (config/workspace.json) fehlt auf dem ' +
    'Laufwerk oder lässt sich nicht lesen, deshalb kann kein Passwort den Arbeitsbereich öffnen. ' +
    'Lege keinen neuen Arbeitsbereich an. Lege die Datei an ihren Platz zurück oder stelle sie aus ' +
    'einem Backup wieder her.',
  'main.workspace.descriptorMissing@computer':
    'Die Datei mit dem Schlüssel deines Arbeitsbereichs (config/workspace.json) fehlt auf diesem ' +
    'Computer oder lässt sich nicht lesen, deshalb kann kein Passwort den Arbeitsbereich öffnen. ' +
    'Lege keinen neuen Arbeitsbereich an. Lege die Datei an ihren Platz zurück oder stelle sie ' +
    'aus einem Backup wieder her.',
  'main.workspace.descriptorUnreadable':
    'Die Datei mit dem Schlüssel deines Arbeitsbereichs (config/workspace.json) lässt sich nicht ' +
    'lesen, und die verschlüsselte Datei des Arbeitsbereichs fehlt auf dem Laufwerk, deshalb kann ' +
    'kein Passwort den Arbeitsbereich öffnen. Lösche die Schlüsseldatei nicht. Stelle beide Dateien ' +
    'aus einem Backup wieder her oder lies in der Anleitung zur Fehlerbehebung nach, bevor du neu ' +
    'anfängst.',
  'main.workspace.descriptorUnreadable@computer':
    'Die Datei mit dem Schlüssel deines Arbeitsbereichs (config/workspace.json) lässt sich nicht ' +
    'lesen, und die verschlüsselte Datei des Arbeitsbereichs fehlt auf diesem Computer, deshalb ' +
    'kann kein Passwort den Arbeitsbereich öffnen. Lösche die Schlüsseldatei nicht. Stelle beide ' +
    'Dateien aus einem Backup wieder her oder lies in der Anleitung zur Fehlerbehebung nach, ' +
    'bevor du neu anfängst.',
  'main.workspace.vaultOpenFailed':
    'Dein Passwort ist richtig, aber HilbertRaum konnte das Öffnen des Arbeitsbereichs ' +
    'nicht abschließen. Der verschlüsselte Arbeitsbereich auf dem Laufwerk ist unverändert. ' +
    'Sorge für freien Speicherplatz auf dem Laufwerk und versuch es dann noch einmal. Wenn ' +
    'das nach einem Update begonnen hat, kann die vorherige HilbertRaum-Version ihn ' +
    'weiterhin öffnen.',
  'main.workspace.vaultOpenFailed@computer':
    'Dein Passwort ist richtig, aber HilbertRaum konnte das Öffnen des Arbeitsbereichs nicht ' +
    'abschließen. Der verschlüsselte Arbeitsbereich auf diesem Computer ist unverändert. Sorge ' +
    'für freien Speicherplatz auf diesem Computer und versuch es dann noch einmal. Wenn das nach ' +
    'einem Update begonnen hat, kann die vorherige HilbertRaum-Version ihn weiterhin öffnen.',
  // #242: see en.ts — the recovery file is held by another program; nothing is lost.
  'main.workspace.recoveryBlocked':
    'Der Arbeitsbereich konnte noch nicht geöffnet werden: Ein anderes Programm hält eine ' +
    'Wiederherstellungsdatei mit deinen neuesten Daten fest. Schließe alles, was das Laufwerk ' +
    'gerade prüft (Virenscanner, Suchindex, ein Dateifenster mit dem Ordner „workspace“), ' +
    'warte kurz und versuch es dann noch einmal. Es ist nichts verloren.',
  'main.workspace.recoveryBlocked@computer':
    'Der Arbeitsbereich konnte noch nicht geöffnet werden: Ein anderes Programm hält eine ' +
    'Wiederherstellungsdatei mit deinen neuesten Daten fest. Schließe alles, was den Datenordner ' +
    'von HilbertRaum gerade prüft (Virenscanner, Suchindex, ein Dateifenster mit dem Ordner ' +
    '„workspace“), warte kurz und versuch es dann noch einmal. Es ist nichts verloren.',
  'main.workspace.newer':
    'Dieser Arbeitsbereich wurde zuletzt mit einer neueren Version von HilbertRaum benutzt, deshalb ' +
    'kann diese Version ihn nicht öffnen. Dein Arbeitsbereich ist unverändert. Um ihn zu öffnen, ' +
    'installiere die neuere Version: Wähle „Update aus Datei installieren…“. Wenn du keine ' +
    'Update-Datei dafür hast, kannst du eine unter {address}/from/{version} herunterladen.',
  'main.workspace.newerInProgress':
    'Dieser Arbeitsbereich wurde zuletzt mit einer neueren Version von HilbertRaum benutzt, deshalb ' +
    'kann diese Version ihn nicht öffnen. Dein Arbeitsbereich ist unverändert. Um ihn zu öffnen, ' +
    'schließe zuerst das Update ab, das auf diesem Laufwerk begonnen wurde: Wähle „Update ' +
    'fortsetzen“.',
  'main.workspace.newerNoImport':
    'Dieser Arbeitsbereich wurde zuletzt mit einer neueren Version von HilbertRaum benutzt, ' +
    'deshalb kann diese Version ihn nicht öffnen. Dein Arbeitsbereich ist unverändert. Um ihn zu ' +
    'öffnen, brauchst du die neuere Version.',
  'main.workspace.createFailed': 'Der Arbeitsbereich konnte nicht erstellt werden.',
  'main.workspace.passwordTooShort': 'Das Passwort muss mindestens {min} Zeichen lang sein.',
  'main.workspace.exists':
    'Auf diesem Laufwerk gibt es bereits einen Arbeitsbereich, deshalb wurde kein neuer angelegt. ' +
    'Entsperre ihn mit seinem Passwort.',
  'main.workspace.exists@computer':
    'Auf diesem Computer gibt es bereits einen Arbeitsbereich, deshalb wurde kein neuer ' +
    'angelegt. Entsperre ihn mit seinem Passwort.',
  'main.workspace.plaintextNotAllowed':
    'Ein Arbeitsbereich ohne Passwort ist hier nicht erlaubt. Lege den Arbeitsbereich stattdessen ' +
    'mit einem Passwort an.',
  'main.workspace.newPasswordTooShort':
    'Das neue Passwort muss mindestens {min} Zeichen lang sein.',
  'main.workspace.unlockBeforeChange':
    'Entsperre den Arbeitsbereich, bevor du das Passwort änderst.',
  'main.workspace.wrongCurrentPassword':
    'Das stimmt nicht mit deinem aktuellen Passwort überein. Prüf es und versuch es noch einmal.',
  'main.workspace.changeFailed':
    'Das Passwort konnte nicht geändert werden. Dein aktuelles Passwort funktioniert weiterhin.',
  'main.workspace.busyPasswordChange':
    'Das Passwort des Arbeitsbereichs wird gerade geändert. Versuch es gleich noch einmal.',
  'main.workspace.busyDocumentWork':
    'Es werden noch Dokumente importiert oder neu indexiert. Warte, bis das fertig ist, und versuch ' +
    'es dann noch einmal.',
  // full-audit 2026-07-11 CODE-1a: the lock re-encrypt failed (typically a full drive).
  'main.workspace.lockFailed':
    'Der Arbeitsbereich konnte nicht gesperrt werden — er bleibt geöffnet und deine Daten ' +
    'sind sicher. Gib etwas Speicherplatz auf dem Laufwerk frei und versuch es noch einmal.',
  'main.workspace.lockFailed@computer':
    'Der Arbeitsbereich konnte nicht gesperrt werden — er bleibt geöffnet und deine Daten sind ' +
    'sicher. Gib etwas Speicherplatz auf diesem Computer frei und versuch es noch einmal.',
  'main.runtime.compatibilityMode':
    'Aus Stabilitätsgründen in den Kompatibilitätsmodus gewechselt. Alles funktioniert ' +
    'weiter — Antworten können etwas langsamer sein.',
  // Issue #182: Die spekulative Beschleunigung ist mitten in der Antwort abgestürzt. Die
  // Grafikkarte bleibt in Betrieb — nur die optionale Beschleunigung ist aus.
  'main.runtime.speedUpDisabled':
    'Eine optionale Beschleunigung wurde aus Stabilitätsgründen abgeschaltet. Das Modell ' +
    'startet neu — schick deine Nachricht bitte noch einmal.',
  // #599: ein Absturz im CPU-Modus. Der erste in dieser Sitzung startet das Modell neu, ein zweiter
  // desselben Modells lässt es beendet.
  'main.runtime.crashRestarting':
    'Das KI-Modell wurde unerwartet beendet und startet neu. Schick deine Nachricht gleich noch einmal.',
  'main.runtime.crashStopped':
    'Das KI-Modell wurde erneut unerwartet beendet und deshalb nicht neu gestartet. ' +
    'Du kannst es im KI-Modell-Bereich wieder starten.',
  // Issue #312: Keine Stufe konnte DIESES Modell laden — die Grafikkarte ist nicht die Ursache
  // und bleibt unangetastet. Das Modell benennen, nie die Hardware beschuldigen.
  'main.runtime.modelCannotLoad':
    '{model} konnte auf diesem Computer nicht geladen werden — die Antworten sind simuliert, ' +
    'bis du ein anderes Modell auswählst.',
  // #530: the OS refused to start the engine program — neither the GPU nor the model is blamed.
  'main.runtime.engineCannotRun': 'Die KI-Engine kann auf diesem Computer nicht laufen, deshalb sind die Antworten simuliert. Im Bereich „KI-Modell“ steht, was fehlt.',
  'main.engine.cannotRun': 'Die KI-Engine kann auf diesem Computer nicht laufen. Im Bereich „KI-Modell“ steht, was fehlt.',
  'main.engine.filesUnreadable':
    'Die KI-Engine konnte eine ihrer Dateien gerade nicht lesen. Vielleicht verwendet ein anderes ' +
    'Programm die Datei (zum Beispiel ein Virenscanner). Versuch es in einer Minute noch einmal.',
  'main.noModelRunning':
    'Es läuft kein KI-Modell. Öffne den KI-Modell-Bereich und starte zuerst eines.',
  'main.modelStarting': 'Das KI-Modell startet gerade. Versuch es gleich noch einmal.',
  'main.translation.noModel':
    'Zum Übersetzen wird das Übersetzungsmodell benötigt, das nicht installiert ist. Du kannst ' +
    'es im KI-Modell-Bereich herunterladen.',
  // F-7 (FA-4, Option c): Das Übersetzungsmodell konnte nicht starten — meist zu wenig
  // Arbeitsspeicher wegen des gleichzeitig geladenen Chat-Modells. Inhaltsfrei (kein Pfad, keine
  // Laufzeitdetails).
  'main.translation.startFailed':
    'Das Übersetzungsmodell konnte nicht starten — möglicherweise ist zu wenig Arbeitsspeicher ' +
    'frei. Schließe andere Programme oder starte HilbertRaum neu und versuche es dann erneut.',
  // In das erzeugte Übersetzungsdokument GESCHRIEBEN (L12) — zur Materialisierungszeit lokalisiert,
  // kein kanonisch-englischer DB-String. Der `> `-Zitatpräfix von `failedWindowNotice` bleibt.
  'main.translation.failedWindowNotice':
    '> ⚠ Dieser Teil ({part} von {total}) konnte nicht übersetzt werden — ' +
    'der Originaltext bleibt unten unverändert erhalten.',
  // Issue #58 — ebenfalls in das erzeugte Übersetzungsdokument geschrieben (L12), an der
  // Leseposition der Lücke: eine Quellseite ohne extrahierbaren Text darf nie stumm verschwinden.
  'main.translation.missingPageNotice':
    '> ⚠ Seite {page} des Originals konnte nicht übersetzt werden — ' +
    'sie enthält keinen lesbaren Text (möglicherweise eine gescannte Seite).',
  'main.translation.missingPageRangeNotice':
    '> ⚠ Die Seiten {from}–{to} des Originals konnten nicht übersetzt werden — ' +
    'sie enthalten keinen lesbaren Text (möglicherweise gescannte Seiten).',
  'main.translation.attributionLine':
    'Maschinell übersetzt von {modelId} — kann Fehler enthalten.',
  'main.model.contextExceeded':
    'Das ist zu groß für das Kontextfenster des aktuellen Modells. Erhöhe die Kontextgröße ' +
    'im Bildschirm „KI-Modell“ (eine feste Auswahl begrenzt sie) oder wähle ein kleineres Dokument.',
  'main.chat.streamInFlight': 'Für diese Unterhaltung wird bereits eine Antwort erstellt.',
  'main.chat.emptyCompletion':
    'Das Modell hat eine leere Antwort zurückgegeben. Versuche es erneut oder formuliere deine Nachricht um.',
  'main.chat.runtimeUnresponsive':
    'Das KI-Modell antwortet nicht mehr. Versuche es erneut — wenn das öfter passiert, starte das Modell im Bildschirm „KI-Modell“ neu.',
  // F-02 (Audit 2026-07-16): Der Sidecar hat mitten in der Generierung einen Fehler im offenen
  // Stream gemeldet (ChatStreamError). Inhaltsfrei — der strukturelle Grund geht nur ins lokale Log.
  'main.chat.connectionLost':
    'Das KI-Modell wurde beendet, bevor die Antwort fertig war. Schick deine Nachricht noch einmal — wenn das öfter passiert, starte das Modell im KI-Modell-Bereich neu.',
  'main.chat.streamError':
    'Beim KI-Modell ist ein Fehler aufgetreten, bevor die Antwort fertig war. Versuche es erneut — wenn das öfter passiert, starte das Modell im Bildschirm „KI-Modell“ neu.',
  // #634: der Suchschritt einer Dokumentfrage ist ausgefallen — das Suchmodell (der E5-Embedder),
  // nicht das KI-Modell. Inhalts- und pfadfrei; der Rohgrund geht nur ins lokale Log.
  'main.chat.searchModelTimeout':
    'Das Suchmodell hat nicht rechtzeitig geantwortet, deshalb konnten deine Dokumente nicht ' +
    'durchsucht werden. Versuch es noch einmal.',
  'main.chat.searchModelCannotStart':
    'Das Suchmodell konnte nicht starten, deshalb konnten deine Dokumente nicht durchsucht ' +
    'werden. Wähle im Bereich „KI-Modell“ „Alle Modelldateien prüfen“ — versuch es danach erneut.',
  'main.chat.searchModelFailed':
    'Beim Suchmodell ist ein Fehler aufgetreten, deshalb konnten deine Dokumente nicht ' +
    'durchsucht werden. Versuch es noch einmal.',
  'main.chat.nothingToRegenerate': 'Es gibt noch keine Antwort, die neu erstellt werden könnte.',
  // #613: „Noch einmal senden“ auf einer Frage, die nicht mehr die letzte Nachricht ist.
  'main.chat.nothingToResend':
    'Diese Frage ist nicht mehr die letzte Nachricht dieser Unterhaltung und kann daher nicht noch einmal gesendet werden.',
  // #132: eine EXPLIZITE Skill-Wahl (Angebots-Klick / Auswahl), die sich nicht mehr auflösen lässt,
  // lehnt ab, statt stillschweigend ohne den Skill neu zu antworten.
  'main.chat.skillUnavailable':
    'Dieser Skill ist nicht mehr verfügbar – er wurde deaktiviert oder entfernt. Aktiviere ihn unter Skills oder frage erneut ohne ihn.',
  // AUD-01: Eine neue Antwort LÖSCHT die bisherige Antwort, und der Fremdschlüssel der Nachricht
  // reißt die gesamte Nachweis-Prüfung mit — Entscheidungen, Notizen, Verknüpfungen, Exportverlauf.
  // Nichts davon steckt im Wiederherstellungs-Abbild, deshalb wird der Turn abgelehnt.
  'main.chat.reviewBlocksRegenerate':
    'Zu dieser Antwort gibt es eine Nachweis-Prüfung. Eine neue Antwort würde die Prüfung mit ' +
    'ihren Entscheidungen und Notizen löschen — stelle deine Frage stattdessen noch einmal als ' +
    'neue Nachricht.',
  'main.chat.emptyMessage': 'Eine leere Nachricht kann nicht gesendet werden.',
  'main.chat.emptyQuestion': 'Eine leere Frage kann nicht gesendet werden.',
  'main.chat.stopFirst':
    'Für diese Unterhaltung wird noch eine Antwort erstellt. Stoppe sie zuerst.',
  'main.chat.locked': 'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um zu chatten.',
  'main.busy.chat':
    'Gerade wird eine Antwort geschrieben. Warte, bis sie fertig ist (oder stoppe sie), und ' +
    'versuch es dann noch einmal.',
  'main.busy.docTask':
    'Eine Dokumentaufgabe nutzt gerade das Modell. Warte, bis sie fertig ist, oder brich sie ' +
    'ab, und versuch es dann noch einmal.',
  'main.busy.skillRun':
    'Ein Skill arbeitet gerade an einem Dokument. Warte, bis er fertig ist, oder brich ihn in ' +
    'der Leiste ab, und versuch es dann noch einmal.',
  'main.busy.benchmark':
    'Gerade läuft ein Hardware-Benchmark für diesen Computer. Versuch es in einem Moment noch einmal.',
  'main.task.unknownKind': 'Unbekannte Dokumentaufgabe.',
  'main.task.refusedChatStreaming':
    'Gerade wird eine Antwort geschrieben. Warte, bis sie fertig ist (oder stoppe sie), und ' +
    'versuch es dann noch einmal.',
  'main.task.comparePickTwo': 'Wähle genau zwei Dokumente zum Vergleichen aus.',
  'main.task.compareReindex':
    'Diese Dokumente brauchen eine kurze Neuindexierung, bevor sie verglichen werden können ' +
    '— mindestens eines wurde mit einem anderen Suchmodell vorbereitet. Öffne den ' +
    'Dokumente-Bereich, wähle „Neu indexieren“ und versuch es dann noch einmal.',
  'main.task.documentNotReady':
    'Dieses Dokument enthält noch keinen lesbaren Text. Importiere oder indexiere es zuerst ' +
    'neu und versuch es dann noch einmal.',
  'main.task.genericFailure':
    'Die Aufgabe konnte nicht abgeschlossen werden. Stell sicher, dass das Modell noch ' +
    'läuft, und versuch es dann noch einmal.',
  'main.task.expired': 'Diese Aufgabe ist nicht mehr verfügbar.',
  'main.task.translationTarget':
    'Wähle eine unterstützte Ausgangssprache und eine andere Zielsprache für die Übersetzung.',
  'main.task.sourceUnreadable':
    'Die gespeicherte Kopie dieses Dokuments konnte nicht gelesen werden. Importiere das ' +
    'Dokument neu und versuch es dann noch einmal.',
  'main.task.needsOcr':
    'Für die Texterkennung werden die OCR-Dateien benötigt, die nicht installiert sind. Lade ' +
    'sie mit „OCR-Dateien herunterladen“ beim gescannten Dokument oder im KI-Modell-Bereich ' +
    'herunter — oder ergänze sie auf einem selbst eingerichteten Laufwerk mit „fetch-runtime ' +
    '--family ocr“.',
  // Dateien vorhanden, aber die Erkennung startet nicht (#232, #1137).
  'main.task.ocrUnavailable': 'Die Texterkennung (OCR) konnte nicht gestartet werden.',
  'main.task.ocrNotAScan':
    'Nur ein PDF, das als Scan erkannt wurde oder gescannte Seiten enthält, kann auf diesem Weg ' +
    'durchsuchbar gemacht werden.',
  'main.task.ocrNoText':
    'In diesem Scan wurde kein lesbarer Text gefunden. Die Seiten sind vielleicht leer oder ' +
    'zu unscharf.',
  'main.task.ocrFailed':
    'Dieser Scan konnte nicht gelesen werden. Versuch es noch einmal — wenn es wieder nicht ' +
    'klappt, importiere das Dokument neu.',
  'main.task.documentBusyIngesting':
    'Dieses Dokument wird noch importiert oder neu indexiert. Warte, bis das abgeschlossen ' +
    'ist, und versuch es dann noch einmal.',
  'main.task.pickOneTranslate': 'Wähle genau ein Dokument zum Übersetzen aus.',
  'main.task.pickOneOcr':
    'Wähle genau ein gescanntes PDF aus, das durchsuchbar gemacht werden soll.',
  'main.task.pickOneSummarize': 'Wähle genau ein Dokument zum Zusammenfassen aus.',
  'main.task.unavailable': 'Dokumentaufgaben sind nicht verfügbar.',
  'main.task.workspaceLocked':
    'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um mit Dokumenten zu arbeiten.',
  'main.download.policyDisabled':
    'Downloads sind durch die Richtlinie dieses Laufwerks deaktiviert.',
  'main.download.networkOff':
    'Der Internetzugriff ist ausgeschaltet. Schalte zuerst „Internetzugriff für Downloads und ' +
    'Updates erlauben“ in den Einstellungen ein.',
  'main.download.alreadyRunning':
    'Es läuft bereits ein Download. Modelle werden einzeln heruntergeladen.',
  'main.download.stoppedNetworkOff':
    'Der Internetzugriff ist aus, deshalb wurde der laufende Download angehalten. Um ihn abzuschließen, schalte den Internetzugriff in den Einstellungen wieder ein.',
  'main.download.noSource': 'Das Modell „{modelId}“ hat keine Download-Quelle in seinem Manifest.',
  'main.download.sourceWithdrawn':
    'Der Anbieter von „{modelId}“ hat genau diese Datei entfernt, sie kann daher nicht mehr ' +
    'heruntergeladen werden ({reason}). Bereits installierte Modelle funktionieren weiterhin.',
  'main.download.alreadyVerified': 'Dieses Modell ist bereits heruntergeladen und verifiziert.',
  'main.download.presentUnverified':
    'Die Datei dieses Modells ist bereits vorhanden. Ihr Manifest enthält noch keine echte ' +
    'Prüfsumme, daher kann sie nicht verifiziert werden — erfasse eine mit ' +
    'verify-models --generate.',
  'main.download.licenseFirst':
    'Bitte sieh dir die Lizenz des Modells an ({license}) und akzeptiere sie, bevor du es ' +
    'herunterlädst.',
  'main.download.notEnoughSpace':
    'Auf diesem Laufwerk ist nicht genug Speicherplatz frei: Der Download braucht {needed}, ' +
    'frei sind {free}. Gib auf dem Laufwerk Speicherplatz frei oder wähle ein kleineres Modell.',
  'main.download.notEnoughSpace@computer':
    'Auf diesem Computer ist nicht genug Speicherplatz frei: Der Download braucht {needed}, frei ' +
    'sind {free}. Gib Speicherplatz frei oder wähle ein kleineres Modell.',
  'main.download.unknownJob': 'Unbekannter Download.',
  'main.download.checksumMismatch':
    'Die heruntergeladene Datei entsprach nicht der erwarteten Prüfsumme und wurde deshalb ' +
    'verworfen. Bitte versuch es noch einmal.',
  'main.download.fileMissing':
    'Die heruntergeladene Datei war vor der Verifizierung nicht mehr auffindbar.',
  'main.download.httpFailed':
    'Der Download konnte nicht starten ({reason}). Prüf die Verbindung und versuch es ' +
    'noch einmal.',
  'main.download.interrupted':
    'Der Download wurde unterbrochen ({reason}). Der fertige Teil bleibt erhalten — beim ' +
    'nächsten Start wird dort weitergemacht.',
  'main.download.writeFailed':
    'Die Modelldatei konnte nicht auf diesem Laufwerk gespeichert werden. Prüfe, ob es voll ' +
    'oder schreibgeschützt ist, und versuch es dann erneut.',
  'main.download.writeFailed@computer':
    'Die Modelldatei konnte nicht auf diesem Computer gespeichert werden. Prüfe, ob ' +
    'Speicherplatz frei ist, und versuch es dann erneut.',
  'main.download.fileTooBigForDrive':
    'Dieses Laufwerk kann keine so große Datei speichern. Das passiert bei Laufwerken im Format ' +
    'FAT32, das keine einzelne Datei ab 4 GB speichern kann. Wähle ein kleineres Modell, wenn ' +
    'eines angeboten wird. Für das Modell, das du gewählt hast, müsste HilbertRaum auf einem ' +
    'Laufwerk im Format exFAT eingerichtet werden. Formatiere dieses Laufwerk nicht neu, bevor du ' +
    'alles, was darauf gespeichert ist, an einen anderen Ort kopiert hast: Beim Formatieren wird ' +
    'das Laufwerk gelöscht.',
  'main.download.resumeDiscarded':
    'Der Server hat den falschen Teil der Datei geschickt, deshalb wurde der bisherige ' +
    'Download verworfen. Beim nächsten Start beginnt er von vorn.',
  'main.engine.alreadyRunning': 'Die KI-Engine wird bereits heruntergeladen.',
  'main.engine.noSources':
    'In dieser Kopie von HilbertRaum wurden keine Engine-Quellen gefunden (runtime-sources.yaml fehlt).',
  'main.engine.noHostBuild': 'Für diesen Computer ist keine KI-Engine verfügbar.',
  'main.engine.alreadyInstalled': 'Die KI-Engine ist bereits installiert.',
  'main.engine.unknownJob': 'Unbekannter Engine-Download.',
  'main.engine.checksumMismatch':
    'Die heruntergeladene Engine entsprach nicht ihrer erwarteten Prüfsumme und wurde verworfen. ' +
    'Bitte versuche es erneut.',
  'main.engine.fileMissing': 'Die heruntergeladene Engine fehlte, bevor sie geprüft werden konnte.',
  'main.engine.unverifiablePlaceholder':
    'Diese KI-Engine-Quelle hat keine echte Prüfsumme, daher konnte der Download nicht verifiziert und nicht installiert werden. Das Laufwerk ist möglicherweise fehlkonfiguriert.',
  'main.engine.binaryMissing':
    'Die Engine wurde heruntergeladen, konnte aber nicht entpackt werden (das Archivformat hat sich evtl. geändert).',
  'main.engine.extractFailed':
    'Die KI-Engine wurde heruntergeladen, konnte aber nicht entpackt werden. Bitte versuche es erneut.',
  'main.engine.httpFailed':
    'Der Engine-Download konnte nicht starten ({reason}). Bitte prüfe die Verbindung und versuche es erneut.',
  'main.engine.interrupted': 'Der Engine-Download wurde unterbrochen ({reason}). Bitte versuche es erneut.',
  // CODE-13 (full-audit 2026-07-11): Installation ersetzt den Ordner der laufenden Chat-Engine.
  'main.engine.runtimeRunning':
    'Die KI-Engine kann nicht ersetzt werden, während ein Modell läuft. Stoppe das Modell im ' +
    'KI-Modell-Bereich und versuche es dann erneut.',
  // F-32 (full-audit 2026-07-16): die Whisper-Installation überschreibt den Ordner, aus dem
  // whisper-cli läuft — während einer Transkription/Diktat ablehnen.
  'main.engine.transcriptionRunning':
    'Die Sprach-Engine kann nicht ersetzt werden, während Audio transkribiert wird. Warte, bis ' +
    'es fertig ist, und versuche es dann erneut.',
  // #339 P8-1: die kiwix_tools-Familie räumt runtime/kiwix-tools/<os>/ bei jeder (Neu-)Installation auf.
  'main.engine.knowledgePackToolsRunning':
    'Die Wissenspaket-Werkzeuge können nicht ersetzt werden, während ein Paket bereitgestellt wird. ' +
    'Sperre den Arbeitsbereich oder warte, bis die aktuelle Frage beantwortet ist, und versuche es dann erneut – oder starte die App neu, falls der Hinweis bleibt.',
  // #339 P8-2: die downloadEngine-Anfrage nannte etwas, das keine Engine-Familie ist.
  'main.engine.badRequest': 'Die Anfrage zur Engine-Installation wurde nicht verstanden. Bitte versuche es erneut.',
  // #532: „… neu installieren“ gibt es nur für eine Engine, deren eigene Dateien das System in dieser Sitzung als beschädigt erkannt hat.
  'main.engine.nothingToRepair':
    'Es gibt nichts zu reparieren: Die Engine wurde nicht als beschädigt erkannt.',
  // #516: ein Update ersetzt nur eine Engine, die älter ist als die Version dieser App, nie eine neuere.
  'main.engine.nothingToUpdate':
    'Es gibt nichts zu aktualisieren: Die installierten Engines haben bereits die Version ' +
    'dieser App oder sind neuer.',
  // #516: das Update hält die Engine für den Dateitausch an, das würde laufende Arbeit abbrechen.
  'main.engine.updateBusy':
    'Die KI-Engine wird gerade verwendet (eine Antwort, ein Import, eine Übersetzung oder eine Dokumentaufgabe läuft). Versuche das Update erneut, wenn sie fertig ist.',
  // #986: siehe en.ts — vor jeder Änderung abgelehnt; Zahlen wie bei main.download.notEnoughSpace.
  'main.engine.notEnoughSpace':
    'Auf diesem Laufwerk ist nicht genug Speicherplatz frei: Die Engine braucht entpackt {needed}, ' +
    'frei sind {free}. Gib auf dem Laufwerk Speicherplatz frei und versuche es dann erneut.',
  'main.engine.notEnoughSpace@computer':
    'Auf diesem Computer ist nicht genug Speicherplatz frei: Die Engine braucht entpackt ' +
    '{needed}, frei sind {free}. Gib Speicherplatz frei und versuche es dann erneut.',
  // #986: siehe en.ts — der Tausch per Umbenennen wurde verweigert; die installierte Kopie blieb, oder beide
  // Kopien blieben, und der nächste Versuch (oder Start) setzt die neue ein.
  'main.engine.filesInUse':
    'Die Engine konnte nicht ersetzt werden, weil ein anderes Programm eine ihrer Dateien verwendet ' +
    '(zum Beispiel ein Virenscanner). Versuch es in einer Minute noch einmal.',
  // #410: der In-App-Installer für die OCR-Sprachdateien (services/ocr-install.ts).
  'main.ocr.badRequest':
    'Die Anfrage zum Herunterladen der OCR-Dateien wurde nicht verstanden. Bitte versuche es ' +
    'erneut.',
  'main.ocr.alreadyRunning': 'Die OCR-Dateien werden bereits heruntergeladen.',
  'main.ocr.noSources':
    'Auf diesem Laufwerk gibt es keine Download-Liste für die OCR-Dateien. Ergänze sie ' +
    'stattdessen mit den Einrichtungsskripten des Laufwerks („fetch-runtime --family ocr“).',
  'main.ocr.sourcesMismatch':
    'Weder die Download-Liste für die OCR-Dateien auf diesem Laufwerk noch die in dieser Kopie von ' +
    'HilbertRaum nennt die Dateien, die diese Version verwendet, deshalb wurde nichts ' +
    'heruntergeladen. Ergänze die Dateien stattdessen mit den Einrichtungsskripten des Laufwerks ' +
    '(„fetch-runtime --family ocr“).',
  'main.ocr.alreadyInstalled':
    'Die OCR-Dateien sind bereits installiert. Wenn die Texterkennung trotzdem nicht angeboten ' +
    'wird, starte HilbertRaum neu.',
  'main.ocr.unsafeFolder':
    'Der Ordner „ocr“ auf diesem Laufwerk ist kein gewöhnlicher Ordner (er verweist womöglich ' +
    'an einen anderen Ort), deshalb wurde nichts geschrieben. Ersetze ihn durch einen ' +
    'gewöhnlichen Ordner namens „ocr“ und versuch es dann erneut.',
  'main.ocr.unsafeFolder@computer':
    'Der Ordner „ocr“ im Datenordner von HilbertRaum ist kein gewöhnlicher Ordner (er verweist ' +
    'womöglich an einen anderen Ort), deshalb wurde nichts geschrieben. Ersetze ihn durch einen ' +
    'gewöhnlichen Ordner namens „ocr“ und versuch es dann erneut.',
  'main.ocr.writeFailed':
    'Die OCR-Dateien konnten nicht auf diesem Laufwerk gespeichert werden. Prüfe, ob es voll ' +
    'oder schreibgeschützt ist, und versuch es dann erneut.',
  'main.ocr.writeFailed@computer':
    'Die OCR-Dateien konnten nicht auf diesem Computer gespeichert werden. Prüfe, ob ' +
    'Speicherplatz frei ist, und versuch es dann erneut.',
  'main.ocr.downloadFailed':
    'Die OCR-Dateien konnten nicht heruntergeladen werden. Prüfe die Internetverbindung und ' +
    'versuch es dann erneut.',
  'main.ocr.checksumMismatch':
    'Eine heruntergeladene OCR-Datei stimmte nicht mit ihrer erwarteten Prüfsumme überein und ' +
    'wurde verworfen — die bereits installierten Dateien wurden nicht verändert. Bitte versuche ' +
    'es erneut.',
  'main.ocr.readFailed':
    'Die OCR-Dateien auf diesem Laufwerk konnten nicht gelesen werden — das Laufwerk wurde ' +
    'womöglich entfernt, oder ein anderes Programm nutzt die Dateien. Prüfe das Laufwerk und ' +
    'versuch es dann erneut.',
  'main.ocr.readFailed@computer':
    'Die OCR-Dateien auf diesem Computer konnten nicht gelesen werden — womöglich nutzt ein ' +
    'anderes Programm die Dateien. Versuch es gleich noch einmal.',
  'main.ocr.unknownJob':
    'Dieser OCR-Download wird nicht mehr verfolgt. Starte ihn erneut, falls die Dateien noch ' +
    'fehlen.',
  'main.docs.locked': 'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um Dokumente zu verwalten.',
  'main.docs.processing':
    'Dieses Dokument wird noch verarbeitet. Warte, bis der Import fertig ist.',
  'main.docs.tooManyPaths': 'Es wurden zu viele Dateien auf einmal ausgewählt. Wähle stattdessen einen Ordner.',
  'main.docs.taskRunning':
    'Für dieses Dokument läuft eine Aufgabe. Brich sie ab oder warte, bis sie fertig ist.',
  // GAP-5 (full-audit 2026-07-11): das requireNoActiveTask-Pendant für laufende SKILL-Läufe.
  'main.docs.skillRunning':
    'Ein Skill arbeitet gerade mit diesem Dokument. Brich ihn ab oder warte, bis er fertig ist.',
  'main.docs.previewEncrypted':
    'Dieses Dokument ist verschlüsselt; entsperre den Arbeitsbereich, um es anzusehen.',
  'main.docs.previewGone':
    'Die Dokumentdatei ist nicht mehr vorhanden. Importiere sie neu, um sie anzusehen.',
  'main.docs.exportTextOnly':
    'Nur Textdokumente (Markdown, TXT, CSV) können auf diesem Weg exportiert werden.',
  'main.docs.exportEncrypted':
    'Dieses Dokument ist verschlüsselt; entsperre den Arbeitsbereich, um es zu exportieren.',
  'main.docs.exportGone':
    'Die Dokumentdatei ist nicht mehr vorhanden. Importiere sie neu, um sie zu exportieren.',
  'main.docs.exportOriginalChanged':
    'Nur deine eigene Kopie dieser Datei ist noch vorhanden, und sie hat sich seit dem Import ' +
    'geändert — sie ist also nicht mehr das Original und wurde nicht exportiert.',
  'main.docs.noStoredTranscript':
    'Für diese Aufnahme ist noch kein Transkript gespeichert. Indexiere sie neu, um sie ' +
    'noch einmal zu transkribieren.',
  'main.models.noManifests':
    'Es wurde keine Modellliste gefunden — der Ordner model-manifests fehlt.',
  'main.models.unknown': 'Dieses Modell steht nicht mehr in der Modellliste.',
  'main.models.activeUnavailable':
    '{model} ist in dieser Version von HilbertRaum nicht verfügbar und wurde deshalb nicht ' +
    'gestartet. Wähle im KI-Modell-Bereich ein anderes Modell.',
  'main.models.notChat': '„{name}“ ist kein Chat-Modell und kann hier nicht gestartet werden.',
  'main.models.startDamaged':
    'Das Modell „{name}“ hat die Dateiprüfung nicht bestanden und wurde nicht gestartet. Lade es im ' +
    'Bereich „KI-Modell“ erneut herunter.',
  'main.models.startMissing':
    'Das Modell „{name}“ kann nicht gestartet werden: Die Modelldatei ist noch nicht ' +
    'installiert.',
  'main.models.fileHeld':
    'Die Datei des KI-Modells konnte gerade nicht gelesen werden. Vielleicht verwendet ein anderes ' +
    'Programm die Datei (zum Beispiel ein Virenscanner oder eine Datensicherung). Versuch es in einer ' +
    'Minute noch einmal.',
  'main.models.startNeedsRam':
    'Das Modell „{name}“ braucht mindestens {min} GB RAM; dieser Computer hat etwa {ram} GB. Wähle ' +
    'ein kleineres Modell — die Qualität bleibt top.',
  'main.models.autoSelected':
    'Dieses Modell wird automatisch verwendet, sobald es installiert ist — es gibt nichts ' +
    'auszuwählen.',
  // F16 (audit-postmerge-2026-06-29) — siehe en.ts.
  'main.models.locked': 'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um KI-Modelle zu verwalten.',
  'main.audit.locked': 'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um die Aktivität anzuzeigen.',
  'main.settings.locked':
    'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um die Einstellungen zu ändern.',
  // Evidence Pack / Review Mode (EP-1 Phase 1) — siehe en.ts.
  'main.evidenceReviews.locked':
    'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um an Nachweis-Prüfungen zu arbeiten.',
  'main.evidenceReviews.invalidRequest': 'Diese Prüfanfrage ist ungültig.',
  'main.evidenceReviews.exportNotRecorded':
    'Das Nachweispaket konnte nicht im Exportverlauf verzeichnet werden; die exportierte Datei wurde deshalb entfernt. Es wurde nichts gespeichert — versuch den Export erneut.',
  'main.evidenceReviews.exportFileNotRecorded':
    'Die Nachweispaket-Datei wurde gespeichert, konnte aber weder im Exportverlauf verzeichnet noch entfernt werden. Ihr Hash ist nicht verzeichnet — exportiere erneut und ersetze die Datei.',
  // EP-1 P4 (Spec §28.6) — siehe en.ts.
  'main.evidenceReviews.exportOutdated':
    'Diese Prüfung ist veraltet — eine Quelle oder die Antwort hat sich seit dem Anlegen geändert. Bestätige die Änderung in der Prüfung, bevor du exportierst.',
  // BE-1 (full-audit 2026-07-10) — siehe en.ts.
  'main.settings.invalidPatch':
    'Diese Einstellungsänderung ist ungültig und wurde nicht gespeichert.',
  // S3 (full-audit-2026-06-30) — siehe en.ts.
  'main.dictation.locked':
    'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um die Spracheingabe zu verwenden.',
  // #497 — siehe en.ts.
  'main.dictation.silent':
    'Am Mikrofon ist kein Ton angekommen. Prüf, ob es stummgeschaltet ist und ob HilbertRaum es ' +
    'laut Systemeinstellungen verwenden darf, und versuch es dann noch einmal.',
  'main.dictation.tooShort': 'Die Aufnahme war zu kurz für Sprache — versuch es noch einmal.',
  // #530: the dictation refusals were English-only literals in main; the English text is unchanged.
  'main.dictation.unavailable':
    'Sprachdiktat ist noch nicht verfügbar — im Bereich „KI-Modell“ siehst du, was fehlt.',
  'main.dictation.failed': 'Das konnte nicht transkribiert werden — versuch es noch einmal.',
  'main.dictation.tooLong': 'Diese Aufnahme ist zu lang für ein Diktat. Importiere lange Aufnahmen stattdessen als Audiodatei im Bereich „Dokumente“.',
  'main.dictation.busy': 'Das letzte Diktat wird noch transkribiert — einen Moment.',
  'main.dictation.engineCannotRun': 'Die Sprach-Engine kann auf diesem Computer nicht laufen. Im Bereich „KI-Modell“ steht, was fehlt.',
  'main.dictation.voiceModelPathUnsupported':
    'Unter Windows kann die Sprach-Engine eines ihrer Modelle (das Transkriptionsmodell oder das ' +
    'Modell zur Erkennung von Sprachaktivität) nicht öffnen, weil ein Ordner- oder Dateiname im Pfad ' +
    'dieses Modells einen Umlaut, einen Akzent oder ein anderes Nicht-ASCII-Zeichen enthält. Lege ' +
    'das Modell unter einem Pfad ohne solche Zeichen ab, passe seinen Eintrag im Manifest des ' +
    'Modells an und versuch es dann noch einmal.',
  'main.preflight.readOnly':
    'Dieses Laufwerk scheint schreibgeschützt zu sein, daher kann die App ihren ' +
    'Arbeitsbereich nicht anlegen. Versuch einen anderen USB-Anschluss oder sieh in der ' +
    'Anleitung zur Fehlerbehebung nach.',
  'main.preflight.readOnly@computer':
    'HilbertRaum kann nicht in seinen Datenordner auf diesem Computer schreiben, daher kann die ' +
    'App ihren Arbeitsbereich nicht anlegen. Sieh in der Anleitung zur Fehlerbehebung nach.',
  'main.preflight.lowSpace':
    'Auf diesem Laufwerk ist wenig freier Speicherplatz. Du kannst trotzdem fortfahren, ' +
    'aber der Import großer Dokumente kann fehlschlagen, bis du Platz schaffst.',
  'main.preflight.lowSpace@computer':
    'Auf diesem Computer ist wenig Speicherplatz frei. Du kannst trotzdem fortfahren, aber der ' +
    'Import großer Dokumente kann fehlschlagen, bis du Platz schaffst.',
  'main.dialog.importDocuments': 'Dokumente importieren',
  'main.dialog.importFolder': 'Einen Ordner mit Dokumenten importieren',
  'main.dialog.exportDocument': 'Dokument exportieren',
  'main.dialog.exportOriginal': 'Originaldatei exportieren',
  'main.dialog.exportSummary': 'Zusammenfassung exportieren',
  'main.dialog.exportChat': 'Chat-Verlauf exportieren',
  'main.dialog.exportTableCsv': 'Tabelle als CSV exportieren',
  'main.dialog.exportCodeBlock': 'Codeblock als Datei speichern',
  'main.dialog.exportAudit': 'Aktivitätslog exportieren',
  'main.dialog.exportEvidencePack': 'Nachweispaket exportieren',
  'main.dialog.exportLog': 'Diagnose-Logs speichern',
  'main.dialog.filterDocuments': 'Dokumente',
  'main.dialog.filterAll': 'Alle Dateien',
  'main.dialog.importUpdate': 'Update aus Datei installieren',
  'main.dialog.filterUpdate': 'Update-Datei',
  'main.dialog.importEngine': 'KI-Engine aus Datei installieren',
  'main.dialog.filterEngine': 'KI-Engine-Dateien',
  'main.dialog.helperBlocked.title': 'Das Update konnte nicht gestartet werden.',
  'main.dialog.helperBlocked.text':
    'Das Update konnte auf diesem Computer nicht gestartet werden. Vielleicht wird es von einem ' +
    'Sicherheitsprogramm auf diesem Computer (zum Beispiel einem Virenscanner) blockiert. Dein ' +
    'Arbeitsbereich ist unverändert. HilbertRaum schließt sich jetzt. Wenn du es wieder vom Laufwerk ' +
    'startest, zeigt es dir, was du tun kannst. Wenn das Update doch noch startet, schließt sich ' +
    'diese Meldung von selbst.',
  'main.dialog.helperBlocked.ok': 'OK',
  'main.dialog.goBackBlocked.title': 'Die Rückkehr konnte nicht gestartet werden.',
  'main.dialog.goBackBlocked.text':
    'Die Rückkehr konnte auf diesem Computer nicht gestartet werden. Vielleicht wird sie von einem ' +
    'Sicherheitsprogramm auf diesem Computer (zum Beispiel einem Virenscanner) blockiert. Dein ' +
    'Arbeitsbereich ist unverändert. HilbertRaum schließt sich jetzt. Wenn du es wieder vom Laufwerk ' +
    'startest, zeigt es dir, was du tun kannst. Wenn die Rückkehr doch noch startet, schließt sich ' +
    'diese Meldung von selbst.',
  'main.zim.unavailable': 'Wissenspakete sind in dieser Sitzung nicht verfügbar.',
  // #340 Tier-2: die beiden freundlichen Fehler des Speicherpfads.
  'main.zim.articleUnavailable': 'Dieser Artikel ist gerade nicht verfügbar und konnte deshalb nicht gespeichert werden. Das Paket ist womöglich deaktiviert, entfernt oder sein Laufwerk abgezogen.',
  'main.zim.saveFailed': 'Der Artikel konnte nicht zu deinen Dokumenten hinzugefügt werden. Bitte versuch es noch einmal.',
  'main.zim.dialogTitle': 'Wissenspakete hinzufügen',
  'main.zim.filterZim': 'ZIM-Archive',
  'main.dialog.chooseImage': 'Bild auswählen',
  'main.dialog.filterImages': 'Bilder',
  // #120 Punkt 4: die IPC-Ablehnungstexte des Bild-Moduls (fast toter Text — der Renderer zeigt
  // seine eigene Code-Meldung — aber lokalisiert wie das benachbarte main.docs.locked).
  'main.images.unsupportedType':
    'Dieser Dateityp wird nicht unterstützt. Wähle ein PNG, JPEG oder WEBP.',
  'main.images.tooLarge': 'Dieses Bild ist zu groß zum Analysieren. Versuch ein kleineres Bild.',
  'main.dialog.importSkill': 'Ein Skill-Paket importieren',
  'main.dialog.importSkillFolder': 'Einen Skill-Ordner importieren',
  'main.dialog.exportSkill': 'Skill exportieren',
  'main.dialog.filterSkill': 'Skill-Paket',
  'main.dialog.exportCsv': 'Transaktionen exportieren',
  'main.dialog.filterCsv': 'CSV-Datei',
  // U5 (Audit §6.2): eigene Speicherdialog-Metadaten je Export — der EINE fest verdrahtete CSV-Dialog
  // diente zuvor jedem Export (die Schwärzung „Geschwärzte Kopie speichern“ bekam den Titel
  // „Transaktionen exportieren“ + einen .csv-Filter). Jedes Format nennt jetzt Titel/Filter/Endung selbst.
  'main.dialog.exportJson': 'Als JSON exportieren',
  'main.dialog.filterJson': 'JSON-Datei',
  'main.dialog.exportXml': 'Als XML exportieren',
  'main.dialog.filterXml': 'XML-Datei',
  'main.dialog.exportRedacted': 'Geschwärzte Kopie speichern',
  'main.dialog.exportEdited': 'Bearbeitete Kopie speichern',
  'main.dialog.filterText': 'Textdatei',
  // Phase 9 (D77): Gleiches-Format-Export — eine Word-Quelle bleibt `.docx` (Formatierung erhalten).
  'main.dialog.filterDocx': 'Word-Dokument',
  'main.collections.builtinUndeletable':
    'Die integrierte Bibliothek und „Temporär“ können nicht gelöscht werden.',
  'main.skills.locked': 'Der Arbeitsbereich ist gesperrt. Entsperre ihn, um Skills zu verwalten.',
  'main.skills.notPicked': 'Wähle das Skill-Paket zuerst über den Dateidialog aus.',
  'main.skills.incompatible':
    'Dieser Skill braucht eine neuere Version von HilbertRaum. Um ihn zu nutzen, installiere das ' +
    'Update unter Einstellungen → Updates.',
  // Tier-2-Tool-Läufe (skills plan §12.2, S11b) – freundlich, ohne Inhalte.
  'main.skills.run.unavailable': 'Das Tool dieses Skills ist gerade nicht verfügbar.',
  'main.skills.run.noDocument': 'Füge diesem Chat zuerst ein Dokument hinzu und versuche es dann erneut.',
  'main.skills.run.busy': 'Ein Skill arbeitet bereits. Lass ihn fertig werden oder brich ihn ab.',
  // U-1: eine vom Renderer übergebene Ziel-ID, die nicht im neu aufgelösten Bereich liegt (eine
  // defensive Absicherung – der Renderer bietet nur Dokumente aus dem Bereich an). Freundlich + inhaltsfrei.
  'main.skills.run.documentOutOfScope':
    'Dieses Dokument gehört nicht zu den Dokumenten dieses Chats. Wähle eines davon und versuche es erneut.',

  // ---- Dokumentorganisation — Bereiche + Aktionen (Plan §12). D-L7-Review erledigt (2026-06-14). ----
  'docs.section.heading': 'Bereiche',
  'docs.section.library': 'Bibliothek',
  'docs.section.projects': 'Projekte',
  'docs.mode.aria': 'Ansicht der Dokumente',
  'docs.mode.documents': 'Meine Dokumente',
  'docs.mode.packs': 'Wissenspakete',
  'docs.filter.placeholder': 'Nach Name filtern…',
  'docs.filter.aria': 'Dokumente nach Name filtern',
  'docs.filter.noMatch': 'Kein Dokument passt zu „{query}“.',
  'docs.empty.packsLine': 'Oder füge ein Wissenspaket hinzu — eine Offline-Wikipedia, aus der der Chat antworten kann.',
  'docs.empty.packsAction': 'Wissenspakete',
  // Gruppenüberschrift über den System-Ablagen (Bibliothek / Temporär / Erstellt / Archiviert), §11.6.
  'docs.section.temporary': 'Temporär',
  'docs.section.generated': 'Erstellt',
  'docs.section.archived': 'Archiviert',
  'docs.section.all': 'Alle Dokumente',
  'docs.section.newProject': 'Neues Projekt',
  // Die gesamte Dokumente-Unternavigation ein-/ausklappen (§11.6 — die Liste nutzt dann die volle Breite).
  'docs.rail.hide': 'Bereiche ausblenden',
  'docs.rail.show': 'Bereiche einblenden',
  'docs.project.createTitle': 'Projekt erstellen',
  'docs.project.namePlaceholder': 'Projektname',
  'docs.project.nameAria': 'Projektname',
  'docs.project.create': 'Erstellen',
  'docs.project.rename': 'Umbenennen',
  'docs.project.renameTitle': 'Projekt umbenennen',
  'docs.project.archive': 'Archivieren',
  'docs.project.unarchive': 'Aus dem Archiv holen',
  'docs.project.delete': 'Projekt löschen',
  'docs.project.deleteTitle': 'Dieses Projekt löschen?',
  'docs.project.deleteBody': 'Wähle, was mit den Dokumenten dieses Projekts geschehen soll:',
  'docs.project.deleteKeep': 'Nur das Projekt entfernen — Dokumente behalten',
  'docs.project.deleteKeepHint': 'Die Dokumente bleiben in deiner Bibliothek und in anderen Projekten.',
  'docs.project.deleteWith': 'Das Projekt und die nur hier abgelegten Dokumente löschen',
  'docs.project.deleteWithHint':
    'Nur Dokumente, die nicht in deiner Bibliothek oder einem anderen Projekt liegen, werden gelöscht. Bibliothekswissen bleibt unberührt.',
  'docs.project.archivedNote':
    'Archiviert — als Quelle ausgeblendet, die Dokumente bleiben aber anderswo beantwortbar.',
  'docs.project.options': 'Projektoptionen',
  'docs.action.moveToProject': 'In Projekt verschieben…',
  'docs.action.addToLibrary': 'In Bibliothek behalten',
  'docs.action.removeFromProject': 'Aus diesem Projekt entfernen',
  'docs.action.markTemporary': 'Als temporär markieren',
  'docs.action.markPermanent': 'Als dauerhaft markieren',
  'docs.action.archive': 'Archivieren',
  'docs.action.unarchive': 'Aus dem Archiv holen',
  'docs.action.chooseProject': 'Projekt auswählen',
  'docs.chip.library': 'Bibliothek',
  'docs.chip.temporary': 'Temporär',
  'docs.chip.generated': 'Erzeugt',
  'docs.chip.archived': 'Archiviert',
  'docs.bulk.selected.one': '{count} ausgewählt',
  'docs.bulk.selected.other': '{count} ausgewählt',
  'docs.selectionAria': 'Aktionen für die ausgewählten Dokumente',
  'docs.bulk.delete': 'Löschen',
  'docs.bulk.deleteConfirm.title.one': '{count} Dokument löschen?',
  'docs.bulk.deleteConfirm.title.other': '{count} Dokumente löschen?',
  'docs.bulk.deleteConfirm.body':
    'Damit werden die ausgewählten Dokumente, ihr extrahierter Text und ihr Suchindex ' +
    'dauerhaft aus deinem Arbeitsbereich entfernt. Die Originaldateien außerhalb des ' +
    'Arbeitsbereichs bleiben unberührt.',
  'docs.empty.section': 'Hier ist noch nichts.',

  // ---- Dokumentorganisation — intelligente Ansichten (Plan §7.6/§12.1, Phase E). ----
  // D-L7-Review erledigt (2026-06-14).
  'docs.smart.recentlyAdded': 'Kürzlich hinzugefügt',
  'docs.smart.unfiled': 'Nicht einsortiert',
  'docs.smart.attention': 'Braucht Aufmerksamkeit',
  'docs.smart.attentionTitle': 'Fehlgeschlagene Importe und Dokumente, die neu aufbereitet werden müssen',
  // „Mehr“-Aufklappen der Ansichten: die selteneren Diagnose-Ansichten klappen dahinter auf (§11.6).
  'docs.smart.more': 'Mehr',
  'docs.provenance.staleBadge': 'Veraltet',
  'docs.provenance.staleChanged': 'Eine Quelle hat sich seit der Erstellung geändert — zum Aktualisieren neu ausführen.',
  'docs.provenance.staleRemoved': 'Eine Quelle wurde seit der Erstellung entfernt — zum Aktualisieren neu ausführen.',

  // ---- Chat — zusammengesetzter Quellenbereich (Plan §13). D-L7-Review erledigt (2026-06-14). ----
  'chat.scope.library': 'Bibliothek',
  'chat.scope.projectNamed': 'Projekt „{name}“',
  'chat.scope.projectCount.one': '{count} Projekt',
  'chat.scope.projectCount.other': '{count} Projekte',
  // ---- Knowledge packs (ZIM wave: ScopePopover / SourcesDisclosure / ArticleModal / PacksPanel) ----
  'chat.scope.packsTitle': 'Wissenspakete',
  'chat.scope.packUnavailable': 'nicht verfügbar',
  'chat.scope.packNamed': 'Paket „{name}“',
  // #340: der Chip nennt ein angehaktes, aber deaktiviertes / nicht verfügbares Paket MIT diesem Zustand.
  'chat.scope.packNamedState': 'Paket „{name}“ ({state})',
  'chat.scope.packCount.one': '{count} Wissenspaket',
  'chat.scope.packCount.other': '{count} Wissenspakete',
  // Dokumente-Schalter (#301 P4, Befund M10): die ausdrückliche Wahl „aus den Paketen
  // antworten, nicht aus meinen Dokumenten“. Der Hinweis nennt, was AN bleibt — Dateien im
  // Chat werden nie verworfen.
  'chat.scope.documentsToggle': 'Meine Dokumente durchsuchen',
  'chat.scope.documentsToggleHint':
    'Aus: Antworten kommen nur aus den angehakten Wissenspaketen. Dateien in diesem Chat werden weiterhin genutzt.',
  'chat.scope.documentsOffSuffix': 'Dokumente aus',
  'chat.scope.documentsOffNoPacks': 'keine Quellen — Dokumente einschalten oder ein Wissenspaket anhaken',
  // D6 (#301 P4, Plan §9.21 (e)8): ein ANGEHAKTES Paket, das nicht mitwirken kann, bleibt
  // abwählbar und nennt den Grund. Nichts wird versteckt — auch ein aus der Verwaltung
  // verschwundenes Paket bleibt als abwählbare Zeile sichtbar.
  'chat.scope.packDisabled': 'deaktiviert',
  'chat.scope.packRemoved': 'Entferntes Paket',
  'chat.scope.packLimit.one': 'Bis zu {count} Wissenspaket pro Chat',
  'chat.scope.packLimit.other': 'Bis zu {count} Wissenspakete pro Chat',
  // ---- Ergebnisse je Wissenspaket und Frage (#301 P4, Befunde M6/M7 — PackOutcomesNotice) ----
  // Eine Zeile pro angehaktem Paket: durchsucht mit Fundstellenzahl, oder nicht durchsucht /
  // fehlgeschlagen mit festem Grund. CODES bilden auf diesen Text ab — nie ein Pfad, ein
  // Dateiname oder die Fehlerausgabe eines Werkzeugs.
  'chat.packs.outcome.summary':
    'Wissenspakete: {searched} durchsucht · {other} nicht durchsucht oder fehlgeschlagen',
  'chat.packs.outcome.removedPack': 'ein entferntes Paket',
  'chat.packs.outcome.passages.one': '{count} Fundstelle',
  'chat.packs.outcome.passages.other': '{count} Fundstellen',
  'chat.packs.outcome.unknown': 'Wissenspakete: für diese ältere Antwort nicht festgehalten',
  'chat.packs.outcome.searched': 'durchsucht',
  'chat.packs.outcome.selection-limit': 'nicht durchsucht: Auswahlgrenze (12 pro Chat)',
  'chat.packs.outcome.removed': 'nicht durchsucht: Paket entfernt',
  'chat.packs.outcome.disabled': 'nicht durchsucht: Paket deaktiviert',
  'chat.packs.outcome.file-missing': 'nicht durchsucht: Datei fehlt',
  'chat.packs.outcome.identity-mismatch': 'nicht durchsucht: anderes Archiv an diesem Ort',
  'chat.packs.outcome.newer-format': 'nicht durchsucht: neueres ZIM-Format',
  'chat.packs.outcome.not-served': 'nicht durchsucht: Namenskonflikt mit einem anderen Paket',
  'chat.packs.outcome.not-searchable': 'nicht durchsucht: kein Volltextindex',
  'chat.packs.outcome.tools-missing': 'nicht durchsucht: kiwix-tools nicht installiert',
  'chat.packs.outcome.mode': 'nicht durchsucht: Ganzdokument-Antworten lesen nur das Dokument',
  'chat.packs.outcome.search-failed': 'fehlgeschlagen: Suchfehler',
  'chat.packs.outcome.read-failed': 'fehlgeschlagen: kein Artikel konnte gelesen werden',
  'chat.packs.outcome.timeout': 'fehlgeschlagen: Zeitüberschreitung',
  'chat.packs.outcome.deadline': 'nicht durchsucht: keine Zeit mehr für diese Frage',
  'chat.packs.outcome.server-restarted':
    'fehlgeschlagen: der Paketserver wurde während dieser Frage neu gestartet',
  'chat.sources.openArticle': 'Artikel öffnen',
  'chat.article.title': 'Artikel',
  'chat.article.from': 'Aus {archive} – Offline-Kopie',
  'chat.article.loading': 'Artikel wird geladen…',
  'chat.article.unavailable': 'Dieser Artikel ist gerade nicht verfügbar. Das Paket ist möglicherweise deaktiviert, entfernt oder das Laufwerk nicht angeschlossen.',
  'chat.article.partial': 'Nur der erste Teil dieses Artikels konnte angezeigt werden.',
  // #340 Tier-2 (D-Z21): die Aktion „In meine Dokumente speichern“ im Artikelfenster.
  'chat.article.save': 'In meine Dokumente speichern',
  'chat.article.saveAria': 'In meine Dokumente speichern: {title}',
  'chat.article.saving': 'Wird in deine Dokumente gespeichert …',
  'chat.article.saved': 'In deinen Dokumenten gespeichert als „{title}“. Er bleibt auch ohne das Paket durchsuchbar.',
  'chat.article.alreadySaved': 'Dieser Artikel ist bereits in deinen Dokumenten als „{title}“.',
  // ---- #301 P6 (a11y pass; plan §9.23 (b)4/(b)6 and decision (c)5) — BEGIN -----------------
  'chat.scope.packMissing': 'Datei fehlt',
  'chat.scope.packMismatch': 'anderes Archiv an diesem Ort',
  'chat.scope.packNotSearchable': 'kein Volltextindex',
  'chat.sources.openArticleNamed': 'Artikel öffnen: {title}',
  // ---- #301 P6 — END ------------------------------------------------------------------------
  'packs.add': 'Pakete hinzufügen…',
  'packs.addBusy': 'Wird hinzugefügt…',
  'packs.refresh': 'Aktualisieren',
  'packs.lead': 'Offline-Nachschlagewerke (ZIM-Dateien, zum Beispiel eine Offline-Wikipedia), aus denen der Chat antworten kann. Dateien werden an Ort und Stelle genutzt und nie kopiert: Leg sie in den zim-Ordner des Laufwerks oder füge sie hier hinzu.',
  'packs.lead@computer':
    'Offline-Nachschlagewerke (ZIM-Dateien, zum Beispiel eine Offline-Wikipedia), aus denen der ' +
    'Chat antworten kann. Dateien werden an Ort und Stelle genutzt und nie kopiert: Füge sie ' +
    'hier hinzu.',
  'packs.summary.count.one': '{count} Paket',
  'packs.summary.count.other': '{count} Pakete',
  'packs.summary.enabled.one': '{count} aktiv',
  'packs.summary.enabled.other': '{count} aktiv',
  'packs.summary.size': '{size} insgesamt',
  'packs.loading': 'Pakete werden geladen…',
  'packs.refreshing': 'Pakete werden gesucht…',
  'packs.emptyTitle': 'Noch keine Wissenspakete',
  'packs.emptyLine': 'Lade ein einteiliges .zim-Archiv von library.kiwix.org herunter und füge es hier hinzu oder kopiere es in den zim-Ordner des Laufwerks.',
  'packs.emptyLine@computer':
    'Lade ein einteiliges .zim-Archiv von library.kiwix.org herunter und füge es hier hinzu.',
  'packs.copyLibrary': 'Adresse der Bibliothek kopieren',
  'packs.copiedToast': 'library.kiwix.org kopiert',
  'packs.copyFailed': 'Kopieren nicht möglich – die Adresse lautet library.kiwix.org',
  'packs.setup.title': 'Einmalige Einrichtung: die Wissenspaket-Werkzeuge',
  'packs.toolsMissing':
    'Die kiwix-tools-Programme sind nicht installiert; Pakete können daher nicht hinzugefügt ' +
    'oder durchsucht werden. Der Installationsschritt steht in der Fehlerbehebung unter „Das ' +
    'Panel meldet, dass kiwix-tools fehlen“.',
  // #339 P8-2 (die Entscheidung des Owners, 2026-09-06): die Installations-Aktion des Panel-
  // Hinweises — derselbe Bestätigungsdialog wie bei einem Modell-Download
  // (`KnowledgePackToolsDialog.tsx`); Bestätigen ruft `downloadEngine({ families: ['kiwix_tools'] })`.
  'packs.tools.install': 'Wissenspaket-Werkzeuge installieren…',
  'packs.tools.confirm.title': 'Wissenspaket-Werkzeuge installieren?',
  'packs.tools.confirm.explain':
    'kiwix-tools {version} — die Programme, die Wissenspakete (ZIM-Archive) bereitstellen — ' +
    'werden von der unten angezeigten Adresse heruntergeladen und vor der Nutzung geprüft. Sie ' +
    'sind optional: Chat und Dokumente funktionieren auch ohne sie.',
  'packs.tools.confirm.hint':
    'Der Download wird vor der Nutzung geprüft, und nichts über dich oder deine Dokumente wird ' +
    'gesendet. Die Werkzeuge werden nur für Wissenspakete gebraucht.',
  'packs.tools.confirm.ack':
    'Ich habe die {license}-Lizenzbedingungen von kiwix-tools gelesen und akzeptiere sie',
  'packs.tools.confirm.start': 'Download starten',
  'packs.tools.sizeUnknown': 'unbekannt',
  'packs.tools.progress': 'Wissenspaket-Werkzeuge werden installiert… {pct}\u00A0%',
  'packs.tools.downloadingNoTotal': 'Wissenspaket-Werkzeuge werden installiert…',
  'packs.tools.verifying': 'Wissenspaket-Werkzeuge werden geprüft…',
  'packs.tools.extracting': 'Wissenspaket-Werkzeuge werden entpackt…',
  'packs.tools.failed': 'Installation der Wissenspaket-Werkzeuge fehlgeschlagen.',
  'packs.tools.doneToast': 'Wissenspaket-Werkzeuge installiert',
  'packs.addedToast.one': 'Wissenspaket hinzugefügt',
  'packs.addedToast.other': '{count} Wissenspakete hinzugefügt',
  // #301 P5, Fund L1 (Plan §9.19 (c)3): die Ergebnisse des typisierten Hinzufügen-DTOs.
  'packs.addPartial': '{failed} von {total} Archiven konnten nicht hinzugefügt werden.',
  'packs.addFailed.notAZim': 'Die gewählte Datei ist kein lesbares ZIM-Archiv.',
  'packs.addFailed.toolsMissing':
    'Die kiwix-tools-Programme sind nicht installiert; Pakete können daher nicht hinzugefügt ' +
    'oder durchsucht werden. Der Installationsschritt steht in der Fehlerbehebung unter „Das ' +
    'Panel meldet, dass kiwix-tools fehlen“.',
  'packs.addFailed.manager': 'Das Archiv konnte nicht von kiwix-manage gelesen werden. Prüfe, ob die Datei vollständig ist, und versuch es noch einmal.',
  // #340 (Owner-Entscheid 2026-09-06, Option M): das fest eingestellte kiwix-manage 3.8.1
  // liest ein Nicht-ASCII-Zeichen auf seiner Windows-Befehlszeile falsch. Seit #787 bekommt es
  // jeden Pfad in ASCII-Schreibweise, wo es vom Ordner der App aus eine gibt; übrig bleibt der
  // Dateiname oder ein Ordner außerhalb des Ordners der App. Nennt Ursache und Abhilfe — nie den
  // rohen Pfad.
  'packs.addFailed.pathUnsupported': 'Unter Windows kann kiwix-manage dieses Archiv nicht lesen, weil sein Datei- oder Ordnername einen Umlaut, einen Akzent oder ein anderes Nicht-ASCII-Zeichen enthält. Kopier die Datei unter einem Namen ohne solche Zeichen in den „zim“-Ordner des Laufwerks und füge sie erneut hinzu.',
  'packs.addFailed.pathUnsupported@computer':
    'Unter Windows kann kiwix-manage dieses Archiv nicht lesen, weil sein Datei- oder ' +
    'Ordnername einen Umlaut, einen Akzent oder ein anderes Nicht-ASCII-Zeichen enthält. Kopier ' +
    'die Datei an einen Ort, an dem weder die Ordner noch der Dateiname solche Zeichen ' +
    'enthalten, und füge sie erneut hinzu.',
  'packs.addFailed.newerFormat':
    'Dieses Archiv nutzt ein neueres ZIM-Format, als diese Version von HilbertRaum lesen kann. ' +
    'Deshalb wurde das Archiv nicht hinzugefügt. Eine neuere Version von HilbertRaum kann es ' +
    'vielleicht hinzufügen.',
  'packs.addFailed.other': 'Das Archiv konnte nicht hinzugefügt werden.',
  'packs.removedToast': 'Wissenspaket entfernt',
  'packs.articleCount.one': '{count} Artikel',
  'packs.articleCount.other': '{count} Artikel',
  'packs.state.enabled': 'Aktiv',
  'packs.state.disabled': 'Deaktiviert',
  'packs.state.missing': 'Datei fehlt',
  'packs.state.missingTitle': 'Die Archivdatei wurde nicht gefunden – ist das Laufwerk angeschlossen?',
  'packs.state.identityMismatch': 'Anderes Archiv',
  'packs.state.identityMismatchTitle': 'Die Datei an diesem Speicherort ist ein anderes Archiv – dieses Paket entfernen und die Datei erneut hinzufügen',
  'packs.state.newerFormat': 'Neueres Format',
  'packs.state.newerFormatTitle':
    'Dieses Archiv nutzt ein neueres ZIM-Format, als diese Version von HilbertRaum lesen kann. ' +
    'Deshalb wird das Archiv nicht verwendet. Eine neuere Version von HilbertRaum kann es vielleicht ' +
    'verwenden.',
  // #301 P6 (Plan §9.23 (a) Zeile 5, (c)5): durch die `/suggest`-Sondierung am Ende eines
  // Abgleichs bestätigt (P4 M7) — das Paket bleibt aktiv/lesbar, wird bei der Frage nur übersprungen.
  'packs.state.notSearchable': 'Kein Volltextindex',
  'packs.state.notSearchableTitle':
    'Dieses Archiv hat keinen Volltextindex. Beim Fragen wird es übersprungen, seine Artikel bleiben aber lesbar.',
  // #340 (rag-design D-Z16): ein Merkmal der bereitgestellten Bibliothek aus `packs:status.excluded` —
  // zwei Dateien ergeben denselben Servernamen, und libkiwix behält nur das frühere Archiv.
  'packs.state.notServed': 'Nicht bereitgestellt',
  'packs.state.notServedTitle':
    'Der Dateiname kollidiert mit „{title}“, deshalb wird nur dieses Paket bereitgestellt – diese Datei umbenennen, um beide zu nutzen.',
  'packs.state.notServedTitleUnknown':
    'Der Dateiname kollidiert mit dem eines anderen Pakets, deshalb wird nur jenes bereitgestellt – diese Datei umbenennen, um beide zu nutzen.',
  'packs.switchLabel': '{title} in Chats nutzen',
  'packs.ask': 'Dieses Paket fragen',
  'packs.askTitle': 'Einen Chat öffnen, der nur aus diesem Paket antwortet',
  'packs.rowMenu': 'Weitere Aktionen für {title}',
  'packs.remove': 'Entfernen',
  'packs.listLabel': 'Wissenspakete',
  'packs.removeTitle': 'Dieses Wissenspaket entfernen?',
  'packs.removeConfirm': 'Paket entfernen',
  'packs.removeBody':
    'Das Paket wird nur aus HilbertRaum entfernt – die Archivdatei auf dem Laufwerk bleibt ' +
    'unangetastet. Chats, die es genutzt haben, greifen einfach nicht mehr darauf zu.',
  'chat.scope.docCount.one': '{count} Dokument',
  'chat.scope.docCount.other': '{count} Dokumente',
  'chat.scope.filesInChat.one': '{count} Datei in diesem Chat',
  'chat.scope.filesInChat.other': '{count} Dateien in diesem Chat',
  'chat.scope.sourcesTitle': 'Wähle deine Quellen',
  'chat.scope.librarySource': 'Bibliothek',
  'chat.scope.librarySourceHint': 'Deine gesamte Wissensbasis',
  'chat.scope.specificToggle': 'Bestimmte Dokumente…',
  'chat.scope.allTap': 'Alle Dokumente',
  // full-audit 2026-07-11 CODE-31: In einem Chat mit angehängten Dateien bedeutet der leere
  // explizite Bereich „nur diese Dateien" (resolveScope nimmt die Anhänge dazu — D71), nicht
  // den ganzen Bestand — der Zurücksetzen-Knopf sagt dort, was er wirklich tut.
  'chat.scope.attachmentsOnlyTap': 'Nur die Dateien in diesem Chat',
  'chat.scope.filesInChatLine': 'Dateien in diesem Chat',
  // #571 — siehe en.ts.
  'chat.scope.attachmentNotReadable': '{name} (noch nicht lesbar)',
  'chat.scope.attachmentFailedHint':
    'Eine Datei, die noch nicht lesbar ist, trägt nichts zu den Antworten bei. Im Bereich „Dokumente“ ' +
    'siehst du, warum – und was zu tun ist.',
  'chat.scope.noProjects': 'Noch keine Projekte',
  'chat.scope.noPacks': 'Noch keine Wissenspakete.',
  'chat.scope.addPacks': 'Pakete hinzufügen…',
  'chat.scope.archivedFallback': 'Dieses Projekt wurde archiviert — Antwort aus deiner Bibliothek.',
  // Beta-Feedback Phase 4 (#26/D71): der immer sichtbare „Antwortet aus:“-Chip am Eingabefeld.
  'chat.scope.answeringFrom': 'Antwortet aus: {source}',
  'chat.scope.wholeLibrary.one': 'deine gesamte Bibliothek — {count} Dokument',
  'chat.scope.wholeLibrary.other': 'deine gesamte Bibliothek — {count} Dokumente',
  // Eine Datei an einen bestehenden Bibliotheks-Dokument-Chat anhängen bietet einmalig die Wahl
  // zwischen Einschränken und ganzer Bibliothek (#26/D71), pro Gespräch dauerhaft nach der Antwort.
  'chat.scope.narrowTitle': 'Nur aus dieser Datei antworten?',
  'chat.scope.narrowBody':
    'Du hast {name} hinzugefügt. Nur diese Datei fragen oder weiterhin aus deiner gesamten Bibliothek antworten?',
  'chat.scope.narrowJust': 'Nur diese Datei',
  'chat.scope.narrowWhole': 'Gesamte Bibliothek',

  // ---- Chat — Datei an einen Chat anhängen / hineinziehen (Plan §11.2/§13.5, Phase C) ----
  // D-L7-Review erledigt (2026-06-14).
  'chat.attach.button': 'Dateien anhängen',
  'chat.attach.drop': 'Dateien hier ablegen, um sie in diesem Chat zu verwenden',
  'chat.attach.processing': '{name} wird verarbeitet…',
  'chat.attach.added': '{name} zu diesem Chat hinzugefügt',
  'chat.attach.newDocChat': 'Neuer Dokument-Chat für {name} gestartet',
  'chat.attach.failed': '{name} konnte diesem Chat nicht hinzugefügt werden.',
  // FE-C: ein Drop mit Dateien, der keine Datei auf der Festplatte ergab (z. B. aus dem Browser
  // gezogen) – wird angezeigt statt still zu scheitern (Begleitung zur FE-A-Korrektur).
  'chat.attach.dropUnsupported':
    'Konnte das nicht hinzufügen – bitte eine auf dem Computer gespeicherte Datei hierher ziehen.',
  // CH-6 (#148): der Fortschritts-Poll des Datei-Imports ist abgerissen – der Import selbst
  // kann trotzdem fertig werden; ehrlich sagen, wo das Ergebnis zu finden ist.
  'chat.attach.trackFailed':
    'Der Datei-Import konnte nicht weiter verfolgt werden – das Ergebnis steht unter Dokumente.',
  // #570 — siehe en.ts.
  'chat.attach.scanned':
    '{name} sieht wie ein Scan aus und kann deshalb noch nicht gelesen werden. Nutze im Bereich ' +
    '„Dokumente“ „Durchsuchbar machen (OCR)“ dafür. Danach gehört die Datei von selbst zu diesem Chat – ' +
    'du musst sie nicht erneut anhängen.',
  'chat.attach.photoNeedsOcr':
    '{name} ist das Foto einer Seite. Zum Lesen braucht es die OCR-Dateien, die noch nicht ' +
    'installiert sind. Nutze im Bereich „Dokumente“ „OCR-Dateien herunterladen“ und danach ' +
    '„Erneut versuchen“ für die Datei. Danach gehört sie von selbst zu diesem Chat – du musst ' +
    'sie nicht erneut anhängen.',
  'chat.attach.goToDocuments': 'Zu den Dokumenten',

  // ---- Bilder — „Frag ein Bild" (image-understanding §5/§11, Phase V3) ----
  // Visuelles Verstehen EINES lokalen PNG/JPEG über ein lokales KI-Modell — getrennt von
  // OCR (Dokumente) und von jeder Bildgenerierung (nie gebaut). Nichts wird gespeichert.
  'images.title': 'Ein Bild verstehen',
  'images.empty.body':
    'Stell Fragen zu einem Screenshot, Diagramm, Formular, Beleg oder Foto. Alles bleibt lokal.',
  'images.avail.noModel': 'Bildverständnis braucht ein lokales KI-Bildmodell.',
  'images.avail.noRuntime': 'Bildverständnis braucht zuerst die installierte KI-Engine.',
  'images.avail.incompatible': 'Das installierte KI-Bildmodell braucht eine neuere KI-Engine.',
  'images.avail.damaged':
    'Das installierte KI-Bildmodell hat die Dateiprüfung nicht bestanden. Lade es im Bereich ' +
    '„KI-Modell“ erneut herunter.',
  'images.avail.cta': 'Zum KI-Modell',
  'images.avail.ocrPointer': 'Gescannte Dokumente? Nutze „Durchsuchbar machen (OCR)“ im Bereich „Dokumente“.',
  'images.drop.title': 'Bild hier ablegen',
  'images.drop.choose': 'oder ein Bild auswählen',
  'images.drop.types': 'PNG, JPEG oder WEBP',
  'images.drop.busy': 'Eine Analyse läuft. Warten Sie, bis sie fertig ist, um eine neue zu starten.',
  'images.back': 'Zurück zu den Analysen',
  'images.preview.remove': 'Entfernen',
  'images.preview.replace': 'Ersetzen',
  'images.preview.alt': 'Ausgewähltes Bild',
  'images.chip.summarize': 'Dieses Bild zusammenfassen',
  'images.chip.summarize.prompt':
    'Fasse den sichtbaren Inhalt dieses Bildes zusammen. Nenne alles Wichtige oder Ungewöhnliche.',
  'images.chip.extractText': 'Sichtbaren Text erfassen',
  'images.chip.extractText.prompt':
    'Erfasse den sichtbaren Text, den du lesen kannst. Erhalte Zeilenumbrüche, wo es hilft. Sag, wenn Text unklar ist.',
  'images.chip.explainChart': 'Dieses Diagramm erklären',
  'images.chip.explainChart.prompt':
    'Erkläre, was dieses Diagramm zu zeigen scheint. Nenne Achsen, Beschriftungen, Trends und jede Unsicherheit.',
  'images.chip.readForm': 'Dieses Formular lesen',
  'images.chip.readForm.prompt':
    'Nenne die wichtigsten sichtbaren Felder und Werte in diesem Formular. Schreibe „unklar“, wo du etwas nicht lesen kannst.',
  'images.chip.importantDetails': 'Wichtige Details finden',
  'images.chip.importantDetails.prompt':
    'Liste die wichtigsten sichtbaren Details auf. Leite nichts ab, was nicht sichtbar ist.',
  'images.chip.whatNotice': 'Worauf sollte ich achten?',
  'images.chip.whatNotice.prompt':
    'Worauf sollte ich in diesem Bild achten? Nenne nur die auffälligsten sichtbaren Elemente.',
  'images.composer.placeholder': 'Frag etwas zu diesem Bild…',
  'images.composer.ask': 'Fragen',
  'images.answer.localNote': 'Lokal aus dem ausgewählten Bild erzeugt.',
  'images.answer.copy': 'Kopieren',
  'images.answer.copied': 'Kopiert',
  // full-audit 2026-07-11 CODE-36: fehlgeschlagenes Kopieren bekommt die PreviewModal-Rückmeldung.
  'images.answer.copyFailed': 'Kopieren in die Zwischenablage nicht möglich',
  'images.answer.tryAgain': 'Erneut versuchen',
  'images.answer.reading': 'Bild wird gelesen…',
  'images.answer.starting': 'KI-Bildmodell wird gestartet…',
  'images.answer.stop': 'Stopp',
  'images.answer.stopped': 'Gestoppt.',
  'images.err.tooLarge': 'Dieses Bild ist zu groß zum Analysieren. Versuch ein kleineres Bild.',
  'images.err.unsupported': 'Dieser Dateityp wird nicht unterstützt. Wähle ein PNG, JPEG oder WEBP.',
  // #124: HEIC per Endung erkannt — konkreter Hinweis statt der allgemeinen Meldung.
  'images.err.heic':
    'iPhone-HEIC-Fotos werden noch nicht unterstützt. Wandle das Foto zuerst in JPEG um.',
  // #539 — siehe en.ts.
  'images.err.pdf':
    'Hier wird ein einzelnes Bild gelesen, kein PDF. Für ein gescanntes PDF nutze „Durchsuchbar machen (OCR)“ im Bereich „Dokumente“.',
  'images.err.pdfAction': 'Zu den Dokumenten',
  'images.err.decodeFailed':
    'Dieses Bild konnte nicht geöffnet werden. Es ist vielleicht beschädigt oder hat ein nicht unterstütztes Format.',
  'images.err.multiDrop': 'Leg immer nur ein Bild ab.',
  'images.err.runtimeFailed':
    'Das KI-Bildmodell konnte nicht starten. Versuch es erneut oder wähle ein anderes Modell.',
  // #530: another model would not help — the OS refused the engine program.
  'images.err.engineCannotRun': 'Die KI-Engine kann auf diesem Computer nicht laufen. Im Bereich „KI-Modell“ steht, was fehlt.',
  'images.err.modelDamaged':
    'Das KI-Bildmodell hat die Dateiprüfung nicht bestanden und wurde nicht gestartet. Lade es im ' +
    'Bereich „KI-Modell“ erneut herunter.',
  'images.err.emptyResponse':
    'Für dieses Bild kam keine Antwort zurück. Formulier deine Frage anders.',
  // #120 Punkt 1: eine LEERE Frage ist ein Eingabeproblem, keine leere Modellantwort.
  'images.err.emptyQuestion': 'Gib zuerst eine Frage zu diesem Bild ein.',
  // #123: die zwei behebbaren Laufzeitfehler bekommen eigene Hinweise (vorher fielen sie
  // in die allgemeine runtimeFailed-Meldung).
  'images.err.timedOut': 'Das dauert zu lange. Versuch ein kleineres Bild oder frag noch einmal.',
  'images.err.contextExceeded':
    'Dieses Gespräch ist zu lang für dieses Bild geworden. Stell eine kürzere Frage oder starte eine neue Analyse.',
  'images.err.busy': 'Die vorige Frage wird noch bearbeitet…',
  // full-audit 2026-07-11 CODE-36/34: ein FEHLGESCHLAGENES Öffnen einer gespeicherten Analyse
  // (anders als eine verschwundene, die nur die Liste aktualisiert) und ein fehlgeschlagenes
  // Löschen — beides war vorher stumm bzw. falsch beschriftet.
  'images.err.openFailed': 'Diese Analyse konnte nicht geöffnet werden. Versuch es erneut.',
  'images.err.deleteFailed': 'Diese Analyse konnte nicht gelöscht werden. Versuch es erneut.',
  // #122: das Leeren des Verlaufs folgt demselben Ehrlichkeitsvertrag (CODE-34) wie das
  // Löschen einzelner Einträge.
  'images.err.clearFailed': 'Der Verlauf konnte nicht geleert werden. Versuch es erneut.',
  // Verlauf (Bildverständnis-Verlauf): gespeicherte Analysen, verschlüsselt, löschbar.
  'images.history.title': 'Verlauf',
  'images.history.empty': 'Analysierte Bilder erscheinen hier.',
  'images.history.running': 'Analyse läuft…',
  'images.history.runningOpen': 'Laufende Analyse ansehen',
  'images.history.turns.one': '{count} Frage',
  'images.history.turns.other': '{count} Fragen',
  'images.history.delete': 'Löschen',
  // DOC-11 (#150): zugänglicher Name pro Zeile – benennt das Objekt.
  'images.history.deleteAria': '{title} löschen',
  'images.history.deleted': 'Aus dem Verlauf entfernt',
  'images.history.delete.title': 'Dieses Bild löschen?',
  'images.history.delete.confirm': 'Löschen',
  'images.history.delete.body':
    '„{title}“ und die zugehörigen Antworten werden dauerhaft von diesem Laufwerk entfernt.',
  'images.history.delete.body@computer':
    '„{title}“ und die zugehörigen Antworten werden dauerhaft von diesem Computer entfernt.',
  // #122: Größe pro Eintrag + gesamt, und das Leeren des Verlaufs (Speicherplatz ist auf einem
  // mobilen Laufwerk DIE knappe Ressource — die Liste sagt, was sie kostet).
  'images.history.total': 'Gesamt: {size}',
  'images.history.clear': 'Verlauf leeren',
  'images.history.clear.title': 'Bildverlauf leeren?',
  'images.history.clear.confirm': 'Verlauf leeren',
  'images.history.clear.body':
    'Alle gespeicherten Analysen ({size}) und die zugehörigen Bilder werden dauerhaft von diesem Laufwerk entfernt.',
  'images.history.clear.body@computer':
    'Alle gespeicherten Analysen ({size}) und die zugehörigen Bilder werden dauerhaft von diesem ' +
    'Computer entfernt.',
  'images.history.cleared': 'Bildverlauf geleert',

  // ---- Übersetzen-Bildschirm (TranslateGemma-Welle, Plan §2 D6, TG-4) ----
  'translate.title': 'Text übersetzen',
  'translate.lead':
    'Tippe oder füge Text ein, wähle die Sprachen und übersetze lokal. Nichts verlässt dieses Laufwerk.',
  'translate.lead@computer':
    'Tippe oder füge Text ein, wähle die Sprachen und übersetze lokal. Nichts verlässt diesen ' +
    'Computer.',
  'translate.starting': 'Übersetzungsmodell wird vorbereitet…',
  'translate.avail.noModel': 'Zum Übersetzen wird das Übersetzungsmodell benötigt.',
  'translate.avail.hint': 'Lade es einmalig im KI-Modell-Bildschirm — dann funktioniert das Übersetzen vollständig offline.',
  'translate.avail.cta': 'Zum KI-Modell',
  'translate.from': 'Von',
  'translate.to': 'Nach',
  'translate.swap': 'Sprachen tauschen',
  'translate.input.label': 'Zu übersetzender Text',
  'translate.input.placeholder': 'Tippe oder füge den zu übersetzenden Text ein…',
  'translate.action': 'Übersetzen',
  'translate.stop': 'Stopp',
  'translate.output.label': 'Übersetzung',
  'translate.output.empty': 'Die Übersetzung erscheint hier.',
  'translate.working': 'Übersetzen…',
  'translate.copy': 'Kopieren',
  'translate.copied': 'Kopiert',
  // Gedämpfter Geräte-Hinweis (Issue #42 Reopen — das Chat-#36-Pendant).
  'translate.device.gpu': 'Übersetzung läuft auf der Grafikkarte (GPU, {done}/{total} Schichten)',
  'translate.device.gpuUnknown': 'Übersetzung läuft auf der Grafikkarte (GPU)',
  // Issue #42: Die beiden „ausgehungerten" Formen nennen die URSACHE auf der Faktenzeile selbst,
  // nicht nur in der Abhilfe darunter. „meist" ist bewusst gewählt — das Chat-Modell ist die
  // häufige, nicht die einzige Ursache.
  'translate.device.gpuPartial':
    'Übersetzung läuft nur teilweise auf der Grafikkarte ({done}/{total} Schichten) — der ' +
    'Grafikspeicher war größtenteils belegt, meist durch das Chat-Modell, daher etwa Prozessor-Tempo',
  // Der Null-Schichten-Fall: „läuft nur teilweise … (0/49 Schichten)" widersprach sich selbst
  // (full-audit 2026-07-11 CODE-23).
  'translate.device.gpuNone':
    'Übersetzung läuft auf dem Prozessor — der Grafikspeicher war vollständig belegt, meist durch ' +
    'das Chat-Modell, sodass keine Schicht auf die Grafikkarte passte (0/{total} Schichten)',
  'translate.device.cpu': 'Übersetzung läuft auf dem Prozessor (CPU)',
  'translate.device.cpuBesideChat':
    'Übersetzung läuft auf dem Prozessor — das Chat-Modell belegt den Grafikspeicher, und daneben ' +
    'hätte die Übersetzung keinen Platz',
  'translate.device.cpuChatStarting':
    'Übersetzung läuft auf dem Prozessor — ein Chat-Modell wurde gerade gestartet, und das ' +
    'Chat-Modell bekommt die Grafikkarte zuerst',
  'translate.device.cpuTooLarge':
    'Übersetzung läuft auf dem Prozessor — das Übersetzungsmodell passt nicht in den Speicher dieser Grafikkarte',
  'translate.device.title':
    'Wo das Übersetzungsmodell beim letzten Start gelaufen ist. Es entscheidet bei jedem Start neu ' +
    '(etwa 2 Minuten nach der letzten Übersetzung wird es entladen).',
  // #42: Diese beiden wiederholten die Ursache und nannten dann die Abhilfe. Da die Ursache
  // jetzt auf der Faktenzeile steht, sind sie NUR noch die Abhilfe.
  'translate.device.partialTitle':
    'Damit mehr vom Übersetzer auf die Karte passt: ein kleineres Chat-Modell verwenden oder es ' +
    'vor dem Übersetzen beenden. Der Übersetzer passt sich beim nächsten Start neu an (etwa ' +
    '2 Minuten nach der letzten Übersetzung).',
  // CODE-23: dieselbe Abhilfe, formuliert für den Nichts-passte-Fall — hier geht es nicht um
  // „mehr von der Karte", sondern um die Karte überhaupt.
  'translate.device.gpuNoneTitle':
    'Damit der Übersetzer überhaupt auf die Karte passt: ein kleineres Chat-Modell verwenden oder ' +
    'es vor dem Übersetzen beenden. Der Übersetzer passt sich beim nächsten Start neu an (etwa ' +
    '2 Minuten nach der letzten Übersetzung).',
  'translate.err.noModel': 'Das Übersetzungsmodell ist nicht mehr verfügbar. Öffne den KI-Modell-Bildschirm, um es zu installieren.',
  'translate.err.badRequest': 'Wähle eine Ausgangs- und Zielsprache und gib einen Text zum Übersetzen ein.',
  'translate.err.busy': 'Es läuft bereits eine Übersetzung. Warte, bis sie fertig ist, und versuche es dann erneut.',
  'translate.err.docTaskBusy': 'Eine Dokumentaufgabe läuft. Warte, bis sie fertig ist, und übersetze dann.',
  'translate.err.runtimeFailed': 'Das Übersetzungsmodell konnte nicht fertigstellen. Versuche es erneut oder mit kürzerem Text.',
  'translate.err.startFailed':
    'Das Übersetzungsmodell konnte nicht starten — möglicherweise ist zu wenig Arbeitsspeicher frei. Schließe andere Programme oder starte HilbertRaum neu und versuche es dann erneut.',
  // #530: not a memory problem — the OS refused the engine program.
  'translate.err.engineCannotRun': 'Die KI-Engine kann auf diesem Computer nicht laufen. Im Bereich „KI-Modell“ steht, was fehlt.',
  'translate.err.modelDamaged':
    'Das Übersetzungsmodell hat die Dateiprüfung nicht bestanden und wurde nicht gestartet. Lade es ' +
    'im Bereich „KI-Modell“ erneut herunter.',
  'translate.err.empty': 'Es kam keine Übersetzung zurück. Versuche es erneut oder formuliere den Text um.',
  'translate.err.sameLang': 'Wähle zwei verschiedene Sprachen.',
  // #160 (BE-3): die endliche Eingabegrenze (TRANSLATE_MAX_TEXT_CHARS — Zahl synchron halten).
  'translate.err.tooLong':
    'Der Text ist zu lang, um ihn hier zu übersetzen (über 200.000 Zeichen). Teile ihn in ' +
    'kleinere Abschnitte, oder speichere ihn als Datei und übersetze ihn als Dokument.',

  // ---- Dokument per Drag-and-drop übersetzen (TG-5, Plan §2 D7) ----
  'translate.drop.title': 'Oder ein Dokument zum Übersetzen ablegen',
  'translate.drop.choose': 'oder ein Dokument auswählen',
  'translate.drop.types': 'PDF, Word, Markdown oder Text — übersetzt in die gewählte Sprache.',
  'translate.file.importing': 'Dokument wird gelesen…',
  'translate.file.progress': 'Übersetzen… ({done}/{total})',
  // #165 (P-3): ehrliche Phasenbeschriftung für die beiden Abschnitte ohne Fensterzähler.
  'translate.file.preparing': 'Übersetzung wird vorbereitet — Dokument wird gelesen…',
  'translate.file.saving': 'Übersetztes Dokument wird gespeichert…',
  'translate.file.truncated':
    'Es wird der Anfang der Übersetzung angezeigt — exportiere es oder öffne es unter Dokumente für das ganze Dokument.',
  'translate.file.export': 'Exportieren…',
  'translate.file.exported': 'Dokument exportiert',
  'translate.file.show': 'Unter Dokumente anzeigen',
  'translate.file.reset': 'Weiteres Dokument übersetzen',
  // #161 (FE-5): die höfliche Live-Region-Meldung nach einer fertigen Dokumentübersetzung.
  'translate.file.doneAnnounce': 'Dokumentübersetzung abgeschlossen. Das Ergebnis wird angezeigt.',
  // Issue #58 — die Vollständigkeits-Hinweise neben einer fertigen Übersetzung. {pages} kommt
  // vorformatiert ("3" / "3–4, 7"); count = fehlende Seiten insgesamt / fehlgeschlagene Teile.
  'translate.file.gapPages.one':
    '⚠ Seite {pages} des Originals konnte nicht übersetzt werden — sie enthält keinen lesbaren ' +
    'Text (möglicherweise eine gescannte Seite). Die Lücke ist in der Ausgabe markiert.',
  'translate.file.gapPages.other':
    '⚠ Die Seiten {pages} des Originals konnten nicht übersetzt werden — sie enthalten keinen ' +
    'lesbaren Text (möglicherweise gescannte Seiten). Jede Lücke ist in der Ausgabe markiert.',
  'translate.file.failedParts.one':
    '⚠ {count} Teil konnte nicht übersetzt werden — an der markierten Stelle bleibt der Originaltext erhalten.',
  'translate.file.failedParts.other':
    '⚠ {count} Teile konnten nicht übersetzt werden — an den markierten Stellen bleibt der Originaltext erhalten.',
  'translate.file.err.multiDrop': 'Lege jeweils nur ein Dokument ab.',
  'translate.file.err.noPath':
    'Dieses Element hat keine Datei auf dem Datenträger. Ziehe ein Dokument aus einem Ordner oder nutze „ein Dokument auswählen“.',
  'translate.file.err.unsupported':
    'Dieser Dateityp kann nicht übersetzt werden. Versuche eine PDF-, Word-, Markdown- oder Textdatei.',
  'translate.file.err.scanned':
    'Dieses PDF sieht aus wie ein Scan ohne lesbaren Text. Mache es zuerst unter „Dokumente“ ' +
    'durchsuchbar — „Durchsuchbar machen (OCR)“ — und übersetze es dann.',
  'translate.file.err.scannedAction': 'Zu den Dokumenten',
  'translate.file.err.importFailed': 'Das Dokument konnte nicht gelesen werden. Versuche es erneut.',
  'translate.file.err.runtimeFailed': 'Das Dokument konnte nicht übersetzt werden. Versuche es erneut.',

  // ---- Nachweis-Prüfung (EP-1 Plan §7 — ReviewScreen.tsx + Chat-Einstiege) ----
  // Muttersprachliche Durchsicht ERLEDIGT (P5, 2026-07-18; D-L7): du-Form, ruhiges
  // fachnahes Register, Terminologie nach dem EP-1-Glossar oben (design-guidelines §7).
  'review.action.start': 'Nachweise prüfen',
  'review.action.continue': 'Prüfung fortsetzen',
  'review.entry.sources': 'Antwort und Quellen prüfen',
  'review.status.draft': 'Entwurf',
  'review.status.ready': 'Abgeschlossen',
  // P4-Frische-Overlay (Spec §18.4/§9.4) — zusätzlicher Chip, ersetzt nie Entwurf/Abgeschlossen.
  'review.status.outdated': 'Veraltet',
  'review.readonlyHint': 'Abgeschlossen — zum Bearbeiten öffne die Prüfung wieder.',
  // ---- P4: Veraltet-Hinweis + Bestätigung (Spec §15.5/§21.3/§28.6) ----
  'review.outdated.title': 'Diese Prüfung ist veraltet.',
  'review.outdated.answerChanged':
    'Der Antworttext stimmt nicht mehr mit dem geprüften Stand überein.',
  'review.outdated.coverageChanged':
    'Die aufgezeichneten Abdeckungsdaten stimmen nicht mehr mit dem geprüften Stand überein.',
  'review.outdated.sourcesChanged.one':
    '{count} Quelldokument hat sich seit dem Anlegen dieser Prüfung geändert.',
  'review.outdated.sourcesChanged.other':
    '{count} Quelldokumente haben sich seit dem Anlegen dieser Prüfung geändert.',
  'review.outdated.keepNote':
    'Deine erfassten Entscheidungen bleiben unverändert. Du kannst die historische Prüfung behalten, die Änderung bestätigen oder im Chat erneut fragen und eine neue Prüfung beginnen.',
  'review.outdated.acknowledge': 'Änderung bestätigen',
  'review.outdated.acknowledgedAt': 'Änderung bestätigt am {date}.',
  'review.outdated.exportHint': 'Bestätige die Änderung, bevor du ein Nachweispaket exportierst.',
  'review.back': 'Zurück zum Chat',
  'review.rename': 'Umbenennen',
  'review.rename.label': 'Titel der Prüfung',
  'review.rename.save': 'Speichern',
  'review.loading': 'Prüfung wird geladen…',
  'review.notFound': 'Diese Prüfung wurde nicht gefunden. Möglicherweise wurde sie gelöscht.',
  'review.openFailed': 'Diese Prüfung konnte nicht geöffnet werden.',
  'review.question.toggle': 'Frage',
  'review.answerPane.aria': 'Zu prüfende Antwort',
  'review.autosave.saving': 'Wird gespeichert…',
  'review.autosave.saved': 'Gespeichert',
  'review.autosave.error': 'Einige Änderungen konnten noch nicht gespeichert werden.',
  'review.autosave.retry': 'Erneut versuchen',
  'review.unsaved.body':
    'Einige Änderungen an „{title}“ konnten noch nicht gespeichert werden, deshalb wurde die andere ' +
    'Prüfung nicht geöffnet. Du kannst es erneut versuchen oder die Änderungen verwerfen und die ' +
    'andere Prüfung öffnen.',
  'review.unsaved.discard': 'Änderungen verwerfen und öffnen',
  'review.evidence.title': 'Nachweise',
  'review.evidence.captionRelevance':
    'Die angezeigten Quellen sind die Auszüge, die dem lokalen KI-Modell für diese Antwort vorlagen.',
  'review.evidence.captionWholeDoc':
    'Diese Antwort entstand durch eine Gesamtdokument-Analyse. Die angezeigten Abschnitte sind Herkunftsangaben, keine satzgenauen Quellenverweise.',
  'review.evidence.captionBeginning':
    'Diese Antwort deckt nur den Anfang des Dokuments ab. Die angezeigten Abschnitte sind ' +
    'Herkunftsangaben, keine satzgenauen Quellenverweise. Darunter können auch Abschnitte sein, ' +
    'die diese Antwort nicht abdeckt.',
  'review.evidence.captionBeginningSeveral':
    'Diese Antwort deckt nicht alle Dokumente vollständig ab. Die angezeigten Abschnitte sind ' +
    'Herkunftsangaben, keine satzgenauen Quellenverweise. Darunter können auch Abschnitte sein, ' +
    'die diese Antwort nicht abdeckt.',
  'review.evidence.captionStructured':
    'Diese Antwort beruht auf lokal extrahierten Daten. Die zugrunde liegenden Quellstellen findest du unten.',
  'review.evidence.none':
    'Zu dieser Antwort sind keine Quellenauszüge gespeichert. Du kannst eine allgemeine Prüfung festhalten — eine Prüfung auf Quellenebene ist hier nicht möglich.',
  'review.disclaimer':
    'Ein Quellenverweis zeigt, woher eine Information stammt. Er allein belegt nicht, dass die Antwort richtig ist.',
  // P5 Navigation in großen Quellenlisten (Spec §25.6): Filter + schrittweises Nachladen.
  'review.evidence.filterLabel': 'Quellen filtern',
  'review.evidence.filterPlaceholder': 'Nach Titel oder Text filtern…',
  'review.evidence.filterClear': 'Filter zurücksetzen',
  'review.evidence.filterNone': 'Keine Quelle passt zu deinem Filter.',
  'review.evidence.shownCount': '{shown} von {total} Quellen angezeigt',
  // Der Aufdeck-Schalter zählt QUELLEN — er blendet Quellenkarten ein, und die Zeile
  // direkt darüber sagt bereits „{shown} von {total} Quellen angezeigt“.
  'review.evidence.more.one': 'und {count} weitere Quelle',
  'review.evidence.more.other': 'und {count} weitere Quellen',
  // P5 (Spec §23): sichtbare Zeile, die den Nachweisbereich mit dem gewählten Prüfpunkt
  // verbindet; zugleich die programmatische BESCHREIBUNG der Region (`aria-describedby`).
  'review.evidence.linkingItem': 'Nachweise für Prüfpunkt {n} verknüpfen',
  'review.source.kind.direct_excerpt': 'Direkter Auszug',
  'review.source.kind.whole_document_provenance': 'Herkunft: Gesamtdokument-Analyse',
  'review.source.kind.document_section': 'Abschnitt des Dokuments',
  'review.source.kind.structured_record': 'Extrahierter Datensatz',
  'review.source.unresolved': 'Quelle konnte nicht eindeutig zugeordnet werden',
  // ZIM-Welle (#294 review M11): abweichend von der obigen Dokument-Aussage — ein
  // Archivartikel war von vornherein keinem Arbeitsbereich-Dokument zuzuordnen.
  'review.source.archive':
    'Artikel aus einem Wissenspaket – Identität und Inhalt lassen sich nicht gegen den Arbeitsbereich prüfen',
  'review.source.missingAtCreation': 'Quelle war beim Anlegen dieser Prüfung nicht verfügbar',
  // P4-Frische-Hinweise pro Quelle (Spec §15.4/§15.5).
  'review.source.changed': 'Das Quelldokument hat sich seit dem Anlegen dieser Prüfung geändert',
  'review.source.missingNow':
    'Diese Quelle ist nicht mehr im Arbeitsbereich vorhanden. Der gespeicherte Auszug bleibt in dieser Prüfung erhalten.',
  'review.source.cannotVerify': 'Der aktuelle Stand dieser Quelle kann nicht überprüft werden',
  // P4 Quelle-im-Kontext (D-5, Spec §10.2.4).
  'review.sourceContext.open': 'Quelle im Kontext öffnen',
  'review.sourceContext.title': 'Quelle im Kontext',
  'review.sourceContext.loading': 'Gespeicherter Text wird geladen…',
  'review.sourceContext.failed': 'Der gespeicherte Text dieser Quelle konnte nicht geladen werden.',
  'review.sourceContext.hashMatch':
    'Der gespeicherte Dokument-Hash stimmt mit dem in der Prüfung festgehaltenen Stand überein.',
  'review.sourceContext.hashMismatch':
    'Das Quelldokument hat sich seit dem Anlegen dieser Prüfung geändert.',
  'review.sourceContext.hashUnknown':
    'Der aktuelle Stand des Dokuments kann nicht mit dem in der Prüfung festgehaltenen Stand verglichen werden.',
  'review.sourceContext.missing':
    'Diese Quelle war beim Erstellen der Antwort verfügbar, ist aber nicht mehr im Arbeitsbereich vorhanden. Der gespeicherte Auszug bleibt in dieser Prüfung erhalten, soweit vorhanden.',
  'review.sourceContext.notLocated':
    'Der gespeicherte Auszug konnte im aktuellen gespeicherten Text nicht gefunden werden. Er wird unten so gezeigt, wie er beim Anlegen der Prüfung festgehalten wurde.',
  'review.sourceContext.storedNote':
    'Der Kontext stammt aus dem beim Import extrahierten, gespeicherten Text — die Quelldatei selbst wird nicht geöffnet.',
  'review.sourceContext.excerptHeading': 'Gespeicherter Auszug',
  'review.link.add': 'Mit Aussage verknüpfen',
  'review.link.remove': 'Verknüpfung entfernen',
  'review.link.cited': 'Von der Antwort zitiert',
  'review.link.reviewer': 'Vom Prüfer verknüpft',
  'review.link.selectHint':
    'Wähle einen Prüfpunkt aus, um Nachweise zu verknüpfen oder Verknüpfungen zu entfernen.',
  'review.relation.label': 'Einordnung',
  'review.relation.none': 'Keine Einordnung',
  'review.relation.supports': 'Stützt',
  'review.relation.qualifies': 'Schränkt ein',
  'review.relation.contradicts': 'Widerspricht',
  'review.relation.context': 'Nur Kontext',
  'review.item.aria': 'Prüfpunkt {n}',
  'review.item.noMarker': 'Kein direkter Quellenverweis in diesem Text',
  'review.item.wholeDocDerived': 'Aus einer Gesamtdokument-Analyse abgeleitet',
  'review.item.sectionsDerived': 'Aus Dokumentabschnitten abgeleitet',
  'review.item.noteLabel': 'Notiz',
  'review.item.notePlaceholder': 'Notiz hinzufügen (optional)',
  'review.item.viewEvidence': 'Nachweise anzeigen',
  // ---- P5 Textauswahlen des Prüfers (Spec §12.1 „Separat prüfen“; Plan §10) ----
  'review.selection.start': 'Textstelle separat prüfen',
  'review.selection.hint':
    'Markiere die Textstelle unten im Originaltext (ohne Formatierung angezeigt) und wähle dann „Separat prüfen“.',
  'review.selection.surfaceAria': 'Originaltext von Prüfpunkt {n}',
  'review.selection.add': 'Separat prüfen',
  'review.selection.close': 'Fertig',
  'review.selection.added': 'Die Textstelle ist jetzt ein eigener Prüfpunkt.',
  'review.selection.refused':
    'Diese Auswahl konnte nicht übernommen werden. Markiere die Textstelle noch einmal und versuch es erneut.',
  'review.item.selectionTag': 'Textauswahl des Prüfers',
  'review.selection.remove': 'Auswahl entfernen',
  'review.decision.groupAria': 'Entscheidung',
  'review.decision.supported': 'Geprüft — belegt',
  'review.decision.partly_supported': 'Geprüft — teilweise belegt',
  'review.decision.not_supported': 'Geprüft — nicht belegt',
  'review.decision.follow_up': 'Weitere Prüfung nötig',
  'review.decision.not_reviewed': 'Nicht geprüft',
  'review.decision.not_applicable': 'Nicht anwendbar',
  'review.bulk.menu': 'Sammelaktionen',
  'review.bulk.headingsNa': 'Überschriften auf „Nicht anwendbar“ setzen',
  'review.bulk.followUp': 'Unentschiedene auf „Weitere Prüfung nötig“ setzen',
  'review.bulk.clear': 'Alle Entscheidungen zurücksetzen',
  'review.bulk.clearConfirmTitle': 'Alle Entscheidungen zurücksetzen?',
  'review.bulk.clearConfirmBody':
    'Jede Entscheidung in dieser Prüfung wird auf „Nicht geprüft“ zurückgesetzt. Notizen bleiben erhalten.',
  'review.bulk.clearConfirm': 'Zurücksetzen',
  'review.progress': '{decided} von {required} entschieden',
  'review.progress.followUps.one': '{count} offene Nachprüfung',
  'review.progress.followUps.other': '{count} offene Nachprüfungen',
  'review.footer.summary': 'Prüfungsübersicht',
  'review.summary.status': 'Status',
  'review.summary.decisions': 'Entscheidungen',
  'review.summary.sources': 'Quellen',
  'review.summary.sourcesCount.one': '{count} Quelle',
  'review.summary.sourcesCount.other': '{count} Quellen',
  'review.summary.sourcesUnresolved.one': '{count} Quelle konnte nicht eindeutig zugeordnet werden',
  'review.summary.sourcesUnresolved.other':
    '{count} Quellen konnten nicht eindeutig zugeordnet werden',
  // ZIM-Welle (#294 review M11): Archive sind oben ausgeschlossen — eigene, getrennte Zahl.
  'review.summary.sourcesArchive.one':
    '{count} Quelle ist ein Artikel aus einem Wissenspaket und lässt sich nicht gegen den Arbeitsbereich prüfen',
  'review.summary.sourcesArchive.other':
    '{count} Quellen sind Artikel aus Wissenspaketen und lassen sich nicht gegen den Arbeitsbereich prüfen',
  'review.summary.sourcesMissing.one':
    '{count} Quelle war beim Anlegen dieser Prüfung nicht verfügbar',
  'review.summary.sourcesMissing.other':
    '{count} Quellen waren beim Anlegen dieser Prüfung nicht verfügbar',
  // P4-Frische-Zeilen (Spec §10.4).
  'review.summary.sourcesChangedNow.one':
    '{count} Quelldokument hat sich seit dem Anlegen dieser Prüfung geändert',
  'review.summary.sourcesChangedNow.other':
    '{count} Quelldokumente haben sich seit dem Anlegen dieser Prüfung geändert',
  'review.summary.sourcesMissingNow.one':
    '{count} Quelldokument ist nicht mehr im Arbeitsbereich vorhanden',
  'review.summary.sourcesMissingNow.other':
    '{count} Quelldokumente sind nicht mehr im Arbeitsbereich vorhanden',
  'review.summary.truncated':
    'Die erzeugte Antwort ist möglicherweise unvollständig — sie wurde am Ausgabelimit des Modells abgeschnitten.',
  'review.summary.stopped.model':
    'Die erzeugte Antwort ist unvollständig — das KI-Modell wurde beendet oder gewechselt, bevor sie fertig war.',
  'review.summary.stopped.user': 'Die erzeugte Antwort ist unvollständig — sie wurde gestoppt, bevor sie fertig war.',
  'review.summary.stopped.lock':
    'Die erzeugte Antwort ist unvollständig — der Arbeitsbereich wurde gesperrt oder die App geschlossen, bevor sie fertig war.',
  'review.summary.generation': 'Erstellungsdetails',
  'review.summary.model': 'Modell',
  'review.summary.generatedAt': 'Erstellt',
  'review.summary.appVersion': 'App-Version',
  'review.summary.skill': 'Skill',
  'review.summary.unavailable': 'Nicht verfügbar',
  'review.summary.reviewerLabel': 'Prüfer',
  'review.summary.reviewerPlaceholder': 'Dein Name oder Kürzel (optional)',
  'review.summary.generalNote': 'Allgemeine Notiz',
  'review.summary.generalNotePlaceholder': 'Gesamteindruck (optional)',
  'review.summary.exports': 'Exportverlauf',
  'review.summary.markReady': 'Prüfung abschließen',
  'review.summary.reopen': 'Prüfung wieder öffnen',
  'review.summary.gateHint':
    'Jeder Antwortblock braucht eine Entscheidung, bevor die Prüfung abgeschlossen werden kann ({decided} von {required} entschieden). „Nicht anwendbar“ zählt als entschieden.',
  'review.toast.ready': 'Prüfung abgeschlossen.',
  'review.completedAt': 'Abgeschlossen am {date}',
  'review.deleteWithConversation.one':
    '{count} Nachweis-Prüfung zu dieser Unterhaltung wird ebenfalls gelöscht.',
  'review.deleteWithConversation.other':
    '{count} Nachweis-Prüfungen zu dieser Unterhaltung werden ebenfalls gelöscht.',
  'review.deleteWithConversation.unknown':
    'Auch zu dieser Unterhaltung gehörende Nachweis-Prüfungen werden gelöscht.',

  // ---- Nachweispaket-Export (EP-1 Plan §8; muttersprachliche Durchsicht erledigt, P5) ----
  'review.status.lastExported': 'Zuletzt exportiert {date}',
  'review.export.action': 'Nachweispaket erstellen',
  'review.export.title': 'Nachweispaket exportieren',
  'review.export.encryptionWarning':
    'Diese exportierte Datei liegt außerhalb des verschlüsselten HilbertRaum-Arbeitsbereichs und ist nicht durch dein Arbeitsbereich-Passwort geschützt.',
  'review.export.packLanguage.en': 'Dieses Paket wird auf Englisch erstellt.',
  'review.export.packLanguage.de': 'Dieses Paket wird auf Deutsch erstellt.',
  'review.export.options': 'In das Paket aufnehmen',
  'review.export.optNotes': 'Prüfnotizen',
  'review.export.optExcerpts': 'Quellenauszüge',
  'review.export.optHashes': 'Dokument-Hashes',
  'review.export.optUnreviewed': 'Ungeprüfte Punkte',
  'review.export.optTechnical': 'Technische Details',
  // P6 (plan §11): the export format choice — HTML default, PDF via printToPDF (D-1).
  'review.export.format': 'Dateiformat',
  'review.export.formatHtml': 'HTML — eigenständige Webseite',
  'review.export.formatPdf': 'PDF — druckfertig (A4)',
  'review.export.confirm': 'Paket exportieren…',
  'review.export.cancel': 'Schließen',
  'review.export.done': 'Nachweispaket exportiert.',
  'review.export.error':
    'Das Nachweispaket konnte nicht exportiert werden. Es wurde keine Datei geschrieben.',
  'review.export.failed': 'Der Export des Nachweispakets wurde nicht abgeschlossen.',
  'review.export.copyHash': 'SHA-256 kopieren',
  'review.export.hashCopied': 'SHA-256 in die Zwischenablage kopiert.',

  // ---- Nachweispaket-Inhalt (Plan §8.2 — beim Export in die HTML-Datei eingefroren) ----
  'packExport.docTitle': 'Nachweispaket',
  'packExport.privacy': 'Lokal mit HilbertRaum erstellt. Es waren keine Cloud-Dienste beteiligt.',
  'packExport.disclaimer':
    'Ein Quellenverweis zeigt, woher eine Information stammt. Er allein belegt nicht, dass die Antwort richtig ist.',
  'packExport.support': 'Dieses Paket unterstützt die menschliche Prüfung; es ist keine Zertifizierung.',
  'packExport.meta.packId': 'Paket-ID',
  'packExport.meta.generatedAt': 'Erstellt',
  'packExport.meta.status': 'Prüfstatus',
  'packExport.meta.format': 'Format',
  'packExport.meta.formatValue': 'Eigenständiges HTML · Paketschema v{version}',
  // P6: the PDF artifact's honest self-description (FIX-1) — a print of the same pack
  // template, never claiming to BE the HTML file.
  'packExport.meta.formatValuePdf':
    'PDF — gedruckt aus derselben Nachweispaket-Vorlage · Paketschema v{version}',
  'packExport.section.qa': 'Frage und Antwort',
  'packExport.qa.question': 'Frage',
  'packExport.qa.answer': 'Antwort',
  'packExport.qa.noQuestion': 'Zu dieser Antwort wurde keine Frage aufgezeichnet.',
  'packExport.qa.verbatim':
    'Die Antwort ist wortgetreu als unformatierter Text wiedergegeben, exakt wie beim Anlegen der Prüfung eingefroren.',
  'packExport.section.summary': 'Prüfungsübersicht',
  'packExport.summary.reviewer': 'Prüfer',
  'packExport.summary.created': 'Prüfung angelegt',
  'packExport.summary.updated': 'Zuletzt geändert',
  'packExport.summary.completed': 'Abgeschlossen',
  'packExport.summary.lastExported': 'Vorheriger Export',
  'packExport.summary.decisions': 'Entscheidungen',
  'packExport.summary.progress': 'Erforderliche Punkte entschieden: {decided} von {required}',
  'packExport.summary.followUps': 'Offene Nachprüfungen: {count}',
  'packExport.summary.generalNote': 'Allgemeine Notiz',
  'packExport.summary.noGeneralNote': 'Keine allgemeine Notiz aufgezeichnet.',
  'packExport.excluded.notes':
    'Prüfnotizen wurden über die Exportoptionen aus diesem Paket ausgeschlossen.',
  'packExport.excluded.excerpts':
    'Quellenauszüge wurden über die Exportoptionen aus diesem Paket ausgeschlossen.',
  'packExport.section.items': 'Prüfung Punkt für Punkt',
  'packExport.item.number': 'Punkt {n}',
  'packExport.item.heading': 'Überschrift',
  'packExport.item.selection': 'Textauswahl des Prüfers',
  'packExport.item.decision': 'Entscheidung',
  'packExport.item.note': 'Prüfnotiz',
  'packExport.item.evidence': 'Verknüpfte Nachweise',
  'packExport.item.noEvidence': 'Kein Nachweis mit diesem Punkt verknüpft.',
  'packExport.items.unreviewedExcluded.one':
    '{count} ungeprüfter Punkt wurde über die Exportoptionen aus diesem Paket ausgeschlossen.',
  'packExport.items.unreviewedExcluded.other':
    '{count} ungeprüfte Punkte wurden über die Exportoptionen aus diesem Paket ausgeschlossen.',
  'packExport.section.evidence': 'Nachweisregister',
  'packExport.evidence.none':
    'Für diese Antwort wurden keine Quellenauszüge oder Herkunftsangaben gespeichert.',
  'packExport.evidence.kindDirect':
    'Direkter Auszug — dem lokalen Modell für diese Antwort vorgelegt',
  'packExport.evidence.kindProvenance':
    'Herkunft aus einer Gesamtdokument-Analyse — kein satzgenauer Quellenverweis',
  // #1140 — siehe en.ts.
  'packExport.evidence.kindSection': 'Abschnitt des Dokuments — kein satzgenauer Quellenverweis',
  'packExport.evidence.kindStructured': 'Strukturierter Extraktionsdatensatz',
  'packExport.evidence.page': 'Seite {n}',
  'packExport.evidence.sectionLabel': 'Abschnitt',
  // ZIM-Welle (#294 review M11): Zeile mit dem Wissenspaket + der mono-Zeile mit dem Locator.
  'packExport.evidence.archive': 'Wissenspaket',
  'packExport.evidence.packId': 'Paket-ID',
  'packExport.evidence.article': 'Artikel',
  'packExport.evidence.excerpt': 'Gespeicherter Auszug',
  'packExport.evidence.noExcerpt': 'Für diese Quelle wurde kein Auszug gespeichert.',
  'packExport.evidence.relations': 'Prüfer-Einordnungen',
  'packExport.evidence.identityUnresolved':
    'Die Identität dieses Quelldokuments konnte nicht gegen den Arbeitsbereich verifiziert werden.',
  // M11: abweichend von der obigen Dokument-Aussage — nie beide auf derselben Karte.
  'packExport.evidence.archiveIdentity':
    'Diese Quelle ist ein Artikel aus einem Wissenspaket (ZIM-Archiv), kein Dokument aus dem Arbeitsbereich. Identität und Inhalt werden nicht gegen den Arbeitsbereich geprüft; die Paket-ID und der Artikelpfad identifizieren die Quelle.',
  'packExport.evidence.missingAtCreation':
    'Dieses Quelldokument fehlte bereits im Arbeitsbereich, als die Prüfung angelegt wurde.',
  // P4-Zustände zum Exportzeitpunkt (Spec §15.4/§15.5).
  'packExport.evidence.changedSince':
    'Das Quelldokument hat sich seit dem Anlegen dieser Prüfung geändert.',
  'packExport.evidence.missingNow':
    'Diese Quelle war beim Erstellen der Antwort verfügbar, ist aber nicht mehr im Arbeitsbereich vorhanden. Der gespeicherte Auszug bleibt in diesem Paket erhalten, soweit vorhanden.',
  'packExport.section.coverage': 'Abdeckung und Einschränkungen',
  'packExport.coverage.modeRelevance':
    'Die gezeigten Quellen sind die Auszüge, die dem lokalen KI-Modell für diese Antwort vorgelegt wurden.',
  'packExport.coverage.modeWholeDoc':
    'Diese Antwort wurde durch eine Gesamtdokument-Analyse erstellt. Die gezeigten Abschnitte sind Herkunftsangaben, keine satzgenauen Quellenverweise.',
  // #1140 — siehe en.ts.
  'packExport.coverage.beginningOnly': 'Diese Antwort deckt nur den Anfang des Dokuments ab.',
  'packExport.coverage.beginningOnlySeveral': 'Diese Antwort deckt nicht alle Dokumente vollständig ab.',
  'packExport.coverage.modeBeginning':
    'Die gezeigten Abschnitte sind Herkunftsangaben, keine satzgenauen Quellenverweise. Darunter können auch Abschnitte sein, die diese Antwort nicht abdeckt.',
  'packExport.coverage.modeStructured':
    'Diese Antwort ist eine strukturierte Extraktion, die deterministisch aus den Quelldokumenten erzeugt wurde.',
  'packExport.coverage.inputStatement':
    'Dem Modell verfügbare indexierte Abschnitte (Abdeckung der Eingabe): {covered} von {total}.',
  'packExport.coverage.inputUnknown':
    'Zu dieser Antwort wurden keine Abdeckungsinformationen aufgezeichnet.',
  'packExport.coverage.noTruncationRecord':
    'Für diese Antwort wurde keine Kürzung der Ausgabe aufgezeichnet.',
  'packExport.coverage.freshnessNote':
    'Die Verfügbarkeit der Quellen entspricht dem Stand beim Anlegen der Prüfung; sie wurde für diesen Export nicht erneut überprüft.',
  // P4 (Spec §20.1/§28.6) — siehe en.ts.
  'packExport.coverage.freshnessChecked':
    'Die Verfügbarkeit der Quellen wurde beim Erzeugen dieses Pakets erneut gegen den Arbeitsbereich geprüft — durch Vergleich gespeicherter Dokument-Hashes. Die Quelldateien wurden nicht erneut gelesen.',
  'packExport.coverage.outdated':
    'Diese Prüfung ist veraltet: Die Antwort oder mindestens ein Quelldokument stimmt nicht mehr mit dem geprüften Stand überein.',
  'packExport.coverage.answerChangedNow':
    'Der Antworttext in der Unterhaltung stimmt nicht mehr mit dem hier geprüften Stand überein.',
  'packExport.coverage.coverageChangedNow':
    'Die aufgezeichneten Abdeckungsdaten stimmen nicht mehr mit dem geprüften Stand überein.',
  'packExport.coverage.sourcesChangedNow.one':
    '{count} Quelldokument hat sich seit dem Anlegen dieser Prüfung geändert.',
  'packExport.coverage.sourcesChangedNow.other':
    '{count} Quelldokumente haben sich seit dem Anlegen dieser Prüfung geändert.',
  'packExport.coverage.sourcesMissingNow.one':
    '{count} Quelldokument ist nicht mehr im Arbeitsbereich vorhanden.',
  'packExport.coverage.sourcesMissingNow.other':
    '{count} Quelldokumente sind nicht mehr im Arbeitsbereich vorhanden.',
  'packExport.coverage.acknowledged': 'Die prüfende Person hat diese Änderung am {date} bestätigt.',
  'packExport.section.sources': 'Quellenregister',
  // #301 P6 (Plan §9.23 (c)3 i): von "Dokument" umbenannt — die erste Spaltenüberschrift des
  // Registers steht auch über Archivzeilen.
  'packExport.sources.colTitle': 'Quelle',
  'packExport.sources.colType': 'Dateityp',
  // ZIM-Welle (#294 review M11): Typ-/Verfügbarkeitswerte für eine Archivzeile.
  'packExport.sources.typeArchive': 'Artikel aus einem Wissenspaket (ZIM-Archiv)',
  'packExport.sources.colSha': 'SHA-256 zum Prüfzeitpunkt',
  'packExport.sources.colAvailability': 'Verfügbarkeit beim Anlegen der Prüfung',
  'packExport.sources.colAvailabilityExport': 'Verfügbarkeit beim Export',
  'packExport.sources.availabilityAvailable': 'Verfügbar',
  'packExport.sources.availabilityMissing': 'Fehlte',
  'packExport.sources.availabilityChanged': 'Seit der Prüfung geändert',
  'packExport.sources.availabilityUnknown': 'Nicht überprüfbar',
  'packExport.sources.availabilityArchive': 'Archivartikel – nicht gegen den Arbeitsbereich prüfbar',
  'packExport.sources.hashExcluded': 'Über Exportoptionen ausgeschlossen',
  'packExport.sources.pathNote':
    'Ursprüngliche Dateipfade sind in einem Nachweispaket niemals enthalten.',
  'packExport.section.generation': 'Erstellungsdetails',
  'packExport.generation.model': 'Modell',
  'packExport.generation.modelId': 'Modell-ID',
  'packExport.generation.skill': 'Skill',
  'packExport.generation.generatedAt': 'Antwort erstellt',
  'packExport.generation.appVersion': 'App-Version',
  'packExport.generation.exportedAt': 'Paket erstellt',
  'packExport.generation.technical': 'Technische Details',
  'packExport.generation.techMode': 'Aufgezeichneter Antwortmodus',
  'packExport.generation.techCoverage': 'Abdeckungszähler',
  'packExport.generation.techSourceKeys': 'Quellenschlüssel',
  'packExport.section.integrity': 'Integritätsdetails',
  'packExport.integrity.hashNote':
    'Der SHA-256-Hash dieser Datei wird nach der Erstellung berechnet und im Exportverlauf der Prüfung im verschlüsselten Arbeitsbereich aufgezeichnet. Berechne ihn neu, um zu prüfen, dass die Datei unverändert ist.',
  'packExport.integrity.options': 'Exportoptionen',
  'packExport.integrity.optIncluded': 'Enthalten',
  'packExport.integrity.optExcluded': 'Ausgeschlossen'
}

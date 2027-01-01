// The ENGLISH catalog — the source of truth for every message key (i18n record §3.1,
// D-L1). Flat keys, `{name}` interpolation placeholders, `.one`/`.other` plural pairs.
// `de.ts` is typed `Record<CatalogKey, string>` against this object, and every other
// catalog (`es.ts`, `fr.ts`, `it.ts`, `nl.ts`, `pl.ts`, `tr.ts`, `ru.ts`, `uk.ts`)
// `UiCatalog<'<code>'>` (D-L10: these keys, plus the extra plural forms of its language,
// minus `packExport.*` when the language writes no evidence packs), so
// `npm run typecheck` fails when the catalogs drift apart.
//
// English values for strings that already shipped MUST stay byte-identical to the
// pre-i18n literals: ~323 existing test assertions query this copy, and the default
// language resolves to English on the EN dev/CI machine (D-L8).
//
// `<key>@computer` (#1146; a plural: `<base>@computer.one`) is the form of a text for a start whose data
// is on the computer, not on a drive. `t` and `tCount` pick it; a caller always names the plain key. A
// new text that says "drive" needs such a form or a place on a list in `i18n-place-census.test.ts`.

export const en = {
  // ---- App shell (App.tsx) ----
  'nav.aria': 'Main',
  'nav.home': 'Home',
  'nav.chat': 'Chat',
  // 'Documents' is a plain string. Soft hyphens (U+00AD) were once added here for a narrow-rail
  // break point but were REMOVED in bad4eaf ("unbreak rail labels"). Do NOT re-add them: the
  // marketing walker (renderer/preview/preview.tsx) matches nav labels by exact textContent, so a
  // soft hyphen ('Docu­ments' !== 'Documents') would silently break mktStepDocuments/mktStepPrivacy
  // navigation. rail-labels.test.ts + i18n.test.ts also pin the plain values.
  'nav.documents': 'Documents',
  'nav.translate': 'Translate',
  'nav.images': 'Images',
  'nav.models': 'AI Model',
  'nav.performance': 'Performance',
  'nav.settings': 'Settings',
  'app.lockNow': 'Lock now',
  'app.lockNowTitle': 'Re-encrypt and lock the workspace',
  'app.noticeDetails': 'Details',
  // #530: the engine notice leads to the AI Model screen, where the engine banner names the fix.
  'app.noticeGoToModels': 'Go to AI Model',
  // The fatal screen and (#1024) the gate's start-failure card share this title; their text is `gate.startFailed.*`.
  'app.fatal.title': 'The app could not start',
  'app.loadingWorkspace': 'Loading workspace…',
  // Suspense fallback while a lazy screen chunk loads (route-level code split, PF-6).
  'app.loadingScreen': 'Loading…',

  // ---- Error boundary (ErrorBoundary.tsx — audit FE-1) ----
  // Per-screen fallback (the nav rail stays alive behind it). Calm, reassuring tone
  // (spec §11.4): the failure is contained, nothing is lost, and recovery is one tap.
  'errorBoundary.title': 'Something went wrong on this screen',
  'errorBoundary.body':
    'This screen ran into an unexpected problem. Your work and your data are safe — nothing ' +
    'was lost. Try again, or go back to Home.',
  'errorBoundary.retry': 'Try again',
  'errorBoundary.home': 'Go to Home',
  // Outer last-resort fallback around the whole app (rendered before the language provider,
  // so it is resolved with the pre-unlock language).
  'errorBoundary.app.title': 'The app ran into a problem',
  'errorBoundary.app.body':
    'Something unexpected happened. Your data on the drive is safe. Reload to continue.',
  'errorBoundary.app.body@computer':
    'Something unexpected happened. Your data on this computer is safe. Reload to continue.',
  'errorBoundary.app.reload': 'Reload',

  // ---- Home (HomeScreen.tsx) ----
  'home.headline.ready': 'Ready to chat.',
  'home.headline.starting': 'Getting ready…',
  'home.headline.almost': 'Almost set up.',
  'home.lead':
    'A private, offline AI workspace. Your prompts, documents, and chat history stay on ' +
    'this device.',
  // Split around the inline <strong>docs</strong> (a literal folder name, untranslated).
  // {folder} is the literal drive folder name (not translated); the UI bolds it.
  'home.preflight.continue':
    'You can still continue. If the app doesn’t open, see the troubleshooting guide in the ' +
    'drive’s {folder} folder.',
  'home.preflight.continue@computer':
    'You can still continue. If the app doesn’t open, see the troubleshooting guide in the ' +
    'HilbertRaum documentation.',
  // §5 item 22 (a): the moved-drive check used to be entirely silent. THREE messages, because
  // the states are three different facts — a restore measured nothing, a new computer already
  // has a check running, and a skipped/failed background check means no figures at all. The
  // middle one deliberately carries no action: a check is already under way.
  'home.moved.restored':
    'HilbertRaum was last used on a different computer. The figures for this computer are from ' +
    'an earlier check on {when} — nothing was measured just now.',
  // The same fact for a restored result whose own date is unknown (a legacy record: `ranAt: ''`).
  // Never print "Invalid Date" — say the thing that is still true.
  'home.moved.restoredUndated':
    'HilbertRaum was last used on a different computer. The figures for this computer are from ' +
    'an earlier check — nothing was measured just now.',
  'home.moved.measuring':
    'This computer has not been checked yet. A check is running in the background; the ' +
    'Performance screen shows the figures when it finishes.',
  'home.moved.owed': 'This computer has not been checked yet, so there are no figures for it.',
  'home.checking': 'Checking…',
  'home.workspace.label': 'Workspace',
  'home.workspace.encrypted': 'Encrypted — locked with your password when the app is closed',
  'home.workspace.plaintext': 'Plaintext (developer mode)',
  'home.workspace.badgeProtected': 'Protected',
  'home.workspace.badgeDeveloper': 'Developer',
  'home.model.label': 'AI model',
  'home.model.fallbackName': 'Your model',
  'home.model.running': '{model} is running on this device',
  'home.model.selected': '{model} is selected — it may still be loading',
  'home.model.none': 'No model selected yet',
  'home.model.badgeRunning': 'Running',
  'home.model.badgeStarting': 'Starting',
  'home.model.badgeNeedsModel': 'Needs a model',
  // #527: never "Open AI Model" — next to "AI" the verb reads as the company name "OpenAI".
  'home.model.open': 'Go to AI Model',
  // #530: the model row names an engine that cannot run, and no longer calls the demo runtime "running".
  'home.model.engineCannotRun': "The AI engine can't run on this computer — replies are simulated",
  'home.model.badgeEngine': "Can't run",
  'home.model.demo': '{model} is running in demo mode — replies are simulated',
  'home.model.badgeDemo': 'Demo mode',
  'home.model.choose': 'Choose a model',
  'home.docs.label': 'Documents',
  'home.docs.none': 'No documents yet — add some to ask about them',
  'home.docsReady.one': '{count} document ready to ask about',
  'home.docsReady.other': '{count} documents ready to ask about',
  'home.docs.badgeReady': 'Ready',
  'home.docs.badgeNone': 'None yet',
  'home.docs.add': 'Add documents',
  // §11.16: Home's fourth readiness row — the knowledge packs (an offline Wikipedia) as a source.
  'home.packs.label': 'Knowledge packs',
  'home.packsReady.one': '{count} knowledge pack ready to ask',
  'home.packsReady.other': '{count} knowledge packs ready to ask',
  'home.packs.none': 'No packs yet — add an offline Wikipedia to ask general questions',
  'home.packs.noneReady': 'No pack is ready to ask — check them under Documents',
  'home.packs.badgeNoneReady': 'None ready',
  'home.packs.add': 'Add packs',
  'home.packs.open': 'Open knowledge packs',
  'home.actions.startChat': 'Start chatting',
  'home.actions.askDocs': 'Ask my documents',

  // ---- Chat (ChatScreen.tsx) ----
  'chat.title': 'Chat',
  'chat.noModel.title': 'No model is running',
  // #599: the same screen while a start is requested or loading.
  'chat.noModel.startingTitle': 'The AI model is starting',
  // Split around the inline <b>Use this model</b>.
  'chat.noModel.hintBefore':
    'Chat and document Q&A need a model loaded. Open the AI Model screen, pick a downloaded ' +
    'model, and choose ',
  'chat.noModel.hintAction': 'Use this model',
  'chat.noModel.hintAfter':
    '. Everything stays local — nothing is downloaded or sent over the internet.',
  'chat.noModel.stillLoading':
    'If you just opened the app, your selected model may still be loading — this screen ' +
    'continues automatically once it is ready.',
  'chat.noModel.starting':
    'Your model is starting — large models take a little while to load. This screen ' +
    'continues automatically once it is ready.',
  // #107: shown instead of the indeterminate line when the load has an honest estimate
  // (file size over the measured read speed). "About" is deliberate — it is an estimate,
  // not a byte counter.
  'chat.noModel.startingProgress':
    'Your model is starting — reading the model file ({gb} GB), about {pct}% so far. This ' +
    'screen continues automatically once it is ready.',
  'chat.noModel.open': 'Go to AI Model',
  'chat.noModel.recheck': 'Re-check',
  'chat.empty.title': 'Ask a question, or ask about your documents.',
  'chat.empty.lineDocuments': 'Answers come from your documents and cite their sources.',
  'chat.empty.lineChat': 'Replies stream from the model on this drive — nothing leaves this device.',
  'chat.empty.lineChat@computer':
    'Replies stream from the model on this computer — nothing leaves this device.',
  'chat.empty.fillTitle': 'Fill the message box',
  'chat.empty.addDocs': 'Add documents to ask about them',
  // Two example sets: plain Chat has no documents, so its prompts are general-purpose;
  // the "Ask my documents" mode keeps document-shaped prompts. ChatScreen picks by mode.
  'chat.exampleChat.explain': 'Explain a concept in simple terms',
  'chat.exampleChat.draftEmail': 'Help me write a polite email',
  'chat.exampleChat.brainstorm': 'Brainstorm ideas for a project',
  'chat.example.summarize': 'Summarize this document',
  'chat.example.paymentTerms': 'What are the payment terms?',
  'chat.example.indemnity': "Find every mention of 'indemnity'",
  'chat.modeAria': 'Chat mode',
  'chat.mode.chat': 'Chat',
  'chat.mode.documents': 'Ask my documents',
  'chat.listShow': 'Show conversation list',
  // The muted header hint (#36): which model is answering, and whether it runs on the
  // graphics card or the processor. "Compatibility mode" is the same friendly term the
  // mid-session fallback notice uses — CPU is normal, never "GPU failed".
  'chat.runtime.gpu': '{model} · GPU ({name})',
  'chat.runtime.cpu': '{model} · CPU',
  'chat.runtime.cpuCompat': '{model} · CPU (compatibility mode)',
  'chat.runtime.demo': '{model} · demo mode',
  'chat.runtime.title':
    'The AI model answering in this chat, and whether it runs on your graphics card (GPU) ' +
    'or processor (CPU). Details: Settings → Diagnostics.',
  'chat.runtime.compatTitle':
    'Compatibility mode is on for stability, so answers run on the processor and may be ' +
    'slower. You can try the graphics card again under Settings → Diagnostics.',
  'chat.convOptions': 'Conversation options',
  'chat.saveConversation': 'Save this conversation',
  'chat.savedTo': 'Saved to {path}',
  'chat.copied': 'Copied',
  // CH-5 (#148): a refused/failed clipboard write gets feedback too — never silence.
  'chat.copyFailed': 'Could not copy to the clipboard',
  // CH-12 (#148): accessible name of the keyboard-scrollable transcript region.
  'chat.transcript.label': 'Conversation transcript',
  'chat.stopped': 'Stopped — the reply may be incomplete',
  // #39: the calm one-time warm-up line under the pending first answer. Reassurance, not an
  // alert: the model IS working (one-time prompt prefill + load); later answers reuse it.
  'chat.warmup.hint':
    'The first answer takes a little longer — the model is warming up. Later answers will be faster.',
  'chat.scopeNotice': 'Answering from {titles} only',
  'chat.cancelDocTask': 'Cancel document task',
  'chat.placeholder.documents': 'Ask about your documents…',
  'chat.placeholder.chat': 'Message…',
  'chat.send.ask': 'Ask',
  'chat.send.send': 'Send',
  'chat.composer.stop': 'Stop',

  // ---- Chat: conversation list (ConversationList.tsx) ----
  'chat.list.title': 'Conversations',
  'chat.list.aria': 'Conversation history',
  'chat.list.newChat': '+ New chat',
  'chat.list.newDocQa': '+ New document Q&A',
  'chat.list.hide': 'Hide conversation list',
  'chat.list.empty': 'No conversations yet.',
  'chat.list.docMeta': 'Documents',
  'chat.list.otherGroup': 'Other / Library',
  'chat.list.rowOptionsAria': 'Options for conversation “{title}”',
  'chat.search.placeholder': 'Search conversations…',
  'chat.search.aria': 'Search conversations',
  'chat.search.resultsAria': 'Search results',
  'chat.search.resultsFor': 'Results for “{query}”',
  'chat.search.noMatches': "I didn't find a match. Try rephrasing.",
  'chat.search.count.one': '{count} result',
  'chat.search.count.other': '{count} results',
  'chat.group.today': 'Today',
  'chat.group.yesterday': 'Yesterday',
  'chat.group.last7days': 'Last 7 days',
  'chat.group.earlier': 'Earlier',
  'chat.delete.menuItem': 'Delete conversation',
  'chat.delete.title': 'Delete this conversation?',
  'chat.delete.confirm': 'Delete',
  'chat.delete.body': '“{title}” and its messages will be permanently removed from this drive.',
  'chat.delete.body@computer':
    '“{title}” and its messages will be permanently removed from this computer.',

  // ---- Chat: answer depth (DepthMenu.tsx; ids stay fast|balanced|deep) ----
  'chat.depth.trigger': 'Answer detail: {label}',
  'chat.depth.fast': 'Quick',
  'chat.depth.balanced': 'Balanced',
  'chat.depth.deep': 'Thorough',
  'chat.depth.fastHint': 'Short, to-the-point answers',
  'chat.depth.balancedHint': 'The everyday default',
  'chat.depth.deepHint': 'Thinks the problem through before answering — takes longer',

  // ---- Chat: skill picker + per-message glyph (skills plan §10/§15) ----
  'chat.skill.trigger': 'Skill: {label}',
  'chat.skill.none': 'No skill',
  'chat.skill.suggested': 'Suggested: {title} — use it?',
  // U-3: the same deterministic offer surfaced on the CLOSED picker trigger so a user who never
  // opens it still sees the nudge. Quiet, named, one tap selects it — never auto-applied (§22-D3).
  'chat.skill.suggestedHint': 'Suggested: {title}',
  'chat.skill.used': 'Skill: {title}',
  'chat.skill.usedTitle': 'This answer was shaped by the skill “{title}”.',
  // S13c (D3) — an AUTO-FIRED turn: visible (the glyph reads "Answered with …") + reversible (the
  // one-click undo re-runs the same question without the skill). Never a silent surprise.
  'chat.skill.autoFired': 'Answered with {title}',
  'chat.skill.autoFiredTitle':
    'The app applied the skill “{title}” to this answer automatically. You can get an answer without ' +
    'it.',
  'chat.skill.answerWithout': 'Answer without it',
  // AUD-01: the undo re-answers the turn, which deletes this reply — and the message foreign key
  // cascades that delete through the reply's evidence review. The affordance is DISABLED rather
  // than hidden (a vanishing button is the more confusing failure) and says why on hover/focus.
  'chat.skill.answerWithoutBlockedByReview':
    'This answer has an evidence review. Answering again would delete the review with its decisions and notes.',
  // SKA-38 (skills audit 2026-07-03, U6): the glyph label when a stamped turn's skill was later
  // DELETED — the provenance (and the undo) survive the deletion, honestly labelled.
  'chat.skill.removed': '(removed skill)',
  // #80 (wave R80) — the per-answer actionable skill OFFER: this answer's engine could not serve
  // the asked SHAPE (categories/sums from a list-only engine, or a low-confidence fallback), and
  // one click re-runs the same question with the named skill. The click IS the consent — nothing
  // auto-fires (S13b/D4). `offer.lead` is the quiet lead-in; `offer.model` is the provenance
  // marker shown ONLY on an offer the bounded local classification produced (vs the deterministic
  // rule, which needs no extra label — the answer's prose hint already explains it).
  'chat.skill.offer.lead': 'This looks like a job for a skill.',
  'chat.skill.offer.run': 'Run “{title}” for this question',
  'chat.skill.offer.model': 'Suggested by the local model',
  // #132: the offered skill was disabled/removed after the offer was made — the button disables with
  // this honest tooltip instead of silently re-answering without the skill.
  'chat.skill.offer.unavailable': 'This skill is disabled or was removed — enable it under Skills to run it.',
  // U3 (audit §4.3): a pick applies PER-TURN by default now — the persistent composer chip's × clears
  // both the session pick and any saved default, and the in-picker checkbox is the explicit opt-in to
  // persist the pick as this conversation's default. Nothing is silently kept across turns any more.
  'chat.skill.clear': 'Clear skill {title}',
  'chat.skill.keep': 'Keep for this conversation',
  // #46 — the first-selection info card: what the skill does / needs / can't do, said at the moment
  // of picking instead of discovered afterwards. Shown once per skill (then the ⓘ next to the
  // picker re-opens it on demand). The footer line states the pick's lifetime honestly.
  'chat.skill.infoButton': 'About “{title}”',
  'chat.skill.info.close': 'Hide this explanation',
  'chat.skill.info.needsLabel': 'Needs:',
  'chat.skill.info.limitsLabel': 'Keep in mind:',
  'chat.skill.info.perTurn':
    'Applies to your questions in this chat until you change or clear it — “Keep for this conversation” also saves it for later.',
  'chat.skill.info.learnMore': 'Learn more',
  // Tier-2 tool run — the calm transcript affordance + busy row + confirm modal (skills plan §12.2/§15, S11b)
  'chat.skill.tool.extractTransactions': 'Extract transactions',
  'chat.skill.tool.validateBalances': 'Check balances',
  'chat.skill.tool.categorize': 'Categorize',
  'chat.skill.tool.summarize': 'Summarize cashflow',
  'chat.skill.tool.exportCsv': 'Export to CSV',
  'chat.skill.tool.extractInvoice': 'Extract invoice',
  'chat.skill.tool.validateInvoiceTotals': 'Check totals',
  'chat.skill.tool.exportInvoiceCsv': 'Export to CSV',
  'chat.skill.tool.exportInvoiceJson': 'Export to JSON',
  'chat.skill.tool.exportInvoiceXml': 'Export to XML',
  'chat.skill.tool.redactDocument': 'Redact personal data',
  'chat.skill.tool.applyDocumentEdits': 'Apply text edits',
  // The breakdown question routed into the transcript after a categorize run (Phase 33, Q3) — it must
  // be both analysis- and category-shaped so the bank analysis handler answers it (0 model calls).
  'chat.skill.categorize.breakdownQuestion': 'Break down my spending by category.',
  // The question routed into the transcript after a "Summarize cashflow" run so the button produces a
  // real answer (the in/out/net totals from the 0-model-call bank analysis handler) instead of a bare
  // "Summarized N transactions" count — the figures stay main-side (the run state carries no figures).
  // Analysis-shaped but NOT category-shaped, so it yields the cash-flow totals, not the category breakdown.
  'chat.skill.summarize.question': 'Summarize my income and expenses.',
  'chat.skill.run.running.one': 'Running: {tool} on {count} document…',
  'chat.skill.run.running.other': 'Running: {tool} on {count} documents…',
  // U-1: the busy row naming the target document (the renderer resolves `{document}` from its own
  // loaded document list — the title never crosses the run-state IPC). Used when the name is known;
  // it falls back to the count form above otherwise.
  'chat.skill.run.runningOn': 'Running: {tool} on {document}…',
  // U-1: the run-bar target chooser (a >1-doc scope) + the single-doc name affordance.
  'chat.skill.run.chooseDocument': 'Choose target document',
  'chat.skill.run.thisDocument': 'this document',
  'chat.skill.run.cancel': 'Cancel',
  'chat.skill.run.done.one': 'Extracted {count} transaction.',
  'chat.skill.run.done.other': 'Extracted {count} transactions.',
  'chat.skill.run.done.categorize.one': 'Categorized {count} transaction.',
  'chat.skill.run.done.categorize.other': 'Categorized {count} transactions.',
  'chat.skill.run.done.summarize.one': 'Summarized {count} transaction.',
  'chat.skill.run.done.summarize.other': 'Summarized {count} transactions.',
  'chat.skill.run.done.export.one': 'Saved {count} row.',
  'chat.skill.run.done.export.other': 'Saved {count} rows.',
  'chat.skill.run.done.reconciled': 'Balances reconcile.',
  'chat.skill.run.done.unreconciled.one': "{count} row doesn't reconcile — check it before relying on it.",
  'chat.skill.run.done.unreconciled.other': "{count} rows don't reconcile — check them before relying on them.",
  'chat.skill.run.done.unchecked': 'No running balance was printed to check against.',
  'chat.skill.run.done.extractInvoice.one': 'Extracted {count} line item.',
  'chat.skill.run.done.extractInvoice.other': 'Extracted {count} line items.',
  'chat.skill.run.done.invoiceReconciled': 'The invoice totals add up.',
  'chat.skill.run.done.invoiceUnreconciled.one': "{count} total doesn't add up — check it before relying on it.",
  'chat.skill.run.done.invoiceUnreconciled.other': "{count} totals don't add up — check them before relying on them.",
  'chat.skill.run.done.invoiceUnchecked': 'No totals were printed to check against.',
  'chat.skill.run.done.redacted.one': 'Saved a redacted copy — {count} item hidden. Best-effort, not a guarantee — review it before sharing.',
  'chat.skill.run.done.redacted.other': 'Saved a redacted copy — {count} items hidden. Best-effort, not a guarantee — review it before sharing.',
  'chat.skill.run.done.redactedClean': 'No personal data was detected; saved a copy. Best-effort, not a guarantee — review it before sharing.',
  // Phase 7 (D78): the DEGRADED run — no model was running, so only offline rule-based detection ran.
  'chat.skill.run.done.redactedFloor.one': 'Saved a redacted copy — {count} item hidden (offline rule-based detection only, no model running). Review it before sharing.',
  'chat.skill.run.done.redactedFloor.other': 'Saved a redacted copy — {count} items hidden (offline rule-based detection only, no model running). Review it before sharing.',
  'chat.skill.run.done.redactedCleanFloor': 'No personal data was detected (offline rule-based detection only, no model running); saved a copy. Review it before sharing.',
  // #134: the locate pass hit its proposal cap — a very large document; detection stopped at the limit.
  'chat.skill.run.done.redactedCapped.one':
    'Saved a redacted copy — {count} item hidden. This document is very large, so automatic detection stopped at its limit and later items may be unmasked — review the whole copy before sharing.',
  'chat.skill.run.done.redactedCapped.other':
    'Saved a redacted copy — {count} items hidden. This document is very large, so automatic detection stopped at its limit and later items may be unmasked — review the whole copy before sharing.',
  // Phase 8 (D76/D78): targeted edits — N changes applied (all found), a partial variant when some
  // requested text wasn’t found and was skipped, and the no-match case (nothing written). Counts only.
  'chat.skill.run.done.edited.one': 'Applied {count} change and saved an edited copy. Review it before sharing.',
  'chat.skill.run.done.edited.other': 'Applied {count} changes and saved an edited copy. Review it before sharing.',
  'chat.skill.run.done.editedPartial.one': 'Applied {count} change; some requested text wasn’t found and was skipped. Saved an edited copy — review it before sharing.',
  'chat.skill.run.done.editedPartial.other': 'Applied {count} changes; some requested text wasn’t found and was skipped. Saved an edited copy — review it before sharing.',
  'chat.skill.run.done.editedNone': 'None of the requested text was found — nothing was changed and no copy was saved.',
  // #134: the locate pass hit its proposal cap — later places to change may never have been seen.
  'chat.skill.run.done.editedCapped.one':
    'Applied {count} change. This document is very large, so the search for places to change stopped at its limit — review the copy; later places may be unchanged.',
  'chat.skill.run.done.editedCapped.other':
    'Applied {count} changes. This document is very large, so the search for places to change stopped at its limit — review the copy; later places may be unchanged.',
  'chat.skill.run.failedGeneric': "That didn't work. Nothing was changed.",
  'chat.skill.run.error.unavailable': 'This tool isn’t available.',
  'chat.skill.run.error.needsExtraction': 'Read the document first with the “{button}” button, then run this tool.',
  'chat.skill.run.error.persistFailed': 'This couldn’t be saved. Nothing was changed.',
  'chat.skill.run.error.exportWriteFailed': 'The file couldn’t be saved. Nothing was changed.',
  // Phase 8 (D76): the document-edit refusals — there is no rule-based floor for edits, so a missing model
  // or instruction refuses cleanly (never a silent nothing).
  'chat.skill.run.error.needsModel': 'Start a model first — targeted edits need a running model to find the text to change.',
  'chat.skill.run.error.needsInstruction': 'Say what to change first (for example, “replace X with Y”), then run this again.',
  'chat.skill.run.error.editFailed': 'The edits couldn’t be completed. Nothing was changed.',
  // #620: the model failed during a redaction (a crash, a freeze, an error), or part of the document is
  // too long for its context window. Nothing is saved — a copy the model never finished is no redaction.
  'chat.skill.run.error.redactionModelStopped':
    'The AI model stopped before the redaction was finished. Nothing was saved. Run it again — if this keeps happening, restart the model on the AI Model screen.',
  'chat.skill.run.error.redactionTooLong':
    'Parts of this document are too long for the current model’s context window. Nothing was saved. Choose a larger context size on the AI Model screen and restart the model, then run it again.',
  'chat.skill.run.cancelled': 'Stopped. Nothing was saved.',
  // SKA-40 (skills audit 2026-07-03, U6): the store gave up polling a run after repeated errors — a
  // labelled, dismissable row rather than a silently vanished run.
  'chat.skill.run.stateUnknown': "Couldn't check on this skill — its result may be incomplete.",
  // SKA-6: a quiet chip when a skill run is working in ANOTHER chat (the run keeps going + is shown
  // there; here it is just a non-alarming presence hint). Content-free — names no document.
  'chat.skill.run.otherChatBusy': 'A skill is working in another chat.',
  // U-2: the one-tap follow-up on the extract RESULT row. The LLM categorize is user-initiated here,
  // not silently auto-run on extract. Content-free (names a tool action, never a document).
  'chat.skill.run.categorizeOffer': 'Categorize transactions',
  'chat.skill.run.dismiss': 'Dismiss',
  'chat.skill.confirm.title': 'Run this tool?',
  'chat.skill.confirm.body': 'This creates or exports a file from your documents.',
  // #261: the confirm names the document it will run on (snapshotted when the dialog opened).
  'chat.skill.confirm.target': 'Document: {document}',
  // #45: the document-transform confirms (redact/edit) state the OUTPUT format BEFORE the run — the
  // .docx-keeps-format / everything-else-becomes-.txt cliff was previously only discoverable in the
  // save dialog. Derived from the selected target's extension (mirrors main's source-format probe);
  // the matrix line is the no-known-target fallback.
  'chat.skill.confirm.outputDocx': 'The saved copy keeps this document’s Word format (.docx).',
  // #129: the redaction scope line — names what automatic masking cannot reach, so the same-format
  // export never implies whole-file redaction.
  'chat.skill.confirm.redactionScope':
    'Masking covers the document’s text (including headers, footers, footnotes, comments, and tracked changes) and clears author metadata and link targets. Pictures, scanned pages, and embedded objects are not checked — review the saved copy before sharing.',
  'chat.skill.confirm.outputText':
    'The saved copy will be plain text (.txt) — the original layout and formatting are not kept.',
  'chat.skill.confirm.outputMatrix':
    'Word documents (.docx) keep their format; PDFs and other formats save as a plain-text (.txt) copy.',
  'chat.skill.confirm.ok': 'Run',

  // ---- Chat: transcript + message actions ----
  'chat.role.user': 'You',
  'chat.role.assistant': 'HilbertRaum',
  'chat.thinking': 'Thinking…',
  'chat.actions.tryAgain': 'Try again',
  // #613: under the last question when it has no answer (an error, a crash, a stop before the first
  // word) — asks the same question again, without adding it to the conversation a second time.
  'chat.actions.sendAgain': 'Send again',
  'chat.actions.copy': 'Copy',
  'chat.actions.save': 'Save',
  'chat.actions.saveTitle': 'Save this conversation as a file (stays local)',
  // Result-tables §4 (Phase 2): shown only on answers carrying a structured result table.
  'chat.actions.exportCsv': 'Export CSV',
  'chat.actions.exportCsvTitle': 'Save this answer’s table as a CSV file (stays local)',
  // #286: the per-code-block toolbar inside an answer (Copy + Save). The titles double as the
  // accessible names, so blocks of different languages in one answer stay distinguishable.
  'chat.code.copy': 'Copy',
  'chat.code.copyTitle': 'Copy this code block to the clipboard',
  'chat.code.save': 'Save',
  'chat.code.saveTitle': 'Save this code block as a .{ext} file (stays local)',

  // ---- Chat: context compaction (context-compaction plan §5.1–§5.3) ----
  // The one-shot "summarizing…" status above the streaming bubble (§5.2).
  'chat.compaction.inProgress': 'Summarizing earlier messages to free up context…',
  // U5 (audit §3.6): the sibling one-shot status for an exhaustive skill handler reading the whole
  // document before its (deterministic, one-blob) answer — so the wait no longer reads as a hang.
  'chat.analysis.inProgress': 'Reading the whole document…',
  // The transcript summary marker (§5.3, D-b) — a subtle divider, expandable to read the summary.
  'chat.compaction.markerLabel': 'Earlier messages summarized',
  'chat.compaction.viewSummary': 'Show the summary of earlier messages',
  // The conversation-memory meter (§5.1, beta-feedback #25/D69). A short visible label so the
  // gauge reads as "how full THIS conversation's memory is", never as task/answer progress.
  // "context"/"Kontext" stays OUT of the visible label (design-guidelines no-jargon rule).
  'chat.context.label': 'Memory',
  // Tooltip teaches the fill mental model. {pct} is the visible %; {used}/{window} keep the
  // approximate-token honesty ("about" = the estimate is an over-count).
  'chat.context.usageTooltip': 'Memory for this conversation: {pct}% full (about {used} of {window} tokens).',
  'chat.context.willSummarize': 'When it fills up, older messages are summarized automatically to make room.',
  // Honest-signal truncation notice (§L0): shown on an assistant reply that was cut off at a token
  // ceiling (finish_reason 'length'). Label is the visible line; the hint is the tooltip. #498: the
  // label names NO cause — two ceilings produce the same signal — and the tooltip is picked by
  // `Message.truncatedCause`, so "raise the context size" is offered only when the window really
  // was the reason. A legacy row without a cause reads as '.context' (the pre-#498 advice).
  'chat.truncated.label': 'Reply cut off',
  // #600/#612: a reply that ended before it was finished — its own label, not "Reply cut off" (that
  // one means the model ran out of room). The hint names the cause, keyed by `Message.endedEarly`:
  // a model stop or switch, the chat's Stop button, or a lock / quit.
  'chat.endedEarly.label': 'Reply stopped',
  'chat.endedEarly.hint.model': 'The AI model was stopped or switched before this reply was finished.',
  'chat.endedEarly.hint.user': 'You stopped this reply before it was finished.',
  'chat.endedEarly.hint.lock': 'The workspace was locked or the app was closed before this reply was finished.',
  // #600/#612: under a question whose turn ended before the model wrote a word — same three causes.
  'chat.unanswered.model': 'Not answered — the AI model was stopped.',
  'chat.unanswered.user': 'Not answered — you stopped it.',
  'chat.unanswered.lock': 'Not answered — the workspace was locked or the app was closed.',
  'chat.truncated.hint.context':
    'The model ran out of room to finish this answer. Ask it to continue, start a new chat, or raise the context size on the AI Model screen.',
  'chat.truncated.hint.cap':
    'This grounded answer reached the fixed length the app allows for one reply. Ask the model to continue where it stopped.',
  'chat.truncated.hint.repeat':
    'The model started repeating itself, so the app stopped this reply. Ask again or narrow the ' +
    'question.',
  // #290: the per-answer speed line under a finished chat answer (this session only, never saved).
  // {tps} / {ttft} / {tokens} arrive pre-formatted for the UI language.
  'chat.speed.line': '{tps} tok/s · {ttft} s to first token · {tokens} tokens',
  'chat.speed.hint':
    'How fast this answer was generated: decode speed from the AI engine, the wait until the first word, and the number of tokens produced. Shown for answers from this session only.',

  // ---- Chat: document scope (ScopePopover.tsx) ----
  // Truthful, calm scope copy: zero documents routes to a "No documents yet · Add documents"
  // affordance, never a count of 0.
  'chat.scope.none': 'No documents yet · Add documents',
  'chat.scope.stopAsking': 'Stop asking {title}',
  'chat.scope.askToo': 'Ask {title} too',
  'chat.scope.removedDoc': 'Removed document',

  // ---- Chat: sources (SourcesDisclosure.tsx) ----
  'chat.sources.toggle': 'Sources ({count})',
  // The inline citation marker, DISPLAY-TIME only (#28 / beta-feedback plan Phase 1, D68). The
  // machine-stable index is always `S{n}` — baked into GROUNDING_RULES, emitted by the model, and
  // persisted in citations_json (never localized). We only relabel it at render: EN keeps 'S{n}';
  // DE shows 'Q{n}' ("Quelle") because "S" reads as "Seite" (page number) to a German user. Used
  // by SourcesDisclosure's card label and displayMap's inline-body rewrite.
  'chat.sources.marker': 'S{n}',
  'chat.sources.page': 'Page {page}',
  // Whole-document PROVENANCE (full-audit-2026-06-29 follow-up Phase 5, FE-B / F11 renderer
  // half): a tree/capped/extract answer's "citations" are the document SECTIONS it drew on
  // (leaf provenance, up to ~1000), NOT 1:1 inline-cited excerpts. The wording stays
  // breadth-neutral on purpose — the CoverageMeter beside it owns "whole document" /
  // "beginning" / "partial", so this label must not restate the breadth claim.
  // .one/.other pairs via tCount — a one-section document / a one-section reveal tail
  // rendered "1 sections" (full-audit 2026-07-11 CODE-8).
  'chat.sources.wholeDoc.one': 'Drawn from the document — {count} section',
  'chat.sources.wholeDoc.other': 'Drawn from the document — {count} sections',
  'chat.sources.wholeDocCaption': 'Sections covered',
  'chat.sources.sections.one': '{count} document section',
  'chat.sources.sections.other': '{count} document sections',
  'chat.sources.sectionsCaption': 'Document sections',
  'chat.sources.more.one': 'and {count} more section',
  'chat.sources.more.other': 'and {count} more sections',

  // ---- Chat: dictation (DictationButton.tsx) ----
  'chat.dictation.start': 'Dictate a message',
  // #497 (discoverability): the visibly disabled mic on a drive without the speech model, and
  // the hint its click reveals. #527: the hint names the piece that is really missing (the
  // speech model, the voice engine, both — or an engine this system has no build of), and its
  // own button names the action and opens the AI Model screen on the speech model.
  'chat.dictation.unavailable': 'Voice dictation is not installed',
  'chat.dictation.unavailableSystem': 'Voice dictation is not available on this computer',
  'chat.dictation.needsModel':
    'Dictating a message needs the speech model, which is not installed. You can add it on the ' +
    'AI Model screen.',
  'chat.dictation.needsEngine':
    'Dictating a message needs the voice engine, which is not installed. You can install it on ' +
    'the AI Model screen.',
  'chat.dictation.needsModelAndEngine':
    'Dictating a message needs the speech model and the voice engine, which are not installed ' +
    'yet. You can add both on the AI Model screen.',
  'chat.dictation.engineUnsupported':
    'Voice dictation is not available on this computer yet: the app cannot install the voice engine it needs here.',
  'chat.dictation.getModel': 'Get the speech model',
  'chat.dictation.getEngine': 'Get the voice engine',
  'chat.dictation.setUp': 'Set up voice dictation',
  'chat.dictation.stop': 'Stop dictation and insert the text',
  'chat.dictation.transcribing': 'Turning your speech into text',
  'chat.dictation.noSpeech': 'No speech was recognized — try speaking again.',
  // #497: the level gate's refusal (canonical English lives in lib/dictation.ts, exact-matched
  // at display like micBlocked). A muted/wrong device, or the OS feeding a blocked app silence.
  'chat.dictation.silent':
    'No sound reached the microphone. Check that it is not muted and that HilbertRaum may use it in the system settings, then try again.',
  // #497 follow-up: the LIVE hint under the message box while recording (useNoSignalHint.ts).
  'chat.dictation.noSignal':
    'No sound is reaching the microphone — check that it is not muted and that the right input device is selected.',
  'chat.dictation.micBlocked':
    'The microphone could not be used. Check the system microphone settings, then try again.',

  // ---- Documents (DocumentsScreen.tsx) ----
  'docs.title': 'Documents',
  'docs.lead':
    'Import documents to ask questions about them. Each file is copied into your workspace and ' +
    'prepared for search — everything stays on this drive. Ask from the Chat screen\'s “Ask my ' +
    'documents” mode.',
  'docs.lead@computer':
    'Import documents to ask questions about them. Each file is copied into your workspace and ' +
    "prepared for search — everything stays on this computer. Ask from the Chat screen's “Ask my " +
    'documents” mode.',
  'docs.status.queued': 'Waiting',
  'docs.status.extracting': 'Reading',
  'docs.status.preparing': 'Preparing',
  'docs.status.indexed': 'Ready',
  'docs.status.failed': 'Failed',
  'docs.status.deleted': 'Deleted',
  'docs.status.transcribing': 'Transcribing…',
  'docs.task.summaryBusy': 'Summarizing…',
  'docs.task.translationBusy': 'Translating…',
  'docs.task.compareBusy': 'Comparing…',
  'docs.task.ocrBusy': 'Reading the scan…',
  'docs.task.treeBusy': 'Building a deep index…',
  'docs.task.extractBusy': 'Scanning for details…',
  'docs.task.summaryBusyTitle': 'The summary is being written',
  'docs.task.translationBusyTitle': 'The translation is being written',
  'docs.task.compareBusyTitle': 'The comparison is being written',
  'docs.task.ocrBusyTitle': 'The scanned pages are being read',
  'docs.task.treeBusyTitle': 'A deep index is being built for the whole document',
  'docs.task.extractBusyTitle':
    'The whole document is being scanned so it can answer “list every…” questions',
  'docs.task.categorizeBusy': 'Categorizing transactions…',
  'docs.task.categorizeBusyTitle': 'The statement’s transactions are being categorized',
  // OCR-R P1 (FE-4/FE-5): the OCR task's final step is the minutes-long re-ingest, not page
  // reading — the busy label switches to this once the last step is reached (the count keeps
  // the "pages + 1" total). After a cancel click the button reads the honest "stopping if
  // possible" — a cancel during the re-ingest is deliberately ignored (the GAP-7 contract).
  'docs.task.ocrFinishing': 'Finishing — making the text searchable…',
  'docs.task.stopping': 'Stopping if possible…',
  'docs.error.noSupported': 'No supported documents were found in that selection.',
  'docs.removedDocFallback': 'a removed document',
  // Provenance lines render around inline <b>title</b> elements.
  'docs.provenance.compareBefore': 'Comparison of ',
  'docs.provenance.compareMiddle': ' and ',
  'docs.provenance.translatedBefore': 'Translated from ',
  'docs.provenance.summaryBefore': 'Summary of ',
  'docs.provenance.generatedBefore': 'Generated from ',
  // #340 Tier-2: a knowledge-pack article saved as a document — the archive is the source.
  'docs.provenance.articleBefore': 'Saved from the knowledge pack ',
  'docs.provenance.articleUnknownArchive': '(name unknown)',
  'docs.import.busy': 'Importing…',
  'docs.import.files': 'Import files',
  'docs.import.folder': 'Import folder',
  // #274: the folder walk was cut by its budget — the count is a lower bound, not the folder.
  'docs.import.walkCut.one': 'The folder was too large to scan completely — {count} item was counted.',
  'docs.import.walkCut.other': 'The folder was too large to scan completely — {count} items were counted.',
  'docs.refresh': 'Refresh',
  'docs.loading': 'Loading documents…',
  'docs.askSelected': 'Ask these documents ({count})',
  'docs.askSelectedTitle': 'Open a document Q&A scoped to the selected documents',
  'docs.compareBtn': 'Compare (2)',
  'docs.compareBtnTitle':
    'Write a comparison of the two selected documents with the local model — nothing ' +
    'leaves this drive',
  'docs.compareBtnTitle@computer':
    'Write a comparison of the two selected documents with the local model — nothing leaves this ' +
    'computer',
  'docs.reindexAll': 'Re-index all ({count})',
  'docs.reindexAllTitle': 'Re-index every document that was indexed with a different search model',
  // .one/.other pairs via tCount — the single-stale-document case read "Re-index 1
  // documents?" (full-audit 2026-07-11 CODE-8).
  'docs.reindexAllConfirm.title.one': 'Re-index {count} document?',
  'docs.reindexAllConfirm.title.other': 'Re-index {count} documents?',
  'docs.reindexAllConfirm.body':
    'This re-reads and re-embeds every stale document one at a time. It can take several ' +
    'minutes and uses the processor heavily — you can keep working, but answers may be slower ' +
    'until it finishes.',
  'docs.reindexAllConfirm.confirm': 'Re-index all',
  'docs.retryAllFailed': 'Retry all ({count})',
  'docs.retryAllFailedTitle': 'Re-index every document that failed to index',
  'docs.retryAllConfirm.title.one': 'Retry {count} failed document?',
  'docs.retryAllConfirm.title.other': 'Retry {count} failed documents?',
  'docs.retryAllConfirm.body':
    'This re-reads and re-embeds every failed document one at a time. It can take several ' +
    'minutes and uses the processor heavily — you can keep working, but answers may be slower ' +
    'until it finishes. Documents that fail again stay on this tab.',
  'docs.retryAllConfirm.confirm': 'Retry all',
  'docs.reindexAllProgress': 'Re-indexing {done} of {total}…',
  'docs.reindexAllCancel': 'Cancel',
  'docs.reindexAllCancelled': 'Re-indexing stopped — {done} of {total} done.',
  // Plural pair ({done} → tCount's {count}) — "Re-indexed 1 documents." (CODE-8).
  'docs.reindexAllDone.one': 'Re-indexed {count} document.',
  'docs.reindexAllDone.other': 'Re-indexed {count} documents.',
  'docs.reindexAllPartial':
    'Re-indexed {done} of {total} — {failed} failed. Failed documents stay under “Needs attention”.',
  'docs.supported.base':
    'Supported: TXT, Markdown, PDF, DOCX, CSV — audio recordings (WAV, MP3, FLAC, OGG), which ' +
    'are transcribed locally',
  'docs.supported.ocrExtra': ', and photos of pages (PNG, JPG), which are read locally',
  'docs.preparing': 'Preparing your documents so you can ask about them…',
  'docs.empty.title': 'No documents yet',
  'docs.empty.line': 'Import files to ask questions about them — everything stays on this drive.',
  'docs.empty.line@computer':
    'Import files to ask questions about them — everything stays on this computer.',
  'docs.selectAria': 'Select {title} for asking',
  'docs.selectTitle': 'Select to ask only chosen documents',
  'docs.selectAllAria': 'Select all documents',
  'docs.selectAllTitle': 'Select all visible documents, or clear the selection',
  'docs.meta.sectionsCount.one': '{count} section',
  'docs.meta.sectionsCount.other': '{count} sections',
  'docs.meta.summary': 'Summary',
  // The file kind that leads a document row's meta line (documents/format.tsx `friendlyMimeLabel`):
  // plain text, and the fallback for an audio / image / text type that has no format name.
  'docs.meta.type.text': 'Text',
  'docs.meta.type.audio': 'Audio',
  'docs.meta.type.image': 'Image',
  'docs.scan.ocrOffer': 'Use “Make searchable (OCR)” on this row to read the pages.',
  // #410: the in-app download first (the install control sits under the row's banner); the
  // drive-setup script stays the DIY alternative. `…Offline` is the copy when this drive has no
  // usable download list, so there is no button to point at.
  'docs.scan.ocrMissing':
    'Making it searchable needs the OCR files, which are not installed. Download them below — ' +
    'or, on a drive you set up yourself, add them with "fetch-runtime --family ocr".',
  'docs.scan.ocrMissingOffline':
    'Making it searchable needs the OCR files, which are not on this drive. To add them, re-run ' +
    'the drive setup with "--with-assets", or fetch only the OCR files with ' +
    '"fetch-runtime --family ocr".',
  // #410: appended at DISPLAY time to a failed photo row whose stored error is
  // `main.ingest.imageNeedsOcr` (persist-canonical — its own text never changes).
  'docs.photo.ocrMissing': 'Download the OCR files below, then use “Try again” to read this photo.',
  'docs.photo.ocrMissingOffline':
    'Add the OCR files with the drive setup ("fetch-runtime --family ocr"), then use “Try again” to ' +
    'read this photo.',
  'docs.photo.ocrReady': 'Text recognition is ready now — use “Try again” to read this photo.',
  // Scan-row explanation + Documents banner when the OCR files are there but the recognizer could
  // not start: a gap in the app or a damaged language file, so neither blames the version
  // (#232, #1137).
  'docs.scan.ocrUnavailable':
    'Making it searchable needs text recognition (OCR), which could not start.',
  'docs.ocr.unavailableBanner':
    'Text recognition (OCR) could not start. Photos are stored without readable text and ' +
    'scanned PDFs cannot be made searchable until this is fixed.',
  'docs.stale.banner':
    'This document was prepared with a different search model — re-index it so answers ' +
    'can find it.',
  'docs.preview': 'Preview',
  'docs.previewBusy': 'Opening…',
  'docs.previewTitle': 'Read the extracted text (read-only; nothing leaves the app)',
  'docs.cancel': 'Cancel',
  'docs.cancelOcrTitle': 'Stop reading the scan',
  'docs.cancelTaskTitle': 'Stop the task',
  // full-audit 2026-07-11 F2 rider (CODE-6 follow-up): the doctasks store gave up polling after
  // repeated IPC errors — the row shows a labelled, dismissable state (the SKA-40
  // `chat.skill.run.stateUnknown` treatment) instead of a busy/Cancel pair stuck until reload.
  'docs.task.stateUnknown': "Couldn't check on this task — it may still be running.",
  'docs.task.dismiss': 'Dismiss',
  'docs.makeSearchable': 'Make searchable (OCR)',
  'docs.makeSearchableTitle':
    'Read the scanned pages with local text recognition — nothing leaves this drive',
  'docs.makeSearchableTitle@computer':
    'Read the scanned pages with local text recognition — nothing leaves this computer',
  // The D33 explicit redo (OCR-R P1 FE-2): an already-OCR'd PDF can be read again (better
  // assets / a bad first pass) — distinct from Re-index, which REUSES the stored recognition.
  'docs.makeSearchableAgain': 'Read again (OCR)',
  // #574: on a photo, "Read again (OCR)" re-reads the stored photo (a re-index).
  'docs.makeSearchableAgainPhotoTitle': 'Read the photo again with the local text recognition',
  'docs.makeSearchableAgainTitle':
    'Run the local text recognition again and replace the stored reading — Re-index reuses it',
  'docs.summarize': 'Summarize',
  'docs.summarizeAgain': 'Summarize again',
  'docs.translate': 'Translate',
  // The model-missing state (TG-3, plan O2/D3): the Translate item disables and this
  // sibling item deep-links to the AI Model screen.
  'docs.translateNoModel': 'Get the translation model…',
  'docs.translateNoModelTitle':
    'Translating needs the translation model — download it on the AI Model screen',
  'docs.export': 'Export',
  // #90: the original-bytes export for IMPORTED documents (generated docs keep the text
  // "Export" above). The warning is the docs voice of the §24.3 encryption-boundary copy
  // (review.export.encryptionWarning, verbatim) — shown in the ConfirmDialog on every
  // platform and in the macOS save sheet via the dialog `message`.
  'docs.exportOriginal': 'Export original file',
  // #188: the reason the entry is disabled, shown on hover — the menu no longer offers an
  // export that would fail after the click.
  'docs.exportOriginal.gone': 'The stored copy of this file is missing, so it cannot be exported.',
  'docs.exportOriginalConfirm.title': 'Export the original file?',
  'docs.exportOriginal.warning':
    'This exported file is stored outside the encrypted HilbertRaum workspace and is not protected by your workspace password.',
  'docs.reindex': 'Re-index',
  'docs.reindexBusy': 'Re-indexing…',
  'docs.reindexTitle': 'Read and prepare the stored copy again',
  // #194: the single-document actions confirm themselves, the way the bulk "Re-index all"
  // has since M-U6. Re-indexing an already-healthy document leaves the refreshed list looking
  // identical, so without this "it worked" and "nothing happened" are the same event. Both
  // toasts name the document, because the row they were fired from may have scrolled away.
  'docs.reindexDone': '“{title}” re-indexed.',
  'docs.delete': 'Delete',
  'docs.deleteBusy': 'Deleting…',
  'docs.deleteDone': '“{title}” deleted.',
  // Failed-import row actions (§11.6 follow-up): a failed import never produced text, so
  // Preview is meaningless — the inline pair becomes Remove (clear the failed entry) and,
  // only when re-indexing could help (a transient read/parse error, NOT an unsupported type),
  // Try again.
  'docs.failed.remove': 'Remove',
  'docs.failed.removeTitle': 'Remove this failed import from the list',
  'docs.failed.retry': 'Try again',
  'docs.failed.lead': 'This file couldn’t be processed.',
  // #573: shown only after a chat's "Go to Documents" — returns to that conversation.
  'docs.backToChat': 'Back to chat',
  'docs.failed.retryTitle': 'Read and prepare this file again',
  // Per-row overflow ("⋯") menu (§11.6): one inline Preview + this menu carries the rest.
  // The trigger keeps an accessible name even though it is revealed on hover.
  'docs.moreActions': 'More actions for {title}',
  'docs.audioConfirm.title': 'Import large audio?',
  'docs.audioConfirm.confirm': 'Import and transcribe',
  'docs.audioConfirm.contains.one': 'This selection contains {count} audio recording ({size}).',
  'docs.audioConfirm.contains.other': 'This selection contains {count} audio recordings ({size}).',
  'docs.audioConfirm.body':
    'Each recording is copied into your workspace and transcribed locally — a long recording ' +
    'can take a while. You can keep using the app meanwhile.',
  'docs.deleteConfirm.title': 'Delete “{title}”?',
  'docs.deleteConfirm.body':
    'This permanently removes the document, its extracted text, and its search index from ' +
    'your workspace. The original file outside the workspace is not touched.',
  'docs.translateModal.title': 'Translate “{title}”',
  'docs.translateModal.aria': 'Translate {title}',
  'docs.translateModal.hint':
    'The local model writes a translated copy as a new document — searchable and ' +
    'askable like any import, and nothing leaves this drive. Machine translations ' +
    'can contain errors.',
  'docs.translateModal.hint@computer':
    'The local model writes a translated copy as a new document — searchable and askable like ' +
    'any import, and nothing leaves this computer. Machine translations can contain errors.',
  'docs.translateModal.from': 'From',
  'docs.translateModal.to': 'To',
  'docs.translateModal.start': 'Translate',
  'docs.translateModal.sameLang': 'Pick two different languages.',
  'docs.previewModal.aria': 'Preview of {title}',
  'docs.previewModal.hint':
    'Read-only extracted text — this is what document search and answers are based on.',
  'docs.previewModal.ocrInfo.one':
    'Text recognized (OCR) — {count} page. Recognition can contain errors.',
  'docs.previewModal.ocrInfo.other':
    'Text recognized (OCR) — {count} pages. Recognition can contain errors.',
  // #576: some pages read by OCR produced no text (blank pages, separator sheets) — count only
  // the ones that did. {total} is always at least 2 here.
  // #574: a photo of a page read by OCR on import.
  'docs.previewModal.ocrInfoPhoto':
    'Text recognized (OCR) from this photo. Recognition can contain errors.',
  'docs.previewModal.ocrInfoPartial':
    'Text recognized (OCR) on {count} of {total} pages. Recognition can contain errors.',
  // #575: the scanned pages of a text PDF were read and turned out blank.
  'docs.previewModal.ocrInfoNone.one':
    'Text recognition (OCR) read {count} scanned page and found no text on it.',
  'docs.previewModal.ocrInfoNone.other':
    'Text recognition (OCR) read {count} scanned pages and found no text on them.',
  // #538: pages the recognizer was unsure of (low mean confidence). The lead is shared by the row
  // caption and the preview; the preview adds the causes and a "Read again (OCR)" action.
  'docs.ocr.unsure.page': 'Text recognition was unsure of this page.',
  'docs.ocr.unsure.onlyRecognized': 'Text recognition was unsure of the one page it recognized.',
  'docs.ocr.unsure.photo': 'Text recognition was unsure of this photo.',
  'docs.ocr.unsure.some': 'Text recognition was unsure on {count} of the {total} recognized pages.',
  'docs.ocr.unsure.all': 'Text recognition was unsure on all {count} recognized pages.',
  // #575: a text PDF that also holds scanned pages (no text layer, an image) — a quiet row
  // caption; "Make searchable (OCR)" in the row's ⋯ menu reads just those pages.
  'docs.ocr.scannedPages': 'Scanned pages without readable text yet: {count} of {total}.',
  'docs.ocr.scannedPagesNeedsOcr': 'Reading them needs the OCR files (AI Model screen).',
  'docs.ocr.unsure.causes':
    'A blurry, skewed or handwritten original reads poorly, and so does a language other than ' +
    'German or English.',
  'docs.previewModal.summary': 'Summary',
  'docs.previewModal.generatedBy': 'Generated by {model}',
  'docs.previewModal.truncated':
    'This document is long — the summary covers its beginning. The rest is still ' +
    'searchable and answerable in chat.',
  'docs.previewModal.beginningNote':
    'Note: this summary covers only the beginning of the document.',
  'docs.previewModal.regenerate': 'Regenerate',
  'docs.previewModal.copy': 'Copy',
  'docs.previewModal.save': 'Save',
  'docs.previewModal.copied': 'Summary copied',
  'docs.previewModal.copyFailed': 'Could not copy to the clipboard',
  'docs.previewModal.savedTo': 'Summary saved to {path}',
  'docs.previewModal.noText': 'No text could be extracted from this document.',
  'docs.previewModal.documentText': 'Document text',
  'docs.previewModal.page': 'Page {page}',
  'docs.previewModal.showMore': 'Show more',
  'docs.previewModal.loadingMore': 'Loading…',
  'docs.previewModal.segmentProgress': 'Showing {shown} of {total}',

  // ---- Deep index + coverage (whole-document-analysis plan §5.2) ----
  // User words only: "deeply indexed" (a ready summary tree), "sections" (chunks),
  // "passages" (retrieved excerpts). No tree/node/chunk/vector/embedding jargon.
  'docs.deepIndex.build': 'Build deep index',
  'docs.deepIndex.reindexFirst': 'Re-index for deep index',
  'docs.deepIndex.ready': 'Deeply indexed',
  'docs.deepIndex.readyTitle':
    'A whole-document deep index is ready — summaries and listing answers can cover everything',
  'coverage.relevance': 'Based on the most relevant passages — not the whole document',
  'coverage.relevance.counted': 'Based on sections: {covered} of {total}',
  'coverage.capped.whole': 'Covers the whole document',
  'coverage.capped.beginning': 'Covers the beginning of the document',
  // The same when the sources name more than one document (a comparison): `review.evidence.captionBeginningSeveral` in short.
  'coverage.capped.beginningSeveral': 'Does not fully cover all of the documents',
  'coverage.capped.wholeSeveral': 'Fully covers all of the documents',
  'coverage.tree.whole': 'Covers the whole document (deeply indexed)',
  'coverage.tree.beginning': 'Covers the beginning of the document — it was too large to read in full',
  'coverage.tree.partial': 'Deep index in progress — {covered} of {total} sections',
  'coverage.tree.pending': 'No deep index yet',
  'coverage.depth': 'Detail: {label}',
  'coverage.tier.1': 'Overview',
  'coverage.tier.2': 'Section by section',
  'coverage.tier.3': 'Detailed (full coverage)',
  'coverage.tier.hint.1': 'Fastest — the stored overview',
  'coverage.tier.hint.2': 'A richer pass across the sections',
  'coverage.tier.hint.3': 'The most detail, across the whole document',
  'coverage.tierSelect.trigger': 'Detail: {label}',
  // Structured-extract listing coverage (whole-document-analysis plan §4.2/§5.2, Phase 3).
  // Exhaustive over the sections scanned — NEVER "complete" (H7). "Whole document" only when
  // every in-scope document is fully indexed.
  // U1 (audit §2.3 / ux-10): softened from "Every match found …", which overclaimed exhaustiveness of the
  // EXTRACTION (a small model / an unusual layout can miss a match). "Read across …" is the honest claim —
  // every section was READ; it does not assert every match was captured.
  'coverage.extract.whole': 'Read across the whole document — sections scanned: {scanned}',
  'coverage.extract.wholeUnparsed':
    'Read across the whole document — sections scanned: {scanned}, could not be read: {unparsed}',
  'coverage.extract.sections': 'Sections scanned: {scanned}',
  'coverage.extract.sectionsUnparsed': 'Sections scanned: {scanned}, could not be read: {unparsed}',

  // ---- "List every X" answer (whole-document-analysis plan §4.2, Phase 3) ----
  // The deterministic listing answer (0 model calls). User words only — "sections", no
  // chunk/record/extract jargon. Honest: exhaustive over the sections scanned, not "complete".
  'analysis.kind.generic': 'items',
  'analysis.kind.date': 'dates',
  'analysis.kind.amount': 'amounts',
  'analysis.kind.party': 'parties',
  'analysis.kind.obligation': 'obligations',
  'analysis.listing.coverageWhole':
    'Searched the whole document — {kind} found: {count}; sections scanned: {scanned}{unparsed}:',
  'analysis.listing.coverageSections':
    'Search result — {kind} found: {count}; sections scanned: {scanned}{unparsed}:',
  'analysis.listing.empty': 'No {kind} found — sections scanned: {scanned}{unparsed}.',
  'analysis.listing.unparsedSuffix': ' ({k} could not be read)',
  'analysis.listing.item': '- {value} (×{count})',
  'analysis.listing.caveat':
    'This list is exhaustive over the sections scanned — not guaranteed complete (a small ' +
    'model can miss an item, and very similar entries may be merged).',
  'analysis.listing.refPage': 'p. {n}',
  'analysis.listing.refSection': 'section {n}',
  // #50: an empty listing dominated by unreadable sections is almost always a failed extract
  // pass (e.g. a reasoning model at indexing time), not a document with nothing to list. Say
  // so actively and point at the fix, like `analysis.wholeDocHint` does.
  'analysis.listing.unparsedHint':
    '**Heads-up:** most sections could not be read when this document was indexed, so this result is ' +
    'unreliable. Open Documents and run “Build deep index” again — sections that could not be read ' +
    'are retried (a larger model helps).',
  'analysis.listing.unparsedHintAmountSkill':
    'For a bank statement, the bank-statement skill in the chat’s skill menu reads the ' +
    'amounts exactly.',
  // #54: an aggregation-shaped ask (categorize / group by / sum per category) is deliberately
  // served by the whole-document listing (never a lossy top-k sum, #37) — but the listing can
  // only COUNT values, not categorize or sum them. Lead with the shape mismatch so the list
  // below is never mistaken for the requested result, and point at the engine that can do it.
  'analysis.listing.aggregationHint':
    '**Heads-up:** you asked for categories or sums, but this answer can only list the values ' +
    'found in the document, with how often each appears — it cannot group or add them up.',
  'analysis.listing.aggregationHintAmountSkill':
    'For a bank statement, enable the bank-statement skill in the chat’s skill menu and ask ' +
    'again — it groups the transactions into categories and adds up each category exactly.',
  // #37/#38: the router recognised a whole-document question (list / count / categorize /
  // sum per category) but no deep index exists in scope, so the answer below comes from
  // top-k retrieval. Say so ACTIVELY and point at the fix — the coverage fraction alone
  // ("Based on 5 of 25 sections") is too easy to miss under a plausible-looking sum.
  // #641: shown only when the answer really left sections out, and it promises only what the
  // deep index adds to a chat answer — a list drawn from every section, not "a complete answer".
  'analysis.wholeDocHint':
    '**Heads-up:** this answer is based only on the most relevant sections, so it may miss items. ' +
    'For a list that covers every section, open Documents, choose “Build deep index” for the ' +
    'document, and ask again.',
  // #641: the same honesty for a question about "all" of something that the deep index cannot
  // answer either (an explain request, or a thing it does not collect) — so no advice to build it.
  'analysis.partialAnswerHint':
    '**Heads-up:** this answer is based only on the most relevant sections, so it may miss items.',
  // #649: a total asked of one document read whole is the model's own arithmetic, which a small model
  // can get wrong even with every section in front of it (design-guidelines §11.24). Worded to stay true
  // when the document states the total and the model only read it.
  'analysis.wholeReadSumHint':
    '**Heads-up:** the model works out totals itself and can miss or miscount items. Check any total ' +
    'against the sources.',
  'analysis.wholeDocBeginningOnly':
    '**Heads-up:** this document was too long to read in full, so this answer covers only its ' +
    'beginning. To check something later in the document, ask about that detail directly.',
  'analysis.newerExtractorNote':
    '_These figures were read by a newer version of HilbertRaum and are shown as that version read ' +
    'them._',

  // ---- Bank-statement analysis answer (full-doc-skills plan §3.1, Phase 2) ----
  // The deterministic, whole-document answer the bank-statement analysis handler synthesises
  // from the extracted transaction table (0 model calls). Honours SKILL.md: quote the printed
  // figures, lead with the count, surface unreconciled rows BEFORE the total, never invent a
  // number. Amounts/dates/currency are CONTENT and pass through verbatim as params.
  'skills.bankAnalysis.count': 'I read the whole statement. Transactions: **{count}**.',
  // U1 (audit §2.3): the honesty-gated headline. The extractor scanned every section but could not turn
  // **{dropped}** money-bearing line(s) into a transaction — so it must NOT claim these are every one.
  'skills.bankAnalysis.countPartial':
    'Transactions read: **{count}**. Lines with a figure I couldn’t parse into a transaction: ' +
    '**{dropped}** — so this may not be every transaction. Check those lines against the document.',
  // U1 (audit §2.3): the CONTRADICTED-D56 headline — no "whole statement" claim over a body that says the
  // printed balances don’t reconcile (fixes the self-contradiction the old count line created).
  'skills.bankAnalysis.countContradicted':
    'Transactions read: **{count}**. This statement’s printed balances don’t add up against them — ' +
    'so I can’t confirm these are all of them.',
  // U1 (audit §2.3 / ux-11): the empty read is no longer a dead end — blame the READER, not the document,
  // and name the next step (OCR a scan; otherwise the layout may not be machine-readable).
  'skills.bankAnalysis.empty':
    'I scanned the whole document but couldn’t parse any transactions from it. The rows may be in a scanned ' +
    'image or an unusual layout my reader can’t follow. If this is a scan, run OCR (text recognition) on it ' +
    'first; otherwise the layout may not be machine-readable — open the statement to read the figures directly.',
  'skills.bankAnalysis.couldNotRead': 'I couldn’t read this statement, so I can’t analyse it.',
  'skills.bankAnalysis.unreconciledHeading':
    'Check these rows first — their printed running balance doesn’t reconcile with the amounts:',
  'skills.bankAnalysis.unreconciledItem': '- {date} · {description} · {amount} {currency}',
  'skills.bankAnalysis.totals':
    'Money in: **{inAmount} {currency}** · Money out: **{outAmount} {currency}** · Net change: **{netAmount} {currency}**.',
  'skills.bankAnalysis.noCurrency':
    'These transactions use more than one currency, so there is no single combined total — a total would have to be split per currency.',
  // Completeness gate (§3.5, D56) — the CONTRADICTED case: the document makes a balance CLAIM the rows
  // refute (a per-row balance mismatches, or a printed opening+closing pair that doesn't tie out). The
  // read is suspect, so I refuse a total that might be a mis-read/partial sum dressed up as the whole.
  'skills.bankAnalysis.incompleteNoTotal':
    'I couldn’t confirm I captured the whole statement — its printed balances don’t add up against the ' +
    'transactions I read, so the figures may be mis-read or incomplete. To avoid giving you a total that ' +
    'might be wrong, I won’t state a sum here; please open the statement and check the figures yourself.',
  'skills.bankAnalysis.categoryHeading': 'By category:',
  'skills.bankAnalysis.categoryItem': '- {category}: {amount} {currency} ({count})',
  'skills.bankAnalysis.categoryAssisted':
    '_Categories are model-assisted — a label may be off, but the totals above are unchanged._',
  // Honesty note for the DETERMINISTIC breakdown (audit C-2): the chat path groups by a quick rule set
  // (no model call) so the result is path-dependent — the "Categorize" button uses the richer
  // model-assisted taxonomy (Groceries/Dining/…). Say so, so the two entry points are not silently
  // divergent. Shown only when the breakdown was NOT model-assisted.
  'skills.bankAnalysis.categoryRuleBased':
    '_This is a quick rule-based grouping (no model used). For a richer, model-assisted breakdown, run the “Categorize” button._',
  // Localized DISPLAY labels for the fixed category set (Phase 33). The PERSISTED identifier stays the
  // canonical English name (the enum / model-assisted detection key on it); only the breakdown display
  // is localized. An unknown name (e.g. a future user category) falls back to its raw identifier.
  'skills.bankCategory.Groceries': 'Groceries',
  'skills.bankCategory.Dining': 'Dining',
  'skills.bankCategory.Transport': 'Transport',
  'skills.bankCategory.Utilities': 'Utilities',
  'skills.bankCategory.Rent': 'Rent',
  'skills.bankCategory.Insurance': 'Insurance',
  'skills.bankCategory.Subscriptions': 'Subscriptions',
  'skills.bankCategory.Health': 'Health',
  'skills.bankCategory.Shopping': 'Shopping',
  'skills.bankCategory.Income': 'Income',
  'skills.bankCategory.Transfer': 'Transfer',
  'skills.bankCategory.Fees': 'Fees',
  'skills.bankCategory.Cash': 'Cash',
  'skills.bankCategory.Tax': 'Tax',
  'skills.bankCategory.Spending': 'Spending',
  'skills.bankCategory.Uncategorized': 'Uncategorized',
  'skills.bankAnalysis.caveat':
    'These figures are the statement’s own printed amounts, read across the whole document — ' +
    'nothing here is added up from prose or invented.',
  // Completeness gate (§3.5, D56) — the UNVERIFIED case: the statement prints NO opening/closing balance
  // to confirm I read every row, but nothing CONTRADICTS what I read either. So I give a clearly LABELLED
  // sum of the rows read — NOT a verified statement total — rather than refuse a perfectly honest figure.
  'skills.bankAnalysis.unverifiedCaveat':
    'These figures are the sum of every transaction I read across the whole document (total: ' +
    '**{count}**). The statement prints no opening or closing balance, so I can’t confirm those are ' +
    'every transaction — treat them as a sum of the rows shown, not a verified statement total. ' +
    'Nothing here is added up from prose or invented.',
  // R5 (audit §5.7): the one honest date caveat, appended only when the document gave no evidence of day-
  // vs month-first ordering and its dates were therefore read day-first (the de-AT default). Content-free.
  'skills.bankAnalysis.dateOrderCaveat':
    'A note on the dates: this statement gives no sign whether they’re day-first or month-first, so I read ' +
    'them day-first (day.month.year) — a date like 03.05. could be 3 May or 5 March. Check any date that ' +
    'matters against the document.',
  // A bounded transaction listing so "show me the transactions" is answerable (figures pass through verbatim).
  'skills.bankAnalysis.transactionsHeading': 'Transactions:',
  'skills.bankAnalysis.transactionItem': '- {date} · {description} · {amount} {currency}',
  // W4 (audit §3.3): name the REAL affordances, not a self-referential escape hatch. The old copy told the
  // user to "ask me to export … as CSV" — but the bank handler had no format mode and re-triggered the same
  // template, an infinite loop. Now it points at the run-bar Export button (its actual label, for a saved
  // file) AND the inline chat serialization W4 added (CSV or JSON right here in chat).
  'skills.bankAnalysis.transactionsMore':
    '… and **{count}** more. To see every row, use the **Export to CSV** button in the run bar to save the ' +
    'whole statement, or just ask for it as CSV or JSON right here in chat.',
  // W4 (audit §8.1): the deterministic figure echo printed UNDER a grounded-data model answer, so any model
  // misquote is immediately contradicted by the parser's own money-in / money-out / net. Amounts verbatim.
  // SKA-4 (W6, audit §4.5): the bank in/out/net are COMPUTED sums (summarizeCashflow), NOT figures printed
  // in the document — so the label says "computed", not "verbatim from the document" (that wording is
  // accurate only for the invoice echo, whose net/tax/gross ARE printed totals; do NOT churn that one).
  'skills.bankAnalysis.figureEcho': 'Totals computed from the parsed transactions: {figures}.',
  'skills.bankAnalysis.figureEchoIn': 'money in {amount} {currency}',
  'skills.bankAnalysis.figureEchoOut': 'money out {amount} {currency}',
  'skills.bankAnalysis.figureEchoNet': 'net change {amount} {currency}',
  // W4 (audit §3.3): the honest intro for the inline JSON/CSV serialization of the statement. The CSV
  // variant states what CSV omits (summary + balances), the §3.6 honesty precedent.
  'skills.bankAnalysis.formatIntro':
    'Here is the statement as {format}, built only from the figures I read — nothing added up from prose or invented:',
  'skills.bankAnalysis.formatIntroCsv':
    'Here is the statement as CSV — the transaction rows only, built from the figures I read (nothing added ' +
    'up from prose or invented). The cashflow summary and the opening/closing balances aren’t in CSV; ask ' +
    'for it as JSON to get those too.',
  // Result-tables Phase 1.5: a prompt-supplied CUSTOM category set needs the local model (the
  // deterministic rules only know their fixed labels) — refuse honestly instead of silently
  // answering with a different taxonomy than the one asked for. Echoes the parsed set so a
  // mis-understood list is visible immediately.
  'skills.bankAnalysis.customCategoriesNeedModel':
    'To sort the transactions into your own categories ({categories}) I need a local model running — ' +
    'the built-in quick rules only know their fixed set. Start a model, then ask again.',
  // Phase 1.6: a taxonomy CSV referenced by name — honest refusals naming the file, never a silent
  // fixed-taxonomy fallback.
  'skills.bankAnalysis.customTaxonomyNotFound':
    'I couldn’t find “{name}” among your documents. Import the file first (Documents → Import ' +
    'files), then ask again.',
  'skills.bankAnalysis.customTaxonomyUnparseable':
    'I read “{name}” but couldn’t use it as a category list. Expected one category per line — a ' +
    'label, optionally followed by keywords after a semicolon (for example “Kids;School, Daycare, ' +
    'Pocket money”).',
  // Result-tables §5 (Phase 3): the honesty note under an answer whose table carries model-filled
  // DERIVED columns — a derived value is a label, never a parser figure.
  'skills.bankAnalysis.derivedColumnsNote':
    '_The column(s) {columns} were filled in by the local model from each transaction’s description — ' +
    'left blank where it wasn’t sure. All figures come from the deterministic parser and are unchanged._',

  // ---- Invoice analysis answer (full-doc-skills plan §3.1, Phase 4 / D49) ----
  // The deterministic, whole-document answer the invoice analysis handler synthesises from the
  // extracted invoice (0 model calls). Honours SKILL.md: quote the printed figures, surface any
  // failed totals check BEFORE the headline gross, never invent a field the invoice doesn't state.
  // Amounts/dates/currency are CONTENT and pass through verbatim as params.
  'skills.invoiceAnalysis.count': 'I read the whole invoice. Line items: **{count}**.',
  // U1 (audit §2.3): the honesty-gated headline — the extractor scanned every section but could not parse
  // **{dropped}** money-bearing line(s), so it must NOT claim to have read the whole invoice exhaustively.
  'skills.invoiceAnalysis.countPartial':
    'Line items read: **{count}**. Lines with a figure I couldn’t parse into a line item: ' +
    '**{dropped}** — so this may not be every line. Check those lines against the document.',
  // U1 (audit §2.3 / ux-11): the empty read names a next step instead of dead-ending. Blames the reader.
  'skills.invoiceAnalysis.empty':
    'I scanned the whole document but couldn’t parse any line items or totals from it. The figures may be in ' +
    'a scanned image or an unusual layout my reader can’t follow. If this is a scan, run OCR (text ' +
    'recognition) on it first; otherwise the layout may not be machine-readable — open the invoice to read ' +
    'the figures directly.',
  'skills.invoiceAnalysis.couldNotRead': 'I couldn’t read this invoice, so I can’t analyse it.',
  'skills.invoiceAnalysis.unreconciledHeading':
    'Check these totals first — they don’t reconcile:',
  'skills.invoiceAnalysis.checkLineItemsSumToNet': 'the line items don’t add up to the printed net total',
  'skills.invoiceAnalysis.checkNetPlusTaxIsGross': 'net plus tax doesn’t match the printed gross total',
  'skills.invoiceAnalysis.checkTaxMatchesRate': 'the tax amount doesn’t match the stated tax rate',
  'skills.invoiceAnalysis.unreconciledItem': '- {check}',
  'skills.invoiceAnalysis.totalsHeading': 'Totals, exactly as printed:',
  // SKA-21 (W6): {value} is "{amount} {currency}", or just the amount when the currency is unknown/mixed
  // (a mixed-currency invoice with no header currency stamps NO code rather than lineItems[0]'s — and no
  // dangling space). Built by `amountText` in the handler.
  'skills.invoiceAnalysis.net': '- Net: **{value}**',
  'skills.invoiceAnalysis.tax': '- Tax: **{value}**',
  'skills.invoiceAnalysis.taxWithRate': '- Tax ({rate}%): **{value}**',
  'skills.invoiceAnalysis.gross': '- Gross total (amount due): **{value}**',
  'skills.invoiceAnalysis.positionsHeading': 'Line items:',
  'skills.invoiceAnalysis.positionItem': '- {description} · {amount} {currency}',
  'skills.invoiceAnalysis.positionsMore':
    '… and **{count}** more — ask me to export the invoice as CSV to see every line.',
  'skills.invoiceAnalysis.formatIntro':
    'Here is the invoice as {format}, built only from the figures I read — nothing added up from prose or invented:',
  // §3.6-low (W4): CSV carries the line items ONLY — the header + totals are omitted (they ride in JSON/XML).
  // The old single intro claimed "the invoice as CSV" without saying what CSV leaves out; state it honestly.
  'skills.invoiceAnalysis.formatIntroCsv':
    'Here is the invoice as CSV — the line items only, built from the figures I read (nothing added up from ' +
    'prose or invented). The header (vendor, invoice number, dates) and the totals aren’t in CSV; ask for it ' +
    'as JSON or XML to get those too.',
  'skills.invoiceAnalysis.noTotals':
    'The invoice doesn’t print a net, tax, or gross total I could read.',
  'skills.invoiceAnalysis.caveat':
    'These figures are the invoice’s own printed amounts, read across the whole document — ' +
    'nothing here is added up from prose or invented.',
  // R5 (audit §5.7): the one honest date caveat — appended only when the invoice gave no evidence of day-
  // vs month-first ordering and its dates were therefore read day-first (the de-AT default). Content-free.
  'skills.invoiceAnalysis.dateOrderCaveat':
    'A note on the dates: this invoice gives no sign whether they’re day-first or month-first, so I read ' +
    'them day-first (day.month.year) — a date like 03.05. could be 3 May or 5 March. Check any date that ' +
    'matters against the document.',
  // W3 (audit §3.1): the loaded header fields as a small Details block, so the vendor / invoice-number /
  // date questions are answered even on the deterministic template path. Values are the document's own
  // content, quoted verbatim as params.
  'skills.invoiceAnalysis.detailsHeading': 'Details, as printed:',
  'skills.invoiceAnalysis.detailVendor': '- Vendor: {vendor}',
  // P3 (invoice-hardening-2026-07-04): the bill-to party, read from a labeled line only.
  'skills.invoiceAnalysis.detailRecipient': '- Recipient (billed to): {recipient}',
  'skills.invoiceAnalysis.detailInvoiceNumber': '- Invoice number: {number}',
  'skills.invoiceAnalysis.detailInvoiceDate': '- Invoice date: {date}',
  'skills.invoiceAnalysis.detailDueDate': '- Due date: {date}',
  // W3 (audit §8.1): the deterministic figure echo printed UNDER a grounded-data model answer, so any
  // model misquote is immediately contradicted by the parser's own figures. Amounts pass through verbatim.
  'skills.invoiceAnalysis.figureEcho': 'Figures as parsed, verbatim from the document: {figures}.',
  // SKA-21 (W6): {value} is "{amount} {currency}", or the bare amount on a mixed-currency invoice with no
  // header currency (no misleading lineItems[0] code, no dangling space) — built by `amountText`.
  'skills.invoiceAnalysis.figureEchoNet': 'net {value}',
  'skills.invoiceAnalysis.figureEchoTax': 'tax {value}',
  'skills.invoiceAnalysis.figureEchoGross': 'gross {value}',
  // invoice-hardening-2026-07-04 P2: the reconciliation GATE. When any totals check MISMATCHED, the
  // template swaps the confident totals heading for the unverified one and appends the caveat, and the
  // grounded-data figure echo is replaced by the suppressed note — figures the document's own arithmetic
  // contradicts must never be presented as reliable ("verbatim from the document" is technically true
  // but misleading when the document was probably misread).
  'skills.invoiceAnalysis.totalsHeadingUnverified':
    'Figures as printed — **they don’t add up**, so treat them as unverified:',
  'skills.invoiceAnalysis.unreconciledCaveat':
    'These printed figures contradict each other, which usually means the document didn’t extract ' +
    'cleanly (a scan, an image-based PDF, or an unusual layout). Don’t rely on any of these numbers ' +
    'without checking the original document.',
  'skills.invoiceAnalysis.figureEchoSuppressed':
    'I’m not repeating the parsed totals here: they don’t reconcile with each other or with the line ' +
    'items, so quoting them as reliable figures would be misleading. Check the original document.',
  // invoice-hardening-2026-07-04 P3: the glyph-soup outcomes. `unreadableLayout` is the refusal when the
  // text layer is scrambled AND the figures are contradictory/empty (after the geometry retry);
  // `textQualityCaveat` hedges the rare scrambled-but-reconciling read.
  'skills.invoiceAnalysis.unreadableLayout':
    'This document’s text doesn’t extract cleanly — the characters come out scrambled (glyph by glyph), ' +
    'which usually means an image-based or unusually encoded PDF. I couldn’t read reliable line items or ' +
    'totals from it, so I won’t quote figures. If it’s a scan, run OCR (text recognition) on it first; ' +
    'otherwise open the invoice and read the figures directly.',
  'skills.invoiceAnalysis.textQualityCaveat':
    'A caution: parts of this document’s text extracted in a scrambled (glyph-by-glyph) layout. The ' +
    'figures above do reconcile, but check anything important against the original document.',

  // Full-doc-skills Phase 3 (§3.2/D45): the refuse-partial notice. A tool skill can only answer
  // exhaustively over a FULLY-INDEXED document; a legacy/partly-chunked doc is refused (no partial
  // answer, no model call) and the user is pointed at the existing Re-index affordance. Content-free.
  'skills.analysis.refusePartial':
    'I can only answer this accurately from the whole document, and this one isn’t fully indexed ' +
    'yet. Open the Documents screen and choose Re-index, then ask again.',

  // W2 doc-count-fallthrough routing (audit §2.1). A tool/whole-doc skill reads ONE document at a time,
  // so a multi-document scope can’t be analysed exhaustively. Instead of silently degrading to a couple
  // of retrieved passages, the app either narrows to the one document this skill best matches (with the
  // honest `scopeNarrowed` notice) or asks the user to pick. Deterministic, content-free (a title +
  // count, no document text), no model call.
  // Prepended to the answer when the scope was auto-narrowed to a single best-matching document.
  'skills.analysis.scopeNarrowed':
    'I answered from **{title}** only. Other documents in scope that I didn’t read: {count}. To ' +
    'analyse a different one, select just that document (or name its file in your question) and ask ' +
    'again.',
  // No single best match (0 or several candidates): ask the user to pick ONE document to analyse fully.
  'skills.analysis.selectOne':
    'To analyse this fully I need a single document — right now {count} are in scope, so I can only see ' +
    'a few passages across them. Select one document (or name its file in your question) and ask again.',
  // what-changed compare needs EXACTLY two documents; ask the user to select them (audit §3.4).
  'skills.analysis.selectTwo':
    'To compare, select exactly **two** documents (or two versions). In scope right now: {count}. ' +
    'Choose the two you want to compare and ask again.',

  // Redaction-routing answer: an ACTION skill points the user at its own run button instead of
  // producing a top-k Q&A. Deterministic + content-free (no model call, no document read); `{button}`
  // is the SkillRunBar's own label so the wording matches the affordance the user sees.
  'skills.redactionRouting.answer':
    'To redact this document, click the **{button}** button just above the message box, then choose ' +
    'where to save the copy. It runs entirely on this device and masks clearly-formatted personal ' +
    'data — e-mail addresses, phone numbers, IBANs, dates, and links — reading the whole document. ' +
    'It’s a best-effort first pass, not a guarantee: it can’t catch names or unusual formats, so ' +
    'review the saved copy before you share it.',
  // U-1: the same routing answer when MORE THAN ONE document is in scope. The tool redacts one
  // document at a time, so the copy is honest about that and points at the run button's own target
  // chooser — content-free (the count drives the wording; no document title appears here).
  'skills.redactionRouting.answerMulti':
    'To redact a document, click the **{button}** button just above the message box and pick which ' +
    'document to redact, then choose where to save the copy. It works on one document at a time, ' +
    'runs entirely on this device, and masks clearly-formatted personal data — e-mail addresses, ' +
    'phone numbers, IBANs, payment-card numbers, dates, and links — reading the whole document. It’s ' +
    'a best-effort first pass, not a guarantee: it can’t catch names or unusual formats, so review ' +
    'the saved copy before you share it.',
  // Edit-routing answer (Phase 8, #23): an ACTION skill points the user at its own run button instead of
  // regenerating the prose (which hallucinates). Deterministic + content-free (no model call, no read);
  // `{button}` is the SkillRunBar's own label so the wording matches the affordance the user sees.
  'skills.editRouting.answer':
    'To make these edits, click the **{button}** button just above the message box, then choose ' +
    'where to save the edited copy. It runs entirely on this device and applies only the exact ' +
    'find-and-replace changes you asked for — everywhere the text is found verbatim, leaving ' +
    'everything else unchanged. It never rewrites the document, so it can’t invent or reword ' +
    'anything. A Word document keeps its .docx format; other formats are saved as plain text (.txt). ' +
    'Review the copy before you share it.',
  // U-1: the same routing answer when MORE THAN ONE document is in scope. The tool edits one document at a
  // time, so the copy is honest about that and points at the run button's own target chooser.
  'skills.editRouting.answerMulti':
    'To make these edits, click the **{button}** button just above the message box and pick which ' +
    'document to edit, then choose where to save the edited copy. It works on one document at a ' +
    'time, runs entirely on this device, and applies only the exact find-and-replace changes you ' +
    'asked for — everywhere the text is found verbatim, leaving everything else unchanged. It never ' +
    'rewrites the document. A Word document keeps its .docx format; other formats are saved as plain ' +
    'text (.txt). Review the copy before you share it.',
  // U2 dry-run (audit §3.4): an INFORMATIONAL "what personal data is in here?" ask over a single document
  // gets the deterministic per-category counts (COUNTS only — never a detected value) instead of the button
  // deflection. Runs the same offline detectors the tool would; still no file write.
  'skills.redactionRouting.scan':
    'I scanned the whole document for clearly-formatted personal data. Detected — e-mail addresses: ' +
    '{email}, phone numbers: {phone}, IBANs: {iban}, payment-card numbers: {card}, dates: {date}, ' +
    'links: {url}. This is a best-effort pattern scan: it can’t catch names, postal addresses, or ' +
    'unusual formats, so treat these as a floor, not a full inventory. To create a masked copy, click ' +
    'the **{button}** button just above the message box and choose where to save it.',

  // ---- Models (ModelsScreen.tsx) ----
  'models.title': 'AI Model',
  'models.library.title': 'Model library',
  'models.library.view': 'Model library view',
  'models.library.onDrive': 'Installed',
  'models.library.browse': 'Browse models',
  'models.library.search': 'Search models',
  'models.library.searchPlaceholder': 'Name, family, or variant…',
  'models.library.task': 'Task',
  'models.library.allTasks': 'All tasks',
  'models.library.family': 'Family',
  'models.library.allFamilies': 'All families',
  // #313 — a family selected before the view/task change no longer applies stays the rendered
  // value, marked instead of silently dropped or swapped.
  'models.library.familyNotInView': '{name} (none in this view)',
  'models.library.resetFamily': 'All families',
  'models.library.noFamilyForTask': 'No {family} models match this task.',
  'models.library.noFamilyOnDrive.one':
    'No {family} models are installed. Browse models shows {count} model.',
  'models.library.noFamilyOnDrive.other':
    'No {family} models are installed. Browse models shows {count} models.',
  'models.library.chat': 'Chat',
  'models.library.translation': 'Translation',
  'models.library.images': 'Images',
  'models.library.voice': 'Voice',
  'models.newerApp.heading': 'Needs a newer HilbertRaum',
  'models.newerApp.badge': 'Needs newer app',
  'models.newerApp.hint':
    'This model needs a newer version of HilbertRaum. To use it, install the update in Settings → ' +
    'Updates.',
  'models.library.memory': 'Minimum memory: {size}',
  'models.library.clear': 'Clear filters',
  'models.library.showVariants': 'Show all variants ({count})',
  'models.library.hideVariants': 'Show fewer variants ({count})',
  'models.library.results.one': '{count} matching variant',
  'models.library.results.other': '{count} matching variants',
  'models.library.noMatches': 'No models match these filters. Try another search or clear the filters.',
  'models.library.noneInstalled': 'No models are ready to use yet.',
  'models.library.onlyActive': 'Your installed model is shown above. Browse the catalog to find alternatives.',
  'models.library.noAlternatives': 'There are no other models in this catalog.',
  'models.library.download': 'Current model download',
  'models.lead':
    'The AI model answers your questions, entirely on this device. Everything is verified ' +
    'before use, and nothing is downloaded without your explicit confirmation.',
  'models.loadError': 'Could not load models: {error}',
  'models.checking':
    'Checking model files… The first check after adding or updating a model can take a few ' +
    'minutes for large files; after that the result is remembered and this is instant.',
  // Determinate variant shown once first-run hashing actually starts (the % is the bar).
  'models.checkingProgress': 'Checking model {n} of {m}: {name} — {pct}%',
  'models.state.installed': 'Installed',
  'models.state.missing': 'Not downloaded',
  'models.state.checksumFailed': 'Can’t verify',
  'models.state.noChecksum': 'No checksum',
  'models.state.unsupported': 'Unsupported',
  'models.state.notRecommended': 'Not recommended',
  'models.state.ready': 'Ready',
  'models.state.running': 'Running',
  'models.noChecksum.hint':
    'This model has no checksum on record, so it runs only in developer mode on a drive whose policy ' +
    'allows unverified models.',
  // #599: the running model failed a health re-check, or an answer on it timed out.
  'models.badge.notResponding': 'Not responding',
  'models.notRespondingHint': 'The AI model has stopped answering. Restarting it usually fixes this.',
  'models.restart': 'Restart',
  'models.hint.embeddings': 'Prepares your documents so you can ask about them.',
  'models.hint.reranker': 'Improves which document passages are used for answers.',
  'models.hint.transcriber':
    'Turns audio recordings into searchable text — and unlocks the 🎤 voice-dictation button in chat.',
  'models.hint.translation': 'Translates your documents and text between languages, entirely offline.',
  'models.hint.vision': "Answers your questions about one picture at a time. It doesn't read PDFs or make scans searchable.",
  'models.hint.small': 'Small and quick — fast answers on nearly any machine.',
  'models.hint.balanced': 'Balanced — works well on most laptops.',
  'models.hint.large': 'Large — strongest answers; needs a powerful machine.',
  'models.usesSpace': 'Uses {size} of drive space',
  'models.downloads.blockedByPolicy': 'Downloads are disabled by this drive’s policy.',
  'models.downloads.policyUnread':
    'HilbertRaum couldn’t check whether downloads are allowed, so they are disabled for now. Try ' +
    'opening this screen again.',
  'models.downloads.enableInSettings':
    'To download, turn on “Allow internet access for downloads and updates” in Settings.',
  'models.download.verifying': 'Verifying the downloaded file…',
  'models.download.progress': 'Downloading… {pct}% ({received} of {total})',
  'models.download.progressNoTotal': 'Downloading… {received} so far',
  'models.download.cancel': 'Cancel download',
  'models.download.cancelled': 'Download cancelled — starting it again resumes where it stopped.',
  'models.download.stoppedNetworkOff':
    'Stopped because internet access was switched off — once it is back on, starting the download again resumes where it stopped.',
  // Split around the inline <code>verify-models --generate</code>.
  'models.download.unverifiedBefore':
    'Downloaded, but this model’s manifest has no real checksum yet so the file stays ' +
    'unverified. Capture one with ',
  'models.download.unverifiedAfter': '.',
  'models.download.otherRunning': 'Another download is running — one model downloads at a time',
  'models.download.titled': 'Download {name} ({size})',
  'models.download.resume': 'Resume download',
  'models.download.start': 'Download',
  // F2: a failed or unverified download keeps a NAMED result above the results list, with its
  // own recovery actions, until the user acts on it — filters and collapsed groups can no
  // longer swallow the outcome (design-guidelines §15 "Terminal download results").
  'models.download.failed': 'Downloading {name} failed.',
  'models.download.retry': 'Retry download',
  'models.download.dismiss': 'Dismiss',
  'models.download.retryUnavailable':
    'This model is no longer offered for download here, so it cannot be retried from this ' +
    'result. Dismiss it, or look for the model in the library.',
  // #314: the refresh found the weight in place — retrying would re-download what is already here.
  'models.download.retryInstalled': 'Already installed.',
  // #196: the publisher removed the exact file this manifest pins. Sentence case, no blame,
  // and it says what still works — this card is read by someone deciding what to install.
  'models.download.withdrawn':
    'No longer available for download: the publisher removed this exact file ({reason}). ' +
    'Copies already on a drive keep working and stay verifiable.',
  // In-app engine (llama.cpp + whisper.cpp) installer banner — shown when an engine is missing.
  'models.engine.title': 'Install the AI engine',
  'models.engine.explain':
    'Models run in a built-in demo mode (visibly simulated answers) until the AI engine ' +
    'is installed; voice dictation needs the voice engine. Install the engines once — then ' +
    'start a model for real answers.',
  'models.engine.install': 'Install AI engine',
  'models.engine.retry': 'Try again',
  // #530: an engine that IS on the drive but cannot run here (the OS refused it). "it" is the engine
  // named in the title (German: „sie“ — die Engine). Commands live in the docs, never here.
  'models.engineProblem.title': "The AI engine can't run on this computer",
  'models.engineProblem.voiceTitle': "The voice engine can't run on this computer.",
  'models.engineProblem.libraryMissingPackage': 'A system library it needs is missing: {library}. Install the package {debPackage} (Ubuntu, Debian, Linux Mint) or {rpmPackage} (Fedora) with your software manager or a terminal, then choose Check again.',
  'models.engineProblem.libraryMissing': 'A system library it needs is missing: {library}. Install it with your software manager or a terminal, then choose Check again.',
  'models.engineProblem.systemTooOldLinux': 'It needs a newer Linux: Ubuntu 22.04, Debian 12, Fedora 36 or newer.',
  'models.engineProblem.systemTooOldMac': 'It needs a newer version of macOS. Update macOS, then choose Check again.',
  'models.engineProblem.systemTooOld': 'It needs a newer version of the operating system.',
  'models.engineProblem.vcRuntimeMissing': 'Windows is missing the Microsoft Visual C++ Redistributable (x64) it needs. Install it, then choose Check again.',
  'models.engineProblem.filesDamaged':
    'Some of its files are missing or damaged. The troubleshooting guide explains how to set it ' +
    'up again.',
  // #532: the same case where this screen can install the engine again (the drive allows the download).
  'models.engineProblem.filesDamagedReinstall':
    'Some of its files are missing or damaged. Install it again to replace them.',
  'models.engineProblem.pinTitle': 'The new AI engine\'s files are damaged',
  'models.engineProblem.pinVoiceTitle': 'The new voice engine\'s files are damaged.',
  'models.engineProblem.pinKeepsWorking':
    'Until then, HilbertRaum keeps working with the current engine.',
  // #532: a fresh, SHA-256-checked copy still does not load — so no second reinstall is suggested.
  'models.engineProblem.filesDamagedAfterInstall': "It was just installed and still can't start, so its files are probably not the cause. The troubleshooting guide explains what else to check.",
  'models.engineProblem.filesDamagedAfterInstallWin': "It was just installed and still can't start, so its files are probably not the cause. An outdated Microsoft Visual C++ Redistributable (x64) can cause this too: install the current one, then choose Check again.",
  // #1026: a fresh copy that lost a file since; the reinstall is offered again.
  'models.engineProblem.filesMissingAfterInstall': "It was just installed, and one of its files is already missing or damaged. A security program on this computer (an antivirus program, for example) may have removed or changed it. If so, first allow the engine's files in that program. Then install the engine again.",
  'models.engineProblem.reinstall': 'Install the AI engine again',
  'models.engineProblem.voiceReinstall': 'Install the voice engine again',
  'models.engineProblem.reinstalled': 'The AI engine was installed again.',
  'models.engineProblem.voiceReinstalled': 'The voice engine was installed again.',
  // #516: a quiet notice for an engine on the drive that is older than this app's pin.
  'models.engineUpdate.title': 'An update for the AI engine is available',
  'models.engineUpdate.voiceTitle': 'An update for the voice engine is available',
  'models.engineUpdate.bothTitle': 'Updates for the AI engine and the voice engine are available',
  'models.engineUpdate.explain':
    'The installed version is older than the one this app is built for. The update downloads ' +
    'the new version first; then the models pause for a few seconds while the files are ' +
    'replaced, and the selected model starts again.',
  'models.engineUpdate.update': 'Update',
  'models.engineUpdate.done': 'The AI engine was updated.',
  'models.engineUpdate.voiceDone': 'The voice engine was updated.',
  'models.engineUpdate.bothDone': 'The AI engine and the voice engine were updated.',
  'models.engineProblem.blocked': 'Windows security blocked it (Smart App Control or your antivirus program). The troubleshooting guide explains what you can do.',
  // #1079: no action goes with it: nothing the user can install changes the processor.
  'models.engineProblem.processorUnsupported': "It needs a processor with AVX2. This computer's processor doesn't support it.",
  'models.engineProblem.demoNote': 'Until then, models answer in demo mode — the replies are simulated.',
  'models.engineProblem.check': 'Check again',
  'models.engineProblem.checking': 'Checking…',
  'models.engineProblem.stillFailing': "It still can't start. Check that the installation finished, then try again.",
  'models.engineProblem.fixed': 'The AI engine runs again.',
  'models.engineProblem.voiceFixed': 'The voice engine runs again.',
  'models.engine.progress': 'Downloading the AI engine… {pct}%',
  'models.engine.downloadingNoTotal': 'Downloading the AI engine…',
  'models.engine.verifying': 'Verifying the AI engine…',
  'models.engine.extracting': 'Unpacking the AI engine…',
  'models.engineConfirm.chatEngine': 'AI engine (llama.cpp)',
  'models.engineConfirm.voiceEngine': 'Voice engine (whisper.cpp)',
  'models.engineConfirm.safetyNet': 'processor-only fallback',
  'models.engineConfirm.version': 'Version',
  'models.engineConfirm.total': 'Total size',
  'models.engineConfirm.licenseIncludes': '{license}, includes {bundled}',
  'models.engineConfirm.hint':
    'Each file is downloaded from the address shown and checked against its expected checksum before ' +
    'it is used. Nothing about you or your documents is sent.',
  'models.engineConfirm.updateNote':
    'Your model keeps answering while the download runs. It pauses for a few seconds only while the ' +
    'files are replaced.',
  // Voice-engine-only note: the chat engine is installed (chat works for real); only the
  // optional voice engine (whisper.cpp) is missing, so this is a quiet info note — never the
  // "demo mode" alarm. Reuses the engine download job (progress/retry/policy) keys above.
  'models.voiceEngine.title': 'Add voice dictation (optional)',
  'models.voiceEngine.explain':
    'Chat and document answers already work. The voice engine is optional — install it only if ' +
    'you want to dictate messages with your microphone.',
  'models.voiceEngine.install': 'Install voice engine',
  // #339 P8-2: a quiet row (lighter than the two engine banners above) for the OPTIONAL
  // knowledge-pack tools (kiwix_tools) — shown only while `missingOptionalFamilies` names it.
  // "Install…" opens the SAME consent dialog the Knowledge-packs panel's own notice opens
  // (`KnowledgePackToolsDialog.tsx`).
  'models.packTools.row': 'Knowledge-pack tools: not installed',
  'models.packTools.install': 'Install…',
  // #410: the quiet OCR row — shown while the OCR files are missing (or incomplete) and this
  // drive has a usable download list; hidden once installed. Opens the OCR install dialog.
  'models.ocr.row': 'Text recognition for scans and photos (optional)',
  // #538: only the orientation file is missing — text recognition already works without it.
  'models.ocr.rowOrientation': 'Turning sideways scans upright needs one more OCR file (optional)',
  // #410: the in-app OCR files install — the facts-only confirmation (the licence is approved,
  // so no acknowledgement) and the inline control. Sizes, languages and the source host come
  // from main (code-side pins; the host from the drive's download list).
  'ocr.install.action': 'Download OCR files',
  'ocr.install.actionTitle': 'Download the text-recognition (OCR) language files for scans and photos',
  'ocr.install.confirm.title': 'Download the OCR files?',
  'ocr.install.confirm.explain':
    'Text recognition (OCR) reads scanned PDFs and photographed pages on this computer. It ' +
    'needs the files below — nothing else is downloaded, and your documents never leave this ' +
    'computer.',
  'ocr.install.confirm.languages': 'Files',
  'ocr.install.confirm.hint': 'Each file is checked against its expected checksum before it is used.',
  'ocr.install.confirm.start': 'Download',
  'ocr.install.lang.deu': 'German',
  'ocr.install.lang.eng': 'English',
  'ocr.install.lang.osd': 'Page orientation (turns sideways pages upright)',
  'ocr.install.starting': 'Starting the download…',
  'ocr.install.progress': 'Downloading the OCR files… {pct}%',
  'ocr.install.verifying': 'Checking the OCR files…',
  'ocr.install.activating': 'Starting text recognition…',
  'ocr.install.failed': 'The OCR files could not be installed.',
  // OCR-specific labels: the AI Model screen can show a model download's "Cancel download" /
  // "Retry download" at the same time, and the accessible names must tell them apart.
  'ocr.install.retry': 'Retry the OCR download',
  'ocr.install.cancel': 'Cancel the OCR download',
  // Every file is on the drive but the recognizer was not started with them (copied by hand
  // while the app ran): nothing to download, a restart picks them up.
  'ocr.install.alreadyPresent':
    'The OCR files are already installed. Restart HilbertRaum to use them.',
  'ocr.install.outcome.activated': 'Text recognition is ready — no restart needed.',
  'ocr.install.outcome.restartRequired':
    'The OCR files are in place. Restart HilbertRaum to use the new language files.',
  'ocr.install.outcome.unchanged':
    'The OCR files are in place. If text recognition is still not offered, restart HilbertRaum.',
  // RAM-gate copy, composed of full clauses (spec §11.4 — never "your hardware is bad").
  'models.ram.needs': 'Needs at least {min} GB RAM',
  'models.ram.machine': ' — this computer has about {ram} GB',
  'models.ram.advice': '. Pick a smaller model — quality stays great.',
  'models.badge.active': 'Active',
  'models.badge.recommended': 'Recommended for this computer',
  'models.badge.ramNeeded': 'Needs ≥{min} GB RAM',
  'models.automatic.installed': 'Installed — used automatically. There is nothing to start.',
  'models.automatic.notInstalled': 'Used automatically once installed — no setup needed.',
  // #527: on the speech-model card when the voice engine has no build for this computer — the
  // download stays offered (a DIY user can still place a copy of the engine by hand), but it is no
  // longer presented as if it enabled dictation on its own.
  'models.transcriber.engineUnsupported':
    'On this computer the app cannot install the voice engine yet, so this model does not enable voice dictation or audio import here.',
  // #539: these "where it is used" lines show on the card itself, not in Technical details.
  'models.vision.installed':
    'Installed — the Images screen picks its vision model automatically. Nothing to start here.',
  'models.vision.notInstalled': 'Used automatically on the Images screen once installed — no setup needed.',
  'models.vision.goToImages': 'Go to Images',
  'models.translation.installed': 'Installed — used automatically for translation. Nothing to start here.',
  'models.translation.notInstalled': 'Used automatically for translation once installed — no setup needed.',
  // Beta #27 (D70): the Select + Start pair collapsed into ONE primary action per installed chat
  // card — it makes this the active model AND starts its runtime, so a first-time user has a single
  // obvious way to get to chatting (selected models still auto-start at launch; only mid-session did
  // Select≠Start bite). The old models.select / models.startRuntime / models.startTitle labels retired.
  'models.use': 'Use this model',
  'models.useTitle': 'Make this your model and start it so you can chat',
  'models.stopRuntime': 'Stop runtime',
  // #600: a calm note on the running model's card while an answer is being written — no dialog.
  'models.answeringNote':
    'An answer is being written. Stopping or switching the model ends it — the text so far is kept.',
  'models.startMock': 'Try in demo mode',
  'models.starting': 'Starting…',
  'models.startingTitle': 'This model is loading — it can take a little while for large models',
  'models.startMockTitle':
    'No model file yet — try the app in demo mode, with visibly simulated answers',
  'models.tech.summary': 'Technical details',
  'models.tech.id': 'Model id',
  'models.tech.family': 'Family',
  'models.tech.format': 'Format',
  'models.tech.runtime': 'Runtime',
  'models.tech.license': 'License',
  'models.tech.sizeOnDisk': 'Size on disk',
  'models.tech.minRam': 'Minimum RAM',
  'models.tech.recRam': 'Recommended RAM',
  'models.tech.context': 'Context window',
  // Context-size figures are plural pairs (UI languages wave): the raw token count picks the
  // form and the locale-grouped figure is passed as `{count}`. English and German use one text
  // for both; Russian inflects the noun ("8 192 токена", "4 096 токенов").
  'models.tech.contextValue.one': '{count} tokens',
  'models.tech.contextValue.other': '{count} tokens',
  'models.tech.file': 'File',
  // ---- Context-size picker (2026-07-04 user report — the truncation hint points here) ----
  'models.context.title': 'Context size',
  'models.context.label': 'Context window for answers:',
  'models.context.auto': 'Automatic — the model’s recommended size',
  // Issue #43: "Auto" names its resolved number for the active model — it is often the
  // largest choice in the list, and an unlabeled "Auto" read as a small default.
  'models.context.autoResolved.one': 'Automatic — the model’s recommended size ({count} tokens)',
  'models.context.autoResolved.other': 'Automatic — the model’s recommended size ({count} tokens)',
  'models.context.bigWarning':
    'Very large windows need a lot of extra memory while the model runs. On smaller ' +
    'machines the model may fail to start or answer much slower — if that happens, pick ' +
    'a smaller size or Automatic.',
  'models.context.hint':
    'A larger context lets a conversation or a document answer carry more text at once, but it ' +
    'needs more memory and can slow answers down. Takes effect the next time a model starts.',
  'models.context.restartHint':
    'A model is running right now — stop and start it to apply the new size.',
  'models.verifyTitle':
    'Re-hash the file on disk and check it against its SHA-256 (bypasses the cache)',
  'models.verifying': 'Verifying…',
  'models.verify': 'Verify checksum',
  // #382: the screen-level opt-in full check. Ordinary visits verify only the model in use,
  // so this is the one action that walks every present weight — the copy names the cost
  // because the pass cannot be stopped once it starts.
  'models.verifyAll': 'Check all model files',
  'models.verifyingAll': 'Checking all model files…',
  'models.verifyAllTitle': 'Re-check every model file against its SHA-256',
  'models.verifyAllHint':
    'Each model is checked when you start it. This checks every model file instead — on a slow ' +
    'drive that can take several minutes. You can stop it at any time; the files already ' +
    'checked stay checked.',
  // #420 — the Cancel beside the progress bar. "Stop checking" rather than a bare "Cancel":
  // it stops a check, it does not undo one.
  'models.verifyAllStop': 'Stop checking',
  'models.verifyAllStopping': 'Stopping…',
  'models.confirm.title': 'Download {name}?',
  'models.confirm.start': 'Start download',
  'models.confirm.size': 'Size',
  'models.confirm.license': 'License',
  'models.confirm.from': 'From',
  'models.confirm.readLicense': 'Read the license',
  'models.confirm.hint':
    'The downloaded file is verified before it is used. This is the only network request ' +
    'the app makes — nothing about you or your documents is sent.',
  'models.confirm.licenseAck': 'I have read and accept this model’s license terms',
  'models.empty.title': 'No model manifests found',
  // Split around the inline <code>model-manifests/</code>.
  'models.empty.lineBefore': 'Add YAML manifests under ',
  'models.empty.lineAfter': '.',
  'models.section.yourModel': 'Your AI model',
  'models.section.docSearch': 'Document search',

  // ---- Settings (SettingsScreen.tsx — chrome + the General tab) ----
  'settings.title': 'Settings',
  'settings.tabsAria': 'Settings sections',
  'settings.tab.general': 'General',
  'settings.tab.privacy': 'Privacy & data',
  'settings.tab.skills': 'Skills',
  'settings.tab.diagnostics': 'Diagnostics (advanced)',
  'settings.tab.updates': 'Updates',
  'settings.loading': 'Loading settings…',
  'settings.saved': 'Saved',
  // CODE-7 (full-audit 2026-07-11): a refused save must never be silent — the toast pairs
  // with the control keeping its last-confirmed (server) state.
  'settings.saveFailed': 'This setting couldn’t be saved. Please try again.',
  'settings.network.title': 'Privacy & Offline Mode',
  'settings.network.allow': 'Allow internet access for downloads and updates',
  'settings.network.hint':
    'On by default, so a fresh install can fetch a model out of the box. When off, the app ' +
    'makes no internet calls. Turning it on enables downloads for models, the AI engine, the ' +
    'optional knowledge-pack tools and the optional text-recognition (OCR) files — each one asks ' +
    'for confirmation first, and a drive ' +
    'policy can keep downloads disabled entirely. Your prompts and documents never leave this ' +
    'device regardless of this setting.',
  'settings.appearance.title': 'Appearance',
  'settings.appearance.aria': 'Theme',
  'settings.appearance.system': 'System',
  'settings.appearance.light': 'Light',
  'settings.appearance.dark': 'Dark',
  'settings.appearance.hint':
    '“System” follows your operating system’s light/dark preference. The lock screen ' +
    'always follows the system theme.',
  'settings.language.title': 'Language',
  'settings.language.aria': 'Language',
  'settings.language.system': 'System',
  'settings.language.hint':
    '“System” follows your operating system’s language when HilbertRaum offers it, and ' +
    'English otherwise. Changes apply right away.',
  'settings.performance.title': 'Performance',
  'settings.performance.gpu': 'Use GPU acceleration',
  'settings.performance.gpuHint':
    'Uses your graphics card to speed up responses when available. Turn off only if you ' +
    'notice stability problems — everything keeps working either way.',
  // Step 4-4 (Wave 4 ruling (a)): the cpu-hi rerank profile's opt-in. No number in the copy —
  // the exact thread threshold is an internal tuning constant, not a user-facing figure.
  'settings.performance.rerankWideScope': 'Rerank more knowledge-pack passages',
  'settings.performance.rerankWideScopeHint':
    'Slower per question. Used only on a computer with enough processor threads and the ' +
    'reranker installed; a computer with a usable graphics card reranks every passage already.',
  'settings.performance.autoStart': 'Load the selected model automatically when the app starts',
  'settings.performance.autoStartHint':
    'On by default. The model selected on the AI Model screen is loaded in the background at ' +
    'launch (after unlock on encrypted workspaces) so Chat is ready without extra clicks.',
  // ---- Settings: Chat / conversation compaction (context-compaction plan §5.4) ----
  'settings.chat.title': 'Chat',
  'settings.chatCompaction.label': 'Summarize older messages to free up context',
  'settings.chatCompaction.help':
    'On by default. When a long conversation approaches the model’s context limit, the older ' +
    'messages are summarized once into a compact note — kept on this drive — instead of being ' +
    'silently dropped. Turn off to keep only the most recent messages that fit.',
  'settings.chatCompaction.help@computer':
    'On by default. When a long conversation approaches the model’s context limit, the older ' +
    'messages are summarized once into a compact note — kept on this computer — instead of being ' +
    'silently dropped. Turn off to keep only the most recent messages that fit.',
  'settings.developer.title': 'Developer',
  'settings.developer.toggle': 'Developer mode (allows plaintext workspace, unverified models)',
  'settings.developer.hint':
    'Off by default. Dev builds always count as developer. The drive policy is ' +
    'authoritative: on a commercial drive, unverified models stay rejected regardless of ' +
    'this setting.',
  'settings.workspace.title': 'Workspace',
  'settings.workspace.mode': 'Mode',
  'settings.workspace.modeEncrypted': 'Encrypted',
  'settings.workspace.modePlaintext': 'Plaintext (developer)',
  'settings.workspace.contextTokens': 'Context tokens',
  // Shown when no override is set: the launched window follows the model's recommendation.
  'settings.workspace.contextAuto': 'Automatic (model default) — change it on the AI Model screen',
  'settings.workspace.encryptedHint':
    'This workspace is encrypted at rest. Use “Lock now” in the sidebar to re-encrypt and ' +
    'lock it; it also locks automatically on quit.',
  'settings.workspace.plaintextHint':
    'Plaintext developer workspace — data is stored unencrypted. The encrypted mode is the ' +
    'commercial default.',
  'settings.changePassword.title': 'Change password',
  'settings.changePassword.hint':
    "Pick a new password for this workspace. You'll use it from the next unlock on. " +
    "It can't be recovered or reset, so choose something you'll remember.",
  'settings.changePassword.current': 'Current password',
  'settings.changePassword.new': 'New password',
  'settings.changePassword.confirm': 'Confirm new password',
  'settings.changePassword.busy':
    'Securing your documents with the new password… On a large library this can take a few ' +
    'minutes.',
  'settings.changePassword.failed': 'Something went wrong. Your current password still works.',
  'settings.changePassword.submit': 'Change password',
  'settings.changePassword.submitBusy': 'Changing…',
  'settings.changePassword.toast': 'Password changed',

  // ---- Skills (settings/SkillsTab.tsx, skills plan §15) ----
  'skills.intro': 'Skills teach the assistant how to do a specific task. They add guidance to its answers — they never reach the internet or other folders on your computer.',
  // #46 — the per-skill what/needs/limits lines behind the composer's first-selection info card
  // (`shared/skill-info.ts`). Each is ONE calm sentence, distilled from user-guide §9 and
  // known-limitations.md: what picking the skill changes, what it needs to apply (when it's missing
  // the skill silently routes to a plain answer), and the key honesty limitation.
  'skills.info.meeting-protocol.what':
    'Shapes the next answer into clean meeting minutes — decisions, action items, and open questions.',
  'skills.info.meeting-protocol.needs': 'The transcript or notes in this chat’s scope (attach the file or paste the text).',
  'skills.info.meeting-protocol.limits': 'Works on one document at a time and records only what the notes actually say.',
  'skills.info.contract-brief.what':
    'Summarizes a contract in plain language — parties, dates, obligations, key terms, and questions to ask.',
  'skills.info.contract-brief.needs': 'The contract in this chat’s scope.',
  'skills.info.contract-brief.limits': 'A reading aid for one document at a time — not legal advice.',
  'skills.info.deadline-obligation-finder.what':
    'Finds deadlines, notice periods, renewal and payment dates, and the obligations behind them.',
  'skills.info.deadline-obligation-finder.needs': 'The document in this chat’s scope.',
  'skills.info.deadline-obligation-finder.limits':
    'Reads one document at a time; verify critical dates against the original before acting on them.',
  'skills.info.what-changed.what': 'Compares two versions of a document and reports the changes that matter, not a raw diff.',
  'skills.info.what-changed.needs': 'Exactly two documents (or versions) in this chat’s scope.',
  'skills.info.what-changed.limits': 'With more or fewer than two documents in scope it can’t compare and answers normally.',
  'skills.info.share-safe-review.what':
    'Reviews a document before you share it — visible sensitive information and practical sharing risks.',
  'skills.info.share-safe-review.needs': 'The document in this chat’s scope.',
  'skills.info.share-safe-review.limits': 'Advisory only — it never claims a document is anonymized or safe to publish.',
  'skills.info.invoice.what':
    'Reads an invoice with exact, checkable extraction — line items and totals, a totals check, CSV/JSON/XML export.',
  'skills.info.invoice.needs': 'An invoice-like document in scope; its actions appear as buttons just above the message box.',
  'skills.info.invoice.limits': 'One invoice at a time; a total it can’t verify is reported as unverified, never glossed over.',
  'skills.info.bank-statement.what':
    'Reads a bank statement with exact, checkable extraction — transactions, categories, balance checks, CSV export.',
  'skills.info.bank-statement.needs':
    'A statement-like document in scope; its actions appear as buttons just above the message box.',
  'skills.info.bank-statement.limits': 'One statement at a time; categorizing transactions needs a running model.',
  'skills.info.document-redaction.what':
    'Saves a redacted copy of a document — rule-based detection of emails, numbers and dates, plus model-located names and addresses.',
  'skills.info.document-redaction.needs':
    'The document in scope; the “Redact personal data” button appears just above the message box.',
  'skills.info.document-redaction.limits':
    'Best-effort, never a guarantee — without a running model only rule-based detection runs; Word keeps .docx, other formats save as .txt.',
  'skills.info.document-edit.what':
    'Applies exact find-and-replace edits and saves an edited copy — it never rewrites your document.',
  'skills.info.document-edit.needs':
    'A running model, the document in scope, and your instruction (for example, “replace X with Y”); the “Apply text edits” button appears just above the message box.',
  'skills.info.document-edit.limits':
    'Text not found verbatim is skipped and reported; Word keeps .docx, other formats save as .txt.',
  // S13c (D4) — the global auto-fire opt-in, off by default. The hint explains plainly what turning
  // it on does and that every auto-applied skill stays visible + reversible.
  'skills.autoFire.title': 'Apply a matching skill automatically',
  'skills.autoFire.toggle': 'Apply a matching skill automatically',
  'skills.autoFire.hint':
    'When on, the app may apply a clearly matching app skill to an answer on its own, so you don’t ' +
    'have to pick it. Only app skills, never ones you made or imported. You’ll always see which ' +
    'skill was used, and you can get an answer without it for that turn. Off by default.',
  'skills.autoFire.on': 'Automatic skills on',
  'skills.autoFire.off': 'Automatic skills off',
  // SH-8 (#149): a failed auto-fire SETTINGS save — distinct from the list-load failure copy.
  'skills.autoFire.saveFailed': "Couldn't save the automatic-skills setting.",
  'skills.import': 'Import skill…',
  'skills.import.menuAria': 'Import a skill',
  'skills.import.fromFile': 'From a file (.skill.zip)…',
  'skills.import.fromFolder': 'From a folder…',
  'skills.loading': 'Loading skills…',
  'skills.loadFailed': 'Skills couldn’t be loaded.',
  // SKA-32: the reconcile-error notice (count only — never a folder name; §22-M1).
  'skills.reconcile.folderErrors.one':
    '{count} skill folder could not be read and is skipped. Its SKILL.md is missing, invalid, or unreadable.',
  'skills.reconcile.folderErrors.other':
    '{count} skill folders could not be read and are skipped. Each folder needs a valid SKILL.md.',
  'skills.reconcile.needsNewerApp.one':
    '{count} skill was made for a newer version of HilbertRaum and is skipped. To use it, ' +
    'update HilbertRaum first (Settings → Updates).',
  'skills.reconcile.needsNewerApp.other':
    '{count} skills were made for a newer version of HilbertRaum and are skipped. To use them, ' +
    'update HilbertRaum first (Settings → Updates).',
  'skills.empty.title': 'No skills yet',
  'skills.empty.line': 'Skills teach the assistant how to do a specific task. Add one to get started.',
  // Trust chip (icon + word, never colour-only — guidelines §9).
  'skills.trusted.app': 'App',
  'skills.trusted.user': 'Made by you',
  // Per-row enable switch. The label states what the switch controls; the checked
  // state carries on/off. Each row's title gives the context.
  'skills.row.enableLabel': 'Enabled',
  'skills.row.on': 'Skill on',
  'skills.row.off': 'Skill off',
  // full-audit 2026-07-11 CODE-37: per-action failure copy — a failed toggle/delete/export used to
  // toast the unrelated "Skills couldn’t be loaded."
  'skills.row.onFailed': 'This skill couldn’t be turned on.',
  'skills.row.offFailed': 'This skill couldn’t be turned off.',
  // DS12 — two installed skills declare the same id; only one can be active.
  'skills.dup.chip': 'Duplicate name',
  'skills.dup.title': 'Another installed skill uses this name. Only one can be active at a time.',
  // DS1/§7.4 — the on-disk folder vanished; the row is kept but can’t be used.
  'skills.unavailable.chip': 'Files missing',
  'skills.unavailable.title': 'This skill’s files are missing.',
  'skills.incompatible.chip': 'Needs newer app',
  'skills.incompatible.title':
    'This skill needs a newer version of HilbertRaum. To use it, install the update in Settings → ' +
    'Updates.',
  // DS7 — review chip + the calm acknowledge banner in the detail view.
  'skills.review.chip': 'Review',
  'skills.warn.title': 'Review what this skill can do',
  'skills.warn.body': 'Made by you or imported. Check what it can do before you rely on it.',
  'skills.warn.ack': 'Got it',
  // Row overflow menu ("⋯").
  'skills.menu.aria': 'Skill actions',
  'skills.menu.export': 'Export…',
  'skills.menu.delete': 'Delete',
  'skills.export.done': 'Skill exported',
  'skills.export.failed': 'This skill couldn’t be exported.', // CODE-37
  // Delete confirmation (DS-/§9.4 — chats that used it keep working; no FK).
  'skills.delete.title': 'Delete this skill?',
  'skills.delete.body':
    'This removes the skill from HilbertRaum. Chats that already used it keep working.',
  'skills.delete.confirm': 'Delete',
  'skills.delete.done': 'Skill deleted',
  'skills.delete.failed': 'This skill couldn’t be deleted.', // CODE-37
  // Detail drawer.
  'skills.detail.aria': 'Skill details',
  'skills.detail.version': 'Version',
  'skills.detail.author': 'Author',
  'skills.detail.language': 'Language',
  'skills.detail.kind': 'Type',
  'skills.kind.instruction': 'Guidance',
  'skills.kind.tool': 'Uses tools',
  // §13/§22-D1 — a tool-reserved skill adds guidance only in v1.
  'skills.tool.note':
    'This skill adds guidance only. This version of HilbertRaum doesn’t run the tools it describes.',
  // S11c — a kind:'tool' skill names its real, app-orchestrated tools. Honest about auto-run (U5 /
  // ux-16): read-only tools may run automatically to answer a question; writes/exports always confirm.
  'skills.tool.note.active':
    'When you ask, this skill can run approved local tools on a document you choose. Read-only tools may also run automatically to answer your question; anything that writes or exports a file always asks you first. They see only that document.',
  // The permission block (skills plan §15 copy). Derived from the already-clamped
  // permissions — the renderer localises the result, it does not re-decide it.
  'skills.perm.heading': 'What this skill can do',
  'skills.perm.canTitle': 'This skill can:',
  'skills.perm.cannotTitle': 'This skill cannot:',
  'skills.perm.can.instructions': 'Add instructions to AI answers',
  'skills.perm.can.documents': 'Read only documents you choose',
  'skills.perm.can.tools': 'Use approved local tools when you ask',
  'skills.perm.cannot.network': 'Access the internet',
  'skills.perm.cannot.files': 'Read other folders on your computer',
  'skills.perm.cannot.scripts': 'Run scripts or install software',
  // "Technical details" disclosure (raw structural metadata — not the assembled fence).
  'skills.tech.summary': 'Technical details',
  'skills.tech.id': 'Skill id',
  'skills.tech.installId': 'Install id',
  'skills.tech.source': 'Source',
  'skills.tech.permissions': 'Permissions',
  // Import preview / confirm dialog.
  'skills.import.title': 'Add this skill?',
  'skills.import.confirm': 'Add skill',
  'skills.import.added': 'Skill added',
  'skills.import.failedTitle': 'This skill can’t be added',
  'skills.import.failed': 'This skill couldn’t be added.',
  'skills.import.collision': 'A skill with this name is already installed. Adding this replaces it.',
  'skills.import.collisionApp': 'An app skill already uses this name. Your skill is added but stays off while the app skill is on.',
  'skills.import.upgrade': 'Updates the installed version ({from} → {to}).',
  'skills.import.replace': 'Replaces the installed version ({version}).',
  'skills.import.downgrade': 'This is older than the installed version ({installed}).',
  'skills.import.downgradeBlocked': 'Installing an older version needs developer mode. Turn it on in Settings → General to allow this.',
  // Structural import-failure reasons, localized from the content-free code the preview carries (I2).
  'skills.import.error.notFound': 'The selected skill could not be found.',
  'skills.import.error.notZipOrFolder': 'A skill must be a .skill.zip file or a folder containing SKILL.md.',
  'skills.import.error.unreadableZip': 'The skill package could not be read as a valid zip archive.',
  'skills.import.error.encryptedZip': 'The skill package uses an unsupported (encrypted or ZIP64) zip format.',
  'skills.import.error.unsupportedCompression': 'The skill package uses an unsupported compression method.',
  'skills.import.error.pathTraversal': 'The package contains a file whose path escapes the package folder.',
  'skills.import.error.absolutePath': 'The package contains a file with an absolute or drive-letter path.',
  'skills.import.error.invalidPath': 'The package contains a file with an invalid path.',
  'skills.import.error.symlink': 'The package contains a symbolic link, which is not allowed.',
  'skills.import.error.tooDeep': 'The package nests folders more deeply than allowed.',
  'skills.import.error.pathTooLong': 'The package contains a file path that is too long.',
  'skills.import.error.tooManyFiles': 'The package contains more files than allowed.',
  'skills.import.error.tooLarge': 'The package is larger than the allowed size.',
  'skills.import.error.fileTooLarge': 'A file in the package is larger than the allowed size.',
  'skills.import.error.duplicatePath': 'The package contains two files that resolve to the same path.',
  'skills.import.error.badExtension': 'The package contains a file type that is not allowed.',
  'skills.import.error.nestedArchive': 'The package contains an embedded archive, which is not allowed.',
  'skills.import.error.noSkillMd': 'The package does not contain a SKILL.md file.',
  'skills.import.error.invalidManifest': 'The skill manifest is invalid.',
  'skills.import.error.idMismatch': 'The skill id is not a valid name.',
  'skills.import.error.downgradeBlocked': 'A newer version of this skill is already installed. Turn on developer mode to install an older version.',
  'skills.import.error.appReadOnly': 'App-provided skills cannot be changed or deleted.',
  'skills.import.error.locked': 'Unlock the workspace to manage skills.',
  // SKA-35: import-preview advisory notes, localized via their stable code + app-fixed params
  // ({field} = a fixed frontmatter field name, {max}/{value} = app constants — never skill content).
  'skills.import.note.permissionNotString': 'The "{field}" permission isn’t a text value; the default "{value}" is used.',
  'skills.import.note.permissionUnrecognized': 'The "{field}" permission has a value this app doesn’t recognize; the default "{value}" is used.',
  'skills.import.note.permissionClamped': 'The skill asks for more "{field}" access than this app allows; it is limited to "{value}".',
  'skills.import.note.listInvalid': 'The "{field}" list is not a list of texts and is ignored.',
  'skills.import.note.listItemsTooLong': 'Some entries in "{field}" are too long and are ignored.',
  'skills.import.note.listTruncated': '"{field}" has more entries than allowed; only the first {max} are kept.',
  'skills.import.note.languageInvalid': 'The "language" field is not a valid language tag; "en" is used.',
  'skills.import.note.allowedToolsIgnored':
    'The declared tools are ignored for an instruction skill (this version of HilbertRaum doesn’t ' +
    'run them).',
  'skills.import.note.analysisInvalid': 'The "analysis" field has an unknown value and is ignored.',
  'skills.import.note.analysisIgnoredForTool': 'The "analysis" field is ignored for a tool skill (the app decides its whole-document behaviour).',
  'skills.import.note.triggersInvalid': 'The "triggers" block is invalid and is ignored.',
  'skills.import.note.autoFireInvalid': 'The "triggers.autoFire" field must be true or false; it is treated as false.',
  'skills.import.note.localizedInvalid': 'The "localized" block is invalid and is ignored.',
  'skills.import.note.localizedLocaleInvalid': 'A "localized" entry has an invalid language key and is ignored.',
  'skills.import.note.localizedEntryInvalid': 'A "localized" entry is invalid and is ignored.',
  'skills.import.note.localizedTitleIgnored': 'A translated title was ignored (it must be a short single line).',
  'skills.import.note.localizedDescriptionIgnored': 'A translated description was ignored (it must be a short single line).',
  'skills.import.note.localizedTooMany': 'The "localized" block has more languages than allowed; only the first {max} are kept.',
  'skills.import.note.trustIgnored': 'A "trust" field in the skill is ignored; the app assigns trust itself.',
  'skills.import.note.manifestJsonConflict': 'The packaged manifest.json "{field}" differs from SKILL.md; SKILL.md is used.',
  // DS12 — enabling a skill whose name is shared turns the other one off.
  'skills.replace.title': 'Use this skill instead?',
  'skills.replace.body': 'Another skill with this name is on. Turning this one on turns the other one off.',
  'skills.replace.confirm': 'Turn on',

  // ---- Settings → Privacy & data tab (PrivacyTab.tsx) ----
  'privacy.offlineOn': '● Offline Mode: ON',
  'privacy.offlineOff': '○ Network access enabled',
  // spec §18.1 — the offline statement (verbatim in English).
  'privacy.statement.offline':
    'Offline Mode is on. HilbertRaum runs the AI model on this computer. Your prompts, documents, ' +
    'embeddings, and chat history stay local.',
  'privacy.statement.online':
    'HilbertRaum runs the AI model on this computer. Your prompts, documents, embeddings, and chat ' +
    'history stay local — even with internet access enabled, only downloads (models, the AI engine, ' +
    'the optional knowledge-pack tools and the optional text-recognition (OCR) files) use the ' +
    'network.',
  'privacy.statement.noUploads':
    'This app does not send your data to cloud AI providers. There are no prompt, ' +
    'document, or embedding uploads, no telemetry, no analytics, and no remote crash ' +
    'reporting.',
  'privacy.network.title': 'Current network state',
  'privacy.networkState.noPolicy': 'Offline Mode is on.',
  'privacy.networkState.disabledByPolicy': 'Network access disabled by policy.',
  'privacy.networkState.offDefault': 'Offline Mode is on (internet access is turned off in Settings).',
  'privacy.networkState.enabled':
    'Internet access is enabled for downloads: models, the AI engine, the optional knowledge-pack ' +
    'tools and the optional text-recognition (OCR) files.',
  'privacy.network.noFiles': 'No prompts or files leave this device.',
  'privacy.network.effective': 'Effective state',
  'privacy.network.effectiveOffline': 'Offline (no internet calls)',
  'privacy.network.effectiveAllowed': 'Network allowed',
  'privacy.network.byPolicy': 'Allowed by policy',
  'privacy.network.policyYes': 'Yes',
  'privacy.network.policyNo': 'No (disabled by policy)',
  'privacy.network.yourSetting': 'Your setting',
  'privacy.network.settingAllowed': 'Internet access allowed',
  'privacy.network.settingOff': 'Off',
  'privacy.network.telemetry': 'Telemetry',
  'privacy.network.telemetryValue': 'Nothing leaves this device — there’s no tracking to turn off',
  'privacy.network.hint':
    'The app warns before any internet action. The only things the app ever downloads are AI ' +
    'models, the AI engine, the optional knowledge-pack tools and the optional text-recognition ' +
    '(OCR) files — each one only after you confirm it, each one verified before use. This is on ' +
    'by default and can be turned off on ' +
    'the General tab. A drive policy can disable it entirely. The Local API below is a ' +
    'separate, opt-in feature that never touches the internet.',
  'privacy.data.title': 'Where your data lives',
  'privacy.data.driveRoot': 'Drive root',
  'privacy.data.driveRoot@computer': 'Data folder',
  'privacy.data.workspace': 'Workspace',
  'privacy.data.models': 'Models',
  'privacy.data.logs': 'Logs',
  'privacy.data.loading': 'Loading paths…',
  'privacy.data.hint':
    'Everything — imported documents, extracted text, embeddings, chat history, generated ' +
    'outputs, settings — is stored locally under your workspace. To delete it, remove the ' +
    'workspace folder.',
  // #1146: the card’s first line, by the data place; `settingsFolder`, its last, only with the data on a drive and no
  // workspace known in that folder (on the computer the folder is the data folder itself).
  'privacy.data.place.drive': 'Your data is on the drive HilbertRaum runs from.',
  'privacy.data.place.computer': 'Your data is on this computer, in your user account.',
  'privacy.data.place.computerOtherDrive':
    'Your data is on this computer, in your user account. It is not on the drive you started ' +
    'HilbertRaum from.',
  'privacy.data.settingsFolder':
    'Every computer you use HilbertRaum on also keeps a folder with the app’s display settings, ' +
    'in your user account. It holds no chats and no documents.',
  'privacy.logs.title': 'Local logs only',
  // Split around the inline <strong>never uploaded</strong>.
  'privacy.logs.hintBefore':
    'Debug and diagnostic logs are written to a rotating file under the logs folder above ' +
    'and are ',
  'privacy.logs.never': 'never uploaded',
  'privacy.logs.hintAfter': '. Diagnostics does not transmit anything off this device.',
  'privacy.protection.title': 'Workspace protection',
  // Split around the inline <strong>…</strong> mode words.
  'privacy.protection.encryptedBefore': 'Your workspace is in ',
  'privacy.protection.encryptedWord': 'encrypted',
  'privacy.protection.encryptedAfter': ' mode.',
  'privacy.protection.plainBefore': 'Your workspace is in ',
  'privacy.protection.plainWord': 'plaintext developer mode',
  'privacy.protection.plainAfter': '. Files are stored unencrypted for development speed.',
  'privacy.protection.plainWarning':
    'Plaintext developer mode is not the commercial default. The encrypted mode — ' +
    'password-derived key, nothing stored in plaintext — is what commercial drives use. ' +
    'Do not store sensitive documents in plaintext mode on a shared or removable drive.',

  // ---- Settings → Privacy & data → "Local API" card (local-api wave P4) ----
  // The consent copy is the trust surface the whole feature rests on: it names what other
  // apps CAN do, what they cannot, where HilbertRaum's control ends, and that nothing is
  // stored. Outcome-framed, sentence case (guidelines §7) — reviewed as code, not filler.
  'settings.localApi.title': 'Local API',
  'settings.localApi.lead':
    'Let other programs on this computer send text to your AI model and read the answers. ' +
    'This is off until you turn it on.',
  'settings.localApi.toggle': 'Allow other apps on this computer to use my AI model',
  'settings.localApi.hint':
    'The connection never leaves this computer — nothing is sent over the internet.',
  'settings.localApi.policyOff': 'Turned off by your drive’s policy.',
  'settings.localApi.confirm.title': 'Allow other apps to use your model?',
  'settings.localApi.confirm.what':
    'Other programs on this computer will be able to send text to your AI model and read its ' +
    'answers.',
  'settings.localApi.confirm.boundary':
    'They cannot see your documents, files, or conversations, and nothing leaves this computer ' +
    'through HilbertRaum. But HilbertRaum can’t control what a connected program does with the ' +
    'answers it receives — check whether an app stores or syncs its data before you connect it.',
  'settings.localApi.confirm.persists': 'This stays on until you turn it off.',
  'settings.localApi.confirm.neverStored':
    'Requests from other apps are answered and forgotten — they are not saved to your chat ' +
    'history or logs.',
  'settings.localApi.confirm.ack': 'I understand what other apps will be able to do.',
  'settings.localApi.confirm.cta': 'Turn on',
  'settings.localApi.connect.title': 'Connect another app',
  'settings.localApi.connect.hint':
    'Paste these two values into the app you want to connect. Most apps call them “base URL” ' +
    'and “API key”.',
  'settings.localApi.connect.address': 'Server address',
  'settings.localApi.connect.key': 'Access key',
  'settings.localApi.connect.copy': 'Copy',
  'settings.localApi.connect.copyAddressAria': 'Copy the server address',
  'settings.localApi.connect.copyKeyAria': 'Copy the access key',
  'settings.localApi.connect.copiedAddress': 'Server address copied.',
  'settings.localApi.connect.copiedKey':
    'Copied — cleared automatically in a minute. Windows clipboard history or sync may keep ' +
    'copies.',
  'settings.localApi.connect.copyFailed': 'Could not copy. Try again.',
  'settings.localApi.connect.noKey': 'No access key is needed while the key requirement is off.',
  'settings.localApi.model.running': 'A model is running — other apps can get answers.',
  'settings.localApi.model.stopped':
    'No model is running — other apps will get an error until you start one.',
  'settings.localApi.status.port': 'Listening on port {port}.',
  'settings.localApi.status.served.one': '{count} request answered so far.',
  'settings.localApi.status.served.other': '{count} requests answered so far.',
  'settings.localApi.status.off': 'Not running.',
  'settings.localApi.busyWarning':
    'An app is using your model right now. Chatting here at the same time can slow both down — ' +
    'your own chat always goes first.',
  'settings.localApi.preemptedWarning':
    'Your own use of HilbertRaum interrupted an app’s request a moment ago. The app can simply ' +
    'try again.',
  'settings.localApi.token.toggle': 'Require an access key',
  'settings.localApi.token.hint': 'Recommended: keep this on.',
  'settings.localApi.token.confirm.title': 'Turn off the access key?',
  'settings.localApi.token.confirm.body':
    'Without an access key, any program on this computer can use your AI model without asking. ' +
    'Keep it on unless an app truly cannot enter a key.',
  'settings.localApi.token.confirm.cta': 'Turn it off',
  'settings.localApi.token.regenerate': 'Create a new key',
  'settings.localApi.token.regenerate.title': 'Create a new access key?',
  'settings.localApi.token.regenerate.body':
    'Apps using the old key will stop working until you paste the new key into them.',
  'settings.localApi.token.regenerate.cta': 'Create new key',
  'settings.localApi.token.regenerated': 'New access key created.',
  'settings.localApi.token.regenerateFailed': 'Could not create a new key. Try again.',
  'settings.localApi.port.label': 'Port number',
  'settings.localApi.port.hint':
    'Change this only if another program already uses this number. Between 1024 and 65535.',
  'settings.localApi.error.portInUse':
    'Another program on this computer is already using this number — this can also mean ' +
    'another program is impersonating HilbertRaum, so do not paste your access key anywhere ' +
    'until you’ve resolved it. Change the number (for example {suggestion}) and switch on ' +
    'again; if an app was already connected, paste the new server address into it too.',
  'settings.localApi.error.startFailed':
    'The local API could not start. The Diagnostics tab has the details.',

  // ---- Settings → Diagnostics tab (DiagnosticsTab.tsx) ----
  'diag.localOnly': 'Local-only diagnostics. Nothing here is ever uploaded.',
  // The local API's Diagnostics row — counts only, the same numbers the card shows.
  'diag.localApi.label': 'Local API',
  'diag.localApi.off': 'Off',
  'diag.localApi.running': 'On · port {port} · {served} answered, {rejected} refused',
  'diag.localApi.portInUse': 'Off — the port number is already in use',
  'diag.localApi.startFailed': 'Off — it could not start',
  // Friendly labels for the Activity panel's entries + type filter (spec §11.4 tone).
  'diag.audit.runtime_started': 'Model started',
  'diag.audit.runtime_stopped': 'Model stopped',
  'diag.audit.runtime_crashed': 'Model stopped unexpectedly',
  'diag.audit.runtime_fallback': 'Compatibility mode',
  'diag.audit.model_selected': 'Model selected',
  'diag.audit.model_verified': 'Model checksum checked',
  'diag.audit.model_download_started': 'Download started',
  'diag.audit.model_download_verified': 'Download verified',
  'diag.audit.model_download_failed': 'Download failed',
  'diag.audit.engine_install_started': 'Engine or tools download started',
  'diag.audit.engine_install_finished': 'Engine or tools installed',
  'diag.audit.engine_install_failed': 'Engine or tools install failed',
  'diag.audit.engine_install_file_started': 'Engine install from a file started',
  'diag.audit.ocr_install_started': 'OCR file download started',
  'diag.audit.ocr_install_finished': 'OCR files installed',
  'diag.audit.ocr_install_failed': 'OCR file install failed',
  'diag.audit.document_imported': 'Document imported',
  'diag.audit.document_reindexed': 'Document re-indexed',
  'diag.audit.document_deleted': 'Document deleted',
  'diag.audit.document_task_completed': 'Document task finished',
  'diag.audit.document_task_failed': 'Document task failed',
  'diag.audit.document_exported': 'Document exported',
  'diag.audit.summary_exported': 'Summary exported',
  'diag.audit.conversation_deleted': 'Conversation deleted',
  'diag.audit.conversation_exported': 'Conversation exported',
  'diag.audit.message_table_exported': 'Answer table exported',
  'diag.audit.code_block_exported': 'Code block saved as a file',
  'diag.audit.workspace_created': 'Workspace created',
  'diag.audit.workspace_unlocked': 'Workspace unlocked',
  'diag.audit.workspace_locked': 'Workspace locked',
  'diag.audit.workspace_unlock_failed': 'Unlock attempt failed',
  'diag.audit.workspace_lock_failed': 'Lock attempt failed (workspace stayed open)',
  'diag.audit.workspace_password_changed': 'Workspace password changed',
  'diag.audit.workspace_working_copy_lost': 'Recent changes lost',
  'diag.audit.settings_changed': 'Settings changed',
  'diag.audit.local_api_toggled': 'Local API switched on or off',
  'diag.audit.policy_warning': 'Policy notice',
  'diag.audit.offline_guard_violation': 'Network attempt noticed',
  'diag.audit.collection_created': 'Project created',
  'diag.audit.collection_renamed': 'Project renamed',
  'diag.audit.collection_archived': 'Project archive changed',
  'diag.audit.collection_deleted': 'Project deleted',
  'diag.audit.documents_added_to_collection': 'Documents added to a section or a project',
  'diag.audit.documents_removed_from_collection': 'Documents removed from a section or a project',
  'diag.audit.document_lifecycle_changed': 'Document lifecycle changed',
  'diag.audit.skill_imported': 'Skill imported',
  'diag.audit.skill_deleted': 'Skill deleted',
  'diag.audit.skill_enabled': 'Skill enabled',
  'diag.audit.skill_disabled': 'Skill disabled',
  'diag.audit.skill_run_started': 'Skill tool started',
  'diag.audit.skill_run_done': 'Skill tool finished',
  'diag.audit.skill_run_failed': 'Skill tool failed',
  'diag.audit.evidence_review_created': 'Evidence review created',
  'diag.audit.evidence_review_ready': 'Evidence review marked ready',
  'diag.audit.evidence_review_deleted': 'Evidence review deleted',
  'diag.audit.evidence_pack_exported': 'Evidence pack exported',
  'diag.audit.knowledge_pack_added': 'Knowledge pack added',
  'diag.audit.knowledge_pack_removed': 'Knowledge pack removed',
  'diag.audit.knowledge_pack_article_saved': 'Knowledge-pack article saved as a document',
  'diag.audit.update_staged': 'Update prepared',
  'diag.audit.update_applied': 'Update installed',
  'diag.audit.update_rolled_back': 'Previous version restored',
  'diag.accel.gpuFallbackName': 'Graphics card',
  'diag.accel.gpu': '{name} (GPU)',
  'diag.accel.mock': 'Built-in demo mode',
  // #530: the technical detail (library name, exit code) is shown here only (guidelines §7).
  'diag.app.engine': 'AI engine',
  'diag.app.voiceEngine': 'Voice engine',
  'diag.engine.cannotRun': "Can't run — {reason}",
  'diag.engine.reason.libraryMissing': 'a system library is missing',
  'diag.engine.reason.systemTooOld': 'the system is too old',
  'diag.engine.reason.filesDamaged': 'engine files missing or damaged',
  'diag.engine.reason.filesDamagedAfterInstall': 'engine files reported damaged right after a fresh install',
  'diag.engine.reason.vcRuntimeMissing': 'Visual C++ runtime missing',
  'diag.engine.reason.blocked': 'blocked by Windows security',
  'diag.engine.reason.processorUnsupported': 'the processor has no AVX2',
  'diag.accel.cpu': 'CPU',
  'diag.accel.gpuAvailable': '{name} (GPU available)',
  'diag.app.title': 'App & runtime',
  'diag.app.version': 'App version',
  'diag.app.driveVersion': 'Version recorded on the drive',
  'diag.app.driveVersionNone': 'not recorded',
  'diag.app.stagedUpdate': 'Prepared update',
  'diag.app.stagedUpdateNone': 'none',
  'diag.app.stagedUpdateInProgress': 'update in progress',
  'diag.app.lastUpdate': 'Last update attempt',
  'diag.app.unknown': 'unknown',
  'diag.app.selectedModel': 'Selected model',
  'diag.app.noneSelected': 'none selected',
  'diag.app.profile': 'Hardware profile',
  'diag.app.runtime': 'Runtime',
  'diag.app.unknownModel': 'unknown model',
  'diag.app.onPort': ' on 127.0.0.1:{port}',
  'diag.app.healthy': 'healthy',
  'diag.app.unhealthy': 'unhealthy',
  'diag.app.runtimeRunning': 'Running — {model}{onPort} ({health})',
  'diag.app.stopped': 'Stopped',
  'diag.app.acceleration': 'Acceleration',
  'diag.app.runtimeBuild': 'Runtime build',
  'diag.app.noInstallMarker': 'no install marker (manually provisioned drive)',
  // #516: engines on the drive that are not this app's pinned build. The names stay technical.
  'diag.app.engineVersions': 'Engine versions',
  'diag.engineVersion.older': '{engine} {installed}, this app expects {pinned}',
  'diag.engineVersion.newer': '{engine} {installed}, newer than this app expects ({pinned})',
  'diag.engineVersion.unknown': '{engine}: no version recorded, this app expects {pinned}',
  'diag.engineVersion.cpuNet': '{engine} CPU fallback',
  'diag.gpu.compat':
    'Running in compatibility mode: responses use the CPU, which works on every machine.',
  'diag.gpu.tryHint':
    'If you have updated your graphics driver, you can try the graphics card again.',
  'diag.gpu.offHint':
    'GPU acceleration is turned off in Settings — turn it back on there to use the ' +
    'graphics card again.',
  'diag.gpu.tryAgain': 'Try GPU again',
  // CODE-27 (full-audit 2026-07-11): the re-probe's failure line — {error} is the friendly
  // main-process message after friendlyIpcError stripped the transport prefix.
  'diag.gpu.tryFailed': 'Trying the graphics card again didn’t work: {error}',
  'diag.refresh': 'Refresh',
  // ---- Performance screen (PerformanceScreen.tsx; benchmark.md "Performance screen") ----
  'perf.title': 'Performance',
  'perf.lead':
    'How fast this computer runs your AI model, measured on this device. Nothing is sent anywhere.',
  'perf.card.title': 'This computer',
  'perf.checkedAt': 'Checked {when}',
  'perf.notChecked': 'Not checked yet',
  'perf.otherMachine':
    'This result was measured on a different computer. Check again to measure this one.',
  // The Copy report's first line when the result on screen is NOT this machine's: the report
  // travels into a support message, where a heading of "This computer" would misattribute
  // every figure under it (PR #303 audit L6). Names the machine the result recorded.
  'perf.report.otherComputer': 'Another computer: {cpu}, {ram} GB RAM',
  'perf.verdict.speed': 'Runs {model} at about {tps} tokens per second.',
  // The LIVE recommendation (PerformanceSnapshot.recommendation), named with the memory it was
  // judged against: the card's graphics memory, the unified pool, or RAM (perf.basis.*).
  'perf.verdict.noSpeed':
    '{model} is the best fit for this computer’s {basis}. Speed is measured once a model has run.',
  'perf.basis.discrete': 'graphics memory',
  'perf.basis.unified': 'unified memory',
  'perf.basis.cpu': 'RAM',
  // The saved result's own pick, shown only where it differs from the live one (historical).
  'perf.recommendation.atCheckTime': 'Recommended at the time of the check',
  // The Copy report's line for the LIVE pick (the same one the AI Model screen stars), so a
  // report compared with someone else's shows what the app would actually pick (issue #325).
  'perf.recommendation.next': 'Recommended for the next start',
  // Same line where the report's headline record is ANOTHER machine's: the pick is still this
  // computer's, and unlabelled it reads as the other machine's (issue #381).
  'perf.recommendation.nextOnThisComputer': 'Recommended for the next start on this computer',
  'perf.verdict.noRecommendation': 'No model in the catalog matches this computer yet.',
  'perf.verdict.notChecked':
    'A quick check measures memory, drive speed and, once a model runs, generation speed.',
  'perf.verdict.driveFast': 'Model starts are fast.',
  'perf.verdict.driveSlow': 'Model starts are slow.',
  'perf.tile.speed': 'Speed',
  'perf.tile.speed.unit': 'tokens / s',
  'perf.tile.speed.sub': 'Measured with {model} on {when}',
  'perf.tile.speed.approx': 'Approximate: counted chunks, not runtime timings',
  // The #291 window a chunk-basis figure covers. The timings basis reuses
  // `diag.bench.tokensOver` ("over {tokens} tokens") so the Copy report, the other-computer
  // rows and Diagnostics all word that fact identically.
  'perf.tile.speed.chunks': '{chunks} chunks',
  'perf.tile.speed.none': 'Not measured yet',
  'perf.tile.speed.noneHint': 'Start a model, then check again',
  'perf.tile.memory': 'Memory',
  'perf.tile.memory.unit': 'GB RAM',
  'perf.tile.memory.unified': 'Unified memory',
  'perf.tile.memory.unifiedSub': 'Shared by the processor and the graphics cores',
  'perf.model.title': 'Your model',
  // A plural pair on the raw context size, like `models.tech.contextValue`; the grouped figure
  // stays `{context}` (the forms read the same in English).
  'perf.model.line.one': '{model} · {size} GB on disk · {context}-token context',
  'perf.model.line.other': '{model} · {size} GB on disk · {context}-token context',
  'perf.model.lineNoSize.one': '{model} · {context}-token context',
  'perf.model.lineNoSize.other': '{model} · {context}-token context',
  'perf.model.none': 'No model selected yet. Pick one on the AI Model screen.',
  'perf.model.need': 'Takes {need} GB with this context.',
  'perf.model.needEstimate':
    'Needs at least {need} GB for the weights, plus the context cache, which the first start measures.',
  'perf.model.gpu': 'Fits in graphics memory ({budget} GB): all {layers} layers on the GPU.',
  'perf.model.gpuEstimate': 'Should fit in graphics memory ({budget} GB).',
  'perf.model.partial':
    'Graphics memory holds {budget} GB: {gpuLayers} of {layers} layers on the GPU, about {spill} GB runs from RAM. Answers slower.',
  // With the free figure: why a card that would hold the model still spilled (something else
  // held part of it at start, plus the runtime's fixed safety margin). `{margin}` is
  // `FIT_TARGET_MARGIN_MB` in GB (shared/performance-rules.ts) — never a literal, so the
  // three sentences below can never drift from the constant (PR #303 audit DR4).
  'perf.model.partialFree':
    '{gpuLayers} of {layers} layers on the GPU, about {spill} GB runs from RAM: only {free} GB of the card\u2019s {budget} GB was free when the model started, and the runtime keeps a {margin} GB safety margin. Answers slower. Restart the model once the card is free.',
  // The card WAS free: the fit still moved whole layers off because model + cache + working
  // buffers + its fixed margin came within a layer of the free memory.
  'perf.model.partialMargin':
    '{gpuLayers} of {layers} layers on the GPU, about {spill} GB runs from RAM. The card was free ({free} of {budget} GB), but the runtime also sets aside {working} GB of working buffers and a {margin} GB safety margin, and moves whole layers off the card when the sum gets close. Answers slower.',
  'perf.model.partialMarginNoWorking':
    '{gpuLayers} of {layers} layers on the GPU, about {spill} GB runs from RAM. The card was free ({free} of {budget} GB), but the runtime also sets aside working buffers and a {margin} GB safety margin, and moves whole layers off the card when the sum gets close. Answers slower.',
  'perf.model.partialEstimate':
    'Graphics memory holds {budget} GB: about {spill} GB will run from RAM. Answers slower.',
  'perf.model.cpu': 'Runs on the processor from RAM ({budget} GB).',
  'perf.model.cpuEstimate': 'Will run on the processor from RAM ({budget} GB).',
  'perf.model.unified': 'Fits in unified memory ({ram} GB, up to {budget} GB available to the model).',
  'perf.model.unifiedEstimate': 'Should fit in unified memory ({ram} GB, up to {budget} GB available to the model).',
  'perf.model.tooLarge': 'Too large for this computer ({budget} GB available). Pick a smaller model.',
  // Nothing measured yet: the ESTIMATE variant. It names the computer the measurement is taken
  // on, because a placement is only ever read back on the machine that recorded it (PR #303
  // audit L8) — the same rule `perf.model.measuredOther` states for the context/backend.
  'perf.model.unknown': 'Where the model lands is measured the first time it starts on this computer.',
  // A start WAS observed and the log said nothing about the offload (a build below log
  // verbosity 4): honest about the runtime's silence, never "measured on its first start",
  // which would invite a restart that changes nothing (PR #303 audit, owner gate (c)).
  'perf.model.unknownObserved': 'The runtime did not report where the model landed.',
  // Under any estimate: one record per model lives on the DRIVE, so it follows the drive, not
  // the computer. A start on another computer replaces it and the row falls back here.
  'perf.model.perDrive':
    'The drive keeps one record per model, so a start on another computer replaces the one measured here.',
  // The stored measurement describes a start with a DIFFERENT context size, or a GPU start on a
  // configuration that now forces the processor: the verdict above it is the estimate for the
  // current settings, and this dates the measurement rather than letting the two contradict.
  // A plural pair on the raw context size, like `perf.model.line`.
  'perf.model.measuredOther.one':
    'Measured earlier with a {context}-token context on {when}; the estimate above is for the current settings.',
  'perf.model.measuredOther.other':
    'Measured earlier with a {context}-token context on {when}; the estimate above is for the current settings.',
  // The active model is on the card RIGHT NOW (the runtime reports the GPU rung and the placement
  // evidence says the card): tells "still running there" from "measured earlier" once the GPU
  // toggle flips off while the model keeps running (issue #325).
  'perf.model.runningOnCard': 'Running on the graphics card right now.',
  'perf.model.choose': 'Choose a smaller model',
  'perf.models.title': 'Models on this computer',
  'perf.models.hint':
    'Chat and translation share the graphics card. Images, document search and voice run on the processor by design, so they cost RAM, not graphics memory.',
  'perf.role.chat': 'Chat',
  'perf.role.translation': 'Translation',
  'perf.role.vision': 'Images',
  'perf.role.reranker': 'Document search (ranking)',
  'perf.role.embeddings': 'Document search (index)',
  'perf.role.transcriber': 'Voice',
  'perf.models.row': '{model} · {size} GB',
  'perf.models.rowNoSize': '{model}',
  'perf.models.none': 'No model installed for this.',
  'perf.models.device.gpu': 'graphics card',
  'perf.models.device.cpu': 'processor, by design',
  // Chat / translation on the processor because of the machine or the configuration (no usable
  // card, GPU switched off or auto-disabled, an observed CPU start) — not a design pin.
  'perf.models.device.processor': 'processor',
  'perf.models.loaded': 'loaded now',
  'perf.models.notLoaded': 'not loaded',
  'perf.models.notOnDrive': 'not installed',
  'perf.models.damaged': 'failed its file check',
  'perf.models.noChecksum': 'no checksum on record',
  'perf.models.lifetime.session': 'stays loaded',
  'perf.models.lifetime.idle': 'unloads when idle',
  'perf.models.lifetime.per-use': 'runs only while working',
  'perf.models.split': '{gpuLayers} of {layers} layers on the card',
  'perf.models.card': 'Graphics card: chat {chat} GB + translation {translation} GB, of {vram} GB.',
  'perf.models.cardChat': 'Graphics card: chat {chat} GB, of {vram} GB.',
  // #476: a separate line for the reranker — it may share the card with either, both, or neither
  // of chat/translation, so it is not folded into perf.models.card's fixed two-slot template.
  // #495 follow-up: "ranking", not "reranker" — the row label above is "Document search
  // (ranking)" and the user guide calls it "the ranking model" throughout; de.ts already used
  // "Ranking". Key and placeholders unchanged.
  'perf.models.cardReranker': 'Graphics card: ranking {reranker} GB, of {vram} GB.',
  'perf.models.cardBoth':
    'Both are on the card right now. Whichever started second got what was left and runs slower; stop and start it once the other has unloaded.',
  'perf.models.ram': 'Everything loaded at once needs about {sum} GB of {ram} GB RAM.',
  // Apple Silicon: one pool for everything, compared against what Metal lets models take.
  'perf.models.memory': 'Everything loaded at once needs about {sum} GB of the {budget} GB of unified memory available to models.',
  'perf.models.ramTooMuch': 'Too much at once',
  'perf.models.ramOk': 'Fits',
  'perf.place.gpu': 'On GPU',
  'perf.place.partial': 'Partly on GPU',
  'perf.place.cpu': 'On processor',
  'perf.place.tooLarge': 'Too large',
  'perf.place.unknown': 'Not measured',
  'perf.tile.graphics': 'Graphics memory',
  'perf.tile.graphics.unit': 'GB VRAM',
  'perf.tile.graphics.none': 'No usable graphics card. Models run on the processor.',
  // #530: an engine the OS refused never enumerated anything — no "no graphics card" verdict.
  'perf.tile.graphics.engine': "The AI engine can't run on this computer, so the graphics card could not be checked.",
  // A card may be present: the GPU is switched off in Settings or auto-disabled after a crash.
  'perf.tile.graphics.off': 'Graphics acceleration is off. Models run on the processor.',
  'perf.tile.graphics.small': 'Under {min} GB: models run on the processor.',
  // An integrated device (shared system memory): named with its figure, never rated "Usable"
  // and never blamed on size — the memory is not the card's own (PR #303 audit M8.1).
  'perf.tile.graphics.integrated': 'Integrated, shared memory: models run on the processor.',
  'perf.tile.graphics.unitShared': 'GB shared',
  // A result from ANOTHER computer that predates the graphics figure: the app never probed
  // that machine for it, so it claims nothing either way (PR #303 audit N1).
  'perf.tile.graphics.notRecorded': 'That check did not record the graphics card.',
  'perf.rating.usable': 'Usable',
  'perf.rating.small': 'Small',
  'perf.rating.integrated': 'Integrated',
  'perf.rating.notRecorded': 'Not recorded',
  'perf.rating.none': 'None',
  // #530: the graphics card could not be checked (the engine the probe runs was refused).
  'perf.rating.unknown': 'Unknown',
  'perf.others.subGpu': '{cpu}, {ram} GB RAM, {vram} GB VRAM · {when}',
  'perf.tile.drive': 'Drive',
  'perf.tile.drive.unit': 'MB/s read',
  'perf.tile.drive.load': 'From a model load on {when}, {gb} GB read',
  'perf.tile.drive.hash': 'From a file check on {when}, {gb} GB read',
  'perf.tile.drive.none': 'Not measured yet',
  // N4: a full file check measures the read speed too (`source: 'checksum'`), so the empty
  // state must not promise only a model start.
  'perf.tile.drive.noneHint': 'Measured by the first model start or file check',
  'perf.rating.good': 'Good',
  'perf.rating.slow': 'Slow',
  'perf.rating.fast': 'Fast',
  'perf.rating.pending': 'Pending',
  'perf.rating.approx': 'Approximate',
  'perf.rating.slowDrive': 'Slow drive',
  'perf.profile.TINY': 'Tiny',
  'perf.profile.LITE': 'Lite',
  'perf.profile.BALANCED': 'Balanced',
  'perf.profile.PRO': 'Pro',
  'perf.profile.UNKNOWN': 'Unknown',
  'perf.check': 'Check this computer',
  'perf.checkAgain': 'Check again',
  'perf.running': 'Running…',
  'perf.startAndMeasure': 'Start {model} and measure',
  'perf.contextSize': 'Change context size',
  'perf.copy': 'Copy report',
  'perf.autoNote': 'Runs on its own the first time on each computer.',
  'perf.failed': 'Check failed: {error}',
  // The screen re-reads its figures whenever the app says something changed; when that read
  // fails the figures already on screen stay, this says so, and the retry sits beside it.
  'perf.loadFailed': 'Could not read the latest figures: {error}',
  'perf.retry': 'Try again',
  'perf.step.system': 'Hardware detected',
  // N5: the step measures the drive, and the tile beside it reports "MB/s read" — calling the
  // step "write speed" contradicted the figure it leads to.
  'perf.step.drive': 'Drive speed',
  'perf.step.speed': 'Generation speed with {model}',
  'perf.step.speedSkipped': 'Generation speed (no model running, skipped)',
  'perf.step.hint': 'About half a minute. You can keep using the app.',
  // #438: a check the app started by itself (first run, or this drive arriving on a different
  // computer) sends its steps to nobody, so the screen cannot show them advancing. It says this
  // instead of a step list frozen on step 1 — and because it lands in the same live region the
  // steps use, an automatic check is still ANNOUNCED rather than silently under way.
  'perf.running.background': 'Checking this computer in the background.',
  // #437: a step's progress used to live ONLY in a CSS class and an aria-hidden icon, so the
  // live region's text never changed as the check advanced and a screen reader heard nothing
  // after the list appeared. Each step now carries its state IN ITS TEXT — the whole line is
  // one accessible string, so an advance is a text change with its own context ("Drive speed:
  // in progress"), not a bare "in progress" detached from the step it belongs to.
  'perf.step.state.done': '{step}: done',
  'perf.step.state.active': '{step}: in progress',
  'perf.step.state.todo': '{step}: waiting',
  'perf.observed.title': 'Observed while you worked',
  // The rows are session latches, but the READ samples behind them are also persisted into the
  // benchmark records (the Drive tile above shows them with their own source and date). The
  // copy says which half is session-only so it never reads as "none of this is kept" (L8).
  'perf.observed.hint':
    'Real figures from normal use, not a test prompt. These rows last for this session; the read speeds they show are also kept with the drive figures above.',
  'perf.observed.none': 'Nothing observed yet this session. Ask the model something, or start it.',
  'perf.observed.answer': 'Last answer: {tps} tokens / s, first token after {ttft} s',
  'perf.observed.answerSub': '{model}, {when}, {tokens} tokens',
  'perf.observed.load': 'Model start: {seconds} s',
  'perf.observed.loadSub': '{model}, {gb} GB read at {mbps} MB/s',
  'perf.observed.check': 'File check: {seconds} s',
  'perf.observed.checkSub': 'Full file check of {model} on {when}, {gb} GB read',
  'perf.observed.oncePerModel': 'Once per model',
  'perf.others.title': 'Other computers this drive has been used on',
  'perf.others.hint':
    'Each computer keeps its own result, so the recommended model follows the machine, not the drive.',
  'perf.others.none': 'None yet. Plug the drive into another computer and it checks itself.',
  'perf.others.row': '{tps} tokens / s with {model}',
  'perf.others.rowNoSpeed': '{model} recommended, speed not measured',
  'perf.others.sub': '{cpu}, {ram} GB RAM · {when}',
  // §5 item 22 (d): the read sample's duration on an other-computer row. TWO keys, because a
  // `checksum` sample is a full file check and not a model start — the same distinction the
  // current machine's "Observed while you worked" rows make with `perf.observed.load` /
  // `perf.observed.check`. A row with no sample renders neither (never a placeholder).
  'perf.others.load': 'model start {seconds} s',
  'perf.others.check': 'file check {seconds} s',
  'perf.footer': 'The full technical report with every raw figure stays in Settings, Diagnostics.',
  'perf.footerLink': 'Open Diagnostics',
  'perf.unknownModel': 'the loaded model',
  'perf.unknownCpu': 'Unknown CPU',
  'diag.bench.title': 'Hardware benchmark',
  // §5 item 22 (b) (2026-09-08): this card is the raw measurement for a support message; the
  // Performance screen holds the answer and the action, so the hint points there rather than
  // describing a button this card no longer has.
  'diag.bench.hint':
    'The raw figures from the last check on this computer, for a support message. The ' +
    'Performance screen explains what they mean and runs a new check. Everything is measured ' +
    'offline — no data leaves your machine.',
  'diag.bench.empty':
    'No check has run on this computer yet. Open the Performance screen to run one.',
  // `diag.bench.profile` / `.noMatch` are still live — the Performance screen's Copy report
  // uses both. `.run` / `.rerun` / `.running` / `.failed` / `.recommended` went with the button
  // and the two interpretive rows.
  'diag.bench.profile': 'Assigned profile',
  'diag.bench.noMatch': 'No matching model',
  'diag.bench.ram': 'RAM',
  'diag.bench.cpu': 'CPU',
  // A plural pair so a single-core machine reads "(1 core)" (UI-languages owner call D-11 (a)).
  'diag.bench.cores.one': ' ({count} core)',
  'diag.bench.cores.other': ' ({count} cores)',
  'diag.bench.osArch': 'OS / arch',
  'diag.bench.gpu': 'GPU',
  'diag.bench.notDetected': 'not detected',
  // #108 (F-35 resolution): the probe's page-cache read figure is retired from display — this
  // row shows the honest effective read speed instead, measured from real multi-GB reads the
  // app performs anyway (a model load, or a full file check). Absent until the first such read.
  'diag.bench.effectiveRead': 'Measured read speed',
  'diag.bench.effectiveReadNone': 'not measured yet — starting a model measures it',
  'diag.bench.effectiveReadLoad': 'from a model load on {when}, {gb} GB read',
  'diag.bench.effectiveReadHash': 'from a file check on {when}, {gb} GB read',
  'diag.bench.driveWrite': 'Drive write',
  'diag.bench.notMeasured': 'not measured',
  // #291: the figure is the runtime's own decode speed (generation only, prefill excluded,
  // tokens not chunks); the label says so.
  'diag.bench.tokens': 'Decode speed (tokens / sec)',
  'diag.bench.tokensNotMeasured': 'not measured (start a model first)',
  // Issue #52: names the model the tok/s probe actually streamed through — the loaded one,
  // which is often not the recommended one the card lists above.
  'diag.bench.tokensModel': 'measured with the loaded model {model}',
  // #291: the decode window the runtime-timings figure covers.
  'diag.bench.tokensOver': 'over {tokens} tokens',
  // #291: the chunk-count fallback (and every result saved before the basis was recorded).
  'diag.bench.tokensApprox': 'approximate — counted chunks, not runtime timings',
  'diag.bench.lastRun': 'Last run',
  'diag.system.title': 'System',
  'diag.system.osPlatform': 'OS / platform',
  'diag.system.freeSpace': 'Free space',
  // #122: the workspace/images/ footprint — visible where storage is reported, because runaway
  // growth there threatens the lock path's re-encrypt free-space need on a portable drive.
  'diag.system.imagesSize': 'Image history size',
  'diag.system.loadFailed': 'System details could not be loaded yet. Try reopening this tab.',
  'diag.paths.title': 'Paths',
  'diag.paths.prepared': 'Drive set up for HilbertRaum',
  'diag.paths.yes': 'Yes',
  'diag.paths.noFallback': 'No. Your data is in this computer’s app-data folder.',
  // #1146: a start file set the folder, and the folder has no marker.
  'diag.paths.noStartFolder': 'No. Your data is in the folder that holds the start file.',
  'diag.paths.startedFrom': 'App started from',
  'diag.paths.writable': 'Writable',
  'diag.paths.no': 'No',
  'diag.paths.loadFailed':
    'Folder and workspace details could not be loaded yet. Try reopening this tab.',
  'diag.activity.title': 'Activity',
  'diag.activity.hint':
    'A local record of what the app did — model starts, downloads, document imports, ' +
    'workspace events. It stays in your workspace (encrypted when the workspace is) ' +
    'and is never uploaded. It never contains chat text or document contents.',
  'diag.activity.show': 'Show activity',
  'diag.activity.hide': 'Hide activity',
  'diag.activity.export': 'Export to file…',
  'diag.activity.savedTo': 'Activity log saved to {path}',
  'diag.activity.filterShow': 'Show',
  'diag.activity.filterAll': 'All activity',
  'diag.activity.loading': 'Loading…',
  'diag.activity.empty': 'Nothing recorded yet — activity appears here as you use the app.',
  'diag.activity.earlier': 'Show earlier activity',
  'diag.logs.title': 'Recent logs',
  // Split around the inline <code>logs/app.log</code>.
  'diag.logs.hintBefore': 'The tail of ',
  'diag.logs.hintAfter':
    ' on this device. Logs are local-only and never uploaded; they contain no document ' +
    'contents or chat text.',
  'diag.logs.show': 'Show logs',
  'diag.logs.hide': 'Hide logs',
  'diag.logs.empty': '(log is empty)',
  'diag.logs.save': 'Save to file…',
  'diag.logs.savedTo': 'Logs saved to {path}',
  // Copy-to-clipboard for the diagnostic cards (hand details to support).
  'diag.copy': 'Copy',
  'diag.copyTitle': 'Copy these details to the clipboard',
  'diag.copied': 'Copied to clipboard',
  'diag.copyFailed': 'Could not copy to the clipboard',

  // ---- Shared components' built-in copy (receive a bound t — i18n record §5 ⑤) ----
  'common.dismiss': 'Dismiss',
  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.remove': 'Remove',
  'common.apply': 'Apply',
  'common.labelValue': '{label}: {value}',
  'common.percent': '{pct}%',
  'common.newerVersionText':
    'This text comes from a newer version of HilbertRaum, and this version can’t show it.',
  'indicator.offline': 'Local · Offline',
  'indicator.online': 'Local · Downloads allowed',
  'indicator.offlineDetail': 'Everything stays on this drive. No internet connection is used.',
  'indicator.offlineDetail@computer':
    'Everything stays on this computer. No internet connection is used.',
  'indicator.onlineDetail': 'Downloads allowed — chats and documents stay local.',
  // Short labels for the app-rail foot indicator (§12.1 #2): the full "Local · …" form
  // is too wide for the 100px rail, so the rail shows just the effective state (icon +
  // one word) with the full reassurance in the tooltip.
  'indicator.short.offline': 'Offline',
  'indicator.short.online': 'Downloads on',
  // Local-API state (local-api wave P4): the indicator never pretends — while other apps
  // on this machine can reach the model, it says so in BOTH the label and the tooltip.
  'indicator.withLocalApi': '{state} · API on',
  'indicator.localApiDetail':
    'Other apps on this computer can use your model. Nothing leaves this computer.',

  // ---- Shared password copy ----
  'password.mismatch': "Passwords don't match.",
  'password.show': 'Show password',
  'password.hide': 'Hide password',
  'password.strength.tooShort': 'Too short',
  'password.strength.weak': 'Weak',
  'password.strength.okay': 'Okay',
  'password.strength.strong': 'Strong',
  'password.strength.veryStrong': 'Very strong',
  'password.strength.minHint': 'Use at least {min} characters.',
  'password.strength.longerHint':
    'Longer is stronger — 12 or more characters, or a few unrelated words, work well.',

  // ---- Workspace gate (WorkspaceGate.tsx) ----
  'gate.passwordPlaceholder': 'Password',
  'gate.unlock.title': 'Unlock your workspace',
  'gate.unlock.hint':
    "Enter your password to open this drive's workspace. Everything stays on this drive.",
  'gate.unlock.hint@computer':
    'Enter your password to open the workspace on this computer. Everything stays on this ' +
    'computer.',
  'gate.unlock.submit': 'Unlock',
  'gate.unlock.submitBusy': 'Unlocking…',
  'gate.unlock.workingCopyLost':
    "The workspace's working file on the drive was removed or damaged. Your workspace is kept as " +
    'it was the last time it was locked or the app was closed; changes made since then are lost.',
  'gate.unlock.workingCopyLost@computer':
    "The workspace's working file on this computer was removed or damaged. Your workspace is " +
    'kept as it was the last time it was locked or the app was closed; changes made since then ' +
    'are lost.',
  'gate.unlock.sessionNotClosed':
    'HilbertRaum didn\'t lock your workspace the last time it closed, for example because the drive ' +
    'was removed, the computer lost power or the app was stopped. Your workspace opens as it was ' +
    'when it was last locked; any changes made since then are lost. Next time, quit HilbertRaum ' +
    'before you remove the drive.',
  'gate.unlock.sessionNotClosed@computer':
    "HilbertRaum didn't lock your workspace the last time it closed, for example because the " +
    'computer lost power or the app was stopped. Your workspace opens as it was when it was last ' +
    'locked; any changes made since then are lost. Next time, quit HilbertRaum before you shut ' +
    'down the computer or remove the drive you started it from.',
  'gate.unlock.sessionNotClosedFull':
    'HilbertRaum couldn\'t lock your workspace the last time it closed, because the drive was full. ' +
    'Your workspace opens as it was when it was last locked; any changes made since then are lost. ' +
    'Make sure the drive has free space before you continue: without it, the next lock can\'t save ' +
    'your changes either.',
  'gate.unlock.sessionNotClosedFull@computer':
    "HilbertRaum couldn't lock your workspace the last time it closed, because this computer had " +
    'no free storage space left. Your workspace opens as it was when it was last locked; any ' +
    'changes made since then are lost. Make sure this computer has free space before you ' +
    "continue: without it, the next lock can't save your changes either.",
  // #911: `.enc` was missing at the start, so the working file, the only copy of the workspace, was kept unencrypted
  // as `.recovery`; the next unlock encrypts it again. Nothing is lost.
  'gate.unlock.encryptedFileMissing':
    'The encrypted workspace file was missing from the drive, so HilbertRaum kept the unencrypted ' +
    'copy your last session left. Unlock now to encrypt it again, then find out what removed the ' +
    'file, for example a sync or cleanup tool.',
  'gate.unlock.encryptedFileMissing@computer':
    'The encrypted workspace file was missing from this computer, so HilbertRaum kept the ' +
    'unencrypted copy your last session left. Unlock now to encrypt it again, then find out what ' +
    'removed the file, for example a sync or cleanup tool.',
  'gate.welcome.title': 'Welcome',
  'gate.welcome.intro':
    'This is your private AI workspace. Chat with an AI model and ask questions about your ' +
    'documents — it all runs from this drive.',
  'gate.welcome.intro@computer':
    'This is your private AI workspace. Chat with an AI model and ask questions about your ' +
    'documents — it all runs on this computer.',
  'gate.welcome.stays': 'Everything stays on this drive.',
  'gate.welcome.stays@computer': 'Everything stays on this computer.',
  'gate.welcome.staysRest': 'No internet, no account, no tracking.',
  'gate.welcome.start': 'Get started',
  'gate.finishing.title': 'Setting things up…',
  'gate.finishing.hint':
    "Checking what's already on this drive. The first look at a large AI model file can " +
    'take a few minutes.',
  'gate.finishing.hint@computer':
    "Checking what's already on this computer. The first look at a large AI model file can take " +
    'a few minutes.',
  // Determinate verification bar (replaces the bare spinner once hashing starts): the
  // byte-weighted % is the bar; this label says which model and how many are left.
  'gate.finishing.progress': 'Checking AI model {n} of {m}: {name} — {pct}%',
  'gate.finishing.skip': 'Skip — take me to the app',
  'gate.starter.title': 'One last thing',
  'gate.starter.noModel':
    'No AI model is installed on this drive yet — chat needs one to answer. You can add one ' +
    'now, or any time later from the AI Model screen.',
  'gate.starter.noModel@computer':
    'No AI model is installed on this computer yet — chat needs one to answer. You can add one ' +
    'now, or any time later from the AI Model screen.',
  'gate.starter.optional':
    'Downloading a model is optional and always asks for your confirmation first. Your ' +
    'documents and chats never use the internet either way.',
  'gate.starter.skip': 'Skip for now',
  'gate.starter.addDocuments': 'Add documents',
  'gate.starter.chooseModel': 'Choose your AI model',
  'gate.create.title': 'Create your password',
  'gate.create.hint':
    'This password locks everything in your workspace — documents, chats, and notes — on ' +
    "this drive. It can't be recovered or reset, so pick something you'll remember.",
  'gate.create.hint@computer':
    'This password locks everything in your workspace — documents, chats, and notes — on this ' +
    "computer. It can't be recovered or reset, so pick something you'll remember.",
  'gate.create.plaintextToggle': 'Use a plaintext developer workspace (no encryption)',
  'gate.create.plaintextWarning':
    'Plaintext mode stores your data unencrypted on this drive. Use it only for development.',
  'gate.create.plaintextWarning@computer':
    'Plaintext mode stores your data unencrypted on this computer. Use it only for development.',
  'gate.create.confirmPlaceholder': 'Confirm password',
  'gate.create.back': 'Back',
  'gate.create.submit': 'Create workspace',
  'gate.create.submitBusy': 'Creating…',
  'gate.error.generic': 'Something went wrong. Please try again.',
  // #1024: the gate's card for a back-end start that threw, one text per cause main sends (START_FAILURE_KEYS); each
  // says what helps. `other` is also the fatal screen's text. {code} is the error's code (EPERM, ENOSPC, SQLITE_26).
  'gate.startFailed.notWritable':
    'HilbertRaum can’t write to this drive, so it could not start. Check that the drive isn’t write-protected (some ' +
    'USB sticks and SD cards have a small lock switch) and that you’re allowed to create folders on it, then start ' +
    'the app again.',
  'gate.startFailed.notWritable@computer':
    'HilbertRaum can’t write to its data folder on this computer, so it could not start. Check ' +
    'that you’re allowed to create folders in your user account’s app-data folder, then start ' +
    'the app again.',
  'gate.startFailed.full':
    'The drive is full, so HilbertRaum could not start. Free up some space on the drive, then start the app again.',
  'gate.startFailed.full@computer':
    'This computer has no free storage space left, so HilbertRaum could not start. Free up some ' +
    'space, then start the app again.',
  'gate.startFailed.other':
    'Something stopped HilbertRaum while it was starting. Check that the drive is still connected and that it can be ' +
    'written to, then start the app again.',
  'gate.startFailed.other@computer':
    'Something stopped HilbertRaum while it was starting. Check that this computer has free ' +
    'storage space and that HilbertRaum may write to its data folder, then start the app again.',
  'gate.startFailed.help': 'If this keeps happening, see the troubleshooting guide in the drive’s docs folder.',
  'gate.startFailed.help@computer':
    'If this keeps happening, see the troubleshooting guide in the HilbertRaum documentation.',
  'gate.startFailed.code': 'Error code: {code}',
  // Copies the session's log lines as Diagnostics' Copy does (redacted); the status line reuses diag.copied/copyFailed.
  'gate.startFailed.copyDetails': 'Copy details for support',
  // #1146: where the workspace is, said on the lock and first-run screens. The first two only when the app surely runs
  // from another drive than the one that holds the data; the third on a prepared drive when this computer also holds a
  // workspace (never on a Mac: the way back differs there).
  'gate.place.onComputer':
    'Your workspace is in your user account on this computer, not on the drive you started ' +
    'HilbertRaum from.',
  'gate.place.onComputerNew':
    'Your workspace will be kept in your user account on this computer, not on the drive you ' +
    'started HilbertRaum from.',
  'gate.place.computerAlso':
    'This computer also holds a HilbertRaum workspace of its own. Started from this drive, ' +
    'HilbertRaum opens the drive’s workspace instead. To open the other one, quit HilbertRaum ' +
    'first, then copy the app file to a folder on this computer, for example the desktop, and ' +
    'start it there.',
  // #1146: the question at the first start, where to keep the data (PlaceQuestionCard.tsx). {folder} holds the app file;
  // {system} is "Windows" or "Linux", not translated; {name} is the app file’s right name. Every text here says "drive"
  // and means one: the card shows only when the app was started from another drive.
  'gate.place.title': 'Where should HilbertRaum keep your data?',
  'gate.place.intro':
    'HilbertRaum keeps your chats, your documents and the AI models in one place.',
  'gate.place.drive.detail':
    'In {folder}. HilbertRaum creates its folders and files there. On a USB stick or an external ' +
    'disk, your data then travels with the app to other {system} computers.',
  'gate.place.drive.detailHoldsWorkspace':
    'In {folder}. This folder already holds a HilbertRaum workspace. If you choose it, ' +
    'HilbertRaum opens that workspace.',
  'gate.place.drive.label': 'Next to the app, on this drive',
  'gate.place.drive.off':
    'To keep your data on this drive, put the app file into a new, empty folder on the drive, ' +
    'under the name {name}, and start it there.',
  'gate.place.drive.tooSmall':
    'Too little free space on this drive: {free} is free, and HilbertRaum needs at least ' +
    '{needed}.',
  'gate.place.computer.detail':
    'The drive then holds only the app. Your data stays on this computer and does not travel ' +
    'with the drive.',
  'gate.place.computer.label': 'In my user account on this computer',
  'gate.place.later':
    'You can’t switch later in the app: HilbertRaum doesn’t move data from one place to the ' +
    'other.',
  'gate.place.working': 'Setting up the drive…',
  'gate.place.error.notWritable':
    'HilbertRaum can’t write to {folder}, so it can’t keep your data there. Check that the drive ' +
    'isn’t write-protected (some USB sticks and SD cards have a small lock switch) and that ' +
    'you’re allowed to create folders there, then try again, or choose this computer.',
  'gate.place.error.other': 'The drive could not be set up. Try again, or choose this computer.',
  'gate.place.done.text':
    'The drive is set up. Quit HilbertRaum and start it again the same way. It then keeps your ' +
    'data on this drive.',
  'gate.place.done.quit': 'Quit HilbertRaum',
  'gate.updates.link': 'Updates and help…',
  'gate.updates.title': 'Updates and help',
  'gate.updates.intro': 'You can install an update here without unlocking your workspace.',
  'updates.version.title': 'This version',
  'updates.version.number': 'Version',
  'updates.version.date': 'Date of this version',
  'updates.version.supportUntil': 'Security updates until at least the end of {supportEnd}.',
  'updates.install.title': 'Install an update',
  'updates.install.hint':
    'This version doesn’t look for updates on the internet. You install them from a file.',
  'updates.import.button': 'Install update from a file…',
  'updates.run.checking': 'Checking whether an update can be installed here…',
  'updates.run.choosing': 'Choose the update file in the window that opened.',
  'updates.run.copying': 'Copying the update to this drive and checking it… {pct}%',
  'updates.run.keepWorking': 'You can keep working while this runs.',
  'updates.run.stopping': 'Stopping…',
  'updates.run.committing': 'Finishing…',
  'updates.run.cancelled': 'Cancelled. Nothing was installed.',
  'updates.run.busy':
    'HilbertRaum is still busy with the update files on this drive. Try again in a moment.',
  'updates.run.expired':
    'This confirmation is no longer valid, so nothing was installed. To start again, choose Install ' +
    'update from a file…',
  'updates.run.failed':
    'Installing an update from a file isn’t possible right now. Start HilbertRaum again, then try ' +
    'once more.',
  'updates.drive.sweeping':
    'HilbertRaum is checking the update files on this drive. Until that is finished, an update can’t ' +
    'be installed or removed.',
  'updates.drive.folderNotReal':
    'The updates folder on this drive is not a normal folder (it is a link or a file), so updates ' +
    'can’t be installed here. To change that, rename it in your file manager.',
  'updates.policy.maxVersion':
    'Your organization allows updates on this drive up to version {maxVersion}.',
  'updates.staged.title': 'Prepared update',
  'updates.staged.version': 'Version {version} of HilbertRaum',
  'updates.staged.issued': 'Date of this update: {date}',
  'updates.staged.summaryTitle': 'About this update',
  'updates.staged.discard': 'Don’t install this update',
  'updates.staged.discardHint':
    'This removes the prepared update from this drive. Your update file isn’t changed.',
  'updates.staged.discarded': 'The prepared update was removed from this drive.',
  'updates.offer.ready.text':
    'Version {version} of HilbertRaum is prepared on this drive. To install it, choose Restart and ' +
    'update.',
  'updates.offer.ready.help':
    'Before anything is installed, HilbertRaum checks the prepared update and tells you what happens ' +
    'next. If you don’t want this update, choose Don’t install this update: the prepared update is ' +
    'then removed from this drive, and your update file isn’t changed.',
  'updates.offer.ready.helpNoDiscard':
    'Before anything is installed, HilbertRaum checks the prepared update and tells you what happens ' +
    'next. If you don’t want this update, you can remove it in Settings → Updates (or, before you ' +
    'unlock, under Updates and help): choose Don’t install this update there.',
  'updates.offer.ready.button': 'Restart and update',
  'updates.offer.olderThanDrive.title': 'This drive has a newer version of HilbertRaum',
  'updates.offer.olderThanDrive.text':
    'This drive already has version {version} of HilbertRaum. This copy is the older version ' +
    '{runningVersion}, so it shouldn’t be used with this drive.',
  'updates.offer.olderThanDrive.help':
    'Quit HilbertRaum, then double-click Start HilbertRaum on the drive.',
  'updates.offer.continue.text':
    'An update of this drive was started and isn’t finished yet. To finish it, choose Continue the ' +
    'update.',
  'updates.offer.continue.help':
    'HilbertRaum then closes to finish the update, and opens again by itself. You can also quit ' +
    'HilbertRaum and double-click Start HilbertRaum on the drive: that continues the update too.',
  'updates.offer.continue.button': 'Continue the update',
  'updates.offer.continue.stillFinish':
    'An update was already started on this drive. You can still finish it.',
  'updates.arrive.title': 'How you get updates',
  'updates.arrive.listed':
    'New versions are listed at {address}. If that page can’t be reached, use {releasesAddress}.',
  'updates.arrive.announce':
    'We announce important updates by email. If you didn’t buy this drive directly from us, register ' +
    'at {registration} to be told about security updates. Only an email address is needed.',
  'updates.notice.help': 'What you can do',
  'updates.notice.details': 'Details for support',
  'updates.reminder.dismiss': 'Hide for 6 months',
  'updates.import.notAvailable.text': 'This copy of HilbertRaum can’t install update files.',
  'updates.import.notAvailable.help':
    'To get a newer version, download it from where you got this copy, and use the new download in ' +
    'place of this one.',
  'updates.import.tooNew.text':
    'This update file is too new for version {runningVersion} of HilbertRaum, so it can’t be ' +
    'installed directly.',
  'updates.import.tooNew.help':
    'Install an in-between update first. You can find the right update file for your version at ' +
    '{address}/from/{runningVersion}.',
  'updates.import.damaged.text':
    'This update file is damaged or wasn’t downloaded completely, so nothing was installed. Your ' +
    'workspace is unchanged.',
  'updates.import.damaged.help':
    'Download the update file again. If you copied it from a USB stick or a network folder, copy it ' +
    'again. Then choose Install update from a file…',
  'updates.import.notGenuine.text':
    'This file’s signature is not valid, so HilbertRaum can’t confirm that it is a genuine ' +
    'HilbertRaum update. Nothing was installed. Your workspace is unchanged.',
  'updates.import.notGenuine.help': 'Delete this file, and download the update file from {address}.',
  'updates.import.unknownSigner.text':
    'Version {runningVersion} of HilbertRaum doesn’t recognize the signature of this update file, so ' +
    'the file can’t be installed directly. It may be made for a newer version of HilbertRaum.',
  'updates.import.unknownSigner.help':
    'Install the in-between update first: download the right update file for your version from ' +
    '{address}/from/{runningVersion}. If you’re not sure where this file came from, don’t use it.',
  'updates.import.forNewerHilbertRaum.text':
    'This is a HilbertRaum file, but version {runningVersion} of HilbertRaum can’t use it. A newer ' +
    'version may be able to.',
  'updates.import.forNewerHilbertRaum.help':
    'To get a newer version, look for the right update file for your version at ' +
    '{address}/from/{runningVersion}.',
  'updates.import.notAnUpdate.text':
    'This file is not a HilbertRaum update file, so nothing was installed.',
  'updates.import.notAnUpdate.help':
    'Choose the HilbertRaum update file: its name normally starts with HilbertRaum_Update. To try ' +
    'again, choose Install update from a file…',
  'updates.import.wrongChannel.text':
    'This update file isn’t one of the regular HilbertRaum updates (it may be a test version), so it ' +
    'can’t be installed here.',
  'updates.import.wrongChannel.help':
    'Download the regular update file from {address} and install that one.',
  'updates.import.needsInBetween.text':
    'This update can’t be installed directly on version {runningVersion} of HilbertRaum. It needs ' +
    'version {minUpgradeFrom} or newer.',
  'updates.import.needsInBetween.help':
    'Install the in-between update first, then this one. You can find the right update file for your ' +
    'version at {address}/from/{runningVersion}.',
  'updates.import.sameOrOlder.text':
    'This update file contains version {version} of HilbertRaum. That is not newer than what this ' +
    'drive already has, so there is nothing to install. You are using version {runningVersion}.',
  'updates.import.sameOrOlder.help':
    'If you’re looking for a version newer than {runningVersion}, see {address}.',
  'updates.import.aboveMaxVersion.text':
    'Your organization allows updates on this drive only up to version {maxVersion}. This update ' +
    'file contains version {version}, so it can’t be installed.',
  'updates.import.aboveMaxVersion.help':
    'If you need version {version}, ask your IT administrator. Otherwise, install an update up to ' +
    'version {maxVersion}.',
  'updates.import.cantCheckLinuxFloor.text':
    'HilbertRaum couldn’t check what this update needs on Linux, so nothing was installed.',
  'updates.import.cantCheckLinuxFloor.help':
    'Start HilbertRaum again and try once more. If that doesn’t help, look for the right update file ' +
    'for your version at {address}/from/{runningVersion}.',
  'updates.import.osTooOld.text':
    'This update needs {required} or newer. This computer has {installed}, so the update can’t be ' +
    'installed on this computer.',
  'updates.import.osTooOld.help':
    'You can keep using version {runningVersion} of HilbertRaum on this computer. To install the ' +
    'update, this computer’s system has to be updated first. More at {address}/from/{runningVersion}.',
  'updates.import.otherSystemFloor.text':
    'After this update, HilbertRaum on this drive needs at least: {systems}. A computer with an ' +
    'older system can’t start the new version from this drive.',
  'updates.import.otherSystemFloor.help':
    'If you also use this drive on a computer with an older system, update that computer’s system ' +
    'first. If that isn’t possible, it is better not to install this update.',
  'updates.system.win32': 'Windows version {version}',
  'updates.system.darwin': 'macOS {version}',
  'updates.system.linux': 'Linux with glibc {version}',
  'updates.import.issuedInFuture.text':
    'This update file is dated {date}. According to this computer’s date, that is in the future.',
  'updates.import.issuedInFuture.help':
    'Check this computer’s date and time, and correct them in this computer’s settings if they are ' +
    'wrong. The update isn’t refused because of this.',
  'updates.import.oldFile.text':
    'This update file is from {date}. According to this computer’s date, that is more than a year ' +
    'ago, so a newer update may exist.',
  'updates.import.oldFile.help':
    'Look for a newer update file at {address} first. If this is the file you want, choose Use this ' +
    'file anyway. If this computer’s date is wrong, correct it in this computer’s settings.',
  'updates.import.oldFile.confirm': 'Use this file anyway',
  'updates.import.downloadIncomplete.text':
    'This update file is incomplete: the download or the copy stopped before the end. Nothing was ' +
    'installed. Your workspace is unchanged.',
  'updates.import.downloadIncomplete.help':
    'Download the update file again and wait until the download has finished. If you copied it from ' +
    'a USB stick or a network folder, copy it again. Then choose Install update from a file…',
  'updates.import.noHelper.text':
    'This update file doesn’t contain what is needed to install it on this computer’s system, so ' +
    'nothing was installed. It may be the file for another system.',
  'updates.import.noHelper.help':
    'Download the update file for all systems from {address} and choose that one.',
  'updates.import.pathTooLong.text':
    'The HilbertRaum folder is too deep inside other folders on this drive for Windows to install ' +
    'this update. Nothing was installed. Your workspace is unchanged.',
  'updates.import.pathTooLong.help':
    'Quit HilbertRaum. Move the whole HilbertRaum folder, with everything in it, closer to the top ' +
    'of the drive (directly onto the drive is best). Then start HilbertRaum from there and try again.',
  'updates.drive.readOnly.text':
    'HilbertRaum can’t write to this drive, so the update can’t be installed. Your workspace is ' +
    'unchanged.',
  'updates.drive.readOnly.help':
    'Check that the drive isn’t write-protected (some USB sticks and SD cards have a small lock ' +
    'switch) and that you’re allowed to create folders on it, then try again. If this computer ' +
    'doesn’t allow writing to USB drives, use another computer or ask your IT administrator.',
  'updates.import.fileTooBigForDrive.text':
    'This drive can’t store a file as large as this update contains, so the update can’t be ' +
    'installed on it. Nothing was installed. Your workspace is unchanged.',
  'updates.import.fileTooBigForDrive.help':
    'This happens on drives formatted as FAT32, which can’t hold a single file of 4 GB or more. ' +
    'HilbertRaum would have to be set up on a drive formatted as exFAT. Don’t reformat this drive ' +
    'without a copy of everything on it: formatting erases the drive.',
  'updates.import.cantReadFile.text':
    'The update file couldn’t be read, so nothing was installed. Your workspace is unchanged.',
  'updates.import.cantReadFile.help':
    'If the file is on a USB stick or in a network folder, check that it is still connected. If ' +
    'another program may be using the file, close that program. Copying the update file to a folder ' +
    'on this computer first can help. Then choose Install update from a file…',
  'updates.import.cantWriteDrive.text':
    'HilbertRaum couldn’t make changes in the updates folder on this drive. Your workspace is ' +
    'unchanged.',
  'updates.import.cantWriteDrive.help':
    'Check that the drive is still connected and isn’t write-protected, then try again. If this ' +
    'keeps happening, a security program on this computer (an antivirus program, for example) may be ' +
    'blocking changes on the drive: try another computer, or ask your IT administrator.',
  'updates.import.inProgress.text':
    'An update of this drive was started and isn’t finished yet. It has to be finished first.',
  'updates.import.inProgress.help':
    'Choose Continue the update. You can also quit HilbertRaum and double-click Start HilbertRaum on ' +
    'the drive: that continues the update too.',
  'updates.policy.managed.text': 'Updates for this drive are managed by your organization.',
  'updates.policy.managed.help': 'For updates on this drive, ask your IT administrator.',
  'updates.policy.invalid.text':
    'This drive’s policy has an invalid value for updates, so updates can’t be installed here.',
  'updates.policy.invalid.help':
    'Ask your IT administrator to correct the policy. If you manage this drive yourself, correct the ' +
    'updates entry in the file config/policy.json on the drive.',
  'updates.drive.full.text':
    'There isn’t enough free space on this drive for the update. Your workspace is unchanged.',
  'updates.drive.full.sizes':
    'The update needs at least {required} of free space. This drive has {free} free.',
  'updates.drive.full.help':
    'Free up some space on this drive, then try again. Don’t delete the workspace folder: it holds ' +
    'your documents and chats.',
  'updates.drive.syncedFolder.text':
    'The HilbertRaum folder is kept in sync with an online storage service (OneDrive, iCloud or ' +
    'Dropbox, for example), so updates can’t be installed here. Nothing was installed. Your ' +
    'workspace is unchanged.',
  'updates.drive.syncedFolder.help':
    'Quit HilbertRaum. Move the whole HilbertRaum folder, with everything in it, to a USB drive or ' +
    'to a folder on this computer that isn’t synced. Then start HilbertRaum from there and try again.',
  'updates.import.notADrive.text':
    'This copy of HilbertRaum isn’t running from a drive that was set up for HilbertRaum, so it ' +
    'can’t install update files.',
  'updates.import.notADrive.help':
    'If you have such a drive, quit this copy and double-click Start HilbertRaum on the drive, then ' +
    'install the update there. Otherwise, download the new version from ' +
    '{address}/from/{runningVersion} and use it in place of this copy.',
  'updates.import.macCacheCopy.title': 'Start HilbertRaum on the drive',
  'updates.import.macCacheCopy.text':
    'This copy of HilbertRaum was started from this computer, not from your drive, so it can’t open ' +
    'the workspace on your drive. This happens, for example, when HilbertRaum is opened from the ' +
    'Dock instead of from the drive.',
  'updates.import.macCacheCopy.help':
    'Quit HilbertRaum, then double-click Start HilbertRaum on the drive. If you choose a workspace ' +
    'on this computer instead, it is separate from the one on your drive, and nothing on the drive ' +
    'is changed.',
  'updates.import.macCacheCopy.quit': 'Quit HilbertRaum',
  'updates.import.macCacheCopy.useComputer': 'Use a workspace on this computer instead',
  'updates.restart.damagedOnDrive.text':
    'The update that was prepared on this drive is damaged or incomplete, so it can’t be installed. ' +
    'Your workspace is unchanged.',
  'updates.restart.damagedOnDrive.help':
    'If you no longer have the update file, you can download it from {address}. If this keeps ' +
    'happening, a security program on this computer (an antivirus program, for example) may be ' +
    'changing files on the drive: try another computer, or ask your IT administrator. To install the ' +
    'update, use the update file once more: in Settings → Updates, choose Install update from a file…',
  'updates.restart.taskRunning.text.ocr':
    'If you update now, reading the scan stops, and the pages read so far are lost.',
  'updates.restart.taskRunning.text.translation':
    'If you update now, the translation stops, and the part translated so far is lost.',
  'updates.restart.taskRunning.text.several':
    'If you update now, the document tasks that are running or waiting stop, and their work so far ' +
    'is lost.',
  'updates.restart.taskRunning.help':
    'To keep that work, choose Let it finish first. Nothing is changed, and you can start the update ' +
    'again when the task is done.',
  'updates.restart.taskRunning.wait': 'Let it finish first',
  'updates.restart.taskRunning.proceed': 'Update anyway',
  'updates.restart.unsaved.text': 'If you update now, these changes are lost.',
  'updates.restart.unsaved.help':
    'Check that the drive is still connected and has free space, then choose Try again. If you ' +
    'choose Cancel the update, HilbertRaum stays open and nothing is changed; you can start the ' +
    'update again later.',
  'updates.restart.unsaved.cancel': 'Cancel the update',
  'updates.restart.unsaved.proceed': 'Update anyway',
  'updates.restart.checking': 'Checking the prepared update… {pct}%',
  'updates.restart.expired':
    'This confirmation is no longer valid, so nothing was changed. Start the update again.',
  'updates.restart.failed':
    'The update can’t be started right now. Start HilbertRaum again, then try once more.',
  'updates.restart.recheckLead':
    'The prepared update can’t be installed on this computer right now. It stays prepared on this ' +
    'drive.',
  'updates.restart.dialog.title': 'Restart HilbertRaum now?',
  'updates.restart.dialog.text':
    'HilbertRaum closes now to install the update, and then opens again by itself. This can take a ' +
    'few minutes. During that time no HilbertRaum window is open, and nothing on the screen shows ' +
    'that the update is running; that is normal. Don’t unplug the drive until HilbertRaum is open ' +
    'again.',
  'updates.restart.dialog.help':
    'If HilbertRaum hasn’t opened again after that time, double-click Start HilbertRaum on the drive.',
  'updates.restart.dialog.mac':
    'On a Mac, a Terminal window opens the first time the new version starts, and unpacks it. Leave ' +
    'that window open.',
  'updates.restart.dialog.notNow': 'Not now',
  'updates.restart.notDriveApp.text':
    'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t ' +
    'install the update. Nothing was changed.',
  'updates.restart.notDriveApp.help':
    'Quit this copy, then double-click Start HilbertRaum on the drive and install the update there.',
  'updates.goBack.title': 'Previous version',
  'updates.goBack.text':
    'Version {version} of HilbertRaum is still on this drive. If version {runningVersion} doesn’t ' +
    'work as it should, you can go back to version {version}.',
  'updates.goBack.button': 'Go back to version {version}',
  'updates.goBack.checking': 'Checking whether HilbertRaum can go back here…',
  'updates.goBack.busy': 'HilbertRaum is still busy with files on this drive. Try again in a moment.',
  'updates.goBack.expired':
    'This confirmation is no longer valid, so nothing was changed. Start going back again.',
  'updates.goBack.failed':
    'HilbertRaum can’t go back right now. Start HilbertRaum again, then try once more.',
  'updates.goBack.dialog.title': 'Go back to version {version}?',
  'updates.goBack.dialog.text':
    'HilbertRaum closes now to go back to the previous version, and then opens again by itself. This ' +
    'can take a few minutes. During that time no HilbertRaum window is open, and nothing on the ' +
    'screen shows that this is running; that is normal. Don’t unplug the drive until HilbertRaum is ' +
    'open again.',
  'updates.goBack.dialog.kept':
    'Only HilbertRaum itself and its own files on the drive (its guides and its list of models, for ' +
    'example) go back to version {version}. If you changed one of those files, it stays as it is. ' +
    'Your workspace with your documents and chats stays on the drive unchanged, and so do your ' +
    'models and the AI engine.',
  'updates.goBack.dialog.cost':
    'Going back applies to the whole drive: every system on it (Windows, Mac, Linux) then has ' +
    'version {version}. The new features of version {runningVersion} are then no longer there. Your ' +
    'models stay on the drive, but a model that only version {runningVersion} can use can’t be used. ' +
    'To install version {runningVersion} again later, you need its update file.',
  'updates.goBack.dialog.mac':
    'On a Mac, a Terminal window may open the first time the previous version starts again, and ' +
    'unpack it. Leave that window open.',
  'updates.goBack.taskRunning.text.ocr':
    'If you go back to version {version} now, reading the scan stops, and the pages read so far are ' +
    'lost.',
  'updates.goBack.taskRunning.text.translation':
    'If you go back to version {version} now, the translation stops, and the part translated so far ' +
    'is lost.',
  'updates.goBack.taskRunning.text.several':
    'If you go back to version {version} now, the document tasks that are running or waiting stop, ' +
    'and their work so far is lost.',
  'updates.goBack.taskRunning.help':
    'To keep that work, choose Let it finish first. Nothing is changed, and you can go back to the ' +
    'previous version when the task is done.',
  'updates.goBack.proceed': 'Go back anyway',
  'updates.goBack.unsaved.text': 'If you go back to version {version} now, these changes are lost.',
  'updates.goBack.unsaved.help':
    'Check that the drive is still connected and has free space, then choose Try again. If you ' +
    'choose Not now, HilbertRaum stays open and nothing is changed; you can go back to the previous ' +
    'version later.',
  'updates.goBack.refusedLead':
    'HilbertRaum can’t go back to version {version} right now. You keep using version ' +
    '{runningVersion}.',
  'updates.goBack.notDriveApp.text':
    'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t ' +
    'go back to version {version}. Nothing was changed.',
  'updates.goBack.notDriveApp.help':
    'Quit this copy, then double-click Start HilbertRaum on the drive and go back to the previous ' +
    'version from there.',
  'updates.goBack.blocked.text':
    'Going back to version {version} couldn’t start on this computer. A security program on this ' +
    'computer (an antivirus program, for example) may be blocking it. Your workspace is unchanged.',
  'updates.goBack.blocked.help':
    'You can try again on this computer, up to three times in all. After that, restart this computer ' +
    'and start HilbertRaum from the drive to try once more. If going back still can’t start, use ' +
    'this drive on another computer: start HilbertRaum from the drive there and go back to the ' +
    'previous version there. Or ask your IT administrator.',
  'updates.goBack.ioError.text':
    'Going back to version {version} couldn’t be finished, because files on this drive couldn’t be ' +
    'changed. You are using version {runningVersion}. Your workspace is unchanged.',
  'updates.goBack.ioError.help':
    'Check that the drive is still connected, isn’t write-protected and has free space. If this ' +
    'keeps happening, a security program on this computer (an antivirus program, for example) may be ' +
    'blocking changes on the drive: try another computer, or ask your IT administrator. To try ' +
    'again, go back to version {version} once more: in Settings → Updates (or, before you unlock, ' +
    'under Updates and help).',
  'updates.goBack.timeout.text':
    'Going back to version {version} isn’t finished yet, because HilbertRaum didn’t close in time. ' +
    'Your workspace is unchanged.',
  'updates.goBack.timeout.help':
    'To finish going back, choose Continue going back to version {version}. If you can’t see that ' +
    'button, close this message first. If that doesn’t help, restart this computer, then ' +
    'double-click Start HilbertRaum on the drive: that continues it too.',
  'updates.goBack.synced.text':
    'The HilbertRaum folder is kept in sync with an online storage service (OneDrive, iCloud or ' +
    'Dropbox, for example), so HilbertRaum can’t go back to version {version} here. You are using ' +
    'version {runningVersion}. Your workspace is unchanged.',
  'updates.goBack.synced.help':
    'Quit HilbertRaum. Move the whole HilbertRaum folder, with everything in it, to a USB drive or ' +
    'to a folder on this computer that isn’t synced. Then start HilbertRaum from there and try again.',
  'updates.goBack.continue.text':
    'Going back to version {version} was started on this drive and isn’t finished yet. To finish it, ' +
    'choose Continue going back to version {version}.',
  'updates.goBack.continue.help':
    'HilbertRaum then closes to finish going back, and opens again by itself. You can also quit ' +
    'HilbertRaum and double-click Start HilbertRaum on the drive: that continues it too.',
  'updates.goBack.continue.button': 'Continue going back to version {version}',
  'updates.goBack.continue.dialog.title': 'Continue going back now?',
  'updates.goBack.blocked.textNoVersion':
    'Going back to the previous version couldn’t start on this computer. A security program on this ' +
    'computer (an antivirus program, for example) may be blocking it. Your workspace is unchanged.',
  'updates.goBack.timeout.textNoVersion':
    'Going back to the previous version isn’t finished yet, because HilbertRaum didn’t close in ' +
    'time. Your workspace is unchanged.',
  'updates.goBack.timeout.helpNoVersion':
    'To finish going back, choose Continue going back. If you can’t see that button, close this ' +
    'message first. If that doesn’t help, restart this computer, then double-click Start HilbertRaum ' +
    'on the drive: that continues it too.',
  'updates.goBack.continue.textNoVersion':
    'Going back to the previous version was started on this drive and isn’t finished yet. To finish ' +
    'it, choose Continue going back.',
  'updates.goBack.continue.buttonNoVersion': 'Continue going back',
  'updates.goBack.inProgress.helpNoVersion':
    'Choose Continue going back. You can also quit HilbertRaum and double-click Start HilbertRaum on ' +
    'the drive: that continues it too.',
  'updates.goBack.inProgress.text':
    'Going back to the previous version was started on this drive and isn’t finished yet. It has to ' +
    'be finished first.',
  'updates.goBack.inProgress.help':
    'Choose Continue going back to version {version}. You can also quit HilbertRaum and double-click ' +
    'Start HilbertRaum on the drive: that continues it too.',
  'updates.goBack.continue.stillFinish':
    'Going back to the previous version was already started on this drive. You can still finish it.',
  'updates.outcome.helperBlocked.text':
    'The update couldn’t start on this computer. A security program on this computer (an antivirus ' +
    'program, for example) may be blocking it. Your workspace is unchanged.',
  'updates.outcome.helperBlocked.help':
    'You can try again on this computer, up to three times in all. After that, restart this computer ' +
    'and start HilbertRaum from the drive to try once more. If the update still can’t start, use ' +
    'this drive on another computer: start HilbertRaum from the drive there and finish the update. ' +
    'Or ask your IT administrator to allow HilbertRaum to install its updates on this computer.',
  'updates.outcome.helperBlocked.retry': 'Try again on this computer',
  'updates.outcome.ioError.text':
    'The update couldn’t be finished, because files on this drive couldn’t be changed during the ' +
    'update. You are using version {runningVersion}. Your workspace is unchanged.',
  'updates.outcome.ioError.help':
    'Check that the drive is still connected, isn’t write-protected and has free space. If this ' +
    'keeps happening, a security program on this computer (an antivirus program, for example) may be ' +
    'blocking changes on the drive: try another computer, or ask your IT administrator. To try ' +
    'again, use the update file once more: in Settings → Updates (or, before you unlock, under ' +
    'Updates and help), choose Install update from a file…',
  'updates.outcome.timeout.text':
    'The update isn’t finished yet, because HilbertRaum didn’t close in time. Your workspace is ' +
    'unchanged.',
  'updates.outcome.timeout.help':
    'To finish the update, choose Continue the update. If you can’t see that button, close this ' +
    'message first. If that doesn’t help, restart this computer, then double-click Start HilbertRaum ' +
    'on the drive: that continues the update too.',
  'updates.outcome.fallback.text':
    'Version {version} of HilbertRaum didn’t start properly, so HilbertRaum is back on version ' +
    '{runningVersion}. Your workspace is unchanged.',
  'updates.outcome.fallback.help':
    'You can try again: choose Try again and pick the update file once more. If the new version ' +
    'doesn’t start then either, the computer’s security settings may be stopping it: try another ' +
    'computer, or ask your IT administrator.',
  'updates.outcome.fallback.retry': 'Try again',
  'updates.outcome.fallbackAgain.text':
    'Once more, version {version} of HilbertRaum didn’t start properly, so HilbertRaum is back on ' +
    'version {runningVersion}. Your workspace is unchanged.',
  'updates.outcome.fallbackAgain.help':
    'The computer’s security settings may be stopping the new version. Ask your IT administrator to ' +
    'allow HilbertRaum on the computer, or install the update from its update file on another ' +
    'computer. Keep in mind: after the update, HilbertRaum starts from this drive only on computers ' +
    'that allow the new version.',
  'updates.outcome.blocked.text':
    'The security settings of the computer stopped version {version} of HilbertRaum from starting. ' +
    'You are using version {runningVersion}. Your workspace is unchanged.',
  'updates.outcome.blocked.help':
    'Ask your IT administrator to allow HilbertRaum on the computer, or install the update from its ' +
    'update file on another computer. Keep in mind: after the update, HilbertRaum starts from this ' +
    'drive only on computers that allow the new version.',
  'updates.outcome.restored.text':
    'The files of version {version} of HilbertRaum were missing from this drive, so version ' +
    '{runningVersion} was started instead.',
  'updates.outcome.restored.help':
    'A security program on a computer (an antivirus program, for example) may have removed the ' +
    'files. If you no longer have the update file, you can download it from {address}. To install ' +
    'version {version} again, use the update file once more: in Settings → Updates (or, before you ' +
    'unlock, under Updates and help), choose Install update from a file…',
  'updates.outcome.incomplete.text':
    'Version {version} of HilbertRaum wasn’t installed, because the prepared update was incomplete: ' +
    'it didn’t contain HilbertRaum for every system on this drive (Windows, Mac, Linux), or one of ' +
    'its files was missing or damaged on the drive. Your workspace is unchanged.',
  'updates.outcome.incomplete.help':
    'Install the update from its update file once more. Use the update file for all systems: if ' +
    'yours is for one system only, download the right one from {address} first. Then, in Settings → ' +
    'Updates (or, before you unlock, under Updates and help), choose Install update from a file…',
  'updates.outcome.wentBack.text': 'HilbertRaum is back on version {runningVersion}, as you chose.',
  'updates.outcome.wentBack.help':
    'To install version {version} again later, use its update file: in Settings → Updates (or, ' +
    'before you unlock, under Updates and help), choose Install update from a file…',
  'updates.outcome.unknownResult.text':
    'The last update attempt on this drive ended in a way this version of HilbertRaum doesn’t know ' +
    '({code}).',
  'updates.outcome.unknownResult.help':
    'This result was probably written by a newer version of HilbertRaum, and version ' +
    '{runningVersion} can’t explain it. To install a newer version, use its update file: in Settings ' +
    '→ Updates (or, before you unlock, under Updates and help), choose Install update from a file…',
  'updates.outcome.updated.text': 'HilbertRaum was updated to version {version}.',
  'updates.outcome.updated.help':
    'You don’t need to do anything. The update applies to the whole drive: every system on it ' +
    '(Windows, Mac, Linux) now has version {version}. The first start on a computer can take a ' +
    'little longer than usual.',
  'updates.outcome.updated.helpWithNews':
    'The update applies to the whole drive: every system on it (Windows, Mac, Linux) now has version ' +
    '{version}. The first start on a computer can take a little longer than usual. After you dismiss ' +
    'this message, you can still start the downloads named here on the AI Model screen.',
  'updates.engine.text': 'This update also brings a new AI engine.',
  'updates.engine.how':
    'HilbertRaum can download it once, which needs internet access, or you can install it from a ' +
    'file. Until then, HilbertRaum keeps working with the current engine.',
  'updates.engine.interrupted':
    'Installing the new AI engine wasn’t finished last time. HilbertRaum removed the unfinished copy ' +
    'and keeps working with the current engine. You can start the installation again.',
  'updates.engine.download': 'Download AI engine',
  'updates.engine.fromFile': 'Install AI engine from a file…',
  'updates.engine.installing': 'Installing the new AI engine… You can keep working.',
  'updates.engine.confirm.note':
    'Your model keeps answering while the new engine is installed. It pauses for a few seconds only ' +
    'when HilbertRaum switches to it.',
  'updates.engine.confirm.perSystem':
    'The engine is installed for the system of this computer only. If this drive also carries ' +
    'HilbertRaum for another system (Windows, Mac, Linux), HilbertRaum offers the engine for that ' +
    'system when you use the drive on such a computer.',
  'updates.engine.confirm.fileHint':
    'Each file you choose is copied onto the drive and checked against its expected checksum before ' +
    'it is used. Your own files are not changed, and no internet access is needed.',
  'updates.engine.confirm.fileHow':
    'On another computer, download the files listed here from the addresses shown, and bring them to ' +
    'this computer as they are. Then choose all of them at once in the window that opens next.',
  'updates.engine.file.copying': 'Copying the AI engine files onto the drive… {pct}%',
  'updates.engine.file.cancel': 'Cancel installation',
  'updates.engine.file.wrongFile.text':
    '{file} is not one of the AI engine files this version of HilbertRaum needs, so nothing was ' +
    'installed. Your files were not changed.',
  'updates.engine.file.wrongFile.textMany':
    'These files are not among the AI engine files this version of HilbertRaum needs, so nothing was ' +
    'installed: {files}. Your files were not changed.',
  'updates.engine.file.wrongFile.help':
    'Download the files again on another computer, from the addresses HilbertRaum lists for the AI ' +
    'engine, and don’t change or unpack them. A file for another version of HilbertRaum or for ' +
    'another system (Windows, Mac, Linux) doesn’t fit. Then choose all of the files at once again.',
  'updates.engine.file.missing':
    'The AI engine wasn’t installed, because these files were missing from your choice: {files}',
  'updates.engine.file.missing.help':
    'Nothing was kept from this try. Choose all of the files listed for the AI engine at once, in ' +
    'the same window.',
  'updates.engine.file.ignored':
    'These files were not used, because they are not among the AI engine files this version of ' +
    'HilbertRaum needs: {files}. Your files were not changed.',
  'updates.engine.file.locked':
    'The AI engine wasn’t installed, because the workspace was locked. Unlock it and try again.',
  'updates.engine.file.alreadyRunning':
    'The AI engine is already being installed. Wait until that has finished.',
  'updates.engine.file.notOffered':
    'There is no AI engine to install right now, so nothing was changed.',
  'updates.engine.file.placeholderHash':
    'This version of HilbertRaum has no checksum for the AI engine files, so a file can’t be checked ' +
    'and the engine can’t be installed from a file.',
  'updates.engine.file.incomplete':
    'The AI engine files were checked, but the engine couldn’t be unpacked from them, so it wasn’t ' +
    'installed. Please try again.',
  'updates.engine.file.fileMissing':
    'A copied AI engine file was no longer on the drive when HilbertRaum went to check it, so the ' +
    'engine wasn’t installed. Check that the drive is still connected, then try again. If this keeps ' +
    'happening, a security program on this computer (an antivirus program, for example) may be ' +
    'removing the file.',
  'updates.engine.file.copy':
    'A file you chose couldn’t be read or couldn’t be copied onto the drive, so the engine wasn’t ' +
    'installed. Your files were not changed. Check that the files can be opened and that the drive ' +
    'is still connected and isn’t write-protected, then try again.',
  'updates.engine.file.install':
    'The AI engine couldn’t be installed, because files on this drive couldn’t be changed. Check ' +
    'that the drive is still connected and isn’t write-protected, then try again.',
  'updates.engine.file.internal':
    'Something went wrong while the AI engine was being installed, so it wasn’t installed. Please ' +
    'try again.',
  // #1118: the same texts for an install of the voice engine alone. An install of both engines keeps the ones above.
  // `alreadyRunning` names no engine: the installation that runs may be another engine's.
  'updates.engine.file.voice.wrongFile.text':
    '{file} is not one of the voice engine files this version of HilbertRaum needs, so nothing was ' +
    'installed. Your files were not changed.',
  'updates.engine.file.voice.wrongFile.textMany':
    'These files are not among the voice engine files this version of HilbertRaum needs, so nothing ' +
    'was installed: {files}. Your files were not changed.',
  'updates.engine.file.voice.wrongFile.help':
    'Download the files again on another computer, from the addresses HilbertRaum lists for the ' +
    'voice engine, and don’t change or unpack them. A file for another version of HilbertRaum or for ' +
    'another system (Windows, Mac, Linux) doesn’t fit. Then choose all of the files at once again.',
  'updates.engine.file.voice.missing':
    'The voice engine wasn’t installed, because these files were missing from your choice: {files}',
  'updates.engine.file.voice.missing.help':
    'Nothing was kept from this try. Choose all of the files listed for the voice engine at once, in ' +
    'the same window.',
  'updates.engine.file.voice.ignored':
    'These files were not used, because they are not among the voice engine files this version of ' +
    'HilbertRaum needs: {files}. Your files were not changed.',
  'updates.engine.file.voice.locked':
    'The voice engine wasn’t installed, because the workspace was locked. Unlock it and try again.',
  'updates.engine.file.voice.alreadyRunning':
    'An installation is already running. Wait until it has finished, then try again.',
  'updates.engine.file.voice.busy':
    'The voice engine is in use right now (for an import or a dictation, for example). Try the ' +
    'installation again when it has finished.',
  'updates.engine.file.voice.notOffered':
    'There is no voice engine to install right now, so nothing was changed.',
  'updates.engine.file.voice.placeholderHash':
    'This version of HilbertRaum has no checksum for the voice engine files, so a file can’t be ' +
    'checked and the engine can’t be installed from a file.',
  'updates.engine.file.voice.incomplete':
    'The voice engine files were checked, but the engine couldn’t be unpacked from them, so it ' +
    'wasn’t installed. Please try again.',
  'updates.engine.file.voice.fileMissing':
    'A copied voice engine file was no longer on the drive when HilbertRaum went to check it, so the ' +
    'engine wasn’t installed. Check that the drive is still connected, then try again. If this keeps ' +
    'happening, a security program on this computer (an antivirus program, for example) may be ' +
    'removing the file.',
  'updates.engine.file.voice.install':
    'The voice engine couldn’t be installed, because files on this drive couldn’t be changed. Check ' +
    'that the drive is still connected and isn’t write-protected, then try again.',
  'updates.engine.file.voice.internal':
    'Something went wrong while the voice engine was being installed, so it wasn’t installed. Please ' +
    'try again.',
  // #1118: the running lines and the button for the voice engine alone. Not under `updates.engine.file.voice`, whose
  // texts are the lawyer's to read (SECURITY_TEXT, tests/helpers/i18n-review-export.ts).
  'updates.engine.voice.installing': 'Installing the new voice engine… You can keep working.',
  'updates.engine.voice.copying': 'Copying the voice engine files onto the drive… {pct}%',
  'updates.engine.voice.fromFile': 'Install voice engine from a file…',
  'updates.after.newModels.title.one': '{count} new model is available',
  'updates.after.newModels.title.other': '{count} new models are available',
  'updates.after.newModels.item': '{name} ({size})',
  'updates.after.newModels.how':
    'You’ll find them on the AI Model screen under Browse models, where you can download them.',
  'updates.after.newModels.needsInternet': 'Downloading a model needs internet access.',
  'updates.after.models.title': 'Changes to your models',
  'updates.after.models.redownload':
    '{name} must be downloaded again after the update ({size}, needs internet access).',
  'updates.after.models.redownloadNoSize':
    '{name} must be downloaded again after the update (needs internet access).',
  'updates.after.models.redownloadHint':
    'A model that must be downloaded again needs other files in this version of HilbertRaum ' +
    'than the ones on this drive, and can’t be used until they are downloaded. You can download ' +
    'them on the AI Model screen: at the model under Installed or, if it isn’t listed there, ' +
    'under Browse models.',
  'updates.after.models.withdrawn':
    '{name} is no longer available for download. The copy on this drive keeps working.',
  'updates.after.models.shadowed':
    'HilbertRaum now includes a model with the same ID as your own model definition {id}, and uses ' +
    'its own. To keep using yours, save it under a different ID.',
  'updates.outcome.appDamaged.text':
    'HilbertRaum for {systems} on this drive is damaged or incomplete.',
  'updates.outcome.appDamaged.help':
    'To repair it, go back to version {version} in Settings → Updates, then install version ' +
    '{runningVersion} again from its update file. If you no longer have that file, you can download ' +
    'it from {address}.',
  'updates.outcome.appDamaged.helpNoGoBack':
    'HilbertRaum can’t repair this from here. A security program on this computer (an antivirus ' +
    'program, for example) may be changing files on the drive: try another computer, or ask your IT ' +
    'administrator.',
  'updates.lastAttempt.label': 'Last update attempt',
  'updates.lastAttempt.applied': 'Version {version} was installed.',
  'updates.lastAttempt.fallback': 'Version {version} didn’t start properly.',
  'updates.lastAttempt.wentBack':
    'HilbertRaum went back from version {version} to the previous version.',
  'updates.lastAttempt.incomplete':
    'Version {version} wasn’t installed: the prepared update was incomplete.',
  'updates.lastAttempt.timeout': 'The update (version {version}) isn’t finished yet.',
  'updates.lastAttempt.ioError':
    'The update (version {version}) couldn’t be finished: files on the drive couldn’t be changed.',
  'updates.lastAttempt.syncedFolder':
    'Version {version} wasn’t installed: the HilbertRaum folder was kept in sync with an online ' +
    'storage service.',
  'updates.lastAttempt.helperBlocked': 'The update (version {version}) couldn’t start.',
  'updates.lastAttempt.blocked':
    'A computer’s security settings stopped version {version} from starting.',
  'updates.lastAttempt.restored':
    'The files of version {version} were missing from the drive, and the previous version was ' +
    'started.',
  'updates.lastAttempt.unknown':
    'Version {version}: a result this version of HilbertRaum doesn’t know ({code}).',
  'updates.lastAttempt.goBackBlocked':
    'Going back from version {runningVersion} to the previous version couldn’t start.',
  'updates.lastAttempt.goBackIoError':
    'Going back from version {runningVersion} to the previous version couldn’t be finished: files on ' +
    'the drive couldn’t be changed.',
  'updates.lastAttempt.goBackTimeout':
    'Going back from version {runningVersion} to the previous version isn’t finished yet.',
  'updates.lastAttempt.goBackSynced':
    'HilbertRaum didn’t go back from version {runningVersion} to the previous version: the ' +
    'HilbertRaum folder was kept in sync with an online storage service.',
  'updates.lastAttempt.none': 'None',
  'updates.reminder.age.text.one':
    'According to this computer’s date, this version of HilbertRaum is {count} month old. Newer ' +
    'versions, if there are any, are listed at {address}/from/{runningVersion}.',
  'updates.reminder.age.text.other':
    'According to this computer’s date, this version of HilbertRaum is {count} months old. Newer ' +
    'versions, if there are any, are listed at {address}/from/{runningVersion}.',
  'updates.reminder.age.help':
    'Open that address in a browser, on any device, and look for a version newer than yours ' +
    '({runningVersion}). If there is one, follow the steps on that page. If this computer’s date is ' +
    'wrong, correct it in this computer’s settings.',
  'updates.reminder.supportEnded.text':
    'According to this computer’s date, the support period stated at purchase has ended: it ran ' +
    'until the end of {supportEnd}. HilbertRaum keeps working as it is. Newer versions, if there are ' +
    'any, are listed at {address}/from/{runningVersion}.',
  'updates.reminder.supportEnded.help':
    'Open that address in a browser, on any device, and look for a version newer than yours ' +
    '({runningVersion}). If this computer’s date is wrong, correct it in this computer’s settings. ' +
    'If there is a newer version, download its update file, then in Settings → Updates choose ' +
    'Install update from a file…',
  'updates.reminder.supportEndedLongAgo.text.one':
    'According to this computer’s date ({today}), this version of HilbertRaum is {count} year old, ' +
    'and the support period stated at purchase has ended: it ran until the end of {supportEnd}. If ' +
    'the date is wrong, correct it in this computer’s settings. HilbertRaum keeps working as it is. ' +
    'Newer versions, if there are any, are listed at {address}/from/{runningVersion}.',
  'updates.reminder.supportEndedLongAgo.text.other':
    'According to this computer’s date ({today}), this version of HilbertRaum is {count} years old, ' +
    'and the support period stated at purchase has ended: it ran until the end of {supportEnd}. If ' +
    'the date is wrong, correct it in this computer’s settings. HilbertRaum keeps working as it is. ' +
    'Newer versions, if there are any, are listed at {address}/from/{runningVersion}.',
  'updates.reminder.supportEndedLongAgo.help':
    'Open that address in a browser, on any device, and look for a version newer than yours ' +
    '({runningVersion}). If there is one, download its update file. Then, in Settings → Updates, ' +
    'choose Install update from a file…',
  'updates.policy.unreadable.text':
    'This drive’s policy file (config/policy.json) is missing or can’t be read. Updates can still be ' +
    'installed.',
  'updates.policy.unreadable.help':
    'If your organization manages this drive, tell your IT administrator: a rule that limits updates ' +
    'may no longer apply. If nobody manages this drive for you, you can keep using it as it is.',
  'updates.notice.reference': 'Reference: {code}',
  'updates.notice.moreHelp':
    'More help: {address}. If that page can’t be reached, use {releasesAddress}.',
  // Linux only, under each help that says "double-click Start HilbertRaum" (update-messages.ts `startFileNote`). The
  // menu entry is GNOME Files' own label in each language (nautilus' "Run as a Program"), never a translation of ours.
  'updates.notice.linuxStartFile':
    'On Linux, Start HilbertRaum is the file start-hilbertraum.sh on the drive. If a double-click only ' +
    'opens it in a text editor, right-click it and choose Run as a Program. A Terminal window then ' +
    'opens as well: leave it open while HilbertRaum runs.',
  'updates.support.copy': 'Copy update details for support',
  'updates.support.what':
    'The details are plain text in English: the reference of the message you copy them from, if any; ' +
    'the versions of HilbertRaum and of this computer’s system; the HilbertRaum versions on this ' +
    'drive and the state of its Start HilbertRaum files; the end of this drive’s support period and ' +
    'its policy for updates; whether an update is prepared or unfinished, and how the last update ' +
    'attempts ended; this drive’s free space and whether it can be written to; and the last lines of ' +
    'the update log (starts, unlock attempts and update steps, with their times). The log lines and ' +
    'the results come from files on this drive. What this version of HilbertRaum itself writes, ' +
    'there and in the rest of the details, contains no file paths, no user or computer name, and ' +
    'none of your documents, chats or passwords. Another program or a person may have written into ' +
    'those files too: HilbertRaum removes the user names and folders of this computer that it ' +
    'recognizes from their lines, as well as it can, but parts of a path, a file name or a name can ' +
    'remain.',
  'updates.support.what@computer':
    'The details are plain text in English: the reference of the message you copy them from, if ' +
    'any, and the versions of HilbertRaum and of this computer’s system. They contain no file ' +
    'paths, no user or computer name, and none of your documents, chats or passwords.',
  'updates.support.contact': 'Paste them into a message to support: {contact}',

  // ---- Main-process strings (Phase 41, i18n record §3.3 two-rule boundary) --------------
  //
  // PERSIST-CANONICAL set (D-L4): these English values are what gets WRITTEN to the DB
  // (documents.error_message, messages.content) or to settings.lastBenchmark.warnings —
  // always via an explicit t('en', …) at the persist site — and the renderer translates
  // them at display time through the exact-match display map
  // (renderer/lib/displayMap.ts). Editing one of these values breaks the match for
  // already-persisted rows (and 'main.ingest.pdfScanDetected' additionally carries the
  // scanDetected exact-match contract) — treat them as part of the data contract.
  'main.ingest.pdfScanDetected': 'This PDF looks like a scan — it has no readable text yet.',
  'main.ingest.audioNeedsTranscriber':
    'Audio import needs the transcription model — download it on the AI Model screen.',
  // #527: the other three reasons a transcriber is missing (persist-canonical like the above).
  'main.ingest.audioNeedsEngine':
    'Audio import needs the voice engine — install it on the AI Model screen.',
  'main.ingest.audioNeedsModelAndEngine':
    'Audio import needs the transcription model and the voice engine — add both on the AI Model screen.',
  'main.ingest.audioEngineUnsupported':
    'Audio import is not available on this operating system yet: the app cannot install the voice engine it needs here.',
  'main.ingest.audioUnreadable':
    'This audio file could not be read. Convert it to WAV or MP3 and import it again.',
  'main.ingest.audioTranscriptionFailed':
    'The recording could not be transcribed. Re-index this document to try again.',
  // #530: persist-canonical (display-mapped) — never the loader's raw line, which holds the drive path.
  'main.ingest.engineCannotRun': "The AI engine can't run on this computer, so this document could not be indexed. The AI Model screen says what to do — then try again.",
  'main.ingest.engineLibraryMissing': "The AI engine can't run on this computer because the system library {library} is missing. The AI Model screen says how to fix it — then try again.",
  'main.ingest.voiceEngineCannotRun': "The voice engine can't run on this computer, so this recording could not be transcribed. The AI Model screen says what to do — then re-index this document.",
  // #869: persist-canonical (display-mapped) — the pinned whisper-cli cannot read the model's
  // path on a Windows command line; refused before it starts. No path in it. Imports run without
  // VAD, so only the transcription model can be refused here; the dictation key covers both.
  'main.ingest.voiceModelPathUnsupported':
    'On Windows, the voice engine cannot open the transcription model because a folder or file name ' +
    'in the model’s path contains an umlaut, an accent or another non-ASCII character. Store the ' +
    'model under a path without such characters and update its entry in the model’s manifest, then ' +
    're-index this document.',
  // #634 (design-guidelines §11.23): the search model (the E5 embedder) failed. Chosen by the error's
  // kind, never its text: a start failure's text names the weight file by absolute path. A lock or
  // quit that cut the embed off stores `main.ingest.interrupted` instead.
  'main.ingest.searchModelTimeout':
    'The search model did not respond in time, so this document could not be indexed. Try again.',
  'main.ingest.searchModelCannotStart':
    'The search model could not start, so this document could not be indexed. On the AI Model ' +
    'screen, choose Check all model files — then try again.',
  'main.ingest.searchModelFailed':
    'The search model ran into a problem, so this document could not be indexed. Try again.',
  'main.ingest.imageNeedsOcr':
    'Photo import needs the text-recognition (OCR) files, which are not on this drive.',
  'main.ingest.imageNeedsOcr@computer':
    'Photo import needs the text-recognition (OCR) files, which are not installed.',
  'main.ingest.imageNoText':
    'No readable text was found in this photo. Try a sharper, closer picture of the page.',
  'main.ingest.imageOcrFailed': "This photo couldn't be read. Re-index it to try again.",
  // The OCR files are there but the recognizer could not start: a gap in the app or a damaged
  // language file, so the text names no cause (#232, #1137).
  'main.ingest.imageOcrUnavailable':
    'Text recognition (OCR) could not start, so this photo was stored without readable text. ' +
    'Try again once OCR is available.',
  'main.ingest.sourceMissing': 'Source file not found on disk.',
  'main.ingest.interrupted': 'Ingestion was interrupted before it finished. Re-index to try again.',
  'main.ingest.fileTooLarge':
    'This file is too large to import safely. Split it into smaller files and try again.',
  'main.ingest.tooManyChunks':
    'This document is too large to fully index. Split it into smaller files and import the parts.',
  'main.ingest.parseTimeout':
    'This file took too long to process and was skipped. It may be damaged or extremely large.',
  // Interpolated persist-canonical (the offending extension is part of the value), so this
  // is NOT in the exact-match DISPLAY_MAP_KEYS set — the renderer display map reverse-matches
  // it via a template-derived regex (renderer/lib/displayMap.ts) and re-interpolates {ext} in
  // the target language. Friendly + calm per §7; lists the formats the user can actually use.
  'main.ingest.unsupportedType':
    "This file type isn't supported ({ext}). Try TXT, PDF, DOCX, CSV, or a supported audio format.",
  'main.rag.noContext':
    "I couldn't find this in your documents. Try rephrasing your question, or check which " +
    "documents you're asking about.",
  'main.rag.reindexNeeded':
    'Your documents need a quick re-index before they can be searched — they were indexed ' +
    'with a different search model. Open the Documents screen and choose Re-index.',
  'main.chat.docTaskBusy':
    'A document task is running. You can cancel it, or wait for it to finish before chatting.',
  // Default conversation title — persisted into conversations.title AND exact-matched by
  // maybeSetTitleFromFirstMessage (the first-message title rewrite), so it is part of the
  // data contract like the rest of this section.
  'main.chat.defaultTitle': 'New chat',
  // EP-1 Phase 1: fallback review title — persisted into evidence_reviews.title when a
  // conversation title trims empty (evidence-pack/snapshot.ts), display-map translated.
  'main.evidenceReviews.defaultTitle': 'Evidence review',
  'main.benchmark.warnTiny':
    'This device is best suited for the smallest, quickest model. Larger models may run slowly.',
  'main.benchmark.warnUnknown':
    'We could not fully detect this hardware, so we picked a safe, lightweight model. ' +
    'You can try a larger model any time.',
  'main.benchmark.warnDriveProbe':
    'Drive speed could not be measured, so the recommendation uses RAM and CPU only.',
  'main.benchmark.warnSlowDrive':
    'This drive is on the slower side. Models will still work, but loading them may take longer.',
  'main.benchmark.warnSlowDrive@computer':
    'This computer’s storage is on the slower side. Models will still work, but loading them ' +
    'may take longer.',
  // #185: the speed measurement was DISCARDED because a chat answer or a document task
  // started using the model while it ran — a contended reading is a slow reading, and a slow
  // reading steps the profile (and the recommendation) down. Persist-canonical: it is stored
  // in settings.lastBenchmark.warnings like its siblings above, so it is display-map matched.
  'main.benchmark.warnSpeedSkipped':
    'Text-generation speed was not measured this time, because the model was busy with ' +
    'something else. The profile below uses RAM, CPU and drive speed only — run the ' +
    'benchmark again when nothing else is using the model for a full reading.',
  // Interpolated persist-canonical (#110): carries the measured effective read speed, so the
  // display map reverse-matches it via a template regex (INTERPOLATED_MAP_KEYS), not exact match.
  // Names the consequence (model starts) rather than a generic slow-drive line.
  'main.benchmark.warnSlowRead':
    'Reading from this drive measured about {mbps} MB/s. Starting a model reads its whole ' +
    'file at that speed, so model starts will be slow on this drive.',
  'main.benchmark.warnSlowRead@computer':
    'Reading from this computer’s storage measured about {mbps} MB/s. Starting a model reads ' +
    'its whole file at that speed, so model starts will be slow.',
  // Interpolated persist-canonical (issue #52): carries the measured model's id, so the display
  // map reverse-matches it via a template regex (INTERPOLATED_MAP_KEYS), not exact match.
  'main.benchmark.warnVeryLowTokens':
    'Text generation was very slow with the loaded model ({model}), so the assigned profile ' +
    'was stepped down one level. If that model is larger than the recommended one, start the ' +
    'recommended model and run the benchmark again.',
  // Interpolated persist-canonical (issue #95, model-benchmarks §6.5): carries the measured
  // figure AND the measured model's id, so the display map reverse-matches it via a
  // two-parameter template regex (INTERPOLATED_MAP_KEYS), not exact match.
  'main.benchmark.warnRecommendationLowered':
    'Text generation measured about {tps} tokens per second with the loaded model ({model}), ' +
    'so the recommended model was moved down one size tier to keep answers quick on this ' +
    'computer.',

  // EMISSION set (D-L5): ephemeral strings localized at the emission site via tMain()
  // — IPC throws, runtime notices, preflight problems, task-status errors, dialog
  // titles. These never reach the DB.
  // The benchmark's lock refusals (registerBenchmarkIpc.ts, thrown via tMain) — never persisted
  // and never display-mapped, unlike the `main.benchmark.warn*` set just above.
  'main.benchmark.locked': 'Workspace is locked. Unlock it to run the benchmark.',
  // PR #303 audit A-D2: the late-write guard's refusal — the legs finished, but the workspace
  // was locked (or locked and re-opened) meanwhile, so nothing was written. One message for both.
  'main.benchmark.lockedDuringRun':
    'The workspace was locked while the benchmark ran, so the result was not saved. Run the ' +
    'benchmark again.',
  // #236: the native confirmation before an http(s) link from an answer or a model manifest
  // opens in the OS browser — the site on its own line, the URL (cut past 200 characters,
  // marked), Cancel as the default.
  'main.dialog.openLink.title': 'Open this link in your browser?',
  'main.dialog.openLink.message': 'Open this link in your browser?',
  'main.dialog.openLink.site': 'Site: {site}',
  // Non-inflecting count form (reads the same at 1) — on the i18n test's reviewed list.
  'main.dialog.openLink.truncated': 'The link is shortened here — characters not shown: {hidden}.',
  'main.dialog.openLink.credentials':
    'The address carries a username — the site it actually opens is the one on the Site line.',
  'main.dialog.openLink.hint':
    'This link comes from an answer or a model manifest, not from HilbertRaum. Your browser ' +
    'will connect to this site.',
  'main.dialog.openLink.open': 'Open',
  'main.dialog.openLink.cancel': 'Cancel',
  // #888: the native dialog when closing or quitting finds a review change it could not save (a full
  // or failing drive). Buttons in order: Try again (the default), Keep open (Esc), Close anyway.
  'main.dialog.unsavedReview.title': 'Some review changes could not be saved.',
  'main.dialog.unsavedReview.message': 'Some review changes could not be saved.',
  'main.dialog.unsavedReview.detail':
    'If you close now, they are lost. Check that the drive is still connected and has free space, ' +
    'then try again.',
  'main.dialog.unsavedReview.detail@computer':
    'If you close now, they are lost. Check that this computer has free storage space, then try ' +
    'again.',
  'main.dialog.unsavedReview.tryAgain': 'Try again',
  'main.dialog.unsavedReview.keepOpen': 'Keep open',
  'main.dialog.unsavedReview.closeAnyway': 'Close anyway',
  // #935: the native dialog when a window close that quits the app (Windows, Linux) would stop an
  // OCR run or a document translation, running or waiting. Asked before the save above. No count in
  // the copy (no plural forms). Buttons in order: Keep open (the default and Esc), Close anyway; they
  // read as the unsaved dialog's two buttons do.
  'main.dialog.taskRunning.title': 'A document task is not finished yet.',
  'main.dialog.taskRunning.message': 'A document task is not finished yet.',
  'main.dialog.taskRunning.detailOcr':
    'If you close now, reading the scan stops, and the pages read so far are lost.',
  'main.dialog.taskRunning.detailTranslation':
    'If you close now, the translation stops, and the part translated so far is lost.',
  'main.dialog.taskRunning.detailSeveral':
    'If you close now, the document tasks that are running or waiting stop, and their work so far is ' +
    'lost.',
  'main.dialog.taskRunning.keepOpen': 'Keep open',
  'main.dialog.taskRunning.closeAnyway': 'Close anyway',
  'main.workspace.wrongPassword':
    "That password didn't unlock your workspace. Check it and try again.",
  'main.workspace.openFailed': 'Could not open the workspace.',
  'main.workspace.vaultDamaged':
    'Your password is correct, but the workspace data on the drive is damaged and could ' +
    'not be opened. Retyping the password will not help. Do not create a new workspace — ' +
    'keep the files as they are and restore the workspace folder from a backup.',
  'main.workspace.vaultDamaged@computer':
    'Your password is correct, but the workspace data on this computer is damaged and could not ' +
    'be opened. Retyping the password will not help. Do not create a new workspace — keep the ' +
    'files as they are and restore the workspace folder from a backup.',
  'main.workspace.schemaUnreadable':
    'Your password is correct, but this version of HilbertRaum can’t read the workspace. It was ' +
    'probably last used with a newer version. Your workspace is unchanged. To open it, install the ' +
    'newer version: choose Install update from a file… If you don’t have an update file for it, you ' +
    'can download one from {address}/from/{version}. If no newer version was ever used on this ' +
    'drive, keep the files as they are and see the troubleshooting guide in the drive’s docs folder.',
  'main.workspace.schemaUnreadableNoImport':
    'Your password is correct, but this version of HilbertRaum can’t read the workspace. It was ' +
    'probably last used with a newer version. Your workspace is unchanged. To open it, you need ' +
    'the newer version. If no newer version was ever used on this drive, keep the files as they ' +
    'are and see the troubleshooting guide in the drive’s docs folder.',
  'main.workspace.schemaUnreadableNoImport@computer':
    'Your password is correct, but this version of HilbertRaum can’t read the workspace. It was ' +
    'probably last used with a newer version. Your workspace is unchanged. To open it, you need ' +
    'the newer version. If no newer version was ever used on this computer, keep the files as ' +
    'they are and see the troubleshooting guide in the HilbertRaum documentation.',
  // #911: the password verified, but `.enc` is missing and no copy was left to restore it from. A new workspace would
  // replace the data key the stored documents need, so the copy warns against it.
  'main.workspace.vaultMissing':
    'Your password is correct, but the encrypted workspace file is missing from the drive, and no ' +
    'copy was left to recover it from. Do not create a new workspace. Put the file back, or restore ' +
    'the workspace folder from a backup.',
  'main.workspace.vaultMissing@computer':
    'Your password is correct, but the encrypted workspace file is missing from this computer, ' +
    'and no copy was left to recover it from. Do not create a new workspace. Put the file back, ' +
    'or restore the workspace folder from a backup.',
  // #807 (C-S2): `.enc` is on the drive, but the descriptor that holds the wrapped key (and the password verifier) is
  // missing or unreadable, so no password can be checked or open it. A new workspace would replace that key for good.
  'main.workspace.descriptorMissing':
    "The file that holds your workspace's key (config/workspace.json) is missing from the drive or " +
    "can't be read, so no password can open the workspace. Do not create a new workspace. Put the " +
    'file back, or restore it from a backup.',
  'main.workspace.descriptorMissing@computer':
    "The file that holds your workspace's key (config/workspace.json) is missing from this " +
    "computer or can't be read, so no password can open the workspace. Do not create a new " +
    'workspace. Put the file back, or restore it from a backup.',
  // #955 item 1: the descriptor file is on the drive but can't be read, and `.enc` is not beside it. Never "no data is
  // left": a `.recovery`, a staged `.enc.new` or stored documents may still need that key. A file damaged by an edit
  // can often be repaired, hence "don't delete" (#974: a byte-order mark alone no longer makes it unreadable).
  'main.workspace.descriptorUnreadable':
    'The file that holds your workspace\'s key (config/workspace.json) can\'t be read, and the ' +
    'encrypted workspace file isn\'t on the drive, so no password can open the workspace. Don\'t ' +
    'delete the key file. Restore both files from a backup, or see the troubleshooting guide before ' +
    'you start over.',
  'main.workspace.descriptorUnreadable@computer':
    "The file that holds your workspace's key (config/workspace.json) can't be read, and the " +
    "encrypted workspace file isn't on this computer, so no password can open the workspace. " +
    "Don't delete the key file. Restore both files from a backup, or see the troubleshooting " +
    'guide before you start over.',
  // #844: the password verified and the data is a database, but opening it could not finish (an
  // upgrade step: a full drive, an I/O error, a bug in a new step). Not damage: the failed open never
  // rewrites `.enc`.
  'main.workspace.vaultOpenFailed':
    'Your password is correct, but HilbertRaum could not finish opening the workspace. The ' +
    'encrypted workspace on the drive was left as it was. Make sure the drive has free ' +
    'space, then try again. If this started after an update, the previous version of ' +
    'HilbertRaum can still open it.',
  'main.workspace.vaultOpenFailed@computer':
    'Your password is correct, but HilbertRaum could not finish opening the workspace. The ' +
    'encrypted workspace on this computer was left as it was. Make sure this computer has free ' +
    'storage space, then try again. If this started after an update, the previous version of ' +
    'HilbertRaum can still open it.',
  // #242: the start-up salvage could not move the last session's newest data aside because
  // another program holds the recovery file on that name; opening now would lose that data.
  'main.workspace.recoveryBlocked':
    'Could not open the workspace yet: another program is holding a recovery file with your ' +
    'newest data. Close anything that may be scanning the drive (antivirus, search indexing, ' +
    'a file window on the workspace folder), wait a moment, then try again. Nothing is lost.',
  'main.workspace.recoveryBlocked@computer':
    'Could not open the workspace yet: another program is holding a recovery file with your ' +
    'newest data. Close anything that may be scanning HilbertRaum’s data folder (antivirus, ' +
    'search indexing, a file window on the workspace folder), wait a moment, then try again. ' +
    'Nothing is lost.',
  // #247: the database was written by a newer build (its schema stamp is above this build's).
  'main.workspace.newer':
    'This workspace was last used with a newer version of HilbertRaum, so this version can’t open ' +
    'it. Your workspace is unchanged. To open it, install the newer version: choose Install update ' +
    'from a file… If you don’t have an update file for it, you can download one from ' +
    '{address}/from/{version}.',
  'main.workspace.newerInProgress':
    'This workspace was last used with a newer version of HilbertRaum, so this version can’t open ' +
    'it. Your workspace is unchanged. To open it, first finish the update that was started on this ' +
    'drive: choose Continue the update.',
  // Shown instead of `newer` (and `schemaUnreadableNoImport` above instead of `schemaUnreadable`) while a line stands in
  // the place of the button they name (the lock screen, `textWithoutImport`).
  'main.workspace.newerNoImport':
    'This workspace was last used with a newer version of HilbertRaum, so this version can’t open ' +
    'it. Your workspace is unchanged. To open it, you need the newer version.',
  'main.workspace.createFailed': 'Could not create the workspace.',
  'main.workspace.passwordTooShort': 'Password must be at least {min} characters.',
  // #807: create's two refusals, each its own `reason`. A workspace appeared on the drive after the lock screen read it
  // (#955 item 3: the gate then re-reads the state and shows its unlock form, so no restart is needed); a create without
  // a password that the policy or the build doesn't allow (only a direct call can send one: the gate offers the switch
  // only when allowed).
  'main.workspace.exists':
    'A workspace already exists on this drive, so no new one was created. Unlock it with its ' +
    'password.',
  'main.workspace.exists@computer':
    'A workspace already exists on this computer, so no new one was created. Unlock it with its ' +
    'password.',
  'main.workspace.plaintextNotAllowed':
    "A workspace without a password isn't allowed here. Create the workspace with a password " +
    'instead.',
  'main.workspace.newPasswordTooShort': 'The new password must be at least {min} characters.',
  'main.workspace.unlockBeforeChange': 'Unlock the workspace before changing its password.',
  'main.workspace.wrongCurrentPassword':
    "That doesn't match your current password. Check it and try again.",
  'main.workspace.changeFailed':
    'Could not change the password. Your current password still works.',
  'main.workspace.busyPasswordChange':
    'The workspace password is being changed right now. Try again in a moment.',
  // #807: a password change while an import or re-index holds the vault (the other direction of busyPasswordChange).
  'main.workspace.busyDocumentWork':
    'Documents are still being imported or re-indexed. Wait for that to finish, then try again.',
  // full-audit 2026-07-11 CODE-1a: the lock re-encrypt failed (typically a full drive).
  // The workspace stays unlocked and usable; nothing is lost.
  'main.workspace.lockFailed':
    'Could not lock the workspace — it stays open and your data is safe. ' +
    'Free some space on the drive, then try again.',
  'main.workspace.lockFailed@computer':
    'Could not lock the workspace — it stays open and your data is safe. Free some storage space ' +
    'on this computer, then try again.',
  'main.runtime.compatibilityMode':
    'Switched to compatibility mode for stability. Everything keeps working — responses may be a bit slower.',
  // Issue #182: the speculative-decoding rung crashed mid-answer. The graphics card is fine
  // and the model comes back on it — only the optional speed-up is off — so this must NOT
  // borrow the compatibility-mode copy above, which promises slower answers.
  'main.runtime.speedUpDisabled':
    'Turned off an optional speed-up for stability. The model is restarting — send your message again.',
  // #599: a CPU-mode crash (or an OS kill). The first one this session restarts the model; a second
  // one of the same model leaves it stopped, so a model that keeps crashing is never respawned.
  'main.runtime.crashRestarting':
    'The AI model stopped unexpectedly and is starting again. Send your message again in a moment.',
  'main.runtime.crashStopped':
    'The AI model stopped unexpectedly again, so it was not restarted. You can start it again on the AI Model screen.',
  // Issue #312: no rung could load THIS model, and the graphics card is not the suspect (nothing
  // was disabled). Name the model and the next step — never "your GPU failed".
  'main.runtime.modelCannotLoad':
    '{model} could not be loaded on this computer — replies are simulated until you choose ' +
    'another model.',
  // #530: the OS refused to start the engine program — neither the GPU nor the model is blamed.
  'main.runtime.engineCannotRun': "The AI engine can't run on this computer, so replies are simulated. The AI Model screen says what is missing.",
  'main.engine.cannotRun': "The AI engine can't run on this computer. The AI Model screen says what is missing.",
  'main.engine.filesUnreadable':
    'The AI engine could not read one of its files just now. Another program may be using it (an antivirus scan, for example). Please try again in a minute.',
  'main.noModelRunning': 'No AI model is running. Open the AI Model screen and start one first.',
  // #599: the same refusal while a start is requested or loading — "start one first" would be wrong.
  'main.modelStarting': 'The AI model is starting. Try again in a moment.',
  'main.translation.noModel':
    'Translating needs the translation model, which is not installed. You can download it on ' +
    'the AI Model screen.',
  // F-7 (FA-4, option c): the translation sidecar could not start — most likely transient memory
  // pressure from the co-resident chat model. The latch keeps it down until restart, so the copy is
  // actionable rather than a bare failure. Content-free (no path, no runtime detail).
  'main.translation.startFailed':
    "The translation model couldn't start — the device may be low on memory. " +
    'Close other apps or restart HilbertRaum, then try again.',
  // Persisted INTO the generated translation (L12) — localized at materialization time, not a
  // canonical-English DB string. `failedWindowNotice` keeps its `> ` blockquote prefix.
  'main.translation.failedWindowNotice':
    '> ⚠ This part ({part} of {total}) could not be translated — ' +
    'the original text is kept below unchanged.',
  // Issue #58 — also persisted INTO the generated translation (L12), at the gap's true
  // reading position: a source page with no extractable text must never vanish silently.
  'main.translation.missingPageNotice':
    '> ⚠ Page {page} of the original could not be translated — ' +
    'it contains no readable text (it may be a scanned image).',
  'main.translation.missingPageRangeNotice':
    '> ⚠ Pages {from}–{to} of the original could not be translated — ' +
    'they contain no readable text (they may be scanned images).',
  'main.translation.attributionLine': 'Machine-translated by {modelId} — may contain errors.',
  'main.model.contextExceeded':
    "This is too large for the current model's context window. Raise the context size on " +
    'the AI Model screen (a fixed pick caps it), or try a smaller document.',
  'main.chat.streamInFlight': 'A response is already being generated for this conversation.',
  'main.chat.emptyCompletion':
    'The model returned an empty response. Try again, or rephrase your message.',
  'main.chat.runtimeUnresponsive':
    'The AI model stopped responding. Try again — if it keeps happening, restart the model on the AI Model screen.',
  // F-02 (audit 2026-07-16): the sidecar reported a mid-generation failure in-band on the open
  // stream (ChatStreamError). Content-free — the structural reason goes to the local log only.
  // #600: the model's sidecar died while the answer was being written (a crash, an OS kill).
  'main.chat.connectionLost':
    'The AI model stopped before the answer was finished. Send your message again — if this keeps happening, restart the model on the AI Model screen.',
  'main.chat.streamError':
    'The AI model ran into an error before finishing the answer. Try again — if it keeps happening, restart the model on the AI Model screen.',
  // #634 (design-guidelines §11.23): a document question's search step failed — the search model
  // (the E5 embedder), not the AI model. Content-free and path-free; the raw reason goes to the
  // local log only.
  'main.chat.searchModelTimeout':
    'The search model did not respond in time, so your documents could not be searched. Try again.',
  'main.chat.searchModelCannotStart':
    'The search model could not start, so your documents could not be searched. On the AI Model ' +
    'screen, choose Check all model files — then try again.',
  'main.chat.searchModelFailed':
    'The search model ran into a problem, so your documents could not be searched. Try again.',
  'main.chat.nothingToRegenerate': 'Nothing to regenerate yet.',
  // #613: "Send again" on a question that is no longer the conversation's last message (an answer
  // arrived meanwhile, or the screen was out of date).
  'main.chat.nothingToResend':
    "This question is no longer the last message in this conversation, so it can't be sent again.",
  // #132: an EXPLICIT per-turn skill id (an offer click / composer pick) that no longer resolves
  // refuses instead of silently re-answering without the skill (the graceful-null is for sticky
  // defaults only, §10.3).
  'main.chat.skillUnavailable':
    'This skill is no longer available — it was disabled or removed. Enable it under Skills, or ask again without it.',
  // AUD-01: re-answering a turn DELETES the previous assistant reply, and the message foreign
  // key cascades that delete through the reply's whole evidence review — decisions, notes,
  // links, export history — none of which the restore snapshot carries. The turn is refused
  // instead of quietly trading a human's review for a new answer.
  'main.chat.reviewBlocksRegenerate':
    'This answer has an evidence review. Answering again would delete the review with its ' +
    'decisions and notes — ask your question again as a new message instead.',
  'main.chat.emptyMessage': 'Cannot send an empty message.',
  'main.chat.emptyQuestion': 'Cannot send an empty question.',
  'main.chat.stopFirst': 'A response is still being generated for this conversation. Stop it first.',
  'main.chat.locked': 'Workspace is locked. Unlock it to chat.',
  // The shared model-occupancy refusals (issues #185/#186, `ipc/model-busy.ts`): ONE line per
  // lane, used by every surface that refuses to start a second job on the one model — the
  // benchmark, a skill run, a document task, and (for `skillRun`) chat itself. Each names the
  // affordance the user has right now rather than just stating the conflict.
  'main.busy.chat':
    'An answer is being written right now. Wait for it to finish (or stop it), then try again.',
  'main.busy.docTask':
    'A document task is using the model. Wait for it to finish, or cancel it, then try again.',
  'main.busy.skillRun':
    'A skill is working on a document. Wait for it to finish, or cancel it in the run bar, ' +
    'then try again.',
  'main.busy.benchmark':
    'A hardware benchmark is measuring this computer right now. Try again in a moment.',
  'main.task.unknownKind': 'Unknown document task.',
  'main.task.refusedChatStreaming':
    'An answer is being written right now. Wait for it to finish (or stop it), then try again.',
  'main.task.comparePickTwo': 'Pick exactly two documents to compare.',
  'main.task.compareReindex':
    'These documents need a quick re-index before they can be compared — at least one was ' +
    'prepared with a different search model. Open the Documents screen and choose Re-index, ' +
    'then try again.',
  'main.task.documentNotReady':
    'This document has no readable text yet. Import or re-index it first, then try again.',
  'main.task.genericFailure':
    'The task could not be finished. Make sure the model is still running, then try again.',
  'main.task.expired': 'This task is no longer available.',
  'main.task.translationTarget':
    'Choose a supported source language and a different target language for the translation.',
  'main.task.sourceUnreadable':
    'The stored copy of this document could not be read. Re-import the document, then try again.',
  'main.task.needsOcr':
    'Text recognition needs the OCR files, which are not installed. Download them with ' +
    '“Download OCR files” on the scanned document or on the AI Model screen — or, on a drive ' +
    'you set up yourself, add them with "fetch-runtime --family ocr".',
  // Files present but the recognizer could not start (#232, #1137).
  'main.task.ocrUnavailable': 'Text recognition (OCR) could not start.',
  'main.task.ocrNotAScan':
    'Only a PDF that was detected as a scan, or that has scanned pages, can be made searchable this way.',
  'main.task.ocrNoText':
    'No readable text was found in this scan. The pages may be blank or too blurry.',
  'main.task.ocrFailed':
    "This scan couldn't be read. Try again — if it fails again, import the document again.",
  'main.task.documentBusyIngesting':
    'This document is still being imported or re-indexed. Wait for that to finish, then try again.',
  'main.task.pickOneTranslate': 'Pick exactly one document to translate.',
  'main.task.pickOneOcr': 'Pick exactly one scanned PDF to make searchable.',
  'main.task.pickOneSummarize': 'Pick exactly one document to summarize.',
  'main.task.unavailable': 'Document tasks are not available.',
  'main.task.workspaceLocked': 'Workspace is locked. Unlock it to work with documents.',
  'main.download.policyDisabled': 'Downloads are disabled by this drive’s policy.',
  'main.download.networkOff':
    'Internet access is turned off. Turn on “Allow internet access for downloads and updates” in ' +
    'Settings first.',
  'main.download.alreadyRunning': 'Another download is already running. One model downloads at a time.',
  'main.download.stoppedNetworkOff':
    'Internet access is off, so the download that was running has stopped. To finish it, turn internet access back on in Settings.',
  'main.download.noSource': 'Model "{modelId}" has no download source in its manifest.',
  'main.download.sourceWithdrawn':
    'The publisher of "{modelId}" removed this exact file, so it can no longer be downloaded ' +
    '({reason}). Models already installed keep working.',
  'main.download.alreadyVerified': 'This model is already downloaded and verified.',
  'main.download.presentUnverified':
    'This model’s file is already present. Its manifest carries no real checksum ' +
    'yet, so it cannot be verified — capture one with verify-models --generate.',
  'main.download.licenseFirst':
    'Please review and accept the model’s license ({license}) before downloading.',
  'main.download.notEnoughSpace':
    'There is not enough free space on this drive: the download needs {needed}, and {free} is ' +
    'free. Free up space on the drive, or pick a smaller model.',
  'main.download.notEnoughSpace@computer':
    'There is not enough free space on this computer: the download needs {needed}, and {free} is ' +
    'free. Free up space, or pick a smaller model.',
  'main.download.unknownJob': 'Unknown download job.',
  'main.download.checksumMismatch':
    'The downloaded file did not match its expected checksum, so it was discarded. ' +
    'Please try again.',
  'main.download.fileMissing': 'The downloaded file went missing before it could be verified.',
  'main.download.httpFailed':
    'The download could not start ({reason}). Please check the connection and try again.',
  'main.download.interrupted':
    'The download was interrupted ({reason}). The finished part is kept — ' +
    'starting it again will resume where it stopped.',
  'main.download.writeFailed':
    'The model file could not be saved to this drive. Check that it is not full or ' +
    'write-protected, then try again.',
  'main.download.writeFailed@computer':
    'The model file could not be saved on this computer. Check that there is free storage space, ' +
    'then try again.',
  'main.download.fileTooBigForDrive':
    'This drive can’t store a file this large. This happens on drives formatted as FAT32, which ' +
    'can’t hold a single file of 4 GB or more. Pick a smaller model if one is offered. For the ' +
    'model you chose, HilbertRaum would have to be set up on a drive formatted as exFAT. Don’t ' +
    'reformat this drive without a copy of everything on it: formatting erases the drive.',
  'main.download.resumeDiscarded':
    'The server sent the wrong part of the file, so the partial download was discarded. ' +
    'Starting it again will begin from the start.',
  'main.engine.alreadyRunning': 'The AI engine is already downloading.',
  'main.engine.noSources':
    'No engine sources were found in this copy of HilbertRaum (runtime-sources.yaml is missing).',
  'main.engine.noHostBuild': 'No AI-engine build is available for this computer.',
  'main.engine.alreadyInstalled': 'The AI engine is already installed.',
  'main.engine.unknownJob': 'Unknown engine-download job.',
  'main.engine.checksumMismatch':
    'The downloaded engine did not match its expected checksum, so it was discarded. Please try again.',
  'main.engine.fileMissing': 'The downloaded engine went missing before it could be verified.',
  'main.engine.unverifiablePlaceholder':
    'This AI-engine source has no real checksum, so the download could not be verified and was not installed. The drive may be misconfigured.',
  'main.engine.binaryMissing':
    'The engine downloaded but could not be unpacked (the archive layout may have changed).',
  'main.engine.extractFailed': 'The AI engine downloaded but could not be unpacked. Please try again.',
  'main.engine.httpFailed':
    'The engine download could not start ({reason}). Please check the connection and try again.',
  'main.engine.interrupted': 'The engine download was interrupted ({reason}). Please try again.',
  // CODE-13 (full-audit 2026-07-11): the install replaces the folder the running chat
  // engine executes from — refuse while a model runs (stop it first; §11.4 tone, no blame).
  'main.engine.runtimeRunning':
    "The AI engine can't be replaced while a model is running. Stop the model on the AI Model screen, then try again.",
  // F-32 (full-audit 2026-07-16): the whisper install pre-cleans the folder whisper-cli runs
  // from — refuse while audio is being transcribed/dictated (§11.4 tone, no blame).
  'main.engine.transcriptionRunning':
    "The voice engine can't be replaced while audio is being transcribed. Wait for it to finish, then try again.",
  // #339 P8-1: the kiwix_tools family pre-cleans runtime/kiwix-tools/<os>/ on (re-)install.
  'main.engine.knowledgePackToolsRunning':
    "The knowledge-pack tools can't be replaced while a pack is being served. Lock the workspace or wait for the current question to finish, then try again — or restart the app if the notice stays.",
  // #339 P8-2: the `downloadEngine` payload named something that is not an engine family.
  'main.engine.badRequest': 'The engine install request was not understood. Please try again.',
  // #532: "Install … again" is only for an engine whose own files the OS found damaged this session.
  'main.engine.nothingToRepair':
    'There is nothing to repair: the engine has not been found damaged.',
  // #516: an update touches only an engine older than this app's pin, never a newer one.
  'main.engine.nothingToUpdate':
    'There is nothing to update: the installed engines are already the version this app uses, ' +
    'or newer.',
  // #516: the update pauses the engine for the file swap, which would cut off work in progress.
  'main.engine.updateBusy':
    'The AI engine is in use right now (an answer, an import, a translation or a document task is running). Try the update again when it has finished.',
  // #986: refused before anything is touched — the archives' unpacked size (from the archives
  // themselves) against the drive's free space; the figures follow main.download.notEnoughSpace.
  'main.engine.notEnoughSpace':
    'There is not enough free space on this drive: the engine needs {needed} once unpacked, and ' +
    '{free} is free. Free up space on the drive, then try again.',
  'main.engine.notEnoughSpace@computer':
    'There is not enough free space on this computer: the engine needs {needed} once unpacked, ' +
    'and {free} is free. Free up space, then try again.',
  // #986: the staged swap's rename was refused after its retries (a file held in the folder). The
  // installed copy was put back; or, when even that was refused, both copies were kept, and the retry
  // (or the next start) moves the new one in, so "try again" holds either way.
  'main.engine.filesInUse':
    'The engine could not be replaced because another program is using one of its files (an ' +
    'antivirus scan, for example). Please try again in a minute.',
  // #410: the in-app OCR language-file installer (services/ocr-install.ts). Session-only job
  // errors and refusals, localized at emission (i18n record §3.3 rule 2).
  'main.ocr.badRequest': 'The OCR download request was not understood. Please try again.',
  'main.ocr.alreadyRunning': 'The OCR files are already downloading.',
  'main.ocr.noSources':
    'This drive has no download list for the OCR files. Add them with the drive setup ' +
    'scripts instead ("fetch-runtime --family ocr").',
  'main.ocr.sourcesMismatch':
    'Neither the OCR download list on this drive nor the one in this copy of HilbertRaum names ' +
    'the files this version uses, so nothing was downloaded. Add the files with the drive setup ' +
    'scripts instead ("fetch-runtime --family ocr").',
  'main.ocr.alreadyInstalled':
    'The OCR files are already installed. If text recognition is still not offered, restart ' +
    'HilbertRaum.',
  'main.ocr.unsafeFolder':
    'The "ocr" folder on this drive is not an ordinary folder (it may point to another ' +
    'location), so nothing was written. Replace it with an ordinary folder named "ocr", then ' +
    'try again.',
  'main.ocr.unsafeFolder@computer':
    'The "ocr" folder in HilbertRaum’s data folder is not an ordinary folder (it may point to ' +
    'another location), so nothing was written. Replace it with an ordinary folder named "ocr", ' +
    'then try again.',
  'main.ocr.writeFailed':
    'The OCR files could not be saved to this drive. Check that it is not full or ' +
    'write-protected, then try again.',
  'main.ocr.writeFailed@computer':
    'The OCR files could not be saved on this computer. Check that there is free storage space, ' +
    'then try again.',
  'main.ocr.downloadFailed':
    'The OCR files could not be downloaded. Check the internet connection, then try again.',
  'main.ocr.checksumMismatch':
    'A downloaded OCR file did not match its expected checksum and was discarded — the files ' +
    'already installed were not changed. Please try again.',
  'main.ocr.readFailed':
    'The OCR files already on this drive could not be read — the drive may have been removed, or ' +
    'another program is using the files. Check the drive, then try again.',
  'main.ocr.readFailed@computer':
    'The OCR files already on this computer could not be read — another program may be using ' +
    'them. Try again in a moment.',
  'main.ocr.unknownJob':
    'This OCR download is no longer tracked. Start it again if the files are still missing.',
  'main.docs.locked': 'Workspace is locked. Unlock it to manage documents.',
  'main.docs.processing': 'This document is still being processed. Wait for the import to finish.',
  'main.docs.tooManyPaths': 'Too many files were selected at once. Choose a folder instead.',
  'main.docs.taskRunning': 'A task is running for this document. Cancel it or wait for it to finish.',
  // GAP-5 (full-audit 2026-07-11): the requireNoActiveTask mirror for in-flight SKILL runs.
  'main.docs.skillRunning': 'A skill is working on this document. Cancel it or wait for it to finish.',
  'main.docs.previewEncrypted': 'This document is encrypted; unlock the workspace to preview it.',
  'main.docs.previewGone': 'The document file is no longer on disk. Re-import it to preview.',
  'main.docs.exportTextOnly': 'Only text documents (Markdown, TXT, CSV) can be exported this way.',
  'main.docs.exportEncrypted': 'This document is encrypted; unlock the workspace to export it.',
  'main.docs.exportGone': 'The document file is no longer on disk. Re-import it to export.',
  // #188: the workspace copy is gone AND the user's own file has changed since import, so it is
  // no longer the original this document was made from — exporting it would be a quiet lie.
  'main.docs.exportOriginalChanged':
    'Only your own copy of this file is still available, and it has changed since it was ' +
    'imported — so it is no longer the original and was not exported.',
  'main.docs.noStoredTranscript':
    'No transcript is stored for this recording yet. Re-index it to transcribe again.',
  'main.models.noManifests': 'No model list was found — the model-manifests folder is missing.',
  'main.models.unknown': 'This model is no longer in the model list.',
  'main.models.activeUnavailable':
    '{model} isn’t available in this version of HilbertRaum, so it wasn’t started. Choose another ' +
    'model on the AI Model screen.',
  'main.models.notChat': '“{name}” is not a chat model, so it can’t be started here.',
  'main.models.startDamaged':
    '“{name}” failed its file check, so it wasn’t started. Download it again on the AI Model screen.',
  'main.models.startMissing': '“{name}” can’t be started: its model file is not installed yet.',
  // #1102: another program holds the model’s file just now (a sharing violation). Nothing is remembered against the model.
  'main.models.fileHeld':
    "The AI model's file could not be read just now. Another program may be using it (an antivirus scan or a backup, for example). Please try again in a minute.",
  'main.models.startNeedsRam':
    '“{name}” needs at least {min} GB RAM; this computer has about {ram} GB. Pick a smaller model — ' +
    'quality stays great.',
  'main.models.autoSelected':
    'This model is used automatically once installed — there is nothing to select.',
  // F16 (audit-postmerge-2026-06-29): localized lock copy for the model / activity / settings
  // DB-touching handler groups, so a locked call surfaces the friendly message instead of the raw
  // vault-getter string (parity with chat/docs/benchmark).
  'main.models.locked': 'Workspace is locked. Unlock it to manage AI models.',
  'main.audit.locked': 'Workspace is locked. Unlock it to view activity.',
  'main.settings.locked': 'Workspace is locked. Unlock it to change settings.',
  // Evidence Pack / Review Mode (EP-1 Phase 1): the lock/guard copy of the evidence IPC
  // surface (its persist-canonical defaultTitle sibling lives in the section above).
  'main.evidenceReviews.locked': 'Workspace is locked. Unlock it to work on evidence reviews.',
  'main.evidenceReviews.invalidRequest': 'This review request is not valid.',
  // Post-rename export failures (EP-1 P3 FIX-1): the pack file was already written when
  // recording it failed — two DISTINCT honest outcomes, never reported as a cancel.
  'main.evidenceReviews.exportNotRecorded':
    'The evidence pack could not be recorded in the export history, so the exported file was removed. Nothing was saved — try the export again.',
  'main.evidenceReviews.exportFileNotRecorded':
    'The evidence pack file was saved, but it could not be recorded in the export history and could not be removed. Its hash is not on record — export again and replace the file.',
  // EP-1 P4 (spec §28.6): export refuses while the review is outdated and the change is
  // not acknowledged — the renderer gates the button too; this is the main-side refusal.
  'main.evidenceReviews.exportOutdated':
    'This review is outdated — a source or the answer has changed since it was created. Acknowledge the change in the review before exporting.',
  // BE-1 (full-audit 2026-07-10): a null/non-object settings patch is rejected up front with
  // this friendly copy instead of the raw TypeError `Object.keys(null)` used to throw.
  'main.settings.invalidPatch': 'This settings change is not valid and was not saved.',
  // S3 (full-audit-2026-06-30): dictation writes a transient plaintext WAV into the workspace
  // documents dir, so it must lock-gate like the other workspace-touching handlers.
  'main.dictation.locked': 'Workspace is locked. Unlock it to use voice dictation.',
  // #497: the level gate's main-process backstop (the renderer refuses first with the chat.*
  // copy above; these are seen only by a caller that bypassed it).
  'main.dictation.silent':
    'No sound reached the microphone. Check that it is not muted and that HilbertRaum may use it in the system settings, then try again.',
  'main.dictation.tooShort': 'The recording was too short to contain speech — try again.',
  // #530: the dictation refusals were English-only literals in main; the English text is unchanged.
  'main.dictation.unavailable':
    'Voice dictation is not available yet — the AI Model screen shows what is missing.',
  'main.dictation.failed': 'Could not transcribe that — try again.',
  'main.dictation.tooLong': 'That recording is too long for dictation. For long recordings, import the audio file as a document instead.',
  'main.dictation.busy': 'Still transcribing the last dictation — one moment.',
  'main.dictation.engineCannotRun': "The voice engine can't run on this computer. The AI Model screen says what is missing.",
  'main.dictation.voiceModelPathUnsupported':
    'On Windows, the voice engine cannot open one of its models (the transcription model or the ' +
    'voice-activity model) because a folder or file name in that model’s path contains an umlaut, an ' +
    'accent or another non-ASCII character. Store the model under a path without such characters and ' +
    'update its entry in the model’s manifest, then try again.',
  'main.preflight.readOnly':
    'This drive appears to be read-only, so the app cannot create its workspace. ' +
    'Try a different USB port, or see the troubleshooting guide.',
  'main.preflight.readOnly@computer':
    'HilbertRaum can’t write to its data folder on this computer, so the app cannot create its ' +
    'workspace. See the troubleshooting guide.',
  'main.preflight.lowSpace':
    'This drive is low on free space. You can still continue, but importing large ' +
    'documents may fail until you free up room.',
  'main.preflight.lowSpace@computer':
    'This computer is low on free storage space. You can still continue, but importing large ' +
    'documents may fail until you free up room.',
  'main.dialog.importDocuments': 'Import documents',
  'main.dialog.importFolder': 'Import a folder of documents',
  'main.dialog.exportDocument': 'Export document',
  'main.dialog.exportOriginal': 'Export original file',
  'main.dialog.exportSummary': 'Export summary',
  'main.dialog.exportChat': 'Export chat transcript',
  'main.dialog.exportTableCsv': 'Export table as CSV',
  'main.dialog.exportCodeBlock': 'Save code block as a file',
  'main.dialog.exportAudit': 'Export activity log',
  'main.dialog.exportEvidencePack': 'Export evidence pack',
  'main.dialog.exportLog': 'Save diagnostic logs',
  'main.dialog.filterDocuments': 'Documents',
  'main.dialog.filterAll': 'All files',
  'main.dialog.importUpdate': 'Install update from a file',
  'main.dialog.filterUpdate': 'Update file',
  'main.dialog.importEngine': 'Install AI engine from a file',
  'main.dialog.filterEngine': 'AI engine files',
  'main.dialog.helperBlocked.title': 'The update couldn’t start.',
  'main.dialog.helperBlocked.text':
    'The update couldn’t start on this computer. A security program on this computer (an antivirus ' +
    'program, for example) may be blocking it. Your workspace is unchanged. HilbertRaum closes now. ' +
    'When you start it again from the drive, it shows what you can do. If the update does start ' +
    'after all, this message closes by itself.',
  'main.dialog.helperBlocked.ok': 'OK',
  'main.dialog.goBackBlocked.title': 'Going back couldn’t start.',
  'main.dialog.goBackBlocked.text':
    'Going back couldn’t start on this computer. A security program on this computer (an antivirus ' +
    'program, for example) may be blocking it. Your workspace is unchanged. HilbertRaum closes now. ' +
    'When you start it again from the drive, it shows what you can do. If going back does start ' +
    'after all, this message closes by itself.',
  'main.zim.unavailable': 'Knowledge packs are not available in this session.',
  // #340 Tier-2: the save-as-document path's two friendly failures.
  'main.zim.articleUnavailable': 'This article is not available right now, so it could not be saved. The pack may be disabled, removed, or its drive unplugged.',
  'main.zim.saveFailed': 'The article could not be added to your documents. Please try again.',
  'main.zim.dialogTitle': 'Add knowledge packs',
  'main.zim.filterZim': 'ZIM archives',
  'main.dialog.chooseImage': 'Choose an image',
  'main.dialog.filterImages': 'Images',
  // #120 item 4: the images IPC refusal backstops (near-dead text — the renderer shows its own
  // coded copy — but localized like the sibling main.docs.locked).
  'main.images.unsupportedType': "That file type isn't supported. Choose a PNG, JPEG, or WEBP.",
  'main.images.tooLarge': 'That image is too large to analyze. Try a smaller image.',
  'main.dialog.importSkill': 'Import a skill package',
  'main.dialog.importSkillFolder': 'Import a skill folder',
  'main.dialog.exportSkill': 'Export skill',
  'main.dialog.filterSkill': 'Skill package',
  'main.dialog.exportCsv': 'Export transactions',
  'main.dialog.filterCsv': 'CSV file',
  // U5 (audit §6.2): per-export save-dialog metadata — the ONE hardcoded CSV dialog used to serve every
  // export (redaction's "Save redacted copy" got an "Export transactions" title + a .csv filter fighting
  // invoice.json on Windows). Each format now names its own title/filter/extension.
  'main.dialog.exportJson': 'Export as JSON',
  'main.dialog.filterJson': 'JSON file',
  'main.dialog.exportXml': 'Export as XML',
  'main.dialog.filterXml': 'XML file',
  'main.dialog.exportRedacted': 'Save redacted copy',
  'main.dialog.exportEdited': 'Save edited copy',
  'main.dialog.filterText': 'Text file',
  // Phase 9 (D77): same-format DOCX export — a Word source keeps its `.docx` (formatting preserved).
  'main.dialog.filterDocx': 'Word document',
  'main.collections.builtinUndeletable': 'The built-in Library and Temporary cannot be deleted.',
  'main.skills.locked': 'Workspace is locked. Unlock it to manage skills.',
  'main.skills.notPicked': 'Choose the skill package with the file picker first.',
  'main.skills.incompatible':
    'This skill needs a newer version of HilbertRaum. To use it, install the update in Settings → ' +
    'Updates.',
  // Tier-2 tool runs (skills plan §12.2, S11b) — friendly, content-free.
  'main.skills.run.unavailable': "This skill's tool isn't available right now.",
  'main.skills.run.noDocument': 'Add a document to this chat first, then try again.',
  'main.skills.run.busy': 'A skill is already working. Let it finish or cancel it first.',
  // U-1: a renderer-supplied target id that is not in the freshly-resolved in-scope set (a defensive
  // backstop — the renderer only ever offers in-scope ids). Friendly + content-free.
  'main.skills.run.documentOutOfScope': "That document isn't in this chat's documents. Pick one of them and try again.",

  // ---- Document organization — Documents screen sections + actions (plan §12) ----
  // German copy in de.ts reviewed in the D-L7 pass (2026-06-14).
  'docs.section.heading': 'Sections',
  'docs.section.library': 'Library',
  'docs.section.projects': 'Projects',
  'docs.section.temporary': 'Temporary',
  'docs.section.generated': 'Generated',
  'docs.section.archived': 'Archived',
  'docs.section.all': 'All documents',
  'docs.section.newProject': 'New project',
  // §11.16 (2026-09-09): the header's mode switch — the Documents screen carries the user's own
  // files AND the knowledge-pack management panel as two modes of one destination.
  'docs.mode.aria': 'Documents view',
  'docs.mode.documents': 'My documents',
  'docs.mode.packs': 'Knowledge packs',
  // §11.16: the toolbar's name filter (a query-time filter over the visible section).
  'docs.filter.placeholder': 'Filter by name…',
  'docs.filter.aria': 'Filter documents by name',
  'docs.filter.noMatch': 'No documents match “{query}”.',
  // §11.16: the empty state's second line — the other kind of source this screen manages.
  'docs.empty.packsLine': 'Or add a knowledge pack — an offline Wikipedia the chat can answer from.',
  'docs.empty.packsAction': 'Knowledge packs',
  // Collapse/expand the whole Documents sub-nav (§11.6 — the list then takes the full width).
  'docs.rail.hide': 'Hide sections',
  'docs.rail.show': 'Show sections',
  'docs.project.createTitle': 'Create a project',
  'docs.project.namePlaceholder': 'Project name',
  'docs.project.nameAria': 'Project name',
  'docs.project.create': 'Create',
  'docs.project.rename': 'Rename',
  'docs.project.renameTitle': 'Rename project',
  'docs.project.archive': 'Archive',
  'docs.project.unarchive': 'Unarchive',
  'docs.project.delete': 'Delete project',
  'docs.project.deleteTitle': 'Delete this project?',
  'docs.project.deleteBody': 'Choose what happens to the documents in this project:',
  'docs.project.deleteKeep': 'Remove the project only — keep its documents',
  'docs.project.deleteKeepHint': 'Documents stay in your Library and any other projects.',
  'docs.project.deleteWith': 'Delete the project and the documents that live only here',
  'docs.project.deleteWithHint':
    'Only documents not kept in your Library or another project are deleted. Library knowledge is never touched.',
  'docs.project.archivedNote': 'Archived — hidden as a source, but its documents stay answerable elsewhere.',
  'docs.project.options': 'Project options',
  'docs.action.moveToProject': 'Move to project…',
  'docs.action.addToLibrary': 'Keep in Library',
  'docs.action.removeFromProject': 'Remove from this project',
  'docs.action.markTemporary': 'Mark temporary',
  'docs.action.markPermanent': 'Mark permanent',
  'docs.action.archive': 'Archive',
  'docs.action.unarchive': 'Unarchive',
  'docs.action.chooseProject': 'Choose a project',
  'docs.chip.library': 'Library',
  'docs.chip.temporary': 'Temporary',
  'docs.chip.generated': 'Generated',
  'docs.chip.archived': 'Archived',
  'docs.bulk.selected.one': '{count} selected',
  'docs.bulk.selected.other': '{count} selected',
  // Selection toolbar (§11.6): one sticky bar for the multi-document operations, so the
  // per-row action set can stay minimal.
  'docs.selectionAria': 'Actions for the selected documents',
  'docs.bulk.delete': 'Delete',
  'docs.bulk.deleteConfirm.title.one': 'Delete {count} document?',
  'docs.bulk.deleteConfirm.title.other': 'Delete {count} documents?',
  'docs.bulk.deleteConfirm.body':
    'This permanently removes the selected documents, their extracted text, and their ' +
    'search index from your workspace. The original files outside the workspace are not touched.',
  'docs.empty.section': 'Nothing here yet.',

  // ---- Document organization — smart views (plan §7.6/§12.1, Phase E; regrouped §11.16) ----
  // Query-time filters over document metadata, not stored collections. §11.16 folded the
  // diagnostic views into ONE attention-driven entry (failed imports + stale embeddings) that
  // only appears while something needs doing; the size/audio/scan views were retired.
  'docs.smart.recentlyAdded': 'Recently added',
  'docs.smart.unfiled': 'Unfiled',
  'docs.smart.attention': 'Needs attention',
  'docs.smart.attentionTitle': 'Failed imports and documents that need a re-index',
  // The rail's "More" disclosure: the system locations (Library / Temporary / Generated /
  // Archived) fold behind it, each shown only while it holds something (§11.16).
  'docs.smart.more': 'More',
  // Staleness indicator on a generated document (plan §15.3). Quiet, non-blaming;
  // re-running the task is the only fix (snapshot semantics are unchanged).
  'docs.provenance.staleBadge': 'Outdated',
  'docs.provenance.staleChanged': 'A source changed since this was made — re-run to update.',
  'docs.provenance.staleRemoved': 'A source was removed since this was made — re-run to update.',

  // ---- Chat — composite source scope (multi-select picker + footer union, plan §13) ----
  'chat.scope.library': 'Library',
  'chat.scope.projectNamed': 'Project “{name}”',
  'chat.scope.projectCount.one': '{count} project',
  'chat.scope.projectCount.other': '{count} projects',
  // ---- Knowledge packs (ZIM wave: ScopePopover / SourcesDisclosure / ArticleModal / PacksPanel) ----
  'chat.scope.packsTitle': 'Knowledge packs',
  'chat.scope.packUnavailable': 'not available',
  'chat.scope.packNamed': 'Pack “{name}”',
  // #340 nit: the chip names a ticked pack that is disabled / unavailable WITH that state.
  'chat.scope.packNamedState': 'Pack “{name}” ({state})',
  'chat.scope.packCount.one': '{count} knowledge pack',
  'chat.scope.packCount.other': '{count} knowledge packs',
  // Documents toggle (#301 P4, finding M10): the explicit "answer from the packs, not from my
  // documents" choice. The hint names what stays ON — chat attachments are never dropped, so
  // "only these packs" alone would be a false promise in a chat with files.
  'chat.scope.documentsToggle': 'Search my documents',
  'chat.scope.documentsToggleHint':
    'Off: answers come from the ticked knowledge packs only. Files attached to this chat are still used.',
  'chat.scope.documentsOffSuffix': 'documents off',
  'chat.scope.documentsOffNoPacks': 'no sources — turn documents on or tick a knowledge pack',
  // D6 (#301 P4, plan §9.21 (e)8): a SELECTED pack that cannot take part stays tickable so it can
  // be UNticked, and says why. Nothing is hidden — a pack that vanished from the registry still
  // renders as a row the user can clear.
  'chat.scope.packDisabled': 'disabled',
  'chat.scope.packRemoved': 'Removed pack',
  // A plural PAIR even though `MAX_SELECTED_PACKS` is 12 today: the cap is a constant the
  // product may move, and the CODE-8 net (i18n.test.ts) exists so a counting key can never
  // render "Up to 1 knowledge packs per chat" the day it does.
  'chat.scope.packLimit.one': 'Up to {count} knowledge pack per chat',
  'chat.scope.packLimit.other': 'Up to {count} knowledge packs per chat',
  // ---- Per-answer knowledge-pack outcomes (#301 P4, findings M6/M7 — PackOutcomesNotice) ----
  // One line per pack the ask selected: searched with its passage count, or not searched / failed
  // with a fixed reason. CODES map to this copy — never a path, a filename or a tool's stderr.
  'chat.packs.outcome.summary': 'Knowledge packs: {searched} searched · {other} not searched or failed',
  'chat.packs.outcome.removedPack': 'a removed pack',
  'chat.packs.outcome.passages.one': '{count} passage',
  'chat.packs.outcome.passages.other': '{count} passages',
  'chat.packs.outcome.unknown': 'Knowledge packs: outcome not recorded for this older answer',
  'chat.packs.outcome.searched': 'searched',
  'chat.packs.outcome.selection-limit': 'not searched: selection limit (12 per chat)',
  'chat.packs.outcome.removed': 'not searched: pack removed',
  'chat.packs.outcome.disabled': 'not searched: pack disabled',
  'chat.packs.outcome.file-missing': 'not searched: file missing',
  'chat.packs.outcome.identity-mismatch': 'not searched: different archive at this location',
  'chat.packs.outcome.newer-format': 'not searched: newer ZIM format',
  'chat.packs.outcome.not-served': 'not searched: name collision with another pack',
  'chat.packs.outcome.not-searchable': 'not searched: no full-text index',
  'chat.packs.outcome.tools-missing': 'not searched: kiwix-tools not installed',
  'chat.packs.outcome.mode': 'not searched: whole-document answers read the document only',
  'chat.packs.outcome.search-failed': 'failed: search error',
  'chat.packs.outcome.read-failed': 'failed: no article could be read',
  'chat.packs.outcome.timeout': 'failed: timed out',
  'chat.packs.outcome.deadline': 'not searched: out of time for this question',
  'chat.packs.outcome.server-restarted': 'failed: the pack server restarted during this question',
  'chat.sources.openArticle': 'Open article',
  'chat.article.title': 'Article',
  'chat.article.from': 'From {archive} — offline copy',
  'chat.article.loading': 'Loading the article…',
  'chat.article.unavailable': 'This article is not available right now. The pack may be disabled, removed, or its drive unplugged.',
  'chat.article.partial': 'Only the first part of this article could be shown.',
  // #340 Tier-2 (D-Z21): the viewer's "Save to my documents" action and its states.
  'chat.article.save': 'Save to my documents',
  'chat.article.saveAria': 'Save to my documents: {title}',
  'chat.article.saving': 'Saving to your documents…',
  'chat.article.saved': 'Saved to your documents as “{title}”. It stays searchable even without the pack.',
  'chat.article.alreadySaved': 'This article is already in your documents as “{title}”.',
  // ---- #301 P6 (a11y pass; plan §9.23 (b)4/(b)6 and decision (c)5) — BEGIN -----------------
  // Reason-specific popover hints. The picker greys an ineligible pack with the SAME reason the
  // arm's `classifyPackSelection` records, so the row and the per-answer outcome can never tell
  // different stories. `chat.scope.packUnavailable` above stays the fallback for the pre-P3b
  // null-reason state; `packNotSearchable` mirrors the arm skipping a confirmed `searchable:'no'`.
  'chat.scope.packMissing': 'file missing',
  'chat.scope.packMismatch': 'different archive at this location',
  'chat.scope.packNotSearchable': 'no full-text index',
  // The article action's ACCESSIBLE name (the visible text stays the bare "Open article"): an
  // answer or a review can carry several archive cards, and "Open article" ×5 in a screen
  // reader's button list names none of them.
  'chat.sources.openArticleNamed': 'Open article: {title}',
  // ---- #301 P6 — END ------------------------------------------------------------------------
  'packs.add': 'Add packs…',
  'packs.addBusy': 'Adding…',
  'packs.refresh': 'Refresh',
  'packs.lead': 'Offline reference archives (ZIM files — an offline Wikipedia, for example) the chat can answer from. Files are used in place and never copied: drop them into the drive’s zim folder or add them here.',
  'packs.lead@computer':
    'Offline reference archives (ZIM files — an offline Wikipedia, for example) the chat can ' +
    'answer from. Files are used in place and never copied: add them here.',
  // §11.16: the panel's summary line — three parts joined with " · ".
  'packs.summary.count.one': '{count} pack',
  'packs.summary.count.other': '{count} packs',
  'packs.summary.enabled.one': '{count} enabled',
  'packs.summary.enabled.other': '{count} enabled',
  'packs.summary.size': '{size} in total',
  'packs.loading': 'Loading packs…',
  'packs.refreshing': 'Checking for packs…',
  'packs.emptyTitle': 'No knowledge packs yet',
  'packs.emptyLine': 'Download a single-file .zim archive from library.kiwix.org, then add it here or copy it into the drive’s zim folder.',
  'packs.emptyLine@computer':
    'Download a single-file .zim archive from library.kiwix.org, then add it here.',
  // §11.16: the empty state's quiet second action — the app never opens a browser itself.
  'packs.copyLibrary': 'Copy the library address',
  'packs.copiedToast': 'Copied library.kiwix.org',
  'packs.copyFailed': 'Could not copy — the address is library.kiwix.org',
  // §11.16: the tools-missing notice became a setup card with a title.
  'packs.setup.title': 'One-time setup: the knowledge-pack tools',
  'packs.toolsMissing':
    'The kiwix-tools binaries are not installed, so packs cannot be added or searched. See ' +
    'Troubleshooting → “The panel says kiwix-tools are missing” for the install step.',
  // #339 P8-2 (the owner's ruling, 2026-09-06): the panel notice's own install action — the SAME
  // consent dialog shape as a model download (`KnowledgePackToolsDialog.tsx`), confirming calls
  // `downloadEngine({ families: ['kiwix_tools'] })`. `sizeUnknown` covers a pin with no
  // `size_bytes`; `downloadingNoTotal`/`verifying`/`extracting` mirror `models.engine.*`.
  'packs.tools.install': 'Install the knowledge-pack tools…',
  'packs.tools.confirm.title': 'Install the knowledge-pack tools?',
  'packs.tools.confirm.explain':
    'kiwix-tools {version} — the programs that serve knowledge packs (ZIM archives) — will be ' +
    'downloaded from the address shown below and verified before use. They are optional: ' +
    'chat and documents work without them.',
  'packs.tools.confirm.hint':
    'The download is verified before it is used, and nothing about you or your documents is ' +
    'sent. The tools are needed only for knowledge packs.',
  'packs.tools.confirm.ack': 'I have read and accept the {license} license terms of kiwix-tools',
  'packs.tools.confirm.start': 'Start download',
  'packs.tools.sizeUnknown': 'unknown',
  'packs.tools.progress': 'Installing the knowledge-pack tools… {pct}%',
  'packs.tools.downloadingNoTotal': 'Installing the knowledge-pack tools…',
  'packs.tools.verifying': 'Verifying the knowledge-pack tools…',
  'packs.tools.extracting': 'Unpacking the knowledge-pack tools…',
  'packs.tools.failed': 'Installing the knowledge-pack tools failed.',
  'packs.tools.doneToast': 'Knowledge-pack tools installed',
  'packs.addedToast.one': 'Knowledge pack added',
  'packs.addedToast.other': '{count} knowledge packs added',
  // #301 P5, finding L1 (plan §9.19 (c)3): the typed add-result DTO's outcomes. `addPartial` is
  // the generic banner for a mixed add; each `addFailed.*` is the reason-specific banner for an
  // all-fail add — no free text (manager stderr/path) ever reaches these strings.
  'packs.addPartial': '{failed} of {total} archives could not be added.',
  'packs.addFailed.notAZim': 'The chosen file is not a readable ZIM archive.',
  'packs.addFailed.toolsMissing':
    'The kiwix-tools binaries are not installed, so packs cannot be added or searched. See ' +
    'Troubleshooting → “The panel says kiwix-tools are missing” for the install step.',
  'packs.addFailed.manager': 'The archive could not be read by kiwix-manage. Check that the file is complete and try again.',
  // #340 (owner ruling 2026-09-06, option M): the pinned kiwix-manage 3.8.1 mis-reads a non-ASCII
  // character on its Windows command line. Since #787 the app hands it an ASCII spelling wherever
  // one exists from its own folder, so what is left is the file name, or a folder outside the
  // app's own. Names the cause and the workaround — never the raw path.
  'packs.addFailed.pathUnsupported': 'On Windows, kiwix-manage cannot read this archive because its file name or folder contains an umlaut, an accent or another non-ASCII character. Copy the file into the drive’s zim/ folder under a name without such characters and add it again.',
  'packs.addFailed.pathUnsupported@computer':
    'On Windows, kiwix-manage cannot read this archive because its file name or folder contains ' +
    'an umlaut, an accent or another non-ASCII character. Copy the file to a place where ' +
    'neither the folders nor the file name contain such characters, then add it again.',
  'packs.addFailed.newerFormat':
    'This archive uses a newer ZIM format than this version of HilbertRaum can read, so it wasn’t ' +
    'added. A newer version of HilbertRaum may be able to add it.',
  'packs.addFailed.other': 'The archive could not be added.',
  'packs.removedToast': 'Knowledge pack removed',
  'packs.articleCount.one': '{count} article',
  'packs.articleCount.other': '{count} articles',
  'packs.state.enabled': 'Enabled',
  'packs.state.disabled': 'Disabled',
  'packs.state.missing': 'File missing',
  'packs.state.missingTitle': 'The archive file could not be found — is the drive plugged in?',
  'packs.state.identityMismatch': 'Different archive',
  'packs.state.identityMismatchTitle': 'The file at this pack’s location is a different archive — remove this pack and add the file again',
  'packs.state.newerFormat': 'Newer format',
  'packs.state.newerFormatTitle':
    'This archive uses a newer ZIM format than this version of HilbertRaum can read, so it isn’t ' +
    'used. A newer version of HilbertRaum may be able to use it.',
  // #301 P6 (plan §9.23 (a) row 5, (c)5): confirmed by the `/suggest` probe at a reconcile's
  // end (P4 M7) — the pack stays enabled/readable, just skipped by the ask.
  'packs.state.notSearchable': 'No full-text index',
  'packs.state.notSearchableTitle':
    'This archive has no full-text search index. It is skipped when asking, but its articles stay readable.',
  // #340 (rag-design D-Z16): a served-library fact from `packs:status.excluded` — two files
  // compute the same serving name, and libkiwix keeps only the earlier archive.
  'packs.state.notServed': 'Not served',
  'packs.state.notServedTitle':
    'Its file name clashes with “{title}”, so only that pack is served — rename this file to use both.',
  'packs.state.notServedTitleUnknown':
    'Its file name clashes with another pack’s, so only that pack is served — rename this file to use both.',
  // §11.16: per-pack enablement is ONE Switch (role="switch", checked = enabled) named after the
  // pack; "Ask this pack" opens a chat that answers from this pack alone (documents off).
  'packs.switchLabel': 'Use {title} in chats',
  'packs.ask': 'Ask this pack',
  'packs.askTitle': 'Open a chat that answers from this pack alone',
  'packs.rowMenu': 'More actions for {title}',
  'packs.remove': 'Remove',
  // #301 P6 (plan §9.23 (b)6): accessible names for the per-row action buttons — visible
  // text stays the plain verb; the name a screen reader announces includes the pack title.
  'packs.listLabel': 'Knowledge packs',
  'packs.removeTitle': 'Remove this knowledge pack?',
  'packs.removeConfirm': 'Remove pack',
  'packs.removeBody': 'The pack is removed from HilbertRaum only — the archive file on disk is not touched. Chats that used it simply stop retrieving from it.',
  'chat.scope.docCount.one': '{count} document',
  'chat.scope.docCount.other': '{count} documents',
  'chat.scope.filesInChat.one': '{count} file in this chat',
  'chat.scope.filesInChat.other': '{count} files in this chat',
  'chat.scope.sourcesTitle': 'Choose your sources',
  'chat.scope.librarySource': 'Library',
  'chat.scope.librarySourceHint': 'Your whole knowledge base',
  'chat.scope.specificToggle': 'Specific documents…',
  'chat.scope.allTap': 'All documents',
  // full-audit 2026-07-11 CODE-31: in a chat with attached files the reset's empty explicit scope
  // means "just those files" (main-side resolveScope unions the attachments in — D71), NOT the
  // whole corpus — so the reset button says what it actually does there.
  'chat.scope.attachmentsOnlyTap': 'Just the files in this chat',
  'chat.scope.filesInChatLine': 'Files in this chat',
  // #571: an attachment that failed (it was never filed) still scopes this chat, so it is named —
  // marked, so "Answering from: scan.pdf" never reads as if the file were being used.
  'chat.scope.attachmentNotReadable': '{name} (not readable yet)',
  'chat.scope.attachmentFailedHint':
    "A file that can't be read yet adds nothing to the answers. Documents shows why, and what to do.",
  'chat.scope.noProjects': 'No projects yet',
  // §11.16: with no pack registered the picker offers the way in instead of omitting the section.
  'chat.scope.noPacks': 'No knowledge packs yet.',
  'chat.scope.addPacks': 'Add packs…',
  'chat.scope.archivedFallback': 'This project was archived — answering from your Library.',
  // Beta-feedback Phase 4 (#26/D71): the always-visible "Answering from:" chip near the composer.
  // Reframes the scope popover's trigger so the active retrieval scope is legible BEFORE asking —
  // one click still opens the same picker. The whole-library case names the corpus size instead of
  // the bare word "Library" so "answer from everything" reads as a deliberate breadth, not a default.
  'chat.scope.answeringFrom': 'Answering from: {source}',
  'chat.scope.wholeLibrary.one': 'your whole library — {count} document',
  'chat.scope.wholeLibrary.other': 'your whole library — {count} documents',
  // Attaching a file to an EXISTING whole-library documents chat offers a one-time narrow choice
  // (#26/D71), sticky per conversation once answered.
  'chat.scope.narrowTitle': 'Answer from just this file?',
  'chat.scope.narrowBody':
    'You added {name}. Ask only this file, or keep answering from your whole library?',
  'chat.scope.narrowJust': 'Just this file',
  'chat.scope.narrowWhole': 'Whole library',

  // ---- Chat — attach / drag-drop a file into a chat (plan §11.2/§13.5, Phase C) ----
  // German copy reviewed in the D-L7 pass (2026-06-14).
  'chat.attach.button': 'Attach files',
  'chat.attach.drop': 'Drop files to use them in this chat',
  'chat.attach.processing': 'Processing {name}…',
  // Screen-reader-only confirmation for the keyboard/picker path (UX-3) — paired with
  // `processing` in an aria-live region so attaching a file is audibly acknowledged.
  'chat.attach.added': 'Added {name} to this chat',
  'chat.attach.newDocChat': 'Started a new document chat for {name}',
  'chat.attach.failed': "Couldn't add {name} to this chat.",
  // FE-C: a Files-bearing drop that resolved to no on-disk file (a browser-origin drag) — surfaced
  // instead of failing silently. Pairs with the FE-A drop-path fix (full-audit-2026-06-29 follow-up).
  'chat.attach.dropUnsupported': "Couldn't add that — drag in a file saved on your computer.",
  // CH-6 (#148): the attach-import PROGRESS poll died (IPC failure) — the import itself may
  // still finish; the per-file failure banner would have been lost, so say so honestly.
  'chat.attach.trackFailed': "Couldn't follow the file import — check Documents for the result.",
  // #570: an attachment that failed because it needs OCR — what to do in Documents, and that the
  // file then joins this chat by itself (pinned in docs-ipc.test.ts). Rendered at display time.
  'chat.attach.scanned':
    "{name} looks like a scan, so it can't be read yet. In Documents, use Make searchable (OCR) on it. " +
    'It then joins this chat by itself — no need to attach it again.',
  'chat.attach.photoNeedsOcr':
    '{name} is a photo of a page, and reading it needs the OCR files, which are not installed ' +
    'yet. In Documents, use Download OCR files, then Try again on it. It then joins this chat ' +
    'by itself — no need to attach it again.',
  'chat.attach.goToDocuments': 'Go to Documents',

  // ---- Images — "Ask about an image" (image-understanding §5/§11, Phase V3) ----
  // Visual understanding of ONE local PNG/JPEG via a local vision model — distinct from OCR
  // (Documents) and from any image generation/editing (never built). Nothing is persisted.
  'images.title': 'Understand an image',
  'images.empty.body':
    'Ask questions about a screenshot, chart, form, receipt, or photo. Everything stays local.',
  // Availability card (§5.1) — reason-adaptive note + a CTA to AI Model + an OCR pointer.
  'images.avail.noModel': 'Image understanding needs a local vision model.',
  'images.avail.noRuntime': 'Image understanding needs the AI engine installed first.',
  'images.avail.incompatible': 'The installed vision model needs a newer AI engine.',
  'images.avail.damaged':
    'The installed vision model failed its file check. Download it again on the AI Model screen.',
  'images.avail.cta': 'Go to AI Model',
  'images.avail.ocrPointer': 'Scanned documents? Use Make searchable (OCR) under Documents.',
  // Drop zone (§5.2) — a large, focusable target; the "choose" button is the non-drag path.
  'images.drop.title': 'Drop an image here',
  'images.drop.choose': 'or choose an image',
  'images.drop.types': 'PNG, JPEG, or WEBP',
  // Shown while an analysis is running: a new upload is disabled (vision is one-at-a-time).
  'images.drop.busy': 'An analysis is running. Wait for it to finish to start another.',
  // Detail view → back to the upload + previous-results view.
  'images.back': 'Back to analyses',
  // Preview pane (§5.3).
  'images.preview.remove': 'Remove',
  'images.preview.replace': 'Replace',
  'images.preview.alt': 'Selected image',
  // Suggestion chips (§5.5): clicking FILLS the composer (no auto-send) so the user can edit.
  'images.chip.summarize': 'Summarize this image',
  'images.chip.summarize.prompt':
    'Summarize the visible content of this image. Mention anything important or unusual.',
  'images.chip.extractText': 'Extract visible text',
  'images.chip.extractText.prompt':
    'Extract the visible text you can read. Preserve line breaks where helpful. Say if any text is unclear.',
  'images.chip.explainChart': 'Explain this chart',
  'images.chip.explainChart.prompt':
    'Explain what this chart appears to show. Mention axes, labels, trends, and any uncertainty.',
  'images.chip.readForm': 'Read this form',
  'images.chip.readForm.prompt':
    "Identify the key fields and values visible in this form. Use 'unclear' where you cannot read something.",
  'images.chip.importantDetails': 'Find important details',
  'images.chip.importantDetails.prompt':
    'List the most important visible details. Do not infer anything that is not visible.',
  'images.chip.whatNotice': 'What should I notice?',
  'images.chip.whatNotice.prompt':
    'What should I notice in this image? Point out the most salient visible elements only.',
  // Question composer (§5.3).
  'images.composer.placeholder': 'Ask about this image…',
  'images.composer.ask': 'Ask',
  // Answer thread (§5.4).
  'images.answer.localNote': 'Generated locally from the selected image.',
  'images.answer.copy': 'Copy',
  'images.answer.copied': 'Copied',
  // full-audit 2026-07-11 CODE-36: a failed copy gets the PreviewModal-style feedback toast.
  'images.answer.copyFailed': 'Could not copy to the clipboard',
  'images.answer.tryAgain': 'Try again',
  'images.answer.reading': 'Reading the image…',
  'images.answer.starting': 'Starting the vision model…',
  'images.answer.stop': 'Stop',
  'images.answer.stopped': 'Stopped.',
  // Friendly error rows (§5.6) — a CODE is mapped here; raw model/runtime text never shows.
  'images.err.tooLarge': 'This image is too large to analyze. Try a smaller image.',
  'images.err.unsupported': "That file type isn't supported. Choose a PNG, JPEG, or WEBP.",
  // #124: HEIC detected by extension — specific remedy instead of the generic unsupported copy.
  'images.err.heic': "iPhone HEIC photos aren't supported yet. Convert the photo to JPEG first.",
  // #539: a PDF detected by extension or type — points to OCR, with a button to Documents.
  'images.err.pdf': 'This screen reads one picture, not a PDF. For a scanned PDF, use Make searchable (OCR) under Documents.',
  'images.err.pdfAction': 'Go to Documents',
  'images.err.decodeFailed':
    "That image couldn't be opened. It may be damaged or in an unsupported format.",
  'images.err.multiDrop': 'Drop one image at a time.',
  'images.err.runtimeFailed': "The vision model couldn't start. Try again, or pick another model.",
  // #530: another model would not help — the OS refused the engine program.
  'images.err.engineCannotRun': "The AI engine can't run on this computer. The AI Model screen says what is missing.",
  'images.err.modelDamaged':
    'The vision model failed its file check, so it wasn\'t started. Download it again on the AI ' +
    'Model screen.',
  'images.err.emptyResponse': 'No answer came back for that image. Try rephrasing your question.',
  // #120 item 1: a BLANK question is an input problem, not an empty model answer.
  'images.err.emptyQuestion': 'Type a question about the image first.',
  // #123: the two user-actionable runtime failures get their own remedies (they used to
  // collapse into the generic runtimeFailed copy).
  'images.err.timedOut': 'This is taking too long. Try a smaller image, or ask again.',
  'images.err.contextExceeded':
    'This conversation has grown too long for this image. Ask a shorter question, or start a new analysis.',
  'images.err.busy': 'Working on the previous question…',
  // full-audit 2026-07-11 CODE-36/34: a saved-analysis open that FAILED (vs one that vanished,
  // which just resyncs the list) and a delete that failed — both used to be silent/mislabelled.
  'images.err.openFailed': "That analysis couldn't be opened. Try again.",
  'images.err.deleteFailed': "That analysis couldn't be deleted. Try again.",
  // #122: the bulk clear shares the CODE-34 honesty contract with the per-entry delete.
  'images.err.clearFailed': "The history couldn't be cleared. Try again.",
  // History (image-understanding history): saved analyses, encrypted at rest, deletable.
  'images.history.title': 'History',
  'images.history.empty': 'Images you analyze will appear here.',
  // The in-flight analysis, shown as the top row of the results list while it runs.
  'images.history.running': 'Analysis running…',
  'images.history.runningOpen': 'View the running analysis',
  'images.history.turns.one': '{count} question',
  'images.history.turns.other': '{count} questions',
  'images.history.delete': 'Delete',
  // DOC-11 (#150): per-row accessible name — names the object so rows are distinct to AT.
  'images.history.deleteAria': 'Delete {title}',
  'images.history.deleted': 'Removed from history',
  'images.history.delete.title': 'Delete this image?',
  'images.history.delete.confirm': 'Delete',
  'images.history.delete.body':
    '“{title}” and its answers will be permanently removed from this drive.',
  'images.history.delete.body@computer':
    '“{title}” and its answers will be permanently removed from this computer.',
  // #122: per-entry + total stored size, and the bulk clear (disk is the scarce resource on a
  // portable drive — the list says what it costs, and one action gives it all back).
  'images.history.total': 'Total: {size}',
  'images.history.clear': 'Clear history',
  'images.history.clear.title': 'Clear image history?',
  'images.history.clear.confirm': 'Clear history',
  'images.history.clear.body':
    'All saved analyses ({size}) and their stored images will be permanently removed from this drive.',
  'images.history.clear.body@computer':
    'All saved analyses ({size}) and their stored images will be permanently removed from this ' +
    'computer.',
  'images.history.cleared': 'Image history cleared',

  // ---- Translate screen (TranslateGemma wave, plan §2 D6, TG-4) ----
  // Live TEXT translation on the local TranslateGemma sidecar. Everything stays local; nothing is
  // persisted. (Document drag-and-drop translation is TG-5.)
  'translate.title': 'Translate text',
  'translate.lead':
    'Type or paste text, pick the languages, and translate it locally. Nothing leaves this drive.',
  'translate.lead@computer':
    'Type or paste text, pick the languages, and translate it locally. Nothing leaves this ' +
    'computer.',
  // Brief placeholder while the first availability read resolves.
  'translate.starting': 'Getting the translation model ready…',
  // Availability EmptyState (the O2 install path) — a friendly refusal + a deep link to AI Model.
  'translate.avail.noModel': 'Translation needs the translation model.',
  'translate.avail.hint': 'Download it once on the AI Model screen — then translation works fully offline.',
  'translate.avail.cta': 'Go to AI Model',
  // Language bar.
  'translate.from': 'From',
  'translate.to': 'To',
  'translate.swap': 'Swap languages',
  // Input pane.
  'translate.input.label': 'Text to translate',
  'translate.input.placeholder': 'Type or paste the text to translate…',
  'translate.action': 'Translate',
  'translate.stop': 'Stop',
  // Output pane.
  'translate.output.label': 'Translation',
  'translate.output.empty': 'The translation will appear here.',
  'translate.working': 'Translating…',
  'translate.copy': 'Copy',
  'translate.copied': 'Copied',
  // The muted device hint (issue #42 reopen — the chat #36 analogue): where the LAST translation
  // sidecar start landed. The partial-offload form is the important one — under GPU auto-offload a
  // large resident chat model can leave the translator only part of the graphics memory, which
  // then runs at roughly processor speed and otherwise reads as "GPU translation not working".
  'translate.device.gpu': 'Translation runs on the graphics card (GPU, {done}/{total} layers)',
  'translate.device.gpuUnknown': 'Translation runs on the graphics card (GPU)',
  // The two STARVED forms name the CAUSE on the fact line itself, not only in the remedy under it
  // (issue #42, owner decision 2026-09-08): "about processor speed" alone stated the symptom, and
  // a user who reads no further has nothing to act on. "Usually" is deliberate — a resident chat
  // model is the common cause, not the only one (another app can hold the card just as well).
  'translate.device.gpuPartial':
    'Translation runs only partly on the graphics card ({done}/{total} layers) — the graphics ' +
    'memory was mostly taken, usually by the chat model, so it runs at about processor speed',
  // The fully-starved fit (0 layers): "runs only partly on the graphics card (0/49 layers)" was
  // self-contradictory — nothing runs on the graphics card (full-audit 2026-07-11 CODE-23).
  'translate.device.gpuNone':
    'Translation runs on the processor — the graphics memory was fully taken, usually by the ' +
    'chat model, so no layers fit on the graphics card (0/{total} layers)',
  'translate.device.cpu': 'Translation runs on the processor (CPU)',
  // #473: a processor start the headroom gate chose names its reason, like the starved forms above.
  'translate.device.cpuBesideChat':
    'Translation runs on the processor — the chat model is using the graphics memory, and ' +
    'translation would not fit beside it',
  'translate.device.cpuChatStarting':
    'Translation runs on the processor — a chat model was starting, and the chat model gets the ' +
    'graphics card first',
  'translate.device.cpuTooLarge':
    "Translation runs on the processor — the translation model does not fit in this graphics card's memory",
  'translate.device.title':
    'Where the translation model ran when it last started. It decides again on each start ' +
    '(it unloads about 2 minutes after the last translation).',
  // #42: these two used to repeat the cause and then give the remedy. With the cause on the fact
  // line above, they are the REMEDY only — the two lines no longer say the same thing twice.
  'translate.device.partialTitle':
    'To give the translator more of the card: use a smaller chat model, or stop it before ' +
    'translating. The translator re-fits on its next start (about 2 minutes after the last ' +
    'translation).',
  // CODE-23: the same remedy, worded for the none-fit outcome — here it is not "more of the
  // card" but the card at all.
  'translate.device.gpuNoneTitle':
    'To get the translator onto the card at all: use a smaller chat model, or stop it before ' +
    'translating. The translator re-fits on its next start (about 2 minutes after the last ' +
    'translation).',
  // Friendly error rows — a CODE is mapped here; raw model/runtime text never shows.
  'translate.err.noModel': 'The translation model is no longer available. Open the AI Model screen to install it.',
  'translate.err.badRequest': 'Pick a source and target language and enter some text to translate.',
  'translate.err.busy': 'A translation is already running. Wait for it to finish, then try again.',
  'translate.err.docTaskBusy': 'A document task is running. Wait for it to finish, then translate.',
  'translate.err.runtimeFailed': "The translation model couldn't finish. Try again, or a shorter text.",
  'translate.err.startFailed':
    "The translation model couldn't start — the device may be low on memory. Close other apps or restart HilbertRaum, then try again.",
  // #530: not a memory problem — the OS refused the engine program.
  'translate.err.engineCannotRun': "The AI engine can't run on this computer. The AI Model screen says what is missing.",
  'translate.err.modelDamaged':
    'The translation model failed its file check, so it wasn\'t started. Download it again on the AI ' +
    'Model screen.',
  'translate.err.empty': 'No translation came back. Try again, or rephrase the text.',
  'translate.err.sameLang': 'Pick two different languages.',
  // #160 (BE-3): the finite paste bound (TRANSLATE_MAX_TEXT_CHARS — keep the number in sync).
  'translate.err.tooLong':
    'The text is too long to translate here (over 200,000 characters). Split it into smaller ' +
    'parts, or save it as a file and translate it as a document.',

  // ---- Document drag-and-drop translation (TG-5, plan §2 D7) ----
  // A dropped/picked document is imported as a Temporary doc, translated on the existing
  // translation doc-task, and the materialized Markdown is shown here (Export / Show in Documents).
  'translate.drop.title': 'Or drop a document to translate',
  'translate.drop.choose': 'or choose a document',
  'translate.drop.types': 'PDF, Word, Markdown, or text — translated into the chosen language.',
  // Progress + result.
  'translate.file.importing': 'Reading the document…',
  'translate.file.progress': 'Translating… ({done}/{total})',
  // #165 (P-3): honest phase labels for the two count-less stretches of a document translation.
  'translate.file.preparing': 'Preparing the translation — reading the document…',
  'translate.file.saving': 'Saving the translated document…',
  'translate.file.truncated':
    'Showing the start of the translation — export it or open it in Documents for the whole document.',
  'translate.file.export': 'Export…',
  'translate.file.exported': 'Document exported',
  'translate.file.show': 'Show in Documents',
  'translate.file.reset': 'Translate another document',
  // #161 (FE-5): the polite live-region ping when a document translation finishes — the panel
  // swap after minutes of silence was never announced to assistive tech.
  'translate.file.doneAnnounce': 'Document translation finished. The result is shown.',
  // Issue #58 — the at-a-glance completeness warnings next to a finished translation. The
  // {pages} value is preformatted ("3" / "3–4, 7"); count = total missing pages / failed parts.
  'translate.file.gapPages.one':
    '⚠ Page {pages} of the original could not be translated — it contains no readable text ' +
    '(it may be a scanned page). The output marks the gap.',
  'translate.file.gapPages.other':
    '⚠ Pages {pages} of the original could not be translated — they contain no readable text ' +
    '(they may be scanned pages). The output marks each gap.',
  'translate.file.failedParts.one':
    '⚠ {count} part could not be translated — the original text is kept at the marked place in the output.',
  'translate.file.failedParts.other':
    '⚠ {count} parts could not be translated — the original text is kept at the marked places in the output.',
  // Friendly file-path errors — a CODE is mapped here; a backend friendly message shows verbatim.
  'translate.file.err.multiDrop': 'Drop one document at a time.',
  'translate.file.err.noPath':
    'That item has no file on disk. Drag a document from a folder, or use “choose a document”.',
  'translate.file.err.unsupported':
    "That file type can't be translated. Try a PDF, Word, Markdown, or text file.",
  'translate.file.err.scanned':
    'This PDF looks like a scan with no readable text. Make it searchable first in Documents — “Make ' +
    'searchable (OCR)” — then translate it.',
  'translate.file.err.scannedAction': 'Go to Documents',
  'translate.file.err.importFailed': "The document couldn't be read. Try again.",
  'translate.file.err.runtimeFailed': "The document couldn't be translated. Try again.",

  // ---- Evidence review (EP-1 plan §7 — ReviewScreen.tsx + chat entry points) ----
  // Entry points (spec §9): the per-message action + the quiet sources-disclosure footer action.
  'review.action.start': 'Review evidence',
  'review.action.continue': 'Continue review',
  'review.entry.sources': 'Review answer and sources',
  'review.status.draft': 'Draft',
  'review.status.ready': 'Ready',
  // P4 freshness overlay (spec §18.4/§9.4): Outdated is an ADDITIONAL chip — it never
  // replaces Draft/Ready (outdated must not erase the completion fact).
  'review.status.outdated': 'Outdated',
  // Ready-state read-only hint (review FIX-1): item-level editing refuses while ready.
  'review.readonlyHint': 'Marked ready — reopen the review to edit.',
  // ---- P4: Outdated banner + acknowledge (spec §15.5/§21.3/§28.6) ----
  'review.outdated.title': 'This review is outdated.',
  'review.outdated.answerChanged': 'The answer text no longer matches the reviewed snapshot.',
  'review.outdated.coverageChanged':
    'The recorded coverage metadata no longer matches the reviewed snapshot.',
  'review.outdated.sourcesChanged.one':
    '{count} source document has changed since this review was created.',
  'review.outdated.sourcesChanged.other':
    '{count} source documents have changed since this review was created.',
  // §21.3: the user's options — keep, acknowledge, or ask again. Decisions stay intact.
  'review.outdated.keepNote':
    'Your recorded decisions are unchanged. You can keep the historical review, acknowledge the change, or ask again in chat and start a new review.',
  'review.outdated.acknowledge': 'Acknowledge change',
  'review.outdated.acknowledgedAt': 'Change acknowledged {date}.',
  'review.outdated.exportHint': 'Acknowledge the change before exporting an evidence pack.',
  // Screen chrome
  'review.back': 'Back to chat',
  'review.rename': 'Rename',
  'review.rename.label': 'Review title',
  'review.rename.save': 'Save',
  'review.loading': 'Loading review…',
  'review.notFound': 'This review could not be found. It may have been deleted.',
  // #807: the lead above a failed open's own message (a locked workspace, a read error), which shows as the detail.
  'review.openFailed': 'This review could not be opened.',
  'review.question.toggle': 'Question',
  'review.answerPane.aria': 'Answer under review',
  // Auto-save status (plan §7.5) — quiet text, never an unlabeled spinner (guidelines §6).
  'review.autosave.saving': 'Saving…',
  'review.autosave.saved': 'Saved',
  'review.autosave.error': 'Some changes could not be saved yet.',
  'review.autosave.retry': 'Try again',
  // #837: the card shown instead of another review while the open one still has edits a failed
  // write left unsaved. {title} = that open review's title. Its buttons: Try again
  // (review.autosave.retry), review.unsaved.discard, and Back to chat (review.back).
  'review.unsaved.body':
    'Some changes to “{title}” could not be saved yet, so the other review was not opened. Try ' +
    'again, or discard those changes and open it.',
  'review.unsaved.discard': 'Discard changes and open',
  // Evidence pane honesty captions (spec §11.4/§24.3). The whole-document caption is the
  // load-bearing "provenance, not citations" claim — asserted by exact key in tests.
  'review.evidence.title': 'Evidence',
  'review.evidence.captionRelevance':
    'The sources shown are the excerpts supplied to the local AI model for this answer.',
  'review.evidence.captionWholeDoc':
    'This answer was derived through whole-document analysis. The sections shown are provenance, not individual sentence citations.',
  'review.evidence.captionBeginning':
    'This answer covers only the beginning of the document. The sections shown are provenance, ' +
    'not individual sentence citations. They may include sections that this answer does not ' +
    'cover.',
  'review.evidence.captionBeginningSeveral':
    'This answer does not fully cover all of the documents. The sections shown are provenance, ' +
    'not individual sentence citations. They may include sections that this answer does not ' +
    'cover.',
  'review.evidence.captionStructured':
    'This answer used locally extracted data. The source passages behind the extraction are shown below.',
  'review.evidence.none':
    'This answer has no persisted source excerpts. You can record a general review, but source-level verification is unavailable.',
  'review.disclaimer':
    'A citation shows where information came from. It does not by itself prove that the answer is correct.',
  // P5 large-set navigation (spec §25.6): filter + stepped reveal over the capped list.
  'review.evidence.filterLabel': 'Filter sources',
  'review.evidence.filterPlaceholder': 'Filter by title or text…',
  'review.evidence.filterClear': 'Clear filter',
  'review.evidence.filterNone': 'No sources match your filter.',
  'review.evidence.shownCount': '{shown} of {total} sources shown',
  // The reveal control counts SOURCES — the cards it uncovers are source cards, and the
  // line right above it already says "{shown} of {total} sources shown". (It used to reuse
  // the chat's "…more sections" copy, which contradicted its own neighbour.)
  'review.evidence.more.one': 'and {count} more source',
  'review.evidence.more.other': 'and {count} more sources',
  // P5 (spec §23): the visible line tying the pane to the selected item; it is also the
  // pane region's programmatic DESCRIPTION (`aria-describedby` on the region element).
  'review.evidence.linkingItem': 'Linking evidence for review item {n}',
  // Evidence cards
  'review.source.kind.direct_excerpt': 'Direct excerpt',
  'review.source.kind.whole_document_provenance': 'Whole-document provenance',
  'review.source.kind.document_section': 'Section of the document',
  'review.source.kind.structured_record': 'Extracted record',
  'review.source.unresolved': 'Source identity could not be determined',
  // ZIM wave (#294 review M11): DISTINCT from the legacy document claim above — an archive
  // article was never resolvable against a workspace document in the first place.
  'review.source.archive':
    'Knowledge-pack article — its identity and content cannot be verified against the workspace',
  'review.source.missingAtCreation': 'Source was not available when this review was created',
  // P4 per-card freshness badges (spec §15.4/§15.5 copy; text + icon, never color-only).
  // Unresolved sources keep ONLY the unresolved badge — their current state cannot be
  // verified, and must never be presented as "changed".
  'review.source.changed': 'The source document has changed since this review was created',
  'review.source.missingNow':
    'This source is no longer present in the workspace. The persisted excerpt remains in this review.',
  'review.source.cannotVerify': 'The current state of this source cannot be verified',
  // P4 source-in-context (D-5, spec §10.2.4): stored extracted text around the excerpt.
  'review.sourceContext.open': 'Open source in context',
  'review.sourceContext.title': 'Source in context',
  'review.sourceContext.loading': 'Loading stored text…',
  'review.sourceContext.failed': 'The stored text for this source could not be loaded.',
  'review.sourceContext.hashMatch': 'The stored document hash matches the review snapshot.',
  'review.sourceContext.hashMismatch':
    'The source document has changed since this review was created.',
  'review.sourceContext.hashUnknown':
    'The current document state cannot be verified against the review snapshot.',
  'review.sourceContext.missing':
    'This source was available when the answer was created but is no longer present in the workspace. The persisted excerpt remains in this review where available.',
  'review.sourceContext.notLocated':
    'The persisted excerpt could not be located in the current stored text. It is shown below as recorded at review creation.',
  'review.sourceContext.storedNote':
    'Context comes from the stored text extracted at import — the source file itself is not opened.',
  'review.sourceContext.excerptHeading': 'Persisted excerpt',
  'review.link.add': 'Link to item',
  'review.link.remove': 'Remove link',
  'review.link.cited': 'Cited by the answer',
  'review.link.reviewer': 'Reviewer linked',
  'review.link.selectHint': 'Select a review item to link or unlink evidence.',
  'review.relation.label': 'Relation',
  'review.relation.none': 'No flag',
  'review.relation.supports': 'Supports',
  'review.relation.qualifies': 'Qualifies',
  'review.relation.contradicts': 'Contradicts',
  'review.relation.context': 'Context only',
  // Review items
  'review.item.aria': 'Review item {n}',
  'review.item.noMarker': 'No direct source marker in this text',
  'review.item.wholeDocDerived': 'Derived through whole-document analysis',
  'review.item.sectionsDerived': 'Derived from document sections',
  'review.item.noteLabel': 'Note',
  'review.item.notePlaceholder': 'Add a note (optional)',
  'review.item.viewEvidence': 'View evidence',
  // ---- P5 reviewer text selections (spec §12.1 "Review separately"; plan §10) ----
  // The selection surface shows the item's ORIGINAL snapshot text (the string the stored
  // offsets index into), not the formatted rendering — stated honestly in the hint.
  'review.selection.start': 'Review a passage separately',
  'review.selection.hint':
    'Select the passage in the original text below (shown without formatting), then choose “Review separately”.',
  'review.selection.surfaceAria': 'Original text of review item {n}',
  'review.selection.add': 'Review separately',
  'review.selection.close': 'Done',
  'review.selection.added': 'Passage added as its own review item.',
  // The friendly refusal (plan §10: refused offsets are a hint, never a crash) — the
  // service rejects misaligned offsets rather than guessing at a repair.
  'review.selection.refused':
    'That selection could not be added. Select the passage again and retry.',
  'review.item.selectionTag': 'Reviewer text selection',
  'review.selection.remove': 'Remove selection',
  // Decisions (spec §14.1/§24.2) — the persisted machine values never change; display only.
  'review.decision.groupAria': 'Decision',
  'review.decision.supported': 'Reviewed — supported',
  'review.decision.partly_supported': 'Reviewed — partly supported',
  'review.decision.not_supported': 'Reviewed — not supported',
  'review.decision.follow_up': 'Needs follow-up',
  'review.decision.not_reviewed': 'Not reviewed',
  'review.decision.not_applicable': 'Not applicable',
  // Bulk actions (spec §14.4 — conservative; "mark all supported" must NOT exist, tested).
  'review.bulk.menu': 'Bulk actions',
  'review.bulk.headingsNa': 'Mark headings Not applicable',
  'review.bulk.followUp': 'Mark undecided as Needs follow-up',
  'review.bulk.clear': 'Clear all decisions',
  'review.bulk.clearConfirmTitle': 'Clear all decisions?',
  'review.bulk.clearConfirmBody':
    'Every decision in this review goes back to Not reviewed. Notes are kept.',
  'review.bulk.clearConfirm': 'Clear decisions',
  // Footer + progress (D-7 wording: decided/required, "not applicable" counts as decided)
  'review.progress': '{decided} of {required} decided',
  'review.progress.followUps.one': '{count} follow-up',
  'review.progress.followUps.other': '{count} follow-ups',
  'review.footer.summary': 'Review summary',
  // Summary view (spec §11.6). Phase 3 mounts the "Create evidence pack" action here.
  'review.summary.status': 'Status',
  'review.summary.decisions': 'Decisions',
  'review.summary.sources': 'Sources',
  'review.summary.sourcesCount.one': '{count} source',
  'review.summary.sourcesCount.other': '{count} sources',
  'review.summary.sourcesUnresolved.one': '{count} source identity could not be determined',
  'review.summary.sourcesUnresolved.other': '{count} source identities could not be determined',
  // ZIM wave (#294 review M11): archives are excluded from sourcesUnresolved above — this is
  // their own, distinct count.
  'review.summary.sourcesArchive.one':
    '{count} source is a knowledge-pack article that cannot be verified against the workspace',
  'review.summary.sourcesArchive.other':
    '{count} sources are knowledge-pack articles that cannot be verified against the workspace',
  'review.summary.sourcesMissing.one':
    '{count} source was not available when this review was created',
  'review.summary.sourcesMissing.other':
    '{count} sources were not available when this review was created',
  // P4 at-open freshness lines (spec §10.4 "Missing or changed source documents").
  'review.summary.sourcesChangedNow.one':
    '{count} source document has changed since this review was created',
  'review.summary.sourcesChangedNow.other':
    '{count} source documents have changed since this review was created',
  'review.summary.sourcesMissingNow.one':
    '{count} source document is no longer present in the workspace',
  'review.summary.sourcesMissingNow.other':
    '{count} source documents are no longer present in the workspace',
  'review.summary.truncated':
    'The generated answer may be incomplete — it was cut off at the model’s output limit.',
  // #600/#612: the answer under review ended early — keyed by the snapshot's `answerEndedEarly`.
  // Also the evidence pack's line, so it is worded for a reader other than the person who stopped it.
  'review.summary.stopped.model':
    'The generated answer is incomplete — the AI model was stopped or switched before it was finished.',
  'review.summary.stopped.user': 'The generated answer is incomplete — it was stopped before it was finished.',
  'review.summary.stopped.lock':
    'The generated answer is incomplete — the workspace was locked or the app was closed before it was finished.',
  'review.summary.generation': 'Generation details',
  'review.summary.model': 'Model',
  'review.summary.generatedAt': 'Generated',
  'review.summary.appVersion': 'App version',
  'review.summary.skill': 'Skill',
  'review.summary.unavailable': 'Unavailable',
  'review.summary.reviewerLabel': 'Reviewer',
  'review.summary.reviewerPlaceholder': 'Your name or label (optional)',
  'review.summary.generalNote': 'General note',
  'review.summary.generalNotePlaceholder': 'Overall observations (optional)',
  'review.summary.exports': 'Export history',
  'review.summary.markReady': 'Mark review ready',
  'review.summary.reopen': 'Reopen review',
  'review.summary.gateHint':
    'Every answer block needs a decision before the review can be marked ready ({decided} of {required} decided). Not applicable counts as decided.',
  'review.toast.ready': 'Review marked ready.',
  'review.completedAt': 'Completed {date}',
  // D-2 delete-confirm warning (spec §25.4). `.unknown` is the honest fallback when the
  // count could not be read — never silence about a cascade.
  'review.deleteWithConversation.one':
    '{count} evidence review attached to this conversation will also be deleted.',
  'review.deleteWithConversation.other':
    '{count} evidence reviews attached to this conversation will also be deleted.',
  'review.deleteWithConversation.unknown':
    'Any evidence reviews attached to this conversation will also be deleted.',

  // ---- Evidence-pack export (EP-1 plan §8 — summary panel + status line) ----
  'review.status.lastExported': 'Last exported {date}',
  'review.export.action': 'Create evidence pack',
  'review.export.title': 'Export evidence pack',
  // Spec §24.3 encryption-boundary warning — shown in the panel on every platform (and in
  // the macOS save sheet via the dialog `message`).
  'review.export.encryptionWarning':
    'This exported file is stored outside the encrypted HilbertRaum workspace and is not protected by your workspace password.',
  // Shown only when the pack's language differs from the UI language (`packLanguageLineKey`,
  // i18n record D-L11). One full sentence per pack language, never a `{language}` slot:
  // a language name inside a sentence needs a case ending or lower case in many translations.
  'review.export.packLanguage.en': 'This pack will be written in English.',
  'review.export.packLanguage.de': 'This pack will be written in German.',
  'review.export.options': 'Include in the pack',
  'review.export.optNotes': 'Reviewer notes',
  'review.export.optExcerpts': 'Source excerpts',
  'review.export.optHashes': 'Document hashes',
  'review.export.optUnreviewed': 'Unreviewed items',
  'review.export.optTechnical': 'Technical details',
  // P6 (plan §11): the export format choice — HTML default, PDF via printToPDF (D-1).
  'review.export.format': 'File format',
  'review.export.formatHtml': 'HTML — self-contained web page',
  'review.export.formatPdf': 'PDF — print-ready (A4)',
  'review.export.confirm': 'Export pack…',
  'review.export.cancel': 'Close',
  'review.export.done': 'Evidence pack exported.',
  'review.export.error': 'The evidence pack could not be exported. No file was written.',
  // #807: the lead above every failed export's own message (true for each, including a file that was saved but not
  // recorded, which review.export.error's "No file was written" is not); a refused flush keeps review.export.error.
  'review.export.failed': 'The evidence pack export did not finish.',
  'review.export.copyHash': 'Copy SHA-256',
  'review.export.hashCopied': 'SHA-256 copied to the clipboard.',

  // ---- Evidence-pack contents (plan §8.2 — localized AT GENERATION into the exported
  // HTML from the pack's language option; a persisted pack is a frozen snapshot and is
  // never re-localized later). Reused in the pack: review.status.*, review.decision.*,
  // review.relation.*, review.link.cited/.reviewer, review.summary.unavailable/.truncated,
  // review.summary.sourcesUnresolved/.sourcesMissing/.sourcesArchive, chat.sources.marker. ----
  'packExport.docTitle': 'Evidence pack',
  'packExport.privacy': 'Created locally by HilbertRaum. No cloud services were involved.',
  'packExport.disclaimer':
    'A citation shows where information came from. It does not by itself prove that the answer is correct.',
  'packExport.support': 'This pack supports human review; it is not a certification.',
  'packExport.meta.packId': 'Pack ID',
  'packExport.meta.generatedAt': 'Generated',
  'packExport.meta.status': 'Review status',
  'packExport.meta.format': 'Format',
  'packExport.meta.formatValue': 'Self-contained HTML · pack schema v{version}',
  // P6: the PDF artifact's honest self-description (FIX-1) — a print of the same pack
  // template, never claiming to BE the HTML file.
  'packExport.meta.formatValuePdf':
    'PDF — printed from the same evidence-pack template · pack schema v{version}',
  'packExport.section.qa': 'Question and answer',
  'packExport.qa.question': 'Question',
  'packExport.qa.answer': 'Answer',
  'packExport.qa.noQuestion': 'No question was recorded for this answer.',
  'packExport.qa.verbatim':
    'The answer is reproduced verbatim as plain text, exactly as frozen when the review was created.',
  'packExport.section.summary': 'Review summary',
  'packExport.summary.reviewer': 'Reviewer',
  'packExport.summary.created': 'Review created',
  'packExport.summary.updated': 'Last updated',
  'packExport.summary.completed': 'Marked ready',
  'packExport.summary.lastExported': 'Previous export',
  'packExport.summary.decisions': 'Decisions',
  'packExport.summary.progress': 'Required items decided: {decided} of {required}',
  'packExport.summary.followUps': 'Outstanding follow-ups: {count}',
  'packExport.summary.generalNote': 'General note',
  'packExport.summary.noGeneralNote': 'No general note was recorded.',
  'packExport.excluded.notes': 'Reviewer notes were excluded from this pack by export options.',
  'packExport.excluded.excerpts': 'Source excerpts were excluded from this pack by export options.',
  'packExport.section.items': 'Item-by-item review',
  'packExport.item.number': 'Item {n}',
  'packExport.item.heading': 'Heading',
  'packExport.item.selection': 'Reviewer selection',
  'packExport.item.decision': 'Decision',
  'packExport.item.note': 'Reviewer note',
  'packExport.item.evidence': 'Linked evidence',
  'packExport.item.noEvidence': 'No evidence linked to this item.',
  'packExport.items.unreviewedExcluded.one':
    '{count} unreviewed item was excluded from this pack by export options.',
  'packExport.items.unreviewedExcluded.other':
    '{count} unreviewed items were excluded from this pack by export options.',
  'packExport.section.evidence': 'Evidence register',
  'packExport.evidence.none': 'No source excerpts or provenance were persisted for this answer.',
  'packExport.evidence.kindDirect': 'Direct excerpt — supplied to the local model for this answer',
  'packExport.evidence.kindProvenance':
    'Whole-document provenance — not an individual sentence citation',
  // #1140: in place of the line above when the answer covers only the beginning (see `coverage.modeBeginning`).
  'packExport.evidence.kindSection': 'Section of the document — not an individual sentence citation',
  'packExport.evidence.kindStructured': 'Structured extraction record',
  'packExport.evidence.page': 'Page {n}',
  'packExport.evidence.sectionLabel': 'Section',
  // ZIM wave (#294 review M11): the archive card's readable pack line + its mono locator.
  'packExport.evidence.archive': 'Knowledge pack',
  'packExport.evidence.packId': 'Pack id',
  'packExport.evidence.article': 'Article',
  'packExport.evidence.excerpt': 'Persisted excerpt',
  'packExport.evidence.noExcerpt': 'No excerpt was persisted for this source.',
  'packExport.evidence.relations': 'Reviewer relations',
  'packExport.evidence.identityUnresolved':
    'The identity of this source document could not be verified against the workspace.',
  // M11: DISTINCT from the legacy document claim above — never both on one card.
  'packExport.evidence.archiveIdentity':
    'This source is an article from a knowledge pack (ZIM archive), not a workspace document. Its identity and content are not verified against the workspace; the pack id and article path identify it.',
  'packExport.evidence.missingAtCreation':
    'This source document was already missing from the workspace when the review was created.',
  // P4 at-export per-card states (spec §15.4/§15.5 wording).
  'packExport.evidence.changedSince':
    'The source document has changed since this review was created.',
  'packExport.evidence.missingNow':
    'This source was available when the answer was created but is no longer present in the workspace. The persisted excerpt remains in this pack where available.',
  'packExport.section.coverage': 'Coverage and limitations',
  // Spec §24.3 honesty copy, verbatim.
  'packExport.coverage.modeRelevance':
    'The sources shown are the excerpts supplied to the local AI model for this answer.',
  'packExport.coverage.modeWholeDoc':
    'This answer was derived through whole-document analysis. The sections shown are provenance, not individual sentence citations.',
  // #1140: an answer that covers only the beginning. The first or the second line leads the section (one document, or
  // more than one in the evidence register); the third stands in place of `modeWholeDoc`.
  'packExport.coverage.beginningOnly': 'This answer covers only the beginning of the document.',
  'packExport.coverage.beginningOnlySeveral': 'This answer does not fully cover all of the documents.',
  'packExport.coverage.modeBeginning':
    'The sections shown are provenance, not individual sentence citations. They may include sections that this answer does not cover.',
  'packExport.coverage.modeStructured':
    'This answer is a structured extraction produced deterministically from the source documents.',
  'packExport.coverage.inputStatement':
    'Indexed sections available to the model (input coverage): {covered} of {total}.',
  'packExport.coverage.inputUnknown': 'No input-coverage information was recorded for this answer.',
  'packExport.coverage.noTruncationRecord': 'No output truncation was recorded for this answer.',
  'packExport.coverage.freshnessNote':
    'Source availability reflects the workspace at review creation; it was not re-verified for this export.',
  // P4 (spec §20.1/§28.6): the export pipeline re-checks stored availability facts at
  // generation — these record the re-check and every mismatch in the pack itself.
  'packExport.coverage.freshnessChecked':
    'Source availability was re-checked against the workspace when this pack was generated, by comparing stored document hashes. Source files were not re-read.',
  'packExport.coverage.outdated':
    'This review is outdated: the answer or at least one source document no longer matches the reviewed snapshot.',
  'packExport.coverage.answerChangedNow':
    'The answer text in the conversation no longer matches the snapshot reviewed here.',
  'packExport.coverage.coverageChangedNow':
    'The recorded coverage metadata no longer matches the reviewed snapshot.',
  'packExport.coverage.sourcesChangedNow.one':
    '{count} source document has changed since this review was created.',
  'packExport.coverage.sourcesChangedNow.other':
    '{count} source documents have changed since this review was created.',
  'packExport.coverage.sourcesMissingNow.one':
    '{count} source document is no longer present in the workspace.',
  'packExport.coverage.sourcesMissingNow.other':
    '{count} source documents are no longer present in the workspace.',
  'packExport.coverage.acknowledged': 'The reviewer acknowledged this change on {date}.',
  'packExport.section.sources': 'Source register',
  // #301 P6 (plan §9.23 (c)3 i): renamed from "Document" — the register's first column
  // header sits over archive rows too.
  'packExport.sources.colTitle': 'Source',
  'packExport.sources.colType': 'File type',
  // ZIM wave (#294 review M11): the type/availability values an archive row shows instead
  // of a mime type / the generic "cannot be verified" claim.
  'packExport.sources.typeArchive': 'Knowledge-pack article (ZIM archive)',
  'packExport.sources.colSha': 'SHA-256 at review time',
  'packExport.sources.colAvailability': 'Availability at review creation',
  'packExport.sources.colAvailabilityExport': 'Availability at export',
  'packExport.sources.availabilityAvailable': 'Available',
  'packExport.sources.availabilityMissing': 'Missing',
  'packExport.sources.availabilityChanged': 'Changed since review',
  'packExport.sources.availabilityUnknown': 'Cannot be verified',
  'packExport.sources.availabilityArchive': 'Archive article — not verifiable against the workspace',
  'packExport.sources.hashExcluded': 'Excluded by export options',
  'packExport.sources.pathNote': 'Original file paths are never included in an evidence pack.',
  'packExport.section.generation': 'Generation details',
  'packExport.generation.model': 'Model',
  'packExport.generation.modelId': 'Model ID',
  'packExport.generation.skill': 'Skill',
  'packExport.generation.generatedAt': 'Answer generated',
  'packExport.generation.appVersion': 'Application version',
  'packExport.generation.exportedAt': 'Pack generated',
  'packExport.generation.technical': 'Technical details',
  'packExport.generation.techMode': 'Recorded answer mode',
  'packExport.generation.techCoverage': 'Coverage counters',
  'packExport.generation.techSourceKeys': 'Source keys',
  'packExport.section.integrity': 'Integrity details',
  'packExport.integrity.hashNote':
    'The SHA-256 hash of this file is calculated after generation and recorded in the review’s export history inside the encrypted workspace. Recompute it to verify this file is unmodified.',
  'packExport.integrity.options': 'Export options',
  'packExport.integrity.optIncluded': 'Included',
  'packExport.integrity.optExcluded': 'Excluded'
} as const

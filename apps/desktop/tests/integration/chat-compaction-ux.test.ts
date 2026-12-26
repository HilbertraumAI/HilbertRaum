import { describe, it, expect } from 'vitest'
import type { Db } from '../../src/main/services/db'
import {
  appendMessage,
  buildChatMessages,
  COMPACTION_SUMMARY_INTRO,
  createConversation,
  generateAssistantMessage,
  getConversationContextUsage,
  getConversationSummaryMarker,
  getLatestCheckpoint,
  listConversationTurns,
  listMessages,
  writeCheckpoint
} from '../../src/main/services/chat'
import { getSettings, updateSettings } from '../../src/main/services/settings'
import type { ContextUsage } from '../../src/shared/types'
import { openFreshDb } from '../helpers/db-fixtures'
import { manifestsDirWith, rawManifest } from '../helpers/manifest-fixtures'
import { bundleOnly, NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'
import { WIDE_WINDOW, appendTurns, compactionRuntime } from '../helpers/compaction-fixtures'
import { recordingRuntime } from '../helpers/scripted-runtime'

// Phase 2 UX (context-compaction plan §5.1/§5.3/§5.4): the resting context-usage read, the
// transcript summary-marker reader, and the settings toggle that gates compaction. All deterministic
// and offline (a scripted runtime, a temp DB) — no Electron, no network.

function freshDb(): Db {
  return openFreshDb('compaction-ux')
}

describe('getConversationContextUsage (§5.1)', () => {
  it('reports { usedTokens, window } over the launched window and grows with history', () => {
    const db = freshDb()
    const conv = createConversation(db, { modelId: 'm' })
    const rt = compactionRuntime({ window: 8000 })

    appendTurns(db, conv.id, 4, 20)
    const small = getConversationContextUsage(db, rt, NO_MANIFEST_SOURCES, conv.id)
    expect(small.window).toBe(8000)
    expect(small.usedTokens).toBeGreaterThan(0)

    appendTurns(db, conv.id, 10, 50)
    const bigger = getConversationContextUsage(db, rt, NO_MANIFEST_SOURCES, conv.id)
    expect(bigger.window).toBe(8000)
    expect(bigger.usedTokens).toBeGreaterThan(small.usedTokens)
  })

  // #737 / #779: with no model running the meter fills against the window the NEXT start launches with
  // (`launchContextTokens` over the active model's manifest): the user's context-size override, else the manifest's
  // recommended size, else the legacy setting. The scratch manifests dir holds one chat model recommending 16,384
  // tokens; `settings.contextTokens` stays at its default 4,096.
  const RECOMMENDS_16K = 'recommends-16k'
  interface RestingChat {
    db: Db
    manifestsDir: string
    /** The resting meter with no model running, reading the manifests from `dir`. */
    read: (dir: string | null) => ContextUsage
  }
  function restingChat(activeModelId: string | null): RestingChat {
    const db = freshDb()
    const manifestsDir = manifestsDirWith(rawManifest({ id: RECOMMENDS_16K, recommended_context_tokens: 16384 }))
    updateSettings(db, { activeModelId })
    const conv = createConversation(db, { modelId: 'm' })
    appendTurns(db, conv.id, 14, 200) // ~5.6k estimated tokens: more than the default 4096 window keeps
    return {
      db,
      manifestsDir,
      read: (dir) => getConversationContextUsage(db, null, dir === null ? NO_MANIFEST_SOURCES : bundleOnly(dir), conv.id)
    }
  }

  it("uses the active model's recommended window when no model is running, and fits the history to it (#779)", () => {
    const { db, manifestsDir, read } = restingChat(RECOMMENDS_16K)
    expect(getSettings(db).contextTokens).toBe(4096)
    const usage = read(manifestsDir)
    expect(usage.window).toBe(16384)
    expect(usage.usedTokens).toBeGreaterThan(read(null).usedTokens) // fitted to 16,384, not to the legacy 4,096
  })

  it('honours the context-size override ahead of the manifest when no model is running (#737, #779)', () => {
    const { db, manifestsDir, read } = restingChat(RECOMMENDS_16K)
    updateSettings(db, { contextTokensOverride: 8192 })
    expect(read(manifestsDir).window).toBe(8192)
  })

  it.each([
    ['no model is active', null],
    ['the active model has no manifest', 'not-in-the-dir']
  ])('falls back to settings.contextTokens when no model is running and %s (#779)', (_label, activeModelId) => {
    const { db, manifestsDir, read } = restingChat(activeModelId)
    expect(read(manifestsDir).window).toBe(getSettings(db).contextTokens)
  })
})

describe('getConversationSummaryMarker (§5.3, D-b)', () => {
  it('places the marker before the first turn the checkpoint does NOT subsume', () => {
    const db = freshDb()
    const conv = createConversation(db, { modelId: 'm' })
    appendTurns(db, conv.id, 10, 20)
    const turns = listConversationTurns(db, conv.id)
    // Summarize through the 4th turn (index 3); the 5th (index 4) is the first kept verbatim.
    const coversThroughRowid = turns[3].rowid
    writeCheckpoint(db, { conversationId: conv.id, summary: 'SUMMARY of earlier turns', coversThroughRowid })

    const marker = getConversationSummaryMarker(db, conv.id)
    expect(marker).not.toBeNull()
    expect(marker!.summary).toBe('SUMMARY of earlier turns')
    // listMessages excludes the checkpoint row and is in the same order as the turns.
    expect(marker!.beforeMessageId).toBe(listMessages(db, conv.id)[4].id)
  })

  it('returns null when no checkpoint has been cut', () => {
    const db = freshDb()
    const conv = createConversation(db, { modelId: 'm' })
    appendTurns(db, conv.id, 4, 20)
    expect(getConversationSummaryMarker(db, conv.id)).toBeNull()
  })

  it('returns null when compaction is disabled (the assembly is ignoring the checkpoint)', () => {
    const db = freshDb()
    const conv = createConversation(db, { modelId: 'm' })
    appendTurns(db, conv.id, 10, 20)
    writeCheckpoint(db, {
      conversationId: conv.id,
      summary: 'SUMMARY',
      coversThroughRowid: listConversationTurns(db, conv.id)[3].rowid
    })
    updateSettings(db, { chatCompactionEnabled: false })
    expect(getConversationSummaryMarker(db, conv.id)).toBeNull()
  })
})

describe('chatCompactionEnabled toggle (§5.4) — false reproduces L1-only behaviour', () => {
  it('buildChatMessages injects the summary pair when enabled, ignores the checkpoint when disabled', () => {
    const db = freshDb()
    const conv = createConversation(db, { modelId: 'm' })
    appendTurns(db, conv.id, 10, 20)
    const turns = listConversationTurns(db, conv.id)
    writeCheckpoint(db, {
      conversationId: conv.id,
      summary: 'CHECKPOINTMARKER summary',
      coversThroughRowid: turns[3].rowid
    })

    // Enabled (default): the synthetic summary pair is injected and only post-checkpoint turns replay.
    const enabled = buildChatMessages(db, conv.id, WIDE_WINDOW)
    expect(enabled.some((m) => m.content.includes('CHECKPOINTMARKER'))).toBe(true)
    expect(enabled.some((m) => m.content.startsWith(COMPACTION_SUMMARY_INTRO))).toBe(true)
    const enabledTurns = enabled.filter((m) => m.role !== 'system')
    // summary pair (2) + the 6 post-checkpoint turns = 8 (vs 10 raw turns).
    expect(enabledTurns.length).toBe(2 + (turns.length - 4))

    // CB-6: an explicit `compactionOn` wins over the stored setting (still on here), so the prompt follows the turn's
    // one settings read even if the toggle flips mid-turn.
    const threadedOff = buildChatMessages(db, conv.id, WIDE_WINDOW, undefined, false)
    expect(threadedOff.some((m) => m.content.includes('CHECKPOINTMARKER'))).toBe(false)
    expect(threadedOff.filter((m) => m.role !== 'system').length).toBe(turns.length)

    // Disabled: no summary pair, FULL history replays — byte-identical to the pre-feature app.
    updateSettings(db, { chatCompactionEnabled: false })
    const disabled = buildChatMessages(db, conv.id, WIDE_WINDOW)
    expect(disabled.some((m) => m.content.includes('CHECKPOINTMARKER'))).toBe(false)
    expect(disabled.filter((m) => m.role !== 'system').length).toBe(turns.length)
  })

  it('generateAssistantMessage creates NO checkpoint and never calls the summarizer when disabled', async () => {
    const db = freshDb()
    const conv = createConversation(db, { modelId: 'm' })
    updateSettings(db, { chatCompactionEnabled: false })
    appendTurns(db, conv.id, 14, 90) // well over 0.85 × 2000 — would compact if enabled
    appendMessage(db, { conversationId: conv.id, role: 'user', content: 'the current question' })
    const rt = compactionRuntime({ window: 2000 })

    await generateAssistantMessage(db, rt, conv.id)
    expect(rt.summaryCalls).toHaveLength(0)
    expect(getLatestCheckpoint(db, conv.id)).toBeNull()

    // §5.4: with compaction off, a checkpoint cut while it was on is ignored by the prompt too. (That the turn passes
    // its one settings read rather than a second read is the toggle row's explicit `compactionOn` leg, above.)
    const conv2 = createConversation(db, { modelId: 'm' })
    appendTurns(db, conv2.id, 10, 20)
    writeCheckpoint(db, {
      conversationId: conv2.id,
      summary: 'CHECKPOINTMARKER summary',
      coversThroughRowid: listConversationTurns(db, conv2.id)[3].rowid
    })
    appendMessage(db, { conversationId: conv2.id, role: 'user', content: 'the next question' })
    const rec = recordingRuntime('answer', { contextWindow: 8000 }) // ~715 est. tokens: no L1 trim, under the trigger
    await generateAssistantMessage(db, rec, conv2.id)
    expect(rec.calls).toBe(1)
    expect(rec.lastMessages.some((m) => m.content.includes('CHECKPOINTMARKER'))).toBe(false)
    expect(rec.lastMessages.filter((m) => m.role !== 'system')).toHaveLength(11) // all 10 turns + the question, no pair
  })
})

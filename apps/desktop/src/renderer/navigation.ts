// Central navigation resolution (design-guidelines §2). The app has 8 real screens (Home is
// reached through the brand mark since the 2026-09-05 rail rework: rail = Chat · Documents ·
// Translate · Images ‖ AI Model · Performance ‖ Settings); everything else screens may ask
// for is a VIRTUAL target resolved here:
//   - 'performance'            → the Performance screen (2026-09 performance wave)
//   - 'ask-documents'          → Chat screen opened in documents mode
//   - 'documents:packs'        → Documents screen opened in its Knowledge-packs mode (§11.16 —
//     the header's "My documents | Knowledge packs" switch; plain 'documents' opens My documents)
//   - 'models:voice'           → AI Model screen opened on Browse, filtered to the Voice task (#527 —
//     the composer's dictation hint; plain 'models' opens the screen's own default view)
//   - 'models:images' / 'models:translation' → the same, filtered to the Images / Translation task
//     (#539 — the Images and Translate availability cards and the Documents row's "Get the
//     translation model…"): a button about a missing optional model lands on that model
//   - 'models:browse'          → AI Model screen opened on Browse with every task (app-update T8.10: the "After the
//     update" card's "Go to AI Model" when the card names new models)
//   - 'settings:privacy'       → Settings, "Privacy & data" tab
//   - 'settings:diagnostics'   → Settings, "Diagnostics (advanced)" tab
//   - 'settings:skills' / 'skills' → Settings, "Skills" tab (rail rework 2026-09-05: Skills
//     moved back from a rail destination into Settings; both spellings resolve there so every
//     entry point from either era keeps working).
//   - 'privacy' / 'diagnostics' → legacy aliases for the two above, from when these
//     were real screens; every old entry point (offline badge, banners, screen hints)
//     must keep working through them.
//   - 'updates'                → Settings, "Updates" tab (app-update T7.9 part C, rulings Q13)
// Pure function so the alias table is unit-testable without rendering the app shell.

import { createContext } from 'react'

export type ScreenId =
  | 'home'
  | 'chat'
  | 'documents'
  | 'translate'
  | 'images'
  | 'models'
  | 'performance'
  | 'settings'
  // Evidence review workspace (EP-1 plan §7.1): a full-window screen with NO nav-rail entry.
  // Deliberately NOT resolvable via resolveNavTarget — without a review/message id in App's
  // handoff slot the screen has nothing to show, so 'review' as a plain target falls through
  // to home and the screen is reachable ONLY via App.openReview (the chatScope idiom).
  | 'review'

// 'updates' (app-update T6.4b): the navigation target `updates` opens it (T7.9 part C, rulings Q13: Home's "Try again"
// on `UPD-FALLBACK`; T6.4b rulings Q8's "no caller opens it" no longer holds). The texts that name it still say where it
// is.
export type SettingsTab = 'general' | 'privacy' | 'skills' | 'updates' | 'diagnostics'

/**
 * App-update T7.9 part C (docs/app-updates.md §5.7 "The outcome notices' buttons", rulings Q13): the one request to
 * start an import that App hands Settings → Updates after Home's "Try again", taken once, as `App.openReview`'s hand-off
 * slot takes its id. App provides it around the Settings screen; the tab takes it when its import state has read.
 */
export interface UpdatesImportRequest {
  /** True while a request waits. */
  readonly pending: boolean
  /** Takes the request (it waits no more); true when one waited. */
  readonly take: () => boolean
}

export const UpdatesImportRequestContext = createContext<UpdatesImportRequest>({ pending: false, take: () => false })

export interface NavResolution {
  screen: ScreenId
  /** Set when the target picks a Settings tab (plain 'settings' opens General). */
  settingsTab?: SettingsTab
  /** Set when the target picks the Chat screen's composer mode. */
  chatMode?: 'chat' | 'documents'
  /** Set when the target picks the Documents screen's mode (plain 'documents' = My documents). */
  documentsMode?: 'documents' | 'packs'
  /** Set when the target opens the AI Model screen on one task's Browse list (#527, #539), or on Browse with every
   *  task (app-update T8.10). */
  modelsFocus?: ModelsFocus
}

/** The AI Model screen's deep-link focus: the task whose missing model the link is about; `browse`: Browse models with
 *  every task (the "After the update" card's "Go to AI Model" when it names new models, app-update T8.10). */
export type ModelsFocus = 'voice' | 'images' | 'translation' | 'browse'

export function resolveNavTarget(target: string): NavResolution {
  switch (target) {
    case 'ask-documents':
      return { screen: 'chat', chatMode: 'documents' }
    case 'documents':
      return { screen: 'documents', documentsMode: 'documents' }
    case 'documents:packs':
      return { screen: 'documents', documentsMode: 'packs' }
    case 'models:voice':
      return { screen: 'models', modelsFocus: 'voice' }
    case 'models:images':
      return { screen: 'models', modelsFocus: 'images' }
    case 'models:translation':
      return { screen: 'models', modelsFocus: 'translation' }
    case 'models:browse':
      return { screen: 'models', modelsFocus: 'browse' }
    case 'chat':
      return { screen: 'chat', chatMode: 'chat' }
    case 'settings':
      return { screen: 'settings', settingsTab: 'general' }
    case 'settings:privacy':
    case 'privacy':
      return { screen: 'settings', settingsTab: 'privacy' }
    case 'settings:diagnostics':
    case 'diagnostics':
      return { screen: 'settings', settingsTab: 'diagnostics' }
    case 'settings:skills':
    case 'skills':
      return { screen: 'settings', settingsTab: 'skills' }
    case 'updates':
      return { screen: 'settings', settingsTab: 'updates' }
    case 'home':
    case 'translate':
    case 'images':
    case 'models':
    case 'performance':
      return { screen: target }
    default:
      // Unknown target: land somewhere sensible rather than rendering nothing.
      // 'review' lands here ON PURPOSE (see the ScreenId note): the review screen is
      // meaningless without App's handoff slot, so it never resolves as a plain target.
      return { screen: 'home' }
  }
}

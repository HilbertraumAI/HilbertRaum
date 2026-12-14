import { vi } from 'vitest'
import type { PreloadApi } from '../../src/preload'
import { ENGINE_INSTALLED } from './model-fixtures'
import { updatesStatus } from './status'

// What the Settings Diagnostics tab and its siblings (the engine line, the Acceleration line) read from the
// engine that its suites used to leave unmocked (#832): the engine status, calm (installed, no version
// string, so the report carries no engine versions) and the engine-problem subscription; and (app-update
// T6.10b) the update status the "Prepared update" row and the policy line read, calm (no prepared drive, so
// the row says "none" and no policy line shows). `over` spreads last. A suite still stubs the rest of the tab
// (`getAppStatus`, `getDriveStatus`, `getPerformance`, …).

/** `getEngineStatus` answers an installed engine; `onEngineProblemsChanged` returns a no-op unsubscribe;
 *  `updatesStatus` answers the calm `updatesStatus()`. */
export function diagnosticsEngineStubs(over: Partial<PreloadApi> = {}): Partial<PreloadApi> {
  return {
    getEngineStatus: vi.fn<PreloadApi['getEngineStatus']>(async () => ENGINE_INSTALLED),
    onEngineProblemsChanged: vi.fn<PreloadApi['onEngineProblemsChanged']>(() => () => {}),
    updatesStatus: vi.fn<PreloadApi['updatesStatus']>(async () => updatesStatus()),
    // App-update T7.9 part B (#960's rule): a notice the window shows is reported (`updates:notice`); the default takes it.
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
    ...over
  }
}

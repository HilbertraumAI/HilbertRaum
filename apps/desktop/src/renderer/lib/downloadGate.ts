import type { PolicyStatus } from '@shared/types'
import type { Translator } from '../components/translator'

// The network-download gate (guidelines: the drive POLICY is the ceiling, the Settings toggle
// the SWITCH — the copy distinguishes the two, "disabled by policy" vs. "turn it on in
// Settings"). Extracted from `ModelsScreen.tsx` (previously ~498-504, inlined there) so the
// knowledge-pack tools install (#339 P8-2, `useKnowledgePackToolsInstall.ts`) reads the SAME
// gate/copy — two surfaces asking the same yes/no must never diverge.

export interface DownloadGate {
  downloadsEnabled: boolean
  /** Why downloads are blocked, or null when they are allowed. */
  blockedReason: string | null
}

/** `policy` is null when its read failed: downloads stay off, and no policy is blamed for it (#1137). */
export function computeDownloadGate(policy: PolicyStatus | null, t: Translator): DownloadGate {
  if (!policy) return { downloadsEnabled: false, blockedReason: t('models.downloads.policyUnread') }
  const blockedReason = !policy.policy.network.allowModelDownloads
    ? t('models.downloads.blockedByPolicy')
    : !policy.allowNetworkSetting
      ? t('models.downloads.enableInSettings')
      : null
  return { downloadsEnabled: blockedReason === null, blockedReason }
}

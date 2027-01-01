import type { MessageKey } from './i18n'
import type { DocumentSummary } from './types'

/**
 * A summary's text as it leaves the app: copied, or saved as a file (#1139). In the app a banner says that a long
 * document's summary covers only its beginning. The copy has no banner, so it starts with a line that says so, as a
 * chat answer does, in the app's language as the banner is.
 */
export function summaryTextToPassOn(
  summary: Pick<DocumentSummary, 'text' | 'truncated'>,
  t: (key: MessageKey) => string
): string {
  if (!summary.truncated) return summary.text
  return `${t('docs.previewModal.beginningNote')}\n\n${summary.text}`
}

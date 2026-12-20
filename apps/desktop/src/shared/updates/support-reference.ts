import type { ImportRefusalCode } from './import-types'

// App-update W-16 (F-14; docs/app-updates.md §5.9 "The channel's values", `Reference` (V2); §3.7 "The notices that carry
// 'Copy details for support'"; T6.10a): the codes a "Copy details for support" button can pass as the block's
// `Reference`. Main copies the renderer's `reference` into the block only when it equals one of these byte for byte;
// anything else gives `Reference: none`. The renderer reads the same list to decide which notice carries the button, so
// the Mac notice's `UPD-MAC-CACHE-COPY` (no button) is never here. A build that gains a notice with the button gains
// its code here (PR-7b).

/** Every code of `ImportRefusalCode` (P4's refusals of the envelope, the payload and the version rule, and P6's
 *  twelve): a `Record` over the union, so the compiler demands each code and refuses any other key. */
const IMPORT_REFUSAL_CODES: Readonly<Record<ImportRefusalCode, true>> = {
  'UPD-NOT-AVAILABLE': true,
  'UPD-TOO-NEW': true,
  'UPD-FILE-DAMAGED': true,
  'UPD-NOT-GENUINE': true,
  'UPD-UNKNOWN-SIGNER': true,
  'UPD-FOR-NEWER-HILBERTRAUM': true,
  'UPD-NOT-AN-UPDATE': true,
  'UPD-WRONG-CHANNEL': true,
  'UPD-NEEDS-IN-BETWEEN': true,
  'UPD-SAME-OR-OLDER': true,
  'UPD-ABOVE-MAX-VERSION': true,
  'UPD-CANT-CHECK-LINUX-FLOOR': true,
  'UPD-OS-TOO-OLD': true,
  'UPD-DOWNLOAD-INCOMPLETE': true,
  'UPD-NO-HELPER': true,
  'UPD-PATH-TOO-LONG': true,
  'UPD-DRIVE-READ-ONLY': true,
  'UPD-FILE-TOO-BIG-FOR-DRIVE': true,
  'UPD-CANT-READ-FILE': true,
  'UPD-CANT-WRITE-DRIVE': true,
  'UPD-IN-PROGRESS': true,
  'UPD-POLICY-MANAGED': true,
  'UPD-POLICY-INVALID': true,
  'UPD-DRIVE-FULL': true,
  'UPD-NOT-A-DRIVE': true,
  'UPD-SYNCED-FOLDER': true,
  // P7 (T7.9 part B; record §5.7 "The older-than-drive notice": the copy button), appended: the codes before it keep
  // their places.
  'UPD-OLDER-THAN-DRIVE': true
}

/** The record's ten other codes whose notices carry the button: the warnings, the old-file question, the sweep's
 *  notice (also the hand-off's kind 1), the unreadable policy, the three support notices, and the hand-off's two
 *  refusals of its own that carry it (P7, T7.1 part C, rulings Q1: `UPD-NOT-DRIVE-APP`, `UPD-HELPER-BLOCKED`). The
 *  offers' `UPD-READY` carries no button; `UPD-OLDER-THAN-DRIVE` joins by `ImportRefusalCode` (T7.9 part B). */
const OTHER_CODES = [
  'UPD-ISSUED-IN-FUTURE',
  'UPD-OTHER-SYSTEM-FLOOR',
  'UPD-OLD-FILE',
  'UPD-FILE-DAMAGED-ON-DRIVE',
  'UPD-POLICY-UNREADABLE',
  'UPD-AGE-REMINDER',
  'UPD-SUPPORT-ENDED',
  'UPD-SUPPORT-ENDED-LONG-AGO',
  'UPD-NOT-DRIVE-APP',
  'UPD-HELPER-BLOCKED'
] as const

/** P7 (T7.9 part C; record §5.7 "The notices that carry 'Copy details for support'", CF-67): the outcome notices not
 *  listed above (`UPD-HELPER-BLOCKED` is, and `UPD-SYNCED-FOLDER` is an `ImportRefusalCode`), appended after every code
 *  before them, so each code before them keeps its place. */
const OUTCOME_CODES = [
  'UPD-FALLBACK',
  'UPD-FALLBACK-AGAIN',
  'UPD-WENT-BACK',
  'UPD-INCOMPLETE',
  'UPD-TIMEOUT',
  'UPD-IO-ERROR',
  'UPD-BLOCKED',
  'UPD-RESTORED',
  'UPD-UNKNOWN-RESULT'
] as const

/** P8 (T8.3; record §6.9 "The re-verification (2a)": its notice carries "Copy update details for support"), appended
 *  after every code before it, so each keeps its place; then (T7.5b; record §5.8 table B.9, F-20 (P8 adds); golden
 *  notices/codes-p8.json `supportReferenceCodes`) the five go-back codes, in that order. */
const P8_CODES = [
  'UPD-APP-DAMAGED',
  'UPD-GO-BACK-NOT-DRIVE-APP',
  'UPD-GO-BACK-BLOCKED',
  'UPD-GO-BACK-IO-ERROR',
  'UPD-GO-BACK-TIMEOUT',
  'UPD-GO-BACK-SYNCED'
] as const

export type SupportReferenceCode =
  | ImportRefusalCode
  | (typeof OTHER_CODES)[number]
  | (typeof OUTCOME_CODES)[number]
  | (typeof P8_CODES)[number]

/** The closed list (record §5.9 `Reference`): every `ImportRefusalCode`, then the ten others, then the nine outcomes,
 *  then P8's six (`UPD-APP-DAMAGED`, then the five go-back codes). */
export const SUPPORT_REFERENCE_CODES: readonly SupportReferenceCode[] = Object.freeze([
  ...(Object.keys(IMPORT_REFUSAL_CODES) as ImportRefusalCode[]),
  ...OTHER_CODES,
  ...OUTCOME_CODES,
  ...P8_CODES
])

/** Whether `value` is one of the list's codes, byte for byte (a string in another case or with a space is not). */
export function isSupportReferenceCode(value: unknown): value is SupportReferenceCode {
  return typeof value === 'string' && (SUPPORT_REFERENCE_CODES as readonly string[]).includes(value)
}

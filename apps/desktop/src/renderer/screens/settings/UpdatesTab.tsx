import { useContext, useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { UpdatesImportRequestContext } from '../../navigation'
import { REGISTRATION_ADDRESS, RELEASES_ADDRESS, UPDATE_ADDRESS } from '@shared/update-address'
import { ImportControl, StagedUpdateCard, importHeld, useUpdateImport, type SlotLink } from '../updates/ImportControl'
import { SupportCopy, isKit } from '../updates/SupportCopy'
import { UpdateNoticeSlot } from '../updates/UpdateNotice'
import { buttonPlace, formatDay, formatSupportMonth, lastAttemptText } from '../updates/update-messages'

// Settings → Updates (app-update T6.4b; copy deck §3.1; docs/app-updates.md §3.3, §3.7, §5.7, §8.4): one update notice
// at a time; "This version" (its version, its date, and on a Kit the support end) and under it "Last update attempt";
// "Install an update" (the import, or the line in its button's place, and the drive's version limit); the prepared
// update; "How you get updates". It reads `updates:status` itself, so a run started before (at the unlock screen, or
// here before a lock) shows as it runs.
//
// T7.9 part C: the navigation target `updates` opens this tab (rulings Q13), and Home's "Try again" on `UPD-FALLBACK`
// hands it one request to start the import, taken once, when the tab's import state has read.

export function UpdatesTab(): JSX.Element {
  const i18n = useT()
  const { t, lang } = i18n
  const updates = useUpdateImport()
  const { status } = updates
  // What the notice slot shows, for the import place below it (rulings Q15).
  const [slotLink] = useState<SlotLink>(() => ({ code: null, heading: null }))
  const request = useContext(UpdatesImportRequestContext)
  const requestTaken = useRef(false)
  useEffect(() => {
    if (!request.pending || !updates.loaded || requestTaken.current) return
    requestTaken.current = true
    // The import button's own rule: a run, a question or a call that stands takes no press (record §3.7).
    if (request.take() && !importHeld(updates)) updates.startImport()
  }, [request, updates.loaded])

  if (!updates.loaded) return <p className="hint">{t('settings.loading')}</p>

  const drive = status?.drive.kind === 'prepared' ? status.drive : null
  // A drive the Kit builder stamped with its support month: the support end and the announcement show there only.
  const supportMonth = drive?.supportEnd.state === 'month' ? drive.supportEnd.month : null
  const maxVersion =
    status !== null && drive !== null && drive.policy.install === 'allowed' && buttonPlace(status, i18n) === null
      ? drive.policy.maxVersion
      : null

  return (
    <>
      <UpdateNoticeSlot
        place="settings"
        status={status}
        // `UPD-FALLBACK`'s "Try again" starts the import here, as the import button does (record §5.7).
        onTryAgain={() => {
          if (!importHeld(updates)) updates.startImport()
        }}
        link={slotLink}
      />

      {status !== null && (
        <section className="card">
          <h2>{t('updates.version.title')}</h2>
          <dl className="kv">
            <dt>{t('updates.version.number')}</dt>
            <dd>{status.runningVersion}</dd>
            {status.buildDate !== null && (
              <>
                <dt>{t('updates.version.date')}</dt>
                <dd>{formatDay(status.buildDate, lang)}</dd>
              </>
            )}
          </dl>
          {supportMonth !== null && (
            <p className="hint">{t('updates.version.supportUntil', { supportEnd: formatSupportMonth(supportMonth, lang) })}</p>
          )}
        </section>
      )}

      {/* T7.9 part C (record §5.7 "'Last update attempt'"): one plain line under the card "This version", on a prepared
          drive: no live role, no copy button. It stays after the notice is closed. */}
      {drive !== null && (
        <dl className="kv update-last-attempt">
          <dt>{t('updates.lastAttempt.label')}</dt>
          <dd>{lastAttemptText(drive.lastAttempt, i18n)}</dd>
        </dl>
      )}

      <section className="card">
        <h2>{t('updates.install.title')}</h2>
        <ImportControl updates={updates} intro={t('updates.install.hint')} keepWorking slot={slotLink} />
        {maxVersion !== null && <p className="hint">{t('updates.policy.maxVersion', { maxVersion })}</p>}
        {/* A later version's online check for updates mounts here (plan review 2). This version makes no network call:
            nothing is shown. */}
      </section>

      <StagedUpdateCard updates={updates} />

      <section className="card">
        <h2>{t('updates.arrive.title')}</h2>
        <p>{t('updates.arrive.listed', { address: UPDATE_ADDRESS, releasesAddress: RELEASES_ADDRESS })}</p>
        {supportMonth !== null && <p>{t('updates.arrive.announce', { registration: REGISTRATION_ADDRESS })}</p>}
      </section>

      {/* T6.10a (record §3.7): "Copy update details for support" with no reference, its line on what the details hold,
          and on a Kit the support contact line, at the foot of the tab. */}
      <section className="card">
        <SupportCopy reference={null} kit={isKit(status)}>
          <p className="hint">{t('updates.support.what')}</p>
        </SupportCopy>
      </section>
    </>
  )
}

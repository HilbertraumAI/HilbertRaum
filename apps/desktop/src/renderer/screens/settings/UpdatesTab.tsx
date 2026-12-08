import { useT } from '../../i18n'
import { REGISTRATION_ADDRESS, RELEASES_ADDRESS, UPDATE_ADDRESS } from '@shared/update-address'
import { ImportControl, StagedUpdateCard, useUpdateImport } from '../updates/ImportControl'
import { SupportCopy, isKit } from '../updates/SupportCopy'
import { UpdateNoticeSlot } from '../updates/UpdateNotice'
import { buttonPlace, formatDay, formatSupportMonth } from '../updates/update-messages'

// Settings → Updates (app-update T6.4b; copy deck §3.1; docs/app-updates.md §3.3, §3.7, §5.7, §8.4): one update notice
// at a time; "This version" (its version, its date, and on a Kit the support end); "Install an update" (the import, or
// the line in its button's place, and the drive's version limit); the prepared update; "How you get updates". It reads
// `updates:status` itself, so a run started before (at the unlock screen, or here before a lock) shows as it runs.
//
// No "Last update attempt" line: PR-7b's. No navigation target opens this tab (rulings Q8): the texts that name it say
// where it is.

export function UpdatesTab(): JSX.Element {
  const i18n = useT()
  const { t, lang } = i18n
  const updates = useUpdateImport()
  const { status } = updates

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
      <UpdateNoticeSlot place="settings" status={status} />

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

      <section className="card">
        <h2>{t('updates.install.title')}</h2>
        <ImportControl updates={updates} intro={t('updates.install.hint')} keepWorking />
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

// The window's pending "Copy update details for support" call (`SupportCopy.tsx`, a module store) for the rows that hold
// one: the text about it shows only once the call has waited 300 ms (#1092).
import { renderHook, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { useSupportCopyWaited } from '../../src/renderer/screens/updates/SupportCopy'

/** Until the pending call has waited its time: from here on a screen that shows the text for it shows it. A row that
 *  says the text stands nowhere needs it too; read sooner, it would pass for that reason. */
export async function copyCallWaited(): Promise<void> {
  const { result, unmount } = renderHook(() => useSupportCopyWaited())
  await waitFor(() => expect(result.current).toBe(true))
  unmount()
}

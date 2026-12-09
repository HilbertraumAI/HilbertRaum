// The address the app names for updates (app-update plan G-17, O15): the owner's page that answers
// `<address>/from/<running version>` for every version, for years. The copy shows it as `{address}`: X01
// (`main.workspace.newer`) and C01 (`main.workspace.schemaUnreadable`), where main (`registerWorkspaceIpc.ts`) and the
// gate (`WorkspaceGate.tsx`) fill it through `workspaceFailureParams` (`workspace-failure-keys.ts`); later F-2's
// refusals, F-21 and the support notices (P4, P6, P7). Every reader imports this constant and never writes the address
// again: `repo-hygiene.test.ts` finds it written once under src/.
//
// PURE (no node:, no electron, no I/O), so main, preload and renderer can import it.
//
// A PLACEHOLDER until P11c types the real address (O15): a host on the reserved `.invalid` domain (RFC 2606), which can
// never resolve. `repo-hygiene.test.ts` fails once apps/desktop/package.json's version leaves 0.1.66 (release 1's
// version bump) while this is still the placeholder.
export const UPDATE_ADDRESS = 'https://update-address.invalid'

// The second address (docs/app-updates.md section 3.3, G-17 (d)): the project's releases page, which the copy names as
// `{releasesAddress}` in exactly two texts (`updates.arrive.listed`, `updates.notice.moreHelp`) for when the update
// address cannot be reached. The real value already, so it has no placeholder. Written once under src/, as above.
export const RELEASES_ADDRESS = 'https://github.com/HilbertraumAI/HilbertRaum/releases'

// O4's two values (section 3.3, the owner's): the page where a buyer registers for update emails (`{registration}` in
// `updates.arrive.announce`) and the named support contact of section 8.3 (`{contact}` in `updates.support.contact`,
// T6.10a). PLACEHOLDERS until P11c types them: `repo-hygiene.test.ts` compares each with its placeholder text, byte for
// byte (the contact may be typed as an email address or plain text), and fails once the version leaves 0.1.66.
export const REGISTRATION_ADDRESS = 'https://registration-address.invalid'
export const SUPPORT_CONTACT = 'https://support-contact.invalid'

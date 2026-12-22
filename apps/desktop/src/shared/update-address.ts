// The address the app names for updates (app-update plan G-17, O15): the owner's page that answers
// `<address>/from/<running version>` for every version, for years. The copy shows it as `{address}`: X01
// (`main.workspace.newer`) and C01 (`main.workspace.schemaUnreadable`), where main (`registerWorkspaceIpc.ts`) and the
// gate (`WorkspaceGate.tsx`) fill it through `workspaceFailureParams` (`workspace-failure-keys.ts`); later F-2's
// refusals, F-21 and the support notices (P4, P6, P7). Every reader imports this constant and never writes the address
// again: `repo-hygiene.test.ts` finds it written once under src/.
//
// PURE (no node:, no electron, no I/O), so main, preload and renderer can import it.
//
// Typed in P11c (O15). No slash at the end: the readers add `/from/<version>`. `repo-hygiene.test.ts` keeps a
// placeholder on the reserved `.invalid` domain from coming back, here and in the two values below.
export const UPDATE_ADDRESS = 'https://hilbertraum.ai/updates'

// The second address (docs/app-updates.md section 3.3, G-17 (d)): the project's releases page, which the copy names as
// `{releasesAddress}` in exactly two texts (`updates.arrive.listed`, `updates.notice.moreHelp`) for when the update
// address cannot be reached. The real value already, so it has no placeholder. Written once under src/, as above.
export const RELEASES_ADDRESS = 'https://github.com/HilbertraumAI/HilbertRaum/releases'

// O4's two values (section 3.3, the owner's): the page where a buyer registers for update emails (`{registration}` in
// `updates.arrive.announce`) and the named support contact of section 8.3 (`{contact}` in `updates.support.contact`,
// T6.10a). Typed in P11c. The contact is an email address, so no reader may take it for a web address.
export const REGISTRATION_ADDRESS = 'https://hilbertraum.ai/register'
export const SUPPORT_CONTACT = 'support@hilbertraum.ai'

// App-update §6.5 "Which families are offered" (T8.5a): the engine offer after an update names, for this system, each
// required family (`llama_cpp`, `whisper_cpp`) whose chosen copy (the lookup, §6.6) is installed with F-24's relation
// `older` to the running version's pin, or whose chosen `cpu` net is `older`, as built (#516's `updatableFamilies`): a
// family whose copy is `current` (the record's "same"), `newer` or `unknown` is not offered, a family with no copy is not
// part of it, and the optional knowledge-pack tools never are. A family holding an engine problem shows that problem's
// notice (its reinstall) in place of the offer. Pure: main's refusals and the window read the same rule.

import type { EngineStatus } from './types'

/** The families the status offers to update, in the status's order. `problemFamilies`: those holding an engine problem. */
export function offeredEngineFamilies(status: Pick<EngineStatus, 'engineVersions'>, problemFamilies: readonly string[] = []): string[] {
  return (status.engineVersions ?? [])
    .filter((v) => !v.optional && (v.relation === 'older' || v.cpuNet?.relation === 'older'))
    .map((v) => v.family)
    .filter((family) => !problemFamilies.includes(family))
}

/** Whether the offer stands (§6.5 "When the offer stands"): `afterUpdate` and at least one family offered. */
export function engineOfferStands(status: Pick<EngineStatus, 'engineVersions' | 'afterUpdate'>, problemFamilies: readonly string[] = []): boolean {
  return status.afterUpdate === true && offeredEngineFamilies(status, problemFamilies).length > 0
}

// The account's condition templates as the app reads and changes them: one
// serialized writer per account and a hook that re-reads on every change.
// What a template IS lives in condTemplates.ts.

import { CONDITION_TEMPLATES_FAMILY } from "./appConsts";
import {
  decodeCondTemplates,
  NO_TEMPLATES,
  TEMPLATES_VERSION,
  type CondTemplate,
} from "./condTemplates";
import { useApp } from "./state";
import { sharedFamily, useSharedFamily } from "./storage";

/** One serialized writer per account: a menu, the palette and an agent tool
 *  may change the list at once. */
const store = sharedFamily(CONDITION_TEMPLATES_FAMILY, decodeCondTemplates);

/** Changes an account's templates as stored now, and tells every reader.
 *  Rejects when the list could not be read or the change not saved. */
export async function changeCondTemplates(
  accountId: string,
  change: (list: CondTemplate[]) => CondTemplate[],
): Promise<CondTemplate[]> {
  const doc = await store.change(accountId, (stored) => {
    const list = change(stored.list);
    return list === stored.list ? stored : { v: TEMPLATES_VERSION, list };
  });
  return doc.list;
}

/** The viewed account's templates; empty until they are read. */
export function useCondTemplates(): readonly CondTemplate[] {
  const { viewAccount } = useApp();
  return useSharedFamily(store, viewAccount)?.list ?? NO_TEMPLATES.list;
}

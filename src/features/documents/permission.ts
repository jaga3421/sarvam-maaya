import { api } from "../api";

/** The last change on this page. A page may not be sent while it is on its way. */
let saving: Promise<unknown> = Promise.resolve();

export function savePermission(granted: boolean): Promise<unknown> {
  const change = api.setConsent({ kind: "documents", granted });
  saving = change.catch(() => {});
  return change;
}

/** Asked of the server each time, because another tab can have taken it back. Throws without an answer. */
export async function isPermitted(): Promise<boolean> {
  await saving;
  return (await api.getProfile()).consents.documents?.granted ?? false;
}

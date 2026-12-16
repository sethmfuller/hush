/** Fields of a window message. Any script on the page can post one, so each field is checked before use. */
export type PageData = Record<string, unknown>;

/** The data of a message this window posted to itself with `source` set to `source`, or null. */
export function pageData(e: MessageEvent<unknown>, source: string): PageData | null {
  if (e.source !== window || typeof e.data !== 'object' || e.data === null) return null;
  const d = e.data as PageData;
  return d.source === source ? d : null;
}

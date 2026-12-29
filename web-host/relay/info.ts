/** The community's unsigned NIP-11 document, for the limits this host obeys. */
import { send } from "./send";

export type RelayInfo = Readonly<Record<string, unknown>>;

const known = new Map<string, Promise<RelayInfo>>();

export async function relayInfo(origin: string): Promise<RelayInfo> {
  let info = known.get(origin);
  if (!info) {
    info = send({ url: `${origin}/`, method: "GET" }).then((response) => {
      if (response.status !== 200)
        throw new Error("Community discovery failed");
      return JSON.parse(response.body) as RelayInfo;
    });
    known.set(origin, info);
    // A failed read is asked again next time.
    info.catch(() => known.delete(origin));
  }
  return info;
}

/** How many filters one query may carry, when the relay says. */
export async function maxFilters(origin: string): Promise<number | undefined> {
  const info = await relayInfo(origin).catch(() => undefined);
  const limitation = info?.limitation as { max_filters?: unknown } | undefined;
  const value = limitation?.max_filters;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

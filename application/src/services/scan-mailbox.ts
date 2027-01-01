/**
 * Passes the result of a network scan from the scanner to the browser tab that showed its command.
 *
 * The result arrives encrypted with a code that only that tab and the scanner know, so nothing here can read it. It is
 * held for no longer than the hand-over takes: a result is only accepted while its tab is waiting, never stored.
 * Lives in memory on purpose. With more than one server process the two sides could miss each other; the scanner then
 * opens a new tab as it did before.
 */
export const WAIT_MS = 25_000; // below the 30 to 60 seconds after which proxies close a silent connection
const GAP_MS = 12_000; // the moment between two requests of a waiting tab
const MAX_TABS = 2_000;

type Take = (data: string) => Promise<boolean>;

const waiting = new Map<string, Take>();
const between = new Map<string, NodeJS.Timeout>();
const arrivals = new Map<string, () => void>();

/** A tab starts to wait. Returns the function that ends it; `again` says the tab will ask once more. */
export function wait(id: string, take: Take): ((again: boolean) => void) | null {
  if (!waiting.has(id) && waiting.size + between.size >= MAX_TABS) return null;
  clearTimeout(between.get(id));
  between.delete(id);
  waiting.set(id, take);
  arrivals.get(id)?.();
  return (again) => {
    if (waiting.get(id) !== take) return;
    waiting.delete(id);
    if (again) between.set(id, setTimeout(() => between.delete(id), GAP_MS).unref());
  };
}

/** Hands the result to the waiting tab. False when there is none. */
export async function deliver(id: string, data: string): Promise<boolean> {
  if (!waiting.has(id) && between.has(id) && !arrivals.has(id)) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, GAP_MS);
      arrivals.set(id, () => {
        clearTimeout(timer);
        resolve();
      });
    });
    arrivals.delete(id);
  }
  const take = waiting.get(id);
  waiting.delete(id); // one result per wait
  return take ? take(data) : false;
}

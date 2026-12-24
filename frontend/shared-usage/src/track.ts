// The one way the web apps report how they are used.
//
// The page script (/t.js, see ../vitePlugin.ts) puts a sender on the window. It
// exists only in the web build: under Electron, in development, in tests, when a
// browser blocks the script and when it signals Global Privacy Control there is
// none, and every call is a no-op.

import type { UsageEvents } from './events';

/** What the page script leaves on `window`. */
interface PageSender {
  send(name: string, data?: Readonly<Record<string, string>>): void;
}

type EventName = keyof UsageEvents;

/** Second argument of `track`: required exactly when the event has data. */
type DataArgs<E extends EventName> = UsageEvents[E] extends undefined ? [] : [data: UsageEvents[E]];

/**
 * Report one event. Returns nothing and never throws: a problem with statistics
 * must not reach the user or stop the action being reported.
 */
export function track<E extends EventName>(event: E, ...[data]: DataArgs<E>): void {
  try {
    (window as unknown as { _t?: PageSender })._t?.send(event, data);
  } catch {
    // Nothing to do and nobody to tell; see above.
  }
}

/** Events already reported by `trackOnce` since the page was opened. */
const reported = new Set<string>();

/**
 * Report an event only the first time it happens with the same data since the
 * page was opened. For steps repeated dozens of times in one sitting (flagging
 * photos, placing signs): what we ask is whether people use them at all, and how
 * many there were is reported once, as a bucket, when they leave.
 */
export function trackOnce<E extends EventName>(event: E, ...args: DataArgs<E>): void {
  const key = JSON.stringify([event, ...args]);
  if (reported.has(key)) return;
  reported.add(key);
  track(event, ...args);
}

/**
 * Several tabs of one browser, as far as Web Locks and BroadcastChannel go.
 *
 * jsdom has neither. What the tests rely on follows the Web Locks specification:
 * requests for one name are served in order, `shared` ones together, `ifAvailable` never waits, `steal`
 * takes the lock from its holder, whose request then rejects with `AbortError`,
 * and the locks of a page that goes away are freed.
 *
 * `freeze()` stands for a tab the browser stopped: it hears nothing (no message, no
 * news about its lock) until `thaw()`, but its running code can still go on, which is
 * the worst case for its writes.
 */
import type { TabChannel, TabEnvironment, TabMessage } from '../../src/tabLocks';

interface Request {
  page: FakePage;
  name: string;
  shared: boolean;
  grant: () => void;
}

interface Held {
  page: FakePage;
  name: string;
  shared: boolean;
  /** Tell the holder that somebody took the lock. */
  steal: () => void;
}

/** Waiting times that keep the tests short. */
export const FAST = { grace: 20, repeat: 10, settle: 100, silent: 60, slow: 150 };

export class FakeBrowser {
  held: Held[] = [];
  queue: Request[] = [];
  readonly pages: FakePage[] = [];
  /** Every lock ever granted, in order, as `page:name`. */
  readonly log: string[] = [];

  /**
   * Waits for a competition begun by a page that holds the list of competitions. The
   * order is the other way round; this one can end with two tabs waiting for ever.
   */
  readonly outOfOrder: string[] = [];

  /** Open one more tab. */
  open(name: string): FakePage {
    const page = new FakePage(this, name);
    this.pages.push(page);
    return page;
  }

  /** Grant what can be granted, in the order it was asked for. */
  serve(): void {
    for (const request of [...this.queue]) {
      const first = this.queue.find((r) => r.name === request.name) === request;
      if (!first || this.held.some((h) => h.name === request.name && !(h.shared && request.shared))) continue;
      this.queue.splice(this.queue.indexOf(request), 1);
      request.grant();
    }
  }
}

export class FakePage {
  readonly locks: LockManager;
  private readonly channels = new Set<TabChannel>();
  private missed: Array<() => void> | null = null;
  private closed = false;
  readonly browser: FakeBrowser;
  readonly clientId: string;

  constructor(browser: FakeBrowser, clientId: string) {
    this.browser = browser;
    this.clientId = clientId;
    this.locks = { request: this.request, query: this.query } as unknown as LockManager;
  }

  /** The environment of the code under test. */
  environment = (): TabEnvironment => ({ locks: this.locks, openChannel: this.openChannel, timing: FAST });

  freeze(): void { this.missed ??= []; }
  thaw(): void {
    const missed = this.missed ?? [];
    this.missed = null;
    missed.forEach((run) => run());
  }
  /** The tab is closed or crashes: no more code of it matters, its locks are free. */
  close(): void {
    this.freeze();
    this.closed = true;
    this.browser.held = this.browser.held.filter((h) => h.page !== this);
    this.browser.queue = this.browser.queue.filter((r) => r.page !== this);
    this.browser.serve();
  }

  /** Run `news` in this page, or once it is awake. */
  private hear(news: () => void): void {
    if (this.missed) this.missed.push(news);
    else news();
  }

  private request = (name: string, a: unknown, b?: unknown): Promise<unknown> => {
    const options = (b ? a : {}) as LockOptions;
    const run = (b ?? a) as (lock: unknown) => unknown;
    const { browser } = this;
    const shared = options.mode === 'shared';
    return new Promise((resolve, reject) => {
      const grant = () => {
        const entry: Held = {
          page: this,
          name,
          shared,
          steal: () => this.hear(() => reject(new DOMException('The lock was stolen', 'AbortError'))),
        };
        browser.held.push(entry);
        browser.log.push(`${this.clientId}:${name}`);
        const free = () => {
          browser.held = browser.held.filter((h) => h !== entry);
          browser.serve();
        };
        Promise.resolve().then(() => run({ name })).then(
          (value) => { free(); resolve(value); },
          (err) => { free(); reject(err); },
        );
      };
      if (options.steal) {
        const taken = browser.held.filter((h) => h.name === name);
        browser.held = browser.held.filter((h) => h.name !== name);
        taken.forEach((h) => h.steal());
        return grant();
      }
      if (options.ifAvailable) {
        const busy = browser.held.some((h) => h.name === name) || browser.queue.some((r) => r.name === name);
        if (busy) return Promise.resolve(run(null)).then(resolve, reject);
        return grant();
      }
      const holdsList = browser.held.some((h) => h.page === this && h.name === 'airq-competitions-index');
      if (holdsList && name !== 'airq-competitions-index') browser.outOfOrder.push(name);
      const request: Request = { page: this, name, shared, grant };
      browser.queue.push(request);
      options.signal?.addEventListener('abort', () => {
        if (!browser.queue.includes(request)) return;
        browser.queue.splice(browser.queue.indexOf(request), 1);
        reject(options.signal!.reason);
        browser.serve();
      });
      browser.serve();
    });
  };

  private query = async (): Promise<LockManagerSnapshot> => {
    const info = ({ page, name, shared }: Request | Held) => ({ name, clientId: page.clientId, mode: shared ? 'shared' as const : 'exclusive' as const });
    return { held: this.browser.held.map(info), pending: this.browser.queue.map(info) };
  };

  private openChannel = (): TabChannel => {
    const channel: TabChannel = {
      onmessage: null,
      postMessage: (data: TabMessage) => {
        if (this.closed) return; // its timers still run here, unlike in a browser
        for (const page of this.browser.pages) {
          for (const other of page.channels) {
            if (other === channel) continue;
            // Asynchronous, as in a browser.
            setTimeout(() => page.hear(() => {
              if (page.channels.has(other)) other.onmessage?.call(other as BroadcastChannel, { data } as MessageEvent);
            }), 0);
          }
        }
      },
      close: () => { this.channels.delete(channel); },
    };
    this.channels.add(channel);
    return channel;
  };
}

/**
 * Make `navigator.locks` and `BroadcastChannel` those of `page`, for code that takes
 * them from the browser itself. Returns a function that undoes it.
 */
export function installLocks(page: FakePage): () => void {
  const locks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  const { BroadcastChannel } = globalThis;
  Object.defineProperty(navigator, 'locks', { configurable: true, value: page.locks });
  // A constructor that returns an object gives that object to `new`.
  globalThis.BroadcastChannel = function () {
    return page.environment().openChannel();
  } as unknown as typeof BroadcastChannel;
  return () => {
    if (locks) Object.defineProperty(navigator, 'locks', locks);
    else Reflect.deleteProperty(navigator, 'locks');
    globalThis.BroadcastChannel = BroadcastChannel;
  };
}

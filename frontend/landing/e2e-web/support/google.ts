// A stand-in for Google behind Google's own addresses, for the tests of the built web.
import type { BrowserContext, Page } from '@playwright/test'
import { startFakeGoogle, type FakeGoogle } from '../../../shared-drive/testing/index'

/** The hosts the app may talk to once the user signs in; the page's policy names exactly these. */
const GOOGLE_HOSTS = ['accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com']

export interface Google {
  fake: FakeGoogle
  /** Everything the browser asked of Google's hosts, in order. */
  asked: URL[]
  stop(): Promise<void>
}

/**
 * Start the stand-in and send every request for one of Google's hosts to it. The browser
 * still believes it talks to Google: the Content-Security-Policy, the origin of the sign-in
 * window and the addresses of an upload are checked against the real host names.
 * Call it after `prepare()`: the route added last is asked first.
 */
export async function startGoogle(context: BrowserContext, baseURL: string, fake?: FakeGoogle): Promise<Google> {
  const google = fake ?? await startFakeGoogle({ webOrigins: [new URL(baseURL).origin] })
  const asked: URL[] = []
  await context.route((url) => GOOGLE_HOSTS.includes(url.hostname), async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    asked.push(url)
    try {
      const response = await route.fetch({
        url: `${google.url}${url.pathname}${url.search}`,
        // The stand-in builds the address of an upload from it, as Google does from its own name.
        headers: { ...request.headers(), 'x-fake-origin': url.origin },
        maxRedirects: 0,
      })
      await route.fulfill({ response })
    } catch {
      // The stand-in has cut the connection on purpose, or the page is gone.
      await route.abort('connectionreset').catch(() => {})
    }
  })
  return { fake: google, asked, stop: () => (fake ? Promise.resolve() : google.stop()) }
}

/** What the page's own policy has refused, collected from the first moment of every page. */
export async function watchPolicy(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const refused: string[] = []
    ;(window as unknown as { refusedByPolicy: string[] }).refusedByPolicy = refused
    document.addEventListener('securitypolicyviolation', (event) => refused.push(`${event.violatedDirective} ${event.blockedURI}`))
  })
}
export const refusedByPolicy = (page: Page) => page.evaluate(() => (window as unknown as { refusedByPolicy: string[] }).refusedByPolicy)

// The stand-in for Google and a stand-in for the system browser, for the tests of the
// sign-in and of the gate in the main process.
import { startFakeGoogle } from '../../../shared-drive/testing/index';
import { standInEndpoints } from '../../lib/driveClient.js';

export const EMAIL = 'jana.novakova@example.com';

/** Start the stand-in: `{ fake, endpoints, client, browser, stop }`. */
export async function startGoogle() {
  const fake = await startFakeGoogle({ account: EMAIL });
  const endpoints = standInEndpoints(fake.url, false);
  const client = { clientId: fake.clients.desktop.id, clientSecret: fake.clients.desktop.secret };
  /** What the browser was sent to and what it showed at the end, newest last. */
  const visits = [];
  /**
   * The system browser: opens Google's address, "the user" answers as `fake.consent`
   * says, and the browser follows Google back to the app. `change(address)` may alter
   * the way back, to play an answer that is not the right one.
   */
  const browser = async (address, change = (back) => back) => {
    const asked = await fetch(address, { redirect: 'manual' });
    const back = asked.headers.get('location');
    const visit = { address, back, status: null, text: null, headers: null };
    visits.push(visit);
    if (!back) return visit;
    try {
      const shown = await fetch(change(back), { redirect: 'manual' });
      Object.assign(visit, { status: shown.status, text: await shown.text(), headers: shown.headers });
    } catch (error) {
      visit.text = `no answer: ${error.cause?.code ?? error.message}`;
    }
    return visit;
  };
  return { fake, endpoints, client, browser, visits, stop: () => fake.stop() };
}

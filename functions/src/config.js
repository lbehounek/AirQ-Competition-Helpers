/** Settings of the statistics relay. Addresses and keys are secrets, see index.js. */

/** The one website this relay reports for. Public: it is in every page. */
export const WEBSITE_ID = '14ebe072-298f-4936-93b9-7978c2c74170';

/**
 * Hostnames whose reports count. Everything else (preview channels, emulators,
 * other people's copies) is answered and dropped, so that testing never mixes
 * with real usage. A custom domain has to be added here before it is used.
 */
export const HOSTNAMES = Object.freeze([
  'airq-competition-helpers.web.app',
  'airq-competition-helpers.firebaseapp.com',
]);

/** Belgium: in the EU, and close to the visitors and to the statistics server. */
export const REGION = 'europe-west1';

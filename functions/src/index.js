/**
 * Cloud Functions entry point: one function, `relay`, behind the Hosting rewrite
 * /c.php. Deployed separately from the web pages; see
 * .claude/skills/web-deploy/SKILL.md § Statistics relay.
 *
 * Both settings are secrets in Secret Manager because this repository is public:
 *   UMAMI_BACKEND_URL  address of our statistics server
 *   UMAMI_INGEST_KEY   key that server asks its relays for ("unset" = send without)
 */

import { defineSecret } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';

import { HOSTNAMES, REGION, WEBSITE_ID } from './config.js';
import { createRelay } from './relay.js';

const backendUrl = defineSecret('UMAMI_BACKEND_URL');
const ingestKey = defineSecret('UMAMI_INGEST_KEY');

export const relay = onRequest(
  {
    region: REGION,
    // Hosting calls it without credentials, and so do the visitors' browsers.
    invoker: 'public',
    secrets: [backendUrl, ingestKey],
    memory: '256MiB',
    concurrency: 80,
    timeoutSeconds: 15,
    // Scales to zero when unused; the cap limits the cost of a flood of requests.
    minInstances: 0,
    maxInstances: 2,
  },
  createRelay({
    websiteId: WEBSITE_ID,
    hostnames: HOSTNAMES,
    // Several terminals add a line break when a secret is pasted.
    backendUrl: () => backendUrl.value().trim(),
    ingestKey: () => ingestKey.value().trim(),
  }),
);

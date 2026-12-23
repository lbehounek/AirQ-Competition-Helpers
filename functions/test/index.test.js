import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { REGION } from '../src/config.js';

test('the entry point exports the function that the Hosting rewrite names', async () => {
  const functions = await import('../src/index.js');
  const { hosting } = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8'));
  const rewrite = hosting.rewrites.find((r) => r.source === '/c.php');
  assert.deepEqual(Object.keys(functions), [rewrite.function.functionId]);
  assert.equal(rewrite.function.region, REGION);

  const { __endpoint: endpoint } = functions[rewrite.function.functionId];
  assert.deepEqual(endpoint.region, [REGION]);
  assert.deepEqual(endpoint.httpsTrigger.invoker, ['public']);
  // Read by the CLI at deploy: without it the secrets would be empty at run time.
  assert.deepEqual(endpoint.secretEnvironmentVariables.map((s) => s.key).sort(), ['UMAMI_BACKEND_URL', 'UMAMI_INGEST_KEY']);
});

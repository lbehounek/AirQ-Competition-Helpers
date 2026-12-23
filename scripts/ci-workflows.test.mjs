/**
 * Guards for the rules the GitHub workflows must keep (review of 2026-12-23).
 * A workflow cannot be run locally and a weakened gate looks exactly like a
 * green one, so the wiring itself is asserted here.
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * Expectations are derived from the packages on disk wherever possible, so a
 * NEW package that is tested or bundled nowhere fails as well.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import { REPO_ROOT } from './hosting-config.mjs';
import { requireFromFirebaseTools } from './serve-web.mjs';

const { parse } = requireFromFirebaseTools('yaml');
const WORKFLOWS = join(REPO_ROOT, '.github/workflows');
const FRONTEND = join(REPO_ROOT, 'frontend');

const workflows = Object.fromEntries(
  readdirSync(WORKFLOWS)
    .filter((f) => /\.ya?ml$/.test(f))
    .map((file) => {
      const text = readFileSync(join(WORKFLOWS, file), 'utf8');
      return [file, { text, yaml: parse(text) }];
    }),
);
const jobsOf = (file) => workflows[file].yaml.jobs;
const runsOf = (job) => (job.steps ?? []).map((s) => s.run ?? '');

/** Workspace packages: `[{ dir, pkg }]`, one per frontend/<dir>/package.json. */
const packages = readdirSync(FRONTEND)
  .filter((dir) => dir !== 'node_modules' && existsSync(join(FRONTEND, dir, 'package.json')))
  .map((dir) => ({ dir, pkg: JSON.parse(readFileSync(join(FRONTEND, dir, 'package.json'), 'utf8')) }));

/** Whether a package holds a vitest file (Playwright suites live in e2e*). */
const hasUnitTests = (dir) =>
  readdirSync(dir, { withFileTypes: true }).some((e) => {
    if (e.isDirectory()) return !/^(node_modules|dist|e2e.*)$/.test(e.name) && hasUnitTests(join(dir, e.name));
    return /\.(test|spec)\.[cm]?[jt]sx?$/.test(e.name);
  });

/** Source files of a package that can end up in a build; tests never do. */
const sourceFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return /^(node_modules|dist|release|__tests__|tests?|e2e.*)$/.test(e.name) ? [] : sourceFiles(path);
    return /\.([cm]?[jt]sx?|css)$/.test(e.name) && !/\.(test|spec)\./.test(e.name) ? [path] : [];
  });

/**
 * Directories of the other workspace packages a package compiles in BY PATH
 * (`../../../competitions/src/cleanup`). No manifest mentions those, so they
 * have to be read from the import statements.
 */
const importedByPath = (dir) => {
  const root = join(FRONTEND, dir);
  const targets = sourceFiles(root).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/\b(?:from|import|require)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)]
      .map((m) => relative(FRONTEND, resolve(dirname(file), m[1])).split(sep)[0]));
  return [...new Set(targets)].filter((d) => d !== dir && packages.some((p) => p.dir === d));
};

/** Names of all jobs a job waits for, directly or through other jobs. */
const ancestors = (jobs, name) =>
  [jobs[name].needs ?? []].flat().flatMap((n) => [n, ...ancestors(jobs, n)]);

describe('every workflow (TST-17 / SEC-18 / TST-N08 / SEC-N08 / TST-N06, 2026-12-23)', () => {
  for (const [file, { text, yaml }] of Object.entries(workflows)) {
    test(`${file}: every job has a timeout`, () => {
      // A job that calls another workflow cannot have one; the called jobs do.
      const missing = Object.entries(yaml.jobs).filter(([, j]) => !j.uses && !(j['timeout-minutes'] > 0));
      assert.deepEqual(missing.map(([name]) => name), []);
    });

    test(`${file}: third-party actions are pinned to a commit, with the version noted`, () => {
      const uses = [...text.matchAll(/^\s*(?:- )?uses:\s*(.+)$/gm)].map((m) => m[1]).filter((u) => !u.startsWith('./'));
      assert.deepEqual(uses.filter((u) => !/^[\w./-]+@[0-9a-f]{40} # v\d/.test(u)), []);
    });

    if (yaml.on.push?.branches?.includes('main')) {
      test(`${file}: a run for a commit on main is never cancelled by the next merge`, () => {
        assert.equal(yaml.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}");
        // Not cancelling is not enough: GitHub keeps ONE pending run per group
        // and drops it when a newer one queues. Only a per-commit group avoids it.
        assert.match(yaml.concurrency.group, /github\.event_name == 'pull_request' && github\.ref \|\| github\.sha/);
      });
    }
  }
});

describe('test.yml covers the whole workspace (ARC-06 / SEC-08 / TST-06 / TST-N07, 2026-12-23)', () => {
  const commands = runsOf(jobsOf('test.yml').test).join('\n');

  test('unit tests and typecheck run recursively, without a list that can go stale', () => {
    assert.match(commands, /^pnpm -r .*run test$/m);
    assert.match(commands, /^pnpm -r .*run typecheck$/m);
    assert.doesNotMatch(commands, /--filter/);
  });
  test('every package with tests or a tsconfig has the script that run picks up', () => {
    const lacking = packages.flatMap(({ dir, pkg }) => [
      ...(hasUnitTests(join(FRONTEND, dir)) && !pkg.scripts?.test ? [`${dir}: test`] : []),
      ...(existsSync(join(FRONTEND, dir, 'tsconfig.json')) && !pkg.scripts?.typecheck ? [`${dir}: typecheck`] : []),
    ]);
    assert.deepEqual(lacking, []);
  });
});

test('build-web.yml runs both browser suites on the built bundle (TST-01 / TST-15 / TST-N01, 2026-12-23)', () => {
  const runs = Object.values(jobsOf('build-web.yml')).flatMap(runsOf);
  const at = (re) => runs.findIndex((r) => re.test(r));
  assert.ok(at(/test:e2e$/m) >= 0);
  assert.ok(at(/test:e2e:web$/m) > at(/build-web\.sh/), 'the smoke test must follow the build');
});

test('a failed browser suite keeps its trace until the upload (review of TST-01 / TST-15, 2026-12-23)', async () => {
  // Playwright empties a config's outputDir when it starts. The landing suite
  // runs after a failed smoke test, so a nested folder lost the smoke trace.
  const configs = ['playwright.config.ts', 'playwright.web.config.ts'].map((f) => join(FRONTEND, 'landing', f));
  const dirs = await Promise.all(
    configs.map(async (file) => {
      const { default: config } = await import(pathToFileURL(file).href);
      return resolve(dirname(file), config.outputDir ?? 'test-results'); // Playwright's default
    }),
  );
  const contains = (parent, child) => !relative(parent, child).startsWith('..');
  assert.ok(!contains(dirs[0], dirs[1]) && !contains(dirs[1], dirs[0]), `one folder holds the other: ${dirs}`);

  const upload = Object.values(jobsOf('build-web.yml'))
    .flatMap((j) => j.steps)
    .find((s) => s.uses?.startsWith('actions/upload-artifact@'));
  const uploaded = upload.with.path.trim().split('\n').map((p) => join(REPO_ROOT, p.trim()));
  assert.deepEqual(uploaded.sort(), dirs.sort());
});

test('a change to anything inside the Windows bundle triggers a release (SEC-16 / TST-07, 2026-12-23)', () => {
  const byName = new Map(packages.map((p) => [p.pkg.name, p]));
  const byDir = new Map(packages.map((p) => [p.dir, p]));
  // Both ways to use another package count. Following the manifests alone missed
  // photo-helper's import of competitions by path (review of PR #151, F2).
  const uses = (p) => [
    ...Object.entries({ ...p.pkg.dependencies, ...p.pkg.devDependencies })
      .filter(([, version]) => version.startsWith('workspace:'))
      .map(([name]) => byName.get(name)),
    ...importedByPath(p.dir).map((dir) => byDir.get(dir)),
  ];
  // `seen` also ends the walk when two packages import each other by path.
  const collect = (p, seen) => {
    if (seen.has(p.dir)) return seen;
    seen.add(p.dir);
    uses(p).forEach((next) => collect(next, seen));
    return seen;
  };
  const desktop = byDir.get('desktop');
  // electron-builder copies the sub-apps in as built folders, not dependencies.
  const bundledApps = desktop.pkg.build.extraResources
    .map((r) => /^\.\.\/([^/]+)\/dist$/.exec(r.from)?.[1])
    .filter(Boolean);
  assert.ok(bundledApps.length >= 2, 'no bundled sub-apps found: extraResources changed shape');
  const shipped = [desktop, ...bundledApps.map((dir) => byDir.get(dir))]
    .reduce((seen, p) => collect(p, seen), new Set());

  const { paths } = workflows['tag-on-merge.yml'].yaml.on.pull_request;
  const wanted = [
    ...[...shipped].map((dir) => `frontend/${dir}/**`),
    'frontend/vite.chunks.ts', // imported by both sub-apps' vite.config.ts
    'frontend/pnpm-lock.yaml', // library versions compiled into the bundle
  ];
  assert.deepEqual(wanted.filter((p) => !paths.includes(p)), []);
});

describe('no Windows release before its checks (TST-07 / SEC-07 / SEC-N06, 2026-12-23)', () => {
  const jobs = jobsOf('build-desktop.yml');
  const jobCalling = (file) => Object.keys(jobs).find((n) => jobs[n].uses === `./.github/workflows/${file}`);
  const withStep = (predicate) => Object.keys(jobs).filter((n) => (jobs[n].steps ?? []).some(predicate));

  test('both suites can be called and are called', () => {
    for (const file of ['test.yml', 'e2e.yml']) {
      assert.ok('workflow_call' in workflows[file].yaml.on, `${file} is not callable`);
      assert.ok(jobCalling(file), `${file} is not called`);
    }
  });
  test('the release is created as a draft, after the unit tests', () => {
    const creators = withStep((s) => s.uses?.startsWith('softprops/action-gh-release@'));
    assert.equal(creators.length, 1);
    const step = jobs[creators[0]].steps.find((s) => s.uses?.startsWith('softprops/'));
    assert.equal(step.with.draft, true);
    assert.ok(ancestors(jobs, creators[0]).includes(jobCalling('test.yml')));
  });
  test('only one job publishes the draft, after unit tests, e2e and the build', () => {
    const publishers = withStep((s) => /--draft=false/.test(s.run ?? ''));
    assert.equal(publishers.length, 1);
    const waits = ancestors(jobs, publishers[0]);
    for (const need of [jobCalling('test.yml'), jobCalling('e2e.yml'), 'build-windows']) assert.ok(waits.includes(need), need);
    // always()/failure()/!cancelled() would run it although a check failed.
    assert.doesNotMatch(String(jobs[publishers[0]].if), /always|failure|cancelled/);
  });

  describe('a release that stopped is reported to a person', () => {
    // The run belongs to github-actions[bot], so a red run alone may reach nobody.
    const reporters = withStep((s) => /gh issue create/.test(s.run ?? ''));
    const reporter = jobs[reporters[0]];

    test('after every other job, for tags only, whenever nothing was published', () => {
      assert.equal(reporters.length, 1);
      assert.deepEqual([...reporter.needs].sort(), Object.keys(jobs).filter((n) => n !== reporters[0]).sort());
      // Without always() the job would be skipped by the very failure it reports;
      // failure() would miss a job that was cancelled or hit its time limit.
      assert.match(reporter.if, /always\(\)/);
      assert.match(reporter.if, /startsWith\(github\.ref, 'refs\/tags\/desktop-v'\)/);
      assert.match(reporter.if, /needs\.publish\.result != 'success'/);
      assert.equal(reporter.permissions.issues, 'write');
    });

    /** Run the job's real script with a stub `gh`; returns `{ status, calls }`. */
    const report = (openIssue, { listFails = false, isDraft = 'true' } = {}) => {
      const bin = mkdtempSync(join(tmpdir(), 'release-report-'));
      const log = join(bin, 'calls.log');
      const stub = `#!/bin/sh\necho "$*" >> '${log}'\n[ "$1" = release ] && echo '${isDraft}'\n[ "$2" = list ] && { ${listFails ? 'exit 1' : `echo '${openIssue}'`}; }\nexit 0\n`;
      writeFileSync(join(bin, 'gh'), stub, { mode: 0o755 });
      const step = reporter.steps.find((s) => /gh issue create/.test(s.run ?? ''));
      const { status, stderr } = spawnSync('bash', ['-c', step.run], {
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          TAG: 'desktop-v9.9.9',
          RUN_URL: 'https://example.com/run/1',
          NEEDS: JSON.stringify({ 'unit-tests': { result: 'success' }, e2e: { result: 'failure' }, publish: { result: 'skipped' } }),
        },
        encoding: 'utf8',
      });
      return { status, stderr, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
    };

    test('opens an issue naming the version, the failed job and the run', () => {
      const { status, stderr, calls } = report('');
      assert.equal(status, 0, stderr);
      const created = calls.slice(calls.indexOf('issue create'));
      for (const part of ['desktop-v9.9.9', 'e2e: failure', 'https://example.com/run/1']) assert.ok(created.includes(part), part);
      assert.doesNotMatch(created, /unit-tests/); // it passed
    });
    test('a repeated failure of the same version comments on the open issue', () => {
      const { status, stderr, calls } = report('42');
      assert.equal(status, 0, stderr);
      assert.match(calls, /issue comment 42 /);
      assert.doesNotMatch(calls, /issue create/);
    });
    test('stays silent when the version is already public', () => {
      const { status, stderr, calls } = report('', { isDraft: 'false' });
      assert.equal(status, 0, stderr);
      assert.doesNotMatch(calls, /issue (create|comment)/);
    });
    test('fails visibly when GitHub cannot be asked', () => {
      assert.notEqual(report('', { listFails: true }).status, 0);
    });
  });
});

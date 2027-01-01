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

/**
 * Source of the stub `gh` used by runStep. It answers from `replies.json` (first
 * entry whose `call` the arguments start with) and logs every call. `--jq` runs
 * through the real jq, so a broken filter in the workflow fails here as well.
 */
const GH_STUB = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const args = process.argv.slice(2);
appendFileSync(join(__dirname, 'calls.log'), args.join(' ') + '\\n');
const replies = JSON.parse(readFileSync(join(__dirname, 'replies.json'), 'utf8'));
const reply = replies.find((r) => args.join(' ').startsWith(r.call)) ?? {};
if (reply.error) {
  console.error(reply.error);
  process.exit(1);
}
if (reply.json !== undefined) {
  const filter = args[args.indexOf('--jq') + 1];
  const jq = spawnSync('jq', ['-r', filter], { input: JSON.stringify(reply.json), encoding: 'utf8' });
  process.stdout.write(jq.stdout);
  process.stderr.write(jq.stderr);
  process.exitCode = jq.status;
}
`;

/**
 * Run the real script of a workflow step with a stub `gh` first on PATH.
 * `replies` is `[{ call, json | error }]`; a call without a reply succeeds with
 * no output. Returns `{ status, output, calls }`, `calls` being one line per gh
 * call, so a test can also assert what was NOT done.
 */
const runStep = (step, replies, env = {}) => {
  const bin = mkdtempSync(join(tmpdir(), 'workflow-step-'));
  const log = join(bin, 'calls.log');
  writeFileSync(join(bin, 'gh'), GH_STUB, { mode: 0o755 });
  writeFileSync(join(bin, 'replies.json'), JSON.stringify(replies));
  // `-e` because GitHub starts every run step that way.
  const { status, stdout, stderr } = spawnSync('bash', ['-e', '-c', step.run], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ...env },
    encoding: 'utf8',
  });
  return { status, output: stdout + stderr, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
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

test('test.yml tests the statistics relay, which no workspace run reaches (2026-12-24)', () => {
  const step = jobsOf('test.yml').test.steps.find((s) => s.run?.includes('php relay/test/run.php'));
  assert.ok(step && !step['continue-on-error']);
});

test('build-web.yml runs both browser suites on the built bundle (TST-01 / TST-15 / TST-N01, 2026-12-23)', () => {
  const runs = Object.values(jobsOf('build-web.yml')).flatMap(runsOf);
  const at = (re) => runs.findIndex((r) => re.test(r));
  assert.ok(at(/test:e2e$/m) >= 0);
  assert.ok(at(/test:e2e:web$/m) > at(/build-web\.sh/), 'the smoke test must follow the build');
});

test('build-web.yml opens a project file in a real browser (2026-12-29)', () => {
  const steps = Object.values(jobsOf('build-web.yml')).flatMap((j) => j.steps ?? []);
  assert.ok(steps.some((s) => s['working-directory'] === 'frontend/shared-project-file' && /test:e2e$/m.test(s.run ?? '')));
});

test('a failed browser suite keeps its trace until the upload (review of TST-01 / TST-15, 2026-12-23)', async () => {
  // Playwright empties a config's outputDir when it starts. The landing suite
  // runs after a failed smoke test, so a nested folder lost the smoke trace.
  const configs = ['landing/playwright.config.ts', 'landing/playwright.web.config.ts', 'shared-project-file/playwright.config.ts']
    .map((f) => join(FRONTEND, f));
  const dirs = await Promise.all(
    configs.map(async (file) => {
      const { default: config } = await import(pathToFileURL(file).href);
      return resolve(dirname(file), config.outputDir ?? 'test-results'); // Playwright's default
    }),
  );
  const contains = (parent, child) => !relative(parent, child).startsWith('..');
  const nested = dirs.some((a, i) => dirs.some((b, j) => i !== j && contains(a, b)));
  assert.ok(!nested, `one folder holds the other: ${dirs}`);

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

// 2026-12-28: the start page became a built app too. electron-builder only warns when
// a folder of `extraResources` is missing, and the packaged app then opens blank.
test('every app packed into the Windows bundle is built for it, by each way of building', () => {
  const desktop = packages.find((p) => p.dir === 'desktop').pkg;
  const apps = desktop.build.extraResources.flatMap(({ from }) => /^\.\.\/([^/]+)\/dist$/.exec(from)?.[1] ?? []);
  assert.ok(apps.includes('landing'), 'the start page is not packed');
  const steps = Object.values(jobsOf('build-desktop.yml')).flatMap((job) => job.steps ?? []);
  const script = readFileSync(join(FRONTEND, 'desktop/build.sh'), 'utf8');
  for (const app of apps) {
    const step = steps.find((s) => (s.run ?? '').trim() === `pnpm --filter @airq/${app} build`);
    assert.equal(step?.env?.VITE_DESKTOP_BUILD, 'true', `build-desktop.yml does not build ${app} for Windows`);
    assert.ok(script.includes(`cd "$FRONTEND_DIR/${app}"\nVITE_DESKTOP_BUILD=true pnpm run build`), `build.sh does not build ${app}`);
    assert.ok(desktop.scripts['build:apps'].includes(`build:${app}`), `build:apps does not build ${app}`);
    assert.match(desktop.scripts[`build:${app}`], new RegExp(`VITE_DESKTOP_BUILD=true pnpm --filter @airq/${app} build$`));
  }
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

  // 2027-01-01: data without the airfields would have gone out with the next release, unnoticed.
  test('the map data of a release are checked before anything is built, those of a branch are not', () => {
    const { steps } = jobs['build-windows'];
    const at = steps.findIndex((s) => s.run === 'node scripts/fetch-course-data.mjs --release');
    assert.ok(at >= 0, 'the check is gone');
    assert.equal(steps[at].if, "startsWith(github.ref, 'refs/tags/desktop-v')");
    assert.ok(at < steps.findIndex((s) => / build$/.test(s.run ?? '')));
    const others = Object.entries(workflows).filter(([file, { text }]) => file !== 'build-desktop.yml' && text.includes('--release'));
    assert.deepEqual(others.map(([file]) => file), []);
  });

  describe('a version that is already public is never rebuilt (review of #149, 2026-12-23)', () => {
    const { steps } = jobs[withStep((s) => s.uses?.startsWith('softprops/action-gh-release@'))[0]];
    const at = steps.findIndex((s) => /gh release view .*isDraft/.test(s.run ?? ''));

    /** Run the refusal step for one answer to "is this release a draft?". */
    const refuse = (reply) => runStep(steps[at], [{ call: 'release view desktop-v2.31.10 ', ...reply }], { TAG: 'desktop-v2.31.10' });

    test('the check comes before the step that would replace its files', () => {
      assert.ok(at >= 0, 'the refusal step is gone');
      assert.ok(at < steps.findIndex((s) => s.uses?.startsWith('softprops/')));
    });
    test('a published release stops the job', () => {
      const { status, output } = refuse({ json: { isDraft: false } });
      assert.notEqual(status, 0);
      assert.match(output, /already published/);
    });
    test('a leftover draft may be rebuilt', () => {
      const { status, output } = refuse({ json: { isDraft: true } });
      assert.equal(status, 0, output);
    });
    test('a version without a release goes on', () => {
      const { status, output } = refuse({ error: 'release not found' });
      assert.equal(status, 0, output);
    });
    test('any other answer stops the job: not knowing is not "unpublished"', () => {
      const { status, output } = refuse({ error: 'HTTP 502: Bad Gateway' });
      assert.notEqual(status, 0);
      assert.match(output, /HTTP 502/);
    });
  });

  describe('the draft is published complete and marked correctly (review of #149, 2026-12-23)', () => {
    const publisher = withStep((s) => /--draft=false/.test(s.run ?? ''))[0];
    const step = jobs[publisher].steps.find((s) => /--draft=false/.test(s.run ?? ''));
    const BOTH = ['photo-helper-setup.exe', 'photo-helper-portable.exe'];

    /** Run the publish step for a tag, its draft's files and the public tags. */
    const publish = (tag, files, publicTags) =>
      runStep(
        step,
        [
          { call: `release view ${tag} `, json: { assets: files.map((name) => ({ name })) } },
          { call: 'release list ', json: publicTags.map((tagName) => ({ tagName })) },
        ],
        { TAG: tag },
      );

    test('the highest version becomes Latest', () => {
      // 2.31.9 sorts after 2.31.10 as plain text, and a tag of another kind must
      // not count as a newer Windows version.
      const { status, output, calls } = publish('desktop-v2.31.10', BOTH, ['web-v99.0.0', 'desktop-v2.31.9']);
      assert.equal(status, 0, output);
      assert.match(calls, /^release edit desktop-v2\.31\.10 --draft=false --latest=true$/m);
      // A draft that never came out must not take "Latest" from a public version.
      assert.match(calls, /^release list .*--exclude-drafts/m);
    });
    test('the very first release becomes Latest', () => {
      const { status, output, calls } = publish('desktop-v2.31.10', BOTH, []);
      assert.equal(status, 0, output);
      assert.match(calls, /--latest=true$/m);
    });
    test('an older version that finishes late is published, but not as Latest', () => {
      const { status, output, calls } = publish('desktop-v2.31.8', BOTH, ['desktop-v2.31.10', 'desktop-v2.31.7']);
      assert.equal(status, 0, output);
      assert.match(calls, /^release edit desktop-v2\.31\.8 --draft=false --latest=false$/m);
    });
    test('a draft without both exe files stays a draft', () => {
      for (const files of [[], [BOTH[0]], [BOTH[1], 'latest.yml'], [...BOTH, 'extra.exe']]) {
        const { status, calls } = publish('desktop-v2.31.10', files, ['desktop-v2.31.9']);
        assert.notEqual(status, 0, String(files));
        assert.doesNotMatch(calls, /release edit/, String(files));
      }
    });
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

    /** Run the report step; `issues` is the open-issue list or a gh error. */
    const report = ({ issues = { json: [] }, isDraft = true } = {}) =>
      runStep(
        reporter.steps.find((s) => /gh issue create/.test(s.run ?? '')),
        [
          { call: 'release view ', json: { isDraft } },
          { call: 'issue list ', ...issues },
        ],
        {
          TAG: 'desktop-v9.9.9',
          RUN_URL: 'https://example.com/run/1',
          NEEDS: JSON.stringify({ 'unit-tests': { result: 'success' }, e2e: { result: 'failure' }, publish: { result: 'skipped' } }),
        },
      );

    test('opens an issue naming the version, the failed job and the run', () => {
      const { status, output, calls } = report({ issues: { json: [{ number: 7, title: 'Windows release desktop-v9.9.8 was not published' }] } });
      assert.equal(status, 0, output);
      const created = calls.slice(calls.indexOf('issue create'));
      for (const part of ['desktop-v9.9.9', 'e2e: failure', 'https://example.com/run/1']) assert.ok(created.includes(part), part);
      assert.doesNotMatch(created, /unit-tests/); // it passed
    });
    test('a repeated failure of the same version comments on the open issue', () => {
      const { status, output, calls } = report({ issues: { json: [{ number: 42, title: 'Windows release desktop-v9.9.9 was not published' }] } });
      assert.equal(status, 0, output);
      assert.match(calls, /issue comment 42 /);
      assert.doesNotMatch(calls, /issue create/);
    });
    test('stays silent when the version is already public', () => {
      const { status, output, calls } = report({ isDraft: false });
      assert.equal(status, 0, output);
      assert.doesNotMatch(calls, /issue (create|comment)/);
    });
    test('fails visibly when GitHub cannot be asked', () => {
      assert.notEqual(report({ issues: { error: 'HTTP 502' } }).status, 0);
    });
  });
});

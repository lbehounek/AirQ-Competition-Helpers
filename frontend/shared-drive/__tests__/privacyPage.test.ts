/** The privacy page: who is named on it comes from the build and from nowhere else. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPERATOR_ENV, operatorFrom, privacyPage, privacyPagePlugin } from '../privacyPage';

const OPERATOR = { name: 'Jméno Provozovatele', email: 'info@example.com' };
const env = { [OPERATOR_ENV.name]: OPERATOR.name, [OPERATOR_ENV.email]: OPERATOR.email };

describe('the operator', () => {
  it('is taken from the two build variables', () => {
    expect(operatorFrom(env)).toEqual(OPERATOR);
    expect(operatorFrom({ PRIVACY_OPERATOR: `  ${OPERATOR.name} `, PRIVACY_EMAIL: ` ${OPERATOR.email}\n` })).toEqual(OPERATOR);
  });

  it.each([
    [{}], [{ PRIVACY_OPERATOR: OPERATOR.name }], [{ PRIVACY_EMAIL: OPERATOR.email }], [{ ...env, PRIVACY_EMAIL: 'not-an-address' }],
    [{ ...env, PRIVACY_EMAIL: 'a@b' }], [{ ...env, PRIVACY_EMAIL: 'a b@example.com' }], [{ ...env, PRIVACY_OPERATOR: 'a\nb' }],
    [{ ...env, PRIVACY_OPERATOR: '<b>x</b>' }], [{ ...env, PRIVACY_OPERATOR: 'x'.repeat(81) }],
  ])('is refused as %j, without repeating what was given', (given) => {
    const result = operatorFrom(given);
    expect(result).toHaveProperty('problem');
    for (const value of Object.values(given)) expect((result as { problem: string }).problem).not.toContain(value);
  });
});

describe('the page', () => {
  const page = privacyPage(OPERATOR);

  it('names the operator and the contact in both languages', () => {
    expect(page).toContain('Provozovatel aplikace: Jméno Provozovatele');
    expect(page).toContain('The app is run by Jméno Provozovatele');
    expect(page.match(/href="mailto:info@example\.com"/g)).toHaveLength(2);
    expect(page).toContain('<article id="cs" lang="cs">');
    expect(page).toContain('<article id="en" lang="en">');
  });

  it('says the same things in both languages', () => {
    const headings = (id: string) => page.slice(page.indexOf(`id="${id}"`)).split('</article>')[0]!.match(/<h2>/g)!.length;
    const lines = (id: string) => page.slice(page.indexOf(`id="${id}"`)).split('</article>')[0]!.match(/<p>/g)!.length;
    expect(headings('cs')).toBe(headings('en'));
    expect(lines('cs')).toBe(lines('en'));
    expect(headings('cs')).toBe(7);
  });

  it('is one static file: no script, nothing loaded from elsewhere', () => {
    expect(page).not.toMatch(/<script|javascript:|onclick=|<iframe|<form/i);
    const loaded = [...page.matchAll(/(?:src|href)="([^"]+)"/g)].map(([, address]) => address);
    expect(loaded.filter((address) => !/^(#|\/$|\/icon\.svg$|mailto:)/.test(address!))).toEqual([]);
    expect(page).not.toMatch(/url\(/);
  });

  it('prints a name with special characters as text', () => {
    const odd = privacyPage({ name: 'Anna "Bára" O\'Neil & syn', email: OPERATOR.email });
    expect(odd).toContain('Anna &#34;B&#225;ra&#34; O&#39;Neil &#38; syn'.replace('&#225;', 'á'));
    expect(odd).not.toContain('"Bára"');
  });

  it('promises nothing the law would have to be checked for, and names no server of ours', () => {
    expect(page).not.toMatch(/GDPR|nařízení|regulation|compliant|v souladu|po dobu \d|for \d+ (days|months|years)/i);
    expect(page).not.toMatch(/https?:\/\//);
  });
});

describe('the build', () => {
  const run = (options: Parameters<typeof privacyPagePlugin>[0]) => {
    const plugin = privacyPagePlugin(options);
    const emitted: Array<{ fileName: string; source: string }> = [];
    if (!plugin) return { plugin, emitted };
    const context = { emitFile: (file: { fileName: string; source: string }) => emitted.push(file), error: (message: string) => { throw new Error(message); } };
    (plugin.generateBundle as unknown as (this: typeof context) => void).call(context);
    return { plugin, emitted };
  };

  it('adds the page to a web with the sign-in', () => {
    const { emitted } = run({ isDesktop: false, hasGoogleSignIn: true, env });
    expect(emitted.map(({ fileName }) => fileName)).toEqual(['privacy.html']);
    expect(emitted[0]!.source).toContain('info@example.com');
  });

  it('stops a web with the sign-in that does not say who runs it', () => {
    expect(() => run({ isDesktop: false, hasGoogleSignIn: true, env: {} })).toThrowError(/needs its privacy page: PRIVACY_OPERATOR and PRIVACY_EMAIL must both be set/);
  });

  it('leaves a web without the sign-in, and the Windows app, without the page', () => {
    expect(run({ isDesktop: false, hasGoogleSignIn: false, env }).plugin).toBeNull();
    expect(run({ isDesktop: true, hasGoogleSignIn: true, env }).plugin).toBeNull();
  });
});

describe('the repository', () => {
  /** Every file of this package that is checked in. */
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules') return [];
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? files(file) : [file];
  });

  it('holds no address of a person: only those of the reserved example domains', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const found = files(root).flatMap((file) => (readFileSync(file, 'utf8').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g) ?? []).map((address) => `${path.relative(root, file)}: ${address}`));
    // `x@gmail.com` stands for "a personal account" in the tests; Gmail has no address that short.
    const allowed = /: ([^@]+@(example\.(com|org|net)|[a-z-]+\.example)|x@gmail\.com)$/;
    expect(found.filter((line) => !allowed.test(line))).toEqual([]);
  });
});

// The privacy page of the web, `/privacy.html`, made when the web is built. Imported by
// path from `landing/vite.config.ts` (like ../shared-usage/vitePlugin.ts), so that Vite
// bundles it into the config.
//
// Who runs the app and how to reach them is not in this repository: both come from the
// environment of the build. A web with the sign-in to Google is not built without them,
// because Google's rules want a privacy page behind the consent screen, and a page that
// names nobody would be published unnoticed.
//
// The page is one static file without any script: its Content-Security-Policy in
// firebase.json allows nothing but its own inline style.

import type { Plugin } from 'vite'

export interface Operator {
  /** Who runs the app, as it is to be printed. */
  name: string
  /** The address made for the app. */
  email: string
}

/** Names of the build variables; scripts/build-web.sh passes them on. */
export const OPERATOR_ENV = { name: 'PRIVACY_OPERATOR', email: 'PRIVACY_EMAIL' } as const

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/**
 * The operator from the environment, or what is wrong with it as `{ problem }`. The
 * values themselves are never part of a problem: a build log is read by others.
 */
export function operatorFrom(env: Record<string, string | undefined>): Operator | { problem: string } {
  const name = (env[OPERATOR_ENV.name] ?? '').trim()
  const email = (env[OPERATOR_ENV.email] ?? '').trim()
  if (!name || !email) return { problem: `${OPERATOR_ENV.name} and ${OPERATOR_ENV.email} must both be set` }
  // Printable text of one line; the page escapes it, this only refuses a pasted mistake.
  if (name.length > 80 || /[\u0000-\u001f<>]/.test(name)) return { problem: `${OPERATOR_ENV.name} is not a name of one line` }
  if (email.length > 120 || !/^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/.test(email)) return { problem: `${OPERATOR_ENV.email} is not an e-mail address` }
  return { name, email }
}

interface Section { title: string; lines: string[] }
interface Language {
  code: 'cs' | 'en'
  other: string
  title: string
  lead: string
  operator: (name: string) => string
  contact: string
  sections: Section[]
}

/**
 * What the page says. Every sentence states what the code does today; when that
 * changes, this changes with it (docs/DRIVE_BACKUP.md lists what to keep in step).
 */
const LANGUAGES: Language[] = [
  {
    code: 'cs',
    other: 'English',
    title: 'Ochrana soukromí',
    lead: 'AirQ Competition Helpers připravuje tratě a fotky leteckých soutěží. Vaše soutěže zůstávají u vás.',
    operator: (name) => `Provozovatel aplikace: ${name}`,
    contact: 'Kontakt',
    sections: [
      {
        title: 'Kde jsou vaše soutěže',
        lines: [
          'Soutěže, tratě a fotky se ukládají jen ve vašem prohlížeči, nebo v aplikaci pro Windows na vašem počítači.',
          'Na naše servery se neposílají a my je nevidíme.',
        ],
      },
      {
        title: 'Přihlášení účtem Google',
        lines: [
          'Je nepovinné a slouží jen k záloze soutěží na váš Disk Google a k jejich přenosu mezi webem a Windows.',
          'Nevedeme žádný seznam uživatelů. Vaši e-mailovou adresu aplikace jen zobrazí, neukládá ji a nikam ji neposílá.',
          'Na webu platí přihlášení, dokud je stránka otevřená. Aplikace pro Windows si je zapamatuje jen tehdy, když o to požádáte, a uloží je zašifrované ve vašem počítači.',
        ],
      },
      {
        title: 'Co aplikace na Disku smí',
        lines: [
          'Žádá o jediné oprávnění: vidět a měnit soubory, které sama vytvořila. K ostatním souborům na vašem Disku přístup nemá.',
        ],
      },
      {
        title: 'Záloha',
        lines: [
          'Záloha je soubor „AirQ záloha“ se čtyřmístným kódem ve složce „AirQ zálohy“ na vašem Disku. Obsahuje celou soutěž včetně řešení.',
          'Soubor je váš: kdo k němu má přístup, určujete na Disku vy. Před každou zálohou aplikace kontroluje, zda soubor ani složka nejsou sdílené.',
          'Pro Disk Google platí podmínky společnosti Google.',
        ],
      },
      {
        title: 'Jak přístup ukončit',
        lines: [
          '„Odhlásit“ ukončí přístup na tomto počítači. „Odpojit všechny počítače“ zruší povolení u Googlu; totéž uděláte v nastavení svého účtu Google.',
          'Soubory na Disku zůstávají, dokud je sami nesmažete.',
        ],
      },
      {
        title: 'Mapy',
        lines: [
          'Mapové podklady se načítají přímo od poskytovatelů map. Ti proto vidí adresu vašeho počítače v internetu a oblast, na kterou se díváte.',
        ],
      },
      {
        title: 'Měření používání webu',
        lines: [
          'Měříme bez cookies: které stránky a funkce se používají, jak daleko stránku projdete, přibližné počty a kde se něco nepovede.',
          'K návštěvě se zaznamená přibližné místo podle IP adresy, prohlížeč a zařízení, jazyk, velikost obrazovky, web, ze kterého jste přišli, a web, na který od nás odejdete.',
          'Z IP adresy a prohlížeče vzniká kód, který spojí vaše návštěvy během měsíce. IP adresu a čas zapisuje i protokol hostingu.',
          'Nikdy neposíláme fotky, soubory, tratě ani názvy soutěží. Měření si do prohlížeče nic neukládá a údaje nedáváme reklamním firmám.',
          'Pokud váš prohlížeč vysílá signál Global Privacy Control, neměříme nic. Aplikace pro Windows neměří nic.',
        ],
      },
    ],
  },
  {
    code: 'en',
    other: 'Česky',
    title: 'Privacy',
    lead: 'AirQ Competition Helpers prepares the courses and photos of flying competitions. Your competitions stay with you.',
    operator: (name) => `The app is run by ${name}`,
    contact: 'Contact',
    sections: [
      {
        title: 'Where your competitions are',
        lines: [
          'Competitions, courses and photos are stored only in your browser, or in the Windows app on your computer.',
          'They are not sent to our servers and we cannot see them.',
        ],
      },
      {
        title: 'Signing in with Google',
        lines: [
          'It is optional and is only for backing competitions up to your Google Drive and moving them between the web and Windows.',
          'We keep no list of users. The app only shows your e-mail address; it does not store it or send it anywhere.',
          'On the web you stay signed in while the page is open. The Windows app remembers the sign-in only when you ask it to, and keeps it encrypted on your computer.',
        ],
      },
      {
        title: 'What the app may do on Drive',
        lines: [
          'It asks for one permission: to see and change the files it has created itself. It has no access to the other files on your Drive.',
        ],
      },
      {
        title: 'The backup',
        lines: [
          'A backup is a file “AirQ záloha” with a code of four characters in the folder “AirQ zálohy” on your Drive. It holds the whole competition, the solution included.',
          'The file is yours: you decide on Drive who has access to it. Before every backup the app checks that neither the file nor the folder is shared.',
          'Google’s own terms apply to Google Drive.',
        ],
      },
      {
        title: 'How to end the access',
        lines: [
          '“Sign out” ends the access on this computer. “Disconnect all computers” removes the permission at Google; you can do the same in the settings of your Google account.',
          'The files on Drive stay until you delete them yourself.',
        ],
      },
      {
        title: 'Maps',
        lines: [
          'Map tiles are loaded straight from the map providers. They therefore see the internet address of your computer and the area you are looking at.',
        ],
      },
      {
        title: 'Measuring how the web is used',
        lines: [
          'We measure without cookies: which pages and functions are used, how far you scroll, rough counts and where something fails.',
          'With a visit we record the approximate place by IP address, the browser and device, the language, the screen size, the site you came from and the site you leave for.',
          'The IP address and the browser make a code that links your visits within a month. The hosting log records the IP address and the time as well.',
          'We never send photos, files, courses or names of competitions. Measuring stores nothing in your browser and we give the data to no advertising company.',
          'If your browser sends the Global Privacy Control signal, we measure nothing. The Windows app measures nothing.',
        ],
      },
    ],
  },
]

const STYLE = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:#f5f7fa;color:#1f2933;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
header{background:#1565c0;color:#fff;padding:14px 20px;font-weight:700}
header a{color:#fff;text-decoration:none}
main{max-width:760px;margin:0 auto;padding:20px 16px 48px}
article{background:#fff;border:1px solid #d9e0e8;border-radius:12px;padding:20px 24px;margin-top:20px}
h1{font-size:28px;margin:0 0 6px}
h2{font-size:17px;margin:22px 0 4px;color:#0d47a1}
p{margin:4px 0;overflow-wrap:anywhere}
.lead{color:#52606d}
.who{margin-top:14px;padding:12px 14px;background:#e8f1fb;border-radius:8px;font-weight:600}
.who a{font-weight:400}
nav{margin-top:16px;font-size:14px}
a{color:#1565c0}
@media (max-width:420px){article{padding:16px}h1{font-size:24px}}
`.replace(/\n/g, '')

/** The whole page as HTML, in Czech and below it in English. */
export function privacyPage({ name, email }: Operator): string {
  const mail = escapeHtml(email)
  const part = (language: Language, otherCode: string) => `
<article id="${language.code}" lang="${language.code}">
<h1>${escapeHtml(language.title)}</h1>
<p class="lead">${escapeHtml(language.lead)}</p>
<p class="who">${escapeHtml(language.operator(name))}<br>${escapeHtml(language.contact)}: <a href="mailto:${mail}">${mail}</a></p>
${language.sections.map(({ title, lines }) => `<h2>${escapeHtml(title)}</h2>\n${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')}`).join('\n')}
<nav><a href="#${otherCode}">${escapeHtml(language.other)}</a> · <a href="/">AirQ Competition Helpers</a></nav>
</article>`
  const [cs, en] = LANGUAGES as [Language, Language]
  return `<!doctype html>
<html lang="cs">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light">
<link rel="icon" type="image/svg+xml" href="/icon.svg">
<title>Ochrana soukromí · Privacy – AirQ Competition Helpers</title>
<style>${STYLE}</style>
</head>
<body>
<header><a href="/">AirQ Competition Helpers</a></header>
<main>${part(cs, 'en')}${part(en, 'cs')}
</main>
</body>
</html>
`
}

interface Options {
  /** True for the Electron build, which has no pages of its own on the web. */
  isDesktop: boolean
  /** True when this build has the sign-in to Google. */
  hasGoogleSignIn: boolean
  env: Record<string, string | undefined>
}

/**
 * Vite plugin that adds `/privacy.html` to a web build with the sign-in to Google, and
 * stops such a build when it is not told who the operator is. A build without the
 * sign-in gets no page: nothing links to it there.
 */
export function privacyPagePlugin({ isDesktop, hasGoogleSignIn, env }: Options): Plugin | null {
  if (isDesktop || !hasGoogleSignIn) return null
  return {
    name: 'airq:privacy-page',
    apply: 'build',
    generateBundle() {
      const operator = operatorFrom(env)
      if ('problem' in operator) {
        this.error(`The web has the sign-in to Google, so it needs its privacy page: ${operator.problem}.`)
      }
      this.emitFile({ type: 'asset', fileName: 'privacy.html', source: privacyPage(operator as Operator) })
    },
  }
}

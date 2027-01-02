# Backup to the user's own Google Drive

A competition can be backed up to the Google Drive of the person who makes it, and opened
from there on another computer. It is optional: without a Google account nothing is missing
and nobody is asked to sign in.

**First rule: a competition is secret until it is flown.** Every choice below follows from it.

## What it is and what it is not

| | |
|---|---|
| Who signs in | The user, at Google, with the account they choose. We have no accounts, no list of users and no server of our own in this. |
| What Google lets the app do | Scope `drive.file` only: the app sees the files **it made itself** and nothing else on the Drive. |
| What is stored | The same file as "Save competition to a file" (`shared-project-file`, a ZIP). No password on it. |
| Where | Folder `AirQ zálohy` in the root of the Drive, file `AirQ záloha K7M2.zip`. The four characters are random. Neither name says anything about the competition. |
| Name of the competition | Only in a private field of the file (`appProperties`), which other apps and the Drive web page do not show. |
| When | The first backup of a competition is made by hand. After it, the competition backs itself up when it changes and the start page is open with the same account signed in. |

## Where the code is

```
frontend/shared-drive/
  src/
    config.ts        the client id of the web (checked shape), the addresses, the scope
    names.ts         names of the file and folder, the random code
    answers.ts       strict check of everything Google answers
    driveHttp.ts     the Drive calls (about, list, create, resumable upload, download, permissions)
    backUp.ts        one backup: check of sharing, upload in parts, check after upload
    backups.ts       the list on Drive, download, "is it safely backed up"
    record.ts        drive.json of a competition: which file, which account, what content
    state.ts         what the line under a competition says
    lock.ts          one backup of a competition at a time, over all tabs
    webAccount.ts    sign-in on the web (Google Identity Services, token in memory)
    windowsAccount.ts sign-in in the Windows app (everything through the main process)
    watchSignIn.ts   "Google refused the token" -> the screens show signed out
    screens/         the card, the line, the dialogs, texts cs + en
  privacyPage.ts     the privacy page, made at build time
  testing/           a stand-in for Google (OAuth + Drive) for tests
frontend/desktop/lib/
  driveClient.js     the client of the Windows app, the addresses
  driveOAuth.js      sign-in in the system browser: loopback, PKCE, state
  driveVault.js      the kept sign-in, encrypted by the system (safeStorage)
  driveTokens.js     tokens in the memory of the main process, renewal, revocation
  driveGate.js       the closed list of requests a page may send to Google
```

The web and the Windows app share everything except *how somebody signs in* and *who talks
to Google*. The rules of a backup are tested once and hold for both.

## How nothing leaks

1. **The folder and the file are checked for sharing before every upload and after it.**
   Drive is asked whether the item is `shared`, owned by the user and outside a shared drive;
   only a plain "private" on all three counts, anything else or a missing field stops the
   backup with "somebody shares the folder". Nothing is uploaded into a shared folder, and a
   folder that cannot be read or lies in the bin counts as not private. New files are created with
   `ignoreDefaultVisibility`, so a company default cannot share them.
2. **Names say nothing.** The name of the competition is not in the name of the file, in an
   address, in a log or in the usage statistics. The statistics get no event from this
   feature at all.
3. **Errors carry a kind and Google's own short code only** (`DriveError`): no id, no name,
   no address, no token. The stand-in for Google fails a test when a name of a competition
   appears in a path, a query or a header of any request.
4. **Nothing of Google's loads before the click on sign-in.** The script of Google Identity
   Services is added to the page by the click. Tested on the built bundle in a browser.
5. **The start page has a Content-Security-Policy** (`firebase.json`) that lets it talk to
   itself, to the three hosts of Google this needs, and to the statistics relay. No
   `Cross-Origin-Opener-Policy` is sent on it, because Google's window has to answer the page.
6. **Tokens.** On the web the access token lives in the memory of the page and dies with it
   (an hour at most); nothing is stored. In the Windows app tokens live in the main process
   only. A page of the app cannot read them: it sends requests through a gate that accepts a
   closed list of Drive calls, adds the token itself and hides upload addresses behind
   made-up ids. A sign-in is kept between starts only when the user ticks it, and then
   encrypted by Windows (`safeStorage`).
7. **What comes from Drive is not trusted.** Every answer is checked field by field
   (`answers.ts`), a downloaded file goes through the same reader as a file from a disk, and
   a backup in a newer format is refused before it is downloaded.
8. **Disconnect** revokes the permission at Google. Files on the Drive stay: they are the user's.

## Two computers

A backup remembers a random text of its last upload (`run`). Before an upload the app looks
whether the file on Drive still carries the text it wrote itself. If not, somebody else
backed the competition up meanwhile (another computer), and the app does **not** overwrite:
it uploads a second file. "Open from Google Drive" then lists both, newest first, with the
time and whether it came from the web or Windows. Nothing is merged and nothing is lost.

A competition is offered for deleting from a computer (at sign-out) only when Drive, asked
at that moment, holds the backup of exactly the content that is on the computer. A backup
that was sent with photos missing, or from a file prepared before a later change, never counts.

## Known limits

- **Two computers within the same second or two.** The check "is the file still the one I
  wrote" is made right before the last part of an upload. Two computers that both pass it
  at the same time overwrite one another; the later one wins.
- **Web: an upload that takes longer than the sign-in** (about an hour, so hundreds of MB on a
  slow line) stops with "sign in again" and starts from the beginning. Add when: users meet
  it. Then pause, let the user sign in and continue the same upload.
- **Signing out while a backup runs by itself** leaves that backup marked as failed; the
  next click on "Try again" clears it.
- **Only the size and the `run` of a file are compared**, not a checksum.
- The map and the editor are pages of the same origin as the start page and carry only the
  framing header, not its Content-Security-Policy.

## Setting it up

The feature is not in a build at all until the build is given a Google client.

| Value | Where | Used for |
|---|---|---|
| `GOOGLE_CLIENT_ID_WEB` | environment of `scripts/build-web.sh` | OAuth client of type *Web application*. Not a secret (it is in the page). Without it the web has no sign-in. |
| `PRIVACY_OPERATOR`, `PRIVACY_EMAIL` | environment of `scripts/build-web.sh` | Who runs the app and how to reach them, printed on `/privacy.html`. Never in the repository. A build **with** the client id and without these two fails. |
| `GOOGLE_DESKTOP_CLIENT_ID`, `GOOGLE_DESKTOP_CLIENT_SECRET` | environment of the Windows build (GitHub: variable + secret) | OAuth client of type *Desktop app*. `scripts/write-desktop-google-client.mjs` writes them into a git-ignored file for the main process; without both the app has no sign-in. |
| `PRIVACY_PAGE_URL` | GitHub variable of the Windows build | Address of the privacy page of the web, linked from the app. Without it there is no link. |

In Google's console (once, by the owner of the project): enable the Drive API; on the consent
screen give the home page and the privacy page of the web and the single scope
`.../auth/drive.file`; create the two clients. The web client gets the JavaScript origins of
the web (`https://<project>.web.app` and `https://<project>.firebaseapp.com`) and **no**
redirect address. The desktop client needs nothing more. `drive.file` is a non-sensitive
scope, so no security assessment is asked for; the consent screen still has to be published
("In production"), otherwise a sign-in kept by the Windows app stops working after 7 days.

## The privacy page

`/privacy.html` is written by `frontend/shared-drive/privacyPage.ts` when the web is built
(cs + en on one page, no script). It has to stay true. **Change it in the same pull request**
as any change of: what the usage statistics send (`frontend/shared-usage`, `docs/analytics.md`),
which map providers are used, what is stored on the computer, the scope asked from Google,
or how long a sign-in lasts.

## Tests

- `frontend/shared-drive/__tests__`: the rules against the stand-in for Google, which behaves
  like the documented API and can be told to fail: upload in parts with a cut connection,
  an expired token, a full Drive, rate limits, a shared folder, a file changed elsewhere,
  deleted or in the bin, slow answers, consent refused, window closed. Screens in every state.
- `frontend/desktop/__tests__/drive*.test.js`: sign-in, the vault, tokens, the gate, and the
  real `main.js` with a stand-in for Electron.
- `frontend/landing/e2e-web/drive-backup.spec.ts`: the built bundle behind the hosting
  headers in Chromium, with Google's hosts routed to the stand-in.
- `scripts/*.test.mjs`: the build values, the headers of the start page.

## What only a trial with the real Google can confirm

The stand-in follows Google's documentation; these points the documentation does not settle,
or they depend on the real servers. Try them on a preview channel before the first release.

1. The sign-in window opens and answers under our Content-Security-Policy, with no
   `Cross-Origin-Opener-Policy` on the page, in Chrome, Edge, Firefox and Safari.
2. The browser lets the page read `Location` and `Range` of the upload answers (CORS).
3. Parts of an upload are accepted on the upload address after the token that started it
   has expired (we send the current token with every part).
4. The form of the upload address for an update of an existing file, which the gate of the
   Windows app checks (`/upload/drive/v3/files/<id>?…upload_id=…`).
5. `ignoreDefaultVisibility` and `fields` are honoured when an upload is started.
6. A file made by the web client is seen by the desktop client and the other way round
   (both clients must be in **one** Google Cloud project).
7. Revoking from one client ends the permission of the other.
8. `drive.file` is enough to read `permissions` of the app's own folder and file, also in a
   company Workspace, and what a shared drive or a restricted Workspace answers.
9. The real lifetime of a token (`expires_in`), and a download of a large file in one piece.
10. Firebase Hosting applies the header rules of `firebase.json` as `serve-web.mjs` does
    (the last matching rule wins per header).
11. Windows: the firewall does not ask about a listener on `127.0.0.1`; the default browser
    returns to the app; `safeStorage` works on a machine joined to a domain.
12. Windows behind a company proxy: the main process uses Node's `fetch`, which ignores the
    system proxy. Add when: such a user cannot sign in. Then use Electron's `net.fetch`.

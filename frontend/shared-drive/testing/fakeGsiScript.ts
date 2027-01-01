/**
 * What the stand-in serves as `https://accounts.google.com/gsi/client`: the part of Google's
 * library the app uses, with the documented names and behaviour of the token model.
 *
 *   google.accounts.oauth2.initTokenClient({ client_id, scope, callback, error_callback, prompt, login_hint })
 *     .requestAccessToken({ prompt, login_hint })
 *   google.accounts.oauth2.hasGrantedAllScopes(tokenResponse, ...scopes)
 *   google.accounts.oauth2.revoke(accessToken, done)
 *
 * The window it opens is the consent screen of the stand-in, which answers to the page that
 * opened it. `error_callback` gets `popup_failed_to_open` and `popup_closed` as documented.
 */
export const fakeGsiScript = (): string => `(${library.toString()})();`;

/** Runs in the page. Plain JavaScript without closures over this module. */
function library(): void {
  const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
  const REVOKE = 'https://oauth2.googleapis.com/revoke';
  type Config = Record<string, unknown> & {
    client_id: string;
    scope: string;
    callback: (response: Record<string, unknown>) => void;
    error_callback?: (error: { type: string; message: string }) => void;
  };

  const initTokenClient = (config: Config) => ({
    requestAccessToken(override: Record<string, unknown> = {}) {
      const options: Record<string, unknown> = Object.assign({}, config, override);
      const query = new URLSearchParams({
        gsiwebsdk: '3',
        client_id: config.client_id,
        scope: config.scope,
        response_type: 'token',
        origin: window.location.origin,
        prompt: String(options.prompt ?? ''),
      });
      if (options.login_hint) query.set('login_hint', String(options.login_hint));
      const popup = window.open(`${AUTH}?${query}`, 'g_auth_token', 'width=480,height=640');
      if (!popup) {
        config.error_callback?.({ type: 'popup_failed_to_open', message: 'Failed to open popup window' });
        return;
      }
      let finished = false;
      const finish = () => {
        finished = true;
        window.removeEventListener('message', onMessage);
        clearInterval(watching);
      };
      const onMessage = (event: MessageEvent) => {
        if (event.source !== popup || event.origin !== new URL(AUTH).origin || !event.data?.fakeGoogle) return;
        finish();
        // Copied by hand: a helper the compiler adds for `...rest` would not exist in the page.
        const response: Record<string, unknown> = Object.assign({}, event.data);
        delete response.fakeGoogle;
        config.callback(response);
      };
      window.addEventListener('message', onMessage);
      const watching = setInterval(() => {
        if (finished || !popup.closed) return;
        // The answer of a window that closes itself may still be on its way.
        setTimeout(() => {
          if (finished) return;
          finish();
          config.error_callback?.({ type: 'popup_closed', message: 'Popup window closed' });
        }, 150);
      }, 100);
    },
  });

  const granted = (response: { scope?: string }) => String(response?.scope ?? '').split(' ');
  (window as unknown as { google: unknown }).google = {
    accounts: {
      oauth2: {
        initTokenClient,
        hasGrantedAllScopes: (response: { scope?: string }, ...scopes: string[]) => scopes.every((scope) => granted(response).includes(scope)),
        hasGrantedAnyScope: (response: { scope?: string }, ...scopes: string[]) => scopes.some((scope) => granted(response).includes(scope)),
        revoke(accessToken: string, done?: (response: { successful: boolean; error?: string }) => void) {
          fetch(REVOKE, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: accessToken }) })
            .then((response) => done?.({ successful: response.ok }), () => done?.({ successful: false, error: 'network' }));
        },
      },
    },
  };
}

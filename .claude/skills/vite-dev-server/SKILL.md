---
name: vite-dev-server
description: Rule for running Vite here - the dev server and preview listen on localhost (127.0.0.1) only, never on all interfaces. Use before starting `vite`, `pnpm dev`, `vite preview`, Slidev or Storybook, when editing `server.host` / `--host` / a dev-server port in Docker Compose, when someone wants to open the dev server from a phone or another computer, or when bumping Vite.
---

# Vite listens on localhost only

Anyone who can reach an exposed Vite dev server may be able to run code as the user who started it and read
everything that user can: `.env`, SSH keys, Claude Code / Codex logins, cloud credentials.
CVE-2026-140097 (advisory GHSA-p4f5-76q4-ffq7, November 2026) did exactly that with one unauthenticated GET, and
has been exploited in the wild since. Earlier Vite bugs leaked files the same way, so patching alone is not the rule.

## Rules

| Where | Allowed | Never |
|---|---|---|
| Command line | `vite --host 127.0.0.1`, or no `--host` | `--host` with no value, `--host 0.0.0.0`, a LAN or tailnet IP |
| `vite.config.*` | `host: '127.0.0.1'`, or no `host` | `host: true`, `host: '0.0.0.0'` |
| Docker Compose | `"127.0.0.1:5173:5173"` (inside the container `--host 0.0.0.0`, published on 127.0.0.1 only) | `"5173:5173"` |
| Public tunnels | none | `tailscale funnel`, ngrok, cloudflared to a dev server |

`vite preview` follows the same rule on a developer machine.

## Opening it from a phone or another computer

Keep Vite on 127.0.0.1 and put one of these in front of it:

```bash
# HTTPS, only for devices signed in to your own tailnet
tailscale serve --bg --https=8443 http://127.0.0.1:5173
tailscale serve --https=8443 off          # when done

# or from the other computer, so its browser sees localhost (needed for some OAuth redirects)
ssh -N -L 5173:127.0.0.1:5173 <machine>
```

`tailscale serve` needs `server.allowedHosts: ['.ts.net']` (`preview.allowedHosts` for `vite preview`); otherwise Vite answers 403. Never use `allowedHosts: true`.
It still gives every device on that tailnet access to the dev server, so run a patched Vite and turn it off afterwards.

## Minimum Vite version

6.4.6, 7.3.8, 8.1.7, 8.2.6, 8.3.7, a later release on those lines, or 8.4 and newer. Vite 4 and 5 have no fix: move to 6.4.6 or newer.

## Check

```bash
ss -ltnp | grep -E ':(3000|3030|4173|5[0-9]{3}|6006)\b'   # the address must be 127.0.0.1 or [::1]
```

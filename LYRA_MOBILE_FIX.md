# Lyra AI — Mobile "Neural Link Severed" Fix, Update & Polish Playbook

> **Audience:** a local LLM coding agent running on the desktop machine, with file access to
> the `Lyra Ai` folder (the frontend/UI + local brain) and permission to edit code and restart
> services. Work through the phases **in order**. Do not skip Phase 1 (diagnosis) — every fix
> in Phase 2 is keyed to a diagnosis result.

---

## 0. The situation

- Lyra AI runs on the desktop. The user exposes it to their phone with a **cloudflared tunnel**
  (an `https://<something>.trycloudflare.com` or custom-domain URL).
- On desktop (accessing via `localhost`), everything works.
- On mobile via the cloudflared link, the UI loads, but **every request the user sends comes
  back as a "neural link severed"** response. That string is the frontend's catch-all message
  when its request to the backend fails (network error, CORS rejection, timeout, or dead
  WebSocket).

**Key insight:** the page itself loads over the tunnel, so the tunnel works. What fails is the
*second hop* — the browser's `fetch()`/WebSocket calls from the loaded page back to the brain
API. On mobile there is no `localhost` fallback: if the page tries to call
`http://localhost:PORT` or `ws://localhost:PORT`, it is calling the **phone's** localhost,
which has nothing on it. That, plus HTTPS mixed-content blocking and CORS, covers ~95% of this
exact symptom.

### Already fixed server-side (in the `lyra-brain-api` repo)

`brain-api-server.js` previously rejected any origin that wasn't a Lovable domain or
`localhost` — so even a correctly-configured frontend served from a cloudflared URL was
blocked by CORS. This is now fixed on the branch
`claude/lyra-mobile-neural-link-debug-tu2kw6`:

- One shared `isOriginAllowed()` check used by both REST CORS and socket.io.
- `.trycloudflare.com` and `.cfargotunnel.com` origin suffixes are allowed.
- New env var `EXTRA_ALLOWED_ORIGINS` (comma-separated) for custom tunnel domains, e.g.
  `EXTRA_ALLOWED_ORIGINS="https://lyra.mydomain.com"`.

If the desktop `Lyra Ai` folder contains **its own copy** of a brain/API server with a similar
CORS allowlist, apply the same fix there (Phase 2, Fix D includes the code).

---

## Phase 1 — Diagnose (do this first, ~10 minutes)

### 1.1 Find the error string in the frontend

From the `Lyra Ai` folder root:

```bash
grep -rn -i "neural link" --include="*.js" --include="*.jsx" --include="*.ts" --include="*.tsx" --include="*.html" --include="*.vue" .
```

Open the file(s) that match. You will find something like:

```js
} catch (err) {
  showMessage("⚡ Neural link severed. Reconnecting...");
}
```

This catch block is the funnel for every failure mode. Note **which call it wraps** (a `fetch`
to a chat/completion endpoint? a WebSocket `onerror`/`onclose`?). That call's URL is the thing
to fix.

### 1.2 Find every hardcoded endpoint

```bash
grep -rn -E "localhost|127\.0\.0\.1|ws://|http://" --include="*.js" --include="*.jsx" --include="*.ts" --include="*.tsx" --include="*.html" --include="*.env*" --include="*.json" . | grep -v node_modules
```

Record every hit that is a request URL (fetch base, axios baseURL, WebSocket URL, socket.io
`io(...)` target, EventSource URL). Each one is a bug on mobile.

### 1.3 Confirm from the phone (optional but conclusive)

Add [eruda](https://github.com/liriliri/eruda) temporarily to the frontend's HTML so the phone
gets a dev console (remove after debugging — see Phase 3):

```html
<script src="https://cdn.jsdelivr.net/npm/eruda"></script>
<script>eruda.init();</script>
```

Reload the cloudflared URL on the phone, send a message, open the eruda Network/Console tabs.
You will see one of:

| What you see | Root cause | Fix |
|---|---|---|
| `net::ERR_CONNECTION_REFUSED` to `localhost:...` | Hardcoded localhost URL | Fix A |
| `Mixed Content: ... requested an insecure resource 'http://...'` | `http://`/`ws://` on an HTTPS page | Fix A + B |
| `blocked by CORS policy` | Server allowlist missing tunnel origin | Fix D |
| Request goes to the tunnel URL but returns 404/502 | Tunnel only exposes the UI port, not the API port | Fix C |
| Request succeeds but takes >30s then errors | Local LLM is slow; frontend timeout too aggressive | Fix E |

---

## Phase 2 — Fixes

### Fix A — Derive the API base from the page origin (the core fix)

Never hardcode `localhost`. The page already knows where it was served from
(`window.location`), and via the tunnel that origin routes back to the desktop. Create one
shared module and route **every** request through it.

Create `src/config/endpoints.js` (adjust path/style to the project's conventions):

```js
/**
 * Single source of truth for backend endpoints.
 * Works on desktop (localhost), LAN IPs, and cloudflared/HTTPS tunnels alike.
 */

// If the API is served by the same process/port as the UI (or behind the same
// tunnel via path routing), same-origin is correct and this stays empty.
// Only set VITE_API_BASE / a build-time override for split deployments.
const explicitBase = (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BASE) || "";

export const API_BASE = explicitBase || window.location.origin;

// WebSocket URL must match the page's security level: wss: on https:, ws: on http:
export function wsUrl(path = "/ws") {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const base = explicitBase
    ? explicitBase.replace(/^http/, "ws")
    : `${proto}//${window.location.host}`;
  return `${base}${path}`;
}

export function apiUrl(path) {
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}
```

Then replace every hardcoded URL found in step 1.2:

```js
// BEFORE (breaks on mobile):
const res = await fetch("http://localhost:3001/api/chat", { ... });
const socket = new WebSocket("ws://localhost:3001/ws");
const sio = io("http://localhost:3001", { path: "/ws" });

// AFTER:
import { apiUrl, wsUrl, API_BASE } from "./config/endpoints.js";
const res = await fetch(apiUrl("/api/chat"), { ... });
const socket = new WebSocket(wsUrl("/ws"));
const sio = io(API_BASE, { path: "/ws" });   // socket.io upgrades ws/wss itself
```

For plain-HTML projects (no bundler), inline the same logic in a `<script>` before other
scripts and expose `window.LYRA_API_BASE` / `window.lyraWsUrl()`.

**Best of all: prefer relative URLs.** `fetch("/api/chat")` needs no configuration and works
through any tunnel, as long as the API is reachable on the page's own origin — which Fix C
guarantees.

### Fix B — Never use `ws://` from an HTTPS page

Cloudflared serves the page over HTTPS. Browsers hard-block `ws://` (and `http://`) requests
from HTTPS pages as mixed content — silently on some mobile browsers, which looks exactly like
a severed link. The `wsUrl()` helper in Fix A handles this. Audit for any remaining literal
`"ws://"` after the refactor:

```bash
grep -rn '"ws://' --include="*.js" --include="*.ts" . | grep -v node_modules
```

### Fix C — One tunnel origin for both UI and API

If the UI (say port `5173`) and the brain API (say port `3001`) run on **different ports**, a
quick tunnel (`cloudflared tunnel --url http://localhost:5173`) only exposes the UI. The
page's same-origin API calls then 404. Two good options:

**Option C1 (preferred): make the UI server proxy `/api` and `/ws` to the brain API.** Then
one tunnel covers everything and relative URLs just work.

Vite example (`vite.config.js`):

```js
export default {
  server: {
    host: true,           // listen on all interfaces, not just localhost
    allowedHosts: true,   // Vite 5+: accept the tunnel hostname (or list it explicitly)
    proxy: {
      "/api": { target: "http://localhost:3001", changeOrigin: true },
      "/ws":  { target: "http://localhost:3001", changeOrigin: true, ws: true },
    },
  },
};
```

Express example (if the UI is served by an Express app):

```js
import { createProxyMiddleware } from "http-proxy-middleware";
app.use("/api", createProxyMiddleware({ target: "http://localhost:3001", changeOrigin: true }));
app.use("/ws",  createProxyMiddleware({ target: "http://localhost:3001", changeOrigin: true, ws: true }));
```

**Option C2: named tunnel with path/hostname routing** (`~/.cloudflared/config.yml`):

```yaml
tunnel: <TUNNEL_ID>
credentials-file: /home/USER/.cloudflared/<TUNNEL_ID>.json
ingress:
  - hostname: lyra.yourdomain.com
    path: ^/(api|ws)(/.*)?$
    service: http://localhost:3001
  - hostname: lyra.yourdomain.com
    service: http://localhost:5173
  - service: http_status:404
```

Quick tunnels can't do path routing — if the user relies on `--url` quick tunnels, use C1.

### Fix D — CORS on any local API server in the Lyra Ai folder

If the desktop folder has its own API server with an origin allowlist, mirror the fix already
applied to `lyra-brain-api`:

```js
const EXTRA_ALLOWED_ORIGINS = (process.env.EXTRA_ALLOWED_ORIGINS || "")
  .split(",").map(o => o.trim()).filter(Boolean);

const ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:5173",
  ...EXTRA_ALLOWED_ORIGINS,
];

const ALLOWED_ORIGIN_SUFFIXES = [".trycloudflare.com", ".cfargotunnel.com"];

const isOriginAllowed = (origin) => {
  if (!origin) return true; // curl, native apps
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return ALLOWED_ORIGIN_SUFFIXES.some(s => origin.endsWith(s));
};

const originCallback = (origin, cb) => {
  if (isOriginAllowed(origin)) return cb(null, true);
  console.warn(`CORS rejected origin: ${origin}`);
  cb(new Error("Not allowed by CORS"));
};

// Use originCallback in BOTH the express cors() options AND the socket.io
// Server({ cors: { origin: originCallback } }) options — they are separate checks.
```

Note: with Option C1 (proxying), the browser never makes a cross-origin request and CORS stops
mattering. Still apply this fix for robustness.

### Fix E — Timeouts, retries, and honest error states

A local LLM can take 30–120s to answer. If the frontend uses a short timeout (or a default
`AbortController` at ~10–30s), slow-but-successful generations get reported as a severed link.
Also add reconnect for the WebSocket instead of giving up after one failure.

```js
// Chat request: long timeout, one retry on transient network failure
async function askLyra(message) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180_000); // 3 min for local LLMs
    try {
      const res = await fetch(apiUrl("/api/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === 0 && err.name !== "AbortError") {
        await new Promise(r => setTimeout(r, 1500));
        continue; // one silent retry for transient tunnel hiccups
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}
```

```js
// WebSocket: auto-reconnect with exponential backoff + status callback
function connectLyraSocket(onMessage, onStatus) {
  let retries = 0;
  let socket;
  const connect = () => {
    socket = new WebSocket(wsUrl("/ws"));
    socket.onopen = () => { retries = 0; onStatus("connected"); };
    socket.onmessage = (e) => onMessage(JSON.parse(e.data));
    socket.onclose = () => {
      onStatus("reconnecting");
      const delay = Math.min(30_000, 1000 * 2 ** retries++);
      setTimeout(connect, delay);
    };
    socket.onerror = () => socket.close();
  };
  connect();
  return () => socket?.close();
}
```

And differentiate the error message — "neural link severed" for everything hides the real
problem from the user:

```js
function describeLinkError(err) {
  if (err.name === "AbortError") return "🧠 Lyra is thinking longer than expected — request timed out.";
  if (String(err).includes("Failed to fetch")) return "⚡ Neural link severed — can't reach the brain. Check the tunnel.";
  if (/HTTP 5\d\d/.test(err.message ?? "")) return "🔥 Brain error — the backend crashed on this request.";
  if (/HTTP 4\d\d/.test(err.message ?? "")) return `⚠️ Request rejected (${err.message}).`;
  return "⚡ Neural link unstable — retrying...";
}
```

---

## Phase 3 — Mobile polish

Apply after the link works. Keep each item a small, separate commit.

1. **Viewport + safe areas** in the HTML head (fixes zoomed-out layout and notch overlap):

   ```html
   <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
   ```

   ```css
   body { padding: env(safe-area-inset-top) env(safe-area-inset-right)
                   env(safe-area-inset-bottom) env(safe-area-inset-left); }
   ```

2. **Keyboard-safe chat input**: use `100dvh` instead of `100vh` for full-height layouts so
   the mobile keyboard doesn't hide the input; scroll the message list, not the page.

   ```css
   .app { height: 100dvh; display: flex; flex-direction: column; }
   .messages { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; }
   ```

3. **Touch targets**: every tappable control ≥ 44×44 px; add `touch-action: manipulation` to
   buttons to kill the 300ms tap delay/double-tap zoom.

4. **Connection status pill**: surface the `onStatus` states from Fix E as a small persistent
   indicator (green "linked" / amber "reconnecting" / red "severed") instead of only erroring
   inside chat replies.

5. **Performance on phones**: if the UI renders the neural-visualization canvas (the graph is
   1,088 nodes / ~4,000 edges at 30fps), that will chug on mobile. Gate it:

   ```js
   const isMobile = matchMedia("(max-width: 768px), (pointer: coarse)").matches;
   const NODE_BUDGET = isMobile ? 250 : Infinity;   // render a sampled subset on phones
   const FPS = isMobile ? 15 : 30;
   ```

   Also pause rendering when the tab is hidden (`document.visibilitychange`).

6. **Text-size/legibility**: base font ≥ 16px on mobile (prevents iOS auto-zoom on input
   focus), `font-size: 16px` explicitly on `<input>`/`<textarea>`.

7. **Remove eruda** (from Phase 1.3) before calling it done.

---

## Phase 4 — Verify

Run through all of these; the job isn't finished until every row passes.

- [ ] `grep -rn "localhost" --include="*.js*" --include="*.ts*" . | grep -v node_modules | grep -v config/endpoints` returns no request URLs.
- [ ] Desktop `localhost` UI still works (send a message, get a reply).
- [ ] Start the tunnel, open the HTTPS URL **on the phone**: page loads, status pill goes green.
- [ ] Send a short message on the phone → real reply, no "severed".
- [ ] Send a message that takes >60s → still completes (no premature timeout).
- [ ] Kill the brain API process while the phone page is open → status pill goes amber/red with an honest message; restart it → pill recovers to green **without a manual page reload**.
- [ ] Rotate the phone / open the keyboard → input stays visible, layout intact.
- [ ] No mixed-content or CORS errors in the console (recheck with eruda once, then remove it).

---

## Appendix — Restart commands (adjust to the actual setup)

```bash
# Brain API (in lyra-brain-api or the folder's server dir)
npm start                      # or: node brain-api-server.js

# Frontend dev server
npm run dev                    # Vite/webpack — must bind 0.0.0.0 (host: true)

# Quick tunnel (single-origin, requires the proxy from Fix C1)
cloudflared tunnel --url http://localhost:5173
```

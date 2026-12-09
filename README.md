# Laythargone

Team kite fighting in the browser, with friends, over Myanmar skies.

Pick a place (Pyithu Yin Pyin, Botahtaung Kanar, Mandalay Moat, Bagan, Inle Lake),
enter your name, build your kite (shape, pattern, colours, string strength), then
create a room and send the code to friends. Blue vs red, bots fill empty spots.

## Run it

```bash
npm install
npm start          # builds the client and serves everything on port 7460
```

The server prints the addresses to open. Friends on the same Wi-Fi open the
**https** address (e.g. `https://192.168.1.20:7461`) or the share link in the
lobby. The certificate is self-signed, so each browser shows a warning once:
choose *Advanced → Proceed*. https is needed for voice chat; plain http on
port 7460 works for playing without voice. VPN addresses are not listed
because friends can't reach them.

Development with hot reload:

```bash
npm run dev        # game server :7460 + Vite client :5173
```

Other scripts: `npm test`, `npm run typecheck`.

## How to play

| Action | Keyboard / mouse | Touch |
| --- | --- | --- |
| Turn | A / D, ← / → | ◀ ▶ buttons |
| Pull (fly where the nose points, reel in) | Space, W, left click | PULL |
| Let out (give line) | Shift, S, right click | LET OUT |

### Voice chat

Press **🎙 Voice chat** in the lobby or during a match, then hold **V** (or the
mic button) to talk, walkie-talkie style.

- **📻 Team radio** — only your teammates receive your voice.
- **📍 Nearby** — everyone can hear you, louder the closer your kites are.
  Press **B** to switch modes.

Voice goes directly between browsers (WebRTC) over the local network; the
game server only passes the connection setup messages along.

When you are not pulling, the kite spins slowly and sinks. Wait for the nose to
point where you want, then pull. Cross an enemy line and keep moving: the kite
moving more (pulling or letting out) with the stronger string wins the cut.
First team to the target number of cuts, or the higher score at full time, wins.

String strength is a trade-off: stronger string cuts better but is shorter.

## Layout

- `shared/` — game rules shared by server and client (flight, cut detection, teams, protocol)
- `server/` — WebSocket rooms, bots, 20 Hz authoritative simulation, static file server
- `client/` — Three.js scene, scenery per location, HUD and menus (English / မြန်မာ)
- `tests/` — Vitest tests for cut rules, teams and rooms

## Self-hosting

`npm run build` builds the client into `dist/`; `npm run build:server` bundles the server into
`build/server.mjs` (needs only Node 20+, no `node_modules`). Serve `dist/` from any static host
or reverse proxy, and forward `/ws` (WebSocket) and `/info` to the server. Server env vars:
`PORT` (default 7460), `HOST` (default `0.0.0.0`), `HTTPS_PORT=0` to turn off the built-in
self-signed https when a proxy terminates TLS.

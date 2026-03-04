# Run0 — MathRun Multiplayer

This repository contains a small multiplayer educational game using WebSockets.

Local run

- Install dependencies:

```bash
npm install
```

- Start the server (Node >= 18 recommended):

```bash
npm start
```

- Open a browser and load `index.html` (or visit `http://localhost:3000` if you want the server to serve the page). In the lobby server field you can use `ws://localhost:3000`.

Deployment options

This project is ready to deploy on platforms like Railway or Render. The repository includes a small HTTP server and WebSocket server in `server.js` and a static `index.html` client.

Railway / Render (recommended)

- Create a new project on Railway or Render and connect your GitHub repository (or push the repo).
- Ensure the `start` script in `package.json` is `node server.js` (already set).
- Set the environment `PORT` if needed (both platforms set it automatically).
- Deploy — your app will be available at the platform hostname. Use `wss://your-hostname` in the client lobby or serve the static `index.html` from the same host (the server serves static files by default).

Ngrok (quick public testing)

- If you want a quick public endpoint from your local machine, run the server locally and expose port 3000 with ngrok:

```bash
# install ngrok, then:
ngrok http 3000
```

- Use the provided `https://...` URL and connect with `wss://...` (replace protocol with `wss`).

Notes & recommended improvements

- Server-side math validation: currently the server sends math challenges and validates answers, but for extra security you may prefer storing challenge answers server-side and validating against server-stored values to avoid trivial cheating.
- For production, configure TLS (provided by hosting platform) and consider adding rate limiting or further anti-cheat checks.

If you'd like, I can prepare a `Dockerfile`, a `Procfile`, or a small CI config for Railway/Render and harden server-side math challenge handling.

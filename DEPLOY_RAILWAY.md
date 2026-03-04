Railway one-click deploy

1) If this repository is on GitHub, you can add a Railway one-click button to your README by using this badge (replace `<OWNER>` and `<REPO>`):

```markdown
[![Deploy to Railway](https://railway.app/button.svg)](https://railway.app/new/template?template=https://github.com/<OWNER>/<REPO>)
```

2) This repo includes a `Dockerfile` and a `railway.json` template. Railway will build the container and run `node server.js` which serves the static client and the WebSocket server on the same origin.

3) After deploy:
- The app will be reachable at `https://<your-railway-host>`.
- The client will default the lobby server to the page origin (the code in `index.html` sets the WS endpoint to the same host), so no extra configuration is required.

4) Quick local test with Docker:

```bash
# build
docker build -t mathrun-multiplayer .

# run
docker run -p 3000:3000 -e PORT=3000 mathrun-multiplayer
```

5) Notes & improvements
- For stronger anti-cheat, keep math challenge answers server-side and validate from server state.
- Railway provides TLS automatically; use `wss://` when accessing WebSocket from a secure page.

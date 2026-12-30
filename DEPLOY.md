# Deploying ProdBooth for $0/month

ProdBooth is configured to build into `dist/` and serve **both the React DAW frontend and the Cloud HTTP/WebSocket backend (`/api/*`, `/ws`)** from a single Node process (`npm start`).

---

## Option 1: Render ($0/month — No Credit Card Required)
1. Push this repository to GitHub.
2. Go to [Render](https://render.com) → **New +** → **Blueprint** (or **Web Service**) and select your repo.
3. Render automatically reads `render.yaml`:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check:** `/api/health`
4. Open your live `https://<your-app>.onrender.com` URL — HTTPS and WebSockets (`wss://`) are active automatically so Mic Recording, Auto-Tune, Web MIDI, and Live Collab work immediately.
5. *(When you're ready to sell Pro subscriptions)*: Add `STRIPE_SECRET_KEY` in Render **Environment** and upgrade to Render Starter ($7/mo + persistent disk) once sales cover it.

---

## Option 2: Fly.io ($0/month within $5 Free Allowance + Persistent Disk)
1. Install `flyctl` and run `fly launch` in the repo root (it uses the included `Dockerfile`).
2. Attach a 1–5 GB persistent volume mounted at `/data` (`fly volumes create prodbooth_data --size 3`) so cloud projects, user accounts, and feed audio survive redeploys.
3. Add optional secrets: `fly secrets set STRIPE_SECRET_KEY=sk_live_...`

---

## Local Single-Port Production Test
```bash
npm run build
PORT=5180 npm start
# Visit http://127.0.0.1:5180
```

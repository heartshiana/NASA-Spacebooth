# SpaceBooth Hand-Pose Backend

A small Python service (FastAPI + OpenCV + [MediaPipe Hands](https://developers.google.com/mediapipe/solutions/vision/hand_landmarker))
that powers SpaceBooth's **Gesture Shutter**: show the camera a ✌️ or an open
palm and the web app starts a photo session hands-free.

This runs as its **own service**, separate from the Vercel-hosted frontend.
Real-time hand-pose detection needs a persistent Python process with native
CV libraries — Vercel's serverless functions don't support that, so this
gets deployed elsewhere and the web app calls out to it over HTTPS.

## API

### `POST /detect-pose`

Request body:

```json
{ "image": "data:image/jpeg;base64,/9j/4AAQSkZJ..." }
```

`image` may be a full data URL or a bare base64 string.

Response:

```json
{
  "hands_detected": 1,
  "pose": "peace",
  "hands": [
    { "handedness": "Right", "pose": "peace", "score": 0.98 }
  ]
}
```

`pose` is one of: `open_palm`, `fist`, `peace`, `thumbs_up`, `pointing`,
`unknown`, or `none` (no hand found).

### `GET /health`

Returns `{"status": "ok"}` — useful for uptime checks / free-tier "wake up"
pings.

## Run locally

Requires **Python 3.10–3.12** (MediaPipe does not yet publish wheels for
newer Python versions — check `python --version` before installing).

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate      # Windows
# source .venv/bin/activate   # macOS/Linux
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Then in the SpaceBooth web app's "Gesture Shutter" box, enter
`http://localhost:8000` and click **Enable**.

## Deploy (Render — free tier, Docker-based)

1. Push this repo to GitHub (already the case).
2. On [render.com](https://render.com), **New → Web Service**, connect the
   repo, and set:
   - **Root Directory**: `backend`
   - **Runtime**: Docker (Render will pick up the `Dockerfile` automatically)
   - **Instance type**: Free is fine for demo use
3. Deploy. Render gives you a URL like `https://spacebooth-hand-cv.onrender.com`.
4. Paste that URL into the web app's Gesture Shutter field.

Any other Docker-friendly host (Railway, Fly.io, a personal VPS) works the
same way — build `backend/Dockerfile` and expose port `8000` (or respect
the `PORT` env var, which the Dockerfile already does).

Free-tier hosts often spin the container down after inactivity, so the
first gesture request after idling may take a few seconds while it wakes up.

## Notes

- `main.py` creates a fresh `mp_hands.Hands` instance per request rather than
  a single shared one, since MediaPipe's `Hands` object isn't safe to reuse
  across concurrent requests. This costs a little latency per call but keeps
  the service correct under concurrent load without needing a lock.
- CORS is wide open (`allow_origins=["*"]`) since the API only ever returns
  a pose label and the caller's origin (your Vercel URL) isn't known ahead
  of time. Restrict it to your deployed frontend's origin if you want to be
  stricter.

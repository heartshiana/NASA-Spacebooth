# NASA · SpaceBooth 🛰️

A browser-based, NASA Mission-Control-themed photobooth. Live camera preview,
countdown capture, filters, framed photo strips, one-click PNG download, and
an optional **hands-free Gesture Shutter** powered by a Python computer-vision
backend that reads your hand pose.

<img width="1365" height="708" alt="SpaceBooth screenshot" src="https://github.com/user-attachments/assets/63d75547-2c7c-4614-8824-bda4b1903087" />

## Features

- Live camera preview with a NASA Mission Control HUD (scanlines, telemetry
  readout, astronaut overlay)
- 5 photo filters (Normal, Vintage, Cosmic, Noir, Golden) and 4 frame styles
  (Clean, NASA, Mission, Film)
- 3 or 4-photo strip layouts, rendered client-side on a `<canvas>`
- One-click **Download Strip** — a genuine browser download (Blob + `<a
  download>`), no server round-trip required
- **Gesture Shutter** — show ✌️ or an open palm to the camera and a photo
  session starts automatically, no clicking. Detection runs on a separate
  Python (OpenCV + MediaPipe Hands) service — see [`backend/`](backend/)
- Official NASA brand colors (`#0B3D91` NASA Blue, `#FC3D21` NASA Red) and an
  accurate meatball-insignia SVG badge ([`assets/nasa-meatball.svg`](assets/nasa-meatball.svg))

## Architecture

```
┌─────────────────────────────┐        POST /detect-pose        ┌──────────────────────────────┐
│  index.html / app.js / css  │ ───────────────────────────────▶ │  backend/ (Python, FastAPI)  │
│  Static web app → Vercel    │ ◀─────────────────────────────── │  OpenCV + MediaPipe Hands     │
│  camera, filters, strip,    │      { pose, hands_detected }    │  deployed separately          │
│  download — all client-side │                                  │  (Render / Railway / Fly.io)  │
└─────────────────────────────┘                                  └──────────────────────────────┘
```

The frontend is a plain static site (no build step, no framework) so it
deploys to Vercel as-is. The hand-pose detector needs a persistent Python
process with native CV libraries, which Vercel's serverless functions can't
run — so it's a small standalone service you point the frontend at. Gesture
Shutter is entirely optional; the photobooth works fully without it.

> This app previously shipped as an Electron desktop app. It's now a regular
> web app so it can run anywhere with a browser and deploy straight to
> Vercel — this also fixes photo downloads, which now use the browser's
> native download flow instead of Electron's file-save dialog.

## Run locally

```bash
npm run dev
# serves the app at http://localhost:5173
```

Camera access requires `localhost` or HTTPS — both are satisfied here and
on Vercel.

To also enable Gesture Shutter locally, run the Python backend
(see [`backend/README.md`](backend/README.md)) and paste its URL
(e.g. `http://localhost:8000`) into the Gesture Shutter box in the app.

## Deploy to Vercel

1. Push this repo to GitHub (already done).
2. On [vercel.com](https://vercel.com) → **Add New… → Project** → import
   `heartshiana/NASA-Spacebooth`.
3. Framework preset: **Other** (no build command, no output directory
   needed — it's static). Click **Deploy**.

That's it — `vercel.json` sets long-lived caching for `assets/` and clean
URLs; everything else is zero-config.

If you'd rather use the CLI:

```bash
npm i -g vercel
vercel        # first deploy, links the project
vercel --prod # promote to production
```

## Gesture Shutter backend (Python + computer vision)

Hand-pose detection lives in [`backend/`](backend/): a FastAPI service using
OpenCV and Google's MediaPipe Hands model to classify open palm, fist, peace
sign, thumbs up, and pointing gestures from a single camera frame. Full run
and deploy instructions (including a free Render deployment) are in
[`backend/README.md`](backend/README.md).

## How to Use

1. Launch the app — the starfield and camera preview load automatically
2. Choose a Filter (Normal / Vintage / Cosmic / Noir / Golden)
3. Choose a Frame (Clean / NASA / Mission / Film)
4. Choose Layout — 3 or 4 photos per strip
5. Optionally enable **Gesture Shutter** with your backend URL, then show
   ✌️ or an open palm to start a session hands-free
6. Click **Start Mission** — a 3-2-1 countdown begins for each shot
7. Review your photo strip on the right panel
8. **Download Strip** — saves a PNG straight to your browser's downloads
9. Retake to start over anytime

## Author

Heart Shiana Ursua

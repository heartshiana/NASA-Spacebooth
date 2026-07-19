# NASA · SpaceBooth 🛰️

A browser-based, NASA Mission-Control-themed photobooth. Live camera preview,
countdown capture, filters, framed photo strips, and a one-click PNG download.

<img width="1365" height="708" alt="SpaceBooth screenshot" src="https://github.com/user-attachments/assets/63d75547-2c7c-4614-8824-bda4b1903087" />

## Features

- Live camera preview with a NASA Mission Control HUD (scanlines, telemetry
  readout, astronaut mascot)
- Choose your strip **before** you start shooting — pick a Frame and Layout
  up front, then Filters, then start the mission
- 5 photo filters (Normal, Vintage, Cosmic, Noir, Golden) and 4 frame styles
  (Clean, NASA, Mission, Film)
- 3 or 4-photo strip layouts, rendered client-side on a `<canvas>`
- One-click **Download Strip** — a genuine browser download (Blob + `<a
  download>`), no server round-trip required
- Official NASA brand colors (`#0B3D91` NASA Blue, `#FC3D21` NASA Red), the
  Nasalization display typeface, an accurate meatball-insignia SVG badge
  ([`assets/nasa-meatball.svg`](assets/nasa-meatball.svg)), and an astronaut
  mascot + Earth horizon backdrop cropped from a mission-concept illustration

## Architecture

The app is a plain static site — `index.html` / `styles.css` / `app.js`, no
build step, no framework — so it deploys to Vercel as-is. All camera
capture, filtering, and strip rendering happens client-side in the browser.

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

## How to Use

1. Launch the app — the starfield and camera preview load automatically
2. Choose Your Strip — pick a Frame (Clean / NASA / Mission / Film) and
   Layout (3 or 4 photos), before you start shooting
3. Choose a Filter (Normal / Vintage / Cosmic / Noir / Golden)
4. Click **Start Mission** — a 3-2-1 countdown begins for each shot
5. Review your photo strip on the right panel
6. **Download Strip** — saves a PNG straight to your browser's downloads
7. Retake to start over anytime

## Optional: Python hand-pose backend

[`backend/`](backend/) is a standalone FastAPI + OpenCV/MediaPipe service
that classifies hand poses (open palm, fist, peace sign, thumbs up,
pointing) from a camera frame. It's not wired into the deployed web app's
UI, but it's a complete, working service on its own — see
[`backend/README.md`](backend/README.md) if you want to build a hands-free
trigger or another computer-vision feature on top of it.

## Author

Heart Shiana Ursua

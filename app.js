/**
 * SpaceBooth — NASA Edition
 * Browser photobooth: camera capture, NASA frames/filters, strip export,
 * and an optional hands-free "Gesture Shutter" powered by a separate
 * Python (OpenCV + MediaPipe) hand-pose backend.
 */

'use strict';

const $ = (id) => document.getElementById(id);

// ── DOM refs ─────────────────────────────────────────────────
const videoEl       = $('videoPreview');
const frameCanvasEl = $('frameCanvas');
const flashEl       = $('flashOverlay');
const countdownEl   = $('countdown');
const stripEl       = $('stripCanvas');
const photoProgress = $('photoProgress');
const stripPlaceholderEl = $('stripPlaceholder');
const statusMsgEl   = $('statusMsg');
const noCameraEl    = $('noCamera');
const starCanvas    = $('starCanvas');
const hudReadout    = $('hudReadout');
const gestureReadout = $('gestureReadout');
const missionIdEl   = $('missionId');
const astronautEl   = $('astronautOverlay');

const btnStart  = $('btn-start');
const btnRetake = $('btn-retake');
const btnSave   = $('btn-save');

const gestureUrlInput  = $('gestureUrlInput');
const btnGestureToggle = $('btn-gesture-toggle');
const gestureHintEl    = $('gestureHint');

const filterBtns = document.querySelectorAll('.filter-btn');
const frameBtns  = document.querySelectorAll('.frame-btn');
const layoutBtns = document.querySelectorAll('.layout-btn');
const dots       = [1,2,3,4].map(i => $(`dot-${i}`));

// ── State ─────────────────────────────────────────────────────
const state = {
  stream:         null,
  capturedPhotos: [],
  currentFilter:  'none',
  currentFrame:   'none',
  photoCount:     4,
  isCapturing:    false,
  hasStrip:       false,
  missionNum:     1,

  gestureEnabled: false,
  gesturePolling: false,
  gestureBackendUrl: '',
  gestureStreak:  0,
  gestureFailCount: 0,
};

// ══════════════════════════════════════════════════════════════
//  STAR FIELD — light background with subtle stars + grid
// ══════════════════════════════════════════════════════════════

(function initStarField() {
  const ctx = starCanvas.getContext('2d');
  let W, H, stars = [], shooters = [];

  function resize() {
    W = starCanvas.width  = window.innerWidth;
    H = starCanvas.height = window.innerHeight;
    stars = [];
    // Subtle, small stars for a light background
    for (let i = 0; i < 120; i++) {
      stars.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.2 + 0.2,
        alpha: Math.random() * 0.18 + 0.04,
        twinkleSpeed: Math.random() * 0.015 + 0.003,
        twinklePhase: Math.random() * Math.PI * 2,
        isBlue: Math.random() > 0.7,
      });
    }
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);

    // Light NASA background gradient
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#f0f2f8');
    grad.addColorStop(0.5, '#f4f4f2');
    grad.addColorStop(1, '#eef0f6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle technical grid
    ctx.strokeStyle = 'rgba(11, 61, 145, 0.04)';
    ctx.lineWidth = 0.5;
    const gridSize = 60;
    for (let x = 0; x < W; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y); ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Small cross markers at intersections (sparse)
    ctx.strokeStyle = 'rgba(11, 61, 145, 0.08)';
    ctx.lineWidth = 0.5;
    for (let x = 0; x < W; x += gridSize * 3) {
      for (let y = 0; y < H; y += gridSize * 3) {
        ctx.beginPath();
        ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y);
        ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4);
        ctx.stroke();
      }
    }

    // Stars (subtle, small)
    for (const s of stars) {
      s.twinklePhase += s.twinkleSpeed;
      const a = s.alpha * (0.7 + 0.3 * Math.sin(s.twinklePhase));
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = s.isBlue
        ? `rgba(11, 61, 145, ${a})`
        : `rgba(80, 80, 100, ${a * 0.6})`;
      ctx.fill();
    }

    // Occasional tiny shooting star (subtle for light bg)
    if (Math.random() > 0.993) {
      shooters.push({ x: Math.random() * W * 0.7, y: Math.random() * H * 0.4,
        vx: 3+Math.random()*5, vy: 1+Math.random()*2, life: 1, len: 50+Math.random()*60 });
    }
    shooters = shooters.filter(s => {
      s.life -= 0.025; s.x += s.vx; s.y += s.vy;
      if (s.life <= 0) return false;
      const tx = s.x - s.vx * (s.len / 10), ty = s.y - s.vy * (s.len / 10);
      const grd = ctx.createLinearGradient(tx, ty, s.x, s.y);
      grd.addColorStop(0, `rgba(11,61,145,0)`);
      grd.addColorStop(1, `rgba(11,61,145,${s.life * 0.3})`);
      ctx.beginPath();
      ctx.moveTo(tx, ty); ctx.lineTo(s.x, s.y);
      ctx.strokeStyle = grd; ctx.lineWidth = 1;
      ctx.stroke();
      return true;
    });

    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(draw);
})();

// ══════════════════════════════════════════════════════════════
//  AUDIO — Web Audio API synthesized
// ══════════════════════════════════════════════════════════════

let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function playBeep(freq = 880, dur = 0.12, gain = 0.3) {
  const ctx = ensureAudio();
  const osc = ctx.createOscillator();
  const g   = ctx.createGain();
  osc.connect(g); g.connect(ctx.destination);
  osc.frequency.value = freq;
  osc.type = 'square'; // More "mission control" sounding
  g.gain.setValueAtTime(gain * 0.5, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  osc.start(); osc.stop(ctx.currentTime + dur);
}

function playShutter() {
  const ctx = ensureAudio();
  // Mechanical click sound
  const buf = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 1.5) * 0.6;
  }
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = buf; g.gain.value = 0.4;
  src.connect(g); g.connect(ctx.destination);
  src.start();

  // Short high beep after click
  setTimeout(() => playBeep(2000, 0.06, 0.15), 40);
}

// ══════════════════════════════════════════════════════════════
//  CAMERA
// ══════════════════════════════════════════════════════════════

async function startCamera() {
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('getUserMedia unsupported');
    }
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: false,
    });
    videoEl.srcObject = state.stream;
    noCameraEl.classList.add('hidden');
    startHUDClock();
  } catch (err) {
    console.error('Camera error:', err);
    noCameraEl.classList.remove('hidden');
    videoEl.style.display = 'none';
    showStatus('Camera access denied. Allow camera permissions (HTTPS or localhost required) and reload.', 'error');
  }
}

function startHUDClock() {
  setInterval(() => {
    const now = new Date();
    const ts = now.toISOString().replace('T', ' ').slice(0, 19);
    hudReadout.textContent = `CAM-01 ● LIVE  ${ts}`;
  }, 1000);
}

// ══════════════════════════════════════════════════════════════
//  FILTERS
// ══════════════════════════════════════════════════════════════

filterBtns.forEach(btn => btn.addEventListener('click', () => {
  const f = btn.dataset.filter;
  state.currentFilter = f;
  filterBtns.forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  videoEl.className = videoEl.className.replace(/filter-\S+/g, '').trim();
  if (f !== 'none') videoEl.classList.add(`filter-${f}`);
}));

// ══════════════════════════════════════════════════════════════
//  NASA FRAMES — drawn on transparent canvas over the video
// ══════════════════════════════════════════════════════════════

frameBtns.forEach(btn => btn.addEventListener('click', () => {
  state.currentFrame = btn.dataset.frame;
  frameBtns.forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  drawLiveFrame();
}));

function drawLiveFrame() {
  const fc  = frameCanvasEl;
  const ctx = fc.getContext('2d');
  fc.width  = videoEl.offsetWidth  || 640;
  fc.height = videoEl.offsetHeight || 480;
  ctx.clearRect(0, 0, fc.width, fc.height);
  if (state.currentFrame === 'none') return;

  const { width: W, height: H } = fc;
  ({
    nasa:    paintNASAFrame,
    mission: paintMissionFrame,
    retro:   paintRetroFilmFrame,
  }[state.currentFrame] || (() => {}))(ctx, W, H);
}

function paintNASAFrame(ctx, W, H) {
  // Blue border top + bottom, thicker
  ctx.fillStyle = 'rgba(11, 61, 145, 0.9)';
  ctx.fillRect(0, 0, W, 28);       // top bar
  ctx.fillRect(0, H - 28, W, 28);  // bottom bar

  // NASA text top-left
  ctx.font = '16px Nasalization, "Helvetica Neue", Arial';
  ctx.fillStyle = '#fff';
  ctx.fillText('NASA', 10, 18);

  // Red accent stripe inside bars
  ctx.fillStyle = 'rgba(252, 61, 33, 0.9)';
  ctx.fillRect(60, 0, 6, 28);
  ctx.fillRect(60, H - 28, 6, 28);

  // Corner brackets (red)
  const bLen = 22, bW = 2.5;
  [[0,28],[W,28],[0,H-28],[W,H-28]].forEach(([cx, cy], i) => {
    ctx.fillStyle = '#FC3D21';
    if (i === 0) { ctx.fillRect(cx, cy, bLen, bW); ctx.fillRect(cx, cy, bW, bLen); }
    if (i === 1) { ctx.fillRect(cx - bLen, cy, bLen, bW); ctx.fillRect(cx - bW, cy, bW, bLen); }
    if (i === 2) { ctx.fillRect(cx, cy - bLen, bLen, bW); ctx.fillRect(cx, cy - bLen, bW, bLen); }
    if (i === 3) { ctx.fillRect(cx - bLen, cy - bLen, bLen, bW); ctx.fillRect(cx - bW, cy - bLen, bW, bLen); }
  });

  // Bottom bar date/mission
  ctx.font = '10px Consolas, "Courier New", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.textAlign = 'right';
  ctx.fillText('MISSION CONTROL  ' + new Date().toLocaleDateString(), W - 10, H - 10);
  ctx.textAlign = 'left';
}

function paintMissionFrame(ctx, W, H) {
  // Thin red + blue double border
  ctx.strokeStyle = '#0b3d91';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, W - 12, H - 12);

  ctx.strokeStyle = '#FC3D21';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(11, 11, W - 22, H - 22);

  // Corner stars (4-point)
  [[16,16],[W-16,16],[16,H-16],[W-16,H-16]].forEach(([cx,cy]) => {
    drawFourPointStar(ctx, cx, cy, 8, '#FC3D21');
  });

  // Top center badge
  ctx.fillStyle = '#0b3d91';
  const bw = 80, bh = 18;
  ctx.fillRect(W/2 - bw/2, 0, bw, bh);
  ctx.font = 'bold 9px Consolas, "Courier New", monospace';
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.fillText('SPACEBOOTH', W/2, 12);
  ctx.textAlign = 'left';
}

function paintRetroFilmFrame(ctx, W, H) {
  // Film strip edges
  const filmW = 22;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(0, 0, filmW, H);
  ctx.fillRect(W - filmW, 0, filmW, H);

  // Sprocket holes
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (let y = 14; y < H - 10; y += 28) {
    ctx.beginPath();
    ctx.roundRect(5, y, 12, 10, 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(W - 17, y, 12, 10, 2);
    ctx.fill();
  }
}

function drawFourPointStar(ctx, cx, cy, size, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.lineTo(cx + size*0.25, cy - size*0.25);
  ctx.lineTo(cx + size, cy);
  ctx.lineTo(cx + size*0.25, cy + size*0.25);
  ctx.lineTo(cx, cy + size);
  ctx.lineTo(cx - size*0.25, cy + size*0.25);
  ctx.lineTo(cx - size, cy);
  ctx.lineTo(cx - size*0.25, cy - size*0.25);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

const ro = new ResizeObserver(drawLiveFrame);
ro.observe(videoEl);

// ══════════════════════════════════════════════════════════════
//  LAYOUT SELECTION
// ══════════════════════════════════════════════════════════════

layoutBtns.forEach(btn => btn.addEventListener('click', () => {
  state.photoCount = parseInt(btn.dataset.count);
  layoutBtns.forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  dots.forEach((d, i) => { d.style.display = i < state.photoCount ? 'block' : 'none'; });
}));

// ══════════════════════════════════════════════════════════════
//  CAPTURE SESSION
// ══════════════════════════════════════════════════════════════

async function runSession() {
  if (state.isCapturing || !state.stream) return;
  state.isCapturing = true;
  state.capturedPhotos = [];

  // Increment mission number
  state.missionNum++;
  missionIdEl.textContent = `MIS-${String(state.missionNum).padStart(3,'0')}`;

  btnStart.classList.add('hidden');
  btnRetake.classList.add('hidden');
  photoProgress.classList.remove('hidden');
  btnSave.disabled = true;

  dots.forEach((d, i) => {
    d.classList.remove('captured');
    d.style.display = i < state.photoCount ? 'block' : 'none';
  });

  stripEl.classList.add('hidden');
  stripPlaceholderEl.classList.remove('hidden');

  // Hide astronaut during capture for cleaner photo
  astronautEl.style.opacity = '0';

  for (let i = 0; i < state.photoCount; i++) {
    await countdown(3);
    await capturePhoto(i);
    await delay(750);
  }

  // Restore astronaut
  astronautEl.style.opacity = '0.92';

  photoProgress.classList.add('hidden');
  buildStrip();

  btnStart.classList.remove('hidden');
  btnRetake.classList.remove('hidden');
  state.isCapturing = false;
}

async function countdown(from) {
  for (let n = from; n >= 1; n--) {
    countdownEl.textContent = n;
    countdownEl.classList.remove('hidden');
    countdownEl.style.animation = 'none';
    void countdownEl.offsetHeight;
    countdownEl.style.animation = '';
    // Mission control beeps — lower, more technical
    const freqs = { 3: 440, 2: 587, 1: 880 };
    playBeep(freqs[n] || 440, 0.18, 0.3);
    await delay(900);
  }
  countdownEl.classList.add('hidden');
}

async function capturePhoto(index) {
  const cap = $('captureCanvas');
  cap.width  = videoEl.videoWidth  || 640;
  cap.height = videoEl.videoHeight || 480;
  const ctx = cap.getContext('2d');

  // Mirror for selfie
  ctx.save();
  ctx.translate(cap.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, 0, 0, cap.width, cap.height);
  ctx.restore();

  applyFilterToCanvas(ctx, cap.width, cap.height, state.currentFilter);

  state.capturedPhotos.push(cap.toDataURL('image/png'));

  // ── FULL WHITE FLASH ──────────────────────────────────────
  // 1. Camera viewport flash
  flashEl.classList.remove('flashing');
  void flashEl.offsetHeight;
  flashEl.classList.add('flashing');

  // 2. Whole-window flash via body class
  document.body.classList.remove('full-flash');
  void document.body.offsetHeight;
  document.body.classList.add('full-flash');
  setTimeout(() => document.body.classList.remove('full-flash'), 600);

  playShutter();

  if (dots[index]) dots[index].classList.add('captured');
}

function applyFilterToCanvas(ctx, W, H, filter) {
  if (filter === 'none') return;
  const imgData = ctx.getImageData(0, 0, W, H);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i+1], b = d[i+2];
    if (filter === 'vintage') {
      d[i]   = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189) * 0.9 + 22;
      d[i+1] = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168) * 0.9 + 18;
      d[i+2] = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131) * 0.9 + 10;
    } else if (filter === 'cosmic') {
      d[i]   = r * 0.4;
      d[i+1] = g * 0.55;
      d[i+2] = Math.min(255, b * 1.45);
    } else if (filter === 'noir') {
      const lum = 0.299*r + 0.587*g + 0.114*b;
      d[i] = d[i+1] = d[i+2] = Math.min(255, (lum - 128) * 1.4 + 128);
    } else if (filter === 'golden') {
      d[i]   = Math.min(255, r * 1.15 + 18);
      d[i+1] = Math.min(255, g * 0.95 + 8);
      d[i+2] = Math.min(255, b * 0.65);
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

// ══════════════════════════════════════════════════════════════
//  STRIP BUILDER — NASA themed
// ══════════════════════════════════════════════════════════════

function buildStrip() {
  const PHOTO_W = 560;
  const PHOTO_H = Math.round(PHOTO_W * (9/16));
  const GAP     = 12;
  const PAD     = 28;
  const HEADER  = 50;
  const FOOTER  = 56;

  const stripW = PHOTO_W + PAD * 2;
  const stripH = HEADER + (PHOTO_H + GAP) * state.photoCount - GAP + PAD + FOOTER;

  stripEl.width  = stripW;
  stripEl.height = stripH;
  const ctx = stripEl.getContext('2d');

  // White background (NASA style)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, stripW, stripH);

  // Header bar — NASA blue
  ctx.fillStyle = '#0b3d91';
  ctx.fillRect(0, 0, stripW, HEADER);

  // Red stripe in header
  ctx.fillStyle = '#FC3D21';
  ctx.fillRect(0, HEADER - 6, stripW, 6);

  // NASA text in header
  ctx.font = '26px Nasalization, "Arial Black", "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.fillText('NASA', 18, 33);

  // Mission ID
  ctx.font = 'bold 11px Consolas, "Courier New", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.textAlign = 'right';
  ctx.fillText(`MIS-${String(state.missionNum).padStart(3,'0')}`, stripW - 18, 22);

  ctx.font = '9px Consolas, "Courier New", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText('NATIONAL AERONAUTICS AND SPACE ADMINISTRATION', stripW - 18, 36);
  ctx.textAlign = 'left';

  // Draw photos
  const loadPromises = state.capturedPhotos.slice(0, state.photoCount).map((src, i) => {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const y = HEADER + PAD/2 + i * (PHOTO_H + GAP);

        // Photo border
        ctx.fillStyle = '#e8e8e4';
        ctx.fillRect(PAD - 2, y - 2, PHOTO_W + 4, PHOTO_H + 4);

        // Crop-fill photo
        const aspect = img.width / img.height;
        const tAspect = PHOTO_W / PHOTO_H;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (aspect > tAspect) { sw = img.height * tAspect; sx = (img.width - sw) / 2; }
        else { sh = img.width / tAspect; sy = (img.height - sh) / 2; }
        ctx.drawImage(img, sx, sy, sw, sh, PAD, y, PHOTO_W, PHOTO_H);

        // Frame overlay on strip
        applyStripFrame(ctx, PAD, y, PHOTO_W, PHOTO_H);

        // Photo number tag
        ctx.fillStyle = '#0b3d91';
        ctx.fillRect(PAD, y, 22, 16);
        ctx.font = 'bold 9px Consolas, "Courier New", monospace';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText(`0${i+1}`, PAD + 11, y + 11);
        ctx.textAlign = 'left';

        resolve();
      };
      img.src = src;
    });
  });

  Promise.all(loadPromises).then(() => {
    // Footer bar
    const footerY = stripH - FOOTER;
    ctx.fillStyle = '#f0f0ec';
    ctx.fillRect(0, footerY, stripW, FOOTER);
    ctx.fillStyle = '#0b3d91';
    ctx.fillRect(0, footerY, stripW, 3);

    // Footer text
    ctx.font = '15px Nasalization, Consolas, "Courier New", monospace';
    ctx.fillStyle = '#0b3d91';
    ctx.textAlign = 'center';
    ctx.fillText('S P A C E B O O T H', stripW/2, footerY + 22);

    ctx.font = '9px Consolas, "Courier New", monospace';
    ctx.fillStyle = '#6b6b6b';
    ctx.fillText(new Date().toLocaleDateString('en-US', {
      year: 'numeric', month: 'long', day: 'numeric'
    }), stripW/2, footerY + 38);

    // Red accent corner in footer
    ctx.fillStyle = '#FC3D21';
    ctx.fillRect(0, footerY + 3, 5, FOOTER - 3);
    ctx.fillRect(stripW - 5, footerY + 3, 5, FOOTER - 3);

    ctx.textAlign = 'left';

    stripEl.classList.remove('hidden');
    stripPlaceholderEl.classList.add('hidden');
    state.hasStrip = true;
    btnSave.disabled = false;
    showStatus('Strip ready! Download below.', 'success');
  });
}

function applyStripFrame(ctx, px, py, pw, ph) {
  if (state.currentFrame === 'none' || state.currentFrame === 'retro') return;

  if (state.currentFrame === 'nasa') {
    ctx.strokeStyle = '#0b3d91';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
    ctx.strokeStyle = '#FC3D21';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 3, py + 3, pw - 6, ph - 6);
  } else if (state.currentFrame === 'mission') {
    ctx.strokeStyle = '#0b3d91';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(px, py, pw, ph);
    // Corner stars
    [[px+8,py+8],[px+pw-8,py+8],[px+8,py+ph-8],[px+pw-8,py+ph-8]].forEach(([cx,cy]) => {
      drawFourPointStar(ctx, cx, cy, 5, '#FC3D21');
    });
  }
}

// ══════════════════════════════════════════════════════════════
//  DOWNLOAD — real browser download via Blob + anchor
// ══════════════════════════════════════════════════════════════

function downloadStrip() {
  return new Promise((resolve, reject) => {
    stripEl.toBlob((blob) => {
      if (!blob) { reject(new Error('Could not encode strip as PNG')); return; }

      const filename = `spacebooth-${Date.now()}.png`;
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      // Must be attached to the DOM for some browsers (older Firefox) to
      // dispatch the click as a genuine download rather than a navigation.
      document.body.appendChild(a);
      a.click();
      a.remove();

      // Give the browser a tick to pick up the blob before revoking it.
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      resolve(filename);
    }, 'image/png');
  });
}

btnSave.addEventListener('click', async () => {
  if (!state.hasStrip) return;
  btnSave.disabled = true;
  try {
    const filename = await downloadStrip();
    showStatus(`Downloaded: ${filename}`, 'success');
  } catch (e) {
    console.error('Download failed:', e);
    showStatus('Download failed. Try again.', 'error');
  } finally {
    btnSave.disabled = false;
  }
});

// ══════════════════════════════════════════════════════════════
//  GESTURE SHUTTER — calls the separate Python hand-pose backend
// ══════════════════════════════════════════════════════════════

const GESTURE_POLL_MS = 700;
const GESTURE_TRIGGER_STREAK = 2;
const GESTURE_MAX_FAILS = 5;
const TRIGGER_POSES = new Set(['peace', 'open_palm']);

// Persist the backend URL across visits.
try {
  gestureUrlInput.value = localStorage.getItem('spacebooth:gestureUrl') || '';
} catch (_) { /* localStorage unavailable (e.g. privacy mode) — ignore */ }

btnGestureToggle.addEventListener('click', () => {
  if (state.gestureEnabled) {
    disableGesture('Gesture Shutter disabled.');
    return;
  }

  const url = gestureUrlInput.value.trim().replace(/\/+$/, '');
  if (!url) {
    showStatus('Enter your Python hand-detection backend URL first.', 'error');
    gestureUrlInput.focus();
    return;
  }

  try { localStorage.setItem('spacebooth:gestureUrl', url); } catch (_) {}

  state.gestureBackendUrl = url;
  state.gestureEnabled = true;
  state.gestureFailCount = 0;
  state.gestureStreak = 0;

  btnGestureToggle.textContent = 'Disable';
  btnGestureToggle.classList.add('active');
  gestureUrlInput.disabled = true;
  gestureReadout.classList.remove('hidden');
  gestureReadout.textContent = 'GESTURE: CONNECTING…';
  gestureHintEl.textContent = 'Show ✌️ or an open palm to the camera to start a session hands-free.';

  gesturePollLoop();
});

function disableGesture(message) {
  state.gestureEnabled = false;
  state.gestureStreak = 0;
  btnGestureToggle.textContent = 'Enable';
  btnGestureToggle.classList.remove('active');
  gestureUrlInput.disabled = false;
  gestureReadout.classList.add('hidden');
  gestureReadout.classList.remove('gesture-armed');
  if (message) showStatus(message, '');
}

async function gesturePollLoop() {
  if (state.gesturePolling) return;
  state.gesturePolling = true;

  while (state.gestureEnabled) {
    await pollGestureOnce();
    await delay(GESTURE_POLL_MS);
  }

  state.gesturePolling = false;
}

async function pollGestureOnce() {
  if (!state.stream || state.isCapturing) return;

  const frame = grabSmallFrame();
  if (!frame) return;

  try {
    const res = await fetch(`${state.gestureBackendUrl}/detect-pose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: frame }),
    });

    if (!res.ok) throw new Error(`Backend responded ${res.status}`);
    const data = await res.json();
    state.gestureFailCount = 0;
    handleGestureResult(data);
  } catch (err) {
    state.gestureFailCount++;
    gestureReadout.textContent = 'GESTURE: BACKEND UNREACHABLE';
    gestureReadout.classList.remove('gesture-armed');
    if (state.gestureFailCount >= GESTURE_MAX_FAILS) {
      disableGesture('Could not reach the hand-detection backend. Check the URL and that it is running.');
    }
  }
}

function grabSmallFrame() {
  const cap = document.createElement('canvas');
  cap.width = 320;
  cap.height = Math.round(320 * (videoEl.videoHeight / (videoEl.videoWidth || 1)) || 240);
  const ctx = cap.getContext('2d');
  if (!ctx || !videoEl.videoWidth) return null;
  ctx.translate(cap.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, 0, 0, cap.width, cap.height);
  return cap.toDataURL('image/jpeg', 0.6);
}

function handleGestureResult(data) {
  const pose = data?.pose || 'none';
  const handsDetected = data?.hands_detected ?? 0;

  gestureReadout.textContent = handsDetected > 0
    ? `GESTURE: ${pose.toUpperCase()}`
    : 'GESTURE: NO HAND';

  if (TRIGGER_POSES.has(pose)) {
    state.gestureStreak++;
    gestureReadout.classList.add('gesture-armed');
  } else {
    state.gestureStreak = 0;
    gestureReadout.classList.remove('gesture-armed');
  }

  if (state.gestureStreak >= GESTURE_TRIGGER_STREAK && !state.isCapturing) {
    state.gestureStreak = 0;
    ensureAudio();
    runSession();
  }
}

// ══════════════════════════════════════════════════════════════
//  BUTTON WIRING
// ══════════════════════════════════════════════════════════════

btnStart.addEventListener('click', () => { ensureAudio(); runSession(); });

btnRetake.addEventListener('click', () => {
  state.capturedPhotos = [];
  state.hasStrip = false;
  stripEl.classList.add('hidden');
  stripPlaceholderEl.classList.remove('hidden');
  btnSave.disabled = true;
  btnRetake.classList.add('hidden');
  dots.forEach(d => d.classList.remove('captured'));
  hideStatus();
});

// ══════════════════════════════════════════════════════════════
//  HELPERS
// ══════════════════════════════════════════════════════════════

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function showStatus(msg, type) {
  statusMsgEl.textContent = msg;
  statusMsgEl.className = `status-msg ${type}`;
  statusMsgEl.classList.remove('hidden');
  clearTimeout(statusMsgEl._t);
  statusMsgEl._t = setTimeout(hideStatus, 5500);
}

function hideStatus() { statusMsgEl.classList.add('hidden'); }

// ══════════════════════════════════════════════════════════════
//  INIT
// ══════════════════════════════════════════════════════════════

(async function init() {
  // Canvas roundRect polyfill
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function(x,y,w,h,r) {
      this.beginPath();
      this.moveTo(x+r,y);
      this.arcTo(x+w,y,x+w,y+h,r);
      this.arcTo(x+w,y+h,x,y+h,r);
      this.arcTo(x,y+h,x,y,r);
      this.arcTo(x,y,x+w,y,r);
      this.closePath();
      return this;
    };
  }

  dots.forEach((d, i) => { d.style.display = i < state.photoCount ? 'block' : 'none'; });

  // Warm up the Nasalization webfont so it's ready before the first canvas
  // draw (canvas text only picks up a font once the browser has it loaded).
  if (document.fonts) {
    document.fonts.load('16px Nasalization').catch(() => {});
    document.fonts.load('26px Nasalization').catch(() => {});
    document.fonts.ready.then(drawLiveFrame);
  }

  await startCamera();
})();

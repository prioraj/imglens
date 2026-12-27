import './style.css';
import {
  computeDiff,
  computeELA,
  computeFFT,
  computeHistogram,
  computeNoiseResidual,
} from './engine/forensics.js';
import { inspectMetadata } from './engine/metadata.js';
import { generateSamplePair } from './engine/sampleGenerator.js';

const state = {
  mode: 'ela', // 'original' | 'ela' | 'fft' | 'noise' | 'wipe' | 'diff'
  colormap: 'emerald', // 'emerald' | 'mono' | 'thermal'
  elaQuality: 0.85,
  elaGain: 14,
  noiseRadius: 2,
  noiseGain: 10,
  fftSize: 256,
  fftGain: 1.15,
  diffGain: 6,
  wipeRatio: 0.5,
  zoom: 1,
  panX: 0,
  panY: 0,
  primary: null, // { img, file, buffer, meta }
  ref: null,     // { img, file, buffer, meta }
  lastComputeMs: 0,
  analysisCanvas: document.createElement('canvas'),
};

document.querySelector('#app').innerHTML = `
  <div class="layout">
    <header class="topbar">
      <div class="brand-wrap">
        <img class="brand-logo" src="./favicon.svg" alt="ImgLens" />
        <span class="brand-name">ImgLens</span>
        <span class="status-dot-wrap"><span class="status-dot"></span>Local · Zero Upload</span>
      </div>

      <nav class="mode-tabs" id="mode-tabs">
        <button class="tab-btn" data-mode="original">Orig</button>
        <button class="tab-btn active" data-mode="ela">ELA</button>
        <button class="tab-btn" data-mode="fft">FFT</button>
        <button class="tab-btn" data-mode="noise">Noise</button>
        <button class="tab-btn" data-mode="wipe">Wipe</button>
        <button class="tab-btn" data-mode="diff">Diff</button>
      </nav>

      <div class="top-actions">
        <button class="btn" id="btn-sample">Load Sample</button>
        <button class="btn primary" id="btn-export">Export PNG</button>
      </div>
    </header>

    <main class="stage" id="stage">
      <span class="tick tl"></span>
      <span class="tick tr"></span>
      <span class="tick bl"></span>
      <span class="tick br"></span>

      <div class="wipe-badges" id="wipe-badges">
        <span class="hud-chip" id="wipe-left-lbl">PRIMARY</span>
        <span class="hud-chip green" id="wipe-right-lbl">REFERENCE</span>
      </div>

      <div class="canvas-frame" id="canvas-frame">
        <canvas id="view-canvas"></canvas>
        <div class="wipe-line" id="wipe-line"><div class="wipe-knob">↔</div></div>
      </div>

      <div class="stage-hud">
        <span class="hud-chip green" id="chip-mode">MODE: ELA</span>
        <span class="hud-chip" id="chip-res">-- × --</span>
        <span class="hud-chip" id="chip-time">0 ms</span>
        <span class="hud-chip" id="chip-zoom">100%</span>
      </div>

      <div class="stage-hint">Wheel zoom · Drag pan · Dbl-click reset</div>
    </main>

    <aside class="sidebar">
      <section class="panel">
        <div class="panel-title">Input Files <span class="tag">DROP READY</span></div>
        <div class="file-row">
          <button class="btn" id="btn-open-primary">Primary Image</button>
          <button class="btn" id="btn-open-ref">Reference</button>
        </div>
        <input class="hidden-input" type="file" id="file-primary" accept="image/*" />
        <input class="hidden-input" type="file" id="file-ref" accept="image/*" />
        <div class="meta-table" style="margin-top:8px" id="input-summary"></div>
      </section>

      <section class="panel">
        <div class="panel-title">Parameters <span class="tag" id="param-tag">ELA</span></div>
        <div class="control-group" id="controls-box"></div>
      </section>

      <section class="panel">
        <div class="panel-title">Metrics</div>
        <div class="metrics-grid" id="metrics-grid"></div>
      </section>

      <section class="panel">
        <div class="panel-title">Luminance Histogram</div>
        <canvas id="hist-canvas" width="256" height="58"></canvas>
      </section>

      <section class="panel">
        <div class="panel-title">Metadata &amp; Integrity</div>
        <div id="flags-box"></div>
        <div class="meta-table" id="meta-table"></div>
      </section>
    </aside>
  </div>
`;

const els = {
  stage: document.querySelector('#stage'),
  frame: document.querySelector('#canvas-frame'),
  canvas: document.querySelector('#view-canvas'),
  wipeLine: document.querySelector('#wipe-line'),
  wipeBadges: document.querySelector('#wipe-badges'),
  wipeLeft: document.querySelector('#wipe-left-lbl'),
  wipeRight: document.querySelector('#wipe-right-lbl'),
  chipMode: document.querySelector('#chip-mode'),
  chipRes: document.querySelector('#chip-res'),
  chipTime: document.querySelector('#chip-time'),
  chipZoom: document.querySelector('#chip-zoom'),
  controlsBox: document.querySelector('#controls-box'),
  paramTag: document.querySelector('#param-tag'),
  metricsGrid: document.querySelector('#metrics-grid'),
  histCanvas: document.querySelector('#hist-canvas'),
  flagsBox: document.querySelector('#flags-box'),
  metaTable: document.querySelector('#meta-table'),
  inputSummary: document.querySelector('#input-summary'),
  filePrimary: document.querySelector('#file-primary'),
  fileRef: document.querySelector('#file-ref'),
};

const ctx = els.canvas.getContext('2d');

function loadFileToEntry(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const buffer = reader.result;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = async () => {
        const meta = await inspectMetadata(file, buffer, img);
        resolve({ img, file, buffer, meta, url });
      };
      img.onerror = reject;
      img.src = url;
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function formatBytes(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function drawHistogram(img) {
  const hc = els.histCanvas;
  const hctx = hc.getContext('2d');
  const luma = computeHistogram(img);
  let max = 1;
  for (let i = 0; i < 256; i++) if (luma[i] > max) max = luma[i];

  hctx.fillStyle = '#060606';
  hctx.fillRect(0, 0, hc.width, hc.height);

  hctx.fillStyle = '#525252';
  for (let i = 0; i < 256; i++) {
    const barH = (luma[i] / max) * (hc.height - 6);
    hctx.fillRect(i, hc.height - barH, 1, barH);
  }
  // Subtle green peak line
  hctx.fillStyle = 'rgba(0, 255, 102, 0.45)';
  hctx.fillRect(0, hc.height - 1, hc.width, 1);
}

function renderMetaPanel() {
  const p = state.primary?.meta;
  const r = state.ref?.meta;

  els.inputSummary.innerHTML = `
    <div class="meta-row"><span class="meta-k">Primary</span><span class="meta-v">${p ? p.name : 'None'}</span></div>
    <div class="meta-row"><span class="meta-k">Reference</span><span class="meta-v">${r ? r.name : 'None'}</span></div>
  `;

  if (!p) {
    els.flagsBox.innerHTML = '';
    els.metaTable.innerHTML = '<div class="meta-k">Load an image to inspect metadata.</div>';
    return;
  }

  els.flagsBox.innerHTML = p.flags
    .map((f) => `<div class="flag ${f.level}">${f.text}</div>`)
    .join('');

  const rows = [
    ['Dimensions', `${p.width} × ${p.height} (${p.megapixels} MP)`],
    ['File Size', formatBytes(p.sizeBytes)],
    ['MIME', p.type],
    ['SHA-256', `${p.sha256.slice(0, 14)}…${p.sha256.slice(-8)}`],
  ];
  if (p.formatNote) rows.push(['Container', p.formatNote]);
  for (const [k, v] of Object.entries(p.tags).slice(0, 12)) {
    rows.push([k, v]);
  }
  els.metaTable.innerHTML = rows
    .map(([k, v]) => `<div class="meta-row"><span class="meta-k">${k}</span><span class="meta-v" title="${v}">${v}</span></div>`)
    .join('');
}

function renderMetrics(obj) {
  const labels = {
    meanError: 'Mean Error',
    maxError: 'Max Error',
    quality: 'JPEG Q',
    resolution: 'FFT Grid',
    highFreqPct: 'High-Freq',
    peakLogMag: 'Peak Log',
    meanResidual: 'Mean Res.',
    noiseStd: 'Noise Std',
    kernel: 'Kernel',
    psnr: 'PSNR',
    ssim: 'SSIM',
    changedPct: 'Changed',
    mse: 'MSE',
    width: 'Width',
    height: 'Height',
    aspect: 'Aspect',
    wipe: 'Split',
  };
  els.metricsGrid.innerHTML = Object.entries(obj)
    .map(
      ([k, v]) => `<div class="metric-box"><div class="metric-k">${labels[k] || k}</div><div class="metric-v">${v}</div></div>`
    )
    .join('');
}

function renderControls() {
  els.paramTag.textContent = state.mode.toUpperCase();
  const cmapHtml = ['ela', 'fft', 'noise', 'diff'].includes(state.mode)
    ? `
      <div class="ctrl-row">
        <div class="ctrl-label"><span>Colormap</span></div>
        <div class="seg">
          ${['emerald', 'mono', 'thermal']
            .map(
              (c) =>
                `<button class="seg-btn ${state.colormap === c ? 'active' : ''}" data-cmap="${c}">${c}</button>`
            )
            .join('')}
        </div>
      </div>`
    : '';

  let body = '';
  if (state.mode === 'ela') {
    body = `
      <div class="ctrl-row">
        <div class="ctrl-label"><span>JPEG Quality</span><strong>${Math.round(state.elaQuality * 100)}%</strong></div>
        <input type="range" id="sl-ela-q" min="0.5" max="0.98" step="0.01" value="${state.elaQuality}" />
      </div>
      <div class="ctrl-row">
        <div class="ctrl-label"><span>Amplification</span><strong>${state.elaGain}×</strong></div>
        <input type="range" id="sl-ela-g" min="2" max="40" step="1" value="${state.elaGain}" />
      </div>`;
  } else if (state.mode === 'fft') {
    body = `
      <div class="ctrl-row">
        <div class="ctrl-label"><span>FFT Resolution</span></div>
        <div class="seg" style="grid-template-columns:1fr 1fr">
          <button class="seg-btn ${state.fftSize === 256 ? 'active' : ''}" data-fft="256">256×256</button>
          <button class="seg-btn ${state.fftSize === 512 ? 'active' : ''}" data-fft="512">512×512</button>
        </div>
      </div>
      <div class="ctrl-row">
        <div class="ctrl-label"><span>Contrast Gamma</span><strong>${state.fftGain.toFixed(2)}</strong></div>
        <input type="range" id="sl-fft-g" min="0.5" max="2.5" step="0.05" value="${state.fftGain}" />
      </div>`;
  } else if (state.mode === 'noise') {
    body = `
      <div class="ctrl-row">
        <div class="ctrl-label"><span>Blur Radius</span><strong>${state.noiseRadius} px</strong></div>
        <input type="range" id="sl-noise-r" min="1" max="6" step="1" value="${state.noiseRadius}" />
      </div>
      <div class="ctrl-row">
        <div class="ctrl-label"><span>Residual Gain</span><strong>${state.noiseGain}×</strong></div>
        <input type="range" id="sl-noise-g" min="2" max="30" step="1" value="${state.noiseGain}" />
      </div>`;
  } else if (state.mode === 'diff') {
    body = `
      <div class="ctrl-row">
        <div class="ctrl-label"><span>Diff Gain</span><strong>${state.diffGain}×</strong></div>
        <input type="range" id="sl-diff-g" min="1" max="24" step="1" value="${state.diffGain}" />
      </div>`;
  } else if (state.mode === 'wipe') {
    body = `
      <div class="ctrl-row">
        <div class="ctrl-label"><span>Split Position</span><strong>${Math.round(state.wipeRatio * 100)}%</strong></div>
        <input type="range" id="sl-wipe" min="0.05" max="0.95" step="0.01" value="${state.wipeRatio}" />
      </div>`;
  } else {
    body = `<div class="meta-k">Viewing unmodified primary image. Switch to ELA, FFT, Noise, Wipe, or Diff to inspect.</div>`;
  }

  els.controlsBox.innerHTML = body + cmapHtml;

  const bind = (sel, fn) => {
    const el = els.controlsBox.querySelector(sel);
    if (el) el.addEventListener('input', fn);
  };
  bind('#sl-ela-q', (e) => { state.elaQuality = parseFloat(e.target.value); updateLabels(); renderView(); });
  bind('#sl-ela-g', (e) => { state.elaGain = parseInt(e.target.value, 10); updateLabels(); renderView(); });
  bind('#sl-fft-g', (e) => { state.fftGain = parseFloat(e.target.value); updateLabels(); renderView(); });
  bind('#sl-noise-r', (e) => { state.noiseRadius = parseInt(e.target.value, 10); updateLabels(); renderView(); });
  bind('#sl-noise-g', (e) => { state.noiseGain = parseInt(e.target.value, 10); updateLabels(); renderView(); });
  bind('#sl-diff-g', (e) => { state.diffGain = parseInt(e.target.value, 10); updateLabels(); renderView(); });
  bind('#sl-wipe', (e) => { state.wipeRatio = parseFloat(e.target.value); updateLabels(); renderView(); });

  els.controlsBox.querySelectorAll('[data-cmap]').forEach((b) => {
    b.addEventListener('click', () => {
      state.colormap = b.dataset.cmap;
      renderControls();
      renderView();
    });
  });
  els.controlsBox.querySelectorAll('[data-fft]').forEach((b) => {
    b.addEventListener('click', () => {
      state.fftSize = parseInt(b.dataset.fft, 10);
      renderControls();
      renderView();
    });
  });

  function updateLabels() {
    renderControls();
  }
}

function updateTransform() {
  els.frame.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
  els.chipZoom.textContent = `${Math.round(state.zoom * 100)}%`;
}

async function renderView() {
  if (!state.primary) return;
  const img = state.primary.img;
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const t0 = performance.now();

  els.chipMode.textContent = `MODE: ${state.mode.toUpperCase()}`;
  els.chipRes.textContent = `${w} × ${h}`;
  els.wipeLine.classList.toggle('visible', state.mode === 'wipe');
  els.wipeBadges.classList.toggle('visible', state.mode === 'wipe');

  if (state.mode === 'original') {
    els.canvas.width = w;
    els.canvas.height = h;
    ctx.drawImage(img, 0, 0);
    renderMetrics({ width: `${w}px`, height: `${h}px`, aspect: (w / h).toFixed(2) });
  } else if (state.mode === 'ela') {
    const res = await computeELA(img, w, h, {
      quality: state.elaQuality,
      gain: state.elaGain,
      colormap: state.colormap,
    });
    els.canvas.width = w;
    els.canvas.height = h;
    ctx.putImageData(res.imageData, 0, 0);
    renderMetrics(res.metrics);
  } else if (state.mode === 'noise') {
    const res = computeNoiseResidual(img, w, h, {
      radius: state.noiseRadius,
      gain: state.noiseGain,
      colormap: state.colormap,
    });
    els.canvas.width = w;
    els.canvas.height = h;
    ctx.putImageData(res.imageData, 0, 0);
    renderMetrics(res.metrics);
  } else if (state.mode === 'fft') {
    const res = computeFFT(img, {
      size: state.fftSize,
      gain: state.fftGain,
      colormap: state.colormap,
    });
    els.canvas.width = res.imageData.width;
    els.canvas.height = res.imageData.height;
    ctx.putImageData(res.imageData, 0, 0);
    renderMetrics(res.metrics);
  } else if (state.mode === 'diff') {
    const targetImg = state.ref?.img;
    if (!targetImg) {
      els.canvas.width = w;
      els.canvas.height = h;
      ctx.drawImage(img, 0, 0);
      renderMetrics({ psnr: 'Load Ref', ssim: '--', changedPct: '--', mse: '--' });
    } else {
      const res = computeDiff(img, targetImg, w, h, {
        gain: state.diffGain,
        colormap: state.colormap,
      });
      els.canvas.width = w;
      els.canvas.height = h;
      ctx.putImageData(res.imageData, 0, 0);
      renderMetrics(res.metrics);
    }
  } else if (state.mode === 'wipe') {
    els.canvas.width = w;
    els.canvas.height = h;
    const splitX = Math.round(w * state.wipeRatio);

    // Left: Primary image
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, h);
    ctx.clip();
    ctx.drawImage(img, 0, 0, w, h);
    ctx.restore();

    // Right: Reference image (or ELA fallback if no reference!)
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, w - splitX, h);
    ctx.clip();
    if (state.ref?.img) {
      ctx.drawImage(state.ref.img, 0, 0, w, h);
      els.wipeLeft.textContent = `PRIMARY: ${state.primary.file.name}`;
      els.wipeRight.textContent = `REF: ${state.ref.file.name}`;
    } else {
      const ela = await computeELA(img, w, h, { quality: state.elaQuality, gain: state.elaGain, colormap: state.colormap });
      const tmp = state.analysisCanvas;
      tmp.width = w;
      tmp.height = h;
      tmp.getContext('2d').putImageData(ela.imageData, 0, 0);
      ctx.drawImage(tmp, 0, 0, w, h);
      els.wipeLeft.textContent = 'ORIGINAL';
      els.wipeRight.textContent = 'ELA OVERLAY';
    }
    ctx.restore();

    els.wipeLine.style.left = `${state.wipeRatio * 100}%`;
    const metrics = state.ref?.img
      ? computeDiff(img, state.ref.img, w, h, { gain: state.diffGain }).metrics
      : { wipe: `${Math.round(state.wipeRatio * 100)}%`, width: `${w}px`, height: `${h}px` };
    renderMetrics(metrics);
  }

  state.lastComputeMs = Math.round(performance.now() - t0);
  els.chipTime.textContent = `${state.lastComputeMs} ms`;
}

// Mode tab switching
document.querySelectorAll('#mode-tabs .tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#mode-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.mode = btn.dataset.mode;
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    updateTransform();
    renderControls();
    renderView();
  });
});

// File upload handlers
document.querySelector('#btn-open-primary').addEventListener('click', () => els.filePrimary.click());
document.querySelector('#btn-open-ref').addEventListener('click', () => els.fileRef.click());

els.filePrimary.addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  state.primary = await loadFileToEntry(f);
  drawHistogram(state.primary.img);
  renderMetaPanel();
  renderView();
});

els.fileRef.addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  state.ref = await loadFileToEntry(f);
  renderMetaPanel();
  renderView();
});

// Drag-and-drop on stage
els.stage.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.stage.classList.add('drag-over');
});
els.stage.addEventListener('dragleave', () => els.stage.classList.remove('drag-over'));
els.stage.addEventListener('drop', async (e) => {
  e.preventDefault();
  els.stage.classList.remove('drag-over');
  const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;
  state.primary = await loadFileToEntry(files[0]);
  if (files[1]) state.ref = await loadFileToEntry(files[1]);
  drawHistogram(state.primary.img);
  renderMetaPanel();
  renderView();
});

// Export current canvas view as PNG
document.querySelector('#btn-export').addEventListener('click', () => {
  if (!state.primary) return;
  const link = document.createElement('a');
  link.download = `imglens-${state.mode}-${Date.now()}.png`;
  link.href = els.canvas.toDataURL('image/png');
  link.click();
});

// Load built-in synthetic tampered demo pair
async function loadDemo() {
  const { primaryFile, refFile } = await generateSamplePair();
  state.primary = await loadFileToEntry(primaryFile);
  state.ref = await loadFileToEntry(refFile);
  drawHistogram(state.primary.img);
  renderMetaPanel();
  renderControls();
  renderView();
}
document.querySelector('#btn-sample').addEventListener('click', loadDemo);

// Wheel zoom + pan + wipe handle dragging
els.stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  const delta = e.deltaY < 0 ? 1.14 : 0.88;
  state.zoom = Math.min(8, Math.max(0.4, state.zoom * delta));
  updateTransform();
}, { passive: false });

els.stage.addEventListener('dblclick', () => {
  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;
  updateTransform();
});

let draggingPan = false;
let draggingWipe = false;
let startX = 0;
let startY = 0;

els.wipeLine.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  draggingWipe = true;
});

els.frame.addEventListener('pointerdown', (e) => {
  if (draggingWipe) return;
  draggingPan = true;
  startX = e.clientX - state.panX;
  startY = e.clientY - state.panY;
});

window.addEventListener('pointermove', (e) => {
  if (draggingWipe) {
    const rect = els.canvas.getBoundingClientRect();
    if (rect.width > 0) {
      state.wipeRatio = Math.min(0.96, Math.max(0.04, (e.clientX - rect.left) / rect.width));
      renderView();
    }
  } else if (draggingPan) {
    state.panX = e.clientX - startX;
    state.panY = e.clientY - startY;
    updateTransform();
  }
});

window.addEventListener('pointerup', () => {
  draggingPan = false;
  draggingWipe = false;
});

// Boot directly into the built-in tampered demo pair so the app opens alive!
loadDemo();

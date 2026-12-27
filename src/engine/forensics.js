/**
 * ImgLens classical image-forensics engine (100% local, zero ML models, zero uploads).
 * - Error Level Analysis (ELA)
 * - 2D Cooley-Tukey Radix-2 FFT Log-Magnitude Spectrum (fftshifted + Hann window)
 * - High-pass Noise Residual Extractor
 * - Pixel Diff Heatmap + MSE / PSNR / SSIM / % Changed Pixels
 * - Luminance Histogram
 */

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

export function mapColor(norm, mode = 'emerald') {
  const t = norm < 0 ? 0 : norm > 1 ? 1 : norm;
  if (mode === 'mono') {
    const v = (t * 255) | 0;
    return [v, v, v];
  }
  if (mode === 'thermal') {
    // Deep matte black -> dark violet -> crimson -> amber -> white
    if (t < 0.25) {
      const k = t / 0.25;
      return [(k * 80) | 0, (k * 10) | 0, (k * 120) | 0];
    }
    if (t < 0.55) {
      const k = (t - 0.25) / 0.30;
      return [(80 + k * 175) | 0, (10 + k * 35) | 0, (120 - k * 80) | 0];
    }
    if (t < 0.82) {
      const k = (t - 0.55) / 0.27;
      return [255, (45 + k * 185) | 0, (40 - k * 25) | 0];
    }
    const k = (t - 0.82) / 0.18;
    return [255, (230 + k * 25) | 0, (15 + k * 240) | 0];
  }
  // Default: surgical emerald (#060606 -> #0f3d21 -> #00ff66 -> #eafff2)
  if (t < 0.35) {
    const k = t / 0.35;
    return [(6 + k * 4) | 0, (6 + k * 58) | 0, (6 + k * 24) | 0];
  }
  if (t < 0.78) {
    const k = (t - 0.35) / 0.43;
    return [(10 - k * 10) | 0, (64 + k * 191) | 0, (30 + k * 72) | 0];
  }
  const k = (t - 0.78) / 0.22;
  return [(k * 234) | 0, 255, (102 + k * 140) | 0];
}

export function drawToImageData(img, width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas: c, ctx, imageData: ctx.getImageData(0, 0, width, height) };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = src;
  });
}

/**
 * Error Level Analysis: re-save image as JPEG at `quality`, amplify |orig - resaved|.
 */
export async function computeELA(img, width, height, { quality = 0.85, gain = 14, colormap = 'emerald' } = {}) {
  const { canvas, imageData: origData } = drawToImageData(img, width, height);
  const jpegUrl = canvas.toDataURL('image/jpeg', quality);
  const resaved = await loadImage(jpegUrl);
  const { imageData: reData } = drawToImageData(resaved, width, height);

  const out = new ImageData(width, height);
  const a = origData.data;
  const b = reData.data;
  const d = out.data;

  let maxDiff = 0;
  let sumDiff = 0;
  for (let i = 0; i < a.length; i += 4) {
    const dr = Math.abs(a[i] - b[i]);
    const dg = Math.abs(a[i + 1] - b[i + 1]);
    const db = Math.abs(a[i + 2] - b[i + 2]);
    const avg = (dr + dg + db) / 3;
    if (avg > maxDiff) maxDiff = avg;
    sumDiff += avg;
    const norm = Math.min(1, (avg * gain) / 255);
    const [r, g, bl] = mapColor(norm, colormap);
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = bl;
    d[i + 3] = 255;
  }

  return {
    imageData: out,
    metrics: {
      meanError: (sumDiff / (width * height)).toFixed(2),
      maxError: maxDiff.toFixed(1),
      quality: `${Math.round(quality * 100)}%`,
    },
  };
}

/**
 * Fast separable box blur (returns Float32Array luminance).
 */
function boxBlurGray(src, w, h, radius) {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const r = Math.max(1, radius | 0);
  const win = r * 2 + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -r; x <= r; x++) {
      const cx = x < 0 ? 0 : x >= w ? w - 1 : x;
      sum += src[row + cx];
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      const xOut = x - r < 0 ? 0 : x - r;
      const xIn = x + r + 1 >= w ? w - 1 : x + r + 1;
      sum += src[row + xIn] - src[row + xOut];
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) {
      const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
      sum += tmp[cy * w + x];
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / win;
      const yOut = y - r < 0 ? 0 : y - r;
      const yIn = y + r + 1 >= h ? h - 1 : y + r + 1;
      sum += tmp[yIn * w + x] - tmp[yOut * w + x];
    }
  }
  return dst;
}

/**
 * High-pass noise residual: |orig_luma - blur(orig_luma)| * gain.
 */
export function computeNoiseResidual(img, width, height, { radius = 2, gain = 10, colormap = 'mono' } = {}) {
  const { imageData } = drawToImageData(img, width, height);
  const src = imageData.data;
  const n = width * height;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    gray[i] = 0.299 * src[k] + 0.587 * src[k + 1] + 0.114 * src[k + 2];
  }
  const blurred = boxBlurGray(gray, width, height, radius);

  const out = new ImageData(width, height);
  const d = out.data;
  let sumAbs = 0;
  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const diff = Math.abs(gray[i] - blurred[i]);
    sumAbs += diff;
    varSum += diff * diff;
    const norm = Math.min(1, (diff * gain) / 255);
    const [r, g, b] = mapColor(norm, colormap);
    const k = i * 4;
    d[k] = r;
    d[k + 1] = g;
    d[k + 2] = b;
    d[k + 3] = 255;
  }
  const mean = sumAbs / n;
  const std = Math.sqrt(Math.max(0, varSum / n - mean * mean));

  return {
    imageData: out,
    metrics: {
      meanResidual: mean.toFixed(2),
      noiseStd: std.toFixed(2),
      kernel: `${radius * 2 + 1}×${radius * 2 + 1}`,
    },
  };
}

/**
 * Iterative in-place Cooley-Tukey Radix-2 FFT (power-of-2 length).
 */
function fft1D(re, im) {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tr = re[i]; re[i] = re[j]; re[j] = tr;
      let ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wLenR = Math.cos(ang);
    const wLenI = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wR = 1;
      let wI = 0;
      for (let j = 0; j < half; j++) {
        const uR = re[i + j];
        const uI = im[i + j];
        const vR = re[i + j + half] * wR - im[i + j + half] * wI;
        const vI = re[i + j + half] * wI + im[i + j + half] * wR;
        re[i + j] = uR + vR;
        im[i + j] = uI + vI;
        re[i + j + half] = uR - vR;
        im[i + j + half] = uI - vI;
        const nextWR = wR * wLenR - wI * wLenI;
        wI = wR * wLenI + wI * wLenR;
        wR = nextWR;
      }
    }
  }
}

/**
 * 2D FFT Log-Magnitude Spectrum (centered DC via fftshift, Hann windowed).
 */
export function computeFFT(img, { size = 256, gain = 1.0, colormap = 'emerald' } = {}) {
  const N = size; // power of 2: 256 or 512
  const { imageData } = drawToImageData(img, N, N);
  const src = imageData.data;

  const re = new Float32Array(N * N);
  const im = new Float32Array(N * N);
  const hann = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
  }

  for (let y = 0; y < N; y++) {
    const wy = hann[y];
    for (let x = 0; x < N; x++) {
      const idx = (y * N + x) * 4;
      const lum = (0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2]) / 255;
      re[y * N + x] = lum * wy * hann[x];
    }
  }

  // Row FFTs
  const rowR = new Float32Array(N);
  const rowI = new Float32Array(N);
  for (let y = 0; y < N; y++) {
    const off = y * N;
    for (let x = 0; x < N; x++) { rowR[x] = re[off + x]; rowI[x] = im[off + x]; }
    fft1D(rowR, rowI);
    for (let x = 0; x < N; x++) { re[off + x] = rowR[x]; im[off + x] = rowI[x]; }
  }

  // Column FFTs
  const colR = new Float32Array(N);
  const colI = new Float32Array(N);
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) { colR[y] = re[y * N + x]; colI[y] = im[y * N + x]; }
    fft1D(colR, colI);
    for (let y = 0; y < N; y++) { re[y * N + x] = colR[y]; im[y * N + x] = colI[y]; }
  }

  // Log magnitude + fftshift
  const mag = new Float32Array(N * N);
  let maxLog = 0.001;
  const half = N >> 1;
  let highFreqEnergy = 0;
  let totalEnergy = 0;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const srcIdx = y * N + x;
      const sx = (x + half) % N;
      const sy = (y + half) % N;
      const m = Math.hypot(re[srcIdx], im[srcIdx]);
      const lv = Math.log1p(m);
      mag[sy * N + sx] = lv;
      if (lv > maxLog) maxLog = lv;
      const dist = Math.hypot(sx - half, sy - half) / half;
      totalEnergy += m;
      if (dist > 0.45) highFreqEnergy += m;
    }
  }

  const out = new ImageData(N, N);
  const d = out.data;
  for (let i = 0; i < N * N; i++) {
    const norm = Math.min(1, Math.pow(mag[i] / maxLog, 1 / Math.max(0.35, gain)));
    const [r, g, b] = mapColor(norm, colormap);
    const k = i * 4;
    d[k] = r;
    d[k + 1] = g;
    d[k + 2] = b;
    d[k + 3] = 255;
  }

  return {
    imageData: out,
    metrics: {
      resolution: `${N}×${N}`,
      highFreqPct: `${((highFreqEnergy / Math.max(totalEnergy, 1)) * 100).toFixed(1)}%`,
      peakLogMag: maxLog.toFixed(2),
    },
  };
}

/**
 * Side-by-side Diff Heatmap + MSE, PSNR, global luminance SSIM, and % changed pixels.
 */
export function computeDiff(imgA, imgB, width, height, { gain = 6, colormap = 'thermal' } = {}) {
  const { imageData: da } = drawToImageData(imgA, width, height);
  const { imageData: db } = drawToImageData(imgB, width, height);
  const a = da.data;
  const b = db.data;
  const out = new ImageData(width, height);
  const d = out.data;

  const n = width * height;
  let mseSum = 0;
  let changed = 0;
  let meanA = 0;
  let meanB = 0;

  for (let i = 0; i < n; i++) {
    const k = i * 4;
    const dr = a[k] - b[k];
    const dg = a[k + 1] - b[k + 1];
    const dbv = a[k + 2] - b[k + 2];
    const sq = (dr * dr + dg * dg + dbv * dbv) / 3;
    mseSum += sq;
    const mag = (Math.abs(dr) + Math.abs(dg) + Math.abs(dbv)) / 3;
    if (mag > 6) changed++;

    const norm = Math.min(1, (mag * gain) / 255);
    const [r, g, bl] = mapColor(norm, colormap);
    d[k] = r;
    d[k + 1] = g;
    d[k + 2] = bl;
    d[k + 3] = 255;

    meanA += 0.299 * a[k] + 0.587 * a[k + 1] + 0.114 * a[k + 2];
    meanB += 0.299 * b[k] + 0.587 * b[k + 1] + 0.114 * b[k + 2];
  }

  meanA /= n;
  meanB /= n;
  let varA = 0;
  let varB = 0;
  let cov = 0;
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    const la = 0.299 * a[k] + 0.587 * a[k + 1] + 0.114 * a[k + 2] - meanA;
    const lb = 0.299 * b[k] + 0.587 * b[k + 1] + 0.114 * b[k + 2] - meanB;
    varA += la * la;
    varB += lb * lb;
    cov += la * lb;
  }
  varA /= n;
  varB /= n;
  cov /= n;

  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const ssim = ((2 * meanA * meanB + C1) * (2 * cov + C2)) / ((meanA ** 2 + meanB ** 2 + C1) * (varA + varB + C2));

  const mse = mseSum / n;
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);

  return {
    imageData: out,
    metrics: {
      psnr: Number.isFinite(psnr) ? `${psnr.toFixed(2)} dB` : '∞ dB (identical)',
      ssim: ssim.toFixed(4),
      changedPct: `${((changed / n) * 100).toFixed(2)}%`,
      mse: mse.toFixed(2),
    },
  };
}

export function computeHistogram(img) {
  const w = Math.min(256, img.naturalWidth || img.width);
  const h = Math.min(256, img.naturalHeight || img.height);
  const { imageData } = drawToImageData(img, w, h);
  const d = imageData.data;
  const luma = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const y = clamp255(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    luma[y]++;
  }
  return luma;
}

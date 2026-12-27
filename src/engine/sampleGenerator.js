/**
 * Procedural demo image pair generator (clean reference + realistically tampered primary)
 * so ImgLens immediately showcases ELA anomalies, FFT periodic spikes, noise mismatches, and diff metrics.
 */

function makeBaseCanvas(w = 960, h = 600) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Atmospheric monochrome-dusk gradient sky
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.68);
  sky.addColorStop(0, '#0f1318');
  sky.addColorStop(0.55, '#252d36');
  sky.addColorStop(1, '#58626b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Subtle sunlit moon/orb
  const orb = ctx.createRadialGradient(730, 145, 8, 730, 145, 110);
  orb.addColorStop(0, 'rgba(240, 245, 248, 0.92)');
  orb.addColorStop(0.35, 'rgba(180, 195, 205, 0.35)');
  orb.addColorStop(1, 'rgba(180, 195, 205, 0)');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(730, 145, 110, 0, Math.PI * 2);
  ctx.fill();

  // Architectural silhouettes & layered concrete blocks
  ctx.fillStyle = '#1b1f24';
  const buildings = [
    [0, 240, 150, 360],
    [135, 190, 115, 410],
    [235, 275, 145, 325],
    [540, 230, 130, 370],
    [655, 290, 125, 310],
    [770, 210, 190, 390],
  ];
  for (const [x, y, bw, bh] of buildings) {
    ctx.fillRect(x, y, bw, bh);
    // Faint window matrix
    ctx.fillStyle = 'rgba(215, 224, 230, 0.16)';
    for (let wy = y + 18; wy < h - 180; wy += 22) {
      for (let wx = x + 16; wx < x + bw - 22; wx += 26) {
        if ((wx * 3 + wy) % 7 === 0) continue;
        ctx.fillRect(wx, wy, 12, 8);
      }
    }
    ctx.fillStyle = '#1b1f24';
  }

  // Horizon deck / road
  ctx.fillStyle = '#111417';
  ctx.fillRect(0, 420, w, 180);

  ctx.strokeStyle = 'rgba(220, 228, 232, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 420);
  ctx.lineTo(w, 420);
  ctx.stroke();

  // Subtle realistic sensor grain across entire base scene
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) - 0.5;
  };
  for (let i = 0; i < d.length; i += 4) {
    const n = rand() * 14;
    d[i] = Math.min(255, Math.max(0, d[i] + n));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.72) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function generateSamplePair() {
  const cleanCanvas = makeBaseCanvas(960, 600);
  const cleanBlob = await canvasToBlob(cleanCanvas, 'image/jpeg', 0.72);
  const cleanFile = new File([cleanBlob], 'reference_clean.jpg', { type: 'image/jpeg' });

  // Create tampered image starting from the ALREADY-compressed reference JPEG
  const refImg = new Image();
  const refUrl = URL.createObjectURL(cleanBlob);
  await new Promise((r) => { refImg.onload = r; refImg.src = refUrl; });

  const editCanvas = document.createElement('canvas');
  editCanvas.width = 960;
  editCanvas.height = 600;
  const ctx = editCanvas.getContext('2d');
  ctx.drawImage(refImg, 0, 0);
  URL.revokeObjectURL(refUrl);

  // 1. Spliced smooth anomaly object (mismatched noise & compression!)
  ctx.save();
  ctx.fillStyle = '#d4dbe0';
  ctx.fillRect(398, 252, 118, 168);
  ctx.fillStyle = '#8b96a1';
  ctx.fillRect(410, 268, 94, 42);
  ctx.fillStyle = '#181c20';
  ctx.fillRect(422, 336, 70, 56);
  ctx.restore();

  // 2. Subtle high-frequency periodic pattern (visible spike in 2D FFT!)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  for (let y = 0; y < 600; y += 8) {
    ctx.fillRect(0, y, 960, 1);
  }
  for (let x = 0; x < 960; x += 12) {
    ctx.fillRect(x, 0, 1, 600);
  }

  // 3. Re-stamped text overlay (high ELA error!)
  ctx.fillStyle = '#f5f5f5';
  ctx.font = '700 22px ui-monospace, SFMono-Regular, Consolas, monospace';
  ctx.fillText('ARCHIVE // 2026-12-27', 38, 495);
  ctx.fillStyle = '#00ff66';
  ctx.fillRect(38, 505, 84, 4);

  const editedBlob = await canvasToBlob(editCanvas, 'image/jpeg', 0.94);
  const editedFile = new File([editedBlob], 'sample_tampered.jpg', { type: 'image/jpeg' });

  return { primaryFile: editedFile, refFile: cleanFile };
}

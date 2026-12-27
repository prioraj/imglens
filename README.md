<p align="center">
  <img src="assets/icon.png" alt="ImgLens icon" width="88" />
</p>

# ImgLens — Image Forensics & Diff Studio

A lightweight, **100% local, zero-upload** image forensics and visual diff studio built with pure classical signal processing (no ML models, no cloud servers). Drop in any image—or pair of images—to inspect **Error Level Analysis (ELA)**, **2D FFT frequency spectra**, **noise residuals**, **metadata/SHA-256**, and **split-screen wipe diffs**.

## Screenshots

| Error Level Analysis (ELA) | 2D FFT Frequency Spectrum |
| :---: | :---: |
| ![ImgLens ELA mode](docs/screenshots/imglens-ela.png) | ![ImgLens 2D FFT mode](docs/screenshots/imglens-fft.png) |

<p align="center">
  <img src="docs/screenshots/imglens-wipe.png" alt="ImgLens split-screen wipe comparison with PSNR and SSIM" width="86%" />
</p>

## Download & Run (No Install Required)

Grab the standalone Windows executable from [**Releases**](https://github.com/prioraj/imglens/releases/latest):

1. Download **`ImgLens-v1.1.0-windows.exe`** (`5.8 MB`)
2. Double-click to launch — opens `http://127.0.0.1:8780` automatically in your browser.
   *(Optional env vars: `IMGLENS_PORT=8780`, `IMGLENS_NO_BROWSER=1`)*

## Key Features

- **100% Local Processing:** Images never leave your machine — every transform runs in-browser via HTML5 Canvas and Web Crypto API.
- **6 Inspection Modes:**
  - **Original:** Unmodified image with zoom/pan.
  - **ELA:** Configurable JPEG re-compression quality (`50–98%`) and amplification gain (`2–40×`).
  - **2D FFT:** Iterative Cooley-Tukey Radix-2 2D FFT (`256×256` or `512×512`) with Hann windowing, `fftshift` centered DC, gamma contrast slider, and high-frequency energy metric.
  - **Noise Residual:** Separable box-blur high-pass extractor (`orig - blur(orig)`) to expose grain mismatches and smooth splices.
  - **Wipe Compare:** Draggable split-screen divider comparing **Primary vs. Reference** (or **Original vs. ELA** when no reference is loaded).
  - **Diff Heatmap:** Per-pixel difference map with **PSNR (dB)**, **SSIM**, **MSE**, and **% changed pixels**.
- **Colormaps:** Instant switch between **Emerald**, **Mono**, and **Thermal**.
- **Metadata & Integrity Inspector:** Binary JPEG **EXIF** parser (IFD0/ExifIFD), **PNG** chunk parser (`IHDR`, `tEXt`, `tIME`, `iCCP`), **SHA-256** digest, luminance histogram, and integrity flags.
- **Built-in Real Photo Sample Pair:** Opens immediately on a real landscape photograph (`highlands_original.jpg` + `highlands_tampered.jpg`) with a copy-move cloned peak, blurred road patch, JPEG double-compression mismatch (Q68→Q96), and stamped timestamp overlay.
- **Export PNG:** Save any analysis view directly to disk.

## Exact Tech Stack

- **Frontend:** Vanilla ES Modules, HTML5 Canvas 2D, Web Crypto API, CSS Grid (bundled with **Vite 6**)
- **Standalone Wrapper:** Python stdlib `http.server` + **PyInstaller** (`5.7 MB` single-file EXE)
- **Total Web Bundle:** ~`35 KB` raw (~`12 KB` gzipped)

## Prerequisites & Installation

```powershell
git clone https://github.com/prioraj/imglens.git
cd imglens
npm install
npm run dev
```

### Production Build & Standalone Windows EXE

```powershell
npm run build
.\scripts\build_exe.ps1
```

## How to Use

1. Launch **ImgLens** — it opens on the built-in tampered demo pair so you can inspect **ELA**, **FFT**, **Noise**, **Wipe**, and **Diff** right away.
2. Drag and drop your **Primary Image** (and optionally a second **Reference Image**) onto the canvas, or use the **Input Files** buttons in the right sidebar.
3. Adjust mode parameters (**JPEG Quality**, **Amplification**, **FFT Resolution**, **Blur Radius**, **Colormap**), use **wheel zoom / drag pan / double-click reset**, and click **Export PNG** to save any view.

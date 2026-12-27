"""Generate assets/icon.png and assets/icon.ico for ImgLens."""

from pathlib import Path
from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parent.parent / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)


def render(size: int = 512) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    p = int(size * 0.05)
    d.rounded_rectangle(
        [p, p, size - p, size - p],
        radius=int(size * 0.19),
        fill=(9, 9, 9, 255),
        outline=(44, 44, 44, 255),
        width=max(2, int(size * 0.03)),
    )

    # Corner surgical green ticks
    g = (0, 255, 102, 255)
    tw = max(2, int(size * 0.028))
    m = int(size * 0.17)
    ln = int(size * 0.11)
    for (x, y, dx, dy) in [
        (m, m, 1, 1),
        (size - m, m, -1, 1),
        (size - m, size - m, -1, -1),
        (m, size - m, 1, -1),
    ]:
        d.line([(x, y), (x + dx * ln, y)], fill=g, width=tw)
        d.line([(x, y), (x, y + dy * ln)], fill=g, width=tw)

    # Outer lens ring
    cx, cy = size // 2, size // 2
    r = int(size * 0.22)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(245, 245, 245, 255), width=max(2, int(size * 0.04)))

    # Crosshair lines
    cw = max(2, int(size * 0.024))
    gray = (158, 158, 158, 255)
    o = int(size * 0.30)
    i = int(size * 0.14)
    d.line([(cx, cy - o), (cx, cy - i)], fill=gray, width=cw)
    d.line([(cx, cy + i), (cx, cy + o)], fill=gray, width=cw)
    d.line([(cx - o, cy), (cx - i, cy)], fill=gray, width=cw)
    d.line([(cx + i, cy), (cx + o, cy)], fill=gray, width=cw)

    # Green focal dot
    fr = int(size * 0.048)
    d.ellipse([cx - fr, cy - fr, cx + fr, cy + fr], fill=g)
    return img


def main() -> None:
    hi = render(512)
    hi.resize((256, 256), Image.Resampling.LANCZOS).save(ASSETS / "icon.png", "PNG")
    hi.save(
        ASSETS / "icon.ico",
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
    )
    print("Generated ImgLens icons.")


if __name__ == "__main__":
    main()

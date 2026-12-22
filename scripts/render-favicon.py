"""Rasterize the Resume AI logo into favicon.ico (16, 32, 48)."""

from __future__ import annotations

import struct
import subprocess
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
LOGO = PUBLIC / "logo.svg"
BACKGROUND = (246, 250, 245)
SIZES = (16, 32, 48)
CHROME = Path("/usr/bin/google-chrome")


def raster_logo(size: int, work: Path) -> Image.Image:
    html = work / f"favicon-{size}.html"
    png = work / f"favicon-{size}.png"
    pad = max(1, round(size * 0.06))
    html.write_text(
        f"""<!doctype html>
<html><head><meta charset="utf-8"><style>
html,body{{margin:0;width:{size}px;height:{size}px;background:#f6faf5;overflow:hidden}}
img{{display:block;width:{size - pad * 2}px;height:{size - pad * 2}px;margin:{pad}px}}
</style></head><body><img src="{LOGO.as_uri()}" alt=""></body></html>
""",
        encoding="utf8",
    )
    subprocess.run(
        [
            str(CHROME),
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--window-size={size},{size}",
            f"--screenshot={png}",
            html.as_uri(),
        ],
        check=True,
        capture_output=True,
    )
    image = Image.open(png).convert("RGB")
    if image.size != (size, size):
        image = image.crop((0, 0, size, size))
    return image


def png_bytes(image: Image.Image) -> bytes:
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def write_ico(path: Path, images: list[Image.Image]) -> None:
    payloads = [png_bytes(image) for image in images]
    count = len(images)
    offset = 6 + 16 * count
    entries = bytearray()
    body = bytearray()
    for image, payload in zip(images, payloads, strict=True):
        width, height = image.size
        entries.extend(
            struct.pack(
                "<BBBBHHII",
                0 if width >= 256 else width,
                0 if height >= 256 else height,
                0,
                0,
                1,
                32,
                len(payload),
                offset,
            )
        )
        body.extend(payload)
        offset += len(payload)
    path.write_bytes(struct.pack("<HHH", 0, 1, count) + entries + body)


def main() -> None:
    work = Path("/tmp/resume-ai-favicon")
    work.mkdir(exist_ok=True)
    images = [raster_logo(size, work) for size in SIZES]
    write_ico(PUBLIC / "favicon.ico", images)
    print(f"Wrote {PUBLIC / 'favicon.ico'} with sizes {', '.join(str(size) for size in SIZES)}")


if __name__ == "__main__":
    main()

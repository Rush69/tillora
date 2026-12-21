#!/usr/bin/env python3
"""Buat ikon launcher PWA Tillora dari brand/logo-t.png.

Ikon any memakai logo lebih besar; maskable menyisakan safe-zone
supaya logo T tidak kepotong mask lingkaran/squircle launcher.
Nama launcher dibaca dari manifest short_name: Tillora.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "brand" / "logo-t.png"
OUT = ROOT / "public" / "assets" / "icons"
BACKGROUND = (244, 243, 239, 255)  # #F4F3EF


def make_icon(logo, name, size, scale):
    canvas = Image.new("RGBA", (size, size), BACKGROUND)
    width = round(size * scale)
    height = round(width * logo.height / logo.width)
    if height > size * scale:
        height = round(size * scale)
        width = round(height * logo.width / logo.height)
    resized = logo.resize((width, height), Image.Resampling.LANCZOS)
    canvas.alpha_composite(resized, ((size - width) // 2, (size - height) // 2))
    canvas.convert("RGB").save(OUT / name, optimize=True)
    print(f"{name}: {size}x{size}, logo {width}x{height}")


def main():
    source = Image.open(SOURCE).convert("RGBA")
    logo = source.crop(source.getbbox())
    OUT.mkdir(parents=True, exist_ok=True)
    make_icon(logo, "icon-192.png", 192, 0.78)
    make_icon(logo, "icon-512.png", 512, 0.78)
    make_icon(logo, "maskable-192.png", 192, 0.64)
    make_icon(logo, "maskable-512.png", 512, 0.64)
    make_icon(logo, "apple-touch-icon.png", 180, 0.76)


if __name__ == "__main__":
    main()

"""Erzeugt App-Icons und iPhone-Startbilder im Handheld-Design (Farbkombi Mitternacht).

Aufruf:  python tools/make_icons.py <Pfad zu Gabarito[wght].ttf>
Die TTF gibt es unter github.com/google/fonts (ofl/gabarito). Sie wird nur
zum Zeichnen gebraucht und liegt nicht im Repo.
Gibt am Ende die <link>-Tags fuer die Startbilder aus (fuer index.html).
"""
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT_PATH = sys.argv[1]

# Farben wie in style.css. Bei einer anderen Farbkombi hier mit anpassen.
BG = "#232b4d"
FRAME = "#161c36"
MUTED = "#c0c9ea"
LCD = "#8fd8e8"
LCD_INK = "#0c2530"

# Gesicht mit Maske, wie MASKED_FACE in src/pixels.js.
FACE = [
    ".######.",
    "########",
    "#..##..#",
    "#.####.#",
    "########",
    "########",
    "##....##",
    ".######.",
]

# iPhone-Bildschirme: (Breite, Hoehe) in CSS-Pixeln und Pixeldichte.
DEVICES = [
    (440, 956, 3),  # 16 Pro Max, 17 Pro Max
    (402, 874, 3),  # 16 Pro, 17, 17 Pro
    (420, 912, 3),  # Air
    (430, 932, 3),  # 14 Pro Max, 15 Plus/Pro Max, 16 Plus
    (393, 852, 3),  # 14 Pro, 15, 15 Pro, 16
    (428, 926, 3),  # 12/13 Pro Max, 14 Plus
    (390, 844, 3),  # 12, 13, 14
    (375, 812, 3),  # X, XS, 11 Pro, 12/13 mini (skaliert)
    (360, 780, 3),  # 12/13 mini
    (414, 896, 3),  # XS Max, 11 Pro Max
    (414, 896, 2),  # XR, 11
    (375, 667, 2),  # SE, 8
]


def font(size, weight):
    f = ImageFont.truetype(FONT_PATH, size)
    f.set_variation_by_axes([weight])
    return f


def draw_face(draw, center_x, center_y, pixel):
    """Zeichnet das Gesicht mittig. pixel = Kantenlaenge eines Pixels, immer ganzzahlig."""
    left = round(center_x - 4 * pixel)
    top = round(center_y - 4 * pixel)
    for y, row in enumerate(FACE):
        for x, cell in enumerate(row):
            if cell == "#":
                x0, y0 = left + x * pixel, top + y * pixel
                draw.rectangle((x0, y0, x0 + pixel - 1, y0 + pixel - 1), fill=LCD_INK)


def make_icon(size, padding=0.0):
    """Das Display fuellt das ganze Icon. padding = Sicherheitsrand fuer maskable."""
    img = Image.new("RGB", (size, size), LCD)
    pixel = int(size * (1 - 2 * padding) * 0.68 / 8)
    draw_face(ImageDraw.Draw(img), size / 2, size / 2, pixel)
    return img


def make_splash(width, height):
    """Gehaeuse mit Display in der Mitte, darin Gesicht und Name."""
    img = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(img)
    unit = width / 375  # ein CSS-Pixel auf einem 375 px breiten Handy
    cx, cy = width / 2, height / 2

    half_w, half_h = 130 * unit, 118 * unit
    border = 8 * unit
    box = (cx - half_w, cy - half_h, cx + half_w, cy + half_h)
    draw.rounded_rectangle(box, radius=14 * unit, fill=FRAME)
    inner = (box[0] + border, box[1] + border, box[2] - border, box[3] - border)
    draw.rounded_rectangle(inner, radius=6 * unit, fill=LCD)

    draw_face(draw, cx, cy - 32 * unit, round(13 * unit))
    draw.text((cx, cy + 82 * unit), "Imposter", font=font(round(48 * unit), 900),
              fill=LCD_INK, anchor="ms")
    draw.text((cx, cy + 152 * unit), "Ein Wort. Einer weiß es nicht.",
              font=font(round(17 * unit), 400), fill=MUTED, anchor="ms")
    return img


def main():
    icons = ROOT / "icons"
    splash = ROOT / "splash"
    icons.mkdir(exist_ok=True)
    splash.mkdir(exist_ok=True)

    make_icon(180).save(icons / "apple-touch-icon.png", optimize=True)
    make_icon(192).save(icons / "icon-192.png", optimize=True)
    make_icon(512).save(icons / "icon-512.png", optimize=True)
    make_icon(512, padding=0.1).save(icons / "icon-maskable-512.png", optimize=True)

    links = []
    for w, h, dpr in DEVICES:
        name = f"splash-{w * dpr}x{h * dpr}.png"
        make_splash(w * dpr, h * dpr).save(splash / name, optimize=True)
        media = (f"(device-width: {w}px) and (device-height: {h}px) and "
                 f"(-webkit-device-pixel-ratio: {dpr}) and (orientation: portrait)")
        links.append(f'  <link rel="apple-touch-startup-image" media="{media}" href="splash/{name}">')

    print("\n".join(links))


if __name__ == "__main__":
    main()

# Draws the EV Trip launcher icons and splash screens into android/app/src/main/res.
# Run from android-app/:  python3 make-icons.py
import glob, os
from PIL import Image, ImageDraw

RES = os.path.join(os.path.dirname(__file__), 'android', 'app', 'src', 'main', 'res')
BG = (16, 24, 40)
GREEN = (28, 120, 90)
BOLT = [(290, 86), (150, 290), (248, 290), (214, 426), (362, 210), (262, 210)]  # on a 512 grid


def draw_mark(d, cx, cy, scale):
    """Green circle with a white bolt, centred at (cx, cy); scale = px per 512-grid unit."""
    r = 200 * scale
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=GREEN)
    d.polygon([(cx + (x - 256) * scale, cy + (y - 256) * scale) for x, y in BOLT], fill=(255, 255, 255))


DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, f in DENS.items():
    folder = os.path.join(RES, f'mipmap-{name}')
    # Legacy square + round icons (48 dp)
    s = round(48 * f)
    sq = Image.new('RGBA', (s, s), BG + (255,)); draw_mark(ImageDraw.Draw(sq), s / 2, s / 2, s / 512 * 1.1)
    sq.save(os.path.join(folder, 'ic_launcher.png'))
    rd = Image.new('RGBA', (s, s), (0, 0, 0, 0)); dd = ImageDraw.Draw(rd)
    dd.ellipse([0, 0, s - 1, s - 1], fill=BG + (255,)); draw_mark(dd, s / 2, s / 2, s / 512 * 1.0)
    rd.save(os.path.join(folder, 'ic_launcher_round.png'))
    # Adaptive foreground (108 dp canvas, keep the mark inside the 66 dp safe zone)
    s = round(108 * f)
    fg = Image.new('RGBA', (s, s), (0, 0, 0, 0)); draw_mark(ImageDraw.Draw(fg), s / 2, s / 2, (66 * f) / 512 * 1.15)
    fg.save(os.path.join(folder, 'ic_launcher_foreground.png'))

with open(os.path.join(RES, 'values', 'ic_launcher_background.xml'), 'w') as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#101828</color>\n</resources>\n')

# Splash screens: dark background with the mark, same sizes as the files Capacitor generated.
for p in glob.glob(os.path.join(RES, 'drawable*', 'splash.png')):
    w, h = Image.open(p).size
    im = Image.new('RGB', (w, h), BG)
    draw_mark(ImageDraw.Draw(im), w / 2, h / 2, min(w, h) * 0.35 / 512)
    im.save(p)
print('icons and splash screens written')

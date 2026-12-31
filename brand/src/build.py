"""Chalkhouse brand build: the "Door ball" mark, the wordmark (mark as the "o"), and every export.
Run from the repo root:  python brand/src/build.py
Needs fontTools, Pillow and Chrome (path in CHROME). Dela Gothic One is OFL (brand/src/OFL.txt)."""
import os, subprocess, sys, tempfile
from math import sqrt
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); BRAND = os.path.dirname(HERE); ROOT = os.path.dirname(BRAND)
WEB = os.path.join(ROOT, "web"); PUB = os.path.join(WEB, "public", "brand"); APP = os.path.join(WEB, "src", "app")
EXPORT = os.path.join(BRAND, "export")
CHROME = os.environ.get("CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
RED, INK, PAPER = "#FF5A43", "#141416", "#F5F5F6"

def mark(R=112, cy=132, floor=216, dh=50, br=40, top=84, cx=128):
    """A ball standing on the floor with an arched doorway cut out, and the cue ball in the door."""
    hw = sqrt(R * R - (floor - cy) ** 2); a = top + dh; f = lambda v: f"{v:.2f}".rstrip("0").rstrip(".")
    shell = (f"M{f(cx-hw)} {floor}A{R} {R} 0 1 1 {f(cx+hw)} {floor}H{f(cx+dh)}V{f(a)}A{dh} {dh} 0 0 0 {f(cx-dh)} {f(a)}V{floor}Z")
    y = floor - br
    ball = f"M{f(cx-br)} {f(y)}a{br} {br} 0 1 0 {2*br} 0a{br} {br} 0 1 0 {-2*br} 0Z"
    return shell, ball

SHELL, BALL = mark()
SHELL_S, BALL_S = mark(R=116, cy=130, floor=220, dh=56, br=40, top=76)  # small cut: more air around the ball

font = TTFont(os.path.join(HERE, "dela.ttf")); gs = font.getGlyphSet(); cmap = font.getBestCmap()
def wordmark():
    """Letters on a baseline at y=216, x-height matched so the mark replaces the "o"."""
    def bounds(ch):
        b = BoundsPen(gs); gs[cmap[ord(ch)]].draw(b); return b.bounds
    xh = bounds("x")[3]; s = 0.17
    letters, x = [], 0.0
    gap = 12.0
    shell = ball = None
    for ch in "Chalkhouse":
        x0, y0, x1, y1 = bounds(ch)
        if ch == "o":
            h = (xh + 24) * s; k = h / (216 - 20); w = 224 * k
            shell = (x - 16 * k, 216 - 216 * k, k); x += w + gap; continue
        p = SVGPathPen(gs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
        gs[cmap[ord(ch)]].draw(TransformPen(p, (s, 0, 0, -s, x - x0 * s, 216)))
        letters.append(p.getCommands()); x += (x1 - x0) * s + gap
    asc = bounds("h")[3] * s
    return "".join(letters), shell, x - gap, 216 - asc

WORD, (OX, OY, OK), WW, WTOP = wordmark()
PAD = 6
WVB = f"{-PAD} {WTOP-PAD:.1f} {WW+2*PAD:.1f} {216-WTOP+2*PAD+4:.1f}"

def svg(vb, body, title="Chalkhouse"):
    w, h = vb.split()[2:]
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{w}" height="{h}" role="img" aria-label="{title}">{body}</svg>\n'
def sym(c, b, small=False): return f'<path fill="{c}" d="{SHELL_S if small else SHELL}"/><path fill="{b}" d="{BALL_S if small else BALL}"/>'
def lock(word, shell, ball): return f'<path fill="{word}" d="{WORD}"/><g transform="translate({OX:.2f} {OY:.2f}) scale({OK:.4f})">{sym(shell, ball)}</g>'
def write(path, s):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f: f.write(s)

SVB = "0 0 256 256"
files = {
    "chalkhouse-symbol": svg(SVB, sym(RED, INK)), "chalkhouse-symbol-dark": svg(SVB, sym(RED, PAPER)),
    "chalkhouse-symbol-ink": svg(SVB, sym(INK, PAPER)), "chalkhouse-symbol-black": svg(SVB, sym("#000", "#000")),
    "chalkhouse-symbol-white": svg(SVB, sym("#fff", "#fff")), "chalkhouse-symbol-small": svg(SVB, sym(RED, PAPER, True)),
    "chalkhouse-wordmark-dark": svg(WVB, lock(PAPER, RED, PAPER)), "chalkhouse-wordmark-light": svg(WVB, lock(INK, "#D2301A", INK)),
    "chalkhouse-wordmark-red": svg(WVB, lock(INK, INK, PAPER)), "chalkhouse-wordmark-black": svg(WVB, lock("#000", "#000", "#000")),
    "chalkhouse-wordmark-white": svg(WVB, lock("#fff", "#fff", "#fff")),
}
for n, s in files.items(): write(os.path.join(BRAND, n + ".svg"), s)
def tile(k, r, small=False):  # icon: black tile, red ball
    o = (256 - 256 * k) / 2
    return svg(SVB, f'<rect width="256" height="256" rx="{r}" fill="{INK}"/><g transform="translate({o} {o}) scale({k})">{sym(RED, PAPER, small)}</g>')
icon, fav, maskable, square = tile(.76, 58), tile(.9, 58, True), tile(.6, 0), tile(.72, 0)
write(os.path.join(BRAND, "chalkhouse-icon.svg"), icon); write(os.path.join(PUB, "chalkhouse-icon.svg"), icon)
write(os.path.join(APP, "icon.svg"), fav); write(os.path.join(EXPORT, "favicon.svg"), fav)

def png(s, size, out):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with tempfile.TemporaryDirectory() as d:
        big = os.path.join(d, "o.png"); h = os.path.join(d, "a.html")
        write(h, f'<body style="margin:0">{s.replace("<svg ", "<svg style=\"display:block;width:1024px;height:1024px\" ", 1)}')
        subprocess.run([CHROME, "--headless=new", "--hide-scrollbars", "--default-background-color=00000000", f"--user-data-dir={d}/p",
                        "--window-size=1024,1024", f"--screenshot={big}", "file:///" + h.replace("\\", "/")], check=True, capture_output=True)
        im = Image.open(big).convert("RGBA").crop((0, 0, 1024, 1024)); im.resize((size, size), Image.LANCZOS).save(out, optimize=True); return im
p = lambda *a: os.path.join(*a)
im = png(icon, 512, p(EXPORT, "icon-512.png")); im.resize((192, 192), Image.LANCZOS).save(p(EXPORT, "icon-192.png"))
png(maskable, 512, p(EXPORT, "maskable-512.png")); png(square, 180, p(EXPORT, "apple-icon-180.png"))
f = png(fav, 48, p(EXPORT, "favicon-48.png"))
f.resize((256, 256), Image.LANCZOS).save(p(EXPORT, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
import shutil
for n in ("icon-192.png", "icon-512.png", "maskable-512.png"): shutil.copy(p(EXPORT, n), p(PUB, n))
shutil.copy(p(EXPORT, "favicon.ico"), p(APP, "favicon.ico")); shutil.copy(p(EXPORT, "apple-icon-180.png"), p(APP, "apple-icon.png"))

write(p(WEB, "src", "ui", "logoPaths.ts"), f"""// Generated by brand/src/build.py. Do not edit by hand.
export const MARK_SHELL = '{SHELL}';
export const MARK_BALL = '{BALL}';
export const WORD = '{WORD}';
export const WORD_VIEWBOX = '{WVB}';
export const WORD_O = 'translate({OX:.2f} {OY:.2f}) scale({OK:.4f})';
""")
print("wordmark", WVB)

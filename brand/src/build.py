"""Build Chalkhouse logo concepts and finals as clean SVG.

Wordmark: outlines of Big Shoulders Display (OFL, see OFL.txt) at wght 800, set with custom
tracking, converted to paths. Marks: hand-built geometry on a 256 grid (unit 8).

Run:  python build.py
"""
import math, os
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.abspath(__file__))
BRAND = os.path.dirname(HERE)
CON = os.path.join(BRAND, "concepts")

INK = "#071A33"; CLOTH = "#1D4E8F"; DEEP = "#0F2D57"; CHALK = "#9CC3EE"
BRASS = "#C9A04E"; IVORY = "#F3EEE2"; WALNUT = "#4A2E1C"

def f(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s == "-0" else s

# ---------------------------------------------------------------- wordmark
_font = None
def font():
    global _font
    if _font is None:
        ft = TTFont(os.path.join(HERE, "bsd.ttf"))
        _font = instancer.instantiateVariableFont(ft, {"wght": 800})
    return _font

def wordmark(text="CHALKHOUSE", cap=100.0, track=0.06, x0=0.0, baseline=0.0):
    """Return (path_d, width). Cap height = `cap` units; track in em fractions of cap."""
    ft = font()
    gs = ft.getGlyphSet(); cmap = ft.getBestCmap(); hmtx = ft["hmtx"]
    capH = ft["OS/2"].sCapHeight
    s = cap / capH
    x = x0; parts = []
    names = [cmap[ord(c)] for c in text]
    for i, n in enumerate(names):
        pen = SVGPathPen(gs, ntos=f)
        tp = TransformPen(pen, (s, 0, 0, -s, x, baseline))
        gs[n].draw(tp)
        parts.append(pen.getCommands())
        adv = hmtx[n][0] * s
        x += adv + (track * cap if i < len(names) - 1 else 0)
    # trim right side bearing of last glyph
    last = names[-1]
    rsb = (hmtx[last][0] - (gs[last].width if False else 0))
    return " ".join(parts), x - x0

# ---------------------------------------------------------------- geometry helpers
def circle(cx, cy, r, cw=True):
    sw = 1 if cw else 0
    return (f"M{f(cx - r)} {f(cy)}A{f(r)} {f(r)} 0 1 {sw} {f(cx + r)} {f(cy)}"
            f"A{f(r)} {f(r)} 0 1 {sw} {f(cx - r)} {f(cy)}Z")

def pt(cx, cy, r, deg):
    a = math.radians(deg)
    return cx + r * math.cos(a), cy - r * math.sin(a)  # y up angles

def svg(view_w, view_h, body, title="Chalkhouse logo"):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {f(view_w)} {f(view_h)}" '
            f'width="{f(view_w)}" height="{f(view_h)}" role="img" aria-labelledby="title">'
            f'<title id="title">{title}</title>{body}</svg>\n')

def write(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(content)

# ---------------------------------------------------------------- concept A: Pocket C
def mark_pocket(ink=INK, ball=None):
    """Concept A, v2 "Rail C": a heavy ring (the cushion rail) read as a C; the missing
    piece of the ring at 45 degrees is the ball itself, sitting on the rail at the pocket.
    Ring R 100 / r 56 (rail 44); ball r 30 centred on the rail's mid radius; 10-unit gaps."""
    cx = cy = 128; R = 100; r = 56; mid = (R + r) / 2; br = 30; gap = 10
    # half-angle of the cut so the ring ends clear the ball by `gap` at mid radius
    half = math.degrees((br + gap) / mid) + 4
    c = 45
    p1 = pt(cx, cy, R, c + half); p2 = pt(cx, cy, R, c - half)
    q1 = pt(cx, cy, r, c + half); q2 = pt(cx, cy, r, c - half)
    ring = (f"M{f(p1[0])} {f(p1[1])}A{R} {R} 0 1 0 {f(p2[0])} {f(p2[1])}"
            f"L{f(q2[0])} {f(q2[1])}A{r} {r} 0 1 1 {f(q1[0])} {f(q1[1])}Z")
    bx, by = pt(cx, cy, mid, c)
    b = circle(bx, by, br)
    return f'<path fill="{ink}" d="{ring}"/><path fill="{ball or ink}" d="{b}"/>'

# ---------------------------------------------------------------- concept B: Chalk cube
def mark_cube(top=INK, left=INK, right=INK, gap=8):
    """Isometric chalk cube, edge 112, with the cue-tip scoop as an elliptical hollow
    in the top face. Faces are separated by `gap` so it reads in one colour."""
    cx, cy = 128, 128; e = 108
    dx = e * math.cos(math.radians(30)); dy = e * 0.5
    T = (cx, cy - e); L = (cx - dx, cy - dy); Rr = (cx + dx, cy - dy)
    C = (cx, cy); BL = (cx - dx, cy + dy); BR = (cx + dx, cy + dy); B = (cx, cy + e)
    g = gap / 2
    def poly(pts):
        return "M" + "L".join(f"{f(x)} {f(y)}" for x, y in pts) + "Z"
    top_face = poly([(T[0], T[1]), (Rr[0], Rr[1]), (C[0], C[1] ), (L[0], L[1])])
    # shift faces apart along their normals
    lf = poly([(L[0], L[1] + g * 2), (C[0] - g, C[1] + g * 1.2), (B[0] - g, B[1]), (BL[0], BL[1])])
    rf = poly([(C[0] + g, C[1] + g * 1.2), (Rr[0], Rr[1] + g * 2), (BR[0], BR[1]), (B[0] + g, B[1])])
    # scoop: ellipse in the top face (iso circle => ellipse rx = r*1.2247.., ry = r*0.7071)
    rr = 26; ex, ey = cx, cy - e / 2
    rx = rr * math.sqrt(1.5); ry = rr * math.sqrt(0.5)
    scoop = (f"M{f(ex - rx)} {f(ey)}A{f(rx)} {f(ry)} 0 1 0 {f(ex + rx)} {f(ey)}"
             f"A{f(rx)} {f(ry)} 0 1 0 {f(ex - rx)} {f(ey)}Z")
    return (f'<path fill="{top}" fill-rule="evenodd" d="{top_face}{scoop}"/>'
            f'<path fill="{left}" d="{lf}"/><path fill="{right}" d="{rf}"/>')

# ---------------------------------------------------------------- concept C: House rack
def mark_house(ink=INK):
    """A gable house (pentagon, 60-degree roof) holding three racked balls as
    negative space: friends under one roof, the start of every game."""
    # house: base 208 wide, walls from y=232 up to y=128, roof apex
    x0, x1 = 28, 228; yb = 210; yw = 106
    apex_y = yw - (x1 - x0) / 2 * math.tan(math.radians(30))
    house = f"M{x0} {yb}L{x0} {yw}L128 {f(apex_y)}L{x1} {yw}L{x1} {yb}Z"
    r = 26; gap = 6
    d = 2 * r + gap
    by = 170
    balls = [(128 - d / 2, by), (128 + d / 2, by), (128, by - d * math.sqrt(3) / 2)]
    holes = "".join(circle(x, y, r, cw=False) for x, y in balls)
    return f'<path fill="{ink}" fill-rule="evenodd" d="{house}{holes}"/>'

# ---------------------------------------------------------------- lockups
def lockup(mark_body, word_fill, mark_size=256, cap=104, gap_units=40, word=None):
    wd, ww = word or wordmark(cap=cap)
    # wordmark baseline so caps are optically centred on the mark
    base = mark_size / 2 + cap / 2
    wx = mark_size + gap_units
    wd2, ww = wordmark(cap=cap, x0=wx, baseline=base)
    W = wx + ww + 8
    body = (f'<g id="symbol">{mark_body}</g>'
            f'<g id="wordmark"><path fill="{word_fill}" d="{wd2}"/></g>')
    return W, mark_size, body

def main():
    concepts = {
        "a-pocket": mark_pocket(),
        "b-cube": mark_cube(),
        "c-house": mark_house(),
    }
    for name, body in concepts.items():
        write(os.path.join(CON, f"{name}-symbol.svg"), svg(256, 256, body, f"Chalkhouse concept {name}"))
        W, H, lb = lockup(body, INK)
        write(os.path.join(CON, f"{name}-lockup.svg"), svg(W, H, lb, f"Chalkhouse concept {name} lockup"))
    # colour hints
    write(os.path.join(CON, "a-pocket-color.svg"), svg(256, 256, mark_pocket(BRASS, IVORY)))
    write(os.path.join(CON, "b-cube-color.svg"), svg(256, 256, mark_cube(IVORY, CHALK, CLOTH)))
    write(os.path.join(CON, "c-house-color.svg"), svg(256, 256, mark_house(BRASS)))

if __name__ == "__main__":
    main()

# ---------------------------------------------------------------- finals (House rack)
def house_d(small=False):
    body = mark_house("X")
    return body.split(' d="')[1].split('"')[0]

def house_small_d():
    """Small-size cut: bigger balls, wider gaps, tighter crop, for 16-32 px."""
    x0, x1 = 20, 236; yb = 220; yw = 112
    apex_y = yw - (x1 - x0) / 2 * math.tan(math.radians(30))
    house = f"M{x0} {yb}L{x0} {yw}L128 {f(apex_y)}L{x1} {yw}L{x1} {yb}Z"
    r = 32; gap = 12; d = 2 * r + gap; by = 176
    balls = [(128 - d / 2, by), (128 + d / 2, by), (128, by - d * math.sqrt(3) / 2)]
    # nudge the top ball's clearance from the roof: keep >= 12
    return house + "".join(circle(x, y, r, cw=False) for x, y in balls)

TONES = {
    "dark": (BRASS, IVORY),     # on dark backgrounds
    "light": (CLOTH, INK),      # on light backgrounds
    "black": ("#000000", "#000000"),
    "white": ("#FFFFFF", "#FFFFFF"),
    "brass": (BRASS, BRASS),
}

def finals():
    md = house_d()
    # mark bbox: x 28..228, y ~48.3..210 -> crop lockups to y 40..218
    CAP = 104; GAP = 40
    base = 128 + CAP / 2
    wx = 228 + GAP
    wd, ww = wordmark(cap=CAP, x0=wx, baseline=base)
    LX, LY, LW, LH = 20, 40, wx + ww + 8 - 20, 178
    for tone, (mc, wc) in TONES.items():
        body = (f'<g id="symbol"><path fill="{mc}" fill-rule="evenodd" d="{md}"/></g>'
                f'<g id="wordmark"><path fill="{wc}" d="{wd}"/></g>')
        s = svg(LW, LH, body, "Chalkhouse").replace(
            f'viewBox="0 0 {f(LW)} {f(LH)}"', f'viewBox="{LX} {LY} {f(LW)} {f(LH)}"')
        write(os.path.join(BRAND, f"chalkhouse-lockup-{tone}.svg"), s)
        write(os.path.join(BRAND, f"chalkhouse-symbol-{tone}.svg"),
              svg(256, 256, f'<path fill="{mc}" fill-rule="evenodd" d="{md}"/>', "Chalkhouse"))
    write(os.path.join(BRAND, "chalkhouse-wordmark-dark.svg"),
          svg(ww + 8, 128, f'<path fill="{IVORY}" d="{wordmark(cap=CAP, x0=4, baseline=116)[0]}"/>', "Chalkhouse"))
    write(os.path.join(BRAND, "chalkhouse-symbol.svg"),
          svg(256, 256, f'<path fill="{BRASS}" fill-rule="evenodd" d="{md}"/>', "Chalkhouse"))
    sd = house_small_d()
    write(os.path.join(BRAND, "chalkhouse-symbol-small.svg"),
          svg(256, 256, f'<path fill="{BRASS}" fill-rule="evenodd" d="{sd}"/>', "Chalkhouse"))
    # favicon for Next app dir: brass house on deep cloth rounded tile
    icon = (f'<rect width="256" height="256" rx="56" fill="{DEEP}"/>'
            f'<g transform="translate(128 128) scale(0.86) translate(-128 -135)">'
            f'<path fill="{BRASS}" fill-rule="evenodd" d="{sd}"/></g>')
    write(os.path.join(BRAND, "chalkhouse-icon.svg"), svg(256, 256, icon, "Chalkhouse"))
    # React component
    tsx = TSX.replace("__MARK__", md).replace("__WORD__", wd).replace(
        "__LVB__", f"{LX} {LY} {f(LW)} {f(LH)}").replace("__LW__", f(LW)).replace("__LH__", f(LH))
    write(os.path.join(BRAND, "..", "web", "src", "ui", "Logo.tsx"), tsx)

TSX = '''// Chalkhouse logo: the "House rack" mark (three racked balls under one roof) and the
// wordmark outlined from Big Shoulders Display 800 (OFL). Generated by brand/src/build.py.
import type { CSSProperties } from 'react';

const MARK_D = '__MARK__';
const WORD_D = '__WORD__';

const TONES = {
  onDark: { mark: '#C9A04E', word: '#F3EEE2' },
  onLight: { mark: '#1D4E8F', word: '#071A33' },
  mono: { mark: 'currentColor', word: 'currentColor' },
} as const;

export type LogoProps = {
  variant?: 'lockup' | 'mark';
  tone?: 'onDark' | 'onLight' | 'mono';
  height?: number;
  className?: string;
  title?: string;
  style?: CSSProperties;
};

export function Logo({
  variant = 'lockup',
  tone = 'onDark',
  height = 32,
  className,
  title = 'Chalkhouse',
  style,
}: LogoProps) {
  const c = TONES[tone];
  if (variant === 'mark') {
    // crop of the 256 grid around the house (x 20..236, y 40..218)
    const vb = '20 33 216 192';
    const width = (height * 216) / 192;
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={vb}
        width={width}
        height={height}
        role="img"
        aria-label={title}
        className={className}
        style={style}
      >
        <path fill={c.mark} fillRule="evenodd" d={MARK_D} />
      </svg>
    );
  }
  const width = (height * __LW__) / __LH__;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="__LVB__"
      width={width}
      height={height}
      role="img"
      aria-label={title}
      className={className}
      style={style}
    >
      <path fill={c.mark} fillRule="evenodd" d={MARK_D} />
      <path fill={c.word} d={WORD_D} />
    </svg>
  );
}

export default Logo;
'''

if __name__ == "__main__":
    finals()

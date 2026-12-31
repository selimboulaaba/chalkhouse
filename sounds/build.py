"""Cuts the game's recorded sounds out of public-domain recordings and packs them in one file.

    python sounds/build.py [cache folder] [--sheet picture.png]

Needs numpy and ffmpeg (Pillow for --sheet). Downloads what the cache folder doesn't have.
Writes web/public/sounds/room.pack and web/src/game/systems/clips.json (where each take is).
Every source is CC0, see sounds/README.md.
"""

import io, json, subprocess, sys, urllib.request, zipfile
from pathlib import Path

import numpy as np

SR = 44100
ROOT = Path(__file__).resolve().parent.parent
# An MP3 by another name: download managers steal requests for .mp3 from the browser.
MP3 = ROOT / "web/public/sounds/room.pack"
CLIPS = ROOT / "web/src/game/systems/clips.json"

BSB = "https://bigsoundbank.com/UPLOAD/mp3/{}.mp3"
KENNEY = "https://raw.githubusercontent.com/lavenderdotpet/CC0-Public-Domain-Sounds/main/kenney_impactsounds/Audio/impact{}.ogg"
FREESOUND = "https://cdn.freesound.org/previews/{}-hq.mp3"
OGA = "https://opengameart.org/sites/default/files/{}"


def kenney(name, length, n=5):
    return [(f"k:{name}_{i:03d}", 0, length) for i in range(n)]


def at(src, length, *times):
    return [(src, t, length) for t in times]


# Group: takes of the same event, as (source, second the hit starts, length).
# b: BigSoundBank number, k: Kenney Impact Sounds, f: Freesound preview, o: OpenGameArt zip/file.
GROUPS = {
    # pool
    "ball": at("f:709/709674_14710320", 0.04, 0.51) + at("f:655/655354_13726792", 0.1, 1.532) + at("f:655/655354_13726792", 0.065, 1.714) + at("f:443/443067_8282799", 0.12, 5.08),
    "strike": at("f:655/655354_13726792", 0.11, 1.41) + at("f:732/732672_15889796", 0.15, 0.354),
    "rail": at("f:42/42364_450724", 0.2, 0.38),
    "pocket": at("f:732/732801_15555277", 1.3, 0.558) + at("f:441/441857_9109395", 0.62, 0.004),
    # what things are made of
    "bottle": at("b:0214", 0.18, 2.662, 5.592, 8.256, 11.392) + at("b:0214", 0.085, 13.96),
    "clink": at("b:1393", 0.1, 1.85) + at("b:1394", 0.3, 0.106) + at("b:1935", 0.19, 0.04, 0.254) + at("b:1936", 0.19, 0.046) + at("b:1937", 0.23, 0.056),
    "paper": at("b:1221", 0.13, 0.676, 0.828) + at("b:1223", 0.13, 0.752, 1.042) + at("b:1224", 0.12, 0.578, 1.002) + at("b:1222", 0.12, 0.724),
    "rubber": at("b:0584", 0.2, 0.108, 1.672, 3.384, 5.086, 6.75, 10.532, 12.35),
    "pebble": at("b:1022", 0.025, 0.208, 3.12) + at("b:1022", 0.035, 1.724) + at("b:1022", 0.1, 11.728),
    "board": at("f:62/62455_791247", 0.12, 4.362, 5.694, 6.858) + at("f:540/540132_10965608", 0.25, 0.368, 2.276) + at("b:0548", 0.2, 1.638, 2.68),
    "brass": at("b:1355", 0.12, 0.078) + at("b:1356", 0.25, 0.058) + at("b:1357", 0.28, 0.066) + at("b:1358", 0.17, 0.402) + at("b:1360", 0.2, 0.084),
    "stick": at("b:1488", 0.15, 0.008, 0.51, 1.512) + at("b:1489", 0.15, 0.01, 0.51),
    "plastic": at("b:0801", 0.12, 0.394) + at("b:0801", 0.2, 10.364) + at("b:0801", 0.15, 17.748) + at("b:0630", 0.15, 2.79) + at("b:0630", 0.2, 0.192) + at("b:0630", 0.065, 7.794) + at("b:2690", 0.2, 1.192),
    "book": at("b:1410", 0.3, 0.426) + at("b:1411", 0.3, 0.296) + at("b:1412", 0.3, 0.272),
    "pillow": at("f:388/388031_7280678", 0.3, 0.394) + at("f:388/388035_7280678", 0.3, 0.304) + at("f:388/388021_7280678", 0.3, 0.458) + at("f:108/108521_1338699", 0.3, 2.766),
    "crate": at("b:0516", 0.45, 0.5) + at("b:0516", 0.17, 4.344) + at("b:0516", 0.4, 12.712) + at("b:0516", 0.17, 17.314),
    # what they land on
    "wood": kenney("Wood_medium", 0.35),
    "carpet": kenney("Soft_medium", 0.3),
    "wall": at("b:0401", 0.2, 2.362, 4.336, 6.16, 7.514, 8.772),
    "metal": kenney("Metal_light", 0.4),
    "bin": at("b:1266", 0.8, 0.606, 3.662, 5.684, 8.64),
    "pot": kenney("Plate_light", 0.3),
    "body": kenney("Punch_medium", 0.3),
    # table tricks
    "smash": at("b:0148", 1.8, 0.03) + at("b:0771", 1.5, 0.204, 3.912) + at("b:0387", 1.4, 0.074),
    "spark": at("b:0134", 0.3, 2.38) + at("b:0134", 0.6, 4.084),
    "whoosh": [("b:0572", -t, 0.25) for t in (0.1, 1.15, 2.33, 3.5, 5.58, 6.56)],
    "squeeze": at("f:628/628157_13846756", 0.6, 0.894, 4.978, 9.25),
    "release": at("f:628/628157_13846756", 0.6, 2.694, 6.974, 10.948),
    "spit": at("f:364/364979_121632", 0.3, 0.99) + at("f:452/452170_6175868", 0.6, 0.176) + at("f:452/452171_6175868", 0.42, 0.108),
    "splash": at("b:1529", 1.0, 0.072) + at("b:1530", 1.0, 0.12) + at("b:1531", 0.5, 0.096),
    "fizz": at("b:0230", 1.8, 3.114),
    "squirt": at("b:3069", 0.77, 0.158),
    "spray": at("b:0043", 0.55, 0.084, 2.058, 4.222),
    "horn": at("b:1049", 1.3, 0.048),
    "toot": at("b:1048", 0.58, 0.086),
    "shutter": at("b:2821", 0.38, 0.124),
    "breaker": at("b:1092", 0.3, 0.304, 4.062),
    "step": at("o:sfx_100_v2.zip/sfx100v2_footstep_wood_03.ogg", 0.24, 0.048) + at("o:sfx_100_v2.zip/sfx100v2_footstep_wood_04.ogg", 0.3, 0.04),
    "plop": at("o:100-CC0-SFX_0.zip/plop_01.ogg", 0.25, 0.014) + at("o:100-CC0-SFX_0.zip/plop_02.ogg", 0.25, 0.106),
}

# Seconds in which these die away: crumpling goes on and on, a paper ball landing doesn't.
SHAPE = {"paper": 0.05}


def fetch(src, cache):
    kind, name = src.split(":", 1)
    path = cache / (kind + "_" + name.replace("/", "_"))
    if path.exists():
        return path
    member = None
    if kind == "o":
        name, member = name.split("/", 1)
    url = {"b": BSB, "k": KENNEY, "f": FREESOUND, "o": OGA}[kind].format(name)
    data = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=60).read()
    if member:
        data = zipfile.ZipFile(io.BytesIO(data)).read(member)
    path.write_bytes(data)
    return path


def decode(path):
    # High-passed: handling rumble only eats headroom.
    cmd = ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SR), "-af", "highpass=f=45", "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32)


def loudness(x):
    """RMS of the loudest 20 ms."""
    n = int(SR * 0.02)
    p = np.convolve(np.pad(x, (0, n)) ** 2, np.ones(n) / n, "valid")
    return float(np.sqrt(p.max()))


def cut(x, t, length):
    if t < 0:  # as it is: a whoosh has no hit to line up with
        s = int(-t * SR)
    else:  # start right before the hit
        a, b = max(0, int((t - 0.012) * SR)), int((t + 0.03) * SR)
        near = np.abs(x[a:b])
        s = max(0, a + int(np.argmax(near > near.max() * 0.06)) - int(0.001 * SR))
    y = x[s : s + int(length * SR)].copy()
    fade = max(1, int(len(y) * 0.35))
    y[-fade:] *= np.linspace(1, 0, fade) ** 2
    head = min(len(y), int((0.03 if t < 0 else 0.0008) * SR))
    y[:head] *= np.linspace(0, 1, head)
    return y


def main():
    args = sys.argv[1:]
    sheet = args.pop(args.index("--sheet") + 1) if "--sheet" in args else None
    args = [a for a in args if a != "--sheet"]
    cache = Path(args[0]) if args else ROOT / "target/sounds"
    cache.mkdir(parents=True, exist_ok=True)
    audio = {s: decode(fetch(s, cache)) for s in {c[0] for g in GROUPS.values() for c in g}}

    # An MP3 decoder may shift everything by a few milliseconds: the game looks for this pulse
    # and measures all positions from it.
    out = [np.zeros(int(0.1 * SR)), np.full(int(0.004 * SR), 0.9), np.zeros(int(0.046 * SR))]
    pos, clips, pictures = 0.15, {}, []
    for name, takes in GROUPS.items():
        ys = [cut(audio[s], t, n) for s, t, n in takes]
        if name in SHAPE:
            ys = [y * np.exp(-np.arange(len(y)) / SR / SHAPE[name]) for y in ys]
        ys = [y / loudness(y) for y in ys]  # takes of one sound are equally loud
        ys = [y * 0.9 / max(np.abs(y).max() for y in ys) for y in ys]
        clips[name] = []
        for y in ys:
            clips[name].append([round(pos, 4), round(len(y) / SR, 4)])
            gap = np.zeros(int(0.04 * SR))
            out += [y, gap]
            pos += (len(y) + len(gap)) / SR
            pictures.append((name, y))
    pcm = (np.concatenate(out) * 32767).clip(-32768, 32767).astype("<i2").tobytes()
    MP3.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-b:a", "128k", "-f", "mp3", str(MP3)], input=pcm, check=True)
    CLIPS.write_text("{\n" + ",\n".join(f'  "{k}": {json.dumps(v)}' for k, v in clips.items()) + "\n}\n", newline="\n")
    print(f"{len(pictures)} takes, {pos:.1f} s, {MP3.stat().st_size // 1024} KB")
    if sheet:
        draw(pictures, sheet)


def draw(pictures, path):
    from PIL import Image, ImageDraw

    cols, w, h = 12, 150, 110
    img = Image.new("RGB", (cols * w, -(-len(pictures) // cols) * h), "#111")
    d = ImageDraw.Draw(img)
    for i, (name, y) in enumerate(pictures):
        x0, y0 = i % cols * w, i // cols * h
        n = 512
        frames = np.lib.stride_tricks.sliding_window_view(np.pad(y, (0, n)), n)[:: max(1, len(y) // (w - 6))]
        spec = 20 * np.log10(np.abs(np.fft.rfft(frames * np.hanning(n), axis=1)) + 1e-6)
        rows = (np.geomspace(1, n // 2, 62)).astype(int)
        s = ((spec[:, rows].T[::-1] - spec.max() + 70) / 70 * 255).clip(0, 255).astype(np.uint8)
        img.paste(Image.fromarray(s).resize((w - 6, 62)), (x0, y0 + 12))
        env = np.abs(y[: len(y) // (w - 6) * (w - 6)]).reshape(w - 6, -1).max(1)
        for k, v in enumerate(env):
            d.line([(x0 + k, y0 + 106), (x0 + k, y0 + 106 - v * 30)], fill="#ff5a43")
        d.text((x0, y0), f"{name} {len(y) / SR:.2f}", fill="white")
    img.save(path)


main()

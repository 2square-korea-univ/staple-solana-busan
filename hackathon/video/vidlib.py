"""Frame renderer for the hackathon videos: PIL draws each 1920x1080 frame, ffmpeg encodes.

Timing is driven by narration. Every narration line is synthesized on its own (OpenAI TTS, or macOS `say`),
so subtitle times are the real audio times, not an estimate.
"""
import array
import functools
import hashlib
import math
import os
import re
import subprocess
import wave

from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1920, 1080, 30
SR = 22050
FONT_DIR = os.path.expanduser("~/Library/Fonts")

ORANGE = (255, 112, 32)
INK = (11, 11, 13)
INK2 = (24, 24, 28)
WHITE = (255, 255, 255)
MUTED = (150, 152, 160)
BLUE = (35, 87, 217)
SKY = (98, 182, 236)
GREEN = (38, 150, 110)
GRAY = (150, 154, 164)


@functools.lru_cache(maxsize=None)
def font(weight, size):
    return ImageFont.truetype(f"{FONT_DIR}/Pretendard-{weight}.otf", size)


def clamp01(x):
    return 0.0 if x < 0 else 1.0 if x > 1 else x


def ease(x):
    x = clamp01(x)
    return 4 * x * x * x if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def ease_out(x):
    x = clamp01(x)
    return 1 - (1 - x) ** 3


def ease_out_back(x):
    x = clamp01(x)
    c1 = 1.70158
    c3 = c1 + 1
    return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2


# The Korean voice spells Latin tokens letter by letter or skips them, so narration is
# spoken from a Hangul rendering while subtitles keep the written form.
SPOKEN = [
    ("staple-usd", "스테이플 유에스디"), ("staple-sol", "스테이플 솔"), ("STAPLE", "스테이플"),
    ("mUSDC", "엠 유에스디씨"), ("USDC", "유에스디씨"), ("USDT", "유에스디티"), ("PYUSD", "파이유에스디"),
    ("USDY", "유에스디와이"), ("JitoSOL", "지토솔"), ("mSOL", "엠솔"), ("INF", "인프"), ("SOL", "솔"),
    ("BPLR", "비피엘알"), ("NAV", "엔에이브이"), ("DeFi", "디파이"), ("Kamino", "카미노"),
    ("Save", "세이브"), ("marginfi", "마진파이"), ("Jupiter JLP", "주피터 제이엘피"), ("Pyth", "피스"),
    ("A가", "에이가"), ("B가", "비가"), ("1인", "일인"),
]


def speakify(text):
    for a, b in SPOKEN:
        text = text.replace(a, b)
    return text


TTS_ENGINE = os.environ.get("STPL_TTS", "openai")
OPENAI_VOICE = os.environ.get("STPL_TTS_VOICE", "marin")
OPENAI_SPEED = float(os.environ.get("STPL_TTS_SPEED", "1.2"))
OPENAI_MODEL = "gpt-4o-mini-tts"
OPENAI_SR = 24000
TTS_STYLE = ("차분하고 자신감 있는 한국어 발표자 톤. 또박또박 발음하고, 너무 빠르지 않게. "
             "해커톤 심사위원 앞에서 제품을 설명하듯 자연스럽고 따뜻하게. 문장 끝을 흐리지 않는다.")


def _trim_silence(pcm, sr, thresh=300, keep=0.06):
    """Cut leading and trailing near-silence so scene timing follows the spoken words."""
    n = len(pcm)
    i = next((k for k in range(n) if abs(pcm[k]) > thresh), 0)
    j = next((k for k in range(n - 1, -1, -1) if abs(pcm[k]) > thresh), n - 1)
    pad = int(keep * sr)
    return pcm[max(0, i - pad):min(n, j + pad)]


def openai_tts(text, path, voice):
    import json
    import urllib.error
    import urllib.request

    body = {"model": OPENAI_MODEL, "voice": voice, "input": text, "instructions": TTS_STYLE, "response_format": "pcm",
            "speed": OPENAI_SPEED}
    req = urllib.request.Request("https://api.openai.com/v1/audio/speech", data=json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"],
                                          "Content-Type": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                raw = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and attempt < 3:
                import time
                time.sleep(2 + attempt * 3)
                continue
            raise SystemExit(f"OpenAI TTS failed: HTTP {e.code}")
    pcm = _trim_silence(array.array("h", raw), OPENAI_SR)
    tmp = path + ".part"
    with wave.open(tmp, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(OPENAI_SR)
        w.writeframes(pcm.tobytes())
    os.replace(tmp, path)


def tts_path(text, cache_dir, voice="Yuna", rate=205):
    if TTS_ENGINE == "openai":
        key = f"openai|{OPENAI_MODEL}|{OPENAI_VOICE}|{OPENAI_SPEED}|{TTS_STYLE}|{text}"
    else:
        key = f"{voice}|{rate}|{text}"
    return os.path.join(cache_dir, hashlib.sha1(key.encode()).hexdigest()[:16] + ".wav")


def tts(text, cache_dir, voice="Yuna", rate=205):
    os.makedirs(cache_dir, exist_ok=True)
    path = tts_path(text, cache_dir, voice, rate)
    if not os.path.exists(path):
        if TTS_ENGINE == "openai":
            openai_tts(text, path, OPENAI_VOICE)
        else:
            subprocess.run(["say", "-v", voice, "-r", str(rate), f"--data-format=LEI16@{SR}", "-o", path, text],
                           check=True)
    with wave.open(path) as w:
        return path, w.getnframes() / w.getframerate()


def tts_label(voice="Yuna"):
    if TTS_ENGINE == "openai":
        return f"OpenAI `{OPENAI_MODEL}` 목소리 `{OPENAI_VOICE}`(speed {OPENAI_SPEED})"
    return f"macOS `say -v {voice}`"


def prefetch(texts, cache_dir, voice="Yuna", rate=205, workers=6):
    """Synthesize all lines up front, several at a time, so a build makes one pass of API calls."""
    from concurrent.futures import ThreadPoolExecutor

    todo = [t for t in dict.fromkeys(texts) if not os.path.exists(tts_path(t, cache_dir, voice, rate))]
    with ThreadPoolExecutor(workers) as ex:
        list(ex.map(lambda t: tts(t, cache_dir, voice, rate), todo))
    return len(todo)


class Scene:
    """A stretch of video with its own narration lines. Times inside are relative to scene start."""

    lead, tail, gap = 0.55, 0.75, 0.28

    def __init__(self, lines, title=None, min_dur=0.0):
        self.lines = [l if isinstance(l, tuple) else (l, speakify(l)) for l in lines]
        self.title = title
        self.min_dur = min_dur

    def prepare(self, cache_dir, voice, rate):
        t = self.lead
        self.sent = []
        for disp, spoken in self.lines:
            path, d = tts(spoken, cache_dir, voice, rate)
            self.sent.append((t, d, disp, path))
            t += d + self.gap
        self.dur = max(t - self.gap + self.tail, self.min_dur)

    def T(self, spec):
        if isinstance(spec, tuple):
            k, off = spec[1], (spec[2] if len(spec) > 2 else 0.0)
            return self.sent[k][0] + off
        return spec if spec >= 0 else self.dur + spec

    def render(self, t):
        raise NotImplementedError


def rounded(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle([round(v) for v in box], radius=r, fill=fill, outline=outline, width=width)


def text_size(f, s):
    b = f.getbbox(s)
    return b[2] - b[0], b[3] - b[1]


def draw_text(d, xy, s, f, fill, anchor="la"):
    d.text(xy, s, font=f, fill=fill, anchor=anchor)


def wrap(s, f, maxw):
    words, lines, cur = s.split(" "), [], ""
    for w_ in words:
        cand = (cur + " " + w_).strip()
        if f.getlength(cand) <= maxw or not cur:
            cur = cand
        else:
            lines.append(cur)
            cur = w_
    if cur:
        lines.append(cur)
    return lines


def chip(text, size=30, fg=WHITE, bg=ORANGE, pad=(20, 10), weight="Bold"):
    f = font(weight, size)
    tw = f.getlength(text)
    asc, desc = f.getmetrics()
    w, h = int(tw + pad[0] * 2), int(asc + desc + pad[1] * 2)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rounded(d, (0, 0, w - 1, h - 1), h // 2 if h < 70 else 16, fill=bg + (255,) if len(bg) == 3 else bg)
    d.text((pad[0], pad[1]), text, font=f, fill=fg)
    return im


def paste_alpha(base, im, xy, alpha=1.0):
    if alpha <= 0:
        return
    if alpha < 1:
        im = im.copy()
        a = im.getchannel("A").point(lambda v: int(v * alpha))
        im.putalpha(a)
    base.paste(im, (int(xy[0]), int(xy[1])), im)


def arrow(d, p0, p1, color, width=6, head=22):
    d.line([p0, p1], fill=color, width=width)
    ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
    a1, a2 = ang + math.radians(150), ang - math.radians(150)
    d.polygon([p1, (p1[0] + head * math.cos(a1), p1[1] + head * math.sin(a1)),
               (p1[0] + head * math.cos(a2), p1[1] + head * math.sin(a2))], fill=color)


class Box:
    """Highlight on a screenshot region (source pixels), with an optional label chip and arrow."""

    def __init__(self, rect, at, until=None, label=None, side="above", spotlight=True, color=ORANGE):
        self.rect, self.at, self.until = rect, at, until
        self.label = chip(label, 30, bg=color) if label else None
        self.side, self.spotlight, self.color = side, spotlight, color


class Count:
    """Floating card whose number counts from a to b (screen pixels)."""

    def __init__(self, pos, at, label, a, b, fmt="{:,.2f}", unit="", dur=1.6, until=None):
        self.pos, self.at, self.label, self.a, self.b = pos, at, label, a, b
        self.fmt, self.unit, self.dur, self.until = fmt, unit, dur, until


def draw_count(frame, c, t0, t, until):
    p = ease_out_back((t - t0) / 0.45)
    if t < t0 or (until is not None and t > until):
        return
    k = ease_out((t - t0 - 0.2) / c.dur)
    val = c.a + (c.b - c.a) * k
    fl, fn, fu = font("SemiBold", 30), font("Bold", 84), font("SemiBold", 36)
    num = c.fmt.format(val)
    wnum = fn.getlength(num) + (fu.getlength(" " + c.unit) if c.unit else 0)
    cw, ch = max(wnum, fl.getlength(c.label)) + 80, 190
    card = Image.new("RGBA", (int(cw) + 20, ch + 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    rounded(d, (8, 12, cw + 8, ch + 12), 26, fill=(0, 0, 0, 70))
    rounded(d, (0, 0, cw, ch), 26, fill=(255, 255, 255, 255), outline=ORANGE + (255,), width=4)
    d.text((40, 30), c.label, font=fl, fill=(90, 92, 100))
    d.text((40, 70), num, font=fn, fill=INK)
    if c.unit:
        d.text((40 + fn.getlength(num) + 10, 112), c.unit, font=fu, fill=(90, 92, 100))
    s = 0.85 + 0.15 * p
    card = card.resize((max(1, int(card.width * s)), max(1, int(card.height * s))), Image.BILINEAR)
    paste_alpha(frame, card, c.pos, clamp01(p))


class Shot(Scene):
    """Ken Burns over a screenshot, with highlight boxes and count-up cards."""

    def __init__(self, img_path, lines, cams, boxes=(), counts=(), title=None, tag=None, min_dur=0.0, tag_left=False):
        super().__init__(lines, title, min_dur)
        self.tag_left = tag_left
        self.img = Image.open(img_path).convert("RGB")
        self.cams, self.boxes, self.counts, self.tag = cams, list(boxes), list(counts), tag
        self.title_chip = title_chip(title) if title else None
        self.tag_chip = chip(tag, 24, fg=WHITE, bg=(30, 30, 36, 215), pad=(16, 8), weight="Medium") if tag else None

    def cam_at(self, t):
        ks = [(self.T(s), c) for s, c in self.cams]
        if t <= ks[0][0]:
            c = ks[0][1]
        elif t >= ks[-1][0]:
            c = ks[-1][1]
        else:
            for (t0, c0), (t1, c1) in zip(ks, ks[1:]):
                if t0 <= t <= t1:
                    e = ease((t - t0) / max(1e-6, t1 - t0))
                    c = tuple(a + (b - a) * e for a, b in zip(c0, c1))
                    break
        cx, cy, w = c
        iw, ih = self.img.size
        w = min(w, iw, ih * 16 / 9)
        h = w * 9 / 16
        x0 = min(max(cx - w / 2, 0), iw - w)
        y0 = min(max(cy - h / 2, 0), ih - h)
        return x0, y0, w, h

    def render(self, t):
        x0, y0, w, h = self.cam_at(t)
        frame = self.img.resize((W, H), Image.BICUBIC, box=(x0, y0, x0 + w, y0 + h))
        sc = W / w

        def to_screen(r):
            return ((r[0] - x0) * sc, (r[1] - y0) * sc, (r[2] - x0) * sc, (r[3] - y0) * sc)

        live = [b for b in self.boxes if self.T(b.at) <= t and (b.until is None or t <= self.T(b.until))]
        spots = [b for b in live if b.spotlight]
        if spots:
            def vis(b):
                v = ease((t - self.T(b.at)) / 0.4)
                return v if b.until is None else min(v, ease((self.T(b.until) - t) / 0.3))

            p = max(vis(b) for b in spots)
            dark = Image.blend(frame, Image.new("RGB", (W, H), (8, 8, 12)), 0.5 * p)
            for b in spots:
                r = [int(v) for v in to_screen(b.rect)]
                r = (max(r[0] - 10, 0), max(r[1] - 10, 0), min(r[2] + 10, W), min(r[3] + 10, H))
                if r[2] > r[0] and r[3] > r[1]:
                    dark.paste(frame.crop(r), r[:2])
            frame = dark
        d = ImageDraw.Draw(frame)
        for b in live:
            p = ease_out((t - self.T(b.at)) / 0.35)
            if b.until is not None:
                p = min(p, ease((self.T(b.until) - t) / 0.3))
            r = to_screen(b.rect)
            grow = (1 - p) * 18
            rounded(d, (r[0] - 10 - grow, r[1] - 10 - grow, r[2] + 10 + grow, r[3] + 10 + grow), 14,
                    outline=b.color, width=6)
            if b.label:
                lw, lh = b.label.size
                gap = 70
                if b.side == "above":
                    lx, ly = r[0] - 10, r[1] - 10 - gap - lh
                    tip = (lx + min(lw, r[2] - r[0]) * 0.35 + 30, r[1] - 14)
                    tail = (tip[0] - 20, ly + lh)
                elif b.side == "below":
                    lx, ly = r[0] - 10, r[3] + 10 + gap
                    tip = (lx + 60, r[3] + 14)
                    tail = (lx + 40, ly)
                elif b.side == "left":
                    lx, ly = r[0] - 10 - gap - lw, (r[1] + r[3]) / 2 - lh / 2
                    tip = (r[0] - 14, (r[1] + r[3]) / 2)
                    tail = (lx + lw, ly + lh / 2)
                else:
                    lx, ly = r[2] + 10 + gap, (r[1] + r[3]) / 2 - lh / 2
                    tip = (r[2] + 14, (r[1] + r[3]) / 2)
                    tail = (lx, ly + lh / 2)
                lx = min(max(lx, 30), W - lw - 30)
                ly = min(max(ly, 120), H - lh - 150)
                arrow(d, tail, tip, b.color, width=5, head=20)
                paste_alpha(frame, b.label, (lx, ly - (1 - p) * 20), p)
        for c in self.counts:
            draw_count(frame, c, self.T(c.at), t, self.T(c.until) if c.until is not None else None)
        draw_chrome(frame, t, self.title_chip, self.tag_chip, self.tag_left)
        return frame


def title_chip(title):
    f = font("Bold", 34)
    w, h = int(f.getlength(title)) + 92, 66
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rounded(d, (0, 0, w - 1, h - 1), 18, fill=(14, 14, 18, 230))
    rounded(d, (22, 21, 46, 45), 6, fill=ORANGE)
    d.text((62, 13), title, font=f, fill=WHITE)
    return im


def draw_chrome(frame, t, tchip, tagchip, tag_left=False):
    if tchip is not None:
        p = ease_out((t - 0.15) / 0.5)
        paste_alpha(frame, tchip, (48 - (1 - p) * 40, 40), p)
    if tagchip is not None:
        p = ease_out((t - 0.4) / 0.5)
        paste_alpha(frame, tagchip, (48, 122) if tag_left else (W - tagchip.width - 48, 52), p)


class Graphic(Scene):
    """Motion-graphic scene drawn from code. draw(frame, d, t, scene) paints onto a dark canvas."""

    def __init__(self, lines, draw, title=None, min_dur=0.0, bg=INK, name=None):
        super().__init__(lines, title, min_dur)
        self.name = name or title or ""
        self.draw, self.bg = draw, bg
        self.title_chip = title_chip(title) if title else None

    def render(self, t):
        frame = Image.new("RGB", (W, H), self.bg)
        self.draw(frame, ImageDraw.Draw(frame), t, self)
        draw_chrome(frame, t, self.title_chip, None)
        return frame


class Slide(Scene):
    """A deck page inset above a subtitle band, with a slow push-in toward a focus point."""

    def __init__(self, img_path, lines, focus=(0.5, 0.45), zoom=1.06, min_dur=0.0):
        super().__init__(lines, None, min_dur)
        self.img = Image.open(img_path).convert("RGB")
        self.focus, self.zoom = focus, zoom
        self.bg = self.img.getpixel((4, 4))
        self.sw, self.sh = 1680, 945
        self.sx, self.sy = (W - self.sw) // 2, 8

    def render(self, t):
        iw, ih = self.img.size
        z = 1 + (self.zoom - 1) * ease(t / max(self.dur, 1e-6))
        w, h = iw / z, ih / z
        x0 = (iw - w) * self.focus[0]
        y0 = (ih - h) * self.focus[1]
        frame = Image.new("RGB", (W, H), self.bg)
        frame.paste(self.img.resize((self.sw, self.sh), Image.BICUBIC, box=(x0, y0, x0 + w, y0 + h)), (self.sx, self.sy))
        return frame


def subtitle_image(text, maxw=1640, size=42):
    for s in (size, size - 4, size - 8):
        f = font("SemiBold", s)
        lines = wrap(text, f, maxw)
        if len(lines) <= 2:
            break
    asc, desc = f.getmetrics()
    lh = asc + desc + 8
    tw = max(f.getlength(l) for l in lines)
    w, h = int(tw + 64), int(lh * len(lines) + 28)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rounded(d, (0, 0, w - 1, h - 1), 16, fill=(10, 10, 14, 205))
    for i, l in enumerate(lines):
        d.text((w / 2, 14 + i * lh), l, font=f, fill=WHITE, anchor="ma")
    return im


# The TTS voice peaks near -3 dBFS with a mean around -21.5 dB; a fixed lift keeps peaks under 0 dBFS.
AUDIO_GAIN = "volume=2.5dB"


def srt_time(x):
    ms = int(round(x * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def build(scenes, out_mp4, out_srt, out_md, cache_dir, title, voice="Yuna", rate=205, xfade=0.5,
          sub_bottom=34, sub_size=42, sub_maxw=1640, end_hold=1.0, preview_dir=None, preview_times=()):
    made = prefetch([sp for s in scenes for _, sp in s.lines], cache_dir, voice, rate)
    print(f"tts: {tts_label(voice)}, {made} new lines")
    for s in scenes:
        s.prepare(cache_dir, voice, rate)
    # Hold the last frame a moment so the closing fade never lands on the final words.
    scenes[-1].dur += end_hold
    starts, t = [], 0.0
    for s in scenes:
        starts.append(t)
        t += s.dur - xfade
    total = starts[-1] + scenes[-1].dur

    events = []
    for s, s0 in zip(scenes, starts):
        for st, d, disp, path in s.sent:
            events.append([s0 + st, s0 + st + d + 0.2, disp, path])
    for a, b in zip(events, events[1:]):
        a[1] = min(a[1], b[0] - 0.05)

    with wave.open(events[0][3]) as w_:
        sr = w_.getframerate()
    pcm = array.array("h", bytes(2 * (int(total * sr) + sr)))
    for st, _, _, path in events:
        with wave.open(path) as w_:
            data = array.array("h", w_.readframes(w_.getnframes()))
        i0 = int(st * sr)
        pcm[i0:i0 + len(data)] = data
    wav_path = os.path.join(cache_dir, os.path.basename(out_mp4) + ".wav")
    with wave.open(wav_path, "wb") as w_:
        w_.setnchannels(1)
        w_.setsampwidth(2)
        w_.setframerate(sr)
        w_.writeframes(pcm.tobytes())

    with open(out_srt, "w") as f:
        for i, (a, b, disp, _) in enumerate(events, 1):
            f.write(f"{i}\n{srt_time(a)} --> {srt_time(b)}\n{disp}\n\n")

    with open(out_md, "w") as f:
        f.write(f"# {title}\n\n길이 {total:.1f}초, 1920x1080 30fps. 내레이션은 {tts_label(voice)}로 만들었다.\n\n")
        f.write("| 시간 | 장면 | 내레이션 |\n| --- | --- | --- |\n")
        for s, s0 in zip(scenes, starts):
            name = s.title or getattr(s, "name", "")
            for st, d, disp, _ in s.sent:
                f.write(f"| {int((s0 + st) // 60)}:{(s0 + st) % 60:04.1f} | {name} | {disp} |\n")

    subs = [(a, b, subtitle_image(disp, sub_maxw, sub_size)) for a, b, disp, _ in events]
    nframes = int(math.ceil(total * FPS))
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", "-i", wav_path, "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-af", AUDIO_GAIN + ",afade=t=out:st=%.2f:d=0.8" % (total - 0.9),
           "-movflags", "+faststart", "-shortest", out_mp4]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    want = {int(x * FPS) for x in preview_times}
    si = 0
    for n in range(nframes):
        t = n / FPS
        idx = [i for i, s0 in enumerate(starts) if s0 <= t < s0 + scenes[i].dur] or [len(scenes) - 1]
        frame = scenes[idx[0]].render(t - starts[idx[0]])
        if len(idx) > 1:
            j = idx[1]
            frame = Image.blend(frame, scenes[j].render(t - starts[j]), ease((t - starts[j]) / xfade))
        if n < int(0.6 * FPS):
            frame = Image.blend(Image.new("RGB", (W, H), (0, 0, 0)), frame, n / (0.6 * FPS))
        elif t > total - 0.8:
            frame = Image.blend(frame, Image.new("RGB", (W, H), (0, 0, 0)), clamp01((t - (total - 0.8)) / 0.8))
        while si < len(subs) and subs[si][1] < t:
            si += 1
        if si < len(subs) and subs[si][0] <= t <= subs[si][1]:
            im = subs[si][2]
            paste_alpha(frame, im, ((W - im.width) / 2, H - sub_bottom - im.height))
        if preview_dir and n in want:
            frame.save(os.path.join(preview_dir, f"{os.path.basename(out_mp4)}-{n / FPS:06.1f}s.png"))
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    proc.wait()
    if proc.returncode:
        raise SystemExit(f"ffmpeg failed: {proc.returncode}")
    return total, starts

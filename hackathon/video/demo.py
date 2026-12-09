"""Demo video: the public app flow, built from screenshots already captured for the app evidence.

Usage: python3 hackathon/video/demo.py OUT_DIR
Screenshots are read from $STPL_EVIDENCE (default ~/worker-reports).
"""
import os
import sys

from vidlib import (BLUE, GRAY, GREEN, INK, MUTED, ORANGE, SKY, WHITE, Box, Count, Graphic, Shot, arrow, build,
                    clamp01, ease, ease_out, ease_out_back, font, rounded)

EV = os.path.expanduser(os.environ.get("STPL_EVIDENCE", "~/worker-reports"))
PUB = f"{EV}/stpl-usd-sol-devnet-evidence/public-app"
LOC = f"{EV}/stpl-usd-sol-app-evidence"
TAG_PUB = "화면: devnet 공개 앱"
TAG_LOC = "화면: 같은 앱을 로컬 검증기에 연결해 지갑으로 실행"


def lerp_color(c0, c1, p):
    return tuple(int(a + (b - a) * clamp01(p)) for a, b in zip(c0, c1))


def fade_text(d, xy, s, f, color, t, t0, dur=0.5, dy=28, anchor="la"):
    p = ease_out((t - t0) / dur)
    if p <= 0:
        return
    d.text((xy[0], xy[1] + (1 - p) * dy), s, font=f, fill=lerp_color(INK, color, p), anchor=anchor)


def logo(d, x, y, t, t0, size=64):
    p = ease_out_back((t - t0) / 0.5)
    if p <= 0:
        return
    r = size * p / 2
    cx, cy = x + size / 2, y + size / 2
    rounded(d, (cx - r, cy - r, cx + r, cy + r), max(1, int(12 * p)), fill=ORANGE)
    fade_text(d, (x + size + 22, y - 6), "staple", font("Bold", 60), WHITE, t, t0 + 0.15, dy=0)


def draw_intro(frame, d, t, s):
    fade_text(d, (160, 170), "부산 블록체인 해커톤 2026 · Solana 트랙", font("SemiBold", 34), ORANGE, t, 0.1)
    logo(d, 160, 260, t, 0.25)
    f = font("ExtraBold", 128)
    fade_text(d, (152, 420), "여러 달러 스테이블을", f, WHITE, t, 0.5, dur=0.7, dy=50)
    fade_text(d, (152, 575), "STAPLE 하나에 담다.", f, WHITE, t, 0.8, dur=0.7, dy=50)
    fade_text(d, (160, 780), "달러 바스켓 토큰 · 들고만 있어도 예치 이자가 쌓임", font("Medium", 44), MUTED, t, s.T(("s", 1)))
    p = ease((t - 0.3) / 1.2)
    d.rectangle((160, 900, 160 + 600 * p, 906), fill=ORANGE)


def coin(d, cx, cy, r, color, label, p):
    if p <= 0:
        return
    rr = r * p
    d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=color)
    d.ellipse((cx - rr + 10 * p, cy - rr + 10 * p, cx + rr - 10 * p, cy + rr - 10 * p), outline=(255, 255, 255), width=3)
    if p > 0.6:
        d.text((cx, cy), label, font=font("ExtraBold", int(44 * p)), fill=WHITE, anchor="mm")


def draw_problem(frame, d, t, s):
    fade_text(d, (W2, 150), "같은 1달러, 고를 게 너무 많다", font("ExtraBold", 84), WHITE, t, 0.2, anchor="ma")
    t0 = s.T(("s", 0, 0.8))
    for i, (lab, col) in enumerate([("USDC", BLUE), ("USDT", GREEN), ("PYUSD", SKY), ("USDY", GRAY)]):
        coin(d, 480 + i * 320, 470, 120, col, lab, ease_out_back((t - t0 - i * 0.3) / 0.5))
    t1 = s.T(("s", 1))
    for i, lab in enumerate(["Kamino", "Save", "marginfi"]):
        p = ease_out_back((t - t1 - i * 0.3) / 0.5)
        if p <= 0:
            continue
        x = 400 + i * 400
        rounded(d, (x, 700 + (1 - p) * 30, x + 330, 880 + (1 - p) * 30), 24, fill=(30, 30, 36), outline=(70, 70, 80), width=2)
        d.text((x + 165, 760 + (1 - p) * 30), lab, font=font("Bold", 46), fill=WHITE, anchor="mm")
        d.text((x + 165, 830 + (1 - p) * 30), "이율? 취약점?", font=font("SemiBold", 32), fill=ORANGE, anchor="mm")
    fade_text(d, (W2, 615), "어느 것을, 얼마나?", font("Bold", 40), MUTED, t, t0 + 1.4, anchor="ma")


W2 = 960
MIX = [("mUSDC", 66.4, BLUE), ("mUSDT", 16.6, SKY), ("mPYUSD", 10.0, GREEN), ("mUSDY", 7.0, GRAY)]


def number_card(d, x, y, w, h, label, value, unit, p, accent=ORANGE):
    if p <= 0:
        return
    oy = (1 - p) * 30
    rounded(d, (x, y + oy, x + w, y + h + oy), 28, fill=(28, 28, 34), outline=accent, width=3)
    d.text((x + 40, y + 34 + oy), label, font=font("SemiBold", 34), fill=MUTED)
    fn = font("ExtraBold", 104)
    d.text((x + 40, y + 90 + oy), value, font=fn, fill=WHITE)
    d.text((x + 50 + fn.getlength(value), y + 150 + oy), unit, font=font("Bold", 38), fill=MUTED)


def draw_basket(frame, d, t, s):
    fade_text(d, (W2, 130), "STAPLE = 달러 바스켓 토큰", font("ExtraBold", 84), WHITE, t, 0.2, anchor="ma")
    t0 = s.T(("s", 0, 0.6))
    x, y, bw, bh = 260, 330, 1400, 64
    rounded(d, (x, y, x + bw, y + bh), 32, fill=(36, 36, 42))
    acc = 0.0
    p = ease((t - t0) / 1.6)
    for i, (lab, pct, col) in enumerate(MIX):
        seg = bw * pct / 100
        x0, x1 = x + bw * acc / 100, x + bw * acc / 100 + seg * clamp01(p * 4 - i)
        if x1 > x0 + 8:
            d.rectangle((x0 + 3, y, x1 - 3, y + bh), fill=col)
        lx = x + i * 360
        rounded(d, (lx, y + bh + 34, lx + 22, y + bh + 56), 6, fill=col) if t > t0 + 0.3 * i else None
        fade_text(d, (lx + 34, y + bh + 24), f"{lab} {pct:.1f}%", font("Bold", 34), WHITE, t, t0 + 0.3 * i)
        acc += pct
    fade_text(d, (x, y + bh + 80), "devnet staple-usd 금고에 실제로 담긴 비중 (모의 토큰)", font("Medium", 30), MUTED, t, t0 + 1.2)
    t1 = s.T(("s", 1))
    k = ease_out((t - t1 - 0.3) / 1.6)
    number_card(d, 300, 600, 560, 260, "넣는 돈", f"{100 * k:,.0f}", "USD", ease_out((t - t1) / 0.4))
    number_card(d, 1060, 600, 560, 260, "받는 STAPLE (약)", f"{100 * k:,.0f}", "개", ease_out((t - t1 - 0.3) / 0.4))
    if t > t1 + 0.3:
        arrow(d, (885, 730), (1035, 730), ORANGE, width=8, head=30)
    t2 = s.T(("s", 2))
    fade_text(d, (W2, 905), "비중과 한도: 지금은 관리자가 정함 · 공급량과 신뢰도에 따른 자동 비중은 예정",
              font("SemiBold", 32), ORANGE, t, t2, anchor="ma")


def draw_nav(frame, d, t, s):
    fade_text(d, (W2, 130), "이자가 쌓이면, STAPLE 1개 가치가 오른다", font("ExtraBold", 78), WHITE, t, 0.2, anchor="ma")
    t0 = s.T(("s", 0, 0.4))
    t1 = s.T(("s", 1))
    k0 = ease_out((t - t0 - 1.0) / 1.8)
    k1 = ease_out((t - t1 - 0.4) / 1.8)
    number_card(d, 120, 330, 480, 260, "금고 전체 가치 (NAV)", f"{100 + 5 * k0:,.0f}", "USD", ease_out((t - t0) / 0.4))
    number_card(d, 720, 330, 480, 260, "발행 개수", "100", "개 그대로", ease_out((t - t0 - 0.3) / 0.4), accent=GRAY)
    number_card(d, 1320, 330, 480, 260, "STAPLE 1개 가치", f"{1 + 0.05 * k1:.2f}", "USD", ease_out((t - t0 - 0.6) / 0.4))
    fade_text(d, (660, 460), "÷", font("ExtraBold", 72), ORANGE, t, t0 + 0.3, anchor="mm")
    fade_text(d, (1260, 460), "=", font("ExtraBold", 72), ORANGE, t, t0 + 0.6, anchor="mm")
    fade_text(d, (W2, 660), "100 → 105 USD  ÷  100개  =  1.00 → 1.05 USD", font("Bold", 44), WHITE, t, t1 + 0.4, anchor="ma")
    fade_text(d, (W2, 740), "연 이율 5%를 가정한 예시", font("Medium", 34), MUTED, t, t1 + 0.8, anchor="ma")
    t2 = s.T(("s", 2))
    fade_text(d, (W2, 840), "이자율이 물가보다 높으면 구매력도 지킴", font("SemiBold", 38), ORANGE, t, t2, anchor="ma")


def draw_outro(frame, d, t, s):
    logo(d, 160, 220, t, 0.1)
    f = font("ExtraBold", 104)
    fade_text(d, (152, 360), "여러 달러 스테이블을", f, WHITE, t, 0.3, dy=40)
    fade_text(d, (152, 490), "STAPLE 하나에.", f, WHITE, t, 0.55, dy=40)
    t1 = s.T(("s", 1))
    p = ease_out((t - t1) / 0.5)
    if p > 0:
        rounded(d, (160, 690 + (1 - p) * 20, 1360, 780 + (1 - p) * 20), 20, fill=(28, 28, 34), outline=ORANGE, width=3)
        d.text((196, 712 + (1 - p) * 20), "2square-korea-univ.github.io/staple-solana-busan/app", font=font("Bold", 42),
               fill=lerp_color(INK, WHITE, p))
    fade_text(d, (164, 810), "github.com/2square-korea-univ/staple-solana-busan", font("Medium", 34), MUTED, t, t1 + 0.3)
    fade_text(d, (164, 880), "외부 감사 전이라 devnet 모의 토큰으로만 시연", font("Medium", 30), MUTED, t, t1 + 0.5)


def scenes():
    return [
        Graphic(["STAPLE 데모입니다.",
                 ("솔라나 devnet에 올린 공개 앱으로, 예치부터 상환까지 보여 드립니다.",
                  "솔라나 devnet에 올린 공개 앱으로, 예치부터 상환까지 보여 드립니다.")],
                draw_intro, min_dur=6.5, name="시작"),
        Graphic(["같은 달러인데, 온체인에는 USDC, USDT 같은 스테이블코인이 너무 많습니다.",
                 "어느 것을 얼마나 들지, 어느 DeFi에 맡길지 사용자가 직접 따져야 합니다."],
                draw_problem, title="문제"),
        Graphic(["STAPLE은 여러 달러 스테이블을 비중대로 담은 달러 바스켓 토큰입니다.",
                 "100달러를 넣으면 STAPLE 약 100개를 받습니다.",
                 "비중과 한도는 지금은 관리자가 정하고, 자동 비중은 예정입니다."],
                draw_basket, title="STAPLE 바스켓"),
        Shot(f"{PUB}/usd-1-top.png",
             ["공개 앱에는 staple-usd와 staple-sol, 두 바스켓이 올라가 있습니다.",
              "devnet 모의 토큰이라 실제 돈은 들지 않습니다."],
             cams=[(0, (720, 450, 1440)), (("s", 0, 0.6), (480, 260, 1060)), (-0.5, (470, 270, 1000))],
             boxes=[Box((45, 115, 455, 170), ("s", 0, 1.2), label="바스켓 2종", side="right"),
                    Box((40, 268, 655, 300), ("s", 1), label="모의 토큰, 실제 돈 아님", side="below", spotlight=False)],
             title="공개 앱", tag=TAG_PUB),
        Shot(f"{PUB}/usd-1-top.png",
             ["오른쪽 위 지갑 연결 버튼으로 지갑을 연결합니다."],
             cams=[(0, (1000, 300, 1200)), (-0.6, (1120, 220, 900))],
             boxes=[Box((1265, 12, 1375, 68), ("s", 0, 0.5), label="지갑 연결", side="below")],
             title="지갑 연결", tag=TAG_PUB, tag_left=True),
        Shot(f"{LOC}/01a-staple-usd-top.png",
             ["연결되면 지갑 주소와 잔고가 보이고, 1단계에서 모의 토큰을 받습니다."],
             cams=[(0, (1060, 260, 1100)), (("s", 0, 1.6), (1060, 260, 1100)), (("s", 0, 2.6), (520, 400, 1150)),
                   (-0.3, (500, 410, 1120))],
             boxes=[Box((1065, 12, 1375, 68), ("s", 0, 0.2), until=("s", 0, 1.8), label="연결된 지갑", side="below"),
                    Box((50, 330, 480, 545), ("s", 0, 2.6), label="1단계 모의 토큰 받기", side="right")],
             title="지갑 연결", tag=TAG_LOC, tag_left=True),
        Shot(f"{LOC}/01b-staple-usd-venues.png",
             ["staple-usd 금고에 1,000 mUSDC를 예치하면,",
              "staple-usd 1,000개를 받습니다.",
              "넣은 자산은 먼저 금고 버퍼에 들어갑니다."],
             cams=[(0, (1060, 420, 1000)), (("s", 1, 1.5), (1060, 440, 1000)), (("s", 2), (560, 420, 1150))],
             boxes=[Box((955, 305, 1345, 445), ("s", 0, 0.3), until=("s", 2, -0.1), label="1,000 mUSDC 예치 완료",
                        side="left"),
                    Box((945, 525, 1345, 640), ("s", 1, 0.2), until=("s", 2, -0.1), spotlight=False),
                    Box((85, 370, 860, 480), ("s", 2, 0.4), label="버퍼에 먼저 보관", side="below")],
             counts=[Count((250, 330), ("s", 1), "받은 staple-usd", 0, 1000, "{:,.2f}", "", until=("s", 2, -0.1))],
             title="staple-usd 예치", tag=TAG_LOC, tag_left=True),
        Shot(f"{PUB}/usd-3-venues.png",
             ["랜딩처 배분 화면입니다.",
              ("담긴 코인의 일부를 Kamino형, Save형, marginfi형, 세 랜딩처에 나눠 예치합니다.",
               "담긴 코인의 일부를 카미노형, 세이브형, 마진파이형, 세 랜딩처에 나눠 예치합니다."),
              ("랜딩처마다 상한을 두어 한 곳에 몰지 않습니다. 지금 랜딩처는 devnet 모의 프로그램입니다.",
               "랜딩처마다 상한을 두어 한 곳에 몰지 않습니다. 지금 랜딩처는 devnet 모의 프로그램입니다.")],
             cams=[(0, (700, 330, 1300)), (("s", 0, 1.0), (480, 330, 1000)), (("s", 2), (480, 560, 1000)),
                   (-0.2, (480, 590, 980))],
             boxes=[Box((85, 245, 860, 320), ("s", 0, 0.3), until=("s", 1, 0.4), label="랜딩처에 나간 가치", side="below"),
                    Box((85, 370, 860, 480), ("s", 1, 0.6), until=("s", 2, -0.1), label="버퍼 36.1%, 자산마다 20% 이상",
                        side="below"),
                    Box((85, 520, 860, 620), ("s", 2, 0.2), label="Kamino형 상한 40%", side="above")],
             title="랜딩처 분산", tag=TAG_PUB),
        Shot(f"{PUB}/usd-1-top.png",
             ["금고 전체 가치 NAV를 발행 개수로 나눈 값이 STAPLE 1개 가격입니다."],
             cams=[(0, (640, 620, 1300)), (-0.5, (560, 700, 1150))],
             boxes=[Box((55, 665, 450, 790), ("s", 0, 0.4), label="NAV", side="right"),
                    Box((60, 815, 860, 890), ("s", 0, 2.8), label="STAPLE 1개 가격", side="right", spotlight=False)],
             title="NAV와 STAPLE 가격", tag=TAG_PUB),
        Graphic(["이자가 쌓이면 NAV는 오르고, 발행 개수는 그대로라 1개 가치가 오릅니다.",
                 "연 이율 5%를 가정하면, 1.00달러가 1.05달러가 되는 식입니다.",
                 "이자율이 물가보다 높으면 구매력도 지킬 수 있습니다."],
                draw_nav, title="NAV와 STAPLE 가격"),
        Shot(f"{LOC}/02b-redeem-withdraw-callout.png",
             ["상환하면 STAPLE을 소각하고, 지분 비율만큼 모든 자산을 받습니다.",
              "평소에는 버퍼에서 먼저 지급합니다.",
              "버퍼가 모자라면, 같은 트랜잭션에서 랜딩처에서 꺼내 보냅니다."],
             cams=[(0, (900, 300, 1150)), (("s", 0, 1.0), (1080, 330, 950)), (("s", 1), (1080, 430, 950)),
                   (("s", 2, -0.2), (1080, 430, 950)), (("s", 2, 0.6), (1080, 660, 950))],
             boxes=[Box((950, 100, 1345, 230), ("s", 0, 0.3), until=("s", 1, -0.1), label="850 staple-usd 상환",
                        side="left"),
                    Box((950, 250, 1345, 610), ("s", 1), until=("s", 2, -0.1), label="버퍼에서 지급", side="left"),
                    Box((950, 640, 1345, 840), ("s", 2, 0.3), label="랜딩처에서 회수", side="left")],
             title="상환: 버퍼 먼저", tag=TAG_LOC, tag_left=True),
        Shot(f"{LOC}/03b-redeem-in-kind-callout.png",
             ["랜딩처 돈이 모두 대출 중이면, 그 몫은 영수증 토큰으로 받아 상환이 막히지 않습니다.",
              "대출이 갚아지면 원래 코인으로 바꿀 수 있습니다."],
             cams=[(0, (1080, 450, 1100)), (("s", 0, 1.0), (1060, 620, 1050))],
             boxes=[Box((950, 500, 1345, 578), ("s", 0, 0.8), until=("s", 1, -0.1), label="영수증 토큰 (cToken)",
                        side="left"),
                    Box((950, 590, 1345, 822), ("s", 1), label="대출이 갚아지면 교환", side="left")],
             title="랜딩처가 꽉 찼을 때", tag=TAG_LOC, tag_left=True),
        Shot(f"{PUB}/sol-1-top.png",
             ["탭을 staple-sol로 바꾸면,",
              "SOL과 JitoSOL, mSOL, INF를 SOL 단위로 담은 바스켓입니다."],
             cams=[(0, (720, 450, 1440)), (("s", 0, 0.3), (420, 260, 1000)), (("s", 1, -0.2), (420, 260, 1000)),
                   (("s", 1, 0.8), (560, 600, 1150))],
             boxes=[Box((130, 118, 335, 168), ("s", 0, 0.4), until=("s", 1, -0.1), label="staple-sol", side="right"),
                    Box((55, 560, 720, 625), ("s", 1, 0.3), label="SOL 단위 바스켓", side="above", spotlight=False),
                    Box((55, 665, 450, 790), ("s", 1, 1.5), label="NAV 1.90 SOL", side="right")],
             title="staple-sol 전환", tag=TAG_PUB),
        Shot(f"{PUB}/sol-2-mix.png",
             ["자산 구성이 보이고, 예치와 상환은 staple-usd와 같은 방식입니다."],
             cams=[(0, (600, 330, 1250)), (-0.4, (480, 340, 1000))],
             boxes=[Box((50, 235, 890, 430), ("s", 0, 0.3), label="담긴 자산 4종", side="below")],
             title="staple-sol 전환", tag=TAG_PUB),
        Graphic(["STAPLE. 여러 달러 스테이블을 하나에 담고, 들고만 있으면 됩니다.",
                 "공개 앱에서 직접 써 보세요.", "감사합니다."],
                draw_outro, min_dur=7.0, name="마무리"),
    ]


if __name__ == "__main__":
    out = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/worker-reports/stpl-hackathon-video")
    os.makedirs(out, exist_ok=True)
    prev = os.environ.get("STPL_PREVIEW")
    total, starts = build(scenes(), f"{out}/demo.mp4", f"{out}/demo.srt", f"{out}/demo-script.md",
                          os.path.join(out, ".cache"), "STAPLE 데모 영상 대본", rate=205,
                          preview_dir=prev, preview_times=[float(x) for x in os.environ.get("STPL_PREVIEW_T", "").split(",") if x])
    print(f"demo {total:.1f}s scenes at", [round(s, 1) for s in starts])

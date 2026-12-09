"""Pitch video: each deck page with a slow push-in, Korean narration and subtitles.

Usage: python3 hackathon/video/pitch.py OUT_DIR [DECK_PDF]
The narration below is keyed to page numbers of hackathon/deck/staple-deck.pdf (16 pages).
Numbers in the narration are only ones printed on the deck.
"""
import glob
import os
import subprocess
import sys

from vidlib import Slide, build

HERE = os.path.dirname(os.path.abspath(__file__))
DECK = os.path.join(HERE, "..", "deck", "staple-deck.pdf")

# (page, narration lines, focus x/y for the push-in)
PAGES = [
    (1, ["부산 블록체인 해커톤 솔라나 벤처 트랙, 팀 STAPLE입니다.",
         "STAPLE은 여러 달러 스테이블을 하나에 담은 달러 바스켓 토큰입니다.",
         "들고만 있어도 예치 이자가 쌓입니다."], (0.2, 0.5)),
    (2, ["스테이블코인과 DeFi는 일상이 되어 가는데, 고르는 일은 여전히 어렵습니다.",
         "같은 달러인데 USDC, USDT 등 종류가 너무 많고, DeFi는 취약점과 이율까지 직접 따져야 합니다."], (0.3, 0.4)),
    (3, ["100달러를 넣으면, 여러 스테이블이 비중대로 담긴 STAPLE 약 100개를 받습니다.",
         "비중은 지금은 관리자가 정하고, 공급량과 신뢰도에 따른 자동 비중은 예정입니다.",
         "금융 상품을 공부하지 않아도, STAPLE만 들고 있으면 됩니다."], (0.4, 0.45)),
    (4, ["담긴 코인의 일부는 랜딩처에 예치돼 이자가 쌓입니다. NAV는 오르지만 STAPLE 개수는 그대로입니다.",
         "연 이율 5%를 가정하면, STAPLE 1개 가치는 1.00에서 1.05달러로 오릅니다.",
         "이자율이 물가보다 높으면 구매력도 지킬 수 있습니다."], (0.5, 0.55)),
    (5, ["로컬 시험 네트워크에서 예치부터 상환까지 시연했습니다.",
         "한도를 넘는 예치와 권한 없는 가격 변경은 거절되고, 상환은 지분 비율대로 이뤄집니다."], (0.7, 0.5)),
    (6, ["비중 한도, 공개 NAV 계산, 지분 비율 상환은 프로그램 코드가 직접 지킵니다.",
         "다만 발행사 동결과 프로그램 업그레이드는 예외입니다."], (0.5, 0.45)),
    (7, ["staple-usd는 달러 스테이블 4종을 담고, 버퍼를 남긴 뒤 랜딩처 세 곳에 상한을 두고 나눠 예치합니다.",
         "상환은 버퍼에서 먼저, 모자라면 같은 트랜잭션에서 랜딩처에서 회수합니다.",
         "랜딩처는 아직 모의 프로그램입니다."], (0.5, 0.5)),
    (8, ["공개 앱에서 바스켓 2종을 써 볼 수 있습니다. staple-sol은 SOL과 JitoSOL, mSOL, INF를 담습니다.",
         "테스트 97개가 통과했고, 결함을 넣은 48회 모두 테스트가 잡아냈습니다."], (0.3, 0.5)),
    (9, ["수수료는 예치 무료, 상환 0.1%, 성과 10%이고, 손실을 회복하기 전에는 받지 않습니다.",
         "지금 코드에는 없는 예정 정책입니다."], (0.5, 0.5)),
    (10, ["고객은 자기 상품을 금고로 만들려는 운용사와 핀테크, 실물자산 토큰 발행사,",
          "그리고 대표 금고에 예치하는 최종 사용자입니다."], (0.4, 0.45)),
    (11, ["솔라나의 달러 스테이블코인 공급량은 122.5억 달러, DeFi 예치 총액은 42.1억 달러입니다.",
          "그중 인덱스 분야는 세 곳 합계 약 230만 달러로, 아직 작은 분야입니다."], (0.5, 0.5)),
    (12, ["다른 금고와 달리 STAPLE은 가격 없이, 트랜잭션 한 번에 지분 비율대로 상환합니다.",
          "실제 랜딩처와 외부 가격 공급, 외부 감사는 아직 없습니다."], (0.4, 0.5)),
    (13, ["기존 금고는 테스트 60개가 통과했고, 일부러 넣은 결함 20개를 모두 검출했습니다.",
          "반올림은 언제나 금고에 유리한 방향입니다."], (0.4, 0.5)),
    (14, ["다음은 실제 랜딩처 연결, Pyth 가격 연동, 외부 감사이고, 메인넷은 2027년 상반기가 목표입니다.",
          "현재 한계도 장표에 그대로 적었습니다."], (0.5, 0.45)),
    (15, ["STAPLE은 1인 팀입니다.",
          "이승현이 프로그램과 웹 앱을 만들고, 시연 기록까지 저장소에 공개했습니다."], (0.3, 0.5)),
    (16, ["공개 앱과 저장소에서 직접 확인해 보세요.",
          "외부 감사 전이라 모의 토큰으로만 시연합니다. 감사합니다."], (0.2, 0.5)),
]


def render_pages(pdf, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    subprocess.run(["pdftoppm", "-r", "144", "-png", pdf, os.path.join(out_dir, "p")], check=True)
    return sorted(glob.glob(os.path.join(out_dir, "p-*.png")))


def scenes(pages_dir):
    out = []
    for n, lines, focus in PAGES:
        s = Slide(os.path.join(pages_dir, f"p-{n:02d}.png"), lines, focus=focus, zoom=1.05)
        s.name = f"{n:02d}장"
        out.append(s)
    return out


if __name__ == "__main__":
    out = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/worker-reports/stpl-hackathon-video")
    pdf = sys.argv[2] if len(sys.argv) > 2 else DECK
    pages_dir = os.path.join(out, ".deck", str(int(os.path.getmtime(pdf))))
    files = render_pages(pdf, pages_dir)
    if len(files) != len(PAGES):
        raise SystemExit(f"deck has {len(files)} pages, narration covers {len(PAGES)}")
    prev = os.environ.get("STPL_PREVIEW")
    total, starts = build(scenes(pages_dir), f"{out}/pitch.mp4", f"{out}/pitch.srt", f"{out}/pitch-script.md",
                          os.path.join(out, ".cache"), "STAPLE 피칭 영상 대본", rate=215, xfade=0.6, sub_bottom=22,
                          sub_size=40, sub_maxw=1820,
                          preview_dir=prev,
                          preview_times=[float(x) for x in os.environ.get("STPL_PREVIEW_T", "").split(",") if x])
    print(f"pitch {total:.1f}s pages at", [round(s, 1) for s in starts])

# 해커톤 제출 문서

부산 블록체인 해커톤 2026 예선용 문서다. 트랙 2 (Solana Venture)로 낸다. 설치, 실행, 프로그램 ID, 한계는 [../README.md](../README.md)에 있다.

- [deck/staple-deck.pdf](deck/staple-deck.pdf): 제출용 프로젝트 소개서(발표 장표, 1920×1080, 14장). 원본은 `deck/staple-deck.html`이다
    - 스타일: `deck/styles.css`는 장표 디자인 시스템(deck-factory)의 공용 스타일을 그대로 옮긴 것이고, `deck/deck.css`가 이 장표에 맞춘 규칙이다
    - 다시 만들기: `pip install weasyprint` 후 `python3 hackathon/deck/build.py`. 모노 글꼴(Geist Mono)은 Google Fonts에서 받고, 한글 본문은 로컬 Pretendard를 쓴다
- [pitch-track2-solana-venture.md](pitch-track2-solana-venture.md): 트랙 2 (Solana Venture) 소개서. 시장 규모와 경쟁 비교가 출처와 함께 들어 있다
- [demo-video-script.md](demo-video-script.md): 3분 데모 영상 대본과 녹화 방법. `scripts/record-demo.sh`가 대본의 장면 순서대로 화면을 돌린다
- [record-demo-log.md](record-demo-log.md): 녹화용 시연을 끝까지 돌린 출력 기록 (2026-12-08)
- [test-log.md](test-log.md): 테스트와 결함 주입 측정 기록. 장표, 소개서, README, 랜딩 페이지의 테스트 수치는 여기서 옮겼다. 원본 출력은 [test-runs/](test-runs/)
- [demo-log.md](demo-log.md): 로컬 validator 시연 기록. `scripts/demo.ts`가 쓴다
- devnet 공개 시연: 프로그램 `B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7`, 시연 금고 `9W8yiA9RfuyGwZ16CxKvfz5x8h65uHDJJLhBh2iHLsP6`, 공개 앱 https://2square-korea-univ.github.io/staple-solana-busan/app/ . 누구나 웹 앱에서 시연 금고를 써 볼 수 있다. 배포 절차와 주소 전체는 [../README.md](../README.md)의 "현재 상태"와 "devnet 배포와 공개 앱"

## 제출할 때 확인할 것

- 제출 양식과 분량: 해커톤 디스코드 안내를 본다
- devnet 프로그램 ID나 시연 주소를 요구하면: 프로그램 `B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7`, 공개 앱 https://2square-korea-univ.github.io/staple-solana-busan/app/ 를 적는다

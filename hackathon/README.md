# 해커톤 제출 문서

부산 블록체인 해커톤 2026 예선용 문서다. 트랙 2 (Solana Venture)로 낸다. 설치, 실행, 프로그램 ID, 한계는 [../README.md](../README.md)에 있다.

- [deck/staple-deck.pdf](deck/staple-deck.pdf): 제출용 프로젝트 소개서(발표 장표, 16:9, 13장). 원본은 `deck/staple-deck.html`과 `deck/deck.css`다
    - 다시 만들기: `pip install weasyprint` 후 `python3 hackathon/deck/build.py`. 글꼴은 Google Fonts에서 받고, 한글 본문은 로컬 Pretendard를 쓴다
- [submission-form-draft.md](submission-form-draft.md): 제출 양식에 옮길 문구 초안 (팀 정보, 프로젝트 소개 장문)
- [pitch-track2-solana-venture.md](pitch-track2-solana-venture.md): 트랙 2 (Solana Venture) 소개서. 시장 규모와 경쟁 비교가 출처와 함께 들어 있다
- [demo-video-script.md](demo-video-script.md): 3분 데모 영상 대본과 녹화 방법. `scripts/record-demo.sh`가 대본의 장면 순서대로 화면을 돌린다
- [record-demo-log.md](record-demo-log.md): 녹화용 시연을 끝까지 돌린 출력 기록 (2026-12-08)
- [demo-log.md](demo-log.md): 로컬 validator 시연 기록. `scripts/demo.ts`가 쓴다

## 제출할 때 확인할 것

- 제출 양식과 분량: 해커톤 디스코드 안내를 본다
- devnet 프로그램 ID를 요구하면: [../README.md](../README.md)의 "devnet 배포 절차"대로 배포한 뒤 적는다

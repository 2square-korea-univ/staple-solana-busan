# 해커톤 제출 영상

데모 영상(공개 앱 흐름)과 피칭 영상(장표)을 만드는 스크립트다. 프레임은 Python(PIL)으로 그리고 ffmpeg로 인코딩한다. 브라우저 렌더는 쓰지 않는다.

- `vidlib.py`: 장면, Ken Burns 카메라, 강조 박스와 화살표, 숫자 카운트업, 자막, 교차 전환, 인코딩
- `demo.py`: 데모 영상. 문제 → STAPLE 바스켓 → 공개 앱 → 지갑 연결 → staple-usd 예치 → 랜딩처 분산 → NAV와 가격 → 상환(버퍼 먼저) → staple-sol → 마무리
- `pitch.py`: 피칭 영상. 장표 16장에 장마다 내레이션을 붙인다

## 만들기

```sh
# 데모: 화면 캡처는 $STPL_EVIDENCE(기본 ~/worker-reports)의 stpl-usd-sol-devnet-evidence, stpl-usd-sol-app-evidence에서 읽는다
OPENAI_API_KEY="$(cat ~/.config/openai/staple-tts-key)" python3 hackathon/video/demo.py ~/worker-reports/stpl-hackathon-video

# 피칭: 장표 PDF를 pdftoppm으로 장별 PNG로 뽑아 굽는다
OPENAI_API_KEY="$(cat ~/.config/openai/staple-tts-key)" python3 hackathon/video/pitch.py ~/worker-reports/stpl-hackathon-video hackathon/deck/staple-deck.pdf
```

산출물은 `demo.mp4`, `pitch.mp4`, 대본(`*-script.md`), 자막(`*.srt`)이다. 1920x1080, 30fps, AAC 48kHz.

## 내레이션과 자막

- 목소리는 OpenAI `gpt-4o-mini-tts`의 `marin`, speed 1.2다. 말투 지시는 `vidlib.TTS_STYLE`에 있다. 키는 `OPENAI_API_KEY` 환경변수로만 받는다
    - nova, coral, sage, marin으로 같은 문장을 만들어 받아쓰기로 되돌려 봤을 때 marin이 가장 정확했다(넷 모두 "스테이플"을 "스테이블"로 받아 적은 것은 받아쓰기 쪽 혼동으로 봄)
    - speed 1.0이면 피칭이 3분 30초를 넘어서 1.2로 맞췄다
    - `STPL_TTS_VOICE`, `STPL_TTS_SPEED`로 바꿀 수 있고, `STPL_TTS=say`면 예전처럼 macOS `say -v Yuna`를 쓴다
- 문장마다 따로 합성해서, 자막 시간이 추정이 아니라 실제 음성 길이다. 앞뒤 무음은 잘라 낸다
- 영문 토큰(STAPLE, NAV, USDC 등)은 `vidlib.SPOKEN`에서 한글 발음으로 바꿔 읽히고, 자막은 원래 표기를 쓴다
- 합성한 음성은 출력 폴더의 `.cache`에 남아 다시 만들 때 재사용한다. 문장, 목소리, 속도, 말투 지시 중 하나라도 바뀌면 그 문장만 새로 만든다
- 장표 내용이 바뀌면 `pitch.py`의 `PAGES`(장 번호별 내레이션)를 같이 고친다. 장 수가 다르면 스크립트가 멈춘다

## 사실 확인 기준

- 숫자는 화면 캡처나 장표에 찍힌 것만 쓴다
- 지갑을 연결한 장면(예치, 상환)은 같은 앱을 로컬 검증기에 연결해 찍은 화면이라, 화면 위쪽에 그 출처를 표시한다
- 랜딩처는 devnet 모의 프로그램, 자동 비중과 수수료는 예정, 구매력은 "이자율이 물가보다 높으면"이라는 조건으로만 말한다

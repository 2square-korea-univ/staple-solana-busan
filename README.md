# STAPLE 금고 — Solana MVP

부산 블록체인 해커톤 2026 예선 제출용. 여러 자산을 금고 하나에 맡기고 STAPLE 지분 토큰 하나로 돌려받는 Anchor 프로그램이다. 스테이블코인과 부산 실물자산(RWA) 토큰을 같은 자산 슬롯에 담는다.

## 현재 상태 (2026-12-08)

- 프로그램: `programs/staple_vault` (Anchor 1.2.2, Rust)
- 프로그램 ID: `B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7` (로컬과 devnet이 같은 키)
- devnet 배포: 2026-12-08, [탐색기](https://explorer.solana.com/address/B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7?cluster=devnet)
    - 시연 금고: `9W8yiA9RfuyGwZ16CxKvfz5x8h65uHDJJLhBh2iHLsP6` (모의 자산 mUSDC, BPLR와 faucet). 주소 전체는 [app/src/deployments/devnet.json](app/src/deployments/devnet.json)
    - faucet 받기, 예치, 상환을 시험 지갑으로 devnet에서 한 번씩 확인했다(`yarn devnet:smoke`)
- 공개 앱: https://2square-korea-univ.github.io/staple-solana-busan/ (랜딩), [/app/](https://2square-korea-univ.github.io/staple-solana-busan/app/) (금고 앱, devnet)
    - 지갑 없이 금고 상태를 읽는다. 예치와 상환은 devnet으로 맞춘 Phantom이나 Solflare와 수수료용 devnet SOL이 필요하다
- 로컬 validator(`solana-test-validator` 4.4.2)에서도 배포, 테스트, 시연을 확인했다
- 남은 계획: Pyth 가격 연동, 외부 감사, 2027년 상반기 메인넷
- 테스트: 통합 49개, 단위 11개 모두 통과
- 브랜치 `stpl-usd-sol-baskets`: 분산 예치 달러 바스켓(staple-usd)과 SOL·LST 바스켓(staple-sol). 로컬 validator와 모의 랜딩처로만 구현·시험했고 devnet에는 올리지 않았다. 아래 "바스켓: staple-usd와 staple-sol"을 본다
- 결함 주입: 프로그램에 결함을 하나씩 넣은 20회 모두 테스트가 실패했다(검출). 측정 기록은 [hackathon/test-log.md](hackathon/test-log.md)
- 시연 기록: [hackathon/demo-log.md](hackathon/demo-log.md) (스크립트가 쓴 실제 실행 결과)
- 제출 문서: [hackathon/](hackathon/README.md)
    - [pitch-track2-solana-venture.md](hackathon/pitch-track2-solana-venture.md): 트랙 2 (Solana Venture) 소개서
    - [demo-video-script.md](hackathon/demo-video-script.md): 3분 데모 영상 대본

## 무엇을 하는가

- 금고 생성: 서명자가 관리자가 되고 STAPLE 지분 mint가 함께 만들어진다
- 자산 등록(관리자): 자산마다 가격, 예치 한도, 비중 한도, RWA 표시, Pyth 피드 ID 자리
- 예치: 자산을 넣으면 가치만큼 STAPLE을 받는다
- 상환: STAPLE을 태우면 금고의 모든 자산을 지분 비율대로 받는다(바스켓 비례)
- NAV 조회: 장부 수량 × 저장된 가격의 합, 지분 1개 가격, 가격이 오래됐는지
- 시연용 faucet: 관리자가 모의 토큰마다 열고, 누구나 지갑당 한 번 받는다. 모의 토큰 mint의 발행 권한을 faucet PDA가 갖는다. 금고 회계와는 관계없다

| 명령 | 누가 | 하는 일 |
| --- | --- | --- |
| `initialize_vault` | 누구나(관리자가 됨) | 금고와 STAPLE mint 생성 |
| `register_asset` | 관리자 | 자산 슬롯 추가, 보관 계정 생성 |
| `set_price` | 관리자 | 자산 가격 쓰기 (Pyth 연동 전까지의 가격 입력 경로) |
| `set_asset_config` | 관리자 | 예치 한도, 비중 한도, 예치 허용 여부 변경 |
| `deposit` | 사용자 | 자산 예치 → STAPLE 발행 |
| `redeem` | 사용자 | STAPLE 소각 → 모든 자산을 비례 지급 |
| `nav` | 누구나 | NAV 조회(상태를 바꾸지 않음) |
| `open_faucet` | 관리자 | 시연용: 등록된 모의 토큰의 faucet 열기. 발행 권한이 faucet PDA인 mint만 된다 |
| `claim_faucet` | 누구나 | 시연용: faucet에서 정해진 수량 받기. 지갑당 한 번(수령 기록 PDA) |

## 바스켓: staple-usd와 staple-sol

브랜치 `stpl-usd-sol-baskets`에서 더했다. 설계, 신뢰 가정, 위험, 불변식은 [docs/design-usd-sol-baskets.md](docs/design-usd-sol-baskets.md)에 있다.

- 같은 프로그램의 금고 인스턴스 두 개다. 관리자 키가 다르고 지분 토큰도 따로다
    - staple-usd: 모의 USDC·USDT(SPL), PYUSD(Token-2022), USDY(이자형)를 담고 USD로 잰다. 일부를 랜딩처 세 곳(Kamino형·Save형 cToken 준비금, marginfi형 몫 은행)에 나눠 예치한다
    - staple-sol: wSOL과 모의 JitoSOL·mSOL·INF(Token-2022)를 담고 SOL로 잰다. 가격 자리에 SOL 기준 교환비 × 10^8을 쓴다
- 자산 보유량 = 버퍼(보관 계정 장부 수량) + 포지션 영수증 수량 × 교환비. NAV, 예치 한도, 비중 한도, 상환 몫이 모두 이 보유량을 쓴다. 포지션이 없는 금고는 전과 같다
- 랜딩처는 로컬 모의 프로그램(`programs/mock_ctoken_lending`, `programs/mock_share_lending`)이다. 실제 프로토콜은 `programs/staple_vault/src/adapters/`에 종류를 더해 붙인다

| 명령 | 누가 | 하는 일 |
| --- | --- | --- |
| `initialize_basket` | 누구나(관리자가 됨) | 이름, 단위(USD·SOL), 버퍼 비율, 배분 담당, 교환비 상승 속도 상한을 정해 금고 생성 |
| `set_basket_config` | 관리자 | 배분 담당, 버퍼 비율, 교환비 상승 속도 상한 변경 |
| `set_price_guard` | 관리자 | 자산별로 가격 한 번에 바꿀 수 있는 폭 |
| `register_venue`, `set_venue_config` | 관리자 | 랜딩처 등록, 랜딩처 비중 상한과 예치 허용 |
| `add_ctoken_position`, `add_share_position` | 관리자 | 자산과 랜딩처를 잇는 포지션(영수증·중간 계정) 생성 |
| `set_position_impaired` | 관리자 | 회수가 불확실한 포지션을 NAV와 상환 몫에서 0으로 봄 |
| `allocate`, `deallocate` | 배분 담당 | 버퍼 ↔ 랜딩처 이동. 배분은 상한과 버퍼 안에서만 |
| `sync_position` | 누구나 | 랜딩처 교환비 읽기(오르는 쪽은 속도 상한까지, 내리는 쪽은 반영하지 않음) |
| `recognize_venue_loss` | 관리자 | 랜딩처의 실제 손실을 반영(하한 아래면 거절). 그 전에는 예치·leg·배분·회수가 멈춘다 |
| `redeem_with_venues` | 사용자 | 버퍼가 모자란 몫을 랜딩처에서 빼서 지급. 빼낼 수 없으면 cToken으로 지급(몫형은 거절) |

- 시험: 바스켓 통합 테스트 32개(`tests/staple_vault_baskets.ts`), 단위 테스트 16개. 기존 통합 테스트 49개도 같이 돈다
- 결함 주입: 기존 20개에 바스켓 결함 28개를 더한 48개. 결과는 [docs/test-runs-baskets/](docs/test-runs-baskets/)
- 바스켓 상환은 계정이 많아 주소 조회 테이블(v0 트랜잭션)로 보낸다. 웹 앱(app/)은 아직 바스켓 명령을 쓰지 않는다

## 단위와 반올림

- 가격: 토큰 1개의 USD 값 × 10^8 (예: 1.00 USD = 100,000,000)
- 가치와 NAV: USD × 10^6
- STAPLE 지분: 소수점 6자리, 첫 예치에서 1 STAPLE = 1 USD
- 반올림은 항상 금고에 유리한 쪽

| 계산 | 방향 |
| --- | --- |
| 예치 자산의 USD 가치 | 내림 |
| 지분 계산의 분모 NAV | 올림 |
| 발행 지분 | 내림 |
| 상환 자산 수량 | 내림 |
| 조회용 NAV | 내림 |
| 비중 한도 검사 | 자산 가치 올림, NAV 내림 |

- 첫 예치 때 0.001 STAPLE(`DEAD_SHARES`)은 발행하지 않고 지분 총량에만 더한다
    - 지분 총량이 아주 작을 때 지분 가격을 부풀려 다음 예치자의 끝수 손실을 키우는 공격의 비용을 올린다
- NAV와 상환은 금고가 장부로 인정한 수량만 쓴다
    - 보관 계정으로 직접 보낸 토큰은 NAV를 바꾸지 못한다
- 근거 코드: `programs/staple_vault/src/math.rs`, `constants.rs`

## 신뢰 가정과 알려진 한계

- 가격은 관리자가 쓴 값을 그대로 쓴다
    - 관리자가 틀린 가격을 쓰면 예치자가 지분을 싸게 또는 비싸게 받는다
    - 피해 크기를 묶는 장치: 자산별 예치 한도, 비중 한도, 가격 유효 시간
    - 저장된 가격이 시장 가격과 벌어진 동안 예치 후 바로 상환하면 그 차이만큼 다른 자산으로 바꿔 갈 수 있다. 수수료가 없어서 막는 장치는 위 한도뿐이다
- 상환은 가격을 쓰지 않는다
    - 관리자 명령에는 예치된 자산을 꺼내거나, 상환을 끄거나, 상환 수량을 바꾸는 것이 없다
    - 가격이 오래됐거나 예치가 꺼져 있어도 상환은 된다(테스트로 확인)
    - 이 보장은 아래 두 가정(자산 발행자, 프로그램 업그레이드 권한) 안에서만 성립한다
- 자산 발행자를 믿는다
    - 발행자가 보관 계정을 동결하거나, Token-2022 확장(Pausable, PermanentDelegate, transfer hook)으로 전송을 막거나 보관 계정에서 토큰을 빼 가면 그 자산의 전송이 실패하고 바스켓 상환 전체가 실패한다. 전송 수수료를 올리면 받는 수량이 줄어든다
    - 어떤 자산을 등록할지는 관리자가 고른다. `register_asset`은 mint의 동결 권한과 Token-2022 확장을 보지 않는다. 그래서 관리자가 동결 권한을 가진 자산을 등록하면 관리자가 상환을 막을 수 있다
    - 메인넷 전에 등록할 수 있는 자산의 확장을 제한한다
- 프로그램 업그레이드 권한은 배포 키에 있다
    - 업그레이드 권한이 살아 있는 동안 그 키로 프로그램을 바꿀 수 있다. 위 규칙도 바뀔 수 있다는 뜻이다
    - devnet 배포 스크립트의 기본값은 배포 키와 금고 관리자 키가 같은 파일이다(`app/scripts/devnet-deploy.sh`, `app/scripts/devnet-init.ts`)
    - 메인넷 전에 업그레이드 권한을 다중서명으로 옮기고, 외부 감사 뒤에는 잠근다(업그레이드 불가로 고정)
- Pyth 연동은 자리만 있다
    - 슬롯에 `pyth_feed_id`를 저장하지만 읽지 않는다
- 수수료, 관리자 교체, 다중서명, 타임락, 자산 슬롯 삭제는 없다
- 슬롯 8개를 모두 채운 금고의 상환
    - 지분 주인이 수수료도 내면(서명 1개) 기존 형식 트랜잭션 한 개에 들어간다
    - 수수료 납부자가 따로 서명하면 1243바이트로 한도(1232)를 넘는다. 주소 조회 테이블이 필요하다
- 자릿수가 작은 자산은 내림 손실이 크다
    - 예: 자릿수 0인 자산 5개가 든 금고에서 지분 절반 미만을 상환하면 2개만 나온다(테스트로 확인)
- 시연용 faucet은 모의 토큰에만 열린다
    - 발행 권한이 faucet PDA인 mint에만 열리므로, 발행자가 따로 있는 실제 자산에는 쓸 수 없다(테스트로 확인)
    - 지갑당 한 번이지만 지갑을 새로 만들면 또 받는다. 값이 없는 모의 토큰이라 막지 않는다
- 외부 감사는 받지 않았다. 실제 자산을 넣으면 안 된다

## 폴더 구성

```text
.
  programs/staple_vault/src/
    lib.rs          명령 20개(시연용 faucet 2개 포함)와 계정 검증
    state.rs        Vault, AssetSlot, Venue, Position
    math.rs         정수 연산과 반올림, 단위 테스트 16개
    venues.rs       랜딩처·포지션 등록, 교환비 동기화, 배분과 회수
    redeem.rs       바스켓 상환(버퍼 경로, 랜딩처 경로)
    adapters/       랜딩처 종류별 CPI와 상태 읽기(cToken형, 몫형)
    constants.rs    단위, PDA seed, 한도
    error.rs        오류 52개
    events.rs       이벤트 16개
  programs/mock_ctoken_lending/  로컬 전용 모의 랜딩처(Kamino형·Save형)
  programs/mock_share_lending/   로컬 전용 모의 랜딩처(marginfi형)
  client/staple.ts  PDA 주소, 프로그램과 같은 계산(bigint), 상환 계정 목록
  tests/            통합 테스트 81개 (로컬 validator, 바스켓 32개 포함)
  docs/             바스켓 설계 메모, 바스켓 결함 주입 결과
  scripts/
    demo-local.sh   validator 시작 → 배포 → 시연 → 종료
    demo.ts         시연 본문, hackathon/demo-log.md를 쓴다
    record-demo.sh  데모 영상 녹화용 시연. 준비(빌드, 테스트) 뒤 장면별 화면을 돌린다
    record-demo.ts  녹화용 화면 본문. 장면마다 핵심 값만 보여 준다
    env.sh          도구 경로 설정
    fault-injection.py  결함 주입 측정. 결과는 hackathon/test-runs/
  hackathon/        제출 문서와 시연 기록
```

## 설치

확인한 환경: macOS(arm64), Node 24.16.0, yarn 1.22.22, Rust 1.89.0(rustup), Solana CLI 4.4.2, Anchor CLI 1.2.2.

- Rust

    ```sh
    curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
    ```

- Solana CLI (공식 설치 스크립트)

    ```sh
    sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"
    ```

- Anchor CLI 1.2.2
    - 이 저장소는 GitHub 릴리스의 바이너리(`anchor-1.2.2-aarch64-apple-darwin`)를 받아 `anchor`라는 이름으로 PATH에 두고 확인했다
    - 릴리스: https://github.com/solana-foundation/anchor/releases/tag/v1.2.2
- 이 저장소를 만든 맥에서는 셸 프로필을 건드리지 않으려고 도구를 따로 깔았다. 그 맥에서는 아래 한 줄로 경로가 잡힌다

    ```sh
    source scripts/env.sh
    ```

## 빌드, 테스트, 시연

모두 이 README가 있는 폴더에서 돌린다.

```sh
yarn install
anchor build
```

- 새로 클론한 저장소라면 프로그램 키가 없어서 `anchor build`가 새 키를 만든다. 그 키에 맞게 프로그램 ID를 고친 뒤 다시 빌드한다

    ```sh
    anchor keys sync
    anchor build
    ```

    - 웹 앱도 돌릴 거면 앱의 IDL 복사본도 새 프로그램 ID로 바꾼다: `cd app && yarn sync-idl`. 아래 "웹 앱 (app/)"을 본다

- 단위 테스트 (정수 연산과 반올림)

    ```sh
    cargo test -p staple_vault --lib
    ```

- 통합 테스트 (로컬 validator를 띄워서 돌린다)

    ```sh
    anchor test --validator legacy
    ```

    - Anchor 1.2.2의 기본 validator는 surfpool이다. `--validator legacy`가 `solana-test-validator`를 쓴다
    - 지갑이 `~/.config/solana/id.json`에 없으면 `--provider.wallet <키 파일>`을 붙인다
    - validator는 RPC 8899, faucet 9900, gossip 8801, 그 밖의 포트 8802~8852를 쓴다(`Anchor.toml`의 `[test.validator]`). gossip을 기본값 8000에 두면 같은 컴퓨터에 다른 validator가 떠 있을 때 시작하지 못한다. 시연 스크립트 두 개도 같은 포트를 쓴다

- 결함 주입 (프로그램에 결함을 하나씩 넣고 위 두 테스트를 돌린다. 결함 48개에 4시간쯤, 하나에 약 5분)

    ```sh
    WORK="$(mktemp -d)"
    git archive HEAD | tar -x -C "$WORK"
    ln -s "$PWD/node_modules" "$WORK/node_modules"
    mkdir -p "$WORK/target/deploy" && cp target/deploy/*-keypair.json "$WORK/target/deploy/"
    python3 scripts/fault-injection.py --work "$WORK" --out docs/test-runs-baskets
    ```

    - 스크립트는 따로 풀어 둔 사본의 소스만 고쳤다가 결함마다 되돌린다. 결과는 `--out` 폴더에 덮어쓴다(빼면 `hackathon/test-runs/`, 예선 제출 때의 20개 결과가 있다)
    - 지갑이 `~/.config/solana/id.json`에 없으면 `--wallet <키 파일>`을 붙인다
    - 결함 목록, 결과 표, 지난 측정과 견준 값은 [hackathon/test-log.md](hackathon/test-log.md)에 있다

- 시연 (validator 시작 → 프로그램 배포 → 예치 → NAV → 상환 → 종료)

    ```sh
    bash scripts/demo-local.sh
    ```

    - 단계마다 Enter를 기다리게 하려면(영상 녹화용) `STPL_DEMO_PAUSE=1`을 앞에 붙인다
    - 끝난 뒤 validator를 켜 두려면 `STPL_KEEP_VALIDATOR=1`을 붙인다. Solana Explorer의 Custom RPC로 트랜잭션을 볼 수 있다
    - 결과는 `hackathon/demo-log.md`에 덮어쓴다

- 데모 영상 녹화용 시연 (준비 → validator 시작 → 배포 → 예치 → NAV → 한도 거절 → 가격 갱신 → 상환 → 권한 거절 → 정리)

    ```sh
    bash scripts/record-demo.sh
    ```

    - 장면마다 제목 한 줄과 핵심 값(NAV, 잔액, 트랜잭션 서명 앞부분)만 보여 준다. 성공은 초록, 거절은 빨강이다
    - 대본의 장면 길이에 맞춰 약 3분으로 돌리려면 `STPL_REC_PAUSE=script`를 앞에 붙인다
    - 녹화 방법과 옵션은 [hackathon/demo-video-script.md](hackathon/demo-video-script.md)에 있다. `hackathon/demo-log.md`는 건드리지 않는다

## 시연 결과 요약

[hackathon/demo-log.md](hackathon/demo-log.md)의 2026-12-08 실행에서 옮겼다. 자산은 모두 모의 토큰이다.

| 단계 | 결과 |
| --- | --- |
| 투자자 A가 1,000 mUSDC 예치 | 999.999000 STAPLE 수령, NAV 1,000.000000 USD |
| 투자자 B가 60 BPLR 예치 (개당 10 USD) | 600.000000 STAPLE 수령, NAV 1,600.000000 USD |
| 투자자 B가 BPLR 10개 추가 예치 시도 | 거절 `WeightCapExceeded` (비중 한도 40%) |
| 운영사가 BPLR 가격을 10.25 USD로 갱신 | NAV 1,615.000000 USD, STAPLE 1개 = 1.009375 USD |
| 투자자 A가 500 STAPLE 상환 | 312.500000 mUSDC + 18.750000000 BPLR 수령, NAV 1,110.312500 USD |
| 투자자 A가 가격 변경 시도 | 거절 `Unauthorized` |

- BPLR(Busan Port Logistics Receivable)은 Token-2022로 발행했고 이름과 기호를 온체인 메타데이터에 넣었다
- 로컬 배포 실측: 프로그램 크기 313,704바이트, 배포에 든 SOL 2.18729536 (대부분 프로그램 계정 임대료)
- 트랜잭션별 수수료와 연산량은 hackathon/demo-log.md에 있다

## 웹 앱 (app/)

랜딩 페이지(`/`)와 금고 앱(`/app/`)이다. Vite 6, React 18, Solana wallet-adapter, Anchor IDL 클라이언트(`@anchor-lang/core` 1.2.2)로 만들었다. 개발 기본값은 로컬 validator이고, 공개 앱은 devnet으로 빌드해 GitHub Pages에 올린다(아래 "devnet 배포와 공개 앱").

### 로컬에서 돌리기

저장소 루트에서 돌린다.

```sh
anchor build                          # target/deploy에 프로그램(.so)과 프로그램 키가 있어야 한다
bash app/scripts/localnet.sh          # validator 시작(포트 8899) → 프로그램 배포. validator는 켜 둔다
cd app && yarn install && yarn dev    # http://localhost:5173/ 랜딩, http://localhost:5173/app/ 앱
```

- 새로 클론해 `anchor keys sync`로 프로그램 ID가 바뀌었다면 `yarn dev` 전에 `yarn sync-idl`을 한 번 돌린다(`app/` 안에서)
    - 앱은 `app/src/idl/staple_vault.json`의 주소로 프로그램을 찾는다. 이 단계를 빼면 앱이 저장소의 원래 ID(`B9Gvy3Yb…`)를 찾다가 "프로그램이 배포돼 있지 않다"로 멈춘다. `localnet.sh`도 두 주소가 다르면 경고한다
    - IDL을 바꾸지 않으려면 `VITE_STPL_PROGRAM_ID=<새 프로그램 ID> yarn dev`로 줘도 된다

- 앱에서 "데모 지갑 연결" 다음 "데모 금고 만들기"를 누르면 시연과 같은 금고가 생긴다
    - 모의 자산 mUSDC(SPL Token)와 BPLR(Token-2022, 온체인 메타데이터)를 만들고 발행 권한을 faucet PDA로 넘긴다
    - 금고 생성, 자산 등록, faucet 열기를 지갑 서명 한 번으로 한다
- 금고가 열리면 화면 위 시작 안내 1단계("모의 토큰 받기")에서 SOL과 모의 토큰을 받고, 데모 지갑을 여러 개 만들어 투자자를 바꿔 가며 예치와 상환을 한다
    - 모의 토큰은 faucet에서 지갑마다 한 번 받는다(1,000 mUSDC, 100 BPLR)
- 트랜잭션마다 서명이 Solana Explorer(Custom RPC) 링크로 남고, 실패하면 프로그램 오류 이름과 한국어 설명이 나온다
- 상태 보기와 끄기

    ```sh
    bash app/scripts/localnet.sh status
    bash app/scripts/localnet.sh stop
    ```

- 8899 포트를 다른 validator가 쓰고 있으면 포트를 바꾼다. 앱에는 같은 RPC 주소를 준다

    ```sh
    STPL_RPC_PORT=18899 bash app/scripts/localnet.sh
    cd app && VITE_STPL_RPC_URL=http://127.0.0.1:18899 yarn dev
    ```

- `localnet.sh`는 `scripts/demo-local.sh`와 같은 `solana program deploy` 명령(버퍼 키를 파일로 넘김)으로 배포한다. validator 원장과 배포용 임시 지갑은 `app/.localnet/<포트>/`에 두고 커밋하지 않는다

### 지갑

- 데모 지갑: 브라우저가 만든 임시 키다. 확장 프로그램 없이 시연할 수 있다
    - 키는 이 브라우저의 localStorage에만 있다. 로컬 validator 시연 전용이고 실제 자산에 쓰면 안 된다
    - 모의 자산 mint를 만들 때 수수료를 내는 임시 키도 같은 곳에 있다. 만든 직후 발행 권한을 faucet PDA로 넘기므로 이 키로 더 발행하지는 못한다
    - devnet 빌드에서는 데모 지갑이 빠진다. 수수료 SOL을 줄 곳이 없어서다. 지갑 없이 읽기 전용으로 보거나 Phantom, Solflare를 쓴다
- Phantom, Solflare: 오른쪽 위 지갑 메뉴에서 고른다. 지갑의 네트워크를 앱과 같은 클러스터로 맞춘다
    - devnet에서 쓰려면 지갑을 devnet으로 바꾸고 수수료용 devnet SOL을 https://faucet.solana.com 에서 받는다

### 환경변수

`app/.env.local`에 쓰거나 `yarn dev` 앞에 붙인다.

| 변수 | 기본값 | 뜻 |
| --- | --- | --- |
| `VITE_STPL_CLUSTER` | `localnet` | `localnet` 또는 `devnet`. devnet이면 데모 지갑과 SOL 에어드롭을 빼고 탐색기 링크를 devnet으로 건다 |
| `VITE_STPL_RPC_URL` | localnet `http://127.0.0.1:8899`, devnet `https://api.devnet.solana.com` | RPC 주소 |
| `VITE_STPL_PROGRAM_ID` | `app/src/idl/staple_vault.json`의 주소 | 프로그램 ID |
| `VITE_STPL_VAULT_ADMIN` | localnet 없음, devnet은 `app/src/deployments/devnet.json`의 관리자 | 처음 열 금고의 관리자 주소. 주소창의 `?admin=`이 먼저다 |

- devnet으로 띄우기: `yarn dev --mode devnet`. 모드 이름 `devnet`이 `VITE_STPL_CLUSTER=devnet`과 같다
- 하위 경로에 올릴 때는 빌드에 `STPL_BASE=/<경로>/`를 준다(GitHub Pages는 `/staple-solana-busan/`)

### 확인 명령

`app/`에서 돌린다.

```sh
yarn typecheck
yarn build                                          # dist/에 랜딩과 앱 (로컬 validator용)
yarn build:devnet                                   # 같은 것을 devnet 모드로
STPL_RPC_URL=http://127.0.0.1:8899 yarn e2e         # 앱과 같은 클라이언트 코드로 시연 시나리오를 validator에서 다시 돌린다
yarn sync-idl                                       # 프로그램을 고치고 anchor build 한 뒤 IDL과 타입을 app/src/idl로 복사
```

- `yarn e2e`는 금고 생성, faucet 받기와 두 번째 거절, 예치 두 번, 비중 한도 거절(`WeightCapExceeded`), 가격 갱신, 상환, 권한 거절(`Unauthorized`)을 차례로 하고 숫자가 위 "시연 결과 요약"과 같은지 본다

### app/ 구성

```text
app/
  index.html          랜딩 (스크립트 없이 읽힌다)
  app/index.html      금고 앱 진입점
  src/lib/            PDA 주소, 단위 계산(bigint), 트랜잭션 빌더, 오류 23개의 한국어 설명
  src/dapp/           앱 화면 (금고 상태, 예치, 상환, 관리자, 내 지갑, 작업 기록)
  src/landing/        랜딩 스타일
  src/idl/            anchor build가 만든 IDL과 타입의 복사본
  src/deployments/    devnet 시연 금고의 공개 주소 (devnet-init.ts가 쓴다)
  public/screens/     랜딩에 쓴 앱 화면 캡처 (로컬 validator에서 찍음)
  scripts/            localnet.sh, e2e-localnet.ts, sync-idl.mjs, devnet-deploy.sh, devnet-init.ts, devnet-smoke.ts
```

## devnet 배포와 공개 앱

1. 배포 지갑에 devnet SOL을 1개 이상 받는다 (https://faucet.solana.com, 사람이 직접. devnet RPC 에어드롭은 닫혀 있다)
    - 2026-12-08 실측: 프로그램 배포 0.810 SOL(programdata 임대료 0.808), 시연 금고 0.011 SOL, 시험 지갑에 보낸 0.05 SOL
    - devnet 임대료는 로컬 validator의 약 3분의 1이다. 로컬에서 잰 배포 비용(2.19 SOL)보다 훨씬 싸다
2. 프로그램 배포. 끊기면 같은 명령을 다시 돌린다(버퍼 키를 `app/.devnet/`에 남겨 이어 쓴다)
    - programdata를 프로그램 크기에 맞추고(`--max-len`), 잔액이 모자라면 버퍼를 만들기 전에 멈춘다
    - 쓰기 트랜잭션은 리더 노드로 바로 보낸다. 공개 RPC로 보내면 요청 수 제한(429)에 걸려 멈춘다

    ```sh
    anchor build
    bash app/scripts/devnet-deploy.sh
    ```

    - 키 경로 기본값: 배포 지갑 `~/.config/solana/stpl-hackathon/devnet-admin.json`, 프로그램 키 `~/.config/solana/stpl-hackathon/staple_vault-program-keypair.json`. `STPL_DEVNET_KEYPAIR`, `STPL_PROGRAM_KEYPAIR`로 바꾼다
3. 시연 금고 만들기: 모의 자산 두 개, 금고, 자산 등록과 가격, faucet, 관리자의 시드 예치(1,000 mUSDC, 60 BPLR). 공개 주소를 `app/src/deployments/devnet.json`에 쓴다

    ```sh
    cd app && yarn devnet:init
    ```

4. 확인: 시험 지갑으로 faucet 받기, 예치, 상환을 한 번씩 한다

    ```sh
    yarn devnet:smoke
    ```

5. 공개 앱: main에 push하면 `.github/workflows/pages.yml`이 `yarn build:devnet`으로 빌드해 GitHub Pages에 올린다. 비밀값은 쓰지 않는다
- CLI 시연(`scripts/demo.ts`)도 devnet에서 돈다: `STPL_RPC_URL=https://api.devnet.solana.com STPL_WALLET=<devnet 지갑> yarn demo`. 한 번에 약 0.62 SOL이 나간다(로컬 임대료 기준 실측. devnet은 더 적다)
- 메인넷 배포와 실제 자산 사용은 이 MVP의 범위가 아니다

## 라이선스

[Business Source License 1.1](LICENSE). 비상업적 평가·연구·교육·해커톤 심사와 devnet·로컬 실행은 허용하고, 프로덕션·메인넷 운영은 허용하지 않는다. 공개 4년 뒤인 2030-12-09에 GPL-2.0-or-later로 바뀐다.

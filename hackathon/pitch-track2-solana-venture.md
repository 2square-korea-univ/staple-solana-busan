# 트랙 2 (Solana Venture) 소개서 — STAPLE: 솔라나 위의 멀티자산 금고

프로그램에 관한 수치는 모두 로컬 validator 실행 결과([demo-log.md](demo-log.md))와 테스트 결과에서 옮겼다. devnet 배포 정보는 저장소 [README](../README.md)의 "현재 상태"에 있다. "시장과 경쟁" 절의 외부 수치는 2026-12-07에 DefiLlama와 각 서비스 공식 문서에서 조회했고, 출처를 그 절에 적었다. 매출 전망은 넣지 않았다.

## 한 줄 소개

- 여러 자산을 금고 하나에 맡기고 토큰 하나(STAPLE)로 보유하는 운용 프로토콜. 금고는 누구나 만들 수 있고, 자산 슬롯에는 스테이블코인부터 실물자산 토큰까지 담는다

## 문제

- 자산을 여러 개 들고 있는 일은 번거롭다
    - 자산마다 지갑 잔액, 가격, 비중을 따로 본다
    - 묶음 상품을 쓰려면 운영자를 믿어야 하는데, 내 몫이 얼마인지와 나갈 수 있는지를 직접 확인하기 어렵다
- 바스켓을 만들어 팔고 싶은 쪽(운용사, 핀테크, RWA 발행사)은 회계와 발행, 상환을 직접 만들어야 한다
- 솔라나에는 토큰 표준(Token-2022)과 낮은 수수료가 있지만, "여러 자산 → 한 토큰"을 공통으로 처리하는 단순한 금고 계층이 필요하다

## 제품

- 금고(vault)
    - 서명자가 `initialize_vault`를 부르면 그 사람의 금고와 STAPLE 지분 mint가 생긴다
    - 금고 주소가 관리자 키에서 나오므로 남이 가로챌 수 없고, 운영사마다 자기 금고를 가진다
- 자산 슬롯
    - 금고당 최대 8개. 슬롯마다 가격, 예치 한도, 비중 한도
    - SPL Token과 Token-2022를 모두 받는다
- 사용자 경험
    - 예치: 자산 하나를 넣고 STAPLE을 받는다
    - 조회: NAV와 STAPLE 1개 가격을 온체인에서 읽는다
    - 상환: STAPLE을 태우고 금고의 모든 자산을 지분 비율대로 받는다
- 사용자가 믿어야 하는 범위를 좁혔다
    - 관리자가 할 수 있는 일: 자산 등록, 가격 쓰기, 한도 바꾸기
    - 관리자 명령에 없는 것: 예치된 자산 인출, 상환 끄기, 상환 수량 변경
    - 그래도 믿어야 하는 것: 자산 발행사의 동결 권한과 Token-2022 확장, 배포 키의 프로그램 업그레이드 권한. 등록할 자산은 관리자가 고르므로, 관리자가 동결 권한을 가진 자산을 등록하면 상환이 막힐 수 있다
    - 반올림은 항상 금고(남은 보유자)에 유리한 쪽이라 끝수를 노려 예치와 상환을 되풀이해도 이득이 나지 않는다

## 지금 돌아가는 것 (모의 토큰)

- devnet에 배포했다(2026-12-08). 누구나 공개 웹 앱에서 시연 금고를 써 볼 수 있다
    - 공개 앱: https://2square-korea-univ.github.io/staple-solana-busan/app/
    - 프로그램 `B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7`, 시연 금고 `9W8yiA9RfuyGwZ16CxKvfz5x8h65uHDJJLhBh2iHLsP6`
    - 지갑 없이 금고 상태를 읽는다. 예치와 상환은 devnet으로 맞춘 지갑(Phantom, Solflare)과 수수료용 devnet SOL이 필요하고, 모의 토큰은 앱에서 지갑당 한 번 받는다
    - faucet 받기, 예치, 상환을 시험 지갑으로 devnet에서 한 번씩 확인했다(`yarn devnet:smoke`)
- 아래 표는 로컬 validator 시연 기록이다

| 단계 | 결과 |
| --- | --- |
| 투자자 A가 1,000 mUSDC 예치 | 999.999000 STAPLE 수령, NAV 1,000 USD |
| 투자자 B가 60 BPLR(모의 RWA, 개당 10 USD) 예치 | 600 STAPLE 수령, NAV 1,600 USD |
| 한도를 넘는 예치 시도 | 거절 (비중 한도 40%) |
| 운영사가 BPLR 가격을 10.25 USD로 갱신 | NAV 1,615 USD, STAPLE 1개 = 1.009375 USD |
| 투자자 A가 500 STAPLE 상환 | 312.5 mUSDC + 18.75 BPLR 수령 |
| 권한 없는 가격 변경 시도 | 거절 |

- 통합 테스트 49개, 단위 테스트 11개 통과
- 결함 주입: 프로그램에 결함을 하나씩 넣은 20회 모두 테스트가 실패했다(측정 기록 [test-log.md](test-log.md))
- 프로그램 크기 313,704바이트, 로컬 배포에 든 SOL 2.18729536
- 시연의 예치와 상환 트랜잭션 수수료는 각각 10,000 lamports(서명 2개, 로컬 실측)

## 사업 모델 (예정 정책)

- MVP 코드에는 수수료가 없다. 아래는 예정 정책이다
- 수수료
    - 예치: 0%
    - 상환: 0.1% (10 bps)
    - 성과 수수료: 10% (1,000 bps). 최고점(HWM) 기준이라 손실을 회복하기 전에는 받지 않는다
- 고객 1: 금고 운영사 (운용사, 핀테크, RWA 발행사)
    - 자기 바스켓을 금고로 만들고 STAPLE 형태의 지분 토큰을 발행한다
- 고객 2: 최종 사용자
    - 직접 운영하는 대표 금고(스테이블코인 + 선별한 RWA)를 통해 예치한다
- 확장 방향
    - 결제와 소비자 앱에 "남는 잔액을 금고에 넣어 두기"를 붙인다
    - 금고 운영사가 수수료를 대신 내는 상환(수수료 납부자 분리)은 주소 조회 테이블을 붙이면 된다. 지금은 슬롯 8개 금고에서 트랜잭션 크기를 넘는다(테스트로 확인)

## 시장과 경쟁

- 이 절의 외부 수치는 모두 2026-12-07(21:00 KST 전후)에 조회했다. 출처는 수치 옆과 절 끝 목록에 있다. 금액은 USD다
- 시장 수치는 솔라나 전체의 크기다. STAPLE이 가져갈 몫을 추정한 값이 아니다

### 대상 시장

- 최종 사용자: 솔라나에서 스테이블코인과 토큰화 자산을 들고 있고, 여러 자산을 토큰 하나로 보유하려는 사람
- 운영사: 자산 묶음을 상품으로 내려는 운용사, 핀테크, RWA 발행사

### 시장 규모

- 솔라나의 달러 스테이블코인 공급량: 약 122.5억 USD, 체인 가운데 4위 ([DefiLlama 체인별 스테이블코인](https://stablecoins.llama.fi/stablecoinchains), 2026-12-07 조회)
    - 앞선 체인: Ethereum 약 1,269.9억, Tron 약 925.1억, BSC 약 125.0억
    - 솔라나 안에서는 USDC 약 65.0억, USDT 약 18.4억 ([DefiLlama 스테이블코인 목록](https://stablecoins.llama.fi/stablecoins?includePrices=false), 2026-12-07 조회)
- 솔라나 DeFi TVL: 약 42.1억 USD, 체인 가운데 2위 ([DefiLlama 체인별 TVL](https://api.llama.fi/v2/chains), 2026-12-07 조회)
    - 1위 Ethereum 약 330.0억, 3위 Tron 약 37.9억
- 1년 전 같은 날과 비교하면 둘 다 줄었다
    - 스테이블코인: 2025-12-07 약 155.0억 → 2026-12-07 약 123.6억 ([DefiLlama 솔라나 스테이블코인 시계열](https://stablecoins.llama.fi/stablecoincharts/Solana), 2026-12-07 조회)
    - TVL: 2025-12-07 약 84.8억 → 2026-12-07 약 41.8억 ([DefiLlama 솔라나 TVL 시계열](https://api.llama.fi/v2/historicalChainTvl/Solana), 2026-12-07 조회)
    - 시계열의 마지막 값은 위 순위의 값(122.5억, 42.1억)과 조금 다르다. 같은 날 조회한 서로 다른 API의 값이다
- 금고와 수익 상품에 가까운 분류의 솔라나 TVL. [DefiLlama 프로토콜 목록](https://api.llama.fi/protocols)(2026-12-07 조회)을 분류와 체인으로 집계했다

| DefiLlama 분류 | 프로토콜 수 | 솔라나 TVL (백만 USD) | 가장 큰 곳 (백만 USD) |
| --- | --- | --- | --- |
| Lending | 24 | 2,079.3 | Kamino Lend 1,014.4, Jupiter Lend 899.1 |
| Risk Curators | 7 | 446.0 | Sentora Curator 348.9 |
| RWA | 10 | 242.0 | Huma 233.0 |
| Basis Trading | 5 | 239.9 | Solstice 187.5 |
| Yield | 27 | 112.4 | Exponent Yield Exchange 43.8 |
| Onchain Capital Allocator | 9 | 66.4 | Perena Vaults 21.8 |
| Yield Aggregator | 10 | 58.3 | Meteora vaults 33.5 |
| Liquidity Manager | 4 | 55.1 | Kamino Liquidity 53.9 |
| Indexes | 3 | 2.3 | SoSoValue Indexes 1.6 |

- 표 읽는 법
    - 프로토콜 수는 솔라나 TVL이 0보다 큰 곳만 셌다
    - 분류 값은 서로 더하지 않는다. 분류끼리 자금이 겹칠 수 있고(Kamino 문서: 큐레이터 금고의 자금은 Kamino 대출 시장에 배분된다), 체인 TVL 42.1억과도 집계 기준이 달라 합이 맞지 않는다
- 해석 (출처의 수치가 아니라 이 문서의 판단)
    - 금고형 자금은 대부분 토큰 하나를 대출 시장에 넣는 상품(Lending, Risk Curators)에 있다
    - 여러 자산을 토큰 하나로 묶는 Indexes 분류는 3곳 합계 약 230만 USD다(SoSoValue Indexes 1.6, DiversiFi 0.5, Symmetry 0.1 백만 USD). 큰 사업자가 없는 자리이지만, 수요가 아직 확인되지 않았다는 뜻이기도 하다
    - 규모가 큰 멀티자산 단일 토큰의 예는 Jupiter JLP다(DefiLlama의 Jupiter Perpetual Exchange TVL 527.2 백만 USD). 자산 묶음에 수익원(거래 수수료)이 붙어 있다. STAPLE MVP에는 수익원이 없다

### 비교 대상 서비스

| 서비스 | 솔라나 TVL (백만 USD) | 무엇을 하나 | STAPLE과의 차이 |
| --- | --- | --- | --- |
| Kamino | Kamino Lend 1,014.4, Kamino Liquidity 53.9 | 초과담보 대출 시장. Lending Vaults는 금고 하나가 토큰 하나를 받고, 큐레이터가 그 자금을 Kamino 대출 시장에 나눠 넣는다. 지분은 NAV 기준으로 발행하고 상환한다. Liquidity는 집중 유동성 포지션을 자동으로 운용한다 | Kamino 금고는 금고 하나에 토큰 하나다. STAPLE은 금고 하나에 여러 자산(최대 8개)을 담아 토큰 하나로 낸다. Kamino 금고의 출금은 대출 시장에 남은 유동성에 달려 있고, 부족하면 늦어질 수 있다고 문서가 적는다. STAPLE 상환은 금고가 들고 있는 자산을 지분 비율대로 바로 준다. 반대로 STAPLE MVP는 자산을 굴리지 않아 수익이 없다 |
| Project 0 (구 marginfi) | Project 0 Lending 37.6, marginfi Lending 22.0 (DefiLlama가 deprecated로 표시) | marginfi 프로그램 위의 통합 마진 계정. Project 0, Kamino, Jupiter Lend에 넣은 자산을 합쳐 담보로 보고 Project 0의 풀에서 빌린다 | 대출과 마진 상품이고, 여러 자산을 묶은 토큰을 발행하지 않는다. STAPLE에는 대출, 레버리지, 청산이 없다 |
| Drift 금고 (drift-vaults) | Drift Trade 0.5 | 위임받은 매니저 한 명이 예치금으로 Drift에서 주문을 내는 풀. 예치자는 수수료를 뺀 지분 비율만큼 받고, 출금은 요청, 대기 기간, 인출 순서다. 문서가 예치자는 매니저를 믿어야 한다고 적는다. 2026-12-07 현재 Drift 문서 주소는 Velocity 문서로 넘어간다. Velocity 문서는 Drift 프로그램이 멈춰 있고 온체인 상태를 이어받지 않았다고 적는다 | STAPLE에는 자산을 운용하는 위임자가 없다. 관리자 명령은 자산 등록, 가격, 한도뿐이고 예치된 자산을 옮기는 명령은 없다. 상환에 대기 기간이 없다. 대신 가격을 관리자가 쓰므로 예치 가격은 관리자를 믿어야 한다 |
| Jupiter JLP | Jupiter Perpetual Exchange 527.2 | 여러 자산(SOL, ETH, wBTC, USDC, JupUSD)이 든 풀의 지분 토큰. 풀은 Jupiter Perps 거래자의 상대방이고, JLP 값에는 거래자 손익과 수수료의 75%가 들어간다. 소각할 때 받을 자산 하나를 고르고, 수수료는 풀 안 비중에 따라 달라진다 | 여러 자산을 토큰 하나로 낸다는 점은 같다. JLP는 풀 자산이 정해져 있고 보유자가 거래자 손익을 떠안는다. STAPLE은 금고를 만든 쪽이 자산 슬롯(RWA 토큰 포함)을 정하고, 파생상품 상대방 위험이 없다. MVP의 상환은 가격과 수수료 없이 바스켓 전체를 비율대로 준다 |
| Symmetry | Symmetry 0.1 | 멀티토큰 금고 인프라. 금고가 토큰을 최대 100개 담고 목표 비중을 두며 금고 토큰을 발행한다. 오라클(Pyth 등)로 값을 매기고, 예치, 출금, 리밸런싱을 키퍼가 처리하는 여러 단계 경매로 진행한다 | 구조가 가장 가깝다. STAPLE은 예치와 상환이 각각 트랜잭션 한 번이고 키퍼가 필요 없다(예치는 관리자가 쓴 가격이 유효 시간 안일 때만 된다). 상환은 가격을 쓰지 않는다. 자산별 수량 한도와 비중 한도를 예치 때 프로그램이 막는다. 반대로 STAPLE에는 리밸런싱과 오라클이 아직 없고 슬롯은 8개까지다 |
| Lulo | Lulo 19.5 | 스테이블코인 예치금을 규칙(TVL과 금리)에 따라 여러 대출 프로토콜에 나눠 넣는다. Protected와 Boost 두 가지이고 Boost가 손실을 먼저 떠안는다 | 스테이블코인을 넣는 수익 상품이다. STAPLE은 종류가 다른 자산(스테이블코인, RWA 토큰)을 한 금고에 담는다. STAPLE MVP는 외부 프로토콜에 자금을 넣지 않아 그쪽 위험이 없고, 수익도 없다 |
| Meteora Dynamic Vault | Meteora vaults 33.5 | 토큰 하나를 받는 금고(문서가 legacy로 분류). LP 토큰을 발행하고, 운영자가 승인된 전략으로 자금을 옮긴다 | 금고 하나에 토큰 하나다. 나머지 차이는 Kamino Lending Vaults, Lulo와 같다 |

- TVL은 [DefiLlama 프로토콜 목록](https://api.llama.fi/protocols)의 솔라나 값이다(2026-12-07 조회). "무엇을 하나"는 아래 각 서비스 공식 문서에서 옮겼다(2026-12-07 조회)
- "STAPLE과의 차이"에는 지금 프로그램에 구현돼 있고 테스트나 시연으로 확인한 것만 적었다

### 이 프로그램에서 확인되는 차이

- 상환이 가격을 쓰지 않고, 상환을 끄는 관리자 명령이 없다(바스켓 비례). 자산 발행사의 동결과 프로그램 업그레이드 권한은 신뢰 가정이다
- RWA 토큰과 스테이블코인을 같은 슬롯 구조로 다룬다
- 한도(수량, 비중)와 가격 유효 시간이 프로그램 안에 있다
- 예치와 상환이 각각 트랜잭션 한 번으로 끝난다. 키퍼와 대기 기간이 없다
- 통합 테스트 49개와 단위 테스트 11개가 예치, 상환, NAV, 권한, 반올림 경계, 시연용 faucet을 확인한다
- 비교 대상 여러 곳에 있고 이 MVP에 없는 것: 수익원, 오라클 가격, 리밸런싱, 수수료, 외부 감사, 공개 네트워크 배포

### 출처 (모두 2026-12-07 조회)

- DefiLlama 공개 API
    - 체인별 TVL: <https://api.llama.fi/v2/chains>
    - 솔라나 TVL 시계열: <https://api.llama.fi/v2/historicalChainTvl/Solana>
    - 체인별 스테이블코인 공급량: <https://stablecoins.llama.fi/stablecoinchains>
    - 스테이블코인별 체인 공급량: <https://stablecoins.llama.fi/stablecoins?includePrices=false>
    - 솔라나 스테이블코인 시계열: <https://stablecoins.llama.fi/stablecoincharts/Solana>
    - 프로토콜 목록(분류, 체인별 TVL): <https://api.llama.fi/protocols>
- Kamino 문서
    - Lending Vaults: <https://docs.kamino.com/products/lending-vaults.md>, <https://docs.kamino.com/products/lending-vaults/how-it-works.md>, <https://docs.kamino.com/products/lending-vaults/curators.md>
    - Borrow: <https://docs.kamino.com/products/borrow.md>
    - Liquidity: <https://docs.kamino.com/products/liquidity.md>
- Project 0 문서: <https://docs.0.xyz/llms.txt>, <https://docs.0.xyz/llms.mdx/introduction/what-is-project-0>
- Drift 금고 위키: <https://github.com/drift-labs/drift-vaults/wiki>
- Velocity 문서(Drift에서 옮겨 오기): <https://docs.velocity.exchange/developers/migrate-from-drift.md>
- Jupiter 문서: <https://docs.jup.ag/user-docs/earn/jlp.md>, <https://docs.jup.ag/user-docs/earn/jlp/earn.md>
- Symmetry 문서: <https://docs.symmetry.fi/concepts/overview.md>
- Lulo 문서: <https://www.lulo.fi/docs>, <https://www.lulo.fi/docs/how-it-works>
- Meteora 문서: <https://docs.meteora.ag/legacy-products/dynamic-vault/what-is-dynamic-vault.md>

## 팀

- 팀 이름: STAPLE
- 구성원: 이승현 (Founder & Builder)
    - 컴퓨터공학 박사 수료, 지능형 블록체인 연구실
- 공개 앱과 저장소 주소: 발표 장표(`deck/staple-deck.pdf`) 마지막 장
- 이 저장소에서 확인되는 것
    - 금고 회계의 기준이 토큰 잔액이 아니라 금고가 인정한 수량(장부)이다
    - 연산마다 반올림 방향을 정해 표로 남기고 테스트로 고정했다
    - 통합 테스트 49개, 단위 테스트 11개, 결함 주입 측정 기록, 스크립트가 쓴 시연 기록이 저장소에 있다

## 로드맵

- 지금 (2026-12-08)
    - devnet 배포, 시연 금고, 공개 웹 앱(예치, NAV, 상환, 모의 토큰 받기)
- 다음 단계
    - Pyth 가격 연동
    - 수수료(위 예정 정책), 관리자 다중서명과 타임락
    - 자산별 분리 상환, transfer hook 토큰 지원
    - 운용 기능: 전략 배치, 리밸런싱
- 그다음
    - 메인넷 전에 업그레이드 권한을 다중서명으로 옮겨 잠그고, 등록할 수 있는 자산의 Token-2022 확장을 제한한다
    - 외부 감사 후 메인넷. 목표는 2027년 상반기다

## 솔직한 한계

- 가격은 관리자가 쓴다. 저장된 가격이 시장과 벌어지면 예치자가 유리하거나 불리하다
- MVP에는 수수료가 없어서 가격 차이를 노린 "예치 후 바로 상환"을 막는 장치는 한도뿐이다
- 자산 발행사가 동결하거나 Token-2022 확장(Pausable, PermanentDelegate, transfer hook)으로 전송을 막으면 바스켓 상환 전체가 막힌다. 등록할 자산은 관리자가 고르므로, 관리자가 동결 권한을 가진 자산을 등록하면 관리자가 상환을 막을 수 있다
- 프로그램 업그레이드 권한이 배포 키에 있다. 권한이 살아 있는 동안 프로그램 규칙도 바뀔 수 있다
- 외부 감사를 받지 않았다

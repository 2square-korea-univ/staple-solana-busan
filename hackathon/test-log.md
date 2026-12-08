# 테스트와 결함 주입 측정 기록

발표 장표, 소개서, README, 랜딩 페이지의 테스트 수치와 로컬 배포 수치는 이 기록에서 옮겼다. 원본 출력은 [test-runs/](test-runs/)에 있다.

- 측정 대상: `main`의 커밋 `4593fcc`. 시연용 faucet 명령(`open_faucet`, `claim_faucet`)이 들어갔고, 독립 리뷰(2026-12-08)가 찾은 결함을 잡는 테스트 2개를 더한 뒤다
- 측정 시각: 2026-12-08 17:21~17:53 KST (원본 출력의 `started_at`, `finished_at`은 UTC)
    - 같은 날 오전(08:47~09:10 KST)에 커밋 `53d2df9`로 결함 18개를 잰 적이 있다. 그때와 견준 값은 아래 "지난 측정과 견준 값"에 있다
- 환경: macOS(arm64), Solana CLI 4.4.2, solana-test-validator 4.4.2, Anchor CLI 1.2.2, Rust 1.89.0, Node 24.16.0
- 작업 사본: 커밋을 `git archive`로 따로 풀어 둔 폴더. 스크립트가 시작과 끝에 사본의 프로그램 소스와 테스트가 커밋과 같은지 확인했다
    - 사본의 `Anchor.toml`은 validator 포트만 바꿨다(RPC 18899, faucet 19900, gossip 18801, 그 밖의 포트 18802~18852). 같은 컴퓨터의 다른 작업이 기본 포트를 쓸 수 있어서다. 테스트 코드는 포트를 직접 쓰지 않는다

## 기준 실행 (결함 없음)

| 명령 | 결과 | 원본 |
| --- | --- | --- |
| `cargo test -p staple_vault --lib` | 단위 테스트 11개 통과, 실패 0 | [baseline-unit.txt](test-runs/baseline-unit.txt) |
| `anchor test --validator legacy` | 통합 테스트 49개 통과, 실패 0 | [baseline-integration.txt](test-runs/baseline-integration.txt) |

- 합계 60개다. 통합 테스트는 faucet 명령을 넣기 전의 42개에 faucet 테스트 5개와 독립 리뷰가 찾은 결함을 잡는 테스트 2개가 더해졌다
    - redeem › rejects a share mint that is not the vault's, so fake shares cannot drain the vault
    - price validity window › rejects a deposit into a fresh slot while another slot's price is stale
- 같은 커밋으로 돌린 녹화용 시연의 준비 단계에서도 통합 49개, 단위 11개가 통과했다([record-demo-log.md](record-demo-log.md))

## 결함 주입

- 방법: 프로그램 소스에 결함 하나를 넣고 위 두 테스트를 돌린 뒤 소스를 되돌린다. 테스트가 하나라도 실패하면 그 결함을 검출한 것이다
- 명령: `python3 scripts/fault-injection.py --work <작업 사본>`. 작업 사본을 만드는 법은 [README](../README.md)의 "결함 주입"에 있다
- 결함마다 넣은 변경(diff)과 실패한 테스트 이름: [test-runs/fault-injection.md](test-runs/fault-injection.md). 같은 내용을 JSON으로 [test-runs/fault-injection.json](test-runs/fault-injection.json)에 남겼다

결과: 결함 20개 모두 검출했다.

| 번호 | 결함 | 단위 실패 | 통합 실패 | 판정 |
| --- | --- | --- | --- | --- |
| F01 | 상환 수량을 올림 | 2 | 5 | 검출 |
| F02 | set_price와 set_asset_config의 관리자 검사 제거 | 0 | 8 | 검출 |
| F03 | 예치 지분 계산의 분모 NAV를 내림 | 0 | 1 | 검출 |
| F04 | 예치 가치를 올림 | 0 | 3 | 검출 |
| F05 | 예치의 보관 계정 주소 검사 제거 | 0 | 5 | 검출 |
| F06 | 예치의 가격 유효 시간 검사 제거 | 0 | 2 | 검출 |
| F07 | 상환의 보관 계정 주소 검사 제거 | 0 | 1 | 검출 |
| F08 | 받은 수량 대신 보낸 수량을 장부에 기록 | 0 | 2 | 검출 |
| F09 | 비중 한도 검사 제거 | 0 | 8 | 검출 |
| F10 | 첫 예치에서 잠금 지분을 남기지 않음 | 1 | 2 | 검출 |
| F11 | 예치 한도 검사 제거 | 0 | 3 | 검출 |
| F12 | register_asset의 관리자 검사 제거 | 0 | 15 | 검출 |
| F13 | 상환 뒤 장부 수량을 줄이지 않음 | 0 | 3 | 검출 |
| F14 | 조회용 NAV를 올림 | 0 | 1 | 검출 |
| F15 | open_faucet의 관리자 검사 제거 | 0 | 3 | 검출 |
| F16 | open_faucet의 발행 권한 검사 제거 | 0 | 1 | 검출 |
| F17 | 같은 자산의 faucet을 다시 열 수 있게 함 | 0 | 1 | 검출 |
| F18 | 지갑당 한 번 받는 제한 제거 | 0 | 1 | 검출 |
| F19 | 상환의 지분 mint 검사(has_one = share_mint) 제거 | 0 | 3 | 검출 |
| F20 | 예치에서 다른 슬롯의 가격 유효 시간 검사 제거 | 0 | 1 | 검출 |

### 결함을 고른 기준

- F01~F14: 2026-12-07 측정(faucet 명령을 넣기 전 코드)에서 쓴 결함 14개를 같은 자리에 다시 넣었다. 반올림 방향, 관리자 검사, 보관 계정 주소 검사, 한도 검사, 장부 수량 갱신을 하나씩 깨뜨린다
- F15~F18: faucet 검사 가운데 빠지면 누군가 해서는 안 되는 일을 하게 되는 4개를 골랐다
    - 관리자가 아닌 사람이 faucet을 연다
    - 실제 자산처럼 발행 권한이 발행자에게 있는 mint로 faucet을 연다
    - faucet을 다시 열어 한 번에 받는 수량을 바꾼다
    - 한 지갑이 여러 번 받는다
- F19, F20: 독립 리뷰(2026-12-08)가 그때의 통합 테스트 47개를 모두 통과한다고 찾은 결함 2개다. 이 결함을 잡는 테스트 2개를 더하고 다시 넣었다
    - F19: 상환에서 지분 mint 검사가 빠지면, 아무나 만든 토큰을 지분처럼 내고 금고 자산을 받아 간다
    - F20: 예치에서 다른 슬롯의 가격 유효 시간 검사가 빠지면, 오래된 가격이 든 NAV로 지분을 계산한다
- 넣지 않은 faucet 검사: 수량 0 거절, 금고에 등록된 자산인지, 받는 토큰 계정의 소유자. 앞의 둘은 잘못된 입력을 막는 검사이고, 마지막은 빠져도 호출자가 자기 몫을 남의 계정으로 받는 것뿐이다

### 테스트 하나로만 잡힌 결함

아래 7개는 잡은 테스트가 하나뿐이다. 그 테스트가 빠지거나 약해지면 결함이 지나간다. 테스트를 더 보강할 곳이다.

| 번호 | 잡은 테스트 |
| --- | --- |
| F03 | nav › prices a later deposit at the NAV rounded up and rounds the shares down |
| F07 | redeem › rejects a token account passed in place of a reserve |
| F14 | nav › moves when the admin updates the RWA price, and the share price follows |
| F16 | faucet for demo tokens › refuses an asset whose mint authority is not the faucet |
| F17 | faucet for demo tokens › works for a Token-2022 asset and opens only once per asset |
| F18 | faucet for demo tokens › pays a fixed amount once per wallet and leaves the vault books alone |
| F20 | price validity window › rejects a deposit into a fresh slot while another slot's price is stale |

### 지난 측정과 견준 값

- 2026-12-08 오전 측정(커밋 `53d2df9`, 결함 18개)과 견주면 F01~F18의 실패 수는 F06 하나만 다르다. F06의 통합 실패가 1에서 2로 늘었다. 새 테스트 "rejects a deposit into a fresh slot while another slot's price is stale"도 이 결함을 잡아서다. 그래서 F06은 테스트 하나로만 잡힌 결함에서 빠졌고, 새로 넣은 F20이 들어갔다
- 2026-12-07 측정(faucet 명령을 넣기 전 코드)은 스크립트 없이 손으로 했고 원본 출력을 남기지 않았다. F01~F14의 실패 수는 F06을 빼면 그때와 같다

## 로컬 배포 실측

`scripts/demo-local.sh`를 같은 커밋으로 돌린 출력에서 배포 부분만 옮겼다. 지갑은 이 실행에서 만들고 버린 키다.

```text
[3/4] 프로그램 배포
Program Id: B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7

Signature: 5udn1NjvtiVMMqZ5R1A4sm8SkLCzo1CQWSfEJxTN4Am53dhggeGp1o86PhccxB38RKCmZaqL7H3pAX6FEQM2q2CF

      배포 뒤 잔액 97.81270464 SOL (배포 전 100 SOL)
      프로그램 크기 313704 바이트
```

- 배포에 든 SOL: 100 − 97.81270464 = 2.18729536. 대부분 프로그램 계정 임대료다
- 테스트 2개를 더하기 전 커밋 `53d2df9`에서도 같은 값이었다. 이번 커밋은 프로그램 코드를 바꾸지 않고 주석만 고쳤다
- faucet 명령을 넣기 전 값은 프로그램 크기 275,184바이트, 배포 1.91900616 SOL이었다
- 같은 실행의 시연 단계 기록이 [demo-log.md](demo-log.md)다. 금액과 수수료는 앞선 실행들과 같다. 연산량(CU)은 실행마다 트랜잭션 몇 개에서 조금씩 달라진다

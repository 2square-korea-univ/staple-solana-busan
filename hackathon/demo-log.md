# STAPLE 금고 시연 기록

`scripts/demo.ts`가 쓴 파일이다. 손으로 고치지 않는다. 다시 돌리면 덮어쓴다.

- 실행 시각: 2026-12-07T23:41:12.401Z
- RPC: http://127.0.0.1:8899
- 클러스터 genesis hash: 9LzBCBs6j1r3frnZQtx3d4pDqnTVaEDYN2W1hWCWabsy
- validator 버전: 4.4.2
- 프로그램 ID: B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7
- 금고: 29MtRxcfWxaehzsZtHv5y5BDSg9d5sV3fKR6sWN547xH
- STAPLE mint: 9NeQdazPcHFdCPp8TkMup4QYBFh6doMW994dx7Fyv1rv
- mUSDC mint: FbrKpDmZZAJEC6hqxgviDjqkL8vc7AJrRJXVz528f5AY
- BPLR mint: 33YnmvqxXpgM71shqwtyNbp9jHWhW2ASDGmAw3NjG5ud
- 시연 지갑이 쓴 SOL(수수료 + 계정 임대료 + 참여자 지급분): 0.618050040

## 1. 참여자 준비: 금고 운영사 1, 투자자 2

- 트랜잭션: `5rhQHu1Yj95jpiQ4Z6CHeSJHhLkpLDKWUYisV8fdLrns4iCJXiJ5u69SpRyTdchbebF926m5EmotiY42etFNQCCS`
- 수수료: 5000 lamports, 연산량: 450 CU

```text
  운영사   6ztCtwazW9QmAm2mgSGKX53FaYxSMrDcY3VdFC43Wist
  투자자 A DKh9VH17TzKxFVEhT26z1qQBhoE9rFJzV3iMWHZ2YkXh
  투자자 B 6yS6EcqBRpkfp6eVS7du71HXECYxfKDcHmxD5enArQE8
```

## 2. 모의 자산 발행: mUSDC(SPL Token)와 부산항 물류 매출채권 토큰 BPLR(Token-2022)

- 트랜잭션: `7RJexRBg5k82uBcH99nLvJo4MAz8wnEeUNXXdfy96UBnsMvFJNdsMmzRu9f5Vg4Gc9YxUgtgY5kT17nWETg7CmZ`
- 수수료: 10000 lamports, 연산량: 22192 CU
- 프로그램 로그: `Program log: Instruction: InitializeMint`

```text
  mUSDC mint FbrKpDmZZAJEC6hqxgviDjqkL8vc7AJrRJXVz528f5AY (자릿수 6)
  BPLR  mint 33YnmvqxXpgM71shqwtyNbp9jHWhW2ASDGmAw3NjG5ud (자릿수 9)
  BPLR 온체인 메타데이터: Busan Port Logistics Receivable (mock) / BPLR
  투자자 A에게 1000.000000 mUSDC 지급
  투자자 B에게 100.000000000 BPLR 지급
```

## 3. 금고 생성 (가격 유효 시간 1시간)

- 트랜잭션: `SfwetBgVEs1NJmx4fVCZcyXQm5ZAnqVvZsdnh4NnAMoXjNBaNFfSVHa6AmudBabms7Wq1ZgJxokS95hfzZ3Yvds`
- 수수료: 10000 lamports, 연산량: 19724 CU
- 프로그램 로그: `Program log: Instruction: InitializeVault`

```text
  금고        29MtRxcfWxaehzsZtHv5y5BDSg9d5sV3fKR6sWN547xH
  STAPLE mint 9NeQdazPcHFdCPp8TkMup4QYBFh6doMW994dx7Fyv1rv
```

## 4. 자산 등록: mUSDC (1.00 USD, 한도 1,000,000개, 비중 100%)

- 트랜잭션: `2GAdsQxTmuVvKnvrZ1N5DofXCkwCYyS1prhn7T1Kc9A3iL4ur7cUj1HAYQFv7Ejwi14C62QsWuFJLgzbeaZJnAXZ`
- 수수료: 10000 lamports, 연산량: 13225 CU
- 프로그램 로그: `Program log: Instruction: RegisterAsset`

## 5. 자산 등록: BPLR (10.00 USD, 한도 50,000개, 비중 40%, RWA 슬롯)

- 트랜잭션: `2mWqaBC2pAD9MJ8T8ooUFerk6U26u7XXDu1FJnuw9TerkMsBx16LW5gEyJpyXbqyBa2gt4Pnby2o4UahL9rGkAJW`
- 수수료: 10000 lamports, 연산량: 20919 CU
- 프로그램 로그: `Program log: Instruction: RegisterAsset`, `Program log: Instruction: InitializeAccount3`

```text
  NAV 0.000000 USD | 지분 총량 0.000000 STAPLE | STAPLE 1개 = 1.000000 USD
    슬롯 0 mUSDC: 수량 0.000000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 0.000000000, 가격 10.00000000 USD, 비중 한도 40%
```

## 6. 투자자 A가 1,000 mUSDC 예치

- 트랜잭션: `5PxDjj3KFsXURJzz8mMYb4akbZCFafC7xZbvVA2sHUpptjFNhaBwk3tf4Gnw1ysCgAAPJ4niGyiForkeS9crGyiL`
- 수수료: 10000 lamports, 연산량: 18747 CU
- 프로그램 로그: `Program log: Instruction: Deposit`

```text
  투자자 A 수령: 999.999000 STAPLE
  NAV 1000.000000 USD | 지분 총량 1000.000000 STAPLE | STAPLE 1개 = 1.000000 USD
    슬롯 0 mUSDC: 수량 1000.000000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 0.000000000, 가격 10.00000000 USD, 비중 한도 40%
```

## 7. 투자자 B가 60 BPLR 예치 (600 USD, 예치 뒤 비중 37.5%)

- 트랜잭션: `5LEXJ4xUfiE2GEjwc5MYZ79ToDNeeFcXVPdLsypq57iZTJ2iX7gapYo1umYZuSvstacgtHuVLJ2b9kSeVjXcADLm`
- 수수료: 10000 lamports, 연산량: 22316 CU
- 프로그램 로그: `Program log: Instruction: Deposit`, `Program log: Instruction: TransferChecked`

```text
  투자자 B 수령: 600.000000 STAPLE
  NAV 1600.000000 USD | 지분 총량 1600.000000 STAPLE | STAPLE 1개 = 1.000000 USD
    슬롯 0 mUSDC: 수량 1000.000000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 60.000000000, 가격 10.00000000 USD, 비중 한도 40%
```

## 8. 한도 확인: 투자자 B가 BPLR 10개를 더 넣으려 함 (비중 41.2% > 40%)


```text
  거절됨: WeightCapExceeded (Deposit would exceed the asset weight cap)
```

## 9. 운영사가 BPLR 가격을 10.00 → 10.25 USD로 갱신

- 트랜잭션: `4XJvtQRmVqkqVHNSSkWTeHvpjbUp7NSKLje6ubuZRtQAT59BQetX5jvLxDxTwgFBDRaz9DAQgyNmwbPhrsj1w3A5`
- 수수료: 10000 lamports, 연산량: 5569 CU
- 프로그램 로그: `Program log: Instruction: SetPrice`

```text
  NAV 1615.000000 USD | 지분 총량 1600.000000 STAPLE | STAPLE 1개 = 1.009375 USD
    슬롯 0 mUSDC: 수량 1000.000000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 60.000000000, 가격 10.25000000 USD, 비중 한도 40%
```

## 10. 투자자 A가 500 STAPLE 상환 (바스켓 비례)

- 트랜잭션: `3NWTLshLceKCm4vndGQ7sxDGHThNtmaTpZnyHZm3KTnZgSNDpku86uhCVCwuWTw5ndxgxedrez2na7tuX76nZv5v`
- 수수료: 10000 lamports, 연산량: 18716 CU
- 프로그램 로그: `Program log: Instruction: Redeem`, `Program log: Instruction: TransferChecked`

```text
  투자자 A 수령: 312.500000 mUSDC + 18.750000000 BPLR
  투자자 A 남은 지분: 499.999000 STAPLE
  NAV 1110.312500 USD | 지분 총량 1100.000000 STAPLE | STAPLE 1개 = 1.009375 USD
    슬롯 0 mUSDC: 수량 687.500000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 41.250000000, 가격 10.25000000 USD, 비중 한도 40%
```

## 11. 권한 확인: 투자자 A가 BPLR 가격을 바꾸려 함


```text
  거절됨: Unauthorized (Signer is not the vault admin)
  NAV 1110.312500 USD | 지분 총량 1100.000000 STAPLE | STAPLE 1개 = 1.009375 USD
    슬롯 0 mUSDC: 수량 687.500000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 41.250000000, 가격 10.25000000 USD, 비중 한도 40%
```

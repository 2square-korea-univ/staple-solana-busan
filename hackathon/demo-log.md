# STAPLE 금고 시연 기록

`scripts/demo.ts`가 쓴 파일이다. 손으로 고치지 않는다. 다시 돌리면 덮어쓴다.

- 실행 시각: 2026-12-07T04:03:30.319Z
- RPC: http://127.0.0.1:8899
- 클러스터 genesis hash: 46KXhrTRFLYz27yGz8Khus832aZxeCtVJ6zEcU4WiAus
- validator 버전: 4.4.2
- 프로그램 ID: B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7
- 금고: 92YD7AsK7goos8BX9SugyxSGXbKz2AauAFRVYk7qBb79
- STAPLE mint: 7WRntnGKiW5szZujg6Xxobx6gbaKhM9awJsiNUpMkFap
- mUSDC mint: 4ad1pReVcmGLfjqkcVFcR9xayuq4fErAGDQsd9U4MUmY
- BPLR mint: ETPL9ZVBEHrY3Scx1M69ZoaFdzAqtQgoHkigwCA9jumT
- 시연 지갑이 쓴 SOL(수수료 + 계정 임대료 + 참여자 지급분): 0.618050040

## 1. 참여자 준비: 금고 운영사 1, 투자자 2

- 트랜잭션: `5nFrhSqs6gr1pXhn6sD3TC1SMxCuy9YrcQfdN61eqCSa9sZHs2JXGZEQuGoD57GCXrxSyWXKNjpgVX3mzmRjfadp`
- 수수료: 5000 lamports, 연산량: 450 CU

```text
  운영사   6gWpuyVHZRN3ESstJ1bwtq3zoWCrbN37Kj8twsqkUJZs
  투자자 A GaedvpcvYgJepjCQBRuMGnKZ5fWsYFsiucLi95tWRmxc
  투자자 B xEURhNCUbhUqsX8ivKyE6oJCuhsfL5GKMaFRPz4ZF84
```

## 2. 모의 자산 발행: mUSDC(SPL Token)와 부산항 물류 매출채권 토큰 BPLR(Token-2022)

- 트랜잭션: `39SGM45AYx3WabmP5dXZ1ZjiDpLxTDaZ5NKwURc124uZPM1ALRMBS2c2nXx52T4tmihmr1GWttZMxqTGjEqpyvCX`
- 수수료: 10000 lamports, 연산량: 22192 CU
- 프로그램 로그: `Program log: Instruction: InitializeMint`

```text
  mUSDC mint 4ad1pReVcmGLfjqkcVFcR9xayuq4fErAGDQsd9U4MUmY (자릿수 6)
  BPLR  mint ETPL9ZVBEHrY3Scx1M69ZoaFdzAqtQgoHkigwCA9jumT (자릿수 9)
  BPLR 온체인 메타데이터: Busan Port Logistics Receivable (mock) / BPLR
  투자자 A에게 1000.000000 mUSDC 지급
  투자자 B에게 100.000000000 BPLR 지급
```

## 3. 금고 생성 (가격 유효 시간 1시간)

- 트랜잭션: `3hm1ZG6dSwMTEJfHSuUQZFixuaCCenbHnj4B4CSoYVJSTUUCiV7J88ED4kcDrNiA4vpTm1g91P3V3oMovzEZBeLU`
- 수수료: 10000 lamports, 연산량: 15224 CU
- 프로그램 로그: `Program log: Instruction: InitializeVault`

```text
  금고        92YD7AsK7goos8BX9SugyxSGXbKz2AauAFRVYk7qBb79
  STAPLE mint 7WRntnGKiW5szZujg6Xxobx6gbaKhM9awJsiNUpMkFap
```

## 4. 자산 등록: mUSDC (1.00 USD, 한도 1,000,000개, 비중 100%)

- 트랜잭션: `4NVkjP4yQdRkitwwi146NJDAkyLwFaCn2cf8AgncgmswvrGxxemDhvCJwx7UpQa9bQSLXPA2Y3y9HsZD2rhCu2B9`
- 수수료: 10000 lamports, 연산량: 13223 CU
- 프로그램 로그: `Program log: Instruction: RegisterAsset`

## 5. 자산 등록: BPLR (10.00 USD, 한도 50,000개, 비중 40%, RWA 슬롯)

- 트랜잭션: `5xncDRirGBh4ZpK75RYsx5FE2mLLJsRsz6TnyBnrjnr7jPF9nyezB1m4EeYicC7DzinKxKLeZUdUiGW9hMNmotbW`
- 수수료: 10000 lamports, 연산량: 16417 CU
- 프로그램 로그: `Program log: Instruction: RegisterAsset`, `Program log: Instruction: InitializeAccount3`

```text
  NAV 0.000000 USD | 지분 총량 0.000000 STAPLE | STAPLE 1개 = 1.000000 USD
    슬롯 0 mUSDC: 수량 0.000000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 0.000000000, 가격 10.00000000 USD, 비중 한도 40%
```

## 6. 투자자 A가 1,000 mUSDC 예치

- 트랜잭션: `2jjYqRfwz3c1T32B6caWxr7WSi3bFCzqFXYhBX3yTEnMnGHVDLtyAw89uovzsKfrox2N6DgEDW1PYy5eVKttZfhE`
- 수수료: 10000 lamports, 연산량: 18747 CU
- 프로그램 로그: `Program log: Instruction: Deposit`

```text
  투자자 A 수령: 999.999000 STAPLE
  NAV 1000.000000 USD | 지분 총량 1000.000000 STAPLE | STAPLE 1개 = 1.000000 USD
    슬롯 0 mUSDC: 수량 1000.000000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 0.000000000, 가격 10.00000000 USD, 비중 한도 40%
```

## 7. 투자자 B가 60 BPLR 예치 (600 USD, 예치 뒤 비중 37.5%)

- 트랜잭션: `5kEvM6duMmVnbs7xidz9JVQ3HrXjCt4SDe2ubBCriZ57KBgQagX6oX6SNzArfSt7NnZMCeZwbfYF99VNgZ9Sr6ac`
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

- 트랜잭션: `5qjt6EyA7GXWoJjaVxfY1N3rmGfJJi8LBLYU2xEQWMP83k6BXYXHez7YN9a9NpW2phzQUwePaSZyHb5z7g1v8jcG`
- 수수료: 10000 lamports, 연산량: 5569 CU
- 프로그램 로그: `Program log: Instruction: SetPrice`

```text
  NAV 1615.000000 USD | 지분 총량 1600.000000 STAPLE | STAPLE 1개 = 1.009375 USD
    슬롯 0 mUSDC: 수량 1000.000000, 가격 1.00000000 USD, 비중 한도 100%
    슬롯 1 BPLR (RWA): 수량 60.000000000, 가격 10.25000000 USD, 비중 한도 40%
```

## 10. 투자자 A가 500 STAPLE 상환 (바스켓 비례)

- 트랜잭션: `5kfBP4jj55VEh4YvsVNBtEYbtko59MLTLcycv7qqMYNu862HhxM7Vsrp9ZVYyZTzTNLVXGtkXdiUdBTm6h4oSspv`
- 수수료: 10000 lamports, 연산량: 18718 CU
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

/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/staple_vault.json`.
 */
export type StapleVault = {
  "address": "B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7",
  "metadata": {
    "name": "stapleVault",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "STAPLE multi-asset vault with RWA asset slots (Solana MVP)"
  },
  "instructions": [
    {
      "name": "addCtokenPosition",
      "docs": [
        "cToken형 랜딩처(준비금)에 자산 하나의 포지션을 연다. 관리자만 부른다.",
        "영수증 계정과 중간 계정을 랜딩처 권한 PDA 소유로 만든다."
      ],
      "discriminator": [
        161,
        78,
        95,
        213,
        12,
        119,
        73,
        200
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "assetMint"
        },
        {
          "name": "venueState"
        },
        {
          "name": "receiptMint",
          "docs": [
            "준비금의 영수증 mint. 준비금에 적힌 값과 같은지 본문에서 확인한다."
          ]
        },
        {
          "name": "venueAuthority"
        },
        {
          "name": "receipt",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  101,
                  105,
                  112,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "venueState"
              }
            ]
          }
        },
        {
          "name": "staging",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  103,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "venueState"
              }
            ]
          }
        },
        {
          "name": "assetTokenProgram"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "venueIndex",
          "type": "u8"
        }
      ]
    },
    {
      "name": "addSharePosition",
      "docs": [
        "몫형 랜딩처(은행)에 자산 하나의 포지션을 연다. 관리자만 부른다.",
        "랜딩처 프로그램에 랜딩처 권한 PDA 소유의 대출 계정을 만든다."
      ],
      "discriminator": [
        129,
        221,
        16,
        69,
        18,
        215,
        47,
        110
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "assetMint"
        },
        {
          "name": "venueState"
        },
        {
          "name": "lendingAccount",
          "writable": true
        },
        {
          "name": "venueAuthority"
        },
        {
          "name": "staging",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  103,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "venueState"
              }
            ]
          }
        },
        {
          "name": "venueProgram",
          "address": "31ap7R4gxLsQqYZXDexVbMv9nXy1Qmk9EjVscXNkJToN"
        },
        {
          "name": "assetTokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "venueIndex",
          "type": "u8"
        }
      ]
    },
    {
      "name": "allocate",
      "docs": [
        "버퍼에서 포지션으로 `amount`(자산 최소 단위)를 옮긴다. 배분 담당만 부른다.",
        "",
        "뒤에 처별 상한, 자산별 버퍼, 받은 영수증의 장부 가치를 검사한다.",
        "remaining accounts에 포지션 순서대로 상태 계정을 넣으면 모든 교환비를 그 자리에서 읽는다."
      ],
      "discriminator": [
        64,
        38,
        189,
        129,
        24,
        157,
        82,
        136
      ],
      "accounts": [
        {
          "name": "allocator",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "assetMint"
        },
        {
          "name": "reserve",
          "docs": [
            "슬롯의 보관 계정과 같은지는 본문에서 확인한다."
          ],
          "writable": true
        },
        {
          "name": "venueProgram"
        },
        {
          "name": "venueState",
          "writable": true
        },
        {
          "name": "venueLiquidity",
          "writable": true
        },
        {
          "name": "receiptMint",
          "writable": true
        },
        {
          "name": "receipt",
          "writable": true
        },
        {
          "name": "staging",
          "docs": [
            "포지션의 중간 계정과 같은지는 본문에서 확인한다."
          ],
          "writable": true
        },
        {
          "name": "venueAuthority"
        },
        {
          "name": "assetTokenProgram"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "positionIndex",
          "type": "u8"
        },
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "claimFaucet",
      "docs": [
        "faucet에서 모의 토큰을 받는다. 누구나 부르고, 지갑 하나가 faucet 하나에서 한 번만 받는다.",
        "",
        "수령 기록 PDA를 만들어 두 번째 호출을 막는다. 이미 있으면 계정 생성이 실패한다.",
        "받는 토큰 계정은 호출자 소유여야 한다. 기록 계정의 임대료와 수수료는 호출자가 낸다.",
        "지갑을 새로 만들면 다시 받을 수 있다. 값이 없는 모의 토큰이라 그것까지 막지는 않는다."
      ],
      "discriminator": [
        80,
        7,
        251,
        108,
        55,
        145,
        135,
        68
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "faucet",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  97,
                  117,
                  99,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "faucet.vault",
                "account": "faucet"
              },
              {
                "kind": "account",
                "path": "faucet.mint",
                "account": "faucet"
              }
            ]
          }
        },
        {
          "name": "mint",
          "writable": true,
          "relations": [
            "faucet"
          ]
        },
        {
          "name": "claim",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  97,
                  117,
                  99,
                  101,
                  116,
                  95,
                  99,
                  108,
                  97,
                  105,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "faucet"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "userToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "deallocate",
      "docs": [
        "포지션의 영수증 `units`를 돌려주고 받은 자산을 버퍼에 넣는다. 배분 담당만 부른다.",
        "랜딩처 예치가 꺼져 있거나 포지션이 손상 표시돼 있어도 된다."
      ],
      "discriminator": [
        28,
        11,
        215,
        105,
        225,
        172,
        150,
        159
      ],
      "accounts": [
        {
          "name": "allocator",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "assetMint"
        },
        {
          "name": "reserve",
          "docs": [
            "슬롯의 보관 계정과 같은지는 본문에서 확인한다."
          ],
          "writable": true
        },
        {
          "name": "venueProgram"
        },
        {
          "name": "venueState",
          "writable": true
        },
        {
          "name": "venueLiquidity",
          "writable": true
        },
        {
          "name": "receiptMint",
          "writable": true
        },
        {
          "name": "receipt",
          "writable": true
        },
        {
          "name": "staging",
          "docs": [
            "포지션의 중간 계정과 같은지는 본문에서 확인한다."
          ],
          "writable": true
        },
        {
          "name": "venueAuthority"
        },
        {
          "name": "assetTokenProgram"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "positionIndex",
          "type": "u8"
        },
        {
          "name": "units",
          "type": "u64"
        }
      ]
    },
    {
      "name": "deposit",
      "docs": [
        "자산을 예치하고 STAPLE 지분을 받는다.",
        "",
        "- `amount`: 보낼 수량(자산 최소 단위).",
        "- `min_shares_out`: 받을 지분의 하한. 이보다 적게 나오면 전체를 되돌린다.",
        "",
        "지분 = 예치 가치(내림) × 지분 총량 ÷ 예치 전 NAV(올림), 내림.",
        "첫 예치는 1 USD = 1 STAPLE이고 `DEAD_SHARES`만큼은 발행하지 않는다.",
        "",
        "예치 가치는 보관 계정에 실제로 들어온 수량으로 계산한다. 전송 수수료가 붙는",
        "Token-2022 자산은 수수료를 뺀 수량만 인정된다.",
        "",
        "NAV에 들어가는 가격이 하나라도 유효 시간을 넘겼으면 거절한다.",
        "",
        "포지션이 있는 금고: remaining accounts에 포지션 순서대로 랜딩처 상태 계정을 모두 넣어야",
        "한다(`InvalidVenueStates`). 그 자리에서 교환비를 동기화하고, 지분 가격의 NAV는 랜딩처의",
        "지금 교환비로 잰다. 저장된 교환비는 상승 속도 상한에 눌려 실제보다 낮을 수 있어 그 값으로",
        "재면 예치자가 지분을 싸게 사 기존 보유자 몫을 줄인다. 같은 이유로 예치자가 동기화 여부를",
        "골라 싼 쪽을 택하지 못하게 상태 계정을 반드시 받는다. 랜딩처 교환비가 지금까지 본",
        "최고값보다 낮으면 거절한다(`VenueRateFell`, `venues::require_rate_not_fallen`). 잠깐 낮춘",
        "교환비로 싸게 사지 못하게 하려는 것이다. 실제 손실은 관리자가 `recognize_venue_loss`로",
        "반영한 뒤에 예치가 다시 열린다.",
        "예치·비중 한도는 자산 쪽을 지금 교환비(높은 쪽)로, NAV 쪽을 저장된 교환비(낮은 쪽)로 재",
        "경계에서 거절한다.",
        "손상 표시된 포지션이 있으면 거절한다(`PositionImpaired`). 0으로 본 포지션이 나중에",
        "회수되면 그 이익이 손실을 떠안은 보유자가 아니라 새 예치자에게도 가기 때문이다.",
        "포지션이 없는 금고는 remaining accounts를 보지 않는다(기존과 같다)."
      ],
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
      ],
      "accounts": [
        {
          "name": "user",
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "assetMint"
        },
        {
          "name": "reserve",
          "docs": [
            "슬롯에 저장된 보관 계정과 같은지는 명령 본문에서 확인한다."
          ],
          "writable": true
        },
        {
          "name": "userAsset",
          "writable": true
        },
        {
          "name": "shareMint",
          "writable": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "userShare",
          "docs": [
            "지분을 받을 계정. 소유자는 검사하지 않는다. 예치자가 받을 곳을 고른다."
          ],
          "writable": true
        },
        {
          "name": "assetTokenProgram"
        },
        {
          "name": "shareTokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "minSharesOut",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initializeBasket",
      "docs": [
        "바스켓 금고를 만든다. `initialize_vault`와 같은 계정을 쓰고 바스켓 설정을 함께 받는다.",
        "",
        "- `params.name`: 금고·지분 토큰 이름(16바이트 이하). 예: `staple-usd`, `staple-sol`.",
        "- `params.numeraire`: 가격과 NAV의 단위 자산. 계산은 같고 표시만 다르다.",
        "- `params.allocator`: `allocate`·`deallocate`를 부를 키.",
        "- `params.buffer_bps`: 자산마다 버퍼로 남길 비율, 0~10_000.",
        "- `params.max_rate_apr_bps`: 교환비 상승을 인정하는 속도 상한(연 bps), 0보다 커야 한다."
      ],
      "discriminator": [
        246,
        234,
        106,
        12,
        103,
        95,
        178,
        166
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "admin"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "basketParams"
            }
          }
        }
      ]
    },
    {
      "name": "initializeVault",
      "docs": [
        "금고와 STAPLE 지분 mint를 만든다. 서명자가 관리자가 된다.",
        "",
        "- `max_price_age_secs`: 가격 유효 시간(초). 0은 거절한다.",
        "",
        "금고 주소가 관리자 키에서 나오므로 관리자 한 명은 금고 하나만 만든다."
      ],
      "discriminator": [
        48,
        191,
        163,
        44,
        71,
        129,
        63,
        164
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "admin"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "maxPriceAgeSecs",
          "type": "u32"
        }
      ]
    },
    {
      "name": "nav",
      "docs": [
        "NAV를 계산해 돌려준다. 상태를 바꾸지 않으므로 시뮬레이션으로 부르면 된다.",
        "",
        "보유량(버퍼 + 저장된 교환비로 잰 포지션) × 저장된 가격의 합이고 내림한다. 가격이나",
        "교환비가 유효 시간을 넘겼어도 계산은 하고 `stale`로 알린다."
      ],
      "discriminator": [
        73,
        204,
        187,
        96,
        117,
        61,
        200,
        149
      ],
      "accounts": [
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [],
      "returns": {
        "defined": {
          "name": "navView"
        }
      }
    },
    {
      "name": "openFaucet",
      "docs": [
        "시연용 모의 토큰 faucet을 연다. 관리자만 부른다.",
        "",
        "- `amount_per_claim`: 지갑 하나가 한 번 받는 수량(자산 최소 단위). 0은 거절한다.",
        "",
        "금고에 등록된 자산이고 그 mint의 발행 권한이 이 faucet PDA일 때만 연다. 실제 자산은",
        "발행 권한이 발행자에게 있으므로 열리지 않는다. devnet 시연에서 심사위원이 배포 키 없이",
        "모의 토큰을 받게 하려고 둔 명령이고, 장부 수량과 NAV와 지분은 건드리지 않는다.",
        "faucet은 자산마다 한 번만 열고, 수량은 바꿀 수 없다."
      ],
      "discriminator": [
        87,
        160,
        203,
        77,
        234,
        164,
        251,
        45
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "assetMint"
        },
        {
          "name": "faucet",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  97,
                  117,
                  99,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "assetMint"
              }
            ]
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amountPerClaim",
          "type": "u64"
        }
      ]
    },
    {
      "name": "recognizeVenueLoss",
      "docs": [
        "랜딩처의 실제 손실을 포지션에 반영한다. 관리자만 부른다.",
        "",
        "- `min_rate`: 반영할 랜딩처 교환비의 하한(10^12 단위). 관리자가 밖에서 확인한 손실 뒤",
        "교환비보다 조금 낮게 준다. 누가 같은 슬롯에서 교환비를 더 낮춰 두면 거절한다",
        "(`VenueRateBelowMinimum`).",
        "",
        "저장된 교환비를 min(저장값, 랜딩처 교환비)로, `peak_rate`를 랜딩처 교환비로 바꾼다.",
        "그 뒤 예치·상환 leg·`allocate`·`deallocate`가 다시 열린다. 손상 표시된 포지션에도 부를 수 있다",
        "(표시를 풀기 전에 손실 뒤 교환비를 맞춰 둔다).",
        "신뢰 가정: 가격을 쓰는 권한과 같은 수준으로 NAV를 움직인다. 반영 전까지 버퍼만 쓰는",
        "상환은 손실 전 저장값으로 받는다(손상 표시와 같은 은행 인출 순서 문제)."
      ],
      "discriminator": [
        7,
        212,
        150,
        12,
        55,
        198,
        235,
        205
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "venueState"
        }
      ],
      "args": [
        {
          "name": "positionIndex",
          "type": "u8"
        },
        {
          "name": "minRate",
          "type": "u64"
        }
      ]
    },
    {
      "name": "redeem",
      "docs": [
        "STAPLE 지분을 태우고 금고의 모든 자산을 지분 비율대로 받는다.",
        "",
        "- `shares`: 태울 지분.",
        "- `min_amounts_out`: 슬롯 순서대로 받을 수량의 하한. 비우면 검사하지 않는다.",
        "",
        "자산별 수량 = 장부 수량 × `shares` ÷ 지분 총량, 내림. 가격을 쓰지 않는다.",
        "모든 자산의 수량이 0이면 거절한다(지분만 태우고 아무것도 못 받는 일을 막는다).",
        "",
        "remaining accounts: 슬롯 순서대로 슬롯마다 3개.",
        "`[자산 mint, 보관 계정(쓰기), 받는 토큰 계정(쓰기)]`",
        "받는 계정의 소유자는 검사하지 않는다. 지분 주인이 받을 곳을 고른다.",
        "수량이 0인 슬롯은 전송을 건너뛰지만 자리는 채워야 한다."
      ],
      "discriminator": [
        184,
        12,
        86,
        149,
        70,
        196,
        97,
        225
      ],
      "accounts": [
        {
          "name": "user",
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "writable": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "userShare",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minAmountsOut",
          "type": {
            "vec": "u64"
          }
        }
      ]
    },
    {
      "name": "redeemWithVenues",
      "docs": [
        "`redeem`과 같은 몫을 주되, 버퍼가 모자라면 랜딩처에서 빼서 준다.",
        "",
        "- `shares`, `min_amounts_out`: `redeem`과 같다. 하한은 현금과 in-kind 영수증의 장부",
        "가치를 더한 값과 견준다.",
        "",
        "remaining accounts: `redeem`의 계정 뒤에 leg마다 `LEG_ACCOUNTS`개(순서는 `constants.rs`).",
        "leg는 버퍼가 모자란 자산의 포지션만 넣으면 된다. 랜딩처 가용 유동성이 모자라면 남은",
        "몫을 그 처의 영수증 토큰으로 상환자 영수증 계정에 넘긴다(옮길 수 있는 영수증만).",
        "랜딩처 출금 반올림 손실은 상환자 몫에서 뺀다. 그래도 모자라면 `InsufficientLiquidity`."
      ],
      "discriminator": [
        209,
        119,
        34,
        163,
        73,
        59,
        40,
        120
      ],
      "accounts": [
        {
          "name": "user",
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "writable": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "userShare",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minAmountsOut",
          "type": {
            "vec": "u64"
          }
        }
      ]
    },
    {
      "name": "registerAsset",
      "docs": [
        "자산 슬롯을 추가하고 보관 계정을 만든다. 관리자만 부른다.",
        "",
        "- `params.price`: 토큰 1개의 USD 값 × 10^8. 0은 거절한다.",
        "- `params.deposit_cap`: 예치 한도(자산 최소 단위).",
        "- `params.max_weight_bps`: 비중 한도, 1~10_000.",
        "- `params.pyth_feed_id`: Pyth 피드 ID 자리. 없으면 0으로 채운다.",
        "- `params.is_rwa`: 실물자산 슬롯 표시.",
        "",
        "한 번 등록한 슬롯은 지울 수 없다. 예치를 멈추려면 `set_asset_config`를 쓴다."
      ],
      "discriminator": [
        21,
        80,
        155,
        149,
        117,
        207,
        235,
        16
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "assetMint"
        },
        {
          "name": "reserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "assetMint"
              }
            ]
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "registerAssetParams"
            }
          }
        }
      ]
    },
    {
      "name": "registerVenue",
      "docs": [
        "랜딩처를 등록한다. 관리자만 부른다.",
        "",
        "- `kind`: 랜딩처 종류. 프로그램 ID와 계정 배치를 정한다.",
        "- `max_weight_bps`: 이 처에 둘 가치 ÷ NAV의 상한, 1~10_000.",
        "- `label`: 표시용 이름(16바이트 이하).",
        "",
        "신뢰 가정: 관리자가 고른 랜딩처 프로그램을 믿는다. 그 처에 보낸 자금은 그 프로그램이",
        "잃을 수 있다. 피해는 상한으로 묶인다."
      ],
      "discriminator": [
        116,
        155,
        199,
        243,
        228,
        180,
        176,
        173
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "kind",
          "type": {
            "defined": {
              "name": "venueKind"
            }
          }
        },
        {
          "name": "maxWeightBps",
          "type": "u16"
        },
        {
          "name": "label",
          "type": "string"
        }
      ]
    },
    {
      "name": "setAssetConfig",
      "docs": [
        "자산의 예치 한도, 비중 한도, 예치 허용 여부를 바꾼다. 관리자만 부른다.",
        "",
        "한도를 현재 수량보다 낮게 잡아도 이미 들어온 자산은 그대로다. 추가 예치만 막힌다.",
        "상환에는 영향이 없다."
      ],
      "discriminator": [
        110,
        198,
        171,
        111,
        60,
        234,
        8,
        197
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "mint",
          "type": "pubkey"
        },
        {
          "name": "depositCap",
          "type": "u64"
        },
        {
          "name": "maxWeightBps",
          "type": "u16"
        },
        {
          "name": "depositsEnabled",
          "type": "bool"
        }
      ]
    },
    {
      "name": "setBasketConfig",
      "docs": [
        "배분 담당 키, 버퍼 비율, 교환비 상승 속도 상한을 바꾼다. 관리자만 부른다.",
        "",
        "버퍼를 올려도 이미 나간 배분은 그대로다. 다음 `allocate`부터 검사한다."
      ],
      "discriminator": [
        61,
        165,
        31,
        45,
        47,
        235,
        244,
        169
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "allocator",
          "type": "pubkey"
        },
        {
          "name": "bufferBps",
          "type": "u16"
        },
        {
          "name": "maxRateAprBps",
          "type": "u32"
        }
      ]
    },
    {
      "name": "setPositionImpaired",
      "docs": [
        "포지션 손상 표시를 켜거나 끈다. 관리자만 부른다.",
        "",
        "표시된 포지션은 NAV와 상환 몫에서 0으로 보고, 새 배분과 상환 leg에서 뺀다. 해킹처럼",
        "회수가 불확실할 때 먼저 상환하는 사람이 장부가로 버퍼를 가져가는 것을 막는다.",
        "신뢰 가정: 가격을 쓰는 권한과 같은 수준으로 NAV를 움직인다."
      ],
      "discriminator": [
        188,
        135,
        192,
        79,
        50,
        41,
        16,
        201
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "positionIndex",
          "type": "u8"
        },
        {
          "name": "impaired",
          "type": "bool"
        }
      ]
    },
    {
      "name": "setPrice",
      "docs": [
        "자산 가격을 쓴다. 관리자만 부른다. Pyth 연동 전까지의 가격 입력 경로다.",
        "",
        "- `mint`: 가격을 바꿀 자산.",
        "- `price`: 토큰 1개의 USD 값 × 10^8. 0은 거절한다.",
        "",
        "가격 변화 폭은 `set_price_guard`로 정한 상한까지다(기본은 제한 없음, 신뢰 가정).",
        "갱신 시각은 체인 시계로 기록한다."
      ],
      "discriminator": [
        16,
        19,
        182,
        8,
        149,
        83,
        72,
        181
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "mint",
          "type": "pubkey"
        },
        {
          "name": "price",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setPriceGuard",
      "docs": [
        "자산 하나의 `set_price` 한 번 변동 폭 상한(bps)을 정한다. 0이면 제한 없음. 관리자만 부른다.",
        "",
        "USDY 같은 이자형 스테이블과 LST는 가격(교환비)이 천천히 오른다. 이 상한은 잘못 쓴",
        "가격 한 번을 막는다. 여러 번 나눠 바꾸는 것은 막지 못한다(관리자 신뢰 가정)."
      ],
      "discriminator": [
        37,
        76,
        224,
        114,
        56,
        201,
        121,
        79
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "mint",
          "type": "pubkey"
        },
        {
          "name": "maxMoveBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "setVenueConfig",
      "docs": [
        "랜딩처 상한과 새 배분 허용 여부를 바꾼다. 관리자만 부른다. 회수와 상환에는 영향이 없다."
      ],
      "discriminator": [
        221,
        26,
        78,
        87,
        12,
        137,
        169,
        207
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "vault"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "venueIndex",
          "type": "u8"
        },
        {
          "name": "maxWeightBps",
          "type": "u16"
        },
        {
          "name": "depositsEnabled",
          "type": "bool"
        }
      ]
    },
    {
      "name": "syncPosition",
      "docs": [
        "포지션의 교환비를 랜딩처 장부에서 읽어 갱신한다. 누구나 부른다.",
        "",
        "상승은 직전 동기화 뒤 경과 시간 × `max_rate_apr_bps`까지만 반영한다. 하락은 반영하지",
        "않고(누구나 부르므로 잠깐 낮춘 교환비로 저장값을 내릴 수 있다) `recognize_venue_loss`에",
        "맡긴다. 랜딩처 교환비의 최고값을 `peak_rate`에 남긴다."
      ],
      "discriminator": [
        233,
        255,
        186,
        56,
        125,
        89,
        29,
        29
      ],
      "accounts": [
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "vault.admin",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "venueState"
        }
      ],
      "args": [
        {
          "name": "positionIndex",
          "type": "u8"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "faucet",
      "discriminator": [
        146,
        11,
        249,
        142,
        199,
        197,
        61,
        0
      ]
    },
    {
      "name": "faucetClaim",
      "discriminator": [
        88,
        39,
        189,
        221,
        15,
        215,
        24,
        248
      ]
    },
    {
      "name": "vault",
      "discriminator": [
        211,
        8,
        232,
        43,
        2,
        152,
        117,
        119
      ]
    }
  ],
  "events": [
    {
      "name": "allocated",
      "discriminator": [
        146,
        11,
        194,
        76,
        4,
        220,
        226,
        43
      ]
    },
    {
      "name": "assetConfigUpdated",
      "discriminator": [
        12,
        97,
        64,
        94,
        123,
        177,
        111,
        10
      ]
    },
    {
      "name": "assetRegistered",
      "discriminator": [
        252,
        56,
        47,
        89,
        8,
        180,
        249,
        254
      ]
    },
    {
      "name": "basketConfigured",
      "discriminator": [
        21,
        23,
        101,
        226,
        254,
        219,
        103,
        28
      ]
    },
    {
      "name": "deallocated",
      "discriminator": [
        59,
        63,
        181,
        119,
        97,
        158,
        40,
        6
      ]
    },
    {
      "name": "deposited",
      "discriminator": [
        111,
        141,
        26,
        45,
        161,
        35,
        100,
        57
      ]
    },
    {
      "name": "positionAdded",
      "discriminator": [
        57,
        61,
        176,
        44,
        83,
        143,
        229,
        238
      ]
    },
    {
      "name": "positionImpairedSet",
      "discriminator": [
        202,
        139,
        40,
        216,
        11,
        88,
        144,
        151
      ]
    },
    {
      "name": "positionSynced",
      "discriminator": [
        164,
        169,
        80,
        175,
        213,
        34,
        190,
        86
      ]
    },
    {
      "name": "priceGuardUpdated",
      "discriminator": [
        82,
        244,
        78,
        91,
        185,
        252,
        19,
        89
      ]
    },
    {
      "name": "priceUpdated",
      "discriminator": [
        154,
        72,
        87,
        150,
        246,
        230,
        23,
        217
      ]
    },
    {
      "name": "redeemed",
      "discriminator": [
        14,
        29,
        183,
        71,
        31,
        165,
        107,
        38
      ]
    },
    {
      "name": "vaultInitialized",
      "discriminator": [
        180,
        43,
        207,
        2,
        18,
        71,
        3,
        75
      ]
    },
    {
      "name": "venueConfigUpdated",
      "discriminator": [
        201,
        131,
        93,
        240,
        155,
        133,
        168,
        170
      ]
    },
    {
      "name": "venueLegSettled",
      "discriminator": [
        155,
        120,
        138,
        205,
        31,
        14,
        188,
        240
      ]
    },
    {
      "name": "venueLossRecognized",
      "discriminator": [
        99,
        183,
        158,
        49,
        248,
        202,
        248,
        96
      ]
    },
    {
      "name": "venueRegistered",
      "discriminator": [
        86,
        82,
        191,
        91,
        171,
        241,
        178,
        9
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Signer is not the vault admin"
    },
    {
      "code": 6001,
      "name": "tooManyAssets",
      "msg": "Vault already holds the maximum number of asset slots"
    },
    {
      "code": 6002,
      "name": "assetAlreadyRegistered",
      "msg": "Asset is already registered"
    },
    {
      "code": 6003,
      "name": "assetNotRegistered",
      "msg": "Asset is not registered in this vault"
    },
    {
      "code": 6004,
      "name": "shareMintAsAsset",
      "msg": "The share mint cannot be registered as an asset"
    },
    {
      "code": 6005,
      "name": "unsupportedDecimals",
      "msg": "Asset decimals exceed the supported maximum"
    },
    {
      "code": 6006,
      "name": "zeroPrice",
      "msg": "Price must be greater than zero"
    },
    {
      "code": 6007,
      "name": "invalidWeightCap",
      "msg": "Weight cap must be between 1 and 10000 bps"
    },
    {
      "code": 6008,
      "name": "invalidPriceAge",
      "msg": "Price validity window must be greater than zero"
    },
    {
      "code": 6009,
      "name": "depositsDisabled",
      "msg": "Deposits are disabled for this asset"
    },
    {
      "code": 6010,
      "name": "stalePrice",
      "msg": "A price used for NAV is older than the validity window"
    },
    {
      "code": 6011,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6012,
      "name": "zeroShares",
      "msg": "Deposit value is too small to mint any share"
    },
    {
      "code": 6013,
      "name": "firstDepositTooSmall",
      "msg": "First deposit must be worth more than the locked dead shares"
    },
    {
      "code": 6014,
      "name": "depositCapExceeded",
      "msg": "Deposit would exceed the asset deposit cap"
    },
    {
      "code": 6015,
      "name": "weightCapExceeded",
      "msg": "Deposit would exceed the asset weight cap"
    },
    {
      "code": 6016,
      "name": "slippageExceeded",
      "msg": "Shares minted are below the requested minimum"
    },
    {
      "code": 6017,
      "name": "nothingToRedeem",
      "msg": "Redeem would pay out nothing"
    },
    {
      "code": 6018,
      "name": "invalidRemainingAccounts",
      "msg": "Remaining accounts must be [mint, reserve, recipient] for every asset slot in order"
    },
    {
      "code": 6019,
      "name": "slotAccountMismatch",
      "msg": "Account does not match the registered asset slot"
    },
    {
      "code": 6020,
      "name": "invalidMinAmounts",
      "msg": "min_amounts_out must be empty or have one entry per asset slot"
    },
    {
      "code": 6021,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6022,
      "name": "faucetNotMintAuthority",
      "msg": "The faucet PDA must be the mint authority of the asset"
    },
    {
      "code": 6023,
      "name": "notAllocator",
      "msg": "Signer is not the vault allocator"
    },
    {
      "code": 6024,
      "name": "invalidBuffer",
      "msg": "Buffer ratio must be at most 10000 bps"
    },
    {
      "code": 6025,
      "name": "invalidRateLimit",
      "msg": "Rate growth limit must be greater than zero"
    },
    {
      "code": 6026,
      "name": "tooManyVenues",
      "msg": "Vault already holds the maximum number of venues"
    },
    {
      "code": 6027,
      "name": "tooManyPositions",
      "msg": "Vault already holds the maximum number of positions"
    },
    {
      "code": 6028,
      "name": "venueNotRegistered",
      "msg": "Venue is not registered in this vault"
    },
    {
      "code": 6029,
      "name": "venueKindMismatch",
      "msg": "Venue kind does not match this instruction or account"
    },
    {
      "code": 6030,
      "name": "positionAlreadyRegistered",
      "msg": "Position is already registered"
    },
    {
      "code": 6031,
      "name": "positionNotRegistered",
      "msg": "Position is not registered in this vault"
    },
    {
      "code": 6032,
      "name": "venueAccountMismatch",
      "msg": "Account does not match the registered venue or position"
    },
    {
      "code": 6033,
      "name": "venueAssetMismatch",
      "msg": "Venue state does not belong to this asset"
    },
    {
      "code": 6034,
      "name": "venueDisabled",
      "msg": "New allocations to this venue are disabled"
    },
    {
      "code": 6035,
      "name": "positionImpaired",
      "msg": "Position is marked impaired"
    },
    {
      "code": 6036,
      "name": "venueCapExceeded",
      "msg": "Allocation would push the venue over its weight cap"
    },
    {
      "code": 6037,
      "name": "bufferBelowTarget",
      "msg": "Allocation would leave the buffer below its target"
    },
    {
      "code": 6038,
      "name": "staleRate",
      "msg": "An exchange rate used for NAV is older than the validity window"
    },
    {
      "code": 6039,
      "name": "venueShortPaid",
      "msg": "Venue returned less than the booked value"
    },
    {
      "code": 6040,
      "name": "venueTamperedAccount",
      "msg": "Venue changed an account it must not touch"
    },
    {
      "code": 6041,
      "name": "insufficientBuffer",
      "msg": "Buffer cannot pay this redeem; use redeem_with_venues"
    },
    {
      "code": 6042,
      "name": "insufficientLiquidity",
      "msg": "Buffer and venue legs cannot pay this redeem"
    },
    {
      "code": 6043,
      "name": "invalidVenueStates",
      "msg": "Remaining accounts must hold one venue state per position, in order"
    },
    {
      "code": 6044,
      "name": "redeemInvariantBroken",
      "msg": "Remaining shareholders' holdings per share would fall"
    },
    {
      "code": 6045,
      "name": "priceMoveTooLarge",
      "msg": "Price move exceeds the per-update limit for this asset"
    },
    {
      "code": 6046,
      "name": "invalidName",
      "msg": "Name must be at most 16 bytes"
    },
    {
      "code": 6047,
      "name": "transferFeeNotSupported",
      "msg": "Assets with a transfer fee cannot be sent to a venue"
    },
    {
      "code": 6048,
      "name": "unitsExceedPosition",
      "msg": "Position does not hold that many units"
    },
    {
      "code": 6049,
      "name": "invalidPriceGuard",
      "msg": "Price move limit must be at most 10000 bps"
    },
    {
      "code": 6050,
      "name": "venueRateFell",
      "msg": "Venue rate is below the highest rate seen; the admin must recognize the loss"
    },
    {
      "code": 6051,
      "name": "venueRateBelowMinimum",
      "msg": "Venue rate is below the given minimum"
    }
  ],
  "types": [
    {
      "name": "allocated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "positionIndex",
            "type": "u8"
          },
          {
            "name": "amount",
            "docs": [
              "버퍼에서 보낸 수량(자산 최소 단위)."
            ],
            "type": "u64"
          },
          {
            "name": "units",
            "docs": [
              "받은 영수증(몫)."
            ],
            "type": "u64"
          },
          {
            "name": "nav",
            "docs": [
              "배분 뒤 NAV(단위 자산 × 10^6), 내림."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "assetConfigUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "depositCap",
            "type": "u64"
          },
          {
            "name": "maxWeightBps",
            "type": "u16"
          },
          {
            "name": "depositsEnabled",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "assetRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "reserve",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "depositCap",
            "type": "u64"
          },
          {
            "name": "maxWeightBps",
            "type": "u16"
          },
          {
            "name": "isRwa",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "assetSlot",
      "docs": [
        "자산 슬롯 하나. 스테이블코인이든 부산 RWA 토큰이든 같은 모양으로 담는다."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "docs": [
              "자산 mint. SPL Token과 Token-2022를 모두 받는다."
            ],
            "type": "pubkey"
          },
          {
            "name": "reserve",
            "docs": [
              "금고 PDA가 소유한 보관 계정. PDA `[\"reserve\", vault, mint]`."
            ],
            "type": "pubkey"
          },
          {
            "name": "pythFeedId",
            "docs": [
              "Pyth 가격 피드 ID 자리. MVP에서는 저장만 하고 읽지 않는다. 0으로 채우면 \"없음\"."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "price",
            "docs": [
              "토큰 1개의 USD 가격 × 10^8. 0은 허용하지 않는다."
            ],
            "type": "u64"
          },
          {
            "name": "priceUpdatedAt",
            "docs": [
              "`price`를 마지막으로 쓴 시각(Unix 초)."
            ],
            "type": "i64"
          },
          {
            "name": "depositCap",
            "docs": [
              "이 자산의 예치 한도(자산 최소 단위). `balance`가 이 값을 넘는 예치는 거절한다."
            ],
            "type": "u64"
          },
          {
            "name": "balance",
            "docs": [
              "금고가 장부로 인정한 수량(자산 최소 단위). NAV와 상환은 이 값만 쓴다."
            ],
            "type": "u64"
          },
          {
            "name": "maxWeightBps",
            "docs": [
              "비중 한도(bps, 10_000 = 100%). 예치 뒤 이 자산의 가치가 NAV에서 차지하는 비율이",
              "이 값을 넘으면 거절한다. 가격 변동으로 넘은 비중은 되돌리지 않고 추가 예치만 막는다."
            ],
            "type": "u16"
          },
          {
            "name": "decimals",
            "docs": [
              "자산 자릿수. 등록할 때 mint에서 읽어 고정한다."
            ],
            "type": "u8"
          },
          {
            "name": "depositsEnabled",
            "docs": [
              "예치 허용 여부. 상환에는 영향이 없다."
            ],
            "type": "bool"
          },
          {
            "name": "isRwa",
            "docs": [
              "실물자산(RWA) 슬롯 표시. 회계에는 쓰지 않고 조회 화면이 구분하는 데 쓴다."
            ],
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "basketConfigured",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "name",
            "docs": [
              "금고 이름(UTF-8, 남는 자리 0)."
            ],
            "type": {
              "array": [
                "u8",
                16
              ]
            }
          },
          {
            "name": "allocator",
            "type": "pubkey"
          },
          {
            "name": "bufferBps",
            "type": "u16"
          },
          {
            "name": "maxRateAprBps",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "basketParams",
      "docs": [
        "`initialize_basket` 입력. `initialize_vault`는 이름 `STAPLE`, USD, 버퍼 0, 배분 담당 = 관리자."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "maxPriceAgeSecs",
            "docs": [
              "가격·교환비 유효 시간(초). 0은 거절한다."
            ],
            "type": "u32"
          },
          {
            "name": "name",
            "docs": [
              "금고·지분 토큰 이름. UTF-8 16바이트 이하."
            ],
            "type": "string"
          },
          {
            "name": "numeraire",
            "docs": [
              "가격과 NAV의 단위 자산."
            ],
            "type": {
              "defined": {
                "name": "numeraire"
              }
            }
          },
          {
            "name": "allocator",
            "docs": [
              "`allocate`·`deallocate`를 부를 키."
            ],
            "type": "pubkey"
          },
          {
            "name": "bufferBps",
            "docs": [
              "자산마다 버퍼로 남길 비율(bps)."
            ],
            "type": "u16"
          },
          {
            "name": "maxRateAprBps",
            "docs": [
              "교환비 상승을 인정하는 속도 상한(연 bps)."
            ],
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "deallocated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "positionIndex",
            "type": "u8"
          },
          {
            "name": "units",
            "docs": [
              "돌려준 영수증(몫)."
            ],
            "type": "u64"
          },
          {
            "name": "amount",
            "docs": [
              "버퍼에 들어온 수량(자산 최소 단위)."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "deposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "amountIn",
            "docs": [
              "보관 계정에 실제로 들어온 수량(자산 최소 단위)."
            ],
            "type": "u64"
          },
          {
            "name": "valueUsd",
            "docs": [
              "예치 가치(USD × 10^6), 내림."
            ],
            "type": "u64"
          },
          {
            "name": "sharesOut",
            "docs": [
              "예치자에게 발행한 지분."
            ],
            "type": "u64"
          },
          {
            "name": "totalShares",
            "type": "u64"
          },
          {
            "name": "navUsd",
            "docs": [
              "예치 뒤 NAV(USD × 10^6), 내림."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "faucet",
      "docs": [
        "시연용 모의 토큰 faucet. PDA `[\"faucet\", vault, mint]`.",
        "",
        "이 PDA가 모의 토큰 mint의 발행 권한을 가진다. 실제 자산은 발행 권한이 발행자에게 있으므로",
        "faucet을 열 수 없다(`open_faucet`이 거절한다). 금고 회계(장부 수량, NAV, 지분)와는",
        "관계가 없다."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "docs": [
              "faucet을 연 금고."
            ],
            "type": "pubkey"
          },
          {
            "name": "mint",
            "docs": [
              "발행할 모의 토큰 mint. 그 금고에 등록된 자산이다."
            ],
            "type": "pubkey"
          },
          {
            "name": "amountPerClaim",
            "docs": [
              "지갑 하나가 한 번 받는 수량(자산 최소 단위)."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "docs": [
              "faucet PDA bump."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "faucetClaim",
      "docs": [
        "faucet 수령 기록. PDA `[\"faucet_claim\", faucet, user]`. 계정이 있으면 이미 받은 지갑이다."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "claimedAt",
            "docs": [
              "받은 시각(Unix 초)."
            ],
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "navView",
      "docs": [
        "`nav` 반환값."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "navUsd",
            "docs": [
              "NAV(USD × 10^6), 내림."
            ],
            "type": "u64"
          },
          {
            "name": "totalShares",
            "docs": [
              "지분 총량(10^6 단위). 잠긴 `DEAD_SHARES`를 포함한다."
            ],
            "type": "u64"
          },
          {
            "name": "sharePriceUsd",
            "docs": [
              "STAPLE 1개의 USD 값 × 10^6, 내림. 지분이 없으면 1_000_000."
            ],
            "type": "u64"
          },
          {
            "name": "stale",
            "docs": [
              "NAV에 들어간 가격이나 교환비 중 유효 시간을 넘긴 것이 있으면 `true`."
            ],
            "type": "bool"
          },
          {
            "name": "timestamp",
            "docs": [
              "계산에 쓴 체인 시각(Unix 초)."
            ],
            "type": "i64"
          },
          {
            "name": "deployedUsd",
            "docs": [
              "NAV 가운데 랜딩처에 나가 있는 가치(단위 자산 × 10^6), 내림. 손상 표시 포지션은 0."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "numeraire",
      "docs": [
        "가격과 NAV의 단위 자산."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "usd"
          },
          {
            "name": "sol"
          }
        ]
      }
    },
    {
      "name": "position",
      "docs": [
        "포지션 하나: 자산 하나를 랜딩처 하나에 맡긴 몫."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "assetIndex",
            "docs": [
              "자산 슬롯 위치."
            ],
            "type": "u8"
          },
          {
            "name": "venueIndex",
            "docs": [
              "랜딩처 위치."
            ],
            "type": "u8"
          },
          {
            "name": "venueState",
            "docs": [
              "랜딩처의 상태 계정(cToken형은 준비금, 몫형은 은행)."
            ],
            "type": "pubkey"
          },
          {
            "name": "receipt",
            "docs": [
              "몫을 담은 계정(cToken형은 영수증 토큰 계정 PDA, 몫형은 랜딩처의 대출 계정)."
            ],
            "type": "pubkey"
          },
          {
            "name": "staging",
            "docs": [
              "중간 토큰 계정 PDA. 랜딩처 권한 PDA가 가진다."
            ],
            "type": "pubkey"
          },
          {
            "name": "units",
            "docs": [
              "금고가 장부로 인정한 영수증(몫) 수량. NAV와 상환은 이 값만 쓴다."
            ],
            "type": "u64"
          },
          {
            "name": "rate",
            "docs": [
              "평가 교환비(10^12 단위, 내림). 랜딩처 장부에서 읽고 상승 속도 상한을 적용한 값."
            ],
            "type": "u64"
          },
          {
            "name": "rateUpdatedAt",
            "docs": [
              "`rate`를 마지막으로 동기화한 시각(Unix 초)."
            ],
            "type": "i64"
          },
          {
            "name": "available",
            "docs": [
              "마지막 동기화 때 랜딩처의 가용 유동성(자산 최소 단위). 조회용."
            ],
            "type": "u64"
          },
          {
            "name": "impaired",
            "docs": [
              "관리자가 회수 불확실로 표시한 포지션. NAV와 상환 몫에서 0으로 본다."
            ],
            "type": "bool"
          },
          {
            "name": "peakRate",
            "docs": [
              "동기화가 지금까지 본 랜딩처 교환비의 최고값(10^12 단위, 상승 속도 상한을 걸기 전).",
              "예치, 상환의 랜딩처 leg, `allocate`, `deallocate`는 랜딩처 교환비가 이 값보다 낮으면 거절한다",
              "(`VenueRateFell`). 내릴 수 있는 것은 관리자의 `recognize_venue_loss`뿐이다.",
              "불변식: `peak_rate >= rate`."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionAdded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "positionIndex",
            "type": "u8"
          },
          {
            "name": "venueIndex",
            "type": "u8"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "venueState",
            "type": "pubkey"
          },
          {
            "name": "receipt",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "positionImpairedSet",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "positionIndex",
            "type": "u8"
          },
          {
            "name": "impaired",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "positionSynced",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "positionIndex",
            "type": "u8"
          },
          {
            "name": "venueRate",
            "docs": [
              "랜딩처 장부에서 읽은 교환비(10^12 단위, 내림)."
            ],
            "type": "u64"
          },
          {
            "name": "rate",
            "docs": [
              "상승 속도 상한을 적용해 금고가 쓰는 교환비."
            ],
            "type": "u64"
          },
          {
            "name": "available",
            "docs": [
              "랜딩처 가용 유동성(자산 최소 단위)."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceGuardUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "maxPriceMoveBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "priceUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "oldPrice",
            "type": "u64"
          },
          {
            "name": "newPrice",
            "type": "u64"
          },
          {
            "name": "updatedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "redeemed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "sharesIn",
            "type": "u64"
          },
          {
            "name": "totalShares",
            "type": "u64"
          },
          {
            "name": "amountsOut",
            "docs": [
              "슬롯 순서대로 내준 수량(자산 최소 단위)."
            ],
            "type": {
              "vec": "u64"
            }
          }
        ]
      }
    },
    {
      "name": "registerAssetParams",
      "docs": [
        "`register_asset` 입력."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "price",
            "docs": [
              "토큰 1개의 USD 값 × 10^8."
            ],
            "type": "u64"
          },
          {
            "name": "depositCap",
            "docs": [
              "예치 한도(자산 최소 단위)."
            ],
            "type": "u64"
          },
          {
            "name": "maxWeightBps",
            "docs": [
              "비중 한도(bps), 1~10_000."
            ],
            "type": "u16"
          },
          {
            "name": "pythFeedId",
            "docs": [
              "Pyth 피드 ID 자리. 없으면 0으로 채운다."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "isRwa",
            "docs": [
              "실물자산 슬롯 표시."
            ],
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "vault",
      "docs": [
        "금고 하나. PDA `[\"vault\", admin]`.",
        "",
        "불변식:",
        "- `total_shares` = 지분 mint의 발행량 + `DEAD_SHARES`(첫 예치 뒤). 첫 예치 전에는 0.",
        "- 슬롯마다 `balance` <= 보관 계정의 실제 잔액. 보관 계정으로 직접 보낸 토큰은 `balance`에",
        "잡히지 않으므로 NAV와 상환 수량을 바꾸지 못한다.",
        "- 슬롯은 추가만 되고 지워지지 않는다. 순서도 바뀌지 않는다. 랜딩처와 포지션도 같다.",
        "- 자산 X의 보유량 H_X = 슬롯 `balance`(버퍼) + X 포지션들의 `units × rate`.",
        "NAV, 예치 한도, 비중 한도, 상환 몫은 모두 H_X로 잰다. 포지션이 없으면 H_X = `balance`.",
        "- 포지션마다 `units` <= 영수증 계정(또는 랜딩처 대출 계정)의 실제 몫.",
        "",
        "계정 배치: `assets`까지는 이 브랜치 이전과 같다. 옛 계정은 자산이 7개 이하면 `assets` 뒤에",
        "남은 0 바이트에서 새 필드를 0으로 읽는다(포지션 없음, 배분 담당 없음, 상승 속도 상한 0).",
        "배분 담당과 상승 속도 상한은 `set_basket_config`를 부를 때까지 비어 있다. 옛 계정은 크기가",
        "그대로라 남은 바이트만큼만 랜딩처(53바이트)·포지션(139바이트)을 붙일 수 있고, 넘치면 거절된다.",
        "자산 8개를 채운 옛 계정은 새 필드 자리가 없어 읽히지 않는다. 계정을 늘리는 이전 명령이",
        "없으므로 그런 금고는 프로그램을 올리기 전에 모두 상환하고 새로 만들어야 한다."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "docs": [
              "자산 등록, 가격 설정, 한도 설정을 할 수 있는 유일한 키.",
              "신뢰 가정: MVP에서는 이 키가 정한 가격을 그대로 믿는다. 예치된 자산을 꺼내거나",
              "상환을 끄는 명령은 없다. 다만 등록할 자산을 이 키가 고르므로, 동결 권한이 있는 자산을",
              "등록하면 상환이 막힐 수 있다(`lib.rs`의 신뢰 가정)."
            ],
            "type": "pubkey"
          },
          {
            "name": "shareMint",
            "docs": [
              "STAPLE 지분 토큰 mint. mint 권한은 금고 PDA뿐이고 freeze 권한은 없다."
            ],
            "type": "pubkey"
          },
          {
            "name": "totalShares",
            "docs": [
              "지분 총량(10^6 단위). 발행하지 않고 잠근 `DEAD_SHARES`를 포함한다."
            ],
            "type": "u64"
          },
          {
            "name": "maxPriceAgeSecs",
            "docs": [
              "가격 유효 시간(초). 예치는 NAV에 들어가는 모든 가격이 이 시간 안에 갱신됐을 때만 된다."
            ],
            "type": "u32"
          },
          {
            "name": "bump",
            "docs": [
              "금고 PDA bump."
            ],
            "type": "u8"
          },
          {
            "name": "assets",
            "docs": [
              "자산 슬롯."
            ],
            "type": {
              "vec": {
                "defined": {
                  "name": "assetSlot"
                }
              }
            }
          },
          {
            "name": "name",
            "docs": [
              "금고 이름(UTF-8, 남는 자리 0). 지분 토큰 이름으로 보여 준다. 예: `staple-usd`, `staple-sol`."
            ],
            "type": {
              "array": [
                "u8",
                16
              ]
            }
          },
          {
            "name": "numeraire",
            "docs": [
              "가격과 NAV의 단위 자산. 계산은 같고 표시만 다르다."
            ],
            "type": {
              "defined": {
                "name": "numeraire"
              }
            }
          },
          {
            "name": "allocator",
            "docs": [
              "버퍼와 포지션 사이에서 자금을 옮길 수 있는 키(`allocate`, `deallocate`).",
              "신뢰 가정: 등록된 포지션 밖으로는 못 보낸다. 상한과 버퍼 안에서 어느 처에 둘지만 고른다."
            ],
            "type": "pubkey"
          },
          {
            "name": "bufferBps",
            "docs": [
              "자산마다 버퍼로 남길 비율(bps). `allocate` 뒤 버퍼 >= H_X × `buffer_bps` ÷ 10_000."
            ],
            "type": "u16"
          },
          {
            "name": "maxRateAprBps",
            "docs": [
              "교환비 상승을 인정하는 속도 상한(연 bps). 동기화 사이 경과 시간에 비례해 허용한다.",
              "하락은 제한 없이 바로 반영한다. 0이면 상승을 인정하지 않는다."
            ],
            "type": "u32"
          },
          {
            "name": "maxPriceMoveBps",
            "docs": [
              "슬롯 순서대로, `set_price` 한 번에 바꿀 수 있는 가격 폭(bps). 0이면 제한 없음."
            ],
            "type": {
              "array": [
                "u16",
                8
              ]
            }
          },
          {
            "name": "venues",
            "docs": [
              "랜딩처. 추가만 된다."
            ],
            "type": {
              "vec": {
                "defined": {
                  "name": "venue"
                }
              }
            }
          },
          {
            "name": "positions",
            "docs": [
              "포지션(자산 × 랜딩처). 추가만 된다."
            ],
            "type": {
              "vec": {
                "defined": {
                  "name": "position"
                }
              }
            }
          }
        ]
      }
    },
    {
      "name": "vaultInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "shareMint",
            "type": "pubkey"
          },
          {
            "name": "maxPriceAgeSecs",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "venue",
      "docs": [
        "랜딩처 하나."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "kind",
            "type": {
              "defined": {
                "name": "venueKind"
              }
            }
          },
          {
            "name": "program",
            "docs": [
              "랜딩처 프로그램 ID. 종류가 정한다(어댑터가 그 프로그램의 계정 배치만 읽는다)."
            ],
            "type": "pubkey"
          },
          {
            "name": "maxWeightBps",
            "docs": [
              "이 랜딩처에 둔 가치 ÷ NAV의 상한(bps). `allocate`가 검사한다."
            ],
            "type": "u16"
          },
          {
            "name": "depositsEnabled",
            "docs": [
              "새 배분 허용 여부. 회수(`deallocate`)와 상환에는 영향이 없다."
            ],
            "type": "bool"
          },
          {
            "name": "label",
            "docs": [
              "표시용 이름(UTF-8, 남는 자리 0)."
            ],
            "type": {
              "array": [
                "u8",
                16
              ]
            }
          },
          {
            "name": "authorityBump",
            "docs": [
              "랜딩처 권한 PDA `[\"venue_auth\", vault, [venue_index]]`의 bump."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "venueConfigUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "venueIndex",
            "type": "u8"
          },
          {
            "name": "maxWeightBps",
            "type": "u16"
          },
          {
            "name": "depositsEnabled",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "venueKind",
      "docs": [
        "랜딩처 종류. 종류마다 `adapters`에 어댑터가 하나 있다."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "mockCToken"
          },
          {
            "name": "mockShares"
          }
        ]
      }
    },
    {
      "name": "venueLegSettled",
      "docs": [
        "`redeem_with_venues`의 leg 하나 결과."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "positionIndex",
            "type": "u8"
          },
          {
            "name": "unitsWithdrawn",
            "docs": [
              "랜딩처에서 빼서 버퍼로 옮긴 영수증과 받은 수량."
            ],
            "type": "u64"
          },
          {
            "name": "amountWithdrawn",
            "type": "u64"
          },
          {
            "name": "unitsInKind",
            "docs": [
              "상환자에게 그대로 넘긴 영수증과 그 장부 가치(자산 최소 단위)."
            ],
            "type": "u64"
          },
          {
            "name": "valueInKind",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "venueLossRecognized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "positionIndex",
            "type": "u8"
          },
          {
            "name": "venueRate",
            "docs": [
              "관리자가 반영한 랜딩처 교환비(10^12 단위, 내림). 새 `peak_rate`다."
            ],
            "type": "u64"
          },
          {
            "name": "rate",
            "docs": [
              "반영 뒤 금고가 쓰는 교환비."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "venueRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "venueIndex",
            "type": "u8"
          },
          {
            "name": "program",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "maxWeightBps",
            "type": "u16"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "bpsDenominator",
      "docs": [
        "비중 한도의 분모. 10_000 = 100%."
      ],
      "type": "u16",
      "value": "10000"
    },
    {
      "name": "deadShares",
      "docs": [
        "첫 예치 때 누구에게도 주지 않고 `total_shares`에만 더해 두는 지분(0.001 STAPLE).",
        "지분 총량이 0으로 돌아가지 못하게 해서, 총량이 아주 작을 때 지분 가격을 부풀려",
        "다음 예치자의 반올림 손실을 키우는 공격의 비용을 올린다."
      ],
      "type": "u64",
      "value": "1000"
    },
    {
      "name": "faucetClaimSeed",
      "docs": [
        "faucet 수령 기록 PDA seed. 전체 seed는 `[\"faucet_claim\", faucet, user]`.",
        "이 계정이 있으면 그 지갑은 그 faucet에서 이미 받았다."
      ],
      "type": "bytes",
      "value": "[102, 97, 117, 99, 101, 116, 95, 99, 108, 97, 105, 109]"
    },
    {
      "name": "faucetSeed",
      "docs": [
        "시연용 모의 토큰 faucet PDA seed. 전체 seed는 `[\"faucet\", vault, asset_mint]`.",
        "이 PDA가 모의 토큰 mint의 발행 권한을 가진다."
      ],
      "type": "bytes",
      "value": "[102, 97, 117, 99, 101, 116]"
    },
    {
      "name": "legAccounts",
      "docs": [
        "`redeem_with_venues`의 leg 하나가 쓰는 remaining account 수.",
        "`[랜딩처 프로그램, 랜딩처 상태(쓰기), 랜딩처 유동성 계정(쓰기), 영수증 mint(쓰기),",
        "포지션 영수증(쓰기), 포지션 중간 계정(쓰기), 랜딩처 권한 PDA, 상환자 영수증 계정(쓰기)]`"
      ],
      "type": "u8",
      "value": "8"
    },
    {
      "name": "maxAssets",
      "docs": [
        "금고 하나가 담을 수 있는 자산 슬롯 수.",
        "상환은 모든 슬롯의 계정 3개(mint, 보관 계정, 받는 계정)를 한 트랜잭션에 실어야 한다.",
        "슬롯 8개 상환은 지분 주인이 수수료도 낼 때(서명 1개) 기존 형식 트랜잭션 한도(1232바이트)",
        "안에 들어온다. 수수료 납부자가 따로 서명하면 1243바이트로 한도를 넘으므로 주소 조회",
        "테이블(v0 트랜잭션)을 써야 한다. 두 경우 모두 테스트가 고정한다."
      ],
      "type": "u8",
      "value": "8"
    },
    {
      "name": "maxAssetDecimals",
      "docs": [
        "등록할 수 있는 자산의 최대 자릿수. 10^(decimals + 2)가 u128 안에 넉넉히 들어온다."
      ],
      "type": "u8",
      "value": "18"
    },
    {
      "name": "maxPositions",
      "docs": [
        "금고 하나에 둘 수 있는 포지션(자산 × 랜딩처) 수."
      ],
      "type": "u8",
      "value": "8"
    },
    {
      "name": "maxVenues",
      "docs": [
        "금고 하나에 등록할 수 있는 랜딩처 수."
      ],
      "type": "u8",
      "value": "4"
    },
    {
      "name": "nameLen",
      "docs": [
        "금고 이름 길이(바이트). UTF-8, 남는 자리는 0."
      ],
      "type": "u8",
      "value": "16"
    },
    {
      "name": "priceDecimals",
      "docs": [
        "가격 자릿수. 가격은 \"토큰 1개(소수점 적용 후)의 USD 값 × 10^8\"이다.",
        "예: 1.00 USD = 100_000_000. Pyth의 USD 피드가 흔히 쓰는 지수(-8)와 같다."
      ],
      "type": "u8",
      "value": "8"
    },
    {
      "name": "rateDecimals",
      "docs": [
        "교환비 자릿수. 교환비는 \"영수증 1단위가 갚을 자산 최소 단위 수 × 10^12\"다."
      ],
      "type": "u8",
      "value": "12"
    },
    {
      "name": "receiptSeed",
      "docs": [
        "cToken형 포지션의 영수증 토큰 계정 PDA seed. 전체 seed는 `[\"receipt\", vault, venue_state]`."
      ],
      "type": "bytes",
      "value": "[114, 101, 99, 101, 105, 112, 116]"
    },
    {
      "name": "reserveSeed",
      "docs": [
        "자산 보관 계정 PDA seed. 전체 seed는 `[\"reserve\", vault, asset_mint]`."
      ],
      "type": "bytes",
      "value": "[114, 101, 115, 101, 114, 118, 101]"
    },
    {
      "name": "shareDecimals",
      "docs": [
        "STAPLE 지분 토큰 자릿수. 첫 예치에서 1 STAPLE = 1 USD로 시작한다."
      ],
      "type": "u8",
      "value": "6"
    },
    {
      "name": "shareMintSeed",
      "docs": [
        "STAPLE 지분 토큰 mint PDA seed. 전체 seed는 `[\"share_mint\", vault]`."
      ],
      "type": "bytes",
      "value": "[115, 104, 97, 114, 101, 95, 109, 105, 110, 116]"
    },
    {
      "name": "stageSeed",
      "docs": [
        "포지션 중간 계정 PDA seed. 전체 seed는 `[\"stage\", vault, venue_state]`.",
        "보관 계정 → 중간 계정 → 랜딩처 순서로 보낸다. 평소 잔액은 0이다."
      ],
      "type": "bytes",
      "value": "[115, 116, 97, 103, 101]"
    },
    {
      "name": "valueDecimals",
      "docs": [
        "가치(USD) 자릿수. NAV와 예치 가치는 \"USD × 10^6\"(마이크로 USD)이다."
      ],
      "type": "u8",
      "value": "6"
    },
    {
      "name": "vaultSeed",
      "docs": [
        "금고 PDA seed. 전체 seed는 `[\"vault\", admin]`.",
        "관리자 키를 seed에 넣어, 배포 직후 남이 먼저 초기화해 관리자 자리를 가로채는 일을 막는다."
      ],
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    },
    {
      "name": "venueAuthSeed",
      "docs": [
        "랜딩처 전용 권한 PDA seed. 전체 seed는 `[\"venue_auth\", vault, [venue_index]]`.",
        "랜딩처 CPI에는 금고 PDA 대신 이 PDA만 서명한다. 이 PDA가 가진 계정은 그 랜딩처의",
        "중간 계정과 영수증 계정뿐이라, 랜딩처 프로그램이 받은 서명으로 건드릴 수 있는 범위가",
        "그 랜딩처에 맡긴 몫으로 묶인다."
      ],
      "type": "bytes",
      "value": "[118, 101, 110, 117, 101, 95, 97, 117, 116, 104]"
    }
  ]
};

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
        "NAV에 들어가는 가격이 하나라도 유효 시간을 넘겼으면 거절한다."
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
        "장부 수량 × 저장된 가격의 합이고 내림한다. 가격이 유효 시간을 넘겼어도 계산은",
        "하고 `stale`로 알린다."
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
      "name": "setPrice",
      "docs": [
        "자산 가격을 쓴다. 관리자만 부른다. Pyth 연동 전까지의 가격 입력 경로다.",
        "",
        "- `mint`: 가격을 바꿀 자산.",
        "- `price`: 토큰 1개의 USD 값 × 10^8. 0은 거절한다.",
        "",
        "가격 변화 폭에는 제한이 없다(신뢰 가정). 갱신 시각은 체인 시계로 기록한다."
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
    }
  ],
  "types": [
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
              "NAV에 들어간 가격 중 유효 시간을 넘긴 것이 있으면 `true`."
            ],
            "type": "bool"
          },
          {
            "name": "timestamp",
            "docs": [
              "계산에 쓴 체인 시각(Unix 초)."
            ],
            "type": "i64"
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
        "- 슬롯은 추가만 되고 지워지지 않는다. 순서도 바뀌지 않는다."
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
      "name": "priceDecimals",
      "docs": [
        "가격 자릿수. 가격은 \"토큰 1개(소수점 적용 후)의 USD 값 × 10^8\"이다.",
        "예: 1.00 USD = 100_000_000. Pyth의 USD 피드가 흔히 쓰는 지수(-8)와 같다."
      ],
      "type": "u8",
      "value": "8"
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
    }
  ]
};

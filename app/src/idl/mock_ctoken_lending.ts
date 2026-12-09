/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/mock_ctoken_lending.json`.
 */
export type MockCtokenLending = {
  "address": "3kyUMkYHRYChgSdYvCZ33HDTrBnUt8pgoHpFXjwRBwNn",
  "metadata": {
    "name": "mockCtokenLending",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Mock cToken-style lending reserve (Kamino/Save shape) for local STAPLE tests only"
  },
  "instructions": [
    {
      "name": "accrueInterest",
      "docs": [
        "대출 이자가 쌓인다. 빌린 양이 늘어 교환비가 오른다."
      ],
      "discriminator": [
        47,
        40,
        115,
        198,
        91,
        12,
        222,
        49
      ],
      "accounts": [
        {
          "name": "operator",
          "signer": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "reserve",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "borrow",
      "docs": [
        "운영자가 유동성을 빌려 간다(대출자 흉내). 가용량을 모두 빌리면 사용률 100%다."
      ],
      "discriminator": [
        228,
        253,
        131,
        202,
        207,
        116,
        89,
        18
      ],
      "accounts": [
        {
          "name": "operator",
          "signer": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "reserve",
          "writable": true
        },
        {
          "name": "liquidityMint",
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "liquiditySupply",
          "writable": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "operatorLiquidity",
          "writable": true
        },
        {
          "name": "liquidityTokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "deposit",
      "docs": [
        "유동성을 넣고 영수증 토큰을 받는다. 공급 계정에 실제로 들어온 양만 인정한다."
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
          "name": "owner",
          "signer": true
        },
        {
          "name": "reserve",
          "writable": true
        },
        {
          "name": "liquidityMint",
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "liquiditySupply",
          "writable": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "collateralMint",
          "writable": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "userLiquidity",
          "writable": true
        },
        {
          "name": "userCollateral",
          "writable": true
        },
        {
          "name": "liquidityTokenProgram"
        },
        {
          "name": "collateralTokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initReserve",
      "docs": [
        "자산 하나의 준비금(reserve)을 연다. 서명자가 운영자다.",
        "준비금 주소는 `[\"reserve\", operator, liquidity_mint]`라 운영자마다 시장이 따로 생긴다."
      ],
      "discriminator": [
        138,
        245,
        71,
        225,
        153,
        4,
        3,
        43
      ],
      "accounts": [
        {
          "name": "operator",
          "writable": true,
          "signer": true
        },
        {
          "name": "liquidityMint"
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
                "path": "operator"
              },
              {
                "kind": "account",
                "path": "liquidityMint"
              }
            ]
          }
        },
        {
          "name": "liquiditySupply",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  113,
                  117,
                  105,
                  100,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "reserve"
              }
            ]
          }
        },
        {
          "name": "collateralMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  108,
                  108,
                  97,
                  116,
                  101,
                  114,
                  97,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "reserve"
              }
            ]
          }
        },
        {
          "name": "liquidityTokenProgram"
        },
        {
          "name": "collateralTokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "repay",
      "docs": [
        "운영자가 빌린 것을 갚는다. 갚은 만큼 가용량이 늘어 출금이 다시 열린다."
      ],
      "discriminator": [
        234,
        103,
        67,
        82,
        208,
        234,
        219,
        166
      ],
      "accounts": [
        {
          "name": "operator",
          "signer": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "reserve",
          "writable": true
        },
        {
          "name": "liquidityMint",
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "liquiditySupply",
          "writable": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "operatorLiquidity",
          "writable": true
        },
        {
          "name": "liquidityTokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdraw",
      "docs": [
        "영수증 토큰을 태우고 유동성을 받는다. 가용 유동성이 모자라면 거절한다."
      ],
      "discriminator": [
        183,
        18,
        70,
        156,
        148,
        109,
        161,
        34
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "reserve",
          "writable": true
        },
        {
          "name": "liquidityMint",
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "liquiditySupply",
          "writable": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "collateralMint",
          "writable": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "userLiquidity",
          "writable": true
        },
        {
          "name": "userCollateral",
          "writable": true
        },
        {
          "name": "liquidityTokenProgram"
        },
        {
          "name": "collateralTokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "collateral",
          "type": "u64"
        }
      ]
    },
    {
      "name": "writeOff",
      "docs": [
        "갚지 못한 대출을 손실 처리한다. 빌린 양이 줄어 교환비가 내린다(해킹·부실 흉내)."
      ],
      "discriminator": [
        42,
        219,
        118,
        129,
        76,
        117,
        45,
        177
      ],
      "accounts": [
        {
          "name": "operator",
          "signer": true,
          "relations": [
            "reserve"
          ]
        },
        {
          "name": "reserve",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "reserve",
      "discriminator": [
        43,
        242,
        204,
        202,
        26,
        247,
        59,
        127
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6001,
      "name": "insufficientLiquidity",
      "msg": "Not enough available liquidity in the reserve"
    },
    {
      "code": 6002,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "reserve",
      "docs": [
        "자산 하나의 준비금. PDA `[\"reserve\", operator, liquidity_mint]`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "operator",
            "type": "pubkey"
          },
          {
            "name": "liquidityMint",
            "type": "pubkey"
          },
          {
            "name": "liquiditySupply",
            "docs": [
              "준비금 PDA가 가진 유동성 공급 계정. PDA `[\"liquidity\", reserve]`."
            ],
            "type": "pubkey"
          },
          {
            "name": "collateralMint",
            "docs": [
              "영수증 토큰 mint(SPL Token). PDA `[\"collateral\", reserve]`, 발행 권한은 준비금 PDA."
            ],
            "type": "pubkey"
          },
          {
            "name": "available",
            "docs": [
              "지금 출금할 수 있는 유동성(장부 값)."
            ],
            "type": "u64"
          },
          {
            "name": "borrowed",
            "docs": [
              "빌려 간 유동성과 쌓인 이자(장부 값)."
            ],
            "type": "u64"
          },
          {
            "name": "collateralSupply",
            "docs": [
              "발행된 영수증 토큰 총량."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "collateralSeed",
      "type": "bytes",
      "value": "[99, 111, 108, 108, 97, 116, 101, 114, 97, 108]"
    },
    {
      "name": "liquiditySeed",
      "type": "bytes",
      "value": "[108, 105, 113, 117, 105, 100, 105, 116, 121]"
    },
    {
      "name": "reserveSeed",
      "type": "bytes",
      "value": "[114, 101, 115, 101, 114, 118, 101]"
    }
  ]
};

/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/mock_share_lending.json`.
 */
export type MockShareLending = {
  "address": "31ap7R4gxLsQqYZXDexVbMv9nXy1Qmk9EjVscXNkJToN",
  "metadata": {
    "name": "mockShareLending",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Mock share-account lending bank (marginfi shape) for local STAPLE tests only"
  },
  "instructions": [
    {
      "name": "accrueInterest",
      "docs": [
        "대출 이자가 쌓인다. 몫 1개의 값이 오른다."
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
            "bank"
          ]
        },
        {
          "name": "bank",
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
        "운영자가 유동성을 빌려 간다. 가용량을 모두 빌리면 사용률 100%다."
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
            "bank"
          ]
        },
        {
          "name": "bank",
          "writable": true
        },
        {
          "name": "mint",
          "relations": [
            "bank"
          ]
        },
        {
          "name": "liquidityVault",
          "writable": true,
          "relations": [
            "bank"
          ]
        },
        {
          "name": "operatorToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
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
        "예치한다. 유동성 금고에 실제로 들어온 양만큼 몫을 적는다."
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
          "signer": true,
          "relations": [
            "lendingAccount"
          ]
        },
        {
          "name": "bank",
          "writable": true,
          "relations": [
            "lendingAccount"
          ]
        },
        {
          "name": "lendingAccount",
          "writable": true
        },
        {
          "name": "mint",
          "relations": [
            "bank"
          ]
        },
        {
          "name": "liquidityVault",
          "writable": true,
          "relations": [
            "bank"
          ]
        },
        {
          "name": "userToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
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
      "name": "initAccount",
      "docs": [
        "대출 계정을 만든다. PDA `[\"account\", bank, owner]`. 주인이 서명해야 한다."
      ],
      "discriminator": [
        169,
        188,
        158,
        199,
        9,
        151,
        101,
        125
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "bank"
        },
        {
          "name": "lendingAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  99,
                  99,
                  111,
                  117,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "bank"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initBank",
      "docs": [
        "자산 하나의 은행(bank)을 연다. PDA `[\"bank\", operator, mint]`."
      ],
      "discriminator": [
        73,
        111,
        27,
        243,
        202,
        129,
        159,
        80
      ],
      "accounts": [
        {
          "name": "operator",
          "writable": true,
          "signer": true
        },
        {
          "name": "mint"
        },
        {
          "name": "bank",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  110,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "operator"
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "liquidityVault",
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
                "path": "bank"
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
      "args": []
    },
    {
      "name": "repay",
      "docs": [
        "운영자가 빌린 것을 갚는다."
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
            "bank"
          ]
        },
        {
          "name": "bank",
          "writable": true
        },
        {
          "name": "mint",
          "relations": [
            "bank"
          ]
        },
        {
          "name": "liquidityVault",
          "writable": true,
          "relations": [
            "bank"
          ]
        },
        {
          "name": "operatorToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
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
        "몫을 줄이고 유동성을 받는다. 가용 유동성이 모자라면 거절한다."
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
          "signer": true,
          "relations": [
            "lendingAccount"
          ]
        },
        {
          "name": "bank",
          "writable": true,
          "relations": [
            "lendingAccount"
          ]
        },
        {
          "name": "lendingAccount",
          "writable": true
        },
        {
          "name": "mint",
          "relations": [
            "bank"
          ]
        },
        {
          "name": "liquidityVault",
          "writable": true,
          "relations": [
            "bank"
          ]
        },
        {
          "name": "userToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "writeOff",
      "docs": [
        "갚지 못한 대출을 손실 처리한다. 몫 1개의 값이 내린다."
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
            "bank"
          ]
        },
        {
          "name": "bank",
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
      "name": "bank",
      "discriminator": [
        142,
        49,
        166,
        242,
        50,
        66,
        97,
        188
      ]
    },
    {
      "name": "lendingAccount",
      "discriminator": [
        228,
        94,
        130,
        81,
        187,
        182,
        230,
        85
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
      "msg": "Not enough available liquidity in the bank"
    },
    {
      "code": 6002,
      "name": "insufficientShares",
      "msg": "Account does not hold that many shares"
    },
    {
      "code": 6003,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "bank",
      "docs": [
        "자산 하나의 은행. PDA `[\"bank\", operator, mint]`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "operator",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "liquidityVault",
            "docs": [
              "은행 PDA가 가진 유동성 금고 계정. PDA `[\"liquidity\", bank]`."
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
            "name": "totalShares",
            "docs": [
              "모든 대출 계정의 몫 합."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "lendingAccount",
      "docs": [
        "대출 계정. PDA `[\"account\", bank, owner]`. 몫은 옮길 수 없다."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bank",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "shares",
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
      "name": "accountSeed",
      "type": "bytes",
      "value": "[97, 99, 99, 111, 117, 110, 116]"
    },
    {
      "name": "bankSeed",
      "type": "bytes",
      "value": "[98, 97, 110, 107]"
    },
    {
      "name": "vaultSeed",
      "type": "bytes",
      "value": "[108, 105, 113, 117, 105, 100, 105, 116, 121]"
    }
  ]
};

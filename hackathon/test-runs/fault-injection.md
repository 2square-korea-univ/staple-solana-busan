## F01 상환 수량을 올림

```diff
--- a/programs/staple_vault/src/math.rs
+++ b/programs/staple_vault/src/math.rs
@@ -82,3 +82,3 @@
     }
-    mul_div(balance, shares, total_shares as u128, Rounding::Down)
+    mul_div(balance, shares, total_shares as u128, Rounding::Up)
 }
```

- 단위 테스트: 9 통과, 2 실패
    - math::tests::redeem_never_lowers_remaining_balance_per_share
    - math::tests::redeem_rounds_down_and_never_exceeds_pro_rata
- 통합 테스트: 44 통과, 5 실패
    - redeem › rejects minimum amounts with the wrong length or above the payout
    - redeem › pays every asset pro rata, rounds each payout down and never touches prices
    - redeem › leaves the dead shares and their backing behind when every holder exits
    - a vault with every slot filled › rejects a redeem that would burn shares for nothing
    - a vault with every slot filled › redeems all eight slots in one transaction signed by the holder alone
- 판정: 검출

## F02 set_price와 set_asset_config의 관리자 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -625,4 +625,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = admin @ VaultError::Unauthorized
+        bump = vault.bump
     )]
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 41 통과, 8 실패
    - set_price and set_asset_config › reject a signer who is not the admin
    - deposit › rejects a first deposit worth no more than the dead shares
    - deposit › mints 1 STAPLE per USD on the first deposit and locks the dead shares
    - deposit › rejects a zero amount and a share minimum that is not met
    - deposit › rejects an RWA deposit that would push its weight over the cap
    - nav › returns the sum of booked balances at stored prices
    - nav › moves when the admin updates the RWA price, and the share price follows
    - nav › prices a later deposit at the NAV rounded up and rounds the shares down
- 판정: 검출

## F03 예치 지분 계산의 분모 NAV를 내림

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -249,3 +249,3 @@
         let total_shares_before = vault.total_shares;
-        let nav_before_ceil = vault.nav(Rounding::Up)?;
+        let nav_before_ceil = vault.nav(Rounding::Down)?;
 
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 48 통과, 1 실패
    - nav › prices a later deposit at the NAV rounded up and rounds the shares down
- 판정: 검출

## F04 예치 가치를 올림

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -274,3 +274,3 @@
 
-        let value_in = math::asset_value(received, price, decimals, Rounding::Down)
+        let value_in = math::asset_value(received, price, decimals, Rounding::Up)
             .ok_or(VaultError::MathOverflow)?;
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 46 통과, 3 실패
    - deposit › rounding boundary: 99 units of BPLR mint nothing, 100 units mint exactly one share unit
    - deposit › mints shares for an RWA deposit inside its weight cap
    - nav › returns the sum of booked balances at stored prices
- 판정: 검출

## F05 예치의 보관 계정 주소 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -235,7 +235,2 @@
 
-        require_keys_eq!(
-            ctx.accounts.reserve.key(),
-            slot.reserve,
-            VaultError::SlotAccountMismatch
-        );
         require!(slot.deposits_enabled, VaultError::DepositsDisabled);
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 44 통과, 5 실패
    - deposit › rejects a token account that is not the registered reserve
    - nav › returns the sum of booked balances at stored prices
    - nav › moves when the admin updates the RWA price, and the share price follows
    - nav › prices a later deposit at the NAV rounded up and rounds the shares down
    - nav › ignores tokens sent straight to a reserve account
- 판정: 검출

## F06 예치의 가격 유효 시간 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -241,6 +241,2 @@
         require!(slot.deposits_enabled, VaultError::DepositsDisabled);
-        require!(
-            slot.price_is_fresh(now, vault.max_price_age_secs) && vault.prices_fresh(now),
-            VaultError::StalePrice
-        );
 
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 47 통과, 2 실패
    - price validity window › rejects deposits once the price is older than the window, and reports it in nav
    - price validity window › rejects a deposit into a fresh slot while another slot's price is stale
- 판정: 검출

## F07 상환의 보관 계정 주소 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -414,7 +414,2 @@
             require_keys_eq!(mint_info.key(), slot.mint, VaultError::SlotAccountMismatch);
-            require_keys_eq!(
-                reserve_info.key(),
-                slot.reserve,
-                VaultError::SlotAccountMismatch
-            );
 
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 48 통과, 1 실패
    - redeem › rejects a token account passed in place of a reserve
- 판정: 검출

## F08 받은 수량 대신 보낸 수량을 장부에 기록

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -295,3 +295,3 @@
             .balance
-            .checked_add(received)
+            .checked_add(amount)
             .ok_or(VaultError::MathOverflow)?;
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 47 통과, 2 실패
    - a vault with every slot filled › books only what a transfer-fee asset actually delivers
    - a vault with every slot filled › redeems all eight slots in one transaction signed by the holder alone
- 판정: 검출

## F09 비중 한도 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -306,6 +306,2 @@
         let nav_after = vault.nav(Rounding::Down)?;
-        require!(
-            math::within_weight_cap(slot_value_ceil, nav_after, max_weight_bps),
-            VaultError::WeightCapExceeded
-        );
 
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 41 통과, 8 실패
    - deposit › does not let a weight-capped RWA asset seed an empty vault
    - deposit › mints 1 STAPLE per USD on the first deposit and locks the dead shares
    - deposit › rounding boundary: 99 units of BPLR mint nothing, 100 units mint exactly one share unit
    - deposit › mints shares for an RWA deposit inside its weight cap
    - deposit › rejects an RWA deposit that would push its weight over the cap
    - nav › returns the sum of booked balances at stored prices
    - nav › moves when the admin updates the RWA price, and the share price follows
    - nav › prices a later deposit at the NAV rounded up and rounds the shares down
- 판정: 검출

## F10 첫 예치에서 잠금 지분을 남기지 않음

```diff
--- a/programs/staple_vault/src/math.rs
+++ b/programs/staple_vault/src/math.rs
@@ -70,3 +70,3 @@
         }
-        return Some((to_user, value_in));
+        return Some((value_in, value_in));
     }
```

- 단위 테스트: 10 통과, 1 실패
    - math::tests::first_deposit_locks_dead_shares
- 통합 테스트: 47 통과, 2 실패
    - deposit › mints 1 STAPLE per USD on the first deposit and locks the dead shares
    - redeem › leaves the dead shares and their backing behind when every holder exits
- 판정: 검출

## F11 예치 한도 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -297,6 +297,2 @@
             .ok_or(VaultError::MathOverflow)?;
-        require!(
-            slot.balance <= slot.deposit_cap,
-            VaultError::DepositCapExceeded
-        );
         let max_weight_bps = slot.max_weight_bps;
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 46 통과, 3 실패
    - deposit › rejects a deposit over the asset deposit cap
    - nav › returns the sum of booked balances at stored prices
    - nav › moves when the admin updates the RWA price, and the share price follows
- 판정: 검출

## F12 register_asset의 관리자 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -599,4 +599,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = admin @ VaultError::Unauthorized
+        bump = vault.bump
     )]
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 34 통과, 15 실패
    - register_asset › rejects a signer who is not the admin
    - register_asset › rejects a zero price and an out-of-range weight cap
    - register_asset › registers mock USDC (SPL Token) and mock BPLR (Token-2022, RWA slot)
    - deposit › does not let a weight-capped RWA asset seed an empty vault
    - deposit › rounding boundary: 99 units of BPLR mint nothing, 100 units mint exactly one share unit
    - deposit › mints shares for an RWA deposit inside its weight cap
    - deposit › rejects an RWA deposit that would push its weight over the cap
    - nav › returns the sum of booked balances at stored prices
    - nav › moves when the admin updates the RWA price, and the share price follows
    - nav › prices a later deposit at the NAV rounded up and rounds the shares down
    - redeem › rejects zero shares and malformed remaining accounts
    - redeem › rejects minimum amounts with the wrong length or above the payout
    - redeem › pays every asset pro rata, rounds each payout down and never touches prices
    - redeem › still redeems while deposits are disabled
    - redeem › leaves the dead shares and their backing behind when every holder exits
- 판정: 검출

## F13 상환 뒤 장부 수량을 줄이지 않음

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -399,8 +399,2 @@
             .ok_or(VaultError::MathOverflow)?;
-        for (slot, amount) in vault.assets.iter_mut().zip(amounts_out.iter()) {
-            slot.balance = slot
-                .balance
-                .checked_sub(*amount)
-                .ok_or(VaultError::MathOverflow)?;
-        }
 
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 46 통과, 3 실패
    - redeem › pays every asset pro rata, rounds each payout down and never touches prices
    - redeem › leaves the dead shares and their backing behind when every holder exits
    - a vault with every slot filled › redeems all eight slots in one transaction signed by the holder alone
- 판정: 검출

## F14 조회용 NAV를 올림

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -522,3 +522,3 @@
         let now = Clock::get()?.unix_timestamp;
-        let nav_usd = vault.nav(Rounding::Down)?;
+        let nav_usd = vault.nav(Rounding::Up)?;
         let share_price_usd =
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 48 통과, 1 실패
    - nav › moves when the admin updates the RWA price, and the share price follows
- 판정: 검출

## F15 open_faucet의 관리자 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -687,4 +687,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = admin @ VaultError::Unauthorized
+        bump = vault.bump
     )]
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 46 통과, 3 실패
    - faucet for demo tokens › rejects a signer who is not the admin
    - faucet for demo tokens › rejects a zero amount and an asset the vault does not hold
    - faucet for demo tokens › pays a fixed amount once per wallet and leaves the vault books alone
- 판정: 검출

## F16 open_faucet의 발행 권한 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -471,7 +471,2 @@
         ctx.accounts.vault.slot_index(&mint_key)?;
-        let authority: Option<Pubkey> = ctx.accounts.asset_mint.mint_authority.into();
-        require!(
-            authority == Some(ctx.accounts.faucet.key()),
-            VaultError::FaucetNotMintAuthority
-        );
 
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 48 통과, 1 실패
    - faucet for demo tokens › refuses an asset whose mint authority is not the faucet
- 판정: 검출

## F17 같은 자산의 faucet을 다시 열 수 있게 함

```diff
--- a/programs/staple_vault/Cargo.toml
+++ b/programs/staple_vault/Cargo.toml
@@ -23,3 +23,3 @@
 [dependencies]
-anchor-lang = "1.2.2"
+anchor-lang = { version = "1.2.2", features = ["init-if-needed"] }
 anchor-spl = "1.2.2"
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -694,3 +694,3 @@
     #[account(
-        init,
+        init_if_needed,
         payer = admin,
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 48 통과, 1 실패
    - faucet for demo tokens › works for a Token-2022 asset and opens only once per asset
- 판정: 검출

## F18 지갑당 한 번 받는 제한 제거

```diff
--- a/programs/staple_vault/Cargo.toml
+++ b/programs/staple_vault/Cargo.toml
@@ -23,3 +23,3 @@
 [dependencies]
-anchor-lang = "1.2.2"
+anchor-lang = { version = "1.2.2", features = ["init-if-needed"] }
 anchor-spl = "1.2.2"
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -718,3 +718,3 @@
     #[account(
-        init,
+        init_if_needed,
         payer = user,
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 48 통과, 1 실패
    - faucet for demo tokens › pays a fixed amount once per wallet and leaves the vault books alone
- 판정: 검출

## F19 상환의 지분 mint 검사(has_one = share_mint) 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -663,4 +663,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = share_mint
+        bump = vault.bump
     )]
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 46 통과, 3 실패
    - redeem › rejects a share mint that is not the vault's, so fake shares cannot drain the vault
    - redeem › still redeems while deposits are disabled
    - redeem › leaves the dead shares and their backing behind when every holder exits
- 판정: 검출

## F20 예치에서 다른 슬롯의 가격 유효 시간 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -242,3 +242,3 @@
         require!(
-            slot.price_is_fresh(now, vault.max_price_age_secs) && vault.prices_fresh(now),
+            slot.price_is_fresh(now, vault.max_price_age_secs),
             VaultError::StalePrice
```

- 단위 테스트: 11 통과, 0 실패
- 통합 테스트: 48 통과, 1 실패
    - price validity window › rejects a deposit into a fresh slot while another slot's price is stale
- 판정: 검출

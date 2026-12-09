## F01 상환 수량을 올림

```diff
--- a/programs/staple_vault/src/math.rs
+++ b/programs/staple_vault/src/math.rs
@@ -90,3 +90,3 @@
     }
-    mul_div(balance, shares, total_shares as u128, Rounding::Down)
+    mul_div(balance, shares, total_shares as u128, Rounding::Up)
 }
```

- 단위 테스트: 14 통과, 2 실패
    - math::tests::redeem_rounds_down_and_never_exceeds_pro_rata
    - math::tests::redeem_never_lowers_remaining_balance_per_share
- 통합 테스트: 67 통과, 14 실패
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › pulls the shortfall from a venue when the buffer runs short
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
    - staple-sol: SOL and LST basket › redeems wSOL and every LST pro rata without touching prices
    - redeem › rejects minimum amounts with the wrong length or above the payout
    - redeem › pays every asset pro rata, rounds each payout down and never touches prices
    - redeem › still redeems while deposits are disabled
    - redeem › leaves the dead shares and their backing behind when every holder exits
    - a vault with every slot filled › rejects a redeem that would burn shares for nothing
    - a vault with every slot filled › redeems all eight slots in one transaction signed by the holder alone
- 판정: 검출

## F02 set_price와 set_asset_config의 관리자 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -832,4 +832,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = admin @ VaultError::Unauthorized
+        bump = vault.bump
     )]
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 55 통과, 26 실패
    - staple-usd: diversified dollar basket › rejects venue and position setup from anyone but the admin
    - staple-usd: diversified dollar basket › registers three venues and four positions, and rejects mismatched ones
    - staple-usd: diversified dollar basket › spreads deposits over three venues inside their caps and keeps a buffer
    - staple-usd: diversified dollar basket › refuses an allocation that would push a venue over its cap
    - staple-usd: diversified dollar basket › refuses an allocation that would leave the buffer below 20%
    - staple-usd: diversified dollar basket › counts venue positions in NAV at their exchange rates
    - staple-usd: diversified dollar basket › prices a later deposit at the NAV that includes venue interest
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › refuses a plain redeem that the buffer cannot pay
    - staple-usd: diversified dollar basket › pulls the shortfall from a venue when the buffer runs short
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
    - staple-sol: SOL and LST basket › caps how far one price update can move an LST rate
    - set_price and set_asset_config › reject a signer who is not the admin
    - deposit › rejects a first deposit worth no more than the dead shares
    - deposit › mints 1 STAPLE per USD on the first deposit and locks the dead shares
    - deposit › rejects a zero amount and a share minimum that is not met
    - deposit › rejects an RWA deposit that would push its weight over the cap
    - nav › returns the sum of booked balances at stored prices
    - nav › moves when the admin updates the RWA price, and the share price follows
    - nav › prices a later deposit at the NAV rounded up and rounds the shares down
    - price validity window › rejects a deposit into a fresh slot while another slot's price is stale
- 판정: 검출

## F03 예치 지분 계산의 분모 NAV를 내림

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -365,3 +365,3 @@
         let total_shares_before = vault.total_shares;
-        let nav_before_ceil = vault.nav_at(Rounding::Up, &venue_rates)?;
+        let nav_before_ceil = vault.nav_at(Rounding::Down, &venue_rates)?;
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - nav › prices a later deposit at the NAV rounded up and rounds the shares down
- 판정: 검출

## F04 예치 가치를 올림

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -390,3 +390,3 @@
 
-        let value_in = math::asset_value(received, price, decimals, Rounding::Down)
+        let value_in = math::asset_value(received, price, decimals, Rounding::Up)
             .ok_or(VaultError::MathOverflow)?;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 78 통과, 3 실패
    - deposit › rounding boundary: 99 units of BPLR mint nothing, 100 units mint exactly one share unit
    - deposit › mints shares for an RWA deposit inside its weight cap
    - nav › returns the sum of booked balances at stored prices
- 판정: 검출

## F05 예치의 보관 계정 주소 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -351,7 +351,2 @@
 
-        require_keys_eq!(
-            ctx.accounts.reserve.key(),
-            slot.reserve,
-            VaultError::SlotAccountMismatch
-        );
         require!(slot.deposits_enabled, VaultError::DepositsDisabled);
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 76 통과, 5 실패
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
@@ -357,6 +357,2 @@
         require!(slot.deposits_enabled, VaultError::DepositsDisabled);
-        require!(
-            slot.price_is_fresh(now, vault.max_price_age_secs) && vault.prices_fresh(now),
-            VaultError::StalePrice
-        );
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 79 통과, 2 실패
    - price validity window › rejects deposits once the price is older than the window, and reports it in nav
    - price validity window › rejects a deposit into a fresh slot while another slot's price is stale
- 판정: 검출

## F07 상환의 보관 계정 주소 검사 제거

```diff
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -86,7 +86,2 @@
             slot.mint,
-            VaultError::SlotAccountMismatch
-        );
-        require_keys_eq!(
-            accounts[1].key(),
-            slot.reserve,
             VaultError::SlotAccountMismatch
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - redeem › rejects a token account passed in place of a reserve
- 판정: 검출

## F08 받은 수량 대신 보낸 수량을 장부에 기록

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -411,3 +411,3 @@
             .balance
-            .checked_add(received)
+            .checked_add(amount)
             .ok_or(VaultError::MathOverflow)?;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 79 통과, 2 실패
    - a vault with every slot filled › books only what a transfer-fee asset actually delivers
    - a vault with every slot filled › redeems all eight slots in one transaction signed by the holder alone
- 판정: 검출

## F09 비중 한도 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -429,6 +429,2 @@
         let nav_after = vault.nav(Rounding::Down)?;
-        require!(
-            math::within_weight_cap(slot_value_ceil, nav_after, max_weight_bps),
-            VaultError::WeightCapExceeded
-        );
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 73 통과, 8 실패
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
@@ -78,3 +78,3 @@
         }
-        return Some((to_user, value_in));
+        return Some((value_in, value_in));
     }
```

- 단위 테스트: 15 통과, 1 실패
    - math::tests::first_deposit_locks_dead_shares
- 통합 테스트: 76 통과, 5 실패
    - staple-sol: SOL and LST basket › mints 1 staple-sol per SOL on the first deposit and values LSTs at their exchange rate
    - staple-sol: SOL and LST basket › raises the staple-sol price as LST exchange rates rise
    - staple-sol: SOL and LST basket › redeems wSOL and every LST pro rata without touching prices
    - deposit › mints 1 STAPLE per USD on the first deposit and locks the dead shares
    - redeem › leaves the dead shares and their backing behind when every holder exits
- 판정: 검출

## F11 예치 한도 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -416,6 +416,2 @@
         // 한도는 버퍼만이 아니라 랜딩처에 나간 몫까지 더한 보유량으로 잰다.
-        require!(
-            vault.holding_at(index, Rounding::Down, &venue_rates)? <= deposit_cap,
-            VaultError::DepositCapExceeded
-        );
         let slot_value_ceil = math::asset_value(
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 78 통과, 3 실패
    - deposit › rejects a deposit over the asset deposit cap
    - nav › returns the sum of booked balances at stored prices
    - nav › moves when the admin updates the RWA price, and the share price follows
- 판정: 검출

## F12 register_asset의 관리자 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -806,4 +806,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = admin @ VaultError::Unauthorized
+        bump = vault.bump
     )]
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 66 통과, 15 실패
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
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -185,8 +185,2 @@
         .ok_or(VaultError::MathOverflow)?;
-    for (slot, amount) in vault.assets.iter_mut().zip(amounts_out.iter()) {
-        slot.balance = slot
-            .balance
-            .checked_sub(*amount)
-            .ok_or(VaultError::MathOverflow)?;
-    }
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 72 통과, 9 실패
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › pulls the shortfall from a venue when the buffer runs short
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
    - redeem › pays every asset pro rata, rounds each payout down and never touches prices
    - redeem › leaves the dead shares and their backing behind when every holder exits
    - a vault with every slot filled › redeems all eight slots in one transaction signed by the holder alone
- 판정: 검출

## F14 조회용 NAV를 올림

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -665,3 +665,3 @@
         let now = Clock::get()?.unix_timestamp;
-        let nav_usd = vault.nav(Rounding::Down)?;
+        let nav_usd = vault.nav(Rounding::Up)?;
         let share_price_usd =
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 77 통과, 4 실패
    - staple-usd: diversified dollar basket › counts venue positions in NAV at their exchange rates
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
    - nav › moves when the admin updates the RWA price, and the share price follows
- 판정: 검출

## F15 open_faucet의 관리자 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -894,4 +894,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = admin @ VaultError::Unauthorized
+        bump = vault.bump
     )]
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 78 통과, 3 실패
    - faucet for demo tokens › rejects a signer who is not the admin
    - faucet for demo tokens › rejects a zero amount and an asset the vault does not hold
    - faucet for demo tokens › pays a fixed amount once per wallet and leaves the vault books alone
- 판정: 검출

## F16 open_faucet의 발행 권한 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -614,7 +614,2 @@
         ctx.accounts.vault.slot_index(&mint_key)?;
-        let authority: Option<Pubkey> = ctx.accounts.asset_mint.mint_authority.into();
-        require!(
-            authority == Some(ctx.accounts.faucet.key()),
-            VaultError::FaucetNotMintAuthority
-        );
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - faucet for demo tokens › refuses an asset whose mint authority is not the faucet
- 판정: 검출

## F17 같은 자산의 faucet을 다시 열 수 있게 함

```diff
--- a/programs/staple_vault/Cargo.toml
+++ b/programs/staple_vault/Cargo.toml
@@ -24,3 +24,3 @@
 [dependencies]
-anchor-lang = "1.2.2"
+anchor-lang = { version = "1.2.2", features = ["init-if-needed"] }
 anchor-spl = "1.2.2"
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -901,3 +901,3 @@
     #[account(
-        init,
+        init_if_needed,
         payer = admin,
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - faucet for demo tokens › works for a Token-2022 asset and opens only once per asset
- 판정: 검출

## F18 지갑당 한 번 받는 제한 제거

```diff
--- a/programs/staple_vault/Cargo.toml
+++ b/programs/staple_vault/Cargo.toml
@@ -24,3 +24,3 @@
 [dependencies]
-anchor-lang = "1.2.2"
+anchor-lang = { version = "1.2.2", features = ["init-if-needed"] }
 anchor-spl = "1.2.2"
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -925,3 +925,3 @@
     #[account(
-        init,
+        init_if_needed,
         payer = user,
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - faucet for demo tokens › pays a fixed amount once per wallet and leaves the vault books alone
- 판정: 검출

## F19 상환의 지분 mint 검사(has_one = share_mint) 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -870,4 +870,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = share_mint
+        bump = vault.bump
     )]
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 78 통과, 3 실패
    - redeem › rejects a share mint that is not the vault's, so fake shares cannot drain the vault
    - redeem › still redeems while deposits are disabled
    - redeem › leaves the dead shares and their backing behind when every holder exits
- 판정: 검출

## F20 예치에서 다른 슬롯의 가격 유효 시간 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -358,3 +358,3 @@
         require!(
-            slot.price_is_fresh(now, vault.max_price_age_secs) && vault.prices_fresh(now),
+            slot.price_is_fresh(now, vault.max_price_age_secs),
             VaultError::StalePrice
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - price validity window › rejects a deposit into a fresh slot while another slot's price is stale
- 판정: 검출

## F21 배분의 랜딩처 비중 상한 검사 제거

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -750,6 +750,2 @@
     let venue_value_ceil = venue_value(vault, position.venue_index, Rounding::Up)?;
-    require!(
-        math::within_weight_cap(venue_value_ceil, nav, venue.max_weight_bps),
-        VaultError::VenueCapExceeded
-    );
     let holding_ceil = vault.holding(asset_index, Rounding::Up)?;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › refuses an allocation that would push a venue over its cap
- 판정: 검출

## F22 배분의 버퍼 검사 제거

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -755,10 +755,2 @@
     let holding_ceil = vault.holding(asset_index, Rounding::Up)?;
-    require!(
-        math::buffer_ok(
-            vault.assets[asset_index].balance,
-            holding_ceil,
-            vault.buffer_bps
-        ),
-        VaultError::BufferBelowTarget
-    );
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 76 통과, 5 실패
    - staple-usd: diversified dollar basket › refuses an allocation that would leave the buffer below 20%
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F23 배분·회수의 배분 담당 검사(has_one = allocator) 제거

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -959,4 +959,3 @@
         seeds = [VAULT_SEED, vault.admin.as_ref()],
-        bump = vault.bump,
-        has_one = allocator @ VaultError::NotAllocator
+        bump = vault.bump
     )]
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 72 통과, 9 실패
    - staple-usd: diversified dollar basket › lets only the allocator move funds to a venue
    - staple-usd: diversified dollar basket › spreads deposits over three venues inside their caps and keeps a buffer
    - staple-usd: diversified dollar basket › refuses an allocation that would push a venue over its cap
    - staple-usd: diversified dollar basket › refuses an allocation that would leave the buffer below 20%
    - staple-usd: diversified dollar basket › counts venue positions in NAV at their exchange rates
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F24 NAV와 보유량에서 랜딩처 포지션을 빼고 버퍼만 셈

```diff
--- a/programs/staple_vault/src/state.rs
+++ b/programs/staple_vault/src/state.rs
@@ -178,3 +178,3 @@
         for (position_index, position) in self.positions.iter().enumerate() {
-            if position.asset_index as usize != index || position.impaired {
+            if true {
                 continue;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 67 통과, 14 실패
    - staple-usd: diversified dollar basket › spreads deposits over three venues inside their caps and keeps a buffer
    - staple-usd: diversified dollar basket › refuses an allocation that would leave the buffer below 20%
    - staple-usd: diversified dollar basket › counts venue positions in NAV at their exchange rates
    - staple-usd: diversified dollar basket › raises NAV and the share price when a venue accrues interest
    - staple-usd: diversified dollar basket › prices a later deposit at the NAV that includes venue interest
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › refuses a plain redeem that the buffer cannot pay
    - staple-usd: diversified dollar basket › pulls the shortfall from a venue when the buffer runs short
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F25 예치 가격의 NAV를 랜딩처 지금 교환비 대신 저장된(눌린) 교환비로 계산

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -365,3 +365,3 @@
         let total_shares_before = vault.total_shares;
-        let nav_before_ceil = vault.nav_at(Rounding::Up, &venue_rates)?;
+        let nav_before_ceil = vault.nav(Rounding::Up)?;
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 75 통과, 6 실패
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F26 교환비 상승 속도 상한 제거

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -64,8 +64,3 @@
         .ok_or(VaultError::MathOverflow)?;
-    let guarded = math::guard_rate(
-        position.rate,
-        venue_rate,
-        now.saturating_sub(position.rate_updated_at),
-        max_apr,
-    );
+    let guarded = venue_rate;
     let rate = if position.units == 0 {
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 78 통과, 3 실패
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
- 판정: 검출

## F27 교환비 동기화의 상태 계정 주소 검사 제거

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -50,7 +50,2 @@
     let position = &mut vault.positions[index];
-    require_keys_eq!(
-        state.key(),
-        position.venue_state,
-        VaultError::VenueAccountMismatch
-    );
     let snapshot = adapters::snapshot(kind, state)?;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 79 통과, 2 실패
    - staple-usd: diversified dollar basket › rejects venue accounts that do not belong to the position
    - staple-usd: diversified dollar basket › requires every position's venue state, so a redeem cannot skip a fresh rate
- 판정: 검출

## F28 in-kind로 넘긴 영수증 가치를 상환 몫에서 빼지 않음

```diff
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -344,5 +344,2 @@
             vault.positions[index].units -= units;
-            state.owed[asset] = state.owed[asset]
-                .checked_sub(settled)
-                .ok_or(VaultError::MathOverflow)?;
             state.in_kind[asset] = state.in_kind[asset]
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 79 통과, 2 실패
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
- 판정: 검출

## F29 랜딩처 교환비로 영수증 수를 셀 때 올림(가용량 초과 출금, in-kind 과다 지급)

```diff
--- a/programs/staple_vault/src/math.rs
+++ b/programs/staple_vault/src/math.rs
@@ -164,3 +164,3 @@
 pub fn units_worth_at_most(value: u64, total_underlying: u64, total_units: u64) -> Option<u64> {
-    mul_div(value, total_units, total_underlying as u128, Rounding::Down)
+    mul_div(value, total_units, total_underlying as u128, Rounding::Up)
 }
```

- 단위 테스트: 14 통과, 2 실패
    - math::tests::in_kind_units_are_worth_at_most_the_shortfall_at_the_venue_rate
    - math::tests::venue_withdraw_sizing_covers_the_need_and_stays_within_liquidity
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
- 판정: 검출

## F30 랜딩처 계정 대조에서 영수증 계정 검사 제거

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -174,7 +174,2 @@
         position.venue_state,
-        VaultError::VenueAccountMismatch
-    );
-    require_keys_eq!(
-        accounts.receipt.key(),
-        position.receipt,
         VaultError::VenueAccountMismatch
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › rejects venue accounts that do not belong to the position
- 판정: 검출

## F31 랜딩처 계정 대조에서 권한 PDA 검사 제거

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -211,7 +211,2 @@
     .map_err(|_| error!(VaultError::VenueAccountMismatch))?;
-    require_keys_eq!(
-        accounts.authority.key(),
-        authority,
-        VaultError::VenueAccountMismatch
-    );
     Ok(())
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › rejects venue accounts that do not belong to the position
- 판정: 검출

## F32 set_price의 가격 변동 폭 검사 제거

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -235,10 +235,2 @@
         let now = Clock::get()?.unix_timestamp;
-        require!(
-            math::price_move_ok(
-                vault.assets[index].price,
-                price,
-                vault.max_price_move_bps[index]
-            ),
-            VaultError::PriceMoveTooLarge
-        );
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-sol: SOL and LST basket › caps how far one price update can move an LST rate
- 판정: 검출

## F33 손상 표시한 포지션도 NAV에 셈

```diff
--- a/programs/staple_vault/src/state.rs
+++ b/programs/staple_vault/src/state.rs
@@ -178,3 +178,3 @@
         for (position_index, position) in self.positions.iter().enumerate() {
-            if position.asset_index as usize != index || position.impaired {
+            if position.asset_index as usize != index {
                 continue;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 79 통과, 2 실패
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F34 상환 몫을 보유량 대신 버퍼 수량으로 계산

```diff
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -120,3 +120,4 @@
             .vault
-            .holding_at(index, Rounding::Down, &pay_rates)?;
+            .assets[index]
+            .balance;
         let amount =
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 73 통과, 8 실패
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › refuses a plain redeem that the buffer cannot pay
    - staple-usd: diversified dollar basket › pulls the shortfall from a venue when the buffer runs short
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F35 in-kind 몫 차감을 장부 감소분으로만(영수증의 랜딩처 가치 무시)

```diff
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -340,3 +340,3 @@
                 .ok_or(VaultError::MathOverflow)?;
-            let settled = worth.max(drop);
+            let settled = drop;
             adapters::transfer_in_kind(kind, &accounts, &leg[7], units, &[seeds])?;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 79 통과, 2 실패
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
- 판정: 검출

## F36 in-kind 영수증 수를 저장된(눌린) 교환비로 셈

```diff
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -332,3 +332,3 @@
         // 장부 감소분(저장값으로 잰 가치, 올림) 모두 모자란 양 이하다. 아래 `checked_sub`는 넘치지 않는다.
-        let units = math::units_worth_at_most(shortfall, total, supply)
+        let units = math::units_worth_at_most(shortfall, vault.positions[index].rate, RATE_SCALE)
             .unwrap_or(0)
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
- 판정: 검출

## F37 손상 표시 중에도 예치 허용

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -340,6 +340,2 @@
         let vault = &ctx.accounts.vault;
-        require!(
-            !vault.positions.iter().any(|position| position.impaired),
-            VaultError::PositionImpaired
-        );
         for (position, venue_rate) in vault.positions.iter().zip(venue_rates.iter()) {
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
- 판정: 검출

## F38 예치에서 랜딩처 상태 계정을 선택으로(예치자가 동기화 여부를 고름)

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -328,3 +328,3 @@
         let now = Clock::get()?.unix_timestamp;
-        let venue_rates = if ctx.accounts.vault.positions.is_empty() {
+        let venue_rates = if ctx.remaining_accounts.is_empty() {
             Vec::new()
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: exchange rate validity window › requires every venue state on deposit, and reports a stale rate in nav
- 판정: 검출

## F39 교환비가 0이면 상승 속도 상한 없이 받음

```diff
--- a/programs/staple_vault/src/math.rs
+++ b/programs/staple_vault/src/math.rs
@@ -145,3 +145,3 @@
 pub fn guard_rate(old_rate: u64, new_rate: u64, elapsed_secs: i64, max_apr_bps: u32) -> u64 {
-    if new_rate <= old_rate {
+    if old_rate == 0 || new_rate <= old_rate {
         return new_rate;
```

- 단위 테스트: 15 통과, 1 실패
    - math::tests::rate_growth_is_capped_by_elapsed_time_and_drops_pass_through
- 통합 테스트: 81 통과, 0 실패
- 판정: 검출

## F40 예치에서 최고 교환비 검사 제거(잠깐 낮춘 교환비로 싸게 삼)

```diff
--- a/programs/staple_vault/src/lib.rs
+++ b/programs/staple_vault/src/lib.rs
@@ -344,5 +344,2 @@
         );
-        for (position, venue_rate) in vault.positions.iter().zip(venue_rates.iter()) {
-            require_rate_not_fallen(position, *venue_rate)?;
-        }
         let mint_key = ctx.accounts.asset_mint.key();
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 75 통과, 6 실패
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F41 상환 leg에서 최고 교환비 검사 제거(잠깐 낮춘 교환비로 영수증을 더 받음)

```diff
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -249,3 +249,3 @@
         .ok_or(VaultError::MathOverflow)?;
-    require_rate_not_fallen(position, venue_rate)?;
+    let _ = (position, venue_rate);
     Ok(snapshot)
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
- 판정: 검출

## F42 동기화가 하락을 그대로 받음(누구나 잠깐 낮춘 교환비로 저장값을 내림)

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -75,3 +75,3 @@
         position.peak_rate = position.peak_rate.max(venue_rate);
-        guarded.max(position.rate)
+        guarded
     };
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 74 통과, 7 실패
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F43 deallocate에서 최고 교환비 검사 제거(낮춘 교환비로 영수증을 더 태움)

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -805,3 +805,3 @@
             .ok_or(VaultError::MathOverflow)?;
-        require_rate_not_fallen(&ctx.accounts.vault.positions[index], venue_rate)?;
+        let _ = venue_rate;
     }
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 80 통과, 1 실패
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
- 판정: 검출

## F44 손실 반영에서 관리자 하한 검사 제거(같은 슬롯에서 더 낮춘 교환비를 반영)

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -545,3 +545,3 @@
         .ok_or(VaultError::MathOverflow)?;
-    require!(venue_rate >= min_rate, VaultError::VenueRateBelowMinimum);
+    let _ = min_rate;
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 78 통과, 3 실패
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
- 판정: 검출

## F45 최고 교환비를 갱신하지 않음

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -74,3 +74,2 @@
     } else {
-        position.peak_rate = position.peak_rate.max(venue_rate);
         guarded.max(position.rate)
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 77 통과, 4 실패
    - staple-usd: diversified dollar basket › recognizes an exchange-rate jump only as fast as the rate limit allows
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
- 판정: 검출

## F46 상환 몫을 저장값으로(반영 전 손실을 먼저 나가는 사람이 피함)

```diff
--- a/programs/staple_vault/src/redeem.rs
+++ b/programs/staple_vault/src/redeem.rs
@@ -106,3 +106,3 @@
         .zip(venue_rates.iter())
-        .map(|(position, venue_rate)| position.rate.min(*venue_rate))
+        .map(|(position, _)| position.rate)
         .collect();
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 76 통과, 5 실패
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F47 영수증 0인 포지션도 최고값을 유지(손실 뒤 빈 포지션이 예치를 막음)

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -70,3 +70,3 @@
     );
-    let rate = if position.units == 0 {
+    let rate = if position.units == 0 && false {
         position.peak_rate = venue_rate;
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 79 통과, 2 실패
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

## F48 allocate에서 최고 교환비 검사 제거(반영 안 된 손실이 있는 처에 손실 전 값으로 배분)

```diff
--- a/programs/staple_vault/src/venues.rs
+++ b/programs/staple_vault/src/venues.rs
@@ -680,3 +680,3 @@
     // 반영되지 않은 손실이 있는 랜딩처에 보내면 새 영수증이 손실 전 저장값으로 장부에 오른다.
-    require_rate_not_fallen(&ctx.accounts.vault.positions[index], venue_rate)?;
+    let _ = venue_rate;
 
```

- 단위 테스트: 16 통과, 0 실패
- 통합 테스트: 75 통과, 6 실패
    - staple-usd: diversified dollar basket › refuses deposits and venue withdrawals while a venue rate sits below its highest seen value
    - staple-usd: diversified dollar basket › redeems from the buffer while venues keep the rest
    - staple-usd: diversified dollar basket › keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens
    - staple-usd: diversified dollar basket › refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes
    - staple-usd: diversified dollar basket › values an impaired position at zero so early redeemers cannot take the buffer at book value
    - staple-usd: diversified dollar basket › keeps holdings per share, caps and buffers through a mixed sequence of operations
- 판정: 검출

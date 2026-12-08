"""결함 주입 측정: 프로그램 사본에 결함을 하나씩 넣고 단위 테스트와 통합 테스트를 돌린다.

    python3 scripts/fault-injection.py --work <작업 사본> [--wallet <키 파일>] [--out hackathon/test-runs]

- 작업 사본은 이 저장소의 커밋을 따로 풀어 둔 폴더다(`git archive HEAD | tar -x -C <폴더>`).
  이 스크립트는 사본의 소스를 고쳤다가 결함마다 원래대로 되돌린다. 저장소 자체는 건드리지 않는다.
- 시작 전에 사본의 프로그램 소스와 테스트가 이 저장소의 HEAD와 같은지 확인한다.
- 결함 없이 한 번 돌린 기준 실행이 모두 통과해야 결함 실행을 시작한다.
- 결과 파일에는 로컬 경로를 남기지 않는다(사본 경로는 `<work>`, 홈은 `~`로 바꾼다).
"""
import argparse
import difflib
import json
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SRC = "programs/staple_vault/src"
CHECKED_FILES = [
    f"{SRC}/lib.rs",
    f"{SRC}/math.rs",
    f"{SRC}/state.rs",
    f"{SRC}/constants.rs",
    f"{SRC}/error.rs",
    f"{SRC}/events.rs",
    f"{SRC}/venues.rs",
    f"{SRC}/redeem.rs",
    f"{SRC}/adapters/mod.rs",
    f"{SRC}/adapters/ctoken.rs",
    f"{SRC}/adapters/shares.rs",
    "programs/staple_vault/Cargo.toml",
    "programs/mock_ctoken_lending/src/lib.rs",
    "programs/mock_share_lending/src/lib.rs",
    "client/staple.ts",
    "tests/staple_vault.ts",
    "tests/staple_vault_baskets.ts",
]

INIT_IF_NEEDED = (
    "programs/staple_vault/Cargo.toml",
    'anchor-lang = "1.2.2"',
    'anchor-lang = { version = "1.2.2", features = ["init-if-needed"] }',
)

# (번호, 결함 설명, [(파일, 원래 문자열, 바꿀 문자열), ...]). 원래 문자열은 파일에 정확히 한 번 나와야 한다.
FAULTS = [
    ("F01", "상환 수량을 올림", [
        (f"{SRC}/math.rs",
         "mul_div(balance, shares, total_shares as u128, Rounding::Down)",
         "mul_div(balance, shares, total_shares as u128, Rounding::Up)"),
    ]),
    ("F02", "set_price와 set_asset_config의 관리자 검사 제거", [
        (f"{SRC}/lib.rs",
         "pub struct AdminOnly<'info> {\n    pub admin: Signer<'info>,\n    #[account(\n        mut,\n"
         "        seeds = [VAULT_SEED, vault.admin.as_ref()],\n        bump = vault.bump,\n"
         "        has_one = admin @ VaultError::Unauthorized\n    )]",
         "pub struct AdminOnly<'info> {\n    pub admin: Signer<'info>,\n    #[account(\n        mut,\n"
         "        seeds = [VAULT_SEED, vault.admin.as_ref()],\n        bump = vault.bump\n    )]"),
    ]),
    ("F03", "예치 지분 계산의 분모 NAV를 내림", [
        (f"{SRC}/lib.rs",
         "let nav_before_ceil = vault.nav_at(Rounding::Up, &venue_rates)?;",
         "let nav_before_ceil = vault.nav_at(Rounding::Down, &venue_rates)?;"),
    ]),
    ("F04", "예치 가치를 올림", [
        (f"{SRC}/lib.rs",
         "math::asset_value(received, price, decimals, Rounding::Down)",
         "math::asset_value(received, price, decimals, Rounding::Up)"),
    ]),
    ("F05", "예치의 보관 계정 주소 검사 제거", [
        (f"{SRC}/lib.rs",
         "        require_keys_eq!(\n            ctx.accounts.reserve.key(),\n            slot.reserve,\n"
         "            VaultError::SlotAccountMismatch\n        );\n",
         ""),
    ]),
    ("F06", "예치의 가격 유효 시간 검사 제거", [
        (f"{SRC}/lib.rs",
         "        require!(\n            slot.price_is_fresh(now, vault.max_price_age_secs) && vault.prices_fresh(now),\n"
         "            VaultError::StalePrice\n        );\n",
         ""),
    ]),
    ("F07", "상환의 보관 계정 주소 검사 제거", [
        (f"{SRC}/redeem.rs",
         "        require_keys_eq!(\n            accounts[1].key(),\n            slot.reserve,\n"
         "            VaultError::SlotAccountMismatch\n        );\n",
         ""),
    ]),
    ("F08", "받은 수량 대신 보낸 수량을 장부에 기록", [
        (f"{SRC}/lib.rs", ".checked_add(received)", ".checked_add(amount)"),
    ]),
    ("F09", "비중 한도 검사 제거", [
        (f"{SRC}/lib.rs",
         "        require!(\n            math::within_weight_cap(slot_value_ceil, nav_after, max_weight_bps),\n"
         "            VaultError::WeightCapExceeded\n        );\n",
         ""),
    ]),
    ("F10", "첫 예치에서 잠금 지분을 남기지 않음", [
        (f"{SRC}/math.rs",
         "return Some((to_user, value_in));",
         "return Some((value_in, value_in));"),
    ]),
    ("F11", "예치 한도 검사 제거", [
        (f"{SRC}/lib.rs",
         "        require!(\n            vault.holding_at(index, Rounding::Down, &venue_rates)? <= deposit_cap,\n"
         "            VaultError::DepositCapExceeded\n        );\n",
         ""),
    ]),
    ("F12", "register_asset의 관리자 검사 제거", [
        (f"{SRC}/lib.rs",
         "pub struct RegisterAsset<'info> {\n    #[account(mut)]\n    pub admin: Signer<'info>,\n"
         "    #[account(\n        mut,\n        seeds = [VAULT_SEED, vault.admin.as_ref()],\n"
         "        bump = vault.bump,\n        has_one = admin @ VaultError::Unauthorized\n    )]",
         "pub struct RegisterAsset<'info> {\n    #[account(mut)]\n    pub admin: Signer<'info>,\n"
         "    #[account(\n        mut,\n        seeds = [VAULT_SEED, vault.admin.as_ref()],\n"
         "        bump = vault.bump\n    )]"),
    ]),
    ("F13", "상환 뒤 장부 수량을 줄이지 않음", [
        (f"{SRC}/redeem.rs",
         "    for (slot, amount) in vault.assets.iter_mut().zip(amounts_out.iter()) {\n"
         "        slot.balance = slot\n            .balance\n            .checked_sub(*amount)\n"
         "            .ok_or(VaultError::MathOverflow)?;\n    }\n",
         ""),
    ]),
    ("F14", "조회용 NAV를 올림", [
        (f"{SRC}/lib.rs",
         "let nav_usd = vault.nav(Rounding::Down)?;",
         "let nav_usd = vault.nav(Rounding::Up)?;"),
    ]),
    ("F15", "open_faucet의 관리자 검사 제거", [
        (f"{SRC}/lib.rs",
         "    #[account(\n        seeds = [VAULT_SEED, vault.admin.as_ref()],\n        bump = vault.bump,\n"
         "        has_one = admin @ VaultError::Unauthorized\n    )]",
         "    #[account(\n        seeds = [VAULT_SEED, vault.admin.as_ref()],\n        bump = vault.bump\n    )]"),
    ]),
    ("F16", "open_faucet의 발행 권한 검사 제거", [
        (f"{SRC}/lib.rs",
         "        let authority: Option<Pubkey> = ctx.accounts.asset_mint.mint_authority.into();\n"
         "        require!(\n            authority == Some(ctx.accounts.faucet.key()),\n"
         "            VaultError::FaucetNotMintAuthority\n        );\n",
         ""),
    ]),
    ("F17", "같은 자산의 faucet을 다시 열 수 있게 함", [
        INIT_IF_NEEDED,
        (f"{SRC}/lib.rs",
         "        init,\n        payer = admin,\n        space = 8 + Faucet::INIT_SPACE,",
         "        init_if_needed,\n        payer = admin,\n        space = 8 + Faucet::INIT_SPACE,"),
    ]),
    ("F18", "지갑당 한 번 받는 제한 제거", [
        INIT_IF_NEEDED,
        (f"{SRC}/lib.rs",
         "        init,\n        payer = user,\n        space = 8 + FaucetClaim::INIT_SPACE,",
         "        init_if_needed,\n        payer = user,\n        space = 8 + FaucetClaim::INIT_SPACE,"),
    ]),
    # F19, F20: 독립 리뷰(2026-12-08)가 테스트 47개를 그대로 통과한다고 찾은 결함
    ("F19", "상환의 지분 mint 검사(has_one = share_mint) 제거", [
        (f"{SRC}/lib.rs",
         "pub struct Redeem<'info> {\n    pub user: Signer<'info>,\n    #[account(\n        mut,\n"
         "        seeds = [VAULT_SEED, vault.admin.as_ref()],\n        bump = vault.bump,\n"
         "        has_one = share_mint\n    )]",
         "pub struct Redeem<'info> {\n    pub user: Signer<'info>,\n    #[account(\n        mut,\n"
         "        seeds = [VAULT_SEED, vault.admin.as_ref()],\n        bump = vault.bump\n    )]"),
    ]),
    ("F20", "예치에서 다른 슬롯의 가격 유효 시간 검사 제거", [
        (f"{SRC}/lib.rs",
         "slot.price_is_fresh(now, vault.max_price_age_secs) && vault.prices_fresh(now),",
         "slot.price_is_fresh(now, vault.max_price_age_secs),"),
    ]),
    # F21~F34: staple-usd·staple-sol 바스켓(분산 예치, 버퍼, 교환비, 손상 표시, 가격 변동 폭)
    ("F21", "배분의 랜딩처 비중 상한 검사 제거", [
        (f"{SRC}/venues.rs",
         "    require!(\n        math::within_weight_cap(venue_value_ceil, nav, venue.max_weight_bps),\n"
         "        VaultError::VenueCapExceeded\n    );\n",
         ""),
    ]),
    ("F22", "배분의 버퍼 검사 제거", [
        (f"{SRC}/venues.rs",
         "    require!(\n        math::buffer_ok(\n            vault.assets[asset_index].balance,\n"
         "            holding_ceil,\n            vault.buffer_bps\n        ),\n"
         "        VaultError::BufferBelowTarget\n    );\n",
         ""),
    ]),
    ("F23", "배분·회수의 배분 담당 검사(has_one = allocator) 제거", [
        (f"{SRC}/venues.rs",
         "        bump = vault.bump,\n        has_one = allocator @ VaultError::NotAllocator\n",
         "        bump = vault.bump\n"),
    ]),
    ("F24", "NAV와 보유량에서 랜딩처 포지션을 빼고 버퍼만 셈", [
        (f"{SRC}/state.rs",
         "if position.asset_index as usize != index || position.impaired {",
         "if true {"),
    ]),
    ("F25", "예치 가격의 NAV를 랜딩처 지금 교환비 대신 저장된(눌린) 교환비로 계산", [
        (f"{SRC}/lib.rs",
         "        let nav_before_ceil = vault.nav_at(Rounding::Up, &venue_rates)?;\n",
         "        let nav_before_ceil = vault.nav(Rounding::Up)?;\n"),
    ]),
    ("F26", "교환비 상승 속도 상한 제거", [
        (f"{SRC}/venues.rs",
         "    let guarded = math::guard_rate(\n        position.rate,\n        venue_rate,\n"
         "        now.saturating_sub(position.rate_updated_at),\n        max_apr,\n    );\n",
         "    let guarded = venue_rate;\n"),
    ]),
    ("F27", "교환비 동기화의 상태 계정 주소 검사 제거", [
        (f"{SRC}/venues.rs",
         "    require_keys_eq!(\n        state.key(),\n        position.venue_state,\n"
         "        VaultError::VenueAccountMismatch\n    );\n",
         ""),
    ]),
    ("F28", "in-kind로 넘긴 영수증 가치를 상환 몫에서 빼지 않음", [
        (f"{SRC}/redeem.rs",
         "            state.owed[asset] = state.owed[asset]\n"
         "                .checked_sub(settled)\n"
         "                .ok_or(VaultError::MathOverflow)?;\n",
         ""),
    ]),
    ("F29", "랜딩처 교환비로 영수증 수를 셀 때 올림(가용량 초과 출금, in-kind 과다 지급)", [
        (f"{SRC}/math.rs",
         "    mul_div(value, total_units, total_underlying as u128, Rounding::Down)\n",
         "    mul_div(value, total_units, total_underlying as u128, Rounding::Up)\n"),
    ]),
    ("F30", "랜딩처 계정 대조에서 영수증 계정 검사 제거", [
        (f"{SRC}/venues.rs",
         "    require_keys_eq!(\n        accounts.receipt.key(),\n        position.receipt,\n"
         "        VaultError::VenueAccountMismatch\n    );\n",
         ""),
    ]),
    ("F31", "랜딩처 계정 대조에서 권한 PDA 검사 제거", [
        (f"{SRC}/venues.rs",
         "    require_keys_eq!(\n        accounts.authority.key(),\n        authority,\n"
         "        VaultError::VenueAccountMismatch\n    );\n",
         ""),
    ]),
    ("F32", "set_price의 가격 변동 폭 검사 제거", [
        (f"{SRC}/lib.rs",
         "        require!(\n            math::price_move_ok(\n                vault.assets[index].price,\n"
         "                price,\n                vault.max_price_move_bps[index]\n            ),\n"
         "            VaultError::PriceMoveTooLarge\n        );\n",
         ""),
    ]),
    ("F33", "손상 표시한 포지션도 NAV에 셈", [
        (f"{SRC}/state.rs",
         "if position.asset_index as usize != index || position.impaired {",
         "if position.asset_index as usize != index {"),
    ]),
    ("F34", "상환 몫을 보유량 대신 버퍼 수량으로 계산", [
        (f"{SRC}/redeem.rs",
         "            .holding_at(index, Rounding::Down, &pay_rates)?;\n",
         "            .assets[index]\n            .balance;\n"),
    ]),
    ("F35", "in-kind 몫 차감을 장부 감소분으로만(영수증의 랜딩처 가치 무시)", [
        (f"{SRC}/redeem.rs",
         "            let settled = worth.max(drop);\n",
         "            let settled = drop;\n"),
    ]),
    ("F36", "in-kind 영수증 수를 저장된(눌린) 교환비로 셈", [
        (f"{SRC}/redeem.rs",
         "math::units_worth_at_most(shortfall, total, supply)",
         "math::units_worth_at_most(shortfall, vault.positions[index].rate, RATE_SCALE)"),
    ]),
    ("F37", "손상 표시 중에도 예치 허용", [
        (f"{SRC}/lib.rs",
         "        require!(\n            !vault.positions.iter().any(|position| position.impaired),\n"
         "            VaultError::PositionImpaired\n        );\n",
         ""),
    ]),
    ("F38", "예치에서 랜딩처 상태 계정을 선택으로(예치자가 동기화 여부를 고름)", [
        (f"{SRC}/lib.rs",
         "        let venue_rates = if ctx.accounts.vault.positions.is_empty() {\n",
         "        let venue_rates = if ctx.remaining_accounts.is_empty() {\n"),
    ]),
    ("F39", "교환비가 0이면 상승 속도 상한 없이 받음", [
        (f"{SRC}/math.rs",
         "    if new_rate <= old_rate {\n        return new_rate;\n    }\n",
         "    if old_rate == 0 || new_rate <= old_rate {\n        return new_rate;\n    }\n"),
    ]),
    ("F40", "예치에서 최고 교환비 검사 제거(잠깐 낮춘 교환비로 싸게 삼)", [
        (f"{SRC}/lib.rs",
         "        for (position, venue_rate) in vault.positions.iter().zip(venue_rates.iter()) {\n"
         "            require_rate_not_fallen(position, *venue_rate)?;\n        }\n",
         ""),
    ]),
    ("F41", "상환 leg에서 최고 교환비 검사 제거(잠깐 낮춘 교환비로 영수증을 더 받음)", [
        (f"{SRC}/redeem.rs",
         "    require_rate_not_fallen(position, venue_rate)?;\n    Ok(snapshot)\n",
         "    let _ = (position, venue_rate);\n    Ok(snapshot)\n"),
    ]),
    ("F42", "동기화가 하락을 그대로 받음(누구나 잠깐 낮춘 교환비로 저장값을 내림)", [
        (f"{SRC}/venues.rs",
         "        guarded.max(position.rate)\n",
         "        guarded\n"),
    ]),
    ("F43", "deallocate에서 최고 교환비 검사 제거(낮춘 교환비로 영수증을 더 태움)", [
        (f"{SRC}/venues.rs",
         "        require_rate_not_fallen(&ctx.accounts.vault.positions[index], venue_rate)?;\n",
         "        let _ = venue_rate;\n"),
    ]),
    ("F44", "손실 반영에서 관리자 하한 검사 제거(같은 슬롯에서 더 낮춘 교환비를 반영)", [
        (f"{SRC}/venues.rs",
         "    require!(venue_rate >= min_rate, VaultError::VenueRateBelowMinimum);\n",
         "    let _ = min_rate;\n"),
    ]),
    ("F45", "최고 교환비를 갱신하지 않음", [
        (f"{SRC}/venues.rs",
         "        position.peak_rate = position.peak_rate.max(venue_rate);\n",
         ""),
    ]),
    ("F46", "상환 몫을 저장값으로(반영 전 손실을 먼저 나가는 사람이 피함)", [
        (f"{SRC}/redeem.rs",
         ".map(|(position, venue_rate)| position.rate.min(*venue_rate))",
         ".map(|(position, _)| position.rate)"),
    ]),
    ("F47", "영수증 0인 포지션도 최고값을 유지(손실 뒤 빈 포지션이 예치를 막음)", [
        (f"{SRC}/venues.rs",
         "    let rate = if position.units == 0 {\n",
         "    let rate = if position.units == 0 && false {\n"),
    ]),
    ("F48", "allocate에서 최고 교환비 검사 제거(반영 안 된 손실이 있는 처에 손실 전 값으로 배분)", [
        (f"{SRC}/venues.rs",
         "    require_rate_not_fallen(&ctx.accounts.vault.positions[index], venue_rate)?;\n\n"
         "    // 보관 계정 → 중간 계정.",
         "    let _ = venue_rate;\n\n    // 보관 계정 → 중간 계정."),
    ]),
]


def sh(cmd, cwd, timeout):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    return p.returncode, p.stdout + p.stderr


def scrub(text, work):
    text = text.replace(str(work), "<work>")
    text = text.replace(str(Path.home()), "~")
    return re.sub(r"/(?:private/)?(?:tmp|var/folders)/\S+", "<tmp>", text)


def unit(work):
    code, out = sh(["cargo", "test", "-p", "staple_vault", "--lib"], work, 900)
    m = re.search(r"test result: \w+\. (\d+) passed; (\d+) failed", out)
    if not m:
        return {"built": False, "passed": 0, "failed": 0, "failing": [], "log": out}
    failing = re.findall(r"^test (\S+) \.\.\. FAILED$", out, re.M)
    body = "\n".join(l for l in out.splitlines() if l.startswith(("running ", "test ")))
    return {"built": True, "passed": int(m[1]), "failed": int(m[2]), "failing": failing, "log": body}


def integration(work, wallet):
    cmd = ["anchor", "test", "--validator", "legacy"]
    if wallet:
        cmd += ["--provider.wallet", wallet]
    code, out = sh(cmd, work, 1800)
    passing = re.search(r"^\s+(\d+) passing", out, re.M)
    if not passing:
        return {"built": False, "passed": 0, "failed": 0, "failing": [], "log": out}
    failing_n = re.search(r"^\s+(\d+) failing", out, re.M)
    # mocha는 "staple_vault baskets"를 "staple_vault"보다 먼저 찍을 수 있어 처음 나온 쪽부터 자른다
    start = out.find("\n  staple_vault")
    listing = out[start:passing.end()] if start >= 0 else ""
    # 같은 제목의 테스트가 여러 describe에 있으므로 "describe › 제목"으로 남긴다
    failing, group = [], ""
    for line in listing.splitlines():
        m = re.match(r"^    (\S.*)$", line)
        if m:
            group = m[1]
            continue
        m = re.match(r"^\s+\d+\) (.+)$", line)
        if m:
            failing.append(f"{group} › {m[1]}")
    return {
        "built": True,
        "passed": int(passing[1]),
        "failed": int(failing_n[1]) if failing_n else 0,
        "failing": failing,
        "log": listing.strip("\n"),
    }


def apply(work, edits):
    originals = {}
    for path, old, new in edits:
        f = work / path
        text = f.read_text(encoding="utf-8")
        originals.setdefault(path, text)
        if text.count(old) != 1:
            raise SystemExit(f"{path}: 바꿀 문자열이 {text.count(old)}번 나온다\n{old}")
        f.write_text(text.replace(old, new), encoding="utf-8")
    diff = []
    for path, before in originals.items():
        after = (work / path).read_text(encoding="utf-8")
        diff += difflib.unified_diff(before.splitlines(), after.splitlines(),
                                     f"a/{path}", f"b/{path}", n=1, lineterm="")
    return originals, "\n".join(diff)


def restore(work, originals):
    for path, text in originals.items():
        (work / path).write_text(text, encoding="utf-8")


def check_same_as_head(work):
    head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=REPO, capture_output=True,
                          text=True, check=True).stdout.strip()
    # 새로 클론한 사본은 `anchor keys sync`로 프로그램 ID가 바뀌므로 declare_id 줄은 견주지 않는다
    def norm(text):
        return re.sub(r'declare_id!\("[1-9A-HJ-NP-Za-km-z]+"\);', "declare_id!(..);", text)
    for path in CHECKED_FILES:
        want = subprocess.run(["git", "show", f"HEAD:{path}"], cwd=REPO, capture_output=True,
                              text=True, check=True).stdout
        if norm((work / path).read_text(encoding="utf-8")) != norm(want):
            raise SystemExit(f"작업 사본의 {path}가 HEAD({head[:7]})와 다르다")
    return head


def versions(work):
    out = {}
    for name, cmd in [("anchor", ["anchor", "--version"]), ("solana", ["solana", "--version"]),
                      ("solana-test-validator", ["solana-test-validator", "--version"]),
                      ("rustc", ["rustc", "--version"]), ("node", ["node", "--version"])]:
        out[name] = sh(cmd, work, 60)[1].strip().splitlines()[0]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True, type=Path)
    ap.add_argument("--wallet", help="anchor test에 넘길 지갑 키 파일")
    ap.add_argument("--out", type=Path, default=REPO / "hackathon" / "test-runs")
    ap.add_argument("--only", help="쉼표로 구분한 결함 번호만 돌린다 (예: F01,F15)")
    args = ap.parse_args()
    work = args.work.resolve()
    if work == REPO:
        raise SystemExit("--work는 저장소가 아닌 따로 풀어 둔 사본이어야 한다")
    args.out.mkdir(parents=True, exist_ok=True)

    commit = check_same_as_head(work)
    meta = {"commit": commit, "started_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "versions": versions(work)}

    base_unit, base_int = unit(work), integration(work, args.wallet)
    (args.out / "baseline-unit.txt").write_text(scrub(base_unit["log"], work) + "\n", encoding="utf-8")
    (args.out / "baseline-integration.txt").write_text(scrub(base_int["log"], work) + "\n", encoding="utf-8")
    if not (base_unit["built"] and base_int["built"]) or base_unit["failed"] or base_int["failed"]:
        raise SystemExit("기준 실행이 모두 통과하지 않았다. 결함 실행을 시작하지 않는다")
    meta["baseline"] = {"unit_passed": base_unit["passed"], "integration_passed": base_int["passed"]}

    only = set(args.only.split(",")) if args.only else None
    results, blocks = [], []
    for fid, title, edits in FAULTS:
        if only and fid not in only:
            continue
        t0 = time.time()
        originals, diff = apply(work, edits)
        try:
            u, i = unit(work), integration(work, args.wallet)
        finally:
            restore(work, originals)
        if not (u["built"] and i["built"]):
            log = u["log"] if not u["built"] else i["log"]
            raise SystemExit(f"{fid} 빌드 실패\n{scrub(log, work)[-3000:]}")
        caught = u["failed"] + i["failed"] > 0
        # before 훅이 실패하면 mocha는 그 describe의 나머지 테스트를 돌리지 않는다
        not_run = base_int["passed"] - i["passed"] - i["failed"]
        results.append({"id": fid, "title": title, "unit_failed": u["failed"],
                        "integration_failed": i["failed"], "integration_not_run": not_run,
                        "caught": caught,
                        "unit_failing": u["failing"], "integration_failing": i["failing"],
                        "seconds": round(time.time() - t0)})
        blocks.append("\n".join([
            f"## {fid} {title}",
            "",
            "```diff", diff, "```",
            "",
            f"- 단위 테스트: {u['passed']} 통과, {u['failed']} 실패",
            *[f"    - {name}" for name in u["failing"]],
            f"- 통합 테스트: {i['passed']} 통과, {i['failed']} 실패"
            + (f", {not_run} 실행 안 됨" if not_run else ""),
            *[f"    - {name}" for name in i["failing"]],
            f"- 판정: {'검출' if caught else '못 잡음'}",
        ]))
        print(f"{fid} unit {u['failed']} / integration {i['failed']} ({results[-1]['seconds']}s)", flush=True)

    check_same_as_head(work)
    meta["finished_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    meta["faults"] = results
    (args.out / "fault-injection.json").write_text(
        scrub(json.dumps(meta, ensure_ascii=False, indent=2), work) + "\n", encoding="utf-8")
    (args.out / "fault-injection.md").write_text(
        scrub("\n\n".join(blocks), work) + "\n", encoding="utf-8")
    caught = sum(r["caught"] for r in results)
    print(f"baseline unit {base_unit['passed']} / integration {base_int['passed']}; caught {caught}/{len(results)}")
    return 0 if caught == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())

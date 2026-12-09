import { SHARE_DECIMALS, prettyUnits, shareName, unitOf, usdRough } from "../lib/staple";
import type { Holdings as HoldingsData, MintInfo } from "../lib/vault";
import type { VaultView } from "./hooks";
import { labelFor } from "./labels";
import { figures } from "./VaultOverview";

type Receipt = { info: MintInfo; label: string; decimals: number };

/** 내 지갑: 지분 토큰, 금고 자산, (바스켓이면) 상환 때 받은 cToken 영수증, SOL. */
export function Holdings({ view, holdings, receipts = [] }: { view: VaultView | null; holdings: HoldingsData | null; receipts?: Receipt[] }) {
  if (!holdings || !view) return null;
  const { vault, mints } = view;
  const { price } = figures(view);
  const share = shareName(vault);
  const stapleValue = (holdings.staple * price) / 10n ** BigInt(SHARE_DECIMALS);
  const ownership = vault.totalShares > 0n ? Number((holdings.staple * 1_000_000n) / vault.totalShares) / 10_000 : 0;
  const held = receipts
    .map((entry, index) => ({ entry, amount: holdings.assets[mints.length + index] ?? 0n }))
    .filter(({ amount }) => amount > 0n);

  return (
    <section className="holdings" aria-labelledby="holdings-title">
      <h2 id="holdings-title" className="panel-title">
        내 지갑
      </h2>
      <dl className="rows">
        <div className="rows__lead">
          <dt>{share}</dt>
          <dd>
            <span className="mono">{prettyUnits(holdings.staple, SHARE_DECIMALS, 2)}</span>
            <small className="mono muted">
              약 {usdRough(stapleValue)} {unitOf(vault)}, 지분 {ownership.toFixed(2)}%
            </small>
          </dd>
        </div>
        {vault.assets.map((slot, index) => (
          <div key={slot.mint.toBase58()}>
            <dt>{labelFor(mints[index], index)}</dt>
            <dd className="mono">{prettyUnits(holdings.assets[index] ?? 0n, slot.decimals, 2)}</dd>
          </div>
        ))}
        {held.map(({ entry, amount }) => (
          <div key={entry.info.mint.toBase58()}>
            <dt>{entry.label}</dt>
            <dd className="mono">{prettyUnits(amount, entry.decimals, 2)}</dd>
          </div>
        ))}
        <div>
          <dt>SOL</dt>
          <dd className="mono">{prettyUnits(holdings.sol, 9, 2)}</dd>
        </div>
      </dl>
    </section>
  );
}

import { SHARE_DECIMALS, navOf, sharePrice, usdRough } from "../lib/staple";
import type { Holdings as HoldingsData } from "../lib/vault";
import type { VaultView } from "./hooks";
import { exact, fixed } from "./format";
import { labelFor } from "./labels";

export function Holdings({ view, holdings }: { view: VaultView | null; holdings: HoldingsData | null }) {
  if (!holdings) return null;
  const vault = view?.vault ?? null;
  const navUsd = view ? view.nav?.navUsd ?? navOf(view.vault) : 0n;
  const price = vault ? view?.nav?.sharePriceUsd ?? sharePrice(navUsd, vault.totalShares) : 0n;
  const stapleValue = (holdings.staple * price) / 10n ** BigInt(SHARE_DECIMALS);
  const ownership = vault && vault.totalShares > 0n ? Number((holdings.staple * 1_000_000n) / vault.totalShares) / 10_000 : 0;

  return (
    <section className="holdings" aria-labelledby="holdings-title">
      <h2 id="holdings-title" className="panel-title">
        내 지갑
      </h2>
      <div className="holdings__lead">
        <p className="holdings__value">
          <span className="holdings__figure num" title={exact(holdings.staple, SHARE_DECIMALS)}>
            {fixed(holdings.staple, SHARE_DECIMALS)}
          </span>
          <span className="unit">STAPLE</span>
        </p>
        <p className="holdings__note num">
          약 {usdRough(stapleValue)} USD, 지분 {ownership.toFixed(2)}%
        </p>
      </div>
      <dl className="rows">
        {view?.vault.assets.map((slot, index) => (
          <div key={slot.mint.toBase58()}>
            <dt>{labelFor(view.mints[index], index)}</dt>
            <dd className="num" title={exact(holdings.assets[index] ?? 0n, slot.decimals)}>
              {fixed(holdings.assets[index] ?? 0n, slot.decimals)}
            </dd>
          </div>
        ))}
        <div>
          <dt>SOL</dt>
          <dd className="num" title={exact(holdings.sol, 9)}>
            {fixed(holdings.sol, 9)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

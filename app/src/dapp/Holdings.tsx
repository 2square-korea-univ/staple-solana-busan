import { SHARE_DECIMALS, navOf, prettyUnits, sharePrice, usdRough } from "../lib/staple";
import type { Holdings as HoldingsData } from "../lib/vault";
import type { VaultView } from "./hooks";
import { labelFor } from "./labels";
import { TokenMark } from "./ui";

export function Holdings({ view, holdings }: { view: VaultView | null; holdings: HoldingsData | null }) {
  if (!holdings) return null;
  const vault = view?.vault ?? null;
  const navUsd = view ? view.nav?.navUsd ?? navOf(view.vault) : 0n;
  const price = vault ? view?.nav?.sharePriceUsd ?? sharePrice(navUsd, vault.totalShares) : 0n;
  const stapleValue = (holdings.staple * price) / 10n ** BigInt(SHARE_DECIMALS);
  const ownership = vault && vault.totalShares > 0n ? Number((holdings.staple * 1_000_000n) / vault.totalShares) / 10_000 : 0;

  return (
    <section className="card holdings" aria-labelledby="holdings-title">
      <h2 id="holdings-title" className="panel-title">
        내 지갑
      </h2>
      <dl className="rows">
        <div className="rows__lead">
          <dt>
            <TokenMark symbol="STAPLE" tone="share" />
            STAPLE
          </dt>
          <dd>
            <span className="rows__figure">{prettyUnits(holdings.staple, SHARE_DECIMALS, 2)}</span>
            <small className="muted">
              약 {usdRough(stapleValue)} USD, 지분 {ownership.toFixed(2)}%
            </small>
          </dd>
        </div>
        {view?.vault.assets.map((slot, index) => (
          <div key={slot.mint.toBase58()}>
            <dt>
              <TokenMark symbol={labelFor(view.mints[index], index)} tone={index} size="s" />
              {labelFor(view.mints[index], index)}
            </dt>
            <dd>{prettyUnits(holdings.assets[index] ?? 0n, slot.decimals, 2)}</dd>
          </div>
        ))}
        <div>
          <dt>
            <span className="token token--sol token--s" aria-hidden="true">
              S
            </span>
            SOL
          </dt>
          <dd>{prettyUnits(holdings.sol, 9, 2)}</dd>
        </div>
      </dl>
    </section>
  );
}

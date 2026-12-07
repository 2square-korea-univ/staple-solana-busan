import type { ActivityEntry } from "./hooks";
import { Address, Signature } from "./ui";

const time = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export function Activity({ entries }: { entries: ActivityEntry[] }) {
  return (
    <section className="activity" aria-labelledby="activity-title">
      <h2 id="activity-title" className="panel-title">
        이 화면에서 보낸 트랜잭션
      </h2>
      {entries.length === 0 ? (
        <p className="hint">아직 없다. 예치, 상환, 가격 쓰기의 서명과 거절 사유가 여기에 쌓인다.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">시각</th>
                <th scope="col">작업</th>
                <th scope="col">지갑</th>
                <th scope="col">결과</th>
                <th scope="col">서명</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="mono">{time.format(entry.at)}</td>
                  <th scope="row">{entry.label}</th>
                  <td>{entry.wallet ? <Address value={entry.wallet} /> : null}</td>
                  <td className={entry.status === "failed" ? "result result--failed" : entry.status === "done" ? "result result--done" : "result"}>
                    {entry.status === "pending" ? "처리 중" : entry.status === "done" ? "확정" : entry.error?.code ?? entry.error?.title}
                  </td>
                  <td>
                    <span className="sigs">
                      {entry.signatures.map((signature) => (
                        <Signature key={signature} value={signature} />
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

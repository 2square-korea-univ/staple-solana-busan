// `anchor build`가 만든 IDL과 타입을 앱으로 복사한다.
// 앱은 복사본(src/idl)을 커밋해 두어, 처음 받은 저장소에서도 빌드 없이 화면이 뜬다.
// 프로그램을 고친 뒤에는 저장소 루트에서 anchor build, 그다음 `yarn sync-idl`.
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = join(appDir, "..");
// 바스켓 데모가 쓰는 로컬 모의 랜딩처 두 개(cToken형, 몫형)도 함께 옮긴다.
const programs = ["staple_vault", "mock_ctoken_lending", "mock_share_lending"];
const pairs = programs.flatMap((name) => [
  [join(rootDir, `target/idl/${name}.json`), join(appDir, `src/idl/${name}.json`)],
  [join(rootDir, `target/types/${name}.ts`), join(appDir, `src/idl/${name}.ts`)],
]);

for (const [from] of pairs) {
  if (!existsSync(from)) {
    console.error(`${relative(rootDir, from)} 이 없다. 저장소 루트에서 anchor build 를 먼저 돌린다.`);
    process.exit(1);
  }
}
for (const [from, to] of pairs) {
  copyFileSync(from, to);
  console.log(`${relative(rootDir, from)} -> ${relative(rootDir, to)}`);
}
const { address } = JSON.parse(readFileSync(pairs[0][1], "utf8"));
console.log(`프로그램 주소 ${address}`);

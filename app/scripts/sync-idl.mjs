// `anchor build`가 만든 IDL과 타입을 앱으로 복사한다.
// 앱은 복사본(src/idl)을 커밋해 두어, 처음 받은 저장소에서도 빌드 없이 화면이 뜬다.
// 프로그램을 고친 뒤에는 저장소 루트에서 anchor build, 그다음 `yarn sync-idl`.
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = join(appDir, "..");
const pairs = [
  [join(rootDir, "target/idl/staple_vault.json"), join(appDir, "src/idl/staple_vault.json")],
  [join(rootDir, "target/types/staple_vault.ts"), join(appDir, "src/idl/staple_vault.ts")],
];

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

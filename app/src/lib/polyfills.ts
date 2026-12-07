// web3.js, spl-token, Anchor가 브라우저에서 Node의 Buffer를 찾는다.
import { Buffer } from "buffer";

const scope = globalThis as unknown as { Buffer?: typeof Buffer };
if (!scope.Buffer) scope.Buffer = Buffer;

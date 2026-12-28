import { sha256 as digest } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/** SHA-256 as lower-case hex. The same in the browser, the Worker and tests. */
export const sha256 = (data: string | Uint8Array) =>
  bytesToHex(digest(typeof data === "string" ? utf8ToBytes(data) : data));

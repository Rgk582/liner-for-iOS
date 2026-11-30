// Browser-native port of electron/crypto.ts for the iOS (Capacitor/WKWebView) build.
// Runs the committed, imports-free Rust WASM signer in the webview: no node:crypto, no Buffer.
// Keeps the signing key inside the blob (never extracted). Synchronous, matching the desktop path.
// Clock/offset state is intentionally NOT kept here (F7/R2-09) — the caller (requestSigner.ts)
// owns the server-adjusted timestamp and passes it explicitly, so there is no second clock.

import { SIGNER_WASM_BASE64 } from "../../../electron/signer";

export interface WasmSignRequestInput {
  method: string;
  path: string;
  body?: string | null;
  timestamp: number; // required: caller supplies the server-adjusted timestamp
}

export interface WasmSignedRequestHeaders {
  signature: string;
  timestamp: number;
  nonce: string;
}

interface WasmSignerExports {
  liner_alloc: (len: number) => number;
  liner_dealloc: (ptr: number, len: number) => void;
  liner_get_result_ptr: () => number;
  liner_get_result_len: () => number;
  liner_sign_cover_url: (ptr: number, len: number) => number;
  liner_sign_request: (
    method_ptr: number,
    method_len: number,
    path_ptr: number,
    path_len: number,
    body_ptr: number,
    body_len: number,
    timestamp: bigint,
    nonce_ptr: number,
    nonce_len: number,
  ) => number;
  liner_sign_raw_payload: (ptr: number, len: number) => number;
  memory: WebAssembly.Memory;
}

let wasmExportsInstance: WasmSignerExports | null = null;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function randomNonceHex(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let out = "";
  for (let i = 0; i < bytes.length; i++)
    out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

function getWasmExports(): WasmSignerExports {
  if (wasmExportsInstance) return wasmExportsInstance;
  const wasmModule = new WebAssembly.Module(base64ToBytes(SIGNER_WASM_BASE64));
  const wasmInstance = new WebAssembly.Instance(wasmModule, {});
  wasmExportsInstance = wasmInstance.exports as unknown as WasmSignerExports;
  return wasmExportsInstance;
}

function passStringToWasm(
  exports: WasmSignerExports,
  str: string,
): { ptr: number; len: number; free: () => void } {
  const bytes = encoder.encode(str);
  const ptr = exports.liner_alloc(bytes.length);
  new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
  return {
    ptr,
    len: bytes.length,
    free: () => exports.liner_dealloc(ptr, bytes.length),
  };
}

function readResultFromWasm(exports: WasmSignerExports): string {
  const ptr = exports.liner_get_result_ptr();
  const len = exports.liner_get_result_len();
  if (!ptr || len === 0) return "";
  // Copy out of wasm memory before decoding: the backing ArrayBuffer can detach on a later alloc.
  const copy = new Uint8Array(exports.memory.buffer, ptr, len).slice();
  return decoder.decode(copy);
}

export function signCoverUrl(payload: string): string {
  const wasm = getWasmExports();
  const payloadBuf = passStringToWasm(wasm, payload);
  try {
    const code = wasm.liner_sign_cover_url(payloadBuf.ptr, payloadBuf.len);
    if (code !== 0) throw new Error(`wasm sign_cover_url failed with code ${code}`);
    return readResultFromWasm(wasm);
  } finally {
    payloadBuf.free();
  }
}

// nonce is optional for deterministic testing; production callers omit it.
export function signRequest(
  input: WasmSignRequestInput,
  nonceOverride?: string,
): WasmSignedRequestHeaders {
  const timestamp = input.timestamp;
  const nonce = nonceOverride ?? randomNonceHex();
  const wasm = getWasmExports();

  const methodBuf = passStringToWasm(wasm, input.method);
  const pathBuf = passStringToWasm(wasm, input.path);
  const bodyBuf = passStringToWasm(wasm, input.body ?? "");
  const nonceBuf = passStringToWasm(wasm, nonce);

  try {
    const code = wasm.liner_sign_request(
      methodBuf.ptr,
      methodBuf.len,
      pathBuf.ptr,
      pathBuf.len,
      bodyBuf.ptr,
      bodyBuf.len,
      BigInt(timestamp),
      nonceBuf.ptr,
      nonceBuf.len,
    );
    if (code !== 0) throw new Error(`wasm sign_request failed with code ${code}`);
    return { signature: readResultFromWasm(wasm), timestamp, nonce };
  } finally {
    methodBuf.free();
    pathBuf.free();
    bodyBuf.free();
    nonceBuf.free();
  }
}

export function signRawPayload(payload: Uint8Array): string {
  const wasm = getWasmExports();
  const ptr = wasm.liner_alloc(payload.length);
  new Uint8Array(wasm.memory.buffer, ptr, payload.length).set(payload);
  try {
    const code = wasm.liner_sign_raw_payload(ptr, payload.length);
    if (code !== 0) throw new Error(`wasm sign_raw_payload failed with code ${code}`);
    return readResultFromWasm(wasm);
  } finally {
    wasm.liner_dealloc(ptr, payload.length);
  }
}

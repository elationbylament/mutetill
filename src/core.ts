// MuteTill core logic — pure, framework-free, unit-tested.
// No network, no wallet, no settlement. See README for the honest boundary.

export type TokenSymbol = "USDT" | "USDC";

export interface PaymentRequest {
  v: 1;
  id: string;
  chain: "bsc";
  payAddress: string;
  amount: string; // normalized decimal string, e.g. "25.50"
  token: TokenSymbol;
  note: string;
  createdAt: number; // unix ms
  expiresAt: number; // unix ms
}

export const MAX_AMOUNT = 1_000_000_000;
export const MAX_DECIMALS = 6;
export const MAX_NOTE_LENGTH = 140;

/** Validate + normalize a user-entered amount. Returns normalized string or throws. */
export function validateAmount(raw: string): string {
  const s = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("Amount must be a plain number, e.g. 25 or 25.50");
  const [whole, frac = ""] = s.split(".");
  if (frac.length > MAX_DECIMALS) throw new Error(`Amount supports at most ${MAX_DECIMALS} decimal places`);
  const value = Number(s);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Amount must be greater than zero");
  if (value > MAX_AMOUNT) throw new Error(`Amount is unreasonably large (max ${MAX_AMOUNT.toLocaleString("en-US")})`);
  const wholeNorm = whole!.replace(/^0+(?=\d)/, "");
  const fracNorm = frac.replace(/0+$/, "");
  return fracNorm ? `${wholeNorm}.${fracNorm}` : wholeNorm;
}

export function validateNote(raw: string): string {
  const note = raw.trim();
  if (note.length > MAX_NOTE_LENGTH) throw new Error(`Note is too long (max ${MAX_NOTE_LENGTH} characters)`);
  return note;
}

export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return "mt_" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function buildRequest(input: {
  payAddress: string;
  amount: string;
  token: TokenSymbol;
  note: string;
  expiresAt: number;
  now?: number;
}): PaymentRequest {
  const now = input.now ?? Date.now();
  if (!input.payAddress.trim()) throw new Error("A Pay Address is required");
  if (!Number.isFinite(input.expiresAt) || input.expiresAt <= now)
    throw new Error("Expiry must be in the future");
  return {
    v: 1,
    id: newRequestId(),
    chain: "bsc",
    payAddress: input.payAddress.trim(),
    amount: validateAmount(input.amount),
    token: input.token,
    note: validateNote(input.note),
    createdAt: now,
    expiresAt: input.expiresAt,
  };
}

export function isExpired(req: PaymentRequest, now: number = Date.now()): boolean {
  return now >= req.expiresAt;
}

// --- URL fragment codec -----------------------------------------------------
// Format: #/pay/<base64url(utf8(JSON))>
// The fragment is never sent to a server by the browser.

export function encodeFragment(req: PaymentRequest): string {
  const json = JSON.stringify(req);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `#/pay/${b64}`;
}

export function decodeFragment(fragment: string): PaymentRequest {
  const m = fragment.match(/^#\/pay\/([A-Za-z0-9_-]+)$/);
  if (!m) throw new Error("Not a MuteTill payment link");
  let json: string;
  try {
    const b64 = m[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Payment link is corrupted (could not decode)");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("Payment link is corrupted (not valid JSON)");
  }
  return validateRequestShape(parsed);
}

export function validateRequestShape(x: unknown): PaymentRequest {
  if (typeof x !== "object" || x === null) throw new Error("Payment request is not an object");
  const r = x as Record<string, unknown>;
  if (r.v !== 1) throw new Error("Unsupported payment request version");
  if (r.chain !== "bsc") throw new Error("Unsupported chain (expected BNB Smart Chain)");
  if (typeof r.id !== "string" || !/^mt_[0-9a-f]{18}$/.test(r.id)) throw new Error("Invalid request id");
  if (typeof r.payAddress !== "string" || r.payAddress.length < 20) throw new Error("Invalid Pay Address in request");
  if (typeof r.amount !== "string") throw new Error("Invalid amount in request");
  const amount = validateAmount(r.amount); // throws on tampered amounts
  if (r.token !== "USDT" && r.token !== "USDC") throw new Error("Unsupported token in request");
  if (typeof r.note !== "string") throw new Error("Invalid note in request");
  const note = validateNote(r.note);
  if (typeof r.createdAt !== "number" || typeof r.expiresAt !== "number" ||
      !Number.isFinite(r.createdAt) || !Number.isFinite(r.expiresAt) || r.expiresAt <= r.createdAt)
    throw new Error("Invalid timestamps in request");
  return {
    v: 1, id: r.id, chain: "bsc", payAddress: r.payAddress,
    amount, token: r.token, note,
    createdAt: r.createdAt, expiresAt: r.expiresAt,
  };
}

// --- Selective-disclosure receipt (local commitments) -----------------------
// Per-field salted SHA-256 commitments. This is a LOCAL commitment scheme:
// it proves a revealed field matches what was committed, nothing on-chain.

export const RECEIPT_FIELDS = ["amount", "token", "note", "payAddress", "expiresAt"] as const;
export type ReceiptField = (typeof RECEIPT_FIELDS)[number];

export interface Receipt {
  type: "mutetill-receipt";
  version: 1;
  requestId: string;
  createdAt: number;
  /** Public part: safe to share. */
  commitments: Record<ReceiptField, string>;
  /** Private part: keep secret; reveal one entry at a time to disclose one field. */
  reveals: Record<ReceiptField, { value: string; salt: string }>;
  notice: string;
}

const COMMIT_DOMAIN = "mutetill-receipt-v1";

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomSalt(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fieldValue(req: PaymentRequest, field: ReceiptField): string {
  return field === "expiresAt" ? String(req.expiresAt) : String(req[field]);
}

export async function commitmentFor(field: ReceiptField, value: string, salt: string): Promise<string> {
  return sha256Hex(`${COMMIT_DOMAIN}|${field}|${salt}|${value}`);
}

export async function createReceipt(req: PaymentRequest): Promise<Receipt> {
  const commitments = {} as Record<ReceiptField, string>;
  const reveals = {} as Record<ReceiptField, { value: string; salt: string }>;
  for (const field of RECEIPT_FIELDS) {
    const value = fieldValue(req, field);
    const salt = randomSalt();
    reveals[field] = { value, salt };
    commitments[field] = await commitmentFor(field, value, salt);
  }
  return {
    type: "mutetill-receipt",
    version: 1,
    requestId: req.id,
    createdAt: Date.now(),
    commitments,
    reveals,
    notice:
      "Local salted SHA-256 commitments only — not an on-chain proof. " +
      "Share `commitments` freely; keep `reveals` private and disclose one field at a time.",
  };
}

/** Verify one revealed field against a receipt's public commitments. */
export async function verifyReveal(
  commitments: Partial<Record<ReceiptField, string>>,
  field: ReceiptField,
  value: string,
  salt: string,
): Promise<boolean> {
  const expected = commitments[field];
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) return false;
  if (!/^[0-9a-f]{32}$/.test(salt)) return false;
  const actual = await commitmentFor(field, value, salt);
  // Constant-time-ish comparison.
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export function parseReceiptJson(text: string): Receipt {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Receipt is not valid JSON");
  }
  const r = parsed as Partial<Receipt>;
  if (r.type !== "mutetill-receipt" || r.version !== 1 || typeof r.commitments !== "object" || r.commitments === null)
    throw new Error("Not a MuteTill receipt (missing type/version/commitments)");
  return r as Receipt;
}

/** Short fingerprint of public-key bytes for display (never private material). */
export async function fingerprint(bytes: Uint8Array): Promise<string> {
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const hash = await sha256Hex(hex);
  return `${hash.slice(0, 8)}…${hash.slice(-4)}`;
}

export function maskMiddle(s: string, keep = 6): string {
  if (s.length <= keep * 2) return "•".repeat(Math.max(4, s.length));
  return `${s.slice(0, keep)}${"•".repeat(12)}${s.slice(-keep)}`;
}

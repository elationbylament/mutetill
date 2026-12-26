import { describe, it, expect } from "vitest";
import {
  validateAmount, buildRequest, encodeFragment, decodeFragment, isExpired,
  createReceipt, verifyReveal, parseReceiptJson,
} from "./core";

const ADDR = "A".repeat(180); // shape-only fixture; real SDK validation is exercised in the app
const NOW = 1_800_000_000_000;

function sample() {
  return buildRequest({
    payAddress: ADDR, amount: "25.50", token: "USDT",
    note: "Logo commission — milestone 1 ✓", expiresAt: NOW + 86_400_000, now: NOW,
  });
}

describe("validateAmount", () => {
  it("normalizes valid amounts", () => {
    expect(validateAmount("25.50")).toBe("25.5");
    expect(validateAmount("007")).toBe("7");
    expect(validateAmount("0.000001")).toBe("0.000001");
    expect(validateAmount(" 10 ")).toBe("10");
  });
  it("rejects invalid amounts", () => {
    for (const bad of ["", "0", "0.00", "-5", "1e3", "abc", "1.1234567", "1,000", "99999999999", ".5", "5."])
      expect(() => validateAmount(bad), bad).toThrow();
  });
});

describe("fragment codec", () => {
  it("round-trips a request including unicode note", () => {
    const req = sample();
    const frag = encodeFragment(req);
    expect(frag.startsWith("#/pay/")).toBe(true);
    expect(decodeFragment(frag)).toEqual(req);
  });
  it("rejects garbage and tampered fragments", () => {
    expect(() => decodeFragment("#/pay/!!!")).toThrow();
    expect(() => decodeFragment("#/other/abc")).toThrow();
    expect(() => decodeFragment("#/pay/" + btoa('{"v":2}').replace(/=+$/, ""))).toThrow();
    const frag = encodeFragment(sample());
    const tampered = frag.slice(0, -4) + "AAAA";
    expect(() => decodeFragment(tampered)).toThrow();
  });
  it("rejects a request with a tampered amount inside valid JSON", () => {
    const req = { ...sample(), amount: "-100" };
    const frag = "#/pay/" + Buffer.from(JSON.stringify(req), "utf8").toString("base64url");
    expect(() => decodeFragment(frag)).toThrow();
  });
});

describe("expiry", () => {
  it("detects expired vs live requests", () => {
    const req = sample();
    expect(isExpired(req, NOW)).toBe(false);
    expect(isExpired(req, req.expiresAt)).toBe(true);
    expect(isExpired(req, req.expiresAt + 1)).toBe(true);
  });
  it("refuses to build an already-expired request", () => {
    expect(() => buildRequest({
      payAddress: ADDR, amount: "1", token: "USDC", note: "", expiresAt: NOW - 1, now: NOW,
    })).toThrow();
  });
});

describe("selective-disclosure receipt", () => {
  it("verifies a correct reveal and rejects wrong value/salt/field", async () => {
    const req = sample();
    const receipt = await createReceipt(req);
    const reveal = receipt.reveals.amount;
    expect(reveal.value).toBe("25.5");
    expect(await verifyReveal(receipt.commitments, "amount", reveal.value, reveal.salt)).toBe(true);
    expect(await verifyReveal(receipt.commitments, "amount", "999", reveal.salt)).toBe(false);
    expect(await verifyReveal(receipt.commitments, "amount", reveal.value, "0".repeat(32))).toBe(false);
    // A reveal for one field must not verify under another field's commitment.
    expect(await verifyReveal(receipt.commitments, "note", reveal.value, reveal.salt)).toBe(false);
    // Salts differ per field, commitments are 64-hex SHA-256.
    const salts = new Set(Object.values(receipt.reveals).map((r) => r.salt));
    expect(salts.size).toBe(5);
    for (const c of Object.values(receipt.commitments)) expect(c).toMatch(/^[0-9a-f]{64}$/);
  });
  it("parses receipt JSON and rejects non-receipts", async () => {
    const receipt = await createReceipt(sample());
    expect(parseReceiptJson(JSON.stringify(receipt)).requestId).toBe(receipt.requestId);
    expect(() => parseReceiptJson("{}")).toThrow();
    expect(() => parseReceiptJson("not json")).toThrow();
  });
});

import test from "node:test";
import assert from "node:assert/strict";
import { validateExternalLink } from "../electron/external-links.mjs";

test("official Binance browser/deep links preserve opaque URL bytes", () => {
  for (const host of [
    "web3.binance.com",
    "www.binance.com",
    "app.binance.com",
  ]) {
    const original = `https://${host}/uni-qr/login?url=a%2fb%2B%3D&expireAt=123#Pair`;
    assert.equal(validateExternalLink(original), original);
  }
});
test("external links reject spoofed domains, credentials, ports and non-HTTPS without leaking pairing query", () => {
  for (const value of [
    "https://app.binance.com.attacker.test/?secret=pairing",
    "http://app.binance.com",
    "https://user@app.binance.com",
    "https://app.binance.com:444",
    "file:///etc/passwd",
    "javascript:alert(1)",
  ]) {
    assert.throws(
      () => validateExternalLink(value),
      (error) => !error.message.includes("secret=pairing"),
    );
  }
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBotUserAgent, isCheckoutEntry, isIgnoredAnalyticsPath } from "./first-party-analytics.ts";

describe("storefront first-party filters", () => {
  it("drops crawlers and keeps shopper browsers", () => {
    assert.equal(isBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
    assert.equal(isBotUserAgent("curl/8.7.1"), true);
    assert.equal(
      isBotUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"),
      false,
    );
  });

  it("ignores API, Next internals, and static assets", () => {
    assert.equal(isIgnoredAnalyticsPath("/api/analytics/event"), true);
    assert.equal(isIgnoredAnalyticsPath("/_next/static/chunks/app.js"), true);
    assert.equal(isIgnoredAnalyticsPath("/media/pondok-icon.png"), true);
    assert.equal(isIgnoredAnalyticsPath("/shop"), false);
    assert.equal(isIgnoredAnalyticsPath("/checkout"), false);
  });

  it("treats /checkout as checkout entry and skips thank-you style paths", () => {
    assert.equal(isCheckoutEntry("/checkout"), true);
    assert.equal(isCheckoutEntry("/checkout/success"), false);
    assert.equal(isCheckoutEntry("/thank-you"), false);
  });
});

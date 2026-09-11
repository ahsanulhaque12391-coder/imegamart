import { describe, it, expect } from "vitest";
import { sanitizeHTML, sanitizeURL, sanitizePhone } from "@/lib/security";

describe("sanitizeHTML", () => {
  it("strips script tags and their contents", () => {
    expect(sanitizeHTML('<script>alert(1)</script>')).toBe('');
    expect(sanitizeHTML('hello<script>alert(1)</script>world')).toBe('helloworld');
  });

  it("neutralises event-handler / image XSS payloads", () => {
    expect(sanitizeHTML('<img src=x onerror=alert(1)>')).toBe('');
    expect(sanitizeHTML('<a href="javascript:alert(1)">x</a>')).toBe('x');
  });

  it("removes tags but keeps the visible text", () => {
    expect(sanitizeHTML('<b>Karim</b> Rahman')).toBe('Karim Rahman');
  });

  it("preserves legitimate characters without double-encoding", () => {
    expect(sanitizeHTML('Karim & Sons')).toBe('Karim & Sons');
    expect(sanitizeHTML('House #12, Road 5')).toBe('House #12, Road 5');
  });

  it("preserves Bengali text unchanged", () => {
    expect(sanitizeHTML('ঢাকা, বাংলাদেশ')).toBe('ঢাকা, বাংলাদেশ');
  });

  it("handles empty / falsy input", () => {
    expect(sanitizeHTML('')).toBe('');
  });
});

describe("sanitizeURL", () => {
  it("allows http(s) URLs", () => {
    expect(sanitizeURL('https://imegamartbd.com')).toBe('https://imegamartbd.com/');
  });

  it("rejects javascript: URLs", () => {
    expect(sanitizeURL('javascript:alert(1)')).toBe('');
  });
});

describe("sanitizePhone", () => {
  it("keeps digits and a leading +, caps length", () => {
    expect(sanitizePhone('01712-345678')).toBe('01712345678');
    expect(sanitizePhone('+8801712345678')).toBe('+8801712345678');
  });
});

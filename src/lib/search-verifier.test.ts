import { describe, expect, it, vi } from "vitest";
import { isGroundingRedirect, resolveGroundingUrl, resolveSources } from "./search-verifier";

const REDIRECT = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQabc";

/** Fake fetch returning a redirect (or other status) without touching the network. */
function fakeFetch(status: number, location?: string) {
  return vi.fn(async () => ({
    status,
    headers: new Headers(location ? { location } : {}),
    body: null,
  }));
}

describe("isGroundingRedirect", () => {
  it("matches only Google's grounding redirect links", () => {
    expect(isGroundingRedirect(REDIRECT)).toBe(true);
    expect(isGroundingRedirect("https://example.org/paper")).toBe(false);
    expect(isGroundingRedirect("https://vertexaisearch.cloud.google.com/other")).toBe(false);
    expect(isGroundingRedirect("http://vertexaisearch.cloud.google.com/grounding-api-redirect/x")).toBe(false);
    expect(isGroundingRedirect("https://evil.com/grounding-api-redirect/x")).toBe(false);
    expect(isGroundingRedirect("not a url")).toBe(false);
  });
});

describe("resolveGroundingUrl", () => {
  it("returns the Location of the redirect without following it", async () => {
    const f = fakeFetch(302, "https://pmc.ncbi.nlm.nih.gov/articles/PMC123/");
    await expect(resolveGroundingUrl(REDIRECT, f)).resolves.toBe("https://pmc.ncbi.nlm.nih.gov/articles/PMC123/");
    expect(f).toHaveBeenCalledWith(REDIRECT, expect.objectContaining({ redirect: "manual" }));
  });

  it("never fetches non-Google URLs", async () => {
    const f = fakeFetch(302, "https://elsewhere.example/");
    await expect(resolveGroundingUrl("https://example.org/a", f)).resolves.toBe("https://example.org/a");
    expect(f).not.toHaveBeenCalled();
  });

  it("keeps the original link on errors, non-redirects, missing or unsafe Location", async () => {
    await expect(resolveGroundingUrl(REDIRECT, fakeFetch(200))).resolves.toBe(REDIRECT);
    await expect(resolveGroundingUrl(REDIRECT, fakeFetch(302))).resolves.toBe(REDIRECT);
    await expect(resolveGroundingUrl(REDIRECT, fakeFetch(302, "javascript:alert(1)"))).resolves.toBe(REDIRECT);
    const failing = vi.fn(async () => {
      throw new Error("timeout");
    });
    await expect(resolveGroundingUrl(REDIRECT, failing)).resolves.toBe(REDIRECT);
  });
});

describe("resolveSources", () => {
  it("resolves all sources, keeps titles, and removes duplicates that land on the same page", async () => {
    const f = vi.fn(async (url: string) => ({
      status: 302,
      headers: new Headers({ location: url.endsWith("b") ? "https://site.example/two" : "https://site.example/one" }),
      body: null,
    }));
    const out = await resolveSources(
      [
        { title: "site.example", url: `${REDIRECT}a` },
        { title: "site.example", url: `${REDIRECT}b` },
        { title: "dup", url: `${REDIRECT}c` },
        { title: "direct.org", url: "https://direct.org/x" },
      ],
      f,
    );
    expect(out).toEqual([
      { title: "site.example", url: "https://site.example/one" },
      { title: "site.example", url: "https://site.example/two" },
      { title: "direct.org", url: "https://direct.org/x" },
    ]);
  });
});

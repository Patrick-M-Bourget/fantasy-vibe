import { describe, expect, it } from "vitest";
import { googleFantasyTipsUrl } from "@/components/draft/PlayerRow";

describe("googleFantasyTipsUrl", () => {
  it("builds a Google search URL with spaces encoded as +, matching the requested URL shape", () => {
    expect(googleFantasyTipsUrl("Christian McCaffrey")).toBe(
      "https://www.google.com/search?q=google+fantasy+football+tips+for+Christian+McCaffrey",
    );
  });

  it("round-trips names with characters that need percent-encoding (apostrophes, periods)", () => {
    // Apostrophes and periods are common in real player names (Ja'Marr
    // Chase, T.J. Hockenson) -- URLSearchParams handles this correctly
    // rather than a name silently breaking the query. Parsing the built URL
    // back and reading the `q` param confirms it decodes to the exact
    // original text, regardless of the specific percent-encoding used.
    for (const name of ["Ja'Marr Chase", "T.J. Hockenson"]) {
      const url = new URL(googleFantasyTipsUrl(name));
      expect(url.searchParams.get("q")).toBe(`google fantasy football tips for ${name}`);
    }
  });

  it("always points at google.com/search with the q parameter, regardless of the name", () => {
    const url = new URL(googleFantasyTipsUrl("Some Player"));
    expect(url.hostname).toBe("www.google.com");
    expect(url.pathname).toBe("/search");
    expect(url.searchParams.get("q")).toBe("google fantasy football tips for Some Player");
  });
});

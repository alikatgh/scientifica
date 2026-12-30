import { describe, expect, it } from "vitest";
import { computeFitScale, formatPageDimensions, groupPagesForSpreads } from "../components/pdf/pdfTypes";

describe("PDF layout & spread engine", () => {
  it("groups pages cleanly for none, odd, and even spreads", () => {
    expect(groupPagesForSpreads(5, "none")).toEqual([[1], [2], [3], [4], [5]]);
    expect(groupPagesForSpreads(5, "odd")).toEqual([[1, 2], [3, 4], [5]]);
    expect(groupPagesForSpreads(5, "even")).toEqual([[1], [2, 3], [4, 5]]);
    expect(groupPagesForSpreads(0, "odd")).toEqual([]);
  });

  it("formats US Letter and A4 dimensions and computes fit-width / fit-page zoom accurately", () => {
    expect(formatPageDimensions(612, 792)).toContain("US Letter");
    expect(formatPageDimensions(595.28, 841.89)).toContain("A4");
    expect(formatPageDimensions(792, 612)).toContain("Landscape");

    const fitW = computeFitScale("fit-width", 1000, 800, 612, 792, 1);
    expect(fitW).toBeGreaterThan(1.4);
    expect(fitW).toBeLessThan(1.7);

    const fitP = computeFitScale("fit-page", 1000, 800, 612, 792, 1);
    expect(fitP).toBeGreaterThan(0.9);
    expect(fitP).toBeLessThan(1.0);
  });
});

import { describe, expect, it } from "vitest";
import { isMissingReportDate, reportWithDate, withoutReportDate } from "./reportDateCompatibility";

describe("compatibilité de la date des rapports", () => {
  it("reconnaît uniquement l’absence de la colonne date des rapports Achbal", () => {
    expect(isMissingReportDate({ code: "42703", message: "column reports_achbal+baraim.date does not exist" })).toBe(true);
    expect(isMissingReportDate({ code: "42703", message: "column reports_achbal+baraim.title does not exist" })).toBe(false);
    expect(isMissingReportDate({ code: "42P01", message: "relation does not exist" })).toBe(false);
    expect(isMissingReportDate(null)).toBe(false);
  });

  it("normalise la date absente à null et l’exclut du retry d’insertion", () => {
    expect(reportWithDate({ id: "r1" })).toEqual({ id: "r1", date: null });
    expect(reportWithDate({ id: "r1", date: "2026-01-01" })).toEqual({ id: "r1", date: "2026-01-01" });
    expect(withoutReportDate({ id: "r1", date: "2026-01-01", title: "Sortie" })).toEqual({ id: "r1", title: "Sortie" });
  });
});

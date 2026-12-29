export function isMissingReportDate(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return candidate.code === "42703" && typeof candidate.message === "string" && /reports_achbal\+baraim\.date/i.test(candidate.message);
}

export function reportWithDate(report: any) {
  return { ...report, date: typeof report.date === "string" ? report.date : null };
}

export function withoutReportDate<T extends object>(report: T): Omit<T, "date"> {
  return Object.fromEntries(Object.entries(report).filter(([key]) => key !== "date")) as Omit<T, "date">;
}

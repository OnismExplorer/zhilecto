import { describe, expect, it } from "vitest";
import { mergeAdds } from "@/features/import-export/merge-preview";
import { defaultRecapMonth, shiftMonth } from "@/features/share/recap-text";

describe("mergeAdds", () => {
  const counts = { questions: 10, knowledge_items: 4, study_plans: 1, job_applications: 5, resumes: 1, resume_talks: 2, interview_sessions: 2, exams: 3 };
  const matches = { questions: 10, knowledge: 4 };
  const byKey = (d: Parameters<typeof mergeAdds>[2]) => Object.fromEntries(mergeAdds(counts, matches, d).map((a) => [a.key, a.n]));

  it("skipping duplicates still adds plans, interviews and exams", () => {
    expect(byKey("skip")).toEqual({ questions: 0, knowledge_items: 0, study_plans: 1, job_applications: 5, resumes: 1, resume_talks: 2, interview_sessions: 2, exams: 3 });
    expect(byKey("overwrite")).toEqual(byKey("skip"));
  });

  it("keeping both adds every question and knowledge item", () => {
    expect(byKey("keep_both")).toEqual({ questions: 10, knowledge_items: 4, study_plans: 1, job_applications: 5, resumes: 1, resume_talks: 2, interview_sessions: 2, exams: 3 });
  });

  it("marks which kinds the duplicate choice never touches", () => {
    expect(mergeAdds(counts, matches, "skip").filter((a) => a.always).map((a) => a.key)).toEqual(["study_plans", "job_applications", "resumes", "resume_talks", "interview_sessions", "exams"]);
  });
});

describe("recap month", () => {
  it("shifts across years", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2025-12", 1)).toBe("2026-01");
    expect(shiftMonth("2026-05", 0)).toBe("2026-05");
  });

  it("opens last month when it has study", () => {
    expect(defaultRecapMonth("2026-12-20", ["2026-12", "2026-11"])).toBe("2026-11");
    expect(defaultRecapMonth("2026-12-20", ["2026-11"])).toBe("2026-11");
  });

  it("opens this month when only this month has study", () => {
    expect(defaultRecapMonth("2026-12-20", ["2026-12"])).toBe("2026-12");
    expect(defaultRecapMonth("2026-01-03", ["2026-01", "2025-10"])).toBe("2026-01");
  });

  it("opens the latest month with study after a longer break", () => {
    expect(defaultRecapMonth("2026-12-20", ["2026-09", "2026-06"])).toBe("2026-09");
    expect(defaultRecapMonth("2026-12-20", ["2025-03"])).toBe("2025-03");
  });

  it("keeps last month when there is no study at all", () => {
    expect(defaultRecapMonth("2026-01-03", [])).toBe("2025-12");
  });
});

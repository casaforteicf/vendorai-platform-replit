import { describe, expect, it } from "vitest";
import { selectBackfillCandidates } from "./arqdor-membership-backfill";

describe("ACL owner backfill candidates", () => {
  it("never selects a project that already has any member", () => {
    expect(selectBackfillCandidates({
      projectIds: ["p1", "p2", "p3"],
      occupiedProjectIds: ["p2"],
    })).toEqual(["p1", "p3"]);
  });

  it("respects an explicit project allow-list", () => {
    expect(selectBackfillCandidates({
      projectIds: ["p1", "p2", "p3"],
      occupiedProjectIds: [],
      allowedProjectIds: ["p3", "p1"],
    })).toEqual(["p1", "p3"]);
  });

  it("deduplicates ids and ignores empty values", () => {
    expect(selectBackfillCandidates({
      projectIds: ["p1", "p1", "", "p2"],
      occupiedProjectIds: [],
    })).toEqual(["p1", "p2"]);
  });
});

import { describe, expect, it } from "vitest";
import { resolveBackfillOwner, selectBackfillCandidates } from "./arqdor-membership-backfill";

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

describe("ACL backfill owner resolution", () => {
  it("uses the explicit user when provided", () => {
    expect(resolveBackfillOwner("user-1", ["admin-1"])).toEqual({ ok: true, userId: "user-1" });
  });

  it("resolves a unique active tenant admin automatically", () => {
    expect(resolveBackfillOwner("", ["admin-1"])).toEqual({ ok: true, userId: "admin-1" });
  });

  it("requires an explicit owner when there are zero or multiple admins", () => {
    expect(resolveBackfillOwner(null, [])).toEqual({ ok: false, reason: "owner_required", activeTenantAdmins: 0 });
    expect(resolveBackfillOwner(undefined, ["a", "b"]))
      .toEqual({ ok: false, reason: "owner_required", activeTenantAdmins: 2 });
  });
});

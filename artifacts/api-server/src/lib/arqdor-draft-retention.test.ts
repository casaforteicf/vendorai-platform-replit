import { describe, expect, it } from "vitest";
import { draftRetentionConfig, draftRetentionCutoff } from "./arqdor-draft-retention";

describe("concept draft retention policy", () => {
  it("defaults to 180 days with archiving disabled", () => {
    expect(draftRetentionConfig({})).toEqual({ ttlDays: 180, archiveEnabled: false });
  });

  it("accepts explicit opt-in and clamps the TTL", () => {
    expect(draftRetentionConfig({ ARQDOR_DRAFT_ARCHIVE_ENABLED: "true", ARQDOR_DRAFT_TTL_DAYS: "90" }))
      .toEqual({ ttlDays: 90, archiveEnabled: true });
    expect(draftRetentionConfig({ ARQDOR_DRAFT_TTL_DAYS: "1" }).ttlDays).toBe(30);
    expect(draftRetentionConfig({ ARQDOR_DRAFT_TTL_DAYS: "99999" }).ttlDays).toBe(3650);
    expect(draftRetentionConfig({ ARQDOR_DRAFT_TTL_DAYS: "abc" }).ttlDays).toBe(180);
  });

  it("computes a deterministic cutoff", () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    expect(draftRetentionCutoff(now, 90).toISOString()).toBe("2026-09-04T12:00:00.000Z");
  });
});

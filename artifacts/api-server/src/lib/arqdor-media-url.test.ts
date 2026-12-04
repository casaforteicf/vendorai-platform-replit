import { describe, expect, it } from "vitest";
import { isInternalStoragePath, toAbsoluteMediaUrl } from "./arqdor-media-url";

describe("server-side media URL normalization", () => {
  it("keeps absolute/data URLs untouched", () => {
    expect(toAbsoluteMediaUrl("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
    expect(toAbsoluteMediaUrl("data:image/png;base64,abc")).toBe("data:image/png;base64,abc");
  });

  it("makes relative storage/app paths absolute", () => {
    expect(toAbsoluteMediaUrl("/api/storage/objects/a.png", "http://127.0.0.1:5001"))
      .toBe("http://127.0.0.1:5001/api/storage/objects/a.png");
    expect(toAbsoluteMediaUrl("api/storage/objects/a.png", "http://127.0.0.1:5001"))
      .toBe("http://127.0.0.1:5001/api/storage/objects/a.png");
    expect(toAbsoluteMediaUrl("//cdn.example.com/a.png")).toBe("http://cdn.example.com/a.png");
  });

  it("recognizes internal storage paths", () => {
    expect(isInternalStoragePath("/objects/quotes/a.png")).toBe(true);
    expect(isInternalStoragePath("/api/storage/objects/quotes/a.png")).toBe(true);
    expect(isInternalStoragePath("https://x/a.png")).toBe(false);
  });
});

import { buildsDiffer } from "./appUpdate";

describe("buildsDiffer", () => {
  it("is quiet in dev and when the server id is missing", () => {
    expect(buildsDiffer("dev", "b1")).toBe(false);
    expect(buildsDiffer("abc", "")).toBe(false);
    expect(buildsDiffer("abc", null)).toBe(false);
  });

  it("notices a newer deploy", () => {
    expect(buildsDiffer("abc", "def")).toBe(true);
    expect(buildsDiffer("abc", "abc")).toBe(false);
  });
});

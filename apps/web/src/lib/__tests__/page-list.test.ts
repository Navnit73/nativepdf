import { describe, expect, it } from "vitest";
import { parsePageList } from "../utils";

describe("parsePageList", () => {
  it("parses single pages and ranges in order without duplicates", () => {
    expect(parsePageList("1-3, 5, 2", 10)).toEqual([1, 2, 3, 5]);
    expect(parsePageList(" 4 ", 4)).toEqual([4]);
  });
  it("rejects bad syntax, reversed ranges, zero and out-of-range pages", () => {
    for (const bad of ["", "a", "3-1", "0", "11", "1-11", "1,,x"]) {
      expect(parsePageList(bad, 10)).toBeNull();
    }
  });
});

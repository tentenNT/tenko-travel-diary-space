import { describe, expect, test } from "bun:test";

describe("同一オリジンJSON取得の診断用データ", () => {
  test("public-data-probe.json が期待する形である", async () => {
    const file = Bun.file(new URL("./public-data-probe.json", import.meta.url));
    const json: unknown = await file.json();

    expect(json).toEqual({
      version: 1,
      marker: "same-origin-json-probe-2026-12-29",
      message: "同一オリジンJSON取得の診断用データ",
    });
  });
});

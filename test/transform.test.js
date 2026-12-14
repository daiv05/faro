import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample.ndjson?raw";
import { toRow } from "../src/lib/transform.js";

const [okRecord, errRecord] = sample
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));

describe("toRow", () => {
  it("maps core fields from a real record", () => {
    const row = toRow(okRecord);
    expect(row.ray_id).toBe("a540c90d5da148b8");
    expect(row.host).toBe(okRecord.ClientRequestHost);
    expect(row.status).toBe(200);
    expect(row.ts).toBe(Date.parse("2026-11-02T05:37:06Z"));
    expect(row.ttfb_ms).toBe(62);
    expect(row.origin_ms).toBe(43);
    expect(row.waf_score).toBe(87);
    expect(row.lat).toBeCloseTo(53.48095);
  });

  it("falls back to EdgeEndTimestamp when EdgeStartTimestamp is missing", () => {
    const { EdgeStartTimestamp, ...rest } = okRecord;
    expect(toRow(rest).ts).toBe(Date.parse(okRecord.EdgeEndTimestamp));
  });

  it("records the zone and whether the record is an O2O hop", () => {
    const plain = toRow(okRecord);
    expect(plain.zone).toBe(okRecord.ZoneName ?? "");
    expect(plain.o2o).toBe(0);
    const hop = toRow({ ...okRecord, ZoneName: "guia-doctor-maiz.pages.dev", EdgeCFConnectingO2O: true });
    expect(hop.zone).toBe("guia-doctor-maiz.pages.dev");
    expect(hop.o2o).toBe(1);
  });

  it("keeps the full original JSON in raw", () => {
    expect(JSON.parse(toRow(okRecord).raw)).toEqual(okRecord);
  });

  it("stores origin timing as null when the origin was not contacted", () => {
    const row = toRow(errRecord);
    expect(row.status).toBe(504);
    expect(row.origin_ms).toBeNull();
  });

  it("returns null for records that are not requests", () => {
    expect(toRow({ content: "test" })).toBeNull();
  });
});

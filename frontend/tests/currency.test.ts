import { expect, test } from "vitest";
import { formatCadFromCents, parseCadToCents } from "../src/currency.js";

test("CAD input preserves cents without floating point rounding", () => {
  expect(parseCadToCents("29")).toBe(2900);
  expect(parseCadToCents("29.1")).toBe(2910);
  expect(parseCadToCents("29.01")).toBe(2901);
  expect(parseCadToCents("0.29")).toBe(29);
});

test.each(["", "1.001", "1.", "-2", "1e2", "1,000"])(
  "rejects unsupported CAD input %j",
  (input) => {
    expect(() => parseCadToCents(input)).toThrow("Enter a CAD amount");
  },
);

test("the workspace formats integer cents as Canadian dollars", () => {
  expect(formatCadFromCents(123456)).toBe("$1,234.56");
  expect(formatCadFromCents(-1)).toBe("-$0.01");
});

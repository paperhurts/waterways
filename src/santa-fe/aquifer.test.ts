import { expect, it } from "vitest";
import { decodeGrid } from "./aquifer";

it("reads one byte of half-feet per cell", () => {
  expect([...decodeGrid(btoa(String.fromCharCode(0, 1, 80, 255)))]).toEqual([0, 0.5, 40, 127.5]);
});

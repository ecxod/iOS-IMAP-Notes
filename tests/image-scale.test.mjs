import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("scales both dimensions relative to the current image", async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL("../message-display/image-scale.js", import.meta.url), "utf8"), context);
  const scale = context.iosNotesImageScale.dimensions;
  assert.equal(JSON.stringify(scale(1200, 800, 50)), JSON.stringify({ width: 600, height: 400 }));
  assert.equal(JSON.stringify(scale(1200, 800, 150)), JSON.stringify({ width: 1800, height: 1200 }));
  assert.equal(scale(1200, 800, 0), null);
  assert.equal(scale(1200, 800, 1001), null);
});

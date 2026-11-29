import assert from "node:assert/strict";
import test from "node:test";
import { applyImageEdits } from "../scripts/note-image-edits.mjs";

const id = "original@example.org";
const addedId = "1234@mobilenotes.apple.com";
const original = { contentId: id, contentType: "image/jpeg", filename: "old.jpg", data: new Uint8Array([255, 216, 255, 1]) };
const png = "data:image/png;base64,iVBORw0KGgo=";

test("retains, removes, inserts and replaces images without altering originals", () => {
  const result = applyImageEdits([original], [id, addedId], [{ contentId: addedId, filename: "new.png", dataUrl: png }]);
  assert.deepEqual(result[0], original);
  assert.equal(result[1].contentType, "image/png");
  assert.deepEqual([...result[1].data], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual(applyImageEdits([original], [], []), []);
  assert.equal(applyImageEdits([original], [id], [{ contentId: id, dataUrl: png }])[0].contentType, "image/png");
  assert.equal(original.contentType, "image/jpeg");
});

test("rejects missing, duplicated and malformed images", () => {
  assert.throws(() => applyImageEdits([original], [id, id], []));
  assert.throws(() => applyImageEdits([original], [addedId], []));
  assert.throws(() => applyImageEdits([], [addedId], [{ contentId: addedId, dataUrl: "data:image/png;base64,AAAA" }]));
  assert.throws(() => applyImageEdits([], ["bad@example.org"], [{ contentId: "bad@example.org", dataUrl: png }]));
});

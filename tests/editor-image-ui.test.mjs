import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";

async function openEditor() {
  const dom = new JSDOM('<!doctype html><body><div class="moz-text-html">Original</div></body>', { runScripts: "dangerously", url: "https://example.invalid/" });
  const { window } = dom;
  let listener;
  const messages = [];
  window.browser = {
    i18n: { getMessage: () => "" },
    runtime: {
      sendMessage: message => { messages.push(message); return Promise.resolve({ ok: true }); },
      onMessage: { addListener: value => { listener = value; } },
    },
  };
  window.eval(await readFile(new URL("../message-display/editor.js", import.meta.url), "utf8"));
  const ids = ["first@mobilenotes.apple.com", "second@mobilenotes.apple.com"];
  const bodyHtml = `<div>Title${ids.map(id => `<object type="application/x-apple-msg-attachment" data="cid:${id}"></object>`).join("")}</div>`;
  await listener({ command: "notes:begin-edit", note: {
    isAppleNote: true,
    subject: "Title",
    bodyHtml,
    images: ids.map(contentId => ({ contentId, dataUrl: "data:image/png;base64,iVBORw0KGgo=", name: "Photo" })),
  } });
  const document = window.document;
  const surface = document.getElementById("ios-imap-notes-editor-surface");
  Object.defineProperty(surface, "innerText", { get: () => surface.textContent });
  return { dom, window, document, surface, messages, ids };
}

test("selected images open tools and Delete removes only the selected attachment", async () => {
  const { dom, window, document, surface, messages, ids } = await openEditor();
  const [image, otherImage] = surface.querySelectorAll("img");
  const panel = document.getElementById("ios-notes-image-panel");
  assert.equal(panel.hidden, true);
  assert.equal(document.getElementById("ios-notes-image-replace"), null);
  assert.equal(document.getElementById("ios-notes-image-remove"), null);
  image.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  assert.equal(panel.hidden, false);
  assert.equal(image.classList.contains("ios-notes-image-selected"), true);

  const width = document.getElementById("ios-notes-image-width");
  const inputDelete = new window.KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true });
  width.dispatchEvent(inputDelete);
  assert.equal(inputDelete.defaultPrevented, false);
  assert.equal(surface.contains(image), true);

  const deleteImage = new window.KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true });
  surface.dispatchEvent(deleteImage);
  assert.equal(deleteImage.defaultPrevented, true);
  assert.equal(surface.contains(image), false);
  assert.equal(surface.contains(otherImage), true);
  assert.equal(panel.hidden, true);
  const plainDelete = new window.KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true });
  surface.dispatchEvent(plainDelete);
  assert.equal(plainDelete.defaultPrevented, false);

  document.querySelector("#ios-imap-notes-editor-status button:last-child").click();
  await new Promise(resolve => setImmediate(resolve));
  const saved = messages.find(message => message.command === "notes:save");
  assert.ok(saved);
  assert.doesNotMatch(saved.bodyHtml, new RegExp(ids[0]));
  assert.ok(saved.bodyHtml.includes(`cid:${ids[1]}`));
  dom.window.close();
});

test("Backspace deletes a selected image and Escape closes the tools first", async () => {
  const { dom, window, document, surface } = await openEditor();
  const image = surface.querySelector("img");
  const clickImage = () => image.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  clickImage();
  surface.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.equal(document.getElementById("ios-notes-image-panel").hidden, true);
  assert.equal(surface.isConnected, true);
  clickImage();
  surface.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
  assert.equal(surface.contains(image), false);
  dom.window.close();
});

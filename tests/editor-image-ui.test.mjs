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
  const commands = [];
  window.document.execCommand = (command, _ui, value) => { commands.push({ command, value }); return true; };
  window.eval(await readFile(new URL("../message-display/vendor/marked.umd.js", import.meta.url), "utf8"));
  window.eval(await readFile(new URL("../message-display/markdown.js", import.meta.url), "utf8"));
  window.eval(await readFile(new URL("../message-display/format-toolbar.js", import.meta.url), "utf8"));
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
  return { dom, window, document, surface, messages, ids, commands, listener };
}

test("selected images open tools and Delete removes only the selected attachment", async () => {
  const { dom, window, document, surface, messages, ids, listener } = await openEditor();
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

  listener({ command: "notes:save-request" });
  await new Promise(resolve => setImmediate(resolve));
  const saved = messages.find(message => message.command === "notes:save");
  assert.ok(saved);
  assert.doesNotMatch(saved.bodyHtml, new RegExp(ids[0]));
  assert.ok(saved.bodyHtml.includes(`cid:${ids[1]}`));
  dom.window.close();
});

test("grouped formatting toolbar applies commands and source view preserves image references", async () => {
  const { dom, window, document, surface, messages, ids, commands, listener } = await openEditor();
  const toolbar = document.getElementById("ios-notes-format-toolbar");
  assert.ok(toolbar.querySelectorAll(".ios-notes-format-group").length >= 7);
  const range = document.createRange();
  const text = surface.querySelector("div").firstChild;
  range.setStart(text, 0);
  range.setEnd(text, 5);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  document.dispatchEvent(new window.Event("selectionchange"));
  document.getElementById("ios-notes-format-bold").click();
  assert.equal(commands.at(-1).command, "bold");
  assert.equal(window.getSelection().toString(), "Title");
  document.getElementById("ios-notes-format-table").click();
  document.getElementById("ios-notes-table-rows").value = "3";
  document.getElementById("ios-notes-table-columns").value = "2";
  document.getElementById("ios-notes-table-submit").click();
  assert.equal(commands.at(-1).command, "insertHTML");
  assert.equal((commands.at(-1).value.match(/<tr>/g) || []).length, 3);
  document.getElementById("ios-notes-format-source").click();
  const source = document.getElementById("ios-notes-source-input");
  assert.equal(document.getElementById("ios-notes-format-bold").disabled, true);
  assert.ok(source.value.includes(`cid:${ids[0]}`));
  assert.doesNotMatch(source.value, /data:image/);
  const original = source.value;
  source.value = '<script>alert(1)</script>' + original;
  document.getElementById("ios-notes-source-apply").click();
  assert.equal(document.getElementById("ios-notes-source-panel").hidden, false);
  assert.equal(surface.querySelectorAll("img").length, 2);
  source.value = original + original;
  document.getElementById("ios-notes-source-apply").click();
  assert.equal(document.getElementById("ios-notes-source-panel").hidden, false);
  assert.equal(surface.querySelectorAll("img").length, 2);
  source.value = original.replace("Title", "Updated");
  document.getElementById("ios-notes-source-apply").click();
  assert.equal(document.getElementById("ios-notes-source-panel").hidden, true);
  assert.equal(document.getElementById("ios-notes-format-bold").disabled, false);
  assert.equal(surface.querySelectorAll("img").length, 2);
  assert.match(surface.textContent, /Updated/);
  listener({ command: "notes:save-request" });
  await new Promise(resolve => setImmediate(resolve));
  const saved = messages.find(message => message.command === "notes:save");
  assert.ok(saved.bodyHtml.includes(`cid:${ids[0]}`));
  assert.ok(saved.bodyHtml.includes(`cid:${ids[1]}`));
  dom.window.close();
});

test("single-symbol toolbar buttons are square without constraining text controls", async () => {
  const { dom, window, document } = await openEditor();
  const style = document.createElement("style");
  style.textContent = await readFile(new URL("../message-display/editor.css", import.meta.url), "utf8");
  document.head.append(style);
  for (const id of ["undo", "redo", "bold", "italic", "underline", "strikeThrough", "image", "fullscreen"]) {
    const button = document.getElementById(`ios-notes-format-${id}`);
    assert.equal(button.classList.contains("ios-notes-format-square"), true);
    const computed = window.getComputedStyle(button);
    assert.equal(computed.width, "2rem");
    assert.equal(computed.height, "2rem");
    assert.equal(computed.boxSizing, "border-box");
  }
  assert.equal(document.getElementById("ios-notes-format-markdown").classList.contains("ios-notes-format-square"), false);
  assert.equal(document.getElementById("ios-notes-format-block").classList.contains("ios-notes-format-square"), false);
  dom.window.close();
});

test("format selectors follow the selection and do not claim a mixed block has one format", async () => {
  const { dom, window, document, surface } = await openEditor();
  const heading = document.createElement("h1");
  const paragraph = document.createElement("p");
  heading.textContent = "Heading";
  paragraph.textContent = "Paragraph";
  surface.append(heading, paragraph);
  surface.tabIndex = 0;
  let block = "h1";
  let size = "5";
  let alignment = "justifyCenter";
  document.queryCommandValue = command => command === "formatBlock" ? block : command === "fontSize" ? size : "";
  document.queryCommandState = command => command === alignment;
  const blockSelect = document.getElementById("ios-notes-format-block");
  const sizeSelect = document.getElementById("ios-notes-format-font-size");
  const alignSelect = document.getElementById("ios-notes-format-alignment");
  function select(start, end = start) {
    const range = document.createRange();
    range.setStart(start, 0);
    range.setEnd(end, end.length);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    document.dispatchEvent(new window.Event("selectionchange"));
  }
  surface.focus();
  select(heading.firstChild);
  assert.equal(blockSelect.value, "h1");
  assert.equal(sizeSelect.value, "5");
  assert.equal(alignSelect.value, "justifyCenter");
  const wholeHeading = document.createRange();
  wholeHeading.selectNode(heading);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(wholeHeading);
  document.dispatchEvent(new window.Event("selectionchange"));
  assert.equal(blockSelect.value, "h1");
  block = "";
  select(heading.firstChild);
  assert.equal(blockSelect.value, "h1");
  block = "p"; size = "3"; alignment = "justifyRight";
  select(paragraph.firstChild);
  assert.equal(blockSelect.value, "p");
  assert.equal(sizeSelect.value, "3");
  assert.equal(alignSelect.value, "justifyRight");
  select(heading.firstChild, paragraph.firstChild);
  assert.equal(blockSelect.value, "");
  assert.equal(blockSelect.selectedOptions[0].textContent, "Paragraph format");
  assert.equal(sizeSelect.value, "");
  assert.equal(alignSelect.value, "");
  dom.window.close();
});

test("changing a format select keeps the selection and reflects the applied format", async () => {
  const { dom, window, document, surface, commands } = await openEditor();
  const text = surface.querySelector("div").firstChild;
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, 5);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  document.dispatchEvent(new window.Event("selectionchange"));
  surface.tabIndex = 0;
  document.queryCommandValue = command => command === "formatBlock" ? "h2" : "";
  document.queryCommandState = () => false;
  const blockSelect = document.getElementById("ios-notes-format-block");
  blockSelect.value = "h2";
  blockSelect.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(commands.at(-1).command, "formatBlock");
  assert.equal(commands.at(-1).value, "h2");
  assert.equal(blockSelect.value, "h2");
  assert.equal(window.getSelection().toString(), "Title");
  dom.window.close();
});

test("MD is in the single toolbar and header save still saves formatted content", async () => {
  const { dom, document, surface, messages, listener } = await openEditor();
  const toolbar = document.getElementById("ios-notes-format-toolbar");
  const markdown = document.getElementById("ios-notes-format-markdown");
  assert.equal(markdown.textContent, "MD");
  assert.equal(toolbar.contains(markdown), true);
  assert.equal(markdown.getAttribute("aria-label"), "Insert Markdown");
  assert.equal(document.getElementById("ios-imap-notes-editor-status"), null);
  assert.equal([...toolbar.querySelectorAll("button")].some(button => ["Save", "Cancel"].includes(button.textContent)), false);
  markdown.click();
  const panel = document.getElementById("ios-notes-markdown-panel");
  assert.equal(panel.hidden, false);
  document.getElementById("ios-notes-markdown-input").value = "**Bold**";
  document.getElementById("ios-notes-markdown-insert").click();
  assert.equal(panel.hidden, true);
  assert.equal(surface.querySelector("strong").textContent, "Bold");
  listener({ command: "notes:save-request" });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(messages.find(message => message.command === "notes:save").bodyHtml, /<strong>Bold<\/strong>/);
  dom.window.close();
});

test("Ctrl+S still saves without a separate editor save button", async () => {
  const { dom, window, surface, messages } = await openEditor();
  const event = new window.KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true });
  surface.dispatchEvent(event);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(event.defaultPrevented, true);
  assert.ok(messages.some(message => message.command === "notes:save"));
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

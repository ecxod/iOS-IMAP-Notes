import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

function createDocument() {
  const elements = new Map();
  const classes = new Set();
  function element(id) {
    const attributes = new Map();
    const listeners = new Map();
    const item = {
      id,
      classList: { add() {} },
      children: [],
      addEventListener: (name, listener) => listeners.set(name, listener),
      dispatch: name => listeners.get(name)?.(),
      append(child) { child.parentNode = this; this.children.push(child); elements.set(child.id, child); },
      insertBefore(child, before) {
        this.children = this.children.filter(element => element !== child);
        const index = this.children.indexOf(before);
        this.children.splice(index < 0 ? this.children.length : index, 0, child);
        child.parentNode = this;
        elements.set(child.id, child);
      },
      setAttribute: (name, value) => attributes.set(name, value),
      getAttribute: name => attributes.get(name) ?? null,
      hasAttribute: name => attributes.has(name),
      removeAttribute: name => attributes.delete(name),
      remove: () => { elements.delete(item.id); if (item.parentNode) item.parentNode.children = item.parentNode.children.filter(child => child !== item); },
    };
    elements.set(id, item);
    return item;
  }
  return {
    element,
    getElementById: id => elements.get(id) || null,
    createElement: () => element(""),
    createXULElement: () => element(""),
    head: { append: item => elements.set(item.id, item) },
    documentElement: { classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value) } },
  };
}

test("notes hide header actions and restore exact prior states for mail and shutdown", async () => {
  const source = await readFile(new URL("../experiments/notesHeader/implementation.js", import.meta.url), "utf8");
  let invalidated = false;
  const context = vm.createContext({
    ExtensionCommon: {
      ExtensionAPI: class {},
      makeWidgetId: () => "iosnotes_siliconvenice_net",
      EventManager: class {
        constructor({ register }) { this.register = register; }
        api() { return { addListener: listener => this.register({ async: listener }) }; }
      },
    },
    Ci: { nsIDOMWindow: class {} },
    Services: { obs: { notifyObservers: () => { invalidated = true; } } },
  });
  vm.runInContext(source, context);
  const experiment = new context.notesHeader();
  const document = createDocument();
  const reply = document.element("hdrReplyToSenderButton");
  const star = document.element("starMessageButton");
  const toolbar = document.element("header-view-toolbar");
  const ownButton = document.element("iosnotes_siliconvenice_net-messageDisplayAction-toolbarbutton");
  toolbar.append(ownButton);
  reply.setAttribute("tabindex", "2");
  star.setAttribute("aria-disabled", "false");
  star.setAttribute("hidden", "existing");
  const nativeTab = { mode: { name: "mail3PaneTab" }, chromeBrowser: { contentWindow: { messageBrowser: { contentWindow: { document } } } } };
  let closer;
  const api = experiment.getAPI({ extension: { id: "iOSNotes@siliconvenice.net", rootURI: { resolve: path => path }, tabManager: { get: () => ({ nativeTab }) } }, callOnClose: value => { closer = value; } }).notesHeader;
  let clickedTab;
  api.onNewNote.addListener(tabId => { clickedTab = tabId; });

  assert.equal(api.setNoteMode(1, true, "Neue Notiz"), true);
  const newButton = document.getElementById("ios-imap-notes-new-note-button");
  assert.equal(newButton.getAttribute("label"), "Neue Notiz");
  assert.equal(toolbar.children.indexOf(newButton), toolbar.children.indexOf(ownButton) + 1);
  newButton.dispatch("command");
  assert.equal(clickedTab, 1);
  assert.equal(reply.getAttribute("aria-disabled"), "true");
  assert.equal(reply.getAttribute("hidden"), "true");
  assert.equal(reply.getAttribute("inert"), "");
  assert.equal(reply.getAttribute("tabindex"), "-1");
  assert.equal(document.documentElement.classList.contains("ios-imap-notes-header-mode"), true);
  assert.match(document.getElementById("ios-imap-notes-header-style").textContent, /display: none !important/);
  assert.match(document.getElementById("ios-imap-notes-header-style").textContent, /\[id\$="-messageDisplayAction-toolbarbutton"\]/);
  assert.match(document.getElementById("ios-imap-notes-header-style").textContent, /:not\(\[id="iosnotes_siliconvenice_net-messageDisplayAction-toolbarbutton"\]\)/);
  api.setNoteMode(1, true);
  api.setNoteMode(1, false);
  assert.equal(reply.getAttribute("tabindex"), "2");
  assert.equal(reply.hasAttribute("inert"), false);
  assert.equal(reply.hasAttribute("hidden"), false);
  assert.equal(star.getAttribute("aria-disabled"), "false");
  assert.equal(star.getAttribute("hidden"), "existing");
  assert.equal(document.getElementById("ios-imap-notes-header-style"), null);
  assert.equal(document.getElementById("ios-imap-notes-new-note-button"), null);
  api.setNoteMode(1, true);
  closer.close();
  assert.equal(reply.hasAttribute("inert"), false);
  assert.equal(reply.hasAttribute("hidden"), false);
  api.setNoteMode(1, true);
  experiment.onShutdown(false);
  assert.equal(reply.hasAttribute("inert"), false);
  assert.equal(invalidated, true);
});

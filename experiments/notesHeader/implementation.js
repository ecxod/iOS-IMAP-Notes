"use strict";

var notesHeader = class extends ExtensionCommon.ExtensionAPI {
  constructor(...args) {
    super(...args);
    this.documents = new Map();
    this.className = "ios-imap-notes-header-mode";
    this.styleId = "ios-imap-notes-header-style";
    this.actionIds = [
      "hdrReplyButton", "hdrReplyToSenderButton", "hdrSmartReplyButton",
      "hdrReplyAllButton", "hdrReplyListButton", "hdrForwardButton",
      "hdrArchiveButton", "hdrJunkButton", "starMessageButton",
    ];
  }

  getDocument(context, tabId) {
    const { nativeTab } = context.extension.tabManager.get(tabId);
    if (nativeTab instanceof Ci.nsIDOMWindow) return nativeTab.messageBrowser?.contentWindow?.document || null;
    if (nativeTab?.mode?.name === "mail3PaneTab") return nativeTab.chromeBrowser?.contentWindow?.messageBrowser?.contentWindow?.document || null;
    if (nativeTab?.mode?.name === "mailMessageTab") return nativeTab.chromeBrowser?.contentWindow?.document || null;
    return null;
  }

  restore(document) {
    const states = this.documents.get(document);
    if (states) {
      for (const [button, attributes] of states) {
        for (const [name, value] of Object.entries(attributes)) {
          if (value === null) button.removeAttribute(name);
          else button.setAttribute(name, value);
        }
      }
    }
    document.documentElement?.classList.remove(this.className);
    document.getElementById(this.styleId)?.remove();
    this.documents.delete(document);
  }

  setMode(context, tabId, enabled) {
    const document = this.getDocument(context, tabId);
    if (!document) return false;
    if (!enabled) {
      this.restore(document);
      return true;
    }
    let states = this.documents.get(document);
    if (!states) {
      states = new Map();
      this.documents.set(document, states);
    }
    if (!document.getElementById(this.styleId)) {
      const style = document.createElement("style");
      style.id = this.styleId;
      const ownButtonId = `${ExtensionCommon.makeWidgetId(context.extension.id)}-messageDisplayAction-toolbarbutton`;
      style.textContent = this.actionIds.map(id => `:root.${this.className} #${id}`).join(",\n") +
        `,\n:root.${this.className} #header-view-toolbar [id$="-messageDisplayAction-toolbarbutton"]:not([id="${ownButtonId}"])` +
        " { display: none !important; }";
      document.head.append(style);
    }
    for (const id of this.actionIds) {
      const button = document.getElementById(id);
      if (!button) continue;
      if (!states.has(button)) {
        const attrs = {};
        for (const name of ["hidden", "aria-disabled", "inert", "tabindex"]) {
          attrs[name] = button.hasAttribute(name) ? button.getAttribute(name) : null;
        }
        states.set(button, attrs);
      }
      button.setAttribute("aria-disabled", "true");
      button.setAttribute("hidden", "true");
      button.setAttribute("inert", "");
      button.setAttribute("tabindex", "-1");
    }
    document.documentElement.classList.add(this.className);
    return true;
  }

  cleanup() {
    for (const document of this.documents.keys()) this.restore(document);
  }

  getAPI(context) {
    context.callOnClose({ close: () => this.cleanup() });
    return { notesHeader: { setNoteMode: (tabId, enabled) => this.setMode(context, tabId, enabled) } };
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown) return;
    this.cleanup();
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }
};

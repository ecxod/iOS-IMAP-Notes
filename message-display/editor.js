(() => {
  if (globalThis.__iosImapNotesMessageEditorLoaded) {
    return;
  }
  globalThis.__iosImapNotesMessageEditorLoaded = true;

  let editorState = null;

  function getMessage(key, fallback) {
    return browser.i18n.getMessage(key) || fallback;
  }

  function createButton(label, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  function getSubject(surface, fallback) {
    const firstLine = surface.innerText
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(Boolean);
    return firstLine || fallback || getMessage("newNoteDefaultTitle", "New note");
  }

  function setBusy(isBusy, error = "") {
    if (!editorState) {
      return;
    }
    editorState.shell.dataset.busy = String(isBusy);
    editorState.surface.contentEditable = String(!isBusy);
    editorState.saveButton.disabled = isBusy;
    editorState.cancelButton.disabled = isBusy;
    editorState.statusLabel.textContent = isBusy
      ? getMessage("savingNote", "Saving note…")
      : getMessage("editingNote", "Editing Apple note");
    editorState.error.textContent = error;
  }

  function finishEditing({ restore = false } = {}) {
    if (!editorState) {
      return;
    }

    const { host, originalNodes, shell, surface } = editorState;
    const nodes = restore
      ? originalNodes.map(node => node.cloneNode(true))
      : [...surface.childNodes];
    shell.remove();
    host.replaceChildren(...nodes);
    document.body.classList.remove("ios-imap-notes-editing");
    editorState = null;
    browser.runtime.sendMessage({ command: "notes:editing-finished" });
  }

  async function save() {
    if (!editorState || editorState.shell.dataset.busy === "true") {
      return;
    }

    const copy = editorState.surface.cloneNode(true);
    for (const image of copy.querySelectorAll('img[data-ios-note-content-id]')) {
      const object = document.createElement("object");
      object.setAttribute("type", "application/x-apple-msg-attachment");
      object.setAttribute("data", `cid:${image.dataset.iosNoteContentId}`);
      image.replaceWith(object);
    }
    setBusy(true);
    const response = await browser.runtime.sendMessage({
      command: "notes:save",
      bodyHtml: copy.innerHTML,
      subject: getSubject(editorState.surface, editorState.originalSubject),
    });

    if (!response?.ok) {
      setBusy(false, response?.error || getMessage("saveFailed", "The note could not be saved."));
      return;
    }

    finishEditing();
  }

  function cancel() {
    finishEditing({ restore: true });
  }

  function showInlineImages(images) {
    const byContentId = new Map((images || []).map(image => [
      String(image.contentId || "").toLowerCase(),
      image,
    ]));
    const shown = new Set([...document.querySelectorAll(
      ".ios-imap-notes-inline-image[data-content-id]",
    )].map(figure => figure.dataset.contentId));

    function createPreview(preview, contentId) {
      const figure = document.createElement("figure");
      figure.className = "ios-imap-notes-inline-image";
      figure.dataset.contentId = contentId;
      const image = document.createElement("img");
      image.src = preview.dataUrl;
      image.alt = preview.name || "Image";
      image.referrerPolicy = "no-referrer";
      figure.append(image);
      shown.add(contentId);
      return figure;
    }

    for (const object of document.querySelectorAll(
      'object[type="application/x-apple-msg-attachment"][data^="cid:"]',
    )) {
      const contentId = String(object.getAttribute("data") || "")
        .slice(4).replace(/^<|>$/g, "").toLowerCase();
      const preview = byContentId.get(contentId);
      if (!preview?.dataUrl?.startsWith("data:image/")) {
        continue;
      }
      object.replaceWith(createPreview(preview, contentId));
    }

    const host = document.querySelector(".moz-text-html") || document.body;
    for (const [contentId, preview] of byContentId) {
      if (preview?.dataUrl?.startsWith("data:image/") && !shown.has(contentId)) {
        host.append(createPreview(preview, contentId));
      }
    }
  }

  function beginEditing(note) {
    if (editorState || !note?.isAppleNote) {
      return { ok: false, error: "The editor is already open." };
    }

    let imageContent = null;
    if (note.images?.length) {
      const parsed = new DOMParser().parseFromString(note.bodyHtml, "text/html");
      const allowed = new Set("div span p br b strong i em u s strike del blockquote ul ol li table thead tbody tfoot tr td th h1 h2 h3 h4 h5 h6 pre code a font figure figcaption hr object".split(" "));
      for (const element of parsed.body.querySelectorAll("*")) {
        if (!allowed.has(element.localName)) return { ok: false, error: "This note contains unsupported HTML and remains read-only." };
        for (const attribute of [...element.attributes]) {
          if (/^on/i.test(attribute.name) || ["src", "srcset", "background"].includes(attribute.name.toLowerCase()) ||
              (attribute.name.toLowerCase() === "style" && /url\s*\(|expression\s*\(|@import/i.test(attribute.value)) ||
              (attribute.name.toLowerCase() === "href" && !/^(https?:|mailto:|#)/i.test(attribute.value))) {
            return { ok: false, error: "This note contains unsupported HTML attributes and remains read-only." };
          }
        }
      }
      const images = new Map(note.images.map(image => [image.contentId, image]));
      for (const object of parsed.body.querySelectorAll("object")) {
        const value = object.getAttribute("data") || "";
        const id = value.toLowerCase().startsWith("cid:") ? value.slice(4).replace(/^<|>$/g, "").toLowerCase() : "";
        const image = images.get(id);
        if (object.getAttribute("type") !== "application/x-apple-msg-attachment" || !image || !image.dataUrl.startsWith("data:image/")) {
          return { ok: false, error: "An image could not be matched; the note remains read-only." };
        }
        const preview = parsed.createElement("img");
        preview.setAttribute("src", image.dataUrl);
        preview.setAttribute("alt", image.name);
        preview.dataset.iosNoteContentId = id;
        object.replaceWith(preview);
      }
      imageContent = [...parsed.body.childNodes];
    }

    const host = document.querySelector(".moz-text-html") || document.body;
    const originalNodes = [...host.childNodes]
      .map(node => node.cloneNode(true));
    const displayedNodes = [...host.childNodes];
    host.replaceChildren();
    document.body.classList.add("ios-imap-notes-editing");

    const shell = document.createElement("div");
    shell.id = "ios-imap-notes-editor-shell";
    shell.dataset.busy = "false";

    const status = document.createElement("div");
    status.id = "ios-imap-notes-editor-status";
    status.contentEditable = "false";

    const statusLabel = document.createElement("span");
    statusLabel.id = "ios-imap-notes-editor-status-label";
    statusLabel.textContent = getMessage("editingNote", "Editing Apple note");

    const error = document.createElement("span");
    error.id = "ios-imap-notes-editor-error";

    const cancelButton = createButton(getMessage("cancel", "Cancel"), cancel);
    const saveButton = createButton(getMessage("Save", "Save"), save);

    status.append(statusLabel, error, cancelButton, saveButton);

    const surface = document.createElement("div");
    surface.id = "ios-imap-notes-editor-surface";
    surface.contentEditable = "true";
    surface.spellcheck = true;
    surface.append(...(imageContent || displayedNodes));

    shell.append(status, surface);
    host.append(shell);

    editorState = {
      host,
      originalNodes,
      originalSubject: note.subject,
      shell,
      statusLabel,
      error,
      surface,
      cancelButton,
      saveButton,
    };

    surface.focus();
    browser.runtime.sendMessage({ command: "notes:editing-started" });
    return { ok: true };
  }

  browser.runtime.onMessage.addListener(message => {
    switch (message?.command) {
      case "notes:begin-edit":
        return Promise.resolve(beginEditing(message.note));
      case "notes:show-inline-images":
        showInlineImages(message.images);
        break;
      case "notes:save-request":
        save();
        break;
      case "notes:cancel-edit":
        cancel();
        break;
    }
  });

  document.addEventListener("keydown", event => {
    if (!editorState) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
  });

  browser.runtime.sendMessage({ command: "notes:display-ready" });
})();

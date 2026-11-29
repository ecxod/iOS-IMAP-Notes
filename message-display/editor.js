(() => {
  if (globalThis.__iosImapNotesMessageEditorLoaded) {
    return;
  }
  globalThis.__iosImapNotesMessageEditorLoaded = true;

  let editorState = null;

  function getMessage(key, fallback) {
    return browser.i18n.getMessage(key) || fallback;
  }

  function restoreEditorSelection(state) {
    state.surface.focus();
    if (state.selection && state.surface.contains(state.selection.commonAncestorContainer)) {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(state.selection);
    }
  }

  function runFormatting(command, value = null) {
    const state = editorState;
    if (!state || !state.sourcePanel.hidden || state.shell.dataset.busy === "true") return false;
    try {
      selectImage(null);
      restoreEditorSelection(state);
      const applied = document.execCommand(command, false, value);
      const selection = window.getSelection();
      if (selection.rangeCount && state.surface.contains(selection.anchorNode)) state.selection = selection.getRangeAt(0).cloneRange();
      if (!applied) state.error.textContent = getMessage("formatUnavailable", "This formatting action is unavailable here.");
      else state.error.textContent = "";
      return applied;
    } catch (error) { state.error.textContent = error.message; return false; }
  }

  function editLink() {
    const state = editorState;
    if (!state) return;
    state.linkPanel.hidden = false;
    state.linkInput.focus();
  }

  function insertLink() {
    const state = editorState;
    if (!state) return;
    const url = state.linkInput.value.trim();
    if (!/^(https?:\/\/|mailto:)/i.test(url)) {
      state.error.textContent = getMessage("formatLinkInvalid", "Enter an https, http or mailto link.");
      return;
    }
    if (runFormatting("createLink", url)) { state.linkPanel.hidden = true; state.linkInput.value = ""; }
  }

  function insertTable() {
    const state = editorState;
    if (!state) return;
    state.tablePanel.hidden = false;
    state.tableRows.focus();
  }

  function applyTable() {
    const state = editorState;
    if (!state) return;
    const rows = Number(state.tableRows.value);
    const columns = Number(state.tableColumns.value);
    if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows < 1 || rows > 20 || columns < 1 || columns > 20) {
      state.error.textContent = getMessage("formatTableInvalid", "Choose between 1 and 20 rows and columns.");
      return;
    }
    const row = `<tr>${"<td><br></td>".repeat(columns)}</tr>`;
    if (runFormatting("insertHTML", `<table><tbody>${row.repeat(rows)}</tbody></table><p><br></p>`)) state.tablePanel.hidden = true;
  }

  function enterSourceView() {
    const state = editorState;
    if (!state || !state.sourcePanel.hidden) return;
    const copy = state.surface.cloneNode(true);
    state.sourceImages = new Map();
    for (const image of copy.querySelectorAll("img[data-ios-note-content-id]")) {
      const id = image.dataset.iosNoteContentId;
      if (state.sourceImages.has(id)) { state.error.textContent = getMessage("formatSourceInvalid", "The HTML contains unsupported content or image references."); return; }
      image.classList.remove("ios-notes-image-selected");
      state.sourceImages.set(id, image.cloneNode(true));
      const object = document.createElement("object");
      object.setAttribute("type", "application/x-apple-msg-attachment");
      object.setAttribute("data", `cid:${id}`);
      image.replaceWith(object);
    }
    selectImage(null);
    state.sourceInput.value = copy.innerHTML;
    state.sourcePanel.hidden = false;
    state.surface.hidden = true;
    for (const control of state.formatControls) control.disabled = control.id !== "ios-notes-format-source";
    state.sourceInput.focus();
  }

  function applySourceView() {
    const state = editorState;
    if (!state || state.sourcePanel.hidden) return true;
    const parsed = new DOMParser().parseFromString(state.sourceInput.value, "text/html");
    if (parsed.head.children.length) {
      state.error.textContent = getMessage("formatSourceInvalid", "The HTML contains unsupported content or image references.");
      return false;
    }
    const allowed = new Set("div span p br b strong i em u s strike del blockquote ul ol li table thead tbody tfoot tr td th h1 h2 h3 h4 h5 h6 pre code a font figure figcaption hr object".split(" "));
    const seen = new Set();
    for (const element of parsed.body.querySelectorAll("*")) {
      if (!allowed.has(element.localName)) { state.error.textContent = getMessage("formatSourceInvalid", "The HTML contains unsupported content or image references."); return false; }
      for (const attr of [...element.attributes]) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on") || ["src", "srcset", "background"].includes(name) ||
            (name === "style" && /url\s*\(|expression\s*\(|@import/i.test(attr.value)) ||
            (name === "href" && !/^(https?:|mailto:|#)/i.test(attr.value))) {
          state.error.textContent = getMessage("formatSourceInvalid", "The HTML contains unsupported content or image references."); return false;
        }
      }
      if (element.localName === "object") {
        const data = element.getAttribute("data") || "";
        const id = data.toLowerCase().startsWith("cid:") ? data.slice(4).replace(/^<|>$/g, "").toLowerCase() : "";
        const image = state.sourceImages.get(id);
        if (element.getAttribute("type") !== "application/x-apple-msg-attachment" || !image || seen.has(id)) {
          state.error.textContent = getMessage("formatSourceInvalid", "The HTML contains unsupported content or image references."); return false;
        }
        seen.add(id);
        element.replaceWith(document.importNode(image, true));
      }
    }
    state.surface.replaceChildren(...[...parsed.body.childNodes].map(node => document.importNode(node, true)));
    state.selection = null;
    state.sourcePanel.hidden = true;
    state.surface.hidden = false;
    for (const control of state.formatControls) control.disabled = false;
    state.error.textContent = "";
    state.surface.focus();
    return true;
  }

  function toggleFullscreen() {
    const state = editorState;
    if (!state) return;
    if (document.fullscreenElement === state.shell) {
      document.exitFullscreen().catch(error => { state.error.textContent = error.message; });
    } else if (state.shell.requestFullscreen) {
      state.shell.requestFullscreen().catch(() => state.shell.classList.toggle("ios-notes-expanded"));
    } else {
      state.shell.classList.toggle("ios-notes-expanded");
    }
  }

  function insertMarkdown() {
    const state = editorState;
    if (!state || !globalThis.iosNotesMarkdown) return;
    try {
      const parsed = new DOMParser().parseFromString(globalThis.iosNotesMarkdown.convert(state.markdownInput.value), "text/html");
      for (const link of parsed.querySelectorAll("a[href]")) {
        if (!/^(https?:|mailto:|#)/i.test(link.getAttribute("href") || "")) link.removeAttribute("href");
      }
      const selection = window.getSelection();
      state.surface.focus();
      if (state.selection && state.surface.contains(state.selection.commonAncestorContainer)) {
        const range = state.selection;
        range.deleteContents();
        const fragment = document.createDocumentFragment();
        while (parsed.body.firstChild) {
          fragment.append(document.importNode(parsed.body.firstChild, true));
          parsed.body.firstChild.remove();
        }
        const last = fragment.lastChild;
        range.insertNode(fragment);
        if (last) { range.setStartAfter(last); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); }
      } else {
        for (const node of [...parsed.body.childNodes]) state.surface.append(document.importNode(node, true));
      }
      state.markdownPanel.hidden = true;
      state.markdownInput.value = "";
      state.error.textContent = "";
    } catch (error) { state.error.textContent = error.message; }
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
    editorState.addImage.disabled = isBusy;
    editorState.markdownButton.disabled = isBusy;
    for (const control of editorState.formatControls) control.disabled = isBusy || (!editorState.sourcePanel.hidden && control.id !== "ios-notes-format-source");
    editorState.imageWidth.disabled = isBusy || !editorState.selectedImage?.isConnected;
    editorState.imageHeight.disabled = isBusy || !editorState.selectedImage?.isConnected;
    editorState.imageScale.disabled = isBusy || !editorState.selectedImage?.isConnected;
    for (const button of editorState.imageButtons) button.disabled = isBusy || !editorState.selectedImage?.isConnected;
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
    if (!editorState || editorState.shell.dataset.busy === "true" || editorState.imageOperation) {
      return;
    }

    if (!applySourceView()) return;

    const copy = editorState.surface.cloneNode(true);
    const imageIds = new Set();
    for (const image of copy.querySelectorAll('img[data-ios-note-content-id]')) {
      imageIds.add(image.dataset.iosNoteContentId);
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
      imageEdits: [...editorState.imageEdits.values()].filter(edit => imageIds.has(edit.contentId)),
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

  function selectImage(image) {
    if (!editorState) return;
    editorState.selectedImage?.classList.remove("ios-notes-image-selected");
    editorState.selectedImage = image;
    image?.classList.add("ios-notes-image-selected");
    for (const button of editorState.imageButtons) button.disabled = !image;
    const state = editorState;
    state.imagePanel.hidden = !image;
    state.imageWidth.disabled = !image;
    state.imageHeight.disabled = !image;
    state.imageScale.disabled = !image;
    state.imageWidth.value = image?.naturalWidth || "";
    state.imageHeight.value = image?.naturalHeight || "";
    if (image) positionImagePanel(state, image);
    if (image && !image.complete) image.addEventListener("load", () => {
      if (editorState === state && state.selectedImage === image) {
        state.imageWidth.value = image.naturalWidth;
        state.imageHeight.value = image.naturalHeight;
      }
    }, { once: true });
  }

  function positionImagePanel(state, image) {
    const rect = image.getBoundingClientRect();
    const panel = state.imagePanel;
    const margin = 8;
    const panelWidth = panel.offsetWidth;
    const panelHeight = panel.offsetHeight;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - panelWidth - margin));
    const below = rect.bottom + margin;
    const top = below + panelHeight <= window.innerHeight - margin
      ? below : Math.max(margin, rect.top - panelHeight - margin);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  function removeSelectedImage() {
    const state = editorState;
    const image = state?.selectedImage;
    if (!image?.isConnected || state.imageOperation || state.shell.dataset.busy === "true") return;
    const range = document.createRange();
    range.setStartBefore(image);
    range.collapse(true);
    state.imageEdits.delete(image.dataset.iosNoteContentId);
    image.remove();
    selectImage(null);
    state.surface.focus();
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function readImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(png|jpeg|gif|webp)$/.test(file.type) || file.size > 6 * 1024 * 1024) {
        reject(new Error(getMessage("imageInvalid", "Choose a PNG, JPEG, GIF or WebP image up to 6 MB.")));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  function makeImage(contentId, dataUrl, name) {
    const image = document.createElement("img");
    image.src = dataUrl;
    image.alt = name || "Image";
    image.dataset.iosNoteContentId = contentId;
    image.draggable = false;
    return image;
  }

  async function chooseImage() {
    if (!editorState) return;
    const state = editorState;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/gif,image/webp";
    input.addEventListener("change", async () => {
      if (!input.files?.length || editorState !== state) return;
      try {
        const file = input.files[0];
        const dataUrl = await readImage(file);
        if (editorState !== state) return;
        const randomId = [...crypto.getRandomValues(new Uint8Array(16))]
          .map(byte => byte.toString(16).padStart(2, "0")).join("");
        const id = `${randomId}@mobilenotes.apple.com`;
        const image = makeImage(id, dataUrl, file.name);
        state.surface.focus();
        const selection = window.getSelection();
        if (state.selection && state.surface.contains(state.selection.commonAncestorContainer)) {
          selection.removeAllRanges();
          selection.addRange(state.selection);
          state.selection.deleteContents();
          state.selection.insertNode(image);
          state.selection.setStartAfter(image);
          state.selection.collapse(true);
          selection.removeAllRanges();
          selection.addRange(state.selection);
        } else {
          state.surface.append(image);
        }
        state.imageEdits.set(id, { contentId: id, dataUrl, filename: file.name });
        selectImage(image);
        state.error.textContent = "";
      } catch (error) { state.error.textContent = error.message; }
    }, { once: true });
    input.click();
  }

  async function transformImage(mode) {
    const state = editorState;
    const image = state?.selectedImage;
    if (!image || state.imageOperation) return;
    state.imageOperation = true;
    try {
      if (image.src.startsWith("data:image/gif")) throw new Error(getMessage("imageGifTransform", "GIF images cannot be changed without losing animation. Remove it and insert a different image."));
      await image.decode();
      if (editorState !== state || state.selectedImage !== image || !image.isConnected) return;
      if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40000000) throw new Error(getMessage("imageTooLarge", "The image dimensions are too large."));
      const canvas = document.createElement("canvas");
      const scale = Number(state.imageScale.value);
      const scaled = mode === "scale" ? globalThis.iosNotesImageScale.dimensions(image.naturalWidth, image.naturalHeight, scale) : null;
      if (mode === "scale" && !scaled) throw new Error(getMessage("imageScaleInvalid", "Enter a percentage greater than 0 and up to 1000."));
      const width = mode === "rotate" ? image.naturalHeight : mode === "scale" ? scaled.width : Number(state.imageWidth.value);
      const height = mode === "rotate" ? image.naturalWidth : mode === "scale" ? scaled.height : Number(state.imageHeight.value);
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 40000000) throw new Error(getMessage("imageDimensionsInvalid", "Choose dimensions from 1 to 8192 pixels, up to 40 megapixels."));
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (mode === "rotate") {
        context.translate(width / 2, height / 2);
        context.rotate(Math.PI / 2);
        context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
      } else {
        context.drawImage(image, 0, 0, width, height);
      }
      const dataUrl = canvas.toDataURL("image/png");
      if (dataUrl.length > Math.ceil(6 * 1024 * 1024 / 3) * 4 + 32) throw new Error(getMessage("imageTooLarge", "The image is too large."));
      image.src = dataUrl;
      state.imageWidth.value = width;
      state.imageHeight.value = height;
      const id = image.dataset.iosNoteContentId;
      state.imageEdits.set(id, { contentId: id, dataUrl, filename: "image.png" });
      state.error.textContent = "";
    } catch (error) { state.error.textContent = error.message; }
    finally { state.imageOperation = false; }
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

    const markdownButton = createButton(getMessage("markdownOpen", "Insert Markdown"), () => {
      if (!editorState || !editorState.sourcePanel.hidden) return;
      editorState.markdownPanel.hidden = false;
      editorState.markdownInput.focus();
    });
    markdownButton.id = "ios-notes-markdown-open";
    const rotate = createButton(getMessage("imageRotate", "Rotate"), () => transformImage("rotate"));
    const resize = createButton(getMessage("imageResize", "Resize image"), () => transformImage("resize"));
    const stretch = createButton(getMessage("imageScale", "Scale"), () => transformImage("scale"));
    const imageScale = document.createElement("input");
    imageScale.id = "ios-notes-image-scale";
    imageScale.type = "number";
    imageScale.min = "1";
    imageScale.max = "1000";
    imageScale.value = "100";
    imageScale.disabled = true;
    const scaleLabel = document.createElement("label");
    scaleLabel.htmlFor = imageScale.id;
    scaleLabel.textContent = getMessage("imageScalePercent", "Scale (%)");
    const imageWidth = document.createElement("input");
    const imageHeight = document.createElement("input");
    for (const input of [imageWidth, imageHeight]) {
      input.type = "number";
      input.min = "1";
      input.max = "8192";
      input.disabled = true;
    }
    imageWidth.id = "ios-notes-image-width";
    imageHeight.id = "ios-notes-image-height";
    imageWidth.setAttribute("aria-label", getMessage("imageWidth", "Width in pixels"));
    imageHeight.setAttribute("aria-label", getMessage("imageHeight", "Height in pixels"));
    imageWidth.placeholder = getMessage("imageWidth", "Width in pixels");
    imageHeight.placeholder = getMessage("imageHeight", "Height in pixels");
    const widthLabel = document.createElement("label");
    widthLabel.htmlFor = imageWidth.id;
    widthLabel.textContent = getMessage("imageWidth", "Width (px)");
    const heightLabel = document.createElement("label");
    heightLabel.htmlFor = imageHeight.id;
    heightLabel.textContent = getMessage("imageHeight", "Height (px)");
    rotate.id = "ios-notes-image-rotate";
    resize.id = "ios-notes-image-resize";
    stretch.id = "ios-notes-image-scale-button";
    const imageButtons = [rotate, resize, stretch];
    imageButtons.forEach(button => { button.disabled = true; });

    status.append(statusLabel, error, markdownButton, cancelButton, saveButton);

    const { toolbar: formatToolbar, controls: formatControls } = globalThis.iosNotesFormatToolbar.create(document, getMessage, runFormatting, {
      link: editLink,
      image: chooseImage,
      table: insertTable,
      source: () => { if (editorState?.sourcePanel.hidden) enterSourceView(); else applySourceView(); },
      fullscreen: toggleFullscreen,
    });
    const addImage = formatToolbar.querySelector("#ios-notes-format-image");

    function panel(id) {
      const element = document.createElement("div");
      element.id = id;
      element.className = "ios-notes-editor-panel";
      element.hidden = true;
      return element;
    }
    const linkPanel = panel("ios-notes-link-panel");
    const linkInput = document.createElement("input");
    linkInput.id = "ios-notes-link-url";
    linkInput.type = "url";
    linkInput.placeholder = "https://";
    linkInput.setAttribute("aria-label", getMessage("formatLinkUrl", "Link URL"));
    const linkSubmit = createButton(getMessage("formatLinkInsert", "Insert link"), insertLink);
    linkSubmit.id = "ios-notes-link-submit";
    const linkCancel = createButton(getMessage("cancel", "Cancel"), () => { linkPanel.hidden = true; restoreEditorSelection(editorState); });
    linkCancel.id = "ios-notes-link-cancel";
    linkPanel.append(linkInput, linkSubmit, linkCancel);

    const tablePanel = panel("ios-notes-table-panel");
    const tableRows = document.createElement("input");
    const tableColumns = document.createElement("input");
    tableRows.id = "ios-notes-table-rows";
    tableColumns.id = "ios-notes-table-columns";
    for (const input of [tableRows, tableColumns]) { input.type = "number"; input.min = "1"; input.max = "20"; input.value = "2"; }
    const rowsLabel = document.createElement("label");
    rowsLabel.htmlFor = tableRows.id;
    rowsLabel.textContent = getMessage("formatRows", "Rows");
    const columnsLabel = document.createElement("label");
    columnsLabel.htmlFor = tableColumns.id;
    columnsLabel.textContent = getMessage("formatColumns", "Columns");
    const tableSubmit = createButton(getMessage("formatTableInsert", "Insert table"), applyTable);
    tableSubmit.id = "ios-notes-table-submit";
    const tableCancel = createButton(getMessage("cancel", "Cancel"), () => { tablePanel.hidden = true; restoreEditorSelection(editorState); });
    tableCancel.id = "ios-notes-table-cancel";
    tablePanel.append(rowsLabel, tableRows, columnsLabel, tableColumns, tableSubmit, tableCancel);

    const sourcePanel = panel("ios-notes-source-panel");
    const sourceInput = document.createElement("textarea");
    sourceInput.id = "ios-notes-source-input";
    sourceInput.setAttribute("aria-label", getMessage("formatSource", "HTML source"));
    const sourceApply = createButton(getMessage("formatSourceApply", "Apply HTML"), applySourceView);
    sourceApply.id = "ios-notes-source-apply";
    const sourceCancel = createButton(getMessage("cancel", "Cancel"), () => {
      sourcePanel.hidden = true;
      surface.hidden = false;
      for (const control of formatControls) control.disabled = false;
      error.textContent = "";
      surface.focus();
    });
    sourceCancel.id = "ios-notes-source-cancel";
    sourcePanel.append(sourceInput, sourceApply, sourceCancel);

    const imagePanel = document.createElement("div");
    imagePanel.id = "ios-notes-image-panel";
    imagePanel.hidden = true;
    imagePanel.setAttribute("role", "dialog");
    imagePanel.setAttribute("aria-label", getMessage("imageTools", "Image tools"));
    const imagePanelTitle = document.createElement("strong");
    imagePanelTitle.textContent = getMessage("imageTools", "Image tools");
    const imagePanelClose = createButton(getMessage("Close", "Close"), () => {
      selectImage(null);
      surface.focus();
    });
    imagePanelClose.id = "ios-notes-image-panel-close";
    imagePanel.append(imagePanelTitle, imagePanelClose, rotate, widthLabel, imageWidth, heightLabel, imageHeight, resize, scaleLabel, imageScale, stretch);

    const markdownPanel = document.createElement("div");
    markdownPanel.id = "ios-notes-markdown-panel";
    markdownPanel.hidden = true;
    const markdownInput = document.createElement("textarea");
    markdownInput.id = "ios-notes-markdown-input";
    markdownInput.setAttribute("aria-label", getMessage("markdownInput", "Markdown text"));
    markdownInput.placeholder = getMessage("markdownInput", "Markdown text");
    const markdownInsert = createButton(getMessage("markdownInsert", "Insert formatted text"), insertMarkdown);
    markdownInsert.id = "ios-notes-markdown-insert";
    const markdownCancel = createButton(getMessage("cancel", "Cancel"), () => { markdownPanel.hidden = true; surface.focus(); });
    markdownCancel.id = "ios-notes-markdown-cancel";
    markdownPanel.append(markdownInput, markdownInsert, markdownCancel);

    const surface = document.createElement("div");
    surface.id = "ios-imap-notes-editor-surface";
    surface.contentEditable = "true";
    surface.spellcheck = true;
    surface.append(...(imageContent || displayedNodes));

    shell.append(status, formatToolbar, linkPanel, tablePanel, markdownPanel, sourcePanel, surface, imagePanel);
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
      imageButtons,
      addImage,
      formatControls,
      linkPanel,
      linkInput,
      tablePanel,
      tableRows,
      tableColumns,
      sourcePanel,
      sourceInput,
      markdownButton,
      markdownPanel,
      markdownInput,
      imageWidth,
      imageHeight,
      imageScale,
      imagePanel,
      selectedImage: null,
      imageEdits: new Map(),
      selection: null,
    };

    surface.addEventListener("click", event => {
      const image = event.target.closest?.("img[data-ios-note-content-id]");
      selectImage(image && surface.contains(image) ? image : null);
      if (image) surface.focus();
    });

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
    const target = event.target;
    const inSurface = target === editorState.surface || editorState.surface.contains(target);
    const inPanel = editorState.imagePanel.contains(target);
    const isInput = /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || "");
    if ((event.key === "Delete" || event.key === "Backspace") && !event.ctrlKey && !event.metaKey && !event.altKey &&
        editorState.selectedImage?.isConnected && (inSurface || (inPanel && !isInput))) {
      event.preventDefault();
      removeSelectedImage();
    } else if (event.key === "Escape" && (document.fullscreenElement === editorState.shell || editorState.shell.classList.contains("ios-notes-expanded"))) {
      event.preventDefault();
      if (document.fullscreenElement === editorState.shell) document.exitFullscreen().catch(() => {});
      else editorState.shell.classList.remove("ios-notes-expanded");
    } else if (event.key === "Escape" && !editorState.sourcePanel.hidden) {
      event.preventDefault();
      document.getElementById("ios-notes-source-cancel").click();
    } else if (event.key === "Escape" && !editorState.linkPanel.hidden) {
      event.preventDefault();
      document.getElementById("ios-notes-link-cancel").click();
    } else if (event.key === "Escape" && !editorState.tablePanel.hidden) {
      event.preventDefault();
      document.getElementById("ios-notes-table-cancel").click();
    } else if (event.key === "Escape" && !editorState.imagePanel.hidden) {
      event.preventDefault();
      selectImage(null);
      editorState.surface.focus();
    } else if (event.key === "Escape" && !editorState.markdownPanel.hidden) {
      event.preventDefault();
      editorState.markdownPanel.hidden = true;
      editorState.surface.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    } else if (inSurface && editorState.selectedImage && (event.key.startsWith("Arrow") || (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey))) {
      selectImage(null);
    }
  });

  document.addEventListener("selectionchange", () => {
    if (!editorState) return;
    const selection = window.getSelection();
    if (selection.rangeCount && editorState.surface.contains(selection.anchorNode)) {
      editorState.selection = selection.getRangeAt(0).cloneRange();
    }
  });

  document.addEventListener("scroll", () => {
    const state = editorState;
    if (state?.selectedImage?.isConnected && !state.imagePanel.hidden) positionImagePanel(state, state.selectedImage);
  }, true);

  window.addEventListener("resize", () => {
    const state = editorState;
    if (state?.selectedImage?.isConnected && !state.imagePanel.hidden) positionImagePanel(state, state.selectedImage);
  });

  browser.runtime.sendMessage({ command: "notes:display-ready" });
})();

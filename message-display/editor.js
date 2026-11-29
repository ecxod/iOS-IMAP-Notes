(() => {
  if (globalThis.__iosImapNotesMessageEditorLoaded) {
    return;
  }
  globalThis.__iosImapNotesMessageEditorLoaded = true;

  let editorState = null;

  function getMessage(key, fallback) {
    return browser.i18n.getMessage(key) || fallback;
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

    const addImage = createButton(getMessage("imageAdd", "Insert image"), chooseImage);
    const markdownButton = createButton(getMessage("markdownOpen", "Insert Markdown"), () => {
      if (!editorState) return;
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
    addImage.id = "ios-notes-image-add";
    rotate.id = "ios-notes-image-rotate";
    resize.id = "ios-notes-image-resize";
    stretch.id = "ios-notes-image-scale-button";
    const imageButtons = [rotate, resize, stretch];
    imageButtons.forEach(button => { button.disabled = true; });

    status.append(statusLabel, error, markdownButton, addImage, cancelButton, saveButton);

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

    shell.append(status, markdownPanel, surface, imagePanel);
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

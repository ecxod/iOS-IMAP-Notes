const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

export function applyImageEdits(originalImages, imageIds, edits) {
  if (!Array.isArray(imageIds) || !Array.isArray(edits) || new Set(imageIds).size !== imageIds.length) {
    throw new Error("Invalid or duplicate image references.");
  }
  const images = new Map(originalImages.map(image => [image.contentId, image]));
  const editedIds = new Set();
  for (const edit of edits) {
    const id = String(edit.contentId || "");
    if ((!images.has(id) && !/^[a-z0-9._-]+@mobilenotes\.apple\.com$/i.test(id)) || editedIds.has(id) || !imageIds.includes(id)) {
      throw new Error("Invalid edited image identifier.");
    }
    const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/]*={0,2})$/i.exec(edit.dataUrl || "");
    if (!match || match[2].length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) throw new Error("Invalid or oversized image.");
    let binary;
    try { binary = atob(match[2]); } catch { throw new Error("Invalid image data."); }
    const data = Uint8Array.from(binary, char => char.charCodeAt(0));
    const type = match[1].toLowerCase();
    const signature = type === "image/png" ? [137,80,78,71,13,10,26,10] : type === "image/jpeg" ? [255,216,255] : type === "image/gif" ? [71,73,70,56] : [82,73,70,70];
    if (!signature.every((byte, index) => data[index] === byte) ||
        (type === "image/webp" && String.fromCharCode(...data.slice(8, 12)) !== "WEBP")) throw new Error("Image contents do not match their format.");
    images.set(id, { contentId: id, contentType: type, filename: String(edit.filename || "image").slice(0, 200), data });
    editedIds.add(id);
  }
  const result = imageIds.map(id => {
    const image = images.get(id);
    if (!image) throw new Error("An image is missing; the original note was not changed.");
    return image;
  });
  if (result.reduce((sum, image) => sum + image.data.length, 0) > MAX_IMAGE_BYTES) throw new Error("Images exceed the 6 MB limit.");
  return result;
}

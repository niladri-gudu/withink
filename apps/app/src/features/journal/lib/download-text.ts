/**
 * Save a string as a file through a transient object URL. Used for the
 * single-page Markdown export; nothing is uploaded and no plaintext leaves the
 * device.
 */
export function downloadTextFile(
  filename: string,
  contents: string,
  mime = "text/plain;charset=utf-8",
): void {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Give the download a tick to start before releasing the blob.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

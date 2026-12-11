/**
 * Copy plain text to the clipboard, returning whether it succeeded.
 *
 * `navigator.clipboard` is unavailable on insecure origins and can reject when
 * the document is not focused or permission is denied; the hidden-textarea
 * `execCommand` path covers those cases. Callers surface a manual-copy hint
 * when this returns false — never a silent failure.
 */
export async function copyPlainText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path.
    }
  }

  if (typeof document === "undefined") return false;

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "-9999px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

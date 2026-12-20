/** Save a Blob or text as a file in the browser. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(text: string, fileName: string, type = 'text/plain'): void {
  downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), fileName);
}

/** A file-name-safe stem from a design or figure name. */
export function fileStem(name: string, fallback = 'rocket'): string {
  return name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || fallback;
}

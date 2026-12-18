// Keep disposable thumbnails separate from editor recovery and preference storage.
export function thumbnail(id: string, image?: string | null): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('loom-paper-covers', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('covers');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('covers', image === undefined ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('covers');
      const request =
        image === undefined
          ? store.get(id)
          : image === null
            ? store.delete(id)
            : store.put(image, id);
      transaction.oncomplete = () => resolve(image === undefined ? request.result : undefined);
      transaction.onabort = () => reject(transaction.error);
      db.close();
    };
  });
}

export function cacheCover(id: string, page: HTMLCanvasElement) {
  try {
    const cover = document.createElement('canvas');
    const scale = Math.min(320 / page.width, 440 / page.height);
    cover.width = Math.max(1, Math.round(page.width * scale));
    cover.height = Math.max(1, Math.round(page.height * scale));
    const context = cover.getContext('2d');
    if (!context) return;
    context.drawImage(page, 0, 0, cover.width, cover.height);
    void thumbnail(id, cover.toDataURL('image/webp', 0.88)).catch(() => {});
  } catch {
    // Storage and canvas limits should never interrupt PDF viewing.
  }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);

    // ── Share Target: receive files from Android share sheet ──────────────────
    if (event.request.method === 'POST' && url.pathname === '/share-target') {
        event.respondWith((async () => {
            const formData = await event.request.formData();
            const files = formData.getAll('file');

            if (files.length > 0) {
                const cache = await caches.open('hc-share-queue');
                // Clear any previous pending shares first
                const oldKeys = await cache.keys();
                await Promise.all(oldKeys.map(k => cache.delete(k)));
                // Store each file; encode filename in the cache key
                for (const file of files) {
                    const safeName = encodeURIComponent(file.name || 'shared-file');
                    await cache.put(
                        `/hc-share-queue/${safeName}`,
                        new Response(file, {
                            headers: { 'Content-Type': file.type || 'application/octet-stream' }
                        })
                    );
                }
            }

            // Redirect back to the app; the page picks up the queued files
            return Response.redirect('/?share=1', 303);
        })());
        return;
    }

    // ── Keep upload requests alive in the background ──────────────────────────
    if (url.pathname.startsWith('/api/upload')) {
        event.respondWith(
            fetch(event.request).catch(() => new Response('Upload continuing in background'))
        );
    }
});

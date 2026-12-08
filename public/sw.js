// CampuSaya Service Worker for Web Push Notifications & Background Alerts
const CACHE_NAME = 'campusaya-push-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Handle incoming Web Push payload (if Web Push protocol is invoked)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'CampuSaya Notification',
    body: 'You have a new update in CampuSaya.',
    type: 'incident',
  };

  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload.body = event.data.text();
    }
  }

  const options = {
    body: payload.body,
    icon: '/campusaya_logo.jpg',
    badge: '/campusaya_logo.jpg',
    vibrate: [250, 100, 250, 100, 250],
    data: {
      url: payload.url || '/',
      type: payload.type,
      incidentId: payload.incidentId,
      trackingCode: payload.trackingCode,
      conversationId: payload.conversationId,
    },
    actions: [
      { action: 'open', title: 'Open in Portal' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
    requireInteraction: payload.type === 'incident' || payload.priority === 'urgent' || payload.priority === 'critical',
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// Handle Notification Clicks
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // Focus existing tab if open
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          // Send internal event to client to navigate to incident or message
          if (client.postMessage && event.notification.data) {
            client.postMessage({
              type: 'CAMPUSAYA_NOTIFICATION_CLICKED',
              data: event.notification.data,
            });
          }
          return client.focus();
        }
      }
      // If no tab is open, open a new window
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

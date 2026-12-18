/*
 * Ultimate R&D service worker add-on, loaded by the generated service worker (importScripts).
 *
 * When a notification is tapped ("Research finished"), focus the app if it is already open and
 * ask it to show the notification's page; otherwise open the app on that page. The page is an
 * in-app hash path such as "/doc/abc", stored in notification.data.url.
 */
(function () {
  var NAVIGATE = 'urnd:navigate';

  function inAppPath(value) {
    return typeof value === 'string' && value.length < 2048 && /^\/(?!\/)/.test(value) && !/[\s\\]/.test(value) ? value : null;
  }

  self.addEventListener('notificationclick', function (event) {
    var notification = event.notification;
    notification.close();
    var path = inAppPath(notification.data && notification.data.url);
    var scope = self.registration.scope;

    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (all) {
        var mine = all.filter(function (c) {
          return c.url.indexOf(scope) === 0;
        });
        var client =
          mine.find(function (c) {
            return c.focused;
          }) ||
          mine.find(function (c) {
            return c.visibilityState === 'visible';
          }) ||
          mine[0];
        if (client) {
          return Promise.resolve(client.focus ? client.focus() : client)
            .catch(function () {
              return client;
            })
            .then(function () {
              if (path) client.postMessage({ type: NAVIGATE, url: path });
            });
        }
        if (self.clients.openWindow) return self.clients.openWindow(path ? scope + '#' + path : scope);
        return undefined;
      }),
    );
  });
})();

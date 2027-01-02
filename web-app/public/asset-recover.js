// Auto-recover from stale hashed asset cache on Web PWA (skipped inside chrome-extension://)
(function () {
  if (typeof window === "undefined" || window.location.protocol === "chrome-extension:") return;
  var key = "scientifica_asset_recover";
  window.addEventListener(
    "error",
    function (e) {
      var target = e && e.target;
      if (
        target &&
        (target.tagName === "SCRIPT" || target.tagName === "LINK") &&
        /\/assets\//.test(target.src || target.href || "")
      ) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) return;
        try {
          if (sessionStorage.getItem(key)) return;
          sessionStorage.setItem(key, "1");
        } catch (_) {}
        if ("caches" in window) {
          caches
            .keys()
            .then(function (ks) {
              return Promise.all(ks.map(function (k) { return caches.delete(k); }));
            })
            .finally(function () {
              location.reload();
            });
        } else {
          location.reload();
        }
      }
    },
    true
  );
})();

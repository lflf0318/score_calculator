/* ==========================================================================
 * 오프라인 실행용 서비스 워커
 * 파일이나 상수(app.js 등)를 수정한 뒤에는 CACHE_VERSION 값을 올려 주세요.
 * 예: "score-calc-v1.0.0" -> "score-calc-v1.0.1"
 * ========================================================================== */
const CACHE_VERSION = "score-calc-v1.0.0";

const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // sw.js 자체 요청은 캐시하지 않고 네트워크에서 직접 조회
  if (url.pathname.endsWith("/sw.js")) return;

  // 페이지 내비게이션: 캐시 우선, 미스 시 index.html 폴백
  // (정적 리소스 확장자를 브라우저 주소창으로 직접 연 경우는 제외)
  const isStaticAssetPath = /\.(?:js|css|json|svg|png|ico|md|webmanifest)$/i.test(url.pathname);
  if (request.mode === "navigate" && !isStaticAssetPath) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return caches.match("./index.html", { ignoreSearch: true }).then((fallback) => {
          if (fallback) return fallback;
          return fetch(request).then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put("./index.html", copy));
            }
            return response;
          });
        });
      })
    );
    return;
  }

  // 정적 앱 셸 자산: 캐시 우선, 미스 시 네트워크 요청 후 캐시 저장
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// Cache only the application shell. Educational media, credentials,
// private files and third-party requests always bypass Cache Storage.
const CACHE_NAME = 'bigminds-shell-v8';
const paths = [
  '', 'index.html', 'mentorship.html', 'module.html', 'explore.html', 'quiz.html',
  'progress.html', 'service-project.html', 'styles.css', 'learning.css',
  'favicon.svg', 'manifest.json', ...['currencyHelper','layout','mentorshipData',
    'learningStudent','moduleApp','app','canvas',
    'pathwaysData','plannerData','firebaseConfig','firebaseSync','planner',
    'surveysAndBadges'].map(name => 'js/' + name + '.js')
];
const urls = new Set(paths.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE_NAME).then(cache => cache.addAll([...urls])).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME &&
    /^bigminds-(cache|shell)-/.test(key)).map(key => caches.delete(key)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization') || request.headers.has('Range')) return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') url.search = '';
  if (!urls.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok && !response.redirected && !/no-store|private/i.test(response.headers.get('cache-control') || '')) {
        await cache.put(url.href, response.clone());
      }
      return response;
    } catch (error) {
      const offline = await cache.match(url.href);
      if (offline) return offline;
      throw error;
    }
  })());
});

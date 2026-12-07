/// <reference lib="webworker" />
// Taska's service worker. It makes Taska installable, keeps the page itself (scripts, styles, icons) so it opens fast
// and opens at all while the server restarts, and is where the phone's notifications arrive. Data goes to the network
// as usual (the page keeps its own copy of each project), except a big web page document's text: each version of it
// never changes, so it is kept here and opens without the network (T899).

declare const self: ServiceWorkerGlobalScope

/** this build's files, written in when it is built: the page's own, and those it loads only when needed (Mermaid) */
declare const TASKA_SHELL: string[]
declare const TASKA_LAZY: string[]

const CACHE = 'taska-shell-v2'
const SHELL = TASKA_SHELL.map((u) => '/' + u.replace(/^\//, ''))
const LAZY = TASKA_LAZY.map((u) => '/' + u.replace(/^\//, ''))
// the parts loaded only when needed are kept too, a while after a page opens and one at a time, so a diagram draws
// without the network (T894: D92 showed its code while the phone could not reach Taska)
const LAZY_AFTER_MS = 10_000
// the page itself is kept too and opens from here at once, fetched again behind it for next time (over a tunnel each
// request takes a second or more); it is one page for the home page and every view of every project
const PAGES = 'taska-pages-1'
const PAGE_KEY = '/'
const VIEWS = 'inputs|archive|rules(?:/[a-z0-9/]+)?|new|settings|phone|notifications|spellings|log|deleted|docs|about|projects|organizer|[A-Za-z]\\d+'
const VIEW = new RegExp(`^/p/[^/]+/(${VIEWS})?$`)
const isPage = (path: string) => path === '/' || VIEW.test(path)
// big web page documents' texts, each version once (its time in the address); the newest of each document is kept
const DOCS = 'taska-docs-1'
const DOC = /\/p\/[^/]+\/api\/doc$/

/** A document version's text: the one kept, else from the network and kept in place of its older versions. */
async function docText(req: Request, url: URL): Promise<Response> {
  const c = await caches.open(DOCS)
  const hit = await c.match(req)
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok) {
    const d = url.searchParams.get('d')
    for (const k of await c.keys()) {
      const u = new URL(k.url)
      if (u.pathname === url.pathname && u.searchParams.get('d') === d) await c.delete(k)
    }
    await c.put(req, res.clone())
  }
  return res
}

/** This build's page put away (signed in only: the sign-in page is never kept). -> whether it was */
async function keepPage(): Promise<boolean> {
  try {
    const res = await fetch('/', { cache: 'no-store', headers: { Accept: 'text/html' } })
    if (!res.ok || !res.headers.get('X-Taska-Page')) return false
    await (await caches.open(PAGES)).put(PAGE_KEY, res)
    return true
  } catch {
    return false
  }
}

/** The built files a page names (its scripts and styles). */
const filesOf = async (page: Response) => [...new Set((await page.clone().text()).match(/\/assets\/[\w.-]+\.(?:js|css)/g) ?? [])]

/** Whether every file a kept page names is kept too. A kept page newer than the kept files would otherwise open on files
 * the server may no longer have (a later update removed them): a white page until the app is opened again (r1125). */
async function whole(page: Response): Promise<boolean> {
  const c = await caches.open(CACHE)
  return (await Promise.all((await filesOf(page)).map((f) => c.match(f)))).every(Boolean)
}

/** Keep the files a page just kept names, so it opens whole next time. */
async function keepFiles(page: Response): Promise<void> {
  const c = await caches.open(CACHE)
  await Promise.allSettled((await filesOf(page)).map(async (f) => (await c.match(f)) || c.add(f)))
}

/** Keep the parts not kept yet, one at a time; stops at the first that does not come (the next page opened goes on). */
async function keepLazy(): Promise<void> {
  await new Promise((r) => setTimeout(r, LAZY_AFTER_MS))
  const c = await caches.open(CACHE)
  for (const f of LAZY) {
    if (await c.match(f)) continue
    try {
      await c.add(f)
    } catch {
      return
    }
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const c = await caches.open(CACHE)
      await Promise.allSettled([...SHELL.map((u) => c.add(u)), keepPage()])
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      // the kept page names this build's files; an older one still kept names the older files, which stay till it goes
      const kept = await (await caches.open(PAGES)).match(PAGE_KEY)
      if (!kept || (await keepPage())) {
        const keep = new Set([...SHELL, ...LAZY].map((u) => new URL(u, self.location.origin).href))
        const c = await caches.open(CACHE)
        for (const req of await c.keys()) if (!keep.has(req.url)) await c.delete(req)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/assets/')) {
    // built files carry their content's hash in their name: the kept copy is the right one; one fetched is kept too
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined))
            }
            return res
          }),
      ),
    )
    return
  }
  if (DOC.test(url.pathname) && url.searchParams.get('t')) {
    e.respondWith(docText(req, url).catch(() => fetch(req)))
    return
  }
  if (req.mode === 'navigate' && isPage(url.pathname)) {
    e.waitUntil(keepLazy())
    e.respondWith(
      (async () => {
        const pages = await caches.open(PAGES)
        const kept = await pages.match(PAGE_KEY)
        const fresh = fetch(req).then(async (res) => {
          if (res.ok && res.headers.get('X-Taska-Page')) {
            await pages.put(PAGE_KEY, res.clone())
            e.waitUntil(keepFiles(res.clone()))
          }
          else if (res.status === 401 || res.status === 403) await pages.delete(PAGE_KEY) // the key changed: the sign-in shows next time
          return res
        })
        // a kept page whose files are not all kept comes from the network (it is kept only when that fails)
        if (!kept || !(await whole(kept))) return fresh.catch(() => kept || Response.error())
        e.waitUntil(fresh.catch(() => undefined))
        return kept
      })(),
    )
    return
  }
  if (req.mode === 'navigate') {
    // any other address: from the network; while the server is away, the kept page (T793: it was asked for as
    // /index.html, which the server has not), which waits and sends later
    e.respondWith(fetch(req).catch(async () => (await (await caches.open(PAGES)).match(PAGE_KEY)) || Response.error()))
  }
})

// A push carries nothing: what needs you is asked of Taska itself, so the push service never sees it.
interface Need {
  project: string
  ptitle?: string
  code: string
  title: string
  kind: string
}
const WORDS: Record<string, string> = { ask: 'asks you', proposed: 'waits for approval', review: 'is ready to accept', blocked: 'waits on you' }

self.addEventListener('push', (e) => {
  e.waitUntil(
    (async () => {
      let list: Need[]
      try {
        list = (await (await fetch('/api/needs', { credentials: 'include', cache: 'no-store' })).json()) as Need[]
      } catch {
        list = []
      }
      // the app's icon counts what needs you everywhere (D115 #19), unless turned off in Settings › Notifications
      if ('setAppBadge' in self.navigator) {
        const pref = await caches
          .open('taska-prefs')
          .then((c) => c.match('/taska-prefs/badge'))
          .then((r) => (r ? r.text() : 'on'))
          .catch(() => 'on')
        await (pref !== 'off' && list.length ? self.navigator.setAppBadge(list.length) : self.navigator.clearAppBadge()).catch(() => {})
      }
      const one = list.length === 1 ? list[0] : undefined
      const say = (x: Need) => `${x.code} ${WORDS[x.kind] || 'needs you'} · ${x.ptitle || x.project}`
      const first = list[0]
      await self.registration.showNotification(one ? `${one.code} ${WORDS[one.kind] || 'needs you'}` : list.length ? `${list.length} things need you` : 'Taska', {
        body: one ? `${one.title} · ${one.ptitle || one.project}` : list.length ? list.slice(0, 3).map(say).join('\n') : 'Something new needs you',
        tag: 'taska-needs-you',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: one ? `/p/${encodeURIComponent(one.project)}/${encodeURIComponent(one.code)}` : first ? `/p/${encodeURIComponent(first.project)}/` : '/' },
        ...({ renotify: true } as object),
      })
    })(),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(
    (async () => {
      const url = (e.notification.data as { url?: string } | null)?.url || '/'
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const win = open[0]
      if (win) {
        await win.focus()
        await win.navigate(url)
        return
      }
      await self.clients.openWindow(url)
    })(),
  )
})

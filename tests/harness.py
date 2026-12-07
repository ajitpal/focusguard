"""Test harness: real Chromium + FocusGuard extension + fake websites + fake Telegram."""
import json, threading, time, os, re, shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

pass
HERE = os.path.dirname(os.path.abspath(__file__))
SILENCE = open(os.path.join(HERE, 'silence.b64')).read()

# ---------------- fake Telegram ----------------
class TG:
    sent = []        # (method, body)
    updates = []     # queued updates
    next_id = 1
    msg_id = 100
    lock = threading.Lock()

    @classmethod
    def tap(cls, decision_id, action, chat=555):
        with cls.lock:
            cls.updates.append({'update_id': cls.next_id, 'callback_query': {
                'id': f'cq{cls.next_id}', 'data': f'fg:{decision_id}:{action}', 'message': {'chat': {'id': chat}}}})
            cls.next_id += 1

    @classmethod
    def messages(cls, method='sendMessage'):
        return [b for m, b in cls.sent if m == method]

class TGHandler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _reply(self, obj):
        data = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.end_headers()
    def _handle(self, body):
        method = urlparse(self.path).path.split('/')[-1]
        qs = parse_qs(urlparse(self.path).query)
        with TG.lock:
            TG.sent.append((method, body))
            if method == 'sendMessage':
                TG.msg_id += 1
                return self._reply({'ok': True, 'result': {'message_id': TG.msg_id}})
            if method == 'getUpdates':
                off = int(qs.get('offset', ['0'])[0])
                return self._reply({'ok': True, 'result': [u for u in TG.updates if u['update_id'] >= off]})
        return self._reply({'ok': True, 'result': True})
    def do_GET(self): self._handle({})
    def do_POST(self):
        n = int(self.headers.get('Content-Length', 0))
        self._handle(json.loads(self.rfile.read(n) or b'{}'))

def start_tg():
    srv = ThreadingHTTPServer(('127.0.0.1', 8765), TGHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

# ---------------- fake websites ----------------
VIDEO_TITLES = {
    'sci': 'Photosynthesis Class 10 Science full chapter',
    'fun': 'Funny cats compilation 2026 try not to laugh',
    'fun2': 'Top 10 Minecraft pranks',
    'fun3': 'GTA 6 trailer reaction',
}
PAGE_JS = """
<script>
window.__keys = [];
document.addEventListener('keydown', e => window.__keys.push(e.key));
</script>"""

def fake_page(url):
    u = urlparse(url)
    host = u.hostname or ''
    title = host
    body = f'<h1 id="where">{url}</h1>'
    media = f'<audio id="media" src="data:audio/wav;base64,{SILENCE}" autoplay loop muted></audio>'
    if host.endswith('youtube.com'):
        if u.path == '/watch':
            v = parse_qs(u.query).get('v', [''])[0]
            title = VIDEO_TITLES.get(v, 'Some video')
            body += f'<ytd-watch-metadata><h1>{title}</h1></ytd-watch-metadata>' + media
            title += ' - YouTube'
        elif u.path.startswith('/shorts'):
            title = 'Shorts - YouTube'
            body += media
        else:
            title = 'YouTube'
            body += ('<ytd-reel-shelf-renderer id="shelf">SHORTS SHELF</ytd-reel-shelf-renderer>'
                     '<ytd-guide-entry-renderer id="playguide"><a href="/playables" title="Playables">Playables</a></ytd-guide-entry-renderer>'
                     '<ytd-rich-item-renderer id="shortitem"><a href="/shorts/zzz">short</a></ytd-rich-item-renderer>'
                     '<a id="tofun" href="https://poki.com/">games</a>')
    elif host.endswith('google.com'):
        title = 'Google'
        body += '<a id="topoki" href="https://poki.com/">poki</a>'
    return f'<!doctype html><html><head><title>{title}</title></head><body>{body}{PAGE_JS}</body></html>'

# ---------------- browser ----------------
class Browser:
    def __init__(self, pw, ext_dir, profile_dir):
        self.ctx = pw.chromium.launch_persistent_context(
            profile_dir, channel='chromium', headless=True,
            args=[f'--disable-extensions-except={ext_dir}', f'--load-extension={ext_dir}',
                  '--no-proxy-server', '--autoplay-policy=no-user-gesture-required'])
        self.ctx.route(re.compile(r'^https?://(?!127\.0\.0\.1).*'), self._route)
        self.sw = self.ctx.service_workers[0] if self.ctx.service_workers else self.ctx.wait_for_event('serviceworker', timeout=15000)
        self.ext_id = self.sw.url.split('/')[2]

    def _route(self, route):
        req = route.request
        if req.resource_type in ('document', 'xhr', 'fetch', 'other'):
            route.fulfill(status=200, content_type='text/html; charset=utf-8', body=fake_page(req.url))
        else:
            route.fulfill(status=204, body='')

    def bg(self, js, arg=None):
        return self.sw.evaluate(js, arg)

    def storage(self):
        return self.bg("() => chrome.storage.local.get(null)")

    def ext(self, page):
        return f'chrome-extension://{self.ext_id}/{page}'

    def bind(self, page):
        import uuid
        mark = uuid.uuid4().hex
        page.goto(f'https://bind.example/{mark}')
        time.sleep(1.0)
        self.tab_id = self.bg("""m => chrome.tabs.query({}).then(ts => {
            const t = ts.find(x => (x.url + decodeURIComponent(x.url) + (x.pendingUrl||'')).includes(m)); return t ? t.id : null })""", mark)
        return self.tab_id

    def url(self):
        try:
            return self.bg("id => chrome.tabs.get(id).then(t => t.pendingUrl || t.url)", self.tab_id)
        except Exception:
            return ''

    def close(self):
        self.ctx.close()

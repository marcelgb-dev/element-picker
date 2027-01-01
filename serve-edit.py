#!/usr/bin/env python3
"""serve-edit.py — serve a local folder with element-picker injected and save edited texts into the HTML.

Usage:
    python3 serve-edit.py <folder> [--port 8099] [--bind 0.0.0.0] [--picker path/to/element-picker.js]

What it does:
  - Serves <folder> like http.server, without caching (the phone always gets the new version).
  - Injects element-picker.js into every served .html (replaces a local reference if present).
  - The script carries a token; with it the "Edit text" mode appears on the page.
  - GET  /__edit/ping  -> {"ok": true}
  - POST /__edit       -> {file, old, new}; replaces the text `old` with `new` in `file` (.html/.htm only)
    - 200 {"ok": true, "file": ...}
    - 404 not_found: the text is not verbatim in the source (e.g. it has tags inside)
    - 409 ambiguous: the text appears more than once in the source
    - 403 forbidden / outside_root: missing token or file outside the folder

Local previews or tailnet only: do not expose it to the Internet.
"""
import argparse
import html
import json
import os
import re
import secrets
import socket
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

MAX_BODY = 64 * 1024
PICKER_TAG_RE = re.compile(
    r'<script\b[^>]*\bsrc\s*=\s*["\'][^"\']*element-picker\.js[^"\']*["\'][^>]*>\s*</script>',
    re.IGNORECASE,
)


def text_pattern(old):
    """Regex for the visible text as it may appear in the HTML source.

    - any whitespace in the text matches one or more spaces/newlines in the source
    - & < > " ' may be an HTML entity or a literal character
    """
    out = []
    for ch in old.strip():
        if ch.isspace():
            if out and out[-1] != r'\s+':
                out.append(r'\s+')
        elif ch == '&':
            out.append(r'(?:&amp;|&#0*38;|&#x0*26;|&)')
        elif ch == '<':
            out.append(r'(?:&lt;|&#0*60;|&#x0*3[cC];|<)')
        elif ch == '>':
            out.append(r'(?:&gt;|&#0*62;|&#x0*3[eE];|>)')
        elif ch == '"':
            out.append(r'(?:&quot;|&#0*34;|&#x0*22;|")')
        elif ch == "'":
            out.append(r"(?:&#0*39;|&#x0*27;|')")
        else:
            out.append(re.escape(ch))
    return re.compile(''.join(out))


def apply_edit(source, old, new):
    """Return (status, payload). On 200 payload carries 'source' with the patched HTML."""
    if not isinstance(old, str) or not old.strip():
        return 400, {'ok': False, 'code': 'bad_old', 'message': 'Empty original text'}
    if not isinstance(new, str):
        return 400, {'ok': False, 'code': 'bad_new', 'message': 'Invalid new text'}
    hits = list(text_pattern(old).finditer(source))
    if not hits:
        return 404, {
            'ok': False, 'code': 'not_found',
            'message': 'That text does not appear verbatim in the HTML (it may contain tags inside)',
        }
    if len(hits) > 1:
        return 409, {
            'ok': False, 'code': 'ambiguous', 'count': len(hits),
            'message': 'That text appears %d times in the HTML; not sure which one to change' % len(hits),
        }
    m = hits[0]
    esc_new = html.escape(new.strip(), quote=False)
    return 200, {'ok': True, 'source': source[:m.start()] + esc_new + source[m.end():]}


def write_atomic(path: Path, data: str):
    tmp = path.with_name(path.name + '.tmp-edit')
    tmp.write_text(data, encoding='utf-8')
    os.replace(tmp, path)


class Handler(SimpleHTTPRequestHandler):
    root = Path('.')
    picker = Path('element-picker.js')
    token = ''

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(type(self).root), **kw)

    # --- response helpers ---
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _json(self, status, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _bytes(self, status, ctype, raw):
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _inject(self, page: str) -> str:
        tag = '<script src="/__element-picker.js?token=%s"></script>' % self.token
        if PICKER_TAG_RE.search(page):
            return PICKER_TAG_RE.sub(lambda _m: tag, page, count=1)
        i = page.lower().rfind('</body>')
        if i == -1:
            return page + '\n' + tag + '\n'
        return page[:i] + tag + '\n' + page[i:]

    # --- GET ---
    def do_GET(self):
        path = urlparse(self.path).path
        if path == '/__edit/ping':
            return self._json(200, {'ok': True, 'edit': True})
        if path == '/__element-picker.js':
            try:
                raw = self.picker.read_bytes()
            except OSError:
                return self._json(500, {'ok': False, 'message': 'element-picker.js not found'})
            return self._bytes(200, 'text/javascript; charset=utf-8', raw)
        if path.endswith('/'):
            path += 'index.html'
        if path.lower().endswith(('.html', '.htm')):
            target = (self.root / unquote(path).lstrip('/')).resolve()
            if target.is_relative_to(self.root) and target.is_file():
                page = target.read_text(encoding='utf-8', errors='replace')
                raw = self._inject(page).encode('utf-8')
                return self._bytes(200, 'text/html; charset=utf-8', raw)
        return super().do_GET()

    # --- POST ---
    def do_POST(self):
        if urlparse(self.path).path != '/__edit':
            return self._json(404, {'ok': False, 'code': 'not_found', 'message': 'Unknown route'})
        if self.headers.get('X-Edit-Token') != self.token:
            return self._json(403, {'ok': False, 'code': 'forbidden', 'message': 'Wrong edit token'})
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = 0
        if n <= 0:
            return self._json(400, {'ok': False, 'code': 'bad_body', 'message': 'Empty body'})
        if n > MAX_BODY:
            return self._json(413, {'ok': False, 'code': 'too_big', 'message': 'Body too large'})
        try:
            body = json.loads(self.rfile.read(n).decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            return self._json(400, {'ok': False, 'code': 'bad_json', 'message': 'Invalid JSON'})
        if not isinstance(body, dict):
            return self._json(400, {'ok': False, 'code': 'bad_json', 'message': 'Invalid JSON'})
        file_rel = body.get('file')
        old = body.get('old')
        new = body.get('new')
        if not isinstance(file_rel, str) or not file_rel.strip():
            return self._json(400, {'ok': False, 'code': 'bad_file', 'message': 'Missing file'})
        target = (self.root / file_rel.lstrip('/')).resolve()
        if not target.is_relative_to(self.root):
            return self._json(403, {'ok': False, 'code': 'outside_root', 'message': 'That file is outside the served folder'})
        if target.suffix.lower() not in ('.html', '.htm'):
            return self._json(403, {'ok': False, 'code': 'bad_type', 'message': 'Only .html files can be edited'})
        if not target.is_file():
            return self._json(404, {'ok': False, 'code': 'no_file', 'message': 'That file does not exist'})
        source = target.read_text(encoding='utf-8')
        status, payload = apply_edit(source, old, new)
        if status != 200:
            return self._json(status, payload)
        try:
            write_atomic(target, payload['source'])
        except OSError as e:
            return self._json(500, {'ok': False, 'code': 'write', 'message': 'Could not write: %s' % e})
        return self._json(200, {'ok': True, 'file': str(target.relative_to(self.root))})

    def log_message(self, fmt, *args):
        sys.stderr.write('[serve-edit] %s\n' % (fmt % args))


def local_ips():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith('127.'))


def main(argv=None):
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description='Serve a folder with element-picker and save text edits into the HTML.')
    ap.add_argument('dir', help='folder to serve')
    ap.add_argument('--port', type=int, default=8099)
    ap.add_argument('--bind', default='0.0.0.0')
    ap.add_argument('--picker', default=str(here / 'element-picker.js'))
    args = ap.parse_args(argv)

    root = Path(args.dir).resolve()
    picker = Path(args.picker).resolve()
    if not root.is_dir():
        ap.error('not a folder: %s' % root)
    if not picker.is_file():
        ap.error('element-picker.js not found at %s' % picker)

    Handler.root = root
    Handler.picker = picker
    Handler.token = secrets.token_urlsafe(9)

    server = ThreadingHTTPServer((args.bind, args.port), Handler)
    print('Serving %s' % root)
    print('  http://127.0.0.1:%d/' % args.port)
    for ip in local_ips():
        print('  http://%s:%d/' % (ip, args.port))
    print('"Edit text" mode active (element-picker injected with token). Ctrl+C to stop.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
    finally:
        server.server_close()


if __name__ == '__main__':
    main()

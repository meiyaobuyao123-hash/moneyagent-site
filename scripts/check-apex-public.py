"""Verify only public, anonymous preview URLs. Do not follow redirects."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
from pathlib import Path
import subprocess
import sys

HOST = 'aitrading1000.com'
OLD = 'www.ai100trading.cn'
def get(url):
    try:
        raw = subprocess.check_output([
            'curl', '-q', '--noproxy', '*', '-sS',
            '--connect-timeout', '7', '--max-time', '20', '-w',
            '\\n%{http_code} %{redirect_url}', url
        ], stderr=subprocess.DEVNULL, timeout=23)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return 0, '', b''
    data, tail = raw.rsplit(b'\n', 1)
    code, link = tail.decode().split(' ', 1)
    return int(code), link, data

def verify(item):
    digest, name = item.split('  ')
    route = '' if name == 'index.html' else name.removesuffix('.html')
    code, _, body = get('https://' + HOST + '/' + route)
    if code != 200 or hashlib.sha256(body).hexdigest() != digest:
        print('FAIL', name, code)
        return False
    return True

if __name__ == '__main__':
    lines = Path('.build/apex/checksums').read_text().splitlines()
    if len(lines) < 35 or sum(line.endswith('.html') for line in lines) != 17:
        sys.exit('invalid manifest')
    if '--all' not in sys.argv:
        lines = [line for line in lines if line.endswith(('.html','.css','.js'))]
    with ThreadPoolExecutor(max_workers=5) as workers:
        total = sum(workers.map(verify,lines))
    print('Matching files',total,'/',len(lines))
    ok = total == len(lines)
    for origin in ('http://' + HOST, 'http://www.' + HOST, 'https://www.' + HOST):
        route = '/purchase?days=30'
        code, link, _ = get(origin + route)
        good = code in (301,308) and link == 'https://' + HOST + route
        print(origin, code, 'redirect', good)
        ok &= good
    for route in ('/api/', '/admin/', '/moneyagent/'):
        code, _, _ = get('https://' + HOST + route)
        print('new', route,code)
        ok &= code == 404
    for route in ('/', '/privacy-policy', '/moneyagent','/moneyagent/', '/moneyagent/purchase','/moneyagent/site.js'):
        code, _, _ = get('https://' + OLD + route)
        print('original', route,code)
        if not route.startswith('/moneyagent'):
            ok &= code == 200
        elif '--retired' in sys.argv:
            ok &= code == 410
    sys.exit(0 if ok else 1)

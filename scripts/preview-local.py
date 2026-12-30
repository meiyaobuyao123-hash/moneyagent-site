"""Serve the offline preview on a loopback-only, per-launch port. No API or personal data."""
import sys, webbrowser, hashlib, os, json, re, mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
folder=Path(__file__).resolve().parent/'moneyagent'
if folder.is_symlink() or (folder/'files.json').is_symlink():sys.exit(2)
data={}
for name,sha in json.loads((folder/'files.json').read_text()).items():
 if not re.fullmatch(r'(?:[a-z0-9]+\.(?:html|js|css)|fonts/[a-z0-9-]+\.woff2|brand/[a-z0-9-]+\.(?:svg|png|ico))',name):
  sys.exit(2)
 p=folder/name
 if p.resolve()!=p or p.stat().st_size>8_000_000:sys.exit(2)
 b=p.read_bytes()
 if hashlib.sha256(b).hexdigest()!=sha:sys.exit('预览文件已变化，请重新生成。')
 data[name]=b
class Preview(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  if self.headers.get('Host')!=host:return self.send_error(403)
  u=urlsplit(self.path)
  if u.netloc or u.scheme or not u.path.startswith('/moneyagent/'):return self.send_error(404)
  name=u.path[len('/moneyagent/'):] or 'index'
  if '.' not in name:name+='.html'
  if name not in data:name='404.html'
  self.send_response(404 if name=='404.html' else 200)
  self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
  self.send_header('Referrer-Policy','no-referrer')
  self.send_header('Cache-Control','no-store')
  self.send_header('Content-Type',mimetypes.guess_type(name)[0] or 'application/octet-stream')
  self.send_header('Content-Length',str(len(data[name])))
  self.end_headers()
  self.wfile.write(data[name])
with ThreadingHTTPServer(('127.0.0.1',0),Preview) as server:
 host='127.0.0.1:%d'%server.server_port
 url='http://'+host+'/moneyagent/'
 print(url,flush=True)
 if '--test' not in sys.argv:
  print('只在本机展示，不会发信、扣费、激活或下载。要结束预览，请关闭此窗口。')
  webbrowser.open(url)
 try:server.serve_forever()
 except KeyboardInterrupt:pass

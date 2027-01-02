#!/usr/bin/python3 -I
"""Only the forced command may enter here. No user-supplied shell fragments or absolute paths."""
import os,sys,subprocess as sp, json, re,hashlib,fcntl,shutil,stat,signal,time,tempfile,syslog,tarfile,secrets,contextlib
from pathlib import Path
HOME=Path('/srv/moneyagent-production')
BASE=HOME/'gateway'
INBOX=HOME/'releases/.inbox'
CMD=os.environ.get('SSH_ORIGINAL_COMMAND','')
os.environ.clear()
os.environ.update(PATH='/usr/sbin:/usr/bin:/sbin:/bin',HOME='/root',LANG='C.UTF-8')
os.umask(0o077)
def check(ok,code='denied'):
 if not ok:raise ValueError(code)
def audit(event):
 syslog.syslog(syslog.LOG_NOTICE,event)
 with (BASE/'operations.log').open('a') as f:
  print(time.strftime('%FT%TZ',time.gmtime()),event,file=f)
def run(*args,raw=None,limit=45,capture=False):
 r=sp.run(args,input=raw,stdin=None if raw is not None else sp.DEVNULL,stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=limit,check=True)
 return r.stdout if capture else None
def node(mode,raw=None):
 return json.loads(run(HOME/'node/bin/node',BASE/'publish.mjs',mode,raw=raw,capture=True,limit=90))
def respond(**data):
 print(json.dumps(data,separators=(',',':')),flush=True)
def take(n):
 signal.alarm(60)
 x=sys.stdin.buffer.read(n)
 signal.alarm(0)
 return x
def payload(n):
 x=take(n+1)
 check(0<len(x)<=n)
 return x
def checkspace(need):
 left=shutil.disk_usage(HOME).free
 if left<need+1024**3:
  respond(short=need+1024**3-left)
  raise ValueError('space')
def current():
 r=os.readlink(HOME/'current')
 check(re.fullmatch(r'r2|web-[0-9a-f]{16}',r))
 return r
def status(digest=None):
 if digest:
  f=INBOX/(digest+'.part')
  check(not f.is_symlink())
  respond(offset=f.stat().st_size if f.exists() else 0,free=max(0,shutil.disk_usage(HOME).free-1024**3))
 else:
  st=node('status')
  respond(**st,site=current(),watch=sp.call(['systemctl','is-active','--quiet','moneyagent-watch'])==0,admin=Path('/etc/nginx/sites-enabled/zz-moneyagent-admin-aitrading1000').is_file(),
          alive=sp.call(['systemctl','is-active','--quiet','moneyagent-site','moneyagent-db'])==0)
def upload(digest,size,offset):
 f=INBOX/(digest+'.part')
 check(1024<=size<=1500000000 and 0<=offset<=size and not f.is_symlink())
 checkspace(size-offset)
 check(sum(p.stat().st_size for p in INBOX.glob('*.part') if p.stat().st_nlink==1)<3500000000)
 with f.open('ab',buffering=0) as out:
  a=os.fstat(out.fileno())
  check(stat.S_ISREG(a.st_mode) and a.st_uid==0 and a.st_nlink==1 and a.st_size==offset)
  while offset<size:
   b=take(min(262144,size-offset))
   if not b:break
   check(out.write(b)==len(b))
   offset+=len(b)
   respond(offset=offset)
  os.fsync(out.fileno())
 if offset==size:
  h=hashlib.sha256()
  with f.open('rb') as src:
   for b in iter(lambda:src.read(1048576),b''):h.update(b)
  if h.hexdigest()!=digest:
   f.rename(INBOX/('invalid-'+secrets.token_hex(12)))
   raise ValueError('checksum')
def site_unpack(digest,size):
 check(1024<=size<=48*1024**2)
 checkspace(160*1024**2)
 with tempfile.TemporaryFile(dir=BASE) as buf:
  h=hashlib.sha256()
  while size:
   chunk=take(min(size,262144))
   check(chunk)
   buf.write(chunk);h.update(chunk);size-=len(chunk)
  check(h.hexdigest()==digest)
  folder=HOME/('web-'+secrets.token_hex(8))
  folder.mkdir(mode=0o755);folder.chmod(0o755)
  buf.seek(0);total=0
  with tarfile.open(fileobj=buf,mode='r:') as t:
   for i,m in enumerate(t):
    check(i<4000 and m.isfile() and 0<=m.size<16*1024**2 and m.name.startswith(('dist/','src/')))
    check(len(m.name)<300 and not any(x in ('','.','..','node_modules') or x.startswith('.') for x in m.name.split('/')))
    check(not m.sparse and not re.search(r'[\x00-\x1f\\]',m.name))
    total+=m.size;check(total<=48*1024**2)
    f=folder/m.name
    f.parent.mkdir(parents=True,exist_ok=True)
    for p in f.parents:
     if p==folder:break
     p.chmod(0o755)
    with f.open('xb') as dst:shutil.copyfileobj(t.extractfile(m),dst)
    f.chmod(0o644)
  for p in ['src/server.ts','dist/index.html','dist/download.html','dist/login.html']:check((folder/p).is_file())
  for p in ('ops','node_modules','public.json','profile','package.json','package-lock.json','migrations'):
   (folder/p).symlink_to(HOME/'r2'/p)
  return folder.name
def switch(name):
 link=HOME/('.next-'+secrets.token_hex(8))
 link.symlink_to(name)
 os.replace(link,HOME/'current')
 run('systemctl','restart','moneyagent-site',limit=55)
def probe(op='normal'):
 return run('/usr/bin/python3','-I',BASE/'check.py',op,capture=True,limit=38)
def rollout(target):
 pre=probe('original')
 old=current()
 run('systemctl','start','moneyagent-backup.service',limit=200)
 check(run('systemctl','show','moneyagent-backup.service','--value','-p','Result',capture=True).strip()==b'success')
 (BASE/'previous').write_text(old)
 try:
  switch(target)
  time.sleep(4)
  end=time.monotonic()+300
  while True:
   probe()
   if time.monotonic()>=end:break
   time.sleep(10)
  check(probe('original')==pre)
 except BaseException:
  switch(old)
  time.sleep(4)
  probe()
  audit('restored '+old)
  raise
 audit('active '+target)
def main():
 check(__debug__ and os.geteuid()==0 and BASE.is_dir())
 os.chdir(HOME)
 syslog.openlog('moneyagent-gate',facility=syslog.LOG_AUTHPRIV)
 fingerprint=hashlib.sha256(CMD.encode()).hexdigest()[:12]
 op=CMD.split(' ',1)[0]
 action=op if op in ('status','upload','publish','deploy','rollback','admin') else 'unknown'
 msg=action+' '+fingerprint
 audit('request '+msg)
 try:
  check(not (BASE/'disabled').exists())
  check(len(CMD)<130 and CMD.isascii())
  if re.fullmatch('status( [a-f0-9]{64})?',CMD):
   status(*CMD.split()[1:])
  else:
   with (BASE/'operation.lock').open('a') as lock:
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    if re.fullmatch('upload [a-f0-9]{64} [0-9]{1,10} [0-9]{1,10}',CMD):
     _,digest,n,k=CMD.split();upload(digest,int(n),int(k))
    elif CMD=='publish':
     data=payload(12288)
     v=json.loads(data)['version']
     check(re.fullmatch(r'0\.(17|18)\.[0-9]{1,4}',v))
     result=node(v,data);audit('release '+v+' '+result['sha']);respond(**result)
    elif re.fullmatch('deploy [a-f0-9]{64} [0-9]{1,8}',CMD):
     _,digest,n=CMD.split()
     target=site_unpack(digest,int(n))
     audit('deploy '+target+' '+digest)
     # Run the post-deploy watch independently of the uploading SSH connection.
     run('systemd-run','--quiet','--collect','--unit=moneyagent-watch','--property=RuntimeMaxSec=750','/usr/bin/python3','-I',BASE/'deploy-gate.py','watch',target)
     respond(pending=target)
    elif CMD=='rollback':
     target=(BASE/'previous').read_text()
     check(re.fullmatch(r'r2|web-[0-9a-f]{16}',target))
     run('systemd-run','--quiet','--collect','--unit=moneyagent-watch','--property=RuntimeMaxSec=750','/usr/bin/python3','-I',BASE/'deploy-gate.py','watch',target)
     respond(pending=target)
    elif CMD=='admin':
     run('/bin/bash',BASE/'admin-live.sh',limit=240)
     respond(admin=True)
    else:raise ValueError('denied')
  audit('success '+msg)
 except BaseException as exc:
  audit('refused '+msg+' '+type(exc).__name__)
  print('MoneyAgent: refused',file=sys.stderr)
  sys.exit(77)
if __name__=='__main__':
 if len(sys.argv)==3 and sys.argv[1]=='watch' and os.geteuid()==0:
  os.chdir(HOME)
  check(re.fullmatch(r'r2|web-[0-9a-f]{16}',sys.argv[2]))
  with (BASE/'operation.lock').open('a') as f:
   fcntl.flock(f,fcntl.LOCK_EX);rollout(sys.argv[2])
 elif len(sys.argv)==1:main()
 else:sys.exit(77)

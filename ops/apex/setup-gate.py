"""One-time bootstrap, executed by the existing administrator. Input is the deploy public key and fixed programs, never credentials."""
import sys,subprocess as sp,json,base64,os,re,stat,pwd
from pathlib import Path
assert __debug__ and os.geteuid()==0
os.umask(0o077)
base=Path('/srv/moneyagent-production');g=base/'gateway'
home=base/'ship-account'
sudo=Path('/etc/sudoers.d/moneyagent-deploy')
unit=Path('/etc/systemd/system/moneyagent-site.service.d')
account='moneyagent-deploy'
raw=json.load(sys.stdin)
public=raw['public'].strip()
assert re.fullmatch('ssh-ed25519 [A-Za-z0-9+/=]{68} moneyagent-deploy-v5',public)
assert base.resolve()==base and os.readlink(base/'current')=='r2'
for p in [base,base/'r2',base/'r2/node_modules',base/'node',base/'releases']:
 assert p.stat().st_uid==0 and not (p.stat().st_mode&0o022) and p.resolve()==p
for p in [g,home,sudo,unit/'private.conf']:assert not os.path.lexists(p)
try:pwd.getpwnam(account)
except KeyError:pass
else:raise SystemExit('account exists')
def directory(p,perm):
 p.mkdir();p.chmod(perm)
def new(p,data,mode):
 with p.open('xb') as f:f.write(data if type(data)==bytes else data.encode())
 p.chmod(mode)
directory(g,0o755)
for f in ('deploy-gate.py','publish.mjs','admin-live.sh','check.py','update.pub'):
 buf=base64.b64decode(raw[f],validate=True)
 if f=='update.pub':assert buf==(base/'r2/ops/apex/update.pub').read_bytes()
 new(g/f,buf,0o755 if f=='deploy-gate.py' else 0o600)
(g/'node_modules').symlink_to(base/'r2/node_modules')
directory(base/'releases/.inbox',0o700)
sp.run([str(base/'node/bin/node'),str(g/'publish.mjs'),'status'],check=True,stdout=sp.DEVNULL)
directory(home,0o755)
directory(home/'.ssh',0o755)
sp.run(['useradd','--system','--no-create-home','--home-dir',str(home),'--shell','/bin/sh','--user-group',account],check=True)
exe=str(g/'deploy-gate.py')
tmp=g/'sudo-rule'
new(tmp,'Defaults:'+account+' env_keep += "SSH_ORIGINAL_COMMAND"\n'+account+' ALL=(root) NOPASSWD: '+exe+' ""\n',0o440)
sp.run(['/usr/sbin/visudo','-cf',tmp],check=True)
new(sudo,tmp.read_bytes(),0o440)
# Hardening for future website processes only. Does not restart the active website.
if not unit.exists():directory(unit,0o755)
new(unit/'private.conf','''[Service]
InaccessiblePaths=-/var/www -/etc/nginx -/etc/letsencrypt -/etc/ssl/private -/etc/moneyagent-production -/srv/moneyagent-production/gateway -/srv/moneyagent-production/ship-account -/srv/moneyagent-production/backups -/var/lib/mysql -/var/lib/postgresql
ProtectProc=invisible
PrivateMounts=yes
RestrictSUIDSGID=yes
''',0o644)
sp.run(['systemctl','daemon-reload'],check=True)
new(home/'.ssh/authorized_keys','restrict,command="/usr/bin/sudo -n '+exe+'" '+public+'\n',0o644)
sp.run(['/usr/bin/logger','-t','moneyagent-gate','Installed restricted MoneyAgent gateway'],check=True)
print('installed moneyagent-deploy')

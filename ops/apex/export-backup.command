#!/bin/bash
set -euo pipefail
umask 077
base="$HOME/Desktop/MoneyAgent体验"
test -d "$base" && test ! -L "$base"
dir="$(mktemp -d "$base/官网备份-XXXXXXXX")"
file="$dir/website.pg.enc"
echo '请在本窗口 SSH 提示后输入服务器 ubuntu 密码。只取已经加密的备份。'
/usr/bin/ssh -T -F /dev/null -o ConnectTimeout=12 -o IdentityAgent=none -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o PreferredAuthentications=password -o PubkeyAuthentication=no -o NumberOfPasswordPrompts=1 ubuntu@43.156.207.26 'sudo -n /bin/bash -se' > "$file.partial" <<'REMOTE'
set -eu
cd /srv/moneyagent-production/backups
export LC_ALL=C
files=(site-????????T??????Z.pg.enc)
last="${files[${#files[@]}-1]}"
[[ "$last" =~ ^site-[0-9]{8}T[0-9]{6}Z\.pg\.enc$ && -f "$last" && ! -L "$last" && -s "$last" ]]
sha256sum "$last" | cut -d" " -f1
cat "$last"
REMOTE
/usr/bin/python3 -B - "$file" <<'LOCAL'
import os,sys,hashlib
dest=sys.argv[1];sha=hashlib.sha256()
with open(dest+'.partial','rb') as i,open(dest+'.incoming','xb') as f:
 expected=i.readline(66)
 while b:=i.read(1024**2):
  sha.update(b);f.write(b)
 if not f.tell() or expected!=sha.hexdigest().encode()+b'\n':sys.exit('备份校验未通过')
os.chmod(dest+'.incoming',0o600)
os.rename(dest+'.incoming',dest);os.unlink(dest+'.partial')
print('加密备份核对通过，保存位置',dest)
LOCAL

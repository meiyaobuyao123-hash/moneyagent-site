"""Rollout input is built from tracked product sources and just-built, reviewed static files."""
from pathlib import Path
import os,sys,tarfile,hashlib,subprocess,re
root=Path(__file__).resolve().parents[2]
os.chdir(root)
out=Path(sys.argv[1]).resolve()
tracked=set(subprocess.check_output(['git','ls-files','--','src']).decode().splitlines())
with tarfile.open(out,'w',format=tarfile.USTAR_FORMAT) as t:
 for dr,name in [('src','src'),('dist-production','dist')]:
  for path in sorted(Path(dr).rglob('*')):
   assert not path.is_symlink() and not path.name.startswith('.')
   if not path.is_file():continue
   assert path.suffix.lower() in {'.ts','.js','.html','.css','.woff2','.svg','.ico','.png','.webp','.jpg'}
   if name=='src':assert str(path) in tracked
   data=path.read_bytes()
   assert not re.search(rb'-----BEGIN [A-Z ]*PRIVATE KEY|sk-[A-Za-z0-9_-]{30,}|/Users/[^ /]+/|#experience=[A-Za-z0-9_-]{20}',data)
   t.add(path,arcname=name+'/'+str(path.relative_to(dr)),recursive=False)
out.chmod(0o600)
print(hashlib.sha256(out.read_bytes()).hexdigest(),out.stat().st_size)

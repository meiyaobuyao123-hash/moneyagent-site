"""Publish a pinned offline demo inside the existing MoneyAgent static root only.
Requires the root-owned, non-public work directory created by the upload command.
"""
from pathlib import Path
from hashlib import sha256
import os,sys,ctypes,fcntl,re,subprocess,tarfile,shutil,stat

ROOT = Path("/var/www/moneyagent-preview-ff1c314")
LIVE = ROOT / "moneyagent"
WORK = Path(__file__).resolve().parent
PAGES = ("index","purchase","success","licenses","contact")
def need(b):
    if not b:
        raise RuntimeError("preview check failed")
def sha(data):
    return sha256(data).hexdigest()

def inventory(root):
    need(root.resolve()==root and root.is_dir())
    result={}
    for path in root.rglob("*"):
        need(not path.is_symlink() and (path.is_file() or path.is_dir()))
        if path.is_file():
            need(path.stat().st_size < 8_000_000 and len(result)<512)
            name=path.relative_to(root).as_posix()
            need(re.fullmatch(r"[a-zA-Z0-9_./-]+",name) and re.search(r"\.(?:html|js|css|woff2|svg|png|ico)$",name))
            result[name]=sha(path.read_bytes())
    for k in PAGES:
        need(k+".html" in result and b'id="preview"' in (root/(k+".html")).read_bytes())
    return result

def switch(src,dst):
    fn=ctypes.CDLL(None,use_errno=True).renameat2
    if fn(-100,os.fsencode(src),-100,os.fsencode(dst),2)!=0:
        raise OSError(ctypes.get_errno(),"atomic exchange failed")

def main(expected):
    need(os.geteuid()==0 and WORK.parent==ROOT and WORK.name.startswith(".backup-34-"))
    for folder in (ROOT,LIVE,WORK):
        s=folder.lstat()
        need(folder.is_dir() and not folder.is_symlink() and folder.resolve()==folder and s.st_uid==0 and not s.st_mode&0o022)
    need(stat.S_IMODE(WORK.stat().st_mode)==0o700)
    fd=os.open(ROOT,os.O_RDONLY|os.O_DIRECTORY)
    fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
    old=inventory(LIVE)
    need(old["index.html"]==expected)
    dst=WORK/"previous"
    archive=WORK/"public.tar.gz"
    new={}
    for ln in (WORK/"checksums").read_text().splitlines():
        h,name=ln.split("  ")
        need(re.fullmatch("[a-f0-9]{64}",h) and name not in new)
        need(re.fullmatch(r"(?:[a-z0-9]+\.(?:html|css)|site\.js|fonts/[a-z0-9-]+\.woff2|brand/[a-z0-9-]+\.(?:svg|png|ico))",name))
        new[name]=h
    need(len(new)<512 and sum(n.endswith('.html') for n in new)==17)
    need(set(old).issubset(new))
    dst.mkdir(mode=0o700)
    with tarfile.open(archive,"r:gz") as tar:
        for entry in tar:
            need(entry.isfile() and entry.name in new and 0<entry.size<8_000_000)
            data=tar.extractfile(entry).read()
            need(sha(data)==new[entry.name])
            out=dst/entry.name
            out.parent.mkdir(exist_ok=True)
            with out.open("xb") as f:
                f.write(data)
                os.fchmod(f.fileno(),0o644)
            os.chmod(out.parent,0o755)
    need(inventory(dst)==new)
    backup=WORK/"before"
    shutil.copytree(LIVE,backup,symlinks=True)
    need(inventory(backup)==old and inventory(LIVE)==old)
    (WORK/"old.sha256").write_text("".join(v+"  "+k+"\n" for k,v in sorted(old.items())))
    print("BACKUP",backup,flush=True)
    switch(dst,LIVE)
    try:
        need(inventory(LIVE)==new and inventory(dst)==old)
        for k in PAGES:
            url="https://www.ai100trading.cn/moneyagent/"+("" if k=="index" else k)
            data=subprocess.check_output(["/usr/bin/curl","--disable","--max-time","12","--noproxy","*","--fail","--silent","--resolve","www.ai100trading.cn:443:127.0.0.1",url])
            need(sha(data)==new[k+".html"])
            print("PASS",k,flush=True)
    except BaseException:
        switch(dst,LIVE)
        need(inventory(LIVE)==old)
        print("ROLLED BACK",flush=True)
        raise
    print("PUBLISHED",new["index.html"],flush=True)
if __name__=="__main__":
    main(sys.argv[1])

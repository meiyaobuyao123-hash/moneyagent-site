"""Restore a verified preview pair on Ubuntu. Only run inside its protected backup folder."""
from hashlib import sha256
from pathlib import Path
import ctypes
import os
import stat
import subprocess
import tempfile

def validate(directory, manifest):
    names = dict()
    if directory.resolve() != directory or not directory.is_dir():
        raise ValueError("not a plain directory")
    for file in directory.rglob('*'):
        if file.is_symlink() or not (file.is_file() or file.is_dir()):
            raise ValueError("unexpected file type")
        if file.is_file():
            names[file.relative_to(directory).as_posix()] = sha256(file.read_bytes()).hexdigest()
    if names != manifest:
        raise ValueError("content changed")

def swap(a, b):
    renameat2 = ctypes.CDLL(None, use_errno=True).renameat2
    if renameat2(-100, os.fsencode(a), -100, os.fsencode(b), 2):
        raise OSError(ctypes.get_errno(), "atomic rename")

def restore_config(conf, data):
    with tempfile.NamedTemporaryFile(dir=conf.parent, delete=False) as tmp:
        tmp.write(data)
        os.fchmod(tmp.fileno(), stat.S_IMODE(conf.stat().st_mode))
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, conf)

def reload_web():
    subprocess.run(['/usr/sbin/nginx','-t','-q'], check=True)
    subprocess.run(['/usr/bin/systemctl','reload','nginx'], check=True)

def rollback(backup, live, conf, before, after, exchange=swap, reload=reload_web):
    stage = backup/'previous'
    validate(stage, before)
    validate(live, after)
    original = (backup/'before.conf').read_bytes()
    published = (backup/'after.conf').read_bytes()
    if conf.resolve() != conf or conf.read_bytes() != published:
        raise ValueError("preview route changed")
    exchange(stage,live)
    try:
        validate(live, before)
        if original != published:
            restore_config(conf,original)
            reload()
    except BaseException:
        exchange(stage,live)
        if original != published:
            restore_config(conf,published)
            reload()
        raise
    print("Rollback complete")

if __name__ == '__main__':
    base=Path(__file__).resolve().parent
    info=base.stat()
    if os.geteuid()!=0 or base.parent!=Path('/var/backups') or info.st_uid!=0 or info.st_mode&0o077 or not base.name.startswith('moneyagent-preview-'):
        raise SystemExit('Only run from the protected preview backup')
    def verified(name, checksum):
        data=(base/name).read_bytes()
        if sha256(data).hexdigest()!=checksum:
            raise ValueError("manifest changed")
        return {n:h for h,n in (line.split('  ') for line in data.decode().splitlines())}
    old = verified('old.sha256','e6f4ffeaa606121d248d0955f6570d1f4ab976a35093fe759e7b115730001b1e')
    new = verified('new.sha256','e50f9ce86e6eb057a8e196a0d1a50ff9d196aaf0fc0503f083974ccb81e69103')
    routes=[p for p in Path('/etc/nginx').rglob('moneyagent-preview-ff1c314.conf') if p.is_file() and not p.is_symlink()]
    if len(routes)!=1 or routes[0].stat().st_uid!=0 or routes[0].stat().st_mode&0o022:
        raise SystemExit('Preview route does not match')
    rollback(base,Path('/var/www/moneyagent-preview-ff1c314/moneyagent'),routes[0],old,new)

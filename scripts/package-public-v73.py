"""Prepare and re-read a reproducible public preview. No network or credentials."""
from hashlib import sha256
from pathlib import Path
import gzip
import io
import re
import sys
import tarfile

def digest(data):
    return sha256(data).hexdigest()

def checked(folder, manifest):
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("preview folder")
    result = {}
    for line in manifest.read_text().splitlines():
        expected, name = line.split("  ")
        if name in result or not re.fullmatch(
                r"(?:[a-z0-9]+\.(?:html|css)|site\.js|fonts/[a-z0-9-]+\.woff2|brand/[a-z0-9-]+\.(?:svg|png|ico))", name):
            raise ValueError("unexpected public path")
        file = folder / name
        if file.resolve() != file or not file.is_file() or file.stat().st_size > 8_000_000:
            raise ValueError(name)
        data = file.read_bytes()
        if digest(data) != expected or not data:
            raise ValueError("digest or size " + name)
        if name.endswith(".html") and not re.search(rb'id="preview"',data):
            raise ValueError("preview flag " + name)
        if name == "site.js" and re.search(rb'fetch\(|\.cookie\b|localStorage|sessionStorage|XMLHttpRequest|sendBeacon|moneyagent:|/api/|https?://|\.clipboard\b|\bprompt\(|/admin\b',data,re.I):
            raise ValueError("runtime changes require review")
        result[name] = expected
    if {f.relative_to(folder).as_posix() for f in folder.rglob("*") if not f.is_dir() or f.is_symlink()} != set(result):
        raise ValueError("unlisted asset")
    if sum(n.endswith('.html') for n in result) != 17 or 'site.js' not in result:
        raise ValueError("incomplete preview")
    return result

def package(folder, manifest, target):
    expected = checked(folder, manifest)
    with target.open('xb') as raw, gzip.GzipFile(filename='',mode='wb',fileobj=raw,mtime=0) as gz, tarfile.open(mode='w',fileobj=gz) as tar:
        for name in sorted(expected):
            data = (folder / name).read_bytes()
            if digest(data) != expected[name]:
                raise ValueError("changed during packaging")
            item = tarfile.TarInfo(name)
            item.size = len(data)
            item.mode = 0o644
            tar.addfile(item,io.BytesIO(data))
    with tarfile.open(target,'r:gz') as tar:
        if tar.getnames() != sorted(expected):
            raise ValueError("unexpected archive entries")
        for item in tar:
            if not item.isfile() or digest(tar.extractfile(item).read()) != expected[item.name]:
                raise ValueError("archive content")
    print("public files",len(expected),"bytes",target.stat().st_size,"SHA-256",digest(target.read_bytes()))

if __name__ == '__main__':
    work = Path('.build/apex' if '--apex' in sys.argv[2:] else '.build/v71').resolve()
    source = (Path.cwd() / (work / 'current').read_text().strip())
    if source.parent != work or not source.name.startswith('preview-'):
        raise ValueError("use output of preview-v7.mjs")
    package(source, work / 'checksums', Path(sys.argv[1]))

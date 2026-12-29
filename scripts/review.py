"""审查包只导出 HEAD 树和出处，不复制 Git 作者地址、配置、依赖或测试数据库。"""
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess as sp
import sys
import tempfile
import zipfile

def git(*args, cwd=None):
    return sp.check_output(['git', *args], cwd=cwd, stderr=sp.PIPE)

def fingerprint(data):
    return hashlib.sha256(data).hexdigest()

def scan(path, data):
    name = Path(path)
    if name.is_absolute() or '..' in name.parts or set(name.parts) & {
        '.build', '.dsh', '.runtime', 'design', 'dist', 'node_modules', 'secrets', '.git',
    } or name.name.startswith('.env') or name.suffix in {'.log', '.key', '.pem', '.sqlite', '.dump', '.zip'}:
        raise ValueError('文件不在许可范围 ' + path)
    if name.suffix == '.png':
        if not (path.startswith('docs/reports/comparison/') and data.startswith(b'\x89PNG\r\n\x1a\n')):
            raise ValueError('图片来源不明')
        return
    if name.suffix == '.json' and name.name == 'package-lock.json':
        lock = json.loads(data)
        # npm 自带 glob 弃用说明中有维护者的公开联系方式，单独统计。
        upstream = lock['packages']['node_modules/glob'].pop('deprecated', '')
        if '@' in upstream:
            notices.add(fingerprint(upstream.encode()))
        data = json.dumps(lock).encode()
    patterns = [
        rb'-----BEGIN (?:EC |RSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----',
        rb'\bsk-(?:ant-)?[\w-]{24,}\b',
        rb'\b(?:ghp_|github_pat_)[\w-]{28,}\b',
        rb'[\w.+-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,}',
        rb'\bMA-(?!XXXX-XXXX-XXXX-XXXX)[A-Z0-9]{4}(?:-[A-Z0-9]{4}){3}\b',
        rb'[?&](?:access_token|auth|token)=[0-9A-Za-z_-]{16,}',
        rb'''(?:apiKey|api_key|secret|passphrase|password)\s*[:=]\s*["'][A-Za-z0-9+/_=-]{28,}["']'''
    ]
    for i, rule in enumerate(patterns):
        if re.search(rule,data,re.I):
            raise ValueError('需人工核对 '+path+' 规则 '+str(i+1))
    data.decode()

def tree(cwd=None):
    result = {}
    for row in git('ls-tree','-r','-z','HEAD',cwd=cwd).split(b'\0'):
        if not row:
            continue
        meta, path = row.split(b'\t',1)
        mode, kind, obj = meta.split()
        if mode not in (b'100644', b'100755') or kind != b'blob':
            raise ValueError('拒绝外部路径')
        data = git('cat-file','blob',obj,cwd=cwd)
        scan(path.decode(),data)
        result[path.decode()] = data
    return result

notices = set()
seen = set()
for commit in git('rev-list','--all').splitlines():
    for row in git('ls-tree','-r','-z',commit).split(b'\0'):
        if not row or row in seen:
            continue
        seen.add(row)
        meta, path = row.split(b'\t',1)
        scan(path.decode(),git('cat-file','blob',meta.split()[2]))
print('history blobs:',len(seen),'public npm notices:',len(notices))
if '--check' in sys.argv:
    sys.exit()
if git('status','--porcelain'):
    raise RuntimeError('存在未提交内容')
tip = git('rev-parse','HEAD').strip().decode()
root = Path('.build').resolve()
root.mkdir(exist_ok=True)
original = tree()
archive = root / ('MoneyAgent官网_补验收_V1.1_20261229_'+tip[:10]+'.zip')
with tempfile.TemporaryDirectory(dir=root) as tmp:
    ref = Path(tmp)
    repo = ref/'review'
    git('init','-q','-b','main',str(repo))
    for path,data in original.items():
        f = repo/path
        f.parent.mkdir(exist_ok=True,parents=True)
        f.write_bytes(data)
        if git('ls-tree','HEAD','--',path).startswith(b'100755'):
            f.chmod(0o755)
    git('add','-f','.',cwd=repo)
    env = {**os.environ,'GIT_AUTHOR_NAME':'MoneyAgent','GIT_COMMITTER_NAME':'MoneyAgent',
           'GIT_AUTHOR_EMAIL':'review@localhost','GIT_COMMITTER_EMAIL':'review@localhost'}
    sp.run(['git','-c','commit.gpgSign=false','commit','-q','-m','Review snapshot '+tip],cwd=repo,env=env,check=True)
    if git('rev-parse','HEAD^{tree}')!=git('rev-parse','HEAD^{tree}',cwd=repo):
        raise ValueError('源码树不同')
    bundle = ref/'moneyagent-site.bundle'
    git('bundle','create',str(bundle),'main',cwd=repo)
    files = {p:b for p,b in original.items() if p.startswith('docs/reports/') and not p.endswith('-diff.png')}
    files['moneyagent-site.bundle'] = bundle.read_bytes()
    files['说明.md'] = ('# MoneyAgent 官网开工包 V1.2 的复查材料\n\n来源为私有仓库 moneyagent-site 的 '+tip+'。\n\n请先看 docs/reports/官网与授权总结.md。使用 git clone moneyagent-site.bundle 解出源码。为去掉提交人邮箱，只包含单次快照提交，源码树与原提交相同，历史保留在私有仓库。npm 锁文件按原样保留。设计原件仍在用户的 V1.2 包中。逐像素差图在 bundle 内。\n').encode()
    files['SHA256SUMS'] = ''.join(fingerprint(b)+'  '+f+'\n' for f,b in files.items()).encode()
    with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED) as z:
        for path,data in files.items():
            z.writestr(path,data)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None and sorted(z.namelist())==sorted(files)
        for path,data in files.items():
            assert z.read(path)==data
            if path!='moneyagent-site.bundle':
                scan(path,data)
        check = ref/'verify.bundle'
        check.write_bytes(z.read('moneyagent-site.bundle'))
    git('bundle','verify',str(check),cwd=repo)
    git('clone','--quiet','--bare',str(check),str(ref/'verification'))
    assert tree(ref/'verification')==original
print('checked',len(original),'paths,',len(files),'entries,',archive.name,archive.stat().st_size,fingerprint(archive.read_bytes()))

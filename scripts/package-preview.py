"""Build a user-owned offline walkthrough from verified files only."""
from pathlib import Path
import sys,os,json,hashlib,re,shutil,html
s=Path(__file__).resolve().parents[1]
d=s/'.build/v71'
out=Path(sys.argv[1])
out.mkdir(mode=0o700,exist_ok=False)
web=out/'moneyagent'
source=s/(d/'current').read_text()
assert source.resolve()==source and source.parent==d and source.name.startswith('preview-')
z={}
for line in (d/'checksums').read_text().splitlines():
 h,path=line.split('  ')
 assert re.fullmatch(r'[a-z0-9.-]+|(?:brand|fonts)/[a-z0-9.-]+',path) and not path.startswith('.')
 assert hashlib.sha256((source/path).read_bytes()).hexdigest()==h
 assert not (source/path).is_symlink()
 z[path]=h
 assert 'admin' not in path
 p=web/path
 p.parent.mkdir(exist_ok=True,parents=True)
 shutil.copyfile(source/path,p)
assert len([x for x in z if x.endswith('.html')])==17
(web/'files.json').write_text(json.dumps(z))
assert len(json.loads((d/'client-final/checks.json').read_text())['result'])==96
names='对话入口 确认策略 运行状态 策略列表 交易策略详情 提醒 已结束 事件记录 模拟成交 我的判断 资产 交易所 连接向导 限额 通用设置 授权 关于 停止确认 空状态 激活界面 凭证损坏 检查更新 更新限制 到期提示'.split()
target=out/'界面'
target.mkdir()
for w in [1440,1180,900,390]:
 for i in range(1,25):
  shutil.copyfile(d/f'client-final/客户端_{i:02}-{w}.png',target/f'{i}-{w}.png')
links=''.join(f'<option value="{n}">{n:02}　{html.escape(label)}</option>' for n,label in enumerate(names,1))
(out/'浏览客户端.html').write_text("""<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' file:"><title>MoneyAgent · 0.13.0 页面预览</title>
<style>*{box-sizing:border-box}body{margin:auto;font:15px -apple-system,sans-serif;color:#12283d;background:#eef2f7;max-width:1540px}header{padding:18px 3%}h1{font-size:19px}div{display:flex;align-items:center;gap:10px;flex-wrap:wrap}button,select{border-radius:7px;background:white;padding:8px 11px;font:inherit;border:1px solid #b9c8da;color:#123}button:not(:disabled){cursor:pointer}button:disabled{color:#999}img{display:block;margin:0 auto;max-width:100%}p{font-size:14px;line-height:1.65}</style>
<header><h1>MoneyAgent　0.13.0 界面预览</h1><div><button id="prev">上一页</button><select aria-label="场景" id="scene">"""+links+"""</select><button id="next">下一页</button><select aria-label="宽度" id="width"><option>1440</option><option>1180</option><option>900</option><option>390</option></select></div><p>这里展示本机用模拟账户生成的截图。图片内无法操作，聊天区域未接入模型。第 22、23 页展示当前的更新限制。桌面正式版保持原状。</p></header><img id="view" alt="界面截图"><script>
const [n,w]=document.querySelectorAll('select'),m=document.querySelector('img');n.value='4'
function show(delta=0){n.selectedIndex=Math.max(0,Math.min(23,n.selectedIndex+delta));m.src='界面/'+n.value+'-'+w.value+'.png';m.alt=n.selectedOptions[0].text;prev.disabled=n.selectedIndex===0;next.disabled=n.selectedIndex===23}
document.querySelector('#prev').onclick=()=>show(-1);document.querySelector('#next').onclick=()=>show(1);n.onchange=w.onchange=()=>show();show()
</script></html>""")
shutil.copyfile(s/'scripts/preview-local.py',out/'preview-local.py')
(out/'预览官网.command').write_text('#!/bin/zsh\nset -eu\ncd -- "${0:A:h}"\nexec /usr/bin/python3 -I -B preview-local.py\n')
(out/'预览官网.command').chmod(0o700)

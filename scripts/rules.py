import pathlib as p,re,json
rules=[]
section=''
for line in next(p.Path('docs/specs').glob('MoneyAgent*.md')).read_text().splitlines():
 m=re.match('^([一二三四五六七八九十]+)、',line)
 if m:
  section=m[1]; n=0;continue
 if not section or not line:continue
 m=re.match(r'^(\d+|[A-M]|[WC]\d+)[. ]+(.+)',line)
 if m:k,r=m.groups()
 else:n+=1;k='补'+str(n);r=line
 rules.append((section+'-'+k,r))
assert len(set(k for k,_ in rules))==len(rules)
status=json.loads(p.Path('docs/reports/status.json').read_text())
assert set(status)=={k for k,_ in rules} and len(rules)==156
assert all(len(v)==3 and all(v) for v in status.values())
out=['# 官网与授权逐条复核','', '跨阶段条款须全部有证据才计通过。每节未编号的段落从“补1”起计。','', '|编号|规则|代码或证据|测试|结果|','|---|---|---|---|---|']
for k,r in rules:
 s=status[k]
 assert s[0] in ['通过','失败','未做']
 out.append('|'+ '|'.join(x.replace('|','&#124;') for x in (k,r,s[1],s[2],s[0]))+'|')
p.Path('docs/reports/规则对照_官网与授权.md').write_text('\n'.join(out)+'\n')
print(len(rules),[sum(s[0]==t for s in status.values()) for t in ['通过','失败']])

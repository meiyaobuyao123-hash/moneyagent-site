"""检查合成测试产物和日志。只回报序号与类别。"""
import re,sys,pathlib
rules=[rb'-----BEGIN (?:EC |RSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----',
       rb'\bsk-(?:ant-)?[\w-]{24,}\b',rb'\b(?:ghp_|github_pat_)[\w-]{28,}\b',
       rb'[\w.+-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,}',
       rb'\bMA-(?!XXXX-XXXX-XXXX-XXXX)[A-Z0-9]{4}(?:-[A-Z0-9]{4}){3}\b',
       rb'[?&](?:access_token|auth|token)=[0-9A-Za-z_-]{16,}']
bad=0
for i,p in enumerate(sys.argv[1:]):
    buf=pathlib.Path(p).read_bytes()
    for k,r in enumerate(rules):
        if re.search(r,buf,re.I):
            print('artifact',i,'rule',k+1)
            bad=1
print('artifacts',len(sys.argv)-1,'flag',bad)
sys.exit(bad)

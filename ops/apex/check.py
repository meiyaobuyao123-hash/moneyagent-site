import json, sys, hashlib, urllib.request, urllib.error, http.cookiejar
client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
root="https://aitrading1000.com"
def query(path, data=None, status=200, csrf=None):
    headers={"Origin":root, "Content-Type":"application/json"}
    if csrf: headers["X-CSRF"]=csrf
    req=urllib.request.Request(root+path, None if data is None else json.dumps(data).encode(),headers)
    try: res=client.open(req,timeout=4)
    except urllib.error.HTTPError as error: res=error
    assert res.status==status and res.geturl()==req.full_url,path
    return res.read(1000000)
if sys.argv[1]=="original":
    for path,want in (("/",200),("/privacy-policy",200),("/moneyagent/",410)):
        try: res=client.open("https://www.ai100trading.cn"+path,timeout=7)
        except urllib.error.HTTPError as error: res=error
        assert res.status==want,path
        print(path,res.status,hashlib.sha256(res.read()).hexdigest())
else:
    assert b'MoneyAgent' in query("/")
    init=json.loads(query('/api/init'))
    assert json.loads(query('/api/quote',dict(kind="short",days=7),csrf=init["csrf"]))['amount']>0
    assert json.loads(query('/api/activate',{},400)).get('error')
    if sys.argv[1]=='first':
        assert not init['trial'] and not init['selling']
        query('/admin/',status=404)
        query('/api/simulate',{},404)
        for p in ('/purchase','/download','/contact','/terms','/risk','/privacy','/refund','/login'):
            assert b'MoneyAgent' in query(p)
    print("OK")

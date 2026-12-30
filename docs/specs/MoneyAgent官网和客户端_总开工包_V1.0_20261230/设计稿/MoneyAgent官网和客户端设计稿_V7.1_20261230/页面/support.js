// 设计稿预览用的小脚本，只为了双击就能看。正式网站不要用它。
class DCLogic{constructor(p){this.props=p||{};this.state={}}setState(s){Object.assign(this.state,typeof s==='function'?s(this.state):s);this.__r&&this.__r()}forceUpdate(){this.__r&&this.__r()}}
addEventListener('DOMContentLoaded',()=>{
const x=document.querySelector('x-dc'),hel=x.querySelector('helmet');while(hel&&hel.firstElementChild)document.head.append(hel.firstElementChild);hel&&hel.remove();
const tpl=[...x.childNodes],host=document.createElement('div');x.replaceWith(host);
const C=(0,eval)('('+document.querySelector('[data-dc-script]').textContent.trim()+')'),c=new C({});
const get=(sc,p)=>{p=p.trim();if(p==='true')return true;if(p==='false')return false;return p.split('.').reduce((o,k)=>o==null?o:o[k],sc)};
const one=/^\s*\{\{([^}]+)\}\}\s*$/,all=/\{\{([^}]+)\}\}/g;
function make(n,sc){if(n.nodeType===3)return[document.createTextNode(n.data.replace(all,(_,p)=>get(sc,p)??''))];if(n.nodeType!==1)return[];
const t=n.localName;if(t==='sc-if')return get(sc,n.getAttribute('value').match(one)[1])?[...n.childNodes].flatMap(k=>make(k,sc)):[];
if(t==='sc-for')return get(sc,n.getAttribute('list').match(one)[1]).flatMap((v,i)=>[...n.childNodes].flatMap(k=>make(k,Object.assign({},sc,{[n.getAttribute('as')]:v,$index:i}))));
const e=n.cloneNode(false);for(const{name,value}of[...n.attributes]){const m=value.match(one);if(name.startsWith('hint-')){e.removeAttribute(name);continue}if(!m){if(value.includes('{{'))e.setAttribute(name,value.replace(all,(_,p)=>get(sc,p)??''));continue}
const v=get(sc,m[1]);if(name==='ref'){e.removeAttribute(name);v&&v(e);continue}if(/^on/.test(name)){e.removeAttribute(name);v&&e.addEventListener(name.slice(2),v);continue}if(name==='checked'){e.removeAttribute(name);e.checked=!!v;continue}if(name==='value')e.value=v??'';e.setAttribute(name,v??'')}
e.append(...[...n.childNodes].flatMap(k=>make(k,sc)));return[e]}
c.__r=()=>{const a=document.activeElement,id=a&&a.id;host.replaceChildren(...tpl.flatMap(n=>make(n,c.renderVals())));if(id){const b=document.getElementById(id);if(b){b.focus();b.setSelectionRange&&b.type!=='checkbox'&&b.type!=='email'&&(function(e){try{e.setSelectionRange(b.value.length,b.value.length)}catch(_){}})(b)}}};c.__r();c.componentDidMount&&c.componentDidMount()});

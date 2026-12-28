// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Plain old JavaScript on purpose: TV browsers are often years behind.

const css = `
*{box-sizing:border-box;margin:0;padding:0}html,body{height:100%;overflow:hidden;background:#EEF2F8}
#tv{width:1920px;height:1080px;transform-origin:0 0;position:absolute;color:#10234A;font-family:Inter,"Segoe UI","Microsoft YaHei","Noto Sans SC","Noto Sans CJK SC",sans-serif}
header{height:170px;background:#14265C;color:#fff;display:flex;align-items:center;padding:0 48px}
.logo{height:122px}.hi{flex:1;display:flex;align-items:center;justify-content:center;margin:0 40px;min-width:0}
.hi div{text-align:center;min-width:0}.hi b{display:block;font-size:58px;line-height:1.2;overflow:hidden;max-height:140px}.hi.long b{font-size:42px}.hi span{font-size:27px;color:#C9D6F5}
.pic{height:116px;max-width:200px;border-radius:14px;background:#fff;margin:0 32px;padding:6px;flex:none}
.clock{text-align:right;flex:none}.clock b{font-size:66px;line-height:1.05;display:block}.clock span{font-size:24px;color:#C9D6F5}
main{display:flex;padding:26px 36px 0;height:854px}#left{width:1260px;margin-right:28px}#right{width:560px}
h2{font-size:32px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:baseline}h2 small{font-size:22px;color:#56657F;font-weight:500}
.head,.o{display:grid;grid-template-columns:124px 178px 208px 1fr 160px;grid-column-gap:24px;align-items:center;padding:0 22px}
.head{font-size:22px;color:#56657F;padding-bottom:8px}.head span:last-child{text-align:center}
.o{background:#fff;border:1px solid #D8E0EC;border-radius:14px;height:139px;margin-bottom:11px}.o>div{min-width:0}
.o img{width:122px;height:122px;display:block}.o .ph{width:208px;height:117px;border-radius:10px;overflow:hidden;position:relative;background:#E3E9F3}.o .ph img{width:208px;height:117px;object-fit:cover}.ph i{position:absolute;left:0;right:0;bottom:0;padding:2px 10px;background:rgba(10,22,50,.78);color:#fff;font-style:normal;font-size:19px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.o .ph.np{background:none;border:2px dashed #C3CEDF;color:#56657F;font-size:20px;text-align:center;line-height:113px}
.no{font-size:30px;font-weight:700}.no small{display:block;font-size:21px;color:#56657F;font-weight:500}
.name,.now,.no small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.name{font-size:32px;font-weight:700;line-height:1.25}.now{font-size:24px;margin:2px 0 9px}.now i{font-style:normal;color:#1C6FC4;font-weight:700}
.bar{display:flex}.bar u{height:12px;border-radius:6px;flex:1;background:#D5DDEA;text-decoration:none;margin-right:6px}.bar .d{background:#1F845A}.bar .c{background:#1C7ED6}
.st{text-align:center;font-size:23px;color:#56657F}.st b{display:block;font-size:46px;line-height:1.1;color:#10234A}.st.ok b{color:#1F845A}.st.warn b{color:#A54800}.st.late,.st.late b{color:#C9372C}.st.txt b{font-size:32px}
.t{background:#fff;border:1px solid #D8E0EC;border-radius:14px;padding:18px 24px;margin-bottom:14px;overflow-wrap:break-word;word-wrap:break-word}
.r{display:flex;justify-content:space-between;align-items:baseline;font-size:30px;font-weight:700}.r span:first-child{min-width:0}.r span:last-child{flex:none;margin-left:16px}
.t p{font-size:23px;color:#56657F;line-height:1.5;white-space:pre-line}.t p b{color:#10234A;font-weight:600}
.cd{font-size:52px;font-weight:700;line-height:1.15;color:#1C6FC4;font-variant-numeric:tabular-nums}.cd.txt{font-size:40px}
.soon{border:3px solid #E2A03F}.soon .cd{color:#A54800}.here .cd{color:#1F845A}.miss .cd{color:#C9372C}
.notice{background:#FFF6DB;border-color:#E2A03F}.notice .r{color:#7F4100}.notice p{color:#10234A;font-size:26px}
.none{font-size:26px;color:#56657F;padding:40px 22px}
footer{position:absolute;bottom:0;left:0;right:0;height:56px;display:flex;align-items:center;justify-content:space-between;padding:0 40px;font-size:22px;color:#56657F}
.off{color:#C9372C;font-weight:700}
#pair{position:absolute;top:0;left:0;right:0;bottom:0;background:#14265C;color:#fff;text-align:center;padding-top:190px}
#pair img{height:190px}#pair h1{font-size:46px;margin:50px 0 20px}#pair b{font-size:170px;letter-spacing:24px;display:block;margin:20px 0}#pair p{font-size:32px;color:#C9D6F5;line-height:1.6}
.hide{display:none!important}
`

const script = `
(function(){
var $=function(id){return document.getElementById(id)},data=null,skew=0,page=0,side=0,failed=0,link=null,pairId=null,timer=null
var zh={orders:'订单进度',side:'今日安排',scan:'扫码',no:'订单号',photo:'最新交付',nophoto:'还没有照片',today:'今天',yesterday:'昨天',detail:'详细',state:'状态',count:'进行中 {n} 张',step:'第 {a}/{b} 步',left:'还剩',over:'超时',days:'{n} 天',payment:'等付款',approval:'等审批',active:'进行中',none:'现在没有进行中的订单',nocard:'今天没有安排',arrived:'已到',late:'晚了 {n} 分钟',page:'第 {a} / {b} 页',foot:'扫二维码看订单详情，需要登录',off:'连接断开，正在重试，内容可能不是最新的',standard:'标准机',custom:'定制机',procurement:'采购销售',overhaul:'翻新机',free:'自定义'}
var en={orders:'Order progress',side:'Today',scan:'Scan',no:'Order',photo:'Latest work',nophoto:'No photo yet',today:'Today',yesterday:'Yesterday',detail:'Details',state:'Status',count:'{n} in progress',step:'Stage {a}/{b}',left:'Left',over:'Overdue',days:'{n} d',payment:'Awaiting payment',approval:'Awaiting approval',active:'In progress',none:'No orders in progress',nocard:'Nothing planned today',arrived:'Arrived',late:'{n} min late',page:'Page {a} / {b}',foot:'Scan the code for order details, sign-in required',off:'Connection lost, retrying. The content may be out of date',standard:'Standard',custom:'Custom',procurement:'Procurement',overhaul:'Overhaul',free:'Custom flow'}
function L(k,v){var s=(data&&data.language==='en'?en:zh)[k];for(var x in v||{})s=s.replace('{'+x+'}',v[x]);return s}
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined&&text!==null)e.textContent=text;for(var i=3;i<arguments.length;i++)if(arguments[i])e.appendChild(arguments[i]);return e}
function clear(e){while(e.firstChild)e.removeChild(e.firstChild)}
function two(n){return n<10?'0'+n:''+n}
function sg(t){return new Date(t+8*36e5)}
function now(){return new Date().getTime()+skew}
function fit(){var k=Math.min(innerWidth/1920,innerHeight/1080),s=$('tv').style;s.transform='scale('+k+')';s.left=(innerWidth-1920*k)/2+'px';s.top=(innerHeight-1080*k)/2+'px'}
window.onresize=fit;fit()
function store(v){try{if(v===undefined)return JSON.parse(localStorage.getItem('auraplex-tv'));if(v===null)localStorage.removeItem('auraplex-tv');else localStorage.setItem('auraplex-tv',JSON.stringify(v))}catch(e){return null}}
function call(method,url,headers,done){var r=new XMLHttpRequest();r.open(method,url);r.timeout=20000;for(var h in headers)r.setRequestHeader(h,headers[h]);var ended=false;function end(s){if(ended)return;ended=true;var b=null;try{b=JSON.parse(r.responseText)}catch(e){}done(s,b)}r.onload=function(){end(r.status)};r.onerror=r.ontimeout=function(){end(0)};r.send()}
var PER=5
function status(o){if(o.state==='overdue')return ['late',L('days',{n:o.days}),L('over')];if(o.state==='remaining')return [o.days<2?'warn':'ok',L('days',{n:o.days}),L('left')];return ['txt',L(o.state),'']}
var photos={}
function when(t){var a=sg(t),n=Math.floor((now()+8*36e5)/864e5)-Math.floor((t+8*36e5)/864e5),h=two(a.getUTCHours())+':'+two(a.getUTCMinutes());return n===0?L('today')+' '+h:n===1?L('yesterday')+' '+h:data.language==='en'?a.getUTCDate()+'/'+(a.getUTCMonth()+1):(a.getUTCMonth()+1)+'月'+a.getUTCDate()+'日'}
function photo(o){var p=o.photo;if(!p)return el('div','ph np',L('nophoto'))
var img=el('img');img.className='hide';var box=el('div','ph',null,img,el('i','',(p.stage?p.stage+' · ':'')+(p.at?when(p.at):'')))
function show(){img.src=photos[p.id];img.className=''}
if(photos[p.id])show();else if(link)call('GET','/tv-api/photo',{'x-tv-workspace':link.workspace,'x-tv-key':link.key,'x-tv-photo':p.id},function(s,b){if(s===200&&b&&/^data:image\\/jpeg;base64,/.test(b.src)){photos[p.id]=b.src;show()}})
return box}
function forget(){var keep={};data.orders.forEach(function(o){if(o.photo&&photos[o.photo.id])keep[o.photo.id]=photos[o.photo.id]});photos=keep}
function drawOrders(){var all=data.orders,pages=Math.max(1,Math.ceil(all.length/PER));page=page%pages;var list=$('list');clear(list)
if(!all.length)list.appendChild(el('p','none',L('none')))
all.slice(page*PER,page*PER+PER).forEach(function(o){var img=el('img');img.src=o.qr;var now_=el('div','now',L('step',{a:o.current+1,b:o.stages.length})+' · ',el('i','',o.stages[o.current]));if(o.step)now_.appendChild(document.createTextNode(' · '+o.step))
var bar=el('div','bar');o.stages.forEach(function(_,i){bar.appendChild(el('u',i<o.current?'d':i===o.current?'c':''))})
var s=status(o),st=el('div','st '+s[0],s[2],el('b','',s[1]))
var label=o.flowName||(o.flow&&(zh[o.flow]?L(o.flow):''))||''
list.appendChild(el('div','o',null,img,el('div','no',o.number,el('small','',label)),photo(o),el('div','',null,el('div','name',o.title),now_,bar),st))})
$('count').textContent=L('count',{n:all.length});$('page').textContent=pages>1?L('page',{a:page+1,b:pages}):''}
function line(k,v){return k||v?el('p','',k?k+(v?(data.language==='en'?': ':'：'):''):'',el('b','',v)):null}
function countdown(box,c){var l=Math.floor((c.at-now())/1000),h=Math.floor(l/3600),cd=box.querySelector('.cd'),cls='t'
if(c.status==='arrived'){cls+=' here';cd.className='cd txt';cd.textContent=L('arrived')}
else if(l<=-60){cls+=' miss';cd.className='cd txt';cd.textContent=L('late',{n:Math.floor(-l/60)})}
else{if(l<0){l=0;h=0}if(l<1800)cls+=' soon';cd.className='cd';cd.textContent=(h?two(h)+':':'')+two(Math.floor(l/60)%60)+':'+two(l%60)}
box.className=cls+(c.kind==='notice'?' notice':'')}
var live=[]
function card(c){var truck=c.kind==='pickup'||c.kind==='delivery',time='';if(c.at){var d=sg(c.at);time=two(d.getUTCHours())+':'+two(d.getUTCMinutes())}
var box=el('div','t'+(c.kind==='notice'?' notice':''),null,el('div','r',null,el('span','',(truck?'\\uD83D\\uDE9A ':c.kind==='notice'?'\\u26A0\\uFE0F ':'')+c.title),el('span','',time)))
if(c.at){box.appendChild(el('div','cd'));live.push([box,c])}
if(c.text)box.appendChild(el('p','',c.text));(c.lines||[]).forEach(function(x){var e=line(x.label,x.value);if(e)box.appendChild(e)})
if(c.at)countdown(box,c);return box}
function drawCards(){var box=$('cards'),all=data.cards;live=[];clear(box);if(!all.length){box.appendChild(el('p','none',L('nocard')));return}
if(side>=all.length)side=0;var i=side,room=770;box.next=0
for(;i<all.length;i++){var c=card(all[i]);box.appendChild(c);if(box.offsetHeight>room&&i>side){box.removeChild(c);break}}
box.next=i<all.length?i:0}
function drawHead(){$('welcome').textContent=data.welcome||'';$('subtitle').textContent=data.subtitle||'';$('hi').className='hi'+((data.welcome||'').length>18?' long':'')
var im=data.images||[];[0,1].forEach(function(i){var e=$('pic'+i),ok=im[i]&&/^data:image\\/(png|jpeg|webp);base64,/.test(im[i]);if(ok&&e.src!==im[i])e.src=im[i];e.className=ok?'pic':'hide'})
$('hOrders').textContent=L('orders');$('side').textContent=data.sideTitle||L('side');$('foot').textContent=L('foot');$('foot').className=''
var h=$('head').children;['scan','no','photo','detail','state'].forEach(function(k,i){h[i].textContent=L(k)})}
function tick(){var t=now(),d=sg(t);$('clock').textContent=two(d.getUTCHours())+':'+two(d.getUTCMinutes());var w=d.getUTCDay()
$('day').textContent=data&&data.language==='en'?['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][w]+' '+d.getUTCDate()+'/'+(d.getUTCMonth()+1)+'/'+d.getUTCFullYear():d.getUTCFullYear()+'年'+(d.getUTCMonth()+1)+'月'+d.getUTCDate()+'日 星期'+'日一二三四五六'.charAt(w)
live.forEach(function(x){countdown(x[0],x[1])})}
setInterval(tick,1000)
setInterval(function(){if(!data)return;page++;drawOrders();side=$('cards').next||0;drawCards()},12000)
function refresh(){if(!link)return;call('GET','/tv-api/board',{'x-tv-workspace':link.workspace,'x-tv-key':link.key},function(s,b){
if(s===200&&b){failed=0;data=b;skew=b.now-new Date().getTime();forget();drawHead();drawOrders();drawCards();tick();$('pair').className='hide'}
else if(s===403){store(null);link=null;data=null;live=[];pair();return}
else if(++failed>1){$('foot').textContent=L('off');$('foot').className='off'}
timer=setTimeout(refresh,10000)})}
function open(l){link=l;store(l);clearTimeout(timer);refresh()}
function pair(){$('pair').className='';$('code').textContent='······';call('POST','/tv-api/pair',{},function(s,b){if(s!==200||!b){setTimeout(pair,5000);return}pairId=b.id;$('code').textContent=b.code;poll()})}
function poll(){setTimeout(function(){call('GET','/tv-api/pair',{'x-tv-pair':pairId},function(s,b){if(s===200&&b&&b.key)open(b);else if(s===404)pair();else poll()})},3000)}
function fromHash(){var m=/^#([0-9a-f-]{36})\\/([0-9a-f]{48})$/.exec(location.hash);return m?{workspace:m[1],key:m[2]}:null}
function wake(){try{if(navigator.wakeLock)navigator.wakeLock.request('screen').catch(function(){})}catch(e){}}
wake();document.addEventListener('visibilitychange',function(){if(!document.hidden)wake()})
var first=fromHash()||store();if(first&&first.key)open(first);else pair()
// Take over a new version of this page once a day, only while the connection works.
setInterval(function(){if(data&&!failed&&sg(now()).getUTCHours()===4)location.reload()},36e5)
})()
`

export function tvPage (nonce: string): string {
  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Auraplex TV</title><link rel="icon" href="/auraplex/favicon.png?v=2"><style nonce="${nonce}">${css}</style></head><body><div id="tv">
<header><img class="logo" src="/auraplex/logo.png" alt="Auraplex"><div id="hi" class="hi"><img id="pic0" class="hide" alt=""><div><b id="welcome"></b><span id="subtitle"></span></div><img id="pic1" class="hide" alt=""></div><div class="clock"><b id="clock"></b><span id="day"></span></div></header>
<main><section id="left"><h2><span id="hOrders"></span><small id="count"></small></h2><div id="head" class="head"><span></span><span></span><span></span><span></span><span></span></div><div id="list"></div></section><section id="right"><h2><span id="side"></span></h2><div id="cards"></div></section></main>
<footer><span id="foot"></span><span id="page"></span></footer>
<div id="pair" class="hide"><img src="/auraplex/logo.png" alt=""><h1>在系统里输入这个号码，连接这台电视</h1><b id="code"></b><p>订单 → 电视屏幕 → 连接电视<br>Orders → TV screen → Connect a TV</p></div>
</div><script nonce="${nonce}">${script}</script></body></html>`
}

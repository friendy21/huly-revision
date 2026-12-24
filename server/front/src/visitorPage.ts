// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Plain old JavaScript on purpose: visitors come with any phone.

const css = `
*{box-sizing:border-box;margin:0}html{-webkit-text-size-adjust:100%}body{background:#EEF2F8;color:#10234A;font:16px/1.5 Inter,"Segoe UI","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;overflow-wrap:break-word;word-wrap:break-word}
header{background:#14265C;color:#fff;padding:20px 20px 24px}header div,main{max-width:640px;margin:0 auto}
header small{color:#C9D6F5;letter-spacing:.06em}h1{font-size:26px;line-height:1.25}header p{font-size:18px}
main{padding:18px 16px 40px}section{background:#fff;border:1px solid #D8E0EC;border-radius:14px;padding:18px;margin-bottom:14px}
h2{font-size:18px;margin-bottom:12px}ol{list-style:none;padding:0}
li{display:flex;align-items:center;min-height:44px;position:relative}li i{flex:none;width:28px;height:28px;margin-right:12px;border-radius:50%;border:2px solid #B9C5D8;background:#fff;color:#56657F;font:600 14px/24px sans-serif;text-align:center;position:relative;z-index:1}
li:not(:last-child):after{content:"";position:absolute;left:13px;top:50%;height:100%;width:2px;background:#D5DDEA}
li span{min-width:0}li em{margin-left:auto;padding-left:12px;flex:none;font-style:normal;font-size:14px;color:#56657F}
.done i{background:#1F845A;border-color:#1F845A;color:#fff}.active i{background:#1C6FC4;border-color:#1C6FC4;color:#fff}.active{font-weight:700}.active em{color:#1C6FC4}
.when small{color:#56657F;display:block}.when b{font-size:20px}
figure{margin-bottom:16px}figure:last-child{margin-bottom:0}figure div{background:#E3E9F3;border-radius:10px;overflow:hidden;min-height:120px}img{display:block;width:100%;height:auto}figcaption{font-size:14px;color:#56657F;margin-top:6px}
#message{text-align:center;padding:48px 20px}.hide{display:none}
`

const script = `
(function(){
var $=function(id){return document.getElementById(id)},zh=/^zh/i.test(navigator.language||''),shown='',photos={}
function L(a,b){return zh?a:b}
document.documentElement.lang=zh?'zh':'en'
var parts=location.hash.slice(1).split('.'),headers={'x-visit-workspace':parts[0]||'','x-visit-key':parts[1]||''}
function call(url,extra,done){var r=new XMLHttpRequest();r.open('GET',url);r.timeout=20000;var h;for(h in headers)r.setRequestHeader(h,headers[h]);for(h in extra)r.setRequestHeader(h,extra[h])
var ended=false;function end(s){if(ended)return;ended=true;var b=null;try{b=JSON.parse(r.responseText)}catch(e){}done(s,b)}
r.onload=function(){end(r.status)};r.onerror=r.ontimeout=function(){end(0)};r.send()}
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined&&text!==null)e.textContent=text;return e}
function clear(e){while(e.firstChild)e.removeChild(e.firstChild)}
function date(t,time){var d=new Date(t+8*36e5),p=function(n){return n<10?'0'+n:''+n},m=d.getUTCMonth()+1,s=zh?d.getUTCFullYear()+'年'+m+'月'+d.getUTCDate()+'日':d.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1]+' '+d.getUTCFullYear();return time?s+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes()):s}
function message(text){$('message').textContent=text;$('message').className='';$('order').className='hide'}
function draw(o){
document.title=o.number;$('number').textContent=o.number;$('title').textContent=o.title
$('step').textContent=o.done?L('全部完成','All done'):L('第 '+(o.current+1)+' 步，共 '+o.stages.length+' 步','Step '+(o.current+1)+' of '+o.stages.length)
var list=$('stages');clear(list)
o.stages.forEach(function(s,i){var li=el('li',s.state);li.appendChild(el('i','',s.state==='done'?'\\u2713':i+1));li.appendChild(el('span','',s.name));if(s.state==='active')li.appendChild(el('em','',L('进行中','In progress')));list.appendChild(li)})
$('when').className=o.expected?'when':'hide';$('whenLabel').textContent=L('预计完成','Expected to be finished');$('whenDate').textContent=o.expected?date(o.expected):''
$('photos').className=o.photos.length?'':'hide';$('photosTitle').textContent=L('进展照片','Progress photos')
var ids=o.photos.map(function(p){return p.id}).join();if(ids!==shown){shown=ids;var box=$('pictures');clear(box)
o.photos.forEach(function(p){var f=el('figure'),d=el('div'),img=el('img');img.alt=p.stage||'';d.appendChild(img);f.appendChild(d);f.appendChild(el('figcaption','',(p.stage?p.stage+' · ':'')+(p.at?date(p.at,true):'')));box.appendChild(f)
function show(){img.src=photos[p.id]}
if(photos[p.id])show();else call('/visit-api/photo',{'x-visit-photo':p.id},function(s,b){if(s===200&&b&&/^data:image\\/jpeg;base64,/.test(b.src)){photos[p.id]=b.src;show()}else{f.className='hide';shown=''}})})}
$('message').className='hide';$('order').className=''}
var seen=false
function load(){call('/visit-api/order',{},function(s,b){
if(s===200&&b){seen=true;draw(b)}
else if(s===403)message(L('这个链接已经关闭，或者不完整。请向我们拿新的二维码。','This link is closed or incomplete. Please ask us for a new QR code.'))
else if(!seen)message(L('现在连不上，会自动再试。','Cannot connect right now. Trying again.'))})}
message(L('正在打开','Loading'));load();setInterval(function(){if(!document.hidden)load()},60000)
window.onhashchange=function(){location.reload()}
})()
`

export function visitorPage (nonce: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Auraplex</title><style nonce="${nonce}">${css}</style></head>
<body><header><div><small>AURAPLEX</small><h1 id="number"></h1><p id="title"></p></div></header>
<main><section id="message" role="status"></section><div id="order" class="hide">
<section><h2 id="step"></h2><ol id="stages"></ol></section>
<section id="when" class="hide"><small id="whenLabel"></small><b id="whenDate"></b></section>
<section id="photos" class="hide"><h2 id="photosTitle"></h2><div id="pictures"></div></section>
</div></main><script nonce="${nonce}">${script}</script></body></html>`
}

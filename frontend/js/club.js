(() => {
 const themes = ['jade','paper','normal'];
 function theme(name){
   document.documentElement.dataset.theme=themes.includes(name)?name:'jade';
 }
 try {theme(localStorage.getItem('hub.theme'))} catch {theme('jade')}
 window.setClubTheme=name=>{
   theme(name);
   try {localStorage.setItem('hub.theme',name)} catch {}
 };
 const tokens=['🃏','♠️','♦️','👑','🦊','🦁','🦅','🐺','🎯','⚡','🔥','🧠','🌴','🌙','🐱','🐼'];
 const names=['Jester','Spy','Merchant','Queen','Fox','Lion','Eagle','Wolf','Scout','Robot','Phoenix','Professor','Falconer','Moon','Pirate','Panda'];
 const ar=['المهرج','الجاسوسة','التاجر','الملكة','الثعلب','الأسد','النسر','الذئب','الكشافة','الروبوت','العنقاء','الأستاذ','الصقّار','قمر','القرصان','الباندا'];
 window.clubTokens=tokens;
 window.portrait=token=>{
   const i=Math.max(0,tokens.indexOf(token));
   return '<i role="img" aria-label="'+(document.documentElement.lang==='ar'?ar:names)[i]+'" class="portrait" style="background-position:'+((i%4)*100/3)+'% '+(Math.floor(i/4)*100/3)+'%"></i>';
 };
 // Event properties replace previous handlers when a retained element changes context.
 window.pageEvent=(node,type,fn)=>{if(node)node['on'+type]=fn};
 const key=n=>n.nodeType===1?n.tagName+'|'+(n.id||n.dataset.opt||n.dataset.cover||n.dataset.nav||''):n.nodeType;
 function sync(node,fresh){
   if(node.isEqualNode(fresh))return;
   if(node.nodeType!==1){node.nodeValue=fresh.nodeValue;return}
   for(const a of [...node.attributes]){
     if(!fresh.hasAttribute(a.name) && !(['DIALOG','DETAILS'].includes(node.tagName) && a.name==='open'))node.removeAttribute(a.name);
   }
   for(const a of fresh.attributes)if(node.getAttribute(a.name)!==a.value)node.setAttribute(a.name,a.value);
   if(node.id==='mfTime')return;
   children(node,fresh);
 }
 function children(parent,source){
   let at=parent.firstChild;
   for(const next of [...source.childNodes]){
     if(at && key(at)!==key(next) && at.nextSibling && key(at.nextSibling)===key(next)){
       const old=at;at=at.nextSibling;old.remove();
     }
     if(!at||key(at)!==key(next)){parent.insertBefore(next,at);continue}
     sync(at,next);at=at.nextSibling;
   }
   while(at){const old=at;at=at.nextSibling;old.remove()}
 }
 let page,markup,revision;
 window.drawClubPage=(root,context,html,rev)=>{
   if(page!==context){
     root.innerHTML=html;
   }else if(markup!==html){
     const tpl=document.createElement('template');
     tpl.innerHTML=html;
     children(root,tpl.content);
   }else if(revision===rev)return false;
   revision=rev;
   page=context;markup=html;
   return true;
 };
})();

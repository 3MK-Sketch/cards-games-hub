window.PaperPop=(()=>{
 const modes=['Classic','Flip','No Mercy'], animals=['🦁','🐧','🐰','🦊','🐼','🐸','🐯','🐨','🐶','🐱'];
 const colors=['Red','Yellow','Green','Blue'], signs=['●','▲','■','◆'];
 const pref=(r,k)=>Number(localStorage.getItem('pop.'+r.youId+k))||0;
 const title=(p,r,e)=>animals[r.players.indexOf(p)]+' '+e(p.name);
 const rules=(m,ar)=>ar?('طابق اللون أو الرمز أو رمز البطاقة السابقة، أو اسحب لتمرير الدور. ↔ عكس، ⊘ تخطي، ✿ اختيار اللون. '+(m==='Flip'?'⇅ يقلب الطاولة. في الليل يمكنك أيضاً مطابقة رقمين مجموعهما ٩. ⏭ دور إضافي.':m==='No Mercy'?'اجمع بطاقات السحب حتى ٢٠ أو اسحب المجموع. ⧉ تخلص من نفس اللون.':'بطاقة السحب تجعل التالي يسحب ويفقد دوره.')+' أول من ينهي أوراقه يفوز. عند ٢٥ ورقة أو ٨٠ دوراً يفوز صاحب أقل عدد والتعادل حسب ترتيب الدور القادم. المغادرة تنهي الجولة.'):
 'Match color, symbol or the Echo symbol. Draw to pass. ↔ reverses, ⊘ skips, ✿ chooses color. '+(m==='Flip'?'⇅ switches sides. At night you can also match numbers that total 9. ⏭ plays again. Draw cards skip the recipient.':m==='No Mercy'?'Stack any + card until the total reaches 20 or more, then draw. ⧉ clears its color from your hand. +6 and +10 choose color.':'Draw cards make the next player draw and miss a turn.')+' Empty your hand to win. At 25 cards or 80 turns, fewest wins. Ties favor the next in turn order. Leaving ends the round.';
 const theme=r=>'pp mode'+modes.indexOf(r.settings.mode)+' env'+pref(r,'env')+' back'+pref(r,'back')+(r.game?.dark?' night':'');
 const back=()=>'<span class="pc rear"><b>❖</b></span>';
 const icon=k=>({R:'↔',S:'⊘',F:'⇅',A:'⏭',D:'⧉',W:'✿'}[k]||k);
 function face(c){
  let k=c.slice(1),v=icon(k),wild=['W','+6','+10'].includes(k);
  return `<span class="pc face c${c[0]} ${wild?'wild':''}"><small>${v}<i>${signs[c[0]]}</i></small><b style="font-size:${v.length===3?42:v.length===2?57:86}cqw">${v}</b><small>${v}<i>${signs[c[0]]}</i></small></span>`;
 }
 function settings(r,ar){
  return [['env',ar?'الطاولة':'Table',ar?['أشعة','مدار']:['Sunburst','Orbit']],['back',ar?'ظهر الورق':'Card back',ar?['مربعات','خطوط','نجوم']:['Check','Stripe','Stars']]].map(([k,label,opts])=>
   `<strong>${label}</strong><div class="choices">${opts.map((x,i)=>`<button data-pref="${k}" value="${i}" aria-pressed="${pref(r,k)===i}" class="${k+i}">${k==='back'?back():'<span class="swatch"></span>'}${x}</button>`).join('')}</div>`).join('');
 }
 function lobby(r,f,e,l){
  let ar=l==='ar',host=r.youId===r.hostId,me=r.players.find(p=>p.id===r.youId);
  return `<div class="${theme(r)}"><header class="lobby-header"><h2>${e(r.name)} · Paper Pop</h2><button class="btn btn--secondary" id="lobbyCopyCodeBtn">⧉ ${e(r.code)}</button><button class="btn btn--danger" id="lobbyLeaveBtn">${ar?'مغادرة':'Leave'}</button></header>
  <div class="popgrid"><section><h3>${ar?'دعوة الأصدقاء':'Invite friends'}</h3>${r.players.length<r.maxPlayers?f:'Full'}</section>
  <section><h3>${ar?'اللاعبون':'Players'} · ${r.players.length}/${r.maxPlayers}</h3>
  ${r.players.map(p=>`<div class="seat"><strong>${title(p,r,e)} ${p.isHost?'👑':''}</strong><span>${p.ready?'✅':'…'} ${host&&!p.isHost?`<button class="btn" data-kick-id="${p.id}">×</button>`:''}</span></div>`).join('')}
  <button class="btn btn--primary btn--lg" ${host?'data-move="start"':'id="lobbyToggleReadyBtn"'}>${host?(ar?'ابدأ':'Start round'):me.ready?(ar?'إلغاء الجاهزية':'Unready'):(ar?'جاهز':'Ready')}</button><p>${rules(r.settings.mode,ar)}</p></section>
  <section><h3>${ar?'إعدادات اللعبة':'Game settings'}</h3><div class="choices">${modes.map(m=>`<button data-move="mode" value="${m}" aria-pressed="${m===r.settings.mode}" ${host?'':'disabled'}>${m}</button>`).join('')}</div>
  <h3>${ar?'مظهري':'My view'}</h3>${settings(r,ar)}</section></div></div>`;
 }
 function table(r,e,l){
  const ar=l==='ar',g=r.game,me=r.youId,active=g.turn===me&&!g.winner;
  const who=id=>title(r.players.find(p=>p.id===id),r,e);
  let j=g.order.indexOf(me),others=g.order.slice(j+1).concat(g.order.slice(0,j));
  const seats=others.map((id,i)=>`<div class="op ${g.turn===id?'lit':''}"><label>${who(id)} · ${g.counts[id]===1?"POP!":g.counts[id]}</label><div>${back().repeat(Math.min(7,g.counts[id]))}</div></div>`).join('');
  const hand=g.hand.map((c,i)=>{
   let k=c.slice(1),ok=g.debt?g.debt<20&&k.startsWith('+'):['W','+6','+10',g.top.slice(1),g.echo.slice(1)].includes(k)||c[0]===g.top[0]||(g.dark&&Number(k)+Number(g.top.slice(1))===9);
   return `<button style="--angle:${(i-3)*2}deg;--lift:${(i-3)**2}px" data-move="play" value="${i}" ${active&&ok?'':'disabled'}>${face(c)}</button>`;
  }).join('');
  return `<div class="${theme(r)} stage" dir="ltr"><div class="pbar"><strong>Paper Pop · ${r.settings.mode} ${g.dark?'☾':''}</strong><span>${g.moves}/80</span><button id="ppOptions">⚙ ${ar?'خيارات':'Options'}</button></div>
  <div class="rivals n${others.length}">${seats}</div>
  <div class="ring"><span>${g.dir===1?'↻':'↺'}</span><button data-move="draw" ${active?'':'disabled'}>${back()}<label>${ar?'اسحب':'Draw'} ${g.debt||''}</label></button>${face(g.top)}<label>Echo<br>${icon(g.echo.slice(1))||'–'}</label></div>
  <div class="pbar"><label>${who(me)} · ${g.hand.length}</label><label>${g.winner?'🏆 '+who(g.winner):active?(ar?'دورك':'YOUR TURN'):'▶ '+who(g.turn)}</label><label class="${g.hand.length===1?'popcall':''}">${g.hand.length===1?'POP!':g.debt?'+'+g.debt:g.message}</label></div>
  <div class="mycards">${hand}</div>
  ${g.winner?`<div class="finish">🏆 ${who(g.winner)} · ${g.message} ${me===r.hostId?'<button data-move="reset">Lobby</button>':'Waiting for host'}</div>`:''}
  <dialog id="popOptions"><button class="btn" data-close>✕</button>${settings(r,ar)}<p>${rules(r.settings.mode,ar)}</p>${me===r.hostId?'<button class="btn btn--secondary" data-move="reset">Reset to lobby</button>':''}<button class="btn btn--danger" data-move="leave">${ar?'مغادرة':'Leave'}</button></dialog>
  <dialog id="shade"><button data-close>×</button>${(g.dark?['Pink','Orange','Teal','Purple']:colors).map((x,i)=>`<button data-color="${i}" class="c${i}" style="background:var(--ink)">${x}</button>`).join('')}</dialog></div>`;
 }
 function bind(r,socket,toast,render,leave){
  let root=document.querySelector('.pp'),pending;
  if(!root)return;
  root.onclick=async ev=>{
   const b=ev.target.closest('button');if(!b)return;
   const {move,close,pref,color}=b.dataset;
   if(close!=null)return b.closest('dialog').close();
   if(b.id==='ppOptions')return root.querySelector('#popOptions').showModal();
   if(pref){localStorage.setItem('pop.'+r.youId+pref,b.value);render();if(r.game)document.querySelector('#popOptions').showModal();return}
   if(move==='leave')return confirm('Leaving ends the round for everyone. Leave?')&&leave();
   if(move==='reset'&&!r.game.winner&&!confirm('End round for everyone?'))return;
   if(!move&&color==null)return;
   if(move==='play'&&['W','+6','+10'].includes(r.game.hand[b.value].slice(1))){
    pending=b.value;return root.querySelector('#shade').showModal();
   }
   b.disabled=true;
   const res=await socket.request(move==='reset'?'game:return_lobby':'pop',{action:move||'play',value:color==null?b.value:pending+':'+color,rev:r.game?.rev});
   if(!res.ok){toast(res.error,'error');b.disabled=false}
  };
 }
 return {lobby,table,bind};
})();

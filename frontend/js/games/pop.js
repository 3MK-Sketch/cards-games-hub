window.PaperPop=(()=>{
 const modes=['Classic','Flip','No Mercy'], animals=['🦁','🐧','🐰','🦊','🐼','🐸','🐯','🐨','🐶','🐱'];
 const colors=['Red','Yellow','Green','Blue'], signs=['●','▲','■','◆'];
 const pref=(r,k)=>Number(localStorage.getItem('pop.'+r.youId+k))||0;
 const title=(p,r,e)=>portrait(p?.avatarEmoji)+' '+e(p?.name||'—');
 const baseRules=(m,ar)=>ar?
 'طابق اللون أو الرمز أو رمز البطاقة السابقة. عند تراكم السحب، العب بطاقة سحب مساوية لآخر بطاقة أو أعلى منها، أو اسحب المجموع ومرر الدور. ↔ عكس، ⊘ تخطي، ✿ اختيار اللون. '+(m==='No Mercy'?'٧ تبديل مع لاعب تختاره، ٠ تمرير حسب الاتجاه. اسحب حتى تستطيع اللعب. ⏭ تخطي الجميع، ↔+4 عكس وسحب أربع، ◎ يختار التالي لوناً ويسحب حتى يظهر. ⧉ تخلص من نفس اللون. إذا تجاوزت ٢٥ بطاقة تصبح متفرجاً. يفوز آخر لاعب باقٍ أو من ينهي أوراقه أولاً.':(m==='Flip'?'النهار +1 و+2 حرة، الليل +5 و✿+ للسحب حتى اللون المختار. ⇅ يقلب جميع البطاقات. في الليل يمكنك مطابقة رقمين مجموعهما ٩. ⏭ دور إضافي. ':'')+'أنهِ أوراقك للفوز. عند ٢٥ ورقة أو ٨٠ دوراً يفوز صاحب أقل عدد.'):
 'Match color, symbol or Echo. ↔ reverses, ⊘ skips, ✿ picks a color. Stack a draw card equal to or higher than the last draw card, or draw the total and pass. Empty your hand to win. '+(m==='No Mercy'?'7 swaps hands with your chosen opponent. 0 passes hands in play order. Draw until playable, then play. ⏭ skips everyone. ↔+4 reverses and stacks four. ◎ lets the next player choose a color and draw until it appears. ⧉ clears one color. Above 25 cards you become a spectator. The last player standing wins.':(m==='Flip'?'Light has +1 and wild +2. Night has +5 and ✿+ forces draws until the chosen color. ⇅ swaps faces. At night numbers can also total 9. ⏭ plays again. ':'')+'At 25 cards or 80 turns, fewest wins. Ties follow turn order.');
 const rules=(m,ar)=>{
  const text=baseRules(m,ar);
  if(m!=='Flip')return text;
  return text.replace(/Stack a draw card[^.]*\.|عند تراكم السحب[^.]*\./,ar?'اسحب ومرر الدور. تحدّ بطاقة +2 الحرة أو ✿+ إذا كان لدى اللاعب اللون السابق. إذا أخطأت تسحب ورقتين إضافيتين.':'Draw and miss your turn. Challenge wild +2 or ✿+ if the player held the previous color. If correct, they draw and you play. Otherwise draw two extra.');
 };
 const theme=r=>'pp mode'+modes.indexOf(r.settings.mode)+' env'+pref(r,'env')+' back'+pref(r,'back')+(r.game?.dark?' night':'');
 const back=()=>'<span class="pc rear"><b>❖</b></span>';
 const icon=k=>({X:'↔+4',C:'✿+',Q:'◎',R:'↔',S:'⊘',F:'⇅',A:'⏭',D:'⧉',W:'✿'}[k]||k);
 const black=(k,m)=>['W','+6','+10','X','Q','C'].includes(k)||(k==='+4'&&m!=='No Mercy')||(k==='+2'&&m==='Flip');
 function face(c,m,top=false){
  let k=c.slice(1),v=icon(k),wild=black(k,m);
  return `<span style="--chosen:var(--ink)" class="pc face c${c[0]} ${wild?(top?'wild chosen':'wild'):''}"><small>${v}<i>${wild&&!top?'':signs[c[0]]}</i></small><b style="font-size:${v.length===3?42:v.length===2?57:86}cqw">${v}</b><small>${v}<i>${wild&&!top?'':signs[c[0]]}</i></small></span>`;
 }
 function guide(m,ar){
  if(m==='Classic')return '';
  const names={R:['Reverse','عكس'],S:['Skip','تخطّ'],A:['Skip Everyone','تخطي الجميع'],F:['Flip','قلب'],W:['Wild','تغيير اللون'],C:['Wild Draw Color','سحب حتى اللون'],X:['Wild Reverse +4','عكس حر +4'],Q:['Color Roulette','روليت الألوان'],D:['Discard All','تخلص من اللون'],7:['Swap hands','تبادل'],0:['Pass hands','تمرير']};
  const groups=m==='Flip'?[[ar?'النهار':'Light','+1 R S W +2 F'],[ar?'الليل':'Dark','+5 R A W C F']]:[['No Mercy','+2 +4 S R D A X +6 +10 Q 7 0']];
  return `<details class="cardguide"><summary>${ar?'دليل البطاقات':'Card guide'}</summary>${groups.map(([heading,list])=>`<h4>${heading}</h4><div>${list.split(' ').map(k=>{
   const name=names[k]?.[ar?1:0]||((black(k,m)?(ar?'حر ':'Wild '):'')+(ar?'سحب ':'Draw ')+k);
   return `<label>${face('0'+k,m)}<span>${name}</span></label>`;
  }).join('')}</div>`).join('')}</details>`;
 }
 function settings(r,ar){
  return guide(r.settings.mode,ar)+[['env',ar?'الطاولة':'Table',ar?['أشعة','مدار']:['Sunburst','Orbit']],['back',ar?'ظهر الورق':'Card back',ar?['مربعات','خطوط','نجوم']:['Check','Stripe','Stars']]].map(([k,label,opts])=>
   `<strong>${label}</strong><div class="choices">${opts.map((x,i)=>`<button data-pref="${k}" value="${i}" aria-pressed="${pref(r,k)===i}" class="${k+i}">${k==='back'?back():'<span class="swatch"></span>'}${x}</button>`).join('')}</div>`).join('');
 }
 function lobby(r,f,e,l){
  let ar=l==='ar',host=r.youId===r.hostId,me=r.players.find(p=>p.id===r.youId);
 const canStart=r.players.length>=2;
 const label=(en,a)=>ar?a:en;
 return `<div class="${theme(r)} view-panel pop-room">
 <header class="lobby-header"><div class="lobby-header__info"><h2>${e(r.name)}</h2><div class="lobby-header__sub"><span class="badge badge--gold">Paper Pop · ${r.settings.mode}</span><span>${r.isPublic?label('🌐 Public','🌐 عامة'):label('🔒 Private','🔒 خاصة')}</span><span>👥 ${r.players.length}/${r.maxPlayers}</span></div></div>
 <div class="room-code-box"><div><div class="room-code-box__label">${label('Room code','رمز الغرفة')}</div><div class="room-code-box__value">${e(r.code)}</div></div><button class="btn btn--secondary btn--sm" id="lobbyCopyCodeBtn">📋 ${label('Copy code','نسخ الرمز')}</button></div></header>
 <div class="lobby-grid">
 <section class="team-panel team-panel--blue"><div class="team-panel__head"><h3 class="team-panel__title">👥 ${label('Players','اللاعبون')}</h3><span class="badge badge--blue">${r.players.length} ${label('players','لاعبون')}</span></div>
 <div class="roster">${Array.from({length:r.maxPlayers},(_,i)=>{
 const p=r.players[i];return p?`<div class="seat ${p.id===r.youId?'self':''}"><div><strong>${title(p,r,e)}</strong> ${p.isHost?'<span class="badge badge--gold">👑</span>':''} ${p.id===r.youId?label('· You','· أنت'):''}<div class="player-chip__sub">${p.connected===false?label('Offline','غير متصل'):label('Online','متصل')}</div></div>${host&&!p.isHost?`<button class="btn btn--secondary btn--sm" aria-label="Remove" data-kick-id="${p.id}">×</button>`:''}</div>`:`<div class="seat vacant">＋ ${label('Open seat','مقعد متاح')} ${i+1}</div>`}).join('')}</div></section>
 <aside class="lobby-controls"><div class="surface"><h4>${host?label('Host controls','تحكم المضيف'):label('Game settings','إعدادات اللعبة')}</h4>
 <div class="choices">${modes.map(m=>`<button data-move="mode" value="${m}" aria-pressed="${m===r.settings.mode}" ${host?'':'disabled'}>${m}</button>`).join('')}</div>
 <div class="lobby-requirement">${canStart?label('Host can start','يمكن للمضيف البدء'):label('At least two players','لاعبان على الأقل')}</div>
 <div class="pp-actions">
 ${host?`<button class="btn btn--primary" data-move="start" ${canStart?'':'disabled'}>🚀 ${label('Start game','ابدأ اللعب')}</button>`:''}
 <button class="btn btn--danger" id="lobbyLeaveBtn">${label('Leave room','مغادرة الغرفة')}</button></div></div>
 <div class="surface">${settings(r,ar)}<details><summary>${label('How to play','طريقة اللعب')}</summary><p>${rules(r.settings.mode,ar)}</p></details></div>
 <div class="surface lobby-invite-panel"><h4>👥 ${label('Your friends','أصدقاؤك')}</h4>${r.players.length<r.maxPlayers?f:label('Full','مكتملة')}</div></aside></div></div>`;
 }
 let lastRevision='';
 function table(r,e,l){
  const ar=l==='ar',g=r.game,me=r.youId,active=g.turn===me&&!g.winner&&!g.ended;
  const out=g.eliminated||[],mercy=r.settings.mode==="No Mercy";
  const who=id=>title(r.players.find(p=>p.id===id),r,e);
  let j=g.order.indexOf(me),others=g.order.slice(j+1).concat(g.order.slice(0,j)).filter(id=>!out.includes(id));
  const seats=others.map((id,i)=>`<div class="op ${g.opposite?.[id]?.length?"flipfaces":""} ${g.turn===id?'lit':''}"><label>${who(id)} · ${g.counts[id]===1?"POP!":g.counts[id]}</label><div>${g.opposite?.[id]?.length?g.opposite[id].map(c=>face(c,r.settings.mode)).join(''):back().repeat(Math.min(7,g.counts[id]))}</div></div>`).join('');
  let playable=false;
  const drawValue=k=>k==='X'?4:Number(k);
  const hand=g.hand.map((c,i)=>{
   let k=c.slice(1),ok=!g.roulette&&(g.debt?r.settings.mode!=='Flip'&&g.debt>0&&(k==='X'||k.startsWith('+'))&&drawValue(k)>=drawValue(g.top.slice(1)):black(k,r.settings.mode)||[g.top.slice(1),g.echo.slice(1)].includes(k)||c[0]===g.top[0]||(g.dark&&Number(k)+Number(g.top.slice(1))===9));
   playable ||= ok;
   return `<button style="--angle:${(i-3)*2}deg;--lift:${(i-3)**2}px" data-move="play" value="${i}" ${active&&ok?'':'disabled'}>${face(c,r.settings.mode)}</button>`;
  }).join('');
  const host=me===r.hostId,done=g.winner||g.ended;
  const fresh=g.rev!==lastRevision&&g.moves>0&&!done;
  lastRevision=g.rev;
  const specialZero=mercy&&g.message==='Played 0';
  const popup=fresh&&(specialZero||/^Played (?:[RASFWD]|[+][0-9]+)$/.test(g.message));
  const action=specialZero?(ar?'صفر!':'Zero!'):({'Played F':'Flip!','Played R':'Reverse!','Played A':'Play again!','Played S':'Skipped!','Played W':'Wild!','Played D':'Color sweep!'})[g.message]||g.message.replace('Played +','Draw +');
  const exit=host?`<button data-move="reset">${ar?'العودة للغرفة':'Return to lobby'}</button>`:`<button data-move="leave">${ar?'مغادرة':'Leave room'}</button>`;
  return `<div class="${theme(r)} stage ${fresh?'newmove':''}" dir="ltr">
  <div class="pbar"><strong>Paper Pop · ${r.settings.mode} ${g.dark?'☾':''}</strong><span>${g.moves}${mercy?'':'/80'}</span>
  <div class="tools">${active&&r.settings.mode==='Flip'&&(g.debt===-1||g.debt===2)?`<button class="challenge" data-move="challenge">${ar?'تحدَّ':'Challenge'}</button>`:''}${host&&!done?`<button data-move="end">${ar?'إنهاء اللعب':'End game'}</button>`:''}${exit}<button id="ppOptions">⚙ ${ar?'خيارات':'Options'}</button></div></div>
  <div class="rivals n${others.length}">${seats}</div>
  <div class="ring ${g.dir===1?'':'reverse'}"><span class="flow">➤</span><button data-move="draw" ${active&&!(mercy&&playable&&!g.debt)?'':'disabled'}>${back()}<label>${g.roulette?(ar?'اختر اللون':'Pick color'):ar?'اسحب':'Draw'} ${g.debt>0?g.debt:''}</label></button>${face(g.top,r.settings.mode,true)}<label>Echo<br>${icon(g.echo.slice(1))||'–'}</label></div>
  <div class="pbar status"><label>${who(me)} · ${g.hand.length}</label><label>${done?'🏁':active?(ar?'دورك':'YOUR TURN'):'▶ '+who(g.turn)}</label><label class="popcall">${g.roulette?(ar?'اختر لون الروليت':'Pick roulette color'):g.debt===-1?(ar?'اسحب حتى اللون':'Draw to color'):g.debt?'+'+g.debt+' · '+drawValue(g.top.slice(1))+' ↑':g.hand.length===1?'POP!':action}</label></div>
   ${out.length?`<div style="text-align:center;background:#18132dbb;padding:6px;border-radius:12px">${ar?'خارج الجولة':'Eliminated'} · ${out.map(who).join(' · ')}</div>`:''}
  <div class="mycards">${out.includes(me)?(ar?'أنت تشاهد الآن':'You are spectating'):hand}</div>
  ${popup?`<div class="burst" role="status">${g.actor?who(g.actor):''}<b>${action}</b></div>`:''}
  ${done?`<div class="result" role="status">${g.winner?Array.from({length:35},(_,i)=>`<i style="left:${i*2.9}%;animation-delay:${(i%7)*.11}s;background:${['gold','aqua','hotpink','lime'][i%4]}"></i>`).join(''):''}<div class="finish"><h2>${g.winner?'🏆 '+who(g.winner)+(ar?' فاز!':' wins!'):(ar?'انتهت المباراة':'Game ended')}</h2><p>${g.winner?g.message:''} · ${g.moves} turns</p>${host?'':(ar?'بانتظار المضيف':'Waiting for host')} ${exit}</div></div>`:''}
  <dialog id="popOptions"><button class="btn" data-close>✕</button>${settings(r,ar)}<p>${rules(r.settings.mode,ar)}</p>${me===r.hostId?'<button class="btn btn--secondary" data-move="reset">Reset to lobby</button>':''}<button class="btn btn--danger" data-move="leave">${ar?'مغادرة':'Leave'}</button></dialog>
  <dialog id="swap"><button data-close>×</button><h3>${ar?'اختر لاعباً للتبادل':'Swap hands with'}</h3>${others.map(id=>`<button class="btn btn--secondary" data-color="${id}">${who(id)} · ${g.counts[id]}</button>`).join('')}</dialog>
  <dialog id="shade"><button data-close>×</button>${(g.dark?['Pink','Orange','Teal','Purple']:colors).map((x,i)=>`<button data-color="${i}" class="c${i}" style="background:var(--ink)">${x}</button>`).join('')}</dialog></div>`;
 }
 function bind(r,socket,toast,render,leave){
  let root=document.querySelector('.pp');
  if(!root)return;
  if(root.turnRev!==String(r.game?.rev)){
    root.querySelectorAll('dialog[open]').forEach(d=>d.close());
    root.pending=null;
    root.turnRev=String(r.game?.rev);
  }
  root.onclick=async ev=>{
   const pending=root.pending;
   const b=ev.target.closest('button');if(!b)return;
   const {move,close,pref,color}=b.dataset;
   if(close!=null)return b.closest('dialog').close();
   if(b.id==='ppOptions')return root.querySelector('#popOptions').showModal();
   if(pref){localStorage.setItem('pop.'+r.youId+pref,b.value);render();if(r.game)document.querySelector('#popOptions').showModal();return}
   if(move==='end'&&!confirm('End the game for everyone?'))return;
   if(move==='leave')return (r.game.eliminated?.includes(r.youId)||r.game.ended||r.game.winner||confirm('Leaving ends the round for everyone. Leave?'))&&leave();
   if(move==='reset'&&!r.game.winner&&!r.game.ended&&!confirm('End round for everyone?'))return;
   if(!move&&color==null)return;
   if(move==='draw'&&r.game.roulette){root.pending='roulette';return root.querySelector('#shade').showModal()}
   if(move==='play'&&r.settings.mode==='No Mercy'&&r.game.hand[b.value].slice(1)==='7'&&r.game.hand.length>1){
    root.pending=b.value;return root.querySelector('#swap').showModal();
   }
   if(move==='play'&&black(r.game.hand[b.value].slice(1),r.settings.mode)&&r.game.hand[b.value].slice(1)!=='Q'){
    root.pending=b.value;return root.querySelector('#shade').showModal();
   }
   b.disabled=true;
   const res=await socket.request(move==='reset'?'game:return_lobby':'pop',{action:move||(pending==='roulette'?'roulette':'play'),value:color==null?b.value:pending==='roulette'?color:pending+':'+color,rev:r.game?.rev});
   if(!res.ok){toast(res.error,'error');b.disabled=false}
  };
 }
 return {lobby,table,bind};
})();
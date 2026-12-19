const $=id=>document.getElementById(id);const fa=n=>Number(n||0).toLocaleString('fa-IR');
const store={get(){try{return JSON.parse(localStorage.getItem('df5')||'{}')}catch(e){return{}}},set(k,v){const d=this.get();d[k]=v;localStorage.setItem('df5',JSON.stringify(d));}};
let data=store.get();data.transactions=data.transactions||[];data.notes=data.notes||[];data.days=data.days||{};data.score=data.score||0;data.period=data.period||100;data.dreams=data.dreams||[];data.gratitude=data.gratitude||[];data.game=data.game||null;let channel='email',token=localStorage.getItem('df_token')||'',role=localStorage.getItem('df_role')||'user';
function apiBase(){return 'https://donyae-faravani-api.onrender.com'}async function api(path,body,method='POST'){const base=apiBase();if(!base)throw Error('ابتدا نشانی سرور HTTPS را در تنظیمات وارد کنید.');const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});let j={};try{j=await r.json()}catch(e){}if(!r.ok)throw Error(j.error||('خطای سرور '+r.status));return j}
function toast(t){const e=$('toast');e.textContent=t;e.style.display='block';setTimeout(()=>e.style.display='none',2600)}function show(id){document.querySelectorAll('.page').forEach(x=>x.classList.remove('active'));$(id).classList.add('active');window.scrollTo(0,0);if(id==='wallet')renderTransactions();if(id==='progress')renderProgress();if(id==='rewards')renderRewards();if(id==='monopoly')renderGame();}
function save(){store.set('transactions',data.transactions);store.set('days',data.days);store.set('score',data.score);store.set('period',data.period);store.set('notes',data.notes);store.set('dreams',data.dreams);store.set('gratitude',data.gratitude);store.set('game',data.game);updateHome();syncState()}
function totalIn(){return data.transactions.filter(x=>x.type==='in').reduce((a,x)=>a+x.amount,0)}function balance(){return data.transactions.reduce((a,x)=>a+(x.type==='in'?x.amount:-x.amount),0)}function updateHome(){const completed=Object.keys(data.days).filter(k=>data.days[k]).length;$('balance').textContent=fa(balance())+' تومان';$('dayLabel').textContent='روز '+fa(Math.min(completed+1,data.period))+' از '+fa(data.period);$('today').textContent=new Date().toLocaleDateString('fa-IR');}
function addTransaction(){const amount=Number($('txAmount').value);if(!Number.isFinite(amount)||amount<=0)return toast('مبلغ معتبر وارد کنید.');data.transactions.unshift({id:Date.now(),type:$('txType').value,amount,note:$('txNote').value.trim(),date:new Date().toISOString()});$('txAmount').value='';$('txNote').value='';save();renderTransactions();toast('تراکنش ثبت شد.');syncState()}
function renderTransactions(){$('transactions').innerHTML=data.transactions.length?data.transactions.map(x=>`<div class="entry"><span>${x.type==='in'?'➕':'➖'} ${esc(x.note||'تراکنش')}<small><br>${new Date(x.date).toLocaleDateString('fa-IR')}</small></span><b>${x.type==='in'?'+':'−'}${fa(x.amount)} تومان</b></div>`).join(''):'<p>هنوز تراکنشی ثبت نشده است.</p>'}
function chooseDays(n){data.period=n;data.days={};data.score=0;save();renderProgress();toast('دوره '+fa(n)+' روزه آغاز شد.')}
function completeToday(){const key=new Date().toISOString().slice(0,10);if(data.days[key])return toast('تمرین امروز قبلاً ثبت شده است.');data.days[key]=true;data.score+=10;save();renderProgress();toast('۱۰ امتیاز دریافت کردید!');syncState()}
function renderProgress(){const count=Object.keys(data.days).filter(k=>data.days[k]).length;$('progressText').textContent=`دوره انتخابی: ${fa(data.period)} روز | روزهای تکمیل‌شده: ${fa(count)} | روز بعدی: ${fa(Math.min(count+1,data.period))}`;$('progressBar').style.width=Math.min(100,count/data.period*100)+'%';$('score').textContent='امتیاز شما: '+fa(data.score);$('dailyHistory').textContent=count?`روزهای ثبت‌شده: ${fa(count)}`:'هنوز تمرینی ثبت نشده است.'}
function saveNote(){const v=$('noteText').value.trim();if(!v)return toast('متنی وارد کنید.');data.notes.unshift({text:v,date:new Date().toISOString()});$('noteText').value='';save();renderNotes();toast('یادداشت ذخیره شد.')}function renderNotes(){$('notesList').innerHTML=data.notes.map(n=>`<div class="entry">${esc(n.text)}<small>${new Date(n.date).toLocaleDateString('fa-IR')}</small></div>`).join('')}
function saveGratitude(){const v=$('gratitude').value.trim();if(!v)return toast('تمرین را بنویسید.');data.gratitude.unshift({text:v,date:new Date().toISOString()});save();$('gratitude').value='';toast('تمرین قدردانی ثبت شد.')}function completeMind(){data.score+=5;save();toast('۵ امتیاز تمرین ذهنی دریافت کردید.')}
function renderRewards(){$('rewardScore').textContent=fa(data.score);$('rewardList').innerHTML=[10,50,100,250].map(n=>`<div class="entry">${n} امتیاز — ${data.score>=n?'دریافت‌شده':'قفل'}</div>`).join('');$('dreamList').innerHTML=data.dreams.map(x=>`<div class="entry">🌟 ${esc(x)}</div>`).join('')}function addDream(){const v=$('dreamInput').value.trim();if(!v)return;data.dreams.push(v);$('dreamInput').value='';save();renderRewards()}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setChannel(c){channel=c;$('emailField').hidden=c!=='email';$('phoneField').hidden=c!=='sms';$('authMsg').textContent='روش ورود: '+(c==='email'?'ایمیل':'پیامک')}
function saveApi(){if(!currentUser||currentUser.role!=='admin')return toast('فقط مدیر اجازه تغییر نشانی سرور را دارد.');let u=$('apiUrl').value.trim().replace(/\/$/,'');if(!/^https:\/\//i.test(u))return toast('نشانی سرور باید با https:// شروع شود.');localStorage.setItem('df_api',u);toast('نشانی سرور ذخیره شد.');checkServer();}
async function checkServer(){if(!apiBase()){$('status').textContent='● سرور تنظیم نشده';return}try{const r=await fetch(apiBase()+'/health');if(!r.ok)throw 0;$('status').textContent='● سرور آنلاین';$('status').style.color='#b8fff0';loadPublicConfig()}catch(e){$('status').textContent='● سرور در دسترس نیست';$('status').style.color='#ffe1a8'}}
async function loadPublicConfig(){try{const r=await fetch(apiBase()+'/api/config/public');const j=await r.json();if(j.data&&j.data.welcome){document.querySelector('.hero div').textContent=String(j.data.welcome).replace(/^"|"$/g,'')}}catch(e){}}
async function requestOtp(){try{const b={channel};if(channel==='email')b.email=$('authEmail').value.trim();else b.phone=$('authPhone').value.trim();const r=await api('/api/auth/request-otp',b);$('authMsg').textContent=r.message||'کد ارسال شد.';toast('کد تأیید ارسال شد.')}catch(e){$('authMsg').textContent=e.message;toast(e.message)}}
async function verifyOtp(){
  try{const b={channel,code:$('otpCode').value.trim(),name:$('authName').value.trim()};if(channel==='email')b.email=$('authEmail').value.trim();else b.phone=$('authPhone').value.trim();const r=await api('/api/auth/verify-otp',b);token=r.data.token;localStorage.setItem('df_token',token);await refreshSession();$('authMsg').textContent='ورود موفق؛ خوش آمدید '+r.data.name;toast('ورود موفق');await loadState();}
  catch(e){$('authMsg').textContent=e.message;toast(e.message)}
}
function logout(){token='';role='user';localStorage.removeItem('df_token');localStorage.removeItem('df_role');currentUser=null;applyRoleUI();$('authMsg').textContent='از حساب خارج شدید.';toast('خروج انجام شد.')}async function bootstrapAdmin(){try{const r=await api('/api/admin/bootstrap',{setupKey:$('bootstrapKey').value,email:$('bootstrapEmail').value.trim(),name:$('bootstrapName').value.trim(),password:$('bootstrapPassword').value});toast('حساب مدیر ساخته شد؛ اکنون وارد شوید.')}catch(e){toast(e.message)}}
async function adminLogin(){try{const r=await api('/api/auth/login',{email:$('adminEmail').value.trim(),password:$('adminPassword').value});if(r.data.role!=='admin')throw Error('این حساب دسترسی مدیر ندارد.');token=r.data.token;role='admin';localStorage.setItem('df_token',token);localStorage.setItem('df_role','admin');await refreshSession();toast('ورود مدیر موفق بود.')}catch(e){toast(e.message)}}
async function saveSetting(){try{const key=$('settingKey').value.trim(),value=JSON.parse($('settingValue').value);const r=await api('/api/admin/settings/'+encodeURIComponent(key),{value},'PUT');toast('تنظیمات ذخیره شد.');$('adminOutput').textContent=JSON.stringify(r.data,null,2)}catch(e){toast(e.message)}}async function loadUsers(){try{const r=await api('/api/admin/users',null,'GET');$('adminOutput').innerHTML=r.data.map(u=>`<div class="entry">${esc(u.display_name)} — ${esc(u.email||u.phone||'')} — ${esc(u.role)} ${u.disabled?'(غیرفعال)':''}</div>`).join('')}catch(e){toast(e.message)}}
async function sendChat(){const m=$('chatInput').value.trim();if(!m)return;$('chatInput').value='';$('chatLog').innerHTML+=`<div class="bubble me">${esc(m)}</div>`;try{const r=await api('/api/ai/chat',{message:m});$('chatLog').innerHTML+=`<div class="bubble">${esc(r.data.answer)}</div>`}catch(e){$('chatLog').innerHTML+=`<div class="bubble">${esc(e.message)}</div>`}}
async function syncState(){if(!token)return;try{await api('/api/user/state',{state:data},'PUT')}catch(e){console.log('sync',e.message)}}async function loadState(){if(!token)return;try{const r=await api('/api/user/state',null,'GET');if(r.data&&r.data.state){data={...data,...r.data.state};save();toast('اطلاعات از سرور همگام شد.')}}catch(e){console.log(e.message)}}
// Property-trading board game: original Persian property names and artwork, using familiar dice, rent, chance, jail and development mechanics.
const names=['شروع','خیابان بهار','صندوق شانس','خیابان لاله','مالیات شهری','ایستگاه شمال','خیابان سرو','کارت رویداد','خیابان نسترن','خیابان ارغوان','بازداشتگاه','خیابان دریا','شرکت انرژی','خیابان ساحل','خیابان باران','ایستگاه شرق','خیابان سپیدار','صندوق شانس','خیابان یاس','خیابان آفتاب','پارک آزاد','خیابان نیلوفر','کارت رویداد','خیابان کوهستان','خیابان جنگل','ایستگاه جنوب','خیابان نارون','خیابان رز','شرکت آب','خیابان چشمه','برو به بازداشتگاه','خیابان الماس','خیابان کهکشان','صندوق شانس','خیابان ستاره','ایستگاه غرب','کارت رویداد','خیابان قصر','مالیات لوکس','خیابان فراوانی'];const prices={1:60,3:60,5:200,6:100,8:100,9:120,11:140,12:150,13:140,14:160,15:200,16:180,18:180,19:200,21:220,23:220,24:240,25:200,26:260,27:260,28:150,29:280,31:300,32:320,34:350,35:200,37:400};const colors={1:'#8b5a2b',3:'#8b5a2b',6:'#8ed4ef',8:'#8ed4ef',9:'#8ed4ef',11:'#d83b86',13:'#d83b86',14:'#d83b86',16:'#f28c28',18:'#f28c28',19:'#f28c28',21:'#d92929',23:'#d92929',24:'#d92929',26:'#f6d547',27:'#f6d547',29:'#f6d547',31:'#27864b',32:'#27864b',34:'#27864b',37:'#214caa'};
function freshGame(){return{cash:1500,bot:1500,pos:0,botPos:0,turn:'me',owned:{},houses:{},jailed:0,botJailed:0,round:0,over:false,message:'بازی آغاز شد؛ تاس بیندازید.'}}function newGame(){data.game=freshGame();save();renderGame();toast('بازی جدید شروع شد.')}function g(){if(!data.game)data.game=freshGame();return data.game}
function boardPositions(){let a=[];for(let c=10;c>=0;c--)a.push([10,c]);for(let r=9;r>=0;r--)a.push([r,0]);for(let c=1;c<=10;c++)a.push([0,c]);for(let r=1;r<=9;r++)a.push([r,10]);return a}
function renderGame(){let x=g(),p=boardPositions();$('board').style.gridTemplateColumns='repeat(11,minmax(0,1fr))';$('board').innerHTML=Array.from({length:121},()=>'<div></div>').join('');names.forEach((n,i)=>{const [r,c]=p[i],idx=r*11+c;let owner=x.owned[i],cls=(x.pos===i?' me':'')+(x.botPos===i?' bot':'');let price=prices[i];$('board').children[idx].outerHTML=`<div class="square${cls}" style="grid-row:${r+1};grid-column:${c+1}"><div class="color" style="background:${colors[i]||'#cbd5e1'}"></div><span>${esc(n)}</span><b>${owner==='me'?'👤':owner==='bot'?'🤖':price?fa(price):''}</b></div>`});$('playerCash').textContent=fa(x.cash);$('botCash').textContent=fa(x.bot);$('turnLabel').textContent=x.turn==='me'?'شما':'رقیب';$('gameMessage').textContent=x.message;$('rollBtn').disabled=x.over||x.turn!=='me';$('gameActions').innerHTML='';const tile=names[x.pos];if(x.owned[x.pos]==='me'&&prices[x.pos])$('gameActions').innerHTML='<button onclick="buildHouse()">ساخت خانه</button><button onclick="mortgage()">رهن ملک</button>';const list=Object.keys(x.owned).filter(k=>x.owned[k]==='me').map(k=>`<span class="entry">${esc(names[k])} — ${fa(prices[k])} تومان</span>`).join('');$('owned').innerHTML=list||'هنوز ملکی ندارید.';saveGameOnly()}
function saveGameOnly(){store.set('game',data.game)}function rollDice(){let x=g();if(x.over||x.turn!=='me')return;let d=1+Math.floor(Math.random()*6)+Math.floor(Math.random()*6);movePlayer('me',d);if(!x.over&&x.pendingBuy==null)endUserTurn();else renderGame()}
function endUserTurn(){let x=g();if(x.over)return; x.pendingBuy=null;x.turn='bot';renderGame();setTimeout(botTurn,900)}
function movePlayer(who,d){let x=g(),pos=who==='me'?'pos':'botPos',cash=who==='me'?'cash':'bot',other=who==='me'?'bot':'me';let old=x[pos];x[pos]=(x[pos]+d)%40;if(x[pos]<old)x[cash]+=200;let i=x[pos],owner=x.owned[i],price=prices[i];x.message=(who==='me'?'شما':'رقیب')+' '+fa(d)+' خانه حرکت کرد و به «'+names[i]+'» رسید.';if(i===30){x[pos]=10;if(who==='me')x.jailed=1;else x.botJailed=1;x.message+=' انتقال به بازداشتگاه!';return}if(i===4){x[cash]-=200;x.message+=' مالیات شهری: ۲۰۰';}else if(i===38){x[cash]-=100;x.message+=' مالیات لوکس: ۱۰۰';}else if(i===2||i===7||i===17||i===22||i===33||i===36){let cards=[['پاداش فرصت: ۱۰۰ دریافت کردید.',100],['هزینه تعمیرات: ۵۰ پرداخت کردید.',-50],['جایزه مسابقه: ۱۵۰ دریافت کردید.',150],['عوارض شهری: ۷۵ پرداخت کردید.',-75],['سود سرمایه‌گذاری: ۸۰ دریافت کردید.',80]];let card=cards[Math.floor(Math.random()*cards.length)];x[cash]+=card[1];x.message+=' '+card[0]}else if(price){if(!owner){if(who==='me'){x.pendingBuy=i;x.message+=` قیمت ملک ${fa(price)} است.`;$('gameActions').innerHTML=`<button onclick="buyProperty(${i})">خرید ملک (${fa(price)})</button><button onclick="passProperty()">رد خرید</button>`}else if(x.bot>=price){x.owned[i]='bot';x.bot-=price;x.message+=' رقیب ملک را خرید.'}}else if(owner!==who){let rent=Math.round(price*(x.houses[i]?0.25+0.15*x.houses[i]:0.12));x[cash]-=rent;x[owner==='me'?'cash':'bot']+=rent;x.message+=` اجاره ${fa(rent)} پرداخت شد.`}}if(x.cash<0||x.bot<0){x.over=true;x.message+=' بازی به دلیل ورشکستگی پایان یافت.'}}
function buyProperty(i){let x=g(),p=prices[i];if(x.turn!=='me'||x.owned[i]||x.cash<p)return toast('شرایط خرید فراهم نیست.');x.cash-=p;x.owned[i]='me';x.message='ملک «'+names[i]+'» خریداری شد.';x.pendingBuy=null;renderGame();endUserTurn()}function passProperty(){let x=g();$('gameActions').innerHTML='';x.pendingBuy=null;x.message='از خرید ملک صرف‌نظر کردید.';renderGame();endUserTurn()}
function botTurn(){let x=g();if(x.over)return;let d=2+Math.floor(Math.random()*11);movePlayer('bot',d);x.turn='me';x.round++;if(x.cash<0||x.bot<0){x.over=true;x.message+=' بازی تمام شد.'}renderGame()}
function buildHouse(){let x=g(),i=x.pos;if(x.owned[i]!=='me'||x.cash<100)return toast('برای ساخت خانه باید مالک ملک باشید و ۱۰۰ واحد داشته باشید.');x.houses[i]=(x.houses[i]||0)+1;if(x.houses[i]>4)x.houses[i]=4;x.cash-=100;x.message='خانه برای '+names[i]+' ساخته شد؛ اجاره افزایش یافت.';renderGame()}
function mortgage(){let x=g(),i=x.pos;if(x.owned[i]!=='me')return;delete x.owned[i];x.cash+=Math.floor(prices[i]*.5);x.message='ملک به رهن گذاشته شد.';renderGame()}
$('today').textContent=new Date().toLocaleDateString('fa-IR');updateHome();renderTransactions();renderProgress();renderNotes();renderRewards();renderGame();checkServer();if(token)loadState();

// --- v5.1 role separation and manager-published learning library ---
let currentUser=null;
function applyRoleUI(){
  const isAdmin=!!(currentUser&&currentUser.role==='admin');
  $('adminPanel').hidden=!isAdmin;
  $('sessionInfo').textContent=currentUser?('واردشده: '+(currentUser.display_name||currentUser.email||'کاربر')+' | نقش: '+(isAdmin?'مدیر':'کاربر')):'وضعیت ورود: مهمان';
  const managerLogin=$('adminLoginCard');
  if(managerLogin) managerLogin.hidden=isAdmin;

  if(token) loadPublishedContent();
  if(isAdmin) loadAdminContent();
}
async function refreshSession(){
  if(!token){currentUser=null;role='user';applyRoleUI();return;}
  try{const r=await api('/api/auth/me',null,'GET');currentUser=r.data;role=r.data.role;localStorage.setItem('df_role',role);applyRoleUI();}
  catch(e){token='';currentUser=null;role='user';localStorage.removeItem('df_token');localStorage.removeItem('df_role');applyRoleUI();}
}
async function verifyOtp(){
  try{const b={channel,code:$('otpCode').value.trim(),name:$('authName').value.trim()};if(channel==='email')b.email=$('authEmail').value.trim();else b.phone=$('authPhone').value.trim();const r=await api('/api/auth/verify-otp',b);token=r.data.token;localStorage.setItem('df_token',token);await refreshSession();$('authMsg').textContent='ورود موفق؛ خوش آمدید '+r.data.name;await loadState();toast('ورود موفق');}
  catch(e){$('authMsg').textContent=e.message;toast(e.message)}
}
async function adminLogin(){
  try{const r=await api('/api/auth/login',{email:$('adminEmail').value.trim(),password:$('adminPassword').value});token=r.data.token;localStorage.setItem('df_token',token);await refreshSession();if(!currentUser||currentUser.role!=='admin')throw Error('این حساب دسترسی مدیر ندارد.');await loadAdminContent();toast('ورود مدیر موفق بود.');}
  catch(e){token='';localStorage.removeItem('df_token');currentUser=null;applyRoleUI();toast(e.message)}
}
function logout(){token='';currentUser=null;role='user';localStorage.removeItem('df_token');localStorage.removeItem('df_role');currentUser=null;applyRoleUI();$('authMsg').textContent='از حساب خارج شدید.';applyRoleUI();toast('خروج انجام شد.');}
async function createTextContent(){
  if(!currentUser||currentUser.role!=='admin')return toast('فقط مدیر اجازه انتشار محتوا دارد.');
  try{const r=await api('/api/admin/content/text',{title:$('textTitle').value,description:$('textDescription').value,body_text:$('textBody').value,category:$('textCategory').value,published:false});$('textTitle').value='';$('textDescription').value='';$('textBody').value='';toast('درس به‌صورت پیش‌نویس ذخیره شد؛ برای کاربران منتشرش کنید.');loadAdminContent();}
  catch(e){toast(e.message)}
}
async function uploadContent(){
  if(!currentUser||currentUser.role!=='admin')return toast('فقط مدیر اجازه بارگذاری فایل دارد.');
  const f=$('contentFile').files[0];if(!f)return toast('ابتدا فایل را انتخاب کنید.');if(f.size>100*1024*1024)return toast('حداکثر حجم فایل ۱۰۰ مگابایت است.');
  const fd=new FormData();fd.append('file',f);fd.append('title',$('fileTitle').value.trim()||f.name);fd.append('description',$('fileDescription').value.trim());fd.append('category',$('fileCategory').value);fd.append('published',$('publishNow').checked?'true':'false');
  try{const r=await fetch(apiBase()+'/api/admin/content',{method:'POST',headers:{Authorization:'Bearer '+token},body:fd});let j={};try{j=await r.json()}catch(e){}if(!r.ok)throw Error(j.error||('خطای سرور '+r.status));$('contentFile').value='';$('fileTitle').value='';$('fileDescription').value='';toast('فایل بارگذاری شد.');loadAdminContent();}
  catch(e){toast(e.message)}
}
async function loadAdminContent(){
  if(!currentUser||currentUser.role!=='admin')return;
  try{const r=await api('/api/admin/content',null,'GET');$('contentOutput').innerHTML=r.data.map(f=>`<div class="entry admin-entry"><div><b>${esc(f.title)}</b><small>${esc(f.category)} · ${esc(f.mime_type)} · ${f.published?'منتشرشده':'پیش‌نویس'}</small><small>${esc(f.description||'بدون توضیح')}</small></div><div class="admin-actions"><button onclick="togglePublish('${f.id}',${!f.published})">${f.published?'لغو انتشار':'انتشار'}</button><button onclick="editContentTitle('${f.id}')">ویرایش عنوان</button><button onclick="deleteContent('${f.id}')">حذف</button></div></div>`).join('')||'<p>هنوز محتوایی ثبت نشده است.</p>';}
  catch(e){toast(e.message)}
}
async function togglePublish(id,published){try{await api('/api/admin/content/'+id,{published},'PATCH');toast(published?'محتوا منتشر شد.':'انتشار محتوا لغو شد.');loadAdminContent();loadPublishedContent();}catch(e){toast(e.message)}}
async function editContentTitle(id){const title=prompt('عنوان جدید محتوا:');if(title===null)return;try{await api('/api/admin/content/'+id,{title},'PATCH');toast('عنوان ویرایش شد.');loadAdminContent();}catch(e){toast(e.message)}}
async function deleteContent(id){if(!confirm('این محتوا برای همه کاربران حذف شود؟'))return;try{await api('/api/admin/content/'+id,null,'DELETE');toast('محتوا حذف شد.');loadAdminContent();loadPublishedContent();}catch(e){toast(e.message)}}
async function loadPublishedContent(){
  if(!token){$('publishedContent').innerHTML='<p>برای مشاهده دوره‌ها و فایل‌های منتشرشده ابتدا وارد حساب شوید.</p>';return;}
  try{const r=await api('/api/content',null,'GET');$('publishedContent').innerHTML=r.data.map(f=>`<div class="content-card"><div class="content-type">${esc(f.category)} · ${esc(f.mime_type)}</div><h3>${esc(f.title)}</h3><p>${esc(f.description||'')}</p>${f.body_text?`<button onclick="viewTextContent('${f.id}')">مطالعه درس</button>`:`<button onclick="openContent('${f.id}','${esc(f.mime_type)}')">مشاهده / دریافت</button>`}</div>`).join('')||'<p>هنوز محتوایی توسط مدیر منتشر نشده است.</p>';}
  catch(e){$('publishedContent').textContent=e.message;}
}
async function viewTextContent(id){try{const r=await api('/api/content',null,'GET');const f=r.data.find(x=>x.id===id);if(!f||!f.body_text)return toast('متن درس پیدا نشد.');$('contentViewer').hidden=false;$('contentViewer').innerHTML='<h3>'+esc(f.title)+'</h3><p>'+esc(f.body_text).replace(/\n/g,'<br>')+'</p>';$('contentViewer').scrollIntoView({behavior:'smooth'});}catch(e){toast(e.message)}}
async function openContent(id,mime){
  try{
    const response=await fetch(apiBase()+'/api/content/'+id+'/download',{headers:{Authorization:'Bearer '+token}});
    if(!response.ok){let j={};try{j=await response.json()}catch(e){}throw Error(j.error||'دریافت فایل انجام نشد.');}
    const blob=await response.blob(),url=URL.createObjectURL(blob),viewer=$('contentViewer');viewer.hidden=false;
    if(mime.startsWith('audio/'))viewer.innerHTML='<h3>پخش فایل صوتی</h3><audio controls style="width:100%" src="'+url+'"></audio>';
    else if(mime.startsWith('video/'))viewer.innerHTML='<h3>پخش ویدئو</h3><video controls playsinline style="width:100%;max-height:420px" src="'+url+'"></video>';
    else if(mime.startsWith('image/'))viewer.innerHTML='<h3>نمایش تصویر</h3><img alt="محتوای آموزشی" style="width:100%;height:auto;border-radius:12px" src="'+url+'">';
    else if(mime==='application/pdf')viewer.innerHTML='<h3>مطالعه PDF</h3><iframe title="PDF" style="width:100%;height:65vh;border:0" src="'+url+'"></iframe>';
    else viewer.innerHTML='<h3>فایل آماده دریافت است</h3><a href="'+url+'" download>دریافت فایل</a>';
    viewer.scrollIntoView({behavior:'smooth'});setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
  }catch(e){toast(e.message)}
}
// Do not trust the saved role label. The server verifies the token and returns the authoritative role.
applyRoleUI();if(token)refreshSession();

// Persian/English interface preference. Persian is the default.
const UI_TRANSLATIONS={
'✦ دنیای فراوانی':'✦ Abundance World','فضای حرفه‌ای یادگیری، رشد و فراوانی':'A professional space for learning, growth and abundance',
'● آفلاین':'● Offline','مسیر رشد و فراوانی':'Growth & Abundance Journey','ثبت خرید امروز':'Record Today’s Purchase',
'ثبت پیشرفت‌ها':'Log Progress','یادداشت‌ها':'Notes','تمرینات ذهنی':'Mind Exercises','جوایز و پاداش‌ها':'Rewards',
'بازی املاک (مونوپولی)':'Property Game (Monopoly)','آموزش‌ها و کتابخانه':'Learning Library','دستیار هوشمند':'AI Assistant',
'تنظیمات و حساب':'Settings & Account','کیف پول فراوانی':'Abundance Wallet','مجموع ورودی‌های ثبت‌شده':'Total recorded income',
'با ذهنی مثبت، هر روز یک قدم به سوی فراوانی بردارید.':'With a positive mindset, take one step toward abundance every day.',
'نوع تراکنش':'Transaction type','ورودی پول':'Income','خروجی پول':'Expense','مبلغ (تومان)':'Amount (Toman)',
'شرح':'Description','ثبت تراکنش':'Save Transaction','تاریخچه تراکنش‌ها':'Transaction History',
'برنامه رشد شخصی':'Personal Growth Plan','یادداشت امروز...':'Today’s note...','ذخیره یادداشت':'Save Note',
'تمرین قدردانی':'Gratitude Practice','جوایز و پاداش‌ها':'Rewards','حساب کاربری':'Account',
'ورود و ثبت‌نام کاربران':'User Login & Registration','ایمیل':'Email','پیامک':'SMS',
'نام نمایشی (برای ثبت‌نام)':'Display name (for registration)','ارسال کد تأیید':'Send verification code',
'کد شش‌رقمی':'Six-digit code','تأیید کد و ورود':'Verify & Sign In','خروج از حساب':'Sign Out',
'ورود مدیر':'Administrator Login','ورود به پنل مدیریت':'Open Admin Panel','پنل اختصاصی مدیر':'Administrator Panel',
'زبان برنامه / App language':'App language','خانه':'Home','مسیر':'Journey','بازی':'Game','حساب':'Account'
};
function setLanguage(lang){
  lang=lang==='en'?'en':'fa';localStorage.setItem('df_lang',lang);
  document.documentElement.lang=lang;document.documentElement.dir=lang==='fa'?'rtl':'ltr';
  document.body.dir=lang==='fa'?'rtl':'ltr';
  if($('languageSelect'))$('languageSelect').value=lang;
  translateInterface();
}
function translateInterface(){
 const en=localStorage.getItem('df_lang')==='en';
 document.querySelectorAll('body *').forEach(el=>{
   if(el.children.length===0){const s=(el.textContent||'').trim();if(UI_TRANSLATIONS[s]){const v=en?UI_TRANSLATIONS[s]:Object.keys(UI_TRANSLATIONS).find(k=>UI_TRANSLATIONS[k]===s)||s;if(v!==el.textContent)el.textContent=v;}}
   ['placeholder','title'].forEach(a=>{const s=el.getAttribute&&el.getAttribute(a);if(s&&UI_TRANSLATIONS[s]){const v=en?UI_TRANSLATIONS[s]:Object.keys(UI_TRANSLATIONS).find(k=>UI_TRANSLATIONS[k]===s)||s;if(v!==s)el.setAttribute(a,v);}});
 });
}
const languageObserver=new MutationObserver(()=>{if(localStorage.getItem('df_lang')==='en')translateInterface()});
languageObserver.observe(document.body,{childList:true,subtree:true});
function initializeLanguage(){setLanguage(localStorage.getItem('df_lang')||'fa');}

initializeLanguage();checkServer();

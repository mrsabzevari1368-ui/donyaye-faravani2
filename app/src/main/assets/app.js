let monopolyWorldReady=false;
let monopolyBotTurnTimer=null,monopolyBotTurnRunning=false;
// Initialize abundance loading guards before any startup or page callbacks can access them.
var abundanceStatusReady=false, abundanceStatusLoading=false, abundanceStartInProgress=false;
window.addEventListener('error',function(e){
  const msg='خطای JavaScript: '+(e.message||'نامشخص')+' | خط '+(e.lineno||'?');
  console.error(msg);
  const el=document.getElementById('authMsg');
  if(el)el.textContent=msg;
});
window.addEventListener('unhandledrejection',function(e){
  const reason=e.reason;
  const msg='خطای اجرای درخواست: '+(reason&&reason.message?reason.message:String(reason||'نامشخص'));
  console.error(msg);
  const el=document.getElementById('authMsg');
  if(el)el.textContent=msg;
});
let currentUser=null;
let guestMode=localStorage.getItem('df_guest')==='1';
const $=id=>document.getElementById(id);const fa=n=>Number(n||0).toLocaleString(localStorage.getItem('df_lang')==='en'?'en-US':'fa-IR');
const store={key(){try{const u=JSON.parse(localStorage.getItem('df_user')||'null');if(u&&u.id)return 'df5_user_'+String(u.id)}catch(e){}return 'df5_guest'},get(){try{return JSON.parse(localStorage.getItem(this.key())||'{}')}catch(e){return{}}},set(k,v){const d=this.get();d[k]=v;localStorage.setItem(this.key(),JSON.stringify(d));}};
function readAuthToken(){
  const fallbackToken=localStorage.getItem('df_token')||'';
  if(window.NativeAuth&&window.NativeAuth.getAuthToken){
    try{
      const nativeToken=window.NativeAuth.getAuthToken();
      if(nativeToken)return nativeToken;
      if(fallbackToken&&window.NativeAuth.saveAuthToken(fallbackToken)){
        // Keep the recovery copy until the user explicitly logs out.
        return fallbackToken;
      }
      return fallbackToken;
    }catch(e){
      console.error('Secure token storage unavailable; using recovery copy:',e);
      if(fallbackToken){
        try{window.NativeAuth.saveAuthToken(fallbackToken);}
        catch(saveError){console.error('Secure token recovery failed:',saveError);}
      }
      return fallbackToken;
    }
  }
  return fallbackToken;
}
function persistAuthToken(value){
  token=value||'';
  if(window.NativeAuth&&window.NativeAuth.saveAuthToken){
    if(!window.NativeAuth.saveAuthToken(token)){
      throw new Error('ذخیره امن نشست انجام نشد؛ لطفاً دوباره تلاش کنید.');
    }
    // Keep a backup for recovery if Android restores preferences without the Keystore key.
    if(token)localStorage.setItem('df_token',token);
    else localStorage.removeItem('df_token');
    return;
  }
  if(token)localStorage.setItem('df_token',token);
  else localStorage.removeItem('df_token');
}
function clearAuthToken(){
  token='';
  try{
    if(window.NativeAuth&&window.NativeAuth.clearAuthToken){
      window.NativeAuth.clearAuthToken();
    }
  }catch(e){
    console.error('Secure token removal failed:',e);
  }
  localStorage.removeItem('df_token');
}

function cleanLegacyWalletTransactions(){
 const txs=Array.isArray(data.transactions)?data.transactions:[];
 if(txs.length!==7)return false;
 const incoming=txs.filter(t=>t.type==='in');
 const outgoing=txs.filter(t=>t.type==='out');
 const valid=txs.every(t=>Number.isSafeInteger(Number(t.amount))&&Number(t.amount)>0);
 const inSum=incoming.reduce((s,t)=>s+Number(t.amount),0);
 const outSum=outgoing.reduce((s,t)=>s+Number(t.amount),0);
 if(!valid||incoming.length!==1||outgoing.length!==6||inSum!==20000000||outSum!==43000000)return false;
 const key=store.key();
 const backupKey='df_wallet_legacy_backup_'+key;
 if(!localStorage.getItem(backupKey)){
  localStorage.setItem(backupKey,JSON.stringify({savedAt:new Date().toISOString(),storeKey:key,transactions:txs}));
 }
 data.transactions=[];
 store.set('transactions',[]);
 return true;
}

let data=store.get();data.transactions=data.transactions||[];data.notes=data.notes||[];data.days=data.days||{};data.score=data.score||0;data.period=data.period||100;data.dailyAmount=Number(data.dailyAmount||0);data.dreams=data.dreams||[];data.gratitude=data.gratitude||[];data.gratitude21=data.gratitude21||[];data.game=data.game||null;cleanLegacyWalletTransactions();function activateUserData(){data=store.get()||{};data.transactions=data.transactions||[];data.notes=data.notes||[];data.days=data.days||{};data.score=Number(data.score||0);data.period=Number(data.period||100);data.dailyAmount=Number(data.dailyAmount||0);data.dailyCurrency=data.dailyCurrency||'IRT';data.dreams=data.dreams||[];data.gratitude=data.gratitude||[];data.gratitude21=data.gratitude21||[];data.game=data.game||null;data.abundanceGame=data.abundanceGame||null;cleanLegacyWalletTransactions();}
let pendingPurchasePhoto=null;let channel='email',token=readAuthToken(),role=localStorage.getItem('df_role')||'user';
function apiBase(){return 'https://donyae-faravani-api.onrender.com'}async function api(path,body,method='POST'){
  const base=apiBase();
  if(!base)throw Error('ابتدا نشانی سرور HTTPS را در تنظیمات وارد کنید.');

  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),60000);

  let r;
  try{
    r=await fetch(base+path,{
      method,
      headers:{
        'Content-Type':'application/json',
        ...(token?{Authorization:'Bearer '+token}:{})
      },
      ...(body?{body:JSON.stringify(body)}:{}),
      signal:controller.signal,
      cache:'no-store'
    });
  }catch(e){
    if(e.name==='AbortError'){
      throw Error('مهلت پاسخ‌گویی سرور تمام شد؛ لطفاً دوباره تلاش کنید.');
    }
    throw e;
  }finally{
    clearTimeout(timeout);
  }

  const upgradedSession=r.headers.get('X-Auth-Session-Token');
  if(upgradedSession)persistAuthToken(upgradedSession);
  let j={};
  try{j=await r.json()}catch(e){}
  if(!r.ok){const e=Error(j.error||('خطای سرور '+r.status));e.status=r.status;e.expiresIn=j.expiresIn||0;e.payload=j;throw e;}
  return j;
}
function toast(t){const e=$('toast');e.textContent=t;e.style.display='block';setTimeout(()=>e.style.display='none',2600)}function show(id){document.querySelectorAll('.page').forEach(x=>x.classList.remove('active'));$(id).classList.add('active');window.scrollTo(0,0);if(id==='wallet')renderTransactions();if(id==='progress')renderProgress();if(id==='rewards')renderRewards();if(id==='monopoly')renderGame();}
function save(){store.set('transactions',data.transactions);store.set('days',data.days);store.set('score',data.score);store.set('period',data.period);store.set('dailyAmount',data.dailyAmount);store.set('notes',data.notes);store.set('dreams',data.dreams);store.set('gratitude',data.gratitude);store.set('gratitude21',data.gratitude21||[]);store.set('gratitude21',data.gratitude21);store.set('game',data.game);updateHome();scheduleStateSync()}
function totalIn(){return data.transactions.filter(x=>x.type==='in').reduce((a,x)=>a+x.amount,0)}function balance(){return data.transactions.reduce((a,x)=>a+(x.type==='in'?x.amount:-x.amount),0)}
function updateHome(){const completed=Object.keys(data.days).filter(k=>data.days[k]).length;const en=localStorage.getItem('df_lang')==='en';$('balance').textContent=fa(balance())+(en?' Toman':' تومان');$('dayLabel').textContent=en?`Day ${fa(Math.min(completed+1,data.period))} of ${fa(data.period)}`:'روز '+fa(Math.min(completed+1,data.period))+' از '+fa(data.period);$('today').textContent=new Date().toLocaleDateString(en?'en-IE':'fa-IR');const amountLabel=$('dailyAmountLabel');if(amountLabel)amountLabel.textContent=data.dailyAmount>0?(en?'Daily practice amount: ':'مبلغ تمرین روزانه: ')+fa(data.dailyAmount)+(en?' Toman':' تومان'):(en?'Daily amount not set':'مبلغ روزانه تنظیم نشده است');const amountInput=$('dailyAmountInput');if(amountInput&&document.activeElement!==amountInput)amountInput.value=data.dailyAmount||'';}
async function addTransaction(){const amount=Number($('txAmount').value);if(!Number.isFinite(amount)||amount<=0)return toast('مبلغ معتبر وارد کنید.');let photo=pendingPurchasePhoto;if($('purchasePhoto')&&$('purchasePhoto').files[0]&&!photo){try{photo=await compressPurchasePhoto($('purchasePhoto').files[0]);}catch(e){return toast(e.message)}}data.transactions.unshift({id:Date.now(),type:$('txType').value,amount,note:$('txNote').value.trim(),date:new Date().toISOString(),photo:photo||null});$('txAmount').value='';$('txNote').value='';if($('purchasePhoto'))$('purchasePhoto').value='';pendingPurchasePhoto=null;if($('purchasePhotoPreview')){$('purchasePhotoPreview').innerHTML='';$('purchasePhotoPreview').hidden=true;}save();renderTransactions();toast('خرید امروز ثبت شد.');}
function compressPurchasePhoto(file){return new Promise((resolve,reject)=>{if(!file.type.startsWith('image/'))return reject(new Error('فقط فایل تصویری انتخاب کنید.'));if(file.size>8*1024*1024)return reject(new Error('حجم عکس باید کمتر از ۸ مگابایت باشد.'));const reader=new FileReader();reader.onerror=()=>reject(new Error('خواندن عکس انجام نشد.'));reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error('تصویر معتبر نیست.'));img.onload=()=>{const max=800,scale=Math.min(1,max/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);const dataUrl=canvas.toDataURL('image/jpeg',0.58);if(dataUrl.length>450000)return reject(new Error('حجم عکس پس از فشرده‌سازی هنوز زیاد است؛ عکس کوچک‌تری انتخاب کنید.'));resolve(dataUrl);};img.src=reader.result;};reader.readAsDataURL(file);});}
async function previewPurchasePhoto(input){pendingPurchasePhoto=null;const box=$('purchasePhotoPreview');if(!input.files||!input.files[0]){box.hidden=true;box.innerHTML='';return;}try{pendingPurchasePhoto=await compressPurchasePhoto(input.files[0]);box.innerHTML='<img alt="پیش‌نمایش عکس خرید" src="'+pendingPurchasePhoto+'"><button type="button" onclick="clearPurchasePhoto()">حذف عکس</button>';box.hidden=false;}catch(e){input.value='';box.hidden=true;toast(e.message)}}
function clearPurchasePhoto(){pendingPurchasePhoto=null;$('purchasePhoto').value='';$('purchasePhotoPreview').hidden=true;$('purchasePhotoPreview').innerHTML='';}
function renderTransactions(){$('transactions').innerHTML=data.transactions.length?data.transactions.map(x=>`<div class="entry transaction-entry"><span>${x.type==='in'?'➕':'➖'} ${esc(x.note||'تراکنش')}<small><br>${new Date(x.date).toLocaleDateString(localStorage.getItem('df_lang')==='en'?'en-IE':'fa-IR')}</small>${x.photo?`<br><img class="transaction-photo" alt="عکس خرید" src="${x.photo}">`:''}</span><b>${x.type==='in'?'+':'−'}${fa(x.amount)} ${localStorage.getItem('df_lang')==='en'?'Toman':'تومان'}</b></div>`).join(''):'<p>هنوز تراکنشی ثبت نشده است.</p>'}
function chooseDays(n){data.period=n;data.days={};data.score=0;save();renderProgress();toast('دوره '+fa(n)+' روزه آغاز شد.')}
function completeToday(){const now=new Date(),key=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');if(data.days[key])return toast('تمرین امروز قبلاً ثبت شده است.');data.days[key]=true;data.score+=10;save();renderProgress();toast('۱۰ امتیاز دریافت کردید!');syncState()}
function renderProgress(){const count=Object.keys(data.days).filter(k=>data.days[k]).length;$('progressText').textContent=`دوره انتخابی: ${fa(data.period)} روز | روزهای تکمیل‌شده: ${fa(count)} | روز بعدی: ${fa(Math.min(count+1,data.period))}`;$('progressBar').style.width=Math.min(100,count/data.period*100)+'%';$('score').textContent='امتیاز شما: '+fa(data.score);$('dailyHistory').textContent=count?`روزهای ثبت‌شده: ${fa(count)}`:'هنوز تمرینی ثبت نشده است.'}
function saveNote(){const v=$('noteText').value.trim();if(!v)return toast('متنی وارد کنید.');data.notes.unshift({text:v,date:new Date().toISOString()});$('noteText').value='';save();renderNotes();toast('یادداشت ذخیره شد.')}function renderNotes(){$('notesList').innerHTML=data.notes.map(n=>`<div class="entry">${esc(n.text)}<small>${new Date(n.date).toLocaleDateString(localStorage.getItem('df_lang')==='en'?'en-IE':'fa-IR')}</small></div>`).join('')}
function saveGratitude(){const v=$('gratitude').value.trim();if(!v)return toast('تمرین را بنویسید.');data.gratitude.unshift({text:v,date:new Date().toISOString()});save();$('gratitude').value='';toast('تمرین قدردانی ثبت شد.')}function completeMind(){data.score+=5;save();toast('۵ امتیاز تمرین ذهنی دریافت کردید.')}
function renderRewards(){$('rewardScore').textContent=fa(data.score);$('rewardList').innerHTML=[10,50,100,250].map(n=>`<div class="entry">${n} امتیاز — ${data.score>=n?'دریافت‌شده':'قفل'}</div>`).join('');$('dreamList').innerHTML=data.dreams.map(x=>`<div class="entry">🌟 ${esc(x)}</div>`).join('')}function addDream(){const v=$('dreamInput').value.trim();if(!v)return;data.dreams.push(v);$('dreamInput').value='';save();renderRewards()}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setChannel(c){channel='email';$('emailField').hidden=false;$('emailMethod').classList.add('selected');$('authMsg').textContent='روش تأیید: ایمیل'}
let serverCheckPromise=null;

function checkServer(){
  if(serverCheckPromise) return serverCheckPromise;

  serverCheckPromise=(async()=>{
    const status=$('status');

    if(!apiBase()){
      status.textContent='● سرور تنظیم نشده';
      return;
    }

    let lastError=null;

    for(let attempt=0;attempt<2;attempt++){
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),45000);

      try{
        const r=await fetch(apiBase()+'/health',{
          signal:controller.signal,
          cache:'no-store'
        });

        if(!r.ok)throw new Error('HTTP '+r.status);

        const result=await r.json();
        if(result.status!=='ok')throw new Error('پاسخ سلامت سرور معتبر نیست.');

        status.textContent='● سرور آنلاین';
        status.style.color='#b8fff0';
        loadPublicConfig();
        return;
      }catch(e){
        lastError=e;
        console.error('Server connection attempt '+(attempt+1)+':',e);
      }finally{
        clearTimeout(timeout);
      }

      if(attempt===0){
        await new Promise(resolve=>setTimeout(resolve,1500));
      }
    }

    const errorName=lastError?.name||'UnknownError';
    const errorMessage=lastError?.message||String(lastError||'بدون جزئیات');
    const nativeError=window.__nativeNetError
      ? ' | گزارش اندروید: '+window.__nativeNetError
      : '';
    status.textContent='● خطای اتصال: '+errorName+' — '+errorMessage
      +' | اینترنت: '+(navigator.onLine?'متصل':'قطع')+nativeError;
    status.style.color='#ffe1a8';
    console.error('Server connection failed:',lastError);
  })().finally(()=>{
    serverCheckPromise=null;
  });

  return serverCheckPromise;
}

async function loadPublicConfig(){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);

  try{
    const r=await fetch(apiBase()+'/api/config/public',{
      signal:controller.signal,
      cache:'no-store'
    });
    if(!r.ok)return;

    const j=await r.json();
    const hero=document.querySelector('.hero div');

    if(j.data&&j.data.welcome&&hero){
      hero.textContent=String(j.data.welcome).replace(/^"|"$/g,'');
    }
  }catch(e){
    console.log('Public config unavailable:',e.message);
  }finally{
    clearTimeout(timeout);
  }
}
async function requestOtp(){try{const b={channel};if(channel==='email')b.email=$('authEmail').value.trim();else b.phone=$('authPhone').value.trim();const r=await api('/api/auth/request-otp',b);$('authMsg').textContent=r.message||'کد ارسال شد.';toast('کد تأیید ارسال شد.')}catch(e){$('authMsg').textContent=e.message;toast(e.message)}}
function establishLogin(user){
 token=user.token;
 persistAuthToken(token);
 currentUser={
  id:user.id,display_name:user.display_name||user.name||'',
  email:user.email||'',phone:user.phone||'',username:user.username||'',
  role:user.role||'user'
 };
 role=currentUser.role;
 guestMode=false;
 localStorage.removeItem('df_guest');
 localStorage.setItem('df_user',JSON.stringify(currentUser));
 localStorage.setItem('df_role',role);
 activateUserData();
 applyRoleUI();
 show('home');
}
async function verifyOtp(){
  try{const b={channel,code:$('otpCode').value.trim(),name:$('authName').value.trim()};if(channel==='email')b.email=$('authEmail').value.trim();else b.phone=$('authPhone').value.trim();const r=await api('/api/auth/verify-otp',b);establishLogin(r.data);$('authMsg').textContent='ورود موفق؛ خوش آمدید '+r.data.name;toast('ورود موفق');await loadState();}
  catch(e){$('authMsg').textContent=e.message;toast(e.message)}
}
function logout(){token='';role='user';clearAuthToken();localStorage.removeItem('df_role');localStorage.removeItem('df_user');currentUser=null;guestMode=false;localStorage.removeItem('df_guest');applyRoleUI();show('account');$('authMsg').textContent='از حساب خارج شدید.';toast('خروج انجام شد.')}async function adminLogin(){try{const r=await api('/api/auth/login',{email:$('adminEmail').value.trim(),password:$('adminPassword').value});if(r.data.role!=='admin')throw Error('این حساب دسترسی مدیر ندارد.');establishLogin(r.data);toast('ورود مدیر موفق بود.')}catch(e){toast(e.message)}}
function saveDailyAmount(){const amount=Number($('dailyAmountInput').value);if(!Number.isFinite(amount)||amount<0||!Number.isSafeInteger(amount))return toast('مبلغ روزانه باید عدد صحیح و صفر یا بیشتر باشد.');data.dailyAmount=amount;store.set('dailyAmount',amount);save();updateHome();toast('مبلغ روزانه ذخیره شد.');}
async function saveSetting(){try{const key=$('settingKey').value.trim(),value=JSON.parse($('settingValue').value);const r=await api('/api/admin/settings/'+encodeURIComponent(key),{value},'PUT');toast('تنظیمات ذخیره شد.');$('adminOutput').textContent=JSON.stringify(r.data,null,2)}catch(e){toast(e.message)}}async function loadUsers(){try{const r=await api('/api/admin/users',null,'GET');$('adminOutput').innerHTML=r.data.map(u=>`<div class="entry">${esc(u.display_name)} — ${esc(u.email||u.phone||'')} — ${esc(u.role)} ${u.disabled?'(غیرفعال)':''}</div>`).join('')}catch(e){toast(e.message)}}
async function sendChat(){const m=$('chatInput').value.trim();if(!m)return;$('chatInput').value='';$('chatLog').innerHTML+=`<div class="bubble me">${esc(m)}</div>`;try{const r=await api('/api/ai/chat',{message:m});$('chatLog').innerHTML+=`<div class="bubble">${esc(r.data.answer)}</div>`}catch(e){$('chatLog').innerHTML+=`<div class="bubble">${esc(e.message)}</div>`}}
function stateSyncMetaKey(kind){
 const id=currentUser&&currentUser.id;
 return id?'df_state_'+kind+'_'+String(id):'';
}
let stateSyncTimer=null,stateSyncInFlight=null,stateSyncRevision=0,stateSyncCompletedRevision=0;
function scheduleStateSync(){
 const dirtyKey=stateSyncMetaKey('dirty');
 if(!dirtyKey)return;
 localStorage.setItem(dirtyKey,'1');
 stateSyncRevision++;
 if(stateSyncTimer)clearTimeout(stateSyncTimer);
 stateSyncTimer=setTimeout(()=>{stateSyncTimer=null;syncState();},650);
}
async function syncState(){
 const dirtyKey=stateSyncMetaKey('dirty');
 const baseKey=stateSyncMetaKey('base');
 if(!dirtyKey)return;
 localStorage.setItem(dirtyKey,'1');
 if(stateSyncTimer){clearTimeout(stateSyncTimer);stateSyncTimer=null;}
 if(!token)return;
 if(stateSyncInFlight){
  await stateSyncInFlight;
  if(stateSyncRevision>stateSyncCompletedRevision&&localStorage.getItem(dirtyKey)==='1')return syncState();
  return;
 }
 const revision=stateSyncRevision;
 stateSyncInFlight=(async()=>{
  try{
   const safeState={...data,transactions:(data.transactions||[]).map(({photo,...t})=>t)};
   const expectedUpdatedAt=localStorage.getItem(baseKey)||null;
   const result=await api('/api/user/state',{state:safeState,expectedUpdatedAt},'PUT');
   if(result.updated_at)localStorage.setItem(baseKey,result.updated_at);
   if(stateSyncRevision===revision){
    localStorage.removeItem(dirtyKey);
    localStorage.removeItem(stateSyncMetaKey('conflict'));
   }
  }catch(e){
   if(e.status===409){
    localStorage.setItem(stateSyncMetaKey('conflict'),'1');
    console.warn('State sync conflict; local data preserved:',e.message);
   }else console.log('sync pending:',e.message);
  }finally{
   stateSyncCompletedRevision=revision;
  }
 })();
 try{await stateSyncInFlight;}finally{stateSyncInFlight=null;}
 if(stateSyncRevision>stateSyncCompletedRevision&&localStorage.getItem(dirtyKey)==='1')return syncState();
}
async function loadState(){
 if(!token)return;
 const dirtyKey=stateSyncMetaKey('dirty');
 const baseKey=stateSyncMetaKey('base');
 try{
  const r=await api('/api/user/state',null,'GET');
  if(localStorage.getItem(dirtyKey)==='1'){
   const remoteUpdatedAt=r.data&&r.data.updated_at||null;
   const knownUpdatedAt=localStorage.getItem(baseKey)||null;
   const remoteHasState=!!(r.data&&r.data.state&&Object.keys(r.data.state).length);
   if((knownUpdatedAt&&remoteUpdatedAt&&knownUpdatedAt===remoteUpdatedAt)||(!knownUpdatedAt&&!remoteUpdatedAt&&!remoteHasState)){
    await syncState();
    if(localStorage.getItem(dirtyKey)!=='1')return;
   }else{
    localStorage.setItem(stateSyncMetaKey('conflict'),'1');
   }
   renderTransactions();updateHome();
   toast(localStorage.getItem(stateSyncMetaKey('conflict'))==='1'
    ?'اطلاعات محلی حفظ شد؛ نسخه سرور تغییر کرده و برای جلوگیری از حذف سوابق، همگام‌سازی متوقف شد.'
    :'تغییرات محلی برای همگام‌سازی نگه داشته شد.');
   return;
  }
  if(r.data&&r.data.state){
   if(r.data.updated_at)localStorage.setItem(baseKey,r.data.updated_at);
   const localPhotos=Object.fromEntries((data.transactions||[]).filter(t=>t.photo).map(t=>[String(t.id),t.photo]));
   data={...data,...r.data.state};
   data.dailyAmount=Number(data.dailyAmount||0);
   data.transactions=(data.transactions||[]).map(t=>({...t,photo:localPhotos[String(t.id)]||t.photo||null}));
   cleanLegacyWalletTransactions();
   store.set('transactions',data.transactions);
   store.set('days',data.days||{});
   store.set('score',data.score||0);
   store.set('period',data.period||100);
   store.set('dailyAmount',data.dailyAmount||0);
   store.set('notes',data.notes||[]);
   store.set('dreams',data.dreams||[]);
   store.set('gratitude',data.gratitude||[]);
   store.set('gratitude21',data.gratitude21||[]);
   store.set('game',data.game||null);
   store.set('abundanceGame',data.abundanceGame||null);
   renderTransactions();updateHome();
   toast('اطلاعات حساب با سرور همگام شد.');
  }
 }catch(e){console.log('load state:',e.message)}
}
// Property-trading board game: original Persian property names and artwork, using familiar dice, rent, chance, jail and development mechanics.
const names=['شروع','خیابان بهار','صندوق شانس','خیابان لاله','مالیات شهری','ایستگاه شمال','خیابان سرو','کارت رویداد','خیابان نسترن','خیابان ارغوان','بازداشتگاه','خیابان دریا','شرکت انرژی','خیابان ساحل','خیابان باران','ایستگاه شرق','خیابان سپیدار','صندوق شانس','خیابان یاس','خیابان آفتاب','پارک آزاد','خیابان نیلوفر','کارت رویداد','خیابان کوهستان','خیابان جنگل','ایستگاه جنوب','خیابان نارون','خیابان رز','شرکت آب','خیابان چشمه','برو به بازداشتگاه','خیابان الماس','خیابان کهکشان','صندوق شانس','خیابان ستاره','ایستگاه غرب','کارت رویداد','خیابان قصر','مالیات لوکس','خیابان فراوانی'];const prices={1:60,3:60,5:200,6:100,8:100,9:120,11:140,12:150,13:140,14:160,15:200,16:180,18:180,19:200,21:220,23:220,24:240,25:200,26:260,27:260,28:150,29:280,31:300,32:320,34:350,35:200,37:400};const colors={1:'#8b5a2b',3:'#8b5a2b',6:'#8ed4ef',8:'#8ed4ef',9:'#8ed4ef',11:'#d83b86',13:'#d83b86',14:'#d83b86',16:'#f28c28',18:'#f28c28',19:'#f28c28',21:'#d92929',23:'#d92929',24:'#d92929',26:'#f6d547',27:'#f6d547',29:'#f6d547',31:'#27864b',32:'#27864b',34:'#27864b',37:'#214caa'};

let gameAudioContext = null;

function gameSoundEnabled() {
    return localStorage.getItem('df_game_sound') !== 'off';
}

function gameSoundVolume() {
    const value = Number(localStorage.getItem('df_game_volume') ?? '0.45');
    return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0.45));
}

function setGameSoundEnabled(enabled) {
    localStorage.setItem('df_game_sound', enabled ? 'on' : 'off');
    if (enabled) playGameSound('move');
}

function setGameSoundVolume(value) {
    const volume = Math.max(0, Math.min(1, Number(value) || 0));
    localStorage.setItem('df_game_volume', String(volume));
}

function initGameSoundSettings() {
    const toggle = $('gameSoundToggle');
    const slider = $('gameSoundVolume');
    if (toggle) toggle.checked = gameSoundEnabled();
    if (slider) slider.value = String(gameSoundVolume());
}

function playGameSound(type) {
    if (!gameSoundEnabled() || gameSoundVolume() <= 0) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    try {
        if (!gameAudioContext) gameAudioContext = new AudioContextClass();
        if (gameAudioContext.state === 'suspended') gameAudioContext.resume();

        const patterns = {
            dice: [[280,.07,'square'],[420,.07,'square'],[620,.09,'square']],
            move: [[540,.045,'triangle']],
            buy: [[660,.10,'sine'],[880,.16,'sine']],
            rent: [[330,.11,'sawtooth'],[220,.14,'sawtooth']],
            reward: [[660,.10,'sine'],[880,.10,'sine'],[1100,.18,'sine']],
            tax: [[260,.13,'triangle']],
            jail: [[180,.20,'sawtooth']],
            build: [[440,.08,'triangle'],[660,.13,'triangle']],
            mortgage: [[380,.12,'sine']]
        };

        const notes = patterns[type] || patterns.move;
        const volume = gameSoundVolume();

        notes.forEach((note, index) => {
            const [frequency, duration, wave] = note;
            const start = gameAudioContext.currentTime + index * .09;
            const oscillator = gameAudioContext.createOscillator();
            const gain = gameAudioContext.createGain();

            oscillator.type = wave;
            oscillator.frequency.setValueAtTime(frequency, start);
            gain.gain.setValueAtTime(.0001, start);
            gain.gain.exponentialRampToValueAtTime(
                Math.max(.0002, volume * .11), start + .012
            );
            gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
            oscillator.connect(gain);
            gain.connect(gameAudioContext.destination);
            oscillator.start(start);
            oscillator.stop(start + duration + .02);
        });
    } catch (error) {
        console.warn('Game audio unavailable:', error);
    }
}

function freshGame(){return{cash:1500,bot:1500,pos:0,botPos:0,turn:'me',owned:{},houses:{},jailed:0,botJailed:0,round:0,over:false,message:'بازی آغاز شد؛ تاس بیندازید.'}}function newGame(){data.game=freshGame();save();renderGame();toast('بازی جدید شروع شد.')}function g(){if(!data.game)data.game=freshGame();return data.game}
function boardPositions(){let a=[];for(let c=10;c>=0;c--)a.push([10,c]);for(let r=9;r>=0;r--)a.push([r,0]);for(let c=1;c<=10;c++)a.push([0,c]);for(let r=1;r<=9;r++)a.push([r,10]);return a}
function renderGame(){let x=g(),p=boardPositions();$('board').style.gridTemplateColumns='repeat(11,minmax(0,1fr))';$('board').innerHTML=Array.from({length:121},()=>'<div></div>').join('');names.forEach((n,i)=>{const [r,c]=p[i],idx=r*11+c;let owner=x.owned[i],cls=(x.pos===i?' me':'')+(x.botPos===i?' bot':'');let price=prices[i];$('board').children[idx].outerHTML=`<div class="square${cls}" style="grid-row:${r+1};grid-column:${c+1}"><div class="color" style="background:${colors[i]||'#cbd5e1'}"></div><span>${esc(n)}</span><b>${owner==='me'?'👤':owner==='bot'?'🤖':price?fa(price):''}</b></div>`});const ownedAssetValue=Object.keys(x.owned||{}).filter(k=>x.owned[k]==='me').reduce((sum,k)=>sum+(Number(prices[k])||0)+(Number(x.houses&&x.houses[k])||0)*100,0);$('playerCash').textContent=fa(x.cash)+' تومان';$('playerAssets').textContent=fa(x.cash+ownedAssetValue)+' تومان';$('botCash').textContent=fa(x.bot);$('turnLabel').textContent=x.turn==='me'?'شما':'رقیب';$('gameMessage').textContent=x.message;$('rollBtn').disabled=x.over||x.turn!=='me';$('gameActions').innerHTML='';const tile=names[x.pos];if(x.owned[x.pos]==='me'&&prices[x.pos])$('gameActions').innerHTML='<button onclick="buildHouse()">ساخت خانه</button><button onclick="mortgage()">رهن ملک</button>';const list=Object.keys(x.owned).filter(k=>x.owned[k]==='me').map(k=>`<span class="entry">${esc(names[k])} — ${fa(prices[k])} تومان</span>`).join('');$('owned').innerHTML=list||'هنوز ملکی ندارید.';if(x.pendingBuy!=null){const i=Number(x.pendingBuy);$('gameActions').innerHTML='<button onclick="buyProperty('+i+')">خرید ملک ('+fa(prices[i])+' تومان)</button><button onclick="passProperty()">رد خرید</button>';}const roll=$('rollBtn');if(roll){roll.disabled=!!x.over||x.turn!=='me'||!!x.isRolling;roll.onclick=rollDice;roll.setAttribute('aria-label','انداختن تاس و حرکت مهره');}saveGameOnly();if(window.renderMonopoly3D)window.renderMonopoly3D(x,p,names,prices,colors)}
function showSelectedMonopolyProperty(index){
 const panel=$('mw-selected-property');
 if(!panel)return;
 const x=g(),i=Number(index),owner=x.owned[i];
 panel.hidden=false;
 panel.innerHTML='<b>'+esc(names[i]||'ملک')+'</b><span>قیمت: '+fa(prices[i]||0)+' تومان</span><span>مالک: '+(owner==='me'?'شما':owner==='bot'?'رقیب':'بدون مالک')+'</span><span>سطح ساخت: '+fa(x.houses[i]||0)+'</span>';
}
window.addEventListener('faravana-property-selected',event=>showSelectedMonopolyProperty(event.detail.index));
function saveGameOnly(){store.set('game',data.game)}function rollDice(){
 const x=g();
 if(x.over||x.turn!=='me'||x.isRolling)return false;
 x.isRolling=true;
 const dieA=1+Math.floor(Math.random()*6),dieB=1+Math.floor(Math.random()*6),d=dieA+dieB;
 x.lastRoll=[dieA,dieB];x.lastMove=d;
 const cube=$('diceCube');
 if(cube){cube.textContent='⚄';cube.classList.remove('rolling');void cube.offsetWidth;cube.classList.add('rolling');}
 try{if(typeof window.rollMonopoly3DDice==='function')window.rollMonopoly3DDice(dieA,dieB);}catch(e){console.warn('Player dice animation:',e);}
 try{
  movePlayer('me',d);
 }catch(error){
  x.message='خطا در حرکت مهره: '+(error&&error.message||error);
  console.error('Monopoly move failed:',error);
 }finally{
  x.isRolling=false;
  renderGame();
 }
 if(!x.over&&x.pendingBuy==null)endUserTurn();
 return true;
}
window.rollDice=rollDice;
function endUserTurn(){let x=g();if(x.over)return; x.pendingBuy=null;x.turn='bot';renderGame();setTimeout(botTurn,900)}
function movePlayer(who,d){let x=g(),pos=who==='me'?'pos':'botPos',cash=who==='me'?'cash':'bot',other=who==='me'?'bot':'me';let old=x[pos];x[pos]=(x[pos]+d)%40;if(x[pos]<old)x[cash]+=200;let i=x[pos],owner=x.owned[i],price=prices[i];x.message=(who==='me'?'شما':'رقیب')+' '+fa(d)+' خانه حرکت کرد و به «'+names[i]+'» رسید.';if(i===30){x[pos]=10;if(who==='me')x.jailed=1;else x.botJailed=1;x.message+=' انتقال به بازداشتگاه!';playGameSound('jail');return}if(i===4){x[cash]-=200;x.message+=' مالیات شهری: ۲۰۰';}else if(i===38){x[cash]-=100;x.message+=' مالیات لوکس: ۱۰۰';}else if(i===2||i===7||i===17||i===22||i===33||i===36){let cards=[['پاداش فرصت: ۱۰۰ دریافت کردید.',100],['هزینه تعمیرات: ۵۰ پرداخت کردید.',-50],['جایزه مسابقه: ۱۵۰ دریافت کردید.',150],['عوارض شهری: ۷۵ پرداخت کردید.',-75],['سود سرمایه‌گذاری: ۸۰ دریافت کردید.',80]];let card=cards[Math.floor(Math.random()*cards.length)];x[cash]+=card[1];x.message+=' '+card[0]}else if(price){if(!owner){if(who==='me'){x.pendingBuy=i;x.message+=` قیمت ملک ${fa(price)} است.`;$('gameActions').innerHTML=`<button onclick="buyProperty(${i})">خرید ملک (${fa(price)})</button><button onclick="passProperty()">رد خرید</button>`}else if(x.bot>=price){x.owned[i]='bot';x.bot-=price;x.message+=' رقیب ملک را خرید.'}}else if(owner!==who){let rent=Math.round(price*(x.houses[i]?0.25+0.15*x.houses[i]:0.12));x[cash]-=rent;x[owner==='me'?'cash':'bot']+=rent;x.message+=` اجاره ${fa(rent)} پرداخت شد.`}}if(x.message.includes('اجاره'))playGameSound('rent');
else if(x.message.includes('مالیات')||x.message.includes('عوارض')||x.message.includes('تعمیرات'))playGameSound('tax');
else if(x.message.includes('پاداش')||x.message.includes('جایزه')||x.message.includes('سود')||x.message.includes('دریافت'))playGameSound('reward');
else if(x.message.includes('ملک را خرید'))playGameSound('buy');
else playGameSound('move');
if(x.cash<0||x.bot<0){x.over=true;x.message+=' بازی به دلیل ورشکستگی پایان یافت.'}}
function buyProperty(i){let x=g(),p=prices[i];if(x.turn!=='me'||x.owned[i]||!p||x.cash<p)return toast('شرایط خرید فراهم نیست.');x.cash-=p;x.owned[i]='me';x.message='ملک «'+names[i]+'» خریداری شد.';playGameSound('buy');x.pendingBuy=null;renderGame();if(typeof window.selectMonopoly3DProperty==='function')window.selectMonopoly3DProperty(i);showSelectedMonopolyProperty(i);endUserTurn()}function passProperty(){let x=g();$('gameActions').innerHTML='';x.pendingBuy=null;x.message='از خرید ملک صرف‌نظر کردید.';renderGame();endUserTurn()}
function botTurn(){let x=g();if(x.over)return;let d=2+Math.floor(Math.random()*11);movePlayer('bot',d);x.turn='me';x.round++;if(x.cash<0||x.bot<0){x.over=true;x.message+=' بازی تمام شد.'}renderGame()}
function buildHouse(){let x=g(),i=x.pos;if(x.owned[i]!=='me'||x.cash<100)return toast('برای ساخت خانه باید مالک ملک باشید و ۱۰۰ واحد داشته باشید.');x.houses[i]=(x.houses[i]||0)+1;if(x.houses[i]>4)x.houses[i]=4;x.cash-=100;x.message='خانه برای '+names[i]+' ساخته شد؛ اجاره افزایش یافت.';playGameSound('build');renderGame()}
function mortgage(){let x=g(),i=x.pos;if(x.owned[i]!=='me')return;delete x.owned[i];x.cash+=Math.floor(prices[i]*.5);x.message='ملک به رهن گذاشته شد.';playGameSound('mortgage');renderGame()}
checkServer();
try{$('today').textContent=new Date().toLocaleDateString('fa-IR');}catch(e){console.error('Startup date:',e);}
for(const [name,fn] of [['home',updateHome],['transactions',renderTransactions],['progress',renderProgress],['notes',renderNotes],['rewards',renderRewards],['game',renderGame]]){
  try{fn();}catch(e){console.error('Startup '+name+':',e);const status=$('status');if(status)status.textContent='خطای راه‌اندازی '+name+': '+e.message;}
}
refreshSession().then(async isAuthenticated=>{
  if(isAuthenticated){
    await loadState();
    try{
      const pendingSynced=await flushAbundancePending();
      if(pendingSynced!==false)await loadAbundanceStatus();
    }catch(error){console.warn('Abundance startup refresh:',error);}
  }
}).catch(error=>console.error('Startup session restore failed:',error));

// --- v5.1 role separation and manager-published learning library ---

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
  // Keep the last authenticated local profile: the game must remain usable offline.
  const readCachedUser=()=>{
    try{return JSON.parse(localStorage.getItem('df_user')||'null');}
    catch(_){return null;}
  };
  if(!token){
    currentUser=readCachedUser();
    if(currentUser&&currentUser.id){
      role=currentUser.role||localStorage.getItem('df_role')||'user';
      guestMode=false;
      applyRoleUI();
      show('home');
      if($('authMsg'))$('authMsg').textContent='حساب ذخیره‌شده روی این گوشی فعال است؛ برای همگام‌سازی کامل، اتصال اینترنت و ورود دوباره به سرور لازم است.';
      return true;
    }
    currentUser=null;
    role='user';
    applyRoleUI();
    show(guestMode?'home':'account');
    if($('authMsg'))$('authMsg').textContent='نشست آنلاین ذخیره‌شده پیدا نشد. برای ورود به حساب، اینترنت را وصل کنید.';
    return false;
  }
  // Restore the last locally saved account and its data immediately; server validation continues in background.
  const cachedUser=readCachedUser();
  if(cachedUser&&cachedUser.id){
    currentUser=cachedUser;
    role=cachedUser.role||localStorage.getItem('df_role')||'user';
    guestMode=false;
    activateUserData();
    updateHome();
    show('home');
    if($('sessionInfo'))$('sessionInfo').textContent='حساب ذخیره‌شده؛ در حال همگام‌سازی...';
  }
  try{
    const r=await api('/api/auth/me',null,'GET');
    currentUser=r.data;
    role=r.data.role;
    guestMode=false;
    localStorage.removeItem('df_guest');
    localStorage.setItem('df_user',JSON.stringify(currentUser));
    localStorage.setItem('df_role',role);
    activateUserData();
    applyRoleUI();
    show('home');
    return true;
  }catch(e){
    if(e.status===401){
      // Server rejected the token. Stop using it, but preserve the local profile/data
      // so the user can still access the locally saved game and explicitly re-login.
      clearAuthToken();
      currentUser=readCachedUser();
      role=currentUser&&currentUser.role?currentUser.role:(localStorage.getItem('df_role')||'user');
      guestMode=false;
      applyRoleUI();
      show(currentUser&&currentUser.id?'home':(guestMode?'home':'account'));
      if($('authMsg'))$('authMsg').textContent='نشست آنلاین توسط سرور تأیید نشد؛ اطلاعات محلی و بازی ذخیره‌شده حفظ شده‌اند. برای همگام‌سازی دوباره وارد شوید.';
      return !!(currentUser&&currentUser.id);
    }
    currentUser=readCachedUser();
    role=currentUser&&currentUser.role?currentUser.role:(localStorage.getItem('df_role')||'user');
    guestMode=!!(currentUser&&currentUser.id)?false:guestMode;
    applyRoleUI();
    show(currentUser&&currentUser.id?'home':(guestMode?'home':'account'));
    if($('authMsg'))$('authMsg').textContent='اتصال به سرور برقرار نیست؛ حساب و اطلاعات ذخیره‌شده روی گوشی حفظ شده‌اند و بازی فراوانی در حالت آفلاین قابل استفاده است.';
    return !!(currentUser&&currentUser.id);
  }
}
async function verifyOtp(){
  try{const b={channel,code:$('otpCode').value.trim(),name:$('authName').value.trim()};if(channel==='email')b.email=$('authEmail').value.trim();else b.phone=$('authPhone').value.trim();const r=await api('/api/auth/verify-otp',b);token=r.data.token;persistAuthToken(token);await refreshSession();$('authMsg').textContent='ورود موفق؛ خوش آمدید '+r.data.name;await loadState();toast('ورود موفق');}
  catch(e){$('authMsg').textContent=e.message;toast(e.message)}
}
async function adminLogin(){
  try{
    const r=await api('/api/auth/login',{email:$('adminEmail').value.trim(),password:$('adminPassword').value});
    if(!r.data||r.data.role!=='admin')throw Error('این حساب دسترسی مدیر ندارد.');
    token=r.data.token;
    persistAuthToken(token);
    currentUser={id:r.data.id,display_name:r.data.display_name||r.data.name||'',email:r.data.email||'',phone:r.data.phone||'',username:r.data.username||'',role:'admin'};
    role='admin';
    localStorage.setItem('df_role','admin');
    localStorage.setItem('df_user',JSON.stringify(currentUser));activateUserData();
    await refreshSession();
    show('library');
    loadAdminContent();
    toast('ورود مدیر موفق بود.');
  }catch(e){toast(e.message)}
}
function enterGuestMode(){
  token='';
  currentUser=null;
  role='user';
  guestMode=true;
  clearAuthToken();
  localStorage.removeItem('df_role');
  localStorage.setItem('df_guest','1');localStorage.removeItem('df_user');activateUserData();activateUserData();
  applyRoleUI();
  show('home');
  toast('ورود مهمان فعال شد؛ فقط دو بازی در دسترس است.');
}
async function logout(){
  // Revoke the server-side session when online, then always clear this device.
  try{if(token)await api('/api/auth/logout',{},'POST');}catch(e){console.warn('Server logout could not be confirmed:',e.message);}
  token='';
  currentUser=null;
  role='user';
  guestMode=false;
  clearAuthToken();
  localStorage.removeItem('df_role');
  localStorage.removeItem('df_user');activateUserData();
  localStorage.removeItem('df_guest');activateUserData();
  applyRoleUI();
  $('authMsg').textContent='از حساب خارج شدید.';
  show('account');
  toast('خروج انجام شد.');
}
async function createTextContent(){
  if(!currentUser||currentUser.role!=='admin')return toast('فقط مدیر اجازه انتشار محتوا دارد.');
  try{const r=await api('/api/admin/content/text',{title:$('textTitle').value,description:$('textDescription').value,body_text:$('textBody').value,category:$('textCategory').value,published:false});$('textTitle').value='';$('textDescription').value='';$('textBody').value='';toast('درس به‌صورت پیش‌نویس ذخیره شد؛ برای کاربران منتشرش کنید.');loadAdminContent();}
  catch(e){toast(e.message)}
}
async function uploadContent(){
  if(!currentUser||currentUser.role!=='admin')return toast('فقط مدیر اجازه بارگذاری فایل دارد.');
  const f=$('contentFile').files[0];if(!f)return toast('ابتدا فایل را انتخاب کنید.');if(f.size>50*1024*1024)return toast('حداکثر حجم فایل ۵۰ مگابایت است.');
  const fd=new FormData();fd.append('file',f);fd.append('title',$('fileTitle').value.trim()||f.name);fd.append('description',$('fileDescription').value.trim());fd.append('category',$('fileCategory').value);fd.append('published',$('publishNow').checked?'true':'false');
  try{const r=await fetch(apiBase()+'/api/admin/content',{method:'POST',headers:{Authorization:'Bearer '+token},body:fd});let j={};try{j=await r.json()}catch(e){}if(!r.ok)throw Error(j.error||('خطای سرور '+r.status));$('contentFile').value='';$('fileTitle').value='';$('fileDescription').value='';toast('فایل بارگذاری شد.');loadAdminContent();}
  catch(e){toast(e.message)}
}
let adminContentCache=[];
async function loadAdminContent(){
  if(!currentUser||currentUser.role!=='admin')return;
  try{const r=await api('/api/admin/content',null,'GET');adminContentCache=r.data;$('contentOutput').innerHTML=r.data.map(f=>`<div class="entry admin-entry"><div><b>${esc(f.title)}</b><small>${esc(f.category)} · ${esc(f.mime_type)} · ${f.published?'منتشرشده':'پیش‌نویس'}</small><small>${esc(f.description||'بدون توضیح')}</small></div><div class="admin-actions"><button onclick="togglePublish('${f.id}',${!f.published})">${f.published?'لغو انتشار':'انتشار'}</button><button onclick="editContentTitle('${f.id}')">ویرایش</button><button onclick="deleteContent('${f.id}')">حذف</button></div></div>`).join('')||'<p>هنوز محتوایی ثبت نشده است.</p>';}
  catch(e){toast(e.message)}
}
async function togglePublish(id,published){try{await api('/api/admin/content/'+id,{published},'PATCH');toast(published?'محتوا منتشر شد.':'انتشار محتوا لغو شد.');loadAdminContent();loadPublishedContent();}catch(e){toast(e.message)}}
async function editContentTitle(id){const f=adminContentCache.find(x=>x.id===id);if(!f)return toast('محتوا پیدا نشد.');const title=prompt('عنوان جدید محتوا:',f.title||'');if(title===null)return;const description=prompt('توضیح جدید محتوا:',f.description||'');if(description===null)return;const category=prompt('دسته‌بندی (course, text, audio, video, image, document):',f.category||'course');if(category===null)return;const payload={title,description,category};if(f.body_text!==null&&f.body_text!==undefined){const body=prompt('متن کامل درس:',f.body_text);if(body===null)return;payload.body_text=body;}try{await api('/api/admin/content/'+id,payload,'PATCH');toast('محتوا ویرایش شد.');await loadAdminContent();loadPublishedContent();}catch(e){toast(e.message)}}
async function deleteContent(id){if(!confirm('این محتوا برای همه کاربران حذف شود؟'))return;try{await api('/api/admin/content/'+id,null,'DELETE');toast('محتوا حذف شد.');loadAdminContent();loadPublishedContent();}catch(e){toast(e.message)}}

var libraryCurrentCategory='books';
function libraryCategoryFor(f){
 const c=String(f.category||'').toLowerCase();
 const m=String(f.mime_type||'').toLowerCase();
 if(c==='audio'||m.startsWith('audio/'))return 'audio';
 if(c==='video'||m.startsWith('video/'))return 'video';
 if(c==='course')return 'courses';
 return 'books';
}
function showLibraryCategory(category){
 libraryCurrentCategory=category;
 $('libraryHome').hidden=true;
 ['libraryBooks','libraryCourses','libraryAudio','libraryVideo'].forEach(id=>$(id).hidden=true);
 const ids={books:'libraryBooks',courses:'libraryCourses',audio:'libraryAudio',video:'libraryVideo'};
 if(ids[category])$(ids[category]).hidden=false;
 $('contentViewer').hidden=true;
 loadPublishedContent();
 window.scrollTo({top:0,behavior:'smooth'});
}
function backToLibraryHome(){
 $('contentViewer').hidden=true;
 ['libraryBooks','libraryCourses','libraryAudio','libraryVideo'].forEach(id=>$(id).hidden=true);
 $('libraryHome').hidden=false;
 window.scrollTo({top:0,behavior:'smooth'});
}
function closeLibraryContent(){
 $('contentViewer').hidden=true;
 const ids={books:'libraryBooks',courses:'libraryCourses',audio:'libraryAudio',video:'libraryVideo'};
 if(ids[libraryCurrentCategory])$(ids[libraryCurrentCategory]).hidden=false;
 window.scrollTo({top:0,behavior:'smooth'});
}
function libraryContentCard(f){
 const id=String(f.id);
 const safeId=esc(id);
 const mime=String(f.mime_type||'');
 const action=f.body_text?`viewTextContent('${safeId}')`:`openContent('${safeId}','${esc(mime)}')`;
 const button=f.body_text?'مطالعه درس':libraryCategoryFor(f)==='audio'?'▶ پخش فایل صوتی':libraryCategoryFor(f)==='video'?'▶ مشاهده ویدئو':'مشاهده / دریافت';
 return `<article class="content-card"><div class="content-type">${esc(f.category||'محتوای آموزشی')}</div><h3>${esc(f.title||'بدون عنوان')}</h3><p>${esc(f.description||'')}</p><button class="primary" onclick="${action}">${button}</button></article>`;
}
async function loadPublishedContent(){
 if(!token){
  ['publishedBooks','publishedCourses','publishedAudio','publishedVideo'].forEach(id=>$(id).innerHTML='<p class="library-empty">برای مشاهده محتوای منتشرشده ابتدا وارد حساب شوید.</p>');
  return;
 }
 try{
  const r=await api('/api/content',null,'GET');
  const groups={books:[],courses:[],audio:[],video:[]};
  (r.data||[]).forEach(f=>groups[libraryCategoryFor(f)].push(f));
  const targets={books:'publishedBooks',courses:'publishedCourses',audio:'publishedAudio',video:'publishedVideo'};
  Object.keys(groups).forEach(k=>{
   const el=$(targets[k]);
   if(el)el.innerHTML=groups[k].map(libraryContentCard).join('')||'<p class="library-empty">هنوز محتوایی در این بخش منتشر نشده است.</p>';
  });
 }catch(e){
  const ids=['publishedBooks','publishedCourses','publishedAudio','publishedVideo'];
  ids.forEach(id=>$(id).textContent=e.message);
 }
}
async function viewTextContent(id){
 try{
  const r=await api('/api/content',null,'GET');
  const f=(r.data||[]).find(x=>String(x.id)===String(id));
  if(!f||!f.body_text)return toast('متن درس پیدا نشد.');
  ['libraryHome','libraryBooks','libraryCourses','libraryAudio','libraryVideo'].forEach(id=>$(id).hidden=true);
  $('contentViewer').hidden=false;
  $('contentViewerBody').innerHTML='<h3>'+esc(f.title)+'</h3><div class="library-reading-text">'+esc(f.body_text).replace(/\n/g,'<br>')+'</div>';
  $('contentViewer').scrollIntoView({behavior:'smooth'});
 }catch(e){toast(e.message)}
}
async function openContent(id,mime){
 const viewer=$('contentViewer');
 const body=$('contentViewerBody');
 if(!viewer||!body)return;
 try{
  ['libraryHome','libraryBooks','libraryCourses','libraryAudio','libraryVideo'].forEach(id=>$(id).hidden=true);
  viewer.hidden=false;
  body.innerHTML='';
  const isAudio=String(mime||'').startsWith('audio/');
  const isVideo=String(mime||'').startsWith('video/');
  if(isAudio||isVideo){
   const result=await api('/api/content/'+encodeURIComponent(id)+'/stream-url',null,'GET');
   if(!result.data||!result.data.accessToken)throw Error('نشانی پخش از سرور دریافت نشد.');
   const heading=document.createElement('h3');
   heading.textContent=isAudio?'پخش فایل صوتی':'پخش ویدئو';
   const media=document.createElement(isAudio?'audio':'video');
   media.controls=true;media.preload='metadata';media.style.width='100%';
   if(isVideo){media.playsInline=true;media.style.maxHeight='420px';}
   media.src=apiBase()+'/api/content/'+encodeURIComponent(id)+'/stream?access='+encodeURIComponent(result.data.accessToken);
   media.addEventListener('error',()=>toast('پخش فایل انجام نشد؛ اتصال اینترنت یا فرمت فایل را بررسی کنید.'));
   body.appendChild(heading);body.appendChild(media);
   viewer.scrollIntoView({behavior:'smooth'});return;
  }
  const response=await fetch(apiBase()+'/api/content/'+encodeURIComponent(id)+'/download',{headers:{Authorization:'Bearer '+token}});
  if(!response.ok){let j={};try{j=await response.json();}catch(e){}throw Error(j.error||'دریافت فایل انجام نشد.');}
  const blob=await response.blob();
  if(window.currentContentBlobUrl)URL.revokeObjectURL(window.currentContentBlobUrl);
  const url=URL.createObjectURL(blob);window.currentContentBlobUrl=url;
  if(String(mime||'').startsWith('image/')){
   body.innerHTML='<h3>نمایش تصویر</h3>';
   const img=document.createElement('img');img.alt='محتوای آموزشی';
   img.style.cssText='width:100%;height:auto;border-radius:12px';img.src=url;body.appendChild(img);
  }else if(mime==='application/pdf'){
   body.innerHTML='<h3>فایل PDF آماده دریافت است</h3>';
   const link=document.createElement('a');link.href=url;link.download='content.pdf';link.textContent='دریافت فایل PDF';body.appendChild(link);
  }else{
   body.innerHTML='<h3>فایل آماده دریافت است</h3>';
   const link=document.createElement('a');link.href=url;link.download='content-file';link.textContent='دریافت فایل';body.appendChild(link);
  }
  viewer.scrollIntoView({behavior:'smooth'});
 }catch(e){toast(e.message||'خطا در باز کردن محتوا');}
}

// Faravana online-first book reader with offline cache.
var faravaniBookManifest = null;
var faravaniBookId = 'think-and-grow-rich';
var faravaniBookCachePrefix = 'df_book_' + faravaniBookId + '_';

function faravaniChapterFile(number) {
  return number === 0 ? 'مقدمه.txt' : 'فصل-' + String(number).padStart(2,'0') + '.txt';
}
async function faravaniLocalText(number) {
  var response = await fetch('books/' + faravaniBookId + '/متن/' + encodeURIComponent(faravaniChapterFile(number)));
  if (!response.ok) throw Error('متن این بخش در نسخه آفلاین پیدا نشد.');
  return await response.text();
}
function faravaniBookCacheKey(number) {
  return number === 0
    ? faravaniBookCachePrefix + 'intro_v2'
    : faravaniBookCachePrefix + number;
}
function faravaniCacheText(number,text) {
  try { localStorage.setItem(faravaniBookCacheKey(number), text); } catch(e) { console.warn('Book cache unavailable:',e); }
}
function faravaniReadCache(number) {
  try { return localStorage.getItem(faravaniBookCacheKey(number)) || ''; } catch(e) { return ''; }
}
async function loadFaravaniBookChapters() {
  var holder=document.getElementById('faravaniBookChapters');
  if(!holder)return;
  try {
    var response=await fetch('books/' + faravaniBookId + '/فهرست_فصل‌ها.json');
    if(!response.ok)throw Error('فهرست فصل‌ها بارگذاری نشد.');
    faravaniBookManifest=await response.json();
    var serverChapters=[];
    if(token){
      try{
        var online=await api('/api/books/'+faravaniBookId+'/chapters',null,'GET');
        serverChapters=online.data||[];
      }catch(e){console.warn('Online book list unavailable; using local list.',e);}
    }
    var serverMap={};
    serverChapters.forEach(function(ch){serverMap[ch.chapter_number]=ch;});
    holder.innerHTML='';
    var entryMap={0:{number:0,title:'مقدمه کتاب'}};
            (faravaniBookManifest.chapters||[]).forEach(function(ch,index){
              entryMap[index+1]={number:index+1,title:ch.title};
            });
            serverChapters.forEach(function(ch){
              entryMap[ch.chapter_number]={
                number:ch.chapter_number,
                title:ch.title||('فصل '+ch.chapter_number)
              };
            });
            var entries=Object.keys(entryMap).map(function(key){
              return entryMap[key];
            }).sort(function(a,b){return a.number-b.number;});
            entries.forEach(function(entry){
      var onlineEntry=serverMap[entry.number];
      var button=document.createElement('button');
      button.type='button';
      button.className='book-chapter-button';
      button.textContent=onlineEntry&&onlineEntry.title?onlineEntry.title:entry.title;
      button.addEventListener('click',function(){
        openFaravaniText(button.textContent,faravaniChapterFile(entry.number),entry.number);
      });
      holder.appendChild(button);
    });
    var status=document.createElement('p');
    status.className='book-sync-status';
    status.textContent=token?(serverChapters.length?'فهرست با سرور بررسی شد.':'نسخه آفلاین؛ محتوای آنلاین هنوز منتشر نشده است.'):'برای همگام‌سازی آنلاین وارد حساب شوید؛ مطالعه آفلاین فعال است.';
    holder.appendChild(status);
  }catch(error){holder.textContent=error.message||'خطا در بارگذاری فهرست فصل‌ها';}
}
function openFaravaniBookContents() {
  var library=document.getElementById('offlineBooks');
  var category=document.getElementById('libraryBooks');
  var contents=document.getElementById('faravaniBookContents');
  var reader=document.getElementById('faravaniBookReader');
  var viewer=document.getElementById('contentViewer');
  if(category)category.hidden=true;
  if(library)library.hidden=true;
  if(viewer)viewer.hidden=true;
  if(reader)reader.hidden=true;
  if(contents)contents.hidden=false;
  if(!faravaniBookManifest)loadFaravaniBookChapters();
  window.scrollTo({top:0,behavior:'smooth'});
}
function backToFaravaniLibrary() {
  var category=document.getElementById('libraryBooks');
  var library=document.getElementById('offlineBooks');
  var contents=document.getElementById('faravaniBookContents');
  var reader=document.getElementById('faravaniBookReader');
  if(reader)reader.hidden=true;
  if(contents)contents.hidden=true;
  if(library)library.hidden=false;
  if(category)category.hidden=false;
  window.scrollTo({top:0,behavior:'smooth'});
}
function backToFaravaniContents() {
  var contents=document.getElementById('faravaniBookContents');
  var reader=document.getElementById('faravaniBookReader');
  var category=document.getElementById('libraryBooks');
  if(category)category.hidden=true;
  if(reader)reader.hidden=true;
  if(contents)contents.hidden=false;
  window.scrollTo({top:0,behavior:'smooth'});
}

var faravaniOpenChapterRequest=0;
async function openFaravaniText(title,file,number) {
  var request=++faravaniOpenChapterRequest;
  var contents=document.getElementById('faravaniBookContents');
  var reader=document.getElementById('faravaniBookReader');
  var heading=document.getElementById('faravaniReaderTitle');
  var status=document.getElementById('faravaniReaderStatus');
  var article=document.getElementById('faravaniReaderText');
  if(!reader||!heading||!status||!article)return;
  if(typeof number!=='number')number=file==='مقدمه.txt'?0:(Number((file.match(/\d+/)||[])[0])||0);
  if(contents)contents.hidden=true;
  reader.hidden=false;
  heading.textContent=title;
  status.textContent='در حال آماده‌سازی متن...';
  article.textContent='';
  article.setAttribute('dir','rtl');
  article.setAttribute('lang','fa');
  window.scrollTo({top:0,behavior:'smooth'});

  var content=faravaniReadCache(number);
  if(content.trim()){
    article.textContent=content;
    status.textContent='متن ذخیره‌شده نمایش داده شد.';
  }else{
    try{
      content=await faravaniLocalText(number);
      if(request!==faravaniOpenChapterRequest)return;
      if(content.trim()){
        faravaniCacheText(number,content);
        article.textContent=content;
        status.textContent='نسخه آفلاین نمایش داده شد.';
      }
    }catch(e){
      if(request!==faravaniOpenChapterRequest)return;
      status.textContent='نسخه آفلاین در دسترس نیست؛ در حال بررسی نسخه آنلاین...';
    }
  }

  if(!token)return;
  api('/api/books/'+faravaniBookId+'/chapters/'+number,null,'GET')
    .then(function(online){
      if(request!==faravaniOpenChapterRequest)return;
      var fresh=online&&online.data&&online.data.body_text||'';
      if(!fresh.trim())return;
      faravaniCacheText(number,fresh);
      article.textContent=fresh;
      status.textContent='متن به‌روز شد و برای مطالعه آفلاین ذخیره شد.';
    })
    .catch(function(e){
      if(request!==faravaniOpenChapterRequest)return;
      console.warn('Online chapter refresh unavailable:',e);
      if(article.textContent.trim()){
        status.textContent='نسخه ذخیره‌شده کتاب نمایش داده می‌شود.';
      }else if(e.status===404){
        status.textContent='این بخش هنوز توسط مدیر روی سرور منتشر نشده و نسخه آفلاین هم در دسترس نیست.';
      }else{
        status.textContent='متن این بخش در دسترس نیست؛ اتصال اینترنت را بررسی کنید.';
      }
    });
}

// Admin: import only missing chapters, then edit and publish individual chapters.
async function importFaravaniBookToServer(){
  if(!currentUser||currentUser.role!=='admin')return toast('فقط مدیر اجازه انتقال کتاب را دارد.');
  if(!confirm('مقدمه و فصل‌های موجود در APK فقط برای بخش‌هایی که روی سرور نیستند منتقل شوند؟'))return;
  try{
    var manifestResponse=await fetch('books/'+faravaniBookId+'/فهرست_فصل‌ها.json');
    if(!manifestResponse.ok)throw Error('فهرست محلی کتاب پیدا نشد.');
    var manifest=await manifestResponse.json();
    var existingResponse=await api('/api/books/'+faravaniBookId+'/chapters',null,'GET');
    var existing=new Set((existingResponse.data||[]).map(x=>Number(x.chapter_number)));
    var entries=[{number:0,title:'مقدمه کتاب',file:'مقدمه.txt'}];
    (manifest.chapters||[]).forEach(function(ch,index){
      entries.push({number:index+1,title:ch.title,file:faravaniChapterFile(index+1)});
    });
    var added=0,skipped=0;
    for(const entry of entries){
      if(existing.has(entry.number)){skipped++;continue;}
      var body=await faravaniLocalText(entry.number);
      if(!body.trim())throw Error('متن خالی است: '+entry.title);
      await api('/api/admin/books/'+faravaniBookId+'/chapters/'+entry.number,{
        title:entry.title,body_text:body,published:true
      },'PUT');
      faravaniCacheText(entry.number,body);
      added++;
    }
    toast('انتقال تمام شد؛ '+added+' بخش اضافه و '+skipped+' بخش موجود حفظ شد.');
    await loadFaravaniBookChapters();
    await loadFaravaniBookAdminEditor();
  }catch(e){toast(e.message||'انتقال کتاب انجام نشد.');}
}
async function loadFaravaniBookAdminEditor(){
  var select=document.getElementById('faravaniAdminChapter');
  if(!select)return;
  try{
    var r=await api('/api/books/'+faravaniBookId+'/chapters',null,'GET');
    var manifest=faravaniBookManifest;
    if(!manifest){
      var mr=await fetch('books/'+faravaniBookId+'/فهرست_فصل‌ها.json');
      manifest=await mr.json();
      faravaniBookManifest=manifest;
    }
    var options=[{number:0,title:'مقدمه کتاب'}];
    (manifest.chapters||[]).forEach(function(ch,i){options.push({number:i+1,title:ch.title});});
    select.innerHTML='';
    options.forEach(function(item){
      var option=document.createElement('option');
      option.value=String(item.number);
      option.textContent=item.number===0?'مقدمه کتاب':'فصل '+item.number+' - '+item.title;
      select.appendChild(option);
    });
    await loadFaravaniAdminChapter();
    var status=document.getElementById('faravaniAdminStatus');
    if(status)status.textContent='فهرست ویرایش آماده است.';
  }catch(e){toast(e.message||'دریافت فهرست مدیر ناموفق بود.');}
}
async function loadFaravaniAdminChapter(){
  var select=document.getElementById('faravaniAdminChapter');
  var titleInput=document.getElementById('faravaniAdminTitle');
  var bodyInput=document.getElementById('faravaniAdminBody');
  var publishInput=document.getElementById('faravaniAdminPublish');
  if(!select||!titleInput||!bodyInput)return;
  var number=Number(select.value);
  var title=number===0?'مقدمه کتاب':((faravaniBookManifest.chapters[number-1]||{}).title||('فصل '+number));
  var body='',published=false;
  try{
    var r=await api('/api/books/'+faravaniBookId+'/chapters/'+number,null,'GET');
    title=r.data.title||title;body=r.data.body_text||'';published=!!r.data.published;
  }catch(e){
    body=faravaniReadCache(number);
    if(!body)try{body=await faravaniLocalText(number);}catch(_){}
  }
  titleInput.value=title;
  bodyInput.value=body;
  if(publishInput)publishInput.checked=published;
  var status=document.getElementById('faravaniAdminStatus');
  if(status)status.textContent=body?'متن بخش بارگذاری شد.':'این بخش هنوز روی سرور ثبت نشده است.';
}
async function saveFaravaniAdminChapter(){
  if(!currentUser||currentUser.role!=='admin')return toast('فقط مدیر اجازه ویرایش کتاب را دارد.');
  var number=Number(document.getElementById('faravaniAdminChapter').value);
  var title=document.getElementById('faravaniAdminTitle').value.trim();
  var body=document.getElementById('faravaniAdminBody').value;
  var published=document.getElementById('faravaniAdminPublish').checked;
  try{
    await api('/api/admin/books/'+faravaniBookId+'/chapters/'+number,{
      title:title,body_text:body,published:published
    },'PUT');
    faravaniCacheText(number,body);
    toast('بخش کتاب ذخیره شد.');
    await loadFaravaniBookChapters();
    var status=document.getElementById('faravaniAdminStatus');
    if(status)status.textContent=published?'ذخیره و منتشر شد.':'ذخیره شد؛ هنوز پیش‌نویس است.';
  }catch(e){toast(e.message||'ذخیره فصل ناموفق بود.');}
}
document.addEventListener('DOMContentLoaded',loadFaravaniBookChapters);

// Do not trust the saved role label. The server verifies the token and returns the authoritative role.
applyRoleUI(); // Session restoration runs once during startup.

// Complete Persian/English interface dictionary. Persian remains the default.
const UI_TRANSLATIONS={
'فراوانا':'Faravana','✦ فراوانا':'✦ Faravana','قانون جذب، شکرگزاری و فراوانی':'Law of Attraction, Gratitude & Abundance','● آفلاین':'● Offline','● سرور آنلاین':'● Server online','● سرور در دسترس نیست':'● Server unavailable','● سرور تنظیم نشده':'● Server not configured',
'امروز، روزی تازه برای فراوانی است':'Today is a fresh day for abundance','مبلغ روزانه تنظیم نشده است':'Daily amount not set','مبلغ تمرین روزانه: ':'Daily practice amount: ','مبلغ تمرین روزانه:':'Daily practice amount:','تنظیمات تمرین روزانه':'Daily practice settings','مبلغ پول روزانه (تومان)':'Daily practice amount (Toman)','مبلغ دلخواه روزانه':'Your daily amount','ذخیره مبلغ روزانه':'Save daily amount','این مبلغ فقط برای برنامه‌ریزی تمرین شماست و به‌صورت خودکار از کیف پول کم نمی‌شود.':'This amount is for planning your practice only; it is not automatically deducted from your wallet.','عکس خرید (اختیاری)':'Purchase photo (optional)','شرح خرید یا تراکنش':'Purchase or transaction details','پیش‌نمایش عکس خرید':'Purchase photo preview','حذف عکس':'Remove photo','ثبت خرید امروز':'Record today’s purchase','خرید امروز ثبت شد.':'Today’s purchase saved.','مبلغ روزانه ذخیره شد.':'Daily amount saved.','مبلغ روزانه باید عدد صحیح و صفر یا بیشتر باشد.':'Daily amount must be a whole number greater than or equal to zero.','فقط فایل تصویری انتخاب کنید.':'Choose an image file only.','حجم عکس باید کمتر از ۸ مگابایت باشد.':'The image must be smaller than 8 MB.','خواندن عکس انجام نشد.':'Could not read the image.','تصویر معتبر نیست.':'Invalid image.','حجم عکس پس از فشرده‌سازی هنوز زیاد است؛ عکس کوچک‌تری انتخاب کنید.':'The compressed image is still too large; choose a smaller image.','روز ۱ از ۱۰۰':'Day 1 of 100','مسیر رشد و فراوانی':'Growth & Abundance Journey','ثبت خرید امروز':'Record Today’s Purchase','ثبت پیشرفت‌ها':'Log Progress','یادداشت‌ها':'Notes','تمرینات ذهنی':'Mind Exercises','جوایز و پاداش‌ها':'Rewards','بازی املاک (مونوپولی)':'Property Game (Monopoly)','آموزش‌ها و کتابخانه':'Learning Library','دستیار هوشمند':'AI Assistant','تنظیمات و حساب':'Settings & Account','کیف پول فراوانی':'Abundance Wallet','۰ تومان':'0 Toman','مجموع ورودی‌های ثبت‌شده':'Total recorded income','با ذهنی مثبت، هر روز یک قدم به سوی فراوانی بردارید.':'With a positive mindset, take one step toward abundance every day.',
'ثبت ورودی و خروجی روزانه و محاسبه موجودی تجمعی':'Record daily income and expenses and calculate your running balance','نوع تراکنش':'Transaction type','ورودی پول':'Income','خروجی پول':'Expense','مبلغ (تومان)':'Amount (Toman)','مثلاً ۱۰۰۰۰۰۰':'e.g. 1,000,000','شرح':'Description','شرح تراکنش':'Transaction description','ثبت تراکنش':'Save transaction','تاریخچه تراکنش‌ها':'Transaction history','هنوز تراکنشی ثبت نشده است.':'No transactions have been recorded yet.',
'برنامه رشد شخصی':'Personal growth plan','انتخاب دوره ۳۰ روزه':'Choose 30-day program','انتخاب دوره ۶۰ روزه':'Choose 60-day program','انتخاب دوره ۹۰ روزه':'Choose 90-day program','انتخاب دوره ۱۰۰ روزه':'Choose 100-day program','ثبت انجام تمرین امروز (+۱۰ امتیاز)':'Mark today’s exercise complete (+10 points)','یادداشت امروز...':'Today’s note...','ذخیره یادداشت':'Save note','تمرین قدردانی':'Gratitude Practice','سه چیزی را که امروز بابت آن‌ها سپاسگزار هستید بنویسید.':'Write three things you are grateful for today.','ثبت تمرین':'Save exercise','تأکید مثبت روزانه':'Daily positive affirmation','من شایسته رشد، آرامش و فرصت‌های تازه هستم.':'I deserve growth, peace, and new opportunities.','انجام شد':'Done','امتیاز شما:':'Your score:','اهداف و آرزوها':'Goals & dreams','هدف یا آرزوی شما':'Your goal or dream','افزودن به فهرست آرزوها':'Add to dream list',
'بازی املاک؛ رقابت خرید و توسعه':'Property game: buy and develop','نسخه مستقل با تاس، خرید ملک، اجاره، کارت رویداد، زندان و توسعه خانه و هتل.':'An independent game with dice, property purchases, rent, event cards, jail, and house and hotel upgrades.','دارایی شما:':'Your cash:','دارایی رقیب:':'Rival cash:','نوبت:':'Turn:','شما':'You','رقیب':'Rival','برای شروع بازی، تاس بیندازید.':'Roll the dice to start the game.','🎲 انداختن تاس':'🎲 Roll dice','شروع بازی جدید':'Start a new game','املاک شما':'Your properties','کتابخانه و آموزش‌ها':'Library & learning','دوره‌ها و فایل‌هایی که مدیر منتشر کرده است در این بخش نمایش داده می‌شوند.':'Courses and files published by the administrator appear here.','به‌روزرسانی محتوا':'Refresh content','برای مشاهده محتوای منتشرشده وارد حساب شوید.':'Sign in to view published content.','دستیار هوشمند فراوانی':'Abundance AI assistant','برای استفاده از دستیار، سرور و کلید API باید توسط مدیر پیکربندی شده باشد.':'The server and API key must be configured by the administrator to use the assistant.','پیام خود را بنویسید...':'Write your message...','ارسال پیام':'Send message',
'حساب کاربری':'Account','زبان برنامه / App language':'App language','فارسی':'Persian','ورود و ثبت‌نام کاربران':'User sign-in & registration','ایمیل':'Email','پیامک':'SMS','شماره با پیش‌شماره کشور':'Phone number with country code','نام نمایشی (برای ثبت‌نام)':'Display name (for registration)','نام شما':'Your name','ارسال کد تأیید':'Send verification code','کد شش‌رقمی':'Six-digit code','تأیید کد و ورود':'Verify code & sign in','خروج از حساب':'Sign out','ورود مدیر':'Administrator sign-in','این بخش فقط برای حسابی است که نقش مدیر آن در سرور ثبت شده باشد.':'Only an account assigned the administrator role on the server can use this section.','ایمیل مدیر':'Administrator email','رمز مدیر':'Administrator password','ورود به پنل مدیریت':'Open admin panel','وضعیت ورود: مهمان':'Signed out: Guest','پنل اختصاصی مدیر':'Administrator dashboard','فقط مدیر می‌تواند دوره و محتوای عمومی اضافه، ویرایش، منتشر یا حذف کند.':'Only the administrator can add, edit, publish, or delete courses and public content.','انتشار درس متنی':'Publish a text lesson','عنوان درس':'Lesson title','عنوان دوره یا درس':'Course or lesson title','توضیح کوتاه':'Short description','توضیح درس':'Lesson description','متن آموزشی':'Lesson content','متن درس را وارد کنید...':'Enter lesson text...','دسته‌بندی':'Category','دوره آموزشی':'Course','مقاله و متن':'Article / text','ذخیره درس متنی':'Save text lesson','بارگذاری فایل آموزشی':'Upload learning material','عنوان فایل':'File title','توضیح':'Description','توضیح برای کاربران':'Description for users','نوع محتوا':'Content type','فایل صوتی':'Audio','ویدئو':'Video','تصویر':'Image','فایل متنی یا PDF':'Text file or PDF','انتخاب فایل (حداکثر ۵۰ مگابایت)':'Choose file (up to 50 MB)','پس از بارگذاری برای کاربران منتشر شود':'Publish for users after upload','بارگذاری و ذخیره محتوا':'Upload and save content','مدیریت محتوا':'Content management','به‌روزرسانی فهرست محتوا':'Refresh content list','تنظیمات عمومی برنامه':'General app settings','کلید تنظیمات پویا':'Dynamic setting key','مقدار (JSON)':'Value (JSON)','"به فراوانا خوش آمدید"':'"Welcome to Faravana"','ذخیره تنظیمات':'Save settings','خروج مدیر':'Administrator sign out','⌂ خانه':'⌂ Home','▦ مسیر':'▦ Journey','🎲 بازی':'🎲 Game','☷ حساب':'☷ Account',
'مبلغ معتبر وارد کنید.':'Enter a valid amount.','تراکنش ثبت شد.':'Transaction saved.','دوره انتخابی:':'Selected program:','روزهای تکمیل‌شده:':'Completed days:','روز بعدی:':'Next day:','هنوز تمرینی ثبت نشده است.':'No exercises have been completed yet.','متنی وارد کنید.':'Enter some text.','یادداشت ذخیره شد.':'Note saved.','تمرین را بنویسید.':'Write your exercise.','تمرین قدردانی ثبت شد.':'Gratitude exercise saved.','۵ امتیاز تمرین ذهنی دریافت کردید.':'You earned 5 mind-exercise points.','بازی آغاز شد؛ تاس بیندازید.':'The game has started; roll the dice.','بازی جدید شروع شد.':'A new game has started.','هنوز ملکی ندارید.':'You do not own any properties yet.','ساخت خانه':'Build house','رهن ملک':'Mortgage property','خرید ملک':'Buy property','رد خرید':'Pass','شرایط خرید فراهم نیست.':'Purchase conditions are not met.','انتقال به بازداشتگاه!':'Sent to jail!','مالیات شهری:':'City tax:','مالیات لوکس:':'Luxury tax:','ملک خریداری شد.':'Property purchased.','از خرید ملک صرف‌نظر کردید.':'You passed on the property.','بازی تمام شد.':'Game over.','بازی به دلیل ورشکستگی پایان یافت.':'The game ended due to bankruptcy.','برای ساخت خانه باید مالک ملک باشید و ۱۰۰ واحد داشته باشید.':'You must own the property and have 100 units to build a house.','ملک به رهن گذاشته شد.':'Property mortgaged.','فقط مدیر اجازه انتشار محتوا دارد.':'Only the administrator can publish content.','فقط مدیر اجازه بارگذاری فایل دارد.':'Only the administrator can upload files.','ابتدا فایل را انتخاب کنید.':'Choose a file first.','حداکثر حجم فایل ۵۰ مگابایت است.':'Maximum file size is 50 MB.','فایل بارگذاری شد.':'File uploaded.','منتشرشده':'Published','پیش‌نویس':'Draft','بدون توضیح':'No description','لغو انتشار':'Unpublish','انتشار':'Publish','ویرایش عنوان':'Edit details','حذف':'Delete','هنوز محتوایی ثبت نشده است.':'No content has been added yet.','محتوا منتشر شد.':'Content published.','انتشار محتوا لغو شد.':'Content unpublished.','عنوان جدید محتوا:':'New content title:','توضیح جدید محتوا (برای خالی‌کردن بدون متن بماند):':'New description (leave blank to clear):','دسته‌بندی (course, text, audio, video, image, document):':'Category (course, text, audio, video, image, document):','اطلاعات محتوا ویرایش شد.':'Content details updated.','این محتوا برای همه کاربران حذف شود؟':'Delete this content for all users?','محتوا حذف شد.':'Content deleted.','متن درس پیدا نشد.':'Lesson text not found.','پخش فایل صوتی':'Audio player','پخش ویدئو':'Video player','نمایش تصویر':'Image viewer','مطالعه PDF':'Read PDF','فایل آماده دریافت است':'File ready to download','دریافت فایل':'Download file','از حساب خارج شدید.':'You have signed out.','خروج انجام شد.':'Signed out.','ورود مدیر موفق بود.':'Administrator signed in successfully.','ورود موفق':'Sign-in successful','کد تأیید ارسال شد.':'Verification code sent.','روش ورود:':'Sign-in method:','کد ارسال شد.':'Code sent.','تنظیمات ذخیره شد.':'Settings saved.','محتوا پیدا نشد.':'Content not found.','دریافت فایل انجام نشد.':'File download failed.','سرور آنلاین':'Server online','خطای سرور ':'Server error ',
'شروع':'Start','خیابان بهار':'Spring Street','صندوق شانس':'Chance Chest','خیابان لاله':'Tulip Street','مالیات شهری':'City Tax','ایستگاه شمال':'North Station','خیابان سرو':'Cypress Street','کارت رویداد':'Event Card','خیابان نسترن':'Wild Rose Street','خیابان ارغوان':'Judas Tree Street','بازداشتگاه':'Jail','خیابان دریا':'Sea Street','شرکت انرژی':'Energy Company','خیابان ساحل':'Coast Street','خیابان باران':'Rain Street','ایستگاه شرق':'East Station','خیابان سپیدار':'Poplar Street','خیابان یاس':'Jasmine Street','خیابان آفتاب':'Sunshine Street','پارک آزاد':'Free Parking','خیابان نیلوفر':'Water Lily Street','خیابان کوهستان':'Mountain Street','خیابان جنگل':'Forest Street','ایستگاه جنوب':'South Station','خیابان نارون':'Elm Street','خیابان رز':'Rose Street','شرکت آب':'Water Company','خیابان چشمه':'Spring Street','برو به بازداشتگاه':'Go to Jail','خیابان الماس':'Diamond Street','خیابان کهکشان':'Galaxy Street','خیابان ستاره':'Star Street','ایستگاه غرب':'West Station','خیابان قصر':'Palace Street','مالیات لوکس':'Luxury Tax','خیابان فراوانی':'Abundance Street',
'تراکنش':'Transaction','دریافت‌شده':'Earned','قفل':'Locked','محتوا':'Content','فایل':'File','دوره':'Program','درس':'Lesson','واردشده:':'Signed in:','نقش:':'Role:','مدیر':'Administrator','کاربر':'User','محتوا برای کاربران منتشر شده است.':'Content is published for users.','ثبت انجام تمرین امروز':'Mark today’s exercise complete','دوره انتخابی:':'Selected program:','روزهای تکمیل‌شده:':'Completed days:','روز بعدی:':'Next day:','روزهای ثبت‌شده:':'Completed days:','مجموع ورودی‌های ثبت‌شده':'Total recorded income','ورودی':'Income','خروجی':'Expense','خانه':'Home','موجودی':'Balance','تومان':'Toman','شما':'You','رقیب':'Rival','به فراوانا خوش آمدید':'Welcome to Faravana','آفلاین':'Offline','سرور آنلاین':'Server online','سرور در دسترس نیست':'Server unavailable'
};
const UI_REVERSE=Object.fromEntries(Object.entries(UI_TRANSLATIONS).map(([fa,en])=>[en,fa]));
function translateText(value,toEnglish){let s=String(value);if(toEnglish){if(UI_TRANSLATIONS[s])return UI_TRANSLATIONS[s];let m=s.match(/^روز (.+) از (.+)$/);if(m)return `Day ${m[1]} of ${m[2]}`;m=s.match(/^روزهای ثبت‌شده: (.+)$/);if(m)return `Completed days: ${m[1]}`;m=s.match(/^امتیاز شما: (.+)$/);if(m)return `Your score: ${m[1]}`;m=s.match(/^دوره انتخابی: (.+) \| روزهای تکمیل‌شده: (.+) \| روز بعدی: (.+)$/);if(m)return `Selected program: ${m[1]} | Completed days: ${m[2]} | Next day: ${m[3]}`;m=s.match(/^روزهای ثبت‌شده: (.+)$/);if(m)return `Completed days: ${m[1]}`;m=s.match(/^امتیاز شما: (.+)$/);if(m)return `Your score: ${m[1]}`;m=s.match(/^شما (.+) خانه حرکت کرد و به «(.+)» رسید\.$/);if(m)return `You moved ${m[1]} spaces and landed on “${m[2]}”.`;m=s.match(/^رقیب (.+) خانه حرکت کرد و به «(.+)» رسید\.$/);if(m)return `Your rival moved ${m[1]} spaces and landed on “${m[2]}”.`;m=s.match(/^موجودی شما: (.+)$/);if(m)return `Your balance: ${m[1]}`;m=s.match(/^مجموع ورودی‌های ثبت‌شده$/);if(m)return 'Total recorded income';

m=s.match(/^(شما|رقیب) (.+?) خانه حرکت کرد و به «(.+?)» رسید\.(.*)$/);
if(m){
  const who=m[1]==='شما'?'You':'Your rival';
  let tail=m[4];
  const rules=[
    [/ انتقال به بازداشتگاه!/g,' Sent to jail!'],
    [/ مالیات شهری: /g,' City tax: '],
    [/ مالیات لوکس: /g,' Luxury tax: '],
    [/پاداش فرصت: (.+?) دریافت کردید\./g,'Opportunity bonus: $1 received.'],
    [/هزینه تعمیرات: (.+?) پرداخت کردید\./g,'Repair cost: $1 paid.'],
    [/جایزه مسابقه: (.+?) دریافت کردید\./g,'Competition prize: $1 received.'],
    [/عوارض شهری: (.+?) پرداخت کردید\./g,'City fee: $1 paid.'],
    [/سود سرمایه‌گذاری: (.+?) دریافت کردید\./g,'Investment profit: $1 received.'],
    [/ قیمت ملک /g,' Property price: '],
    [/ رقیب ملک را خرید\./g,' Your rival purchased the property.'],
    [/ اجاره /g,' Rent: '],
    [/ پرداخت شد\./g,' paid.']
  ];
  for(const [pattern,replacement] of rules) tail=tail.replace(pattern,replacement);
  return `${who} moved ${m[2]} spaces and landed on “${m[3]}”.${tail}`;
}

m=s.match(/^ملک «(.+)» به قیمت (.+) خریداری شد\.$/);
if(m)return `Property “${m[1]}” purchased for ${m[2]}.`;

m=s.match(/^گزارش پایان سال (.+) ثبت شد\. سود خالص شما: (.+)\.(.*)$/);
if(m){
  let result=`Year ${m[1]} report saved. Your net profit: ${m[2]}.`;
  let tail=m[3];
  tail=tail.replace(/ بازی به دلیل ورشکستگی پایان یافت\./g,' The game ended due to bankruptcy.');
  tail=tail.replace(/ تبریک! شما دو سال متوالی به استقلال مالی رسیدید\./g,' Congratulations! You achieved financial independence for two consecutive years.');
  tail=tail.replace(/ ده سال به پایان رسید؛ گزارش نهایی عملکرد اقتصادی آماده است\./g,' The ten-year game has ended; the final financial performance report is ready.');
  return result+tail;
}

m=s.match(/^خانه برای (.+) ساخته شد؛ هزینه (.+)\.$/);
if(m)return `A house was built on ${m[1]}; cost: ${m[2]}.`;

m=s.match(/^ملک به مبلغ (.+) به رهن گذاشته شد\.$/);
if(m)return `Property mortgaged for ${m[1]}.`;

if(s==='از خرید ملک صرف‌نظر کردید.')return 'You declined to purchase the property.';
if(s==='شرایط خرید فراهم نیست.')return 'Purchase conditions are not met.';

return s;}return UI_REVERSE[s]||s;}
function setLanguage(lang){lang=lang==='en'?'en':'fa';localStorage.setItem('df_lang',lang);document.documentElement.lang=lang;document.documentElement.dir=lang==='fa'?'rtl':'ltr';document.body.dir=lang==='fa'?'rtl':'ltr';document.body.classList.toggle('english',lang==='en');document.title=lang==='en'?'Faravana':'فراوانا';const theme=document.querySelector('meta[name=theme-color]');if(theme)theme.content='#064b38';if($('languageSelect'))$('languageSelect').value=lang;if($('authLanguageSelect'))$('authLanguageSelect').value=lang;translateInterface();updateHome();renderProgress();renderTransactions();renderRewards();renderNotes();renderGame();}
const languageTextSources = new WeakMap();
const languageAttributeSources = new WeakMap();

function translateInterface(){
  const en = localStorage.getItem('df_lang') === 'en';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;

  while((node = walker.nextNode())){
    const parentTag = node.parentElement && node.parentElement.tagName;
    if(parentTag === 'SCRIPT' || parentTag === 'STYLE') continue;

    const current = node.nodeValue;
    if(!current.trim()) continue;

    let record = languageTextSources.get(node);
    if(!record){
      record = {source: current, applied: current};
      languageTextSources.set(node, record);
    }else if(current !== record.applied){
      record.source = current;
    }

    const trimmed = record.source.trim();
    const translated = en ? translateText(trimmed, true) : trimmed;
    const output = record.source.replace(trimmed, translated);

    if(node.nodeValue !== output) node.nodeValue = output;
    record.applied = output;
  }

  document.querySelectorAll('input,textarea,option').forEach(el=>{
    let records = languageAttributeSources.get(el);
    if(!records){
      records = new Map();
      languageAttributeSources.set(el, records);
    }

    ['placeholder','title'].forEach(attr=>{
      const current = el.getAttribute(attr);
      if(current === null) return;

      let record = records.get(attr);
      if(!record){
        record = {source: current, applied: current};
        records.set(attr, record);
      }else if(current !== record.applied){
        record.source = current;
      }

      const output = en ? translateText(record.source, true) : record.source;
      if(current !== output) el.setAttribute(attr, output);
      record.applied = output;
    });
  });
}
let languageObserver;function initializeLanguage(){setLanguage(localStorage.getItem('df_lang')||'fa');languageObserver=new MutationObserver(()=>{if(localStorage.getItem('df_lang')==='en')translateInterface()});languageObserver.observe(document.body,{childList:true,subtree:true,characterData:true});}
let lastServerRecheck=0;

function recheckServerOnReturn(){
  const now=Date.now();
  if(now-lastServerRecheck>=20000){
    lastServerRecheck=now;
    checkServer();
  }
  if(token){
    refreshSession().then(async isAuthenticated=>{
      const game=getAb();
      if(isAuthenticated&&!abundanceStatusLoading&&((game&&game.id&&game.status==='active')||getAbundancePending().length)){
        const pendingSynced=await flushAbundancePending();
        if(pendingSynced!==false)await loadAbundanceStatus();
      }
    }).catch(error=>console.warn('Abundance refresh after app resume:',error.message));
  }
}

window.addEventListener('online',()=>{
  recheckServerOnReturn();
});

window.addEventListener('offline',()=>{
  const status=$('status');
  if(status){
    status.textContent='● در حال بررسی اتصال سرور...';
    status.style.color='#ffe1a8';
  }
  setTimeout(()=>checkServer(),2000);
});

document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)recheckServerOnReturn();
});

initializeLanguage();
checkServer();


// v5.4: persistent Abundance Challenge, fixed Monopoly purchase flow, and two-step account access.
function moneyText(v,c){const n=Number(v||0);return n.toLocaleString(localStorage.getItem('df_lang')==='en'?'en-US':'fa-IR',{maximumFractionDigits:2})+(c==='USD'?' $':' تومان')}
function dayKey(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function getAb(){return data.abundanceGame||null}
function saveAb(){store.set('abundanceGame',data.abundanceGame);syncState()}
function show(id){if(id!=='abundance'&&getAb()&&getAb().status==='active')checkAbundanceDay();document.querySelectorAll('.page').forEach(x=>x.classList.remove('active'));$(id).classList.add('active');window.scrollTo(0,0);if(id==='wallet')renderTransactions();if(id==='progress')renderProgress();if(id==='rewards')renderRewards();if(id==='monopoly')renderGame();if(id==='abundance')renderAbundance()}
function startAbundanceGame(){if(getAb()&&getAb().status==='active')return renderAbundance();const days=Number($('abDays').value),amount=Number($('abAmount').value),currency=$('abCurrency').value;if(!Number.isFinite(amount)||amount<=0)return toast('مبلغ روزانه معتبر وارد کنید.');data.abundanceGame={status:'active',duration:days,dailyAmount:amount,currency,startDate:dayKey(),currentDay:1,lastDay:dayKey(),spent:{},history:[],increases:[],createdAt:new Date().toISOString()};store.set('abundanceGame',data.abundanceGame);saveAb();renderAbundance();toast('بازی فراوانی آغاز شد؛ موفق باشید!')}
function checkAbundanceDay(){const g=getAb();if(!g||g.status!=='active')return;if(g.id)return;const today=dayKey();if(g.lastDay!==today){const prior=g.spent[g.lastDay]||0,limit=g.dailyAmount;if(prior+0.000001<limit){g.status='failed';g.endedAt=new Date().toISOString();g.reason='بودجه روز قبل به‌طور کامل هزینه نشد.';saveAb();return;}const old=new Date(g.lastDay+'T12:00:00'),now=new Date(today+'T12:00:00'),diff=Math.floor((now-old)/86400000);if(diff>1){g.status='failed';g.endedAt=new Date().toISOString();g.reason='یک یا چند روز از بازی بدون تکمیل هزینه روزانه گذشته است.';saveAb();return;}g.currentDay++;g.lastDay=today;if(g.currentDay>g.duration){g.status='completed';g.endedAt=new Date().toISOString();}saveAb();}}
function renderAbundanceFinance(g){
 const panel=$('abundanceFinance');
 if(!panel)return;
 if(!g)panel.hidden=true;
 if(!g)return;

 const asBig=v=>{
  try{return BigInt(String(v==null?'0':v).replace(/,/g,''));}
  catch(_){return 0n;}
 };
 const fmt=v=>v.toLocaleString(
  localStorage.getItem('df_lang')==='en'?'en-US':'fa-IR'
 )+' تومان';
 const ledger=Array.isArray(g.ledger)?g.ledger:[];
 const days=Array.isArray(g.days)?g.days:[];
 const credits=ledger.filter(x=>x.entry_type==='daily_credit')
  .reduce((a,x)=>a+asBig(x.amount),0n);
 const expenses=ledger.filter(x=>x.entry_type==='spend')
  .reduce((a,x)=>a+asBig(x.amount),0n);
 const budget=asBig(g.dailyAmount);
 const spent=asBig(g.spent);
 const remaining=budget>spent?budget-spent:0n;

 $('abFinanceCredits').textContent=fmt(credits);
 $('abFinanceExpenses').textContent=fmt(expenses);
 $('abFinanceRemaining').textContent=fmt(remaining);

 const statusName={
  open:'در حال انجام',
  completed:'موفق',
  failed:'ناموفق'
 };
 const dateText=value=>{
  if(!value)return '—';
  const d=new Date(String(value).slice(0,10)+'T12:00:00');
  return Number.isNaN(d.getTime())?String(value).slice(0,10):
   d.toLocaleDateString(localStorage.getItem('df_lang')==='en'?'en-US':'fa-IR');
 };

 $('abFinanceDays').innerHTML=days.map(day=>{
  const n=Number(day.day_number)||0;
  const allocation=asBig(day.allocated_amount);
  const used=asBig(day.spent_amount);
  const status=statusName[day.status]||'نامشخص';
  return '<div class="ab-finance-day">'+
   '<div><b>روز '+fa(n)+'</b><small>'+esc(dateText(day.local_date))+'</small></div>'+
   '<div><small>شارژ</small><b>'+fmt(allocation)+'</b></div>'+
   '<div><small>هزینه</small><b>'+fmt(used)+'</b></div>'+
   '<span class="ab-day-status">'+status+'</span>'+
  '</div>';
 }).join('')||'<p class="muted">هنوز روزی ثبت نشده است.</p>';

 const entries=[...ledger].sort((a,b)=>
  new Date(b.created_at||b.local_date||0)-new Date(a.created_at||a.local_date||0)
 );
 $('abFinanceLedger').innerHTML=entries.map(item=>{
  const isCredit=item.entry_type==='daily_credit';
  const label=isCredit?'شارژ روزانه':'هزینه';
  const description=esc(item.description||label);
  const day=fa(Number(item.day_number)||0);
  return '<div class="entry ab-finance-entry">'+
   '<span><b>'+label+' · روز '+day+'</b><small>'+
   esc(dateText(item.local_date))+' · '+description+'</small></span>'+
   '<b>'+fmt(asBig(item.amount))+'</b>'+
  '</div>';
 }).join('')||'<p class="muted">هنوز گردش مالی ثبت نشده است.</p>';
}

function renderAbundance(){
 const g=getAb();
 $('abundanceSetup').hidden=!!(g&&g.status==='active');
 $('abundanceActive').hidden=!(g&&g.status==='active');
 $('abundanceResult').hidden=!(g&&g.status!=='active');

 if(!g){
  $('abAmount').value='';
  renderAbundanceFinance(null);
  return;
 }

 renderAbundanceFinance(g);

 if(g.status!=='active'){
  $('abundanceResult').innerHTML='<h3>'+
   (g.status==='completed'?'تبریک! بازی را با موفقیت تمام کردید.':'بازی با شکست پایان یافت.')+
   '</h3><p>روزهای تکمیل‌شده: '+
   fa(g.status==='completed'?g.duration:Math.max(0,g.currentDay-1))+
   ' از '+fa(g.duration)+'</p><button onclick="resetAbundanceGame()">شروع بازی جدید</button>';
  return;
 }

 const spent=Number(g.spent||0);
 const budget=Number(g.dailyAmount||0);
 $('abStatus').textContent='بازی فعال · تومان';
 $('abDay').textContent='روز '+fa(g.currentDay)+' از '+fa(g.duration);
 $('abProgress').style.width=(g.currentDay/g.duration*100)+'%';
 $('abRemaining').textContent=moneyText(remainingValue>0n?remainingValue:0n,'IRT');
 $('abTotal').textContent='هزینه امروز: '+moneyText(spent,'IRT')+
  ' · بودجه امروز: '+moneyText(budget,'IRT');

 $('abSpendList').innerHTML=(Array.isArray(g.ledger)?g.ledger:[])
  .filter(x=>x.entry_type==='spend'&&String(x.local_date).slice(0,10)===g.lastDay)
  .map(x=>'<div class="entry"><span>'+esc(x.description||'هزینه روزانه')+
   ' · روز '+fa(x.day_number)+'</span><b>'+moneyText(x.amount,'IRT')+'</b></div>')
  .join('')||'هنوز هزینه‌ای برای امروز ثبت نشده است.';
}
function setResetChannel(next) {
  resetChannel = 'email';
  $('resetEmailField').hidden = false;
  $('resetEmailMethod').classList.add('selected');
}
function setAuthMode(mode) {
  window.authMode = mode;
  $('registerFields').hidden = mode !== 'register';
  $('loginFields').hidden = mode !== 'login';
  $('forgotFields').hidden = mode !== 'forgot';
  $('authMsg').textContent = mode === 'register'
    ? 'ثبت‌نام با کد یک‌بارمصرف ایمیل یا پیامک'
    : mode === 'forgot' ? 'بازیابی رمز با کد یک‌بارمصرف'
    : 'ورود با نام کاربری یا ایمیل و رمز عبور';
}
async function requestOtp() {
  try {
    const body = { channel, name: $('authName').value.trim() };
    if (channel === 'email') body.email = $('authEmail').value.trim();
    else body.phone = $('authPhone').value.trim();
    if (channel === 'email' && !body.email) throw Error('ایمیل را وارد کنید.');
    if (channel === 'sms' && !/^\+[1-9]\d{7,14}$/.test(body.phone)) throw Error('شماره را با پیش‌شماره کشور وارد کنید؛ مانند +98912...');
    const result = await api('/api/auth/request-otp', body);
    $('authMsg').textContent = result.message || 'کد ارسال شد.';
    toast('کد تأیید ارسال شد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}
async function verifyOtp() {
  try {
    const body = {
      channel,
      code: $('otpCode').value.trim(),
      name: $('authName').value.trim()
    };
    if (channel === 'email') body.email = $('authEmail').value.trim();
    else body.phone = $('authPhone').value.trim();
    const username = $('newUsername').value.trim();
    const password = $('newPassword').value;
    if (!/^[a-z0-9_.]{3,32}$/i.test(username)) throw Error('نام کاربری باید ۳ تا ۳۲ نویسه انگلیسی، عدد، نقطه یا زیرخط باشد.');
    if (password.length < 8 || password.length > 128) throw Error('رمز عبور باید بین ۸ تا ۱۲۸ نویسه باشد.');
    const verified = await api('/api/auth/verify-otp', body);
    token = verified.data.token;
    persistAuthToken(token);
    const completed = await api('/api/auth/set-password', { username, password });
    token = completed.data.token || token;
    persistAuthToken(token);
    await refreshSession();
    await loadState();
    $('authMsg').textContent = 'ثبت‌نام و ورود با موفقیت انجام شد.';
    toast('حساب شما ایجاد شد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}
async function passwordLogin() {
  try {
    const result = await api('/api/auth/login', {
      username: $('loginUsername').value.trim(),
      password: $('loginPassword').value
    });
    establishLogin(result.data);
    await loadState();
    $('authMsg').textContent = 'ورود موفق؛ سوابق حساب بارگذاری شد.';
    toast('خوش آمدید.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}
async function requestPasswordReset() {
  try {
    const body = { channel: resetChannel };
    if (resetChannel === 'email') body.email = $('resetEmail').value.trim();
    else body.phone = $('resetPhone').value.trim();
    if (resetChannel === 'email' && !body.email) throw Error('ایمیل ثبت‌شده را وارد کنید.');
    if (resetChannel === 'sms' && !/^\+[1-9]\d{7,14}$/.test(body.phone)) throw Error('شماره را با پیش‌شماره کشور وارد کنید.');
    const result = await api('/api/auth/request-password-reset', body);
    $('authMsg').textContent = result.message || 'در صورت وجود حساب، کد ارسال می‌شود.';
    toast('درخواست بازیابی ثبت شد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}
async function completePasswordReset() {
  try {
    const body = {
      channel: resetChannel,
      code: $('resetCode').value.trim()
    };
    if (resetChannel === 'email') body.email = $('resetEmail').value.trim();
    else body.phone = $('resetPhone').value.trim();
    const verified = await api('/api/auth/verify-password-reset-otp', body);
    passwordResetToken = verified.data.resetToken;
    const password = $('resetPassword').value;
    if (password.length < 8 || password.length > 128) throw Error('رمز جدید باید بین ۸ تا ۱۲۸ نویسه باشد.');
    const result = await api('/api/auth/reset-password', {
      resetToken: passwordResetToken,
      password
    });
    passwordResetToken = '';
    token = result.data.token;
    persistAuthToken(token);
    await refreshSession();
    await loadState();
    $('authMsg').textContent = 'رمز عبور با موفقیت تغییر کرد و وارد حساب شدید.';
    $('resetCode').value = '';
    $('resetPassword').value = '';
    setAuthMode('login');
    toast('رمز عبور تغییر کرد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}
function applyRoleUI(){
  const isAdmin=!!(currentUser&&currentUser.role==='admin');
  const isGuest=!!(guestMode&&!currentUser);

  const adminPanel=$('adminPanel');
  const contentPanel=$('adminContentPanel');
  const bookPanel=$('faravaniBookAdminTools');
  if(adminPanel)adminPanel.hidden=!isAdmin;
  if(contentPanel)contentPanel.hidden=!isAdmin;
  if(bookPanel)bookPanel.hidden=!isAdmin;

  const sessionText=currentUser
    ? 'واردشده: '+(currentUser.display_name||currentUser.username||currentUser.email||'کاربر')+' | نقش: '+(isAdmin?'مدیر':'کاربر')
    : isGuest?'وضعیت ورود: مهمان':'وضعیت ورود: وارد نشده';

  if($('sessionInfo'))$('sessionInfo').textContent=sessionText;
  if($('userSessionInfo'))$('userSessionInfo').textContent=sessionText;

  if(currentUser){
    if($('registerFields'))$('registerFields').hidden=true;
    if($('loginFields'))$('loginFields').hidden=true;
    if($('forgotFields'))$('forgotFields').hidden=true;
  }else{
    setAuthMode(window.authMode||'login');
  }

  document.querySelectorAll('#home .tiles .menu-tile').forEach(tile=>{
    const action=tile.getAttribute('onclick')||'';
    const allowed=action.includes("show('abundance')")||action.includes("show('monopoly')")||action.includes("show('settings')");
    tile.hidden=isGuest&&!allowed;
    tile.style.display=isGuest&&!allowed?'none':'';
  });

  const wallet=document.querySelector('#home .walletbox');
  const quote=document.querySelector('#home .quote');
  if(wallet)wallet.hidden=true;
  if(quote)quote.hidden=isGuest;

  document.querySelectorAll('nav button').forEach(button=>{
    const action=button.getAttribute('onclick')||'';
    const allowed=action.includes("show('home')")||
      action.includes("show('monopoly')")||
      action.includes("show('account')")||
      action.includes("show('settings')");
    button.hidden=isGuest&&!allowed;
    button.style.display=isGuest&&!allowed?'none':'';
  });

  const logoutButton=document.querySelector('#account button[onclick="logout()"]');
  if(logoutButton)logoutButton.hidden=!currentUser;

  if(token)loadPublishedContent();
  if(isAdmin){
    loadAdminContent();
    loadUsers();
    loadFaravaniBookAdminEditor();
  }
}
async function logoutAdminUser(id) {
  if(!confirm('تمام نشست‌های فعال این کاربر لغو شود؟')) return;
  try {
    const result = await api('/api/admin/users/'+encodeURIComponent(id)+'/logout',{},'POST');
    toast('نشست‌های کاربر لغو شد ('+(result.revokedSessions||0)+').');
  } catch(e) {
    toast(e.message||'خروج کاربر انجام نشد.');
  }
}
async function loadUsers() {
  try {
    const result = await api('/api/admin/users', null, 'GET');
    $('usersOutput').innerHTML = result.data.map(user => `
      <div class="admin-user-row">
        <div><strong>${esc(user.display_name || 'کاربر')}</strong>
        <small>${esc(user.email || user.phone || 'بدون ایمیل/تلفن')} · شناسه ${fa(user.id)}</small>
        <small>${user.disabled ? 'غیرفعال' : 'فعال'} · ${esc(user.role)}</small></div>
        ${user.role === 'user' ? `<div class="admin-actions">
          <button onclick="renameAdminUser(${Number(user.id)})">تغییر نام</button>
          <button onclick="toggleAdminUser(${Number(user.id)},${!user.disabled})">${user.disabled ? 'فعال‌سازی' : 'غیرفعال‌سازی'}</button>
          <button onclick="logoutAdminUser(${Number(user.id)})">خروج از سیستم</button>
          <button class="danger-action" onclick="deleteAdminUser(${Number(user.id)})">حذف</button>
        </div>` : '<span class="admin-protected">حساب مدیر</span>'}
      </div>`).join('') || '<p>هنوز کاربری ثبت نشده است.</p>';
  } catch (e) {
    if ($('usersOutput')) $('usersOutput').textContent = e.message;
  }
}
async function createAdminUser() {
  try {
    const email = $('newUserEmail').value.trim();
    const password = $('newUserPassword').value;
    if (!email || password.length < 8) throw Error('ایمیل معتبر و رمز حداقل ۸ نویسه‌ای وارد کنید.');
    await api('/api/admin/users', {
      email,
      password,
      display_name: $('newUserName').value.trim() || 'کاربر'
    });
    $('newUserName').value = '';
    $('newUserEmail').value = '';
    $('newUserPassword').value = '';
    await loadUsers();
    toast('کاربر جدید اضافه شد.');
  } catch (e) { toast(e.message); }
}
async function toggleAdminUser(id, disabled) {
  try {
    await api('/api/admin/users/' + id, { disabled }, 'PATCH');
    await loadUsers();
    toast(disabled ? 'کاربر غیرفعال شد.' : 'کاربر فعال شد.');
  } catch (e) { toast(e.message); }
}
async function deleteAdminUser(id) {
  if (!confirm('آیا از حذف این کاربر و اطلاعات وابسته به حساب او مطمئن هستید؟')) return;
  try {
    await api('/api/admin/users/' + id, null, 'DELETE');
    await loadUsers();
    toast('کاربر حذف شد.');
  } catch (e) { toast(e.message); }
}

/* Shared day counter: an active abundance challenge drives the home and progress
   day labels; completed practice records and score history are not discarded. */
function chooseDays(n) {
  if (![30, 60, 90, 100].includes(Number(n))) return;
  data.period = Number(n);
  save();
  renderProgress();
  updateHome();
  toast('دوره ' + fa(n) + ' روزه انتخاب شد؛ سوابق قبلی حفظ شدند.');
}
function updateHome() {
  const active = getAb() && getAb().status === 'active' ? getAb() : null;
  const completed = Object.keys(data.days || {}).filter(k => data.days[k]).length;
  const period = active ? Number(active.duration) : Number(data.period || 100);
  const day = active ? Number(active.currentDay) : Math.min(completed + 1, period);
  const en = localStorage.getItem('df_lang') === 'en';
  const balanceEl = $('balance');
  if (balanceEl) balanceEl.textContent = fa(balance()) + (en ? ' Toman' : ' تومان');
  $('dayLabel').textContent = en ? `Day ${fa(day)} of ${fa(period)}` : 'روز ' + fa(day) + ' از ' + fa(period);
  $('today').textContent = new Date().toLocaleDateString(en ? 'en-IE' : 'fa-IR');
  const label = $('dailyAmountLabel');
  if (label) label.textContent = active
    ? (en ? 'Active abundance challenge · daily budget: ' : 'بازی فراوانی فعال · بودجه روزانه: ') + moneyText(active.dailyAmount, active.currency)
    : data.dailyAmount > 0
      ? (en ? 'Daily practice amount: ' : 'مبلغ پایه روزانه: ') + moneyText(data.dailyAmount, data.dailyCurrency || 'IRT')
      : (en ? 'Daily amount not set' : 'مبلغ روزانه تنظیم نشده است');
  const input = $('dailyAmountInput');
  if (input && document.activeElement !== input) input.value = data.dailyAmount || '';
  if ($('dailyCurrency')) $('dailyCurrency').value = data.dailyCurrency || 'IRT';
}
function renderProgress() {
  const active = getAb() && getAb().status === 'active' ? getAb() : null;
  const completed = Object.keys(data.days || {}).filter(k => data.days[k]).length;
  const period = active ? Number(active.duration) : Number(data.period || 100);
  const day = active ? Number(active.currentDay) : Math.min(completed + 1, period);
  const percent = active ? ((day - 1) / period) * 100 : (completed / period) * 100;
  $('progressText').textContent = active
    ? 'بازی فراوانی فعال است · روز ' + fa(day) + ' از ' + fa(period) + ' · تمرین‌های ثبت‌شده: ' + fa(completed)
    : 'دوره انتخابی: ' + fa(period) + ' روز | روزهای تکمیل‌شده: ' + fa(completed) + ' | روز بعدی: ' + fa(day);
  $('progressBar').style.width = Math.max(0, Math.min(100, percent)) + '%';
  $('score').textContent = 'امتیاز شما: ' + fa(data.score);
  $('dailyHistory').textContent = completed
    ? 'روزهای تمرین ثبت‌شده: ' + fa(completed) + (active ? ' · شمارنده روزهای بازی از همین دوره پیروی می‌کند.' : '')
    : 'هنوز تمرینی ثبت نشده است.';
}
function startAbundanceGame() {
  if (getAb() && getAb().status === 'active') return renderAbundance();
  const days = Number($('abDays').value);
  const amount = Number($('abAmount').value);
  const currency = $('abCurrency').value;
  if (![30, 60, 90, 100].includes(days)) return toast('یکی از دوره‌های ۳۰، ۶۰، ۹۰ یا ۱۰۰ روزه را انتخاب کنید.');
  if (!Number.isFinite(amount) || amount <= 0) return toast('مبلغ روزانه معتبر وارد کنید.');
  data.period = days;
  data.abundanceGame = {
    status: 'active', duration: days, dailyAmount: amount, currency,
    startDate: dayKey(), currentDay: 1, lastDay: dayKey(),
    spent: {}, history: [], increases: [], createdAt: new Date().toISOString()
  };
  save();
  renderAbundance();
  renderProgress();
  updateHome();
  toast('بازی فراوانی و روزشمار ' + fa(days) + ' روزه آغاز شد.');
}

function goBack(){
  const history=window.__dfPageHistory||(window.__dfPageHistory=[]);
  const previous=history.pop();
  if(previous){
    window.__dfGoingBack=true;
    show(previous);
  }else{
    show('home');
  }
}
function show(id){
  const isGuest=!!(guestMode&&!currentUser);
  if(isGuest&&id==='settings')id='account';
  const target=$(id);
  if(!target)return;

  if(!window.__dfGoingBack){
    const active=document.querySelector('.page.active');
    if(active&&active.id!==id&&active.id!=='account'&&id!=='account'){
      const history=window.__dfPageHistory||(window.__dfPageHistory=[]);
      history.push(active.id);
      if(history.length>30)history.shift();
    }
  }else{
    window.__dfGoingBack=false;
  }

  if(isGuest&&!['home','abundance','monopoly','account'].includes(id)){
    toast('این بخش برای کاربران ثبت‌نام‌شده است؛ ابتدا وارد حساب شوید.');
    return;
  }
  if(!currentUser&&!isGuest&&id!=='account'){
    toast('ابتدا وارد شوید یا به‌عنوان مهمان ادامه دهید.');
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    $('account').classList.add('active');
    const backButton=$('backToMenuButton');
    if(backButton)backButton.hidden=true;
    window.scrollTo(0,0);
    return;
  }
  if(id!=='abundance'&&getAb()&&getAb().status==='active')checkAbundanceDay();
  document.querySelectorAll('.page').forEach(page=>page.classList.remove('active'));
  target.classList.add('active');
  const backButton=$('backToMenuButton');
  if(backButton)backButton.hidden=(id==='home'||id==='account');
  window.scrollTo(0,0);
  if(id==='wallet'){
    renderTransactions();
    refreshAbundanceWalletCredits();
  }
  if(id==='progress')renderProgress();
  if(id==='rewards')renderRewards();
  if(id==='monopoly')renderGame();
  if(id==='settings')initGameSoundSettings();
  if(id==='abundance'){
    renderAbundance();
    $('abundanceFinance').hidden=true;
    $('abundanceHistory').hidden=true;
    flushAbundancePending().then(pendingSynced=>{
      if(pendingSynced!==false)return loadAbundanceStatus();
      if(getAb())renderAbundance();
    }).catch(e=>{
      if(getAb())renderAbundance();
      toast(e.message||'دریافت وضعیت بازی ناموفق بود.');
    });
  }
  if(id==='mind')renderGratitude21();
  if(id==='library'){
    if(token)loadPublishedContent();
    if(currentUser&&currentUser.role==='admin')loadAdminContent();
  }
  updateHome();
  renderProgress();
}
try {
  setChannel('email');
  setResetChannel('email');
  setLoginOtpChannel('email');
  updateHome();
  renderProgress();
} catch (startupError) {
  console.error('v5.5 startup:', startupError);
}

let diceBusy = false;
initGameSoundSettings();
function rollDice() {
  const game = g();
  if (diceBusy || game.over || game.turn !== 'me') return;

  diceBusy = true;
  playGameSound('dice');

  const die = $('diceCube');
  if (die) die.classList.add('rolling');
  const button = $('rollBtn');
  if (button) button.disabled = true;

  window.setTimeout(() => {
    try {
      const first = 1 + Math.floor(Math.random() * 6);
      const second = 1 + Math.floor(Math.random() * 6);
      // 3D dice animation is optional: a renderer/WebGL issue must never block the actual turn.
      if (typeof window.rollMonopoly3DDice === 'function') {
        try {
          window.rollMonopoly3DDice(first, second);
        } catch (diceRenderError) {
          console.warn('3D dice animation unavailable; continuing the turn:', diceRenderError);
        }
      }

      if (die) {
        die.classList.remove('rolling');
        die.textContent = ['','⚀','⚁','⚂','⚃','⚄','⚅'][first];
        die.setAttribute('aria-label', 'تاس ' + fa(first) + ' و ' + fa(second));
      }

      game.lastRoll = [first, second];
      movePlayer('me', first + second);
      game.message = 'تاس شما: ' + fa(first) + ' + ' + fa(second) + ' = ' + fa(first + second) + ' · ' + game.message;

      if (!game.over && game.pendingBuy == null) endUserTurn();
      else renderGame();

    } catch (error) {
      console.error('Monopoly dice error:', error);
      game.message = 'خطایی در اجرای نوبت رخ داد؛ دوباره تلاش کنید.';
      try {
        renderGame();
      } catch (renderError) {
        console.error('Monopoly recovery error:', renderError);
      }
    } finally {
      diceBusy = false;
      if (die) die.classList.remove('rolling');

      const current = g();
      const rollButton = $('rollBtn');
      if (rollButton) {
        rollButton.disabled = !!current.over || current.turn !== 'me';
      }
    }
  }, 620);
}

let loginOtpChannel = 'email';
function toggleOtpLogin(open) {
  $('loginOtpFields').hidden = !open;
}
function setLoginOtpChannel(next) {
  loginOtpChannel = 'email';
  $('loginOtpEmailField').hidden = false;
  $('loginEmailMethod').classList.add('selected');
}
async function requestLoginOtp() {
  try {
    const body = { channel: loginOtpChannel, mode: 'login' };
    if (loginOtpChannel === 'email') body.email = $('loginOtpEmail').value.trim();
    else body.phone = $('loginOtpPhone').value.trim();
    if (loginOtpChannel === 'email' && !body.email) throw Error('ایمیل حساب را وارد کنید.');
    if (loginOtpChannel === 'sms' && !/^\+[1-9]\d{7,14}$/.test(body.phone)) throw Error('شماره را با پیش‌شماره کشور وارد کنید.');
    const result = await api('/api/auth/request-otp', body);
    $('authMsg').textContent = result.message || 'کد ورود ارسال شد.';
    toast('کد ورود ارسال شد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}
async function verifyLoginOtp() {
  try {
    const body = { channel: loginOtpChannel, mode: 'login', code: $('loginOtpCode').value.trim() };
    if (loginOtpChannel === 'email') body.email = $('loginOtpEmail').value.trim();
    else body.phone = $('loginOtpPhone').value.trim();
    const result = await api('/api/auth/verify-otp', body);
    token = result.data.token;
    persistAuthToken(token);
    await refreshSession();
    await loadState();
    $('authMsg').textContent = 'ورود با کد یک‌بارمصرف موفق بود.';
    $('loginOtpCode').value = '';
    toast('ورود موفق.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function renameAdminUser(id) {
  const name = prompt('نام نمایشی جدید کاربر را وارد کنید:');
  if (name === null) return;
  if (!name.trim()) return toast('نام نمایشی نمی‌تواند خالی باشد.');
  try {
    await api('/api/admin/users/' + id, { display_name: name.trim() }, 'PATCH');
    await loadUsers();
    toast('نام کاربر تغییر کرد.');
  } catch (e) { toast(e.message); }
}


/* دفتر شکرگزاری ۲۱ روزه */
function toggleGratitudeInfo(){
  const el=$('gratitudeInfo');
  if(el)el.hidden=!el.hidden;
}
function toggleAbundanceInfo(){
  const el=$('abundanceInfo');
  if(el)el.hidden=!el.hidden;
}
function renderGratitude21(){
  data.gratitude21=data.gratitude21||[];
  const entries=data.gratitude21;
  const last=entries[entries.length-1];
  const active=last&&!last.nightReviewed?last:null;
  const day=active?entries.length:entries.length+1;
  const dayEl=$('gratitudeDay');
  if(dayEl)dayEl.textContent=day>21?'دوره ۲۱ روزه به پایان رسیده است':('روز '+day+' از ۲۱');
  for(let n=1;n<=5;n++){
    const field=$('gratitudeItem'+n);
    if(field)field.value=active&&active.morning?active.morning[n-1]||'':'';
  }
  const night=$('gratitudeNightArea');
  if(night)night.hidden=!active;
  const status=$('gratitudeStatus');
  if(status){
    if(entries.length>=21&&last&&last.nightReviewed)status.textContent='تبریک! دوره ۲۱ روزه شکرگزاری را کامل کردید.';
    else if(active)status.textContent='پنج موهبت امروز ثبت شده است. مرور شبانه را انجام دهید.';
    else status.textContent='برای شروع روز '+day+'، پنج موهبت صبحگاهی خود را ثبت کنید.';
  }
  const history=$('gratitudeHistory');
  if(history)history.innerHTML=entries.map((e,i)=>
    '<div class="entry"><span>روز '+(i+1)+' · '+(e.morning||[]).map(esc).join('، ')+'</span><small>'+(e.nightReviewed?'مرور شبانه انجام شد':'در انتظار مرور شبانه')+'</small></div>'
  ).join('')||'<p>هنوز موردی ثبت نشده است.</p>';
}
function saveGratitudeMorning(){
  data.gratitude21=data.gratitude21||[];
  const entries=data.gratitude21;
  const last=entries[entries.length-1];
  const values=[];
  for(let n=1;n<=5;n++){
    const field=$('gratitudeItem'+n);
    values.push(field?field.value.trim():'');
  }
  if(values.some(v=>!v))return toast('لطفاً هر پنج موهبت را وارد کنید.');
  if(entries.length>=21&&last&&last.nightReviewed)return toast('دوره ۲۱ روزه شما کامل شده است.');
  if(last&&!last.nightReviewed)last.morning=values;
  else entries.push({morning:values,nightReviewed:false,date:new Date().toISOString()});
  save();
  renderGratitude21();
  toast('پنج موهبت صبحگاهی ذخیره شد.');
}
function completeGratitudeNight(){
  const entries=data.gratitude21||[];
  const last=entries[entries.length-1];
  if(!last||last.nightReviewed)return toast('ابتدا پنج موهبت صبحگاهی را ثبت کنید.');
  last.nightReviewed=true;
  save();
  renderGratitude21();
  toast('مرور شبانه ثبت شد. خدا را شکر ❤️');
}
function saveGratitudeNote(){
  const field=$('gratitudeNote');
  const value=field?field.value.trim():'';
  if(!value)return toast('لطفاً یادداشت خود را بنویسید.');
  data.notes=data.notes||[];
  data.notes.unshift({text:value,date:new Date().toISOString()});
  save();
  field.value='';
  if(typeof renderNotes==='function')renderNotes();
  toast('یادداشت در بخش یادداشت‌ها ذخیره شد.');
}



/* FARAVANI 10 YEAR ECONOMY V1 · ANDROID DICE INPUT FIX 1.1.4 */
Object.assign(prices,{
  1:500000000,3:500000000,5:600000000,
  6:550000000,8:550000000,9:570000000,
  11:600000000,12:600000000,13:600000000,
  14:630000000,15:650000000,16:660000000,
  18:660000000,19:690000000,21:730000000,
  23:730000000,24:760000000,25:780000000,
  26:800000000,27:800000000,28:800000000,
  29:840000000,31:880000000,32:920000000,
  34:960000000,35:970000000,37:990000000
});

const ECONOMY_START = 3000000000;
const ECONOMY_SALARY = 300000000;
const ECONOMY_LIVING = 200000000;
const ECONOMY_HOUSE = 50000000;
const ECONOMY_RENT_TARGET = 200000000;

function gameMoney(n){
  return fa(Math.round(Number(n)||0)) + ' تومان';
}

function freshLedger(){
  const blank=()=>({
    salary:0,living:0,rentIncome:0,rentExpense:0,
    tax:0,event:0,construction:0,mortgage:0
  });
  return {me:blank(),bot:blank()};
}

function freshGame(mode='versus'){
  return {
    economyVersion:2,mode:mode==='solo'?'solo':'versus',
    cash:3000000000,bot:3000000000,
    pos:0,botPos:0,turn:'me',
    owned:{},houses:{},jailed:0,botJailed:0,
    round:0,year:1,over:false,pendingBuy:null,
    ledger:freshLedger(),history:[],
    independentYears:0,
    message:'بازی اقتصادی ۱۰ ساله آغاز شد؛ تاس بیندازید.'
  };
}

function g(){
  if(!data.game || data.game.economyVersion!==2){
    data.game=freshGame();
    saveGameOnly();
  }
  const x=data.game;
  const defaultLedger=freshLedger();
  x.ledger=x.ledger||defaultLedger;
  ['me','bot'].forEach(who=>{
    x.ledger[who]={...defaultLedger[who],...(x.ledger[who]||{})};
  });
  x.history=x.history||[];
  x.mode=x.mode==='solo'?'solo':'versus';
  x.year=x.year||1;
  x.independentYears=x.independentYears||0;
  return x;
}

function newGame(mode='versus'){
  data.game=freshGame(mode);
  saveGameOnly();
  renderGame();
  toast(mode==='solo'?'مسیر تک‌نفره استقلال مالی آغاز شد.':'رقابت شما با هوش مصنوعی آغاز شد.');
}

function gameNetWorth(x,who){
  const cash=who==='me'?x.cash:x.bot;
  let property=0,buildings=0;
  Object.keys(x.owned).forEach(k=>{
    if(x.owned[k]===who){
      property+=Number(prices[k]||0);
      buildings+=(Number(x.houses[k]||0)*ECONOMY_HOUSE);
    }
  });
  return cash+property+buildings;
}

function gameYearProfit(l){
  return l.salary+l.rentIncome+l.event+l.mortgage
    -l.rentExpense-l.tax-l.living-l.construction;
}

function renderAnnualReport(){
  const el=$('annualReport');
  if(!el)return;
  const x=g();
  const rows=(x.history||[]).slice().reverse().slice(0,3);
  const current=x.ledger.me;
  const currentProfit=gameYearProfit(current);
  const passive=x.mode==='solo'?annualPassiveIncome(x):current.rentIncome-current.rentExpense;
  const historyHtml=rows.map(r=>`
    <div class="annual-year">
      <b>گزارش سال ${fa(r.year)}</b>
      <div class="annual-stats">
        <span>سود خالص: ${gameMoney(r.me.profit)}</span>
        <span>درآمد اجاره خالص: ${gameMoney(r.me.netRent)}</span>
        <span>دارایی: ${gameMoney(r.me.netWorth)}</span>
      </div>
    </div>`).join('');
  el.innerHTML=`
    <div class="annual-title">${x.mode==='solo'?'مسیر استقلال مالی · تک‌نفره':'گزارش مالی و رقابت با هوش مصنوعی'}</div>
    <div class="annual-stats">
      <span>سال جاری: ${fa(x.year)} از ۱۰</span>
      ${x.mode==='solo'?`<span>درآمد غیرفعال سالانه: ${gameMoney(passive)}</span><span>هزینه زندگی سالانه: ${gameMoney(ECONOMY_LIVING)}</span>`:''}
      <span>دور کامل: ${fa(x.round%10)} از ۱۰</span>
      <span>سود خالص سال جاری: ${gameMoney(currentProfit)}</span>
      <span>اجاره خالص سال جاری: ${gameMoney(current.rentIncome-current.rentExpense)}</span>
      <span>دارایی خالص شما: ${gameMoney(gameNetWorth(x,'me'))}</span>
      ${x.mode==='versus'?`<span>سال‌های متوالی استقلال مالی: ${fa(x.independentYears)} از ۲</span>`:''}
    </div>
    ${historyHtml}
    ${x.over?'<b class="annual-finish">بازی به پایان رسیده است.</b>':''}`;
}


function setupMonopolyWorldUI(){
 if(monopolyWorldReady)return;
 const section=$('monopoly');if(!section)return;
 section.innerHTML=`
 <div class="mw-hero"><div class="mw-brand"><span class="mw-crown">♛</span><div><small>ABUNDANCE WORLD · PROPERTY EMPIRE</small><h2>شهر فراوانا</h2><p>مسیر استقلال مالی یا رقابت با هوش مصنوعی.</p></div></div><div class="mw-mode-actions"><button type="button" class="mw-new" onclick="newGame('solo')">تک‌نفره · استقلال مالی</button><button type="button" class="mw-new" onclick="newGame('versus')">در برابر هوش مصنوعی</button></div></div>
 <div class="mw-stats"><div><small>موجودی نقدی شما</small><b id="playerCash">—</b><span>پول قابل استفاده</span></div><div><small>ارزش کل دارایی شما</small><b id="playerAssets">—</b><span>نقدینگی + املاک + ساختمان‌ها</span></div><div class="mw-rival-stat"><small>سرمایه رقیب</small><b id="botCash">—</b><span>دارایی نقدی رقیب</span></div><div class="mw-turn-stat"><small>نوبت بازی</small><b id="turnLabel">شما</b><span>بازیکن فعال</span></div></div>
 <nav class="mw-nav"><button class="active" type="button" onclick="showMonopolyPanel('city',this)">🏙 شهر من</button><button type="button" onclick="showMonopolyPanel('assets',this)">🏡 املاک من</button><button type="button" onclick="showMonopolyPanel('reports',this)">📈 گزارش</button><button type="button" onclick="showMonopolyPanel('guide',this)">✦ راهنما</button></nav>
 <div id="mw-city" class="mw-panel active"><div class="mw-section-head"><div><small>YOUR PROPERTY WORLD</small><h3>نمای شهر و مسیر سرمایه‌گذاری</h3></div><span class="mw-live">● زنده</span></div><div class="board-stage"><div id="board" class="board"></div></div><div id="mw-selected-property" class="mw-selected-property" aria-live="polite">برای مشاهده جزئیات، یکی از خانه‌های شهر را لمس کنید.</div><div class="camera-controls"><button type="button" onclick="setMonopolyCameraMode('smart')">دوربین هوشمند</button><button type="button" onclick="setMonopolyCameraMode('overview')">نمای کلی</button><button type="button" onclick="zoomMonopolyCamera(-0.12)">−</button><button type="button" onclick="zoomMonopolyCamera(0.12)">＋</button></div><div class="mw-turn-card"><div class="mw-message"><span>✧ اتفاق بازی</span><p id="gameMessage">برای شروع، تاس بیندازید.</p></div><button class="mw-roll" id="rollBtn" onclick="rollDice()"><span class="dice-cube" id="diceCube" aria-hidden="true">⚄</span><span>تاس بریز و حرکت کن</span><b>➜</b></button><div class="gameactions" id="gameActions"></div></div></div>
 <div id="mw-assets" class="mw-panel"><div class="mw-section-head"><div><small>MY REAL ESTATE</small><h3>سبد املاک و ساختمان‌ها</h3></div><span class="mw-count" id="mw-property-count">۰ ملک</span></div><div id="owned" class="mw-owned">هنوز ملکی ندارید.</div><p class="mw-hint">برای خرید ملک، روی خانه آن فرود بیایید. با ساخت خانه، درآمد اجاره افزایش پیدا می‌کند.</p></div>
 <div id="mw-reports" class="mw-panel"><div class="mw-section-head"><div><small>FINANCIAL OVERVIEW</small><h3>گزارش عملکرد اقتصادی</h3></div></div><div id="annualReport" class="annual-report"></div></div>
 <div id="mw-guide" class="mw-panel"><div class="mw-section-head"><div><small>HOW TO PLAY</small><h3>راهنمای ساخت امپراتوری</h3></div></div><div class="mw-guide-grid"><article><b>🎲 حرکت</b><p>با تاس حرکت کنید و خانه‌های شهر را کشف کنید.</p></article><article><b>🏡 خرید ملک</b><p>با خرید املاک، دارایی بسازید و از رقیب اجاره دریافت کنید.</p></article><article><b>🏘 توسعه</b><p>روی املاک خود خانه بسازید تا درآمد اجاره بیشتر شود.</p></article><article><b>💰 مدیریت سرمایه</b><p>هزینه‌ها، مالیات و جریان درآمد را زیر نظر بگیرید.</p></article></div></div>`;
 if(!document.getElementById('monopolyWorldStyles')){const style=document.createElement('style');style.id='monopolyWorldStyles';style.textContent=`
 #monopoly{padding:12px 10px 28px!important;color:#173d2d}.mw-hero{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:18px 15px;border-radius:22px;background:radial-gradient(circle at 85% 0,#287957,#06432f 65%,#052d22);color:#fff4d4;border:1px solid #d8b65d;box-shadow:0 10px 25px #092e2426}.mw-brand{display:flex;align-items:center;gap:11px}.mw-crown{display:grid;place-items:center;width:47px;height:47px;border-radius:16px;background:linear-gradient(145deg,#ffedb2,#c79b3e);color:#3d2c0c;font-size:27px;box-shadow:0 4px 12px #0003}.mw-brand small,.mw-section-head small{font-size:9px;letter-spacing:1.2px;color:#e6c978;font-weight:900}.mw-brand h2{margin:3px 0;font-size:23px;color:#fff4d4}.mw-brand p{margin:0;font-size:11px;color:#d9e8d9}.mw-new{border:1px solid #f5df9d!important;border-radius:13px!important;padding:9px 10px!important;background:linear-gradient(145deg,#f9e5a8,#c79a42)!important;color:#352709!important;font-size:11px!important;white-space:nowrap}.mw-mode-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:7px;max-width:48%}.mw-mode-actions .mw-new{white-space:normal;line-height:1.5}.mw-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:8px 0}.mw-stats>div{min-width:0;padding:7px 6px;border:1px solid #d9c58e;border-radius:12px;background:linear-gradient(145deg,#fffdf5,#eee5ce);text-align:center}.mw-stats small,.mw-stats span{display:block;font-size:9px;color:#687568}.mw-stats b{display:block;margin:3px 0;color:#07553a;font-size:clamp(11px,3vw,14px);overflow-wrap:anywhere;line-height:1.4}.mw-stats span{font-size:8px}.mw-nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:5px;margin:12px 0;border-radius:15px;background:#e9e3d2}.mw-nav button{padding:10px 2px!important;border-radius:11px!important;background:transparent!important;color:#536456!important;font-size:10px!important;box-shadow:none!important;border:1px solid transparent!important}.mw-nav button.active{background:linear-gradient(145deg,#176b4b,#06432f)!important;color:#fff1c8!important;border-color:#caa653!important}.mw-panel{display:none}.mw-panel.active{display:block}.mw-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:14px 2px 10px}.mw-section-head h3{margin:3px 0;color:#164b35;font-size:16px}.mw-live,.mw-count{font-size:10px;color:#13764c;background:#e1f2e6;border-radius:20px;padding:6px 9px}.board-stage{height:clamp(340px,112vw,490px)!important;min-height:340px!important;border-radius:20px!important;border:1px solid #c7a451!important}.camera-controls{display:flex;justify-content:center;flex-wrap:wrap;gap:6px;margin:8px 0}.camera-controls button{font-size:10px!important;padding:7px 10px!important;border-radius:10px!important}.mw-selected-property{margin:8px 0;padding:10px 12px;border:1px solid #d9c58e;border-radius:12px;background:linear-gradient(120deg,#fffdf4,#e5f0e5);color:#28533b;font-size:11px;font-weight:800;text-align:center;line-height:1.8}.mw-turn-card{margin-top:12px;padding:13px;border:1px solid #d8c28b;border-radius:19px;background:linear-gradient(145deg,#fffdf5,#f0e7d2)}.mw-message>span{font-size:10px;font-weight:900;color:#a17b2d}.mw-message p{margin:6px 0 12px;padding:10px;border-radius:12px;background:#e6efe5;color:#214a35;font-size:12px;line-height:1.8;font-weight:700}.mw-roll{display:flex!important;align-items:center;justify-content:center;gap:12px;width:100%;padding:13px!important;border-radius:15px!important;background:linear-gradient(145deg,#f8e4a8,#c99b40)!important;color:#392b0e!important;border:1px solid #f6df9d!important;box-shadow:0 5px 0 #96712e,0 9px 16px #173b2a25!important;font-size:14px!important;font-weight:900!important}.mw-roll b{margin-right:auto}.mw-turn-card .gameactions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.mw-turn-card .gameactions button{flex:1}.mw-owned{display:grid;gap:8px}.mw-owned .entry{display:block;margin:0;padding:13px;border:1px solid #d6c28e;border-radius:13px;background:linear-gradient(120deg,#fffdf5,#eaf2e9);color:#194c35;font-weight:800}.mw-hint{padding:12px;border-radius:12px;background:#edf2e7;color:#526451;font-size:11px;line-height:1.9}.mw-guide-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.mw-guide-grid article{padding:14px;border:1px solid #d8c58e;border-radius:15px;background:linear-gradient(145deg,#fffdf5,#edf2e8)}.mw-guide-grid b{color:#15583c}.mw-guide-grid p{margin:7px 0 0;font-size:11px;line-height:1.9;color:#5b695e}@media(max-width:380px){.mw-hero{padding:13px 10px}.mw-brand h2{font-size:19px}.mw-brand p{max-width:175px}.mw-new{font-size:9px!important}.mw-stats>div{padding:9px 3px}}
 `;document.head.appendChild(style);}
 const selectedInfo=document.getElementById('mw-selected-property');
 if(selectedInfo&&!selectedInfo.dataset.bound){
  selectedInfo.dataset.bound='1';
  window.addEventListener('faravana-property-selected',event=>{
   const index=Number(event.detail&&event.detail.index);
   if(!Number.isInteger(index)||index<0||index>=names.length)return;
   const game=g(),owner=game.owned[index];
   const ownerText=owner==='me'?'متعلق به شما':owner==='bot'?'متعلق به رقیب':'بدون مالک';
   selectedInfo.textContent=names[index]+' · '+ownerText+' · قیمت '+gameMoney(prices[index]);
  });
 }
 const rollControl=document.getElementById('rollBtn');
 if(rollControl&&!rollControl.dataset.faravanaBound){
  rollControl.removeAttribute('onclick');
  rollControl.dataset.faravanaBound='1';
  rollControl.addEventListener('click',function(event){
   event.preventDefault();
   if(typeof rollDice==='function')rollDice();
  },{passive:false});
 }
 monopolyWorldReady=true;
}
function showMonopolyPanel(name,button){document.querySelectorAll('#monopoly .mw-panel').forEach(el=>el.classList.toggle('active',el.id==='mw-'+name));document.querySelectorAll('#monopoly .mw-nav button').forEach(el=>el.classList.toggle('active',el===button));}
function renderGame(){
  setupMonopolyWorldUI();
  const x=g(),p=boardPositions();
  $('board').style.gridTemplateColumns='repeat(11,minmax(0,1fr))';
  $('board').innerHTML=Array.from({length:121},()=>'<div></div>').join('');
  names.forEach((n,i)=>{
    const [r,col]=p[i],idx=r*11+col;
    const owner=x.owned[i];
    const cls=(x.pos===i?' me':'')+(x.mode!=='solo'&&x.botPos===i?' bot':'');
    const price=prices[i];
    const label=price?fa(Math.round(price/1000000))+'م':'';
    $('board').children[idx].outerHTML=
      `<div class="square${cls}" style="grid-row:${r+1};grid-column:${col+1}">
      <div class="color" style="background:${colors[i]||'#cbd5e1'}"></div>
      <span>${esc(n)}</span>
      <b>${owner==='me'?'👤':owner==='bot'?'🤖':label}</b></div>`;
  });
  $('playerCash').textContent=gameMoney(x.cash);
  $('playerAssets').textContent=gameMoney(gameNetWorth(x,'me'));
  $('botCash').textContent=gameMoney(x.bot);
  $('turnLabel').textContent=x.mode==='solo'?'مسیر تک‌نفره':(x.turn==='me'?'شما':'هوش مصنوعی');
  const rivalCard=$('botCash')?.parentElement;if(rivalCard)rivalCard.style.display=x.mode==='solo'?'none':'';
  $('gameMessage').textContent=x.message;
  $('rollBtn').disabled=!!x.over||x.turn!=='me';

  let actions='';
  if(!x.over && x.turn==='me' && x.pendingBuy!=null && !x.owned[x.pendingBuy]){
    const i=Number(x.pendingBuy);
    actions=`<button onclick="buyProperty(${i})">خرید ملک (${gameMoney(prices[i])})</button>
    <button onclick="passProperty()">رد خرید</button>`;
  }else if(!x.over && x.owned[x.pos]==='me' && prices[x.pos]){
    actions='<button onclick="buildHouse()">ساخت خانه (۵۰ میلیون)</button><button onclick="mortgage()">رهن ملک</button>';
  }
  $('gameActions').innerHTML=actions;

  const list=Object.keys(x.owned)
    .filter(k=>x.owned[k]==='me')
    .map(k=>`<span class="entry">${esc(names[k])} — ${gameMoney(prices[k])} | خانه: ${fa(x.houses[k]||0)}</span>`)
    .join('');
  $('owned').innerHTML=list||'هنوز ملکی ندارید.';
  const propertyCount=Object.keys(x.owned).filter(k=>x.owned[k]==='me').length;
  const propertyCountEl=$('mw-property-count');if(propertyCountEl)propertyCountEl.textContent=fa(propertyCount)+' ملک';

  renderAnnualReport();
  saveGameOnly();
  if(window.renderMonopoly3D)window.renderMonopoly3D(x,p,names,prices,colors);
  scheduleMonopolyBotTurn();
}

function checkGameBankruptcy(x){
  if(x.cash<0 || x.bot<0){
    x.over=true;
    x.message+=' بازی به دلیل ورشکستگی پایان یافت.';
  }
}

function movePlayer(who,d){
  const x=g();
  if(x.over)return;
  const pos=who==='me'?'pos':'botPos';
  const cash=who==='me'?'cash':'bot';
  const ledger=x.ledger[who];
  const old=x[pos];
  x[pos]=(x[pos]+d)%40;
  const i=x[pos],owner=x.owned[i],price=prices[i];

  x.message=(who==='me'?'شما':'رقیب')+' '+fa(d)+' خانه حرکت کرد و به «'+names[i]+'» رسید.';

  // عبور از خانه شروع هیچ پاداشی ندارد.
  if(i===30){
    x[pos]=10;
    if(who==='me')x.jailed=1;
    else x.botJailed=1;
    x.message+=' انتقال به بازداشتگاه!';
    playGameSound('jail');
    renderGame();
    return;
  }

  if(i===4){
    x[cash]-=20000000;
    ledger.tax+=20000000;
    x.message+=' مالیات شهری: ۲۰ میلیون تومان.';
  }else if(i===38){
    x[cash]-=10000000;
    ledger.tax+=10000000;
    x.message+=' مالیات لوکس: ۱۰ میلیون تومان.';
  }else if([2,7,17,22,33,36].includes(i)){
    const cards=[
      ['پاداش فرصت: ۲۰ میلیون تومان دریافت کردید.',20000000],
      ['هزینه تعمیرات: ۱۰ میلیون تومان پرداخت کردید.',-10000000],
      ['جایزه مسابقه: ۳۰ میلیون تومان دریافت کردید.',30000000],
      ['عوارض شهری: ۱۵ میلیون تومان پرداخت کردید.',-15000000],
      ['سود سرمایه‌گذاری: ۱۶ میلیون تومان دریافت کردید.',16000000]
    ];
    const card=cards[Math.floor(Math.random()*cards.length)];
    x[cash]+=card[1];
    ledger.event+=card[1];
    x.message+=' '+card[0];
  }else if(price){
    if(!owner){
      if(who==='me'){
        x.pendingBuy=i;
        x.message+=' قیمت ملک '+gameMoney(price)+' است.';
      }else if(x.bot>=price){
        x.owned[i]='bot';
        x.bot-=price;
        x.message+=' رقیب ملک را خرید.';
      }
    }else if(owner!==who){
      const rent=Math.round(price*(0.05+0.025*(x.houses[i]||0)));
      x[cash]-=rent;
      const receiver=owner==='me'?'me':'bot';
      x.ledger[receiver].rentIncome+=rent;
      ledger.rentExpense+=rent;
      x.message+=' اجاره '+gameMoney(rent)+' پرداخت شد.';
    }
  }

  if(x.message.includes('اجاره'))playGameSound('rent');
  else if(x.message.includes('مالیات')||x.message.includes('عوارض')||x.message.includes('تعمیرات'))playGameSound('tax');
  else if(x.message.includes('پاداش')||x.message.includes('جایزه')||x.message.includes('سود'))playGameSound('reward');
  else if(x.message.includes('ملک را خرید'))playGameSound('buy');
  else playGameSound('move');

  checkGameBankruptcy(x);
  // Refresh the visible board immediately after the logical position changes.
  renderGame();
}

function buyProperty(i){
  const x=g(),p=prices[i];
  if(x.over||x.turn!=='me'||x.owned[i]||!p||x.cash<p)
    return toast('شرایط خرید فراهم نیست.');
  x.cash-=p;
  x.owned[i]='me';
  x.message='ملک «'+names[i]+'» به قیمت '+gameMoney(p)+' خریداری شد.';
  playGameSound('buy');
  x.pendingBuy=null;
  renderGame();
  if(window.selectMonopoly3DProperty)window.selectMonopoly3DProperty(i);
  endUserTurn();
}

function passProperty(){
  const x=g();
  x.pendingBuy=null;
  x.message='از خرید ملک صرف‌نظر کردید.';
  renderGame();
  endUserTurn();
}

function scheduleMonopolyBotTurn(){
  const x=g();
  if(x.over||x.mode==='solo'||x.turn!=='bot'||monopolyBotTurnRunning||monopolyBotTurnTimer)return;
  monopolyBotTurnTimer=setTimeout(()=>{
    monopolyBotTurnTimer=null;
    botTurn();
  },900);
}

function endUserTurn(){
  const x=g();
  if(x.over)return;
  x.pendingBuy=null;
  if(x.mode==='solo'){
    x.turn='me';x.round++;
    if(x.round%10===0)finishGameYear(x);
    checkGameBankruptcy(x);renderGame();return;
  }
  x.turn='bot';
  renderGame();
  scheduleMonopolyBotTurn();
}

function annualPassiveIncome(x){
  return Object.keys(x.owned||{}).filter(k=>x.owned[k]==='me').reduce((sum,k)=>{
    const price=Number(prices[k]||0),houses=Number(x.houses[k]||0);
    return sum+Math.round(price*(0.10+0.025*houses));
  },0);
}

function finishGameYear(x){
  const me=x.ledger.me,bot=x.ledger.bot;
  x.cash+=ECONOMY_SALARY-ECONOMY_LIVING;
  me.salary+=ECONOMY_SALARY;me.living+=ECONOMY_LIVING;
  if(x.mode!=='solo'){x.bot+=ECONOMY_SALARY-ECONOMY_LIVING;bot.salary+=ECONOMY_SALARY;bot.living+=ECONOMY_LIVING;}
  const passive=x.mode==='solo'?annualPassiveIncome(x):me.rentIncome-me.rentExpense;
  const snapshot={year:x.year,mode:x.mode,me:{profit:gameYearProfit(me),netRent:me.rentIncome-me.rentExpense,passiveIncome:passive,netWorth:gameNetWorth(x,'me'),salary:me.salary,rentIncome:me.rentIncome,rentExpense:me.rentExpense,tax:me.tax,living:me.living,event:me.event,construction:me.construction},bot:x.mode==='solo'?null:{profit:gameYearProfit(bot),netRent:bot.rentIncome-bot.rentExpense,netWorth:gameNetWorth(x,'bot')}};
  x.history.push(snapshot);
  if(x.mode==='solo'){
    x.independentYears=passive>=ECONOMY_LIVING?1:0;
    x.message='گزارش پایان سال '+fa(x.year)+' ثبت شد. درآمد غیرفعال سالانه: '+gameMoney(passive)+'؛ هزینه زندگی سالانه: '+gameMoney(ECONOMY_LIVING)+'.';
    if(x.cash<0){x.over=true;x.message+=' بازی به دلیل ورشکستگی پایان یافت.';}
    else if(passive>=ECONOMY_LIVING){x.over=true;x.message+=' تبریک! درآمد غیرفعال دارایی‌های شما هزینه زندگی سالانه را پوشش می‌دهد؛ به استقلال مالی رسیدید.';}
    else if(x.year>=10){x.over=true;x.message+=' ده سال به پایان رسید؛ هنوز درآمد غیرفعال به هزینه زندگی سالانه نرسیده است.';}
    else{x.year++;x.ledger=freshLedger();}
    return;
  }
  const meNetRent=me.rentIncome-me.rentExpense;
  if(meNetRent>=ECONOMY_RENT_TARGET)x.independentYears++;else x.independentYears=0;
  x.message='گزارش پایان سال '+fa(x.year)+' ثبت شد. سود خالص شما: '+gameMoney(snapshot.me.profit)+'.';
  if(x.cash<0||x.bot<0){x.over=true;x.message+=' بازی به دلیل ورشکستگی پایان یافت.';}
  else if(x.independentYears>=2){x.over=true;x.message+=' تبریک! شما دو سال متوالی به استقلال مالی رسیدید.';}
  else if(x.year>=10){x.over=true;x.message+=' ده سال به پایان رسید؛ گزارش نهایی عملکرد اقتصادی آماده است.';}
  else{x.year++;x.ledger=freshLedger();}
}

function botTurn(){
  const x=g();
  if(x.over||x.mode==='solo'||x.turn!=='bot'||monopolyBotTurnRunning)return;
  if(monopolyBotTurnTimer){clearTimeout(monopolyBotTurnTimer);monopolyBotTurnTimer=null;}
  monopolyBotTurnRunning=true;
  try{
    const dieA=1+Math.floor(Math.random()*6),dieB=1+Math.floor(Math.random()*6),d=dieA+dieB;
    try{if(typeof window.rollMonopoly3DDice==='function')window.rollMonopoly3DDice(dieA,dieB);}catch(e){console.warn('Opponent dice animation:',e);}
    movePlayer('bot',d);
    x.turn='me';
    x.round++;
    if(x.round%10===0)finishGameYear(x);
    checkGameBankruptcy(x);
    renderGame();
  }finally{
    monopolyBotTurnRunning=false;
  }
}

function buildHouse(){
  const x=g(),i=x.pos;
  if(x.over||x.owned[i]!=='me'||(x.houses[i]||0)>=4||x.cash<ECONOMY_HOUSE)
    return toast('برای ساخت خانه باید مالک ملک باشید، کمتر از چهار خانه داشته باشید و ۵۰ میلیون تومان موجودی داشته باشید.');
  x.houses[i]=(x.houses[i]||0)+1;
  x.cash-=ECONOMY_HOUSE;
  x.ledger.me.construction+=ECONOMY_HOUSE;
  x.message='خانه برای '+names[i]+' ساخته شد؛ هزینه ۵۰ میلیون تومان.';
  playGameSound('build');
  checkGameBankruptcy(x);
  renderGame();
}

function mortgage(){
  const x=g(),i=x.pos;
  if(x.over||x.owned[i]!=='me')return;
  const amount=Math.floor(prices[i]*0.5);
  delete x.owned[i];
  delete x.houses[i];
  x.cash+=amount;
  x.ledger.me.mortgage+=amount;
  x.message='ملک به مبلغ '+gameMoney(amount)+' به رهن گذاشته شد.';
  playGameSound('mortgage');
  renderGame();
}

// قیمت‌ها و گزارش را پس از آماده‌شدن صفحه تازه‌سازی کن.
renderGame();
// END FARAVANI 10 YEAR ECONOMY V1


// SUPPORT QUESTIONS
let activeUserSupportThread=null, activeAdminSupportThread=null;
function supportEscape(v){return String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));}
function openAnswers(){show('answers');chooseAnswerMode('manager');if(!token){$('mySupportThreads').innerHTML='<div class="support-empty">برای استفاده ابتدا وارد حساب شوید.</div>';return;}loadMySupportThreads();}
function chooseAnswerMode(mode){$('managerQuestionArea').hidden=mode!=='manager';}

async function createSupportQuestion(){
 if(!token)return toast('ابتدا وارد حساب شوید.');
 const subject=$('supportSubject').value.trim(),message=$('supportFirstMessage').value.trim();
 if(!message)return toast('متن سؤال را بنویسید.');
 try{const r=await api('/api/support/threads',{subject,message});$('supportSubject').value='';$('supportFirstMessage').value='';await loadMySupportThreads();if(r.data?.id)await openMySupportThread(r.data.id);toast('سؤال ارسال شد.');}
 catch(e){toast(e.message);}
}
async function loadMySupportThreads(){
 if(!token)return;
 try{const r=await api('/api/support/threads',undefined,'GET'),a=r.data||[];
 $('mySupportThreads').innerHTML=a.length?a.map(t=>`<button class="support-thread" onclick="openMySupportThread(${Number(t.id)})"><strong>${supportEscape(t.subject)}</strong><small>${t.status==='waiting_user'?'منتظر پاسخ شما':'در انتظار پاسخ مدیر'} · ${supportEscape(t.last_message||'')}</small></button>`).join(''):'<div class="support-empty">هنوز سؤالی ثبت نکرده‌اید.</div>';}
 catch(e){$('mySupportThreads').textContent=e.message;}
}
async function openMySupportThread(id){
 try{const r=await api(`/api/support/threads/${id}/messages`,undefined,'GET');activeUserSupportThread=Number(id);
 $('mySupportConversation').innerHTML=(r.data.messages||[]).map(m=>`<div class="support-message ${m.sender_role==='admin'?'admin':''}"><strong>${m.sender_role==='admin'?'مدیر برنامه':'شما'}</strong><div>${supportEscape(m.message)}</div><small>${supportEscape(new Date(m.created_at).toLocaleString('fa-IR'))}</small></div>`).join('');
 $('mySupportReplyArea').hidden=false;}
 catch(e){toast(e.message);}
}
async function sendMySupportReply(){
 const message=$('mySupportReply').value.trim();if(!activeUserSupportThread||!message)return toast('گفت‌وگو و متن پیام را بررسی کنید.');
 try{await api(`/api/support/threads/${activeUserSupportThread}/messages`,{message});$('mySupportReply').value='';await openMySupportThread(activeUserSupportThread);await loadMySupportThreads();toast('پیام ارسال شد.');}
 catch(e){toast(e.message);}
}
async function loadAdminSupportThreads(){
 if(!token||role!=='admin')return toast('دسترسی مدیر لازم است.');
 try{const r=await api('/api/admin/support/threads',undefined,'GET'),a=r.data||[];
 $('adminSupportThreads').innerHTML=a.length?a.map(t=>`<button class="support-thread" onclick="openAdminSupportThread(${Number(t.id)})"><strong>${supportEscape(t.subject)}</strong><small>کاربر: ${supportEscape(t.display_name||t.email||t.user_id)} · ${t.status==='waiting_admin'?'در انتظار مدیر':'منتظر کاربر'} · ${supportEscape(t.last_message||'')}</small></button>`).join(''):'<div class="support-empty">سؤالی ثبت نشده است.</div>';}
 catch(e){$('adminSupportThreads').textContent=e.message;}
}
async function openAdminSupportThread(id){
 try{const r=await api(`/api/support/threads/${id}/messages`,undefined,'GET');activeAdminSupportThread=Number(id);
 $('adminSupportConversation').innerHTML=(r.data.messages||[]).map(m=>`<div class="support-message ${m.sender_role==='admin'?'admin':''}"><strong>${m.sender_role==='admin'?'مدیر':'کاربر'}</strong><div>${supportEscape(m.message)}</div><small>${supportEscape(new Date(m.created_at).toLocaleString('fa-IR'))}</small></div>`).join('');
 $('adminSupportReplyArea').hidden=false;}
 catch(e){toast(e.message);}
}
async function sendAdminSupportReply(){
 const message=$('adminSupportReply').value.trim();if(!activeAdminSupportThread||!message)return toast('گفت‌وگو و متن پاسخ را بررسی کنید.');
 try{await api(`/api/support/threads/${activeAdminSupportThread}/messages`,{message});$('adminSupportReply').value='';await openAdminSupportThread(activeAdminSupportThread);await loadAdminSupportThreads();toast('پاسخ ارسال شد.');}
 catch(e){toast(e.message);}
}


// Web-search AI assistant UI.
let activeWebAiConversationId = null;

function openWebAssistant() {
  show('assistant');
  if (!token) {
    $('aiConversationList').innerHTML =
      '<p class="support-empty">برای استفاده از دستیار ابتدا وارد حساب شوید.</p>';
    $('chatLog').innerHTML = '';
    return;
  }
  loadAiConversations();
}

function startNewAiConversation() {
  activeWebAiConversationId = null;
  $('chatLog').innerHTML =
    '<div class="ai-welcome">سلام! سؤال خود را درباره بازی فراوانی، مونوپولی، هدف‌گذاری یا موضوعات موفقیت بنویسید.</div>';
  $('chatInput').value = '';
  $('chatInput').focus();
}

async function loadAiConversations() {
  if (!token) return toast('ابتدا وارد حساب شوید.');
  try {
    const r = await api('/api/ai/web/conversations', null, 'GET');
    const items = r.data || [];

    $('aiConversationList').innerHTML = items.length
      ? items.map(c => {
          const id = String(c.id);
          if (!/^\d+$/.test(id)) return '';
          return `<button class="ai-history-item" onclick="openAiConversation('${id}')">
            <strong>${esc(c.title || 'گفت‌وگوی جدید')}</strong>
            <small>${esc(c.last_message || '')}</small>
          </button>`;
        }).join('')
      : '<p class="support-empty">هنوز گفت‌وگویی ثبت نشده است.</p>';
  } catch (e) {
    $('aiConversationList').innerHTML =
      `<p class="support-empty">${esc(e.message)}</p>`;
  }
}

function renderAiMessage(role, message, sources) {
  const mine = role === 'user';
  let html = `<div class="bubble ${mine ? 'me' : 'ai-answer'}">${esc(message)}`;

  if (!mine && Array.isArray(sources) && sources.length) {
    html += '<div class="ai-sources"><strong>منابع و لینک‌ها:</strong>';
    for (const source of sources) {
      const url = String(source.url || '');
      if (!/^https?:\/\//i.test(url)) continue;
      html += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(source.title || url)}</a>`;
    }
    html += '</div>';
  }

  html += '</div>';
  $('chatLog').insertAdjacentHTML('beforeend', html);
}

async function openAiConversation(id) {
  if (!token || !/^\d+$/.test(String(id))) return;
  try {
    const r = await api(
      '/api/ai/web/conversations/' + encodeURIComponent(id),
      null,
      'GET'
    );

    activeWebAiConversationId = String(id);
    $('chatLog').innerHTML = '';

    for (const m of (r.data || [])) {
      renderAiMessage(m.sender_role, m.message, m.sources);
    }

    $('chatLog').scrollTop = $('chatLog').scrollHeight;
  } catch (e) {
    toast(e.message);
  }
}

async function sendWebSearchChat() {
  if (!token) return toast('برای استفاده ابتدا وارد حساب شوید.');

  const input = $('chatInput');
  const button = $('aiSendButton');
  const message = input.value.trim();

  if (!message) return;
  if (message.length > 4000) return toast('متن پرسش بیش از حد طولانی است.');

  input.value = '';
  renderAiMessage('user', message);
  $('chatLog').scrollTop = $('chatLog').scrollHeight;

  button.disabled = true;
  button.textContent = 'در حال دریافت پاسخ و بررسی منابع...';

  try {
    const payload = { message };
    if (activeWebAiConversationId) {
      payload.conversationId = activeWebAiConversationId;
    }

    const r = await api('/api/ai/web/chat', payload);
    activeWebAiConversationId = String(r.data.conversationId);

    renderAiMessage('assistant', r.data.answer, r.data.sources || []);
    $('chatLog').scrollTop = $('chatLog').scrollHeight;
    await loadAiConversations();
  } catch (e) {
    renderAiMessage('assistant', 'خطا: ' + e.message);
  } finally {
    button.disabled = false;
    button.textContent = 'ارسال پرسش';
  }
}



/* ================= DF_AUTH_TIMER_PATCH_V1 ================= */

const dfOtpIntervals = {};

const dfOtpConfig = {
  register: {
    key: 'df_otp_register_until',
    timer: 'otpTimer',
    send: 'requestOtpBtn',
    resend: 'resendOtpBtn'
  },
  login: {
    key: 'df_otp_login_until',
    timer: 'loginOtpTimer',
    send: 'requestLoginOtpBtn',
    resend: 'resendLoginOtpBtn'
  },
  reset: {
    key: 'df_otp_reset_until',
    timer: 'resetOtpTimer',
    send: 'requestResetOtpBtn',
    resend: 'resendResetOtpBtn'
  }
};

function dfUpdateOtpTimer(kind) {
  const cfg = dfOtpConfig[kind];
  if (!cfg) return;

  const timer = $(cfg.timer);
  const send = $(cfg.send);
  const resend = $(cfg.resend);
  const deadline = Number(localStorage.getItem(cfg.key) || 0);
  const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

  if (remaining > 0) {
    if (timer) timer.textContent =
      'زمان باقی‌مانده اعتبار کد: ' +
      String(Math.floor(remaining / 60)).padStart(2, '0') + ':' +
      String(remaining % 60).padStart(2, '0');

    if (send) send.disabled = true;
    if (resend) {
      resend.hidden = true;
      resend.disabled = true;
    }
    return true;
  }

  if (timer && deadline) {
    timer.textContent = 'مهلت کد پایان یافت؛ اکنون می‌توانید کد جدید درخواست کنید.';
  } else if (timer) {
    timer.textContent = '';
  }

  if (send) send.disabled = false;
  if (resend) {
    resend.hidden = !deadline;
    resend.disabled = false;
  }

  if (dfOtpIntervals[kind]) {
    clearInterval(dfOtpIntervals[kind]);
    delete dfOtpIntervals[kind];
  }

  return false;
}

function dfStartOtpTimer(kind, seconds) {
  const cfg = dfOtpConfig[kind];
  if (!cfg) return;

  const duration = Math.max(1, Number(seconds) || 180);
  localStorage.setItem(cfg.key, String(Date.now() + duration * 1000));

  if (dfOtpIntervals[kind]) clearInterval(dfOtpIntervals[kind]);

  dfUpdateOtpTimer(kind);
  dfOtpIntervals[kind] = setInterval(
    () => dfUpdateOtpTimer(kind), 1000
  );
}

function dfClearOtpTimer(kind) {
  const cfg = dfOtpConfig[kind];
  if (!cfg) return;

  localStorage.removeItem(cfg.key);
  if (dfOtpIntervals[kind]) clearInterval(dfOtpIntervals[kind]);
  delete dfOtpIntervals[kind];

  const timer = $(cfg.timer);
  const send = $(cfg.send);
  const resend = $(cfg.resend);

  if (timer) timer.textContent = '';
  if (send) send.disabled = false;
  if (resend) {
    resend.hidden = true;
    resend.disabled = true;
  }
}

function dfRestoreOtpTimers() {
  Object.keys(dfOtpConfig).forEach(kind => {
    const cfg = dfOtpConfig[kind];
    const deadline = Number(localStorage.getItem(cfg.key) || 0);
    if (deadline > Date.now()) {
      if (dfOtpIntervals[kind]) clearInterval(dfOtpIntervals[kind]);
      dfOtpIntervals[kind] = setInterval(
        () => dfUpdateOtpTimer(kind), 1000
      );
      dfUpdateOtpTimer(kind);
    } else if (deadline) {
      dfUpdateOtpTimer(kind);
    }
  });
}

function acceptAuthSession(userData) {
  if (!userData || !userData.token || !userData.role) {
    throw Error('پاسخ ورود سرور کامل نیست؛ لطفاً دوباره تلاش کنید.');
  }

  token = userData.token;
  currentUser = {
    id: userData.id,
    name: userData.name || userData.display_name || '',
    display_name: userData.display_name || userData.name || '',
    role: userData.role,
    email: userData.email || '',
    phone: userData.phone || '',
    username: userData.username || ''
  };

  role = userData.role;
  guestMode = false;

  persistAuthToken(token);
  localStorage.setItem('df_role', role);
  localStorage.removeItem('df_guest');activateUserData();

  applyRoleUI();
  show('home');
}

async function requestOtp() {
  try {
    const body = { channel, mode: 'register', name: $('authName').value.trim() };

    if (channel === 'email') {
      body.email = $('authEmail').value.trim();
      if (!body.email) throw Error('ایمیل را وارد کنید.');
    } else {
      body.phone = $('authPhone').value.trim();
      if (!/^\+[1-9]\d{7,14}$/.test(body.phone))
        throw Error('شماره را با پیش‌شماره کشور وارد کنید؛ مانند +98912...');
    }

    const result = await api('/api/auth/request-otp', body);
    dfStartOtpTimer('register', result.expiresIn || 180);
    $('authMsg').textContent = result.message || 'کد ارسال شد.';
    toast('کد تأیید ارسال شد.');
  } catch (e) {
    if (e.expiresIn > 0) dfStartOtpTimer('register', e.expiresIn);
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function verifyOtp() {
  try {
    const body = {
      channel,
      code: $('otpCode').value.trim(),
      name: $('authName').value.trim()
    };

    if (channel === 'email') body.email = $('authEmail').value.trim();
    else body.phone = $('authPhone').value.trim();

    const username = $('newUsername').value.trim();
    const password = $('newPassword').value;

    if (!/^[a-z0-9_.]{3,32}$/i.test(username))
      throw Error('نام کاربری باید ۳ تا ۳۲ نویسه انگلیسی، عدد، نقطه یا زیرخط باشد.');

    if (password.length < 8 || password.length > 128)
      throw Error('رمز عبور باید بین ۸ تا ۱۲۸ نویسه باشد.');

    const verified = await api('/api/auth/verify-otp', body);
    token = verified.data.token;
    persistAuthToken(token);

    const completed = await api('/api/auth/set-password', { username, password });

    acceptAuthSession(completed.data);
    dfClearOtpTimer('register');
    await loadState();

    $('authMsg').textContent = 'ثبت‌نام و ورود با موفقیت انجام شد.';
    toast('حساب شما ایجاد شد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function passwordLogin() {
  const msg = $('authMsg');
  if (msg) msg.textContent = 'در حال اجرای ورود...';
  console.log('Faravani: passwordLogin clicked');
  try {
    const result = await api('/api/auth/login', {
      username: $('loginUsername').value.trim(),
      password: $('loginPassword').value
    });

    acceptAuthSession(result.data);
    await loadState();

    $('authMsg').textContent = 'ورود موفق؛ سوابق حساب بارگذاری شد.';
    toast('خوش آمدید.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function requestLoginOtp() {
  try {
    const body = { channel: loginOtpChannel, mode: 'login' };

    if (loginOtpChannel === 'email') {
      body.email = $('loginOtpEmail').value.trim();
      if (!body.email) throw Error('ایمیل حساب را وارد کنید.');
    } else {
      body.phone = $('loginOtpPhone').value.trim();
      if (!/^\+[1-9]\d{7,14}$/.test(body.phone))
        throw Error('شماره را با پیش‌شماره کشور وارد کنید.');
    }

    const result = await api('/api/auth/request-otp', body);
    dfStartOtpTimer('login', result.expiresIn || 180);
    $('authMsg').textContent = result.message || 'کد ورود ارسال شد.';
    toast('کد ورود ارسال شد.');
  } catch (e) {
    if (e.expiresIn > 0) dfStartOtpTimer('login', e.expiresIn);
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function verifyLoginOtp() {
  try {
    const body = {
      channel: loginOtpChannel,
      mode: 'login',
      code: $('loginOtpCode').value.trim()
    };

    if (loginOtpChannel === 'email')
      body.email = $('loginOtpEmail').value.trim();
    else
      body.phone = $('loginOtpPhone').value.trim();

    const result = await api('/api/auth/verify-otp', body);

    acceptAuthSession(result.data);
    dfClearOtpTimer('login');
    $('loginOtpCode').value = '';

    await loadState();

    $('authMsg').textContent = 'ورود با کد یک‌بارمصرف موفق بود.';
    toast('ورود موفق.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function requestPasswordReset() {
  try {
    const body = { channel: resetChannel };

    if (resetChannel === 'email') {
      body.email = $('resetEmail').value.trim();
      if (!body.email) throw Error('ایمیل ثبت‌شده را وارد کنید.');
    } else {
      body.phone = $('resetPhone').value.trim();
      if (!/^\+[1-9]\d{7,14}$/.test(body.phone))
        throw Error('شماره را با پیش‌شماره کشور وارد کنید.');
    }

    const result = await api('/api/auth/request-password-reset', body);
    dfStartOtpTimer('reset', result.expiresIn || 180);

    $('authMsg').textContent =
      result.message || 'در صورت وجود حساب، کد بازیابی ارسال می‌شود.';
    toast('درخواست بازیابی ثبت شد.');
  } catch (e) {
    if (e.expiresIn > 0) dfStartOtpTimer('reset', e.expiresIn);
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function completePasswordReset() {
  try {
    const body = {
      channel: resetChannel,
      code: $('resetCode').value.trim()
    };

    if (resetChannel === 'email')
      body.email = $('resetEmail').value.trim();
    else
      body.phone = $('resetPhone').value.trim();

    const verified = await api('/api/auth/verify-password-reset-otp', body);
    passwordResetToken = verified.data.resetToken;

    const password = $('resetPassword').value;
    if (password.length < 8 || password.length > 128)
      throw Error('رمز جدید باید بین ۸ تا ۱۲۸ نویسه باشد.');

    const result = await api('/api/auth/reset-password', {
      resetToken: passwordResetToken,
      password
    });

    passwordResetToken = '';
    acceptAuthSession(result.data);
    dfClearOtpTimer('reset');

    await loadState();

    $('authMsg').textContent = 'رمز عبور با موفقیت تغییر کرد و وارد حساب شدید.';
    $('resetCode').value = '';
    $('resetPassword').value = '';
    setAuthMode('login');
    toast('رمز عبور تغییر کرد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

dfRestoreOtpTimers();

/* =============== END DF_AUTH_TIMER_PATCH_V1 =============== */


// FARAVANA PASSWORD VISIBILITY
window.faravanaTogglePassword = function(inputId, button) {
  const field = document.getElementById(inputId);
  if (!field || !button) return;

  const showPassword = field.type === "password";
  field.type = showPassword ? "text" : "password";

  button.textContent = showPassword ? "⊘" : "◉";
  button.setAttribute(
    "aria-label",
    showPassword ? "مخفی کردن رمز عبور" : "نمایش رمز عبور"
  );
  button.setAttribute("aria-pressed", showPassword ? "true" : "false");
};


// Faravana 1.1.7: wait for authoritative server history before allowing a new run.

function setAbundanceRecoveryUI(loading,message){
 abundanceStatusLoading=!!loading;
 const button=document.querySelector('#abundanceSetup button.primary');
 if(button){button.disabled=!!loading||abundanceStartInProgress;button.textContent=loading?'در حال بازیابی سوابق...':'شروع بازی فراوانی';}
 const status=$('abStatus');
 if(status&&message)status.textContent=message;
}
async function refreshAbundanceWalletCredits(){
 if(!token)return;
 try{
  const response=await api('/api/user/state',null,'GET');
  const serverState=response&&response.data&&response.data.state;
  const credits=serverState&&Array.isArray(serverState.transactions)
   ?serverState.transactions.filter(item=>item&&item.source==='abundance_game')
   :[];
  if(!credits.length)return;
  const existing=new Set((data.transactions||[]).map(item=>String(item.id)));
  let changed=false;
  for(const credit of credits){
   const id=String(credit.id);
   if(!existing.has(id)){
    data.transactions.push(credit);
    existing.add(id);
    changed=true;
   }
  }
  if(changed){
   store.set('transactions',data.transactions);
   updateHome();
   if(document.getElementById('wallet')?.classList.contains('active'))renderTransactions();
  }
 }catch(error){
  console.warn('Automatic abundance wallet credit refresh:',error.message);
 }
}
async function loadAbundanceStatus(){
 if(abundanceStatusLoading)return;
 abundanceStatusReady=false;
 setAbundanceRecoveryUI(true,'در حال بازیابی سوابق بازی از سرور؛ لطفاً منتظر بمانید...');
 try{
  if(!token){
   if(getAb()&&getAb().status==='active')renderAbundance();
   else{
    $('abundanceSetup').hidden=false;
    $('abundanceActive').hidden=true;
    $('abundanceFinance').hidden=true;
    $('abundanceResult').hidden=true;
   }
   abundanceStatusReady=true;
   return;
  }
  if(getAb())renderAbundance();
  const r=await api('/api/abundance/status',null,'GET');
  const g=r.data;
  if(!g){
   if(getAb()&&getAb().status==='active')renderAbundance();
   else{data.abundanceGame=null;store.set('abundanceGame',null);renderAbundance();}
   abundanceStatusReady=true;
   return;
  }
  const days=Array.isArray(g.days)?g.days:[];
  const current=days.find(x=>Number(x.day_number)===Number(g.currentDay));
  const today=current?String(current.local_date).slice(0,10):'';
  data.abundanceGame={
   id:g.id,status:g.status,duration:g.duration,currentDay:g.currentDay,cancelledDay:Number(g.cancelledDay||0),
   baseAmount:String(g.baseAmount||0),dailyAmount:String(g.dailyBudget||0),
   spent:String(g.spent||0),remaining:String(g.remaining||'0'),
   currency:'IRT',lastDay:today,days:days,ledger:Array.isArray(g.ledger)?g.ledger:[],
   walletCredits:Array.isArray(g.walletCredits)?g.walletCredits:[]
  };
  const existingCredits=new Set((data.transactions||[]).map(item=>String(item.id)));
  let creditsChanged=false;
  for(const credit of data.abundanceGame.walletCredits){
   const id='abundance-'+credit.id;
   if(existingCredits.has(id))continue;
   data.transactions.push({
    id,type:'in',amount:Number(credit.amount),
    note:'شارژ خودکار بازی فراوانی · روز '+credit.day_number,
    date:credit.created_at,source:'abundance_game',
    dayNumber:Number(credit.day_number),localDate:String(credit.local_date).slice(0,10)
   });
   existingCredits.add(id);
   creditsChanged=true;
  }
  if(creditsChanged)store.set('transactions',data.transactions);
  store.set('abundanceGame',data.abundanceGame);
  if(creditsChanged)updateHome();
  abundanceStatusReady=true;
  renderAbundance();
 }catch(error){
  setAbundanceRecoveryUI(false,'بازیابی سوابق از سرور ناموفق بود؛ برای جلوگیری از ایجاد سابقهٔ تکراری، فعلاً بازی جدید شروع نکنید. اتصال را بررسی و دوباره تلاش کنید.');
  throw error;
 }finally{
  abundanceStatusLoading=false;
  if(abundanceStatusReady)setAbundanceRecoveryUI(false);
 }
}

function renderAbundance(){
 const g=getAb();

 $('abundanceSetup').hidden=!!(g&&g.status==='active');
 $('abundanceActive').hidden=!(g&&g.status==='active');
 $('abundanceResult').hidden=!(g&&g.status!=='active');

 if(!g){
  $('abAmount').value='';
  renderAbundanceFinance(null);
  return;
 }

 renderAbundanceFinance(g);

 if(g.status!=='active'){
  const cancelled=g.status==='cancelled';
  const completed=g.status==='completed';
  const title=completed
   ?'تبریک! بازی را با موفقیت تمام کردید.'
   :cancelled?'بازی به درخواست شما لغو شد.':'بازی با شکست پایان یافت.';
  const detail=completed
   ?'دوره '+fa(g.duration)+' روزه با موفقیت تکمیل شد.'
   :cancelled
    ?'لغو در روز '+fa(g.cancelledDay||g.currentDay)+' انجام شد.'
    :'بازی در روز '+fa(g.currentDay)+' به علت رعایت‌نشدن بودجه روزانه شکست خورد.';
  const survived=completed?g.duration:Math.max(0,Number(g.currentDay)-1);
  $('abundanceResult').innerHTML='<h3>'+title+'</h3><p>'+detail+
   '</p><p>روزهای کامل‌شده: '+fa(survived)+' از '+fa(g.duration)+'</p>';
  return;
}

 const spentValue=Number(g.spent);
 const budgetValue=Number(g.dailyAmount);
 const spent=Number.isFinite(spentValue)?spentValue:0;
 const budget=Number.isFinite(budgetValue)?budgetValue:0;
 const remainingValue=(()=>{try{return BigInt(String(g.remaining==null?Math.max(0,budget-spent):g.remaining));}catch(_){return 0n;}})();

 $('abStatus').textContent='بازی فعال · تومان';
 $('abDay').textContent='روز '+fa(g.currentDay)+' از '+fa(g.duration);
 $('abProgress').style.width=(g.currentDay/g.duration*100)+'%';
 $('abRemaining').textContent=moneyText(Math.max(0,budget-spent),'IRT');
 $('abTotal').textContent='هزینه امروز: '+moneyText(spent,'IRT')+
  ' · بودجه امروز: '+moneyText(budget,'IRT');

 $('abSpendList').innerHTML=(g.ledger||[])
  .filter(x=>x.entry_type==='spend'&&String(x.local_date).slice(0,10)===g.lastDay)
  .map(x=>{
   const id=String(x.id||'');
   const actions=id.startsWith('local-')
    ?'<button type="button" onclick="editAbundanceExpense(\''+esc(id)+'\')">ویرایش</button><button type="button" onclick="deleteAbundanceExpense(\''+esc(id)+'\')">حذف</button>'
    :'<button type="button" onclick="editAbundanceExpense(\''+esc(id)+'\')">ویرایش</button><button type="button" onclick="deleteAbundanceExpense(\''+esc(id)+'\')">حذف</button>';
   return '<div class="entry ab-expense-entry"><span>'+esc(x.description||'هزینه روزانه')+' · روز '+fa(x.day_number)+'</span><b>'+moneyText(x.amount,'IRT')+'</b><div class="ab-expense-actions">'+actions+'</div></div>';
  }).join('')||'هنوز هزینه‌ای برای امروز ثبت نشده است.';
}

// Faravana 1.1.6: allow safe edit/delete of today's recorded expenses.
// Abundance 1.1.5: guard local and server balances against overspending.

async function startAbundanceGame(){
 if(abundanceStartInProgress||abundanceStatusLoading)return;
 if(!abundanceStatusReady)return toast('ابتدا باید سوابق قبلی از سرور بازیابی شود؛ لطفاً کمی صبر کنید.');
 if(!token)return toast('برای شروع بازی ابتدا وارد حساب کاربری شوید.');
 const duration=Number($('abDays').value);
 const raw=String($('abAmount').value||'').trim();
 if(![30,60,90,100].includes(duration))return toast('مدت بازی معتبر نیست.');
 if(!/^[0-9]+$/.test(raw)||BigInt(raw)<=0n||BigInt(raw)*BigInt(duration)>BigInt(Number.MAX_SAFE_INTEGER))return toast('مبلغ پایه باید طوری باشد که بودجه روز آخر از محدوده مجاز بیشتر نشود.');
 const button=document.querySelector('#abundanceSetup button.primary');
 abundanceStartInProgress=true;
 if(button){button.disabled=true;button.textContent='در حال شروع بازی...';}
 try{
  // Do not let a failed status preflight prevent a valid start request.
  const created=await api('/api/abundance/start',{duration,baseAmount:raw});
  if(!created||!created.data||!created.data.id)throw new Error('سرور بازی را ایجاد نکرد؛ پاسخ شروع معتبر نیست.');
  const started=created.data;
  data.abundanceGame={
   id:started.id,status:'active',duration:Number(started.duration||duration),
   currentDay:Number(started.currentDay||1),baseAmount:String(started.baseAmount||raw),
   dailyAmount:String(started.dailyBudget||raw),spent:'0',
   remaining:String(started.remaining||started.dailyBudget||raw),currency:'IRT',
   lastDay:dayKey(),days:[],ledger:[]
  };
  store.set('abundanceGame',data.abundanceGame);
  renderAbundance();
  $('abAmount').value='';
  toast('بازی فراوانی آغاز شد. بودجه روز اول ثبت شد.');
  // Refresh details after the game is already visible; a refresh error must not undo it.
  try{await loadAbundanceStatus();}catch(refreshError){console.warn('Abundance status refresh after start:',refreshError);}
 }catch(e){
  if(e.status===409){
   try{
    const pendingSynced=await flushAbundancePending();
    if(pendingSynced!==false)await loadAbundanceStatus();
   }catch(refreshError){console.warn('Active abundance session refresh:',refreshError);}
   toast('برای این حساب بازی فعالی وجود دارد؛ وضعیت همان بازی را بررسی کنید.');
  }else{
   toast(e.message||'شروع بازی انجام نشد.');
  }
 }
 finally{
  abundanceStartInProgress=false;
  if(button){button.disabled=false;button.textContent='شروع بازی فراوانی';}
 }
}

function abundancePendingKey(){return currentUser&&currentUser.id?'df_ab_pending_'+String(currentUser.id):'df_ab_pending_guest'}
function getAbundancePending(){try{return JSON.parse(localStorage.getItem(abundancePendingKey())||'[]')}catch(_){return[]}}
function setAbundancePending(items){localStorage.setItem(abundancePendingKey(),JSON.stringify(items))}
async function flushAbundancePending(){
 if(!token||!currentUser||!currentUser.id)return false;
 const allItems=getAbundancePending();
 if(!allItems.length)return true;
 const activeGame=getAb();
 const sessionId=activeGame&&activeGame.id?activeGame.id:(allItems[0]&&allItems[0].sessionId);
 if(!sessionId)return false;
 const items=allItems.filter(item=>item.sessionId&&String(item.sessionId)===String(sessionId));
 if(!items.length)return true;
 const remaining=[...items];
 while(remaining.length){
  const item=remaining[0];
  try{
   const r=await api('/api/abundance/spend',{amount:item.amount,description:item.description,localDate:item.localDate,idempotencyKey:item.id,sessionId:item.sessionId});
   const result=r.data||{};
   if(result.spent==null||result.dailyBudget==null){
    // Do not settle the day while any queued expense is still unresolved.
    return false;
   }
   const g=getAb();
   if(g&&g.status==='active'){
    g.spent=String(result.spent);g.dailyAmount=String(result.dailyBudget);
    const day=(g.days||[]).find(x=>Number(x.day_number)===Number(result.currentDay));
    if(day)day.spent_amount=String(result.spent);
    if(!Array.isArray(g.ledger))g.ledger=[];
    g.ledger.unshift({...result.ledger,day_number:result.currentDay,local_date:item.localDate});
    g.ledger=g.ledger.slice(0,200);data.abundanceGame=g;store.set('abundanceGame',g);
   }
   remaining.shift();
   setAbundancePending(allItems.filter(x=>x.id!==item.id));
  }catch(e){
   console.warn('Offline abundance expense remains pending:',e.message);
   toast('هزینه‌های آفلاین هنوز در سرور ثبت نشده‌اند؛ اطلاعات محلی حفظ شده است.');
   // Network/server failures must not be followed by status settlement, or the
   // still-queued expenses could be mistaken for an incomplete day.
   return false;
  }
 }
 if(!remaining.length)toast('هزینه‌های آفلاین با موفقیت همگام شدند.');
 return true;
}
async function editAbundanceExpense(id){
 const g=getAb();if(!g||g.status!=='active')return toast('بازی فعالی وجود ندارد.');
 const item=(g.ledger||[]).find(x=>String(x.id)===String(id));
 if(!item)return toast('خرید پیدا نشد.');
 const amount=prompt('مبلغ جدید خرید (تومان):',String(item.amount||''));if(amount===null)return;
 const cleanAmount=String(amount).trim();
 if(!/^[0-9]+$/.test(cleanAmount)||BigInt(cleanAmount)<=0n)return toast('مبلغ باید عدد صحیح مثبت باشد.');
 const description=prompt('شرح جدید خرید:',String(item.description||''));if(description===null)return;
 const cleanDescription=description.trim();if(!cleanDescription)return toast('شرح خرید را وارد کنید.');
 try{
  if(String(id).startsWith('local-')){
   const pending=getAbundancePending();const pendingItem=pending.find(x=>x.id===id);
   if(!pendingItem)return toast('خرید آفلاین پیدا نشد.');
   const oldAmount=BigInt(String(item.amount||'0')),newAmount=BigInt(cleanAmount);
   const newSpent=BigInt(String(g.spent||'0'))-oldAmount+newAmount;
   if(newSpent>BigInt(String(g.dailyAmount||'0')))return toast('مبلغ جدید از بودجه امروز بیشتر است.');
   pendingItem.amount=cleanAmount;pendingItem.description=cleanDescription;setAbundancePending(pending);
   item.amount=cleanAmount;item.description=cleanDescription;g.spent=String(newSpent);
   g.remaining=(BigInt(String(g.dailyAmount))-newSpent).toString();
   data.abundanceGame=g;store.set('abundanceGame',g);renderAbundance();
  }else{
   const response=await api('/api/abundance/expense/'+encodeURIComponent(id),{amount:cleanAmount,description:cleanDescription},'PUT');
   const result=response.data||{};
   if(result.ledger){
    const index=(g.ledger||[]).findIndex(x=>String(x.id)===String(id));
    if(index>=0)g.ledger[index]={...g.ledger[index],...result.ledger,local_date:g.lastDay};
   }
   if(result.spent!=null)g.spent=String(result.spent);
   if(result.dailyBudget!=null)g.dailyAmount=String(result.dailyBudget);
   if(result.remaining!=null)g.remaining=String(result.remaining);
   data.abundanceGame=g;store.set('abundanceGame',g);renderAbundance();
  }
  toast('خرید ویرایش شد.');
 }catch(e){toast(e.message||'ویرایش خرید انجام نشد.');}
}
async function deleteAbundanceExpense(id){
 const g=getAb();if(!g||g.status!=='active')return toast('بازی فعالی وجود ندارد.');
 const item=(g.ledger||[]).find(x=>String(x.id)===String(id));if(!item)return toast('خرید پیدا نشد.');
 if(!confirm('این خرید حذف شود؟ مبلغ آن به بودجه قابل خرج امروز برمی‌گردد.'))return;
 try{
  if(String(id).startsWith('local-')){
   setAbundancePending(getAbundancePending().filter(x=>x.id!==id));
   g.ledger=(g.ledger||[]).filter(x=>String(x.id)!==String(id));
   const total=g.ledger.filter(x=>x.entry_type==='spend'&&String(x.local_date).slice(0,10)===g.lastDay).reduce((sum,x)=>sum+BigInt(String(x.amount||'0')),0n);
   g.spent=String(total);g.remaining=(BigInt(String(g.dailyAmount||'0'))-total).toString();
   const day=(g.days||[]).find(x=>Number(x.day_number)===Number(g.currentDay));if(day)day.spent_amount=String(total);
   data.abundanceGame=g;store.set('abundanceGame',g);renderAbundance();
  }else{
   const response=await api('/api/abundance/expense/'+encodeURIComponent(id),null,'DELETE');
   const result=response.data||{};
   g.ledger=(g.ledger||[]).filter(x=>String(x.id)!==String(id));
   if(result.spent!=null)g.spent=String(result.spent);
   if(result.dailyBudget!=null)g.dailyAmount=String(result.dailyBudget);
   if(result.remaining!=null)g.remaining=String(result.remaining);
   data.abundanceGame=g;store.set('abundanceGame',g);renderAbundance();
  }
  toast('خرید حذف شد و مبلغ به بودجه امروز برگشت.');
 }catch(e){toast(e.message||'حذف خرید انجام نشد.');}
}
async function spendAbundance(){
 const g=getAb();
 if(!g||g.status!=='active')return toast('بازی فعالی وجود ندارد.');
 const raw=String($('abSpendAmount').value||'').trim();
 if(!/^[0-9]+$/.test(raw)||BigInt(raw)<=0n||BigInt(raw)>BigInt(Number.MAX_SAFE_INTEGER))return toast('مبلغ هزینه باید عدد صحیح مثبت به تومان باشد.');
 const description=$('abSpendNote').value.trim()||'هزینه روزانه';
 const requested=BigInt(raw);
 const budget=BigInt(String(g.dailyAmount||'0'));
 const alreadySpent=BigInt(String(g.spent||'0'));
 const localRemaining=budget>alreadySpent?budget-alreadySpent:0n;
 if(requested>localRemaining)return toast('این هزینه از بودجهٔ باقی‌ماندهٔ امروز بیشتر است.');
 try{
  const r=await api('/api/abundance/spend',{amount:raw,description});
  const result=r.data||{};
  if(result.spent==null||result.dailyBudget==null||!result.ledger){
    await loadAbundanceStatus();
    $('abSpendAmount').value='';
    $('abSpendNote').value='';
    toast('هزینه در سرور ثبت شد.');
    return;
  }
  g.spent=String(result.spent);
  g.dailyAmount=String(result.dailyBudget);
  g.remaining=String(result.remaining==null?(BigInt(result.dailyBudget)-BigInt(result.spent)):result.remaining);
  const day=(g.days||[]).find(x=>Number(x.day_number)===Number(result.currentDay));
  if(day)day.spent_amount=String(result.spent);
  if(!Array.isArray(g.ledger))g.ledger=[];
  g.ledger.unshift({...result.ledger,day_number:result.currentDay,local_date:g.lastDay});
  g.ledger=g.ledger.slice(0,200);
  data.abundanceGame=g;
  store.set('abundanceGame',g);
  renderAbundance();
  $('abSpendAmount').value='';
  $('abSpendNote').value='';
  toast('هزینه در سرور ثبت شد.');
 }catch(e){
  if(!e.status&&currentUser&&currentUser.id){
   const pending=getAbundancePending();
   const item={id:'local-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),sessionId:g.id||null,amount:raw,description,localDate:g.lastDay||dayKey(),createdAt:new Date().toISOString()};
   pending.push(item);setAbundancePending(pending);
   const total=BigInt(String(g.spent||'0'))+BigInt(raw);g.spent=String(total);
   g.remaining=(BigInt(String(g.dailyAmount||'0'))>total?(BigInt(String(g.dailyAmount||'0'))-total):0n).toString();
   const day=(g.days||[]).find(x=>Number(x.day_number)===Number(g.currentDay));if(day)day.spent_amount=String(total);
   if(!Array.isArray(g.ledger))g.ledger=[];
   g.ledger.unshift({id:item.id,entry_type:'spend',amount:raw,description,local_date:item.localDate,day_number:g.currentDay,local_pending:true,created_at:item.createdAt});
   data.abundanceGame=g;store.set('abundanceGame',g);renderAbundance();
   $('abSpendAmount').value='';$('abSpendNote').value='';
   toast('هزینه روی گوشی ذخیره شد و پس از اتصال اینترنت برای ثبت به سرور ارسال می‌شود.');return;
  }
  toast(e.message||'ثبت هزینه انجام نشد.');
 }
}


async function toggleAbundanceHistory(){
 const panel=$('abundanceHistory');
 if(!panel)return;
 if(panel.hidden)loadAbundanceHistory();
 else panel.hidden=true;
}
function toggleAbundanceFinance(){
 const panel=$('abundanceFinance');
 if(!panel)return;
 panel.hidden=!panel.hidden;
 if(!panel.hidden)panel.scrollIntoView({behavior:'smooth',block:'start'});
}

async function loadAbundanceHistory(){
 if(!token)return toast('برای مشاهده تاریخچه ابتدا وارد حساب کاربری شوید.');
 const panel=$('abundanceHistory');
 panel.hidden=false;
 panel.innerHTML='<p>در حال دریافت تاریخچه بازی‌ها...</p>';
 try{
  const r=await api('/api/abundance/history',null,'GET');
  const d=r.data||{};
  const st=d.stats||{};
  const sessions=d.sessions||[];
  const statsHtml='<div class="ab-history-stats">'+
   '<div><small>کل بازی‌ها</small><b>'+fa(st.total||0)+'</b></div>'+
   '<div><small>موفق</small><b>'+fa(st.completed||0)+'</b></div>'+
   '<div><small>لغوشده</small><b>'+fa(st.cancelled||0)+'</b></div>'+
   '<div><small>شکست‌خورده</small><b>'+fa(st.failed||0)+'</b></div></div>';

  const items=sessions.map(x=>{
   const status=x.status;
   const completed=status==='completed';
   const cancelled=status==='cancelled';
   const failed=status==='failed';
   const label=completed?'موفق':cancelled?'لغوشده':failed?'شکست‌خورده':'فعال';
   const day=Number(x.current_day||1);
   const duration=Number(x.duration_days||0);
   const fullDays=completed?duration:Math.max(0,day-1);
   const reason=completed
    ?'تمام '+fa(duration)+' روز با موفقیت تکمیل شد.'
    :cancelled
     ?'لغو به درخواست کاربر در روز '+fa(x.cancelled_day||day)+'.'
     :failed
      ?'شکست در روز '+fa(day)+' به علت رعایت‌نشدن بودجه روزانه.'
      :'این بازی هنوز فعال است.';
   const date=x.started_at?new Date(x.started_at).toLocaleDateString('fa-IR'):'-';
   return '<article class="ab-history-item">'+
    '<div class="ab-history-head"><b>دوره '+fa(duration)+' روزه</b><span class="ab-history-status">'+label+'</span></div>'+
    '<p>تاریخ شروع: '+esc(date)+'</p>'+
    '<p>روزهای کامل‌شده: '+fa(fullDays)+' از '+fa(duration)+'</p>'+
    '<p>'+reason+'</p>'+
    '<small>مبلغ پایه: '+moneyText(x.base_amount||0,'IRT')+'</small>'+
    '</article>';
  }).join('');

  panel.innerHTML='<h3>خلاصه عملکرد بازی‌ها</h3>'+statsHtml+
   '<h3>دوره‌های قبلی</h3>'+
   (items||'<p>هنوز سابقه‌ای از بازی فراوانی ثبت نشده است.</p>');
 }catch(e){
  panel.innerHTML='<p>دریافت تاریخچه ناموفق بود.</p>';
  toast(e.message||'دریافت تاریخچه انجام نشد.');
 }
}

function increaseAbundanceDaily(){toast('بودجه روزهای بعد به‌صورت خودکار و بر اساس مبلغ پایه محاسبه می‌شود.');}
async function finishAbundanceGame(){
 const g=getAb();
 if(!g||g.status!=='active')return toast('بازی فعالی برای لغو وجود ندارد.');
 if(!confirm('آیا مطمئن هستید بازی فراوانی لغو شود؟ این بازی در تاریخچه باقی می‌ماند و قابل ادامه نیست.'))return;
 try{
  const response=await api('/api/abundance/cancel',{});
  const result=response.data||response;
  g.status='cancelled';
  g.cancelledDay=Number(result.cancelledDay||g.currentDay||1);
  data.abundanceGame=g;store.set('abundanceGame',g);renderAbundance();
  toast('بازی لغو شد و در تاریخچه ثبت گردید.');
  loadAbundanceHistory().catch(error=>console.warn('Abundance history refresh:',error));
 }catch(e){
  toast(e.message||'لغو بازی انجام نشد.');
 }
}
function resetAbundanceGame(){
 if(getAb()&&getAb().status==='active')return toast('بازی فعالی وجود دارد و امکان شروع مجدد نیست.');
 $('abundanceResult').hidden=true;
}

// Faravana 1.1.8: update expense UI from server response without redundant status reloads.

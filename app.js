/* ================= konfigurasi ================= */
const BASE_CATS={INVT:'Inventaris',TEST:'Alat Test',TOOL:'Tools',MTR:'Material',P3K:'Kotak P3K'}; // klasifikasi tetap
const KONDISI=['Baik','Perlu kalibrasi','Perlu perbaikan','Rusak'];
const ORG='EEI',ROMAN=['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII']; // kode: 0001/TEST-EEI/I/2027
const LS='kode-barang-v1',LSC='kode-barang-cats-v1';
const SOON=30; // hari: batas peringatan kalibrasi
const $=id=>document.getElementById(id);

const CATS={};
Object.entries(BASE_CATS).forEach(([k,n])=>CATS[k]={n});
let cat='TEST',fk='',items=[],col=null,lastItem=null,editing=null,dlgKode=null;
const sel=new Set();let visible=[]; // sel = kode yang dicentang, visible = kode pada tabel saat ini
const LSQ='kode-barang-qr-v1';
let qrMode='link',qrBase='',loaded=false; // loaded = data sudah selesai dimuat

/* ================= util ================= */
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const fmt=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const today=()=>fmt(new Date());
const isDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'');
const parseD=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||'');return m?new Date(+m[1],+m[2]-1,+m[3]):null};
const daysTo=s=>{const d=parseD(s);return d?Math.round((d-parseD(today()))/864e5):null};
const fmtID=s=>{const d=parseD(s);return d?d.toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'}):''};
function addMonths(s,n){
  const d=parseD(s);if(!d||!(n>0))return '';
  const day=d.getDate();let r=new Date(d.getFullYear(),d.getMonth()+n,day);
  if(r.getDate()!==day)r=new Date(d.getFullYear(),d.getMonth()+n+1,0); // 31 Jan + 1 bln = 28/29 Feb
  return fmt(r);
}
const msg=(t,er)=>{const m=$('msg');m.textContent=t;m.style.color=er?'var(--er)':'var(--ok)'};
const persist=()=>localStorage.setItem(LS,JSON.stringify(items));

/* ================= backend Google Sheets (Apps Script) ================= */
const CFG=window.CONFIG||{};
const API=(CFG.URL&&/^https:\/\/script\.google\.com\//.test(CFG.URL))?CFG:null;
/* ---- sesi masuk (backend v3: token pribadi per pengguna) ---- */
const TOKK='kb-session-token',MEK='kb-session-me';
const getTok=()=>{if(CFG.TOKEN)return CFG.TOKEN;try{return localStorage.getItem(TOKK)||''}catch(e){return ''}}; // bila TOKEN diisi di config.js: tanpa login
const setSess=(t,me)=>{try{localStorage.setItem(TOKK,t);if(me)localStorage.setItem(MEK,JSON.stringify(me))}catch(e){}};
const clearSess=()=>{try{localStorage.removeItem(TOKK);localStorage.removeItem(MEK)}catch(e){}};
const getMe=()=>{try{return JSON.parse(localStorage.getItem(MEK)||'null')}catch(e){return null}};
const authErr=m=>{const e=new Error(m||'Silakan masuk dulu');e.auth=true;return e};
async function rawPost(body){
  const r=await fetch(API.URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body)});
  return r.json();
}
const PIC_ONLY=['reqProcess','userList','userSet','create','update','delete','bulk','p3kUse','p3kAdd','p3kEdit','p3kDel','stokPakai','stokTambah','stokKoreksi','pinjamBatch','kembaliBatch','fotoSet','fotoDel','reqDecide','reqDeliver'];
async function api(body){ // POST sebagai text/plain agar tidak memicu preflight CORS
  const me0=getMe();
  if(me0&&me0.peran!=='pic'&&PIC_ONLY.includes(body.action))throw new Error('Fitur ini khusus PIC (akun Anda hanya bisa melihat data)');
  const j=await rawPost(Object.assign({token:getTok()},body));
  if(!j.ok){
    if(j.auth){if(!CFG.TOKEN){clearSess();showLogin()}throw authErr(j.error)}
    throw new Error(j.error||'Permintaan gagal');
  }
  return j;
}
async function refresh(){
  if(!getTok())throw authErr();
  const r=await fetch(API.URL+'?action=list&token='+encodeURIComponent(getTok())),j=await r.json();
  if(!j.ok){if(j.auth){clearSess();throw authErr(j.error)}throw new Error(j.error||'Gagal memuat')}
  if(j.me){setSess(getTok(),j.me);addUserBox()}
  items=j.items||[];
  reqs=j.reqs||[];notifs=j.notif||{list:[],baru:0};resv=j.res||{locked:{},reserved:{}};
  delete $('stat').dataset.lock;
  if(lastItem)lastItem=items.find(i=>i.kode===lastItem.kode)||null;
  render();drawCats();afterData();
}
let loginP=null;
function showLogin(){ // layar Masuk / Daftar; selesai (resolve) setelah berhasil masuk
  if(loginP)return loginP;
  loginP=new Promise(res=>{
    const d=document.createElement('div');
    d.style.cssText='position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,20,40,.62);font-family:var(--sans)';
    const fld='width:100%;padding:10px 12px;margin:4px 0 10px;border:1px solid var(--bd);border-radius:10px;background:var(--fld);color:var(--tx);font:inherit;box-sizing:border-box';
    d.innerHTML=`<div style="width:100%;max-width:380px;background:var(--card);color:var(--tx);border:1px solid var(--bd);border-radius:16px;padding:22px;box-shadow:var(--sh)">
      <h2 style="margin:0 0 2px;font-size:20px">Registrasi Kode Barang</h2>
      <p id="lgSub" style="margin:0 0 14px;color:var(--mu);font-size:13px">Masuk untuk melanjutkan</p>
      <div style="display:flex;gap:6px;margin-bottom:12px">
        <button type="button" id="lgTabIn" style="flex:1;padding:8px;border-radius:9px;border:1px solid var(--ac);background:var(--ac);color:var(--onac);font:inherit;cursor:pointer">Masuk</button>
        <button type="button" id="lgTabUp" style="flex:1;padding:8px;border-radius:9px;border:1px solid var(--bd);background:var(--card);color:var(--tx);font:inherit;cursor:pointer">Daftar</button>
      </div>
      <div id="lgUp" hidden><label style="font-size:12px;color:var(--mu)">Nama lengkap</label><input id="lgNama" style="${fld}" autocomplete="name">
        <label style="font-size:12px;color:var(--mu)">Divisi</label><input id="lgDiv" style="${fld}"></div>
      <label style="font-size:12px;color:var(--mu)">Email</label><input id="lgEmail" type="email" style="${fld}" autocomplete="username">
      <label style="font-size:12px;color:var(--mu)">Password</label><input id="lgPw" type="password" style="${fld}" autocomplete="current-password">
      <p id="lgErr" style="color:var(--er);font-size:13px;min-height:18px;margin:0 0 8px"></p>
      <button type="button" id="lgGo" style="width:100%;padding:11px;border-radius:10px;border:0;background:var(--ac);color:var(--onac);font:inherit;font-weight:600;cursor:pointer">Masuk</button></div>`;
    document.body.appendChild(d);
    const q=id=>d.querySelector('#'+id);let up=false;
    const mode=u=>{up=u;q('lgUp').hidden=!u;q('lgGo').textContent=u?'Daftar':'Masuk';q('lgErr').textContent='';
      q('lgTabIn').style.cssText+=u?';background:var(--card);color:var(--tx);border-color:var(--bd)':';background:var(--ac);color:var(--onac);border-color:var(--ac)';
      q('lgTabUp').style.cssText+=u?';background:var(--ac);color:var(--onac);border-color:var(--ac)':';background:var(--card);color:var(--tx);border-color:var(--bd)';
      q('lgPw').autocomplete=u?'new-password':'current-password'};
    q('lgTabIn').onclick=()=>mode(false);q('lgTabUp').onclick=()=>mode(true);
    const go=async()=>{
      const b=q('lgGo');q('lgErr').textContent='';b.disabled=true;
      try{
        const body={action:up?'register':'login',email:q('lgEmail').value.trim(),password:q('lgPw').value};
        if(up){body.nama=q('lgNama').value.trim();body.divisi=q('lgDiv').value.trim()}
        const j=await rawPost(body);
        if(!j.ok)throw new Error(j.error||'Gagal masuk');
        setSess(j.token,j.me);d.remove();loginP=null;addUserBox();res(j.me);
        if(loaded)refresh().catch(()=>{});
      }catch(e){q('lgErr').textContent=(e&&e.message)||'Gagal masuk (periksa koneksi)';b.disabled=false}
    };
    q('lgGo').onclick=go;
    d.addEventListener('keydown',e=>{if(e.key==='Enter')go()});
    setTimeout(()=>q('lgEmail').focus(),50);
  });
  return loginP;
}
const initials=n=>(String(n||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('')||'?').toUpperCase();
const roleName=r=>r==='pic'?'PIC':'Karyawan';
function modal(html,w){
  const d=document.createElement('div');d.className='pfov';
  d.innerHTML=`<div class="pfbox" style="max-width:${w||380}px">${html}</div>`;
  d.addEventListener('mousedown',e=>{if(e.target===d)d.remove()});
  document.body.appendChild(d);return d;
}
function addUserBox(){ // kartu profil di sidebar + menu Pengguna (khusus PIC)
  const me=getMe();if(!me)return;
  document.body.dataset.role=me.peran||'karyawan';
  const foot=document.querySelector('.sbfoot');
  if(foot){
    let b=document.getElementById('userBox');
    if(!b){b=document.createElement('div');b.id='userBox';foot.prepend(b)}
    b.innerHTML=`<button type="button" class="pfcard" id="pfCard" title="Akun saya"><span class="avt">${esc(initials(me.nama||me.email))}</span><span class="pft"><b>${esc(me.nama||me.email)}</b><small>${roleName(me.peran)}</small></span></button>`;
    b.querySelector('#pfCard').onclick=profileDialog;
  }
  setupUserNav(me);setupReq(me);
}
const ICO_USERS='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.8c1.8.7 3 2.4 3 5.2"/></svg>';
function setupUserNav(me){
  const pic=me.peran==='pic',nav=$('sbNav'),sheet=$('moreSheet');
  if(pic&&!document.getElementById('navUser')){
    const b=document.createElement('button');b.type='button';b.className='nv';b.id='navUser';b.dataset.go='user';b.title='Pengguna';
    b.innerHTML=ICO_USERS+'<span class="t">Pengguna</span>';
    const lbl=nav.querySelector('[data-go="label"]');(lbl?lbl.after(b):nav.appendChild(b));
  }
  if(!pic){const x=document.getElementById('navUser');if(x)x.remove();const y=document.getElementById('moreUser');if(y)y.remove()}
  if(sheet&&!document.getElementById('moreProfile')){
    const th=sheet.querySelector('[data-do="theme"]');
    const p=document.createElement('button');p.type='button';p.className='nv';p.id='moreProfile';
    p.innerHTML=ICO_USERS+'<span class="t">Akun saya</span>';p.onclick=()=>{closeMore();profileDialog()};
    th?th.before(p):sheet.appendChild(p);
  }
  if(pic&&sheet&&!document.getElementById('moreUser')){
    const u=document.createElement('button');u.type='button';u.className='nv';u.id='moreUser';u.dataset.go='user';
    u.innerHTML=ICO_USERS+'<span class="t">Pengguna</span>';
    const pf=document.getElementById('moreProfile');pf?pf.before(u):sheet.appendChild(u);
  }
  if(pic&&!document.getElementById('pg-user')){
    const lab=document.getElementById('pg-label');
    const sec=document.createElement('section');sec.className='page';sec.id='pg-user';sec.hidden=true;
    sec.innerHTML=`<div class="card"><h2>Pengguna</h2>
      <p class="hint" style="margin:0 0 12px;color:var(--mu);font-size:13px">Karyawan mendaftar sendiri lewat tab Daftar dan otomatis berperan Karyawan (hanya bisa melihat). Ubah menjadi PIC di sini untuk memberi akses penuh. Akun sendiri tidak bisa diubah.</p>
      <div class="uchips" id="uChips"></div>
      <input id="uQ" class="uq" placeholder="Cari nama / email / divisi" autocomplete="off">
      <div id="uList" class="ulist"><p class="hint">Memuat…</p></div></div>`;
    lab?lab.after(sec):document.querySelector('.page').after(sec);
    sec.querySelector('#uQ').oninput=drawUsers;
  }
}
let userRows=[];
function fmtTs(ts){return ts?new Date(ts).toLocaleString('id-ID',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'belum pernah'}
async function renderUsers(){
  const box=$('uList');if(!box)return;
  try{const r=await api({action:'userList'});userRows=r.users||[];drawUsers()}
  catch(e){box.innerHTML=`<p class="hint" style="color:var(--er)">${esc(e.message||'Gagal memuat pengguna')}</p>`}
}
function drawUsers(){
  const me=getMe()||{},q=($('uQ').value||'').trim().toLowerCase(),box=$('uList');
  const n=(f)=>userRows.filter(f).length;
  $('uChips').innerHTML=`<span class="uch">Total ${userRows.length}</span><span class="uch">PIC ${n(u=>u.peran==='pic')}</span><span class="uch">Karyawan ${n(u=>u.peran!=='pic')}</span><span class="uch">Nonaktif ${n(u=>!u.aktif)}</span>`;
  const list=userRows.filter(u=>!q||[u.nama,u.email,u.divisi].join(' ').toLowerCase().includes(q))
    .sort((a,b)=>(b.peran==='pic')-(a.peran==='pic')||String(a.nama).localeCompare(String(b.nama)));
  box.innerHTML=list.length?list.map(u=>{
    const self=u.email===me.email;
    return `<div class="urow${u.aktif?'':' off'}" data-e="${esc(u.email)}"><span class="avt">${esc(initials(u.nama||u.email))}</span>
      <div class="uin"><span class="unm"><b>${esc(u.nama||u.email)}</b>${self?'<span class="rolebadge you">Anda</span>':''}</span><small>${esc(u.email)}${u.divisi?' · '+esc(u.divisi):''}</small><small>Login terakhir: ${esc(fmtTs(u.login))}${u.punyaPw?'':' · password direset'}</small></div>
      <select class="urole" ${self?'disabled':''} aria-label="Peran"><option value="karyawan"${u.peran!=='pic'?' selected':''}>Karyawan</option><option value="pic"${u.peran==='pic'?' selected':''}>PIC</option></select>
      <label class="usw"><input type="checkbox" class="uakt" ${u.aktif?'checked':''} ${self?'disabled':''}> Aktif</label></div>`;
  }).join(''):'<p class="hint">Tidak ada pengguna yang cocok.</p>';
}
document.addEventListener('change',async e=>{
  const row=e.target.closest&&e.target.closest('.urow');if(!row)return;
  const email=row.dataset.e,u=userRows.find(x=>x.email===email);if(!u)return;
  let body,ask;
  if(e.target.classList.contains('urole')){
    const p=e.target.value;body={peran:p};
    ask=p==='pic'?`Jadikan ${u.nama||email} sebagai PIC? PIC bisa menambah, mengubah, menghapus, dan meminjamkan barang.`:`Ubah ${u.nama||email} menjadi Karyawan? Akun ini hanya bisa melihat data.`;
  }else if(e.target.classList.contains('uakt')){
    const on=e.target.checked;body={aktif:on};
    ask=on?`Aktifkan kembali akun ${u.nama||email}?`:`Nonaktifkan akun ${u.nama||email}? Yang bersangkutan tidak bisa masuk lagi.`;
  }else return;
  if(!confirm(ask)){drawUsers();return}
  try{const r=await api(Object.assign({action:'userSet',email},body));Object.assign(u,r.user||{});toast('Tersimpan');drawUsers()}
  catch(err){toast(err.message||'Gagal menyimpan',1);renderUsers()}
});
function profileDialog(){
  const me=getMe();if(!me)return;
  const d=modal(`<div class="pfhead"><span class="avt lg">${esc(initials(me.nama||me.email))}</span><div><b>${esc(me.nama||me.email)}</b><small>${esc(me.email)}</small></div></div>
    <dl class="pfdl"><dt>Peran</dt><dd><span class="rolebadge ${me.peran==='pic'?'pic':''}">${roleName(me.peran)}</span></dd>
    <dt>Divisi</dt><dd>${esc(me.divisi||'-')}</dd>
    <dt>Akses</dt><dd>${me.peran==='pic'?'Penuh (tambah, ubah, hapus, pinjam)':'Hanya melihat data'}</dd></dl>
    <div class="pfact"><button type="button" class="btn sec" id="pfPw">Ganti password</button><button type="button" class="btn dg" id="pfOut">Keluar</button></div>
    <button type="button" class="btn sec" id="pfX" style="width:100%;margin-top:8px">Tutup</button>`);
  d.querySelector('#pfX').onclick=()=>d.remove();
  d.querySelector('#pfPw').onclick=()=>{d.remove();pwDialog()};
  d.querySelector('#pfOut').onclick=()=>{clearSess();location.reload()};
}
function pwDialog(){ // ganti password sendiri
  const d=document.createElement('div');
  d.style.cssText='position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,20,40,.62);font-family:var(--sans)';
  const fld='width:100%;padding:10px 12px;margin:4px 0 10px;border:1px solid var(--bd);border-radius:10px;background:var(--fld);color:var(--tx);font:inherit;box-sizing:border-box';
  d.innerHTML=`<div style="width:100%;max-width:360px;background:var(--card);color:var(--tx);border:1px solid var(--bd);border-radius:16px;padding:22px;box-shadow:var(--sh)">
    <h2 style="margin:0 0 12px;font-size:18px">Ganti password</h2>
    <label style="font-size:12px;color:var(--mu)">Password lama</label><input id="pwOld" type="password" style="${fld}" autocomplete="current-password">
    <label style="font-size:12px;color:var(--mu)">Password baru (min. 6 karakter)</label><input id="pwNew" type="password" style="${fld}" autocomplete="new-password">
    <p id="pwErr" style="color:var(--er);font-size:13px;min-height:18px;margin:0 0 8px"></p>
    <div style="display:flex;gap:8px"><button type="button" id="pwOk" style="flex:1;padding:10px;border-radius:10px;border:0;background:var(--ac);color:var(--onac);font:inherit;font-weight:600;cursor:pointer">Simpan</button>
    <button type="button" id="pwCancel" style="flex:1;padding:10px;border-radius:10px;border:1px solid var(--bd);background:var(--card);color:var(--tx);font:inherit;cursor:pointer">Batal</button></div></div>`;
  document.body.appendChild(d);
  const q=id=>d.querySelector('#'+id);
  q('pwCancel').onclick=()=>d.remove();
  q('pwOk').onclick=async()=>{
    q('pwErr').textContent='';q('pwOk').disabled=true;
    try{const r=await api({action:'ubahPw',lama:q('pwOld').value,baru:q('pwNew').value});setSess(r.token,getMe());d.remove();toast('Password diganti')}
    catch(e){q('pwErr').textContent=e.message||'Gagal';q('pwOk').disabled=false}
  };
  setTimeout(()=>q('pwOld').focus(),50);
}
const catName=k=>CATS[k]?.n||k;
const P3K_KAT='P3K'; // kode klasifikasi P3K (klasifikasi apa pun yang namanya memuat "P3K" juga dikenali)
const isP3K=k=>k===P3K_KAT;
const canLoan=k=>k==='TEST'||k==='TOOL';   // boleh dipinjam
const hasKal=k=>k==='TEST';                // punya data kalibrasi
const isCons=i=>!!(i&&i.consumable);       // material habis pakai (dihitung per stok)
const findItem=k=>items.find(i=>i.kode===k)||items.find(i=>i.kodeLama===k); // kode lama (HV-...) tetap dikenali
const tools=()=>items.filter(i=>!isP3K(i.kat)); // barang biasa; kotak P3K punya kartu sendiri
$('tgl').value=today();

/* ================= klasifikasi (tetap) & tab daftar ================= */
function drawTabs(){
  const cnt={};tools().forEach(i=>cnt[i.kat]=(cnt[i.kat]||0)+1);
  const tabs=[['','Semua']].concat(['INVT','TEST','TOOL','MTR'].map(k=>[k,CATS[k].n]));
  $('catTabs').innerHTML=tabs.map(([k,n])=>`<button type="button" class="ctab${k===fk?' on':''}" data-k="${k}" role="tab" aria-selected="${k===fk}">${esc(n)}<i>${k?(cnt[k]||0):tools().length}</i></button>`).join('')
    +`<button type="button" class="ctab" data-go="p3k">${esc(CATS.P3K.n)}<i>${items.filter(i=>isP3K(i.kat)).length}</i></button>`;
  $('tblBarang').dataset.tab=fk;
  $('thSt').textContent=fk==='MTR'?'Stok':'Status';
}
$('catTabs').onclick=e=>{const b=e.target.closest('.ctab[data-k]');if(!b)return;fk=b.dataset.k;shownN=0;render()};
function drawCats(){
  $('cats').innerHTML=Object.entries(CATS).map(([k,v])=>`<button type="button" class="cat ${k===cat?'on':''}" data-k="${k}"${editing?' disabled':''}><b>${esc(v.n)}</b></button>`).join('');
  $('cats').querySelectorAll('.cat').forEach(b=>b.onclick=()=>{cat=b.dataset.k;drawCats();showNext()});
  applyMode();
}

/* ================= kode ================= */
const KODE_P=/^(\d{4,})\/([A-Z0-9]{2,4})-EEI\/([IVX]{1,4})\/(\d{4})$/;
function genCode(kat,tgl,list=items){ // nomor urut per klasifikasi, direset tiap tahun
  const d=tgl||today(),y=d.slice(0,4);
  let max=0;
  list.forEach(i=>{const m=KODE_P.exec(i.kode||'');if(m&&m[2]===kat&&m[4]===y){const n=parseInt(m[1],10);if(n>max)max=n}});
  return String(max+1).padStart(4,'0')+'/'+kat+'-'+ORG+'/'+ROMAN[(+d.slice(5,7)||1)-1]+'/'+y;
}
function showNext(){
  $('nextLbl').textContent=editing?'Kode (tetap)':'Kode berikutnya';
  $('nextCode').textContent=editing||genCode(cat,$('tgl').value);
}

/* ================= status kalibrasi & pinjam ================= */
function kalState(it){
  const n=daysTo(it.kalNext);
  if(n===null)return {k:'',t:'',c:''};
  if(n<0)return {k:'lewat',t:'Lewat '+(-n)+' hari',c:'er'};
  if(n<=SOON)return {k:'segera',t:n===0?'Hari ini':n+' hari lagi',c:'wr'};
  return {k:'ok',t:'OK',c:'ok'};
}
const pinjamLate=i=>!!(i.pinjam&&i.pinjam.rencana&&daysTo(i.pinjam.rencana)<0);
function statusMatch(it,st){
  if(!st)return true;
  if(st==='lewat'||st==='segera')return kalState(it).k===st;
  if(st==='pinjam')return !!it.pinjam;
  if(st==='telat')return pinjamLate(it);
  if(st==='kal')return ['lewat','segera'].includes(kalState(it).k);
  if(st==='rusak')return it.kondisi==='Rusak'||it.kondisi==='Perlu perbaikan';
  if(st==='tersedia')return canLoan(it.kat)&&!it.pinjam;
  return true;
}

/* ================= label ================= */
const useQR=()=>typeof qrcode!=='undefined'; // label selalu QR; teks saja jika library QR gagal dimuat
const ascii=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7E\n]/g,'?'); // QR teks: aman untuk semua pembaca
const defaultBase=()=>{try{return /^https?:$/.test(location.protocol)?location.href.replace(/#.*$/,''):''}catch(e){return ''}};
const baseURL=()=>{const b=(qrBase||defaultBase()).trim().replace(/#.*$/,'');return /^https?:\/\/\S+$/i.test(b)?b:''};
function qrPayload(it){
  if(qrMode==='link'){
    const own=/^https?:\/\/\S+$/i.test((qrBase||'').trim())?qrBase.trim().replace(/#.*$/,''):'';
    if(own)return own+'#'+encodeURIComponent(it.kode);                                   // alamat aplikasi yang diisi manual
    if(API)return API.URL+'?kode='+encodeURIComponent(it.kode);      // halaman publik dari Apps Script
    const b=baseURL();if(b)return b+'#'+encodeURIComponent(it.kode);
  }
  const L=[it.kode,catName(it.kat)+' - '+it.nama,
    (it.merk||it.tipe)&&'Merk/Tipe: '+[it.merk,it.tipe].filter(Boolean).join(' / '),
    it.sn&&'S/N: '+it.sn,it.lokasi&&'Lokasi: '+it.lokasi,it.kondisi&&'Kondisi: '+it.kondisi,
    it.kalNext&&'Kalibrasi berikutnya: '+fmtID(it.kalNext),it.kalNo&&'No. sertifikat: '+it.kalNo,it.pic&&'PIC: '+it.pic];
  return ascii(L.filter(Boolean).join('\n')).slice(0,600);
}
const LOGO='icons/eei-logo.png',LOGO_W='icons/eei-logo-white.png';
// tunggu gambar (logo) selesai dimuat sebelum dialog cetak dibuka, agar tidak tercetak kosong
function doPrint(){
  const imgs=[...document.querySelectorAll('#printArea img')];
  Promise.all(imgs.map(i=>i.decode?i.decode().catch(()=>{}):Promise.resolve())).then(()=>window.print());
}
function lblTone(it){return isP3K(it.kat)?'p3k':it.kondisi==='Rusak'?'rusak':it.kondisi==='Perlu kalibrasi'?'kal':it.kondisi==='Perlu perbaikan'?'perb':''}
const TONE_TXT={rusak:'RUSAK',kal:'KALIBRASI',perb:'PERBAIKAN'};
const codeH=k=>esc(k).replace(/\//g,'/<wbr>'); // boleh pecah baris setelah tanda /
function labelHTML(it){
  const tn=lblTone(it);
  const head=tn==='p3k'
    ?`<div class="h"><span class="hl"><img class="lg" src="${LOGO_W}" alt=""><span>KOTAK P3K</span></span><svg class="pk" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/></svg></div>`
    :`<div class="h"><span class="hl"><img class="lg" src="${tn?LOGO_W:LOGO}" alt=""><span>ASSET TAG${tn?' · '+TONE_TXT[tn]:''}</span></span><span>${esc(catName(it.kat))}</span></div>`;
  const eq=it.kat==='TEST'||it.kat==='TOOL';  // label hanya memuat detail: kode, jenis, ukuran (merk/S/N hanya alat)
  const mk=esc((eq?[[it.merk,it.tipe].filter(Boolean).join(' / '),it.ukuran]:[it.ukuran]).filter(Boolean).join(' · ')),sn=eq&&it.sn?' · S/N '+esc(it.sn):'';
  if(tn==='p3k'){ // label khusus kotak P3K: QR membuka halaman pencatatan pemakaian isi
    if(useQR())return head+`<div class="q"><div class="qr"></div><div class="qd"><div class="c">${codeH(it.kode)}</div><b>${esc(it.nama)}</b><span>Lokasi: ${esc(it.lokasi||'-')}</span><span>Scan: catat pemakaian isi</span><span>Reg: ${esc(it.tgl||'')}</span></div></div>`;
    return head+`<div class="c">${codeH(it.kode)}</div>\n  <div class="d"><b>${esc(it.nama)}</b><br>Lokasi: ${esc(it.lokasi||'-')}<br>Scan QR untuk catat pemakaian</div>`;
  }
  if(useQR())return head+`<div class="q"><div class="qr"></div><div class="qd"><div class="c">${codeH(it.kode)}</div><b>${esc(it.nama)}</b><span>${mk}${sn}</span><span>Lokasi: ${esc(it.lokasi||'-')}</span><span>Reg: ${esc(it.tgl||'')}</span></div></div>`;
  return head+`<div class="c">${codeH(it.kode)}</div>
  <div class="d"><b>${esc(it.nama)}</b><br>${mk}${sn}<br>Lokasi: ${esc(it.lokasi||'-')} · Reg: ${esc(it.tgl||'')}</div>`;
}
function drawCode(root,it){
  const kode=it.kode;
  if(useQR()){
    const box=root.querySelector('.qr');
    try{
      let q;
      try{q=qrcode(0,'M');q.addData(qrPayload(it));q.make()}
      catch(e){q=qrcode(0,'M');q.addData(kode);q.make()} // isi terlalu panjang -> kode saja
      box.innerHTML=q.createSvgTag(4,0);
      const s=box.querySelector('svg');
      if(!s.getAttribute('viewBox'))s.setAttribute('viewBox','0 0 '+parseFloat(s.getAttribute('width'))+' '+parseFloat(s.getAttribute('height')));
      s.removeAttribute('width');s.removeAttribute('height');
      s.setAttribute('preserveAspectRatio','xMidYMid meet');
    }catch(e){}
  }
}
/* ================= ukuran label ================= */
const LSS='kode-barang-size-v1';
const A4W=190,A4H=277; // area cetak A4 setelah margin 10 mm
function fitLabel(){ // perkecil preview agar muat di layar sempit (hasil cetak tidak terpengaruh)
  const L=$('label'),box=L.parentElement;
  L.style.zoom='';
  const avail=box.clientWidth-28,w=L.offsetWidth;
  if(avail>0&&w>avail)L.style.zoom=(avail/w).toFixed(3);
}
window.addEventListener('resize',fitLabel);
function applySize(save){
  let v=$('lblSize').value,w,h;
  if(v==='custom'){w=+$('lblW').value||60;h=+$('lblH').value||40}
  else{[w,h]=v.split('x').map(Number)}
  w=Math.min(150,Math.max(20,w));h=Math.min(100,Math.max(15,h));
  $('lblCustom').hidden=v!=='custom';
  const mode=w<45?'mini':(h<35||w<60?'cmp':'');
  const k=mode==='mini'?1:Math.min(1.6,Math.max(.7,Math.min(w/75,h/45)));
  let qr,cf;
  if(mode==='mini'){
    qr=Math.max(8,Math.min(w-2,h-2-4));
    cf=Math.min(8,(w-2)/9.6*2.835*.97);
  }else{
    qr=Math.max(8,mode==='cmp'?Math.min(h-4,w*.42):Math.min(h*.62,w*.4));
    cf=Math.min(10.5*k,Math.max(5,(w-6*k-qr-2.5*k)/9.6*2.835*.97));
  }
  const gx=w<60?3:5,gy=1;
  const cols=Math.max(1,Math.floor((A4W+gx)/(w+gx))),rows=Math.max(1,Math.floor((A4H+gy)/(h+gy)));
  PER_SHEET=cols*rows;
  const s=document.documentElement.style,f=n=>(+n.toFixed(2));
  s.setProperty('--lw',f(w)+'mm');s.setProperty('--lh',f(h)+'mm');s.setProperty('--k',f(k));
  s.setProperty('--qr',f(qr)+'mm');s.setProperty('--cf',f(cf)+'pt');
  s.setProperty('--cols',cols);s.setProperty('--gx',gx+'mm');s.setProperty('--gy',gy+'mm');
  document.documentElement.dataset.lsz=mode;
  $('lblDim').textContent=f(w)+' × '+f(h)+' mm';
  $('perSheet').textContent=PER_SHEET+' label / lembar A4';
  fitLabel();
  if(save){try{localStorage.setItem(LSS,JSON.stringify({v,w:$('lblW').value,h:$('lblH').value}))}catch(e){}}
}
function loadSize(){
  try{
    const o=JSON.parse(localStorage.getItem(LSS)||'null');
    if(o){if([...$('lblSize').options].some(x=>x.value===o.v))$('lblSize').value=o.v;if(o.w)$('lblW').value=o.w;if(o.h)$('lblH').value=o.h}
  }catch(e){}
  applySize(false);
}
$('lblSize').onchange=()=>applySize(true);
$('lblW').oninput=$('lblH').oninput=()=>applySize(true);

function label(it){
  const L=$('label');
  if(!it){L.className='lbl';L.innerHTML='<div class="empty" style="margin:auto;color:#666">Label muncul setelah barang disimpan</div>';return}
  L.className='lbl'+(lblTone(it)?' t-'+lblTone(it):'');
  L.innerHTML=labelHTML(it);
  drawCode(L,it);
  $('copies').value=Math.min(99,Math.max(1,it.qty||1));
}
let PER_SHEET=12; // diatur ulang oleh applySize()
function printBatch(list){ // list: [{it, n}]
  const total=list.reduce((a,x)=>a+x.n,0);
  if(!total)return;
  if(total>200&&!confirm('Akan mencetak '+total+' label. Lanjutkan?'))return;
  const pa=$('printArea');pa.innerHTML='';
  let sheet=null,count=0;
  list.forEach(({it,n})=>{for(let i=0;i<n;i++){
    if(count%PER_SHEET===0){sheet=document.createElement('div');sheet.className='lblsheet';pa.appendChild(sheet)}
    const d=document.createElement('div');d.className='lbl'+(lblTone(it)?' t-'+lblTone(it):'');d.innerHTML=labelHTML(it);sheet.appendChild(d);drawCode(d,it);count++;
  }});
  doPrint();
}
function printLabels(){
  if(!lastItem){msg('Simpan barang dulu atau pilih "Label" dari tabel.',1);return}
  printBatch([{it:lastItem,n:Math.min(99,Math.max(1,parseInt($('copies').value,10)||1))}]);
}
function printSelected(){
  const per=$('bulkN').value;
  const list=items.filter(i=>sel.has(i.kode)).sort((a,b)=>a.kode.localeCompare(b.kode))
    .map(it=>({it,n:per==='qty'?Math.min(99,Math.max(1,it.qty||1)):1}));
  if(!list.length){msg('Centang barang di tabel dulu.',1);return}
  printBatch(list);
}
function updateBulk(){
  $('bulkPrint').textContent='Cetak label terpilih ('+sel.size+')';
  $('bulkPinjam').textContent='Pinjam terpilih ('+sel.size+')';$('bulkPinjam').disabled=!sel.size;
  if($('dlgToolbox').open&&tbTab==='pinjam')tbRender();
  $('bulkPrint').disabled=!sel.size;
  $('bulkBox').classList.toggle('has',sel.size>0);
  $('selAll').checked=visible.length>0&&visible.every(k=>sel.has(k));
  $('selAllM').checked=$('selAll').checked;$('selAllMt').textContent='Pilih semua hasil ('+visible.length+')';
}
window.addEventListener('afterprint',()=>{$('printArea').innerHTML=''});

/* ================= simpan ke penyimpanan ================= */
async function commit(it){
  let saved=it;
  if(API){
    const exists=items.some(x=>x.kode===it.kode);
    saved=(await api({action:exists?'update':'create',item:it})).item; // kode baru dibuat oleh server
    const k=items.findIndex(x=>x.kode===saved.kode);
    if(k>=0)items[k]=saved;else items.push(saved);
  }else{
    if(it.isi)it.isi=it.isi.map(x=>x.id?x:Object.assign({id:uid()},x));
    const k=items.findIndex(x=>x.kode===it.kode);if(k>=0)items[k]=it;else items.push(it);persist();
  }
  lastItem=saved;
  render();
  return saved;
}

/* ================= tabel ================= */
function alerts(){
  const c={lewat:0,segera:0,telat:0,pinjam:0};
  tools().forEach(i=>{const k=kalState(i).k;if(k==='lewat')c.lewat++;if(k==='segera')c.segera++;if(i.pinjam){c.pinjam++;if(pinjamLate(i))c.telat++}});
  const defs=[['lewat','er','Kalibrasi lewat'],['segera','wr','Kalibrasi ≤ '+SOON+' hari'],['telat','er','Telat kembali'],['pinjam','','Sedang dipinjam']];
  $('alerts').innerHTML=defs.filter(d=>c[d[0]]).map(d=>`<button type="button" class="chip ${d[1]}" data-s="${d[0]}">${d[2]}: <b>${c[d[0]]}</b></button>`).join('');
}
$('alerts').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;$('fstat').value=$('fstat').value===b.dataset.s?'':b.dataset.s;render()};

const SUMDEF={
  baik:['Barang kondisi Baik',i=>i.kondisi==='Baik'],
  kal:['Barang perlu kalibrasi',i=>i.kondisi==='Perlu kalibrasi'],
  perb:['Barang perlu perbaikan',i=>i.kondisi==='Perlu perbaikan'],
  rusak:['Barang rusak',i=>i.kondisi==='Rusak'],
  pinjam:['Barang sedang dipinjam',i=>!!i.pinjam],
  tsd:['Barang tersedia',i=>!i.pinjam]
};
function showList(key){
  const d=SUMDEF[key];if(!d)return;
  const list=tools().filter(d[1]).sort((a,b)=>a.kode.localeCompare(b.kode));
  $('lsTitle').textContent=d[0]+' ('+list.length+')';
  $('lsBody').innerHTML=list.length?list.map(i=>{
    const sub=[i.lokasi&&'Lokasi: '+i.lokasi,i.pinjam&&'Dipinjam: '+i.pinjam.oleh].filter(Boolean).join(' · ');
    return `<button type="button" class="lsitem" data-k="${esc(i.kode)}"><code>${esc(i.kode)}</code><b>${esc(i.nama)}</b>${sub?`<small>${esc(sub)}</small>`:''}</button>`;
  }).join(''):'<div class="lsempty">Tidak ada barang.</div>';
  if(!$('dlgList').open)$('dlgList').showModal();
}
$('sum').onclick=e=>{const b=e.target.closest('.sc');if(b)showList(b.dataset.f)};
$('lsBody').onclick=e=>{const b=e.target.closest('.lsitem');if(!b)return;$('dlgList').close();showDetail(b.dataset.k)};
function summary(){
  const c={Baik:0,'Perlu kalibrasi':0,'Perlu perbaikan':0,Rusak:0,pinjam:0};
  tools().forEach(i=>{if(c[i.kondisi]!==undefined)c[i.kondisi]++;if(i.pinjam)c.pinjam++});
  $('sBaik').textContent=c.Baik;$('sKal').textContent=c['Perlu kalibrasi'];
  $('sPerb').textContent=c['Perlu perbaikan'];$('sRusak').textContent=c.Rusak;
  $('sPinjam').textContent=c.pinjam;$('sTsd').textContent=tools().length-c.pinjam;
  $('sumTot').textContent='Total '+tools().length+' barang';
}
const kondCls=k=>k==='Baik'?'ok':k==='Rusak'?'er':k==='Perlu kalibrasi'?'or':'wr';
const isMob=()=>window.matchMedia('(max-width:700px)').matches;
const PAGE=()=>isMob()?15:50;
let shownN=0,lastSig=null;const expanded=new Set();
function render(){
  drawTabs();
  const q=$('cari').value.toLowerCase().trim(),f=fk,st=$('fstat').value;
  const list=tools().filter(i=>(!f||i.kat===f)&&statusMatch(i,st)&&
      (!q||[i.kode,i.kodeLama,i.nama,i.ukuran,i.sn,i.lokasi,i.merk,i.tipe,i.pinjam&&i.pinjam.oleh,i.pinjam&&i.pinjam.proyek].join(' ').toLowerCase().includes(q)))
    .sort((a,b)=>b.kode.localeCompare(a.kode));
  const sig=q+'|'+f+'|'+st;if(sig!==lastSig){lastSig=sig;shownN=0}
  const lim=Math.max(shownN,PAGE()),part=list.slice(0,lim),rest=list.length-part.length;
  const known=new Set(items.map(i=>i.kode));sel.forEach(k=>{if(!known.has(k))sel.delete(k)});
  visible=list.map(i=>i.kode);
  $('rows').innerHTML=part.map(i=>{
    const ks=kalState(i),loan=canLoan(i.kat),cons=isCons(i);
    const kal=ks.k?`<span class="bdg ${ks.c}">${esc(ks.t)}</span> <small>${esc(fmtID(i.kalNext))}</small>`:'<small>-</small>';
    const pj=loan?(i.pinjam
      ?`<span class="bdg ${pinjamLate(i)?'er':'wr'}">${pinjamLate(i)?'Telat kembali':'Dipinjam'}</span> <small>${esc(i.pinjam.oleh)}</small>`
      :'<span class="plain">Tersedia</span>')
      :cons?`<b>${i.stok}</b> ${esc(i.satuan||'')} ${isiBadges({stok:i.stok,min:i.min})}`:'<span class="plain">-</span>';
    const sub=esc([[i.merk,i.tipe].filter(Boolean).join(' / '),i.ukuran].filter(Boolean).join(' · '));
    const hasHist=loan&&(i.pinjam||(i.riwayat&&i.riwayat.length));
    const k=esc(i.kode);
    const kc=i.kondisi==='Rusak'?' k-rusak':i.kondisi==='Perlu kalibrasi'?' k-kal':i.kondisi==='Perlu perbaikan'?' k-perb':'';
    const kon=i.kondisi==='Baik'?'<span class="plain">Baik</span>':`<span class="bdg ${kondCls(i.kondisi)}">${esc(i.kondisi)}</span>`;
    const mt=esc([i.merk,i.tipe].filter(Boolean).join(' / '));
    const cbl=[]; // lencana ringkas untuk baris di HP (maks. 2, yang paling penting dulu)
    if(i.pinjam)cbl.push([pinjamLate(i)?3:1,`<span class="bdg ${pinjamLate(i)?'er':'wr'}">${pinjamLate(i)?'Telat':'Dipinjam'}</span>`]);
    if(i.kondisi==='Rusak')cbl.push([3,'<span class="bdg er">Rusak</span>']);
    else if(i.kondisi==='Perlu perbaikan'||i.kondisi==='Perlu kalibrasi')cbl.push([2,`<span class="bdg ${kondCls(i.kondisi)}">${esc(i.kondisi)}</span>`]);
    if(ks.k==='lewat')cbl.push([3,`<span class="bdg ${ks.c}">Kal. lewat</span>`]);else if(ks.k==='segera')cbl.push([1,`<span class="bdg ${ks.c}">Kal. segera</span>`]);
    if(cons){const sx=isiState({stok:i.stok,min:i.min});if(sx.out)cbl.push([3,'<span class="bdg er">Habis</span>']);else if(sx.low)cbl.push([2,'<span class="bdg wr">Menipis</span>'])}
    cbl.sort((x,y)=>y[0]-x[0]);
    const cb=cbl.slice(0,2).map(x=>x[1]).join('')+(cbl.length>2?`<span class="bdg">+${cbl.length-2}</span>`:'');
    const th1=fotoImg(i,'thm',96),th2=fotoImg(i,'thm dk',96); // thumbnail: kolom sendiri di HP, di samping nama di desktop
    const ib=(at,cls,tt,ic,tx)=>`<button class="btn ${cls} ib" ${at}="${k}" title="${tt}" aria-label="${tt}"><svg viewBox="0 0 24 24">${ic}</svg><span>${tx}</span></button>`;
    const IC={p:'<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/>',
      e:'<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
      b:'<path d="M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4"/>',
      k:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
      r:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      f:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
      d:'<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
      s:'<path d="M3 3v18h18"/><path d="m7 14 4-4 4 4 5-6"/>'};
    return `<tr class="${lastItem&&lastItem.kode===i.kode?'sel':''}${expanded.has(i.kode)?' open':''}${kc}" data-row="${k}"><td><input type="checkbox" class="selr" data-k="${k}"${sel.has(i.kode)?' checked':''} aria-label="Pilih ${k}"></td><td class="th">${th1}</td><td class="code" data-label="Kode"><a href="#${k}" title="Lihat detail">${k}</a><small class="dsub">${esc(catName(i.kat))}</small></td><td class="mo" data-label="Klasifikasi">${esc(catName(i.kat))}</td><td data-label="Nama" class="nm">${th2}${esc(i.nama)}${sub?`<small class="dsub">${sub}</small>`:''}</td><td class="cb">${cb}</td><td class="mo" data-label="Merk / Tipe">${mt}</td><td data-label="S/N" class="sn c-sn">${esc(i.sn)}</td><td data-label="Lokasi">${esc(i.lokasi)}</td><td data-label="Kondisi">${kon}</td><td data-label="Kalibrasi" class="c-kal">${kal}</td><td data-label="${cons?'Stok':'Status'}" class="c-st">${pj}</td><td class="mo" data-label="Tgl">${esc(i.tgl)}</td>
    <td class="aksi">${ib('data-p','sec','Cetak label',IC.p,'Label')}${ib('data-e','sec','Edit',IC.e,'Edit')}${loan?(i.pinjam?ib('data-k','sec','Kembalikan',IC.k,'Kembalikan'):ib('data-b','sec','Pinjamkan',IC.b,'Pinjam')):''}${cons?ib('data-s','sec','Catat pemakaian / isi ulang stok',IC.s,'Stok'):''}${loan&&i.pinjam?ib('data-j','sec','Cetak form peminjaman',IC.f,'Form'):''}${hasHist?ib('data-r','sec','Riwayat',IC.r,'Riwayat'):''}${ib('data-d','dg','Hapus',IC.d,'Hapus')}</td></tr>`;
  }).join('');
  $('empty').hidden=list.length>0;
  $('moreWrap').hidden=rest<=0;
  $('more').textContent='Tampilkan lebih banyak ('+rest+' lagi)';
  $('empty').textContent=tools().length?'Tidak ada barang yang cocok dengan filter.':'Belum ada data.';
  if(!$('stat').dataset.lock)$('stat').textContent=tools().length+' barang tersimpan'+(col?'':' (lokal browser)');
  alerts();
  summary();
  updateBulk();
  renderP3k();
  renderRH();
  updateQF();
  uiRefresh();
  showNext();
}
$('rows').onclick=async e=>{
  const b=e.target.closest('button');if(!b)return;
  const {p,e:ed,b:bw,k:kb,r,d,j,s:st}=b.dataset;
  if(j)printLoanForm(j);
  if(st)showDetail(st);
  if(p){lastItem=items.find(i=>i.kode===p);label(lastItem);render();go('label')}
  if(ed)startEdit(ed);
  if(bw)openPinjam(bw);
  if(kb)openKembali(kb);
  if(r)showRiwayat(r);
  if(d){
    const it=items.find(i=>i.kode===d);
    const extra=it&&it.pinjam?'\nBarang ini sedang tercatat dipinjam oleh '+it.pinjam.oleh+'.':'';
    if(!confirm('Hapus '+d+' dari database?'+extra))return;
    try{
      if(API)await api({action:'delete',kode:d});
      items=items.filter(i=>i.kode!==d);if(!API)persist();render();
      if(editing===d)endEdit(true);
      if(lastItem&&lastItem.kode===d){lastItem=null;label(null)}
      msg('Dihapus: '+d);
    }catch(err){msg('Gagal menghapus: '+(err&&err.message||'periksa koneksi'),1)}
  }
};

/* ================= form / edit ================= */
const KALF=['kalLast','kalInt','kalNext','kalNo'];
function clearForm(){
  ['nama','ukuran','merk','tipe','sn','lok','pic','ket','mtrMin',...KALF].forEach(k=>$(k).value='');
  $('mtrCons').checked=false;$('mtrStok').value=0;$('mtrSat').value='pcs';
  $('qty').value=1;$('kon').value='Baik';$('tgl').value=today();$('kalBox').open=false;
  edP3k&&edP3k.clear();
  ffReset();
}
function startEdit(kode){
  const it=items.find(i=>i.kode===kode);if(!it)return;
  editing=kode;cat=it.kat;
  $('nama').value=it.nama||'';$('ukuran').value=it.ukuran||'';
  $('mtrCons').checked=!!it.consumable;$('mtrStok').value=it.stok??0;$('mtrMin').value=it.min||'';$('mtrSat').value=it.satuan||'pcs';$('merk').value=it.merk||'';$('tipe').value=it.tipe||'';$('sn').value=it.sn||'';
  $('qty').value=it.qty||1;$('lok').value=it.lokasi||'';$('kon').value=KONDISI.includes(it.kondisi)?it.kondisi:'Baik';
  $('pic').value=it.pic||'';$('tgl').value=it.tgl||today();$('ket').value=it.ket||'';
  $('kalLast').value=it.kalLast||'';$('kalInt').value=it.kalInt||'';$('kalNext').value=it.kalNext||'';$('kalNo').value=it.kalNo||'';
  $('kalBox').open=!!(it.kalLast||it.kalNext||it.kalNo||it.kalInt);
  ffReset();
  $('simpan').textContent='Simpan perubahan';$('editkode').textContent=kode;$('editbar').hidden=false;
  drawCats();showNext();msg('');
  openForm();
}
function endEdit(clear){
  editing=null;ffReset();$('simpan').textContent='Simpan & buat label';$('editbar').hidden=true;
  if(clear)clearForm();
  drawCats();showNext();
}
$('batal').onclick=()=>{endEdit(true);msg('')};
$('reset').onclick=()=>{endEdit(true);msg('')};

// jadwal kalibrasi berikutnya otomatis = terakhir + interval
function autoNext(){
  const n=addMonths($('kalLast').value,parseInt($('kalInt').value,10));
  if(n)$('kalNext').value=n;
}
$('kalLast').onchange=autoNext;$('kalInt').oninput=autoNext;

$('simpan').onclick=async()=>{
  const keep=saveKeep;saveKeep=false;
  const nama=$('nama').value.trim();
  if(!nama){msg(isP3K(cat)?'Nama kotak P3K wajib diisi (kolom paling atas).':'Jenis barang wajib diisi.',1);$('nama').focus();return}
  const p3k=isP3K(cat);
  let isi=null;
  if(p3k&&!editing){ // kotak baru: isi dibaca dari kotak teks (bisa banyak sekaligus)
    const r=parseIsi($('p3kText').value);
    if(r.errs.length){msg(r.errs[0]+(r.errs.length>1?' (+'+(r.errs.length-1)+' kesalahan lain)':''),1);$('p3kText').focus();return}
    isi=r.rows;
  }
  const kalLast=hasKal(cat)?$('kalLast').value:'',kalNext=hasKal(cat)?$('kalNext').value:'';
  if(kalLast&&kalNext&&kalNext<kalLast){msg('Jadwal kalibrasi berikutnya tidak boleh lebih awal dari kalibrasi terakhir.',1);$('kalBox').open=true;return}
  const sn=(cat==='TEST'||cat==='TOOL')?$('sn').value.trim():'';
  if(sn&&items.some(i=>i.kode!==editing&&(i.sn||'').toLowerCase()===sn.toLowerCase())&&
     !confirm('S/N "'+sn+'" sudah terdaftar pada barang lain. Tetap simpan?'))return;
  const tgl=$('tgl').value||today();
  const old=editing?items.find(i=>i.kode===editing):null;
  const kode=editing||genCode(cat,tgl);
  // old di-spread dulu supaya data pinjam & riwayat tidak hilang saat edit
  const it=Object.assign({},old||{},{kode,kat:cat,katNama:catName(cat),nama,merk:$('merk').value.trim(),tipe:$('tipe').value.trim(),sn,
    qty:Math.max(1,parseInt($('qty').value,10)||1),lokasi:$('lok').value.trim(),kondisi:$('kon').value,pic:$('pic').value.trim(),tgl,
    ket:$('ket').value.trim(),kalLast,kalInt:parseInt($('kalInt').value,10)||'',kalNext,kalNo:$('kalNo').value.trim(),
    dibuat:old?.dibuat||Date.now()});
  const eq=cat==='TEST'||cat==='TOOL';
  it.ukuran=p3k?'':$('ukuran').value.trim();
  if(!eq)Object.assign(it,{merk:'',tipe:'',sn:''});
  if(!hasKal(cat))Object.assign(it,{kalLast:'',kalInt:'',kalNext:'',kalNo:''});
  if(cat==='INVT')it.pic='';
  if(!canLoan(cat)){delete it.pinjam;delete it.riwayat}
  if(cat==='MTR'&&$('mtrCons').checked){
    Object.assign(it,{consumable:true,qty:1,satuan:$('mtrSat').value.trim()||'pcs',min:Math.max(0,parseInt($('mtrMin').value,10)||0)});
    if(!(old&&old.consumable))it.stok=Math.max(0,parseInt($('mtrStok').value,10)||0); // stok barang lama hanya berubah lewat Catat pemakaian / Isi ulang / Koreksi
  }else{delete it.consumable;delete it.stok;delete it.min;delete it.satuan}
  if(p3k){Object.assign(it,{ukuran:'',merk:'',tipe:'',sn:'',qty:1,kondisi:'Baik',kalLast:'',kalInt:'',kalNext:'',kalNo:''});delete it.consumable;if(isi)it.isi=isi}
  if(editing)it.diubah=Date.now();
  $('simpan').disabled=true;
  try{
    const saved=await commit(it);
    const wasEdit=!!editing;
    let fnote='';
    if(!p3k&&(ffNew||ffDel)){ // foto: unggah / hapus setelah data barang tersimpan
      try{if(ffNew)await fotoSave(saved.kode,ffNew);else await fotoDelete(saved.kode)}
      catch(err){fnote=' · foto belum tersimpan ('+(err&&err.message||'periksa koneksi')+'), tambahkan lagi dari detail barang'}
    }
    lastItem=saved;
    if(wasEdit)endEdit(true);
    else{['nama','ukuran','merk','tipe','sn','ket','kalLast','kalNext','kalNo','mtrMin'].forEach(k=>$(k).value='');$('mtrStok').value=0;$('mtrCons').checked=false;$('qty').value=1;edP3k&&edP3k.clear();ffReset();applyMode()}
    label(saved);render();
    msg((wasEdit?'Diperbarui: ':'Tersimpan: ')+saved.kode+(p3k&&!wasEdit?' · '+(saved.isi||[]).length+' jenis isi':'')+fnote,!!fnote);
    if(keep&&!wasEdit){toast('Tersimpan: '+saved.kode+' · isi barang berikutnya');try{$('nama').focus()}catch(e){}}
    else{closeForm();toast((wasEdit?'Diperbarui: ':'Tersimpan: ')+saved.kode+fnote,!!fnote,wasEdit?null:{t:'Cetak label',f:()=>{lastItem=saved;label(saved);go('label')}})}
  }catch(err){msg('Gagal menyimpan: '+(err&&err.message||'hak akses tidak cukup'),1)}
  finally{$('simpan').disabled=false}
};

/* ================= pinjam / kembali / riwayat ================= */
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());

const addDays=(d0,n)=>{const d=new Date(d0+'T00:00:00');d.setDate(d.getDate()+n);return fmt(d)};
const diffDays=(a,b)=>Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/864e5);
const QUICK=[['Hari ini',0],['Besok',1],['3 hari',3],['1 minggu',7],['2 minggu',14],['1 bulan',30],['Tanpa batas',-1]];
function topCounts(fn){const m=new Map();items.forEach(i=>fn(i).forEach(v=>{v=String(v||'').trim();if(v)m.set(v,(m.get(v)||0)+1)}));return[...m.entries()].sort((a,b)=>b[1]-a[1]).map(e=>e[0])}
function pjDur(){
  const tgl=$('pjTgl').value||today(),ren=$('pjRen').value,el=$('pjDur');
  el.classList.remove('bad');
  document.querySelectorAll('#pjQuick .qc').forEach(b=>{const d=+b.dataset.d;b.classList.toggle('on',d<0?!ren:ren===addDays(tgl,d))});
  if(!ren){el.innerHTML='Tanpa batas waktu — tidak akan ditandai <b>telat</b>.';return}
  const n=diffDays(tgl,ren);
  if(n<0){el.classList.add('bad');el.textContent='Rencana kembali lebih awal dari tanggal pinjam.';return}
  el.innerHTML='Durasi pinjam: <b>'+(n===0?'hari ini juga':n+' hari')+'</b> · kembali '+esc(fmtID(ren));
}
$('pjQuick').onclick=e=>{const b=e.target.closest('.qc');if(!b)return;const d=+b.dataset.d;$('pjRen').value=d<0?'':addDays($('pjTgl').value||today(),d);pjDur()};
$('pjRecent').onclick=e=>{const b=e.target.closest('.qc');if(!b)return;$('pjOleh').value=b.dataset.n;$('pjProyek').focus()};
$('pjTgl').oninput=$('pjRen').oninput=pjDur;
/* ================= scan QR (kamera) ================= */
const SCAN_RE=/\d{4,}\/[A-Z0-9]{2,4}-EEI\/[IVX]{1,4}\/\d{4}|[A-Z0-9]{2,6}-[A-Z0-9]{2,4}-\d{2}-\d{3,}/;
function scanKode(text){ // teks QR / ketikan -> kode barang (kode lama otomatis dipetakan ke kode baru)
  let t=String(text||'');try{t=decodeURIComponent(t)}catch(e){}
  const up=t.toUpperCase().trim(),m=SCAN_RE.exec(up);
  if(!m)return shortKode(up);
  const it=findItem(m[0]);return it?it.kode:m[0];
}
// ketikan singkat: "0001/TEST", "TEST 1", "TEST-0001", "0001 TOOL", "1/test/2026" -> kode lengkap (bila ada beberapa tahun, pakai yang terbaru)
function shortKode(up){
  let n,k,y;
  let m=/^(\d{1,4})\s*[\/\-\s]\s*([A-Z0-9]{2,4})(?:-EEI)?(?:[\/\s-]+(?:[IVX]{1,4}))?(?:[\/\s-]+(\d{4}))?$/.exec(up);
  if(m){n=+m[1];k=m[2];y=m[3]}
  else if((m=/^([A-Z]{2,4})(?:-EEI)?\s*[\/\-\s]?\s*(\d{1,4})$/.exec(up))){k=m[1];n=+m[2]}
  else return '';
  const c=items.filter(i=>i.kat===k&&(parseInt(i.kode,10)===n)&&(!y||i.kode.endsWith('/'+y)))
    .sort((a,b)=>b.kode.slice(-4).localeCompare(a.kode.slice(-4)));
  return c.length?c[0].kode:'';
}
let scanStream=null,scanTimer=0,scanBusy=false,scanDet=null,scanTrack=null,torchOn=false,scanBadAt=0,scanMode='detail',scanLastKode='',scanLastAt=0;
const scCv=document.createElement('canvas'),scCx=scCv.getContext('2d',{willReadFrequently:true});
const JSQR_SRC=['jsQR.min.js', // salinan lokal (opsional, paling andal: taruh di folder yang sama dengan index.html)
  'https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js',
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js',
  'https://unpkg.com/jsqr@1.4.0/dist/jsQR.js'];
let jsqrP=null;
function loadJsQR(){ // coba beberapa sumber berurutan sampai salah satunya berhasil
  if(window.jsQR)return Promise.resolve();
  if(jsqrP)return jsqrP;
  jsqrP=(async()=>{
    for(const src of JSQR_SRC){
      try{
        await new Promise((ok,no)=>{const el=document.createElement('script');el.src=src;el.onload=ok;el.onerror=()=>{el.remove();no()};document.head.appendChild(el)});
        if(window.jsQR)return;
      }catch(e){}
    }
    throw new Error('Pemindai gagal dimuat (periksa koneksi internet). Pakai tombol Foto QR atau ketik kode manual di bawah.');
  })();
  jsqrP.catch(()=>{jsqrP=null}); // percobaan berikutnya mulai dari awal
  return jsqrP;
}
function stopScan(){
  clearTimeout(scanTimer);scanBusy=false;torchOn=false;scanDet=null;scanTrack=null;
  if(scanStream){scanStream.getTracks().forEach(t=>t.stop());scanStream=null}
  $('scVideo').srcObject=null;
}
// kembalikan true bila kode ditemukan & detail dibuka
function handleScan(text){
  const kode=scanKode(text);
  if(!kode){
    if(Date.now()-scanBadAt>1500){scanBadAt=Date.now();$('scErr').textContent='QR ini bukan label barang.'}
    return false;
  }
  if(scanMode==='cart'){ // toolbox pinjam: kamera tetap menyala, tiap alat masuk daftar
    const now=Date.now();
    if(kode===scanLastKode&&now-scanLastAt<2500)return false;
    scanLastKode=kode;scanLastAt=now;tbScanHit(kode);return false;
  }
  if(scanMode==='opname'){ // mode stok opname: kamera tetap menyala, tiap barang dicatat
    const now=Date.now();
    if(kode===scanLastKode&&now-scanLastAt<2500)return false;
    scanLastKode=kode;scanLastAt=now;
    const r=opMark(kode);opFeedback(r);
    try{navigator.vibrate&&navigator.vibrate(r.s==='ok'?60:[40,60,40])}catch(e){}
    return false;
  }
  const it=items.find(i=>i.kode===kode);
  if(!it){
    if(Date.now()-scanBadAt>1500){scanBadAt=Date.now();$('scErr').textContent='Kode '+kode+' tidak terdaftar di database.'}
    return false;
  }
  try{navigator.vibrate&&navigator.vibrate(60)}catch(e){}
  stopScan();$('dlgScan').close();
  showDetail(kode);
  return true;
}
let scanN=0;
// jsQR: frame penuh (maks 960 px) dan potongan tengah (QR lebih besar) bergantian
function jsqrFrame(v){
  // tiga tampilan bergantian: frame penuh, potongan tengah 70%, potongan tengah 45% (QR kecil/padat jadi lebih besar di piksel)
  const vw=v.videoWidth,vh=v.videoHeight,m=Math.min(vw,vh),step=scanN++%3;
  let sx=0,sy=0,sw=vw,sh=vh,tw=Math.min(1280,vw);
  if(step>0){const q=Math.round(m*(step===1?.7:.45));sx=Math.round((vw-q)/2);sy=Math.round((vh-q)/2);sw=sh=q;tw=Math.min(step===1?1000:800,q)}
  const th=Math.round(tw*sh/sw);
  scCv.width=tw;scCv.height=th;scCx.drawImage(v,sx,sy,sw,sh,0,0,tw,th);
  const d=scCx.getImageData(0,0,tw,th).data;
  let r=jsQR(d,tw,th,{inversionAttempts:'dontInvert'});
  if(!r&&step===0)r=jsQR(d,tw,th,{inversionAttempts:'onlyInvert'}); // label gelap / layar
  return r?r.data:'';
}
function prepScan(){
  scanDet=null;
  return (async()=>{
    if('BarcodeDetector' in window){
      try{const f=await BarcodeDetector.getSupportedFormats();if(f.includes('qr_code')){scanDet=new BarcodeDetector({formats:['qr_code']});return}}catch(e){}
    }
    await loadJsQR();
  })();
}
async function scanTick(){
  if(!scanStream)return;
  const v=$('scVideo');
  if(!v.paused&&v.readyState>=2&&v.videoWidth&&!scanBusy){
    scanBusy=true;
    try{
      let text='';
      if(scanDet){const r=await scanDet.detect(v);if(r.length)text=r[0].rawValue}
      else if(window.jsQR)text=jsqrFrame(v);
      if(text&&handleScan(text))return;
    }catch(e){}
    scanBusy=false;
  }
  scanTimer=setTimeout(scanTick,90);
}
async function openScan(mode){
  scanMode=mode==='opname'||mode==='cart'?mode:'detail';scanLastKode='';
  $('scTitle').textContent=scanMode==='opname'?'Scan untuk opname':scanMode==='cart'?'Scan barang yang dipinjam':'Scan QR label';
  $('scSub').textContent=scanMode==='opname'?'Scan tiap barang satu per satu. Kamera tetap menyala.':scanMode==='cart'?'Scan tiap alat satu per satu, lalu tutup kamera. Kamera tetap menyala.':'Arahkan kamera ke QR pada label barang';
  $('scInfo').hidden=true;$('scTap').hidden=true;
  $('scErr').textContent='';$('scManual').value='';$('scTorch').hidden=true;
  if(!$('dlgScan').open)$('dlgScan').showModal();
  const ready=prepScan();ready.catch(()=>{}); // muat pemindai sambil menunggu izin kamera
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
    $('scErr').textContent='Kamera tidak tersedia di browser ini. Jika dibuka lewat WhatsApp/Instagram, buka tautannya di Safari atau Chrome. Atau pakai tombol Foto QR / ketik kode manual.';return;
  }
  try{
    scanStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
  }catch(e){
    const n=e&&e.name;
    $('scErr').textContent=n==='NotAllowedError'||n==='SecurityError'
      ?'Izin kamera ditolak. Aktifkan izin kamera untuk situs ini di pengaturan browser (iPhone: Pengaturan > Safari > Kamera), atau pakai tombol Foto QR.'
      :n==='NotReadableError'?'Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu lalu coba lagi, atau pakai tombol Foto QR.'
      :'Kamera tidak bisa dibuka'+(n?' ('+n+')':'')+'. Pakai tombol Foto QR atau ketik kode manual.';
    return;
  }
  if(!$('dlgScan').open){stopScan();return} // dialog ditutup saat menunggu izin
  const v=$('scVideo');
  v.muted=true;v.setAttribute('playsinline','');v.srcObject=scanStream;
  // iOS bisa menolak/menahan play() otomatis (mode hemat daya) -> jangan ditunggu, sediakan tombol ketuk
  try{const pr=v.play();if(pr&&pr.catch)pr.catch(()=>{$('scTap').hidden=false})}catch(e){$('scTap').hidden=false}
  setTimeout(()=>{if(scanStream&&(v.paused||v.readyState<2))$('scTap').hidden=false},1200);
  scanTrack=scanStream.getVideoTracks()[0];
  try{const caps=scanTrack.getCapabilities?scanTrack.getCapabilities():{};$('scTorch').hidden=!caps.torch}catch(e){}
  try{await ready}catch(e){$('scErr').textContent=e.message;return}
  if(!$('dlgScan').open||!scanStream)return;
  scanTick();
}
$('scVideo').addEventListener('playing',()=>{$('scTap').hidden=true});
$('scTap').onclick=()=>{const v=$('scVideo');v.muted=true;const pr=v.play();if(pr&&pr.catch)pr.catch(()=>{});$('scTap').hidden=true};
// kembali dari aplikasi lain / layar mati: kamera berhenti sendiri -> nyalakan lagi
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(scanStream&&$('dlgScan').open)stopScan();return}
  if($('dlgScan').open&&!scanStream)openScan(scanMode);
});
// cadangan: ambil foto QR dengan kamera bawaan, lalu dibaca
function readPhoto(file){
  return new Promise((ok,no)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{URL.revokeObjectURL(url);ok(img)};
    img.onerror=()=>{URL.revokeObjectURL(url);no(new Error('Foto tidak bisa dibaca.'))};
    img.src=url;
  });
}
function decodeImage(img){
  const W=img.naturalWidth,H=img.naturalHeight,scale=Math.min(1,1600/Math.max(W,H));
  const tries=[[0,0,W,H],[.15,.15,.7,.7],[.25,.25,.5,.5]];
  for(const [fx,fy,fw,fh] of tries){
    const sx=Math.round(W*fx),sy=Math.round(H*fy),sw=Math.round(W*(fw)),sh=Math.round(H*(fh));
    const tw=Math.max(1,Math.round(sw*scale)),th=Math.max(1,Math.round(sh*scale));
    scCv.width=tw;scCv.height=th;scCx.drawImage(img,sx,sy,sw,sh,0,0,tw,th);
    const r=jsQR(scCx.getImageData(0,0,tw,th).data,tw,th,{inversionAttempts:'attemptBoth'});
    if(r&&r.data)return r.data;
  }
  return '';
}
$('scPhoto').onclick=()=>$('scFile').click();
$('scFile').onchange=async e=>{
  const f=e.target.files&&e.target.files[0];e.target.value='';
  if(!f)return;
  $('scErr').textContent='Membaca foto…';
  try{
    await loadJsQR();
    const text=decodeImage(await readPhoto(f));
    if(!text){$('scErr').textContent='QR tidak terbaca di foto. Dekatkan kamera, pastikan QR terang dan tidak buram, lalu coba lagi.';return}
    $('scErr').textContent='';
    handleScan(text);
  }catch(err){$('scErr').textContent=err&&err.message||'Foto gagal dibaca.'}
};
// siapkan pemindai cadangan di latar belakang (browser tanpa BarcodeDetector, mis. Safari iPhone)
if(!('BarcodeDetector' in window))window.addEventListener('load',()=>setTimeout(()=>loadJsQR().catch(()=>{}),2500));
$('scanBtn').onclick=$('scanFab').onclick=openScan;
$('dlgScan').addEventListener('close',()=>{stopScan();scanMode='detail';scanLastKode='';if(op&&$('dlgOpname').open)opRender()});
$('scForm').onsubmit=e=>{
  e.preventDefault();
  const val=$('scManual').value.trim();
  if(!val){$('scErr').textContent='Ketik kode barang dulu.';return}
  const ok=handleScan(val);
  if(scanMode==='opname'||scanMode==='cart'){$('scManual').value='';return}
  if(!ok&&!$('scErr').textContent)$('scErr').textContent='Kode tidak dikenali.';
};
$('scTorch').onclick=async()=>{
  if(!scanTrack)return;
  try{torchOn=!torchOn;await scanTrack.applyConstraints({advanced:[{torch:torchOn}]});$('scTorch').textContent=torchOn?'Matikan senter':'Senter'}
  catch(e){torchOn=false}
};

/* ================= stok opname ================= */
const OPK='kode-barang-opname-v1';
let op=null;
const nz=s=>String(s||'').trim().toLowerCase();
const opSave=()=>{try{localStorage.setItem(OPK,JSON.stringify(op))}catch(e){}};
const opLoad=()=>{try{return JSON.parse(localStorage.getItem(OPK)||'null')}catch(e){return null}};
const fmtDT=ms=>new Date(ms).toLocaleString('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const fmtHM=ms=>new Date(ms).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
function opInScope(it){const s=op.scope;return s.type==='lokasi'?nz(it.lokasi)===s.value:s.type==='kat'?it.kat===s.value:true}
function opLists(){
  const exp=items.filter(opInScope);
  return{exp,
    found:exp.filter(i=>op.found[i.kode]),
    borrowed:exp.filter(i=>!op.found[i.kode]&&i.pinjam),
    missing:exp.filter(i=>!op.found[i.kode]&&!i.pinjam),
    extra:Object.keys(op.extra).map(k=>items.find(i=>i.kode===k)).filter(Boolean)};
}
const opView=v=>['opSetup','opRun','opReport'].forEach(id=>$(id).hidden=id!==v);
function opMark(kode){
  const it=items.find(i=>i.kode===kode);
  if(!it)return{s:'unknown',kode};
  if(op.found[kode]||op.extra[kode])return{s:'dup',it};
  if(opInScope(it)){op.found[kode]=Date.now();opSave();return{s:'ok',it}}
  op.extra[kode]=Date.now();opSave();return{s:'extra',it};
}
function opFeedback(r){
  const L=opLists(),done=L.found.length+L.borrowed.length;
  const nm=r.it?r.it.kode+' · '+r.it.nama:r.kode;
  let t,c='ok';
  if(r.s==='ok')t='✓ '+nm;
  else if(r.s==='dup'){t='Sudah dicatat: '+nm;c='mu'}
  else if(r.s==='extra'){t='⚠ '+nm+' — di luar lingkup opname (tercatat di: '+(r.it.lokasi||'tanpa lokasi')+')';c='warn'}
  else{t='Kode '+r.kode+' tidak terdaftar.';c='warn'}
  const txt=t+'  ·  '+done+' / '+L.exp.length;
  const a=$('scInfo');a.className='scinfo '+c;a.textContent=txt;a.hidden=false;
  const b=$('opInfo');b.className='opinfo '+c;b.textContent=txt;b.hidden=false;
  $('scErr').textContent='';
  if($('dlgOpname').open)opRender();
}
function opFillVal(){
  const t=$('opType').value;
  $('opValWrap').hidden=t==='all';
  if(t==='lokasi'){
    const m=new Map();
    items.forEach(i=>{const k=nz(i.lokasi),e=m.get(k)||{n:(i.lokasi||'').trim()||'(tanpa lokasi)',c:0};e.c++;m.set(k,e)});
    $('opValLbl').textContent='Lokasi simpan';
    $('opVal').innerHTML=[...m.entries()].sort((a,b)=>a[1].n.localeCompare(b[1].n)).map(([k,e])=>`<option value="${esc(k)}">${esc(e.n)} (${e.c})</option>`).join('');
  }else if(t==='kat'){
    $('opValLbl').textContent='Klasifikasi';
    $('opVal').innerHTML=Object.entries(CATS).map(([k,v])=>`<option value="${esc(k)}">${esc(v.n)} (${items.filter(i=>i.kat===k).length})</option>`).join('');
  }
  opCountHint();
}
function opCountHint(){
  const t=$('opType').value,v=$('opVal').value;
  const n=t==='all'?items.length:items.filter(i=>t==='lokasi'?nz(i.lokasi)===v:i.kat===v).length;
  $('opCount').textContent=n+' barang akan diperiksa.';
  $('opStart').disabled=!n;
}
function openOpname(){
  const saved=opLoad();
  $('opResume').hidden=!saved;
  if(saved){
    $('opResInfo').textContent=saved.scope.label+' · mulai '+fmtDT(saved.startedAt)+' · '+Object.keys(saved.found).length+' sudah ditandai'+(saved.finishedAt?' · laporan sudah dibuat':'');
  }
  opView('opSetup');$('opSub').textContent='Cek fisik barang dengan scan QR';
  $('opInfo').hidden=true;
  opFillVal();
  if(!$('dlgOpname').open)$('dlgOpname').showModal();
}
const OPI={
  mark:'<path d="m8.5 12.5 2.5 2.5 4.5-5"/><circle cx="12" cy="12" r="9"/>',
  unmark:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  rm:'<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'
};
function opRender(){
  if(!op)return;
  const L=opLists(),done=L.found.length+L.borrowed.length,tot=L.exp.length,pct=tot?Math.round(done/tot*100):100;
  $('opSub').textContent=op.scope.label;
  $('opPct').textContent=pct+'%';
  $('opTxt').textContent=L.found.length+' ditemukan · '+L.borrowed.length+' dipinjam · '+L.missing.length+' belum';
  $('opBar').style.width=pct+'%';
  const tabs=[['belum','Belum',L.missing.length,'er'],['ada','Ditemukan',L.found.length,'ok'],['pinjam','Dipinjam',L.borrowed.length,''],['luar','Di luar daftar',L.extra.length,'wr']];
  $('opTabs').innerHTML=tabs.map(([k,t,n,c])=>`<button type="button" class="chip ${c}${op.tab===k?' on':''}" data-t="${k}">${t} (${n})</button>`).join('');
  const list={belum:L.missing,ada:L.found,pinjam:L.borrowed,luar:L.extra}[op.tab]||[];
  const act={belum:['mark','Tandai ada'],ada:['unmark','Batalkan'],pinjam:['mark','Tandai ada'],luar:['rm','Hapus']}[op.tab];
  const meta=i=>op.tab==='ada'?'Ditandai '+fmtHM(op.found[i.kode])+(i.lokasi?' · '+i.lokasi:'')
    :op.tab==='pinjam'?'Dipinjam: '+i.pinjam.oleh+(i.pinjam.proyek?' · '+i.pinjam.proyek:'')
    :[i.lokasi&&'Lokasi: '+i.lokasi,[i.merk,i.tipe].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
  $('opList').innerHTML=list.length?list.slice(0,300).map(i=>`<div class="opit"><div class="opi"><code>${esc(i.kode)}</code><b>${esc(i.nama)}</b><small>${esc(meta(i))}</small></div><button type="button" class="btn sec ib" data-op="${act[0]}" data-k="${esc(i.kode)}" title="${act[1]}"><svg viewBox="0 0 24 24">${OPI[act[0]]}</svg><span>${act[1]}</span></button></div>`).join('')
    :'<div class="lsempty">'+(op.tab==='belum'?'Semua barang sudah terhitung.':'Tidak ada barang di daftar ini.')+'</div>';
}
function opReportView(){
  const L=opLists();
  opView('opReport');$('opSub').textContent='Laporan · '+op.scope.label;
  $('rpWhen').textContent='Mulai '+fmtDT(op.startedAt)+' · Selesai '+fmtDT(op.finishedAt||Date.now());
  $('rpTot').textContent=L.exp.length;$('rpFound').textContent=L.found.length;$('rpBorrow').textContent=L.borrowed.length;
  $('rpMiss').textContent=L.missing.length;$('rpExtra').textContent=L.extra.length;
  const row=i=>`<div class="lsitem"><code>${esc(i.kode)}</code><b>${esc(i.nama)}</b><small>${esc([i.lokasi&&'Lokasi: '+i.lokasi,[i.merk,i.tipe].filter(Boolean).join(' / ')].filter(Boolean).join(' · '))}</small></div>`;
  $('rpMissT').textContent='Belum ditemukan ('+L.missing.length+')';
  $('rpMissL').innerHTML=L.missing.length?L.missing.slice(0,300).map(row).join(''):'<div class="lsempty">Tidak ada. Semua barang terhitung.</div>';
  $('rpExtraBox').hidden=!L.extra.length;
  $('rpExtraL').innerHTML=L.extra.map(row).join('');
}
function opRows(){
  const L=opLists(),rows=[['Status','Kode','Nama barang','Klasifikasi','Merk / Tipe','S/N','Lokasi tercatat','Peminjam','Waktu scan']];
  const add=(st,i,ts)=>rows.push([st,i.kode,i.nama,catName(i.kat),[i.merk,i.tipe].filter(Boolean).join(' / '),i.sn||'',i.lokasi||'',i.pinjam?i.pinjam.oleh:'',ts?fmtDT(ts):'']);
  L.missing.forEach(i=>add('Belum ditemukan',i));
  L.found.forEach(i=>add('Ditemukan',i,op.found[i.kode]));
  L.borrowed.forEach(i=>add('Dipinjam',i));
  L.extra.forEach(i=>add('Di luar daftar',i,op.extra[i.kode]));
  return rows;
}
function dlCSV(name,rows){
  const q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
}
function opReportDoc(){
  const L=opLists(),org=(window.CONFIG&&CONFIG.ORG)||'';
  const kv=(k,v)=>`<div><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`;
  const tb=(cols,rows)=>rows.length?`<table><thead><tr><th>No</th>${cols.map(c=>`<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map((i,n)=>`<tr><td>${n+1}</td>${cols.map(c=>`<td>${esc(c[1](i)||'-')}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'<p class="none">Tidak ada.</p>';
  const base=[['Kode',i=>i.kode],['Nama barang',i=>i.nama],['Merk / Tipe',i=>[i.merk,i.tipe].filter(Boolean).join(' / ')],['S/N',i=>i.sn],['Lokasi',i=>i.lokasi]];
  const sg=r=>`<div class="sg"><div class="rl">${r}</div><div class="sp"></div><div class="nm">(................................)</div><small>Tanggal: ....................</small></div>`;
  return `<div class="doc multi">
  <div class="dh"><img class="dlogo" src="${LOGO}" alt=""><div class="dt">${org?`<div class="org">${esc(org)}</div>`:''}<h1>LAPORAN STOK OPNAME</h1><div class="no">${esc(op.scope.label)} · ${esc(fmtDT(op.finishedAt||Date.now()))}</div></div></div>
  <h2>Ringkasan</h2>
  <div class="kv">${kv('Barang diperiksa',L.exp.length)}${kv('Ditemukan',L.found.length)}${kv('Sedang dipinjam',L.borrowed.length)}${kv('Belum ditemukan',L.missing.length)}${kv('Di luar daftar',L.extra.length)}${kv('Mulai',fmtDT(op.startedAt))}</div>
  <h2>Belum ditemukan (${L.missing.length})</h2>${tb(base,L.missing)}
  ${L.extra.length?`<h2>Di luar daftar (${L.extra.length})</h2>${tb(base,L.extra)}`:''}
  ${L.borrowed.length?`<h2>Sedang dipinjam (${L.borrowed.length})</h2>${tb([['Kode',i=>i.kode],['Nama barang',i=>i.nama],['Peminjam',i=>i.pinjam.oleh],['Proyek',i=>i.pinjam.proyek]],L.borrowed)}`:''}
  <h2>Ditemukan (${L.found.length})</h2>${tb(base,L.found)}
  <div class="sig">${sg('Pelaksana opname')}${sg('Mengetahui')}</div>
  <div class="dfoot">Dokumen ini dibuat dari aplikasi Registrasi Kode Barang.</div>
 </div>`;
}
$('opBtn').onclick=openOpname;
$('opType').onchange=opFillVal;$('opVal').onchange=opCountHint;
$('opStart').onclick=()=>{
  const t=$('opType').value,v=t==='all'?'':$('opVal').value;
  const nm=t==='all'?'':$('opVal').selectedOptions[0].textContent.replace(/ \(\d+\)$/,'');
  const old=opLoad();
  if(old&&Object.keys(old.found).length&&!confirm('Sesi opname sebelumnya akan diganti. Lanjutkan?'))return;
  op={scope:{type:t,value:v,label:t==='all'?'Semua barang':(t==='lokasi'?'Lokasi: ':'Klasifikasi: ')+nm},startedAt:Date.now(),found:{},extra:{},tab:'belum'};
  opSave();$('opInfo').hidden=true;opView('opRun');opRender();
};
$('opResBtn').onclick=()=>{
  const saved=opLoad();if(!saved)return;
  op=saved;$('opInfo').hidden=true;
  if(op.finishedAt){opReportView()}else{opView('opRun');opRender()}
};
$('opScan').onclick=()=>openScan('opname');
$('opForm').onsubmit=e=>{
  e.preventDefault();
  const v=$('opKode').value.trim();if(!v)return;
  const kd=scanKode(v);
  if(!kd){const b=$('opInfo');b.className='opinfo warn';b.textContent='Kode tidak valid.';b.hidden=false;return}
  opFeedback(opMark(kd));$('opKode').value='';
};
$('opTabs').onclick=e=>{const b=e.target.closest('.chip');if(!b||!op)return;op.tab=b.dataset.t;opSave();opRender()};
$('opList').onclick=e=>{
  const b=e.target.closest('button[data-op]');if(!b||!op)return;
  const k=b.dataset.k,a=b.dataset.op;
  if(a==='mark')op.found[k]=Date.now();
  if(a==='unmark')delete op.found[k];
  if(a==='rm')delete op.extra[k];
  opSave();opRender();
};
$('opFinish').onclick=()=>{
  const L=opLists();
  if(L.missing.length&&!confirm('Masih ada '+L.missing.length+' barang yang belum ditemukan.\nLihat laporan sekarang? (sesi masih bisa dilanjutkan)'))return;
  op.finishedAt=Date.now();opSave();opReportView();
};
$('opPause').onclick=()=>{opSave();$('dlgOpname').close();msg('Sesi opname disimpan. Lanjutkan lewat tombol Stok opname.')};
$('opBack').onclick=()=>{op.finishedAt=null;opSave();opView('opRun');opRender()};
$('opCsv').onclick=()=>dlCSV('stok-opname-'+today()+'.csv',opRows());
$('opPrint').onclick=()=>{
  $('printArea').innerHTML=opReportDoc();
  document.title='Laporan-Stok-Opname-'+today();
  doPrint();
};
$('opDone').onclick=()=>{
  if(!confirm('Hapus sesi opname ini dari perangkat?\nPastikan laporan sudah diekspor atau dicetak.'))return;
  try{localStorage.removeItem(OPK)}catch(e){}
  op=null;$('dlgOpname').close();msg('Sesi opname dihapus.');
};

/* ================= cetak daftar barang (PDF) ================= */
function listFilterText(){
  const p=[],q=$('cari').value.trim();
  if(fk)p.push('Klasifikasi: '+catName(fk));
  if($('fstat').value)p.push('Status: '+$('fstat').selectedOptions[0].textContent);
  if(q)p.push('Pencarian: "'+q+'"');
  return p.length?p.join(' · '):'';
}
function openCetakList(){
  const ft=listFilterText();
  $('clScope').innerHTML=`<option value="filter">Sesuai tampilan saat ini (${visible.length} barang)</option><option value="all">Semua barang (${tools().length})</option>`;
  $('clHint').textContent=ft?'Filter aktif — '+ft:'Tidak ada filter aktif.';
  $('dlgCetakList').showModal();
}
function listDocHTML(o){
  const org=(window.CONFIG&&CONFIG.ORG)||'';
  const list=(o.scope==='all'?tools():visible.map(k=>items.find(i=>i.kode===k)).filter(Boolean)).sort((a,b)=>a.kode.localeCompare(b.kode));
  const c={baik:0,kal:0,perb:0,rusak:0,pinjam:0};
  list.forEach(i=>{
    if(i.kondisi==='Perlu kalibrasi')c.kal++;else if(i.kondisi==='Perlu perbaikan')c.perb++;else if(i.kondisi==='Rusak')c.rusak++;else c.baik++;
    if(i.pinjam)c.pinjam++;
  });
  const kon=i=>{const k=i.kondisi==='Rusak'?'kr':i.kondisi==='Perlu kalibrasi'?'kk':i.kondisi==='Perlu perbaikan'?'kp':'';return `<span class="${k}">${esc(i.kondisi||'Baik')}</span>`};
  const cols=[
    ['Kode',i=>esc(i.kode),'mono'],
    ['Nama barang',i=>`<b>${esc(i.nama)}</b>`],
    ['Merk / Tipe',i=>esc([i.merk,i.tipe].filter(Boolean).join(' / ')||'-')],
    ['S/N',i=>esc(i.sn||'-')],
    ['Jml',i=>esc(i.qty||1)],
    ['Lokasi',i=>esc(i.lokasi||'-')],
    ['Kondisi',kon]];
  if(o.kal){
    cols.push(['Kalibrasi berikutnya',i=>{const ks=kalState(i);return i.kalNext?esc(fmtID(i.kalNext))+(ks.k&&ks.k!=='ok'?`<br><small class="${ks.k==='lewat'?'kr':'kk'}">${esc(ks.t)}</small>`:''):'-'}]);
    cols.push(['Status',i=>i.pinjam?`${pinjamLate(i)?'<span class="kr">Telat kembali</span>':'Dipinjam'}<br><small>${esc(i.pinjam.oleh)}${i.pinjam.proyek?' · '+esc(i.pinjam.proyek):''}</small>`:'Tersedia']);
  }
  let n=0;
  const row=i=>`<tr><td>${++n}</td>${cols.map(k=>`<td${k[2]?` class="${k[2]}"`:''}>${k[1](i)}</td>`).join('')}</tr>`;
  let body='';
  if(o.group){
    const g=new Map();
    list.forEach(i=>{
      const key=o.group==='kat'?catName(i.kat):((i.lokasi||'').trim()||'(tanpa lokasi)'),id=key.toLowerCase();
      const e=g.get(id)||{n:key,a:[]};e.a.push(i);g.set(id,e);
    });
    [...g.values()].sort((a,b)=>a.n.localeCompare(b.n)).forEach(e=>{
      body+=`<tr class="grp"><td colspan="${cols.length+1}">${esc(e.n)} (${e.a.length})</td></tr>`+e.a.map(row).join('');
    });
  }else body=list.map(row).join('');
  const ft=o.scope==='all'?'Semua barang':(listFilterText()||'Semua barang');
  return `<div class="doc land multi">
  <div class="dh"><img class="dlogo" src="${LOGO}" alt=""><div class="dt">${org?`<div class="org">${esc(org)}</div>`:''}<h1>DAFTAR INVENTARIS BARANG</h1><div class="no">${esc(ft)} · Dicetak ${esc(fmtID(today()))}</div></div></div>
  <div class="sumline">Total <b>${list.length}</b> barang · Baik <b>${c.baik}</b> · Perlu kalibrasi <b>${c.kal}</b> · Perlu perbaikan <b>${c.perb}</b> · Rusak <b>${c.rusak}</b> · Sedang dipinjam <b>${c.pinjam}</b></div>
  <table class="lt"><thead><tr><th>No</th>${cols.map(k=>`<th>${k[0]}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>
  <div class="dfoot">Dokumen ini dibuat dari aplikasi Registrasi Kode Barang.</div>
 </div>`;
}
$('pdfList').onclick=openCetakList;
$('fCetakList').onsubmit=e=>{
  e.preventDefault();
  const o={scope:$('clScope').value,group:$('clGroup').value,kal:$('clKal').checked};
  const total=o.scope==='all'?tools().length:visible.length;
  if(!total){msg('Tidak ada barang untuk dicetak.',1);return}
  $('dlgCetakList').close();
  setTimeout(()=>{
    $('printArea').innerHTML=listDocHTML(o);
    document.title='Daftar-Barang-'+today();
    doPrint();
  },150);
};

/* ================= form peminjaman (cetak / simpan PDF) ================= */
const LOAN_TERMS=[
  'Peminjam bertanggung jawab atas keamanan dan kondisi barang selama masa peminjaman.',
  'Barang digunakan sesuai peruntukan dan tidak dipindahtangankan tanpa sepengetahuan yang menyerahkan.',
  'Barang dikembalikan paling lambat pada tanggal rencana kembali; perpanjangan dikonfirmasi terlebih dahulu.',
  'Kerusakan atau kehilangan wajib dilaporkan segera dan menjadi tanggung jawab peminjam sesuai ketentuan perusahaan.'
];
const BASE_TITLE=document.title;
window.addEventListener('afterprint',()=>{document.title=BASE_TITLE});
function loanFormHTML(it){
  const p=it.pinjam,v=x=>esc(x||'-');
  const org=(window.CONFIG&&CONFIG.ORG)||'';
  const noDok='PJM/'+it.kode+'/'+String(p.tgl||today()).replace(/-/g,'');
  const kv=(k,val,w)=>`<div${w?' class="w"':''}><span class="k">${k}</span><span class="v">${val}</span></div>`;
  const mt=[it.merk,it.tipe].filter(Boolean).join(' / ');
  const kn=it.kalNext?fmtID(it.kalNext):'';
  const sig=(a,b)=>`<div class="sig">${[a,b].map(x=>`<div class="sg"><div class="rl">${esc(x.role)}</div><div class="sp"></div><div class="nm">${x.name?esc(x.name):'(................................)'}</div><small>${esc(x.note||'Tanggal: ....................')}</small></div>`).join('')}</div>`;
  return `<div class="doc">
  <div class="dh"><img class="dlogo" src="${LOGO}" alt=""><div class="dt">${org?`<div class="org">${esc(org)}</div>`:''}<h1>FORMULIR PEMINJAMAN BARANG</h1><div class="no">No. ${esc(noDok)} · Dicetak ${esc(fmtID(today()))}</div></div><div class="qr dqr"></div></div>
  <h2>A. Data barang</h2>
  <div class="kv">${kv('Kode barang',esc(it.kode))}${kv('Klasifikasi',v(catName(it.kat)))}${kv('Nama barang',v(it.nama),1)}${kv('Merk / Tipe',v(mt))}${kv('Serial number',v(it.sn))}${kv('Jumlah',esc(it.qty||1))}${kv('Lokasi simpan',v(it.lokasi))}${kv('Kondisi saat dipinjam',v(it.kondisi))}${kv('Kalibrasi berikutnya',v(kn))}</div>
  <h2>B. Data peminjaman</h2>
  <div class="kv">${kv('Peminjam',v(p.oleh))}${kv('Proyek / tujuan',v(p.proyek))}${kv('Tanggal pinjam',v(fmtID(p.tgl)))}${kv('Rencana kembali',p.rencana?esc(fmtID(p.rencana)):'Tanpa batas waktu')}${kv('Catatan',v(p.cat),1)}</div>
  <h2>C. Ketentuan</h2>
  <ol>${LOAN_TERMS.map(t=>`<li>${esc(t)}</li>`).join('')}</ol>
  ${sig({role:'Peminjam',name:p.oleh,note:'Tanggal: '+(fmtID(p.tgl)||'....................')},{role:'Yang menyerahkan',name:it.pic,note:'Tanggal: '+(fmtID(p.tgl)||'....................')})}
  <h2>D. Pengembalian <span class="sm">(diisi saat barang dikembalikan)</span></h2>
  <div class="kv"><div class="w"><span class="k">Tanggal kembali</span><span class="ln"></span></div>
   <div class="w"><span class="k">Kondisi saat kembali</span><span class="v"><i class="cb"></i>Baik <i class="cb"></i>Perlu kalibrasi <i class="cb"></i>Perlu perbaikan <i class="cb"></i>Rusak</span></div>
   <div class="w"><span class="k">Catatan</span><span class="ln wide"></span></div>
   <div class="w"><span class="k"></span><span class="ln wide"></span></div></div>
  ${sig({role:'Peminjam',name:'',note:'Tanggal: ....................'},{role:'Penerima',name:'',note:'Tanggal: ....................'})}
  <div class="dfoot">Dokumen ini dibuat dari aplikasi Registrasi Kode Barang. Simpan bersama arsip peminjaman.</div>
 </div>`;
}
function printLoanForm(kode){
  const it=items.find(i=>i.kode===kode);
  if(!it||!it.pinjam){msg('Barang ini tidak sedang dipinjam.',1);return}
  if(it.pinjam.dok){printLoanMulti(it.pinjam.dok);return} // bagian dari transaksi banyak barang
  const pa=$('printArea');pa.innerHTML=loanFormHTML(it);
  drawCode(pa,it);
  document.title='Form-Peminjaman-'+it.kode;
  doPrint();
}

function openPinjam(kode){
  const it=items.find(i=>i.kode===kode);if(!it)return;
  if(!canLoan(it.kat)){toast('Barang '+catName(it.kat)+' tidak untuk dipinjam.',1);return}
  dlgKode=kode;
  $('pjKode').textContent=kode;$('pjNama').textContent=it.nama;
  $('pjMeta').innerHTML=(it.lokasi?'<span>'+esc(it.lokasi)+'</span>':'')+(it.merk||it.tipe?'<span>'+esc([it.merk,it.tipe].filter(Boolean).join(' / '))+'</span>':'')+'<span class="bdg '+kondCls(it.kondisi||'Baik')+'">'+esc(it.kondisi||'Baik')+'</span>';
  const orang=topCounts(i=>[i.pinjam&&i.pinjam.oleh,...(i.riwayat||[]).map(r=>r.oleh)]);
  $('pjOlehList').innerHTML=orang.slice(0,40).map(n=>`<option value="${esc(n)}">`).join('');
  $('pjRecent').innerHTML=orang.length?'<span class="qcl">Sering meminjam:</span>'+orang.slice(0,5).map(n=>`<button type="button" class="qc" data-n="${esc(n)}">${esc(n)}</button>`).join(''):'';
  $('pjProyekList').innerHTML=topCounts(i=>[i.pinjam&&i.pinjam.proyek,...(i.riwayat||[]).map(r=>r.proyek)]).slice(0,40).map(n=>`<option value="${esc(n)}">`).join('');
  $('pjQuick').innerHTML=QUICK.map(([t,d])=>`<button type="button" class="qc" data-d="${d}">${t}</button>`).join('');
  ['pjOleh','pjProyek','pjRen','pjCat'].forEach(k=>$(k).value='');$('pjTgl').value=today();$('pjErr').textContent='';pjDur();
  try{$('pjPrint').checked=localStorage.getItem('kode-barang-pjprint')==='1'}catch(e){}
  const w=[];
  if(kalState(it).k==='lewat')w.push('Kalibrasi sudah lewat jatuh tempo ('+fmtID(it.kalNext)+').');
  if(it.kondisi&&it.kondisi!=='Baik')w.push('Kondisi barang: '+it.kondisi+'.');
  $('pjWarn').hidden=!w.length;$('pjWarn').textContent=w.join(' ');
  $('dlgPinjam').showModal();$('pjOleh').focus();
}
$('fPinjam').onsubmit=async e=>{
  e.preventDefault();
  const it=items.find(i=>i.kode===dlgKode);if(!it)return;
  const oleh=$('pjOleh').value.trim(),tgl=$('pjTgl').value||today(),rencana=$('pjRen').value;
  if(!oleh){$('pjErr').textContent='Nama peminjam wajib diisi.';return}
  if(rencana&&rencana<tgl){$('pjErr').textContent='Rencana kembali tidak boleh lebih awal dari tanggal pinjam.';return}
  if(!$('pjWarn').hidden&&!confirm('Peringatan: '+$('pjWarn').textContent+'\n\nTetap dipinjamkan?'))return;
  const upd=Object.assign({},it,{pinjam:{oleh,proyek:$('pjProyek').value.trim(),tgl,rencana,cat:$('pjCat').value.trim()}});
  const ok=$('pjOk');ok.disabled=true;ok.textContent='Menyimpan…';
  const wantPrint=$('pjPrint').checked;try{localStorage.setItem('kode-barang-pjprint',wantPrint?'1':'0')}catch(e){}
  try{await commit(upd);$('dlgPinjam').close();msg('Dipinjamkan: '+it.kode+' → '+oleh);if(wantPrint)setTimeout(()=>printLoanForm(it.kode),200)}
  catch(err){$('pjErr').textContent='Gagal menyimpan: '+(err&&err.message||'hak akses tidak cukup')}
  finally{ok.disabled=false;ok.textContent='Pinjamkan'}
};

function openKembali(kode){
  const it=items.find(i=>i.kode===kode);if(!it||!it.pinjam)return;
  dlgKode=kode;
  $('kbKode').textContent=kode;
  $('kbInfo').textContent='Dipinjam oleh '+it.pinjam.oleh+(it.pinjam.proyek?' · '+it.pinjam.proyek:'')+' sejak '+fmtID(it.pinjam.tgl);
  $('kbTgl').value=today();
  $('kbKon').innerHTML=KONDISI.map(k=>`<option>${k}</option>`).join('');
  $('kbKon').value=KONDISI.includes(it.kondisi)?it.kondisi:'Baik';
  $('kbCat').value='';$('kbErr').textContent='';
  $('dlgKembali').showModal();
}
$('fKembali').onsubmit=async e=>{
  e.preventDefault();
  const it=items.find(i=>i.kode===dlgKode);if(!it||!it.pinjam)return;
  const kembali=$('kbTgl').value||today();
  if(kembali<it.pinjam.tgl){$('kbErr').textContent='Tanggal kembali tidak boleh lebih awal dari tanggal pinjam.';return}
  const kondisi=$('kbKon').value;
  const rec=Object.assign({},it.pinjam,{kembali,kondisiKembali:kondisi,catKembali:$('kbCat').value.trim()});
  const upd=Object.assign({},it,{kondisi,riwayat:[...(it.riwayat||[]),rec].slice(-50)});
  delete upd.pinjam; // set() menimpa seluruh dokumen, jadi key pinjam benar-benar hilang
  try{await commit(upd);$('dlgKembali').close();msg('Dikembalikan: '+it.kode)}
  catch(err){$('kbErr').textContent='Gagal menyimpan: '+(err&&err.message||'hak akses tidak cukup')}
};

function showRiwayat(kode){
  const it=items.find(i=>i.kode===kode);if(!it)return;
  $('rwKode').textContent=kode;
  let h='';
  if(it.pinjam){
    const p=it.pinjam;
    h+=`<p><b>Sedang dipinjam:</b> ${esc(p.oleh)}${p.proyek?' · '+esc(p.proyek):''} · sejak ${esc(fmtID(p.tgl))}${p.rencana?' · rencana kembali '+esc(fmtID(p.rencana)):''}</p>`;
  }
  const rows=[...(it.riwayat||[])].reverse();
  h+=rows.length
    ?`<div class="tw"><table><thead><tr><th>Peminjam</th><th>Proyek</th><th>Pinjam</th><th>Kembali</th><th>Kondisi</th><th>Catatan</th></tr></thead><tbody>${
      rows.map(r=>`<tr><td>${esc(r.oleh)}</td><td>${esc(r.proyek)}</td><td>${esc(fmtID(r.tgl))}</td><td>${esc(fmtID(r.kembali))}</td><td>${esc(r.kondisiKembali)}</td><td>${esc([r.cat,r.catKembali].filter(Boolean).join(' / '))}</td></tr>`).join('')
    }</tbody></table></div>`
    :'<p class="hint">Belum ada riwayat pengembalian.</p>';
  $('rwBody').innerHTML=h;
  $('dlgRiwayat').showModal();
}

/* ================= opsi isi QR ================= */
function syncQrOpt(){} // opsi isi QR dihapus dari UI: QR selalu berupa tautan ke halaman barang

/* ================= halaman detail barang (dibuka dari QR / klik kode) ================= */
let dtCur=null;
const KODE_RE=/^(\d{4,}\/[A-Z0-9]{2,4}-EEI\/[IVX]{1,4}\/\d{4}|[A-Z0-9]{2,6}-[A-Z0-9]{2,4}-\d{2}-\d{3,})$/; // kode baru, atau kode lama (HV-...)
function clearHash(){try{if(location.hash)history.replaceState(null,'',location.pathname+location.search)}catch(e){}}
function openFromHash(){
  let k='';
  try{k=decodeURIComponent(location.hash.slice(1)).trim().toUpperCase()}catch(e){}
  if(!KODE_RE.test(k)||!loaded)return; // jika data belum dimuat, dipanggil lagi setelah selesai dimuat
  showDetail(k);
}
function showDetail(kode){
  const it=findItem(kode);
  if(it)kode=it.kode;
  dtCur=kode;
  $('dtKode').textContent=kode;
  if(!it){
    $('dtBody').innerHTML=`<p>Barang dengan kode <b>${esc(kode)}</b> tidak ditemukan.</p><p class="hint">${col?'Periksa kembali kodenya, atau data belum tersinkron.':'Data aplikasi ini hanya tersimpan di browser ini, jadi barang yang didaftarkan di perangkat lain tidak terlihat. Gunakan database bersama untuk berbagi data antar perangkat.'}</p>`;
    $('dtActs').innerHTML='<button class="btn sec" type="button" data-close="1">Tutup</button>';
  }else if(isP3K(it.kat)){
    const row=(a,b)=>b?`<dt>${a}</dt><dd>${b}</dd>`:'';
    $('dtBody').innerHTML=`<div class="dtname">${esc(it.nama)}</div><dl class="dl">`
      +row('Klasifikasi',esc(catName(it.kat)))+row('Lokasi simpan',esc(it.lokasi))+row('PIC',esc(it.pic))
      +row('Tgl registrasi',esc(fmtID(it.tgl)))+row('Keterangan',esc(it.ket))+'</dl>'+p3kUseHTML(it);
    $('dtActs').innerHTML='<button class="btn sec" type="button" data-act="p3kpdf">Daftar PDF</button> <button class="btn sec" type="button" data-act="p3kadd">Tambah isi</button> <button class="btn sec" type="button" data-act="p3klog">Riwayat pemakaian</button> <button class="btn sec" type="button" data-act="edit">Edit kotak</button> <button class="btn sec" type="button" data-close="1">Tutup</button>';
  }else{
    const ks=kalState(it),p=it.pinjam,row=(a,b)=>b?`<dt>${a}</dt><dd>${b}</dd>`:'';
    const status=p
      ?`<span class="bdg ${pinjamLate(it)?'er':'wr'}">${pinjamLate(it)?'Telat kembali':'Dipinjam'}</span> ${esc(p.oleh)}${p.proyek?' · '+esc(p.proyek):''}<br><small>sejak ${esc(fmtID(p.tgl))}${p.rencana?' · rencana kembali '+esc(fmtID(p.rencana)):''}</small>`
      :'<span class="bdg ok">Tersedia</span>';
    $('dtBody').innerHTML=(hasFoto(it)?`<div class="dtfotow">${fotoImg(it,'dtfoto',600)}<small>Ketuk foto untuk memperbesar</small></div>`:'')+`<div class="dtname">${esc(it.nama)}</div><dl class="dl">`
      +row('Klasifikasi',esc(catName(it.kat)))
      +row('Ukuran / detail',esc(it.ukuran))
      +row('Merk / Tipe',esc([it.merk,it.tipe].filter(Boolean).join(' / ')))
      +row('Serial number',esc(it.sn))
      +row('Jumlah',isCons(it)?'':esc(it.qty))
      +row('Stok',isCons(it)?`<b>${esc(it.stok)}</b> ${esc(it.satuan||'')} ${isiBadges({stok:it.stok,min:it.min})}${it.min?`<br><small>minimum ${esc(it.min)}</small>`:''}`:'')
      +row('Lokasi simpan',esc(it.lokasi))
      +row('Kondisi',esc(it.kondisi))
      +row('PIC',esc(it.pic))
      +row('Tgl registrasi',esc(fmtID(it.tgl)))
      +row('Kalibrasi terakhir',esc(fmtID(it.kalLast)))
      +row('Kalibrasi berikutnya',ks.k?`<span class="bdg ${ks.c}">${esc(ks.t)}</span> ${esc(fmtID(it.kalNext))}`:'')
      +row('No. sertifikat',esc(it.kalNo))
      +row('Status',canLoan(it.kat)?status:'')
      +row('Keterangan',esc(it.ket))
      +row('Kode lama',esc(it.kodeLama))
      +'</dl>';
    $('dtActs').innerHTML=(canLoan(it.kat)?(p?'<button class="btn" type="button" data-act="kembali">Kembalikan</button>':'<button class="btn" type="button" data-act="pinjam">Pinjam</button>'):'')
      +(isCons(it)?'<button class="btn" type="button" data-act="stokpakai">Catat pemakaian</button> <button class="btn sec" type="button" data-act="stokisi">Isi ulang</button> <button class="btn sec" type="button" data-act="stokkoreksi">Koreksi stok</button> <button class="btn sec" type="button" data-act="stoklog">Riwayat stok</button>':'')
      +(p?' <button class="btn sec" type="button" data-act="form">Cetak form</button>':'')
      +((p||(it.riwayat&&it.riwayat.length))?' <button class="btn sec" type="button" data-act="riwayat">Riwayat</button>':'')
      +' <button class="btn sec" type="button" data-act="foto">'+(hasFoto(it)?'Ganti foto':'Tambah foto')+'</button>'
      +(hasFoto(it)?' <button class="btn sec" type="button" data-act="fotodel">Hapus foto</button>':'')
      +' <button class="btn sec" type="button" data-act="edit">Edit</button> <button class="btn sec" type="button" data-close="1">Tutup</button>';
  }
  if(!$('dlgDetail').open)$('dlgDetail').showModal();
}
$('dlgDetail').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.close){$('dlgDetail').close();return}
  const a=b.dataset.act,k=dtCur;if(!a)return;
  $('dlgDetail').close();
  if(a==='pinjam')openPinjam(k);
  if(a==='kembali')openKembali(k);
  if(a==='riwayat')showRiwayat(k);
  if(a==='form')setTimeout(()=>printLoanForm(k),120);
  if(a==='edit')startEdit(k);
  if(a==='foto')fotoQuickStart(k);
  if(a==='fotodel')fotoDeleteAsk(k);
  if(a==='p3kpdf')setTimeout(()=>printP3kDoc(k),120);
  if(a==='p3kadd')openP3kAdd(k);
  if(a==='p3klog')showP3kLog(k);
  if(a==='stokpakai')openStok(k,'pakai');
  if(a==='stokisi')openStok(k,'tambah');
  if(a==='stokkoreksi')openStok(k,'koreksi');
  if(a==='stoklog')showP3kLog(k);
};
$('dlgDetail').addEventListener('close',clearHash);
window.addEventListener('hashchange',openFromHash);

/* ================= daftar: buka detail baris (HP) & muat lebih banyak ================= */
$('rows').addEventListener('click',e=>{
  if(!isMob()||e.target.closest('button,a,input,select,label'))return;
  const tr=e.target.closest('tr[data-row]');if(!tr)return;
  const k=tr.dataset.row;
  if(expanded.has(k)){expanded.delete(k);tr.classList.remove('open')}else{expanded.add(k);tr.classList.add('open')}
});
$('more').onclick=()=>{shownN=Math.max(shownN,PAGE())+PAGE();render()};
window.matchMedia('(max-width:700px)').addEventListener('change',()=>{shownN=0;render()});

/* ================= filter & cetak ================= */
$('cetak').onclick=printLabels;
$('bulkPrint').onclick=printSelected;
$('rows').addEventListener('change',e=>{
  const c=e.target.closest('.selr');if(!c)return;
  if(c.checked)sel.add(c.dataset.k);else sel.delete(c.dataset.k);
  updateBulk();
});
$('selAll').onchange=e=>{visible.forEach(k=>{if(e.target.checked)sel.add(k);else sel.delete(k)});render()};
$('selAllM').onchange=$('selAll').onchange;
$('tgl').onchange=showNext;
$('cari').oninput=render;$('fstat').onchange=render;

/* ================= CSV ================= */
const HEAD=['kode','kat','nama','ukuran','merk','tipe','sn','qty','lokasi','kondisi','pic','tgl','ket','kalLast','kalInt','kalNext','kalNo','pinjamOleh','pinjamProyek','pinjamTgl','pinjamRencana','pinjamCat','riwayat','consumable','stok','min','satuan'];
function csvVal(i,k){
  if(k==='kat')return catName(i.kat);
  if(k==='consumable')return i.consumable?'ya':'';
  if(k.startsWith('pinjam'))return i.pinjam?i.pinjam[k.slice(6).toLowerCase()]:'';
  if(k==='riwayat')return i.riwayat&&i.riwayat.length?JSON.stringify(i.riwayat):'';
  if(k==='foto')return i.foto?FOTO_VIEW+i.foto:'';
  return i[k];
}
function parseCSV(text){
  text=text.replace(/^\ufeff/,'');
  const first=text.split(/\r?\n/)[0]||'';
  const dl=(first.match(/;/g)||[]).length>(first.match(/,/g)||[]).length?';':','; // Excel Indonesia memakai ;
  const rows=[];let row=[],f='',q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"')q=true;
    else if(c===dl){row.push(f);f=''}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(f);f='';rows.push(row);row=[]}
    else f+=c;
  }
  if(f!==''||row.length){row.push(f);rows.push(row)}
  return rows.filter(r=>r.some(x=>x.trim()!==''));
}
$('csv').onclick=async()=>{
  const q=v=>{let s=String(v??'');if(/^[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}; // cegah formula injection di Excel
  const cols=HEAD.concat(['foto']); // kolom foto berisi link gambar (CSV tidak bisa memuat gambar; gunakan Ekspor Excel untuk foto tertanam)
  const data='\ufeff'+[cols.join(',')].concat(items.map(i=>cols.map(k=>q(csvVal(i,k))).join(','))).join('\n');
  const filename='database-kode-barang.csv';
  try{
    const dl=(typeof claude!=='undefined'&&claude.use)?await claude.use('downloads'):null;
    if(dl){await dl.save({filename,data});return}
    const url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=filename;
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){msg('Ekspor dibatalkan.',1)}
};
$('csvImp').onclick=()=>$('csvIn').click();
$('csvIn').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{
    const rows=parseCSV(await file.text());
    if(rows.length<2){msg('File CSV kosong.',1);return}
    const head=rows[0].map(h=>h.trim().toLowerCase());
    if(!head.includes('nama')){msg('Kolom "nama" tidak ditemukan. Gunakan file hasil Ekspor CSV sebagai template.',1);return}
    const nameMap={};Object.entries(CATS).forEach(([k,v])=>{nameMap[k.toLowerCase()]=k;nameMap[v.n.toLowerCase()]=k});
    const codeRe=KODE_P;
    const work=items.slice(),fresh=[],newCats={},autoGen=new Set();let skip=0;
    for(const r of rows.slice(1)){
      const g=k=>{const i=head.indexOf(k.toLowerCase());return i<0?'':String(r[i]??'').trim().replace(/^'(?=[=+\-@])/,'')};
      const nama=g('nama');if(!nama){skip++;continue}
      const d=k=>isDate(g(k))?g(k):'';
      const tgl=d('tgl')||today();
      let kode=g('kode'),kat=null;
      const m=codeRe.exec(kode);
      if(m&&CATS[m[2]])kat=m[2]; // klasifikasi dibaca dari kode baru
      else{kat=nameMap[(g('kat')||g('klasifikasi')).toLowerCase()]||(isP3K(cat)?'TEST':cat);kode=''} // kode lama / di luar format -> dibuat ulang
      if(kode&&work.some(i=>i.kode===kode)){skip++;continue}
      if(!kode){kode=genCode(kat,tgl,work);autoGen.add(kode)}
      const it={kode,kat,katNama:CATS[kat].n,nama,ukuran:g('ukuran'),merk:g('merk'),tipe:g('tipe'),sn:g('sn'),qty:Math.max(1,parseInt(g('qty'),10)||1),
        lokasi:g('lokasi'),kondisi:KONDISI.includes(g('kondisi'))?g('kondisi'):'Baik',pic:g('pic'),tgl,ket:g('ket'),
        kalLast:d('kalLast'),kalInt:parseInt(g('kalInt'),10)||'',kalNext:d('kalNext'),kalNo:g('kalNo'),dibuat:Date.now()};
      if(kat==='MTR'&&/^(ya|1|true)$/i.test(g('consumable')))Object.assign(it,{consumable:true,qty:1,stok:Math.max(0,parseInt(g('stok'),10)||0),min:Math.max(0,parseInt(g('min'),10)||0),satuan:g('satuan')||'pcs'});
      if(g('pinjamOleh')&&canLoan(kat))it.pinjam={oleh:g('pinjamOleh'),proyek:g('pinjamProyek'),tgl:d('pinjamTgl')||today(),rencana:d('pinjamRencana'),cat:g('pinjamCat')};
      const rw=g('riwayat');
      if(rw){try{const a=JSON.parse(rw);if(Array.isArray(a))it.riwayat=a.slice(-50)}catch(e){}}
      work.push(it);fresh.push(it);
    }
    if(!fresh.length){msg('Tidak ada baris baru ('+skip+' dilewati: nama kosong / kode sudah ada).',1);return}
    const nc=Object.keys(newCats);
    if(!confirm('Impor '+fresh.length+' barang baru'+(skip?' ('+skip+' baris dilewati)':'')+(nc.length?'\nKlasifikasi baru: '+nc.map(k=>newCats[k]+' ('+k+')').join(', '):'')+'?'))return;
    nc.forEach(k=>{CATS[k]={n:newCats[k],custom:true}});
    if(nc.length)drawCats();
    if(API){
      const rr=await api({action:'bulk',items:fresh.map(it=>autoGen.has(it.kode)?Object.assign({},it,{kode:''}):it)});
      await refresh();
      const sk=(rr.skipped||0)+skip;
      msg('Berhasil impor '+rr.added+' barang'+(sk?', '+sk+' dilewati':'')+'.');
      return;
    }
    items=work;persist();render();
    msg('Berhasil impor '+fresh.length+' barang'+(skip?', '+skip+' dilewati':'')+'.');
  }catch(err){msg('Gagal impor: '+(err&&err.message||'file tidak terbaca'),1)}
};

/* ================= P3K: kotak, isi & pemakaian ================= */
const uid=()=>Math.random().toString(36).slice(2,10);
const LSW='kode-barang-p3kwho';
const P3K_STD=`Kasa steril ; 10 ; bungkus ; 4
Perban gulung 5 cm ; 6 ; roll ; 2
Perban gulung 10 cm ; 4 ; roll ; 2
Plester gulung ; 4 ; roll ; 2
Plester luka kecil ; 20 ; pcs ; 10
Kapas ; 1 ; bungkus ; 1
Mitella (kain segitiga) ; 2 ; pcs ; 1
Gunting ; 1 ; pcs ; 1
Peniti ; 6 ; pcs ; 3
Pinset ; 1 ; pcs ; 1
Sarung tangan sekali pakai ; 10 ; pasang ; 4
Masker ; 10 ; pcs ; 4
Alkohol 70% ; 1 ; botol ; 1
Povidone iodine ; 1 ; botol ; 1
Larutan NaCl 0,9% ; 2 ; botol ; 1
Gelas cuci mata ; 1 ; pcs ; 1
Kantong plastik bersih ; 2 ; pcs ; 1
Senter kecil ; 1 ; pcs ; 1
Buku catatan & pensil ; 1 ; set ; 1`;

// formulir: tampilan berbeda saat klasifikasi P3K dipilih
function applyMode(){
  const p=isP3K(cat),eo=editing?items.find(i=>i.kode===editing):null;
  document.querySelectorAll('[data-c]').forEach(el=>el.hidden=!el.dataset.c.split(' ').includes(cat));
  const cons=cat==='MTR'&&$('mtrCons').checked;
  $('mtrFields').hidden=!cons;
  if(cons)$('qtyBox').hidden=true; // material habis pakai dihitung per stok, bukan jumlah
  const lock=!!(eo&&eo.consumable);
  $('mtrStok').disabled=lock;
  $('mtrHint').textContent=lock?'Stok berubah lewat tombol Stok / Catat pemakaian, Isi ulang, atau Koreksi di detail barang, supaya tercatat di riwayat.':'Stok awal dicatat sebagai isi pertama. Peringatan muncul saat stok di bawah minimum.';
  $('p3kBox').hidden=!p||!!editing;
  const PH={INVT:'mis. Meja kerja / Kursi / Lemari arsip',TEST:'mis. Insulation Tester / Multimeter',TOOL:'mis. Torque Wrench / Bor / Tang',MTR:'mis. Kabel NYY / Baut M10 / Lakban',P3K:'mis. Kotak P3K Gudang A / Kotak P3K Mobil Proyek'};
  $('namaLbl').textContent=p?'Nama kotak P3K *':'Jenis barang *';
  $('nama').placeholder=PH[cat]||'';
  $('simpan').textContent=editing?'Simpan perubahan':(p?'Simpan kotak & buat label P3K':'Simpan & buat label');
  $('p3kCard').hidden=!(p||items.some(i=>isP3K(i.kat))||Object.keys(CATS).some(isP3K));
}
$('mtrCons').onchange=applyMode;

/* ---- baca daftar isi dari teks (satu baris = satu barang) ---- */
function normDate(v){
  v=String(v||'').trim();if(!v)return '';
  if(isDate(v))return v;
  const m=/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(v);
  if(m){const d=+m[1],mo=+m[2];if(mo>=1&&mo<=12&&d>=1&&d<=31)return m[3]+'-'+pad(mo)+'-'+pad(d)}
  return null;
}
function parseIsi(text){
  const rows=[],errs=[];
  String(text||'').split(/\r?\n/).forEach((ln,n)=>{
    ln=ln.trim();if(!ln)return;
    const parts=ln.split(/\t|;|\|/).map(x=>x.trim()),nama=parts[0];
    if(!nama){errs.push('Baris '+(n+1)+': nama kosong');return}
    if(rows.length===0&&!errs.length&&/^nama/i.test(nama)&&parts[1]&&isNaN(parseInt(parts[1],10)))return; // baris judul kolom dari Excel
    const num=(v,d)=>{if(v===undefined||v==='')return d;if(!/^\d+$/.test(v))return NaN;return Math.min(99999,parseInt(v,10))};
    const stok=num(parts[1],1),min=num(parts[3],0),exp=normDate(parts[4]);
    if(isNaN(stok)||isNaN(min)){errs.push('Baris '+(n+1)+' ("'+nama.slice(0,24)+'"): jumlah / stok minimum harus angka');return}
    if(exp===null){errs.push('Baris '+(n+1)+' ("'+nama.slice(0,24)+'"): kadaluarsa pakai format YYYY-MM-DD');return}
    rows.push({nama:nama.slice(0,120),stok,satuan:(parts[2]||'pcs').slice(0,20),min,exp});
  });
  return{rows,errs};
}
function countMsg(text,el){
  if(!String(text).trim()){el.textContent='';el.className='hint';return}
  const r=parseIsi(text);
  el.className='hint'+(r.errs.length?' er':'');
  el.textContent=r.rows.length+' barang terbaca'+(r.errs.length?' · '+r.errs[0]+(r.errs.length>1?' (+'+(r.errs.length-1)+' lainnya)':''):'');
}
function updateP3kCount(){}
/* ---- editor isi kotak: kartu per barang (tanpa mengetik format) ---- */
var edP3k,edPa;
const SATUAN=['pcs','bungkus','roll','botol','pasang','set','box','lembar','tube','strip'];
function makeIsiEditor(host,ta,countEl){
  let rows=[];
  const blank=()=>({nama:'',stok:1,satuan:'pcs',min:0,exp:''});
  const std=()=>parseIsi(P3K_STD).rows.map(r=>({nama:r.nama,stok:r.stok,satuan:r.satuan,min:r.min,exp:r.exp||''}));
  const clean=v=>String(v).replace(/[;|\t\r\n]+/g,' ').trim();
  const num=(v,d)=>{const n=parseInt(v,10);return isNaN(n)?d:Math.max(0,Math.min(99999,n))};
  function sync(){
    const ok=rows.filter(r=>clean(r.nama));
    ta.value=ok.map(r=>[clean(r.nama),num(r.stok,1),r.satuan||'pcs',num(r.min,0)].concat(r.exp?[r.exp]:[]).join(' ; ')).join('\n');
    const kosong=rows.length-ok.length;
    countEl.className='hint'+(kosong?' er':'');
    countEl.textContent=rows.length?(ok.length+' barang siap disimpan'+(kosong?' · '+kosong+' kartu belum diberi nama (tidak ikut disimpan)':'')):'';
  }
  function stp(f,val,cls,lbl){
    return `<div class="stp"><button type="button" data-a="dec" data-f="${f}" aria-label="Kurangi">&minus;</button><input class="${cls}" inputmode="numeric" pattern="[0-9]*" value="${val}" aria-label="${lbl}"><button type="button" data-a="inc" data-f="${f}" aria-label="Tambah">+</button></div>`;
  }
  const fmtExp=v=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(v||'');return m?m[3]+'/'+m[2]+'/'+m[1].slice(2):''};
  function moreLbl(r){
    const p=[];if(num(r.min,0)>0)p.push('min '+num(r.min,0));if(r.exp)p.push('exp '+fmtExp(r.exp));
    return 'Detail'+(p.length?' · '+p.join(', '):'')+(r.open?' ▴':' ▾');
  }
  function render(focusLast){
    const have=new Set(rows.map(r=>clean(r.nama).toLowerCase()));
    const quick=std().filter(r=>!have.has(r.nama.toLowerCase()));
    host.innerHTML=(rows.length?rows.map((r,i)=>{
      const units=SATUAN.includes(r.satuan)?SATUAN:SATUAN.concat(r.satuan);
      return `<div class="ir" data-i="${i}"><div class="irn"><input class="in-n" value="${esc(r.nama)}" placeholder="Nama barang, mis. Plester gulung" aria-label="Nama barang" autocomplete="off"><button type="button" class="btn dg" data-a="del" aria-label="Hapus barang ini">Hapus</button></div>
<div class="irg3">${stp('stok',r.stok,'in-s','Jumlah')}<select class="in-u" aria-label="Satuan">${units.map(u=>`<option${u===r.satuan?' selected':''}>${esc(u)}</option>`).join('')}</select><button type="button" class="mre" data-a="more">${esc(moreLbl(r))}</button></div>
<div class="irx"${r.open?'':' hidden'}><div><label>Ingatkan jika sisa kurang dari</label>${stp('min',r.min,'in-m','Stok minimum')}</div><div><label>Kadaluarsa (jika ada)</label><input type="date" class="in-e" value="${esc(r.exp)}"></div></div></div>`}).join('')
      :'<p class="hint">Belum ada barang. Tekan <b>Isi daftar standar</b>, atau <b>+ Tambah barang</b>.</p>')
      +'<div class="iact"><button type="button" class="btn sec iadd" data-a="add">+ Tambah barang</button>'
      +(quick.length?'<select class="qsel" aria-label="Tambah dari daftar standar"><option value="">+ Pilih dari daftar standar…</option>'+quick.map(r=>`<option value="${esc(r.nama)}">${esc(r.nama)}</option>`).join('')+'</select>':'')+'</div>';
    sync();
    if(focusLast){const l=host.querySelectorAll('.in-n');if(l.length)l[l.length-1].focus()}
  }
  host.addEventListener('click',e=>{
    const b=e.target.closest('[data-a]');if(!b)return;
    const a=b.dataset.a,card=b.closest('.ir'),i=card?+card.dataset.i:-1;
    if(a==='add'){rows.push(blank());render(true)}
    else if(a==='del'){rows.splice(i,1);render(false)}
    else if(a==='more'){const r=rows[i];r.open=!r.open;card.querySelector('.irx').hidden=!r.open;b.textContent=moreLbl(r)}
    else if(a==='inc'||a==='dec'){
      const f=b.dataset.f,inp=card.querySelector(f==='stok'?'.in-s':'.in-m');
      const v=Math.max(0,Math.min(99999,num(inp.value,f==='stok'?1:0)+(a==='inc'?1:-1)));
      rows[i][f]=v;inp.value=v;sync();if(f==='min')card.querySelector('.mre').textContent=moreLbl(rows[i]);
    }
  });
  host.addEventListener('input',e=>{
    const t=e.target,card=t.closest('.ir');if(!card)return;const r=rows[+card.dataset.i];
    if(t.classList.contains('in-n'))r.nama=t.value;
    else if(t.classList.contains('in-s')){t.value=t.value.replace(/\D/g,'').slice(0,5);r.stok=t.value}
    else if(t.classList.contains('in-m')){t.value=t.value.replace(/\D/g,'').slice(0,5);r.min=t.value}
    else if(t.classList.contains('in-u'))r.satuan=t.value;
    else if(t.classList.contains('in-e'))r.exp=t.value;
    if(t.classList.contains('in-m')||t.classList.contains('in-e'))card.querySelector('.mre').textContent=moreLbl(r);
    sync();
  });
  host.addEventListener('change',e=>{
    const t=e.target;
    if(t.classList.contains('qsel')){ // tambah cepat dari daftar
      const r=std().find(x=>x.nama===t.value);if(r){rows.push(r);render(false)}
      return;
    }
    const card=t.closest('.ir');if(!card)return;const r=rows[+card.dataset.i];
    if(t.classList.contains('in-s')){r.stok=num(t.value,1);t.value=r.stok;sync()}
    if(t.classList.contains('in-m')){r.min=num(t.value,0);t.value=r.min;sync()}
  });
  render();
  return{
    clear(){rows=[];render()},
    fillStd(){
      if(rows.some(r=>clean(r.nama))&&!confirm('Isi yang sudah ada akan diganti dengan daftar standar. Lanjutkan?'))return;
      rows=std();render();
    }
  };
}
edP3k=makeIsiEditor($('p3kRows'),$('p3kText'),$('p3kCount'));
$('p3kStd').onclick=()=>edP3k.fillStd();
$('p3kClr').onclick=()=>edP3k.clear();

/* ---- status stok ---- */
function isiState(x){
  const d=x.exp?daysTo(x.exp):null;
  return{out:x.stok<=0,low:x.stok>0&&x.min>0&&x.stok<x.min,expd:d!==null&&d<0,soon:d!==null&&d>=0&&d<=SOON,days:d};
}
function isiBadges(x){
  const s=isiState(x),b=[];
  if(s.out)b.push('<span class="bdg er">Habis</span>');else if(s.low)b.push('<span class="bdg wr">Menipis</span>');
  if(s.expd)b.push('<span class="bdg er">Kedaluwarsa</span>');else if(s.soon)b.push('<span class="bdg wr">Exp '+s.days+' hari</span>');
  return b.join(' ');
}
function kotakStat(it){
  let low=0,exp=0;
  (it.isi||[]).forEach(x=>{const s=isiState(x);if(s.out||s.low)low++;if(s.expd||s.soon)exp++});
  return{low,exp};
}

/* ---- toast (tampil di atas dialog yang sedang terbuka) ---- */
let toastT=0;
function toast(t,er,act){
  let d=$('toast');
  if(!d){d=document.createElement('div');d.id='toast';d.setAttribute('role','status')}
  const host=[...document.querySelectorAll('dialog[open]')].pop()||document.body;
  if(d.parentNode!==host)host.appendChild(d);
  d.textContent=t;d.className='toast'+(er?' er':'')+(act?' hasact':'');
  if(act){const b=document.createElement('button');b.type='button';b.className='tact2';b.textContent=act.t;b.onclick=()=>{d.classList.remove('on');act.f()};d.appendChild(b)}
  void d.offsetWidth;d.classList.add('on');
  clearTimeout(toastT);toastT=setTimeout(()=>d.classList.remove('on'),act?7000:er?6000:4500);
}

/* ---- operasi ke server / lokal ---- */
async function p3kCall(action,p){ // action: use | add | edit | del | log
  if(API){
    const r=await api(Object.assign({action:'p3k'+action[0].toUpperCase()+action.slice(1)},p));
    if(r.item){const k=items.findIndex(x=>x.kode===r.item.kode);if(k>=0)items[k]=r.item;else items.push(r.item)}
    return r;
  }
  return localP3k(action,p);
}
function localP3k(action,p){ // mode tanpa database bersama (data di browser)
  const it=items.find(i=>i.kode===p.kode);if(!it)throw new Error('Kotak tidak ditemukan');
  const isi=it.isi=it.isi||[],log=it.log=it.log||[],now=Date.now();
  const L=(x,n,t,oleh,cat)=>log.push({waktu:now,item:x.nama,jumlah:n,tipe:t,oleh:oleh||'',cat:cat||'',sisa:x.stok});
  if(action==='log')return{log:log.slice().reverse().slice(0,200)};
  if(action==='use'){
    const plan=[];
    (p.lines||[]).forEach(l=>{
      const n=parseInt(l.jumlah,10);if(!(n>0))return;
      const x=isi.find(y=>y.id===l.id);if(!x)throw new Error('Barang tidak ditemukan di kotak ini');
      if(plan.some(q=>q.x===x))throw new Error('Barang dobel di daftar');
      if(n>x.stok)throw new Error('Stok '+x.nama+' hanya '+x.stok+' '+(x.satuan||''));
      plan.push({x,n});
    });
    if(!plan.length)throw new Error('Isi jumlah yang dipakai');
    plan.forEach(({x,n})=>{x.stok-=n;L(x,n,'pakai',p.oleh,p.cat)});
  }else if(action==='add'){
    (p.list||[]).forEach(c=>{
      const ex=isi.find(y=>nz(y.nama)===nz(c.nama));
      if(ex){ex.stok+=c.stok;if(c.min)ex.min=c.min;if(c.exp)ex.exp=c.exp;if(c.stok)L(ex,c.stok,'isi ulang')}
      else{const x={id:uid(),nama:c.nama,satuan:c.satuan||'pcs',stok:c.stok,min:c.min||0,exp:c.exp||''};isi.push(x);if(x.stok)L(x,x.stok,'tambah')}
    });
  }else if(action==='edit'){
    const x=isi.find(y=>y.id===p.id);if(!x)throw new Error('Barang tidak ditemukan');
    const n=p.item,before=x.stok;
    Object.assign(x,{nama:n.nama,satuan:n.satuan||'pcs',stok:n.stok,min:n.min,exp:n.exp});
    if(n.stok!==before)L(x,n.stok-before,'koreksi');
  }else if(action==='del'){
    const k=isi.findIndex(y=>y.id===p.id);if(k<0)throw new Error('Barang tidak ditemukan');
    isi.splice(k,1);
  }
  if(log.length>300)log.splice(0,log.length-300);
  persist();
  return{item:it};
}
function afterP3k(kode){
  render();
  if($('dlgDetail').open&&dtCur===kode)showDetail(kode);
}

/* ---- panel pemakaian (dipakai di kartu Kotak P3K & di detail hasil scan) ---- */
function p3kUseHTML(it){
  const k=esc(it.kode),isi=(it.isi||[]).slice().sort((a,b)=>a.nama.localeCompare(b.nama));
  if(!isi.length)return `<div class="p3kuse" data-k="${k}"><p class="hint">Kotak ini belum ada isinya. Klik "Tambah isi" untuk memasukkan banyak barang sekaligus.</p></div>`;
  let who='';try{who=localStorage.getItem(LSW)||''}catch(e){}
  const rows=isi.map(x=>`<div class="ir" data-id="${esc(x.id)}"><div class="in"><b>${esc(x.nama)}</b> ${isiBadges(x)}<small>Stok <b>${x.stok}</b> ${esc(x.satuan||'')}${x.min?' · min '+x.min:''}${x.exp?' · exp '+esc(fmtID(x.exp)):''}</small></div><div class="ia"><input class="qn" type="number" min="0" max="${x.stok}" inputmode="numeric" placeholder="0"${x.stok<=0?' disabled':''} aria-label="Jumlah ${esc(x.nama)} yang dipakai"><button type="button" class="btn sec ib" data-ie="${esc(x.id)}" title="Edit" aria-label="Edit ${esc(x.nama)}"><svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button></div></div>`).join('');
  return `<div class="p3kuse" data-k="${k}"><p class="sub">Catat pemakaian</p><div class="irl">${rows}</div><div class="row"><div><label>Dipakai oleh *</label><input class="who" autocomplete="off" placeholder="Nama pemakai" value="${esc(who)}"></div><div><label>Keperluan / catatan</label><input class="note" placeholder="mis. luka ringan di lapangan"></div></div><div class="acts"><button type="button" class="btn p3kgo">Kurangi stok</button></div><div class="res" role="status"></div></div>`;
}
async function p3kSubmit(box,btn){
  const kode=box.dataset.k,it=items.find(i=>i.kode===kode),res=box.querySelector('.res');
  const say=(t,c)=>{res.textContent=t;res.className='res '+c};
  if(!it)return;
  const lines=[...box.querySelectorAll('.ir')].map(r=>({id:r.dataset.id,jumlah:parseInt(r.querySelector('.qn').value,10)||0})).filter(l=>l.jumlah>0);
  const who=box.querySelector('.who').value.trim(),note=box.querySelector('.note').value.trim();
  if(!lines.length){say('Isi jumlah barang yang dipakai.','er');return}
  if(who.length<2){say('Nama pemakai wajib diisi.','er');box.querySelector('.who').focus();return}
  for(const l of lines){const x=(it.isi||[]).find(y=>y.id===l.id);if(x&&l.jumlah>x.stok){say('Stok '+x.nama+' hanya '+x.stok+' '+(x.satuan||'')+'.','er');return}}
  const names=lines.map(l=>{const x=(it.isi||[]).find(y=>y.id===l.id);return(x?x.nama:'?')+' ×'+l.jumlah}).join(', ');
  btn.disabled=true;say('Menyimpan…','mu');
  try{
    const saved=(await p3kCall('use',{kode,lines,oleh:who,cat:note})).item||it;
    try{localStorage.setItem(LSW,who)}catch(e){}
    const warn=lines.map(l=>(saved.isi||[]).find(y=>y.id===l.id)).filter(x=>x&&(x.stok<=0||(x.min>0&&x.stok<x.min))).map(x=>x.nama+(x.stok<=0?' habis':' menipis'));
    afterP3k(kode);
    toast('Tercatat: '+names+' · oleh '+who+(warn.length?' · Perlu isi ulang: '+warn.join(', '):''));
  }catch(err){
    say(err&&err.message||'Gagal menyimpan. Periksa koneksi.','er');btn.disabled=false;
    if(API)refresh().catch(()=>{});
  }
}

/* ---- kartu Kotak P3K ---- */
const p3kOpen=new Set();let p3kSig='';
function snapUse(root){
  const o={};
  root.querySelectorAll('.p3kuse').forEach(b=>{
    const q={};b.querySelectorAll('.ir').forEach(r=>{const v=r.querySelector('.qn').value;if(v)q[r.dataset.id]=v});
    const w=b.querySelector('.who'),n=b.querySelector('.note');
    o[b.dataset.k]={q,who:w?w.value:'',note:n?n.value:''};
  });
  return o;
}
function restoreUse(root,o){
  root.querySelectorAll('.p3kuse').forEach(b=>{
    const s=o[b.dataset.k];if(!s)return;
    b.querySelectorAll('.ir').forEach(r=>{if(s.q[r.dataset.id])r.querySelector('.qn').value=s.q[r.dataset.id]});
    const w=b.querySelector('.who'),n=b.querySelector('.note');
    if(w&&s.who)w.value=s.who;if(n&&s.note)n.value=s.note;
  });
}
const PKI={
  p:'<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/>',
  a:'<path d="M12 5v14M5 12h14"/>',
  r:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  e:'<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  d:'<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'
};
function kotakHTML(it){
  const k=esc(it.kode),st=kotakStat(it),n=(it.isi||[]).length;
  const badges=(st.low?`<span class="bdg wr">${st.low} perlu isi ulang</span>`:'')+(st.exp?`<span class="bdg er">${st.exp} kedaluwarsa/segera</span>`:'');
  const ib=(pk,tt,ic,tx,cls)=>`<button type="button" class="btn ${cls||'sec'} ib" data-pk="${pk}" data-k="${k}" title="${tt}" aria-label="${tt}"><svg viewBox="0 0 24 24">${ic}</svg><span>${tx}</span></button>`;
  return `<details class="kotak" data-k="${k}"${p3kOpen.has(it.kode)?' open':''}><summary><span class="kc">${k}</span><b>${esc(it.nama)}</b><small>${esc(it.lokasi||'tanpa lokasi')} · ${n} jenis isi</small><span class="kb">${badges}</span></summary><div class="kbody">${p3kUseHTML(it)}<div class="acts kact">${ib('label','Cetak label',PKI.p,'Label')}${ib('pdf','Cetak daftar isi (PDF)',PKI.p,'Daftar PDF')}${ib('add','Tambah isi',PKI.a,'Tambah isi')}${ib('log','Riwayat pemakaian',PKI.r,'Riwayat')}${ib('edit','Edit kotak',PKI.e,'Edit')}${ib('del','Hapus kotak',PKI.d,'Hapus','dg')}</div></div></details>`;
}
function renderP3k(){
  const ks=items.filter(i=>isP3K(i.kat)).sort((a,b)=>a.kode.localeCompare(b.kode));
  $('p3kCard').hidden=!(ks.length||Object.keys(CATS).some(isP3K));
  const sig=JSON.stringify(ks.map(k=>[k.kode,k.nama,k.lokasi,k.pic,k.ket,k.diubah,k.isi||[]]));
  if(sig===p3kSig)return; // tidak ada perubahan: jangan gambar ulang (agar isian yang sedang diketik tidak hilang)
  p3kSig=sig;
  const snap=snapUse($('p3kList'));
  let low=0,exp=0;ks.forEach(k=>{const s=kotakStat(k);low+=s.low;exp+=s.exp});
  $('p3kStat').textContent=ks.length+' kotak';
  $('p3kAlerts').innerHTML=(low?`<span class="chip wr static">Perlu isi ulang: <b>${low}</b> barang</span>`:'')+(exp?`<span class="chip er static">Kedaluwarsa / segera: <b>${exp}</b> barang</span>`:'');
  $('p3kEmpty').hidden=ks.length>0;
  $('p3kList').innerHTML=ks.map(kotakHTML).join('');
  restoreUse($('p3kList'),snap);
}
$('p3kList').addEventListener('toggle',e=>{
  const d=e.target;
  if(d.classList&&d.classList.contains('kotak')){if(d.open)p3kOpen.add(d.dataset.k);else p3kOpen.delete(d.dataset.k)}
},true);

document.addEventListener('click',e=>{
  const go=e.target.closest('.p3kgo');if(go){p3kSubmit(go.closest('.p3kuse'),go);return}
  const ie=e.target.closest('[data-ie]');if(ie){openP3kItem(ie.closest('.p3kuse').dataset.k,ie.dataset.ie);return}
  const pk=e.target.closest('[data-pk]');if(!pk)return;
  const k=pk.dataset.k,a=pk.dataset.pk;
  if(a==='label'){const it=items.find(i=>i.kode===k);if(!it)return;lastItem=it;label(it);go('label')}
  if(a==='pdf')printP3kDoc(k);
  if(a==='add')openP3kAdd(k);
  if(a==='log')showP3kLog(k);
  if(a==='edit')startEdit(k);
  if(a==='del')delKotak(k);
});
async function delKotak(k){
  const it=items.find(i=>i.kode===k);if(!it)return;
  if(!confirm('Hapus kotak '+k+' ('+it.nama+') beserta seluruh isinya?'))return;
  try{
    if(API)await api({action:'delete',kode:k});
    items=items.filter(i=>i.kode!==k);if(!API)persist();
    if(editing===k)endEdit(true);
    if(lastItem&&lastItem.kode===k){lastItem=null;label(null)}
    p3kOpen.delete(k);render();toast('Dihapus: '+k);
  }catch(err){toast('Gagal menghapus: '+(err&&err.message||'periksa koneksi'),1)}
}


/* ---- cetak daftar isi kotak P3K (A4, simpan sebagai PDF) ---- */
function p3kDocHTML(it){
  const org=(window.CONFIG&&CONFIG.ORG)||'';
  const isi=(it.isi||[]).slice().sort((a,b)=>String(a.nama).localeCompare(String(b.nama)));
  const kv=(k,val,w)=>`<div${w?' class="w"':''}><span class="k">${k}</span><span class="v">${val}</span></div>`;
  const v=x=>esc(x||'-');
  let out=0,low=0,expd=0,soon=0;
  const rows=isi.map((x,i)=>{
    const st=isiState(x),tag=[];
    if(st.out){out++;tag.push('<span class="kr">Habis</span>')}else if(st.low){low++;tag.push('<span class="kk">Menipis</span>')}
    if(st.expd){expd++;tag.push('<span class="kr">Kedaluwarsa</span>')}else if(st.soon){soon++;tag.push('<span class="kk">Exp '+st.days+' hari</span>')}
    return `<tr><td class="c">${i+1}</td><td><b>${esc(x.nama)}</b></td><td class="c">${esc(x.stok)} ${esc(x.satuan||'')}</td><td class="c">${x.min?esc(x.min):'-'}</td><td class="c">${x.exp?esc(fmtID(x.exp)):'-'}</td><td>${tag.join('<br>')||'OK'}</td><td class="c"><i class="cb"></i>Ada <i class="cb"></i>Kurang</td><td class="note"></td></tr>`;
  }).join('');
  const sig=(role,name)=>`<div class="sg"><div class="rl">${role}</div><div class="sp"></div><div class="nm">${name?esc(name):'(................................)'}</div><small>Tanggal: ....................</small></div>`;
  return `<div class="doc multi">
  <div class="dh"><img class="dlogo" src="${LOGO}" alt=""><div class="dt">${org?`<div class="org">${esc(org)}</div>`:''}<h1>DAFTAR ISI KOTAK P3K</h1><div class="no">No. ${esc(it.kode)} · Dicetak ${esc(fmtID(today()))}</div></div><div class="qr dqr"></div></div>
  <h2>A. Data kotak</h2>
  <div class="kv">${kv('Kode kotak',esc(it.kode))}${kv('Nama kotak',v(it.nama))}${kv('Lokasi',v(it.lokasi))}${kv('PIC',v(it.pic))}${kv('Tgl registrasi',v(fmtID(it.tgl)))}${kv('Jumlah jenis isi',esc(isi.length))}</div>
  <div class="sumline">Habis <b>${out}</b> · Menipis <b>${low}</b> · Kedaluwarsa <b>${expd}</b> · Segera kedaluwarsa <b>${soon}</b></div>
  <h2>B. Daftar isi &amp; pemeriksaan <span class="sm">(centang saat pemeriksaan fisik)</span></h2>
  <table class="lt pk"><thead><tr><th>No</th><th>Nama barang</th><th>Stok tercatat</th><th>Min</th><th>Kadaluarsa</th><th>Status</th><th>Hasil cek</th><th>Catatan</th></tr></thead><tbody>${rows}</tbody></table>
  <h2>C. Pemeriksaan <span class="sm">(diisi saat dicek)</span></h2>
  <div class="kv"><div class="w"><span class="k">Tanggal pemeriksaan</span><span class="ln"></span></div><div class="w"><span class="k">Catatan umum</span><span class="ln wide"></span></div></div>
  <div class="sig">${sig('Pemeriksa','')}${sig('PIC kotak',it.pic)}</div>
  <div class="dfoot">Dokumen ini dibuat dari aplikasi Registrasi Kode Barang. Stok sesuai data saat dicetak.</div>
 </div>`;
}
function printP3kDoc(kode){
  const it=items.find(i=>i.kode===kode);
  if(!it){msg('Kotak tidak ditemukan.',1);return}
  if(!(it.isi||[]).length){toast('Kotak ini belum punya isi.',1);return}
  const pa=$('printArea');pa.innerHTML=p3kDocHTML(it);
  drawCode(pa,it);
  document.title='Daftar-Isi-P3K-'+it.kode;
  doPrint();
}

/* ---- dialog: tambah isi (banyak sekaligus) ---- */
let paKode=null;
function openP3kAdd(k){
  const it=items.find(i=>i.kode===k);if(!it)return;
  paKode=k;$('paKode').textContent=k;$('paNama').textContent=it.nama;
  edPa.clear();$('paErr').textContent='';
  $('dlgP3kAdd').showModal();
}
edPa=makeIsiEditor($('paRows'),$('paText'),$('paCount'));
$('paStd').onclick=()=>edPa.fillStd();
$('fP3kAdd').onsubmit=async e=>{
  e.preventDefault();
  const r=parseIsi($('paText').value);
  if(r.errs.length){$('paErr').textContent=r.errs[0]+(r.errs.length>1?' (+'+(r.errs.length-1)+' kesalahan lain)':'');return}
  if(!r.rows.length){$('paErr').textContent='Tulis minimal satu barang.';return}
  const ok=$('paOk');ok.disabled=true;ok.textContent='Menyimpan…';
  try{
    await p3kCall('add',{kode:paKode,list:r.rows});
    $('dlgP3kAdd').close();afterP3k(paKode);
    toast(r.rows.length+' barang ditambahkan ke '+paKode);
  }catch(err){$('paErr').textContent='Gagal menyimpan: '+(err&&err.message||'periksa koneksi')}
  finally{ok.disabled=false;ok.textContent='Tambahkan'}
};

/* ---- dialog: edit satu isi ---- */
let piCur=null;
function openP3kItem(k,id){
  const it=items.find(i=>i.kode===k),x=it&&(it.isi||[]).find(y=>y.id===id);if(!x)return;
  piCur={k,id};$('piKode').textContent=k;
  $('piNama').value=x.nama;$('piStok').value=x.stok;$('piSat').value=x.satuan||'';$('piMin').value=x.min||0;$('piExp').value=x.exp||'';
  $('piErr').textContent='';$('dlgP3kItem').showModal();
}
$('fP3kItem').onsubmit=async e=>{
  e.preventDefault();if(!piCur)return;
  const nama=$('piNama').value.trim();
  if(!nama){$('piErr').textContent='Nama barang wajib diisi.';return}
  const n=v=>Math.max(0,Math.min(99999,parseInt(v,10)||0));
  const item={nama,satuan:$('piSat').value.trim()||'pcs',stok:n($('piStok').value),min:n($('piMin').value),exp:$('piExp').value||''};
  const ok=$('piOk');ok.disabled=true;
  try{await p3kCall('edit',{kode:piCur.k,id:piCur.id,item});$('dlgP3kItem').close();afterP3k(piCur.k);toast('Isi kotak diperbarui')}
  catch(err){$('piErr').textContent='Gagal menyimpan: '+(err&&err.message||'periksa koneksi')}
  finally{ok.disabled=false}
};
$('piDel').onclick=async()=>{
  if(!piCur||!confirm('Hapus "'+$('piNama').value+'" dari kotak ini?'))return;
  try{await p3kCall('del',{kode:piCur.k,id:piCur.id});$('dlgP3kItem').close();afterP3k(piCur.k);toast('Dihapus dari kotak')}
  catch(err){$('piErr').textContent='Gagal menghapus: '+(err&&err.message||'periksa koneksi')}
};

/* ---- dialog: riwayat pemakaian ---- */
const LOGT={pakai:'Dipakai','isi ulang':'Isi ulang',tambah:'Isi awal',koreksi:'Koreksi'};
async function showP3kLog(k){
  $('plKode').textContent=k;$('plBody').innerHTML='<p class="hint">Memuat…</p>';
  if(!$('dlgP3kLog').open)$('dlgP3kLog').showModal();
  try{
    const it0=items.find(i=>i.kode===k);
    const rows=(await (it0&&it0.consumable?stokCall('log',{kode:k}):p3kCall('log',{kode:k}))).log||[];
    const amt=x=>x.tipe==='pakai'?'−'+Math.abs(x.jumlah):(x.jumlah>0?'+':'')+x.jumlah;
    $('plBody').innerHTML=rows.length
      ?`<div class="tw"><table><thead><tr><th>Waktu</th><th>Jenis</th><th>Barang</th><th>Jumlah</th><th>Oleh</th><th>Catatan</th><th>Sisa</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(fmtDT(+x.waktu))}</td><td>${esc(LOGT[x.tipe]||x.tipe)}</td><td>${esc(x.item)}</td><td>${esc(amt(x))}</td><td>${esc(x.oleh)}</td><td>${esc(x.cat)}</td><td>${esc(x.sisa)}</td></tr>`).join('')}</tbody></table></div>`
      :'<p class="hint">Belum ada pemakaian tercatat.</p>';
  }catch(err){$('plBody').innerHTML='<p class="err">Gagal memuat: '+esc(err&&err.message||'periksa koneksi')+'</p>'}
}

/* ================= stok material consumable ================= */
async function stokCall(action,p){ // action: pakai | tambah | koreksi | log
  if(API){
    const r=await api(Object.assign({action:'stok'+action[0].toUpperCase()+action.slice(1)},p));
    if(r.item){const k=items.findIndex(x=>x.kode===r.item.kode);if(k>=0)items[k]=r.item;else items.push(r.item)}
    return r;
  }
  return localStok(action,p);
}
function localStok(action,p){ // mode tanpa database bersama (data di browser)
  const it=items.find(i=>i.kode===p.kode);if(!it||!it.consumable)throw new Error('Barang ini bukan material consumable');
  const log=it.log=it.log||[],now=Date.now();
  const L=(n,t)=>log.push({waktu:now,item:it.nama,jumlah:n,tipe:t,oleh:p.oleh||'',cat:p.cat||'',sisa:it.stok});
  if(action==='log')return{log:log.slice().reverse().slice(0,200)};
  const n=parseInt(p.jumlah,10);
  if(action==='pakai'){
    if(!(n>0))throw new Error('Isi jumlah yang dipakai');
    if(n>it.stok)throw new Error('Stok '+it.nama+' hanya '+it.stok+' '+(it.satuan||''));
    it.stok-=n;L(n,'pakai');
  }else if(action==='tambah'){
    if(!(n>0))throw new Error('Isi jumlah yang ditambahkan');
    it.stok=Math.min(99999,it.stok+n);L(n,'isi ulang');
  }else if(action==='koreksi'){
    const s=parseInt(p.stok,10);if(!(s>=0))throw new Error('Isi jumlah stok yang benar');
    if(s!==it.stok){const b=it.stok;it.stok=s;L(s-b,'koreksi')}
  }
  if(log.length>300)log.splice(0,log.length-300);
  persist();return{item:it};
}
let stCur=null,stMode='pakai';
const ST_T={pakai:['Catat pemakaian','Jumlah dipakai','Simpan pemakaian'],tambah:['Isi ulang stok','Jumlah ditambahkan','Simpan isi ulang'],koreksi:['Koreksi stok','Stok sebenarnya (hasil hitung)','Simpan koreksi']};
function openStok(k,mode){
  const it=items.find(i=>i.kode===k);if(!it||!it.consumable)return;
  stCur=k;stMode=mode;
  $('stKode').textContent=k;$('stNama').textContent=it.nama+' · stok '+it.stok+' '+(it.satuan||'');
  $('stTitle').textContent=ST_T[mode][0];$('stJmlLbl').textContent=ST_T[mode][1];$('stOk').textContent=ST_T[mode][2];
  $('stJml').value=mode==='koreksi'?it.stok:'';$('stJml').min=mode==='koreksi'?0:1;
  let who='';try{who=localStorage.getItem(LSW)||''}catch(e){}
  $('stOleh').value=who;$('stCat').value='';$('stErr').textContent='';
  $('dlgStok').showModal();
}
$('fStok').onsubmit=async e=>{
  e.preventDefault();
  const it=items.find(i=>i.kode===stCur);if(!it)return;
  const n=parseInt($('stJml').value,10),oleh=$('stOleh').value.trim(),note=$('stCat').value.trim();
  if(!(n>=0)||(stMode!=='koreksi'&&n<1)){$('stErr').textContent='Isi jumlah dengan angka yang benar.';return}
  if(stMode==='pakai'&&oleh.length<2){$('stErr').textContent='Nama pemakai wajib diisi.';$('stOleh').focus();return}
  const ok=$('stOk'),t0=ok.textContent;ok.disabled=true;ok.textContent='Menyimpan…';
  try{
    const p=stMode==='koreksi'?{kode:stCur,stok:n,cat:note}:{kode:stCur,jumlah:n,oleh,cat:note};
    const saved=(await stokCall(stMode,p)).item||it;
    if(oleh)try{localStorage.setItem(LSW,oleh)}catch(err){}
    $('dlgStok').close();render();
    if($('dlgDetail').open&&dtCur===stCur)showDetail(stCur);
    const low=saved.stok<=0?' · stok HABIS':(saved.min>0&&saved.stok<saved.min?' · stok menipis':'');
    toast('Stok '+saved.nama+': '+saved.stok+' '+(saved.satuan||'')+low,saved.stok<=0);
  }catch(err){
    $('stErr').textContent=err&&err.message||'Gagal menyimpan. Periksa koneksi.';
    if(API)refresh().catch(()=>{});
  }finally{ok.disabled=false;ok.textContent=t0}
};

/* ================= Toolbox: pinjam / kembalikan banyak barang sekaligus ================= */
let tbCart=[],tbTab='pinjam';
const tbItem=k=>items.find(i=>i.kode===k);
const tbWarnOf=it=>{const w=[];if(it.kondisi&&it.kondisi!=='Baik')w.push(it.kondisi);if(kalState(it).k==='lewat')w.push('kalibrasi lewat');return w};
function localDok(tgl){
  const pre='PJM-'+String(tgl).replace(/-/g,'').slice(2)+'-';let max=0;
  items.forEach(i=>[i.pinjam&&i.pinjam.dok].concat((i.riwayat||[]).map(r=>r.dok)).forEach(d=>{
    if(d&&d.startsWith(pre)){const n=parseInt(d.slice(pre.length),10);if(n>max)max=n}}));
  return pre+String(max+1).padStart(3,'0');
}
function itemsOfDok(dok){return items.filter(i=>(i.pinjam&&i.pinjam.dok===dok)||(i.riwayat||[]).some(r=>r.dok===dok)).sort((a,b)=>a.kode.localeCompare(b.kode))}
function loanRecOf(i,dok){return i.pinjam&&i.pinjam.dok===dok?i.pinjam:(i.riwayat||[]).find(r=>r.dok===dok)}
function mergeItems(list){(list||[]).forEach(n=>{const k=items.findIndex(x=>x.kode===n.kode);if(k>=0)items[k]=Object.assign({},items[k],n);else items.push(n)})}

/* ---- panggilan server / lokal ---- */
async function tbBatchPinjam(kodes,pj){
  if(API){const r=await api({action:'pinjamBatch',kodes,pinjam:pj});
    // key pinjam yang hilang di server harus ikut hilang di sini
    mergeItems(r.items);return r}
  const bad=kodes.filter(k=>!tbItem(k)||tbItem(k).pinjam);
  if(bad.length)throw new Error(bad.join(', ')+' sudah dipinjam / tidak ditemukan');
  const dok=localDok(pj.tgl);
  kodes.forEach(k=>{const it=tbItem(k);it.pinjam=Object.assign({},pj,{dok});it.diubah=Date.now()});
  persist();return{dok,items:[]};
}
async function tbBatchKembali(list,kembali){
  if(API){const r=await api({action:'kembaliBatch',list,kembali});
    (r.items||[]).forEach(n=>{const k=items.findIndex(x=>x.kode===n.kode);if(k>=0)items[k]=n;else items.push(n)}); // ganti penuh: key pinjam hilang
    return r}
  list.forEach(l=>{
    const it=tbItem(l.kode);if(!it||!it.pinjam)throw new Error(l.kode+' tidak sedang dipinjam');
    if(kembali<it.pinjam.tgl)throw new Error(l.kode+': tanggal kembali lebih awal dari tanggal pinjam');
  });
  list.forEach(l=>{
    const it=tbItem(l.kode),kon=KONDISI.includes(l.kondisi)?l.kondisi:it.kondisi;
    it.riwayat=[...(it.riwayat||[]),Object.assign({},it.pinjam,{kembali,kondisiKembali:kon,catKembali:l.cat||''})].slice(-50);
    it.kondisi=kon;delete it.pinjam;it.diubah=Date.now();
  });
  persist();return{items:[]};
}

/* ---- buka / tab ---- */
function openToolbox(tab){
  tbSetTab(tab||'pinjam');
  const orang=topCounts(i=>[i.pinjam&&i.pinjam.oleh,...(i.riwayat||[]).map(r=>r.oleh)]);
  $('tbOlehList').innerHTML=orang.slice(0,40).map(n=>`<option value="${esc(n)}">`).join('');
  $('tbProyekList').innerHTML=topCounts(i=>[i.pinjam&&i.pinjam.proyek,...(i.riwayat||[]).map(r=>r.proyek)]).slice(0,40).map(n=>`<option value="${esc(n)}">`).join('');
  $('tbQuick').innerHTML=QUICK.map(([t,d])=>`<button type="button" class="qc" data-d="${d}">${t}</button>`).join('');
  if(!$('tbTgl').value)$('tbTgl').value=today();
  try{$('tbPrint').checked=localStorage.getItem('kode-barang-tbprint')!=='0'}catch(e){}
  $('tbErr').textContent='';$('tbFind').value='';
  tbDur();tbRender();
  if(!$('dlgToolbox').open)$('dlgToolbox').showModal();
}
function tbSetTab(t){
  tbTab=t;
  document.querySelectorAll('#dlgToolbox .tbtabs .chip').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));
  $('tbPinjam').hidden=t!=='pinjam';$('tbKembali').hidden=t!=='kembali';
  $('tbSub').textContent=t==='pinjam'?'Pinjamkan beberapa alat sekaligus dalam satu formulir':'Kembalikan beberapa alat sekaligus (boleh sebagian)';
  if(t==='kembali')tbGrpFill();
}
$('tbBtn').onclick=()=>openToolbox('pinjam');
document.querySelector('#dlgToolbox .tbtabs').onclick=e=>{const b=e.target.closest('.chip');if(b)tbSetTab(b.dataset.tab)};

/* ---- tab Pinjam: keranjang ---- */
function tbDur(){
  const tgl=$('tbTgl').value||today(),ren=$('tbRen').value,el=$('tbDur');
  el.classList.remove('bad');
  document.querySelectorAll('#tbQuick .qc').forEach(b=>{const d=+b.dataset.d;b.classList.toggle('on',d<0?!ren:ren===addDays(tgl,d))});
  if(!ren){el.innerHTML='Tanpa batas waktu — tidak akan ditandai <b>telat</b>.';return}
  const n=diffDays(tgl,ren);
  if(n<0){el.classList.add('bad');el.textContent='Rencana kembali lebih awal dari tanggal pinjam.';return}
  el.innerHTML='Durasi pinjam: <b>'+(n===0?'hari ini juga':n+' hari')+'</b> · kembali '+esc(fmtID(ren));
}
$('tbQuick').onclick=e=>{const b=e.target.closest('.qc');if(!b)return;const d=+b.dataset.d;$('tbRen').value=d<0?'':addDays($('tbTgl').value||today(),d);tbDur()};
$('tbTgl').oninput=$('tbRen').oninput=tbDur;

function tbAdd(kode){ // -> {s:'ok'|'dup'|'busy'|'none'|'p3k', it}
  const it=tbItem(kode);
  if(!it)return{s:'none',kode};
  if(!canLoan(it.kat))return{s:'noloan',it};
  if(it.pinjam)return{s:'busy',it};
  if(tbCart.includes(kode))return{s:'dup',it};
  if(tbCart.length>=60)return{s:'full',it};
  tbCart.push(kode);return{s:'ok',it};
}
function tbFillSel(){
  const q=nz($('tbFind').value);
  const list=tools().filter(i=>canLoan(i.kat)&&!i.pinjam&&!tbCart.includes(i.kode)&&(!q||[i.kode,i.nama,i.merk,i.tipe,i.sn,i.lokasi].join(' ').toLowerCase().includes(q)))
    .sort((a,b)=>String(a.nama).localeCompare(String(b.nama)));
  const g=new Map();list.forEach(i=>{const k=catName(i.kat);if(!g.has(k))g.set(k,[]);g.get(k).push(i)});
  const opt=i=>{
    const w=tbWarnOf(i),mt=[i.merk,i.tipe].filter(Boolean).join(' ');
    return `<option value="${esc(i.kode)}">${esc(i.nama)}${mt?' · '+esc(mt):''} — ${esc(i.kode)}${w.length?' ⚠ '+esc(w.join(', ')):''}</option>`;
  };
  $('tbSel').innerHTML='<option value="">'+(list.length?'▾ Pilih alat dari daftar ('+list.length+' tersedia)':'Tidak ada alat tersedia yang cocok')+'</option>'
    +[...g.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,a])=>`<optgroup label="${esc(k)}">${a.map(opt).join('')}</optgroup>`).join('');
}
function tbRender(){
  tbCart=tbCart.filter(k=>{const it=tbItem(k);return it&&!it.pinjam});
  tbFillSel();
  $('tbCount').textContent=tbCart.length?'('+tbCart.length+')':'';
  $('tbCart').innerHTML=tbCart.length?tbCart.map(k=>{
    const it=tbItem(k),w=tbWarnOf(it),mt=[it.merk,it.tipe].filter(Boolean).join(' / ');
    return `<div class="tbit"><div class="tbi"><code>${esc(it.kode)}</code><b>${esc(it.nama)}</b><small>${esc([mt,it.sn&&'S/N '+it.sn,it.lokasi].filter(Boolean).join(' · '))}</small>${w.length?`<span class="bdg wr">${esc(w.join(' · '))}</span>`:''}</div><button type="button" class="btn dg" data-rm="${esc(it.kode)}" aria-label="Keluarkan ${esc(it.kode)}">Keluarkan</button></div>`;
  }).join(''):'<div class="lsempty">Belum ada barang. Pilih dari dropdown, ketik lalu Enter, scan QR, atau ambil dari centang tabel.</div>';
  $('tbSelTbl').textContent='Dari centang tabel ('+sel.size+')';$('tbSelTbl').disabled=!sel.size;
  $('tbOk').textContent=tbCart.length?'Pinjamkan '+tbCart.length+' barang':'Pinjamkan';
  $('tbOk').disabled=!tbCart.length;
  const w=tbCart.map(tbItem).filter(Boolean).filter(i=>tbWarnOf(i).length);
  $('tbWarn').hidden=!w.length;
  $('tbWarn').textContent=w.length?w.length+' barang perlu diperhatikan: '+w.slice(0,3).map(i=>i.kode+' ('+tbWarnOf(i).join(', ')+')').join('; ')+(w.length>3?' …':''):'';
}
function tbAddMsg(r){
  const m={ok:'Ditambahkan: '+(r.it&&r.it.nama),dup:'Sudah ada di daftar.',busy:(r.it&&r.it.kode)+' sedang dipinjam oleh '+(r.it&&r.it.pinjam&&r.it.pinjam.oleh)+'.',
    none:'Kode '+r.kode+' tidak terdaftar.',noloan:'Barang ini ('+(r.it?catName(r.it.kat):'')+') tidak untuk dipinjam.',full:'Maksimal 60 barang per transaksi.'};
  return m[r.s];
}
$('tbSel').onchange=()=>{const v=$('tbSel').value;if(!v)return;const r=tbAdd(v);$('tbErr').textContent=r.s==='ok'?'':tbAddMsg(r);tbRender()};
$('tbFind').oninput=tbFillSel;
$('tbFind').onkeydown=e=>{ // ketik kode / nama lalu Enter -> tambah yang pertama cocok
  if(e.key!=='Enter')return;e.preventDefault();
  const v=$('tbFind').value.trim();if(!v)return;
  let kode=scanKode(v);
  if(!kode){const opt=$('tbSel').querySelectorAll('option[value]:not([value=""])');if(opt.length)kode=opt[0].value}
  if(!kode){$('tbErr').textContent='Tidak ada alat yang cocok.';return}
  const r=tbAdd(kode);$('tbErr').textContent=r.s==='ok'?'':tbAddMsg(r);
  $('tbFind').value='';tbRender(); // kotak cari selalu dikosongkan agar daftar dropdown kembali penuh
};
$('tbCart').onclick=e=>{const b=e.target.closest('[data-rm]');if(!b)return;tbCart=tbCart.filter(k=>k!==b.dataset.rm);tbRender()};
$('tbClear').onclick=()=>{tbCart=[];tbRender()};
$('tbSelTbl').onclick=()=>{
  let n=0,skip=0;[...sel].forEach(k=>{const r=tbAdd(k);if(r.s==='ok')n++;else if(r.s!=='dup')skip++});
  $('tbErr').textContent=skip?skip+' barang dilewati (sedang dipinjam / tidak bisa dipinjam).':'';
  tbRender();
};
$('bulkPinjam').onclick=()=>{
  if(!sel.size)return;
  openToolbox('pinjam');
  $('tbSelTbl').click();
};
$('tbScan').onclick=()=>openScan('cart');
$('dlgScan').addEventListener('close',()=>{if($('dlgToolbox').open&&tbTab==='pinjam')tbRender()});
function tbScanHit(kode){ // dipanggil handleScan (mode 'cart'): kamera tetap menyala
  const r=tbAdd(kode),a=$('scInfo');
  a.className='scinfo '+(r.s==='ok'?'ok':r.s==='dup'?'mu':'warn');
  a.textContent=(r.s==='ok'?'✓ '+r.it.kode+' · '+r.it.nama:tbAddMsg(r))+'  ·  '+tbCart.length+' di daftar';
  a.hidden=false;$('scErr').textContent='';
  try{navigator.vibrate&&navigator.vibrate(r.s==='ok'?60:[40,60,40])}catch(e){}
}

$('tbPinjam').onsubmit=async e=>{
  e.preventDefault();
  const err=t=>{$('tbErr').textContent=t};
  const oleh=$('tbOleh').value.trim(),tgl=$('tbTgl').value||today(),rencana=$('tbRen').value;
  if(!tbCart.length){err('Tambahkan minimal satu barang.');return}
  if(!oleh){err('Nama peminjam wajib diisi.');$('tbOleh').focus();return}
  if(rencana&&rencana<tgl){err('Rencana kembali tidak boleh lebih awal dari tanggal pinjam.');return}
  const w=tbCart.map(tbItem).filter(i=>i&&tbWarnOf(i).length);
  if(w.length&&!confirm('Peringatan:\n'+w.map(i=>'• '+i.kode+' '+i.nama+' — '+tbWarnOf(i).join(', ')).join('\n')+'\n\nTetap dipinjamkan?'))return;
  const pj={oleh,proyek:$('tbProyek').value.trim(),tgl,rencana,cat:$('tbCat').value.trim()};
  const wantPrint=$('tbPrint').checked;try{localStorage.setItem('kode-barang-tbprint',wantPrint?'1':'0')}catch(x){}
  const ok=$('tbOk'),label0=ok.textContent;ok.disabled=true;ok.textContent='Menyimpan…';err('');
  try{
    const kodes=tbCart.slice(),r=await tbBatchPinjam(kodes,pj);
    tbCart=[];['tbOleh','tbProyek','tbRen','tbCat'].forEach(k=>$(k).value='');sel.clear();
    render();tbRender();
    toast(kodes.length+' barang dipinjamkan ke '+oleh+' · '+r.dok);
    if(wantPrint){$('dlgToolbox').close();setTimeout(()=>printLoanMulti(r.dok),250)}
  }catch(ex){err('Gagal menyimpan: '+(ex&&ex.message||'periksa koneksi'));ok.textContent=label0;ok.disabled=false;if(API)refresh().then(tbRender).catch(()=>{})}
};

/* ---- tab Kembalikan ---- */
function tbGroups(){
  const m=new Map();
  items.filter(i=>i.pinjam).forEach(i=>{
    const p=i.pinjam,key=p.dok||'single:'+nz(p.oleh);
    let g=m.get(key);if(!g){g={key,dok:p.dok||'',oleh:p.oleh,proyek:p.proyek,tgl:p.tgl,list:[]};m.set(key,g)}
    g.list.push(i);
  });
  return[...m.values()].sort((a,b)=>String(b.tgl).localeCompare(String(a.tgl)));
}
function tbGrpFill(){
  const cur=$('tbGrp').value,gs=tbGroups();
  $('tbGrp').innerHTML=gs.length?gs.map(g=>`<option value="${esc(g.key)}">${esc(g.oleh)}${g.proyek?' · '+esc(g.proyek):''} — ${g.list.length} barang${g.dok?' · '+esc(g.dok):''}</option>`).join('')
    :'<option value="">Tidak ada barang yang sedang dipinjam</option>';
  if(gs.some(g=>g.key===cur))$('tbGrp').value=cur;
  if(!$('tbKbTgl').value)$('tbKbTgl').value=today();
  tbKbRender();
}
function tbCurGrp(){return tbGroups().find(g=>g.key===$('tbGrp').value)}
function tbKbRender(){
  const g=tbCurGrp();
  $('tbKbOk').disabled=!g;$('tbReprint').hidden=!(g&&g.dok);
  if(!g){$('tbGrpInfo').textContent='';$('tbKbList').innerHTML='<div class="lsempty">Tidak ada barang yang sedang dipinjam.</div>';tbKbCount();return}
  $('tbGrpInfo').textContent='Dipinjam sejak '+fmtID(g.tgl)+(g.dok?' · No. '+g.dok:'')+'. Centang barang yang dikembalikan, sisanya tetap tercatat dipinjam.';
  $('tbKbList').innerHTML=g.list.sort((a,b)=>a.kode.localeCompare(b.kode)).map(i=>{
    const late=pinjamLate(i);
    return `<div class="tbk" data-k="${esc(i.kode)}"><label class="tbkc"><input type="checkbox" class="kbc" checked><span><code>${esc(i.kode)}</code> <b>${esc(i.nama)}</b>${late?' <span class="bdg er">Telat</span>':''}</span></label><div class="tbkf"><select class="kbk" aria-label="Kondisi saat kembali">${KONDISI.map(k=>`<option${k===(i.kondisi||'Baik')?' selected':''}>${k}</option>`).join('')}</select><input class="kbn" placeholder="Catatan (opsional)"></div></div>`;
  }).join('');
  tbKbCount();
}
function tbKbCount(){
  const n=document.querySelectorAll('#tbKbList .kbc:checked').length;
  $('tbKbOk').textContent=n?'Kembalikan '+n+' barang':'Kembalikan';
  if(!tbCurGrp())return;$('tbKbOk').disabled=!n;
}
$('tbGrp').onchange=tbKbRender;
$('tbKbList').onchange=e=>{if(e.target.classList.contains('kbc'))tbKbCount()};
$('tbAll').onclick=()=>{document.querySelectorAll('#tbKbList .kbc').forEach(c=>c.checked=true);tbKbCount()};
$('tbNone').onclick=()=>{document.querySelectorAll('#tbKbList .kbc').forEach(c=>c.checked=false);tbKbCount()};
$('tbReprint').onclick=()=>{const g=tbCurGrp();if(g&&g.dok){$('dlgToolbox').close();setTimeout(()=>printLoanMulti(g.dok),250)}};
$('tbKembali').onsubmit=async e=>{
  e.preventDefault();
  const err=t=>{$('tbKbErr').textContent=t};err('');
  const g=tbCurGrp();if(!g)return;
  const kembali=$('tbKbTgl').value||today();
  const chosen=[...document.querySelectorAll('#tbKbList .tbk')].filter(r=>r.querySelector('.kbc').checked)
    .map(r=>({kode:r.dataset.k,kondisi:r.querySelector('.kbk').value,cat:r.querySelector('.kbn').value.trim()}));
  if(!chosen.length){err('Centang minimal satu barang.');return}
  const early=chosen.map(c=>tbItem(c.kode)).filter(i=>i&&kembali<i.pinjam.tgl);
  if(early.length){err('Tanggal kembali lebih awal dari tanggal pinjam ('+early[0].kode+').');return}
  const doc={dok:g.dok,oleh:g.oleh,proyek:g.proyek,kembali,rows:chosen.map(c=>{const i=tbItem(c.kode);return{kode:i.kode,nama:i.nama,merk:[i.merk,i.tipe].filter(Boolean).join(' / '),sn:i.sn,tgl:i.pinjam.tgl,kondisi:c.kondisi,cat:c.cat}})};
  const wantPrint=$('tbKbPrint').checked;
  const ok=$('tbKbOk');ok.disabled=true;ok.textContent='Menyimpan…';
  try{
    await tbBatchKembali(chosen,kembali);
    render();tbGrpFill();
    toast(chosen.length+' barang dikembalikan oleh '+g.oleh);
    if(wantPrint){$('dlgToolbox').close();setTimeout(()=>printReturnDoc(doc),250)}
  }catch(ex){err('Gagal menyimpan: '+(ex&&ex.message||'periksa koneksi'));tbKbCount();if(API)refresh().catch(()=>{})}
};

/* ---- PDF: formulir peminjaman banyak barang & bukti pengembalian ---- */
function loanMultiHTML(dok){
  const list=itemsOfDok(dok);if(!list.length)return '';
  const p=loanRecOf(list[0],dok),org=(window.CONFIG&&CONFIG.ORG)||'';
  const v=x=>esc(x||'-');
  const kv=(k,val,w)=>`<div${w?' class="w"':''}><span class="k">${k}</span><span class="v">${val}</span></div>`;
  const sig=(role,name)=>`<div class="sg"><div class="rl">${role}</div><div class="sp"></div><div class="nm">${name?esc(name):'(................................)'}</div><small>Tanggal: ${role==='Peminjam'&&p.tgl?esc(fmtID(p.tgl)):'....................'}</small></div>`;
  const rows=list.map((i,n)=>`<tr><td class="c">${n+1}</td><td class="mono">${esc(i.kode)}</td><td><b>${esc(i.nama)}</b></td><td>${v([i.merk,i.tipe].filter(Boolean).join(' / '))}</td><td>${v(i.sn)}</td><td>${v(i.kondisi)}</td><td class="c"><i class="cb"></i></td></tr>`).join('');
  const ret=list.map((i,n)=>`<tr><td class="c">${n+1}</td><td class="mono">${esc(i.kode)}</td><td>${esc(i.nama)}</td><td class="c"><i class="cb"></i></td><td><i class="cb"></i>Baik <i class="cb"></i>Perlu kal. <i class="cb"></i>Perlu perb. <i class="cb"></i>Rusak</td><td class="note"></td></tr>`).join('');
  return `<div class="doc multi">
  <div class="dh"><img class="dlogo" src="${LOGO}" alt=""><div class="dt">${org?`<div class="org">${esc(org)}</div>`:''}<h1>FORMULIR PEMINJAMAN BARANG</h1><div class="no">No. ${esc(dok)} · Dicetak ${esc(fmtID(today()))}</div></div></div>
  <h2>A. Data peminjaman</h2>
  <div class="kv">${kv('Peminjam',v(p.oleh))}${kv('Proyek / tujuan',v(p.proyek))}${kv('Tanggal pinjam',v(fmtID(p.tgl)))}${kv('Rencana kembali',p.rencana?esc(fmtID(p.rencana)):'Tanpa batas waktu')}${kv('Jumlah barang',esc(list.length))}${kv('Catatan',v(p.cat),1)}</div>
  <h2>B. Daftar barang yang dipinjam</h2>
  <table class="lt"><thead><tr><th>No</th><th>Kode</th><th>Nama barang</th><th>Merk / Tipe</th><th>S/N</th><th>Kondisi</th><th>Cek keluar</th></tr></thead><tbody>${rows}</tbody></table>
  <h2>C. Ketentuan</h2>
  <ol>${LOAN_TERMS.map(t=>`<li>${esc(t)}</li>`).join('')}</ol>
  <div class="sig">${sig('Peminjam',p.oleh)}${sig('Yang menyerahkan','')}</div>
  <h2>D. Pengembalian <span class="sm">(diisi saat barang dikembalikan; boleh bertahap)</span></h2>
  <table class="lt"><thead><tr><th>No</th><th>Kode</th><th>Nama barang</th><th>Kembali</th><th>Kondisi saat kembali</th><th>Tgl / catatan</th></tr></thead><tbody>${ret}</tbody></table>
  <div class="sig">${sig('Peminjam','')}${sig('Penerima','')}</div>
  <div class="dfoot">Dokumen ini dibuat dari aplikasi Registrasi Kode Barang. Simpan bersama arsip peminjaman.</div>
 </div>`;
}
function printLoanMulti(dok){
  const h=loanMultiHTML(dok);if(!h){toast('Data transaksi '+dok+' tidak ditemukan.',1);return}
  $('printArea').innerHTML=h;
  document.title='Form-Peminjaman-'+dok;
  doPrint();
}
function returnDocHTML(d){
  const org=(window.CONFIG&&CONFIG.ORG)||'',v=x=>esc(x||'-');
  const kv=(k,val,w)=>`<div${w?' class="w"':''}><span class="k">${k}</span><span class="v">${val}</span></div>`;
  const sig=(role,name)=>`<div class="sg"><div class="rl">${role}</div><div class="sp"></div><div class="nm">${name?esc(name):'(................................)'}</div><small>Tanggal: ${esc(fmtID(d.kembali))}</small></div>`;
  const rows=d.rows.map((r,n)=>`<tr><td class="c">${n+1}</td><td class="mono">${esc(r.kode)}</td><td><b>${esc(r.nama)}</b>${r.merk?`<br><small>${esc(r.merk)}${r.sn?' · S/N '+esc(r.sn):''}</small>`:''}</td><td>${esc(fmtID(r.tgl))}</td><td>${esc(r.kondisi)}</td><td>${v(r.cat)}</td></tr>`).join('');
  return `<div class="doc multi">
  <div class="dh"><img class="dlogo" src="${LOGO}" alt=""><div class="dt">${org?`<div class="org">${esc(org)}</div>`:''}<h1>BUKTI PENGEMBALIAN BARANG</h1><div class="no">${d.dok?'Ref. '+esc(d.dok)+' · ':''}Dicetak ${esc(fmtID(today()))}</div></div></div>
  <h2>A. Data pengembalian</h2>
  <div class="kv">${kv('Peminjam',v(d.oleh))}${kv('Proyek / tujuan',v(d.proyek))}${kv('Tanggal kembali',v(fmtID(d.kembali)))}${kv('Jumlah barang',esc(d.rows.length))}</div>
  <h2>B. Barang yang dikembalikan</h2>
  <table class="lt"><thead><tr><th>No</th><th>Kode</th><th>Nama barang</th><th>Tgl pinjam</th><th>Kondisi kembali</th><th>Catatan</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="sig">${sig('Peminjam',d.oleh)}${sig('Penerima','')}</div>
  <div class="dfoot">Dokumen ini dibuat dari aplikasi Registrasi Kode Barang.</div>
 </div>`;
}
function printReturnDoc(d){
  $('printArea').innerHTML=returnDocHTML(d);
  document.title='Bukti-Pengembalian-'+(d.dok||d.oleh)+'-'+d.kembali;
  doPrint();
}

/* ================= Riwayat peminjaman (kartu + cetak PDF) ================= */
let rhShown=0,rhSig='';
const RH_PAGE=30;
function rhRows(){ // satu baris = satu barang dalam satu peminjaman (aktif maupun sudah kembali)
  const out=[];
  tools().forEach(i=>{
    const base={kode:i.kode,nama:i.nama,merk:[i.merk,i.tipe].filter(Boolean).join(' / '),sn:i.sn||''};
    if(i.pinjam){
      const late=pinjamLate(i);
      out.push(Object.assign({},base,i.pinjam,{aktif:true,late,lateDays:late?-daysTo(i.pinjam.rencana):0,kembali:'',kondisiKembali:'',catKembali:''}));
    }
    (i.riwayat||[]).forEach(r=>{
      const lateDays=r.rencana&&r.kembali&&r.kembali>r.rencana?diffDays(r.rencana,r.kembali):0;
      out.push(Object.assign({},base,r,{aktif:false,late:lateDays>0,lateDays}));
    });
  });
  return out.sort((a,b)=>String(b.tgl).localeCompare(String(a.tgl))||String(b.dok||'').localeCompare(String(a.dok||''))||a.kode.localeCompare(b.kode));
}
function rhFiltered(){
  const q=nz($('rhCari').value),st=$('rhStatus').value,d1=$('rhDari').value,d2=$('rhSampai').value;
  return rhRows().filter(r=>
    (!q||[r.kode,r.nama,r.merk,r.sn,r.oleh,r.proyek,r.dok,r.cat,r.catKembali].join(' ').toLowerCase().includes(q))
    &&(!st||(st==='pinjam'?r.aktif:st==='kembali'?!r.aktif:r.late))
    &&(!d1||String(r.tgl)>=d1)&&(!d2||String(r.tgl)<=d2));
}
function rhGroups(rows,mode){
  if(!mode)return[{h:'',a:rows}];
  const keyOf=r=>mode==='oleh'?(r.oleh||'(tanpa nama)'):mode==='dok'?(r.dok||'(tanpa nomor dokumen)'):r.kode;
  const m=new Map();
  rows.forEach(r=>{const k=keyOf(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)});
  const head=(k,a)=>{
    const f=a[0];
    if(mode==='dok')return esc(k)+(f.dok?' · '+esc(f.oleh||'')+(f.proyek?' · '+esc(f.proyek):'')+' · '+esc(fmtID(f.tgl)):'')+' ('+a.length+' barang)';
    if(mode==='oleh')return esc(k)+' ('+a.length+' peminjaman)';
    return esc(k)+' — '+esc(f.nama)+' ('+a.length+' peminjaman)';
  };
  const arr=[...m.entries()].map(([k,a])=>({k,a,h:head(k,a)}));
  arr.sort((x,y)=>mode==='dok'?String(y.k).localeCompare(String(x.k)):String(x.k).localeCompare(String(y.k)));
  return arr;
}
function rhStatusHTML(r,plain){
  const b=(c,t)=>plain?`<span class="${c==='er'?'kr':c==='wr'?'kk':''}">${t}</span>`:`<span class="bdg ${c}">${t}</span>`;
  if(r.aktif)return r.late?b('er','Telat kembali'):b('wr','Dipinjam');
  return r.late?b('er','Kembali telat '+r.lateDays+' hr')+(plain?'':''):b('ok','Dikembalikan');
}
function rhFilterText(){
  const p=[],q=$('rhCari').value.trim();
  if($('rhStatus').value)p.push('Status: '+$('rhStatus').selectedOptions[0].textContent);
  if($('rhDari').value||$('rhSampai').value)p.push('Tgl pinjam: '+($('rhDari').value?fmtID($('rhDari').value):'…')+' s/d '+($('rhSampai').value?fmtID($('rhSampai').value):'…'));
  if(q)p.push('Pencarian: "'+q+'"');
  const g=$('rhGroup').value;if(g)p.push('Dikelompokkan '+$('rhGroup').selectedOptions[0].textContent.toLowerCase());
  return p.join(' · ');
}
function renderRH(){
  const all=rhRows();
  const has=all.length>0;
  $('rhEmpty').hidden=has;$('rhEmpty').textContent='Belum ada riwayat peminjaman.';
  document.querySelector('#rhCard .tools').hidden=!has;document.querySelector('#rhCard .tw').hidden=!has;
  const aktif=all.filter(r=>r.aktif).length,late=all.filter(r=>r.late).length,doks=new Set(all.filter(r=>r.dok).map(r=>r.dok)).size;
  $('rhStat').textContent=has?all.length+' catatan':'';
  $('rhChips').innerHTML=has?`<span class="chip static">Total <b>${all.length}</b></span>`
    +`<span class="chip wr static">Sedang dipinjam <b>${aktif}</b></span>`
    +`<span class="chip ok static">Sudah kembali <b>${all.length-aktif}</b></span>`
    +(late?`<span class="chip er static">Telat <b>${late}</b></span>`:'')
    +(doks?`<span class="chip static">Transaksi banyak barang <b>${doks}</b></span>`:''):'';
  if(!has){$('rhRows').innerHTML='';$('rhMoreWrap').hidden=true;return}
  const rows=rhFiltered(),sig=[$('rhCari').value,$('rhStatus').value,$('rhDari').value,$('rhSampai').value,$('rhGroup').value].join('|');
  if(sig!==rhSig){rhSig=sig;rhShown=0}
  const lim=Math.max(rhShown,RH_PAGE),mode=$('rhGroup').value;
  let html='',n=0;
  rhGroups(rows,mode).forEach(g=>{
    if(n>=lim)return;
    if(g.h)html+=`<tr class="grp"><td colspan="8">${g.h}</td></tr>`;
    g.a.forEach(r=>{
      if(n>=lim)return;n++;
      const k=esc(r.kode),cat=[r.cat,r.catKembali].filter(Boolean).join(' / ');
      html+=`<tr class="rhr"><td data-label="Tgl pinjam">${esc(fmtID(r.tgl))}</td>`
        +`<td class="nm" data-label="Barang"><b>${esc(r.nama)}</b><small class="dsub"><a href="#${k}">${k}</a>${r.merk?' · '+esc(r.merk):''}</small></td>`
        +`<td data-label="Peminjam">${esc(r.oleh||'-')}${r.proyek?`<small class="dsub">${esc(r.proyek)}</small>`:''}</td>`
        +`<td data-label="Rencana">${r.rencana?esc(fmtID(r.rencana)):'<small>-</small>'}</td>`
        +`<td data-label="Kembali">${r.kembali?esc(fmtID(r.kembali)):'<small>-</small>'}</td>`
        +`<td data-label="Kondisi kembali">${r.kondisiKembali?esc(r.kondisiKembali):'<small>-</small>'}${cat?`<small class="dsub">${esc(cat)}</small>`:''}</td>`
        +`<td data-label="Status">${rhStatusHTML(r)}</td>`
        +`<td class="mono" data-label="No. dokumen">${r.dok?esc(r.dok):'<small>-</small>'}</td></tr>`;
    });
  });
  $('rhRows').innerHTML=html;
  const shown=n,rest=rows.length-shown;
  $('rhMoreWrap').hidden=rest<=0;$('rhMore').textContent='Tampilkan lebih banyak ('+rest+' lagi)';
  if(!rows.length){$('rhRows').innerHTML='<tr><td colspan="8" class="lsempty">Tidak ada catatan yang cocok dengan filter.</td></tr>'}
  $('rhStat').textContent=rows.length===all.length?all.length+' catatan':rows.length+' dari '+all.length+' catatan';
}
['rhCari','rhStatus','rhDari','rhSampai','rhGroup'].forEach(id=>{$(id).addEventListener(id==='rhCari'?'input':'change',renderRH)});
$('rhMore').onclick=()=>{rhShown=Math.max(rhShown,RH_PAGE)+RH_PAGE;renderRH()};
$('rhReset').onclick=()=>{['rhCari','rhDari','rhSampai'].forEach(k=>$(k).value='');$('rhStatus').value='';$('rhGroup').value='';renderRH()};

/* ---- cetak riwayat peminjaman (A4 landscape, simpan sebagai PDF) ---- */
function loanHistDocHTML(rows,mode){
  const org=(window.CONFIG&&CONFIG.ORG)||'',ft=rhFilterText();
  const aktif=rows.filter(r=>r.aktif).length,late=rows.filter(r=>r.late).length;
  const orang=new Set(rows.map(r=>nz(r.oleh))).size;
  let n=0;
  const row=r=>{
    const cat=[r.cat,r.catKembali].filter(Boolean).join(' / ');
    return `<tr><td>${++n}</td><td>${esc(fmtID(r.tgl))}</td><td><b>${esc(r.nama)}</b><br><small>${esc(r.kode)}${r.merk?' · '+esc(r.merk):''}</small></td>`
      +`<td>${esc(r.oleh||'-')}${r.proyek?`<br><small>${esc(r.proyek)}</small>`:''}</td><td>${r.rencana?esc(fmtID(r.rencana)):'-'}</td>`
      +`<td>${r.kembali?esc(fmtID(r.kembali)):'-'}</td><td>${r.kondisiKembali?esc(r.kondisiKembali):'-'}${cat?`<br><small>${esc(cat)}</small>`:''}</td>`
      +`<td>${rhStatusHTML(r,true)}</td><td class="mono">${r.dok?esc(r.dok):'-'}</td></tr>`;
  };
  let body='';
  rhGroups(rows,mode).forEach(g=>{
    if(g.h)body+=`<tr class="grp"><td colspan="9">${g.h}</td></tr>`;
    body+=g.a.map(row).join('');
  });
  return `<div class="doc land multi">
  <div class="dh"><img class="dlogo" src="${LOGO}" alt=""><div class="dt">${org?`<div class="org">${esc(org)}</div>`:''}<h1>RIWAYAT PEMINJAMAN BARANG</h1><div class="no">${esc(ft||'Semua catatan')} · Dicetak ${esc(fmtID(today()))}</div></div></div>
  <div class="sumline">Total <b>${rows.length}</b> catatan · <b>${orang}</b> peminjam · Sedang dipinjam <b>${aktif}</b> · Sudah kembali <b>${rows.length-aktif}</b> · Telat <b>${late}</b></div>
  <table class="lt"><thead><tr><th>No</th><th>Tgl pinjam</th><th>Barang</th><th>Peminjam / proyek</th><th>Rencana kembali</th><th>Tgl kembali</th><th>Kondisi kembali / catatan</th><th>Status</th><th>No. dokumen</th></tr></thead><tbody>${body}</tbody></table>
  <div class="dfoot">Dokumen ini dibuat dari aplikasi Registrasi Kode Barang. Data sesuai catatan saat dicetak.</div>
 </div>`;
}
$('rhPdf').onclick=()=>{
  const rows=rhFiltered();
  if(!rows.length){toast('Tidak ada catatan untuk dicetak.',1);return}
  $('printArea').innerHTML=loanHistDocHTML(rows,$('rhGroup').value);
  document.title='Riwayat-Peminjaman-'+today();
  doPrint();
};


/* ================= tampilan HP: filter cepat, aksi ringkas, kartu lipat, tombol ke atas ================= */
const QF=[['','Semua'],['pinjam','Dipinjam'],['telat','Telat'],['kal','Kalibrasi'],['rusak','Rusak']];
function updateQF(){
  const t=tools(),cnt={};QF.forEach(([v])=>cnt[v]=v?t.filter(i=>statusMatch(i,v)).length:t.length);
  const cur=$('fstat').value;
  $('qf').innerHTML=QF.map(([v,l])=>`<button type="button" class="chip${cur===v?' on':''}" data-v="${v}">${l}${v&&cur===v?' <b>'+cnt[v]+'</b>':''}</button>`).join('');
  if($('cariM').value!==$('cari').value)$('cariM').value=$('cari').value;
}
$('qf').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;$('fstat').value=$('fstat').value===b.dataset.v?'':b.dataset.v;render()};
$('cariM').addEventListener('input',()=>{
  $('cari').value=$('cariM').value;render();
  const c=$('dbCard');if($('cariM').value&&c.classList.contains('closed'))c.querySelector('h2').click(); // mengetik di kolom cari membuka database
});
$('actToggle').onclick=()=>{const o=$('actBox').classList.toggle('open');$('actToggle').textContent=o?'Aksi lainnya ▴':'Aksi lainnya ▾';$('actToggle').setAttribute('aria-expanded',o)};
[].forEach(id=>{ // di HP kartu ini bisa dilipat agar halaman tidak terlalu panjang
  const c=$(id),h=c.querySelector('h2');
  let startOpen=false;
  if(id==='dbCard'){try{startOpen=localStorage.getItem('kode-barang-dbopen')==='1'}catch(e){}} // pilihan buka/tutup database diingat
  c.classList.add('foldable');if(!startOpen)c.classList.add('closed');
  h.setAttribute('role','button');h.tabIndex=0;h.setAttribute('aria-expanded',startOpen);
  const tog=()=>{
    c.classList.toggle('closed');const open=!c.classList.contains('closed');
    h.setAttribute('aria-expanded',open);
    if(id==='dbCard'){try{localStorage.setItem('kode-barang-dbopen',open?'1':'0')}catch(e){}}
  };
  h.addEventListener('click',tog);
  h.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();tog()}});
});
let ttRaf=0;
window.addEventListener('scroll',()=>{if(ttRaf)return;ttRaf=requestAnimationFrame(()=>{ttRaf=0;$('toTop').classList.toggle('on',window.scrollY>700)})},{passive:true});
$('toTop').onclick=()=>window.scrollTo({top:0,behavior:'smooth'});

/* ================= Foto barang (satu foto per barang) ================= */
const FOTO_VIEW='https://drive.google.com/uc?export=view&id=';
const fotoCache=new Map(); // id foto -> data URL (diunduh lewat server; dipakai bila link Drive tidak publik)
const fotoThumb=(id,sz)=>'https://drive.google.com/thumbnail?id='+encodeURIComponent(id)+'&sz=w'+sz;
const FOTO_MAX_SIDE=API?800:480; // sisi terpanjang setelah dikecilkan (mode lokal lebih kecil agar muat di penyimpanan browser)
const hasFoto=it=>!!(it&&(it.foto||it.fotoLocal));
function fotoURL(it,sz){
  if(!it)return '';
  if(it.fotoLocal)return it.fotoLocal;
  if(!it.foto)return '';
  return fotoCache.get(it.foto)||fotoThumb(it.foto,sz||200);
}
function fotoImg(it,cls,sz){
  const u=fotoURL(it,sz);if(!u)return '';
  return `<img class="${cls}" src="${esc(u)}" data-fid="${esc(it.foto||'')}" alt="Foto ${esc(it.nama||'')}" loading="lazy" onerror="fotoFail(this)">`;
}
async function fotoData(id){
  if(fotoCache.has(id))return fotoCache.get(id);
  const r=await api({action:'fotoGet',id});
  fotoCache.set(id,r.data);return r.data;
}
async function fotoFail(img){ // link Drive gagal dimuat -> ambil lewat server (tetap jalan walau berbagi link dimatikan)
  const id=img.dataset.fid;
  if(!id||!API||img.dataset.tried)return;
  img.dataset.tried='1';
  try{img.src=await fotoData(id)}catch(e){img.style.visibility='hidden'}
}

/* ---- ambil file -> dikecilkan jadi JPEG ---- */
async function fotoPrepare(file){
  if(!file||!/^image\//.test(file.type||'image/'))throw new Error('File bukan gambar.');
  if(file.size>25*1024*1024)throw new Error('File terlalu besar (maksimal 25 MB).');
  let bmp;
  try{bmp=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch(e){
    bmp=await new Promise((ok,no)=>{const u=URL.createObjectURL(file),im=new Image();im.onload=()=>{URL.revokeObjectURL(u);ok(im)};im.onerror=()=>no(new Error('Gambar tidak bisa dibaca.'));im.src=u});
  }
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight,s=Math.min(1,FOTO_MAX_SIDE/Math.max(w,h));
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0,c.width,c.height);
  if(bmp.close)bmp.close();
  return c.toDataURL('image/jpeg',0.82);
}
function replaceItem(n){const k=items.findIndex(x=>x.kode===n.kode);if(k>=0)items[k]=n;else items.push(n)}
async function fotoSave(kode,dataUrl){
  if(API){
    const r=await api({action:'fotoSet',kode,data:dataUrl});
    replaceItem(r.item);fotoCache.set(r.item.foto,dataUrl);
    if(r.item.fotoShared===false)toast('Foto tersimpan, tetapi Drive tidak mengizinkan berbagi link: foto tidak akan tampil di Spreadsheet.',1);
    return r.item;
  }
  const it=items.find(i=>i.kode===kode);if(!it)throw new Error('Barang tidak ditemukan');
  it.fotoLocal=dataUrl;
  try{persist()}catch(e){delete it.fotoLocal;throw new Error('Penyimpanan browser penuh.')}
  return it;
}
async function fotoDelete(kode){
  if(API){const r=await api({action:'fotoDel',kode});replaceItem(r.item);return r.item}
  const it=items.find(i=>i.kode===kode);if(it){delete it.fotoLocal;persist()}
  return it;
}

/* ---- form: pratinjau & pilih foto ---- */
let ffNew=null,ffDel=false; // foto baru yang menunggu disimpan / permintaan menghapus foto lama
const FF_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
function ffRender(){
  const it=editing?items.find(i=>i.kode===editing):null;
  const src=ffNew||(!ffDel&&it?fotoURL(it,300):'');
  $('fPrev').innerHTML=src?`<img src="${esc(src)}" alt="Pratinjau foto" ${(!ffNew&&it&&it.foto)?`data-fid="${esc(it.foto)}" onerror="fotoFail(this)"`:''}>`:FF_ICON;
  $('fClear').hidden=!src;
  $('fPick').textContent=src?'Ganti foto':'Ambil / pilih foto';
  $('fHint').textContent=ffNew?'Foto baru akan diunggah saat kamu menekan Simpan.':ffDel?'Foto akan dihapus saat kamu menekan Simpan.':'Foto dikecilkan otomatis sebelum diunggah.';
}
$('fPick').onclick=()=>$('fFile').click();
$('fFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  try{ffNew=await fotoPrepare(f);ffDel=false;ffRender()}catch(err){msg(err.message||'Foto gagal dibaca.',1)}
};
$('fClear').onclick=()=>{if(ffNew)ffNew=null;else ffDel=true;ffRender()};
function ffReset(){ffNew=null;ffDel=false;ffRender()}

/* ---- foto dari detail barang (tambah / ganti / hapus tanpa membuka form) ---- */
let fqKode=null;
function fotoQuickStart(k){fqKode=k;$('fQuick').click()}
$('fQuick').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';const k=fqKode;fqKode=null;if(!f||!k)return;
  toast('Mengunggah foto…');
  try{await fotoSave(k,await fotoPrepare(f));render();toast('Foto tersimpan.')}
  catch(err){toast('Gagal menyimpan foto: '+(err&&err.message||'periksa koneksi'),1)}
  showDetail(k);
};
async function fotoDeleteAsk(k){
  if(!confirm('Hapus foto barang '+k+'?'))return;
  try{await fotoDelete(k);render();toast('Foto dihapus.')}catch(err){toast('Gagal menghapus foto: '+(err&&err.message||'periksa koneksi'),1)}
  showDetail(k);
}
$('dtBody').addEventListener('click',e=>{
  const im=e.target.closest('img.dtfoto');if(!im)return;
  const it=items.find(i=>i.kode===dtCur);if(!it)return;
  $('fBig').src=fotoURL(it,1200);$('fBig').dataset.fid=it.foto||'';delete $('fBig').dataset.tried;
  $('fBigCap').textContent=it.kode+' · '+it.nama;
  $('dlgFoto').showModal();
});
$('fBig').onerror=()=>fotoFail($('fBig'));

/* ================= Ekspor Excel (.xlsx) dengan foto tertanam ================= */
// Penulis .xlsx sederhana tanpa pustaka luar (bekerja offline): ZIP tanpa kompresi + XML minimal + gambar.
const CRC_T=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(b){let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC_T[(c^b[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0}
function zipStore(files){
  const enc=new TextEncoder(),chunks=[],cd=[];let off=0;
  const u16=n=>[n&255,(n>>8)&255],u32=n=>[n&255,(n>>8)&255,(n>>16)&255,(n>>>24)&255];
  files.forEach(f=>{
    const nm=enc.encode(f.name),crc=crc32(f.data),sz=f.data.length;
    const lh=new Uint8Array([0x50,0x4b,3,4,...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(crc),...u32(sz),...u32(sz),...u16(nm.length),...u16(0)]);
    chunks.push(lh,nm,f.data);
    cd.push(new Uint8Array([0x50,0x4b,1,2,...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(crc),...u32(sz),...u32(sz),...u16(nm.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(off)]),nm);
    off+=lh.length+nm.length+sz;
  });
  const cdSize=cd.reduce((a,b)=>a+b.length,0);
  const end=new Uint8Array([0x50,0x4b,5,6,...u16(0),...u16(0),...u16(files.length),...u16(files.length),...u32(cdSize),...u32(off),...u16(0)]);
  const all=[...chunks,...cd,end],out=new Uint8Array(all.reduce((a,b)=>a+b.length,0));
  let p=0;all.forEach(b=>{out.set(b,p);p+=b.length});return out;
}
const xmlEsc=s=>String(s==null?'':s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const xlsCol=n=>{let s='';n++;while(n>0){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26)}return s};
/**
 * headers: string[]; rows: string[][] (kolom pertama = kolom foto, dibiarkan kosong);
 * images: [{row:index data (0=baris data pertama), bytes:Uint8Array, w, h, ext:'jpeg'|'png'}]; widths: lebar kolom (karakter)
 */
function xlsxBuild({sheet='Barang',headers,rows,images,widths}){
  const enc=new TextEncoder(),X='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',RNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const REL='http://schemas.openxmlformats.org/package/2006/relationships';
  const hasImg=images.length>0,withImg=new Set(images.map(i=>i.row));
  const cell=(r,c,v,s)=>`<c r="${xlsCol(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  const ROW_PT=80,BOX_PX=100;
  let sd=`<row r="1" ht="26" customHeight="1">${headers.map((h,c)=>cell(1,c,h,1)).join('')}</row>`;
  rows.forEach((r,i)=>{
    sd+=`<row r="${i+2}"${withImg.has(i)?` ht="${ROW_PT}" customHeight="1"`:''}>${r.map((v,c)=>cell(i+2,c,v,2)).join('')}</row>`;
  });
  const last=xlsCol(headers.length-1)+(rows.length+1);
  const sheetXml=X+`<worksheet xmlns="${NS}" xmlns:r="${RNS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sd}</sheetData><autoFilter ref="A1:${last}"/>${hasImg?'<drawing r:id="rId1"/>':''}</worksheet>`;
  const styles=X+`<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0A2A5E"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD0D7E2"/></left><right style="thin"><color rgb="FFD0D7E2"/></right><top style="thin"><color rgb="FFD0D7E2"/></top><bottom style="thin"><color rgb="FFD0D7E2"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const files=[
    {name:'[Content_Types].xml',data:enc.encode(X+`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hasImg?'<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>':''}</Types>`)},
    {name:'_rels/.rels',data:enc.encode(X+`<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${RNS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)},
    {name:'xl/workbook.xml',data:enc.encode(X+`<workbook xmlns="${NS}" xmlns:r="${RNS}"><sheets><sheet name="${xmlEsc(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`)},
    {name:'xl/_rels/workbook.xml.rels',data:enc.encode(X+`<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${RNS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RNS}/styles" Target="styles.xml"/></Relationships>`)},
    {name:'xl/styles.xml',data:enc.encode(styles)},
    {name:'xl/worksheets/sheet1.xml',data:enc.encode(sheetXml)}
  ];
  if(hasImg){
    files.push({name:'xl/worksheets/_rels/sheet1.xml.rels',data:enc.encode(X+`<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${RNS}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`)});
    let anchors='',rels='';
    images.forEach((im,n)=>{
      const k=Math.min(1,BOX_PX/Math.max(im.w,im.h)),cx=Math.round(im.w*k*9525),cy=Math.round(im.h*k*9525),id=n+1;
      const offX=Math.round((BOX_PX*9525-cx)/2)+9525*3,offY=Math.round((ROW_PT*12700-cy)/2);
      anchors+=`<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${offX}</xdr:colOff><xdr:row>${im.row+1}</xdr:row><xdr:rowOff>${Math.max(0,offY)}</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id+1}" name="Foto ${id}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
      rels+=`<Relationship Id="rId${id}" Type="${RNS}/image" Target="../media/image${id}.${im.ext}"/>`;
      files.push({name:`xl/media/image${id}.${im.ext}`,data:im.bytes});
    });
    files.push({name:'xl/drawings/drawing1.xml',data:enc.encode(X+`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RNS}">${anchors}</xdr:wsDr>`)});
    files.push({name:'xl/drawings/_rels/drawing1.xml.rels',data:enc.encode(X+`<Relationships xmlns="${REL}">${rels}</Relationships>`)});
  }
  return zipStore(files);
}
function dataUrlBytes(d){
  const m=/^data:(image\/[a-z+]+);base64,(.*)$/.exec(d||'');if(!m)return null;
  const bin=atob(m[2]),b=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)b[i]=bin.charCodeAt(i);
  return{mime:m[1],bytes:b};
}
async function fotoBytesFor(list,onProg){ // -> Map(kode -> {bytes,w,h,ext})
  const out=new Map();let done=0;
  const need=[...new Set(list.filter(i=>i.foto&&!fotoCache.has(i.foto)&&!i.fotoLocal).map(i=>i.foto))];
  for(let a=0;a<need.length&&API;a+=12){ // unduh per 12 foto agar permintaan tidak terlalu besar
    const r=await api({action:'fotoMany',ids:need.slice(a,a+12)});
    Object.entries(r.map||{}).forEach(([id,d])=>{if(d)fotoCache.set(id,d)});
  }
  for(const it of list){
    const d=it.fotoLocal||fotoCache.get(it.foto),p=dataUrlBytes(d);
    if(p&&(p.mime==='image/jpeg'||p.mime==='image/png')){
      const bmp=await createImageBitmap(new Blob([p.bytes],{type:p.mime}));
      out.set(it.kode,{bytes:p.bytes,w:bmp.width,h:bmp.height,ext:p.mime==='image/png'?'png':'jpeg'});if(bmp.close)bmp.close();
    }
    onProg&&onProg(++done);
  }
  return out;
}
$('xlsx').onclick=async()=>{
  const btn=$('xlsx'),t0=btn.textContent;btn.disabled=true;
  try{
    const list=items.slice().sort((a,b)=>a.kode.localeCompare(b.kode)),withF=list.filter(hasFoto);
    btn.textContent='Mengambil foto…';
    const imgMap=await fotoBytesFor(withF,n=>{btn.textContent='Mengambil foto '+n+'/'+withF.length+'…'});
    btn.textContent='Menyusun Excel…';
    const headers=['Foto','Kode','Klasifikasi','Jenis barang','Ukuran / detail','Merk','Tipe','S/N','Jumlah','Lokasi simpan','Kondisi','PIC','Tgl registrasi','Kalibrasi terakhir','Interval (bln)','Kalibrasi berikutnya','No. sertifikat','Stok','Status peminjaman','Keterangan'];
    const widths=[15,20,14,30,22,14,14,18,8,16,15,14,13,13,10,13,14,12,24,32];
    const images=[],rows=list.map((i,n)=>{
      const g=imgMap.get(i.kode);if(g)images.push(Object.assign({row:n},g));
      const p=i.pinjam;
      return['',i.kode,catName(i.kat),i.nama,i.ukuran||'',i.merk||'',i.tipe||'',i.sn||'',i.qty||'',i.lokasi||'',i.kondisi||'',i.pic||'',i.tgl||'',i.kalLast||'',i.kalInt||'',i.kalNext||'',i.kalNo||'',i.consumable?i.stok+' '+(i.satuan||''):'',p?'Dipinjam: '+p.oleh+(p.proyek?' · '+p.proyek:'')+' (sejak '+p.tgl+')':'',i.ket||''];
    });
    const bytes=xlsxBuild({headers,rows,images,widths});
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const a=document.createElement('a');a.href=url;a.download='database-kode-barang.xlsx';
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
    const miss=withF.length-images.length;
    toast('Excel dibuat: '+list.length+' barang, '+images.length+' foto'+(miss?' ('+miss+' foto gagal diambil)':'')+'.',miss>0);
  }catch(err){msg('Gagal membuat Excel: '+(err&&err.message||'periksa koneksi'),1)}
  finally{btn.disabled=false;btn.textContent=t0}
};

/* ================= Aplikasi: sidebar, halaman, dashboard, panel form ================= */
/* ===== permintaan pinjam, notifikasi (lonceng), dan pengumuman di dashboard ===== */
let reqs=[],notifs={list:[],baru:0},resv={locked:{},reserved:{}},reqTab='',prevNew=-1;
const isoToday=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const ST_REQ={diajukan:['Menunggu keputusan','wr'],disetujui:['Disetujui · siap diserahkan','ok'],ditolak:['Ditolak','er'],diserahkan:['Sudah diserahkan · perlu checking','wr'],selesai:['Disetujui & diserahkan','ok'],dibatalkan:['Dibatalkan','mu']};
const ST_ITEM={menunggu:['Menunggu','wr'],disetujui:['Disetujui','ok'],ditolak:['Ditolak','er'],diserahkan:['Diserahkan','wr'],diterima:['Diserahkan','ok'],batal:['Batal','mu']};
const stb=(m,k)=>{const x=m[k]||[k,'mu'];return `<span class="stb ${x[1]}">${esc(x[0])}</span>`};
const isPic=()=>(getMe()||{}).peran==='pic';
const ago=ts=>{const h=Math.floor((Date.now()-ts)/36e5);return h<1?'baru saja':h<48?h+' jam lalu':Math.floor(h/24)+' hari lalu'};
const tabOf=r=>r.status==='diajukan'?(isPic()?'act':'run'):'done';
function afterData(){
  renderBell();renderReqAnn();updReqNav();
  if(curPage==='req')renderReq();
  if(prevNew>=0&&notifs.baru>prevNew){toast('Ada notifikasi baru');ringBell()}
  prevNew=notifs.baru;
}
function updReqNav(){
  const n=reqs.filter(r=>tabOf(r)==='act').length;
  document.querySelectorAll('.reqnb').forEach(b=>{b.hidden=!n;b.textContent=n});
  document.querySelectorAll('.reqnd').forEach(b=>{b.hidden=!n});
}
const BELL='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7M10 20a2 2 0 0 0 4 0"/></svg>';
const ICO_REQ='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM8 6H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2M8 12h8M8 16h5"/></svg>';
function setupReq(me){
  const tact=document.querySelector('.tact');
  if(tact&&!$('bellBtn')){
    const b=document.createElement('button');b.type='button';b.className='bell';b.id='bellBtn';b.setAttribute('aria-label','Notifikasi');
    b.innerHTML=BELL+'<span class="bellnum" id="bellN" hidden>0</span>';b.onclick=bellDialog;tact.prepend(b);
  }
  const nav=$('sbNav'),sheet=$('moreSheet');
  if(nav&&!$('navReq')){
    const b=document.createElement('button');b.type='button';b.className='nv';b.id='navReq';b.dataset.go='req';b.title='Permintaan';
    b.innerHTML=ICO_REQ+'<span class="t">Permintaan</span><span class="nb reqnb" hidden></span>';
    const pj=nav.querySelector('[data-go="pinjam"]');pj?pj.after(b):nav.appendChild(b);
  }
  if(sheet&&!$('moreReq')){
    const b=document.createElement('button');b.type='button';b.className='nv';b.id='moreReq';b.dataset.go='req';
    b.innerHTML=ICO_REQ+'<span class="t">Permintaan</span><span class="nb reqnb" hidden></span>';
    const pf=$('moreUser')||$('moreProfile')||sheet.querySelector('[data-do="theme"]');pf?pf.before(b):sheet.appendChild(b);
  }
  if(!$('pg-req')){
    const sec=document.createElement('section');sec.className='page';sec.id='pg-req';sec.hidden=true;
    sec.innerHTML=`<div class="card"><h2>Permintaan pinjam</h2>
      <p class="hint" style="margin:0 0 12px;color:var(--mu);font-size:13px" id="rqHint"></p>
      <div class="rqtop"><div class="uchips" id="rqChips"></div><button type="button" class="btn" id="rqNew">Ajukan pinjam</button></div>
      <div id="rqList" class="rql"></div></div>`;
    const lab=$('pg-label');lab?lab.after(sec):document.querySelector('.page').after(sec);
    $('rqNew').onclick=reqForm;$('rqList').addEventListener('click',reqClick);
    $('rqChips').addEventListener('click',e=>{const c=e.target.closest('[data-t]');if(c){reqTab=c.dataset.t;renderReq()}});
  }
  $('rqNew').hidden=me.peran==='pic';
  $('rqHint').textContent=me.peran==='pic'
    ?'Setujui atau tolak tiap barang. Yang disetujui langsung diserahkan dan formulir peminjaman otomatis dicetak.'
    :'Ajukan alat atau material yang dibutuhkan. PIC akan menyetujui atau menolak, dan kabarnya muncul di lonceng.';
  if(!$('reqAnn')){
    const dash=$('pg-dash');
    if(dash){const a=document.createElement('section');a.id='reqAnn';a.className='card full ann';a.hidden=true;dash.prepend(a);
      a.addEventListener('click',e=>{const r=e.target.closest('[data-nid]');if(r)api({action:'notifRead',ids:[r.dataset.nid]}).then(()=>refresh()).catch(()=>{})})}
  }
  setupBnav();
  renderBell();renderReqAnn();updReqNav();
}
function setupBnav(){
  const bn=$('bnav');if(!bn||$('bnReq'))return;
  const kal=bn.querySelector('[data-go="kal"]');
  if(kal){
    const b=document.createElement('button');b.type='button';b.id='bnReq';b.dataset.go='req';
    b.innerHTML=ICO_REQ+'<span>Permintaan</span><i class="nd reqnd" hidden></i>';
    kal.replaceWith(b);
  }
  const sheet=$('moreSheet');
  if(sheet&&!$('moreKal')){
    const k=document.createElement('button');k.type='button';k.className='nv';k.id='moreKal';k.dataset.go='kal';
    k.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg><span class="t">Kalibrasi</span>';
    const first=sheet.querySelector('.nv');first?first.before(k):sheet.appendChild(k);
  }
}
function renderBell(){const n=$('bellN');if(!n)return;const c=notifs.baru||0;n.hidden=!c;n.textContent=c>99?'99+':c}
function bellDialog(){
  const L=notifs.list||[];
  const d=modal(`<h2 style="margin:0 0 12px;font-size:18px">Notifikasi</h2><div class="ntl">${L.length?L.map(n=>`<button type="button" class="nt${n.dibaca?'':' new'}" data-id="${esc(n.id)}"><span>${esc(n.teks)}</span><small>${esc(fmtTs(n.waktu))}</small></button>`).join(''):'<p class="hint">Belum ada notifikasi.</p>'}</div>
    <div class="pfact" style="margin-top:12px"><button type="button" class="btn sec" id="ntAll">Tandai semua dibaca</button><button type="button" class="btn sec" id="ntX">Tutup</button></div>`,440);
  d.querySelector('#ntX').onclick=()=>d.remove();
  d.querySelector('#ntAll').onclick=async()=>{try{await api({action:'notifRead',all:true});await refresh();d.remove()}catch(e){toast(e.message,1)}};
  d.querySelectorAll('.nt').forEach(b=>b.onclick=async()=>{const id=b.dataset.id;d.remove();go('req');try{await api({action:'notifRead',ids:[id]});refresh().catch(()=>{})}catch(e){}});
}
function hideAnn(el){el.hidden=true;el.dataset.sig='';el.dataset.html='';el.innerHTML=''}
function renderReqAnn(){
  const el=$('reqAnn');if(!el)return;
  const pic=isPic(),pend=reqs.filter(r=>r.status==='diajukan');
  const ARR='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const CK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const CLK='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
  let title='',rows='',btn='Buka permintaan',ids='';
  if(pic){
    if(!pend.length)return hideAnn(el);
    title=pend.length+' permintaan menunggu keputusan';btn='Proses sekarang';
    ids=pend.map(r=>r.id).join(',');
    rows=pend.slice(0,3).map(r=>`<div class="annit" data-go="req"><span class="avt sm">${esc(initials(r.nama))}</span><span class="annt"><b>${esc(r.nama)}</b><small>${esc(r.proyek)} · ${r.items.length} barang</small></span><span class="annago">${ago(r.dibuat)}</span></div>`).join('')
      +(pend.length>3?`<div class="annmore">+${pend.length-3} permintaan lainnya</div>`:'');
  }else{
    const nw=(notifs.list||[]).filter(n=>!n.dibaca).slice(0,3);
    if(!nw.length&&!pend.length)return hideAnn(el);
    title=nw.length?'Kabar terbaru untuk Anda':pend.length+' permintaan menunggu keputusan PIC';btn='Lihat permintaan';
    ids=nw.map(n=>n.id).join(',')+'|'+pend.length;
    rows=nw.map(n=>`<div class="annit new" data-go="req" data-nid="${esc(n.id)}"><span class="annck">${CK}</span><span class="annt"><b>${esc(n.teks)}</b></span><span class="annago">${ago(n.waktu)}</span></div>`).join('')
      +(nw.length&&pend.length?`<div class="annit wait" data-go="req"><span class="annck wt">${CLK}</span><span class="annt"><b>${pend.length} permintaan masih menunggu keputusan PIC</b></span></div>`:'');
  }
  const html=`<div class="annico${pic?' urgent':''}">${ICO_REQ}</div><div class="annbody"><div class="annttl">${esc(title)}</div>${rows?`<div class="annlist">${rows}</div>`:''}</div><button type="button" class="btn annbtn" data-go="req">${btn}${ARR}</button>`;
  const sig=title+'|'+ids;
  if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html}
  el.hidden=false;
  if(el.dataset.sig!==sig){ // animasi hanya saat isinya benar-benar berubah, bukan tiap data dimuat ulang
    el.dataset.sig=sig;el.classList.remove('pop');void el.offsetWidth;el.classList.add('pop');
  }
}
function ringBell(){const b=$('bellBtn');if(!b)return;b.classList.remove('ring');void b.offsetWidth;b.classList.add('ring');setTimeout(()=>b.classList.remove('ring'),1100)}
function reqChipsDef(){return isPic()?[['act','Perlu diputuskan'],['done','Riwayat'],['all','Semua']]:[['run','Menunggu'],['done','Riwayat'],['all','Semua']]}
function renderReq(){
  const box=$('rqList');if(!box)return;
  const cnt=t=>t==='all'?reqs.length:reqs.filter(r=>tabOf(r)===t).length;
  if(!reqTab||!reqChipsDef().some(c=>c[0]===reqTab))reqTab=cnt('act')?'act':cnt('run')?'run':'all';
  $('rqChips').innerHTML=reqChipsDef().map(([t,n])=>`<button type="button" class="uch${t===reqTab?' on':''}" data-t="${t}">${n} ${cnt(t)}</button>`).join('');
  const list=reqs.filter(r=>reqTab==='all'||tabOf(r)===reqTab);
  box.innerHTML=list.length?list.map(reqCard).join(''):'<p class="hint">Belum ada permintaan di sini.</p>';
}
function reqCard(r){
  const pic=isPic(),mine=r.email===(getMe()||{}).email;
  const meta=[r.proyek?'Proyek: '+esc(r.proyek):'',r.tglPakai?'Pakai: '+esc(fmtID(r.tglPakai)):'',r.rencana?'Kembali: '+esc(fmtID(r.rencana)):''].filter(Boolean).join(' · ');
  const btn=[];
  if(pic&&r.status==='diajukan')btn.push(['decide','Proses permintaan','']);
  if(r.status==='diajukan'&&(mine||pic))btn.push(['cancel',mine?'Batalkan':'Batalkan permintaan','dg sec']);
  if(pic&&r.dok)btn.push(['print','Cetak form pinjam','sec']);
  return `<div class="rq" data-id="${esc(r.id)}"><div class="rqh"><b>${esc(r.id)}</b>${stb(ST_REQ,r.status)}<small>${pic?esc(r.nama)+(r.divisi?' · '+esc(r.divisi):'')+' · ':''}${esc(fmtTs(r.dibuat))}</small></div>
    <div class="rqm">${meta}${r.cat?'<br>Catatan: '+esc(r.cat):''}${r.dok?'<br>Dokumen: <b>'+esc(r.dok)+'</b>':''}</div>
    <ul class="rqi">${r.items.map(x=>`<li><span><b>${esc(x.nama)}</b> <code>${esc(x.kode)}</code>${x.cons?' · '+x.jumlah+' '+esc(x.satuan||''):''}</span>${stb(ST_ITEM,x.st)}${x.alasan?`<small class="rqa2">${esc(x.alasan)}</small>`:''}${x.cek&&x.cek.cat?`<small class="rqa2">Checking: ${esc(x.cek.kondisi)} — ${esc(x.cek.cat)}</small>`:''}</li>`).join('')}</ul>
    ${btn.length?`<div class="rqa">${btn.map(b=>`<button type="button" class="btn ${b[2]||''}" data-a="${b[0]}">${b[1]}</button>`).join('')}</div>`:''}</div>`;
}
async function reqClick(e){
  const b=e.target.closest('[data-a]');if(!b)return;
  const r=reqs.find(x=>x.id===b.closest('.rq').dataset.id);if(!r)return;
  const a=b.dataset.a;
  try{
    if(a==='decide')return decideDialog(r);
    if(a==='print')return printLoanMulti(r.dok);
    if(a==='cancel'){
      const al=prompt('Batalkan '+r.id+'? Tulis alasan (boleh kosong):','');if(al===null)return;
      b.disabled=true;await api({action:'reqCancel',id:r.id,alasan:al});toast('Permintaan dibatalkan');await refresh();
    }
  }catch(err){toast(err.message||'Gagal',1);b.disabled=false}
}
function reqForm(){
  const sel={};
  const avail=items.filter(it=>isCons(it)?(it.stok-(resv.reserved[it.kode]||0))>0
    :(canLoan(it.kat)&&!it.pinjam&&!resv.locked[it.kode]&&it.kondisi!=='Rusak')).sort((a,b)=>a.kode.localeCompare(b.kode));
  const av=it=>isCons(it)?it.stok-(resv.reserved[it.kode]||0):1;
  const d=modal(`<h2 style="margin:0 0 12px;font-size:18px">Ajukan pinjam</h2>
    <label class="fl">Proyek / keperluan *</label><input id="rqProyek" class="fi" autocomplete="off" placeholder="mis. Project Paringin">
    <div class="fg2"><div><label class="fl">Tanggal pakai</label><input id="rqTgl" type="date" class="fi" value="${isoToday()}"></div>
    <div><label class="fl">Rencana kembali</label><input id="rqRen" type="date" class="fi"></div></div>
    <label class="fl">Catatan</label><input id="rqCat" class="fi" autocomplete="off" placeholder="(opsional)">
    <label class="fl">Pilih barang * <span id="rqSum" style="color:var(--mu);font-weight:400"></span></label>
    <input id="rqQ" class="fi" autocomplete="off" placeholder="Cari kode / nama / merk / lokasi">
    <div id="rqPick" class="rpl"></div>
    <p id="rqErr" style="color:var(--er);font-size:13px;min-height:18px;margin:8px 0"></p>
    <div class="pfact"><button type="button" class="btn" id="rqGo">Kirim permintaan</button><button type="button" class="btn sec" id="rqX">Batal</button></div>`,560);
  const pick=d.querySelector('#rqPick');
  const sum=()=>{const n=Object.keys(sel).length;d.querySelector('#rqSum').textContent=n?'('+n+' dipilih)':''};
  const draw=()=>{
    const q=d.querySelector('#rqQ').value.trim().toLowerCase();
    const L=avail.filter(it=>!q||[it.kode,it.nama,it.merk,it.tipe,it.lokasi].join(' ').toLowerCase().includes(q)).slice(0,200);
    pick.innerHTML=L.length?L.map(it=>{
      const k=it.kode,on=sel[k]!==undefined,c=isCons(it);
      return `<label class="rpk${on?' on':''}" data-k="${esc(k)}"><input type="checkbox" class="rpc"${on?' checked':''}><span class="rqt"><b>${esc(it.nama)}</b><small>${esc(k)}${it.lokasi?' · '+esc(it.lokasi):''}${it.merk||it.tipe?' · '+esc([it.merk,it.tipe].filter(Boolean).join(' / ')):''}</small></span>${c?`<span class="rpq"><input type="number" class="rpn" min="1" max="${av(it)}" value="${on?sel[k]:1}"> / ${av(it)} ${esc(it.satuan||'')}</span>`:''}</label>`;
    }).join(''):'<p class="hint" style="padding:10px">Tidak ada barang yang tersedia untuk diminta.</p>';
  };
  pick.addEventListener('change',e=>{
    const lb=e.target.closest('.rpk');if(!lb)return;const k=lb.dataset.k,it=items.find(x=>x.kode===k);
    if(e.target.classList.contains('rpc')){
      if(e.target.checked){const n=lb.querySelector('.rpn');sel[k]=n?Math.max(1,Math.min(av(it),parseInt(n.value,10)||1)):1}else delete sel[k];
      lb.classList.toggle('on',e.target.checked);
    }else if(e.target.classList.contains('rpn')&&sel[k]!==undefined){sel[k]=Math.max(1,Math.min(av(it),parseInt(e.target.value,10)||1));e.target.value=sel[k]}
    sum();
  });
  d.querySelector('#rqQ').oninput=draw;draw();
  d.querySelector('#rqX').onclick=()=>d.remove();
  d.querySelector('#rqGo').onclick=async()=>{
    const err=m=>{d.querySelector('#rqErr').textContent=m},go2=d.querySelector('#rqGo');
    const proyek=d.querySelector('#rqProyek').value.trim(),tgl=d.querySelector('#rqTgl').value,ren=d.querySelector('#rqRen').value;
    const lines=Object.keys(sel).map(k=>({kode:k,jumlah:sel[k]}));
    if(!proyek)return err('Proyek / keperluan wajib diisi');
    if(!lines.length)return err('Pilih minimal satu barang');
    if(lines.some(l=>{const it=items.find(i=>i.kode===l.kode);return it&&!isCons(it)})&&!ren)return err('Rencana kembali wajib diisi untuk alat');
    err('');go2.disabled=true;
    try{await api({action:'reqCreate',proyek,tglPakai:tgl,rencana:ren,cat:d.querySelector('#rqCat').value.trim(),lines});d.remove();toast('Permintaan terkirim');await refresh();go('req')}
    catch(e){err(e.message||'Gagal mengirim');go2.disabled=false}
  };
  setTimeout(()=>d.querySelector('#rqProyek').focus(),50);
}
function decideDialog(r){
  const todo=r.items.filter(x=>x.st==='menunggu');
  const d=modal(`<h2 style="margin:0 0 4px;font-size:18px">Proses ${esc(r.id)}</h2><p class="hint" style="margin:0 0 4px;color:var(--mu);font-size:13px">${esc(r.nama)} · ${esc(r.proyek)}${r.rencana?' · kembali '+esc(fmtID(r.rencana)):''}</p>
    <p class="hint" style="margin:0 0 12px;color:var(--mu);font-size:12.5px">Yang disetujui langsung diserahkan: alat tercatat dipinjam, stok material berkurang, dan formulir peminjaman dicetak.</p>
    <div class="dcl">${todo.map((x,i)=>`<div class="dc" data-k="${esc(x.kode)}"><div class="dct"><b>${esc(x.nama)}</b><small>${esc(x.kode)}${x.cons?' · '+x.jumlah+' '+esc(x.satuan||''):''}</small></div>
      <div class="dcs"><label><input type="radio" name="d${i}" value="1" checked> Setujui</label><label><input type="radio" name="d${i}" value="0"> Tolak</label></div>
      <input class="fi dcr" placeholder="Alasan penolakan" hidden></div>`).join('')}</div>
    <p id="dcErr" style="color:var(--er);font-size:13px;min-height:18px;margin:8px 0"></p>
    <div class="pfact"><button type="button" class="btn" id="dcGo">Simpan &amp; serahkan</button><button type="button" class="btn sec" id="dcX">Batal</button></div>`,520);
  d.addEventListener('change',e=>{const row=e.target.closest('.dc');if(row&&e.target.type==='radio'){const t=row.querySelector('.dcr');t.hidden=e.target.value==='1';if(!t.hidden)t.focus()}});
  d.querySelector('#dcX').onclick=()=>d.remove();
  d.querySelector('#dcGo').onclick=async()=>{
    const decisions=[...d.querySelectorAll('.dc')].map(row=>({kode:row.dataset.k,ok:row.querySelector('input[type=radio]:checked').value==='1',alasan:row.querySelector('.dcr').value.trim()}));
    if(decisions.find(x=>!x.ok&&x.alasan.length<2))return void(d.querySelector('#dcErr').textContent='Isi alasan untuk barang yang ditolak');
    const b=d.querySelector('#dcGo');b.disabled=true;b.textContent='Menyimpan…';
    try{
      const o=await api({action:'reqProcess',id:r.id,decisions});
      d.remove();await refresh();
      if(o.dok){toast('Diserahkan · '+o.dok);setTimeout(()=>printLoanMulti(o.dok),300)}
      else toast(decisions.some(x=>x.ok)?'Diserahkan':'Permintaan ditolak');
    }catch(e){d.querySelector('#dcErr').textContent=e.message||'Gagal';b.disabled=false;b.textContent='Simpan & serahkan'}
  };
}

const PAGES={dash:'Dashboard',barang:'Barang',pinjam:'Peminjaman',kal:'Kalibrasi',p3k:'Kotak P3K',label:'Label cetak'};
PAGES.user='Pengguna';PAGES.req='Permintaan';
let curPage='dash',saveKeep=false;
const p3kAlerts=()=>{ // isi kotak P3K yang habis / menipis / kedaluwarsa
  const out=[];
  items.filter(i=>isP3K(i.kat)).forEach(k=>(k.isi||[]).forEach(x=>{const s=isiState(x);if(s.out||s.low||s.expd||s.soon)out.push({k,x,s})}));
  return out;
};
const matAlerts=()=>items.filter(isCons).map(k=>({k,x:{nama:k.nama,stok:k.stok,min:k.min,exp:''}})).map(a=>Object.assign(a,{s:isiState(a.x)})).filter(a=>a.s.out||a.s.low); // material consumable habis / menipis
const kalDue=()=>tools().filter(i=>['lewat','segera'].includes(kalState(i).k)).sort((a,b)=>String(a.kalNext).localeCompare(String(b.kalNext)));
function pageSub(p){
  const t=tools(),act=t.filter(i=>i.pinjam).length;
  if(p==='dash')return new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  if(p==='barang')return t.length+' barang terdaftar';
  if(p==='pinjam')return act+' barang sedang dipinjam';
  if(p==='kal')return kalDue().length+' perlu perhatian';
  if(p==='p3k')return items.filter(i=>isP3K(i.kat)).length+' kotak';
  if(p==='label')return lastItem?lastItem.kode:'Pilih barang untuk melihat label';
  if(p==='user')return 'Kelola akun & peran';
  if(p==='req')return reqs.filter(r=>tabOf(r)==='act').length+' perlu tindakan';
  return '';
}
function go(p,keep){
  if(!PAGES[p])p='dash';
  {const m0=getMe();if(p==='user'&&!(m0&&m0.peran==='pic'))p='dash'}
  curPage=p;
  document.querySelectorAll('.page').forEach(el=>{el.hidden=el.id!=='pg-'+p});
  document.querySelectorAll('.nv[data-go],#bnav [data-go]').forEach(b=>b.classList.toggle('on',b.dataset.go===p));
  $('moreBtn').classList.toggle('on',p==='p3k'||p==='label');
  $('pgTitle').textContent=PAGES[p];$('pgSub').textContent=pageSub(p);
  $('addTxt').textContent=p==='p3k'?'Tambah kotak P3K':'Tambah barang';
  $('addBtn').style.visibility=(p==='user'||p==='req')?'hidden':'';
  try{localStorage.setItem('kode-barang-page',p)}catch(e){}
  closeMore();
  if(!keep)window.scrollTo(0,0);
  if(p==='dash')renderDash();
  if(p==='kal')renderKal();
  if(p==='user')renderUsers();
  if(p==='req')renderReq();
  if(p==='label'){label(lastItem||null);fitLabel()}
}
document.addEventListener('click',e=>{const g=e.target.closest('[data-go]');if(g&&g.dataset.go)go(g.dataset.go)});

/* ---- badge menu ---- */
function updateNav(){
  const v={pinjam:tools().filter(i=>i.pinjam).length,kal:kalDue().length,p3k:p3kAlerts().length};
  document.querySelectorAll('[data-nb]').forEach(el=>{const n=v[el.dataset.nb]||0;el.hidden=!n;if(el.tagName!=='I')el.textContent=n;el.classList.toggle('er',el.dataset.nb!=='pinjam')});
}
function uiRefresh(){updateNav();$('pgSub').textContent=pageSub(curPage);if(curPage==='dash')renderDash();if(curPage==='kal')renderKal()}

/* ---- dashboard ---- */
const dBadge=(c,t)=>`<span class="bdg ${c}">${esc(t)}</span>`;
function dItem(k,title,sub,right){return `<div class="di" data-k="${esc(k)}" tabindex="0"><div class="dm"><b>${esc(title)}</b><small>${esc(sub)}</small></div><div class="dr">${right}</div></div>`}
const dEmpty=t=>`<div class="lsempty">${t}</div>`;
function renderDash(){
  const t=tools(),act=t.filter(i=>i.pinjam),late=act.filter(pinjamLate),due=kalDue(),lewat=due.filter(i=>kalState(i).k==='lewat'),pa=p3kAlerts().concat(matAlerts());
  $('kTot').textContent=t.length;$('kTotS').textContent=t.filter(i=>canLoan(i.kat)&&!i.pinjam).length+' siap dipinjam · '+items.filter(i=>isP3K(i.kat)).length+' kotak P3K';
  $('kPin').textContent=act.length;$('kPinS').textContent=late.length?late.length+' telat kembali':'tidak ada yang telat';
  $('kKal').textContent=due.length;$('kKalS').textContent=lewat.length?lewat.length+' sudah lewat jadwal':(due.length?'jatuh tempo ≤ '+SOON+' hari':'semua aman');
  $('kP3k').textContent=pa.length;$('kP3kS').textContent=pa.length?'habis / menipis / kedaluwarsa':'semua stok aman';
  // per klasifikasi
  const m=new Map();t.forEach(i=>m.set(catName(i.kat),(m.get(catName(i.kat))||0)+1));
  const arr=[...m.entries()].sort((a,b)=>b[1]-a[1]),mx=Math.max(1,...arr.map(a=>a[1]));
  $('dKlas').innerHTML=arr.length?arr.map(([n,c])=>`<div class="bar"><span>${esc(n)}</span><i><u style="width:${Math.max(4,Math.round(c/mx*100))}%"></u></i><b>${c}</b></div>`).join(''):dEmpty('Belum ada barang.');
  // kalibrasi
  $('dKal').innerHTML=due.length?due.slice(0,6).map(i=>{const s=kalState(i);return dItem(i.kode,i.nama,i.kode+' · '+fmtID(i.kalNext),dBadge(s.c,s.t))}).join(''):dEmpty('Tidak ada kalibrasi yang jatuh tempo.');
  // dipinjam
  const pin=act.slice().sort((a,b)=>(pinjamLate(b)?1:0)-(pinjamLate(a)?1:0)||String(a.pinjam.rencana||'9').localeCompare(String(b.pinjam.rencana||'9')));
  $('dPin').innerHTML=pin.length?pin.slice(0,6).map(i=>{const l=pinjamLate(i);return dItem(i.kode,i.nama,i.pinjam.oleh+(i.pinjam.proyek?' · '+i.pinjam.proyek:''),dBadge(l?'er':'wr',l?'Telat':'Dipinjam')+(i.pinjam.rencana?`<small>${esc(fmtID(i.pinjam.rencana))}</small>`:''))}).join(''):dEmpty('Tidak ada barang yang sedang dipinjam.');
  // P3K
  $('dP3k').innerHTML=pa.length?pa.slice(0,6).map(({k,x,s})=>dItem(k.kode,x.nama,k.nama,isiBadges(x))).join(''):dEmpty('Semua stok P3K aman.');
  // aktivitas
  const ev=[];
  t.forEach(i=>{
    if(i.pinjam&&i.pinjam.tgl)ev.push({d:i.pinjam.tgl,k:i.kode,txt:i.pinjam.oleh+' meminjam '+i.nama,c:'wr',l:'Pinjam'});
    (i.riwayat||[]).forEach(r=>{
      if(r.tgl)ev.push({d:r.tgl,k:i.kode,txt:(r.oleh||'-')+' meminjam '+i.nama,c:'wr',l:'Pinjam'});
      if(r.kembali)ev.push({d:r.kembali,k:i.kode,txt:(r.oleh||'-')+' mengembalikan '+i.nama,c:'ok',l:'Kembali'});
    });
    const reg=i.dibuat?fmt(new Date(i.dibuat)):i.tgl;if(reg)ev.push({d:reg,k:i.kode,txt:'Barang baru: '+i.nama,c:'in',l:'Baru'});
  });
  ev.sort((a,b)=>String(b.d).localeCompare(String(a.d)));
  $('dAct').innerHTML=ev.length?ev.slice(0,8).map(e=>dItem(e.k,e.txt,fmtID(e.d),dBadge(e.c,e.l))).join(''):dEmpty('Belum ada aktivitas.');
}
$('pg-dash').addEventListener('click',e=>{
  const k=e.target.closest('[data-kpi]');
  if(k){const v=k.dataset.kpi;if(v==='p3k'){go('p3k');return}go('barang');$('fstat').value=v==='all'?'':v;$('cari').value='';render();return}
  const di=e.target.closest('.di');if(di)showDetail(di.dataset.k);
});
$('pg-dash').addEventListener('keydown',e=>{if(e.key==='Enter'){const di=e.target.closest('.di');if(di)showDetail(di.dataset.k)}});

/* ---- halaman kalibrasi ---- */
let kalFilt='due';
const KALCH=[['due','Perlu perhatian'],['lewat','Sudah lewat'],['segera','≤ '+SOON+' hari'],['ok','Aman'],['none','Belum dijadwalkan'],['all','Semua']];
function kalPick(i){
  const k=kalState(i).k;
  return kalFilt==='all'||(kalFilt==='due'?(k==='lewat'||k==='segera'):kalFilt==='none'?!k:k===kalFilt);
}
function renderKal(){
  const t=tools(),cnt={};KALCH.forEach(([v])=>{const keep=kalFilt;kalFilt=v;cnt[v]=t.filter(kalPick).length;kalFilt=keep});
  $('kalChips').innerHTML=KALCH.map(([v,l])=>`<button type="button" class="chip${kalFilt===v?' on':''}" data-v="${v}">${l} <b>${cnt[v]}</b></button>`).join('');
  const list=t.filter(kalPick).sort((a,b)=>String(a.kalNext||'9999').localeCompare(String(b.kalNext||'9999'))||a.kode.localeCompare(b.kode));
  $('kalStat').textContent=list.length+' barang';
  $('kalRows').innerHTML=list.map(i=>{
    const s=kalState(i);
    return `<tr data-k="${esc(i.kode)}" tabindex="0"><td data-label="Kode" class="mono">${esc(i.kode)}</td><td data-label="Barang"><b>${esc(i.nama)}</b>${i.merk?`<small class="dsub">${esc([i.merk,i.tipe].filter(Boolean).join(' / '))}</small>`:''}</td><td data-label="Terakhir">${i.kalLast?esc(fmtID(i.kalLast)):'-'}</td><td data-label="Berikutnya">${i.kalNext?esc(fmtID(i.kalNext)):'-'}</td><td data-label="Status">${s.k?dBadge(s.c,s.t):'<small>Belum dijadwalkan</small>'}</td><td data-label="No. sertifikat">${esc(i.kalNo||'-')}</td></tr>`;
  }).join('');
  $('kalEmpty').hidden=list.length>0;$('kalEmpty').textContent=t.length?'Tidak ada barang pada kategori ini.':'Belum ada barang.';
  document.querySelector('#kalCard .tw').hidden=!list.length;
}
$('kalChips').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;kalFilt=b.dataset.v;renderKal()};
$('kalRows').onclick=e=>{const r=e.target.closest('tr');if(r)showDetail(r.dataset.k)};
$('kalRows').onkeydown=e=>{if(e.key==='Enter'){const r=e.target.closest('tr');if(r)showDetail(r.dataset.k)}};

/* ---- halaman peminjaman & P3K ---- */
$('pjGoPinjam').onclick=()=>openToolbox('pinjam');
$('pjGoKembali').onclick=()=>openToolbox('kembali');
$('p3kNew').onclick=()=>$('addBtn').click();

/* ---- panel formulir (muncul dari kanan) ---- */
function openForm(){
  $('formPanel').classList.add('open');$('formPanel').setAttribute('aria-hidden','false');
  $('panelBack').classList.add('on');document.body.classList.add('noscroll');
  setTimeout(()=>{try{$('nama').focus({preventScroll:true})}catch(e){}},280);
}
function closeForm(){
  $('formPanel').classList.remove('open');$('formPanel').setAttribute('aria-hidden','true');
  $('panelBack').classList.remove('on');document.body.classList.remove('noscroll');
  if(editing)endEdit(true);
}
$('addBtn').onclick=()=>{
  if(editing)endEdit(true);
  if(curPage==='p3k')cat='P3K';
  else if(curPage==='barang'&&fk)cat=fk;
  else if(isP3K(cat))cat='TEST';
  drawCats();showNext();
  openForm();
};
$('panelClose').onclick=closeForm;$('panelBack').onclick=closeForm;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('formPanel').classList.contains('open')&&!document.querySelector('dialog[open]'))closeForm()});
$('simpanLagi').onclick=()=>{saveKeep=true;$('simpan').click()};

/* ---- menu lainnya (HP), tema, sidebar ---- */
function openMore(){$('moreInstall').hidden=$('install').hidden;$('moreSheet').classList.add('open');$('moreBack').classList.add('on')}
function closeMore(){$('moreSheet').classList.remove('open');$('moreBack').classList.remove('on')}
$('moreBtn').onclick=()=>($('moreSheet').classList.contains('open')?closeMore():openMore());
$('moreBack').onclick=closeMore;
$('moreSheet').addEventListener('click',e=>{
  const d=e.target.closest('[data-do]');if(!d)return;
  closeMore();
  ({op:()=>$('opBtn').click(),tb:()=>$('tbBtn').click(),install:()=>$('install').click(),theme:()=>$('themeBtn').click()})[d.dataset.do]();
});
function curTheme(){return document.documentElement.getAttribute('data-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}
function applyTheme(t){
  document.documentElement.setAttribute('data-theme',t);
  try{localStorage.setItem('kode-barang-theme',t)}catch(e){}
  $('themeTxt').textContent=t==='dark'?'Mode terang':'Mode gelap';
  const m=document.querySelector('meta[name=theme-color]');if(m)m.content=t==='dark'?'#071a38':'#0a2a5e';
}
$('themeBtn').onclick=()=>applyTheme(curTheme()==='dark'?'light':'dark');
$('themeTxt').textContent=curTheme()==='dark'?'Mode terang':'Mode gelap';
$('sbToggle').onclick=()=>{const c=document.body.classList.toggle('sbcol');try{localStorage.setItem('kode-barang-sbcol',c?'1':'0')}catch(e){}};
try{if(localStorage.getItem('kode-barang-sbcol')==='1')document.body.classList.add('sbcol')}catch(e){}
(()=>{let p='dash';try{p=localStorage.getItem('kode-barang-page')||'dash'}catch(e){}go(PAGES[p]?p:'dash',true)})();

/* ================= init ================= */
async function init(){
  if(typeof qrcode==='undefined')msg('Library QR gagal dimuat (periksa koneksi internet). Label sementara hanya berisi teks.',1);
  $('satList').innerHTML=SATUAN.map(x=>`<option value="${x}">`).join('');
  drawCats();loadSize();label(null);render();
  if(API){
    col=true; // penanda mode database bersama
    $('stat').dataset.lock='1';$('stat').textContent='memuat dari Google Sheets…';
    try{
      if(CFG.TOKEN){await refresh()}   // mode tanpa login (token statis di config.js)
      else{
        if(!getTok())await showLogin();
        try{await refresh()}catch(e){if(e&&e.auth){await showLogin();await refresh()}else throw e}
        addUserBox();
      }
    }catch(e){
      const m=(e&&e.message)||'periksa koneksi / URL di config.js';
      $('stat').textContent='gagal memuat: '+m;
      msg('Gagal memuat data: '+m+(e&&e.auth?' — token di config.js tidak cocok dengan LEGACY_TOKEN di Code.gs, atau Code.gs belum di-deploy New version.':''),1);
    }
    loaded=true;openFromHash();
    setInterval(()=>{if(!document.hidden)refresh().catch(()=>{})},30000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh().catch(()=>{})});
  }else{
    try{items=JSON.parse(localStorage.getItem(LS)||'[]')}catch(e){items=[]}
    render();drawCats();
    loaded=true;openFromHash();
  }
  syncQrOpt();
}
init();

(function(){
"use strict";
var CFG=window.LG_CONFIG||{};
var GOAL=5;
var NOTES={"Σοκολάτα":"Όλες οι σοκολάτες σερβίρονται και κρύες χωρίς χρέωση.","Τσάι":"Ζεστό ή κρύο.","Σνακ":"Στο καθιστικό σερβίρονται με πράσινη σαλάτα."};
var STATUS={new:"Ελήφθη",making:"Ετοιμάζεται",ready:"Έτοιμη",done:"Παραδόθηκε",cancel:"Ακυρώθηκε"};
var NEXT={new:"making",making:"ready",ready:"done"};
var NEXTLBL={new:"Ξεκίνα",making:"Έτοιμη",ready:"Παραδόθηκε"};
var ERR={NO_SESSION:"Η σύνδεση έληξε. Ξαναφόρτωσε τη σελίδα.",NO_PROFILE:"Χρειάζεται εγγραφή πριν την παραγγελία.",BAD_NAME:"Γράψε το όνομά σου.",BAD_PHONE:"Το κινητό θέλει 10 έως 15 ψηφία.",BAD_EMAIL:"Το email δεν φαίνεται σωστό.",ITEM_UNAVAILABLE:"Κάποιο είδος δεν είναι διαθέσιμο αυτή τη στιγμή. Βγάλ' το από το καλάθι.",SHOP_CLOSED:"Είμαστε κλειστά τώρα. Παραγγελίες Δευτέρα έως Παρασκευή, 07:00 με 18:00.",TOO_MANY_OPEN:"Έχεις ήδη 5 ανοιχτές παραγγελίες.",BAD_CART:"Το καλάθι είναι άδειο ή πολύ μεγάλο.",NOT_STAFF:"Ο λογαριασμός δεν έχει πρόσβαση στο ταμείο.",ORDER_CLOSED:"Η παραγγελία έχει ήδη κλείσει.","Invalid login":"Λάθος email ή κωδικός.","already registered":"Υπάρχει ήδη λογαριασμός με αυτό το email. Πάτα «Έχω ήδη λογαριασμό».","Password should be":"Ο κωδικός θέλει τουλάχιστον 6 χαρακτήρες.","Email not confirmed":"Το email δεν έχει επιβεβαιωθεί ακόμα.","not authorized":"Η αποστολή email δεν έχει ρυθμιστεί ακόμα. Ζήτα νέο κωδικό στο ταμείο.","Error sending":"Το email δεν στάλθηκε. Δοκίμασε ξανά σε λίγο.","should be different":"Ο νέος κωδικός πρέπει να είναι διαφορετικός από τον παλιό.","rate limit":"Πολλές προσπάθειες. Δοκίμασε ξανά σε λίγα λεπτά.","Signups not allowed":"Οι εγγραφές δεν έχουν ενεργοποιηθεί ακόμα.","Anonymous sign-ins are disabled":"Οι εγγραφές δεν έχουν ενεργοποιηθεί ακόμα."};

var sb=null,me=null,ALL=[],MENU=[],CATS=[],PROMOS=[],myOrders=[],T={orders:[],customers:[],mats:[],margins:[],recipes:[]},cart=[],busy=false,ready=false,bootErr="";
var sessUser=null;
function lastEmail(){try{return localStorage.getItem("lg_email")||""}catch(e){return""}}
function keepEmail(e){try{localStorage.setItem("lg_email",e)}catch(x){}}
var ui={login:!!lastEmail(),mode:"take",when:"Το συντομότερο",note:"",sub:"orders",cat:"",regErr:"",view:"home"};

function $(s){return document.querySelector(s)}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function eur(n){return Number(n).toLocaleString("el-GR",{minimumFractionDigits:2,maximumFractionDigits:2})+" €"}
function item(id){return MENU.find(function(m){return m.id===id})}
function errMsg(e){var m=(e&&e.message)||String(e||"");for(var k in ERR)if(m.indexOf(k)>=0)return ERR[k];return "Κάτι πήγε στραβά. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά."}
var toastT;
function toast(m){var t=$("#toast");t.textContent=m;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(function(){t.hidden=true},2800)}
function loadCart(){try{cart=JSON.parse(localStorage.getItem("lg_cart")||"[]")||[]}catch(e){cart=[]}}
function saveCart(){try{localStorage.setItem("lg_cart",JSON.stringify(cart))}catch(e){}}

/* ---------- Δεδομένα ---------- */
async function loadMenu(){
  var r=await sb.from("menu_items").select("*").order("sort");if(r.error)throw r.error;
  ALL=r.data;MENU=ALL.filter(function(m){return m.active});CATS=[];
  MENU.forEach(function(m){if(CATS.indexOf(m.cat)<0)CATS.push(m.cat)});
  if(CATS.indexOf(ui.cat)<0)ui.cat=CATS[0]||"";
  cart=cart.filter(function(l){return item(l.id)});saveCart();
}
async function loadPromos(){var r=await sb.from("promos").select("*").order("created_at",{ascending:false});if(!r.error)PROMOS=r.data}
async function loadMe(){
  var s=await sb.auth.getSession(),u=s.data.session&&s.data.session.user;
  sessUser=u||null;
  if(!u){me=null;return}
  var r=await sb.from("profiles").select("*").eq("id",u.id).maybeSingle();me=r.error?null:r.data;
  if(!me&&u.is_anonymous){await sb.auth.signOut();sessUser=null}
}
async function loadMyOrders(){
  if(!me||me.is_staff){myOrders=[];return}
  var r=await sb.from("orders").select("*").eq("customer_id",me.id).order("created_at",{ascending:false}).limit(10);if(!r.error)myOrders=r.data;
}
async function loadTameio(){
  if(!me||!me.is_staff)return;
  if(ui.sub==="orders"){var d=new Date();d.setDate(d.getDate()-2);var r=await sb.from("orders").select("*").gte("created_at",d.toISOString()).order("created_at",{ascending:false}).limit(200);if(!r.error)T.orders=r.data}
  if(ui.sub==="customers"){var c=await sb.from("profiles").select("*").eq("is_staff",false).order("created_at",{ascending:false}).limit(5000);if(!c.error)T.customers=c.data}
  if(ui.sub==="promos")await loadPromos();
  if(ui.sub==="mats"||ui.sub==="cost"){var mt=await sb.from("materials").select("*").order("name").limit(2000);if(!mt.error)T.mats=mt.data}
  if(ui.sub==="cost"){
    var pm=await sb.rpc("product_margins",{p_days:90});if(!pm.error)T.margins=pm.data;
    var rl=await sb.from("recipe_lines").select("*").limit(5000);if(!rl.error)T.recipes=rl.data;
  }
  if(ui.sub==="menu"){var m=await sb.from("menu_items").select("*").order("sort");if(!m.error)ALL=m.data}
}

/* ---------- Καλάθι & επιβράβευση ---------- */
function info(l){
  var m=item(l.id);if(!m)return null;var extra=0,names=[];
  (m.groups||[]).forEach(function(g,i){var c=g.c[(l.sel||[])[i]]||g.c[0];extra+=Number(c[1]);names.push(c[0])});
  return{m:m,unit:Number(m.price)+extra,opts:names.join(", ")};
}
function cartCount(){return cart.reduce(function(a,l){return a+l.qty},0)}
function totals(){
  var sub=0,best=0,coffees=0;
  cart.forEach(function(l){var x=info(l);if(!x)return;sub+=x.unit*l.qty;if(x.m.coffee){coffees+=l.qty;if(x.unit>best)best=x.unit}});
  var free=(me&&!me.is_staff&&me.stamps>=GOAL&&coffees>0)?best:0;
  return{sub:sub,free:free,total:sub-free,coffees:coffees};
}
function addLine(id,sel){
  sel=sel||[];var k=id+"|"+sel.join(".");
  var l=cart.find(function(x){return x.k===k});
  if(l)l.qty=Math.min(20,l.qty+1);else cart.push({k:k,id:id,qty:1,sel:sel});
  saveCart();renderBadge();toast(item(id).name+" στο καλάθι");
}

/* ---------- Αρχική ---------- */
function promoHTML(){return PROMOS.filter(function(p){return p.active}).map(function(p){return '<div class="promo"><h3>'+esc(p.title)+'</h3><p>'+esc(p.body)+'</p></div>'}).join("")}
var SET={hours:{days:[1,2,3,4,5],open:"07:00",close:"18:00"},force:false};
var DAYN={1:"Δευτέρα",2:"Τρίτη",3:"Τετάρτη",4:"Πέμπτη",5:"Παρασκευή",6:"Σάββατο",7:"Κυριακή"};
function mins(t){var a=String(t).split(":");return +a[0]*60+ +a[1]}
function athens(){
  var o={};new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Athens",weekday:"short",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(new Date()).forEach(function(x){o[x.type]=x.value});
  return{d:{Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6,Sun:7}[o.weekday],m:(+o.hour%24)*60+ +o.minute};
}
function shopState(){
  var H=SET.hours,n=athens(),today=H.days.indexOf(n.d)>=0;
  if(today&&n.m>=mins(H.open)&&n.m<mins(H.close))return{open:true,text:"Ανοιχτά τώρα · έως "+H.close};
  if(today&&n.m<mins(H.open))return{open:false,text:"Κλειστά τώρα · ανοίγουμε στις "+H.open};
  for(var k=1;k<=7;k++){var d=(n.d-1+k)%7+1;if(H.days.indexOf(d)>=0)return{open:false,text:"Κλειστά τώρα · ανοίγουμε "+(k===1?"αύριο":DAYN[d])+" "+H.open}}
  return{open:false,text:"Κλειστά"};
}
function canOrder(){return SET.force||shopState().open}
async function loadSettings(){var r=await sb.from("settings").select("*");if(r.error)return;r.data.forEach(function(x){if(x.key==="hours"&&x.value&&x.value.days)SET.hours=x.value;if(x.key==="force_open")SET.force=x.value===true})}
function renderStatus(){var st=shopState(),s=$("#status");s.textContent=st.text;s.classList.toggle("open",st.open)}
function renderHome(){
  $("#homePromos").innerHTML='<div class="promo"><h3>5 καφέδες, ο 6ος δώρο</h3><p>Κάθε καφές που παραγγέλνεις από την εφαρμογή είναι μία σφραγίδα.</p></div>'+promoHTML();
  renderStatus();
}

/* ---------- Κατάλογος ---------- */
function renderMenu(){
  if(!ready){$("#menuList").innerHTML='<p class="note">'+(bootErr?esc(bootErr):"Φόρτωση καταλόγου…")+'</p>';return}
  $("#cats").innerHTML=CATS.map(function(c){return '<button data-act="cat" data-v="'+esc(c)+'" aria-pressed="'+(ui.cat===c)+'">'+esc(c)+'</button>'}).join("");
  $("#menuList").innerHTML=CATS.map(function(c,i){
    return '<div class="cat" id="cat'+i+'"><h2>'+esc(c)+'</h2>'+(NOTES[c]?'<p class="note" style="margin:-4px 0 8px">'+NOTES[c]+'</p>':'')+MENU.filter(function(m){return m.cat===c}).map(function(m){
      var from=(m.groups||[]).some(function(g){return g.c.some(function(x){return Number(x[1])>0})});
      return '<div class="item">'+(m.image_url?'<img class="thumb" loading="lazy" alt="" src="'+esc(m.image_url)+'">':'')+'<div class="t"><b>'+esc(m.name)+'</b>'+(m.descr?'<span>'+esc(m.descr)+'</span>':'')+'</div><div class="p">'+(from?'από ':'')+eur(m.price)+'</div><button class="add" data-act="pick" data-v="'+esc(m.id)+'" aria-label="Προσθήκη: '+esc(m.name)+'">+</button></div>';
    }).join("")+'</div>';
  }).join("");
}
function openSheet(id){
  var m=item(id),G=m.groups||[];
  if(!G.length){addLine(id);return}
  var sel=G.map(function(g){return g.d||0});
  function extra(){return G.reduce(function(a,g,i){return a+Number(g.c[sel[i]][1])},0)}
  function draw(){
    var h=(m.image_url?'<img class="ph" alt="" src="'+esc(m.image_url)+'">':'')+'<h2 id="sheetTitle">'+esc(m.name)+'</h2><div class="note">'+eur(Number(m.price)+extra())+'</div>';
    G.forEach(function(g,i){h+='<div class="grp"><b>'+esc(g.l)+'</b><div class="seg three">'+g.c.map(function(x,n){return '<button data-g="'+i+'" data-n="'+n+'" aria-pressed="'+(sel[i]===n)+'">'+esc(x[0])+'</button>'}).join("")+'</div></div>'});
    h+='<div class="foot2"><button class="btn ghost" data-x="1">Άκυρο</button><button class="btn" data-ok="1">Στο καλάθι</button></div>';
    $("#sheet").innerHTML=h;
  }
  draw();$("#sheetBg").hidden=false;
  $("#sheet").onclick=function(e){
    var b=e.target.closest("button");if(!b)return;
    if(b.dataset.g){sel[+b.dataset.g]=+b.dataset.n;draw()}
    else if(b.dataset.x)closeSheet();
    else if(b.dataset.ok){addLine(id,sel.slice());closeSheet()}
  };
}
function closeSheet(){$("#sheetBg").hidden=true}

/* ---------- Εγγραφή ---------- */
var PW='style="border:2px solid var(--line);border-radius:12px;padding:11px 12px;background:#fff;width:100%"';
function regForm(btn){
  var err=ui.regErr?'<div class="err">'+esc(ui.regErr)+'</div>':'';
  if(ui.login&&!sessUser)return '<form class="form" data-form="login" novalidate>'
    +'<label>Email<input type="email" id="lg-email" autocomplete="username" maxlength="120" value="'+esc(lastEmail())+'"></label>'
    +'<label>Κωδικός<input type="password" id="lg-pw" autocomplete="current-password" '+PW+'></label>'
    +err+'<button class="btn dark" type="submit">Σύνδεση</button>'
    +'<button class="btn ghost small" type="button" data-act="forgot">Ξέχασα τον κωδικό μου</button>'
    +'<button class="btn ghost small" type="button" data-act="toReg">Δεν έχω λογαριασμό, θέλω εγγραφή</button></form>';
  return '<form class="form" data-form="reg" novalidate>'
    +'<label>Όνομα<input type="text" id="rg-name" autocomplete="given-name" maxlength="60" required></label>'
    +'<label>Κινητό (υποχρεωτικό)<input type="tel" id="rg-phone" autocomplete="tel" inputmode="tel" placeholder="69…" required></label>'
    +(sessUser?'<input type="hidden" id="rg-email" value="'+esc(sessUser.email||"")+'">'
      :'<label>Email (υποχρεωτικό)<input type="email" id="rg-email" autocomplete="username" maxlength="120" required></label>'
      +'<label>Κωδικός, τουλάχιστον 6 χαρακτήρες<input type="password" id="rg-pw" autocomplete="new-password" minlength="6" required '+PW+'></label>')
    +'<label class="chk"><input type="checkbox" id="rg-mail"><span>Θέλω να λαμβάνω προσφορές και νέα του Low Grass με email.</span></label>'
    +'<label class="chk"><input type="checkbox" id="rg-sms"><span>Θέλω να λαμβάνω προσφορές με SMS ή Viber.</span></label>'
    +'<label class="chk"><input type="checkbox" id="rg-terms"><span>Συμφωνώ να χρησιμοποιηθούν τα στοιχεία μου για τις παραγγελίες και την κάρτα επιβράβευσης, όπως γράφει η <a href="#privacy">ενημέρωση απορρήτου</a>.</span></label>'
    +err+'<button class="btn dark" type="submit">'+btn+'</button>'
    +(sessUser?'':'<button class="btn ghost small" type="button" data-act="toLogin">Έχω ήδη λογαριασμό</button>')+'</form>';
}
function normPhone(p){return String(p).replace(/[^\d+]/g,"")}
async function doReg(){
  var n=$("#rg-name").value.trim(),p=normPhone($("#rg-phone").value),e=$("#rg-email").value.trim().toLowerCase(),pw=($("#rg-pw")||{}).value||"";
  if(!n){ui.regErr=ERR.BAD_NAME;return false}
  if(!/^\+?\d{10,15}$/.test(p)){ui.regErr=ERR.BAD_PHONE;return false}
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)){ui.regErr=ERR.BAD_EMAIL;return false}
  if(!sessUser&&pw.length<6){ui.regErr=ERR["Password should be"];return false}
  if(!$("#rg-terms").checked){ui.regErr="Τσέκαρε τη συγκατάθεση για να συνεχίσεις.";return false}
  var cm=$("#rg-mail").checked,cs=$("#rg-sms").checked;
  try{
    if(!sessUser){
      var a=await sb.auth.signUp({email:e,password:pw});if(a.error)throw a.error;
      if(!a.data.session){ui.regErr="Η εγγραφή έγινε, αλλά χρειάζεται επιβεβαίωση του email πριν συνδεθείς.";return false}
      sessUser=a.data.session.user;keepEmail(e);
    }
    var r=await sb.rpc("save_profile",{p_name:n,p_phone:p,p_email:e,p_c_email:cm,p_c_sms:cs});if(r.error)throw r.error;
    me=r.data;ui.regErr="";return true;
  }catch(x){ui.regErr=errMsg(x);return false}
}
async function doLogin(){
  var e=$("#lg-email").value.trim().toLowerCase(),pw=$("#lg-pw").value;
  if(!e||!pw){ui.regErr="Γράψε email και κωδικό.";return false}
  var r=await sb.auth.signInWithPassword({email:e,password:pw});
  if(r.error){ui.regErr=errMsg(r.error);return false}
  keepEmail(e);await loadMe();await loadMyOrders();ui.regErr="";return true;
}

/* ---------- Κάρτα ---------- */
function linesText(o){return (o.lines||[]).map(function(l){return l.qty+"× "+l.name+(l.opts?" ("+l.opts+")":"")}).join(" · ")}
function stClass(s){return s==="ready"?"s-ready":s==="done"?"s-done":s==="cancel"?"s-cancel":""}
function stampsHTML(n){
  var h="";for(var i=1;i<=GOAL;i++)h+='<div class="stamp'+(i<=n?" on":"")+'">'+i+'</div>';
  return h+'<div class="stamp gift'+(n>=GOAL?" on":"")+'">ΔΩΡΟ</div>';
}
function orderNo(o){return "LG-"+String(o.id).padStart(4,"0")}
function when(ts){return new Date(ts).toLocaleString("el-GR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}
function renderCard(){
  var h="";
  if(ui.recover){$("#cardBody").innerHTML='<div class="panel"><h3>Νέος κωδικός</h3><form class="form" data-form="newpw" novalidate><label>Γράψε νέο κωδικό, τουλάχιστον 6 χαρακτήρες<input type="password" id="np-pw" autocomplete="new-password" '+PW+'></label>'+(ui.regErr?'<div class="err">'+esc(ui.regErr)+'</div>':'')+'<button class="btn dark" type="submit">Αποθήκευση κωδικού</button></form></div>';return}
  if(me&&me.is_staff){$("#cardBody").innerHTML='<div class="panel"><p>Είσαι συνδεδεμένος ως προσωπικό.</p><a class="btn dark small" href="#tameio">Στο ταμείο</a></div>';return}
  if(!me){
    h='<div class="stampcard"><h2>5 καφέδες, ο 6ος δώρο</h2><div class="stamps">'+stampsHTML(0)+'</div><div>Γράψου για να αρχίσεις να μαζεύεις σφραγίδες.</div></div>'
     +'<div class="panel"><h3>'+(ui.login&&!sessUser?"Σύνδεση":sessUser?"Συμπλήρωσε τα στοιχεία σου":"Εγγραφή")+'</h3>'+regForm("Φτιάξε την κάρτα μου")+'</div>';
    $("#cardBody").innerHTML=h;return;
  }
  var n=Math.min(me.stamps,GOAL),left=GOAL-n;
  h='<div class="stampcard"><h2>Γεια σου, '+esc(me.name)+'</h2><div class="stamps">'+stampsHTML(me.stamps)+'</div><div>'
    +(left>0?'Ακόμα <b>'+left+'</b> '+(left===1?'καφές':'καφέδες')+' μέχρι τον δωρεάν.':'<b>Ο επόμενος καφές σου είναι δώρο.</b> Θα αφαιρεθεί αυτόματα στο καλάθι.')
    +'</div></div>';
  var pr=promoHTML();if(pr)h+='<div class="promo-list">'+pr+'</div>';
  h+='<div class="panel"><h3>Οι παραγγελίες μου</h3>'+(myOrders.length?myOrders.map(function(o){
    return '<div class="order"><div class="h"><b>'+orderNo(o)+'</b><span class="st '+stClass(o.status)+'">'+STATUS[o.status]+'</span></div><div class="lines">'+esc(linesText(o))+'</div><div class="lines">'+eur(o.total)+' · '+when(o.created_at)+'</div></div>';
  }).join(""):'<p class="note">Δεν έχεις κάνει ακόμα παραγγελία.</p><a class="btn small" href="#menu">Στον κατάλογο</a>')+'</div>';
  h+='<div class="panel"><h3>Τα στοιχεία μου</h3><div>'+esc(me.phone)+' · '+esc(me.email)+'</div>'
    +'<div class="form" style="margin-top:10px"><label class="chk"><input type="checkbox" id="opt-mail" data-act="consent" '+(me.consent_email?"checked":"")+'><span>Προσφορές με email</span></label>'
    +'<label class="chk"><input type="checkbox" id="opt-sms" data-act="consent" '+(me.consent_sms?"checked":"")+'><span>Προσφορές με SMS ή Viber</span></label></div>'
    +'<div class="acts"><button class="btn ghost small" data-act="logout">Αποσύνδεση</button></div></div>';
  $("#cardBody").innerHTML=h;
}

/* ---------- Καλάθι ---------- */
function renderBadge(){var n=cartCount(),b=$("#cartBadge");b.textContent=n;b.hidden=!n}
function renderCart(){
  var el=$("#cartBody");
  if(!cart.length){el.innerHTML='<div class="empty"><p>Το καλάθι είναι άδειο.</p><a class="btn" href="#menu">Στον κατάλογο</a></div>';return}
  var t=totals();
  var h='<div class="panel">'+cart.map(function(l,i){var x=info(l);if(!x)return"";
    return '<div class="line"><div class="t"><b>'+esc(x.m.name)+'</b>'+(x.opts?'<span>'+esc(x.opts)+'</span>':'')+'</div><div class="qty"><button data-act="dec" data-v="'+i+'" aria-label="Λιγότερο">−</button><b>'+l.qty+'</b><button data-act="inc" data-v="'+i+'" aria-label="Περισσότερο">+</button></div><div style="min-width:64px;text-align:right;font-variant-numeric:tabular-nums">'+eur(x.unit*l.qty)+'</div></div>';
  }).join("")+'</div>';
  h+='<div class="panel"><div class="tot"><span>Σύνολο ειδών</span><span>'+eur(t.sub)+'</span></div>'
    +(t.free?'<div class="tot free"><span>6ος καφές δώρο</span><span>−'+eur(t.free)+'</span></div>':'')
    +'<div class="tot big"><span>Πληρωτέο</span><span>'+eur(t.total)+'</span></div>'
    +(me&&!t.free&&t.coffees?'<p class="note">Με αυτή την παραγγελία παίρνεις '+t.coffees+' '+(t.coffees===1?'σφραγίδα':'σφραγίδες')+'.</p>':'')+'</div>';
  h+='<div class="panel form"><div><b>Πώς το θέλεις;</b><div class="seg" style="margin-top:6px"><button data-act="mode" data-v="take" aria-pressed="'+(ui.mode==="take")+'">Take away</button><button data-act="mode" data-v="sit" aria-pressed="'+(ui.mode==="sit")+'">Θα καθίσω</button></div></div>'
    +'<div><b>Πότε περνάς;</b><div class="seg three" style="margin-top:6px">'+["Το συντομότερο","Σε 10 λεπτά","Σε 20 λεπτά"].map(function(w){return '<button data-act="when" data-v="'+w+'" aria-pressed="'+(ui.when===w)+'">'+w+'</button>'}).join("")+'</div></div>'
    +'<label>Σχόλιο<textarea id="ord-note" rows="2" maxlength="200" placeholder="π.χ. χωρίς καπάκι">'+esc(ui.note)+'</textarea></label></div>';
  if(me&&me.is_staff)h+='<div class="panel"><p class="note">Είσαι συνδεδεμένος ως προσωπικό. Οι παραγγελίες γίνονται από λογαριασμό πελάτη.</p></div>';
  else if(me&&!canOrder())h+='<div class="panel"><p style="margin:0"><b>Είμαστε κλειστά τώρα.</b> Δεχόμαστε παραγγελίες Δευτέρα έως Παρασκευή, '+SET.hours.open+' με '+SET.hours.close+'. Το καλάθι σου θα σε περιμένει.</p></div>';
  else if(me)h+='<div class="panel"><p style="margin:0 0 10px">Παραγγελία ως <b>'+esc(me.name)+'</b>. Πληρώνεις στο ταμείο όταν παραλάβεις.</p>'+(ui.regErr?'<div class="err" style="margin-bottom:8px">'+esc(ui.regErr)+'</div>':'')+'<button class="btn dark" style="width:100%" data-act="place">Στείλε την παραγγελία · '+eur(t.total)+'</button></div>';
  else h+='<div class="panel"><h3>'+(ui.login&&!sessUser?"Σύνδεση για να παραγγείλεις":"Γράψου για να παραγγείλεις")+'</h3><p class="note" style="margin-top:0">'+(ui.login&&!sessUser?"Με το email και τον κωδικό σου.":"Μία φορά μόνο. Από εδώ και πέρα μαζεύεις και σφραγίδες.")+'</p>'+regForm("Εγγραφή και συνέχεια")+'</div>';
  el.innerHTML=h;
}
async function place(){
  if(busy||!me||!cart.length)return;busy=true;
  ui.note=($("#ord-note")||{}).value||"";
  try{
    var r=await sb.rpc("place_order",{p_lines:cart.map(function(l){return{id:l.id,qty:l.qty,sel:l.sel||[]}}),p_mode:ui.mode,p_pickup:ui.when,p_note:ui.note});
    if(r.error)throw r.error;
    cart=[];saveCart();ui.note="";ui.regErr="";renderBadge();
    await Promise.all([loadMe(),loadMyOrders()]);
    toast("Η παραγγελία "+orderNo(r.data)+" στάλθηκε");location.hash="#card";renderCard();
  }catch(e){ui.regErr=errMsg(e);await loadMenu().catch(function(){});renderCart()}
  busy=false;
}

/* ---------- Ταμείο ---------- */
function renderTameio(){
  var el=$("#tameioBody"),h="";
  if(!me||!me.is_staff){
    $("#subtabs").hidden=true;
    el.innerHTML='<div class="panel"><h3>Σύνδεση προσωπικού</h3><form class="form" data-form="staff" novalidate><label>Email<input type="email" id="st-email" autocomplete="username"></label><label>Κωδικός<input type="password" id="st-pw" autocomplete="current-password" style="border:2px solid var(--line);border-radius:12px;padding:11px 12px;width:100%"></label>'+(ui.regErr?'<div class="err">'+esc(ui.regErr)+'</div>':'')+'<button class="btn dark" type="submit">Σύνδεση</button></form></div>';
    return;
  }
  $("#subtabs").hidden=false;
  document.querySelectorAll("#subtabs button").forEach(function(b){b.setAttribute("aria-pressed",b.dataset.sub===ui.sub);if(b.dataset.admin)b.hidden=me.role!=="admin"});
  if(ui.sub==="orders"){
    var live=T.orders.filter(function(o){return NEXT[o.status]}).reverse(),old=T.orders.filter(function(o){return !NEXT[o.status]});
    var today=new Date().toDateString(),td=T.orders.filter(function(o){return new Date(o.created_at).toDateString()===today&&o.status!=="cancel"});
    h+='<div class="kpis"><div><b>'+live.length+'</b><span>Σε εξέλιξη</span></div><div><b>'+td.length+'</b><span>Σήμερα</span></div><div><b>'+eur(td.reduce(function(a,o){return a+Number(o.total)},0))+'</b><span>Τζίρος εφαρμογής σήμερα</span></div></div>';
    h+='<div class="panel"><h3>Σε εξέλιξη</h3>'+(live.length?live.map(function(o){
      return '<div class="order"><div class="h"><b>'+orderNo(o)+' · '+esc(o.customer_name)+' · '+esc(o.customer_phone)+'</b><span class="st '+stClass(o.status)+'">'+STATUS[o.status]+'</span></div>'
        +'<div class="lines">'+esc(linesText(o))+'</div><div class="lines">'+(o.mode==="take"?"Take away":"Θα καθίσει")+' · '+esc(o.pickup)+' · '+when(o.created_at)+' · '+eur(o.total)+(o.free_used?' · 1 καφές δώρο':'')+(o.note?' · «'+esc(o.note)+'»':'')+'</div>'
        +'<div class="acts"><button class="btn dark small" data-act="st" data-no="'+o.id+'" data-v="'+NEXT[o.status]+'">'+NEXTLBL[o.status]+'</button><button class="btn ghost small" data-act="st" data-no="'+o.id+'" data-v="cancel">Ακύρωση</button></div></div>';
    }).join(""):'<p class="note">Καμία παραγγελία αυτή τη στιγμή. Η λίστα ανανεώνεται μόνη της.</p>')+'</div>';
    if(old.length)h+='<div class="panel"><h3>Ιστορικό 2 ημερών</h3>'+old.slice(0,40).map(function(o){return '<div class="order"><div class="h"><b>'+orderNo(o)+' · '+esc(o.customer_name)+'</b><span class="st '+stClass(o.status)+'">'+STATUS[o.status]+'</span></div><div class="lines">'+esc(linesText(o))+' · '+eur(o.total)+'</div></div>'}).join("")+'</div>';
  }
  if(ui.sub==="customers"){
    var C=T.customers,ml=C.filter(function(c){return c.consent_email}),sm=C.filter(function(c){return c.consent_sms});
    h+='<div class="kpis"><div><b>'+C.length+'</b><span>Εγγεγραμμένοι</span></div><div><b>'+ml.length+'</b><span>Δέχονται email</span></div><div><b>'+sm.length+'</b><span>Δέχονται SMS</span></div></div>';
    h+='<div class="panel"><h3>Πελάτες</h3>'+(C.length?'<div class="acts" style="margin:0 0 10px"><button class="btn dark small" data-act="csv">Λήψη λίστας (CSV)</button><button class="btn ghost small" data-act="copyMail">Αντιγραφή email</button><button class="btn ghost small" data-act="copySms">Αντιγραφή κινητών</button></div><p class="note">Η αντιγραφή παίρνει μόνο όσους έχουν δώσει συγκατάθεση. Το CSV έχει στήλες συγκατάθεσης για εισαγωγή σε Mailchimp.</p><textarea id="copyOut" rows="3" style="width:100%;border:2px solid var(--line);border-radius:12px;padding:10px" hidden readonly></textarea><div class="tbl"><table><thead><tr><th>Όνομα</th><th>Κινητό</th><th>Email</th><th>Email ΟΚ</th><th>SMS ΟΚ</th><th>Σφραγίδες</th><th>Δώρα</th><th>Εγγραφή</th></tr></thead><tbody>'
      +C.map(function(c){return '<tr><td>'+esc(c.name)+'</td><td>'+esc(c.phone)+'</td><td>'+esc(c.email)+'</td><td>'+(c.consent_email?"Ναι":"Όχι")+'</td><td>'+(c.consent_sms?"Ναι":"Όχι")+'</td><td>'+c.stamps+'</td><td>'+c.free_redeemed+'</td><td>'+new Date(c.created_at).toLocaleDateString("el-GR")+'</td></tr>'}).join("")
      +'</tbody></table></div>':'<p class="note">Δεν υπάρχουν ακόμα εγγραφές. Κάθε πελάτης που γράφεται για να παραγγείλει εμφανίζεται εδώ.</p>')+'</div>';
  }
  if(ui.sub==="promos"){
    h+='<div class="panel"><h3>Νέο promo</h3><form class="form" data-form="promo"><label>Τίτλος<input type="text" id="pr-title" maxlength="40" placeholder="π.χ. Δευτέρα με cookie δώρο"></label><label>Κείμενο<textarea id="pr-text" rows="2" maxlength="140"></textarea></label><button class="btn dark" type="submit">Δημοσίευση στην εφαρμογή</button></form><p class="note">Εμφανίζεται αμέσως στην αρχική και στην κάρτα κάθε πελάτη.</p></div>';
    h+='<div class="panel"><h3>Όλα τα promo</h3><div class="order"><div class="h"><b>5 καφέδες, ο 6ος δώρο</b><span class="st">Μόνιμο</span></div></div>'+PROMOS.map(function(p){return '<div class="order"><div class="h"><b>'+esc(p.title)+'</b><span class="st '+(p.active?"":"s-done")+'">'+(p.active?"Ενεργό":"Κλειστό")+'</span></div><div class="lines">'+esc(p.body)+'</div><div class="acts"><button class="btn ghost small" data-act="prToggle" data-v="'+p.id+'">'+(p.active?"Κλείσιμο":"Άνοιγμα")+'</button><button class="btn ghost small" data-act="prDel" data-v="'+p.id+'">Διαγραφή</button></div></div>'}).join("")+'</div>';
  }
  if(ui.sub==="menu"){
    var adm=me.role==="admin";
    h+='<div class="panel"><h3>'+(adm?"Προϊόντα και τιμές":"Διαθεσιμότητα")+'</h3><p class="note" style="margin-top:0">Ξετσέκαρε ό,τι τελείωσε για να μη φαίνεται στον κατάλογο.'+(adm?" Πάτα «Αλλαγή» για όνομα, κατηγορία, περιγραφή και τιμή.":" Προϊόντα και τιμές τα αλλάζει μόνο ο διαχειριστής.")+'</p>'
      +(adm?'<div class="acts" style="margin:0 0 8px"><button class="btn dark small" data-act="itemNew">Νέο προϊόν</button></div>':'')
      +ALL.map(function(m){
      return '<div class="line"><label class="chk" style="flex:1;display:flex;gap:10px;align-items:center;min-width:0"><input type="checkbox" data-act="mActive" data-v="'+esc(m.id)+'" '+(m.active?"checked":"")+' style="width:20px;height:20px;flex:none;accent-color:var(--grass)"><span><b>'+esc(m.name)+'</b><br><span class="note">'+esc(m.cat)+'</span></span></label><b style="font-variant-numeric:tabular-nums;white-space:nowrap">'+eur(m.price)+'</b>'+(adm?'<button class="btn ghost small" data-act="itemEdit" data-v="'+esc(m.id)+'">Αλλαγή</button>':'')+'</div>';
    }).join("")+'</div>';
  }
  if(ui.sub==="mats"&&me.role==="admin"){
    var ch=T.mats.filter(function(m){return m.prev_price!=null&&Number(m.prev_price)!==Number(m.last_price)}).sort(function(a,b){return a.last_date<b.last_date?1:-1});
    h+='<div class="panel"><h3>Αλλαγές τιμών αγοράς</h3>'+(ch.length?ch.slice(0,25).map(function(m){var d=pct(m.last_price,m.prev_price);
      return '<div class="order"><div class="h"><b>'+esc(m.name)+'</b><span class="chip '+(d>0?"down":"up")+'">'+(d>0?"+":"")+d.toFixed(1).replace(".",",")+'%</span></div><div class="lines">'+eur(m.prev_price)+' → '+eur(m.last_price)+' ανά '+esc(m.unit)+' · '+fdate(m.last_date)+' · '+esc(m.supplier||"")+'</div></div>'}).join(""):'<p class="note">Καμία αλλαγή τιμής ακόμα.</p>')+'</div>';
    h+='<div class="panel"><h3>Υλικά ('+T.mats.length+')</h3><p class="note" style="margin-top:0">Όρισε σε κάθε υλικό πόσες μονάδες συνταγής έχει μία μονάδα αγοράς, π.χ. σακούλα 1 κιλού = 1000 g. Έτσι βγαίνει σωστά το κόστος.</p><input type="text" id="mat-q" placeholder="Αναζήτηση υλικού ή προμηθευτή" value="'+esc(ui.matq||"")+'" style="width:100%;border:2px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:6px"><div id="matList">'+matRows()+'</div></div>';
  }
  if(ui.sub==="cost"&&me.role==="admin"){
    var withR=T.margins.filter(function(x){return x.lines>0&&x.margin_now!=null});
    var avg=withR.length?withR.reduce(function(a,x){return a+Number(x.margin_now)},0)/withR.length:null;
    h+='<div class="kpis"><div><b>'+withR.length+'/'+T.margins.length+'</b><span>Προϊόντα με συνταγή</span></div><div><b>'+(avg==null?"–":pc(avg))+'</b><span>Μέσο margin</span></div><div><b>'+withR.filter(function(x){return trend(x)==="down"}).length+'</b><span>Με πτωτικό margin</span></div></div>';
    h+='<div class="panel"><h3>Κόστος και margin ανά προϊόν</h3><p class="note" style="margin-top:0">Το margin υπολογίζεται στην τιμή χωρίς ΦΠΑ, με τις τελευταίες τιμές αγοράς. Η τάση συγκρίνει με πριν από 90 ημέρες. Για προϊόντα με μεγέθη μετράει η βασική τιμή.</p>'+T.margins.map(function(x){
      var t=trend(x),sg=suggest(x),body;
      if(!x.lines)body='<span class="chip none">Χωρίς συνταγή</span>';
      else body='<span class="chip '+(t==="down"?"down":t==="up"?"up":"")+'">'+pc(x.margin_now)+' · '+(t==="down"?"πτωτικό":t==="up"?"ανοδικό":"σταθερό")+'</span>';
      return '<div class="order"><div class="h"><b>'+esc(x.name)+'</b>'+body+'</div><div class="lines">Τιμή '+eur(x.price)+(x.lines?' · κόστος '+eur(x.cost_now)+' · πριν 90 ημέρες '+pc(x.margin_then):'')+'</div>'+(sg?'<div class="lines" style="color:var(--warn);font-weight:600">Πρόταση: '+eur(sg)+' (+'+eur(sg-Number(x.price))+') για να γυρίσει το margin στο '+pc(x.margin_then)+'</div>':'')+'<div class="acts"><button class="btn ghost small" data-act="recipe" data-v="'+esc(x.menu_item_id)+'">'+(x.lines?"Συνταγή ("+x.lines+")":"Φτιάξε συνταγή")+'</button></div></div>';
    }).join("")+'</div>';
  }
  if(ui.sub==="qr"){
    h+='<div class="qrbox" id="qrBox"></div><div class="acts" style="justify-content:center"><button class="btn dark small" data-act="qrDl">Λήψη QR για εκτύπωση (PNG)</button></div><p class="note" style="text-align:center">Το QR ανοίγει: '+esc(menuUrl())+'</p>';
  }
  h+='<div class="acts" style="margin-top:16px"><button class="btn ghost small" data-act="staffOut">Αποσύνδεση προσωπικού</button></div>';
  el.innerHTML=h;
  if(ui.sub==="qr")drawQR();
}
function pct(a,b){return b>0?(Number(a)-Number(b))/Number(b)*100:0}
function pc(v){return v==null?"–":(Number(v)*100).toFixed(1).replace(".",",")+"%"}
function fdate(d){return d?d.slice(8,10)+"/"+d.slice(5,7)+"/"+d.slice(0,4):""}
function trend(x){if(x.margin_now==null||x.margin_then==null)return"";var d=Number(x.margin_now)-Number(x.margin_then);return d<-0.01?"down":d>0.01?"up":"flat"}
function suggest(x){
  if(!x.lines||x.margin_now==null||x.margin_then==null)return 0;
  var mt=Number(x.margin_then);if(mt-Number(x.margin_now)<0.02||mt>=1)return 0;
  var g=Number(x.cost_now)/(1-mt)*(1+Number(x.vat)/100),r=Math.ceil(g*10-1e-9)/10;
  return r>Number(x.price)?r:0;
}
function unitCost(m){return Number(m.last_price||0)/Number(m.content_qty||1)}
function matRows(){
  var q=(ui.matq||"").toLowerCase(),L=T.mats.filter(function(m){return !q||(m.name+" "+(m.supplier||"")).toLowerCase().indexOf(q)>=0});
  L.sort(function(a,b){return (b.active-a.active)||a.name.localeCompare(b.name,"el")});
  return L.length?L.map(function(m){
    return '<div class="line"'+(m.active?'':' style="opacity:.5"')+'><div class="t"><b>'+esc(m.name)+'</b><span>'+esc(m.supplier||"")+' · '+eur(m.last_price||0)+' ανά '+esc(m.unit)+' · 1 '+esc(m.unit)+' = '+Number(m.content_qty)+' '+esc(m.recipe_unit||m.unit)+(m.active?'':' · εκτός συνταγών')+'</span></div><button class="btn ghost small" data-act="matEdit" data-v="'+m.id+'">Ρύθμιση</button></div>';
  }).join(""):'<p class="note">Δεν βρέθηκε υλικό.</p>';
}
function openMat(id){
  var m=T.mats.find(function(x){return String(x.id)===String(id)});if(!m)return;
  $("#sheet").innerHTML='<h2 id="sheetTitle">Υλικό</h2><div class="note">'+esc(m.name)+'<br>'+eur(m.last_price||0)+' ανά '+esc(m.unit)+'</div><form class="form" data-form="mat" data-id="'+m.id+'" novalidate style="margin-top:12px">'
    +'<label>Μονάδα συνταγής, π.χ. g, ml, τεμ, φέτα<input type="text" id="mt-unit" maxlength="12" value="'+esc(m.recipe_unit||m.unit)+'"></label>'
    +'<label>Πόσες τέτοιες μονάδες έχει 1 '+esc(m.unit)+' αγοράς<input type="text" id="mt-qty" inputmode="decimal" value="'+String(Number(m.content_qty)).replace(".",",")+'"></label>'
    +'<label class="chk"><input type="checkbox" id="mt-active" '+(m.active?"checked":"")+'><span>Χρησιμοποιείται σε συνταγές</span></label>'
    +'<div class="err" id="mt-err" hidden></div><div class="foot2"><button class="btn ghost" type="button" data-x="1">Άκυρο</button><button class="btn" type="submit">Αποθήκευση</button></div></form>';
  $("#sheetBg").hidden=false;$("#sheet").onclick=function(e){var b=e.target.closest("button");if(b&&b.dataset.x)closeSheet()};
}
async function saveMat(id){
  var q=parseFloat($("#mt-qty").value.replace(",",".")),u=$("#mt-unit").value.trim(),er=$("#mt-err");
  if(isNaN(q)||q<=0){er.textContent="Γράψε αριθμό μεγαλύτερο από το μηδέν.";er.hidden=false;return}
  var r=await sb.from("materials").update({content_qty:q,recipe_unit:u||null,active:$("#mt-active").checked}).eq("id",id).select();
  if(r.error||!r.data.length){er.textContent=r.error?errMsg(r.error):"Δεν αποθηκεύτηκε.";er.hidden=false;return}
  closeSheet();await loadTameio();renderTameio();toast("Αποθηκεύτηκε");
}
function recipeOpts(q){
  q=(q||"").toLowerCase();
  return T.mats.filter(function(m){return m.active&&(!q||m.name.toLowerCase().indexOf(q)>=0)}).slice(0,60).map(function(m){return '<option value="'+m.id+'">'+esc(m.name)+' ('+esc(m.recipe_unit||m.unit)+')</option>'}).join("");
}
function openRecipe(pid){
  var x=T.margins.find(function(z){return z.menu_item_id===pid});if(!x)return;
  var L=T.recipes.filter(function(r){return r.menu_item_id===pid}),cost=0;
  var rows=L.map(function(r){var m=T.mats.find(function(z){return z.id===r.material_id})||{name:";",unit:""},c=Number(r.qty)*unitCost(m);cost+=c;
    return '<div class="line"><div class="t"><b>'+esc(m.name)+'</b><span>'+String(Number(r.qty)).replace(".",",")+' '+esc(m.recipe_unit||m.unit)+' · '+eur(c)+'</span></div><button class="btn ghost small" type="button" data-rm="'+r.id+'">Αφαίρεση</button></div>'}).join("");
  var net=Number(x.price)/(1+Number(x.vat)/100);
  $("#sheet").innerHTML='<h2 id="sheetTitle">Συνταγή</h2><div class="note">'+esc(x.name)+' · τιμή '+eur(x.price)+' · χωρίς ΦΠΑ '+eur(net)+'</div>'
    +'<div class="panel" style="margin-top:10px">'+(rows||'<p class="note" style="margin:0">Δεν έχει υλικά ακόμα.</p>')+(L.length?'<div class="tot big"><span>Κόστος</span><span>'+eur(cost)+'</span></div><div class="tot"><span>Margin</span><span>'+pc(net>0?1-cost/net:null)+'</span></div>':'')+'</div>'
    +'<form class="form" data-form="rline" data-id="'+esc(pid)+'" novalidate style="margin-top:12px"><label>Βρες υλικό<input type="text" id="rc-q" placeholder="γράψε μέρος του ονόματος"></label><label>Υλικό<select id="rc-mat">'+recipeOpts("")+'</select></label><label>Ποσότητα στη μονάδα συνταγής του υλικού<input type="text" id="rc-qty" inputmode="decimal"></label><div class="err" id="rc-err" hidden></div><div class="foot2"><button class="btn ghost" type="button" data-x="1">Κλείσιμο</button><button class="btn" type="submit">Προσθήκη υλικού</button></div></form>';
  $("#sheetBg").hidden=false;
  $("#sheet").onclick=async function(e){var b=e.target.closest("button");if(!b)return;
    if(b.dataset.x){closeSheet();renderTameio()}
    else if(b.dataset.rm){b.disabled=true;var r=await sb.from("recipe_lines").delete().eq("id",+b.dataset.rm);if(r.error){toast(errMsg(r.error));return}await loadTameio();openRecipe(pid)}
  };
}
async function addRLine(pid){
  var mid=+$("#rc-mat").value,q=parseFloat($("#rc-qty").value.replace(",",".")),er=$("#rc-err");
  if(!mid){er.textContent="Διάλεξε υλικό.";er.hidden=false;return}
  if(isNaN(q)||q<=0){er.textContent="Γράψε ποσότητα μεγαλύτερη από το μηδέν.";er.hidden=false;return}
  var r=await sb.from("recipe_lines").upsert({menu_item_id:pid,material_id:mid,qty:q},{onConflict:"menu_item_id,material_id"}).select();
  if(r.error||!r.data.length){er.textContent=r.error?errMsg(r.error):"Δεν αποθηκεύτηκε.";er.hidden=false;return}
  await loadTameio();openRecipe(pid);
}
function openEdit(id){
  var m=id?ALL.find(function(x){return x.id===id}):{cat:"",name:"",descr:"",price:0,coffee:false},cats=[];
  if(!m)return;ALL.forEach(function(x){if(cats.indexOf(x.cat)<0)cats.push(x.cat)});
  $("#sheet").innerHTML='<h2 id="sheetTitle">'+(id?"Αλλαγή προϊόντος":"Νέο προϊόν")+'</h2><form class="form" data-form="item" data-id="'+esc(id||"")+'" novalidate style="margin-top:12px">'
    +'<label>Όνομα<input type="text" id="it-name" maxlength="80" value="'+esc(m.name)+'"></label>'
    +'<label>Κατηγορία<input type="text" id="it-cat" list="it-cats" maxlength="40" value="'+esc(m.cat)+'"><datalist id="it-cats">'+cats.map(function(c){return '<option value="'+esc(c)+'">'}).join("")+'</datalist></label>'
    +'<label>Περιγραφή<textarea id="it-descr" rows="2" maxlength="200">'+esc(m.descr||"")+'</textarea></label>'
    +'<label>Τιμή σε €<input type="text" id="it-price" inputmode="decimal" value="'+Number(m.price).toFixed(2).replace(".",",")+'"></label>'
    +'<label>Φωτογραφία'+(m.image_url?'<img class="ph" alt="" src="'+esc(m.image_url)+'" style="max-height:140px;margin:6px 0">':'')+'<input type="file" id="it-img" accept="image/*"></label>'
    +(m.image_url?'<label class="chk"><input type="checkbox" id="it-noimg"><span>Αφαίρεση φωτογραφίας</span></label>':'')
    +'<label class="chk"><input type="checkbox" id="it-coffee" '+(m.coffee?"checked":"")+'><span>Είναι καφές και μετράει σφραγίδα</span></label>'
    +'<div class="err" id="it-err" hidden></div>'
    +'<div class="foot2"><button class="btn ghost" type="button" data-x="1">Άκυρο</button><button class="btn" type="submit">Αποθήκευση</button></div>'
    +(id?'<div class="acts" style="margin-top:14px"><button class="btn ghost small" type="button" data-del="1">Διαγραφή προϊόντος</button></div>':'')+'</form>';
  $("#sheetBg").hidden=false;
  $("#sheet").onclick=function(e){
    var b=e.target.closest("button");if(!b)return;
    if(b.dataset.x)closeSheet();
    else if(b.dataset.del){
      if(b.dataset.sure){closeSheet();staffDo(function(){return sb.from("menu_items").delete().eq("id",id)}).then(loadMenu).then(function(){toast("Το προϊόν διαγράφηκε")})}
      else{b.dataset.sure="1";b.textContent="Πάτα ξανά για οριστική διαγραφή"}
    }
  };
}
function shrink(file){
  return new Promise(function(res,rej){
    var u=URL.createObjectURL(file),im=new Image();
    im.onload=function(){var k=Math.min(1,900/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);
      c.getContext("2d").drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);c.toBlob(function(b){b?res(b):rej(new Error("img"))},"image/jpeg",0.82)};
    im.onerror=function(){URL.revokeObjectURL(u);rej(new Error("img"))};im.src=u;
  });
}
async function saveItem(id){
  var er=$("#it-err");function fail(t){er.textContent=t;er.hidden=false}
  var name=$("#it-name").value.trim(),cat=$("#it-cat").value.trim(),descr=$("#it-descr").value.trim(),price=parseFloat($("#it-price").value.replace(",",".")),coffee=$("#it-coffee").checked;
  if(!name)return fail("Γράψε όνομα προϊόντος.");
  if(!cat)return fail("Γράψε ή διάλεξε κατηγορία.");
  if(isNaN(price)||price<0||price>999)return fail("Η τιμή δεν είναι σωστή.");
  var row={name:name,cat:cat,descr:descr||null,price:Math.round(price*100)/100,coffee:coffee},r;
  var newId=id||"n"+Date.now().toString(36),f=($("#it-img").files||[])[0];
  if(f){
    var blob;try{blob=await shrink(f)}catch(x){return fail("Η φωτογραφία δεν διαβάστηκε. Δοκίμασε JPG ή PNG.")}
    var path=newId+"-"+Date.now().toString(36)+".jpg",up=await sb.storage.from("menu").upload(path,blob,{contentType:"image/jpeg",upsert:true});
    if(up.error)return fail("Η φωτογραφία δεν ανέβηκε: "+errMsg(up.error));
    row.image_url=sb.storage.from("menu").getPublicUrl(path).data.publicUrl;
  }else if($("#it-noimg")&&$("#it-noimg").checked)row.image_url=null;
  if(id)r=await sb.from("menu_items").update(row).eq("id",id).select();
  else{
    var same=ALL.filter(function(x){return x.cat===cat}),all=ALL.map(function(x){return x.sort});
    row.id=newId;
    row.sort=same.length?Math.max.apply(null,same.map(function(x){return x.sort}))+1:(Math.floor((all.length?Math.max.apply(null,all):0)/100)+1)*100;
    row.groups=coffee?[{l:"Ζάχαρη",c:[["Σκέτος",0],["Μέτριος",0],["Γλυκός",0]],d:1}]:[];
    r=await sb.from("menu_items").insert(row).select();
  }
  if(r.error)return fail(errMsg(r.error));
  if(!r.data||!r.data.length)return fail("Δεν έχεις δικαίωμα να αλλάξεις τον κατάλογο.");
  closeSheet();await loadTameio();await loadMenu();renderTameio();toast("Αποθηκεύτηκε");
}
function menuUrl(){return location.origin+location.pathname+"#menu"}
function makeQR(){var q=window.qrcode(0,"H");q.addData(menuUrl());q.make();return q}
function qrLogo(n){var b=Math.round(n*0.26);if((n-b)%2)b++;var x=(n+4-b)/2;return '<rect x="'+x+'" y="'+x+'" width="'+b+'" height="'+b+'" fill="#fff"/><image href="logo.svg" x="'+(x+.6)+'" y="'+(x+.6)+'" width="'+(b-1.2)+'" height="'+(b-1.2)+'"/>'}
function drawQR(){
  var box=$("#qrBox");if(!box)return;
  try{var q=makeQR(),n=q.getModuleCount(),p="";
    for(var r=0;r<n;r++)for(var c=0;c<n;c++)if(q.isDark(r,c))p+="M"+(c+2)+" "+(r+2)+"h1v1h-1z";
    box.innerHTML='<div class="cap">Σκάναρε για κατάλογο<br>και παραγγελία</div><svg viewBox="0 0 '+(n+4)+' '+(n+4)+'" role="img" aria-label="QR code καταλόγου"><rect width="100%" height="100%" fill="#fff"/><path d="'+p+'" fill="#14522e"/>'+qrLogo(n)+'</svg><div class="note">low grass · Πανεπιστημίου 25</div>';
  }catch(e){box.innerHTML='<p class="err">Το QR δεν μπόρεσε να δημιουργηθεί.</p>'}
}
function download(name,href){var a=document.createElement("a");a.href=href;a.download=name;document.body.appendChild(a);a.click();a.remove()}
function qrDownload(){
  var q=makeQR(),n=q.getModuleCount(),s=24,m=4,cv=document.createElement("canvas");cv.width=cv.height=(n+m*2)*s;
  var x=cv.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,cv.width,cv.height);x.fillStyle="#14522e";
  for(var r=0;r<n;r++)for(var c=0;c<n;c++)if(q.isDark(r,c))x.fillRect((c+m)*s,(r+m)*s,s,s);
  var b=Math.round(n*0.26);if((n-b)%2)b++;var o=(n+m*2-b)/2*s,w=b*s,img=new Image();
  function done(){download("low-grass-qr.png",cv.toDataURL("image/png"))}
  img.onload=function(){x.fillStyle="#fff";x.fillRect(o,o,w,w);var h=w*0.9,lw=h*359.4/388.6;x.drawImage(img,o+(w-lw)/2,o+(w-h)/2,lw,h);done()};
  img.onerror=done;img.src="logo.svg";
}
function csvDownload(){
  function q(v){return '"'+String(v==null?"":v).replace(/"/g,'""')+'"'}
  var rows=[["Name","Phone","Email","Email consent","SMS consent","Stamps","Free coffees","Joined"]].concat(T.customers.map(function(c){return[c.name,c.phone,c.email,c.consent_email?"yes":"no",c.consent_sms?"yes":"no",c.stamps,c.free_redeemed,c.created_at.slice(0,10)]}));
  var url=URL.createObjectURL(new Blob(["﻿"+rows.map(function(r){return r.map(q).join(",")}).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  download("low-grass-pelates.csv",url);setTimeout(function(){URL.revokeObjectURL(url)},5000);
}
function copy(list){
  var txt=list.join(", "),out=$("#copyOut");
  if(!list.length){toast("Κανείς δεν έχει δώσει συγκατάθεση ακόμα");return}
  function fb(){out.hidden=false;out.value=txt;out.select();toast("Επίλεξε και αντίγραψε το κείμενο")}
  try{navigator.clipboard.writeText(txt).then(function(){toast("Αντιγράφηκαν "+list.length)},fb)}catch(e){fb()}
}
async function staffDo(fn){try{var r=await fn();if(r&&r.error)throw r.error;await loadTameio();renderTameio()}catch(e){toast(errMsg(e))}}

/* ---------- Πλοήγηση & συμβάντα ---------- */
var VIEWS=["home","menu","card","cart","tameio","privacy"];
var RENDER={home:renderHome,menu:renderMenu,card:renderCard,cart:renderCart,tameio:renderTameio,privacy:function(){}};
function show(){RENDER[ui.view]()}
async function route(){
  var v=(location.hash||"#home").slice(1);if(VIEWS.indexOf(v)<0)v="home";
  ui.view=v;ui.regErr="";
  VIEWS.forEach(function(x){$("#v-"+x).hidden=x!==v});
  document.querySelectorAll(".tabs a").forEach(function(a){if(a.dataset.tab===v)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")});
  show();window.scrollTo(0,0);if(v==="home")setTimeout(sizeGrass,0);
  if(!ready)return;
  try{
    if(v==="card"){await Promise.all([loadMe(),loadMyOrders(),loadPromos()]);if(ui.view===v)show()}
    if(v==="tameio"){await loadTameio();if(ui.view===v)show()}
    if(v==="home"){await loadPromos();if(ui.view===v)show()}
  }catch(e){}
}
document.addEventListener("click",function(e){
  if(e.target.id==="sheetBg"){closeSheet();return}
  var sbt=e.target.closest("#subtabs button");if(sbt){ui.sub=sbt.dataset.sub;renderTameio();loadTameio().then(renderTameio);return}
  var b=e.target.closest("[data-act]");if(!b||b.tagName==="INPUT")return;
  var a=b.dataset.act,v=b.dataset.v;
  if(a==="cat"){ui.cat=v;renderMenu();var t=document.getElementById("cat"+CATS.indexOf(v));if(t)window.scrollTo(0,t.getBoundingClientRect().top+window.scrollY-56)}
  else if(a==="pick")openSheet(v);
  else if(a==="inc"){cart[v].qty=Math.min(20,cart[v].qty+1);saveCart();renderCart();renderBadge()}
  else if(a==="dec"){cart[v].qty--;if(cart[v].qty<1)cart.splice(v,1);saveCart();renderCart();renderBadge()}
  else if(a==="mode"||a==="when"){ui.note=($("#ord-note")||{}).value||"";ui[a]=v;renderCart()}
  else if(a==="place")place();
  else if(a==="matEdit")openMat(v);
  else if(a==="recipe")openRecipe(v);
  else if(a==="itemNew")openEdit(null);
  else if(a==="itemEdit")openEdit(v);
  else if(a==="st")staffDo(function(){return sb.rpc("set_order_status",{p_id:+b.dataset.no,p_status:v})});
  else if(a==="prToggle"){var p=PROMOS.find(function(x){return String(x.id)===v});staffDo(function(){return sb.from("promos").update({active:!p.active}).eq("id",p.id)})}
  else if(a==="prDel")staffDo(function(){return sb.from("promos").delete().eq("id",+v)});
  else if(a==="copyMail")copy(T.customers.filter(function(c){return c.consent_email}).map(function(c){return c.email}));
  else if(a==="copySms")copy(T.customers.filter(function(c){return c.consent_sms}).map(function(c){return c.phone}));
  else if(a==="csv")csvDownload();
  else if(a==="qrDl")qrDownload();
  else if(a==="toLogin"||a==="toReg"){ui.login=a==="toLogin";ui.regErr="";show()}
  else if(a==="forgot"){
    var fe=($("#lg-email")||{}).value||"";fe=fe.trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fe)){ui.regErr="Γράψε πρώτα το email σου στο πεδίο.";show();return}
    keepEmail(fe);b.disabled=true;
    sb.auth.resetPasswordForEmail(fe,{redirectTo:location.origin+location.pathname}).then(function(r){
      if(r.error){ui.regErr=errMsg(r.error);show()}else{ui.regErr="";show();toast("Σου στείλαμε email με σύνδεσμο για νέο κωδικό")}
    });
  }
  else if(a==="logout")sb.auth.signOut().then(function(){me=null;sessUser=null;myOrders=[];ui.login=true;show()});
  else if(a==="staffOut")sb.auth.signOut().then(function(){me=null;sessUser=null;renderTameio()});
});
document.addEventListener("change",function(e){
  var a=e.target.dataset&&e.target.dataset.act,v=e.target.dataset&&e.target.dataset.v;
  if(a==="consent"&&me){sb.rpc("set_consent",{p_c_email:$("#opt-mail").checked,p_c_sms:$("#opt-sms").checked}).then(function(r){if(r.error)toast(errMsg(r.error));else{me=r.data;toast("Αποθηκεύτηκε")}})}
  if(a==="mActive"){var on=e.target.checked;staffDo(function(){return sb.rpc("set_item_active",{p_id:v,p_active:on})}).then(loadMenu)}
});
document.addEventListener("submit",async function(e){
  e.preventDefault();if(busy)return;var f=e.target.dataset.form;
  if(!sb){toast("Η σύνδεση με τη βάση δεν έχει ρυθμιστεί");return}
  if(f==="newpw"){
    var np=$("#np-pw").value;if(np.length<6){ui.regErr=ERR["Password should be"];show();return}
    busy=true;var ur=await sb.auth.updateUser({password:np});busy=false;
    if(ur.error){ui.regErr=errMsg(ur.error);show();return}
    ui.recover=false;ui.regErr="";await loadMe();await loadMyOrders();show();toast("Ο κωδικός άλλαξε");
  }
  if(f==="login"){busy=true;var em=$("#lg-email").value,okl=await doLogin();busy=false;show();if(okl)toast("Καλώς ήρθες ξανά");else{var le=$("#lg-email");if(le)le.value=em}}
  if(f==="reg"){
    busy=true;var keep={};e.target.querySelectorAll("input").forEach(function(i){keep[i.id]=i.type==="checkbox"?i.checked:i.value});
    var ok=await doReg();busy=false;show();
    if(ok){toast("Καλώς ήρθες στο Low Grass");loadMyOrders()}
    else for(var id in keep){var el=document.getElementById(id);if(el){if(el.type==="checkbox")el.checked=keep[id];else el.value=keep[id]}}
  }
  if(f==="staff"){
    busy=true;var r=await sb.auth.signInWithPassword({email:$("#st-email").value.trim(),password:$("#st-pw").value});
    if(r.error)ui.regErr=errMsg(r.error);
    else{await loadMe();if(!me||!me.is_staff){ui.regErr=ERR.NOT_STAFF;await sb.auth.signOut();me=null;sessUser=null}else{ui.regErr="";await loadTameio()}}
    busy=false;renderTameio();
  }
  if(f==="mat"){busy=true;try{await saveMat(+e.target.dataset.id)}catch(x){toast(errMsg(x))}busy=false}
  if(f==="rline"){busy=true;try{await addRLine(e.target.dataset.id)}catch(x){toast(errMsg(x))}busy=false}
  if(f==="item"){busy=true;try{await saveItem(e.target.dataset.id||null)}catch(x){toast(errMsg(x))}busy=false}
  if(f==="promo"){var t=$("#pr-title").value.trim(),x=$("#pr-text").value.trim();if(!t){toast("Γράψε έναν τίτλο");return}staffDo(function(){return sb.from("promos").insert({title:t,body:x})}).then(function(){toast("Το promo δημοσιεύτηκε")})}
});
document.addEventListener("input",function(e){
  if(e.target.id==="mat-q"){ui.matq=e.target.value;var ml=$("#matList");if(ml)ml.innerHTML=matRows()}
  if(e.target.id==="rc-q"){var rs=$("#rc-mat");if(rs)rs.innerHTML=recipeOpts(e.target.value)}
});
window.addEventListener("hashchange",route);

/* Αυτόματη ανανέωση: ταμείο κάθε 8'', κάρτα πελάτη όσο υπάρχει ανοιχτή παραγγελία */
var lastSig="";
setInterval(async function(){
  if(!ready||document.hidden||busy)return;
  try{
    if(ui.view==="tameio"&&me&&me.is_staff&&ui.sub==="orders"){
      await loadTameio();var sig=T.orders.map(function(o){return o.id+o.status}).join();
      if(sig!==lastSig){var grew=lastSig&&T.orders.length&&sig.split(",").length>lastSig.split(",").length;lastSig=sig;renderTameio();if(grew)toast("Νέα παραγγελία")}
    }
    if(ui.view==="card"&&me&&!me.is_staff&&myOrders.some(function(o){return NEXT[o.status]})){
      var before=myOrders.map(function(o){return o.status}).join();await loadMyOrders();
      if(myOrders.map(function(o){return o.status}).join()!==before){await loadMe();renderCard();var rd=myOrders.find(function(o){return o.status==="ready"});if(rd)toast("Η παραγγελία "+orderNo(rd)+" είναι έτοιμη")}
    }
  }catch(e){}
},8000);

/* ---------- Χορτάρι ---------- */
var gc=$("#grass"),gx=gc.getContext("2d"),blades=[],GW=0,GH=0,still=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function sizeGrass(){
  var r=gc.getBoundingClientRect();if(!r.width)return;
  var d=Math.min(window.devicePixelRatio||1,2),seed=7;
  function rnd(){seed=(seed*16807)%2147483647;return seed/2147483647}
  GW=r.width;GH=r.height;gc.width=GW*d;gc.height=GH*d;gx.setTransform(d,0,0,d,0,0);blades=[];
  for(var x=-6;x<GW+6;x+=2.5+rnd()*3)blades.push({x:x,h:GH*(.3+rnd()*.7),w:2.5+rnd()*3,ph:rnd()*6.28,lean:(rnd()-.5)*16,col:rnd()<.05?"#ff8ac0":["#3f8f1f","#57ad25","#73C92D","#93db5c"][Math.floor(rnd()*4)]});
  drawGrass(0);
}
function drawGrass(t){
  gx.clearRect(0,0,GW,GH);
  for(var i=0;i<blades.length;i++){var b=blades[i],sw=Math.sin(t/1500+b.ph+b.x/110)*5,tx=b.x+b.lean+sw,ty=GH-b.h;
    gx.fillStyle=b.col;gx.beginPath();gx.moveTo(b.x-b.w/2,GH);gx.quadraticCurveTo(b.x+b.lean*.2,GH-b.h*.5,tx,ty);gx.quadraticCurveTo(b.x+b.lean*.2+b.w,GH-b.h*.45,b.x+b.w/2,GH);gx.fill()}
}
function loop(t){if(ui.view==="home")drawGrass(t);requestAnimationFrame(loop)}
window.addEventListener("resize",sizeGrass);

/* ---------- Εκκίνηση ---------- */
async function boot(){
  loadCart();renderBadge();renderStatus();route();sizeGrass();if(!still)requestAnimationFrame(loop);
  if(!CFG.url||!CFG.key||!window.supabase){bootErr="Η σύνδεση με τη βάση δεν έχει ρυθμιστεί ακόμα.";show();return}
  sb=window.supabase.createClient(CFG.url,CFG.key);
  sb.auth.onAuthStateChange(function(ev){if(ev==="PASSWORD_RECOVERY"){ui.recover=true;if(location.hash!=="#card")location.hash="#card";else show()}});
  try{await Promise.all([loadMenu(),loadPromos(),loadMe(),loadSettings()]);renderStatus();ready=true;await loadMyOrders()}
  catch(e){bootErr="Ο κατάλογος δεν φορτώθηκε. Έλεγξε τη σύνδεσή σου και ξαναφόρτωσε τη σελίδα."}
  renderBadge();route();
}
boot();
})();

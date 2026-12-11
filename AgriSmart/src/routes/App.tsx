import { useEffect, useRef, useState } from "react";
import { AuthScreen } from "../components/auth-screen";
import { Dashboard } from "../components/dashboard";
import { Hero } from "../components/field-hero";
import { Icon, Mark, ProductPhoto } from "../components/field-ui";
import { initial, states, type Farm, type Action } from "../lib/farm";
import { readFarm, readMarket, updateFarm } from "../lib/farm-api";
import { logout as endSession, readSession, type AppUser } from "../lib/auth";
import { isSessionExpired, localizedApiError } from "../lib/api";
import { applyLanguage, currentLanguage, readLanguage, saveLanguage, type Language } from "../lib/language";
import { PRODUCT_UNITS } from "../lib/product-catalog";
import { createComplaint as submitComplaint, loadComplaints, updateComplaintStatus, type Complaint, type NewComplaint } from "../lib/complaints";
import "../field.css";
import "../theme.css";

type View = "public" | "login" | "register" | "dashboard";

function jump(id:string){
  const el=document.getElementById(id);if(!el)return;
  const reduce=matchMedia("(prefers-reduced-motion:reduce)").matches;
  const target=Math.max(0,window.scrollY+el.getBoundingClientRect().top-86);
  if(reduce){window.scrollTo(0,target);return}
  const start=window.scrollY,delta=target-start,duration=Math.min(580,Math.max(340,Math.abs(delta)*.09)),started=performance.now();
  document.documentElement.classList.add("is-nav-scrolling");
  const step=(now:number)=>{const t=Math.min(1,(now-started)/duration);const eased=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;window.scrollTo(0,start+delta*eased);if(t<1)requestAnimationFrame(step);else document.documentElement.classList.remove("is-nav-scrolling")};
  requestAnimationFrame(step)
}

function formatPublicNumber(value:number,language:Language,maximumFractionDigits=2){
  return new Intl.NumberFormat(language==="en"?"en-EG":"ar-EG",{maximumFractionDigits}).format(value);
}

export default function App(){
  const [state,setState]=useState<Farm>(initial());
  const [rev,setRev]=useState(0);
  const [busy,setBusy]=useState(true);
  const [ready,setReady]=useState(false);
  const [authReady,setAuthReady]=useState(false);
  const lock=useRef(false);
  const [user,setUser]=useState<AppUser|null>(null);
  const [view,setView]=useState<View>(()=>new URLSearchParams(window.location.search).get("start")==="register"?"register":"public");
  const [notice,setNotice]=useState("");
  const [complaints,setComplaints]=useState<Complaint[]>([]);
  const [language,setLanguage]=useState<Language>(()=>readLanguage());

  useEffect(()=>{
    applyLanguage(language);
    saveLanguage(language);
  },[language]);

  useEffect(()=>{
    let active=true;
    void readSession().then(session=>{
      if(!active)return;
      if(session.user){setUser(session.user);setView("dashboard");setReady(false)}
      if(session.expired)setNotice(currentLanguage()==="en"?"Your session expired. Please sign in again.":"انتهت جلستك. سجّل الدخول مرة أخرى.");
    }).catch(error=>{
      if(active)setNotice(localizedApiError(error));
    }).finally(()=>{if(active)setAuthReady(true)});
    return()=>{active=false};
  },[]);
  useEffect(()=>{if(authReady)void reload()},[authReady,user?.id]);
  useEffect(()=>{
    if(!authReady||!user){setComplaints([]);return}
    let active=true;
    void loadComplaints().then(items=>{if(active)setComplaints(items)}).catch(error=>{
      if(!active)return;
      if(isSessionExpired(error))expireSession();
      else setNotice(localizedApiError(error));
    });
    return()=>{active=false};
  },[authReady,user?.id]);
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(""),3500);return()=>clearTimeout(t)},[notice]);
  useEffect(()=>{
    if(view!=="public") return;
    const reduce=matchMedia("(prefers-reduced-motion:reduce)");
    const nodes=Array.from(document.querySelectorAll<HTMLElement>(".scroll-reveal"));
    if(reduce.matches||!("IntersectionObserver" in window)){nodes.forEach(el=>el.classList.add("is-visible"));return}
    const observer=new IntersectionObserver(entries=>{
      entries.forEach(entry=>entry.target.classList.toggle("is-visible",entry.isIntersecting));
    },{threshold:.12,rootMargin:"-7% 0px -9% 0px"});
    nodes.forEach(el=>observer.observe(el));
    return()=>observer.disconnect();
  },[view]);

  function expireSession(){
    setUser(null);setView("public");setReady(false);setComplaints([]);
    setNotice(currentLanguage()==="en"?"Your session expired. Please sign in again.":"انتهت جلستك. سجّل الدخول مرة أخرى.");
  }
  async function reload(){
    setBusy(true);
    try{
      const r=user?await readFarm():await readMarket();
      setState(r.state);setRev(r.rev);setReady(true);
    }catch(error){
      if(isSessionExpired(error))expireSession();
      else setNotice(localizedApiError(error));
    }finally{setBusy(false)}
  }
  async function act(a:Action,success?:string){
    if(lock.current||busy)return false;
    if(!ready){await reload();return false}
    lock.current=true;setBusy(true);
    try{const r=await updateFarm({data:{...a,rev}});setState(r.state);setRev(r.rev);if(success)setNotice(success);return true}
    catch(error){if(isSessionExpired(error))expireSession();else setNotice(localizedApiError(error));return false}
    finally{lock.current=false;setBusy(false)}
  }
  function authSuccess(u:AppUser){setReady(false);setLanguage(currentLanguage());setUser(u);setView("dashboard");setNotice("");window.scrollTo(0,0)}
  async function logout(){
    try{await endSession();setLanguage(currentLanguage());setUser(null);setReady(false);setView("public");setComplaints([]);window.scrollTo(0,0);setNotice(currentLanguage()==="en"?"You have signed out.":"تم تسجيل الخروج.")}
    catch(error){if(isSessionExpired(error))expireSession();else setNotice(localizedApiError(error))}
  }
  async function createSupportRequest(input:NewComplaint){
    try{const item=await submitComplaint(input);setComplaints(items=>[item,...items]);return true}
    catch(error){if(isSessionExpired(error))expireSession();setNotice(localizedApiError(error));return false}
  }
  async function resolveSupportRequest(id:string,status:Complaint["status"]){
    try{const updated=await updateComplaintStatus(id,status);setComplaints(items=>items.map(item=>item.id===id?updated:item));return true}
    catch(error){if(isSessionExpired(error))expireSession();setNotice(localizedApiError(error));return false}
  }
  function requireAccount(){setNotice(language==="en"?"Sign in or create a customer account to add products to your cart.":"لإضافة المنتجات إلى السلة، سجّل الدخول أو أنشئ حساب عميل.");setView("register");window.scrollTo(0,0)}

  if(!authReady)return null;
  if(view==="login"||view==="register") return <AuthScreen mode={view} onBack={()=>{setLanguage(currentLanguage());setView("public");window.scrollTo(0,0)}} onSuccess={authSuccess}/>;
  if(view==="dashboard"&&user&&ready) return <><Dashboard user={user} state={state} busy={busy} act={act} logout={logout} expireSession={expireSession} complaints={complaints} createComplaint={createSupportRequest} updateComplaint={resolveSupportRequest} notify={setNotice}/>{notice&&<div className="notice portal-notice" role="status">{notice}</div>}</>;

  const text=(ar:string,en:string)=>language==="en"?en:ar;
  const publicProducts=ready?(state.catalog||[]).filter(product=>product.ownerId&&product.active&&product.approvalStatus==="approved"):[];
  return <main className="public-site" dir={language==="ar"?"rtl":"ltr"} lang={language}>
    <Hero language={language} onLanguageChange={()=>setLanguage(current=>current==="ar"?"en":"ar")} login={()=>{setView("login");window.scrollTo(0,0)}} register={()=>{setView("register");window.scrollTo(0,0)}} market={()=>jump("market")}/>
    <section className="public-stats wrap" aria-label={text("إحصائيات المنصة","Marketplace statistics")}>
      <div className="public-stats-strip">
        <article><span><Icon name="shop" size={24}/></span><div><strong>{ready?formatPublicNumber(publicProducts.length,language,0):"—"}</strong><small>{text("منتجات معتمدة من المزارعين","Approved farmer listings")}</small></div></article>
        <article><span><Icon name="admin" size={24}/></span><div><strong>4</strong><small>{text("أدوار للمنصة","Marketplace roles")}</small></div></article>
        <article><span><Icon name="truck" size={24}/></span><div><strong>{formatPublicNumber(states.length,language,0)}</strong><small>{text("حالات لتحديث التوصيل","Delivery status steps")}</small></div></article>
      </div>
    </section>

    <section className="public-market wrap light scroll-reveal" id="market">
      <div className="section-tag"><span className="shortline"/> {text("السوق الزراعي","Agricultural marketplace")}</div>
      <div className="headingrow public-heading"><div><h2>{text("تصفّح المنتجات المعتمدة","Browse approved listings")}</h2><p>{text("اعرض المنتجات التي أضافها المزارعون ووافق عليها المسؤول. يمكنك التصفح بحرية، والشراء يتطلب حساب عميل.","Explore products submitted by farmers and approved by an Admin. Browsing is open; purchasing requires a customer account.")}</p></div><button className="outline-btn" onClick={()=>setView("register")}>{text("إنشاء حساب للتسوق","Create a customer account")} <Icon name="arrow" size={15}/></button></div>
      <div className="public-products">
        {!ready?<div className="public-market-state" role="status">{busy?text("جارٍ تحميل المنتجات المعتمدة...","Loading approved listings..."):text("تعذر تحميل السوق. حاول مرة أخرى.","The marketplace could not be loaded. Please try again.")}{!busy&&<button type="button" onClick={()=>void reload()}>{text("إعادة المحاولة","Retry")}</button>}</div>:
          publicProducts.length?publicProducts.map(product=>{
            const unit=PRODUCT_UNITS.find(option=>option.id===product.unit);
            const unitName=unit?(language==="en"?unit.en:unit.ar):product.unit;
            return <article key={product.id}>
              <div className="public-product-image"><ProductPhoto src={product.image} alt={product.name} fallbackAlt={text("صورة المنتج غير متاحة","Product photo unavailable")} loading="lazy"/><span><i/> {text("معتمد","Approved")}</span></div>
              <div className="public-product-copy"><div><h3>{product.name}</h3><b>{formatPublicNumber(product.price,language)} <small>{language==="en"?"EGP":"جنيه"} / {unitName}</small></b></div><p><Icon name="pin" size={13}/>{product.ownerName}{product.location?` · ${product.location}`:""}</p><span className="public-stock">{language==="en"?`Available: ${formatPublicNumber(product.stock,language,3)} ${unitName}`:`الكمية المتاحة: ${formatPublicNumber(product.stock,language,3)} ${unitName}`}</span><button onClick={requireAccount}>{text("تسجيل الدخول للشراء","Sign in to purchase")} <Icon name="bag" size={16}/></button></div>
            </article>;
          }):<div className="public-market-state" role="status">{text("مافيش منتجات معتمدة متاحة حاليًا. ارجع قريبًا للاطلاع على منتجات المزارعين.","There are no approved listings right now. Check back soon for farmer products.")}</div>}
      </div>
      <p className="market-gate-note"><Icon name="admin" size={15}/> {text("تسجيل الدخول مطلوب لحفظ السلة والطلبات ومتابعة التوصيل.","Sign in to save your cart and orders and track delivery.")}</p>
    </section>

    <section className="public-solutions scroll-reveal" id="solutions">
      <div className="wrap">
        <div className="section-tag"><span className="shortline"/> {text("كيف تساعدك AgriSmart؟","How AgriSmart works")}</div>
        <div className="headingrow"><h2>{text("من المزرعة إلى العميل، وكل دور له أدواته","From the farm to the customer, with tools for every role")}</h2><p>{text("بعد تسجيل الدخول تظهر لك لوحة تحكم مخصصة فقط لما تحتاجه.","After signing in, you get a dashboard tailored to your role.")}</p></div>
        <div className="solution-cards">
          <article><span className="solution-icon"><Icon name="sprout"/></span><small>{text("للمزارع","For farmers")}</small><h3>{text("إدارة المنتجات والمبيعات","Manage products and sales")}</h3><p>{text("أضف المنتجات والمستلزمات الزراعية، حدّث الأسعار والكميات، وتابع طلبات العملاء.","List agricultural products and supplies, update prices and stock, and follow customer orders.")}</p><ul><li>{text("إدارة المنتجات والمخزون","Manage listings and stock")}</li><li>{text("مراجعة واعتماد المنتجات","Product review and approval")}</li><li>{text("متابعة الطلبات والشكاوى","Track orders and support requests")}</li></ul></article>
          <article><span className="solution-icon"><Icon name="bag"/></span><small>{text("للعميل","For customers")}</small><h3>{text("تسوق مباشر من المزارع","Shop directly from farmers")}</h3><p>{text("تصفح المنتجات والأسعار، أضف للسلة، أكد الطلب، وراقب حالة التوصيل من مكان واحد.","Browse products and prices, add items to your cart, place orders, and track delivery.")}</p><ul><li>{text("سوق ومنتجات معتمدة","Approved marketplace listings")}</li><li>{text("سلة وطلبات محفوظة","Saved cart and orders")}</li><li>{text("تتبع التوصيل والدعم","Delivery tracking and support")}</li></ul></article>
          <article className="driver-card"><span className="solution-icon"><Icon name="truck"/></span><small>{text("للسائق","For drivers")}</small><h3>{text("توصيل منظم وواضح","Clear, organized deliveries")}</h3><p>{text("طلبات النقل، بيانات الاستلام والتسليم، وحالة المركبة مع تحديثات يدوية لحالة التوصيل.","Manage delivery opportunities, pickup and drop-off details, vehicle availability, and manually updated delivery status.")}</p><ul><li>{text("فرص توصيل للسائق المتصل","Offers for online drivers")}</li><li>{text("قبول الطلب أو رفضه","Accept or decline an order")}</li><li>{text("لا يتوفر تتبع GPS مباشر","Live GPS tracking is not available")}</li></ul></article>
        </div>
      </div>
    </section>

    <section className="public-delivery wrap scroll-reveal" id="delivery">
      <div className="delivery-copy-public"><div className="section-tag"><Icon name="truck"/> {text("شبكة التوصيل","Delivery network")}</div><h2>{text("الطلب لا ينتهي عند المزرعة","An order does not end at the farm")}</h2><p>{text("بعد تأكيد العميل، ينشئ النظام طلبًا مستقلًا لكل مزارع ويطبق رسم التوصيل الثابت للمحافظة المختارة. يمكن للسائق المتصل قبول الطلب وتحديث حالته حتى التسليم.","After checkout, each farmer receives a separate order with the fixed fee for the selected governorate. An online driver can accept the order and update its status through delivery.")}</p><div className="delivery-flow-public"><span><i>1</i><b>{text("طلب العميل","Customer order")}</b><small>{text("تأكيد المنتجات والكمية","Confirm products and quantities")}</small></span><span><i>2</i><b>{text("تجهيز المزارع","Farmer preparation")}</b><small>{text("تحديث الجاهزية والمخزون","Update readiness and stock")}</small></span><span><i>3</i><b>{text("قبول السائق","Driver acceptance")}</b><small>{text("عرض مناطق التوصيل والرسوم","Show delivery areas and fee")}</small></span><span><i>4</i><b>{text("التسليم","Delivery")}</b><small>{text("تحديث الحالة يدويًا","Update status manually")}</small></span></div><button className="accent-btn" onClick={()=>setView("register")}>{text("ابدأ باستخدام المنصة","Get started")} <Icon name="arrow" size={16}/></button></div><div className="public-map-card"><div className="map-top"><span><Icon name="pin"/> {text("صورة توضيحية للمزرعة","Illustrative farm image")}</span><b>{text("توضيح بصري فقط · بلا GPS مباشر","Illustrative only · no live GPS")}</b></div><div className="map-visual map-photo"><img src="https://images.pexels.com/photos/18918691/pexels-photo-18918691/free-photo-of-aerial-view-of-plowed-fields-by-the-road.jpeg?auto=compress&cs=tinysrgb&w=1600" alt={text("طريق يمر بين حقول زراعية","A road passing through agricultural fields")} loading="lazy" onError={e=>{e.currentTarget.src="/field/farm.webp"}}/><div className="map-photo-shade"/><span className="farm-pin"><Icon name="sprout" size={17}/></span><span className="truck-pin"><Icon name="truck" size={17}/></span><span className="home-pin">⌂</span></div><div className="map-bottom"><span>{text("المزرعة","Farm")}</span><span>{text("موقع العميل","Customer location")}</span></div></div>
    </section>

    <section className="public-about scroll-reveal" id="about"><div className="wrap about-grid"><div><span className="section-tag"><span className="shortline"/> AgriSmart</span><h2>{text("منصة واحدة، وأدوار واضحة","One marketplace, clear roles")}</h2><p>{text("اكتشف السوق ثم سجّل الدخول لمساحة عمل المزارع أو العميل أو السائق أو الإدارة. كل دور يشوف الأدوات والبيانات الخاصة به.","Explore the marketplace, then sign in to a farmer, customer, driver, or Admin workspace. Each role sees only its relevant tools and data.")}</p></div></div></section>

    <section className="closing-cta-section scroll-reveal">
      <div className="wrap">
        <div className="closing-cta-card">
          <div className="closing-cta-brand"><Mark/></div>
          <div className="closing-cta-copy">
            <h2>{text("جاهز تستخدم AgriSmart؟","Ready to use AgriSmart?")}</h2>
            <p>{text("سجّل الدخول بحسابك، أو أنشئ حسابًا جديدًا لبدء البيع والشراء ومتابعة الطلبات والتوصيل.","Sign in or create an account to buy and sell products and follow orders and delivery.")}</p>
          </div>
          <div className="closing-cta-actions">
            <button className="cta-secondary" onClick={()=>setView("register")}>{text("إنشاء حساب","Create account")}</button>
            <button className="cta-primary" onClick={()=>setView("login")}>{text("تسجيل الدخول","Sign in")}</button>
          </div>
        </div>
      </div>
    </section>

    <footer className="closing-footer">
      <div className="wrap closing-footer-grid">
        <section className="footer-brand-block">
          <div className="footer-brand-row"><Mark/></div>
          <p>{text("سوق زراعي يربط بين المزارعين والعملاء والسائقين لإدارة المنتجات والطلبات والتوصيل.","An agricultural marketplace connecting farmers, customers, and drivers to manage listings, orders, and delivery.")}</p>
        </section>
        <section>
          <h3>{text("استكشف","Explore")}</h3>
          <a href="#home">{text("الرئيسية","Home")}</a>
          <a href="#market">{text("السوق","Marketplace")}</a>
          <a href="#solutions">{text("كيف تعمل","How it works")}</a>
          <a href="#delivery">{text("التوصيل","Delivery")}</a>
        </section>
        <section>
          <h3>{text("تواصل معنا","Contact us")}</h3>
          <a href="mailto:support@agrismart.eg">support@agrismart.eg</a>
          <a href="tel:+201001234567">+20 100 123 4567</a>
          <strong>{text("الأحد – الخميس · 9:00–5:00","Sunday–Thursday · 9:00–5:00")}</strong>
        </section>
        <section>
          <h3>{text("الحساب","Account")}</h3>
          <button className="footer-link-btn" onClick={()=>setView("login")}>{text("تسجيل الدخول","Sign in")}</button>
          <button className="footer-link-btn" onClick={()=>setView("register")}>{text("إنشاء حساب","Create account")}</button>
          <button className="footer-link-btn" onClick={()=>window.scrollTo({top:0,behavior:"smooth"})}>{text("العودة إلى الأعلى","Back to top")}</button>
        </section>
      </div>
      <div className="wrap closing-footer-bottom">
        <span>© 2026 AgriSmart</span>
        <span>{text("السوق الزراعي وإدارة التوصيل","Agricultural marketplace and delivery")}</span>
      </div>
    </footer>

    {notice&&<div className="notice" role="status">{notice}</div>}
  </main>;
}

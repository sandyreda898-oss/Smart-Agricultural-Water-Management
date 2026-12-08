import { cloneElement, createContext, Fragment, isValidElement, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AppUser, UserRole } from "../lib/auth";
import type { Complaint, NewComplaint } from "../lib/complaints";
import { isSessionExpired, localizedApiError } from "../lib/api";
import { addFavorite, readFavorites, removeFavorite } from "../lib/customer-api";
import { deliveredStep, farms, goods, places, productCategories, productDescriptions, productImages, states, type Action, type Farm, type Order } from "../lib/farm";
import { readCustomerReviews, readFarmerReviews, readProductReviews, submitProductReview, type FarmerReviewSnapshot, type ProductReview, type ProductReviewSnapshot } from "../lib/reviews-api";
import { AdminProductCategories, AdminProductReviewManager, FarmerProductManager } from "./product-management";
import { readAdminProducts, readFarmerProducts, type MarketProduct } from "../lib/products-api";
import { PRODUCT_CONDITIONS, PRODUCT_UNITS } from "../lib/product-catalog";
import { EGYPTIAN_GOVERNORATES } from "../lib/delivery";
import { adminOrderTotals, inventoryCsvRows, inventoryTotalsByUnit, orderCsvRows } from "../lib/admin-reports";
import { readFarm, readMarket } from "../lib/farm-api";
import { Icon, Mark, num, ProductPhoto, Spark } from "./field-ui";
import { applyLanguage, englishFarms, englishPlaces, englishProducts, readLanguage, saveLanguage, translate, type Language } from "../lib/language";
import "./dashboard-polish.css";

type Act = (a:Action,success?:string)=>Promise<boolean>;
type DashProps={user:AppUser;state:Farm;busy:boolean;act:Act;logout:()=>void;expireSession:()=>void;complaints:Complaint[];createComplaint:(input:NewComplaint)=>Promise<boolean>;updateComplaint:(id:string,status:Complaint["status"])=>Promise<boolean>;notify:(m:string)=>void};
const LanguageContext=createContext<Language>("ar");

type NavItem={id:string;label:string;icon:string};
const roleMeta:Record<UserRole,{label:string;subtitle:string;nav:NavItem[]}>= {
  farmer:{label:"مساحة المزارع",subtitle:"إدارة المنتجات والطلبات",nav:[
    {id:"overview",label:"نظرة عامة",icon:"chart"},{id:"products",label:"المنتجات",icon:"box"},{id:"pickup",label:"موقع الاستلام",icon:"pin"},{id:"reviews",label:"تقييمات المنتجات",icon:"star"},{id:"orders",label:"الطلبات",icon:"bag"},{id:"complaints",label:"الشكاوى والدعم",icon:"admin"},
  ]},
  customer:{label:"مساحة العميل",subtitle:"تسوق وتتبع طلباتك",nav:[
    {id:"overview",label:"نظرة عامة",icon:"chart"},{id:"market",label:"السوق",icon:"shop"},{id:"favorites",label:"المفضلة",icon:"heart"},{id:"cart",label:"السلة",icon:"bag"},{id:"orders",label:"طلباتي",icon:"box"},{id:"reviews",label:"تقييماتي",icon:"star"},{id:"tracking",label:"التوصيل",icon:"truck"},{id:"complaints",label:"الشكاوى والدعم",icon:"admin"},
  ]},
  driver:{label:"مساحة السائق",subtitle:"إدارة التوصيلات والرحلات",nav:[
    {id:"overview",label:"نظرة عامة",icon:"chart"},{id:"jobs",label:"طلبات التوصيل",icon:"box"},{id:"active",label:"التوصيل الحالي",icon:"truck"},{id:"map",label:"الخريطة",icon:"pin"},{id:"vehicle",label:"المركبة",icon:"sliders"},{id:"ratings",label:"تقييمات السائق",icon:"star"},{id:"complaints",label:"الشكاوى والدعم",icon:"admin"},
  ]},
  admin:{label:"لوحة الإدارة",subtitle:"متابعة المنصة بالكامل",nav:[
    {id:"overview",label:"نظرة عامة",icon:"chart"},{id:"users",label:"المستخدمون",icon:"admin"},{id:"products",label:"المنتجات",icon:"box"},{id:"orders",label:"الطلبات",icon:"bag"},{id:"delivery-settings",label:"إعدادات التوصيل",icon:"truck"},{id:"driver-reviews",label:"تقييمات السائقين",icon:"star"},{id:"complaints",label:"الشكاوى",icon:"admin"},{id:"reports",label:"التقارير",icon:"down"},
  ]},
};

export function Dashboard(props:DashProps){
  const {user}=props; const [language,setLanguage]=useState<Language>(()=>readLanguage()); const [tab,setTab]=useState("overview");
  const meta=roleMeta[user.role];
  useEffect(()=>{applyLanguage(language);saveLanguage(language)},[language]);
  const label=(value:string)=>translate(language,value);
  async function signOut(){
    if(user.role==="driver"&&props.state.driverOnline){
      const onlineStopped=await props.act({kind:"set_driver_online",online:false});
      if(!onlineStopped)return;
    }
    props.logout();
  }
  const cartWeight=user.role==="customer"?props.state.basket.reduce((a,n)=>a+n,0):0;
  const cartCount=user.role==="customer"?(props.state.cartItems?.length||props.state.basket.filter(Boolean).length):0;
  return <LanguageContext.Provider value={language}><main className={`portal ${user.role==="customer"?"portal-customer":""}`} dir={language==="ar"?"rtl":"ltr"} lang={language}>
    <aside className="portal-side">
      <div className="portal-brand"><Mark/><small>{label(meta.label)}</small></div>
      <div className="portal-user"><span>{user.name.slice(0,2)}</span><div><b>{user.name}</b><small>{label(meta.subtitle)}</small></div></div>
      <nav>{meta.nav.map(n=><button key={n.id} className={tab===n.id||tab.startsWith("product:")&&n.id==="market"?"active":""} onClick={()=>setTab(n.id)}><Icon name={n.icon} size={18}/><span>{label(n.label)}</span>{n.id==="cart"&&cartCount>0&&<em className="nav-badge">{num(cartCount)}</em>}</button>)}</nav>
      <button className="portal-logout" onClick={()=>void signOut()}><Icon name="arrow" size={17}/> {label("تسجيل الخروج")}</button>
    </aside>
    <section className="portal-main">
      <header className="portal-topbar">
        <div>{tab!=="overview"&&<button className="backbtn" onClick={()=>setTab(tab.startsWith("product:")?"market":"overview")}><Icon name="arrow" size={16}/> {label("رجوع")}</button>}<span>{label(meta.label)}</span><h1>{label(tab.startsWith("product:")?"تفاصيل المنتج":meta.nav.find(n=>n.id===tab)?.label||"نظرة عامة")}</h1></div>
        <div className="portal-top-actions"><button className="language-toggle" lang={language==="ar"?"en":"ar"} onClick={()=>{const next=language==="ar"?"en":"ar";applyLanguage(next);saveLanguage(next);setLanguage(next)}} aria-label={language==="ar"?"Switch to English":"التبديل إلى العربية"}>{language==="ar"?"English":"العربية"}</button><span className="status-dot"/><span className="portal-status-label">{label("متصل")}</span> {user.role==="customer"&&<button id="portal-cart-icon" className="header-cart" aria-label={label("فتح سلة المشتريات")} onClick={()=>setTab("cart")}><Icon name="bag" size={21}/>{cartCount>0&&<em className="header-cart-badge" key={cartCount}>{num(cartCount)}</em>}</button>}<button className="avatar-chip">{user.name.slice(0,2)}</button></div>
      </header>
      <div className={`portal-content ${user.role==="driver"?"driver-dashboard":""}`}>
        {user.role==="farmer"&&<Farmer {...props} tab={tab} setTab={setTab}/>} 
        {user.role==="customer"&&<Customer {...props} language={language} tab={tab} setTab={setTab}/>} 
        {user.role==="driver"&&<Driver {...props} tab={tab} setTab={setTab}/>} 
        {user.role==="admin"&&<Admin {...props} tab={tab} setTab={setTab}/>} 
      </div>
    </section>
  </main></LanguageContext.Provider>;
}

function Kpi({icon,label,value,note,accent=false}:{icon:string;label:string;value:string;note?:string;accent?:boolean}){const language=useContext(LanguageContext);return <article className={`dash-kpi ${accent?"accent":""}`}><span><Icon name={icon}/></span><div><small>{translate(language,label)}</small><b>{value}</b>{note&&<em>{translate(language,note)}</em>}</div></article>}
function localizedNode(node:ReactNode,language:Language):ReactNode{
  if(typeof node==="string")return translate(language,node);
  if(Array.isArray(node))return node.map((child,index)=><Fragment key={index}>{localizedNode(child,language)}</Fragment>);
  if(isValidElement<{children?:ReactNode}>(node)&&node.props.children!==undefined)
    return cloneElement(node,{},localizedNode(node.props.children,language));
  return node;
}
function LocalizedContent({children,language}:{children:ReactNode;language:Language}){return <>{localizedNode(children,language)}</>}
function Card({title,sub,children,className=""}:{title:string;sub?:string;children:ReactNode;className?:string}){const language=useContext(LanguageContext);return <section className={`dash-card ${className}`}><header><div><h2>{translate(language,title)}</h2>{sub&&<p>{translate(language,sub)}</p>}</div></header><LocalizedContent language={language}>{children}</LocalizedContent></section>}

function Farmer({state,busy,act,user,expireSession,complaints,createComplaint,notify,tab,setTab}:DashProps&{tab:string;setTab:(t:string)=>void}){
  const language=useContext(LanguageContext);
  const [listings,setListings]=useState<MarketProduct[]>([]);
  const [listingsLoading,setListingsLoading]=useState(true);
  const [listingsError,setListingsError]=useState("");
  async function refreshListings(){
    try{
      const result=await readFarmerProducts();
      setListings(result.products);
      setListingsError("");
    }catch(error){
      if(isSessionExpired(error))expireSession();
      else setListingsError(localizedApiError(error));
    }finally{setListingsLoading(false)}
  }
  useEffect(()=>{void refreshListings()},[user.id]);
  const activeOrders=state.orders.filter(o=>o.step<deliveredStep).length;
  const delayedOrder=state.orders.find(o=>o.delayReason&&!o.delayResolvedAt&&o.step<deliveredStep);
  const approvedListings=listings.filter(product=>product.active&&product.approvalStatus==="approved");
  const pendingListings=listings.filter(product=>product.approvalStatus==="pending"||product.approvalStatus==="changes_requested");
  if(tab==="overview") return <>
    <div className="welcome-strip"><div><span>{translate(language,"صباح الخير،")}</span><h2>{user.name}</h2><p>{language==="en"?"Manage your listings and customer orders.":"تابع منتجاتك وطلبات العملاء من مكان واحد."}</p></div><button className="accent-btn" onClick={()=>setTab("products")}>{translate(language,"إدارة المنتجات")} <Icon name="arrow" size={16}/></button></div>
    <div className="dash-kpis">
      <Kpi icon="box" label={language==="en"?"Total listings":"إجمالي المنتجات"} value={num(listings.length)}/>
      <Kpi icon="shop" label={language==="en"?"Available to customers":"متاحة للعملاء"} value={num(approvedListings.length)}/>
      <Kpi icon="time" label={language==="en"?"Awaiting review":"بانتظار المراجعة"} value={num(pendingListings.length)}/>
      <Kpi icon="bag" label={language==="en"?"Active orders":"طلبات نشطة"} value={num(activeOrders)} accent/>
    </div>
    {delayedOrder&&<DeliveryAlert order={delayedOrder}/>}
    <div className="dash-grid two">
      <Card title={language==="en"?"Marketplace listings":"منتجاتك في السوق"} sub={language==="en"?"Create and manage what you sell.":"أضف المنتجات التي تبيعها وتابع حالتها."}>
        <p>{language==="en"?`${num(approvedListings.length)} approved listings are visible to customers.`:`عدد المنتجات المعتمدة الظاهرة للعملاء: ${num(approvedListings.length)}.`}</p>
        <button className="primary-wide" onClick={()=>setTab("products")}>{language==="en"?"Manage products":"إدارة المنتجات"}</button>
      </Card>
      <Card title={language==="en"?"Recent customer orders":"آخر طلبات العملاء"}><OrdersTable state={state} limit={4}/></Card>
    </div>
  </>;
  if(tab==="reviews") return <FarmerReviewsPanel expireSession={expireSession}/>;
  if(tab==="pickup") return <FarmerPickupPanel state={state} busy={busy} act={act}/>;
  if(tab==="products") return <>{listingsError&&<p className="pm-form-error" role="alert">{listingsError}</p>}{listingsLoading?<Card title="منتجاتي"><p role="status">{translate(language,"جارٍ تحميل المنتجات...")}</p></Card>:<FarmerProductManager language={language} notify={notify} expireSession={expireSession} products={listings} onRefresh={refreshListings}/>}</>;
  if(tab==="orders") return <Card title="طلبات العملاء" sub="تابع الطلب من التأكيد حتى استلام السائق."><OrdersTable state={state}/></Card>;
  return <ComplaintsPanel user={user} complaints={complaints} createComplaint={createComplaint} notify={notify}/>;
}

function FarmerPickupPanel({state,busy,act}:{state:Farm;busy:boolean;act:Act}){
  const language=useContext(LanguageContext);
  const location=state.pickupLocation;
  const [pickupArea,setPickupArea]=useState(location?.pickup_area||"");
  const [pickupAddress,setPickupAddress]=useState(location?.address||"");
  useEffect(()=>{
    setPickupArea(location?.pickup_area||"");
    setPickupAddress(location?.address||"");
  },[location?.pickup_area,location?.address]);
  const status=location?.status;
  const statusText=status==="approved"?"معتمد":status==="rejected"?"مرفوض":status==="pending"?"بانتظار مراجعة الإدارة":"لم يُرسل";
  return <Card title="موقع الاستلام" sub="أرسل موقعًا أساسيًا واحدًا لمزرعتك. لن يظهر للعملاء قبل اعتماده من الإدارة.">
    <div className="form-stack pickup-form">
      {status&&<p className={`pickup-status ${status}`} role="status">{translate(language,statusText)}{location?.review_note?` · ${location.review_note}`:""}</p>}
      <label>{language==="en"?"Pickup area":"منطقة الاستلام"}<input required maxLength={100} value={pickupArea} onChange={event=>setPickupArea(event.target.value)} placeholder={language==="en"?"Town or district":"المدينة أو المنطقة"}/></label>
      <label>{language==="en"?"Pickup address":"عنوان الاستلام"}<textarea required minLength={8} maxLength={300} rows={3} value={pickupAddress} onChange={event=>setPickupAddress(event.target.value)} placeholder={language==="en"?"Farm address or clear pickup instructions":"عنوان المزرعة أو تعليمات واضحة للوصول"}/></label>
      <p className="pickup-help">{language==="en"?"Changing the location sends it for Admin approval again. Existing orders keep their saved pickup details.":"تعديل الموقع يرسله للمراجعة من جديد. الطلبات السابقة تحتفظ بتفاصيل الاستلام المحفوظة."}</p>
      <button className="primary-wide" disabled={busy||pickupArea.trim().length<2||pickupAddress.trim().length<8} onClick={()=>void act({kind:"save_pickup_location",pickupArea,pickupAddress},language==="en"?"Pickup location submitted for review.":"تم إرسال موقع الاستلام للمراجعة.")}>{language==="en"?"Submit for approval":"إرسال للمراجعة"}</button>
    </div>
  </Card>;
}

function Customer({state,busy,act,user,complaints,createComplaint,notify,expireSession,tab,setTab,language}:DashProps&{tab:string;setTab:(t:string)=>void;language:Language}){
  const label=(value:string)=>translate(language,value);
  const latest=state.orders[0];
  const [favoriteSkus,setFavoriteSkus]=useState<string[]>([]);
  const [favoritesLoading,setFavoritesLoading]=useState(true);
  const [favoritesError,setFavoritesError]=useState("");
  const [favoritesReload,setFavoritesReload]=useState(0);
  const [favoritesPending,setFavoritesPending]=useState<Set<string>>(()=>new Set());
  const favoritesPendingRef=useRef(new Set<string>());
  const [productReturnTab,setProductReturnTab]=useState("market");
  const [marketCatalog,setMarketCatalog]=useState(state.catalog||[]);
  const [cartItems,setCartItems]=useState(state.cartItems||[]);
  const [deliveryPricing,setDeliveryPricing]=useState({
    fees:state.deliveryGovernorateFees||[],
    setups:state.deliverySetup||[],
  });
  const marketRefreshFailed=useRef(false);
  const cartRefreshFailed=useRef(false);
  const catalogState={...state,catalog:marketCatalog};

  useEffect(()=>{
    setMarketCatalog(state.catalog||[]);
  },[state.catalog]);

  useEffect(()=>{
    setCartItems(state.cartItems||[]);
  },[state.cartItems]);

  useEffect(()=>{
    setDeliveryPricing({
      fees:state.deliveryGovernorateFees||[],
      setups:state.deliverySetup||[],
    });
  },[state.deliveryGovernorateFees,state.deliverySetup]);

  useEffect(()=>{
    if(tab!=="cart")return;
    let active=true;
    async function refreshCart(){
      try{
        const snapshot=await readFarm();
        if(active){
          setCartItems(snapshot.state.cartItems||[]);
          setDeliveryPricing({
            fees:snapshot.state.deliveryGovernorateFees||[],
            setups:snapshot.state.deliverySetup||[],
          });
          cartRefreshFailed.current=false;
        }
      }catch(error){
        if(!active)return;
        if(isSessionExpired(error))expireSession();
        else if(!cartRefreshFailed.current){
          cartRefreshFailed.current=true;
          notify(localizedApiError(error));
        }
      }
    }
    void refreshCart();
    const timer=setInterval(()=>void refreshCart(),5_000);
    return()=>{
      active=false;
      clearInterval(timer);
    };
  },[tab,user.id]);

  useEffect(()=>{
    if(tab!=="market"&&tab!=="favorites"&&!tab.startsWith("product:"))return;
    let active=true;
    async function refreshCatalog(){
      try{
        const snapshot=await readMarket();
        if(active){
          setMarketCatalog(snapshot.state.catalog||[]);
          marketRefreshFailed.current=false;
        }
      }catch(error){
        if(active&&!marketRefreshFailed.current){
          marketRefreshFailed.current=true;
          notify(localizedApiError(error));
        }
      }
    }
    const refreshWhenVisible=()=>{
      if(document.visibilityState==="visible")void refreshCatalog();
    };
    void refreshCatalog();
    const timer=setInterval(()=>void refreshCatalog(),5_000);
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("agrismart-marketplace");
    if(channel)channel.onmessage=event=>{if(event.data==="products-changed")void refreshCatalog()};
    window.addEventListener("focus",refreshWhenVisible);
    document.addEventListener("visibilitychange",refreshWhenVisible);
    return()=>{
      active=false;
      clearInterval(timer);
      channel?.close();
      window.removeEventListener("focus",refreshWhenVisible);
      document.removeEventListener("visibilitychange",refreshWhenVisible);
    };
  },[tab]);

  useEffect(()=>{
    let active=true;
    setFavoritesLoading(true);
    setFavoritesError("");
    void readFavorites().then(skus=>{
      if(active)setFavoriteSkus(skus);
    }).catch(error=>{
      if(!active)return;
      if(isSessionExpired(error))expireSession();
      else{
        const message=localizedApiError(error);
        setFavoritesError(message);
        notify(message);
      }
    }).finally(()=>{if(active)setFavoritesLoading(false)});
    return()=>{active=false};
  },[user.id,favoritesReload]);

  async function toggleFavorite(productId:string){
    if(favoritesLoading||favoritesError||favoritesPendingRef.current.has(productId))return;
    favoritesPendingRef.current.add(productId);
    setFavoritesPending(new Set(favoritesPendingRef.current));
    try{
      const saved=favoriteSkus.includes(productId);
      const result=saved?await removeFavorite(productId):await addFavorite(productId);
      setFavoriteSkus(previous=>{
        const next=new Set(previous);
        if(result.includes(productId))next.add(productId);
        else next.delete(productId);
        return Array.from(next);
      });
      notify(label(saved?"تمت الإزالة من المفضلة.":"تمت الإضافة إلى المفضلة."));
    }catch(error){
      if(isSessionExpired(error))expireSession();
      else notify(localizedApiError(error));
    }finally{
      favoritesPendingRef.current.delete(productId);
      setFavoritesPending(new Set(favoritesPendingRef.current));
    }
  }

  function openProduct(sku:number|string){
    setProductReturnTab(["favorites","orders","reviews"].includes(tab)?tab:"market");
    const numericSku=typeof sku==="number"?sku:Number(sku);
    const product=marketCatalog.find(item=>item.id===String(sku)||item.sku===numericSku);
    setTab(product?`product:${product.id}`:`product:legacy:${sku}`);
  }

  if(tab==="overview") return <><div className="welcome-strip customer"><div><span>{label("مرحبًا،")}</span><h2>{user.name}</h2><p>{label("اكتشف المنتجات الطازجة وتابع طلباتك.")}</p></div><button className="accent-btn" onClick={()=>setTab("market")}>{label("تصفح السوق")} <Icon name="arrow" size={16}/></button></div><div className="dash-kpis"><Kpi icon="bag" label={label("منتجات في السلة")} value={num((state.cartItems||[]).length)}/><Kpi icon="box" label={label("إجمالي الطلبات")} value={num(state.orders.length)}/><Kpi icon="truck" label={label("آخر حالة توصيل")} value={latest?(language==="en"?translate(language,states[latest.step]):states[latest.step]):label("لا يوجد")}/><Kpi icon="leaf" label={label("مزارع متاحة")} value={num(new Set((state.catalog||[]).map(product=>product.ownerId).filter(Boolean)).size)} accent/></div>{latest&&<DeliveryAlert order={latest}/>}<Card title={label("منتجات مقترحة")} sub={label("مختارات متاحة الآن")}><MiniProducts products={marketCatalog} onOpen={()=>setTab("market")} onDetails={openProduct}/></Card></>;
  if(tab==="market"||tab==="favorites") return <DatabaseMarketplace state={catalogState} busy={busy} act={act} language={language} favorites={favoriteSkus} favoriteBusy={favoritesLoading||Boolean(favoritesError)} pendingFavorites={favoritesPending} toggleFavorite={toggleFavorite} onDetails={openProduct} favoritesOnly={tab==="favorites"} onBrowse={()=>setTab("market")}/>;
  if(tab.startsWith("product:")){
    const key=tab.slice(8);
    if(key.startsWith("legacy:")){
      const sku=Number(key.slice("legacy:".length));
      if(!Number.isSafeInteger(sku)||sku<0||sku>=goods.length)return <Card title={label("المنتج غير موجود")}><Empty icon="box" text={label("تعذّر العثور على هذا المنتج.")} action={label("العودة للسوق")} onClick={()=>setTab("market")}/></Card>;
      return <ProductDetails i={sku} state={state} expireSession={expireSession} language={language} onBack={()=>setTab(productReturnTab)} />;
    }
    const product=marketCatalog.find(item=>item.id===key);
    if(!product)return <Card title={label("المنتج غير موجود")}><Empty icon="box" text={label("تعذّر العثور على هذا المنتج.")} action={label("العودة للسوق")} onClick={()=>setTab("market")}/></Card>;
    return <DynamicProductDetails product={product} state={state} busy={busy} act={act} language={language} notify={notify} expireSession={expireSession} favorite={favoriteSkus.includes(product.id)} favoriteBusy={favoritesLoading||Boolean(favoritesError)||favoritesPending.has(product.id)} onToggleFavorite={()=>void toggleFavorite(product.id)} onBack={()=>setTab(productReturnTab)}/>;
  }
  if(tab==="cart") return <CustomerCart state={{...state,cartItems,deliveryGovernorateFees:deliveryPricing.fees,deliverySetup:deliveryPricing.setups}} busy={busy} act={act} language={language} notify={notify} onOrder={()=>setTab("orders")} onBrowse={()=>setTab("market")}/>;
  if(tab==="orders") return <Card title={label("طلباتي")}><OrdersTable state={state} language={language} onReviewProduct={openProduct} act={act} notify={notify}/></Card>;
  if(tab==="reviews") return <CustomerReviewsPanel expireSession={expireSession} onOpenProduct={openProduct}/>;
  if(tab==="tracking") return <Tracking state={state} language={language}/>;
  return <ComplaintsPanel user={user} complaints={complaints} createComplaint={createComplaint} notify={notify}/>;
}

function Driver({state,busy,act,user,complaints,createComplaint,notify,tab,setTab}:DashProps&{tab:string;setTab:(t:string)=>void}){
  const language=useContext(LanguageContext);
  const open=state.orders.filter(o=>o.step<deliveredStep), current=open[0];
  const products=language==="en"?englishProducts:goods;
  const [delayOpen,setDelayOpen]=useState(false),[incidentOpen,setIncidentOpen]=useState(false);
  const [delayReason,setDelayReason]=useState("ازدحام مروري"),[delayMinutes,setDelayMinutes]=useState(15),[delayNote,setDelayNote]=useState("");
  const [incidentType,setIncidentType]=useState("حادث"),[incidentNote,setIncidentNote]=useState("");
  const delayReasons=["ازدحام مروري","حادث على الطريق","إغلاق طريق","مشكلة في المركبة","ظروف جوية","تأخير عند الاستلام","سبب آخر"];
  const incidentTypes=["حادث","عطل في المركبة","مشكلة عند الاستلام","مشكلة في التسليم","موقع غير صحيح","العميل غير متاح","أخرى"];
  const delayed=state.orders.filter(o=>o.delayReason&&!o.delayResolvedAt&&o.step<deliveredStep).length;
  const completed=state.orders.filter(o=>o.step===deliveredStep).length;
  const driverRatings=state.driverRatings;
  useEffect(()=>{
    if(!state.driverOnline)return;
    const timer=setInterval(()=>{
      if(document.visibilityState==="visible")void act({kind:"driver_heartbeat"});
    },45_000);
    return()=>clearInterval(timer);
  },[state.driverOnline,act]);
  const submitDelay=async()=>{if(!current)return;if(await act({kind:"delay",id:current.id,reason:delayReason,minutes:delayMinutes,note:delayNote},language==="en"?"Delay recorded and arrival time updated.":"تم تسجيل التأخير وتحديث وقت الوصول.")){setDelayOpen(false);setDelayNote("");notify(language==="en"?"The customer and admin were notified about the delay.":"تم إخطار العميل والإدارة بحالة التأخير.")}};
  const submitIncident=async()=>{if(!current)return;if(await act({kind:"incident",id:current.id,incidentType,note:incidentNote},language==="en"?"Incident report submitted.":"تم تسجيل البلاغ التشغيلي.")){setIncidentOpen(false);setIncidentNote("");notify(language==="en"?"The incident report was linked to this delivery.":"تم إرسال البلاغ للإدارة وربطه بالتوصيل الحالي.")}};
  return <>
    {tab==="overview"&&<><div className="welcome-strip driver"><div><span>{translate(language,"مرحبًا،")}</span><h2>{user.name}</h2><p>{language==="en"?`You have ${num(open.length)} assigned deliveries.`:`لديك ${num(open.length)} توصيلات مسندة إليك.`}</p></div><button type="button" className={`accent-btn ${state.driverOnline?"driver-online":"driver-offline"}`} disabled={busy} onClick={()=>void act({kind:"set_driver_online",online:!state.driverOnline},language==="en"?(state.driverOnline?"You are offline now.":"You are online for delivery offers."):(state.driverOnline?"أصبحت غير متصل بفرص التوصيل.":"أصبحت متصلًا بفرص التوصيل."))}>{state.driverOnline?(language==="en"?"Go offline":"إيقاف استقبال الطلبات"):(language==="en"?"Go online":"متصل لاستقبال الطلبات")}</button></div><div className="dash-kpis"><Kpi icon="box" label={language==="en"?"Assigned deliveries":"توصيلات مسندة"} value={num(open.length)}/><Kpi icon="check" label="مكتملة" value={num(completed)}/><Kpi icon="pin" label={language==="en"?"Delivery opportunities":"فرص توصيل"} value={num((state.availableDeliveries||[]).length)}/><Kpi icon="star" label={language==="en"?"Driver rating":"تقييم السائق"} value={driverRatings?.averageRating===null||driverRatings?.averageRating===undefined?"—":`${num(driverRatings.averageRating)} ★`} note={formatReviewCount(driverRatings?.reviewCount??0,language)}/><Kpi icon="time" label="توصيلات متأخرة" value={num(delayed)} accent/></div>{current&&<DeliveryAlert order={current}/>}<div className="dash-grid two"><Card title="التوصيل الحالي">{current?<ActiveDelivery order={current} state={state} busy={busy} act={act} onMap={()=>setTab("map")} onDelay={()=>setDelayOpen(true)} onIncident={()=>setIncidentOpen(true)}/>:<Empty icon="truck" text="لا يوجد توصيل نشط حاليًا."/>}</Card><Card title="فرص التوصيل" sub="تظهر الفرص للسائق المتصل والمسجل للمركبة."><DriverOpportunities deliveries={state.availableDeliveries||[]} busy={busy} act={act} language={language} onOpenJobs={()=>setTab("jobs")}/></Card></div><Card title="حالة المركبة"><VehicleSummary state={state}/></Card></>}
    {tab==="jobs"&&<><Card title="فرص التوصيل المتاحة" sub="تظهر منطقة الاستلام والتسليم والرسوم قبل القبول، دون كشف عنوان العميل الكامل."><DriverOpportunities deliveries={state.availableDeliveries||[]} busy={busy} act={act} language={language}/>{!state.driverOnline&&<p className="pickup-help">{language==="en"?"Go online to see eligible delivery opportunities.":"اتصل بالإنترنت لاستعراض فرص التوصيل المؤهلة."}</p>}{state.driverOnline&&!state.vehicle&&<p className="pickup-help">{language==="en"?"Register your vehicle type to become eligible for offers.":"سجّل نوع المركبة لتصبح مؤهلًا لاستقبال الفرص."} <button type="button" onClick={()=>setTab("vehicle")}>{language==="en"?"Vehicle settings":"إعداد المركبة"}</button></p>}</Card><Card title="طلبات التوصيل المسندة" sub="تفاصيل العنوان تظهر بعد إسناد الطلب إليك."><DriverJobs open={open} products={products} openAssigned={()=>setTab("active")} language={language}/></Card></>}
    {tab==="active"&&<Card title="التوصيل الحالي" sub="ابدأ الرحلة، افتح الخريطة، أو أبلغ عن تأخير/مشكلة من نفس المكان.">{current?<ActiveDelivery order={current} state={state} busy={busy} act={act} onMap={()=>setTab("map")} onDelay={()=>setDelayOpen(true)} onIncident={()=>setIncidentOpen(true)}/>:<Empty icon="truck" text="لا يوجد توصيل نشط."/>}</Card>}
    {tab==="map"&&<DriverMap order={current}/>} 
    {tab==="vehicle"&&<VehicleForm state={state} busy={busy} act={act}/>}
    {tab==="ratings"&&<DriverRatingsPanel ratings={driverRatings} language={language}/>}
    {tab==="complaints"&&<ComplaintsPanel user={user} complaints={complaints} createComplaint={createComplaint} notify={notify}/>} 
    {delayOpen&&current&&<DriverActionModal title="الإبلاغ عن تأخير" close={()=>setDelayOpen(false)}><label>{language==="en"?"Reason for delay":"سبب التأخير"}<select value={language==="en"?translate(language,delayReason):delayReason} onChange={e=>setDelayReason(delayReasons.find(reason=>translate(language,reason)===e.target.value)||delayReason)}>{delayReasons.map(reason=><option key={reason}>{translate(language,reason)}</option>)}</select></label><label>{language==="en"?"Additional time (minutes)":"الوقت الإضافي المتوقع (دقيقة)"}<input type="number" min="5" max="120" value={delayMinutes} onChange={e=>setDelayMinutes(+e.target.value)}/></label><label>{language==="en"?"Additional notes":"ملاحظات إضافية"}<textarea rows={4} value={delayNote} onChange={e=>setDelayNote(e.target.value)} placeholder={language==="en"?"For example: An accident is blocking the main road; using an alternative route.":"مثال: حادث على الطريق الرئيسي، سيتم استخدام طريق بديل."}/></label><button className="delay-confirm" disabled={busy} onClick={submitDelay}>{language==="en"?"Confirm delay":"تأكيد التأخير"}</button></DriverActionModal>}
    {incidentOpen&&current&&<DriverActionModal title="الإبلاغ عن مشكلة تشغيلية" close={()=>setIncidentOpen(false)}><label>{language==="en"?"Issue type":"نوع المشكلة"}<select value={language==="en"?translate(language,incidentType):incidentType} onChange={e=>setIncidentType(incidentTypes.find(type=>translate(language,type)===e.target.value)||incidentType)}>{incidentTypes.map(type=><option key={type}>{translate(language,type)}</option>)}</select></label><label>{language==="en"?"Details":"التفاصيل"}<textarea rows={5} value={incidentNote} onChange={e=>setIncidentNote(e.target.value)} placeholder={language==="en"?"Describe what happened and how you responded...":"اشرح ما حدث وما الإجراء الذي اتخذته..."}/></label><button className="incident-confirm" disabled={busy} onClick={submitIncident}>{language==="en"?"Submit report":"إرسال البلاغ"}</button></DriverActionModal>}
  </>;
}

function Admin({state,busy,act,user,expireSession,complaints,updateComplaint,notify,tab,setTab}:DashProps&{tab:string;setTab:(t:string)=>void}){
  const language=useContext(LanguageContext);
  const products=language==="en"?englishProducts:goods;
  const farmNames=state.productFarmNames?.length?state.productFarmNames:(language==="en"?englishFarms:farms);
  const locations=language==="en"?englishPlaces:places;
  const [editing,setEditing]=useState<number|null>(null);
  const [userSearch,setUserSearch]=useState("");
  const [userRoleFilter,setUserRoleFilter]=useState("all");
  const [reviewProducts,setReviewProducts]=useState<MarketProduct[]>([]);
  const [reviewLoading,setReviewLoading]=useState(true);
  const [reviewError,setReviewError]=useState("");
  async function refreshReviewProducts(){
    try{
      const result=await readAdminProducts();
      setReviewProducts(result.products);
      setReviewError("");
    }catch(error){
      if(isSessionExpired(error))expireSession();
      else setReviewError(localizedApiError(error));
    }finally{setReviewLoading(false)}
  }
  useEffect(()=>{void refreshReviewProducts()},[user.id]);
  const catalog=state.catalog||[];
  const {productSubtotal,deliveryFees,customerTotal}=adminOrderTotals(state.orders);
  const stockSummary=inventoryTotalsByUnit(catalog).map(({unit,quantity})=>`${formatProductQuantity(quantity,unit,language)} ${localizedUnitName(unit,language)}`).join(" · ")||(language==="en"?"No stock recorded":"لا يوجد مخزون مسجل");
  const active=state.orders.filter(o=>o.step<deliveredStep).length, delayed=state.orders.filter(o=>o.delayReason&&!o.delayResolvedAt&&o.step<deliveredStep).length, openComplaints=complaints.filter(c=>c.status!=="تم الحل").length;
  const monthlySales=state.monthlySales||[];
  const salesLabels=monthlySales.map(({month})=>{
    const [year,monthNumber]=month.split("-").map(Number);
    return new Intl.DateTimeFormat(language==="en"?"en-EG":"ar-EG",{month:"short",timeZone:"UTC"}).format(new Date(Date.UTC(year,monthNumber-1,1)));
  });
  const allUsers=state.users||[];
  const filteredUsers=allUsers.filter(account=>
    (userRoleFilter==="all"||account.role===userRoleFilter)&&
    `${account.name} ${account.email}`.toLowerCase().includes(userSearch.trim().toLowerCase())
  );
  if(tab==="overview") return <><div className="admin-title-row"><div><span className="admin-label">AgriSmart Analytics</span><h2>{translate(language,"نظرة تشغيلية على المنصة")}</h2><p>{translate(language,"مؤشرات الأعمال والسوق والتوصيل والدعم في مكان واحد.")}</p></div><button className="accent-btn" onClick={()=>setTab("reports")}><Icon name="down"/> {translate(language,"التقارير والتصدير")}</button></div><div className="dash-kpis admin-five"><Kpi icon="chart" label="إجمالي المنتجات قبل التوصيل" value={`${formatEgp(productSubtotal,language)} ${translate(language,"جنيه")}`} note="مجموع إجماليات المنتجات المسجلة"/><Kpi icon="truck" label="رسوم التوصيل المسجلة" value={`${formatEgp(deliveryFees,language)} ${translate(language,"جنيه")}`} note="مجموع رسوم التوصيل المحفوظة"/><Kpi icon="bag" label="إجمالي طلبات العملاء" value={`${formatEgp(customerTotal,language)} ${translate(language,"جنيه")}`} note="إجمالي المنتجات ورسوم التوصيل المسجلة"/><Kpi icon="box" label="منتجات الكتالوج" value={num(catalog.length)} note={`المخزون حسب الوحدة: ${stockSummary}`}/><Kpi icon="time" label="طلبات غير مسلّمة" value={num(active)} note={`توصيلات متأخرة: ${num(delayed)} · شكاوى مفتوحة: ${num(openComplaints)}`} accent/></div><div className="dash-grid two"><Card title="اتجاه إجمالي المنتجات" sub="إجمالي المنتجات قبل التوصيل عبر 12 شهرًا"><LineChart values={monthlySales.map(item=>item.total)} labels={salesLabels} orange/></Card><Card title="المخزون حسب المنتج" sub="الكمية ووحدة البيع وحالة اعتماد كل منتج"><div className="data-table-wrap"><table className="data-table-pro"><thead><tr><th>{language==="en"?"Product":"المنتج"}</th><th>{language==="en"?"Category":"التصنيف"}</th><th>{language==="en"?"Stock":"المخزون"}</th><th>{language==="en"?"Price":"السعر"}</th><th>{language==="en"?"Availability":"التوفر"}</th><th>{language==="en"?"Approval":"الموافقة"}</th></tr></thead><tbody>{catalog.map(product=><tr key={product.id}><td>{product.name}</td><td>{[language==="en"?product.rootCategoryEn:product.rootCategoryAr,language==="en"?product.categoryEn:product.categoryAr,language==="en"?product.subcategoryEn:product.subcategoryAr].filter(Boolean).join(" · ")}</td><td>{formatProductQuantity(product.stock,product.unit,language)} {localizedUnitName(product.unit,language)}</td><td>{formatEgp(product.price,language)} {translate(language,"جنيه")}</td><td>{product.stock>0?(language==="en"?"In stock":"متوفر"):(language==="en"?"Out of stock":"نفد المخزون")}</td><td>{product.approvalStatus==="approved"?(language==="en"?"Approved":"معتمد"):product.approvalStatus==="pending"?(language==="en"?"Pending approval":"بانتظار الموافقة"):product.approvalStatus==="rejected"?(language==="en"?"Rejected":"مرفوض"):(language==="en"?"Changes requested":"مطلوب تعديلات")}</td></tr>)}</tbody></table>{!catalog.length&&<Empty icon="box" text={language==="en"?"No products are in the catalog.":"لا توجد منتجات في الكتالوج."}/>}</div></Card><Card title="حالة الطلبات" sub="توزيع حالة التوصيل"><Donut values={[state.orders.filter(o=>o.step===deliveredStep).length,active]} labels={["تم التسليم","نشط"]}/></Card><Card title="الشكاوى حسب الحالة" sub="مراقبة الدعم"><BarChart labels={["مفتوحة","قيد المراجعة","تم الحل"]} values={[complaints.filter(c=>c.status==="مفتوحة").length,complaints.filter(c=>c.status==="قيد المراجعة").length,complaints.filter(c=>c.status==="تم الحل").length]}/></Card></div><div className="dash-grid two"><Card title="آخر الطلبات"><OrdersTable state={state} limit={5}/></Card><Card title="التأخيرات والبلاغات التشغيلية"><AdminDeliveryIssues state={state}/></Card></div></>;
  if(tab==="users") return (
    <Card title="إدارة المستخدمين" sub="ابحث عن الحسابات وفعّلها أو أوقفها. لا يمكن تغيير الأدوار أو إيقاف حسابات الإدارة والعرض.">
      <div className="user-admin-tools">
        <label>
          <span>{translate(language,"بحث بالاسم أو البريد")}</span>
          <input value={userSearch} onChange={event=>setUserSearch(event.target.value)} placeholder={language==="en"?"Search users":"ابحث عن مستخدم"} />
        </label>
        <label>
          <span>{translate(language,"الدور")}</span>
          <select value={userRoleFilter} onChange={event=>setUserRoleFilter(event.target.value)}>
            <option value="all">{translate(language,"كل الأدوار")}</option>
            <option value="customer">{translate(language,"عميل")}</option>
            <option value="farmer">{translate(language,"مزارع")}</option>
            <option value="driver">{translate(language,"سائق")}</option>
            <option value="admin">{translate(language,"إدارة")}</option>
          </select>
        </label>
        <small>{language==="en"?`${num(filteredUsers.length)} accounts`:`عدد المستخدمين: ${num(filteredUsers.length)}`}</small>
      </div>
      <div className="user-admin-grid">
        {filteredUsers.map(account=><article key={account.id}>
          <span className={account.role==="admin"?"orange":""}>{account.name.slice(0,2)}</span>
          <div>
            <b>{account.name}</b>
            <small>{translate(language,account.role==="farmer"?"مزارع":account.role==="customer"?"عميل":account.role==="driver"?"سائق":"إدارة")}</small>
            <em dir="ltr">{account.email}</em>
            <small>{new Date(account.created_at).toLocaleDateString(language==="en"?"en-EG":"ar-EG")}</small>
          </div>
          <div className="user-admin-actions">
            <i className={account.active?"active":"inactive"}>{translate(language,account.active?"نشط":"موقوف")}</i>
            <button type="button" disabled={busy||account.role==="admin"||account.isDemo||account.id===user.id} onClick={()=>void act({kind:"set_user_active",userId:account.id,active:!account.active},language==="en"?(account.active?"Account suspended.":"Account activated."):(account.active?"تم إيقاف الحساب.":"تم تفعيل الحساب."))}>
              {translate(language,account.role==="admin"||account.isDemo?"محمي":account.active?"إيقاف":"تفعيل")}
            </button>
          </div>
        </article>)}
      </div>
      {!filteredUsers.length&&<Empty icon="admin" text="لا توجد حسابات مطابقة."/>}
    </Card>
  );
  if(tab==="products") return <div className="pm-stack">{reviewError&&<p className="pm-form-error" role="alert">{reviewError}</p>}{reviewLoading?<Card title="مراجعة المنتجات"><p role="status">{translate(language,"جارٍ تحميل المنتجات...")}</p></Card>:<AdminProductReviewManager language={language} notify={notify} expireSession={expireSession} products={reviewProducts} onRefresh={refreshReviewProducts}/>}<AdminProductCategories language={language} notify={notify} expireSession={expireSession} onRefresh={refreshReviewProducts}/></div>;
  if(tab==="orders") return <Card title="كل الطلبات" sub="تتبّع العملية من العميل إلى التوصيل، وأسند سائقًا للطلبات غير المسندة."><AdminOrders state={state} busy={busy} act={act}/></Card>;
  if(tab==="delivery-settings") return <AdminDeliverySettings state={state} busy={busy} act={act}/>;
  if(tab==="driver-reviews") return <AdminDriverReviewReports state={state} busy={busy} act={act}/>;
  if(tab==="complaints") return <AdminComplaints complaints={complaints} updateComplaint={updateComplaint} notify={notify}/>;
  return <Reports state={state} complaints={complaints} notify={notify}/>;
}

function AdminDeliverySettings({state,busy,act}:{state:Farm;busy:boolean;act:Act}){
  const language=useContext(LanguageContext);
  return <div className="dash-grid two">
    <Card title="رسوم التوصيل حسب المحافظة" sub={language==="en"?"Set one fixed delivery fee in EGP for each governorate. Fees can be saved independently of orders and farmer approvals.":"حدد رسم توصيل ثابتًا بالجنيه لكل محافظة. يمكن حفظ الرسوم دون وجود طلبات أو مواقع مزارع للمراجعة."}>
      <div className="pickup-admin-list">
        {EGYPTIAN_GOVERNORATES.map(governorate=><GovernorateFeeRow key={governorate.id} governorate={governorate} fee={state.deliveryGovernorateFees?.find(item=>item.governorateId===governorate.id)?.fee??null} busy={busy} act={act} language={language}/>)}
      </div>
    </Card>
    <Card title="مواقع استلام المزارعين" sub={language==="en"?"Approve each farmer's pickup details. This is farmer setup, not approval of individual customer orders.":"اعتمد تفاصيل موقع الاستلام لكل مزارع. هذا إعداد للمزرعة وليس موافقة على طلبات العملاء الفردية."}>
      <div className="pickup-admin-list">
        {(state.pickupLocations||[]).map(location=><PickupReviewCard key={location.farmer_id} location={location} busy={busy} act={act} language={language}/>)}
        {!state.pickupLocations?.length&&<Empty icon="pin" text={language==="en"?"No farmer accounts need pickup setup.":"لا توجد حسابات مزارعين تحتاج إلى إعداد موقع الاستلام."}/>}
      </div>
    </Card>
  </div>;
}

function GovernorateFeeRow({governorate,fee,busy,act,language}:{governorate:(typeof EGYPTIAN_GOVERNORATES)[number];fee:number|null;busy:boolean;act:Act;language:Language}){
  const [value,setValue]=useState(fee===null?"":String(fee));
  useEffect(()=>setValue(fee===null?"":String(fee)),[fee]);
  const amount=Number(value);
  const valid=value.trim()!==""&&Number.isFinite(amount)&&amount>=0&&amount<=100000&&Math.abs(amount*100-Math.round(amount*100))<1e-7;
  return <article className="pickup-admin-card">
    <header><b>{language==="en"?governorate.en:governorate.ar}</b><span className={`pill ${fee===null?"warn":"ok"}`}>{fee===null?(language==="en"?"Needs setup":"بحاجة إلى إعداد"):(language==="en"?"Configured":"مضبوطة")}</span></header>
    <label>{language==="en"?"Fixed delivery fee (EGP)":"رسم التوصيل الثابت (جنيه)"}<input type="number" min="0" max="100000" step="0.01" inputMode="decimal" value={value} onChange={event=>setValue(event.target.value)}/></label>
    <button type="button" disabled={busy||!valid} onClick={()=>void act({kind:"set_governorate_fee",governorateId:governorate.id,fee:amount},language==="en"?"Governorate delivery fee saved.":"تم حفظ رسم التوصيل للمحافظة.")}>{language==="en"?"Save fee":"حفظ الرسم"}</button>
  </article>;
}

function PickupReviewCard({location,busy,act,language}:{location:NonNullable<Farm["pickupLocations"]>[number];busy:boolean;act:Act;language:Language}){
  const [note,setNote]=useState(location.review_note||"");
  const submitted=location.status!=="not_submitted";
  const status=location.status==="approved"?(language==="en"?"Ready for checkout":"جاهز لاستقبال الطلبات"):location.status==="not_submitted"?(language==="en"?"Pickup not submitted":"لم يرسل"):location.status==="rejected"?(language==="en"?"Update required":"يلزم تحديث الموقع"):(language==="en"?"Pending review":"بانتظار المراجعة");
  return <article className="pickup-admin-card">
    <header><b>{location.farmer_name}</b><span className={`pill ${location.status==="approved"?"ok":"warn"}`}>{status}</span></header>
    {submitted?<><small>{location.pickup_area}</small><p>{location.address}</p></>:<p className="pickup-help">{language==="en"?"Waiting for this farmer to submit a primary pickup location.":"بانتظار أن يرسل هذا المزارع موقع الاستلام الأساسي."}</p>}
    {submitted&&<label>{language==="en"?"Review note":"ملاحظة المراجعة"}<input maxLength={500} value={note} onChange={event=>setNote(event.target.value)}/></label>}
    <div className="row-actions">
      <button type="button" disabled={!submitted||busy} onClick={()=>void act({kind:"review_pickup_location",farmerId:location.farmer_id,pickupStatus:"approved",note},language==="en"?"Pickup location approved.":"تم اعتماد موقع الاستلام.")}>{language==="en"?"Approve pickup details":"اعتماد تفاصيل الاستلام"}</button>
      {submitted&&<button type="button" disabled={busy} onClick={()=>void act({kind:"review_pickup_location",farmerId:location.farmer_id,pickupStatus:"rejected",note},language==="en"?"Pickup location rejected.":"تم رفض موقع الاستلام.")}>{language==="en"?"Reject":"رفض"}</button>}
    </div>
  </article>;
}

function AdminDriverReviewReports({state,busy,act}:{state:Farm;busy:boolean;act:Act}){
  const language=useContext(LanguageContext);
  const reports=state.driverReviewReports||[];
  return <Card title="بلاغات تقييمات السائقين" sub="راجع البلاغات المقدمة على تقييمات السائقين.">
    {!reports.length?<Empty icon="check" text={language==="en"?"No driver review reports.":"لا توجد بلاغات على تقييمات السائقين."}/>:<div className="pickup-admin-list">{reports.map(report=><article className="pickup-admin-card" key={report.id}>
      <header><b>{report.driver_name} · {language==="en"?"Order":"طلب"} #{num(report.order_id)}</b><span className={`pill ${report.status==="reviewed"?"ok":"warn"}`}>{report.status==="reviewed"?(language==="en"?"Reviewed":"تمت المراجعة"):(language==="en"?"Open":"مفتوح")}</span></header>
      <p>{language==="en"?"Rating":"التقييم"}: {num(report.rating)} ★ · {language==="en"?"Reported by":"مقدم البلاغ"}: {report.reporter_name}</p>
      <p>{report.reason}</p>
      {report.comment&&<small>{language==="en"?"Review comment":"تعليق التقييم"}: {report.comment}</small>}
      {report.status==="open"&&<button type="button" disabled={busy} onClick={()=>void act({kind:"review_driver_report",id:report.id},language==="en"?"Report marked as reviewed.":"تم وضع البلاغ كمراجع.")}>{language==="en"?"Mark reviewed":"وضع كمراجع"}</button>}
    </article>)}</div>}
  </Card>;
}

function ProductImage({i}:{i:number}){const language=useContext(LanguageContext);return <img src={productImages[i]} alt={language==="en"?englishProducts[i]:goods[i]} onError={e=>{(e.currentTarget as HTMLImageElement).src=`/field/veg-${i}.webp`;}}/>}
function AssignProductOwner({i,state,busy,act}:{i:number;state:Farm;busy:boolean;act:Act}){
  const language=useContext(LanguageContext);
  const ownerId=state.productOwnerIds?.[i];
  if(ownerId)return <span className="pill ok">{state.productOwnerNames?.[i]||translate(language,"مسند")}</span>;
  const farmers=state.farmers||[];
  return <select aria-label={language==="en"?"Assign product to farmer":"إسناد المنتج إلى مزارع"} value="" disabled={busy||farmers.length===0} onChange={e=>{if(e.target.value)void act({kind:"assign_product",index:i,ownerId:e.target.value},language==="en"?"Product assigned.":"تم إسناد المنتج.");}}>
    <option value="">{translate(language,farmers.length?"إسناد لمزارع":"لا يوجد مزارعون")}</option>
    {farmers.map(farmer=><option key={farmer.id} value={farmer.id}>{farmer.name}</option>)}
  </select>;
}
function MiniProducts({products,onOpen,onDetails}:{products:MarketProduct[];onOpen:()=>void;onDetails:(id:string)=>void}){
  const language=useContext(LanguageContext);
  return <div className="mini-products">
    {products.length?products.slice(0,4).map(product=><button type="button" className="mini-product" key={product.id} onClick={()=>onDetails(product.id)}>
      <ProductPhoto src={product.image} alt="" fallbackAlt={language==="en"?"Product photo unavailable":"صورة المنتج غير متاحة"} loading="lazy"/>
      <span><b>{product.name}</b><small>{product.ownerName}</small><strong>{formatEgp(product.price,language)} {language==="en"?"EGP":"جنيه"} / {localizedUnitName(product.unit,language)}</strong></span>
    </button>):<p role="status">{language==="en"?"No approved listings are available right now.":"مافيش منتجات معتمدة متاحة دلوقتي."}</p>}
    <button type="button" onClick={onOpen}>{language==="en"?"View marketplace":"عرض السوق"} <Icon name="arrow"/></button>
  </div>;
}
function flyToCart(source:HTMLElement|null,imageUrl:string){
  if(!source)return;
  const cart=document.getElementById("portal-cart-icon");
  if(!cart||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const from=source.getBoundingClientRect(),to=cart.getBoundingClientRect();
  const flyer=document.createElement("img");
  flyer.src=imageUrl; flyer.alt=""; flyer.className="fly-to-cart"; flyer.setAttribute("aria-hidden","true");
  Object.assign(flyer.style,{left:`${from.left+from.width/2-24}px`,top:`${from.top+from.height/2-24}px`,width:"48px",height:"48px"});
  document.body.appendChild(flyer);
  const dx=to.left+to.width/2-(from.left+from.width/2);
  const dy=to.top+to.height/2-(from.top+from.height/2);
  try{
    const animation=flyer.animate([
      {transform:"translate(0,0) scale(1)",opacity:1},
      {transform:`translate(${dx*.45}px,${dy*.12-80}px) scale(.78)`,opacity:1,offset:.55},
      {transform:`translate(${dx}px,${dy}px) scale(.22)`,opacity:.1}
    ],{duration:850,easing:"cubic-bezier(.18,.75,.28,1)",fill:"forwards"});
    animation.finished.then(()=>{flyer.remove();cart.classList.remove("cart-bump");void cart.offsetWidth;cart.classList.add("cart-bump");}).catch(()=>flyer.remove());
  }catch(error){
    flyer.remove();
    console.warn("Fly-to-cart animation could not be started.",error);
  }
}

function CustomerMarket({state,busy,act,notify,onDetails,language,favorites,hasDatabaseFavorites=false,favoritesBusy,favoritesError,onRetryFavorites,pendingFavorites,onToggleFavorite,favoritesOnly=false,onBrowse}:{state:Farm;busy:boolean;act:Act;notify:(m:string)=>void;onDetails:(i:number|string)=>void;language:Language;favorites:string[];hasDatabaseFavorites?:boolean;favoritesBusy:boolean;favoritesError:string;onRetryFavorites:()=>void;pendingFavorites:Set<string>;onToggleFavorite:(sku:string)=>void;favoritesOnly?:boolean;onBrowse:()=>void}){
  const label=(value:string)=>translate(language,value);
  const products=language==="en"?englishProducts:goods;
  const fallbackFarmNames=language==="en"?englishFarms:farms;
  const farmNames=goods.map((_,index)=>state.productOwnerIds?.[index]?state.productFarmNames?.[index]||fallbackFarmNames[index]:fallbackFarmNames[index]);
  const locations=language==="en"?englishPlaces:places;
  const [q,setQ]=useState("");
  const [sort,setSort]=useState("name");
  const [category,setCategory]=useState("all");
  const [farmer,setFarmer]=useState("all");
  const [minimumPrice,setMinimumPrice]=useState("");
  const [maximumPrice,setMaximumPrice]=useState("");
  const [availability,setAvailability]=useState("all");
  const [quantities,setQuantities]=useState<Record<number,number>>({});
  const minimum=minimumPrice.trim()===""?undefined:Number(minimumPrice);
  const maximum=maximumPrice.trim()===""?undefined:Number(maximumPrice);
  const priceInvalid=
    (minimum!==undefined&&(!Number.isFinite(minimum)||minimum<0))||
    (maximum!==undefined&&(!Number.isFinite(maximum)||maximum<0))||
    (minimum!==undefined&&maximum!==undefined&&minimum>maximum);
  const farmerOptions=Array.from(new Map(
    (state.productOwnerIds||[]).flatMap((ownerId,index)=>ownerId?[[ownerId,state.productOwnerNames?.[index]||farmNames[index]] as const]:[]),
  ));
  const filtersActive=Boolean(q.trim())||category!=="all"||farmer!=="all"||minimumPrice!==""||maximumPrice!==""||availability!=="all"||sort!=="name";
  const clearFilters=()=>{
    setQ("");
    setSort("name");
    setCategory("all");
    setFarmer("all");
    setMinimumPrice("");
    setMaximumPrice("");
    setAvailability("all");
  };
  const searchTerm=q.trim().toLocaleLowerCase();
  let filtered=goods.map((_,i)=>i).filter(i=>{
    const assigned=Boolean(state.productOwnerIds?.[i]);
    const available=Math.max(0,state.stock[i]-(state.basket[i]||0));
    const description=productDescriptions[i];
    const searchText=[
      products[i],goods[i],description.ar,description.en,
      farmNames[i],farms[i],englishFarms[i],locations[i],places[i],englishPlaces[i],
      productCategories[i],label(productCategories[i]),
    ].join(" ").toLocaleLowerCase();
    const matchesAvailability=
      availability==="all"||
      (availability==="available"&&assigned&&available>0)||
      (availability==="sold-out"&&assigned&&available<=0)||
      (availability==="unassigned"&&!assigned);
    return (!favoritesOnly||favorites.includes(String(i)))&&
      (!searchTerm||searchText.includes(searchTerm))&&
      (category==="all"||productCategories[i]===category)&&
      (farmer==="all"||state.productOwnerIds?.[i]===farmer)&&
      (minimum===undefined||state.price[i]>=minimum)&&
      (maximum===undefined||state.price[i]<=maximum)&&
      matchesAvailability;
  });
  if(priceInvalid)filtered=[];
  if(sort==="price-low")filtered=[...filtered].sort((a,b)=>state.price[a]-state.price[b]);
  if(sort==="price-high")filtered=[...filtered].sort((a,b)=>state.price[b]-state.price[a]);
  if(sort==="stock")filtered=[...filtered].sort((a,b)=>state.stock[b]-state.stock[a]);
  const categories=Array.from(new Set(productCategories));

  return <>
    <div className="market-head-dash"><div><h2>{label(favoritesOnly?"المفضلة":"السوق الزراعي")}</h2><p>{label(favoritesOnly?"منتجات محفوظة للرجوع إليها لاحقًا.":"منتجات طازجة من المزارع مباشرة.")}</p></div></div>
    {favoritesError&&<div className="favorites-error market-favorites-error" role="alert"><span>{favoritesError}</span><button type="button" onClick={onRetryFavorites}>{label("أعد المحاولة")}</button></div>}
    <div className="market-filter-panel">
      <label className="market-filter market-search-field"><span>{label("ابحث بالاسم أو الوصف أو المزرعة")}</span><input type="search" value={q} onChange={event=>setQ(event.target.value)} placeholder={label("ابحث بالاسم أو الوصف أو المزرعة")}/></label>
      <label className="market-filter"><span>{label("التصنيف")}</span><select value={category} onChange={event=>setCategory(event.target.value)}><option value="all">{label("كل التصنيفات")}</option>{categories.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label className="market-filter"><span>{label("المزارع")}</span><select value={farmer} onChange={event=>setFarmer(event.target.value)}><option value="all">{label("كل المزارعين")}</option>{farmerOptions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label className="market-filter"><span>{label("السعر من")}</span><input type="number" min="0" step="0.1" inputMode="decimal" value={minimumPrice} onChange={event=>setMinimumPrice(event.target.value)} aria-invalid={priceInvalid}/></label>
      <label className="market-filter"><span>{label("السعر إلى")}</span><input type="number" min="0" step="0.1" inputMode="decimal" value={maximumPrice} onChange={event=>setMaximumPrice(event.target.value)} aria-invalid={priceInvalid}/></label>
      <label className="market-filter"><span>{label("التوفر")}</span><select value={availability} onChange={event=>setAvailability(event.target.value)}><option value="all">{label("كل المنتجات")}</option><option value="available">{label("متاح للشراء")}</option><option value="sold-out">{label("نفد المخزون")}</option><option value="unassigned">{label("بانتظار إسناد")}</option></select></label>
      <label className="market-filter"><span>{language==="en"?"Sort":"الترتيب"}</span><select value={sort} onChange={event=>setSort(event.target.value)} aria-label={language==="en"?"Sort products":"ترتيب المنتجات"}><option value="name">{label("الترتيب الافتراضي")}</option><option value="price-low">{label("السعر: الأقل")}</option><option value="price-high">{label("السعر: الأعلى")}</option><option value="stock">{label("المخزون: الأكبر")}</option></select></label>
      {filtersActive&&<button type="button" className="market-clear" onClick={clearFilters}>{label("مسح عوامل التصفية")}</button>}
    </div>
    {priceInvalid&&<p className="market-filter-error" role="alert">{label("تحقق من نطاق السعر؛ يجب أن تكون الأسعار غير سالبة، والحد الأدنى أقل من أو يساوي الأعلى.")}</p>}
    {!favoritesOnly&&<div className="cartprog"><div><b>{label("الحد الأدنى لإجمالي الطلب")}</b><span>10 {language==="en"?"kg":"كغ"}</span></div><span className="minprog" role="progressbar" aria-label={label("الحد الأدنى لإجمالي الطلب")} aria-valuenow={Math.min(100,state.basket.reduce((a,n)=>a+n,0)*10)} aria-valuemin={0} aria-valuemax={100}><b style={{width:`${Math.min(100,state.basket.reduce((a,n)=>a+n,0)*10)}%`}}/></span></div>}
    {favoritesOnly&&favoritesBusy?<p className="favorites-state" role="status">{label("جارٍ تحميل المفضلة...")}</p>:
      favoritesOnly&&favoritesError&&favorites.length===0?null:
      favoritesOnly&&favorites.length===0&&!hasDatabaseFavorites?<Empty icon="heart" text={filtersActive?"لا توجد نتائج مطابقة.":"لا توجد منتجات في المفضلة بعد."} action={filtersActive?"مسح عوامل التصفية":"تصفح السوق"} onClick={filtersActive?clearFilters:onBrowse}/>:
      filtered.length?<div className="dash-products">{filtered.map(i=>{
        const available=0;
        const assigned=false;
        const quantity=available>0?Math.max(1,Math.min(available,quantities[i]??1)):0;
        return <article className={`pcard ${available<=0?"is-sold":""}`} key={i}>
          <FavoriteButton className="pcard-favorite" productName={products[i]} favorite={favorites.includes(String(i))} busy={favoritesBusy||Boolean(favoritesError)||pendingFavorites.has(String(i))||!state.catalog?.some(product=>product.sku===i)} language={language} onClick={()=>onToggleFavorite(String(i))}/>
          <button className="pcard-img" onClick={()=>onDetails(i)} aria-label={`${language==="en"?"View details for":"عرض تفاصيل"} ${products[i]}`}><img data-product-image={i} src={productImages[i]} alt={products[i]} onError={e=>{e.currentTarget.src=`/field/veg-${i}.webp`;}}/><span className={`pcard-tag ${available<=0?"sold":assigned?"ok":"warn"}`}>{available<=0?label("نفد المخزون"):assigned?label("متوفر"):label("بانتظار إسناد")}</span></button>
          <div className="pcard-body">
            <div className="pcard-top"><h3><button onClick={()=>onDetails(i)}>{products[i]}</button></h3><span className="pcard-price"><b>{num(state.price[i])}</b><small>{language==="en"?"EGP / kg":"جنيه / كغ"}</small></span></div>
            <p className="pcard-farm"><Icon name="pin" size={14}/>{farmNames[i]} · {locations[i]}</p>
            <p className="pcard-description">{productDescriptions[i][language]}</p>
            <div className="pcard-stock"><span>{language==="en"?`Available ${num(available)} kg`:`متاح ${num(available)} كغ`}</span><i className={available<25?"low":""}><b style={{width:`${Math.min(100,available)}%`}}/></i></div>
            <div className="pcard-buy"><div className="qty"><button type="button" disabled={busy||available<=0||quantity<=1} onClick={()=>setQuantities(p=>({...p,[i]:quantity-1}))} aria-label={language==="en"?"Decrease quantity":"تقليل الكمية"}>−</button><input aria-label={`${language==="en"?"Quantity for":"كمية"} ${products[i]}`} type="number" min="1" max={available} value={quantity} disabled={busy||available<=0} onChange={e=>{const v=Math.floor(Number(e.target.value));setQuantities(p=>({...p,[i]:Math.max(1,Math.min(available,v||1))}))}}/><button type="button" disabled={busy||available<=0||quantity>=available} onClick={()=>setQuantities(p=>({...p,[i]:quantity+1}))} aria-label={language==="en"?"Increase quantity":"زيادة الكمية"}>+</button></div><span className="pcard-sum"><small>{label("قيمة الكمية")}</small><b>{num(quantity*state.price[i])} {label("جنيه")}</b></span></div>
            <button className="pcard-cta" disabled={busy||!assigned||available<quantity||available<=0} onClick={async e=>{const source=e.currentTarget.closest(".pcard")?.querySelector<HTMLElement>("[data-product-image]")||null;const ok=await act({kind:"basket",index:i,value:state.basket[i]+quantity},language==="en"?"Added to cart.":"أُضيف المنتج إلى السلة.");if(ok){flyToCart(source,productImages[i]);notify(language==="en"?`Added ${num(quantity)} kg of ${products[i]} to your cart.`:`تمت إضافة ${num(quantity)} كغ من ${products[i]} إلى السلة.`);setQuantities(p=>({...p,[i]:1}))}}}>{!assigned?label("بانتظار إسناد"):label("إضافة إلى السلة")} <Icon name="bag" size={16}/></button>
          </div>
        </article>;
      })}</div>:favoritesOnly&&hasDatabaseFavorites?null:<Empty icon="shop" text="لا توجد منتجات مطابقة للبحث أو عوامل التصفية." action={favoritesOnly&&!filtersActive?"تصفح السوق":undefined} onClick={onBrowse}/>}
  </>;
}

function DatabaseMarketplace({state,busy,act,language,favorites,favoriteBusy,pendingFavorites,toggleFavorite,onDetails,favoritesOnly,onBrowse}:{state:Farm;busy:boolean;act:Act;language:Language;favorites:string[];favoriteBusy:boolean;pendingFavorites:Set<string>;toggleFavorite:(id:string)=>void;onDetails:(id:string)=>void;favoritesOnly:boolean;onBrowse:()=>void}){
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("all");
  const [farmer,setFarmer]=useState("all");
  const [minimumPrice,setMinimumPrice]=useState("");
  const [maximumPrice,setMaximumPrice]=useState("");
  const [availability,setAvailability]=useState("all");
  const [sort,setSort]=useState("name");
  const [quantities,setQuantities]=useState<Record<string,number>>({});
  const products=(state.catalog||[]).filter(product=>product.ownerId&&product.active&&product.approvalStatus==="approved");
  const categories=Array.from(new Map(products.map(product=>[product.rootCategoryId,language==="en"?product.rootCategoryEn:product.rootCategoryAr])).entries());
  const search=query.trim().toLocaleLowerCase();
  const min=minimumPrice===""?undefined:Number(minimumPrice);
  const max=maximumPrice===""?undefined:Number(maximumPrice);
  const priceInvalid=(min!==undefined&&(!Number.isFinite(min)||min<0))||(max!==undefined&&(!Number.isFinite(max)||max<0))||(min!==undefined&&max!==undefined&&min>max);
  const farmers=Array.from(new Map(products.map(product=>[product.ownerId,product.ownerName])).entries());
  let visible=products.filter(product=>{
    const saved=favorites.includes(product.id);
    const cartQuantity=(state.cartItems||[]).find(item=>item.id===product.id)?.quantity||0;
    const available=product.stock-cartQuantity;
    return (!favoritesOnly||saved)&&(!search||[product.name,product.description,product.ownerName,product.location,product.rootCategoryAr,product.rootCategoryEn,product.categoryAr,product.categoryEn,product.subcategoryAr,product.subcategoryEn].join(" ").toLocaleLowerCase().includes(search))&&(category==="all"||product.rootCategoryId===category)&&(farmer==="all"||product.ownerId===farmer)&&(min===undefined||product.price>=min)&&(max===undefined||product.price<=max)&&(availability==="all"||(availability==="available"&&available>0)||(availability==="sold-out"&&available<=0))&&product.active&&product.approvalStatus==="approved";
  });
  if(priceInvalid)visible=[];
  if(sort==="price-low")visible=[...visible].sort((a,b)=>a.price-b.price);
  if(sort==="price-high")visible=[...visible].sort((a,b)=>b.price-a.price);
  if(sort==="stock")visible=[...visible].sort((a,b)=>b.stock-a.stock);
  if(sort==="name")visible=[...visible].sort((a,b)=>a.name.localeCompare(b.name,language==="en"?"en":"ar"));
  return <Card title={language==="en"?(favoritesOnly?"Farmers' listings in your favorites":"Farmer listings"):(favoritesOnly?"منتجات المزارعين في المفضلة":"منتجات أضافها المزارعون")} sub={language==="en"?(favoritesOnly?"Saved listings from the approved marketplace.":"Approved listings loaded from the database."):(favoritesOnly?"المنتجات المحفوظة من القوائم المعتمدة.":"تُعرض المنتجات المعتمدة والمتاحة من قاعدة البيانات.")} className="db-market">
    <div className="db-market-filters">
      <label>{language==="en"?"Search listings":"ابحث في المنتجات"}<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder={language==="en"?"Name, description, farmer":"الاسم أو الوصف أو المزارع"}/></label>
      <label>{language==="en"?"Category":"التصنيف"}<select value={category} onChange={event=>setCategory(event.target.value)}><option value="all">{language==="en"?"All categories":"كل التصنيفات"}</option>{categories.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label>{language==="en"?"Farmer":"المزارع"}<select value={farmer} onChange={event=>setFarmer(event.target.value)}><option value="all">{language==="en"?"All farmers":"كل المزارعين"}</option>{farmers.map(([id,name])=><option key={id} value={id||""}>{name}</option>)}</select></label>
      <label>{language==="en"?"Min price":"السعر من"}<input type="number" min="0" step="0.01" value={minimumPrice} onChange={event=>setMinimumPrice(event.target.value)} aria-invalid={priceInvalid}/></label>
      <label>{language==="en"?"Max price":"السعر إلى"}<input type="number" min="0" step="0.01" value={maximumPrice} onChange={event=>setMaximumPrice(event.target.value)} aria-invalid={priceInvalid}/></label>
      <label>{language==="en"?"Availability":"التوفر"}<select value={availability} onChange={event=>setAvailability(event.target.value)}><option value="all">{language==="en"?"All listings":"كل المنتجات"}</option><option value="available">{language==="en"?"Available":"متاح"}</option><option value="sold-out">{language==="en"?"Sold out":"نفد المخزون"}</option></select></label>
      <label>{language==="en"?"Sort":"الترتيب"}<select value={sort} onChange={event=>setSort(event.target.value)}><option value="name">{language==="en"?"Name":"الاسم"}</option><option value="price-low">{language==="en"?"Price: low to high":"السعر: الأقل"}</option><option value="price-high">{language==="en"?"Price: high to low":"السعر: الأعلى"}</option><option value="stock">{language==="en"?"Stock":"المخزون"}</option></select></label>
    </div>
    {priceInvalid&&<p className="pm-form-error" role="alert">{language==="en"?"Enter a valid non-negative price range.":"أدخل نطاق سعر صحيحًا وغير سالب."}</p>}
    {visible.length?<div className="db-market-grid">{visible.map(product=>{
      const cartQuantity=(state.cartItems||[]).find(item=>item.id===product.id)?.quantity||0;
      const available=Math.max(0,product.stock-cartQuantity);
      const unit=PRODUCT_UNITS.find(option=>option.id===product.unit);
      const unitName=unit?(language==="en"?unit.en:unit.ar):product.unit;
      const precision=unit?.precision??0;
      const step=10**-precision;
      const quantity=Math.min(available,Math.max(step,quantities[product.id]??product.minimumOrder));
      const changeQuantity=(value:number)=>setQuantities(current=>({...current,[product.id]:Number(Math.min(available,Math.max(step,value)).toFixed(precision))}));
      return <article className="db-market-card" key={product.id}>
        <button type="button" className="db-market-image" onClick={()=>onDetails(product.id)}><ProductPhoto src={product.image} alt={product.name} fallbackAlt={language==="en"?"Product photo unavailable":"صورة المنتج غير متاحة"}/><span>{available<=0?(language==="en"?"Sold out":"نفد المخزون"):(language==="en"?"Approved":"معتمد")}</span></button>
        <div className="db-market-card-content">
          <div className="db-market-title"><h3>{product.name}</h3><button type="button" aria-label={language==="en"?(favorites.includes(product.id)?`Remove ${product.name} from favorites`:`Add ${product.name} to favorites`):(favorites.includes(product.id)?`إزالة ${product.name} من المفضلة`:`إضافة ${product.name} إلى المفضلة`)} aria-pressed={favorites.includes(product.id)} disabled={favoriteBusy||pendingFavorites.has(product.id)} onClick={()=>toggleFavorite(product.id)}>{favorites.includes(product.id)?"♥":"♡"}</button></div>
          <p>{product.description}</p>
          <p className="db-market-farmer">{product.ownerName}{product.location?` · ${product.location}`:""}</p>
          <p className="db-market-price"><b>{formatEgp(product.price,language)} {language==="en"?"EGP":"جنيه"}</b> / {unitName}</p>
          <p>{language==="en"?`Available: ${formatProductQuantity(available,product.unit,language)} ${unitName} · Minimum order: ${formatProductQuantity(product.minimumOrder,product.unit,language)} ${unitName}`:`الكمية المتاحة: ${formatProductQuantity(available,product.unit,language)} ${unitName} · أقل كمية للطلب: ${formatProductQuantity(product.minimumOrder,product.unit,language)} ${unitName}`}</p>
          <div className="db-market-controls"><label>{language==="en"?"Quantity":"الكمية"}<input type="number" min={step} step={step} max={available} value={quantity} disabled={busy||available<=0} onChange={event=>changeQuantity(Number(event.target.value))}/></label><button type="button" disabled={busy||available<quantity||quantity<product.minimumOrder} onClick={()=>void act({kind:"cart_product",productId:product.id,quantity:cartQuantity+quantity},language==="en"?"Added to cart.":"أُضيف المنتج إلى السلة.")}>{language==="en"?"Add to cart":"إضافة إلى السلة"}</button><button type="button" className="db-details-button" onClick={()=>onDetails(product.id)}>{language==="en"?"Details":"التفاصيل"}</button></div>
        </div>
      </article>;
    })}</div>:<Empty icon={favoritesOnly?"heart":"shop"} text={favoritesOnly?(language==="en"?"No approved products are in your favorites.":"مافيش منتجات معتمدة في المفضلة."):language==="en"?"No approved listings match your search.":"مافيش منتجات معتمدة مطابقة للبحث."} action={favoritesOnly?language==="en"?"Browse marketplace":"تصفح السوق":undefined} onClick={onBrowse}/>}
  </Card>;
}

function formatProductQuantity(value:number,unitId:string,language:Language){
  const precision=PRODUCT_UNITS.find(unit=>unit.id===unitId)?.precision??3;
  return new Intl.NumberFormat(language==="en"?"en-EG":"ar-EG",{maximumFractionDigits:precision}).format(value);
}

function localizedUnitName(unitId:string,language:Language){
  const unit=PRODUCT_UNITS.find(option=>option.id===unitId);
  return unit?(language==="en"?unit.en:unit.ar):unitId;
}

function formatEgp(value:number,language:Language){
  return new Intl.NumberFormat(language==="en"?"en-EG":"ar-EG",{maximumFractionDigits:2}).format(value);
}

function governorateLabel(id:string|undefined,language:Language){
  const governorate=EGYPTIAN_GOVERNORATES.find(item=>item.id===id);
  return governorate?(language==="en"?governorate.en:governorate.ar):"";
}

function CartMoney({value,language}:{value:number;language:Language}){
  return <span className="cart-money" dir={language==="en"?"ltr":"rtl"}><bdi>{formatEgp(value,language)}</bdi><span>{language==="en"?"EGP":"جنيه"}</span></span>;
}

function CustomerCart({state,busy,act,language,notify,onOrder,onBrowse}:{state:Farm;busy:boolean;act:Act;language:Language;notify:(message:string)=>void;onOrder:()=>void;onBrowse:()=>void}){
  const label=(value:string)=>translate(language,value);
  const items=state.cartItems||[];
  const lineSubtotal=(item:MarketProduct & {quantity:number})=>Math.round((item.quantity*item.price+Number.EPSILON)*100)/100;
  const total=items.reduce((sum,item)=>sum+lineSubtotal(item),0);
  const unavailable=items.filter(item=>item.purchasable===false||item.quantity>item.stock||item.stock<=0);
  const minimumMissing=items.some(item=>item.quantity<item.minimumOrder);
  const [deliveryGovernorateId,setDeliveryGovernorateId]=useState("");
  const [deliveryArea,setDeliveryArea]=useState("");
  const [deliveryAddress,setDeliveryAddress]=useState("");
  const setups=new Map((state.deliverySetup||[]).map(setup=>[setup.farmerId,setup]));
  const feeSettings=new Map((state.deliveryGovernorateFees||[]).map(fee=>[fee.governorateId,fee]));
  const selectedFee=feeSettings.get(deliveryGovernorateId);
  const farmerGroups=new Map<string,{name:string;subtotal:number;fee:number|null;pickupStatus:NonNullable<Farm["deliverySetup"]>[number]["pickupStatus"]}>();
  for(const item of items){
    if(!item.ownerId)continue;
    const setup=setups.get(item.ownerId);
    const fee=selectedFee?.configured?selectedFee.fee:null;
    const existing=farmerGroups.get(item.ownerId)||{name:item.ownerName||label("مزارع"),subtotal:0,fee,pickupStatus:setup?.pickupStatus||"not_submitted"};
    existing.subtotal+=lineSubtotal(item);
    farmerGroups.set(item.ownerId,existing);
  }
  const pricingReady=Boolean(selectedFee?.configured&&farmerGroups.size>0&&Array.from(farmerGroups.values()).every(group=>group.pickupStatus==="approved"));
  const deliveryFee=Array.from(farmerGroups.values()).reduce((sum,group)=>sum+(group.fee||0),0);
  const finalTotal=Math.round((total+deliveryFee+Number.EPSILON)*100)/100;
  const update=(item:MarketProduct,quantity:number)=>act({kind:"cart_product",productId:item.id,quantity});
  const unavailableSetup=(status:NonNullable<Farm["deliverySetup"]>[number]["pickupStatus"])=>{
    if(status==="not_submitted")return language==="en"?"This farmer has not submitted a pickup location. Delivery will be available after submission and Admin approval.":"لم يرسل هذا المزارع موقع الاستلام بعد. سيصبح التوصيل متاحًا بعد إرساله واعتماد الإدارة لإعداداته.";
    if(status==="pending")return language==="en"?"This farmer's pickup details are awaiting Admin approval.":"تفاصيل موقع الاستلام لهذا المزارع بانتظار اعتماد الإدارة.";
    if(status==="rejected")return language==="en"?"This farmer's pickup details need updating. Delivery will be available after Admin approves the updated setup.":"تحتاج إعدادات الاستلام لهذا المزارع إلى تحديث. سيصبح التوصيل متاحًا بعد اعتماد الإدارة للإعدادات المحدّثة.";
    return "";
  };
  async function checkout(){
    if(unavailable.length){notify(language==="en"?"Remove unavailable products before placing the order.":"احذف المنتجات غير المتاحة قبل تأكيد الطلب.");return}
    if(minimumMissing){notify(language==="en"?"Review the minimum order quantity for each item.":"راجع أقل كمية للطلب لكل منتج.");return}
    if(!deliveryGovernorateId){notify(language==="en"?"Select your delivery governorate.":"اختر محافظة التوصيل.");return}
    if(!selectedFee?.configured){notify(language==="en"?"Delivery to the selected governorate is not available yet.":"التوصيل للمحافظة المختارة غير متاح حاليًا.");return}
    if(!deliveryArea.trim()||deliveryArea.trim().length<2||!deliveryAddress.trim()||deliveryAddress.trim().length<8){notify(language==="en"?"Enter a delivery area and full address.":"أدخل منطقة التوصيل والعنوان بالتفصيل.");return}
    if(!pricingReady){notify(language==="en"?"A farmer's pickup details are not ready yet. Review the notes below the fee breakdown.":"لم تكتمل تفاصيل الاستلام لدى أحد المزارعين. راجع الملاحظات أسفل تفصيل الرسوم.");return}
    if(await act({kind:"checkout",deliveryGovernorateId,deliveryArea,deliveryAddress},language==="en"?"Your order has been placed successfully.":"تم إنشاء طلبك بنجاح وإرساله إلى المزارعين."))onOrder();
  }
  return <Card title={label("سلة المشتريات")} sub={label("راجع الكميات قبل تأكيد الطلب.")}>
    {!items.length?<Empty icon="bag" text={label("السلة فارغة. ابدأ بإضافة المنتجات من السوق.")} action={label("تصفح السوق")} onClick={onBrowse}/>:<>
      <div className="db-cart-list">{items.map(item=>{
        const unit=PRODUCT_UNITS.find(option=>option.id===item.unit);
        const unitName=unit?(language==="en"?unit.en:unit.ar):item.unit;
        const step=10**-(unit?.precision??0);
        const isUnavailable=item.purchasable===false||item.quantity>item.stock||item.stock<=0;
        return <article className={`db-cart-row ${isUnavailable?"is-unavailable":""}`} key={item.id}>
          <ProductPhoto className="db-cart-image" src={item.image} alt={item.name} fallbackAlt={language==="en"?"Product photo unavailable":"صورة المنتج غير متاحة"}/>
          <div className="db-cart-info"><b>{item.name}</b><div className="db-cart-price"><span>{language==="en"?"Unit price":"سعر الوحدة"}</span><b><CartMoney value={item.price} language={language}/> / {unitName}</b></div><small>{language==="en"?`Available ${formatProductQuantity(item.stock,item.unit,language)}`:`المتاح ${formatProductQuantity(item.stock,item.unit,language)}`} {unitName} · {language==="en"?`Minimum order ${formatProductQuantity(item.minimumOrder,item.unit,language)}`:`الحد الأدنى ${formatProductQuantity(item.minimumOrder,item.unit,language)}`} {unitName}</small>{isUnavailable&&<small className="db-cart-unavailable" role="status">{language==="en"?"This listing is no longer available. Remove it to continue.":"المنتج لم يعد متاحًا. احذفه للمتابعة."}</small>}</div>
          <label className="db-cart-quantity">{language==="en"?"Selected quantity":"الكمية المختارة"}<span className="cart-quantity-control"><button type="button" aria-label={language==="en"?"Decrease quantity":"تقليل الكمية"} disabled={busy||item.quantity<=step} onClick={()=>void update(item,Number(Math.max(0,item.quantity-step).toFixed(unit?.precision??0)))}>−</button><input aria-label={language==="en"?"Selected quantity":"الكمية المختارة"} type="number" lang={language==="en"?"en-EG":"ar-EG"} min={step} step={step} max={item.stock} value={item.quantity} disabled={busy||item.purchasable===false||item.quantity>item.stock||item.stock<=0} onChange={event=>{const amount=Number(event.target.value);if(Number.isFinite(amount))void update(item,Number(Math.min(item.stock,Math.max(0,amount)).toFixed(unit?.precision??0)))}}/><button type="button" aria-label={language==="en"?"Increase quantity":"زيادة الكمية"} disabled={busy||item.quantity>=item.stock} onClick={()=>void update(item,Number(Math.min(item.stock,item.quantity+step).toFixed(unit?.precision??0)))}>+</button></span></label>
          <div className="db-cart-line-total"><small>{language==="en"?"Line total":"إجمالي المنتج"}</small><b><CartMoney value={lineSubtotal(item)} language={language}/></b></div>
          <button type="button" className="pm-danger-button" disabled={busy} onClick={()=>void update(item,0)}>{language==="en"?"Remove":"حذف"}</button>
        </article>;
      })}</div>
      <div className="form-stack cart-delivery-address">
        <label>{language==="en"?"Delivery governorate":"محافظة التوصيل"}<select required value={deliveryGovernorateId} onChange={event=>setDeliveryGovernorateId(event.target.value)}><option value="">{language==="en"?"Select governorate":"اختر المحافظة"}</option>{EGYPTIAN_GOVERNORATES.map(governorate=><option key={governorate.id} value={governorate.id}>{language==="en"?governorate.en:governorate.ar}</option>)}</select></label>
        <label>{language==="en"?"City or district":"المدينة أو المنطقة"}<input required maxLength={100} value={deliveryArea} onChange={event=>setDeliveryArea(event.target.value)} placeholder={language==="en"?"Town or district":"المدينة أو المنطقة"}/></label>
        <label>{language==="en"?"Delivery address":"عنوان التوصيل"}<textarea required minLength={8} maxLength={300} rows={3} value={deliveryAddress} onChange={event=>setDeliveryAddress(event.target.value)} placeholder={language==="en"?"Street, building, and delivery instructions":"الشارع ورقم المبنى وتعليمات التوصيل"}/></label>
      </div>
      <div className="cart-delivery-breakdown">
        <div className="cart-total"><span>{language==="en"?"Products subtotal":"إجمالي المنتجات"}</span><b><CartMoney value={total} language={language}/></b></div>
        {Array.from(farmerGroups,([farmerId,group])=>{
          return <div className="cart-delivery-leg" key={farmerId}><div><span>{group.name} · {language==="en"?"Farmer order delivery fee":"رسم توصيل طلب المزارع"}</span><small>{language==="en"?"Order subtotal":"إجمالي الطلب"}: {formatEgp(group.subtotal,language)} {language==="en"?"EGP":"جنيه"}</small></div><b>{group.fee!==null?<CartMoney value={group.fee} language={language}/>:language==="en"?"Not available":"غير متاح"}</b></div>;
        })}
        <div className="cart-total"><span>{language==="en"?"Total delivery fees":"إجمالي رسوم التوصيل"}</span><b>{pricingReady?<CartMoney value={deliveryFee} language={language}/>:language==="en"?"Complete setup":"أكمل الإعداد"}</b></div>
        <div className="cart-total final"><span>{language==="en"?"Final payable total":"الإجمالي النهائي المستحق"}</span><b>{pricingReady?<CartMoney value={finalTotal} language={language}/>:language==="en"?"Available after delivery setup":"متاح بعد إعداد التوصيل"}</b></div>
        {farmerGroups.size>1&&<p className="pickup-help">{language==="en"?"Each farmer order has its own delivery fee; all are included in the final total.":"يُحسب رسم توصيل منفصل لكل طلب مزارع، وتُجمع الرسوم في الإجمالي النهائي."}</p>}
      </div>
      {(!pricingReady)&&<div className="cart-pricing-notice" role="status">
        {deliveryGovernorateId&&!selectedFee?.configured&&<p>{language==="en"?"Delivery to the selected governorate is not available yet.":"التوصيل للمحافظة المختارة غير متاح حاليًا."}</p>}
        {!deliveryGovernorateId&&<p>{language==="en"?"Select a governorate to see its delivery fee.":"اختر المحافظة لعرض رسم التوصيل."}</p>}
        {Array.from(farmerGroups.values()).filter(group=>group.pickupStatus!=="approved").map((group,index)=><p key={`${group.name}-${index}`}>{unavailableSetup(group.pickupStatus)}</p>)}
      </div>}
      <button className="primary-wide" disabled={busy||minimumMissing||unavailable.length>0||!pricingReady||!deliveryGovernorateId||deliveryArea.trim().length<2||deliveryAddress.trim().length<8} onClick={()=>void checkout()}>{label("تأكيد الطلب")}</button>
      {unavailable.length>0&&<p className="pm-form-error" role="status">{language==="en"?"Remove unavailable or out-of-stock products before checkout.":"احذف المنتجات غير المتاحة أو النافدة قبل تأكيد الطلب."}</p>}
      {minimumMissing&&<p className="pm-form-error" role="status">{language==="en"?"Some items do not meet their minimum order quantity.":"بعض المنتجات أقل من الحد الأدنى للطلب."}</p>}
    </>}
  </Card>;
}

function DynamicProductDetails({product,state,busy,act,language,notify,expireSession,favorite,favoriteBusy,onToggleFavorite,onBack}:{product:MarketProduct;state:Farm;busy:boolean;act:Act;language:Language;notify:(message:string)=>void;expireSession:()=>void;favorite:boolean;favoriteBusy:boolean;onToggleFavorite:()=>void;onBack:()=>void}){
  const cartQuantity=(state.cartItems||[]).find(item=>item.id===product.id)?.quantity||0;
  const available=Math.max(0,product.stock-cartQuantity);
  const unit=PRODUCT_UNITS.find(option=>option.id===product.unit);
  const unitName=unit?(language==="en"?unit.en:unit.ar):product.unit;
  const condition=PRODUCT_CONDITIONS.find(option=>option.id===product.condition);
  const step=10**-(unit?.precision??0);
  const [quantity,setQuantity]=useState(product.minimumOrder);
  const safeQuantity=Math.min(available,Math.max(step,quantity));
  return <div className="db-product-details" dir={language==="ar"?"rtl":"ltr"}>
    <button className="back-market" onClick={onBack}>{language==="en"?"Back to marketplace":"العودة للسوق"}</button>
    <div className="db-product-layout"><ProductPhoto src={product.image} alt={product.name} fallbackAlt={language==="en"?"Product photo unavailable":"صورة المنتج غير متاحة"}/><section>
      <h2>{product.name}</h2><p>{product.description}</p><p>{product.ownerName}{product.location?` · ${product.location}`:""}</p>
      <p>{language==="en"?`${product.categoryEn} · ${product.subcategoryEn}`:`${product.categoryAr} · ${product.subcategoryAr}`}</p>
      <b>{formatEgp(product.price,language)} {language==="en"?"EGP":"جنيه"} / {unitName}</b>
      <p>{language==="en"?`Available: ${formatProductQuantity(available,product.unit,language)} ${unitName} · Minimum order: ${formatProductQuantity(product.minimumOrder,product.unit,language)} ${unitName}`:`الكمية المتاحة: ${formatProductQuantity(available,product.unit,language)} ${unitName} · أقل كمية للطلب: ${formatProductQuantity(product.minimumOrder,product.unit,language)} ${unitName}`}</p>
      {(product.brandVariety||condition||product.specifications)&&<p>{[product.brandVariety,condition?(language==="en"?condition.en:condition.ar):"",product.specifications].filter(Boolean).join(" · ")}</p>}
      <button type="button" aria-pressed={favorite} disabled={favoriteBusy} onClick={onToggleFavorite}>{favorite?(language==="en"?"Remove from favorites":"إزالة من المفضلة"):(language==="en"?"Add to favorites":"إضافة للمفضلة")}</button>
      <label>{language==="en"?"Quantity":"الكمية"}<input type="number" min={step} step={step} max={available} value={safeQuantity} disabled={busy||available<=0} onChange={event=>setQuantity(Number(event.target.value))}/></label>
      <button className="primary-wide" type="button" disabled={busy||safeQuantity<product.minimumOrder||safeQuantity>available} onClick={()=>void act({kind:"cart_product",productId:product.id,quantity:cartQuantity+safeQuantity},language==="en"?"Added to cart.":"أُضيف المنتج إلى السلة.")}>{language==="en"?"Add to cart":"إضافة إلى السلة"}</button>
    </section></div>
    <ProductReviewsSection sku={product.sku} language={language} notify={notify} expireSession={expireSession}/>
  </div>;
}

function FavoriteButton({productName,favorite,busy,language,onClick,className=""}:{productName:string;favorite:boolean;busy:boolean;language:Language;onClick:()=>void;className?:string}){
  const accessibleName=language==="en"?(favorite?`Remove ${productName} from favorites`:`Add ${productName} to favorites`):(favorite?`إزالة ${productName} من المفضلة`:`إضافة ${productName} إلى المفضلة`);
  return <button type="button" className={`favorite-button ${className}`} aria-label={accessibleName} aria-pressed={favorite} aria-busy={busy} title={accessibleName} disabled={busy} onClick={onClick}><Icon name="heart" size={19}/></button>;
}

function ProductDetails({i,state,expireSession,onBack,language}:{i:number;state:Farm;expireSession:()=>void;onBack:()=>void;language:Language}){
  const label=(value:string)=>translate(language,value);
  const products=language==="en"?englishProducts:goods;
  const fallbackFarmNames=language==="en"?englishFarms:farms;
  const farmNames=goods.map((_,index)=>state.productOwnerIds?.[index]?state.productFarmNames?.[index]||fallbackFarmNames[index]:fallbackFarmNames[index]);
  const locations=language==="en"?englishPlaces:places;
  return <div className="product-details">
    <button className="back-market" onClick={onBack}><Icon name="arrow" size={16}/> {label("العودة للسوق")}</button>
    <div className="product-details-grid">
      <div className="details-image"><img src={productImages[i]} alt={products[i]} onError={e=>{e.currentTarget.src=`/field/veg-${i}.webp`;}}/><span className="availability sold">{language==="en"?"Historical listing":"منتج من السجلات القديمة"}</span></div>
      <section className="details-info">
        <p className="details-farm"><Icon name="pin" size={16}/>{farmNames[i]} · {locations[i]}</p>
        <div className="details-title-row"><h2>{products[i]}</h2></div>
        <div className="details-price"><b>{num(state.price[i])}</b><span>{language==="en"?"EGP / kg":"جنيه / كغ"}</span></div>
        <p className="details-description">{productDescriptions[i][language]} {language==="en"?`From ${farmNames[i]} in ${locations[i]}.`:`من ${farmNames[i]} في ${locations[i]}.`}</p>
        <p className="legacy-listing-note" role="status">{language==="en"?"This is a historical listing and is not currently available for purchase.":"ده منتج من السجلات القديمة ومش متاح للبيع حاليًا."}</p>
      </section>
    </div>
    <ProductReviewsSection sku={i} language={language} notify={()=>{}} expireSession={expireSession}/>
  </div>;
}

function ReviewStars({rating,language}:{rating:number;language:Language}){
  const spoken=language==="en"?`${rating} out of 5 stars`:`${rating} من 5 نجوم`;
  return <span className="review-stars" role="img" aria-label={spoken}>{[1,2,3,4,5].map(star=><span key={star} className={star<=rating?"filled":""} aria-hidden="true">★</span>)}</span>;
}

function formatReviewDate(value:string,language:Language){
  const date=new Date(value);
  return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat(language==="en"?"en-EG":"ar-EG",{dateStyle:"medium",timeZone:"UTC"}).format(date);
}

function formatReviewCount(count:number,language:Language){
  const formatted=new Intl.NumberFormat(language==="en"?"en-EG":"ar-EG").format(count);
  if(language==="en")return `${formatted} ${count===1?"review":"reviews"}`;
  return `${formatted} ${count===1?"تقييم":"تقييمات"}`;
}

function ProductReviewsSection({sku,language,notify,expireSession}:{sku:number;language:Language;notify:(message:string)=>void;expireSession:()=>void}){
  const label=(value:string)=>translate(language,value);
  const [snapshot,setSnapshot]=useState<ProductReviewSnapshot|null>(null);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState("");
  const [reload,setReload]=useState(0);
  const [orderId,setOrderId]=useState<number|null>(null);
  const [rating,setRating]=useState(0);
  const [comment,setComment]=useState("");
  const [submitting,setSubmitting]=useState(false);
  const [submitError,setSubmitError]=useState("");
  const [success,setSuccess]=useState("");

  useEffect(()=>{
    let active=true;
    setLoading(true);
    setLoadError("");
    setSnapshot(null);
    setOrderId(null);
    setRating(0);
    setComment("");
    setSubmitError("");
    setSuccess("");
    void readProductReviews(sku).then(result=>{
      if(active){
        setSnapshot(result);
        setOrderId(result.eligibleOrders[0]?.id??null);
      }
    }).catch(error=>{
      if(!active)return;
      if(isSessionExpired(error))expireSession();
      else setLoadError(localizedApiError(error));
    }).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[sku,reload]);

  useEffect(()=>{
    if(!snapshot)return;
    if(!snapshot.eligibleOrders.some(order=>order.id===orderId))
      setOrderId(snapshot.eligibleOrders[0]?.id??null);
  },[snapshot,orderId]);

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!orderId||rating<1||rating>5)return;
    setSubmitting(true);
    setSubmitError("");
    setSuccess("");
    try{
      const updated=await submitProductReview({sku,orderId,rating,comment});
      setSnapshot(updated);
      setRating(0);
      setComment("");
      setSuccess(label("تم إرسال تقييمك."));
      notify(label("تم إرسال تقييمك."));
    }catch(error){
      if(isSessionExpired(error))expireSession();
      else setSubmitError(localizedApiError(error));
    }finally{setSubmitting(false)}
  }

  const reviewCount=snapshot?.reviewCount??0;
  return <section className="product-review-section" aria-labelledby="product-reviews-title">
    <header className="review-section-heading"><div><h2 id="product-reviews-title">{label("تقييمات العملاء")}</h2><p>{label("آراء العملاء الذين استلموا منتجاتهم.")}</p></div></header>
    {loading&&<p className="review-state" role="status">{label("جارٍ تحميل التقييمات...")}</p>}
    {loadError&&<div className="review-error" role="alert"><span>{loadError}</span><button type="button" onClick={()=>setReload(value=>value+1)}>{label("أعد المحاولة")}</button></div>}
    {!loading&&snapshot&&<>
      <div className="review-summary">
        <div className="review-score">
          {reviewCount>0?<><b>{num(snapshot.averageRating??0)}</b><ReviewStars rating={snapshot.averageRating??0} language={language}/><span>{formatReviewCount(reviewCount,language)}</span></>:<p>{label("لا توجد تقييمات لهذا المنتج بعد.")}</p>}
        </div>
        {reviewCount>0&&<div className="review-distribution" role="group" aria-label={label("توزيع التقييمات")}>{[5,4,3,2,1].map(star=>{
          const count=snapshot.distribution[star]??0;
          const width=reviewCount?count/reviewCount*100:0;
          return <div key={star}><span>{num(star)} ★</span><i><b style={{width:`${width}%`}}/></i><small>{num(count)}</small></div>;
        })}</div>}
      </div>
      {snapshot.eligibleOrders.length>0?<form className="review-form" onSubmit={submit}>
        <h3>{label("قيّم هذا المنتج")}</h3>
        <label className="review-form-label" htmlFor={`review-order-${sku}`}>{label("الطلب المستلم")}</label>
        <select id={`review-order-${sku}`} value={orderId??""} onChange={event=>setOrderId(Number(event.target.value)||null)} disabled={submitting}>
          {snapshot.eligibleOrders.map(order=><option key={order.id} value={order.id}>{label("الطلب")} #{num(order.id)}{order.deliveredAt?` · ${formatReviewDate(order.deliveredAt,language)}`:""}</option>)}
        </select>
        <fieldset className="review-rating" disabled={submitting}>
          <legend>{label("تقييمك من نجمة إلى خمس نجوم")}</legend>
          <div>{[1,2,3,4,5].map(value=><label key={value} className={rating>=value?"selected":""}>
            <input type="radio" name={`review-rating-${sku}`} value={value} checked={rating===value} onChange={()=>setRating(value)} aria-label={language==="en"?`${value} out of 5 stars`:`${value} من 5 نجوم`}/>
            <span aria-hidden="true">★</span>
          </label>)}</div>
        </fieldset>
        <label className="review-form-label" htmlFor={`review-comment-${sku}`}>{label("تعليق اختياري")}</label>
        <textarea id={`review-comment-${sku}`} value={comment} maxLength={1000} rows={4} disabled={submitting} onChange={event=>setComment(event.target.value)} placeholder={label("شارك تجربتك مع هذا المنتج...")}/>
        <div className="review-form-footer"><small>{num(comment.length)} / 1000</small><button type="submit" disabled={submitting||!orderId||rating<1}>{submitting?label("جارٍ إرسال التقييم..."):label("إرسال التقييم")}</button></div>
        {submitError&&<p className="review-error-message" role="alert">{submitError}</p>}
        {success&&<p className="review-success-message" role="status">{success}</p>}
      </form>:<p className="review-eligibility">{label("يمكنك إضافة تقييم بعد استلام هذا المنتج ضمن طلب مكتمل.")}</p>}
      <div className="review-list">
        <h3>{label("أحدث التقييمات")}</h3>
        {snapshot.reviews.length===0?<p className="review-state">{label("لا توجد تقييمات لهذا المنتج بعد.")}</p>:snapshot.reviews.map(review=><article key={review.id} className="review-item">
          <div className="review-item-heading"><span><b>{review.customerName}</b><small>{formatReviewDate(review.createdAt,language)} · {label("الطلب")} #{num(review.orderId)}</small></span><ReviewStars rating={review.rating} language={language}/></div>
          {review.comment&&<p>{review.comment}</p>}
        </article>)}
      </div>
    </>}
  </section>;
}

function CustomerReviewsPanel({expireSession,onOpenProduct}:{expireSession:()=>void;onOpenProduct:(sku:number)=>void}){
  const language=useContext(LanguageContext);
  const label=(value:string)=>translate(language,value);
  const [reviews,setReviews]=useState<ProductReview[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let active=true;
    setLoading(true);
    setError("");
    void readCustomerReviews().then(result=>{if(active)setReviews(result.reviews)}).catch(reason=>{
      if(!active)return;
      if(isSessionExpired(reason))expireSession();
      else setError(localizedApiError(reason));
    }).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[reload]);
  return <Card title="تقييماتي" sub="التقييمات التي أرسلتها للمنتجات التي استلمتها.">
    {loading?<p className="review-state" role="status">{label("جارٍ تحميل تقييماتك...")}</p>:error?<div className="review-error" role="alert"><span>{error}</span><button type="button" onClick={()=>setReload(value=>value+1)}>{label("أعد المحاولة")}</button></div>:reviews.length===0?<Empty icon="star" text={label("لم ترسل أي تقييم بعد.")}/>:<div className="review-list customer-review-list">{reviews.map(review=><article key={review.id} className="review-item">
      <div className="review-item-heading"><span><b>{review.productName}</b><small>{label("الطلب")} #{num(review.orderId)} · {formatReviewDate(review.createdAt,language)}</small></span><ReviewStars rating={review.rating} language={language}/></div>
      {review.comment&&<p>{review.comment}</p>}
      <button type="button" className="review-product-link" onClick={()=>onOpenProduct(review.productSku??0)}>{label("عرض المنتج")}</button>
    </article>)}</div>}
  </Card>;
}

function FarmerReviewsPanel({expireSession}:{expireSession:()=>void}){
  const language=useContext(LanguageContext);
  const label=(value:string)=>translate(language,value);
  const [snapshot,setSnapshot]=useState<FarmerReviewSnapshot|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let active=true;
    setLoading(true);
    setError("");
    void readFarmerReviews().then(result=>{if(active)setSnapshot(result)}).catch(reason=>{
      if(!active)return;
      if(isSessionExpired(reason))expireSession();
      else setError(localizedApiError(reason));
    }).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[reload]);
  return <Card title="تقييمات المنتجات" sub="آراء العملاء وتقييمات المنتجات المسندة إلى مزرعتك.">
    {loading?<p className="review-state" role="status">{label("جارٍ تحميل التقييمات...")}</p>:error?<div className="review-error" role="alert"><span>{error}</span><button type="button" onClick={()=>setReload(value=>value+1)}>{label("أعد المحاولة")}</button></div>:!snapshot?.products.length?<Empty icon="star" text={label("لا توجد منتجات مسندة إلى مزرعتك بعد.")}/>:<div className="farmer-review-grid">{snapshot.products.map(product=>{
      const productReviews=snapshot.reviews.filter(review=>review.productSku===product.productSku);
      return <article className="farmer-review-product" key={product.productSku}>
        <header><div><h3>{product.productName}</h3><span>{formatReviewCount(product.reviewCount,language)}</span></div>{product.averageRating===null?<small>{label("لا توجد تقييمات بعد.")}</small>:<span className="farmer-review-average"><b>{num(product.averageRating)}</b><ReviewStars rating={product.averageRating} language={language}/></span>}</header>
        {productReviews.length===0?<p className="review-state">{label("لا توجد تعليقات لهذا المنتج بعد.")}</p>:<div className="review-list">{productReviews.map(review=><article className="review-item" key={review.id}>
          <div className="review-item-heading"><span><b>{review.customerName}</b><small>{formatReviewDate(review.createdAt,language)} · {label("الطلب")} #{num(review.orderId)}</small></span><ReviewStars rating={review.rating} language={language}/></div>
          {review.comment&&<p>{review.comment}</p>}
        </article>)}</div>}
      </article>;
    })}</div>}
  </Card>;
}

function EditProduct({i,state,busy,act,close}:{i:number;state:Farm;busy:boolean;act:Act;close:()=>void}){const language=useContext(LanguageContext);const [stock,setStock]=useState(state.stock[i]),[price,setPrice]=useState(state.price[i]);return <><td><input className="inline-edit" type="number" min="0" value={stock} onChange={e=>setStock(+e.target.value)}/></td><td><input className="inline-edit" type="number" min=".1" step=".1" value={price} onChange={e=>setPrice(+e.target.value)}/></td><td><div className="row-actions"><button disabled={busy} onClick={async()=>{if(await act({kind:"edit",index:i,value:stock,price},language==="en"?"Changes saved.":"تم حفظ التعديل."))close()}}>{translate(language,"حفظ")}</button><button onClick={close}>{translate(language,"إلغاء")}</button></div></td></>}
function OrdersTable({state,limit,language,onReviewProduct,act,notify}:{state:Farm;limit?:number;language?:Language;onReviewProduct?:(sku:number|string)=>void;act?:Act;notify?:(message:string)=>void}){
  const contextLanguage=useContext(LanguageContext);
  const locale=language??contextLanguage;
  const rows=limit?state.orders.slice(0,limit):state.orders;
  const label=(value:string)=>translate(locale,value);
  const products=locale==="en"?englishProducts:goods;
  return <div className="data-table-wrap"><table className="data-table-pro"><thead><tr><th>{label("الطلب")}</th><th>{label("المنتجات")}</th><th>{label("القيمة")}</th><th>{label("الحالة")}</th>{onReviewProduct&&<><th>{label("مراجعة المنتجات")}</th><th>{label("السائق والتقييم")}</th></>}</tr></thead><tbody>{rows.map(o=><tr key={o.id}>
    <td>#{num(o.id)}</td>
    <td>{o.itemDetails?.length?o.itemDetails.map(item=>`${item.name} × ${formatProductQuantity(item.quantity,item.unit,locale)} ${localizedUnitName(item.unit,locale)}`).join(locale==="en"?", ":"، "):o.items.map((n,i)=>n?`${products[i]} × ${num(n)}`:"").filter(Boolean).join(locale==="en"?", ":"، ")}</td>
    <td><b>{formatEgp(o.total+(onReviewProduct?(o.deliveryFee||0):0),locale)} {label("جنيه")}</b>{onReviewProduct&&<small className="order-fee-note">{locale==="en"?`Items ${formatEgp(o.total,locale)} · Delivery ${formatEgp(o.deliveryFee||0,locale)}${governorateLabel(o.deliveryGovernorateId,locale)?` · ${governorateLabel(o.deliveryGovernorateId,locale)}`:""}`:`المنتجات ${formatEgp(o.total,locale)} · التوصيل ${formatEgp(o.deliveryFee||0,locale)}${governorateLabel(o.deliveryGovernorateId,locale)?` · ${governorateLabel(o.deliveryGovernorateId,locale)}`:""}`}</small>}</td>
    <td><span className={`pill ${o.step===deliveredStep?"ok":o.delayReason&&!o.delayResolvedAt?"delay":"warn"}`}>{o.delayReason&&!o.delayResolvedAt?`${locale==="en"?"Delayed":"متأخرة"} · ${o.delayReason}`:label(states[o.step])}</span></td>
    {onReviewProduct&&<><td>{o.step===deliveredStep?<div className="order-review-links">{o.itemDetails?.length?o.itemDetails.map(item=><button type="button" key={item.productId} onClick={()=>onReviewProduct(item.productId)}>{item.name}</button>):o.items.map((quantity,sku)=>quantity>0&&<button type="button" key={sku} onClick={()=>onReviewProduct(sku)}>{products[sku]}</button>)}</div>:<span className="pill warn">{label("بعد التسليم")}</span>}</td><td>{o.assignedDriverId?<><b>{o.assignedDriverName}</b><small className="driver-rating-summary">{o.driverReviewCount?`${num(o.driverAverageRating||0)} ★ · ${num(o.driverReviewCount)} ${locale==="en"?"reviews":"تقييم"}`:(locale==="en"?"No ratings yet":"لا توجد تقييمات بعد")}</small>{act&&notify&&<DriverReviewActions order={o} act={act} notify={notify} language={locale}/>}</>:<span>{locale==="en"?"Not assigned":"غير مسند"}</span>}</td></>}
  </tr>)}</tbody></table>{!rows.length&&<Empty icon="box" text="لا توجد طلبات بعد."/>}</div>;
}

function DriverReviewActions({order,act,notify,language}:{order:Order;act:Act;notify:(message:string)=>void;language:Language}){
  const [rating,setRating]=useState(5);
  const [comment,setComment]=useState("");
  const [reportReason,setReportReason]=useState("");
  if(order.step!==deliveredStep)return <small>{language==="en"?"Review available after delivery":"التقييم متاح بعد التسليم"}</small>;
  if(order.driverReviewId)return <div className="driver-review-controls">
    <small>{language==="en"?"Driver review submitted":"تم إرسال تقييم السائق"}</small>
    {order.driverReviewReportStatus?<small>{language==="en"?"Report submitted":"تم إرسال البلاغ"}</small>:<><textarea aria-label={language==="en"?"Report review":"الإبلاغ عن التقييم"} maxLength={500} value={reportReason} onChange={event=>setReportReason(event.target.value)} placeholder={language==="en"?"Report a concern about your review":"أدخل سبب الإبلاغ عن التقييم"}/><button type="button" disabled={reportReason.trim().length<3} onClick={async()=>{if(await act({kind:"report_driver_review",id:order.driverReviewId,reason:reportReason},language==="en"?"Review report submitted.":"تم إرسال بلاغ التقييم."))setReportReason("")}}>{language==="en"?"Report review":"الإبلاغ عن التقييم"}</button></>}
  </div>;
  return <div className="driver-review-controls">
    <select aria-label={language==="en"?"Driver rating":"تقييم السائق"} value={rating} onChange={event=>setRating(Number(event.target.value))}>{[5,4,3,2,1].map(value=><option key={value} value={value}>{value} ★</option>)}</select>
    <textarea aria-label={language==="en"?"Driver review comment":"تعليق تقييم السائق"} maxLength={500} value={comment} onChange={event=>setComment(event.target.value)} placeholder={language==="en"?"Optional comment":"تعليق اختياري"}/>
    <button type="button" onClick={async()=>{if(await act({kind:"review_driver",id:order.id,rating,comment},language==="en"?"Driver review saved.":"تم حفظ تقييم السائق."))notify(language==="en"?"Your review is linked to this completed delivery.":"تم ربط تقييمك بهذا التوصيل المكتمل.")}}>{language==="en"?"Rate driver":"تقييم السائق"}</button>
  </div>;
}
function AdminOrders({state,busy,act}:{state:Farm;busy:boolean;act:Act}){
  const language=useContext(LanguageContext);
  const label=(value:string)=>translate(language,value);
  const products=language==="en"?englishProducts:goods;
  const drivers=state.drivers||[];
  return <div className="data-table-wrap"><table className="data-table-pro"><thead><tr><th>{label("الطلب")}</th><th>{label("المنتجات")}</th><th>{label("القيمة")}</th><th>{label("الحالة")}</th><th>{label("السائق")}</th></tr></thead><tbody>{state.orders.map(order=><tr key={order.id}>
    <td>#{num(order.id)}</td>
    <td>{order.itemDetails?.length?order.itemDetails.map(item=>`${item.name} × ${formatProductQuantity(item.quantity,item.unit,language)} ${localizedUnitName(item.unit,language)}`).join(language==="en"?", ":"، "):order.items.map((n,i)=>n?`${products[i]} × ${num(n)}`:"").filter(Boolean).join(language==="en"?", ":"، ")}</td>
    <td><b>{formatEgp(order.total+(order.deliveryFee||0),language)} {label("جنيه")}</b><small className="order-fee-note">{language==="en"?`Items ${formatEgp(order.total,language)} · Delivery ${formatEgp(order.deliveryFee||0,language)} · ${governorateLabel(order.deliveryGovernorateId,language)||"—"}`:`المنتجات ${formatEgp(order.total,language)} · التوصيل ${formatEgp(order.deliveryFee||0,language)} · ${governorateLabel(order.deliveryGovernorateId,language)||"—"}`}</small></td>
    <td><span className={`pill ${order.step===deliveredStep?"ok":order.delayReason&&!order.delayResolvedAt?"delay":"warn"}`}>{order.delayReason&&!order.delayResolvedAt?`${language==="en"?"Delayed":"متأخرة"} · ${order.delayReason}`:label(states[order.step])}</span></td>
    <td>{order.step===0&&drivers.length?<select aria-label={`${label("إسناد سائق للطلب")} #${num(order.id)}`} disabled={busy} value={order.assignedDriverId||""} onChange={event=>{if(event.target.value)void act({kind:"assign_driver",id:order.id,driverId:event.target.value},label("تم إسناد الطلب للسائق."));}}><option value="" disabled>{label("اختر سائقًا")}</option>{drivers.map(driver=><option key={driver.id} value={driver.id}>{driver.name}{driver.online?` · ${language==="en"?"online":"متصل"}`:""}</option>)}</select>:order.assignedDriverId?<span>{order.assignedDriverName}</span>:<span className="pill warn">{label("غير مسند")}</span>}</td>
  </tr>)}</tbody></table>{!state.orders.length&&<Empty icon="box" text={label("لا توجد طلبات بعد.")}/>}</div>;
}
function TripClock({startedAt}:{startedAt?:string}){const language=useContext(LanguageContext);const [now,setNow]=useState(Date.now());useEffect(()=>{if(!startedAt)return;const t=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(t)},[startedAt]);if(!startedAt)return null;const mins=Math.max(0,Math.floor((now-new Date(startedAt).getTime())/60000));return <span className="trip-clock"><Icon name="time" size={15}/>{language==="en"?"Trip started":"بدأت الرحلة"} {new Date(startedAt).toLocaleTimeString(language==="en"?"en-EG":"ar-EG",{hour:"2-digit",minute:"2-digit"})} · {language==="en"?`${num(mins)} min elapsed`:`مضى ${num(mins)} د`}</span>}
function DeliveryAlert({order}:{order:Farm["orders"][number]}){const language=useContext(LanguageContext);if((!order.delayReason||order.delayResolvedAt)&&!order.incident)return null;return <div className="delivery-alerts">{order.delayReason&&!order.delayResolvedAt&&<div className="delivery-alert delay"><Icon name="time"/><span><b>{language==="en"?"Delivery delayed":"تأخير في الطريق"}</b><small>{order.delayReason}{order.delayMinutes?` · +${num(order.delayMinutes)} ${language==="en"?"min":"دقيقة"}`:""}{order.delayNote?` — ${order.delayNote}`:""}</small></span></div>}{order.incident&&<div className="delivery-alert incident"><Icon name="admin"/><span><b>{language==="en"?"Incident report":"بلاغ تشغيلي"}</b><small>{order.incident.type}{order.incident.note?` — ${order.incident.note}`:""}</small></span></div>}</div>}
function ActiveDelivery({order,state,busy,act,onMap,onDelay,onIncident}:{order:Farm["orders"][number];state:Farm;busy:boolean;act:Act;onMap:()=>void;onDelay:()=>void;onIncident:()=>void}){
  const language=useContext(LanguageContext);
  const labels=["قبول التوصيل","بدء الرحلة إلى المزرعة","وصلت إلى المزرعة","تم استلام الطلب","بدء التوصيل للعميل","وصلت إلى العميل","تم التسليم"];
  const actionLabels=language==="en"?["Accept delivery","Start trip to the farm","Arrived at the farm","Mark pickup complete","Start delivery to customer","Arrived at the customer","Mark as delivered"]:labels;
  const products=language==="en"?englishProducts:goods;
  const orderedItems=order.itemDetails?.length?order.itemDetails.map(item=>`${item.name} × ${formatProductQuantity(item.quantity,item.unit,language)} ${localizedUnitName(item.unit,language)}`).join(language==="en"?", ":"، "):order.items.map((n,i)=>n?products[i]:"").filter(Boolean).join(language==="en"?", ":"، ");
  return <div className="active-delivery">
    <div className="delivery-title"><span><Icon name="truck"/></span><div><small>{language==="en"?"Order":"طلب"} #{num(order.id)}</small><h3>{order.delayReason&&!order.delayResolvedAt?(language==="en"?"Delivery delayed":"تأخير في الطريق"):translate(language,states[order.step])}</h3><p>{orderedItems}</p></div><button className="map-open-small" onClick={onMap}><Icon name="pin" size={16}/> {translate(language,"الخريطة")}</button></div>
    <div className="assigned-delivery-details">
      <p><b>{language==="en"?"Pickup":"الاستلام"}:</b> {order.pickupAddress||order.pickupArea||"—"}</p>
      <p><b>{language==="en"?"Customer address":"عنوان العميل"}:</b> {order.deliveryAddress||"—"}</p>
      <p><b>{language==="en"?"Delivery fee":"رسوم التوصيل"}:</b> {formatEgp(order.deliveryFee||0,language)} {language==="en"?"EGP":"جنيه"}{order.deliveryGovernorateId?` · ${governorateLabel(order.deliveryGovernorateId,language)}`:""}</p>
    </div>
    <TripClock startedAt={order.tripStartedAt}/>
    {order.etaMinutes!==undefined&&order.step>1&&order.step<deliveredStep&&<div className="eta-box"><span>{translate(language,"وقت الوصول المتوقع")}</span><b>{order.etaMinutes?`${num(order.etaMinutes)} ${language==="en"?"min":"دقيقة"}`:translate(language,"تم الوصول")}</b></div>}
    <div className="delivery-progress">{states.map((st,i)=><div key={st} className={i<=order.step?"done":""}><i/><span>{translate(language,st)}</span></div>)}</div>
    <DeliveryAlert order={order}/>
    {order.step<deliveredStep&&<><button className="primary-wide trip-primary" disabled={busy||!state.vehicle} onClick={()=>act({kind:"advance",id:order.id},language==="en"?`Delivery updated: ${actionLabels[order.step]}.`:`تم تحديث الرحلة: ${labels[order.step]}.`)}>{actionLabels[order.step]}</button><div className="trip-secondary-actions"><button className="delay-btn" onClick={onDelay}><Icon name="time" size={16}/> {language==="en"?"Report a delay":"الإبلاغ عن تأخير"}</button><button className="incident-btn" onClick={onIncident}><Icon name="admin" size={16}/> {language==="en"?"Report an issue":"الإبلاغ عن مشكلة"}</button></div></>}
  </div>;
}
function MapPreview({onOpen}:{onOpen:()=>void}){const language=useContext(LanguageContext);return <div className="map-preview-mini"><p>{language==="en"?"Live GPS tracking is not available in this demo. Assigned pickup and delivery addresses are shown in the delivery details.":"تتبع GPS المباشر غير متاح في هذا العرض. تظهر عناوين الاستلام والتسليم بعد إسناد الطلب."}</p><button onClick={onOpen}><Icon name="pin" size={16}/> {language==="en"?"Open delivery details":"فتح تفاصيل التوصيل"}</button></div>}
function DriverMap({order}:{order?:Farm["orders"][number]}){
  const language=useContext(LanguageContext);
  return <Card title="تفاصيل مواقع التوصيل" sub="تعرض هذه الصفحة العناوين المسجلة، ولا توفر تتبع GPS مباشر.">
    {order?<div className="delivery-location-panel">
      <p><b>{language==="en"?"Pickup area":"منطقة الاستلام"}:</b> {order.pickupArea||"—"}</p>
      <p><b>{language==="en"?"Pickup address":"عنوان الاستلام"}:</b> {order.pickupAddress||"—"}</p>
      <p><b>{language==="en"?"Customer area":"منطقة العميل"}:</b> {order.deliveryArea||"—"}</p>
      <p><b>{language==="en"?"Customer address":"عنوان العميل"}:</b> {order.deliveryAddress||"—"}</p>
      <p className="pickup-help">{language==="en"?"Map navigation and live driver location are not implemented.":"لم يتم تنفيذ الملاحة على الخريطة أو تحديد موقع السائق المباشر."}</p>
    </div>:<Empty icon="pin" text="لا توجد تفاصيل توصيل مسندة إليك."/>}
  </Card>;
}
function DriverActionModal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){const language=useContext(LanguageContext);return <div className="driver-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><section className="driver-modal" role="dialog" aria-modal="true"><header><h2>{translate(language,title)}</h2><button onClick={close} aria-label={language==="en"?"Close":"إغلاق"}>×</button></header><div className="form-stack">{children}</div></section></div>}

function DriverRatingsPanel({ratings,language}:{ratings:Farm["driverRatings"];language:Language}){
  const reviews=ratings?.reviews||[];
  return <Card title={language==="en"?"Customer ratings":"تقييمات العملاء"} sub={language==="en"?"Ratings and comments customers submitted for your completed deliveries.":"التقييمات والتعليقات التي أرسلها العملاء عن توصيلاتك المكتملة."}>
    <div className="driver-rating-overview"><div className="driver-rating-score"><small>{language==="en"?"Average rating":"متوسط التقييم"}</small><div><b>{ratings?.averageRating===null||ratings?.averageRating===undefined?"—":num(ratings.averageRating)}</b>{ratings?.averageRating!==null&&ratings?.averageRating!==undefined&&<ReviewStars rating={ratings.averageRating} language={language}/>}</div></div><span>{formatReviewCount(ratings?.reviewCount??0,language)}</span></div>
    {!reviews.length?<Empty icon="star" text={language==="en"?"No customer ratings have been submitted yet.":"لم يرسل العملاء تقييمات لك بعد."}/>:<div className="review-list driver-rating-list">{reviews.map(review=><article key={review.id} className="review-item">
      <div className="review-item-heading"><span><b>{review.customerName}</b><small>{language==="en"?"Order":"الطلب"} #{num(review.orderId)} · {formatReviewDate(review.createdAt,language)}</small></span><ReviewStars rating={review.rating} language={language}/></div>
      {review.comment&&<p>{review.comment}</p>}
    </article>)}</div>}
  </Card>;
}

function DriverJobs({open,products,openAssigned,language}:{open:Order[];products:string[];openAssigned:()=>void;language:Language}){
  if(!open.length)return <Empty icon="check" text="لا توجد طلبات توصيل مسندة إليك حاليًا."/>;
  return <div className="delivery-jobs">
    {open.map(order=><article key={order.id}>
      <span className="job-icon"><Icon name="truck"/></span>
      <div><small>{language==="en"?"Assigned order":"طلب مسند"} #{num(order.id)}</small><b>{order.itemDetails?.length?order.itemDetails.map(item=>`${item.name} × ${formatProductQuantity(item.quantity,item.unit,language)} ${localizedUnitName(item.unit,language)}`).join(language==="en"?", ":"، "):order.items.map((n,i)=>n?products[i]:"").filter(Boolean).join(language==="en"?", ":"، ")}</b><p>{translate(language,"مركز تجميع المزرعة ← عنوان العميل")}</p></div>
      <span className={`pill ${order.delayReason&&!order.delayResolvedAt?"delay":"warn"}`}>{order.delayReason&&!order.delayResolvedAt?`${language==="en"?"Delayed":"متأخرة"} · ${order.delayReason}`:translate(language,states[order.step])}</span>
      <button onClick={openAssigned}>{translate(language,"فتح")}</button>
    </article>)}
  </div>;
}

function DriverOpportunities({deliveries,busy,act,language,onOpenJobs}:{deliveries:Farm["availableDeliveries"];busy:boolean;act:Act;language:Language;onOpenJobs?:()=>void}){
  const items=deliveries||[];
  return !items.length?<Empty icon="truck" text={language==="en"?"No eligible delivery opportunities are available right now.":"لا توجد فرص توصيل متاحة حاليًا."}/>:<div className="delivery-jobs">
    {items.map(order=><article className="opportunity-card" key={order.id}>
      <span className="job-icon"><Icon name="truck"/></span>
      <div className="opportunity-details">
        <div className="opportunity-heading"><small>{language==="en"?"Delivery opportunity":"فرصة توصيل"} #{num(order.id)} · {order.farmerName}</small><span className="pill ok">{language==="en"?"Available":"متاحة"}</span></div>
        <b>{order.itemDetails?.map(item=>`${item.name} × ${formatProductQuantity(item.quantity,item.unit,language)} ${localizedUnitName(item.unit,language)}`).join(language==="en"?", ":"، ")}</b>
        <p>{language==="en"?"Pickup":"الاستلام"}: {order.pickupArea||"—"} · {language==="en"?"Delivery area":"منطقة التسليم"}: {order.deliveryArea||"—"}</p>
        <p>{language==="en"?"Delivery governorate":"محافظة التوصيل"}: {governorateLabel(order.deliveryGovernorateId,language)||"—"}</p>
      </div>
      <strong className="delivery-fee">{formatEgp(order.deliveryFee||0,language)} {language==="en"?"EGP":"جنيه"}</strong>
      <div className="row-actions">
        <button type="button" disabled={busy} onClick={()=>void act({kind:"accept_delivery",id:order.id},language==="en"?"Delivery accepted. The customer address is now available.":"تم قبول التوصيل. أصبح عنوان العميل متاحًا لك.")}>{language==="en"?"Accept":"قبول"}</button>
        <button type="button" disabled={busy} onClick={()=>void act({kind:"decline_delivery",id:order.id},language==="en"?"Delivery opportunity declined.":"تم رفض فرصة التوصيل.")}>{language==="en"?"Decline":"رفض"}</button>
        {onOpenJobs&&<button type="button" onClick={onOpenJobs}>{language==="en"?"View all":"عرض الكل"}</button>}
      </div>
    </article>)}
  </div>;
}

function VehicleSummary({state}:{state:Farm}){
  const language=useContext(LanguageContext);
  const vehicle=translate(language,state.vehicle?.trim()||"غير مسجلة");
  const registered=Boolean(state.vehicle?.trim());
  return <div className="vehicle-summary">
    <span className="vehicle-icon"><Icon name="truck" size={27}/></span>
    <div>
      <small>{translate(language,"المركبة المسجلة")}</small>
      <h3>{vehicle}</h3>
      <p>{translate(language,registered?"جاهزة لاستلام طلبات التوصيل":"أضف بيانات المركبة قبل بدء الرحلات")}</p>
    </div>
    <span className={`pill ${registered?"ok":"warn"}`}>{translate(language,registered?"جاهزة":"غير مكتملة")}</span>
  </div>;
}

function VehicleForm({state,busy,act}:{state:Farm;busy:boolean;act:Act}){
  const language=useContext(LanguageContext);
  const [vehicle,setVehicle]=useState(state.vehicle||"مركبة مبردة");
  const vehicles=["مركبة مبردة","شاحنة خفيفة","شاحنة متوسطة"];
  return <div className="dash-grid two">
    <Card title="بيانات المركبة" sub="اختر نوع المركبة لتصبح مؤهلًا لقبول فرص التوصيل.">
      <div className="form-stack">
        <label>{language==="en"?"Vehicle type":"نوع المركبة"}<select value={language==="en"?translate(language,vehicle):vehicle} onChange={event=>setVehicle(language==="en"?vehicles.find(option=>translate(language,option)===event.target.value)||vehicle:event.target.value)}>{vehicles.map(option=><option key={option}>{option}</option>)}</select></label>
        <p className="pickup-help">{language==="en"?"This student-project demo stores only the vehicle category. Plate, insurance, and inspection data are not collected.":"يحفظ العرض الطلابي نوع المركبة فقط، ولا يجمع بيانات اللوحة أو التأمين أو الفحص."}</p>
        <button className="primary-wide" disabled={busy} onClick={()=>void act({kind:"vehicle",vehicle},language==="en"?"Vehicle type saved.":"تم حفظ نوع المركبة.")}>{translate(language,"حفظ التغييرات")}</button>
      </div>
    </Card>
    <Card title="حالة المركبة"><VehicleSummary state={state}/></Card>
  </div>;
}
function Tracking({state,language}:{state:Farm;language?:Language}){
  const contextLanguage=useContext(LanguageContext);
  const locale=language??contextLanguage;
  const o=state.orders[0];
  const label=(value:string)=>translate(locale,value);
  return <Card title={label("تتبع التوصيل")} sub={label("آخر طلب لديك.")}>{o?<><DeliveryAlert order={o}/><div className="tracking-grid"><div className="tracking-route">{states.map((st,i)=><div key={st} className={i<=o.step?"done":""}><i/><span><b>{label(st)}</b><small>{i===o.step?(o.delayReason&&!o.delayResolvedAt?`${locale==="en"?"Delayed":"تأخير"}: ${o.delayReason}`:locale==="en"?"Current status":"الحالة الحالية"):""}</small></span></div>)}</div><div className="tracking-status-card">
    {o.assignedDriverId?<><h3>{locale==="en"?"Your driver":"السائق المعيّن"}: {o.assignedDriverName}</h3><p>{o.driverReviewCount?`${num(o.driverAverageRating||0)} ★ · ${num(o.driverReviewCount)} ${locale==="en"?"reviews":"تقييم"}`:(locale==="en"?"No driver ratings yet":"لا توجد تقييمات للسائق بعد")}</p></>:<p>{locale==="en"?"A driver has not been assigned yet.":"لم يتم إسناد سائق بعد."}</p>}
    <p>{locale==="en"?"Delivery fee":"رسوم التوصيل"}: {formatEgp(o.deliveryFee||0,locale)} {locale==="en"?"EGP":"جنيه"}</p>
    <p>{locale==="en"?"Current delivery status is updated by the assigned driver. Live GPS tracking is not available.":"يحدّث السائق المعيّن حالة التوصيل. تتبع GPS المباشر غير متاح."}</p>
  </div></div></>:<Empty icon="truck" text={locale==="en"?"There is no order to track.":"لا يوجد طلب لتتبعه."}/>}</Card>;
}
function AdminDeliveryIssues({state}:{state:Farm}){
  const language=useContext(LanguageContext);
  const rows=state.orders.filter(o=>o.delayReason||o.incident);
  return rows.length?<div className="issue-list">{rows.map(o=><article key={o.id}><span className={o.incident?"issue-icon incident":"issue-icon"}><Icon name={o.incident?"admin":"time"}/></span><div><b>{language==="en"?"Order":"طلب"} #{num(o.id)}</b><small>{o.delayReason?`${language==="en"?"Delay":"تأخير"}${o.delayResolvedAt?language==="en"?" (resolved)":" (تم تجاوزه)":""}: ${translate(language,o.delayReason)}${o.delayMinutes?` (+${num(o.delayMinutes)} ${language==="en"?"min":"د"})`:""}`:`${language==="en"?"Incident":"بلاغ"}: ${translate(language,o.incident?.type||"")}`}</small>{(o.delayNote||o.incident?.note)&&<p>{o.delayNote||o.incident?.note}</p>}</div><em>{translate(language,states[o.step])}</em></article>)}</div>:<Empty icon="check" text="لا توجد تأخيرات أو بلاغات تشغيلية حاليًا."/>;
}

function ComplaintsPanel({user,complaints,createComplaint,notify}:{user:AppUser;complaints:Complaint[];createComplaint:(input:NewComplaint)=>Promise<boolean>;notify:(m:string)=>void}){
  const language=useContext(LanguageContext);
  const label=(value:string)=>translate(language,value);
  const categories=["عام","طلب","المنتجات","التوصيل","الحساب"];
  const priorities:Complaint["priority"][]=["عادية","مرتفعة","عاجلة"];
  const mine=complaints.filter(c=>c.userId===user.id);
  const [subject,setSubject]=useState(""),[message,setMessage]=useState(""),[category,setCategory]=useState("عام"),[priority,setPriority]=useState<Complaint["priority"]>("عادية");
  const send=async()=>{
    if(!subject.trim()||!message.trim()){notify(language==="en"?"Complete the complaint subject and details.":"أكمل عنوان الشكوى والتفاصيل.");return}
    if(await createComplaint({subject,message,category,priority})){
      setSubject("");setMessage("");
      notify(language==="en"?"Your complaint was sent to the support team.":"تم إرسال الشكوى إلى الإدارة.");
    }
  };
  return <div className="dash-grid complaints-layout">
    <Card title="إرسال شكوى أو طلب دعم" sub="ستظهر الحالة هنا ويمكن للإدارة متابعتها.">
      <div className="form-stack">
        <label>{label("التصنيف")}<select value={label(category)} onChange={e=>setCategory(categories.find(value=>label(value)===e.target.value)||category)}>{categories.map(value=><option key={value}>{label(value)}</option>)}</select></label>
        <label>{label("الأولوية")}<select value={label(priority)} onChange={e=>setPriority(priorities.find(value=>label(value)===e.target.value)||priority)}>{priorities.map(value=><option key={value}>{label(value)}</option>)}</select></label>
        <label>{label("عنوان الشكوى")}<input value={subject} onChange={e=>setSubject(e.target.value)} placeholder={language==="en"?"Enter a clear subject":"اكتب عنوانًا واضحًا"}/></label>
        <label>{label("التفاصيل")}<textarea rows={5} value={message} onChange={e=>setMessage(e.target.value)} placeholder={language==="en"?"Describe the issue or request...":"اشرح المشكلة أو الطلب..."}/></label>
        <button className="primary-wide" onClick={send}>{label("إرسال إلى الدعم")}</button>
      </div>
    </Card>
    <Card title="شكاواي السابقة">
      {mine.length?<div className="complaint-list">{mine.map(c=><article key={c.id}><div><span className={`pill ${c.status==="تم الحل"?"ok":"warn"}`}>{label(c.status)}</span><small>{new Date(c.createdAt).toLocaleDateString(language==="en"?"en-EG":"ar-EG")}</small></div><h3>{c.subject}</h3><p>{c.message}</p><footer>{label(c.category)} · {label(c.priority)}</footer></article>)}</div>:<Empty icon="admin" text="لم ترسل أي شكوى بعد."/>}
    </Card>
  </div>;
}
function AdminComplaints({complaints,updateComplaint,notify}:{complaints:Complaint[];updateComplaint:(id:string,status:Complaint["status"])=>Promise<boolean>;notify:(m:string)=>void}){
  const language=useContext(LanguageContext);
  const label=(value:string)=>translate(language,value);
  const update=async(id:string,status:Complaint["status"])=>{if(await updateComplaint(id,status))notify(language==="en"?"Complaint status updated.":"تم تحديث حالة الشكوى.")};
  return <Card title="مركز الشكاوى والدعم" sub="كل الشكاوى الواردة من المزارعين والعملاء والسائقين."><div className="complaint-admin-list">{complaints.map(c=><article key={c.id}><header><div><b>{c.subject}</b><small>{c.userName} · {label(c.role==="farmer"?"مزارع":c.role==="customer"?"عميل":"سائق")} · {label(c.category)}</small></div><span className={`pill ${c.status==="تم الحل"?"ok":"warn"}`}>{label(c.status)}</span></header><p>{c.message}</p><footer><span>{label(c.priority)} · {new Date(c.createdAt).toLocaleDateString(language==="en"?"en-EG":"ar-EG")}</span><div><button onClick={()=>update(c.id,"قيد المراجعة")}>{label("قيد المراجعة")}</button><button className="resolve" onClick={()=>update(c.id,"تم الحل")}>{label("تم الحل")}</button></div></footer></article>)}</div></Card>;
}

function Reports({state,complaints,notify}:{state:Farm;complaints:Complaint[];notify:(m:string)=>void}){
  const language=useContext(LanguageContext);
  const label=(value:string)=>translate(language,value);
  const exportInventory=()=>downloadCsv("agrismart-inventory.csv",inventoryCsvRows(state.catalog||[],language));
  const exportOrders=()=>downloadCsv("agrismart-orders.csv",orderCsvRows(state.orders,language));
  const exportComplaints=()=>downloadCsv("agrismart-complaints.csv",[language==="en"?["ID","User","Role","Category","Priority","Status","Subject","Date"]:["الرقم","المستخدم","الدور","التصنيف","الأولوية","الحالة","العنوان","التاريخ"],...complaints.map(c=>[c.id,c.userName,label(c.role==="farmer"?"مزارع":c.role==="customer"?"عميل":"سائق"),label(c.category),label(c.priority),label(c.status),c.subject,c.createdAt])]);
  const exportDeliveries=()=>downloadCsv("agrismart-deliveries.csv",[language==="en"?["Order","Status","Trip started","ETA","Delay reason","Delay minutes","Delay status","Incident"]:["رقم الطلب","الحالة","وقت بدء الرحلة","ETA","سبب التأخير","دقائق التأخير","حالة التأخير","البلاغ"],...state.orders.map(o=>[o.id,label(states[o.step]),o.tripStartedAt||"",o.etaMinutes??"",o.delayReason||"",o.delayMinutes??"",o.delayReason?label(o.delayResolvedAt?"تم تجاوزه":"نشط"):"",o.incident?.type||""])]);
  const exportIncidents=()=>downloadCsv("agrismart-incidents.csv",[language==="en"?["Order","Incident type","Details","Date"]:["رقم الطلب","نوع البلاغ","التفاصيل","التاريخ"],...state.orders.filter(o=>o.incident).map(o=>[o.id,o.incident!.type,o.incident!.note||"",o.incident!.createdAt])]);
  const reportCards=[
    ["bag","تقرير الطلبات","الحالة، القيمة، المنتجات",exportOrders,"تم تنزيل تقرير الطلبات CSV."],
    ["box","تقرير المخزون","المنتج، المخزون، السعر",exportInventory,"تم تنزيل تقرير المخزون CSV."],
    ["admin","تقرير الشكاوى","الحالة والأولوية والتصنيف",exportComplaints,"تم تنزيل تقرير الشكاوى CSV."],
    ["truck","تقرير التوصيلات","الحالة وETA والتأخيرات",exportDeliveries,"تم تنزيل تقرير التوصيلات CSV."],
    ["time","البلاغات التشغيلية","الحوادث والمشكلات",exportIncidents,"تم تنزيل تقرير البلاغات CSV."],
  ] as const;
  return <>
    <div className="report-cards report-five">{reportCards.map(([icon,title,sub,exportReport,message])=><button key={title} onClick={()=>{exportReport();notify(language==="en"?`${label(title)} downloaded as CSV.`:message)}}><Icon name={icon}/><span><b>{label(title)}</b><small>{label(sub)}</small></span><em>CSV ↓</em></button>)}</div>
    <div className="dash-grid two"><Card title="ملخص التقرير"><div className="report-summary"><span><small>{language==="en"?"Orders":"إجمالي الطلبات"}</small><b>{num(state.orders.length)}</b></span><span><small>{language==="en"?"Product subtotal (EGP)":"إجمالي المنتجات قبل التوصيل (جنيه)"}</small><b>{formatEgp(adminOrderTotals(state.orders).productSubtotal,language)} {language==="en"?"EGP":"جنيه"}</b></span><span><small>{language==="en"?"Recorded delivery fees (EGP)":"رسوم التوصيل المسجلة (جنيه)"}</small><b>{formatEgp(adminOrderTotals(state.orders).deliveryFees,language)} {language==="en"?"EGP":"جنيه"}</b></span><span><small>{language==="en"?"Customer order total (EGP)":"إجمالي طلبات العملاء (جنيه)"}</small><b>{formatEgp(adminOrderTotals(state.orders).customerTotal,language)} {language==="en"?"EGP":"جنيه"}</b></span><span><small>{label("التوصيلات المتأخرة")}</small><b>{num(state.orders.filter(o=>o.delayReason&&!o.delayResolvedAt&&o.step<deliveredStep).length)}</b></span><span><small>{label("البلاغات التشغيلية")}</small><b>{num(state.orders.filter(o=>o.incident).length)}</b></span></div></Card><Card title="تنسيق التصدير"><p className="report-note">{label("ملفات CSV تحفظ بترميز UTF-8 مع BOM حتى تظهر العربية بشكل صحيح في Excel وPower BI.")}</p></Card></div>
  </>;
}

function downloadCsv(filename:string,rows:(string|number)[][]){const csv="\ufeff"+rows.map(r=>r.map(v=>`"${String(v).replaceAll('"','""')}"`).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function LineChart({values,orange=false,labels}:{values:number[];orange?:boolean;labels?:string[]}){const language=useContext(LanguageContext);const series=values.length?values:[0,0];const max=Math.max(...series),min=Math.min(...series),points=series.map((v,i)=>`${10+i*(180/(series.length-1))},${92-((v-min)/(max-min||1))*70}`).join(" ");const axis=labels?.length?[labels[0],labels[Math.floor((labels.length-1)/2)],labels[labels.length-1]]:[language==="en"?"January":"يناير",language==="en"?"June":"يونيو",language==="en"?"December":"ديسمبر"];return <div className={`svg-chart ${orange?"orange":""}`}><svg viewBox="0 0 200 110" role="img" aria-label={language==="en"?"Trend chart":"مخطط اتجاه"}><path d="M10 92H195M10 60H195M10 28H195" className="gridline"/><polyline points={points} className="line"/><polygon points={`${points} 190,100 10,100`} className="area"/>{series.map((v,i)=>{const [x,y]=points.split(" ")[i].split(",");return <circle key={i} cx={x} cy={y} r="2.5" className="dot"/>})}</svg><div className="chart-axis"><span>{axis[0]}</span><span>{axis[1]}</span><span>{axis[2]}</span></div></div>}
function BarChart({labels,values}:{labels:string[];values:number[]}){const language=useContext(LanguageContext);const max=Math.max(...values,1);return <div className="bar-chart-pro">{labels.map((l,i)=><div key={l}><span>{language==="en"?translate(language,l):l}</span><i><b style={{width:`${(values[i]/max)*100}%`}}/></i><strong>{num(values[i])}</strong></div>)}</div>}
function Donut({values,labels}:{values:number[];labels:string[]}){const language=useContext(LanguageContext);const total=values.reduce((a,b)=>a+b,0)||1,pct=Math.round(values[0]/total*100);return <div className="donut-wrap"><div className="donut" style={{background:`conic-gradient(var(--accent) 0 ${pct}%, #dfe9d9 ${pct}% 100%)`}}><span><b>{num(pct)}{language==="en"?"%":"٪"}</b><small>{translate(language,labels[0])}</small></span></div><div>{labels.map((l,i)=><p key={l}><i className={i===0?"a":"b"}/><span>{translate(language,l)}</span><b>{num(values[i])}</b></p>)}</div></div>}
function Empty({icon,text,action,onClick}:{icon:string;text:string;action?:string;onClick?:()=>void}){const language=useContext(LanguageContext);return <div className="empty-pro"><span><Icon name={icon} size={26}/></span><p>{translate(language,text)}</p>{action&&<button onClick={onClick}>{translate(language,action)}</button>}</div>}

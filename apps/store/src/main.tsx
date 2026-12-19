import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ApiError,dateWib,ensureSession,messages,productImage,request,rupiah,statuses,timeWib} from './api';
import type {Order,Product,Summary} from './api';
import {Dropdown} from './Dropdown';
import {animateHero,animateReveals,gsap,initMotion,lockScroll,reducedMotion,ScrollTrigger} from './motion';
import './styles.css';

type Cart=Record<string,number>;
type Attempt={key:string; items:{sku:string;quantity:number}[]};
type IconName='cart'|'arrow'|'plus'|'minus'|'close'|'check'|'time'|'box'|'copy'|'back'|'headset'|'expand'|'keyboard'|'mouse'|'grid';
function Icon({name,size=20}:{name:IconName;size?:number}) {
  const paths:Record<IconName,string>={
    expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    keyboard:'M2 5h20v14H2zM6 9h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M6 12h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M8 15h8',
    mouse:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0ZM12 6v4',
    cart:'M3 4h2l2 11h11l3-8H6m2 13h.01m9 0h.01',arrow:'M4 12h15m-6-6 6 6-6 6',
    plus:'M12 5v14M5 12h14',minus:'M5 12h14',close:'m6 6 12 12M18 6 6 18',check:'m5 12 4 4L19 6',
    time:'M12 7v6l3 2m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0',box:'M4 8l8-4 8 4v8l-8 4-8-4Zm0 0 8 4 8-4m-8 4v8',
    copy:'M9 9h11v11H9zm6-3V4H4v11h2',back:'M20 12H5m6 6-6-6 6-6',headset:'M4 14v-2a8 8 0 0 1 16 0v2m-16-1h4v7H4zm12 0h4v7h-4z'
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
function stored<T,>(key:string, fallback:T):T {
  try {return JSON.parse(localStorage.getItem(key) ?? 'null') as T ?? fallback;} catch {return fallback;}
}
function Brand(){return <a className="brand" href="/"><svg width="30" height="28" viewBox="0 0 32 30" aria-hidden="true"><path d="M12 16 8 3M17 16l8-10" fill="none" stroke="#E4521B" strokeWidth="4.5" strokeLinecap="round"/><path d="M5 18c0-2 2-4 4-4h15a4 4 0 0 1 4 4v4a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5Z" fill="currentColor"/><circle cx="12" cy="20" r="1.2" fill="#EFEADF"/><circle cx="21" cy="20" r="1.2" fill="#EFEADF"/></svg><span>RabbitLab</span></a>;}
function SplitHeading({as='h2',text,className,id,mode='scroll'}:{as?:'h1'|'h2';text:string;className?:string;id?:string;mode?:'load'|'scroll'}){
  const ref=useRef<HTMLHeadingElement>(null);
  const words=text.split(' ');
  useLayoutEffect(()=>{
    if(reducedMotion()||!ref.current)return;
    const targets=ref.current.querySelectorAll<HTMLElement>('[data-word]');
    if(!targets.length)return;
    const tween=mode==='load'
      ? gsap.from(targets,{yPercent:110,opacity:0,duration:.75,ease:'power3.out',stagger:.045,delay:.05})
      : gsap.from(targets,{yPercent:110,opacity:0,duration:.65,ease:'power3.out',stagger:.04,scrollTrigger:{trigger:ref.current,start:'top 86%',once:true}});
    return ()=>{tween.scrollTrigger?.kill();tween.kill();gsap.set(targets,{clearProps:'transform,opacity'});};
  },[text,mode]);
  const content=<>
    <span className="sr-only">{text}</span>
    <span aria-hidden="true">{words.map((word,i)=><React.Fragment key={i}><span className="word-mask"><span data-word className="word">{word}</span></span>{i<words.length-1?' ':''}</React.Fragment>)}</span>
  </>;
  return as==='h1'?<h1 ref={ref} id={id} className={className}>{content}</h1>:<h2 ref={ref} id={id} className={className}>{content}</h2>;
}
function Status({status,reason}:{status:string;reason?:string|null}){
  return <span className={'status '+(status==='COMPLETED'?'complete':status==='CANCELLED'||status==='COMPENSATING'?'failed':'pending')}>
    <Icon name={status==='COMPLETED'?'check':status==='CANCELLED'?'close':'time'} size={16}/>
    {status==='CANCELLED'&&reason==='stock'?'Stok tidak cukup':statuses[status]??status}
  </span>;
}
function Failure({retry,text='Data belum bisa dimuat.'}:{retry:()=>void;text?:string}){
  return <div className="feedback"><p>{text}</p><button className="secondary" onClick={retry}>Coba lagi</button></div>;
}
function Loading({label}:{label:string}){
  return <div role="status" className="loading">{label}…</div>;
}
const activities:Record<string,string>={'KEI-75':'Mengetik','ORBIT-MINI':'Navigasi','LOOP-STUDIO':'Audio','PODS-PRO':'Audio','MAGIC-MOUSE':'Navigasi','MAGIC-PAD':'Navigasi','MODEL-M':'Mengetik'};
const activityIcons:Record<string,IconName>={Semua:'grid',Mengetik:'keyboard',Navigasi:'mouse',Audio:'headset'};
const trailEvents=['order.created.v1','inventory.reserved.v1','payment.captured.v1','order.completed.v1','notification.delivered.v1'];
const trailBranches=['inventory.rejected.v1','payment.declined.v1','notification.delayed.v1'];
function TrailSection(){
  return <section className="trail-section" aria-labelledby="trail-title">
    <div className="trail-grid">
      <div className="trail-copy">
        <p className="section-index">03 / Jejak pesanan</p>
        <SplitHeading as="h2" id="trail-title" text="Setiap pesanan meninggalkan jejak."/>
        <p data-reveal>Order, stok, pembayaran, dan notifikasi mencatat langkahnya sendiri. Perjalanan yang sama dapat diperiksa di halaman Pesanan.</p>
        <a className="secondary" href="/pesanan" data-reveal>Buka riwayat pesanan <Icon name="arrow" size={16}/></a>
      </div>
      <div>
        <ol className="trail-list">
          <span className="trail-rail" aria-hidden="true"/>
          {trailEvents.map((event,index)=><li key={event}>
            <span className="trail-no" aria-hidden="true">{String(index+1).padStart(2,'0')}</span>
            <div><strong>{messages[event]}</strong><span className="trail-event">{event}</span></div>
          </li>)}
        </ol>
        <p className="trail-foot" data-reveal>Cabang yang juga mungkin tercatat:
          {trailBranches.map(event=><span key={event}>{event} · {messages[event]}</span>)}
        </p>
      </div>
    </div>
  </section>;
}
function App(){
  const gallery=useRef<HTMLDialogElement>(null);
  const mainRef=useRef<HTMLElement>(null);
  const heroRef=useRef<HTMLElement>(null);
  const [preview,setPreview]=useState<Product|null>(null);
  useEffect(()=>{
    if(preview && !gallery.current?.open)gallery.current?.showModal();
  },[preview]);
  const [term,setTerm]=useState('');
  const [sort,setSort]=useState('featured');
  const [activity,setActivity]=useState('Semua');
  const path=location.pathname.replace(/\/$/,'')||'/';
  const productPage=path.startsWith('/produk/');
  const confirming=path==='/checkout';
  const reviewing=confirming||path==='/keranjang';
  const shop=path==='/';
  const [cart,setCart]=useState<Cart>(()=>stored('rabbitlab.cart',{}));
  const [drawer,setDrawer]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const headerCart=useRef<HTMLButtonElement>(null);
  const count=Object.values(cart).reduce((total,q)=>total+q,0);
  const [catalog,setCatalog]=useState<Product[]>([]);
  const [load,setLoad]=useState<'loading'|'ready'|'error'>('loading');
  const [refresh,setRefresh]=useState(0);
  const [attempt,setAttempt]=useState<Attempt|null>(()=>stored('rabbitlab.attempt',null));
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const [submitError,setSubmitError]=useState('');
  const [hint,setHint]=useState('');

  useEffect(()=>{
    const restore=(event:PageTransitionEvent)=>{if(event.persisted)location.reload();};
    window.addEventListener('pageshow',restore);
    return ()=>window.removeEventListener('pageshow',restore);
  },[]);
  useEffect(()=>initMotion(),[]);
  useEffect(()=>{lockScroll(drawer||!!preview);},[drawer,preview]);
  useEffect(()=>{
    const node=mainRef.current;
    if(!node)return;
    return animateReveals(node);
  },[]);
  useEffect(()=>{
    if(load==='ready'&&!reducedMotion())ScrollTrigger.refresh();
  },[load,activity,sort,term]);
  useEffect(()=>{
    if (!(shop||productPage||reviewing||drawer) || (catalog.length && load==='ready')) return;
    let alive=true;
    setLoad('loading');
    void request('/catalog').then(r=>r.json()).then((items:Product[])=>{
      if(alive){setCatalog(items);setLoad('ready');}
    }).catch(()=>{if(alive)setLoad('error');});
    return ()=>{alive=false;};
  },[shop,productPage,reviewing,drawer,refresh]);
  useEffect(()=>{
    if(drawer&&!dialog.current?.open)dialog.current?.showModal();
    if(!drawer&&dialog.current?.open){dialog.current.close();headerCart.current?.focus();}
  },[drawer]);
  useEffect(()=>{
    localStorage.setItem('rabbitlab.cart',JSON.stringify(cart));
  },[cart]);
  useEffect(()=>{
    if(attempt)localStorage.setItem('rabbitlab.attempt',JSON.stringify(attempt));
    else localStorage.removeItem('rabbitlab.attempt');
  },[attempt]);
  function adjust(sku:string,by:number) {
    if(attempt||busyRef.current)return;
    setCart(previous=>{
      const next={...previous};
      const value=Math.max(0,Math.min(20,(next[sku]??0)+by));
      if(value===0)delete next[sku];else next[sku]=value;
      return next;
    });
  }
  async function checkout(){
    if(busyRef.current || (!attempt && (!count || load!=='ready')))return;
    busyRef.current=true;
    setBusy(true);
    setSubmitError('');
    const pending=attempt??{key:crypto.randomUUID(),items:Object.entries(cart).sort().map(([sku,quantity])=>({sku,quantity}))};
    localStorage.setItem('rabbitlab.attempt',JSON.stringify(pending));
    setAttempt(pending);
    try {
      await ensureSession();
      const response=await request('/orders',{method:'POST',headers:{'idempotency-key':pending.key},body:JSON.stringify({items:pending.items})});
      const {id}=await response.json() as {id:string};
      localStorage.removeItem('rabbitlab.attempt');
      localStorage.removeItem('rabbitlab.cart');
      sessionStorage.setItem('rabbitlab.accepted',id);
      location.assign('/pesanan/'+id);
    } catch(error) {
      if (error instanceof ApiError && error.status===400) {
        setAttempt(null);
        setSubmitError('Periksa isi keranjang, lalu coba lagi.');
      } else if (error instanceof ApiError && error.status===409) {
        setSubmitError('Kunci pengiriman ini sudah dipakai. Periksa daftar pesanan.');
      } else setSubmitError('Respons belum diterima. Coba lagi untuk pengiriman yang sama.');
    } finally {setBusy(false);busyRef.current=false;}
  }
  function buyAgain(lines:Order['lines']){
    if(attempt||busyRef.current)return;
    const next={...cart};
    for(const line of lines)next[line.sku]=Math.min(20,(next[line.sku]??0)+line.quantity);
    localStorage.setItem('rabbitlab.cart',JSON.stringify(next));
    location.assign('/keranjang');
  }
  const total=catalog.reduce((sum,p)=>sum+p.price*(cart[p.sku]??0),0);
  const visible=catalog.filter(p=>(activity==='Semua'||activities[p.sku]===activity)
    && (p.name+' '+p.category+' '+p.sku).toLowerCase().includes(term.trim().toLowerCase()));
  if(sort!=='featured')visible.sort((a,b)=>sort==='asc'?a.price-b.price:b.price-a.price);
  const hero=sort==='featured'&&!term&&activity==='Semua'?visible.find(p=>p.sku==='KEI-75'):undefined;
  useEffect(()=>{
    if(load!=='ready'||!hero||!heroRef.current)return;
    return animateHero(heroRef.current);
  },[load,hero?.sku]);
  const current=catalog.find(p=>path==='/produk/'+p.sku);
  const productUrl=(sku:string)=>'/produk/'+sku;
  const specimenNo=(product:Product)=>String(Math.max(1,catalog.findIndex(p=>p.sku===product.sku)+1)).padStart(2,'0');
  function productInfo(product:Product,inGallery=false){
    return <div className="product-info"><p className="overline">{product.category}</p> {productPage&&!inGallery?<h1>{product.name}</h1>:<h2><a href={productUrl(product.sku)}>{product.name}</a></h2>}<p className="description">{product.description}</p>
              <div className="product-bottom"><div><div className="price">{rupiah.format(product.price)}</div><small className={product.available===0?'error':'availability'}>{product.available===null?'Stok belum diketahui':product.available===0?'Stok habis':product.available+' tersedia'}</small></div>
              <button className={inGallery?"primary":"secondary"} disabled={!!attempt||product.available===0||(cart[product.sku]??0)>=20} onClick={()=>{adjust(product.sku,1);setHint(product.name+' ditambah ke keranjang. Jumlah '+((cart[product.sku]??0)+1));}}><Icon name="plus" size={17}/> Tambah</button></div>
              {cart[product.sku]>0&&<button className="in-cart" onClick={()=>{gallery.current?.close();setDrawer(true);}}>
                <Icon name="check" size={16}/>{cart[product.sku]} di keranjang
              </button>}
            </div>;
  }
  function card(product:Product,featured:boolean){
    return <article className={featured?'product featured':'product'} key={product.sku}>
            <button className="photo" aria-label={'Perbesar foto '+product.name} aria-haspopup="dialog" onClick={()=>setPreview(product)}>
              <span className="specimen-tag" aria-hidden="true">№ {specimenNo(product)}</span>
              <img src={productImage(product.sku)} alt={product.name} fetchPriority={featured?'high':'auto'}/>
              <span className="expand"><Icon name="expand"/></span>
            </button>
            {productInfo(product)}
    </article>;
  }
  function stepPhoto(direction:number){
    const index=visible.findIndex(item=>item.sku===preview?.sku);
    setPreview(visible[(index+direction+visible.length)%visible.length]);
  }
  const items=catalog.filter(p=>cart[p.sku]);
  const empty=<div className="empty-cart">
    <Icon name="cart" size={32}/><h3>Keranjang masih kosong</h3>
    <p>Tambahkan produk untuk melihat total belanja.</p>
    {shop?<button className="secondary" onClick={()=>{
      setDrawer(false);
      setTerm('');
      setActivity('Semua');
      requestAnimationFrame(()=>document.querySelector<HTMLAnchorElement>('.product h2 a')?.focus());
    }}>Pilih produk</button>:<a href="/" className="secondary">Mulai belanja</a>}
  </div>;
  const lines=(editable:boolean)=><ul className="cart-lines">{items.map(p=>{
    const qty=cart[p.sku];
    return <li key={p.sku}>
      <img src={productImage(p.sku)} alt=""/>
      <div><strong><a href={productUrl(p.sku)}>{p.name}</a></strong><small>{qty} × {rupiah.format(p.price)}</small></div>
      <strong className="subtotal">{rupiah.format(p.price*qty)}</strong>
      {editable&&!attempt&&<div className="line-actions">
        <div className="quantity">
          <button disabled={qty===1} aria-label={'Kurangi '+p.name} onClick={()=>adjust(p.sku,-1)}><Icon name="minus" size={15}/></button>
          <span>{qty}</span>
          <button disabled={qty>=20} aria-label={'Tambah '+p.name} onClick={()=>adjust(p.sku,1)}><Icon name="plus" size={15}/></button>
        </div>
        <button className="remove" aria-label={'Hapus '+p.name} onClick={()=>adjust(p.sku,-qty)}>Hapus</button>
      </div>}
      {p.available!==null&&qty>p.available&&!attempt&&<small className="error">Stok saat ini {p.available}. Pesanan bisa dibatalkan jika stok tidak cukup.</small>}
    </li>;
  })}</ul>;
  const summary=(confirm=false)=><>
    <div className="total" aria-live="polite"><span>Total ({count} barang)</span><strong>{rupiah.format(total)}</strong></div>
    {confirm?<button className="primary checkout" disabled={busy||!count||load!=='ready'} onClick={()=>void checkout()}>
      {busy?'Mengirim pesanan…':attempt?'Coba lagi':'Buat pesanan'}
    </button>:<a className="primary checkout" href="/checkout">{attempt?'Periksa pengiriman pesanan':'Lanjut ke checkout'}<Icon name="arrow" size={18}/></a>}
    {!confirm&&<p className="payment-note">Pembayaran disimulasikan. Tidak ada uang yang ditarik.</p>}
    {confirm&&submitError&&<p className="error" role="alert">{submitError} <a href="/pesanan">Cek pesanan</a></p>}
  </>;
  const fallback=load==='loading'?<Loading label="Memuat produk dan stok"/>:load==='error'?<Failure retry={()=>setRefresh(refresh+1)} text="Katalog belum bisa dimuat."/>:null;
  const basket=<>
    <div className="basket-title"><h2>Keranjang</h2><span>{count} barang</span></div>
    {fallback??(!count?empty:<>{lines(true)}{summary()}<a href="/keranjang" className="cart-link">Lihat keranjang</a></>)}
  </>;
  function suggestions(products:Product[]){
    if(!products.length||attempt)return null;
    return <section className="suggestions"><h2>Lengkapi meja kerja</h2>
      <ul>{products.map(p=><li key={p.sku}>
        <a href={productUrl(p.sku)}><img src={productImage(p.sku)} alt=""/>
          <div><strong>{p.name}</strong><small>{rupiah.format(p.price)}</small></div>
        </a>
        <button className="secondary" aria-label={'Tambahkan '+p.name} onClick={()=>adjust(p.sku,1)}><Icon name="plus"/></button>
      </li>)}</ul>
    </section>;
  }
  const related=catalog.filter(p=>!cart[p.sku]&&p!==current&&p.available!==0);
  const productDetail=fallback??(current?<div className="product-page">
    <div className="detail-heading page-title"><a href="/"><Icon name="back" size={17}/> Semua produk</a></div>
    <p className="section-index specimen-line">Spesimen {specimenNo(current)} / {String(catalog.length).padStart(2,'0')} · {current.sku}</p>
    <article className="product-detail">
      <button className="photo" aria-label={'Perbesar foto '+current.name} onClick={()=>setPreview(current)}>
        <span className="specimen-tag" aria-hidden="true">№ {specimenNo(current)}</span>
        <img src={productImage(current.sku)} alt={current.name}/><span className="expand"><Icon name="expand"/></span>
      </button>
      <div>{productInfo(current)}
        <div className="product-extras">
          {cart[current.sku]>0&&<a className="primary checkout" href="/keranjang">Lihat keranjang</a>}
          <details><summary>Informasi produk</summary><p>{current.category} · SKU {current.sku}</p></details>
          <details><summary>Stok dan pembayaran</summary><p>Stok diperiksa saat pesanan dibuat. Pembayaran disimulasikan tanpa penagihan atau pengiriman barang.</p></details>
        </div>
      </div>
    </article>
    {suggestions(related.slice(0,3))}
  </div>:<div className="empty-cart"><h1>Produk tidak ditemukan</h1><a href="/">Lihat semua produk</a></div>);
  const review=<>
    <div className="page-title detail-heading"><a href={confirming?'/keranjang':'/'}><Icon name="back" size={17}/>{confirming?'Kembali ke keranjang':'Lanjut belanja'}</a>
      <h1>{confirming?'Checkout':'Keranjang belanja'}</h1>
    </div>
    {fallback??(!count?empty:<div className="review-grid">
      <section className="basket">
        <div className="basket-title"><h2>{confirming?'Periksa pesanan':'Produk pilihan'}</h2>
          {confirming&&!attempt&&<a href="/keranjang">Ubah</a>}
        </div>
        {lines(!confirming)}
        {!attempt&&<p className="stock-note">Stok diperiksa kembali setelah pesanan dibuat.</p>}
      </section>
      <aside className="basket"><h2>Ringkasan belanja</h2>
        <ul className="costs">{items.map(p=><li key={p.sku}><span>{cart[p.sku]} × {p.name}</span><span>{rupiah.format(cart[p.sku]*p.price)}</span></li>)}</ul>
        {confirming&&<p className="payment-info">Pembayaran disimulasikan. Tidak ada uang yang ditarik atau barang yang dikirim.</p>}
        {attempt&&<p role="status">Hasil pesanan belum diterima. Coba lagi untuk memeriksa pesanan yang sama.</p>}
        {summary(confirming)}
      </aside>
    </div>)}
    {!confirming&&suggestions(related.slice(0,3))}
  </>;
  const heroNode=hero?<article ref={heroRef} className="product featured hero-specimen" key={hero.sku}>
    <div className="hero-head">
      <p className="hero-kicker"><span>Spesimen 01 / {String(catalog.length).padStart(2,'0')}</span><span>Katalog lapangan</span></p>
      <SplitHeading as="h1" mode="load" text="Periferal meja kerja untuk operator yang teliti."/>
    </div>
    <div className="hero-visual">
      <span className="hero-index" aria-hidden="true">01</span>
      <button className="photo" aria-label={'Perbesar foto '+hero.name} aria-haspopup="dialog" onClick={()=>setPreview(hero)}>
        <img src={productImage(hero.sku)} alt={hero.name} fetchPriority="high"/>
        <span className="expand"><Icon name="expand"/></span>
      </button>
      <div className="hero-measure" aria-hidden="true"><span>{hero.sku}</span><span>RBL — FC / 01</span></div>
    </div>
    {productInfo(hero)}
    <div className="hero-meta">
      <span>{catalog.length} periferal · satu alur pesanan</span>
      <a href="#katalog">Lihat indeks periferal <Icon name="arrow" size={16}/></a>
    </div>
  </article>:null;
  return <>
    <a className="skip" href="#main">Langsung ke konten</a>
    <header><div className="header-inner"><Brand/><nav aria-label="Navigasi utama"><a href="/" aria-current={shop||productPage?'page':undefined}>Produk</a><a href="/pesanan" aria-current={path.startsWith('/pesanan')?'page':undefined}>Pesanan</a></nav>
      <div className="actions"><button ref={headerCart} aria-label={`Keranjang (${count})`} className="cart-toggle secondary" onClick={()=>setDrawer(true)}><Icon name="cart" size={18}/><span>Keranjang</span> ({count})</button></div>
    </div></header>
    <main id="main" tabIndex={-1} ref={mainRef}>
      {productPage?productDetail:reviewing?review:shop?<>
        {load==='loading'&&<div className="hero-placeholder" aria-hidden="true"><span>Memuat spesimen…</span></div>}
        {heroNode}
        <section className="catalog-section" id="katalog" aria-labelledby="katalog-title">
          <div className="section-head">
            <div>
              <p className="section-index">02 / Indeks periferal</p>
              <SplitHeading as="h2" id="katalog-title" text="Pilih berdasarkan aktivitas meja kerja."/>
            </div>
            <p className="section-note" data-reveal>Tujuh periferal untuk mengetik, navigasi, dan audio. Harga dan stok mengikuti katalog lab.</p>
          </div>
          <div className="shop-heading">
            <div className="product-search">
              <label className="search-field">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
                <input aria-label="Cari produk" placeholder="Cari produk atau merek" value={term} onChange={e=>setTerm(e.target.value)}/>
              </label>
              {term&&<button className="clear-search" aria-label="Hapus pencarian" onClick={e=>{
                e.currentTarget.parentElement?.querySelector('input')?.focus();
                setTerm('');
              }}><Icon name="close"/></button>}
            </div>
          </div>
          <div className="browse-tools">
          <div role="group" aria-label="Pilih aktivitas" className="activities">
            {Object.keys(activityIcons).map(label=>
              <button key={label} aria-pressed={activity===label} onClick={()=>setActivity(label)}><Icon name={activityIcons[label]} size={18}/>{label}</button>)}
          </div>
            <span role="status">{load==='ready'&&visible.length+' produk'}</span>
            <Dropdown label="Urutkan" value={sort} options={{featured:'Rekomendasi',asc:'Harga terendah',desc:'Harga tertinggi'}} onChange={setSort}/>
          </div>
          <section className="shop-grid" aria-label="Katalog produk">
            <div className="product-grid">
              {fallback}
              {load==='ready'&&!visible.length&&<div className="empty-cart"><h2>Produk tidak ditemukan</h2>
                <p>Coba kata lain atau tampilkan semua kategori.</p>
                <button className="secondary" onClick={()=>{setTerm('');setActivity('Semua');}}>Lihat semua produk</button></div>}
              {visible.filter(p=>p!==hero).map(p=>card(p,false))}
            </div>
            {load==='ready'&&<aside className="basket desktop-basket">{basket}</aside>}
            {load==='ready'&&<p className="stock-note">Stok diperiksa kembali setelah pesanan dibuat.</p>}
          </section>
        </section>
        <TrailSection/>
      </>:path==='/pesanan'?<OrderList/>:path.startsWith('/pesanan/')?<OrderDetail id={path.split('/')[2]} onBuyAgain={attempt?undefined:buyAgain}/>:<div className="empty-cart"><Icon name="box" size={36}/><h1>Halaman tidak ditemukan</h1><a className="primary" href="/">Kembali ke produk</a></div>}
      <span role="status" className="sr-only">{hint}</span>
    </main>
    <footer><span>RabbitLab</span><a href="/">Produk</a><a href="/keranjang">Keranjang</a><a href="/pesanan">Pesanan</a><a href="/assets/README.txt">Kredit foto</a>
      <p className="footer-note">Katalog lapangan periferal · foto produk berlisensi CC BY, lisensi lengkap di tautan kredit.</p>
    </footer>
    <dialog className="gallery" ref={gallery} aria-label="Galeri produk"
      onClose={()=>setPreview(null)}
      onClick={e=>{if(e.target===e.currentTarget)gallery.current?.close();}}
      onKeyDown={e=>{
        if(e.key==='ArrowRight')stepPhoto(1);
        if(e.key==='ArrowLeft')stepPhoto(-1);
      }}>
      {preview&&<div className="gallery-inner">
        <button className="gallery-close" aria-label="Tutup galeri" onClick={()=>gallery.current?.close()}><Icon name="close"/></button>
        <div className="stage"><img src={productImage(preview.sku)} alt={preview.name}/></div>
        <div className="gallery-panel">
          {visible.length>1&&<div className="thumbnails" role="group" aria-label="Pilih foto">
            {visible.map(item=><button key={item.sku} aria-label={item.name} aria-pressed={item.sku===preview.sku} onClick={()=>setPreview(item)}>
              <img src={productImage(item.sku)} alt=""/>
            </button>)}
          </div>}
          <div aria-live="polite">{productInfo(preview,true)}</div>
        </div>
      </div>}
    </dialog>
    <dialog ref={dialog} aria-label="Keranjang" onCancel={()=>{setDrawer(false);queueMicrotask(()=>headerCart.current?.focus());}} onClose={()=>setDrawer(false)} onClick={e=>{if(e.target===e.currentTarget)setDrawer(false);}}>
      <div className="basket"><button className="close secondary" aria-label="Tutup keranjang" onClick={()=>setDrawer(false)}><Icon name="close"/></button>
        {drawer&&basket}
      </div>
    </dialog>
  </>;
}
function OrderList(){
  const [rows,setRows]=useState<Summary[]>([]);
  const [next,setNext]=useState<string|null>(null);
  const [status,setStatus]=useState('');
  const [search,setSearch]=useState('');
  const [query,setQuery]=useState('');
  const [cursor,setCursor]=useState('');
  const [state,setState]=useState('loading');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    setState('loading');
    const params=new URLSearchParams();
    if(status)params.set('status',status);
    if(query)params.set('id',query);
    if(cursor)params.set('before',cursor);
    void ensureSession().then(()=>request('/orders?'+params)).then(r=>r.json()).then((result:{items:Summary[];next:string|null})=>{
      if(active){setRows(result.items);setNext(result.next);setState('ready');}
    }).catch(()=>{if(active)setState('error');});
    return ()=>{active=false;};
  },[query,status,cursor,retry]);
  return <><div className="page-title"><p className="section-index">Arsip sesi / Pesanan</p><h1>Pesanan saya</h1><p>Riwayat pembelian di sesi ini, dari yang terbaru.</p></div>
    <form className="filters" onSubmit={e=>{e.preventDefault();setCursor('');setQuery(search.trim().toLowerCase());}}>
      <label>Nomor pesanan<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nomor pesanan" maxLength={36} pattern="[a-fA-F0-9\-]{0,36}"/></label>
      <Dropdown label="Status" value={status} options={{'':'Semua status',...statuses}} onChange={value=>{setCursor('');setStatus(value);}}/>
      <button className="primary">Cari</button>
      {(query||status||search)&&<a href="/pesanan">Hapus filter</a>}
    </form>
    {state==='loading'?<Loading label="Memuat riwayat pesanan"/>:state==='error'?<Failure text="Riwayat pesanan belum bisa dimuat." retry={()=>setRetry(retry+1)}/>:rows.length===0?
      <div className="empty-cart"><Icon name="box" size={36}/><h2>{query||status?'Tidak ada pesanan yang cocok.':'Belum ada pesanan.'}</h2>
        {query||status?<a className="secondary" href="/pesanan">Lihat semua pesanan</a>:<a className="primary" href="/">Mulai belanja</a>}</div>:
      <ul className="purchases">{rows.map(row=><li key={row.id}>
        <a href={'/pesanan/'+row.id}>
          <div className="purchase-meta"><span>{dateWib(row.created_at??row.updated_at)}</span><Status status={row.status}/></div>
          <div className="purchase-body">
            <div>{row.lines?.map(line=><div className="purchase-item" key={line.sku}>
              <img src={productImage(line.sku)} alt=""/><div><strong>{line.name}</strong><small>{line.quantity} × {rupiah.format(line.unit_price)}</small></div>
            </div>)}</div>
            <div><small>Total pesanan</small><strong>{rupiah.format(row.total)}</strong></div>
          </div>
          <div className="purchase-meta"><span className="order-id">No. {row.id}</span><strong>Lihat detail</strong></div>
        </a>
      </li>)}</ul>}
    {state==='ready'&&(next||cursor)&&<div className="pagination">{cursor&&<button className="secondary" onClick={()=>setCursor('')}>Halaman awal</button>}{next&&<button className="secondary" onClick={()=>setCursor(next)}>Berikutnya</button>}</div>}
  </>;
}
function OrderDetail({id,onBuyAgain}:{id:string;onBuyAgain?:(lines:Order['lines'])=>void}){
  const [order,setOrder]=useState<Order|null>(null);
  const [state,setState]=useState('loading');
  const [retry,setRetry]=useState(0);
  const [copy,setCopy]=useState('');
  const [inbox,setInbox]=useState<{message:string;delivered_at:string}[]|null>(null);
  const [inboxError,setInboxError]=useState(false);
  const accepted=sessionStorage.getItem('rabbitlab.accepted')===id;
  useEffect(()=>{
    let cancelled=false, timer:ReturnType<typeof setTimeout>|undefined, tag='', failures=0, last:Order|null=null;
    const controller=new AbortController();
    const poll=async()=>{
      try {
        await ensureSession();
        const res=await request('/orders/'+encodeURIComponent(id),{headers:tag?{'if-none-match':tag}:{},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
        if(res.status!==304){
          const next=await res.json() as Order;
          if(cancelled)return;
          last=next;tag=res.headers.get('etag')??'';
        }
        if(cancelled)return;
        setOrder(last);setState('ready');failures=0;
      }catch(error){
        if(cancelled)return;
        if(error instanceof ApiError&&[401,403,404].includes(error.status)){setState('denied');setOrder(null);return;}
        setState('error');failures++;
      }
      if(!cancelled)timer=setTimeout(()=>void poll(),failures?Math.min(15000,2000*failures):last?.notification==='DELIVERED'?30000:last&&['COMPLETED','CANCELLED'].includes(last.status)?5000:1500);
    };
    void poll();
    return ()=>{cancelled=true;controller.abort();clearTimeout(timer);};
  },[id,retry]);
  const notification=order?.notification;
  useEffect(()=>{
    if(notification!=='DELIVERED')return;
    let active=true;
    setInboxError(false);
    void request('/orders/'+encodeURIComponent(id)+'/inbox').then(r=>r.json()).then(items=>{if(active)setInbox(items);}).catch(()=>{if(active)setInboxError(true);});
    return ()=>{active=false;};
  },[id,notification,retry]);
  async function copyOrder(){
    try {await navigator.clipboard.writeText(id);setCopy('Nomor disalin.');}
    catch {setCopy('Penyalinan gagal. Nomor dapat dipilih dari struk.');}
  }
  return <><div className="page-title detail-heading"><a href="/pesanan"><Icon name="back" size={17}/> Semua pesanan</a><p className="section-index">Struk / Jejak operasi</p><h1>Detail pesanan</h1>
    {accepted&&(!order||order.status==='RECEIVED')&&state!=='denied'&&<p>Pesanan diterima. Stok sedang diperiksa.</p>}
  </div>
    {state==='denied'&&<div className="feedback" role="status"><p>Pesanan tidak tersedia untuk sesi ini.</p><a href="/pesanan">Buka daftar pesanan</a></div>}
    {state==='error'&&<Failure retry={()=>setRetry(retry+1)} text={order?'Koneksi terputus. Bukti terakhir masih ditampilkan.':'Detail pesanan belum bisa dimuat.'}/>}
    {state==='loading'&&!order&&<Loading label="Memuat rincian pesanan"/>}
    {order&&<div className="detail-grid">
      <article className="receipt"><div className="receipt-header"><h2>Ringkasan pesanan</h2><div aria-live="polite"><Status status={order.status} reason={order.reason}/></div></div>
        {order.status==='PAYMENT_REVIEW'&&<p>Jangan buat pesanan baru. Hasil pembayaran sedang diperiksa.</p>}
        {order.status==='COMPENSATING'&&<p>Stok sedang dikembalikan.</p>}
        {order.status==='CANCELLED'&&<p>{order.reason==='stock'?'Pembayaran belum dilakukan.':'Stok sudah dikembalikan.'}</p>}
        <div className="order-number"><div><small>Nomor pesanan</small><strong className="order-id">{id}</strong></div><button className="secondary" aria-label="Salin nomor pesanan" onClick={()=>void copyOrder()}><Icon name="copy" size={17}/></button></div>
        <span role="status" className="small">{copy}</span><p className="small">Diperbarui {dateWib(order.updated_at)}</p>
        <ul className="receipt-lines">{order.lines.map(line=><li key={line.sku}><img src={productImage(line.sku)} alt=""/><div><strong>{line.name}</strong><small>{line.quantity} × {rupiah.format(line.unit_price)}</small></div><strong>{rupiah.format(line.quantity*line.unit_price)}</strong></li>)}</ul>
        <div className="total"><span>Total transaksi</span><strong>{rupiah.format(order.total)}</strong></div>
        <div className="receipt-actions">{order.status==='COMPLETED'&&onBuyAgain?
          <button className="primary" onClick={()=>onBuyAgain(order.lines)}><Icon name="cart" size={17}/>Beli lagi</button>:
          <a className="secondary" href="/">Lanjut belanja</a>}<button className="secondary" onClick={()=>window.print()}>Cetak struk</button></div>
        <div className="notification"><h3>Notifikasi</h3><p aria-live="polite">{order.notification==='DELIVERED'?'Pesan masuk kotak uji.':order.notification==='DELAYED'?'Notifikasi akan dicoba lagi.':'Menunggu hasil pesanan.'}</p>
          {inboxError&&<Failure retry={()=>setRetry(retry+1)} text="Kotak masuk belum dapat dibuka."/>}
          {inbox?.map(item=><p className="inbox" key={item.delivered_at}>{item.message}<small>{dateWib(item.delivered_at)}</small></p>)}
        </div>
      </article>
      <section className="timeline"><h2>Perjalanan pesanan</h2><p>Pilih langkah untuk melihat rinciannya.</p><ol>{order.history.map((record,index)=>
        <li key={record.event_type} data-event={record.event_type} style={{'--step-delay':Math.min(index*110,660)+'ms'} as React.CSSProperties}>
        <details><summary><span className="dot"><Icon name={/declined|rejected|cancelled/.test(record.event_type)?'close':/uncertain|delayed/.test(record.event_type)?'time':'check'} size={13}/></span>
          <time dateTime={record.occurred_at} title={dateWib(record.occurred_at)}>{timeWib(record.occurred_at)}</time><strong>{messages[record.event_type]??'Pesanan diperbarui'}</strong><span className="service">{record.source.split('/').at(-1)}</span>
        </summary><div className="event-data"><div>{dateWib(record.occurred_at)}</div><div>{record.event_type}</div><div>Korelasi {id}</div><div>Percobaan {record.delivery_attempt ?? 1}</div>
          {Math.abs(Date.parse(record.received_at)-Date.parse(record.occurred_at))>1000&&<div>Diterima {dateWib(record.received_at)}</div>}
        </div></details>
      </li>)}</ol></section>
    </div>}
  </>;
}
createRoot(document.getElementById('root')!).render(<App/>);

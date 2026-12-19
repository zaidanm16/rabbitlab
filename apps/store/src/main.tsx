import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ApiError,dateWib,ensureSession,messages,productImage,request,rupiah,statuses,timeWib} from './api';
import type {Order,Product,Summary} from './api';
import {CatalogFeed,TopButton} from './CatalogFeed';
import {Dropdown} from './Dropdown';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import './styles.css';

type Cart=Record<string,number>;
type Attempt={key:string; items:{sku:string;quantity:number}[]};
type IconName='cart'|'arrow'|'plus'|'minus'|'close'|'check'|'time'|'box'|'copy'|'back'|'headset'|'expand'|'keyboard'|'mouse'|'grid'|'heart'|'search';
function Icon({name,size=20}:{name:IconName;size?:number}) {
  const paths:Record<IconName,string>={
    expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    keyboard:'M2 5h20v14H2zM6 9h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M6 12h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M8 15h8',
    heart:'M20 5.8a5.4 5.4 0 0 0-7.6 0l-.4.5-.5-.5A5.4 5.4 0 0 0 4 13.5l8 7.3 8-7.3a5.4 5.4 0 0 0 0-7.7Z',
    search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.5 15.5l5 5',
    cart:'M4 7h16l1 14H3L4 7Zm4 1V6a4 4 0 1 1 8 0v2',arrow:'M4 12h15m-6-6 6 6-6 6',
    mouse:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0ZM12 6v4',
    plus:'M12 5v14M5 12h14',minus:'M5 12h14',close:'m6 6 12 12M18 6 6 18',check:'m5 12 4 4L19 6',
    time:'M12 7v6l3 2m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0',box:'M4 8l8-4 8 4v8l-8 4-8-4Zm0 0 8 4 8-4m-8 4v8',
    copy:'M9 9h11v11H9zm6-3V4H4v11h2',back:'M20 12H5m6 6-6-6 6-6',headset:'M4 14v-2a8 8 0 0 1 16 0v2m-16-1h4v7H4zm12 0h4v7h-4z'
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
function stored<T,>(key:string, fallback:T):T {
  try {return JSON.parse(localStorage.getItem(key) ?? 'null') as T ?? fallback;} catch {return fallback;}
}
function Brand(){
  return <a className="brand" href="/">
    <svg viewBox="0 0 42 40" width="38" height="36" aria-hidden="true">
      <path fill="currentColor" d="M16 16C9 12 3 5 5 2c2-3 11 2 17 12C20 5 23-1 26 0c4 1 5 10 2 16 6 2 11 9 11 13 0 6-8 9-17 9C11 38 4 34 4 27c0-5 5-10 12-11Z"/>
      <circle cx="29" cy="25" r="2.1" fill="white"/>
    </svg>RabbitLab
  </a>;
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
const groups:Record<string,IconName>={Semua:'grid',Keyboard:'keyboard',Mouse:'mouse',Audio:'headset'};
function category(p:Product){
  if(p.category.startsWith('Keyboard'))return 'Keyboard';
  if(/^(Mouse|Trackpad)/.test(p.category))return 'Mouse';
  return 'Audio';
}
const spots=['KEI-75','ORBIT-MINI','LOOP-STUDIO'];
const originalPhotos=new Set([...spots,'MAGIC-MOUSE','PODS-PRO','MODEL-M','MAGIC-PAD']);
const slides=[
  {label:'Semua',title:['Mejamu,','ritmemu'],sku:'',accent:'#cbdcf1',number:''},
  {label:'Keyboard',title:['68 tombol,','lebih lega'],sku:'YUNZII-WOOD68',accent:'#f5d4b3',number:'68'},
  {label:'Mouse',title:['Geser,','bidik, klik'],sku:'GLORIOUS-MODEL-O3',accent:'#cde8ce',number:'O3'},
  {label:'Audio',title:['Dengar tiap','lapisan'],sku:'MEZE-99-CLASSICS-V2',accent:'#ded5fa',number:'99'}
];
function Hero({catalog,open,explore}:{catalog:Product[];open:(p:Product)=>void;explore:(category:string)=>void}){
  const [{position,previous,direction},setSlide]=useState({position:0,previous:-1,direction:1});
  const start=useRef<number|null>(null);
  function move(step:number){
    if(!step)return;
    setSlide(({position})=>({
      position:(position+slides.length+step)%slides.length,
      previous:position,
      direction:Math.sign(step)
    }));
  }
  useEffect(()=>{
    const timer=window.setTimeout(()=>move(1),6000);
    return ()=>window.clearTimeout(timer);
  },[position]);
  return <section className="featured" aria-label="Pilihan RabbitLab" aria-roledescription="karusel"
    style={{backgroundColor:slides[position].accent}}
    onKeyDown={e=>{
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
        e.preventDefault();move(e.key==='ArrowRight'?1:-1);
      }
    }}
    onTouchStart={e=>{start.current=e.touches[0].clientX;}}
    onTouchCancel={()=>{start.current=null;}}
    onTouchEnd={e=>{
      if(start.current===null)return;
      const dx=e.changedTouches[0].clientX-start.current;
      if(Math.abs(dx)>55)move(dx<0?1:-1);
      start.current=null;
    }}>
    {[previous,position].map(index=>{
      if(index<0)return null;
      const slide=slides[index];
      const highlight=catalog.find(p=>p.sku===slide.sku);
      const outgoing=index===previous;
      return <div key={index} className="hero-slide" inert={outgoing}
        data-motion={outgoing?'exit':previous>=0?'enter':undefined}
        style={{backgroundColor:slide.accent,'--shift':direction*100+'%'} as React.CSSProperties}
        onAnimationEnd={event=>{
          if(outgoing&&event.target===event.currentTarget)setSlide(state=>({...state,previous:-1}));
        }}>
          <div className="poster">
            {slide.sku?<div className="solo" data-category={slide.label}>
              <span aria-hidden="true">{slide.number}</span>
              {highlight&&<button onClick={()=>open(highlight)} aria-haspopup="dialog" aria-label={'Lihat '+highlight.name}>
                <img src={productImage(highlight.sku)} alt={highlight.name} draggable={false}/>
                <span>{highlight.name} <Icon name="plus" size={16}/></span>
              </button>}
            </div>:<div className="desk">
              <img fetchPriority="high" src="/assets/desk.webp" alt="Keyboard, mouse dan headphone di atas meja biru muda" draggable={false}/>
              {spots.map(sku=>{
                const product=catalog.find(p=>p.sku===sku);
                return product&&<button key={sku} data-sku={sku} className="spot" aria-haspopup="dialog" aria-label={'Lihat '+product.name} onClick={()=>open(product)}>
                  <Icon name="plus" size={18}/><span>{product.name}</span>
                </button>;
              })}
            </div>}
          </div>
          <div className="intro">
            <h1 aria-live="off"><span>{slide.title[0]}<br/>{slide.title[1]}<b>.</b></span></h1>
            <a href="#katalog" className="primary" onClick={e=>{
              if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
              e.preventDefault();explore(slide.label);
            }}>{index?'Lihat '+slide.label.toLowerCase():'Jelajahi produk'} <Icon name="arrow" size={18}/></a>
          </div>
      </div>;
    })}
    <div className="reel">
      <button aria-label="Slide sebelumnya" onClick={()=>move(-1)}><Icon name="back" size={18}/></button>
      <div className="frames">
        {slides.map((s,i)=><button key={s.label} aria-label={'Slide '+(i+1)+', '+s.label} aria-pressed={position===i}
          onClick={()=>move(i-position)}><span style={{backgroundColor:s.accent}}>
          <img src={s.sku?productImage(s.sku):'/assets/desk.webp'} alt=""/>
        </span></button>)}
      </div>
      <button aria-label="Slide berikutnya" onClick={()=>move(1)}><Icon name="arrow" size={18}/></button>
    </div>
  </section>;
}
function App(){
  const engine=useRef<Lenis|null>(null);
  const gallery=useRef<HTMLDialogElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const [saved,setSaved]=useState<string[]>(()=>stored('rabbitlab.saved',[]));
  const [savedOnly,setSavedOnly]=useState(location.hash==='#favorit');
  useEffect(()=>{localStorage.setItem('rabbitlab.saved',JSON.stringify(saved));},[saved]);
  const [preview,setPreview]=useState<Product|null>(null);
  useEffect(()=>{
    if(!preview)return;
    const modal=gallery.current;
    if(!modal?.open)modal?.showModal();
    const thumb=modal?.querySelector<HTMLElement>('.thumbnails [aria-pressed=true]');
    const strip=thumb?.parentElement;
    if(thumb&&strip)strip.scrollLeft=thumb.offsetLeft+(thumb.offsetWidth-strip.clientWidth)/2;
  },[preview]);
  const [term,setTerm]=useState(()=>new URLSearchParams(location.search).get('q')??'');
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
  const tooMany=Object.keys(cart).length>20;
  const [catalog,setCatalog]=useState<Product[]>([]);
  const [load,setLoad]=useState<'loading'|'ready'|'error'>('loading');
  const [refresh,setRefresh]=useState(0);
  const [attempt,setAttempt]=useState<Attempt|null>(()=>stored('rabbitlab.attempt',null));
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const [submitError,setSubmitError]=useState('');
  useEffect(()=>{
    if(drawer||preview)return;
    const scroll=new Lenis({
      autoRaf:true,respectReducedMotion:false,lerp:0.13,prevent:node=>node.matches('[role=listbox],dialog')
    });
    engine.current=scroll;
    return ()=>{scroll.destroy();engine.current=null;};
  },[drawer,!!preview,catalog.length]);
  const [hint,setHint]=useState('');

  useEffect(()=>{
    const restore=(event:PageTransitionEvent)=>{if(event.persisted)location.reload();};
    window.addEventListener('pageshow',restore);
    return ()=>window.removeEventListener('pageshow',restore);
  },[]);
  useEffect(()=>{
    function shortcut(event:KeyboardEvent){
      if(event.key==='/'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&search.current&&document.activeElement!==search.current&&!document.querySelector('dialog[open]')){
        event.preventDefault();
        search.current.focus();
      }
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);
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
    if(busyRef.current || (!attempt && (tooMany || !count || load!=='ready')))return;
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
  const visible=catalog.filter(p=>(!savedOnly||saved.includes(p.sku))&&(activity==='Semua'||category(p)===activity)
    && (p.name+' '+p.category+' '+p.sku).toLowerCase().includes(term.trim().toLowerCase()));
  if(sort!=='featured')visible.sort((a,b)=>sort==='asc'?a.price-b.price:b.price-a.price);
  const featured=shop&&!term&&!savedOnly&&activity==='Semua'&&sort==='featured';
  const catalogHeading=savedOnly?'Favorit':term?'Hasil pencarian':'Katalog';
  const current=catalog.find(p=>path==='/produk/'+p.sku);
  const Title=featured?'h2':'h1';
  useEffect(()=>{
    const title=shop?(featured?'Mejamu, ritmemu':catalogHeading)
      :productPage?current?.name:confirming?'Checkout':reviewing?'Keranjang':path==='/pesanan'?'Pesanan saya':'Detail pesanan';
    document.title=title?title+' · RabbitLab':'RabbitLab';
  },[shop,featured,catalogHeading,productPage,confirming,reviewing,path,current?.name]);
  function glide(top:number){
    if(engine.current){
      engine.current.resize();
      engine.current.scrollTo(top,{duration:1.05,easing:t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2});
    }else window.scrollTo({top,behavior:'instant'});
  }
  function showCatalog(){
    requestAnimationFrame(()=>{
      const section=document.getElementById('katalog');
      if(!section)return;
      const header=document.querySelector('header')!.offsetHeight;
      glide(Math.max(0,section.getBoundingClientRect().top+scrollY-header));
      section.focus({preventScroll:true});
    });
  }
  function updateSearch(value:string){
    setTerm(value);
    if(!shop)return;
    const query=value?'?q='+encodeURIComponent(value):'';
    history.replaceState(null,'','/'+query+(savedOnly?'#favorit':''));
    window.scrollTo({top:0,behavior:'instant'});
  }
  function resetFilters(favorites=false){
    setTerm('');setActivity('Semua');setSort('featured');setSavedOnly(favorites);
    history.replaceState(null,'',favorites?'/#favorit':'/');
    window.scrollTo(0,0);
  }
  function favorite(p:Product){
    const active=saved.includes(p.sku);
    return <button className="save" aria-pressed={active} aria-label={'Favorit '+p.name} onClick={()=>{
      setSaved(list=>active?list.filter(key=>key!==p.sku):[...list,p.sku]);
      setHint(p.name+(active?' dihapus dari favorit.':' disimpan ke favorit.'));
    }}><Icon name="heart"/></button>;
  }
  const productUrl=(sku:string)=>'/produk/'+sku;
  function productInfo(product:Product,inGallery=false){
    const qty=cart[product.sku]??0;
    const detail=productPage&&!inGallery;
    const compact=shop&&!inGallery;
    return <div className="product-info">
      {detail?<div className="detail-meta"><span>{product.category}</span>{favorite(product)}</div>
        :<p className="overline">{product.category}</p>}
      {detail?<h1>{product.name}</h1>:<h2><a href={productUrl(product.sku)}>{product.name}</a></h2>}
      <p className="description">{product.description}</p>
      <div className="product-bottom">
        <div><strong className="price">{rupiah.format(product.price)}</strong>
          <small className={product.available===0?'error':'availability'}>{product.available===null?'Stok belum diketahui':product.available===0?'Stok habis':product.available+' tersedia'}</small>
        </div>
        {detail&&qty>0?<div className="detail-cart">
          <div className="item-summary">
            <div><small>Subtotal di keranjang</small>
              <strong aria-live="polite">{rupiah.format(qty*product.price)}</strong>
            </div>
            <div className="quantity" role="group" aria-label="Jumlah di keranjang">
              <button disabled={!!attempt} aria-label={qty===1?'Hapus dari keranjang':'Kurangi jumlah'}
                onClick={()=>{
                  adjust(product.sku,-1);
                  if(qty===1){
                    setHint(product.name+' dihapus dari keranjang.');
                    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.product-detail .primary')?.focus({preventScroll:true}));
                  }
                }}><Icon name="minus" size={17}/></button>
              <output aria-label="Jumlah barang">{qty}</output>
              <button disabled={!!attempt||product.available===0||qty>=20} aria-label="Tambah jumlah"
                onClick={()=>adjust(product.sku,1)}><Icon name="plus" size={17}/></button>
            </div>
          </div>
          <a className="primary" href="/keranjang"><Icon name="cart" size={19}/>Lihat keranjang<Icon name="arrow" size={18}/></a>
        </div>:<button className={compact?'quick-add':'primary'} aria-label="Tambah" title={'Tambah '+product.name}
          disabled={!!attempt||product.available===0||qty>=20}
          onClick={()=>{adjust(product.sku,1);setHint(product.name+' ditambah ke keranjang. Jumlah '+(qty+1));
            if(detail)requestAnimationFrame(()=>document.querySelector<HTMLAnchorElement>('.detail-cart a')?.focus({preventScroll:true}));
          }}>
          <Icon name={compact?'plus':'cart'} size={20}/>{!compact&&'Tambah ke keranjang'}
        </button>}
      </div>
      {!detail&&qty>0&&<div className="cart-marker">
        {compact&&<button className="subtract" disabled={!!attempt} aria-label={'Kurangi '+product.name} onClick={()=>{
          adjust(product.sku,-1);setHint(product.name+' di keranjang, '+(qty-1));
        }}><Icon name="minus" size={16}/></button>}
        <button className="in-cart" aria-haspopup="dialog" onClick={()=>{gallery.current?.close();setDrawer(true);}}>
        <Icon name={compact?'cart':'check'} size={16}/><span>{qty}<span className={compact?'sr-only':undefined}> di keranjang</span></span>
      </button></div>}
    </div>;
  }
  function card(product:Product,index:number){
    return <article className="product" data-category={category(product)} data-studio={!originalPhotos.has(product.sku)||undefined} key={product.sku} data-sku={product.sku}>
      <button className="photo" onPointerMove={e=>{
        if(e.pointerType!=='mouse')return;
        const frame=e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--pan-x',((.5-(e.clientX-frame.left)/frame.width)*7)+'%');
        e.currentTarget.style.setProperty('--pan-y',((.5-(e.clientY-frame.top)/frame.height)*7)+'%');
      }} aria-label={'Perbesar foto '+product.name} aria-haspopup="dialog" onClick={()=>setPreview(product)}>
        <img loading={index<8?'eager':'lazy'} decoding="async" src={productImage(product.sku)} alt={product.name}/>
        <span className="expand" aria-hidden="true"><Icon name="expand" size={16}/>Lihat cepat</span>
      </button>
      {favorite(product)}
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
      resetFilters();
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
    {tooMany&&!attempt?<p className="error" role="alert">Maksimal 20 jenis produk per pesanan. Kurangi {Object.keys(cart).length-20} jenis produk di keranjang.</p>:confirm?<button className="primary checkout" disabled={busy||!count||load!=='ready'} onClick={()=>void checkout()}>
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
    <article className="product-detail" data-sku={current.sku}>
      <button className="photo" aria-label={'Perbesar foto '+current.name} onClick={()=>setPreview(current)}>
        <img src={productImage(current.sku)} alt={current.name}/><span className="expand"><Icon name="expand"/></span>
      </button>
      <div>{productInfo(current)}
        <div className="product-extras">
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
  const searchBox=<form className="search-field" action="/" role="search" onSubmit={e=>{
    if(shop){e.preventDefault();document.querySelector('#katalog')?.scrollIntoView();}
  }}>
    <Icon name="search"/>
    <input ref={search} name="q" aria-label="Cari produk" placeholder="Cari produk" value={term} onChange={e=>updateSearch(e.target.value)}/>
    {term?<button type="button" aria-label="Hapus pencarian" onClick={()=>{updateSearch('');search.current?.focus();}}><Icon name="close" size={17}/></button>:<kbd aria-hidden="true">/</kbd>}
  </form>;
  return <>
    <a className="skip" href="#main">Langsung ke konten</a>
    <header>
      <Brand/>
      <nav aria-label="Navigasi utama">
        <a href="/#katalog" aria-current={shop&&!savedOnly||productPage?'page':undefined} onClick={e=>{
          if(!shop||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
          e.preventDefault();resetFilters();showCatalog();
        }}>Produk</a>
        <a href="/pesanan" aria-current={path.startsWith('/pesanan')?'page':undefined}>Pesanan</a>
      </nav>
      {searchBox}
      <div className="actions">
        <button aria-label="Favorit" aria-pressed={shop&&savedOnly} onClick={()=>shop?resetFilters(!savedOnly):location.assign('/#favorit')}>
          <Icon name="heart" size={23}/>{saved.length>0&&<span>{saved.length}</span>}
        </button>
        <button ref={headerCart} aria-label={`Keranjang (${count})`} className="cart-toggle" onClick={()=>setDrawer(true)}>
          <Icon name="cart" size={23}/><span>({count})</span>
        </button>
      </div>
    </header>
    <main id="main" tabIndex={-1} className={shop?'store':'inner'}>
      {productPage?productDetail:reviewing?review:shop?<>
        {featured&&<Hero catalog={catalog} open={setPreview} explore={label=>{
          if(label!=='Semua')setActivity(label);
          showCatalog();
        }}/>}
        <section id="katalog" tabIndex={-1} aria-label="Katalog produk">
          <div className="tools">
            <Title>{catalogHeading}</Title>
            <div role="group" aria-label="Kategori" className="categories">
              {Object.entries(groups).map(([label,icon])=>
                <button key={label} aria-pressed={activity===label} onClick={()=>{setActivity(label);showCatalog();}}><Icon name={icon} size={18}/>{label}</button>)}
            </div>
            <Dropdown label="Urutkan" value={sort} options={{featured:'Rekomendasi',asc:'Harga terendah',desc:'Harga tertinggi'}} onChange={value=>{setSort(value);showCatalog();}}/>
          </div>
          {fallback}
          {load==='ready'&&!visible.length&&<div className="empty-cart">
            {savedOnly&&!saved.length?<><h2>Belum ada favorit</h2><p>Tekan ikon hati pada produk yang ingin disimpan.</p></>:<><h2>Produk tidak ditemukan</h2><p>Coba kata lain atau tampilkan semua kategori.</p></>}
            <button className="secondary" onClick={()=>resetFilters()}>Lihat semua produk</button>
          </div>}
          <CatalogFeed key={JSON.stringify([activity,term,sort,savedOnly])} engine={engine}
            repeat={!term&&!savedOnly&&visible.length>0}>{visible.map(card)}</CatalogFeed>
        </section>
      </>:path==='/pesanan'?<OrderList/>:path.startsWith('/pesanan/')?<OrderDetail id={path.split('/')[2]} onBuyAgain={attempt?undefined:buyAgain}/>:<div className="empty-cart"><Icon name="box" size={36}/><h1>Halaman tidak ditemukan</h1><a className="primary" href="/">Kembali ke produk</a></div>}
      <span role="status" className="sr-only">{hint}</span>
    </main>
    <TopButton onReturn={()=>{
      glide(0);
      document.querySelector<HTMLElement>('header .brand')?.focus({preventScroll:true});
    }}/>
    <footer><Brand/><a href="/">Produk</a><a href="/keranjang">Keranjang</a><a href="/pesanan">Pesanan</a></footer>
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
  return <><div className="page-title"><h1>Pesanan saya</h1><p>Riwayat pembelian di sesi ini, dari yang terbaru.</p></div>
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
  return <><div className="page-title detail-heading"><a href="/pesanan"><Icon name="back" size={17}/> Semua pesanan</a><h1>Detail pesanan</h1>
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

import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ApiError,dateWib,ensureSession,messages,productImage,request,rupiah,statuses,timeWib} from './api';
import type {Order,Product,Summary} from './api';
import './styles.css';

type Cart=Record<string,number>;
type Attempt={key:string; items:{sku:string;quantity:number}[]};
type IconName='cart'|'arrow'|'plus'|'minus'|'close'|'check'|'time'|'box'|'copy'|'back'|'headset';
function Icon({name,size=20}:{name:IconName;size?:number}) {
  const paths:Record<IconName,string>={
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
function Brand(){return <a className="brand" href="/"><svg width="32" height="30" viewBox="0 0 32 30" aria-hidden="true"><path d="M12 16 8 3M17 16l8-10" fill="none" stroke="#0066cc" strokeWidth="4.5" strokeLinecap="round"/><path d="M5 18c0-2 2-4 4-4h15a4 4 0 0 1 4 4v4a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5Z" fill="currentColor"/><circle cx="12" cy="20" r="1.2" fill="#f5f5f7"/><circle cx="21" cy="20" r="1.2" fill="#f5f5f7"/></svg><span>RabbitLab</span></a>;}
function Status({status,reason}:{status:string;reason?:string|null}){
  return <span className={'status '+(status==='COMPLETED'?'complete':status==='CANCELLED'||status==='COMPENSATING'?'failed':'pending')}>
    <Icon name={status==='COMPLETED'?'check':status==='CANCELLED'?'close':'time'} size={16}/>
    {status==='CANCELLED'&&reason==='stock'?'Stok tidak cukup':statuses[status]??status}
  </span>;
}
function Failure({retry,text='Data belum bisa dimuat.'}:{retry:()=>void;text?:string}){
  return <div className="feedback"><p>{text}</p><button className="secondary" onClick={retry}>Coba lagi</button></div>;
}
function Skeleton(){return <div role="status" className="skeleton" aria-label="Memuat data"><span/></div>;}
const activities:Record<string,string>={'KEI-75':'Mengetik','ORBIT-MINI':'Navigasi','LOOP-STUDIO':'Audio'};
function App(){
  const [activity,setActivity]=useState('Semua');
  const path=location.pathname.replace(/\/$/,'')||'/';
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
    if (!shop) return;
    let alive=true;
    setLoad('loading');
    void request('/catalog').then(r=>r.json()).then((items:Product[])=>{
      if(alive){setCatalog(items);setLoad('ready');}
    }).catch(()=>{if(alive)setLoad('error');});
    return ()=>{alive=false;};
  },[shop,refresh]);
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
  const total=catalog.reduce((sum,p)=>sum+p.price*(cart[p.sku]??0),0);
  const visible=activity==='Semua'?catalog:catalog.filter(p=>activities[p.sku]===activity);
  const basket=<>
    <div className="basket-title"><h2>Keranjang</h2><span>{count} barang</span></div>
    {count===0?<div className="empty-cart"><Icon name="box" size={27}/><p>Keranjang masih kosong.</p><small>Pilih produk untuk mulai belanja.</small></div>:
      <ul className="cart-lines">{catalog.filter(p=>cart[p.sku]).map(p=><li key={p.sku}>
        <img src={productImage(p.sku)} alt="" width="58" height="52"/>
        <div><strong>{p.name}</strong><div className="quantity">
          <button disabled={!!attempt} aria-label={'Kurangi '+p.name} onClick={()=>adjust(p.sku,-1)}><Icon name="minus" size={15}/></button>
          <span>{cart[p.sku]}</span><button disabled={!!attempt||cart[p.sku]>=20} aria-label={'Tambah '+p.name} onClick={()=>adjust(p.sku,1)}><Icon name="plus" size={15}/></button>
        </div></div><strong className="subtotal">{rupiah.format(p.price*cart[p.sku])}</strong>
      </li>)}</ul>}
    <div className="total"><span>Total</span><strong>{load==='ready'?rupiah.format(total):'—'}</strong></div>
    <button className="primary checkout" disabled={busy||(!attempt&&(!count||load!=='ready'))} onClick={()=>void checkout()}>{busy?'Mengirim pesanan…':attempt?'Coba lagi':'Buat pesanan'}<Icon name="arrow" size={18}/></button>
    <p className="payment-note">Pembayaran disimulasikan. Tidak ada uang yang ditarik.</p>
    {submitError&&<p className="error" role="alert">{submitError} <a href="/pesanan">Cek pesanan</a></p>}
  </>;
  return <>
    <a className="skip" href="#main">Langsung ke konten</a>
    <header><div className="header-inner"><Brand/><nav aria-label="Navigasi utama"><a href="/" aria-current={shop?'page':undefined}>Produk</a><a href="/pesanan" aria-current={!shop?'page':undefined}>Pesanan</a></nav>
      <div className="actions"><span className="simulation"><i/>Mode simulasi</span><button ref={headerCart} aria-label={`Keranjang (${count})`} className="cart-toggle secondary" onClick={()=>setDrawer(true)}><Icon name="cart" size={18}/><span>Keranjang</span> ({count})</button></div>
    </div></header>
    <main id="main" tabIndex={-1}>
      {shop?<><div className="page-title shop-heading"><h1>Periferal meja kerja.</h1>
        <div role="group" aria-label="Pilih aktivitas" className="activities">
          {['Semua',...Object.values(activities)].map(label=>
            <button key={label} aria-pressed={activity===label} onClick={()=>setActivity(label)}>{label}</button>)}
        </div></div>
        <section className="shop-grid" aria-label="Katalog produk">
          {load==='loading'&&<Skeleton/>}
          {load==='error'&&<Failure retry={()=>setRefresh(refresh+1)} text="Katalog belum bisa dimuat."/>}
          {visible.map((product,index)=><article className={'product '+(product.sku==='KEI-75'?'featured':visible.length===1?'single':'')} key={product.sku}>
            <div className="photo"><img src={productImage(product.sku)} alt={product.name} fetchPriority={index===0?'high':'auto'}/></div>
            <div className="product-info"><p className="overline">{product.category}</p><h2>{product.name}</h2><p className="description">{product.description}</p>
              <div className="product-bottom"><div><div className="price">{rupiah.format(product.price)}</div><small className={product.available===0?'error':'availability'}>{product.available===null?'Stok belum diketahui':product.available===0?'Stok habis':product.available+' tersedia'}</small></div>
              <button className="secondary" disabled={!!attempt||product.available===0||(cart[product.sku]??0)>=20} onClick={()=>{adjust(product.sku,1);setHint(product.name+' ditambah ke keranjang. Jumlah '+((cart[product.sku]??0)+1));}}><Icon name="plus" size={17}/> Tambah</button></div>
            </div>
          </article>)}
          <aside className="basket desktop-basket">{basket}</aside>
          <span className="sr-only" role="status">{activity}, {visible.length} produk</span>
          {load==='ready'&&<p className="stock-note">Jumlah stok bersifat indikatif. Stok diamankan setelah pesanan diterima.</p>}
          <span role="status" className="sr-only">{hint}</span>
        </section>
      </>:path==='/pesanan'?<OrderList/>:path.startsWith('/pesanan/')?<OrderDetail id={path.split('/')[2]}/>:<div className="page-title"><h1>Halaman tidak ditemukan</h1><a href="/">Kembali ke produk</a></div>}
    </main>
    <footer><span>RabbitLab</span><a href="/assets/README.txt">Kredit foto</a></footer>
    <dialog ref={dialog} aria-label="Keranjang" onCancel={()=>{setDrawer(false);queueMicrotask(()=>headerCart.current?.focus());}} onClose={()=>setDrawer(false)} onClick={e=>{if(e.target===e.currentTarget)setDrawer(false);}}>
      <div className="basket"><button className="close secondary" aria-label="Tutup keranjang" onClick={()=>setDrawer(false)}><Icon name="close"/></button>
        {shop?basket:<><h2>Keranjang ({count})</h2><a className="secondary" href="/">Buka katalog</a></>}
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
  return <><div className="page-title"><h1>Pesanan</h1><p>Lihat status dan bukti pemrosesan pesanan Anda.</p></div>
    <form className="filters" onSubmit={e=>{e.preventDefault();setCursor('');setQuery(search.trim().toLowerCase());}}>
      <label>Nomor pesanan<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nomor pesanan" maxLength={36} pattern="[a-fA-F0-9\-]{0,36}"/></label>
      <label>Status<select value={status} onChange={e=>{setCursor('');setStatus(e.target.value);}}><option value="">Semua status</option>{Object.entries(statuses).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
      <button className="secondary">Cari</button>
    </form>
    {state==='loading'?<Skeleton/>:state==='error'?<Failure retry={()=>setRetry(retry+1)}/>:rows.length===0?
      <div className="feedback"><p>{query||status?'Tidak ada pesanan yang cocok.':'Belum ada pesanan.'}</p><a href="/">Lihat produk</a></div>:
      <ul className="order-list">{rows.map(row=><li key={row.id}><a href={'/pesanan/'+row.id}><div><strong className="mono">{row.id}</strong><small>{dateWib(row.updated_at)}</small></div><Status status={row.status}/><strong>{rupiah.format(row.total)}</strong><Icon name="arrow"/></a></li>)}</ul>}
    {state==='ready'&&(next||cursor)&&<div className="pagination">{cursor&&<button className="secondary" onClick={()=>setCursor('')}>Halaman awal</button>}{next&&<button className="secondary" onClick={()=>setCursor(next)}>Berikutnya</button>}</div>}
  </>;
}
function OrderDetail({id}:{id:string}){
  const [order,setOrder]=useState<Order|null>(null);
  const [state,setState]=useState('loading');
  const [retry,setRetry]=useState(0);
  const [copy,setCopy]=useState('');
  const [recent,setRecent]=useState<string[]>([]);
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
          if(last){
            const prior=new Set(last.history.map(event=>event.event_type));
            setRecent(next.history.filter(event=>!prior.has(event.event_type)).map(event=>event.event_type));
          }else setRecent([]);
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
    {state==='loading'&&!order&&<Skeleton/>}
    {order&&<div className="detail-grid">
      <article className="receipt"><p className="overline">Struk pesanan</p><div aria-live="polite"><Status status={order.status} reason={order.reason}/></div>
        {order.status==='PAYMENT_REVIEW'&&<p>Jangan buat pesanan baru. Hasil pembayaran sedang diperiksa.</p>}
        {order.status==='COMPENSATING'&&<p>Stok sedang dikembalikan.</p>}
        {order.status==='CANCELLED'&&<p>{order.reason==='stock'?'Pembayaran belum dilakukan.':'Stok sudah dikembalikan.'}</p>}
        <div className="order-number"><div><small>Nomor pesanan</small><strong className="mono">{id}</strong></div><button className="secondary" aria-label="Salin nomor pesanan" onClick={()=>void copyOrder()}><Icon name="copy" size={17}/></button></div>
        <span role="status" className="small">{copy}</span><p className="small">Diperbarui {dateWib(order.updated_at)}</p>
        <ul className="receipt-lines">{order.lines.map(line=><li key={line.sku}><div><strong>{line.name}</strong><small>{line.quantity} × {rupiah.format(line.unit_price)}</small></div><strong>{rupiah.format(line.quantity*line.unit_price)}</strong></li>)}</ul>
        <div className="total"><span>Total transaksi</span><strong>{rupiah.format(order.total)}</strong></div>
        <div className="notification"><h3>Notifikasi</h3><p aria-live="polite">{order.notification==='DELIVERED'?'Pesan masuk kotak uji.':order.notification==='DELAYED'?'Notifikasi akan dicoba lagi.':'Menunggu hasil pesanan.'}</p>
          {inboxError&&<Failure retry={()=>setRetry(retry+1)} text="Kotak masuk belum dapat dibuka."/>}
          {inbox?.map(item=><p className="inbox" key={item.delivered_at}>{item.message}<small>{dateWib(item.delivered_at)}</small></p>)}
        </div>
      </article>
      <section className="timeline"><h2>Perjalanan pesanan</h2><ol>{order.history.map(record=><li key={record.event_type} className={recent.includes(record.event_type)?'fresh-event':undefined}>
        <details><summary><span className="dot"><Icon name={record.event_type.includes('declined')?'close':record.event_type.includes('uncertain')?'time':'check'} size={13}/></span>
          <time dateTime={record.occurred_at} title={dateWib(record.occurred_at)}>{timeWib(record.occurred_at)}</time><strong>{messages[record.event_type]??'Pesanan diperbarui'}</strong><span className="service">{record.source.split('/').at(-1)}</span>
        </summary><div className="event-data"><div>{dateWib(record.occurred_at)}</div><div>{record.event_type}</div><div>Korelasi {id}</div><div>Percobaan {record.delivery_attempt ?? 1}</div>
          {Math.abs(Date.parse(record.received_at)-Date.parse(record.occurred_at))>1000&&<div>Diterima {dateWib(record.received_at)}</div>}
        </div></details>
      </li>)}</ol></section>
    </div>}
  </>;
}
createRoot(document.getElementById('root')!).render(<App/>);

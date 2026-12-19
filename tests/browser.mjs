import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '../apps/store/node_modules/playwright/index.mjs';

const url=process.env.LAB_URL;
if(!url)throw new Error('LAB_URL required');
const evidence=process.env.RABBITLAB_BROWSER_EVIDENCE || 'evidence/local/browser';
await mkdir(evidence,{recursive:true});
const executablePath=process.env.CHROMIUM_EXECUTABLE;
const browser=await chromium.launch({headless:true,executablePath});
const operator=process.env.OPERATOR_TOKEN;
async function audit(page,label){
  if(!process.env.AXE_SCRIPT)return;
  await page.addScriptTag({path:process.env.AXE_SCRIPT});
  const violations=await page.evaluate(async()=>{
    const result=await window.axe.run({runOnly:['wcag2a','wcag2aa','wcag21aa']});
    return result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]);
  });
  assert.deepEqual(violations,[],label);
}
async function hoverStyle(locator){
  await locator.hover();
  return locator.evaluate(async el=>{
    await Promise.all(el.getAnimations().map(animation=>animation.finished));
    const style=getComputedStyle(el);
    return [style.backgroundColor,style.color,style.boxShadow];
  });
}
async function bounded(page){
  assert.deepEqual(await page.locator('body *').evaluateAll(elements=>elements
    .filter(el=>/mono/i.test(getComputedStyle(el).fontFamily))
    .map(el=>el.tagName)),[],'unexpected monospace font');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');
  assert.ok(await page.locator('.product h2').evaluateAll(titles=>titles.every(title=>title.scrollWidth<=title.clientWidth+1)), 'product title overflow');
  await page.locator('img').evaluateAll(images=>Promise.all(images.map(async image=>{
    image.loading='eager';
    await image.decode();
    if(!image.naturalWidth)throw new Error('Gambar gagal dimuat '+image.src);
  })));
}
try {
  const states=await browser.newPage({viewport:{width:390,height:844}});
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  await states.route('**/api/v1/catalog',async route=>{
    await pending;
    await route.fulfill({status:503,body:''});
  },{times:1});
  await states.goto(url,{waitUntil:'domcontentloaded'});
  await states.locator('main').getByText('Memuat produk dan stok…').waitFor();
  release();
  await states.locator('main').getByText('Katalog belum bisa dimuat.').waitFor();
  await states.getByRole('button',{name:'Coba lagi'}).click();
  await states.getByRole('button',{name:'Lihat Logitech MX Master 3S'}).click();
  await states.getByRole('dialog').getByRole('heading',{name:'Logitech MX Master 3S'}).waitFor();
  await states.keyboard.press('Escape');
  await states.getByRole('button',{name:'Favorit Apple Magic Keyboard'}).click();
  await states.getByRole('button',{name:'Favorit',exact:true}).click();
  await states.reload();
  await states.locator('.product').first().waitFor();
  assert.equal(await states.locator('.product').count(),1);
  await states.locator('nav').getByText('Produk').click();
  assert.equal(await states.locator('.product').count(),50);
  await states.getByRole('button',{name:'Favorit',exact:true}).click();
  await states.getByRole('button',{name:'Favorit Apple Magic Keyboard'}).click();
  await states.getByText('Belum ada favorit').waitFor();
  await states.getByRole('button',{name:'Lihat semua produk'}).click();
  await states.getByRole('textbox',{name:'Cari produk'}).fill('tidak-ada-produk');
  await states.getByText('Produk tidak ditemukan').waitFor();
  await states.getByRole('button',{name:'Lihat semua produk'}).click();
  await states.locator('.cart-toggle').click();
  await states.getByRole('button',{name:'Pilih produk'}).click();
  await states.locator('article h2 a:focus').waitFor();
  await states.goto(url+'/pesanan');
  await states.getByText('Belum ada pesanan.').waitFor();
  await states.getByRole('link',{name:'Mulai belanja'}).click();
  await states.locator('nav').getByText('Pesanan').click();
  const searchBox=states.getByRole('textbox',{name:'Cari produk'});
  await searchBox.fill('MX Master');
  await searchBox.press('Enter');
  await states.locator('.product').first().waitFor();
  assert.equal(await states.locator('.product').count(),1);
  await states.getByRole('button',{name:'Favorit',exact:true}).click();
  await states.reload();
  assert.equal(new URL(states.url()).search,'');
  await states.getByText('Belum ada favorit').waitFor();
  await states.close();
  const motionPage=await browser.newPage({viewport:{width:1440,height:970},reducedMotion:'no-preference'});
  await motionPage.goto(url);
  await motionPage.locator('.product').last().waitFor();
  await motionPage.locator('html.lenis').waitFor();
  await motionPage.getByRole('button',{name:'Slide 2, Keyboard',pressed:true}).waitFor({timeout:10000});
  assert.equal(await motionPage.getByRole('button',{name:/Jeda karusel|Putar karusel/}).count(),0);
  await motionPage.locator('.hero-slide[data-motion]').first().waitFor({state:'detached'});
  await motionPage.emulateMedia({reducedMotion:'reduce'});
  await motionPage.getByRole('button',{name:'Slide 2, Keyboard'}).focus();
  await motionPage.getByRole('button',{name:'Lihat Yunzii Wood68'}).waitFor();
  await motionPage.keyboard.press('ArrowLeft');
  await motionPage.waitForFunction(()=>{
    const outgoing=document.querySelector('.hero-slide[data-motion=exit]');
    const incoming=document.querySelector('.hero-slide[data-motion=enter]');
    if(!incoming||!outgoing)return false;
    const x=incoming.getBoundingClientRect().x;
    return x<0&&outgoing.getBoundingClientRect().x>0&&Math.abs(incoming.getBoundingClientRect().right-outgoing.getBoundingClientRect().left)<1;
  });
  await motionPage.locator('.hero-slide[data-motion]').first().waitFor({state:'detached'});
  await motionPage.getByRole('link',{name:'Jelajahi produk'}).click();
  await motionPage.waitForFunction(()=>scrollY>0&&document.querySelector('#katalog').getBoundingClientRect().top>100);
  await motionPage.waitForFunction(()=>!document.documentElement.classList.contains('lenis-scrolling')&&Math.abs(document.querySelector('#katalog').getBoundingClientRect().top-document.querySelector('header').offsetHeight)<2);
  assert.equal(await motionPage.locator('.tools h2').innerText(),'Katalog');
  for(let batch=1;batch<=3;batch++){
    const before=await motionPage.evaluate(()=>document.body.scrollHeight);
    await motionPage.evaluate(y=>scrollTo({top:y-1200,behavior:'instant'}),before);
    const next=motionPage.locator('[data-batch="'+batch+'"]');
    await next.waitFor();
    assert.ok(await motionPage.evaluate(()=>document.body.scrollHeight)>before);
    const target=await next.evaluate(el=>el.getBoundingClientRect().top+scrollY+120);
    await motionPage.evaluate(y=>scrollTo({top:y,behavior:'instant'}),target);
    await motionPage.waitForFunction(()=>!document.documentElement.classList.contains('lenis-scrolling'));
    assert.ok(await motionPage.evaluate(y=>Math.abs(scrollY-y)<2,target),'Posisi gulir meloncat saat daftar bertambah');
  }
  assert.ok(await motionPage.locator('.product-grid').count()<=3);
  await motionPage.getByRole('button',{name:'Kembali ke atas'}).click();
  await motionPage.waitForFunction(()=>scrollY===0&&!document.documentElement.classList.contains('lenis-scrolling'));
  await motionPage.mouse.wheel(0,600);
  await motionPage.waitForFunction(()=>scrollY>0&&scrollY<600);
  await motionPage.waitForFunction(()=>Math.abs(scrollY-600)<2&&!document.documentElement.classList.contains('lenis-scrolling'));
  const newCard=motionPage.locator('.product[data-sku="GLORIOUS-MODEL-O-CLASSIC"]');
  await newCard.locator('.photo').hover({position:{x:45,y:80}});
  await motionPage.waitForFunction(()=>{
    const photo=document.querySelector('.product .photo:hover');
    return photo&&getComputedStyle(photo.querySelector('.expand')).opacity==='1'
      &&parseFloat(getComputedStyle(photo.querySelector('img')).translate)>0;
  });
  await newCard.locator('.photo').click();
  await motionPage.locator('html:not(.lenis)').waitFor();
  await motionPage.keyboard.press('Escape');
  await motionPage.locator('html.lenis').waitFor();
  await motionPage.emulateMedia({reducedMotion:'no-preference'});
  await motionPage.locator('html.lenis').waitFor();
  await motionPage.locator('.product').evaluateAll(cards=>localStorage.setItem('rabbitlab.cart',
    JSON.stringify(Object.fromEntries(cards.slice(0,21).map(card=>[card.dataset.sku,1])))));
  await motionPage.goto(url+'/keranjang');
  await motionPage.getByText(/Maksimal 20 jenis/).waitFor();
  assert.equal(await motionPage.locator('a.checkout').count(),0);
  await motionPage.locator('.remove').first().click();
  await motionPage.getByText('Lanjut ke checkout').waitFor();
  await motionPage.close();
  for (const [width,height] of [[390,844],[768,1024],[1440,900],[320,800]]) {
    const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
    const page=await context.newPage();
    await page.goto(url);
    for(const name of ['Apple Magic Keyboard','Logitech MX Master 3S','Audio-Technica ATH-M50']) {
      await page.getByRole('heading',{name,exact:true}).waitFor();
    }
    await bounded(page);
    assert.equal(await page.locator('.product').count(),50);
    assert.equal(await page.locator('.product img').evaluateAll(imgs=>new Set(imgs.map(img=>img.src)).size),50);
    assert.equal(await page.getByText('Kredit foto').count(),0);
    if(width===390)await audit(page,'katalog');
    assert.equal(await page.getByText('Mode simulasi').count(),0);
    assert.equal(await page.locator('main').evaluate(el=>el.clientWidth===document.documentElement.clientWidth),true);
    await page.screenshot({path:`${evidence}/catalog-${width}.png`,fullPage:true});
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Langsung ke konten');
    await page.getByRole('button',{name:/Keranjang/}).click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({state:'hidden'});
    assert.match(await page.evaluate(()=>document.activeElement?.textContent??''),/Keranjang|\(0\)/);
    const opener=page.getByRole('button',{name:'Perbesar foto Apple Magic Keyboard'});
    const gallery=page.getByRole('dialog',{name:'Galeri produk'});
    await opener.click();
    await gallery.waitFor();
    await gallery.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
    if(width===390)await audit(page,'galeri');
    await page.keyboard.press('ArrowRight');
    await gallery.getByRole('heading',{name:'Logitech MX Master 3S'}).waitFor();
    await gallery.locator('img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    await gallery.locator('.thumbnails').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
    assert.ok(await gallery.evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(width===1440||width===390)await page.screenshot({path:`${evidence}/gallery-${width}.png`});
    await page.keyboard.press('Escape');
    assert.ok(await opener.evaluate(el=>el===document.activeElement));
    const filters=page.getByRole('group',{name:'Kategori'});
    for(const [label,name] of [['Keyboard','Apple Magic Keyboard'],['Mouse','Logitech MX Master 3S'],['Audio','Audio-Technica ATH-M50']]){
      await filters.getByRole('button',{name:label}).click();
      assert.ok((await page.locator('article h2').allTextContents()).includes(name));
      assert.equal(await page.getByRole('article').count(),label==='Audio'?16:17);
      await bounded(page);
    }
    await filters.getByRole('button',{name:'Semua'}).click();
    assert.equal(await page.getByRole('article').count(),50);
    const sort=page.getByRole('combobox',{name:'Urutkan'});
    await sort.click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('article h2').first().textContent(),'Logitech MX Master 3S');
    await sort.click();
    await page.getByRole('option',{name:'Rekomendasi'}).click();
    await page.getByRole('textbox',{name:'Cari produk'}).fill('airpods');
    assert.equal(await page.locator('article h2').textContent(),'Apple AirPods Pro');
    await page.getByRole('button',{name:'Hapus pencarian'}).click();
    if(width===1440){
      const control=await hoverStyle(sort);
      assert.deepEqual(control.slice(0,2),['rgb(22, 74, 236)','rgb(255, 255, 255)']);
      assert.deepEqual(await hoverStyle(page.locator('.cart-toggle')),control);
      assert.deepEqual(await hoverStyle(filters.getByRole('button',{name:'Audio'})),control);
      await sort.click();
      const option=await hoverStyle(page.getByRole('option',{name:'Harga tertinggi'}));
      assert.deepEqual(option.slice(0,2),control.slice(0,2));
      await page.keyboard.press('Escape');
      for(const card of (await page.locator('.product').all()).filter((_,i)=>[0,1,2,7,8,9,20].includes(i))){
        await card.hover();
        await card.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
        assert.equal(await card.evaluate(el=>getComputedStyle(el).translate),'0px -2px');
        assert.ok(await card.locator('.photo img').evaluate(img=>parseFloat(getComputedStyle(img).scale)>1));
      }
      await page.mouse.move(0,0);
      const zoom=await page.addStyleTag({content:'html { zoom: 2; }'});
      await bounded(page);
      await zoom.evaluate(element=>element.remove());
    }
    const cardLayout=()=>page.locator('.product .product-bottom').evaluateAll(rows=>
      rows.map(row=>[row.offsetTop,row.offsetHeight,row.offsetParent.offsetHeight]));
    const beforeAdd=await cardLayout();
    await page.locator('.quick-add').first().click();
    await page.getByRole('button',{name:'Kurangi Apple Magic Keyboard'}).click();
    assert.equal(await page.locator('.cart-toggle').innerText(),'(0)');
    assert.deepEqual(await cardLayout(),beforeAdd);
    await opener.click();
    await gallery.getByRole('button',{name:'Tambah',exact:true}).click();
    await page.locator('.product .in-cart').waitFor();
    assert.deepEqual(await cardLayout(),beforeAdd,'Menambah barang menggeser harga atau tinggi kartu');
    await gallery.getByRole('button',{name:'1 di keranjang'}).click();
    await page.getByRole('dialog',{name:'Keranjang'}).getByText('Apple Magic Keyboard').waitFor();
    const bag=page.getByRole('dialog',{name:'Keranjang'});
    await bag.getByRole('link',{name:'Lihat keranjang'}).click();
    await page.locator('main .cart-lines').waitFor();
    if(width===390)await audit(page,'keranjang');
    await bounded(page);
    if(width===390||width===1440)await page.screenshot({path:`${evidence}/cart-${width}.png`,fullPage:true});
    await page.getByRole('link',{name:'Lanjut ke checkout'}).click();
    await page.getByRole('button',{name:'Buat pesanan'}).waitFor();
    if(width===390)await audit(page,'checkout');
    await bounded(page);
    if(width===390||width===1440)await page.screenshot({path:`${evidence}/checkout-${width}.png`,fullPage:true});
    await page.getByRole('link',{name:'Ubah',exact:true}).click();
    await page.getByRole('button',{name:'Hapus Apple Magic Keyboard'}).click();
    await page.getByText('Keranjang masih kosong').first().waitFor();
    await page.locator('.suggestions a').first().click();
    await page.locator('.product-detail').waitFor();
    if(width===390)await audit(page,'halaman produk');
    await bounded(page);
    if(width===390||width===1440)await page.screenshot({path:`${evidence}/product-${width}.png`,fullPage:true});
    await page.locator('.product-detail').getByRole('button',{name:'Tambah',exact:true}).click();
    const detail=page.locator('.product-detail');
    assert.equal(await detail.locator('.primary').count(),1);
    assert.equal(await detail.locator('.cart-marker').count(),0);
    await detail.getByRole('button',{name:'Tambah jumlah'}).click();
    assert.equal(await detail.locator('output').innerText(),'2');
    assert.match(await detail.locator('.item-summary strong').innerText(),/1.598.000/);
    await detail.getByRole('button',{name:'Kurangi jumlah'}).click();
    await detail.getByRole('button',{name:'Hapus dari keranjang'}).click();
    await detail.getByRole('button',{name:'Tambah',exact:true}).click();
    await bounded(page);
    await detail.getByRole('link',{name:'Lihat keranjang'}).click();
    await page.locator('main .cart-lines li').waitFor();
    await context.close();
  }
  const context=await browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write']});
  const page=await context.newPage();
  await page.goto(url);
  await page.getByRole('article').filter({has:page.getByRole('heading',{name:'Apple Magic Keyboard'})}).getByRole('button',{name:'Tambah',exact:true}).click();
  await page.getByRole('button',{name:'Audio',exact:true}).click();
  await page.locator('.cart-toggle').click();
  const desktop=page.getByRole('dialog',{name:'Keranjang'});
  await desktop.getByRole('button',{name:'Tambah Apple Magic Keyboard'}).click();
  assert.match(await desktop.locator('.total').textContent(),/1\.598\.000/);

  // Commit against the real API, then discard the first browser response.
  let key;
  let orderId;
  let submissions=0;
  await page.route('**/api/v1/orders',async route=>{
    if(route.request().method()!=='POST'){await route.continue();return;}
    const headers=route.request().headers();
    submissions++;
    if(submissions===1) {
      key=headers['idempotency-key'];
      const res=await route.fetch();
      assert.equal(res.status(),202);
      orderId=(await res.json()).id;
      await route.abort();
    }else{
      assert.equal(headers['idempotency-key'],key);
      await route.continue();
    }
  });
  await desktop.getByRole('link',{name:'Lanjut ke checkout'}).click();
  await page.getByRole('button',{name:'Buat pesanan'}).click();
  await page.getByText('Respons belum diterima.',{exact:false}).waitFor();
  await page.reload();
  await page.getByRole('button',{name:'Coba lagi'}).click();
  await page.waitForURL('**/pesanan/*');
  assert.match(page.url(),new RegExp(orderId+'$'));
  await page.reload();
  await page.getByText('Pesanan selesai',{exact:true}).first().waitFor({timeout:20000});
  await page.getByText('Pesan masuk kotak uji.').waitFor({timeout:20000});
  const steps=page.locator('.timeline summary');
  const delays=await steps.evaluateAll(rows=>rows.map(row=>{
    const style=getComputedStyle(row);
    return style.animationName==='step-enter'?parseFloat(style.animationDelay):-1;
  }));
  assert.ok(delays.length>1 && delays[0]===0 && delays[1]>0 && delays.every(delay=>delay>=0));
  await page.locator('.timeline').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
  await steps.first().click();
  await page.locator('.timeline details[open] .event-data').waitFor();
  await audit(page,'detail pesanan');
  await steps.first().click();
  await page.getByRole('button',{name:'Salin nomor pesanan'}).click();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),orderId);
  await page.screenshot({path:`${evidence}/order-1440.png`,fullPage:true});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();
  await steps.first().waitFor();
  assert.ok(await steps.evaluateAll(rows=>rows.every(row=>getComputedStyle(row).animationName==='step-enter'
    && getComputedStyle(row.querySelector('.dot')).animationName==='mark')));
  await page.locator('.timeline').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
  await page.setViewportSize({width:390,height:844});
  await bounded(page);
  await page.screenshot({path:`${evidence}/order-390.png`,fullPage:true});
  await page.emulateMedia({media:'print'});
  assert.ok(await page.locator('.receipt').isVisible());
  assert.ok(await page.locator('.timeline').isHidden());
  await page.emulateMedia({media:'screen'});
  await page.getByRole('link',{name:'Semua pesanan'}).click();
  await page.locator('.purchase-item').first().waitFor();
  await audit(page,'riwayat pesanan');
  const status=page.getByRole('combobox',{name:'Status'});
  await status.click();
  await page.getByRole('option',{name:'Pesanan selesai'}).click();
  const orderFilter=page.getByPlaceholder('Cari nomor pesanan');
  await orderFilter.focus();
  assert.equal(await orderFilter.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
  await orderFilter.fill(orderId.slice(0,8));
  await page.getByRole('button',{name:'Cari'}).click();
  await page.locator('.purchase-item').getByText('Apple Magic Keyboard').waitFor();
  for(const width of [390,1440,320]){
    await page.setViewportSize({width,height:900});
    await bounded(page);
    await page.screenshot({path:`${evidence}/orders-${width}.png`,fullPage:true});
  }
  await page.getByText('Lihat detail').click();
  await page.waitForURL('**/pesanan/'+orderId);
  await page.setViewportSize({width:390,height:844});
  const outsider=await browser.newContext();
  const outsiderPage=await outsider.newPage();
  await outsiderPage.goto(page.url());
  await outsiderPage.getByText('Pesanan tidak tersedia untuk sesi ini.').waitFor();
  await outsider.close();
  await page.getByRole('button',{name:'Beli lagi'}).click();
  await page.locator('main .cart-lines li').waitFor();
  assert.equal(await page.locator('main .quantity span').textContent(),'2');
  await page.getByRole('navigation').getByText('Pesanan').click();
  await page.getByRole('button',{name:'Keranjang (2)'}).click();
  await page.getByRole('dialog').getByText('Apple Magic Keyboard').waitFor();

  if(operator){
    const session=await context.request.post(url+'/api/v1/session',{headers:{origin:url,authorization:'Bearer '+operator},data:{demo:2}});
    assert.equal(session.status(),200);
    const submit=await context.request.post(url+'/api/v1/orders',{headers:{origin:url,authorization:'Bearer '+operator,'idempotency-key':crypto.randomUUID()},data:{mode:'decline',items:[{sku:'ORBIT-MINI',quantity:1}]}});
    assert.equal(submit.status(),202);
    await page.goto(url+'/pesanan/'+(await submit.json()).id);
    await page.getByText('Stok sudah dikembalikan.').waitFor({timeout:20000});
    const deferred=await context.request.post(url+'/api/v1/orders',{headers:{origin:url,authorization:'Bearer '+operator,'idempotency-key':crypto.randomUUID()},data:{mode:'notification-delay',items:[{sku:'ORBIT-MINI',quantity:1}]}});
    assert.equal(deferred.status(),202);
    await page.goto(url+'/pesanan/'+(await deferred.json()).id);
    await page.getByText('Notifikasi akan dicoba lagi',{exact:false}).first().waitFor({timeout:20000});
    await context.setOffline(true);
    await page.getByText('Koneksi terputus.',{exact:false}).waitFor({timeout:14000});
    await page.getByText('Pesanan selesai',{exact:true}).first().waitFor();
    await context.setOffline(false);
    await page.getByRole('button',{name:'Coba lagi'}).click();
    await page.getByText('Koneksi terputus.',{exact:false}).waitFor({state:'hidden'});
  }
  console.log('LULUS Playwright: kondisi kosong dan gagal, hover, dropdown, 50 SKU, keranjang, checkout, riwayat, beli lagi, empat viewport, filter aktivitas, fokus drawer, respons 202 putus, key tetap, reload, isolasi, salin nomor');
  if(operator)console.log('LULUS skenario operator: decline, notifikasi tertunda, offline');
  if(process.env.AXE_SCRIPT)console.log('LULUS pemeriksaan otomatis axe pada tujuh tampilan');
} finally { await browser.close(); }

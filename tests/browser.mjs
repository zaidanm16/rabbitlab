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
async function bounded(page){
  assert.deepEqual(await page.locator('body *').evaluateAll(elements=>elements
    .filter(el=>/mono/i.test(getComputedStyle(el).fontFamily))
    .map(el=>el.tagName)),[],'unexpected monospace font');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');
  assert.ok(await page.locator('.product h2').evaluateAll(titles=>titles.every(title=>title.scrollWidth<=title.clientWidth+1)), 'product title overflow');
  await page.locator('.product .photo img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
  assert.equal(await page.locator('img').evaluateAll(images=>images.every(image=>image.complete&&image.naturalWidth>0)),true,'asset missing');
}
try {
  for (const [width,height] of [[390,844],[768,1024],[1440,900],[320,800]]) {
    const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
    const page=await context.newPage();
    await page.goto(url);
    for(const name of ['Apple Magic Keyboard','Logitech MX Master 3S','Audio-Technica ATH-M50']) {
      await page.getByRole('heading',{name,exact:true}).waitFor();
    }
    await bounded(page);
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
    const filters=page.getByRole('group',{name:'Pilih aktivitas'});
    for(const [label,name] of [['Mengetik','Apple Magic Keyboard'],['Navigasi','Logitech MX Master 3S'],['Audio','Audio-Technica ATH-M50']]){
      await filters.getByRole('button',{name:label}).click();
      assert.equal(await page.locator('article h2').textContent(),name);
      await bounded(page);
    }
    await filters.getByRole('button',{name:'Semua'}).click();
    assert.equal(await page.getByRole('article').count(),3);
    if(width===1440){
      for(const card of await page.locator('.product').all()){
        await card.hover();
        await card.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
        assert.equal(await card.evaluate(el=>getComputedStyle(el).translate),'0px -4px');
        assert.ok(await card.locator('.photo img').evaluate(img=>parseFloat(getComputedStyle(img).scale)>1));
      }
      await page.mouse.move(0,0);
      const zoom=await page.addStyleTag({content:'html { zoom: 2; }'});
      await bounded(page);
      await zoom.evaluate(element=>element.remove());
    }
    await context.close();
  }
  const context=await browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write']});
  const page=await context.newPage();
  await page.goto(url);
  await page.getByRole('article').filter({has:page.getByRole('heading',{name:'Apple Magic Keyboard'})}).getByRole('button',{name:'Tambah',exact:true}).click();
  await page.getByRole('button',{name:'Audio',exact:true}).click();
  const desktop=page.locator('.desktop-basket');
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
  await desktop.getByRole('button',{name:'Buat pesanan'}).click();
  await desktop.getByText('Respons belum diterima.',{exact:false}).waitFor();
  await page.reload();
  await desktop.getByRole('button',{name:'Coba lagi'}).click();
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
  await steps.first().click();
  await page.getByRole('button',{name:'Salin nomor pesanan'}).click();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),orderId);
  await page.screenshot({path:`${evidence}/order-1440.png`,fullPage:true});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();
  await steps.first().waitFor();
  assert.ok(await steps.evaluateAll(rows=>rows.every(row=>getComputedStyle(row).animationName==='step-enter'
    && getComputedStyle(row.querySelector('.dot')).animationName==='step-mark')));
  await page.locator('.timeline').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
  await page.setViewportSize({width:390,height:844});
  await bounded(page);
  await page.screenshot({path:`${evidence}/order-390.png`,fullPage:true});
  const outsider=await browser.newContext();
  const outsiderPage=await outsider.newPage();
  await outsiderPage.goto(page.url());
  await outsiderPage.getByText('Pesanan tidak tersedia untuk sesi ini.').waitFor();
  await outsider.close();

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
  console.log('LULUS Playwright: empat viewport, filter aktivitas, fokus drawer, respons 202 putus, key tetap, reload, isolasi, decline, notifikasi tertunda, offline, salin nomor');
} finally { await browser.close(); }

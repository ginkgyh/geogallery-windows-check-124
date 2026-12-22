'use strict';
const {chromium}=require('playwright-core');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const url=process.env.TEST_JOIN, permit=process.env.TEST_PERMIT;
delete process.env.TEST_JOIN;
delete process.env.TEST_PERMIT;
delete process.env.DEBUG;
let step='test configuration';
function ok(label){console.log('PASS '+label)}
function fail(){console.log('FAIL '+step);process.exitCode=1}
process.on('unhandledRejection',fail);
(async()=>{
  assert.equal(process.platform,'win32');
  const u=new URL(url);
  assert.equal(u.hostname,'ginkgyh.github.io');
  assert(u.protocol==='https:'&&!u.search&&!u.username&&!u.password&&!u.port&&u.pathname==='/unison-gallery/');
  assert.match(u.hash,/^#gg2=gg-[a-f0-9]{40}\.[A-Za-z0-9_-]{87}$/);
  assert.match(permit,/^GG-(?:[A-Z2-7]{4}-){6}[A-Z2-7]{2}$/);
  const executables=[
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe'
  ].filter(x=>fs.existsSync(x));
  assert(executables.length>0);
  const selected=[executables.find(x=>x.includes('Edge')),executables.find(x=>x.includes('Chrome'))];
  let passed=0;
  for(const executablePath of selected.filter(Boolean)){
    step='launch Windows browser';
    const browser=await chromium.launch({executablePath,headless:true,args:['--no-proxy-server','--disable-extensions','--disable-component-update','--disable-sync','--disable-background-networking']});
    const ctx=await browser.newContext({acceptDownloads:false,ignoreHTTPSErrors:false,serviceWorkers:'block'});
    const page=await ctx.newPage();
    try{
      ok(executablePath.includes('Edge')?'Windows Edge':'Windows Chrome');
      page.setDefaultTimeout(20000);
      await page.addInitScript(()=>{
        const Native=window.RTCPeerConnection;
        window.testConnections=[];
        const events=window.testEvents=[];
        const describe=line=>{
          const parts=line.split(' '),address=parts[4]||'';
          const type=['host','srflx','prflx','relay'].find(v=>parts[7]===v)||'other';
          return type+'-'+(address.endsWith('.local')?'mdns':address.includes(':')?'v6':'v4')
        };
        window.RTCPeerConnection=window.webkitRTCPeerConnection=class extends Native{
          constructor(options){
            super(options);window.testConnections.push(this);
            this.addEventListener('icecandidate',e=>{if(e.candidate)events.push('local '+describe(e.candidate.candidate))});
            this.addEventListener('icecandidateerror',e=>events.push('STUN error '+Number(e.errorCode)));
            this.addEventListener('iceconnectionstatechange',()=>events.push('ice '+this.iceConnectionState));
            this.addEventListener('signalingstatechange',()=>events.push('signal '+this.signalingState));
          }
          addIceCandidate(v,...args){
            if(v?.candidate)events.push('remote '+describe(v.candidate));
            return super.addIceCandidate(v,...args)
          }
          setRemoteDescription(d,...args){
            for(const line of (d?.sdp||'').split('\n'))if(line.startsWith('a=candidate:'))events.push('sdp '+describe(line.trim()));
            return super.setRemoteDescription(d,...args)
          }
        };
      });
      step='public page and TLS';
      const doc=await page.goto(url,{timeout:35000,waitUntil:'domcontentloaded'});
      console.log('Document HTTP '+doc.status());
      assert(doc.ok()&&page.url()===url&&(await doc.securityDetails())?.protocol.startsWith('TLS'));
      ok('No browser proxy, trusted HTTPS, exact project invitation preserved');
      step='authenticated host handshake';
      await page.waitForSelector('.gg-start [role=alert], #ggs-permit-input',{timeout:135000});
      assert(await page.locator('#ggs-permit-input').count()===1);
      ok('Pinned owner signature and DTLS');
      step='access boundary before login';
      assert.equal(await page.evaluate(async()=>(await fetch('/api/list')).status),403);
      ok('Anonymous access denied');
      step='synthetic sign-in';
      await page.fill('#ggs-name','Windows synthetic QA');
      await page.fill('#ggs-permit-input',permit);
      await page.locator('button[type=submit]').click();
      await page.waitForFunction(()=>document.querySelector('.gg-card img')?.naturalWidth>0);
      ok('Read-only sign-in and visible thumbnail');
      step='all bands and point query';
      const valid=await page.evaluate(async()=>{
        const index=await (await fetch('/api/list')).json();
        if(index.role!=='read'||index.items.length!==2||index.items.some(f=>'path' in f))return false;
        const tif=index.items.find(f=>f.name==='sample.tif'),png=index.items.find(f=>f.name==='sample.png');
        if(tif?.count!==4||png?.count!==3)return false;
        const id=tif.id;
        const point=await(await fetch('/api/point/'+id+'?x=0&y=0')).json();
        if(JSON.stringify(point.values)!=='[0,512,1024,1536]')return false;
        for(let band=1;band<=4;band++){
          const response=await fetch('/api/map/'+id+'?band='+band+'&shape=320,160');
          if(!response.ok)return false;
          const bitmap=await createImageBitmap(await response.blob());
          if(bitmap.width<16||bitmap.height<8)return false;
          bitmap.close();
        }
        const meta=await (await fetch('/api/meta/'+png.id)).json();
        if(!meta.geo||meta.crs!=='EPSG:4326'||JSON.stringify(meta.bounds)!=='[0,0,32,16]')return false;
        const native=await fetch('/api/map/'+png.id+'?display=original&w=64&h=32');
        if(!native.ok||JSON.parse(native.headers.get('X-GeoGallery-Scale')).mode!=='original')return false;
        const image=await createImageBitmap(await native.blob()),canvas=document.createElement('canvas');
        canvas.width=64;canvas.height=32;
        const context=canvas.getContext('2d');context.drawImage(image,0,0);image.close();
        if(JSON.stringify([...context.getImageData(0,0,1,1).data])!=='[12,34,56,255]')return false;
        const target='?lon=12&lat=8';
        const a=await (await fetch('/api/locate/'+id+target)).json();
        const b=await (await fetch('/api/locate/'+png.id+target)).json();
        if(JSON.stringify(a)!==JSON.stringify(b))return false;
        return (await fetch('/api/original/'+id)).status===403&&(await fetch('/api/original/'+png.id)).status===403&&(await fetch('/api/sharing')).status===403
      });
      assert(valid);
      ok('Four TIFF band decodes, original PNG color and matching geographic coordinates, restricted originals');
      step='viewer';
      await page.evaluate(()=>showFile(G.items.find(f=>f.name==='sample.tif').id));
      await page.locator('#v-memberinfo').waitFor();
      await page.waitForFunction(()=>document.querySelector('#gg-viewer canvas')?.width>0);
      ok('Windows viewer canvas');
      step='mixed TIFF and PNG comparison';
      await page.evaluate(()=>{
        const fetchNative=window.fetch;
        window.testMapBoxes=[];
        window.fetch=async function(url,opts){
          if(typeof url==='string'&&url.startsWith('/api/map/')){
            const u=new URL(url,location.origin);
            if(u.searchParams.has('box'))window.testMapBoxes.push([u.pathname.split('/').pop(),u.searchParams.get('box')])
          }
          return fetchNative(url,opts)
        }
      });
      await page.locator('[data-do="page:compare"]').click();
      await page.waitForFunction(()=>document.querySelectorAll('#gg-multi .mc-card[data-ready="1"]').length===2);
      await page.locator('#gg-multi [data-mc=add]').click();
      await page.locator('#mc-search').fill('sample.png');
      await page.locator('#mc-files [data-file]').first().click();
      await page.locator('#gg-multi [data-mc=applyFiles]').click();
      await page.waitForFunction(()=>document.querySelectorAll('#gg-multi .mc-card[data-ready="1"]').length===3);
      const pngCard=page.locator('#gg-multi .mc-card').nth(2);
      assert((await pngCard.locator('.mc-range').innerText()).includes('RGB'));
      assert.equal(await pngCard.locator('[data-mc=align]').count(),0);
      await pngCard.locator('[data-mc=in]').click();
      await page.waitForFunction(()=>document.querySelectorAll('#gg-multi .mc-card[data-ready="1"]').length===3);
      const synced=await page.evaluate(()=>{
        const tif=G.items.find(f=>f.name==='sample.tif').id,png=G.items.find(f=>f.name==='sample.png').id;
        const a=window.testMapBoxes.filter(row=>row[0]===tif).at(-1)?.[1];
        const b=window.testMapBoxes.filter(row=>row[0]===png).at(-1)?.[1];
        if(!a||!b)return false;
        const x=a.split(',').map(Number),y=b.split(',').map(Number);
        return x.every((v,i)=>Math.abs(v-y[i])<.004)&&(x[2]-x[0]<.96||x[3]-x[1]<.96)
      });
      assert(synced);
      ok('Three comparison panes, TIFF numeric channels and original PNG synchronized over the same extent');
      step='verified selected direct path';
      const route=await page.evaluate(async()=>{
        for(let i=0;i<32;i++){
          const pc=window.testConnections.find(x=>x.connectionState==='connected');
          if(pc){
            const pair=pc.sctp?.transport?.iceTransport?.getSelectedCandidatePair?.();
            if(pair?.local?.type&&pair?.remote?.type)return [pair.local.type,pair.remote.type];
            const stats=await pc.getStats();
            const t=[...stats.values()].find(x=>x.type==='transport'&&x.selectedCandidatePairId);
            const p=stats.get(t?.selectedCandidatePairId);
            if(p?.state==='succeeded'){
              const types=[p.localCandidateId,p.remoteCandidateId].map(k=>stats.get(k)?.candidateType);
              if(types.every(Boolean))return types
            }
          }
          await new Promise(resolve=>setTimeout(resolve,250));
        }
        return null
      });
      assert(route?.length===2&&route.every(x=>['host','srflx','prflx'].includes(x)));
      ok('Direct channel '+route.join(' to '));
      passed++;
    }catch{
      console.log('Incomplete '+step);
      try{
        const counts=await page.evaluate(async()=>{
          const total={channels:0,host:0,srflx:0,prflx:0,relay:0,connected:0};
          total.events=(window.testEvents||[]).slice(0,25);
          for(const pc of window.testConnections||[]){
            total.channels++;
            if(pc.connectionState==='connected')total.connected++;
            for(const r of (await pc.getStats()).values()){
              if(r.type==='local-candidate'&&Object.hasOwn(total,r.candidateType))total[r.candidateType]++;
            }
          }
          return total
        });
        console.log('ICE counts '+JSON.stringify(counts))
      }catch{}
    }finally{await browser.close()}
  }
  step='both Windows browsers required';
  if(passed!==selected.length)fail();
  else ok('Both Windows browsers independently opened the shared fixture')
})().catch(fail);

const { chromium } = require('playwright');
const path = require('path');
const root = path.resolve(__dirname, '..');
(async () => {
  const browser = await chromium.launch({headless:true,args:['--no-sandbox','--enable-webgl','--ignore-gpu-blocklist','--use-gl=angle','--use-angle=swiftshader']});
  const page = await browser.newPage({viewport:{width:393,height:852},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  try {
    await page.setContent('<html><body style="margin:0;background:#10251d"><section id="monopoly"><div class="board-stage" style="width:100%;height:490px;position:relative;overflow:hidden"><div id="board" style="width:100%;height:100%"></div></div></section></body></html>');
    await page.addScriptTag({path:path.join(root,'app/src/main/assets/three/three.min.js')});
    await page.addScriptTag({path:path.join(root,'app/src/main/assets/three/board3d.js')});
    const result=await page.evaluate(async()=>{
      const positions=[];
      for(let c=10;c>=0;c--)positions.push([10,c]);
      for(let r=9;r>=0;r--)positions.push([r,0]);
      for(let c=1;c<=10;c++)positions.push([0,c]);
      for(let r=1;r<=9;r++)positions.push([r,10]);
      const names=Array.from({length:40},(_,i)=>'ملک '+(i+1));
      const prices=Array.from({length:40},(_,i)=>(i+1)*1000000);
      const colors=Array.from({length:40},(_,i)=>['#d84b45','#4587d8','#55a86a','#d6a644'][i%4]);
      window.renderMonopoly3D({pos:4,botPos:18,cash:1500,bot:1500,owned:{2:'me',7:'bot'},houses:{2:2}},positions,names,prices,colors);
      await new Promise(r=>setTimeout(r,1200));
      const canvas=document.querySelector('#board3dCanvas');
      const stage=document.querySelector('.board-stage');
      const gl=canvas&&(canvas.getContext('webgl2')||canvas.getContext('webgl'));
      let samples=[];
      if(gl){const px=new Uint8Array(4);for(let y of [80,180,280,380])for(let x of [60,150,240,330]){gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);samples.push([...px]);}}
      const colorsSeen=new Set(samples.map(x=>x.join(',')));
      window.setMonopolyCameraMode('smart');
      await new Promise(r=>setTimeout(r,350));
      window.setMonopolyCameraMode('overview');
      window.zoomMonopolyCamera(.1);
      await new Promise(r=>setTimeout(r,350));
      return {canvas:!!canvas,width:canvas?.width,height:canvas?.height,stageWidth:stage?.clientWidth,stageHeight:stage?.clientHeight,active:stage?.classList.contains('monopoly-3d-active'),webgl:!!gl,distinctPixelSamples:colorsSeen.size,samples:samples.length};
    });
    await page.screenshot({path:path.join(root,'monopoly3d-smoke.png'),fullPage:true});
    if(!result.canvas||result.width<100||result.height<100||!result.active||!result.webgl||result.distinctPixelSamples<2)throw new Error('3D smoke test failed: '+JSON.stringify(result));
    if(errors.length)throw new Error('Browser errors: '+errors.join(' | '));
    console.log('MONOPOLY_3D_SMOKE_PASS '+JSON.stringify(result));
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});

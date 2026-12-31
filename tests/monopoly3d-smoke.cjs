const { chromium } = require('playwright');
const path = require('path');
const { PNG } = require('pngjs');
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
      const dice3D=!!(window.rollMonopoly3DDice&&window.rollMonopoly3DDice(4,2));
      let diceState=null;
      for(let attempt=0;attempt<22;attempt++){
        diceState=window.__faravana3DStatus?.dice||null;
        if(diceState?.settled)break;
        await new Promise(r=>setTimeout(r,60));
      }
      const canvas=document.querySelector('#board3dCanvas');
      const stage=document.querySelector('.board-stage');
      const gl=canvas&&(canvas.getContext('webgl2')||canvas.getContext('webgl'));
      const canvasReady=!!canvas&&canvas.width>=100&&canvas.height>=100;
      window.setMonopolyCameraMode('smart');
      await new Promise(r=>setTimeout(r,350));
      window.setMonopolyCameraMode('overview');
      window.zoomMonopolyCamera(.1);
      await new Promise(r=>setTimeout(r,350));
      return {canvas:!!canvas,width:canvas?.width,height:canvas?.height,stageWidth:stage?.clientWidth,stageHeight:stage?.clientHeight,active:stage?.classList.contains('monopoly-3d-active'),webgl:!!gl,canvasReady,dice3D,diceState};
    });
    await page.screenshot({path:path.join(root,'monopoly3d-smoke.png'),fullPage:true});
    const canvasShot=await page.locator('#board3dCanvas').screenshot();
    const png=PNG.sync.read(canvasShot);
    const samples=[];
    for(let y of [0.2,0.4,0.6,0.8])for(let x of [0.2,0.4,0.6,0.8]){const i=(Math.floor(png.height*y)*png.width+Math.floor(png.width*x))*4;samples.push(`${png.data[i]},${png.data[i+1]},${png.data[i+2]}`);}
    result.distinctPixelSamples=new Set(samples).size;
    if(!result.canvas||!result.canvasReady||!result.active||!result.webgl||!result.dice3D||!result.diceState?.visible||!result.diceState?.settled||result.diceState.values[0]!==4||result.diceState.values[1]!==2||result.distinctPixelSamples<2)throw new Error('3D smoke test failed: '+JSON.stringify(result));
    if(errors.length)throw new Error('Browser errors: '+errors.join(' | '));
    console.log('MONOPOLY_3D_SMOKE_PASS '+JSON.stringify(result));
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});

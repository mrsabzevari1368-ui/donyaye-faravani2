(function(){
'use strict';
let scene,camera,renderer,stage,tiles=[],player,bot,raf=false,drag=null,angle=.65;
function label(text,color){
 const c=document.createElement('canvas');c.width=512;c.height=160;
 const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.font='bold 54px sans-serif';
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.direction='rtl';
 ctx.fillText(String(text),256,80,480);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
 const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true}));
 s.scale.set(.82,.25,1);return s;
}
function init(){
 stage=document.querySelector('.board-stage');
 if(!stage||!window.THREE)return false;
 stage.style.position='relative';stage.style.height='430px';
 stage.style.overflow='hidden';
 const old=stage.querySelector('#board3dCanvas');if(old)old.remove();
 const canvas=document.createElement('canvas');canvas.id='board3dCanvas';
 canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:2;touch-action:pan-y;';
 stage.appendChild(canvas);
 const oldBoard=document.getElementById('board');
 scene=new THREE.Scene();scene.background=new THREE.Color('#d9cfb5');
 camera=new THREE.PerspectiveCamera(42,1,.1,100);
 try{renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});}catch(e){console.warn('WebGL unavailable; using 2D board',e);canvas.remove();return false;}
 stage.classList.add('monopoly-3d-active');if(oldBoard)oldBoard.style.display='none';
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
 renderer.shadowMap.enabled=true;
 scene.add(new THREE.HemisphereLight(0xffffff,0x405344,2));
 const light=new THREE.DirectionalLight(0xffffff,2.4);
 light.position.set(-5,12,7);light.castShadow=true;scene.add(light);
 const base=new THREE.Mesh(new THREE.BoxGeometry(10.8,.35,10.8),
 new THREE.MeshStandardMaterial({color:0x07543b,roughness:.48}));
 base.position.y=-.12;base.receiveShadow=true;scene.add(base);
 const edge=new THREE.Mesh(new THREE.BoxGeometry(11,.12,11),
 new THREE.MeshStandardMaterial({color:0xd6ad55,metalness:.55,roughness:.3}));
 edge.position.y=-.31;scene.add(edge);
 const center=label('دنیای فراوانی', '#ffe6a3');
 center.position.set(0,.15,0);center.scale.set(3.2,.8,1);scene.add(center);
 player=makeToken(0x20d39a);bot=makeToken(0xf0a34a);
 scene.add(player,bot);
 const positions=window.boardPositions3D||[];
 for(let i=0;i<40;i++){
  const group=new THREE.Group();
  const tile=new THREE.Mesh(new THREE.BoxGeometry(.88,.2,.88),
   new THREE.MeshStandardMaterial({color:0xf4ead4,roughness:.55}));
  tile.castShadow=true;tile.receiveShadow=true;group.add(tile);
  const strip=new THREE.Mesh(new THREE.BoxGeometry(.78,.045,.13),
   new THREE.MeshStandardMaterial({color:0xc9a65a}));
  strip.position.set(0,.125,-.31);group.add(strip);
  const sprite=label('', '#173d2d');sprite.position.set(0,.19,.08);group.add(sprite);
  const r=positions[i]?positions[i][0]:0,c=positions[i]?positions[i][1]:0;
  group.position.set((c-5)*.95,.12,(r-5)*.95);
  scene.add(group);tiles.push({group,tile,strip,sprite});
 }
 const resize=()=>{const w=stage.clientWidth,h=stage.clientHeight;
  if(!w||!h)return;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);};
 if(window.ResizeObserver)new ResizeObserver(resize).observe(stage);
 else window.addEventListener('resize',resize);
 resize();
 canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId)});
 canvas.addEventListener('pointermove',e=>{if(!drag)return;angle+=(e.clientX-drag.x)*.008;drag={x:e.clientX,y:e.clientY};});
 canvas.addEventListener('pointerup',()=>drag=null);
 function loop(){raf=true;camera.position.set(Math.sin(angle)*13,10,Math.cos(angle)*13);camera.lookAt(0,0,0);renderer.render(scene,camera);requestAnimationFrame(loop)}
 loop();return true;
}
function makeToken(color){
 const g=new THREE.Group();
 const base=new THREE.Mesh(new THREE.CylinderGeometry(.19,.24,.15,24),new THREE.MeshStandardMaterial({color,metalness:.35,roughness:.3}));
 const top=new THREE.Mesh(new THREE.SphereGeometry(.19,20,16),new THREE.MeshStandardMaterial({color,metalness:.25,roughness:.25}));
 top.position.y=.23;base.castShadow=top.castShadow=true;g.add(base,top);return g;
}
window.renderMonopoly3D=function(game,positions,names,prices,colors){
 if(!scene&&!init())return;
 positions=positions||[];
 for(let i=0;i<tiles.length;i++){
  const t=tiles[i],owner=game.owned&&game.owned[i];
  t.tile.material.color.set(owner==='me'?0xb9f0d7:owner==='bot'?0xf3c58f:0xf4ead4);
  t.strip.material.color.set(colors[i]||0xc9a65a);
  t.sprite.material.map.dispose();
  const c=document.createElement('canvas');c.width=512;c.height=160;
  const ctx=c.getContext('2d');ctx.fillStyle='#173d2d';ctx.font='bold 48px sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.direction='rtl';
  ctx.fillText(String(names[i]||''),256,75,480);
  t.sprite.material.map=new THREE.CanvasTexture(c);t.sprite.material.map.colorSpace=THREE.SRGBColorSpace;
 }
 function place(token,index,offset){const p=positions[index]||[10,10];
  token.position.set((p[1]-5)*.95+offset,.38,(p[0]-5)*.95);
 }
 place(player,game.pos||0,-.17);place(bot,game.botPos||0,.17);
};
window.boardPositions3D=(function(){let a=[];for(let c=10;c>=0;c--)a.push([10,c]);for(let r=9;r>=0;r--)a.push([r,0]);for(let c=1;c<=10;c++)a.push([0,c]);for(let r=1;r<=9;r++)a.push([r,10]);return a;})();
})();

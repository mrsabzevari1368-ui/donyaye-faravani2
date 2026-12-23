(function(){
'use strict';

let scene,camera,renderer,stage,canvas,player,bot;
let tiles=[],buildings=[],angle=.72,drag=null,started=false;
let lastGame=null,lastPositions=null,lastNames=null,lastPrices=null,lastColors=null;

const GOLD=0xd9b45f;
const GREEN=0x07533c;
const CREAM=0xf5ebd5;

function mat(color,metalness=.1,roughness=.55){
 return new THREE.MeshStandardMaterial({color,metalness,roughness});
}

function textSprite(text,options={}){
 const c=document.createElement('canvas');
 c.width=512;c.height=192;
 const ctx=c.getContext('2d');
 ctx.clearRect(0,0,512,192);
 ctx.direction='rtl';
 ctx.textAlign='center';
 ctx.textBaseline='middle';
 ctx.fillStyle=options.color||'#153c2c';
 ctx.font=options.font||'bold 46px sans-serif';
 const lines=String(text||'').split('\n');
 lines.forEach((line,i)=>ctx.fillText(line,256,96+(i-(lines.length-1)/2)*54,480));
 const texture=new THREE.CanvasTexture(c);
 texture.colorSpace=THREE.SRGBColorSpace;
 const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthWrite:false}));
 sprite.scale.set(options.width||.78,options.height||.30,1);
 return sprite;
}

function makeToken(color){
 const group=new THREE.Group();
 const metal=mat(color,.55,.25);
 const dark=mat(0x263b32,.45,.3);
 const base=new THREE.Mesh(new THREE.CylinderGeometry(.24,.29,.12,32),metal);
 base.position.y=.12;
 base.castShadow=true;
 group.add(base);

 const stem=new THREE.Mesh(new THREE.CylinderGeometry(.09,.17,.35,24),metal);
 stem.position.y=.34;
 stem.castShadow=true;
 group.add(stem);

 const ball=new THREE.Mesh(new THREE.SphereGeometry(.19,24,20),metal);
 ball.position.y=.62;
 ball.castShadow=true;
 group.add(ball);

 const ring=new THREE.Mesh(new THREE.TorusGeometry(.23,.035,12,32),dark);
 ring.rotation.x=Math.PI/2;
 ring.position.y=.20;
 group.add(ring);
 return group;
}

function addBox(parent,w,h,d,x,y,z,material,radius){
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
 mesh.position.set(x,y,z);
 mesh.castShadow=true;
 mesh.receiveShadow=true;
 parent.add(mesh);
 return mesh;
}

function makeHouse(parent,count){
 const group=new THREE.Group();
 const houseMat=mat(count>=4?0xd9ad4f:0xead8ae,.25,.38);
 const wall=addBox(group,.25,.22,.22,0,.13,0,houseMat);
 const roof=new THREE.Mesh(
  new THREE.ConeGeometry(.20,.20,4),
  mat(0x8c3d27,.15,.4)
 );
 roof.position.y=.34;
 roof.rotation.y=Math.PI/4;
 roof.castShadow=true;
 group.add(roof);
 group.position.y=.23;
 parent.add(group);
 return group;
}

function addPillar(x,z){
 const p=new THREE.Group();
 const base= new THREE.Mesh(new THREE.CylinderGeometry(.16,.19,.12,20),mat(GOLD,.65,.25));
 base.position.y=.08;p.add(base);
 const body=new THREE.Mesh(new THREE.CylinderGeometry(.09,.12,.48,20),mat(0xe9d49b,.4,.35));
 body.position.y=.37;p.add(body);
 const cap=new THREE.Mesh(new THREE.CylinderGeometry(.16,.16,.09,20),mat(GOLD,.7,.25));
 cap.position.y=.65;p.add(cap);
 p.position.set(x,.05,z);
 scene.add(p);
}


function cityBuilding(x,z,w,d,h,color){
  const g=new THREE.Group();
  const body=mat(color,.28,.38);
  const glass=mat(0x9bd6c0,.45,.22);
  const roof=mat(0xd9b45f,.65,.25);
  addBox(g,w,h,d,0,h/2,0,body);
  addBox(g,w+.07,.09,d+.07,0,h+.045,0,roof);
  const cols=w>.8?3:2;
  const rows=Math.max(2,Math.floor(h/.28));
  for(let r=0;r<rows;r++){
    for(let c=0;c<cols;c++){
      const wx=(c-(cols-1)/2)*(w/(cols+.25));
      const wy=.22+r*(h/(rows+.2));
      addBox(g,.105,.105,.025,wx,wy,d/2+.014,glass);
      addBox(g,.105,.105,.025,wx,wy,-d/2-.014,glass);
    }
  }
  g.position.set(x,.27,z);
  scene.add(g);
}
function cityTree(x,z){
  const g=new THREE.Group();
  const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.055,.075,.32,10),mat(0x80502b));
  trunk.position.y=.16;g.add(trunk);
  const crown=new THREE.Mesh(new THREE.SphereGeometry(.22,14,12),mat(0x2d9a61,.05,.8));
  crown.position.y=.43;crown.scale.y=1.25;g.add(crown);
  g.position.set(x,.27,z);scene.add(g);
}
function buildCity(){
  const road=mat(0x173d32,.12,.8);
  const line=mat(0xd9b45f,.55,.3);
  addBox(scene,7.1,.035,.34,0,.275,0,road);
  addBox(scene,.34,.035,7.1,0,.278,0,road);
  for(let i=-3;i<=3;i+=.5){
    addBox(scene,.16,.012,.025,i,.30,0,line);
    addBox(scene,.025,.012,.16,0,.30,i,line);
  }
  const buildings=[
    [-2.9,-2.75,.72,.68,1.25,0xe8dfc8],
    [-1.85,-2.85,.62,.65,.88,0xc5d9c9],
    [-.85,-2.85,.62,.68,1.48,0xe6d6ad],
    [.85,-2.85,.62,.68,1.05,0xb7d3c5],
    [1.85,-2.85,.62,.65,1.38,0xe4c98f],
    [2.9,-2.75,.72,.68,.95,0xc8d7c7],
    [-3,-1.55,.65,.7,.82,0xd7e3d6],
    [3,-1.55,.65,.7,1.22,0xe9d9b8],
    [-3,1.55,.65,.7,1.15,0xe8d8b5],
    [3,1.55,.65,.7,.88,0xc2d9ca],
    [-2.9,2.75,.72,.68,1.4,0xc5d9c9],
    [-1.85,2.85,.62,.65,1.02,0xe6d6ad],
    [-.85,2.85,.62,.68,1.3,0xd6e2d4],
    [.85,2.85,.62,.68,.9,0xe5d2a7],
    [1.85,2.85,.62,.65,1.45,0xc2d9ca],
    [2.9,2.75,.72,.68,1.12,0xe8dfc8]
  ];
  buildings.forEach(v=>cityBuilding(...v));
  [[-2.25,-1.55],[2.25,-1.55],[-2.25,1.55],[2.25,1.55]].forEach(v=>cityTree(v[0],v[1]));
  [[-3.55,0],[3.55,0],[0,-3.55],[0,3.55]].forEach(v=>addPillar(v[0],v[1]));
}

function buildBoard(){
 const floor=new THREE.Mesh(
  new THREE.PlaneGeometry(200,200),
  mat(0x092f25,.05,.95)
 );
 floor.rotation.x=-Math.PI/2;
 floor.position.y=-.55;
 floor.receiveShadow=true;
 scene.add(floor);

 addBox(scene,11.25,.48,11.25,0,-.17,0,mat(0x073e2e,.35,.38));
 addBox(scene,11.42,.12,11.42,0,-.40,0,mat(GOLD,.75,.25));
 addBox(scene,11.12,.10,11.12,0,.08,0,mat(0x0b6b4a,.3,.4));

 const center=addBox(scene,8.35,.10,8.35,0,.17,0,mat(GREEN,.25,.4));
 center.receiveShadow=true;

 const inner=addBox(scene,7.95,.025,7.95,0,.235,0,mat(0x0a6749,.15,.55));
 inner.receiveShadow=true;

 buildCity();
  const plaque=addBox(scene,4.7,.12,2.1,0,.34,0,mat(0x123e30,.55,.3));
 plaque.receiveShadow=true;

 const logo=textSprite('دنیای فراوانی',{color:'#f9e3a5',font:'bold 58px sans-serif',width:4.2,height:1.05});
 logo.position.set(0,.48,0);
 scene.add(logo);

 const sub=textSprite('بازی خرید و توسعه املاک',{color:'#e4d3a6',font:'bold 27px sans-serif',width:3.5,height:.38});
 sub.position.set(0,.49,.72);
 scene.add(sub);

 [[-4.1,-4.1],[4.1,-4.1],[-4.1,4.1],[4.1,4.1]].forEach(p=>addPillar(p[0],p[1]));

 const positions=window.boardPositions3D||(()=>{let a=[];for(let c=10;c>=0;c--)a.push([10,c]);for(let r=9;r>=0;r--)a.push([r,0]);for(let c=1;c<=10;c++)a.push([0,c]);for(let r=1;r<=9;r++)a.push([r,10]);return a})();
 for(let i=0;i<40;i++){
  const pos=positions[i]||[0,0];
  const r=pos[0],c=pos[1];
  const group=new THREE.Group();
  const tile=addBox(group,.88,.22,.88,0,0,0,mat(CREAM,.12,.48));
  const trim=addBox(group,.82,.055,.16,0,.13,-.31,mat(GOLD,.5,.3));
  const label=textSprite('',{width:.82,height:.34,font:'bold 43px sans-serif'});
  label.position.set(0,.17,.07);
  group.add(label);
  group.position.set((c-5)*.95,.25,(r-5)*.95);
  scene.add(group);
  tiles.push({group,tile,trim,label,buildings:[]});
 }
 player=makeToken(0x26d6a0);
 bot=makeToken(0xf0a34a);
 scene.add(player,bot);
}

function clearBuildings(){
 buildings.forEach(b=>b.parent&&b.parent.remove(b));
 buildings=[];
 tiles.forEach(t=>t.buildings=[]);
}

function refreshBoard(game,positions,names,prices,colors){
 lastGame=game;lastPositions=positions;lastNames=names;lastPrices=prices;lastColors=colors;
 if(!scene)return;

 clearBuildings();

 for(let i=0;i<tiles.length;i++){
  const t=tiles[i];
  const owner=game.owned&&game.owned[i];
  const color=colors[i]||'#c9a65a';
  t.tile.material.color.set(owner==='me'?0x9bd9b9:owner==='bot'?0xeac28a:CREAM);
  t.trim.material.color.set(color);
  t.label.material.map.dispose();
  t.label.material.map=textSprite(names[i]||'').material.map;
  t.label.material.map.colorSpace=THREE.SRGBColorSpace;

  const count=Math.min(4,Number(game.houses&&game.houses[i]||0));
  for(let j=0;j<count;j++){
   const h=makeHouse(t.group, count);
   h.position.x=-.25+(j%2)*.48;
   h.position.z=.22+Math.floor(j/2)*.24;
   t.buildings.push(h);
   buildings.push(h);
  }
 }

 function place(token,index,offset){
  const p=positions[index]||[10,10];
  token.position.set((p[1]-5)*.95+offset,.39,(p[0]-5)*.95);
 }
 place(player,game.pos||0,-.18);
 place(bot,game.botPos||0,.18);
}

function init(){
 stage=document.querySelector('.board-stage');
 if(!stage||!window.THREE)return false;

 stage.style.position='relative';
 stage.style.height='490px';
 stage.style.overflow='hidden';

 const old=document.getElementById('board3dCanvas');
 if(old)old.remove();

 canvas=document.createElement('canvas');
 canvas.id='board3dCanvas';
 canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:2;touch-action:pan-y;';
 stage.appendChild(canvas);

 const oldBoard=document.getElementById('board');
 scene=new THREE.Scene();
 scene.background=new THREE.Color(0x0b382b);

 camera=new THREE.PerspectiveCamera(38,1,.1,150);
 camera.position.set(14,13,15);
 camera.lookAt(0,0,0);

 try{
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});
 }catch(e){
  console.warn('WebGL unavailable',e);
  canvas.remove();
  return false;
 }

 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
 renderer.shadowMap.enabled=true;
 renderer.shadowMap.type=THREE.PCFSoftShadowMap;
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;
 renderer.toneMappingExposure=1.15;

 scene.add(new THREE.HemisphereLight(0xfff3d9,0x183d2d,2.2));

 const key=new THREE.DirectionalLight(0xffe6b2,3.2);
 key.position.set(-7,15,8);
 key.castShadow=true;
 key.shadow.mapSize.set(1024,1024);
 key.shadow.camera.left=-12;
 key.shadow.camera.right=12;
 key.shadow.camera.top=12;
 key.shadow.camera.bottom=-12;
 scene.add(key);

 const fill=new THREE.DirectionalLight(0x79d9b0,1.2);
 fill.position.set(8,7,-8);
 scene.add(fill);

 buildBoard();

 const resize=()=>{
  const w=stage.clientWidth,h=stage.clientHeight;
  if(!w||!h)return;
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
  renderer.setSize(w,h,false);
 };
 if(window.ResizeObserver)new ResizeObserver(resize).observe(stage);
 else window.addEventListener('resize',resize);
 resize();

 canvas.addEventListener('pointerdown',e=>{
  drag={x:e.clientX};
  canvas.setPointerCapture(e.pointerId);
 });
 canvas.addEventListener('pointermove',e=>{
  if(!drag)return;
  angle+=(e.clientX-drag.x)*.006;
  drag.x=e.clientX;
 });
 canvas.addEventListener('pointerup',()=>drag=null);
 canvas.addEventListener('pointercancel',()=>drag=null);

 const animate=()=>{
  requestAnimationFrame(animate);
  if(!renderer||!scene)return;
  camera.position.set(Math.sin(angle)*19,13,Math.cos(angle)*19);
  camera.lookAt(0,.1,0);
  if(player)player.rotation.y+=.003;
  if(bot)bot.rotation.y-=.003;
  renderer.render(scene,camera);
 };
 animate();

 stage.classList.add('monopoly-3d-active');
 if(oldBoard)oldBoard.style.display='none';
 started=true;
 return true;
}

window.renderMonopoly3D=function(game,positions,names,prices,colors){
 if(!started&&!init())return;
 refreshBoard(game,positions,names,prices,colors);
};

})();

(function(){
'use strict';

let scene,camera,renderer,stage,canvas,player,bot;
let tiles=[],buildings=[],propertyLots=[],propertyStructures=[],angle=.72,drag=null,started=false,selectedPropertyIndex=null;
let boardResizeObserver=null;
let boardResizeHandler=null;
let boardResizeFn=null;
let cameraMode='smart',cameraZoom=1,activeToken='player';
let force2DFallback=false;
let diceRig=null,diceA=null,diceB=null,diceSpinUntil=0,diceHideAt=0,diceSpinValues=[1,1],diceSettled=false;
let lastPlayerPos=null,lastBotPos=null,cameraLook=null;
let cameraFocus=null,cameraFocusActive=false;
let lastGame=null,lastPositions=null,lastNames=null,lastPrices=null,lastColors=null;

const GOLD=0xd9b45f;
const GREEN=0x07533c;
const CREAM=0xf5ebd5;

function mat(color,metalness=.1,roughness=.55){
 return new THREE.MeshStandardMaterial({color,metalness,roughness});
}


function textSprite(text,options={}){
  const c=document.createElement('canvas');
  c.width=1024;
  c.height=384;
  const ctx=c.getContext('2d');

  ctx.clearRect(0,0,1024,384);
  ctx.direction='rtl';
  ctx.textAlign='center';
  ctx.textBaseline='middle';

  if(options.plaque){
    ctx.fillStyle='#102f25';
    ctx.shadowColor='rgba(0,0,0,.65)';
    ctx.shadowBlur=22;
    ctx.beginPath();
    if(typeof ctx.roundRect==='function'){
      ctx.roundRect(16,16,992,352,34);
    }else{
      const x=16,y=16,w=992,h=352,r=34;
      ctx.beginPath();
      ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
      ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
      ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
      ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
    }
    ctx.fill();

    ctx.shadowBlur=0;
    ctx.strokeStyle='#e7bd60';
    ctx.lineWidth=13;
    ctx.stroke();

    ctx.strokeStyle='#fff0bd';
    ctx.lineWidth=3;
    ctx.strokeRect(35,35,954,314);
    ctx.fillStyle=options.color||'#fff0bd';
  }else{
    ctx.fillStyle=options.color||'#153c2c';
  }

  const lines=String(text||'').split('\n').filter(Boolean);
  const fontFamily='Tahoma, Arial, sans-serif';
  let fontSize=(options.fontSize||88)*1.5;

  if(lines.length>2) fontSize=76*1.5;

  ctx.font=options.font||('bold '+fontSize+'px '+fontFamily);

  while(lines.some(line=>ctx.measureText(line).width>900) && fontSize>48){
    fontSize-=4;
    ctx.font='bold '+fontSize+'px '+fontFamily;
  }

  const lineHeight=lines.length>2?82:108;
  const totalHeight=(lines.length-1)*lineHeight;

  lines.forEach((line,i)=>{
    ctx.lineWidth=7;
  ctx.strokeStyle='rgba(0,0,0,.82)';
  ctx.shadowColor='rgba(0,0,0,.8)';
  ctx.shadowBlur=8;
  ctx.strokeText(line,512,192-totalHeight/2+i*lineHeight,920);
  ctx.fillText(line,512,192-totalHeight/2+i*lineHeight,920);
  ctx.shadowBlur=0;
  });

  const texture=new THREE.CanvasTexture(c);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.generateMipmaps=true;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;

  if(renderer){
    texture.anisotropy=renderer.capabilities.getMaxAnisotropy();
  }

  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({
    map:texture,
    transparent:true,
    depthTest:false,
    depthWrite:false
  }));
  // Keep property labels visible above buildings and player tokens.
  sprite.renderOrder=1000;

  sprite.scale.set(
    options.width||.98,
    options.height||.49,
    1
  );

  return sprite;
}
function makeToken(color){
 const group=new THREE.Group();

 const metal=mat(color,.82,.18);
 const dark=mat(0x263b32,.62,.24);
 const gold=mat(GOLD,.88,.17);
 const accent=mat(0xffe6a3,.72,.2);

 const base=new THREE.Mesh(
  new THREE.CylinderGeometry(.25,.31,.14,40),metal
 );
 base.position.y=.12;
 base.castShadow=true;
 base.receiveShadow=true;
 group.add(base);

 const goldRing=new THREE.Mesh(
  new THREE.TorusGeometry(.255,.025,12,40),gold
 );
 goldRing.rotation.x=Math.PI/2;
 goldRing.position.y=.19;
 goldRing.castShadow=true;
 group.add(goldRing);

 const stem=new THREE.Mesh(
  new THREE.CylinderGeometry(.075,.16,.37,32),metal
 );
 stem.position.y=.36;
 stem.castShadow=true;
 stem.receiveShadow=true;
 group.add(stem);

 const collar=new THREE.Mesh(
  new THREE.TorusGeometry(.105,.025,12,32),accent
 );
 collar.rotation.x=Math.PI/2;
 collar.position.y=.53;
 group.add(collar);

 const ball=new THREE.Mesh(
  new THREE.SphereGeometry(.205,32,28),metal
 );
 ball.position.y=.66;
 ball.castShadow=true;
 ball.receiveShadow=true;
 group.add(ball);

 const top=new THREE.Mesh(
  new THREE.SphereGeometry(.065,20,16),
  accent
 );
 top.position.y=.83;
 top.castShadow=true;
 group.add(top);

 const ring=new THREE.Mesh(
  new THREE.TorusGeometry(.23,.035,16,40),dark
 );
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

  const wall=mat(0xf0dfbd,.18,.38);
  const roofMat=mat(0x873d2d,.35,.3);
  const roofGold=mat(GOLD,.78,.22);
  const dark=mat(0x493326,.35,.4);
  const stone=mat(0xd8c39b,.25,.42);

  const glass=new THREE.MeshStandardMaterial({
    color:0xffdca0,
    emissive:0xffa43c,
    emissiveIntensity:.9,
    metalness:.25,
    roughness:.2
  });

  // سکوی سنگی و پایه طلایی
  addBox(group,.37,.045,.35,0,.035,0,roofGold);
  addBox(group,.34,.035,.32,0,.075,0,stone);

  // بدنه اصلی
  addBox(group,.30,.23,.27,0,.205,0,wall);

  // قاب‌های طلایی گوشه ساختمان
  addBox(group,.025,.23,.025,-.145,.205,.135,roofGold);
  addBox(group,.025,.23,.025,.145,.205,.135,roofGold);

  // سقف شیروانی
  const roof=new THREE.Mesh(
    new THREE.ConeGeometry(.255,.22,4),
    roofMat
  );
  roof.position.y=.435;
  roof.rotation.y=Math.PI/4;
  roof.castShadow=true;
  roof.receiveShadow=true;
  group.add(roof);

  // لبه طلایی سقف
  const roofEdge=new THREE.Mesh(
    new THREE.BoxGeometry(.37,.025,.34),
    roofGold
  );
  roofEdge.position.set(0,.325,0);
  group.add(roofEdge);

  // پنجره‌های نورانی
  addBox(group,.082,.105,.018,-.085,.215,.145,glass);
  addBox(group,.082,.105,.018,.085,.215,.145,glass);

  // قاب پنجره‌ها
  [-.085,.085].forEach(x=>{
    addBox(group,.095,.012,.025,x,.272,.153,roofGold);
    addBox(group,.012,.115,.025,x-.047,.215,.153,roofGold);
    addBox(group,.012,.115,.025,x+.047,.215,.153,roofGold);
  });

  // در ورودی
  addBox(group,.07,.145,.025,0,.17,.153,dark);
  addBox(group,.012,.025,.012,.022,.17,.17,roofGold);

  // پله ورودی
  addBox(group,.13,.035,.075,0,.095,.205,stone);
  addBox(group,.17,.025,.09,0,.055,.215,roofGold);

  // دودکش
  addBox(group,.055,.16,.055,.095,.49,-.075,dark);
  addBox(group,.075,.025,.075,.095,.58,-.075,roofGold);

  // تزئین بالای سقف
  if(count>=3){
    addBox(group,.20,.025,.035,0,.535,-.015,roofGold);
  }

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
 g.userData.decorative=true;

 const body=mat(color,.2,.42);
 const glass=new THREE.MeshStandardMaterial({
    color:0xffd69a,
    emissive:0xffa044,
    emissiveIntensity:.72,
    metalness:.25,
    roughness:.22
  });
 const darkGlass=mat(0x315e58,.4,.25);
 const gold=mat(0xd9b45f,.7,.24);
 const stone=mat(0xe5ddcb,.15,.65);
 const dark=mat(0x52665c,.2,.65);

 // Foundation and main structure
 addBox(g,w+.12,.10,d+.12,0,.05,0,dark);
 addBox(g,w,h,d,0,h/2+.1,0,body);

 // Decorative floor divisions
 const floors=Math.max(2,Math.floor(h/.32));
 for(let r=1;r<floors;r++){
  const y=.1+r*(h/floors);
  addBox(g,w+.035,.025,d+.035,0,y,0,gold);
 }

 // Roof crown
 addBox(g,w+.12,.12,d+.12,0,h+.16,0,gold);
 addBox(g,w+.06,.045,d+.06,0,h+.235,0,stone);

 // Front and rear windows
 const cols=Math.max(2,Math.floor(w/.20));
 for(let r=0;r<floors;r++){
  for(let c=0;c<cols;c++){
   const wx=(c-(cols-1)/2)*(w/(cols+.25));
   const wy=.25+r*(h/floors);
   const wm=(r+c)%3===0?darkGlass:glass;

   addBox(g,.115,.16,.026,wx,wy,d/2+.018,wm);
   addBox(g,.115,.16,.026,wx,wy,-d/2-.018,wm);

   // Window frames
   addBox(g,.018,.18,.035,wx-.065,wy,d/2+.035,gold);
   addBox(g,.018,.18,.035,wx+.065,wy,d/2+.035,gold);
  }
 }

 // Side windows
 const sideRows=Math.max(2,Math.floor(d/.25));
 for(const side of [-1,1]){
  for(let r=0;r<floors;r++){
   for(let c=0;c<sideRows;c++){
    const wz=(c-(sideRows-1)/2)*(d/(sideRows+.25));
    const wy=.25+r*(h/floors);
    addBox(g,.026,.15,.12,side*(w/2+.018),wy,wz,glass);
   }
  }
 }

 // Entrance and canopy
 addBox(g,.23,.29,.035,0,.245,d/2+.04,darkGlass);
 addBox(g,.38,.055,.16,0,.43,d/2+.08,gold);
 addBox(g,.08,.09,.04,-.16,.16,d/2+.045,stone);
 addBox(g,.08,.09,.04,.16,.16,d/2+.045,stone);

 // Balconies on wider buildings
 if(w>.65){
  for(let r=1;r<floors;r+=2){
   const y=.22+r*(h/floors);
   addBox(g,w*.82,.035,.13,0,y,d/2+.09,stone);
   addBox(g,w*.82,.025,.13,0,y+.09,d/2+.09,gold);
  }
 }

 // Rooftop equipment
 addBox(g,w*.38,.10,d*.35,0,h+.31,0,dark);
 addBox(g,w*.25,.06,d*.22,0,h+.39,0,stone);

 if(h>1){
  const antenna=new THREE.Mesh(
   new THREE.CylinderGeometry(.012,.025,.38,8),gold
  );
  antenna.position.set(w*.22,h+.59,0);
  antenna.castShadow=true;
  g.add(antenna);

  const beacon=new THREE.Mesh(
   new THREE.SphereGeometry(.045,10,8),mat(0xe8a34c,.4,.3)
  );
  beacon.position.set(w*.22,h+.79,0);
  g.add(beacon);
 }

 // Corner architectural columns
 for(const sx of [-1,1]){
  addBox(g,.035,h,.035,sx*(w/2-.025),h/2+.1,d/2+.025,gold);
 }

 g.position.set(x,.27,z);
 g.rotation.y=(Math.sin(x*1.7+z*.9)*.12);
 scene.add(g);
 return g;
}


function cityTree(x,z){
 const g=new THREE.Group();
 g.userData.decorative=true;

 const trunkMat=mat(0x76502e,.05,.85);
 const leafDark=mat(0x17643d,.02,.9);
 const leafMid=mat(0x267d4c,.02,.9);
 const leafLight=mat(0x55ad68,.02,.85);

 // Stone planter
 const planter=new THREE.Mesh(
  new THREE.CylinderGeometry(.24,.27,.12,16),
  mat(0xb9ad91,.1,.8)
 );
 planter.position.y=.06;
 planter.castShadow=true;
 g.add(planter);

 // Trunk
 const trunk=new THREE.Mesh(
  new THREE.CylinderGeometry(.055,.085,.48,12),
  trunkMat
 );
 trunk.position.y=.34;
 trunk.castShadow=true;
 g.add(trunk);

 // Layered foliage
 const crownData=[
  [0,.68,0,.25,leafDark],
  [-.13,.77,.02,.17,leafMid],
  [.14,.78,.02,.17,leafLight],
  [0,.91,.03,.17,leafMid],
  [0,.65,.14,.15,leafLight],
  [0,.65,-.13,.15,leafDark]
 ];

 crownData.forEach(v=>{
  const crown=new THREE.Mesh(
   new THREE.SphereGeometry(v[3],16,12),v[4]
  );
  crown.position.set(v[0],v[1],v[2]);
  crown.scale.y=1.12;
  crown.castShadow=true;
  g.add(crown);
 });

 g.position.set(x,.27,z);
 scene.add(g);
}

function cityLamp(x,z,rotation=0){
 const g=new THREE.Group();g.userData.decorative=true;
 const bronze=mat(0x9c7437,.78,.24),glow=new THREE.MeshStandardMaterial({color:0xffe0a0,emissive:0xffbd58,emissiveIntensity:1.8,roughness:.22});
 const base=new THREE.Mesh(new THREE.CylinderGeometry(.12,.16,.10,16),bronze);base.position.y=.08;g.add(base);
 const post=new THREE.Mesh(new THREE.CylinderGeometry(.035,.05,.82,12),bronze);post.position.y=.52;g.add(post);
 const arm=new THREE.Mesh(new THREE.BoxGeometry(.34,.045,.05),bronze);arm.position.set(.13,.91,0);g.add(arm);
 const shade=new THREE.Mesh(new THREE.SphereGeometry(.13,16,12),glow);shade.scale.set(1,.58,1);shade.position.set(.28,.86,0);g.add(shade);
 g.position.set(x,.28,z);g.rotation.y=rotation;scene.add(g);
}
function cityBench(x,z,rotation=0){
 const g=new THREE.Group();g.userData.decorative=true;
 const wood=mat(0x95623a,.18,.62),gold=mat(GOLD,.68,.3);
 [-.23,.23].forEach(xp=>{const leg=new THREE.Mesh(new THREE.BoxGeometry(.045,.28,.05),gold);leg.position.set(xp,.14,0);g.add(leg);});
 const seat=new THREE.Mesh(new THREE.BoxGeometry(.62,.07,.22),wood);seat.position.y=.31;g.add(seat);
 const back=new THREE.Mesh(new THREE.BoxGeometry(.62,.24,.055),wood);back.position.set(0,.47,-.09);g.add(back);
 g.position.set(x,.28,z);g.rotation.y=rotation;scene.add(g);
}
function cityFountain(){
 const g=new THREE.Group();g.userData.decorative=true;
 const stone=mat(0xe7d8b7,.24,.4),gold=mat(GOLD,.75,.2),water=new THREE.MeshStandardMaterial({color:0x5bc7bd,metalness:.48,roughness:.18,transparent:true,opacity:.9});
 const base=new THREE.Mesh(new THREE.CylinderGeometry(.9,1.02,.18,40),gold);base.position.y=.10;g.add(base);
 const bowl=new THREE.Mesh(new THREE.CylinderGeometry(.78,.68,.24,40),stone);bowl.position.y=.29;g.add(bowl);
 const pool=new THREE.Mesh(new THREE.CylinderGeometry(.65,.65,.035,40),water);pool.position.y=.42;g.add(pool);
 const jet=new THREE.Mesh(new THREE.CylinderGeometry(.055,.10,.55,16),water);jet.position.y=.69;g.add(jet);
 const crown=new THREE.Mesh(new THREE.SphereGeometry(.14,20,16),gold);crown.position.y=.99;g.add(crown);
 g.position.set(0,.27,0);scene.add(g);
}
function parkPatch(x,z,rotation=0){
 const g=new THREE.Group();g.userData.decorative=true;
 const lawn=new THREE.Mesh(new THREE.CylinderGeometry(.58,.58,.07,24),mat(0x238354,.02,.92));lawn.position.y=.04;g.add(lawn);
 const rim=new THREE.Mesh(new THREE.TorusGeometry(.57,.035,8,32),mat(GOLD,.55,.35));rim.rotation.x=Math.PI/2;rim.position.y=.085;g.add(rim);
 g.position.set(x,.28,z);g.rotation.y=rotation;scene.add(g);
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

  // Warm cinematic city lighting
  const cityLights=[
    [-2.25,.95,-1.55],
    [2.25,.95,-1.55],
    [-2.25,.95,1.55],
    [2.25,.95,1.55]
  ];

  cityLights.forEach(p=>{
    const light=new THREE.PointLight(0xffbd70,1.15,4.2,2);
    light.position.set(p[0],p[1],p[2]);
    light.castShadow=false;
    scene.add(light);
  });

  // Irregular blocks and staggered building heights create a lived-in city skyline.
  const buildings=[
    [-3.02,-2.55,.76,.72,1.34,0xe8dfc8],
    [-1.88,-2.92,.68,.72,.92,0xc5d9c9],
    [-.78,-2.55,.72,.68,1.62,0xe6d6ad],
    [.72,-2.94,.66,.72,1.10,0xb7d3c5],
    [1.86,-2.58,.74,.68,1.48,0xe4c98f],
    [3.00,-2.35,.70,.74,1.02,0xc8d7c7],
    [-3.12,-1.18,.70,.72,.94,0xd7e3d6],
    [3.12,-1.12,.70,.72,1.34,0xe9d9b8],
    [-3.12,1.12,.70,.72,1.25,0xe8d8b5],
    [3.12,1.18,.70,.72,.96,0xc2d9ca],
    [-3.00,2.38,.74,.72,1.48,0xc5d9c9],
    [-1.86,2.86,.68,.72,1.08,0xe6d6ad],
    [-.72,2.56,.72,.68,1.42,0xd6e2d4],
    [.76,2.91,.68,.72,.98,0xe5d2a7],
    [1.88,2.58,.74,.68,1.58,0xc2d9ca],
    [3.02,2.36,.70,.72,1.20,0xe8dfc8]
  ];
  buildings.forEach(v=>cityBuilding(...v));
  [[-2.35,-1.75],[2.35,-1.72],[-2.35,1.72],[2.35,1.75],[-.1,-3.55],[.15,3.55]].forEach(v=>cityTree(v[0],v[1]));
  [[-3.62,-.15,0],[3.62,.15,Math.PI],[0,-3.65,Math.PI/2],[0,3.65,-Math.PI/2]].forEach(v=>cityLamp(...v));
  cityBench(-1.65,-1.55,.45);cityBench(1.65,1.55,Math.PI+.45);
  parkPatch(-1.72,1.65,.3);parkPatch(1.72,-1.65,-.3);
  // A recognizable civic plaza gives the city a landmark instead of an empty center.
  cityFountain();
  [[-3.55,0],[3.55,0],[0,-3.55],[0,3.55]].forEach(v=>addPillar(v[0],v[1]));
}


function buildOuterCity(){
 // Waterfront districts: an original, colorful coastal city around the playable boulevard.
 const asphalt=mat(0x45545a,.12,.86),roadLine=mat(0xf4d98d,.2,.65);
 const sidewalk=mat(0xd8c9a7,.05,.88),sand=mat(0xd8bd83,.02,.95);
 const water=new THREE.MeshStandardMaterial({color:0x168db0,metalness:.28,roughness:.24});
 const deepWater=mat(0x075d83,.2,.34);
 // Blue harbor surrounds the land; the coast is deliberately visible on all sides.
 const sea=new THREE.Mesh(new THREE.PlaneGeometry(25,20.5),water);
 sea.rotation.x=-Math.PI/2;sea.position.y=-.62;sea.receiveShadow=true;scene.add(sea);
 const harbor=new THREE.Mesh(new THREE.PlaneGeometry(28,22),deepWater);
 harbor.rotation.x=-Math.PI/2;harbor.position.set(0,-.57,0);scene.add(harbor);
 const land=new THREE.Mesh(new THREE.BoxGeometry(20.2,.58,15.2),mat(0xd4c39b,.02,.95));
 land.position.set(0,-.12,0);land.castShadow=true;land.receiveShadow=true;scene.add(land);
 const grass=new THREE.Mesh(new THREE.BoxGeometry(19.7,.12,14.7),mat(0x7b9b65,.02,.96));
 grass.position.set(0,.22,0);grass.receiveShadow=true;scene.add(grass);
 // Sandy promenade and layered stone seawall.
 const promenade=mat(0xe8d9b8,.05,.8),wall=mat(0x9b9b8a,.18,.8),cap=mat(0xf0dfb7,.2,.55);
 addBox(scene,20.1,.24,.42,0,.28,-7.42,promenade);
 addBox(scene,20.1,.24,.42,0,.28,7.42,promenade);
 addBox(scene,.42,.24,14.8,-9.92,.28,0,promenade);
 addBox(scene,.42,.24,14.8,9.92,.28,0,promenade);
 addBox(scene,20.25,.52,.22,0,-.25,-7.62,wall);
 addBox(scene,20.25,.52,.22,0,-.25,7.62,wall);
 addBox(scene,.22,.52,15.1,-10.05,-.25,0,wall);
 addBox(scene,.22,.52,15.1,10.05,-.25,0,wall);
 addBox(scene,20.3,.07,.28,0,.42,-7.62,cap);
 addBox(scene,20.3,.07,.28,0,.42,7.62,cap);
 addBox(scene,.28,.07,15.1,-10.05,.42,0,cap);
 addBox(scene,.28,.07,15.1,10.05,.42,0,cap);
 // Waterfront boulevard and cross streets connect every district.
 addBox(scene,18.8,.07,.92,0,.34,0,asphalt);
 addBox(scene,.92,.07,13.6,0,.35,0,asphalt);
 addBox(scene,17.6,.055,.66,0,.34,-3.35,asphalt);
 addBox(scene,17.6,.055,.66,0,.34,3.35,asphalt);
 addBox(scene,.66,.055,12.5,-4.35,.34,0,asphalt);
 addBox(scene,.66,.055,12.5,4.35,.34,0,asphalt);
 for(let x=-8.5;x<=8.5;x+=1.15){
  addBox(scene,.42,.018,.035,x,.395,0,roadLine);
  addBox(scene,.035,.018,.30,x,.395,-3.35,roadLine);
  addBox(scene,.035,.018,.30,x,.395,3.35,roadLine);
 }
 // Distinct colorful low-rise blocks with varied rooflines around the city core.
 const blocks=[
  [-7.1,-5.15,1.05,.92,1.38,0xe6a66e],[-5.25,-5.12,1.15,.95,1.05,0xe8d5a5],
  [-2.8,-5.05,1.18,.92,1.52,0x9fc8bd],[2.8,-5.05,1.12,.92,1.24,0xe7b4a0],
  [5.2,-5.12,1.15,.95,1.58,0xb5c8e0],[7.15,-5.12,1.05,.92,1.12,0xe4d19e],
  [-7.15,5.12,1.05,.92,1.2,0xb9d2a7],[-5.1,5.12,1.18,.95,1.62,0xe6ad88],
  [-2.8,5.05,1.12,.92,1.08,0xd5c4e6],[2.8,5.05,1.12,.92,1.5,0xe9d49e],
  [5.15,5.12,1.18,.95,1.16,0x9dc8d4],[7.1,5.12,1.05,.92,1.48,0xe8b7a0],
  [-8.65,-2.05,.9,1.0,1.25,0xe5d6b0],[8.65,-2.05,.9,1.0,1.38,0xa8c9b7],
  [-8.65,2.05,.9,1.0,1.48,0xd7b6a0],[8.65,2.05,.9,1.0,1.12,0xb6c5df]
 ];
 blocks.forEach(v=>cityBuilding(...v));
 // Small waterfront park islands, palms/trees, street furniture and harbor lamps.
 [[-6.1,-3.25],[6.1,-3.25],[-6.1,3.25],[6.1,3.25],[-1.4,-6.45],[1.4,6.45]].forEach(([x,z])=>cityTree(x,z));
 [[-8.95,-6.7,0],[8.95,-6.7,Math.PI],[-8.95,6.7,0],[8.95,6.7,Math.PI],[-9.4,0,Math.PI/2],[9.4,0,-Math.PI/2]].forEach(v=>cityLamp(...v));
 cityBench(-6.8,-3.2,.2);cityBench(6.8,3.2,Math.PI+.2);
 parkPatch(-6.15,0,.25);parkPatch(6.15,0,-.25);
 // Harbor piers and moored boats make the coastal edge readable from the game camera.
 const pier=mat(0x9a7046,.1,.75),boat=mat(0xf0e5c9,.2,.4),sail=mat(0xe5bd62,.3,.4);
 [-1,1].forEach(side=>{
  const x=side*8.2;
  addBox(scene,1.1,.12,2.25,x,.05,side*8.25,pier);
  addBox(scene,.52,.24,1.1,x,.2,side*8.9,boat);
  const mast=new THREE.Mesh(new THREE.CylinderGeometry(.025,.035,.75,8),sail);
  mast.position.set(x,.68,side*8.9);scene.add(mast);
  const sailMesh=new THREE.Mesh(new THREE.ConeGeometry(.30,.62,3),sail);
  sailMesh.position.set(x+.16,.67,side*8.9);sailMesh.rotation.z=-.35;scene.add(sailMesh);
 });
}

function makeDie(){
 const group=new THREE.Group();
 const ivory=mat(0xfff4d8,.32,.24);
 const green=mat(0x07533c,.25,.32);
 const cube=new THREE.Mesh(new THREE.BoxGeometry(.58,.58,.58),ivory);
 cube.castShadow=true;cube.receiveShadow=true;group.add(cube);
 const edge=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(.585,.585,.585)),new THREE.LineBasicMaterial({color:GOLD,transparent:true,opacity:.9}));
 group.add(edge);
 const pipGeo=new THREE.SphereGeometry(.052,12,10);
 const faces=[
  {axis:'y',sign:1,coords:[[0,0]]},
  {axis:'y',sign:-1,coords:[[-.16,-.16],[0,-.16],[.16,-.16],[-.16,0],[0,0],[.16,0]]},
  {axis:'z',sign:1,coords:[[-.16,-.16],[.16,.16]]},
  {axis:'z',sign:-1,coords:[[-.16,-.16],[.16,-.16],[0,0],[-.16,.16],[.16,.16]]},
  {axis:'x',sign:1,coords:[[-.16,-.16],[0,0],[.16,.16]]},
  {axis:'x',sign:-1,coords:[[-.16,-.16],[.16,-.16],[-.16,.16],[.16,.16]]}
 ];
 faces.forEach(face=>face.coords.forEach(([u,v])=>{
  const pip=new THREE.Mesh(pipGeo,green);
  if(face.axis==='y')pip.position.set(u,.296*face.sign,v);
  else if(face.axis==='z')pip.position.set(u,v,.296*face.sign);
  else pip.position.set(.296*face.sign,v,u);
  group.add(pip);
 }));
 return group;
}
function buildDice(){
 diceRig=new THREE.Group();
 diceA=makeDie();diceB=makeDie();
 diceA.position.x=-.36;diceB.position.x=.36;
 diceRig.add(diceA,diceB);
 diceRig.position.set(0,.72,3.55);
 diceRig.visible=false;
 scene.add(diceRig);
}
window.rollMonopoly3DDice=function(first,second){
 if(!diceRig||!diceA||!diceB)return false;
 diceSpinValues=[Math.max(1,Math.min(6,Number(first)||1)),Math.max(1,Math.min(6,Number(second)||1))];
 const now=performance.now();
 diceSpinUntil=now+1050;
 diceHideAt=now+2550;
 diceSettled=false;
 diceRig.visible=true;
 diceA.rotation.set(Math.random()*8,Math.random()*8,Math.random()*8);
 diceB.rotation.set(Math.random()*8,Math.random()*8,Math.random()*8);
 return true;
};

function routePoint(index){
 const i=((Number(index)||0)%40+40)%40;
 const step=i%10;
 if(i<10)return {x:7.55-step*1.68,z:-5.65,angle:-Math.PI/2};
 if(i<20)return {x:-8.05,z:-4.85+step*1.08,angle:Math.PI};
 if(i<30)return {x:-7.55+step*1.68,z:5.65,angle:Math.PI/2};
 return {x:8.05,z:4.85-step*1.08,angle:0};
}

function makeCityProperty(index,level){
 const route=routePoint(index);
 const x=route.x*.78,z=route.z*.78;
 const group=new THREE.Group();
 const base=mat(0xd9b45f,.58,.28);
 const wall=mat(level>=3?0xd8e5dc:level===2?0xd6c79f:0xe8dfc8,.22,.38);
 const glass=new THREE.MeshStandardMaterial({color:0xffd89a,emissive:0x8d4d19,emissiveIntensity:.35,metalness:.22,roughness:.25});
 addBox(group,.53,.07,.53,0,.035,0,base);
 const floors=Math.max(1,Math.min(5,level+1));
 const h=.34+floors*.24;
 addBox(group,.43,h,.43,0,.07+h/2,0,wall);
 for(let n=0;n<floors;n++){
  const y=.15+n*.24;
  addBox(group,.34,.105,.025,0,y,.224,glass);
  addBox(group,.025,.105,.34,.224,y,0,glass);
  addBox(group,.46,.025,.46,0,.12+n*.24,0,base);
 }
 const roof=new THREE.Mesh(new THREE.ConeGeometry(.31,.22,4),mat(level>=3?0x176b4b:0x8b4935,.25,.38));
 roof.position.y=.16+h+.10;roof.rotation.y=Math.PI/4;roof.castShadow=true;group.add(roof);
 group.position.set(x,.30,z);
 group.rotation.y=route.angle+Math.PI/4;
 group.userData.propertyIndex=index;
 scene.add(group);
 return group;
}

function buildBoard(){
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),mat(0x07546c,.05,.9));
 floor.rotation.x=-Math.PI/2;floor.position.y=-.72;scene.add(floor);
 // The rectangular city island replaces the isolated green circular disc.
 const base=new THREE.Mesh(new THREE.BoxGeometry(19.6,.5,14.6),mat(0x806f57,.12,.85));
 base.position.y=-.18;base.castShadow=true;base.receiveShadow=true;scene.add(base);
 const top=new THREE.Mesh(new THREE.BoxGeometry(19.25,.13,14.25),mat(0x8aa56d,.02,.95));
 top.position.y=.12;top.receiveShadow=true;scene.add(top);
 buildOuterCity();
 buildCity();
 // Forty properties form a walkable city boulevard around the districts.
 propertyLots=[];propertyStructures=[];
 const lotMat=mat(0xbba77c,.08,.8),markerMat=mat(0x2a7955,.1,.7);
 for(let i=0;i<40;i++){
  const p=routePoint(i),x=p.x*.78,z=p.z*.78;
  const lot=new THREE.Mesh(new THREE.BoxGeometry(.58,.055,.58),lotMat);
  lot.position.set(x,.30,z);lot.rotation.y=p.angle;lot.receiveShadow=true;scene.add(lot);
  const marker=new THREE.Mesh(new THREE.BoxGeometry(.16,.04,.16),markerMat);
  marker.position.set(x,.35,z);marker.rotation.y=p.angle;scene.add(marker);
  propertyLots.push({lot,marker});propertyStructures.push(null);
 }
 buildDice();
 const positions=window.boardPositions3D||(()=>{let a=[];for(let c=10;c>=0;c--)a.push([10,c]);for(let r=9;r>=0;r--)a.push([r,0]);for(let c=1;c<=10;c++)a.push([0,c]);for(let r=1;r<=9;r++)a.push([r,10]);return a})();
 for(let i=0;i<40;i++){
  const group=new THREE.Group();
  const tile=addBox(group,.88,.22,.88,0,0,0,mat(CREAM,.12,.48));
  const trim=addBox(group,.82,.055,.16,0,.13,-.31,mat(GOLD,.5,.3));
  const label=textSprite('',{width:.98,height:.49,fontSize:132,plaque:true});
  // Elevated billboard: always readable above the tile, houses and tokens.
  label.position.set(0,1.28,.07);group.add(label);
  const route=routePoint(i);
  group.position.set(route.x,.31,route.z);
  group.rotation.y=route.angle+Math.PI/2;
  scene.add(group);tiles.push({group,tile,trim,label,buildings:[]});
 }
 player=makeToken(0x26d6a0);bot=makeToken(0xf0a34a);scene.add(player,bot);
}

function clearBuildings(){
 buildings.forEach(b=>b.parent&&b.parent.remove(b));
 buildings=[];
 tiles.forEach(t=>t.buildings=[]);
}

function refreshBoard(game,positions,names,prices,colors){
 if(lastPlayerPos!==null && game.pos!==lastPlayerPos)activeToken='player';
if(lastBotPos!==null && game.botPos!==lastBotPos)activeToken='bot';
lastPlayerPos=game.pos;
lastBotPos=game.botPos;
lastGame=game;lastPositions=positions;lastNames=names;lastPrices=prices;lastColors=colors;
if(!scene)return;

 clearBuildings();
 propertyStructures.forEach(b=>{if(b&&b.parent)b.parent.remove(b);});
 propertyStructures=propertyStructures.map(()=>null);

 for(let i=0;i<tiles.length;i++){
  const t=tiles[i];
  const owner=game.owned&&game.owned[i];
  const color=colors[i]||'#c9a65a';
  t.tile.material.color.set(owner==='me'?0x9bd9b9:owner==='bot'?0xeac28a:CREAM);
  t.trim.material.color.set(color);
  const oldLabelMap=t.label.material.map;
  const newLabelSprite=textSprite(names[i]||'',{
   plaque:true,width:.98,height:.49,fontSize:132
  });
  t.label.material.map=newLabelSprite.material.map;
  newLabelSprite.material.dispose();
  if(oldLabelMap)oldLabelMap.dispose();
  t.label.material.needsUpdate=true;

  if(prices[i]&&owner){
   const level=Math.max(0,Math.min(4,Number(game.houses&&game.houses[i]||0)));
   const structure=makeCityProperty(i,level);
   propertyStructures[i]=structure;
   const lot=propertyLots[i];
   if(lot){lot.marker.material.color.set(owner==='me'?0x24b887:0xe6a14c);}
  }else if(propertyLots[i]){
   propertyLots[i].marker.material.color.set(0x2a7955);
  }
  const count=Math.min(4,Number(game.houses&&game.houses[i]||0));
  const houseSpots=[
   [-.22,-.22],
   [.22,-.22],
   [-.22,.22],
   [.22,.22]
  ];

  for(let j=0;j<count;j++){
   const h=makeHouse(t.group, count);
   h.scale.setScalar(.58);
   h.position.set(houseSpots[j][0],0,houseSpots[j][1]);
   t.buildings.push(h);
   buildings.push(h);
  }
 }

 function place(token,index,offset){
  if(!token)return;
  const route=routePoint(((Number(index)||0)%40+40)%40);
  const nx=Math.cos(route.angle),nz=Math.sin(route.angle);
  const target=new THREE.Vector3(route.x+nx*offset,.45,route.z+nz*offset);
  token.userData.targetPosition=target;
  // Apply the new tile position immediately as well as retaining the normal
  // animation target. This prevents Android WebView frames from leaving a
  // token stranded when requestAnimationFrame is throttled or paused.
  token.position.copy(target);
 }
 place(player,game.pos||0,-.18);
 place(bot,game.botPos||0,.18);
 if(renderer)renderer.shadowMap.needsUpdate=true;
}

function report3DError(stageName,error){
 const message=String(error&&error.stack||error&&error.message||error||'Unknown 3D error');
 window.__faravana3DStatus={
  state:'error',stage:stageName,error:message,
  webgl:!!(canvas&&canvas.getContext),
  width:stage?stage.clientWidth:0,height:stage?stage.clientHeight:0,
  userAgent:navigator.userAgent
 };
 console.error('[Faravana 3D]',window.__faravana3DStatus);
 if(!stage)return;
 let panel=document.getElementById('faravana3d-error');
 if(!panel){panel=document.createElement('div');panel.id='faravana3d-error';panel.style.cssText='position:absolute;z-index:20;inset:8px;overflow:auto;padding:14px;border:1px solid #d9b45f;border-radius:14px;background:rgba(5,25,19,.96);color:#fff;font:13px/1.7 Tahoma,Arial,sans-serif;text-align:right;direction:rtl;';stage.appendChild(panel);}
 panel.innerHTML='<b style="color:#f2c96d">گزارش موتور سه‌بعدی فراوانا</b><div>مرحله: '+String(stageName).replace(/[&<>"]/g,'')+'</div><div>ابعاد صفحه: '+(stage.clientWidth||0)+' × '+(stage.clientHeight||0)+'</div><div>WebGL: '+(window.__faravana3DStatus.webgl?'در دسترس':'نامشخص/غیرفعال')+'</div><pre style="white-space:pre-wrap;direction:ltr;text-align:left;color:#ffd5b5">'+message.replace(/[&<>"]/g,'')+'</pre>';
}
function init(){
 stage=document.querySelector('#monopoly .board-stage');
 if(!stage)stage=document.querySelector('.board-stage');
 if(!stage||!window.THREE)return false;
 // Give Android WebView a measurable stage before checking its dimensions.
 stage.style.position='relative';
 stage.style.height='520px';
 stage.style.minHeight='380px';
 stage.style.overflow='hidden';
 const stageRect=stage.getBoundingClientRect();
 const stageWidth=Math.max(stage.clientWidth,Math.round(stageRect.width));
 const stageHeight=Math.max(stage.clientHeight,Math.round(stageRect.height));
 // A hidden page can report zero size; the caller will retry after it becomes visible.
 if(stageWidth<80||stageHeight<120)return false;

 if(boardResizeObserver){
  boardResizeObserver.disconnect();
  boardResizeObserver=null;
 }
 if(boardResizeHandler){
  window.removeEventListener('resize',boardResizeHandler);
  boardResizeHandler=null;
 }

 const old=document.getElementById('board3dCanvas');
 if(old)old.remove();

 const oldBoard=document.getElementById('board');
 scene=new THREE.Scene();
 scene.background=new THREE.Color(0x0b382b);

 camera=new THREE.PerspectiveCamera(48,1,.1,220);
cameraLook=new THREE.Vector3(0,.1,0);
cameraFocus=new THREE.Vector3(0,.25,0);
camera.position.set(20,17,20);
camera.lookAt(0,0,0);

 // Android WebView compatibility pass: 1.1.3
 // Android WebView devices differ in GPU/antialias support. Try a conservative
 // mobile context first, then a standard context on a fresh canvas.
 const contextAttempts=[
  {antialias:false,alpha:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:false},
  {antialias:true,alpha:false,powerPreference:'default',failIfMajorPerformanceCaveat:false}
 ];
 let rendererError=null;
 renderer=null;
 for(let attempt=0;attempt<contextAttempts.length;attempt++){
  canvas=document.createElement('canvas');
  canvas.id='board3dCanvas';
  canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:2;touch-action:pan-y;';
  stage.appendChild(canvas);
  try{
   renderer=new THREE.WebGLRenderer(Object.assign({canvas},contextAttempts[attempt]));
   window.__faravana3DStatus={
    state:'initializing',stage:'webgl-context-created',
    contextAttempt:attempt+1,
    contextAttributes:renderer.getContext().getContextAttributes()
   };
   break;
  }catch(error){
   rendererError=error;
   console.error('[Faravana 3D] WebGL context attempt '+(attempt+1)+' failed',error);
   canvas.remove();
   canvas=null;
  }
 }
 if(!renderer){
  started=false;
  const fallbackBoard=document.getElementById('board');
  if(fallbackBoard)fallbackBoard.style.display='grid';
  force2DFallback=true;
  window.__faravana3DStatus={state:'fallback-2d',stage:'webgl-context-creation',error:String(rendererError&&rendererError.message||rendererError||'WebGL unavailable')};
  console.error('[Faravana 3D] WebGL unavailable; using interactive 2D board',rendererError);
  return false;
 }

 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
 renderer.shadowMap.enabled=true;
 renderer.shadowMap.autoUpdate=false;
 renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.info.autoReset=true;
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;
 renderer.toneMappingExposure=1.22;

 scene.add(new THREE.HemisphereLight(0xfff3d9,0x183d2d,2.5));

 const key=new THREE.DirectionalLight(0xffe6b2,3.5);
 key.position.set(-7,15,8);
 key.castShadow=true;
 key.shadow.mapSize.set(1024,1024);
key.shadow.bias=-0.00015;
key.shadow.normalBias=0.025;
key.shadow.radius=4;
 key.shadow.camera.left=-12;
 key.shadow.camera.right=12;
 key.shadow.camera.top=12;
 key.shadow.camera.bottom=-12;
 scene.add(key);

 const fill=new THREE.DirectionalLight(0x79d9b0,1.4);
 fill.position.set(8,7,-8);
 scene.add(fill);

 tiles=[];
 buildings=[];
 buildBoard();

 scene.traverse(o=>{
  if(o.isMesh && o.parent && o.parent.userData.decorative){
   o.castShadow=false;
   o.receiveShadow=false;
  }
 });

 const resize=()=>{
  const w=stage.clientWidth,h=stage.clientHeight;
  if(!w||!h)return;
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
  renderer.setSize(w,h,false);
 };
 boardResizeFn=resize;
 if(boardResizeObserver)boardResizeObserver.disconnect();
 if(boardResizeHandler){
  window.removeEventListener('resize',boardResizeHandler);
  boardResizeHandler=null;
 }
 if(window.ResizeObserver){
  boardResizeObserver=new ResizeObserver(resize);
  boardResizeObserver.observe(stage);
 }else{
  boardResizeHandler=resize;
  window.addEventListener('resize',boardResizeHandler);
 }
 resize();

 canvas.addEventListener('pointerdown',e=>{
drag={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false};
canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove',e=>{
if(!drag)return;
const dx=e.clientX-drag.x;
if(Math.abs(e.clientX-drag.startX)+Math.abs(e.clientY-drag.startY)>7)drag.moved=true;
if(drag.moved){
cameraMode='manual';
angle+=dx*.006;
}
drag.x=e.clientX;
drag.y=e.clientY;
});
canvas.addEventListener('pointerup',e=>{
if(drag&&!drag.moved){
const rect=canvas.getBoundingClientRect();
const mouse=new THREE.Vector2(
((e.clientX-rect.left)/rect.width)*2-1,
-((e.clientY-rect.top)/rect.height)*2+1
);
const ray=new THREE.Raycaster();
ray.setFromCamera(mouse,camera);
const hit=ray.intersectObjects(tiles.map(t=>t.tile),false)[0];
if(hit){
 const selected=tiles.findIndex(t=>t.tile===hit.object);
 if(selected>=0){
  selectedPropertyIndex=selected;
  cameraFocus.copy(hit.object.parent.position);
  cameraFocus.y=.25;
  cameraFocusActive=true;
  cameraMode='manual';
  cameraZoom=1.3;
  window.__faravana3DStatus=window.__faravana3DStatus||{};
  window.__faravana3DStatus.selectedProperty=selected;
  window.dispatchEvent(new CustomEvent('faravana-property-selected',{detail:{index:selected}}));
 }
}
}
drag=null;
});
canvas.addEventListener('pointercancel',()=>drag=null);
canvas.addEventListener('wheel',e=>{
e.preventDefault();
cameraMode='manual';
cameraZoom=Math.max(.65,Math.min(2,cameraZoom+(e.deltaY<0?.12:-.12)));
},{passive:false});

 const desiredCamera=new THREE.Vector3();
 const targetLook=new THREE.Vector3();

 let lastRenderTime=0;
 let animationFrameId=0;
 let renderFailed=false;

 const recoverTo2D=(error)=>{
  if(force2DFallback)return;
  force2DFallback=true;
  renderFailed=true;
  if(animationFrameId)cancelAnimationFrame(animationFrameId);
  started=false;
  if(stage)stage.classList.remove('monopoly-3d-active');
  if(canvas){canvas.style.display='none';}
  const fallbackBoard=document.getElementById('board');
  if(fallbackBoard)fallbackBoard.style.display='grid';
  window.__faravana3DStatus={
   state:'fallback-2d',
   stage:'webgl-unavailable',
   error:String(error&&error.stack||error&&error.message||error||'Unknown 3D error'),
   width:stage?stage.clientWidth:0,
   height:stage?stage.clientHeight:0
  };
  console.error('[Faravana 3D] Switching to interactive 2D board:',window.__faravana3DStatus);
 };

 canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();
  recoverTo2D('WebGL context lost');
 });

 canvas.addEventListener('webglcontextrestored',()=>{
  setTimeout(()=>{
   if(!started&&lastGame){
    window.renderMonopoly3D(
     lastGame,lastPositions,lastNames,lastPrices,lastColors
    );
   }
  },500);
 });

 const animate=()=>{
  if(renderFailed)return;
  animationFrameId=requestAnimationFrame(animate);
  if(!renderer||!scene)return;
  const now=performance.now();
  if(now-lastRenderTime<33)return;
  lastRenderTime=now;
  if(player&&player.userData.targetPosition){
  player.position.lerp(player.userData.targetPosition,.22);
 }
 if(bot&&bot.userData.targetPosition){
  bot.position.lerp(bot.userData.targetPosition,.22);
 }
 if(diceRig&&diceRig.visible){
  const remaining=diceSpinUntil-now;
  if(remaining>0){
   const speed=remaining>260?.42:.16;
   diceA.rotation.x+=speed;diceA.rotation.y+=speed*1.23;diceA.rotation.z+=speed*.78;
   diceB.rotation.x-=speed*1.12;diceB.rotation.y+=speed*.91;diceB.rotation.z-=speed*.66;
   diceRig.position.y=.72+Math.sin(now*.018)*.10;
  }else if(!diceSettled){
   const faceRotation=value=>{
    if(value===1)return [0,0,0];
    if(value===2)return [-Math.PI/2,0,0];
    if(value===3)return [0,0,Math.PI/2];
    if(value===4)return [0,0,-Math.PI/2];
    if(value===5)return [Math.PI/2,0,0];
    return [Math.PI,0,0];
   };
   const a=faceRotation(diceSpinValues[0]),b=faceRotation(diceSpinValues[1]);
   diceA.rotation.set(a[0],a[1],a[2]);
   diceB.rotation.set(b[0],b[1],b[2]);
   diceRig.position.y=.72;
   diceSettled=true;
  }
  if(now>=diceHideAt)diceRig.visible=false;
  if(window.__faravana3DStatus)window.__faravana3DStatus.dice={visible:diceRig.visible,settled:diceSettled,values:diceSpinValues.slice()};
 }
 let tx=0,tz=0,ty=.1,radius=20.5,height=17.5,zoom=cameraZoom,targetSource='overview';
if(cameraMode==='smart'){
const focus=activeToken==='bot'?(bot||player):(player||bot);
targetSource=focus?'token':'overview';
if(focus){
tx=focus.position.x;
tz=focus.position.z;
ty=.38;
radius=4.0;
height=11.0;
}else{
const index=activeToken==='bot'?Number(lastGame&&lastGame.botPos||0):Number(lastGame&&lastGame.pos||0);
const tile=tiles[index];
if(tile){
tx=tile.group.position.x;
tz=tile.group.position.z;
ty=.38;
radius=4.0;
height=11.0;
targetSource='tile-fallback';
}
}
zoom=1;
}else if(cameraMode==='manual'){
if(cameraFocusActive){
tx=cameraFocus.x;
tz=cameraFocus.z;
ty=cameraFocus.y;
radius=9.2;
height=7.0;
}
}
desiredCamera.set(
tx+Math.sin(angle)*radius/zoom,
ty+height/zoom,
tz+Math.cos(angle)*radius/zoom
);
targetLook.set(tx,ty,tz);
camera.position.lerp(desiredCamera,.35);
cameraLook.lerp(targetLook,.35);
camera.lookAt(cameraLook);
  if(window.__faravana3DStatus){
   const dx=camera.position.x-cameraLook.x;
   const dy=camera.position.y-cameraLook.y;
   const dz=camera.position.z-cameraLook.z;
   window.__faravana3DStatus.camera={
    distance:camera.position.distanceTo(cameraLook),
    elevationDegrees:Math.atan2(dy,Math.hypot(dx,dz))*180/Math.PI,
    desiredDistance:Math.hypot(radius,height),radius,height,
    mode:cameraMode,activeToken,
    target:{x:tx,y:ty,z:tz},
    playerReady:!!player,botReady:!!bot,
    focusAvailable:!!(activeToken==='bot'?(bot||player):(player||bot)),
    targetSource:targetSource||'overview'
   };
  }
  try{
   renderer.render(scene,camera);
  }catch(renderError){
   recoverTo2D(renderError);
  }
 };
 animate();

 stage.classList.add('monopoly-3d-active');
 if(oldBoard)oldBoard.style.display='none';
 started=true;
 return true;
}

window.selectMonopoly3DProperty=function(index){
 const i=Number(index);
 if(!Number.isInteger(i)||i<0||i>=tiles.length)return false;
 selectedPropertyIndex=i;
 const tile=tiles[i];
 if(tile){
  cameraFocus.copy(tile.group.position);
  cameraFocus.y=.25;
  cameraFocusActive=true;
  cameraMode='manual';
  cameraZoom=1.3;
 }
 window.__faravana3DStatus=window.__faravana3DStatus||{};
 window.__faravana3DStatus.selectedProperty=i;
 window.dispatchEvent(new CustomEvent('faravana-property-selected',{detail:{index:i}}));
 return true;
};
window.setMonopolyCameraMode=function(mode){
if(!['smart','overview','manual'].includes(mode))return;
cameraMode=mode;
if(mode==='smart'){
cameraFocusActive=false;
cameraZoom=1;
}
if(mode==='overview'){
cameraFocusActive=false;
cameraZoom=1;
}
};
window.zoomMonopolyCamera=function(delta){
cameraMode='manual';
cameraZoom=Math.max(.65,Math.min(2,cameraZoom+delta));
};
let pendingRender=null;
let initRetryFrame=0;
let initRetryCount=0;
function retryVisibleInit(){
 if(started||!pendingRender)return;
 const run=()=>{
  initRetryFrame=0;
  if(started||!pendingRender)return;
  const target=document.querySelector('#monopoly .board-stage');
  if(target){
   const rect=target.getBoundingClientRect();
   if(rect.width>=80&&rect.height>=120){
    stage=target;
    try{
     if(init()){
      const args=pendingRender;
      pendingRender=null;
      initRetryCount=0;
      if(boardResizeFn)boardResizeFn();
      refreshBoard(args.game,args.positions,args.names,args.prices,args.colors);
      return;
     }
    }catch(error){
     force2DFallback=true;
     started=false;
     if(stage)stage.classList.remove('monopoly-3d-active');
     if(canvas)canvas.style.display='none';
     const fallbackBoard=document.getElementById('board');
     if(fallbackBoard)fallbackBoard.style.display='grid';
     window.__faravana3DStatus={state:'fallback-2d',stage:'initialize-scene',error:String(error&&error.stack||error&&error.message||error)};
     console.error('[Faravana 3D] Initialization failed; using interactive 2D board',error);
     return;
    }
   }
  }
  initRetryCount++;
  if(initRetryCount<90){
   initRetryFrame=requestAnimationFrame(run);
  }else{
   initRetryCount=0;
   setTimeout(()=>{if(pendingRender)retryVisibleInit();},700);
  }
 };
 if(!initRetryFrame)initRetryFrame=requestAnimationFrame(run);
}
window.renderMonopoly3D=function(game,positions,names,prices,colors){
 if(force2DFallback){
  const fallbackBoard=document.getElementById('board');
  if(fallbackBoard)fallbackBoard.style.display='grid';
  return false;
 }
 pendingRender={game,positions,names,prices,colors};
 try{
  if(!started&&!init()){
   if(!window.THREE){
    force2DFallback=true;
    const fallbackBoard=document.getElementById('board');
    if(fallbackBoard)fallbackBoard.style.display='grid';
    window.__faravana3DStatus={state:'fallback-2d',stage:'three-js-load',error:'کتابخانه Three.js بارگذاری نشده است'};
   }else if(!window.__faravana3DStatus||window.__faravana3DStatus.state!=='error'){
    retryVisibleInit();
   }
   return;
  }
  if(!stage)return;
  const rect=stage.getBoundingClientRect();
  if(Math.max(stage.clientWidth,rect.width)<80||Math.max(stage.clientHeight,rect.height)<120){
   retryVisibleInit();
   return;
  }
  if(boardResizeFn)boardResizeFn();
  refreshBoard(game,positions,names,prices,colors);
  pendingRender=null;
  initRetryCount=0;
  window.__faravana3DStatus={
   state:'running',stage:'rendered',
   width:stage.clientWidth,height:stage.clientHeight,
   renderer:renderer&&renderer.info?renderer.info.render:null,
   cameraMode:cameraMode,selectedProperty:selectedPropertyIndex,
   city:{coastal:true,waterfront:true,propertyLots:propertyLots.length,propertyStructures:propertyStructures.filter(Boolean).length},
   webgl:!!(renderer&&renderer.getContext())
  };
 }catch(error){
  if(started){
   console.error('[Faravana 3D] Board refresh failed; keeping 2D board available',error);
  }
  force2DFallback=true;
  started=false;
  if(stage)stage.classList.remove('monopoly-3d-active');
  if(canvas)canvas.style.display='none';
  const fallbackBoard=document.getElementById('board');
  if(fallbackBoard)fallbackBoard.style.display='grid';
  window.__faravana3DStatus={state:'fallback-2d',stage:'board-refresh',error:String(error&&error.stack||error&&error.message||error)};
 }
};

})();
// Monopoly smart camera: vertical overhead framing (90-degree view).

// Faravana 1.1.10: Android WebView-safe canvas rounding and overhead smart camera.

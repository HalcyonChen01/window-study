function buildPosedAssets(T, scene, colored=false, importedFigure=null) {
const v = (x,y,z) => new T.Vector3(x,y,z);
const vector = values => v(...values);
const mat = (value, roughness=.78, metalness=0) =>
  new T.MeshStandardMaterial({color:value, roughness, metalness});
const clay = {
  shell:mat(0xbebfba,.39,.20), liner:mat(0x505551), alloy:mat(0x969d99,.43,.25),
  cloth:mat(0x999d97), cuff:mat(0x686e6a), band:mat(0xc2c1b9),
  skin:mat(0xb1ada5), hair:mat(0x50524e), socket:mat(0x434a48),
  stitch:mat(0x777c77), shoe:mat(0xaeb2aa), sole:mat(0x646963),
  timber:mat(0xa2a29a), edge:mat(0x767771), steel:mat(0x666e6b,.58,.13),
  paper:mat(0xc2c1b7), ground:mat(0x868b84), wall:mat(0x787f77)
};
if (colored) {
  const colors={shell:0xb8c0bb,alloy:0x929e9f,liner:0x37403c,cloth:0x979b94,cuff:0x697774,
    band:0xd4a234,skin:0xd8aa85,hair:0x302c26,socket:0x424b49,timber:0xa07850,
    edge:0x64513e,steel:0x475852,paper:0xe1d6af};
  for (const [name,color] of Object.entries(colors)) clay[name].color.setHex(color);
}
const ballGeo = new T.SphereGeometry(1,28,20);

function group(parent, name, pos=[0,0,0]) {
  const node = new T.Group();
  node.name = name;
  node.position.set(...pos);
  parent.add(node);
  return node;
}
function mesh(parent, name, geometry, material, pos=[0,0,0]) {
  const node = new T.Mesh(geometry,material);
  node.name=name;
  node.position.set(...pos);
  node.castShadow=true;
  node.receiveShadow=true;
  parent.add(node);
  return node;
}
function ellipsoid(parent,name,pos,dimensions,material) {
  const node=mesh(parent,name,ballGeo,material,pos);
  node.scale.set(...dimensions);
  return node;
}
function shapePlate(parent,name,outline,thickness,bevel,material) {
  const shape=new T.Shape();
  outline.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));
  shape.closePath();
  const geo=new T.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:true,
    bevelThickness:bevel,bevelSize:bevel,bevelSegments:2,steps:1,curveSegments:10});
  geo.translate(0,0,-thickness/2);
  return mesh(parent,name,geo,material);
}
function plate(parent,name,pos,[w,h,d],bevel,material) {
  const c=Math.min(w,h)*.085;
  const outline=[[-w/2+c,-h/2],[w/2-c,-h/2],[w/2,-h/2+c],[w/2,h/2-c],
    [w/2-c,h/2],[-w/2+c,h/2],[-w/2,h/2-c],[-w/2,-h/2+c]];
  const node=shapePlate(parent,name,outline,d,bevel,material);
  node.position.set(...pos);
  return node;
}
function rod(parent,name,a,b,r1,r2,material,sides=12) {
  const start=vector(a),end=vector(b),axis=end.clone().sub(start);
  const node=mesh(parent,name,new T.CylinderGeometry(r2,r1,axis.length(),sides),material,start.lerp(end,.5).toArray());
  node.quaternion.setFromUnitVectors(v(0,1,0),axis.normalize());
  return node;
}
function tube(parent,name,points,radius,material) {
  const curve=new T.CatmullRomCurve3(points.map(vector));
  return mesh(parent,name,new T.TubeGeometry(curve,Math.max(12,points.length*5),radius,7,false),material);
}
function ring(parent,name,center,r,t,material) {
  return mesh(parent,name,new T.TorusGeometry(r,t,10,48),material,center);
}

// The lofts model the posed silhouette and broad folds directly into the mesh.
// A station contains a center, two ellipse radii and an optional fold depth.
function loft(parent,name,stations,material,sectors=32) {
  const positions=[],indices=[];
  const centers=stations.map(s=>vector(s[0]));
  for(let j=0;j<stations.length;j++){
    const [,rx,rz,crease=0]=stations[j];
    const axis=centers[Math.min(j+1,stations.length-1)].clone()
      .sub(centers[Math.max(j-1,0)]).normalize();
    const guide=Math.abs(axis.x)>.83?v(0,1,0):v(1,0,0);
    const right=guide.addScaledVector(axis,-guide.dot(axis)).normalize();
    const front=right.clone().cross(axis);
    for(let i=0;i<sectors;i++){
      const theta=i/sectors*Math.PI*2;
      const fold=crease*(Math.sin(theta*3+j*.79)+.32*Math.sin(theta*7-j*1.37));
      positions.push(...centers[j].clone().addScaledVector(right,(rx+fold)*Math.cos(theta))
        .addScaledVector(front,(rz+fold)*Math.sin(theta)).toArray());
      if(j>0){
        const a=(j-1)*sectors+i,b=(j-1)*sectors+(i+1)%sectors;
        indices.push(a,a+sectors,b,b,a+sectors,b+sectors);
      }
    }
  }
  const first=positions.length/3;
  positions.push(...centers[0].toArray(),...centers.at(-1).toArray());
  const lastRing=(stations.length-1)*sectors;
  for(let i=0;i<sectors;i++){
    const next=(i+1)%sectors;
    indices.push(first,i,next,first+1,lastRing+next,lastRing+i);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return mesh(parent,name,geo,material);
}

const figure=group(scene,'Seated figure',[-.17,0,-.31]);
if(importedFigure){
  figure.add(importedFigure);
}else{
figure.rotation.y=-.05;
loft(figure,'Jacket body',[
 [[0,.011,-.192],.137,.105],[[0,.049,-.194],.190,.127,.005],[[0,.11,-.18],.212,.143,.012],
 [[0,.21,-.16],.22,.145,.015],[[0,.34,-.155],.192,.131,.009],
 [[0,.47,-.102],.188,.122,.007],[[0,.59,-.055],.205,.112,.008],
 [[0,.66,-.017],.204,.091,.005],[[0,.708,.002],.147,.080],
 [[0,.733,.008],.092,.064]
],clay.cloth);
loft(figure,'Rolled jacket hem',[
 [[0,.016,-.193],.14,.107],[[0,.042,-.194],.186,.128,.004],
 [[0,.063,-.190],.200,.135,.005]
],clay.cuff);
tube(figure,'Zipper and jacket opening',[[0,.22,-.009],[-.012,.34,-.012],
 [-.024,.46,.021],[-.005,.58,.062],[.014,.689,.085]],.008,clay.stitch);
plate(figure,'Offset chest pocket',[-.097,.515,.023],[.104,.102,.012],.004,clay.cuff).rotation.x=-.23;
tube(figure,'Inner collar',[[-.114,.695,.049],[-.118,.762,.006],[0,.782,-.05],
 [.117,.756,.007],[.105,.70,.066]],.031,clay.cuff);

// Helmet shell, layered face seal and ear couplers. The visor has its own surface.
const head=group(figure,'Helmet and head',[0,.815,.059]);
head.rotation.set(.20,-.13,-.045);
const helmetOutline=[];
const shell=mesh(head,'Segmented helmet shell',new T.SphereGeometry(1,40,28,
  Math.PI,Math.PI,.025,Math.PI-.05),clay.shell,[0,.112,.023]);
shell.scale.set(.163,.205,.153);
for(let i=0;i<=52;i++){
  const a=i/52*Math.PI*2;
  helmetOutline.push([.154*Math.cos(a),.110+.182*Math.sin(a),.028+.024*Math.sin(a)]);
}
tube(head,'Inset rubber visor seal',helmetOutline,.015,clay.liner);
tube(head,'Outer visor frame',helmetOutline.map(([x,y,z])=>[x*1.06,.11+(y-.11)*1.035,z-.014]),.009,clay.alloy);
loft(head,'Face with jaw and cheek profile',[
 [[0,-.018,.014],.040,.035],[[0,-.007,.032],.061,.061],
 [[0,.028,.040],.089,.076],[[0,.074,.033],.109,.089],
 [[0,.117,.033],.113,.088],[[0,.16,.024],.111,.084],
 [[0,.207,.014],.090,.068],[[0,.230,.011],.044,.041]
],clay.skin);
const crown=ellipsoid(head,'Crown of hair',[0,.189,.018],[.122,.080,.105],clay.hair);
crown.rotation.z=.13;
for(let i=0;i<5;i++){
  const x=-.080+.041*i, y=.139+.036*Math.sin(i*.54), z=.111-Math.abs(x)*.26;
  loft(head,'Swept hair lock',[
    [[x-.026,y,z],.001,.001],[[x-.015,y+.016,z+.003],.013,.009],
    [[x+.003,y+.034,z+.006],.022,.016],[[x+.012,y+.054,z-.021],.022,.026]
  ],clay.hair,14);
}
ellipsoid(head,'Nose',[.001,.081,.121],[.012,.018,.012],clay.skin);
tube(head,'Mouth fold',[[-.028,.039,.106],[0,.037,.117],[.026,.04,.108]],.003,clay.stitch);
for(const k of [-1,1]){
  const x=k*.048;
  tube(head,'Lowered eyelid',[[x-.023,.106,.108],[x,.102,.124],[x+.022,.106,.111]],.0035,clay.hair);
  tube(head,'Brow',[[x-.021,.120,.114],[x,.125,.121],[x+.022,.122,.110]],.0034,clay.hair);
  rod(head,'Communications housing',[k*.130,.104,-.035],[k*.181,.104,-.035],.059,.051,clay.liner,20);
  rod(head,'Ear cap',[k*.175,.104,-.035],[k*.197,.104,-.035],.045,.039,clay.alloy,20);
  rod(head,'Inset ear cap fastener',[k*.195,.104,-.035],[k*.202,.104,-.035],.016,.016,clay.socket,12);
  const hardware=plate(head,'Lower shell hinge',[k*.136,-.019,.032],[.042,.079,.037],.006,clay.alloy);
  hardware.rotation.z=-k*.37;
}
const visorMaterial=new T.MeshPhysicalMaterial({color:0xc4ceca,transparent:true,opacity:.115,
  roughness:.15,metalness:0,depthWrite:false,clearcoat:1,side:T.FrontSide});
const visor=mesh(head,'Clear curved visor',new T.SphereGeometry(1,40,26,0,Math.PI),visorMaterial,[0,.112,.022]);
visor.scale.set(.154,.181,.146);
visor.castShadow=false;

// Bent legs and separate arm sleeves wrap across the front of the knees.
for(const k of [-1,1]){
  const x=k*.123, kneeY=k<0?.51:.478, kneeZ=k<0?.325:.355;
  const ankleZ=k<0?.47:.519;
  loft(figure,'Cargo shorts',[
    [[x,.144,-.176],.091,.090],[[x,.210,-.100],.103,.091,.012],
    [[x,.297,.001],.095,.091,.009],[[x*1.05,.36,.089],.092,.086,.009],
    [[x*1.08,.402,.166],.085,.079,.005]
  ],clay.cuff);
  const cargo=plate(figure,'Cargo pocket',[x+k*.079,.31,.017],[.014,.131,.111],.005,clay.stitch);
  cargo.rotation.x=-.56;
  if(k<0){
    loft(figure,'Bent natural leg',[
      [[x,.378,.136],.071,.072],[[x,.445,.224],.068,.072],
      [[x,.489,.283],.065,.068],[[x,.493,.314],.061,.066],
      [[x,.431,.353],.052,.058],[[x,.366,.371],.056,.052],
      [[x,.299,.385],.053,.048],[[x,.219,.415],.038,.041],
      [[x,.126,ankleZ],.032,.037]
    ],clay.skin);
  } else {
    rod(figure,'Prosthesis upper yoke',[x,.382,.137],[x,.450,.298],.054,.050,clay.socket,10);
    for(const side of [-1,1]){
      const xx=x+side*.041;
      rod(figure,'Knee axle cap',[xx-side*.008,kneeY-.021,kneeZ],
        [xx+side*.012,kneeY-.021,kneeZ],.053,.048,clay.alloy,16);
      rod(figure,'Knee cap bolt',[xx+side*.011,kneeY-.021,kneeZ],
        [xx+side*.018,kneeY-.021,kneeZ],.023,.021,clay.socket,10);
      rod(figure,'Open shin strut',[xx,kneeY-.049,kneeZ+.015],
        [x+side*.025,.127,ankleZ],.015,.012,clay.alloy);
    }
    rod(figure,'Hydraulic piston',[x+.052,.357,.401],[x+.048,.208,.500],.020,.018,clay.stitch,10);
    rod(figure,'Piston shaft',[x+.048,.241,.477],[x+.029,.116,ankleZ+.006],.011,.011,clay.alloy,10);
    tube(figure,'Return hose',[[x-.043,.43,.35],[x-.071,.352,.373],[x-.069,.251,.423],
      [x-.027,.125,ankleZ]],.008,clay.socket);
    rod(figure,'Ankle hinge',[x-.035,.121,ankleZ],[x+.035,.121,ankleZ],.028,.028,clay.socket);
  }
  const foot=group(figure,'Boot',[x,0,ankleZ+.03]);
  foot.rotation.y=k*.095;
  const shoeOutline=[[-.054,-.09],[.056,-.09],[.063,-.054],[.063,.052],
    [.044,.107],[-.04,.108],[-.062,.068],[-.062,-.049]];
  const outsole=shapePlate(foot,'Molded outsole',shoeOutline,.022,.006,clay.sole);
  outsole.rotation.x=Math.PI/2;outsole.position.y=.020;
  ellipsoid(foot,'Boot leather upper',[0,.063,.011],[.057,.045,.092],clay.shoe);
  ellipsoid(foot,'Padded ankle',[0,.095,-.039],[.049,.061,.054],clay.cuff);
  for(let i=0;i<4;i++){const z=-.019+i*.016;tube(foot,'Boot lace',[[-.032,.101,z],[0,.114,z+.007],[.030,.101,z]],.004,clay.band)}
}

for(const k of [-1,1]){
  const drift=k<0?.027:0;
  const path=[
    [[k*.156,.642,-.026],.069,.071],[[k*.203,.607,.002],.086,.079,.004],
    [[k*.228,.56,.051],.083,.077,.008],[[k*.247,.503,.108],.078,.069,.009],
    [[k*.263,.447,.176],.068,.067,.008],[[k*.266,.402+drift,.241],.066,.061,.009],
    [[k*.246,.401+drift,.310],.066,.063,.009],[[k*.196,.416+drift,.366],.062,.059,.007],
    [[k*.136,.426+drift,.409],.055,.050,.007],[[k*.081,.447+drift,.435],.044,.043,.004],
    [[k*.037,.456+drift,.444],.038,.039]
  ];
  loft(figure,'Continuous bent sleeve',path,clay.cloth);
  for(const [start,end] of [[1,2],[2,3]]){
    const [a,ar,az]=path[start],[b,br,bz]=path[end];
    const at=t=>vector(a).lerp(vector(b),t).toArray();
    loft(figure,'Contrast arm tape',[[at(.22),ar+.005,az+.004],
      [at(.46),(ar+br)/2+.006,(az+bz)/2+.006],[at(.72),br+.007,bz+.006]],clay.band);
  }
  loft(figure,'Ribbed cuff',[
    [[k*.078,.447+drift,.437],.047,.046],[[k*.057,.451+drift,.442],.045,.042],
    [[k*.039,.455+drift,.448],.041,.040]
  ],clay.cuff);
  const hand=group(figure,'Resting hand',[k*.023,.451+drift,.452]);
  hand.rotation.set(-.25,k*.22,k*.07);
  ellipsoid(hand,'Palm',[-k*.021,.002,.011],[.047,.023,.032],clay.skin);
  for(let i=0;i<4;i++){
    const y=.019-i*.012, reach=.040+Math.sin((i+1)/5*Math.PI)*.024;
    tube(hand,'Curled finger',[[0,y,.021],[-k*.026,y+.002,.027],
      [-k*reach,y-.008,.020],[-k*(reach+.007),y-.015,.005]],.007,clay.skin);
  }
  tube(hand,'Thumb',[[k*.007,.012,.004],[-k*.009,.031,.011],
    [-k*.031,.033,.019]],.010,clay.skin);
}

// Eyelid planes, collar facings and machined details stay legible at close range.
for(const k of [-1,1]){
  const x=k*.048;
  ellipsoid(head,'Lower eye plane',[x,.098,.114],[.021,.008,.009],clay.skin);
  tube(head,'Upper eyelash',[[x-.018,.103,.116],[x,.100,.126],[x+.019,.104,.118]],.0024,clay.hair);
  const lapel=shapePlate(figure,'Folded jacket lapel',[[0,0],[k*.071,.116],[k*.119,.125],
    [k*.109,.092],[k*.086,.090],[k*.093,.073]],.009,.002,clay.cloth);
  lapel.position.set(k*.018,.582,.084);lapel.rotation.x=-.23;
  tube(figure,'Collar edge piping',[[k*.027,.585,.091],[k*.071,.642,.089],
    [k*.10,.690,.079],[k*.134,.703,.065]],.004,clay.stitch);
  for(let i=0;i<3;i++){
    tube(figure,'Compressed elbow fold',[[k*.286,.461+i*.021,.207-i*.027],
      [k*.304,.451+i*.02,.229-i*.028],[k*.312,.443+i*.019,.260-i*.03]],.006,clay.cloth);
  }
  for(let i=0;i<3;i++){
    const a=i/3*Math.PI*2;
    rod(head,'Countersunk shell stud',[k*.179,.103+.031*Math.cos(a),-.035+.031*Math.sin(a)],
      [k*.185,.103+.031*Math.cos(a),-.035+.031*Math.sin(a)],.005,.005,clay.socket,8);
  }
}
tube(head,'Lower lip',[[-.016,.034,.112],[0,.032,.118],[.016,.035,.112]],.0035,clay.skin);
plate(figure,'Zipper pull',[.015,.586,.081],[.016,.034,.006],.002,clay.alloy);
// In the installed pose, shoulders lean back while feet, knees and hands keep their contacts.
if(colored){
  figure.updateMatrixWorld(true);
  figure.traverse(part=>{
    if(!part.isMesh)return;
    part.geometry=part.geometry.clone();
    const positions=part.geometry.attributes.position;
    const toBody=figure.matrixWorld.clone().invert().multiply(part.matrixWorld);
    const fromBody=toBody.clone().invert(),point=new T.Vector3();
    for(let i=0;i<positions.count;i++){
      point.fromBufferAttribute(positions,i).applyMatrix4(toBody);
      const height=T.MathUtils.smoothstep(point.y,.23,.76);
      const back=1-T.MathUtils.smoothstep(point.z,.18,.37);
      point.z=Math.max(-.31,point.z-.255*height*back);
      point.applyMatrix4(fromBody);positions.setXYZ(i,point.x,point.y,point.z);
    }
    part.geometry.computeVertexNormals();part.geometry.computeBoundingSphere();
  });
}

// Build the furniture in its upright coordinate system, then settle it on the floor.
}
function horizontal(parent,name,pos,w,d,thickness,material){
  const p=plate(parent,name,pos,[w,d,thickness],.004,material);
  p.rotation.x=-Math.PI/2;
  return p;
}
function onFloor(node,position,rotation) {
  node.rotation.set(...rotation,'YXZ');
  node.position.set(...position);
  node.updateMatrixWorld(true);
  node.position.y+=.004-new T.Box3().setFromObject(node,true).min.y;
}
const desk=group(scene,'Overturned school desk');
horizontal(desk,'Desktop edge band',[0,.72,0],.87,.51,.036,clay.edge);
horizontal(desk,'Beveled desktop',[0,.741,0],.861,.501,.016,clay.timber);
horizontal(desk,'Open book tray floor',[0,.535,-.023],.756,.427,.021,clay.edge);
for(const k of [-1,1]){
  plate(desk,'Book tray end',[k*.376,.613,-.021],[.429,.142,.017],.006,clay.timber).rotation.y=Math.PI/2;
  for(const z of [-.188,.182]){
    const xx=k*.348;
    rod(desk,'Square steel desk leg',[xx,.615,z],[xx+k*.038,.052,z*1.13],.021,.021,clay.steel,4).rotateY(Math.PI/4);
    rod(desk,'Rubber end cap',[xx+k*.038,.052,z*1.13],[xx+k*.040,.018,z*1.15],.024,.024,clay.sole,4).rotateY(Math.PI/4);
    ellipsoid(desk,'Countersunk screw',[xx,.751,z],[.008,.002,.008],clay.steel);
  }
  rod(desk,'Side stretcher',[k*.373,.184,-.219],[k*.373,.184,.214],.015,.015,clay.steel,4).rotateY(Math.PI/4);
}
plate(desk,'Modesty panel',[0,.56,-.227],[.74,.26,.024],.003,clay.timber);
rod(desk,'Rear stretcher',[-.376,.18,-.212],[.376,.18,-.212],.015,.015,clay.steel,4).rotateY(Math.PI/4);
for(const k of [-1,1]){
  rod(desk,'Tray bracket',[k*.324,.533,-.10],[k*.324,.668,-.201],.013,.013,clay.steel,4);
}
const notebook=group(desk,'Notebook wedged in tray',[.17,.558,-.069]);
notebook.rotation.y=.18;
horizontal(notebook,'Bound cover',[0,0,0],.172,.232,.025,clay.edge);
horizontal(notebook,'Page block',[.005,.014,0],.16,.218,.009,clay.paper);
onFloor(desk,[-1.44,0,-.06],[-.15,-.43,-1.34]);

const chair=group(scene,'Overturned school chair');
horizontal(chair,'Seat pan',[0,.399,0],.412,.387,.031,clay.timber);
horizontal(chair,'Seat pan laminate',[0,.380,0],.401,.373,.011,clay.edge);
const backOutline=[[-.184,-.068],[.181,-.068],[.195,-.038],[.196,.051],
  [.158,.074],[-.156,.073],[-.197,.052],[-.198,-.036]];
const back=shapePlate(chair,'Rounded backrest',backOutline,.023,.009,clay.timber);
back.position.set(0,.653,-.209);
back.rotation.x=-.14;
for(const k of [-1,1]){
  const x=k*.161;
  tube(chair,'Bent steel side frame',[[k*.18,.026,.184],[x,.288,.147],
    [x,.372,.129],[x,.374,-.166],[x,.446,-.181],[x,.641,-.225]],.015,clay.steel);
  rod(chair,'Rear chair leg',[x,.366,-.174],[k*.190,.028,-.200],.016,.015,clay.steel);
  rod(chair,'Upright brace',[x,.162,.162],[x,.162,-.186],.011,.011,clay.steel);
  for(const z of [-.201,.181])rod(chair,'Chair foot ferrule',[k*.185,.048,z],[k*.189,.018,z],.021,.021,clay.sole);
  ellipsoid(chair,'Backrest rivet',[x,.652,-.194],[.008,.008,.003],clay.steel);
}
rod(chair,'Rear crossbrace',[-.172,.177,-.194],[.172,.177,-.194],.012,.012,clay.steel);
onFloor(chair,[.96,0,.015],[.21,.36,1.13]);

function page(x,z,angle,fold){
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute([
    -.09,0,-.114, .09,0,-.114, -.09,0,.114, .062,0,.114, .09,fold,.083
  ],3));
  geo.setIndex([0,2,1,1,2,3,1,3,4]);
  geo.computeVertexNormals();
  const p=mesh(scene,'Scattered paper',geo,clay.paper,[x,.019,z]);
  p.rotation.y=angle;
}
page(-.62,.58,.18,.012);
page(.19,.66,-.41,.022);
page(.47,.78,.77,.009);
page(.81,.46,1.7,.013);


return {figure,desk,chair,mesh,clay,group,plate,horizontal,v,vector};
}

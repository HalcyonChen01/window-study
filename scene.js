'use strict';
const T=THREE, canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:false,preserveDrawingBuffer:true});
const scene=new T.Scene(), geometry=new T.Group(), camera=new T.OrthographicCamera();
scene.add(geometry);scene.background=new T.Color(0x333541);
const sun=new T.DirectionalLight(0xffb49e,2.25), sky=new T.HemisphereLight(0xc4d3ed,0x827d92,1.05);
scene.add(sun,sky);
const vec=(x,y,z)=>new T.Vector3(x,y,z);
const {vegetation,figure}=buildClassroom(T,geometry);
const elapsed={value:0};
const goldfish=createGoldfishEvent(T,scene,camera,canvas,figure,characterData);
// MR draws the room scaled around an anchor. Shaders that work in authored room
// coordinates undo that scale with this matrix (identity on the web page).
const roomView={inverse:{value:new T.Matrix4()},mr:{value:0}};
const paperPlane=createPaperPlane(T,scene,goldfish,roomView);
const poseShader=`
 uniform float elapsed;
 uniform float attention,turn,gazePitch;
 uniform float idleBlend;
 uniform vec3 bonePivot[3];
 attribute vec3 rigWeight;
 vec3 rotateJoint(vec3 p,vec3 pivot,float pitch,float yaw){
   vec3 q=p-pivot;
   q.yz=vec2(cos(pitch)*q.y-sin(pitch)*q.z,sin(pitch)*q.y+cos(pitch)*q.z);
   q.xz=vec2(cos(yaw)*q.x+sin(yaw)*q.z,-sin(yaw)*q.x+cos(yaw)*q.z);
   return pivot+q;
 }
 vec3 pose(vec3 p,float isPoint){
   float phase=mod(elapsed,12.);
   float back=smoothstep(1.5,3.6,phase)*(1.-smoothstep(5.5,7.9,phase));
   float look=smoothstep(1.85,3.9,phase)*(1.-smoothstep(5.4,7.7,phase));
   look*=idleBlend;
   // Apply descendant motions first, then carry them with their parent.
   vec3 moved=rotateJoint(p,bonePivot[2]*isPoint,mix(-.24*look,gazePitch*.68,attention),mix(-.36*look,turn*.68,attention));
   vec3 offset=(moved-p)*rigWeight.z;
   vec3 neck=bonePivot[1]*isPoint;
   offset=rotateJoint(offset,vec3(0.),mix(-.14*look,gazePitch*.32,attention),mix(-.20*look,turn*.32,attention))
        +(rotateJoint(p,neck,mix(-.14*look,gazePitch*.32,attention),mix(-.20*look,turn*.32,attention))-p)*rigWeight.y;
   float pitch=(-.075*back+.045*sin(elapsed*1.28))*idleBlend;
   return p+rotateJoint(offset,vec3(0.),pitch,0.)
           +(rotateJoint(p,bonePivot[0]*isPoint,pitch,0.)-p)*rigWeight.x;
 }`;
function applyActorPose(s,pivots){
 s.uniforms.elapsed=elapsed;s.uniforms.bonePivot=pivots;
 Object.assign(s.uniforms,goldfish.uniforms);
 s.vertexShader=poseShader+'\n'+s.vertexShader
   .replace('#include <morphtarget_vertex>','#include <morphtarget_vertex>\n transformed=pose(transformed,1.);')
   .replace('#include <morphnormal_vertex>','#include <morphnormal_vertex>\n objectNormal=normalize(pose(objectNormal,0.));');
}
goldfish.action.material.onBeforeCompile=s=>applyActorPose(s,{value:goldfish.movingPivots});
scene.attach(vegetation);
const {quad}=decodeBakedSurfels(T,window.classroomBake);
const shader=new T.ShaderMaterial({uniforms:{mrView:roomView.mr,roomInverse:roomView.inverse,lampPosition:goldfish.uniforms.lampPosition,lampPower:goldfish.uniforms.lampPower,sunDir:{value:vec(-.5,.9,-.4)}},vertexShader:`
 uniform vec3 lampPosition[8];uniform float lampPower[8];
 uniform float mrView;uniform mat4 roomInverse; attribute float actor;
 attribute vec3 center,axis,tint,occlusion;attribute float radius;uniform vec3 sunDir;
 varying vec2 coord;varying vec3 shade;varying float face;
 void main(){
 if(actor>.5 || (mrView>.5 && center.y<-.025)){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 n=normalize(axis),l=normalize(sunDir);
 vec3 helper=abs(n.y)>.9?vec3(0,0,1):vec3(0,1,0);
 vec3 t=normalize(cross(n,helper)),b=cross(n,t);
 vec3 p=center+radius*(t*position.x+b*position.y);
 float diffuse=max(dot(n,l),0.);
 float depth=center.z+1.60;
 float windowX=center.x+sunDir.x*.64*depth;
 float windowY=center.y+.68*depth;
 float opening=smoothstep(.9,1.04,windowY)*(1.-smoothstep(1.93,2.12,windowY));
 float bars=smoothstep(.045,.16,abs(fract((windowX+.17)/.87+.5)-.5));
 float mask=opening*bars*smoothstep(-1.10,-.90,windowX)*(1.-smoothstep(1.46,1.62,windowX));
 mask=max(mask,.91*smoothstep(1.52,2.07,center.y));
 vec3 viewer=(roomInverse*vec4(cameraPosition,1.)).xyz;
 face=dot(n,normalize(viewer-center));float facing=max(0.,face);
 vec3 ambient=mix(vec3(.25,.29,.40),vec3(.48,.57,.78),n.y*.5+.5);
 float visibility=mix(occlusion.y,occlusion.z,clamp((sunDir.x+1.38)/2.76,0.,1.));
 float direct=diffuse*mix(.05,1.,mask)*mix(.22,1.,visibility);
 float rim=pow(1.-facing,2.5)*diffuse*(.14+.86*mask);
 shade=tint*(ambient*mix(.68,1.,occlusion.x)+vec3(2.9,1.40,.93)*direct)+vec3(.30,.14,.085)*rim;
 for(int i=0;i<8;i++){
   vec3 delta=lampPosition[i]-center;float d2=max(.012,dot(delta,delta));
   float fade=1.-smoothstep(.04,1.32,d2);
   shade+=tint*vec3(1.,.49,.19)*lampPower[i]*fade*max(.07,dot(n,delta*inversesqrt(d2)))/(.11+d2);
 }
 coord=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 }`,fragmentShader:`uniform float mrView; varying vec2 coord;varying vec3 shade;varying float face;void main(){float weight=exp(-2.*dot(coord,coord));if(weight<.14 || face<-.08)discard;vec3 color=shade; if(mrView>.5)color=floor(color*48.+.5)/48.;gl_FragColor=vec4(color,1.);
 #include <colorspace_fragment>
 }`,side:T.DoubleSide});
const cloud=new T.Mesh(quad,shader);cloud.frustumCulled=false;scene.add(cloud);
// Most motes occupy the strip of light near the windows.
const dustGeometry=new T.BufferGeometry(),dustCoords=[];
for(let i=1;i<=310;i++){
 const f=n=>(i*n)%1;
 dustCoords.push(-1.52+3*f(.618034),.16+1.78*f(.754878),-1.38+(i%4?1.24:2.68)*f(.414214));
}
dustGeometry.setAttribute('position',new T.Float32BufferAttribute(dustCoords,3));
const lightSlope={value:.28};
// Project each point back to three openings in the broken sash.
const windowLight=`uniform float lightSlope;
 float shaft(vec3 p){
  float d=p.z+1.60;
  vec2 uv=vec2(p.x-d*lightSlope,p.y+d*.68);
  float h=1.-smoothstep(.16,.34,abs(uv.y-1.72));
  vec3 offset=(uv.x-vec3(-.66,.16,.94))/vec3(.23,.21,.18);
  vec3 bars=exp(-offset*offset);
  // The left bay ends at the lower transom. Let its shaft emerge inside
  // the room, with a feathered vertical profile below that rail.
  float low=(uv.y-1.29)/.17;
  float left=.83*bars.x*exp(-low*low)*(1.-smoothstep(1.41,1.47,uv.y));
  return (left*smoothstep(.10,.85,d)+h*dot(bars.yz,vec2(.76,.55))*smoothstep(.04,.50,d))
    *(1.-smoothstep(2.35,2.95,d));
 }`;
const layers=new T.InstancedMesh(new T.PlaneGeometry(3.25,2.2),new T.ShaderMaterial({
 uniforms:{lightSlope},transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
 vertexShader:`varying vec3 world;void main(){world=(instanceMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);}`,
 fragmentShader:`varying vec3 world;${windowLight}
 void main(){float f=shaft(world);gl_FragColor=vec4(.98,.57,.47,.010*f);}`
}),44);
for(let i=0;i<layers.count;i++)layers.setMatrixAt(i,new T.Matrix4().makeTranslation(0,1.11,-1.58+i*.064));
scene.add(layers);
const litFloor=new T.Mesh(new T.PlaneGeometry(3.15,2.38),new T.ShaderMaterial({
 uniforms:{lightSlope,roomInverse:roomView.inverse},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
 vertexShader:`uniform mat4 roomInverse;varying vec3 world;void main(){vec4 placed=modelMatrix*vec4(position,1.);world=(roomInverse*placed).xyz;gl_Position=projectionMatrix*viewMatrix*placed;}`,
 fragmentShader:`varying vec3 world;${windowLight}void main(){gl_FragColor=vec4(1.,.51,.36,.32*shaft(world));}`
}));
litFloor.rotation.x=-Math.PI/2;litFloor.position.set(0,.021,-.10);scene.add(litFloor);
const dust=new T.Points(dustGeometry,new T.ShaderMaterial({transparent:true,depthWrite:false,
 uniforms:{elapsed,lightSlope},vertexShader:`uniform float elapsed;varying float alpha;${windowLight}
 void main(){float phase=position.x*26.+position.y*15.;
 vec3 p=position+vec3(.10*sin(elapsed*.32+phase),.065*sin(elapsed*.42+phase*1.7),.037*cos(elapsed*.3+phase));
 alpha=.11+.25*pow(.5+.5*sin(phase+elapsed*.55),2.)+.62*shaft(p);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);gl_PointSize=1.2+1.4*fract(phase);}`,
 fragmentShader:`varying float alpha;void main(){float a=1.-smoothstep(.17,.5,length(gl_PointCoord-.5));gl_FragColor=vec4(.94,.83,.59,a*alpha);
 #include <colorspace_fragment>
 }`}));
scene.add(dust);
const papers=[];
geometry.traverse(p=>{if(p.name==='Scattered paper')papers.push(p);});
const pageRest=papers.map(p=>{
 scene.attach(p);p.material.side=T.DoubleSide;
 return {position:p.position.clone(),angle:p.rotation.y,vertices:p.geometry.attributes.position.array.slice()};
});
// The loose exercise-book sheet has enough subdivisions for a travelling curl.
const paperCanvas=document.createElement('canvas');paperCanvas.width=96;paperCanvas.height=128;
const ink=paperCanvas.getContext('2d');ink.fillStyle='#e6dfc9';ink.fillRect(0,0,96,128);
ink.fillStyle='#a8aca2';for(let y=20;y<120;y+=10)ink.fillRect(6,y,84,1);
ink.fillStyle='#bb9780';ink.fillRect(16,4,1,120);
ink.fillStyle='#777c70';for(let i=0;i<4;i++)ink.fillRect(21,27+i*10,22+(i*17)%38,2);
const pageMap=new T.CanvasTexture(paperCanvas);pageMap.colorSpace=T.SRGBColorSpace;
const looseGeo=new T.PlaneGeometry(.22,.29,6,10);looseGeo.rotateX(-Math.PI/2);
const loosePage=new T.Mesh(looseGeo,new T.MeshStandardMaterial({map:pageMap,side:T.DoubleSide,roughness:.96}));
scene.add(loosePage);
const looseRest=looseGeo.attributes.position.array.slice();
function blowLoosePage(time){
 const leg=Math.floor(time/6.5),s=time%6.5,back=leg%2;
 const u=T.MathUtils.clamp((s-.8)/1.9,0,1),travel=u*u*(3-2*u);
 const progress=back?1-travel:travel,arc=Math.sin(Math.PI*u);
 const peel=T.MathUtils.smoothstep(s,.15,.77)*(1-T.MathUtils.smoothstep(s,.8,1.5));
 const after=Math.max(0,s-2.7),settle=Math.sin(after*14)*Math.exp(-after*4);
 const pos=looseGeo.attributes.position;
 loosePage.rotation.set(0,-.32+.62*progress,Math.PI*progress,'YXZ');
 let lowest=Infinity;
 for(let i=0;i<pos.count;i++){
   const x=looseRest[i*3],z=looseRest[i*3+2],edge=(z+.145)/.29;
   const y=(back?-1:1)*(edge*edge*(.062*peel+.025*settle)+arc*.044*Math.sin(edge*4-u*5));
   pos.setY(i,y);
   lowest=Math.min(lowest,x*Math.sin(loosePage.rotation.z)+y*Math.cos(loosePage.rotation.z));
 }
 pos.needsUpdate=true;looseGeo.computeVertexNormals();
 loosePage.position.set(-.38+.65*progress,.026-lowest+.20*arc,-.38+.53*progress);
}
const ripples=[];
for(const [x,z,r,cycle,offset] of [[-.42,.94,.075,5.2,.9],[1.01,-.88,.077,7.1,4.8],[-.69,-.37,.055,6.3,3.1]]){
 for(let i=0;i<2;i++){
   const ring=new T.Mesh(new T.RingGeometry(.89,1,36,1,.38+i*.9,4.8-i*.9),
     new T.MeshBasicMaterial({color:0xd0dbcc,transparent:true,depthWrite:false,side:T.DoubleSide}));
   ring.position.set(x,.023,z);ring.rotation.x=-Math.PI/2;scene.add(ring);
   ripples.push({ring,r,cycle,offset,delay:i*.32});
 }
}
const target=new T.WebGLRenderTarget(640,640,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});
const palette=['242530','333541','414451','525767','657183','8291a5','a2aec0','bcb8c8','d6ced3','f6dcc9','ffecd5','40393e','624b50','855d60','ac7774','ca8d83','e6a190','f2bb9e','35484b','4b6063','64797b','899999','ababaa','69666c','907e67','bd975e','ddb783','8d878f'];
const post=new T.Scene(),screen=new T.Camera();
// A second, warm palette for the remembered classroom (its pixels carry alpha .5).
const warmPalette=['302326','482b27','65372b','82412d','a6532e','c66a34','e3813e','f39c59','ffb77c','ffcea0','ffe0be','ffecd7','fff5e9','d68665','efa47d','f8c29a','b66c52','855047','43302b','63462f','865b38','b17c4b','daa36c'];
const grading=new T.ShaderMaterial({uniforms:{frame:{value:target.texture},swatches:{value:palette.map(c=>new T.Color('#'+c).convertLinearToSRGB())},warm:{value:warmPalette.map(c=>new T.Color('#'+c).convertLinearToSRGB())}},vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:`
 uniform sampler2D frame;uniform vec3 swatches[28];uniform vec3 warm[23];
 void main(){vec2 xy=gl_FragCoord.xy;vec4 f=texture2D(frame,xy/vec2(640.,640.));vec3 c=f.rgb;
 bool memory=f.a>.3&&f.a<.7;
 c=pow(c,vec3(1./2.2));
 if(memory)c=c*vec3(1.14,.88,.77)+vec3(.04,.008,.003);
 vec2 a=mod(floor(xy),2.),b=mod(floor(xy*.5),2.);
 float d=(4.*(2.*a.x+3.*a.y-4.*a.x*a.y)+2.*b.x+3.*b.y-4.*b.x*b.y)/16.-.47;
 c+=d*.023;float best=9.;vec3 chosen=c;
 if(memory){for(int i=0;i<23;i++){vec3 delta=c-warm[i];float dist=dot(delta*delta,vec3(.30,.56,.14));if(dist<best){best=dist;chosen=warm[i];}}}
 else for(int i=0;i<28;i++){vec3 delta=c-swatches[i];float dist=dot(delta*delta,vec3(.30,.56,.14));if(dist<best){best=dist;chosen=swatches[i];}}
 gl_FragColor=vec4(chosen,1.);}`});
post.add(new T.Mesh(new T.PlaneGeometry(2,2),grading));
const shots=[
 {name:'远景',target:[0,.80,-.14],height:4.85,yaw:.47,elevation:.49},
 // The close-up follows her upper body (between chest and head) as she moves.
 {name:'人物近景',target:[-.29,.55,-1.05],height:1.25,yaw:.29,elevation:.17,follow:true},
 {name:'桌椅中景',target:[-.16,.58,-.79],height:2.92,yaw:.37,elevation:.39}
];
let shotIndex=0,yaw=shots[0].yaw;
let viewSpan=shots[0].height;
const viewOffset=vec(0,0,0);
const followFocus=vec(0,0,0);let followAt=0,followReady=false;
function upperBody(){
 const [chest,,head]=goldfish.movingPivots;
 return chest.clone().lerp(head,.55).add(goldfish.action.position);
}
function updateSceneDetails(){
 const wind=vegetation.userData.wind.value;
 blowLoosePage(wind);
 papers.forEach((page,i)=>{
   const rest=pageRest[i],phase=wind*.70-i*.82;
   const gust=Math.pow(.5-.5*Math.cos(phase),2),slide=i===0?.25:.09+i*.018;
   page.position.copy(rest.position);page.position.x+=slide*gust;page.position.z-=slide*.44*gust;
   page.rotation.y=rest.angle+(.28+.12*i)*gust;
   const pos=page.geometry.attributes.position;
   for(let k=0;k<pos.count;k++){
     const edge=(rest.vertices[k*3+2]+.114)/.228;
     pos.setY(k,rest.vertices[k*3+1]+edge*gust*(.036+.025*Math.sin(phase*3.1+i)));
   }
   pos.needsUpdate=true;
 });
 for(const {ring,r,cycle,offset,delay} of ripples){
   const t=((elapsed.value+offset)%cycle-delay)/2.1;
   ring.visible=t>0&&t<1;
   if(ring.visible){ring.scale.setScalar(r*(.12+.88*t));ring.material.opacity=.77*Math.sin(Math.PI*t);}
 }
}
function render(freezeTracking=false){
 if(renderer.xr.isPresenting)return;
 updateSceneDetails();

 const w=640,h=w,shot=shots[shotIndex];let focus=vec(...shot.target);
 if(shot.follow){
   const now=performance.now(),goal=upperBody();
   if(!followReady)followFocus.copy(goal);
   else if(freezeTracking!==true)followFocus.lerp(goal,1-Math.exp(-Math.min(.25,(now-followAt)/1000)*5));
   followAt=now;followReady=true;focus=followFocus.clone();
 }else followReady=false;
 focus.add(viewOffset);
 if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false);canvas.style.aspectRatio='1 / 1';
 const span=viewSpan;camera.left=-span/2;camera.right=-camera.left;camera.top=span/2;camera.bottom=-camera.top;camera.near=.1;camera.far=40;
 camera.position.copy(focus).add(vec(-9*Math.sin(yaw),9*Math.tan(shot.elevation),9*Math.cos(yaw)));camera.lookAt(focus);camera.updateProjectionMatrix();
 sun.position.set(Number(document.querySelector('input').value)/65,.68,-1.);
 lightSlope.value=-sun.position.x*.64;
 shader.uniforms.sunDir.value.copy(sun.position);geometry.visible=false;cloud.visible=true;
 renderer.setRenderTarget(target);renderer.render(scene,camera);
 renderer.setRenderTarget(null);renderer.render(post,screen);
}
document.querySelector('input').oninput=render;
const shotButtons=document.querySelectorAll('[data-shot]');
function pickShot(i){
 shotIndex=i;yaw=shots[i].yaw;viewSpan=shots[i].height;
 viewOffset.set(0,0,0);followReady=false;
 shotButtons.forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.shot===i)));
 render();
}
shotButtons.forEach(b=>b.onclick=()=>pickShot(+b.dataset.shot));
let anchor;
canvas.onpointerdown=e=>{if(!e.isPrimary||e.button!==0)return;anchor={x:e.clientX,y:e.clientY,yaw,id:e.pointerId,drag:false};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{
 if(!anchor||anchor.id!==e.pointerId)return;
 if(Math.hypot(e.clientX-anchor.x,e.clientY-anchor.y)>6)anchor.drag=true;
 if(anchor.drag){yaw=T.MathUtils.clamp(anchor.yaw+(e.clientX-anchor.x)*.003,.15,.98);render();}
};
canvas.onpointerup=e=>{
 if(anchor?.id===e.pointerId&&!anchor.drag&&Math.hypot(e.clientX-anchor.x,e.clientY-anchor.y)<=6&&goldfish.place(e.clientX,e.clientY)){
   render();
 }anchor=null;
};
canvas.onpointercancel=()=>anchor=null;
canvas.addEventListener('wheel',event=>{
 event.preventDefault();
 const rect=canvas.getBoundingClientRect();
 const pointer=new T.Vector2(
   (event.clientX-rect.left)/rect.width*2-1,
   1-(event.clientY-rect.top)/rect.height*2
 );
 const unit=event.deltaMode===1?16:event.deltaMode===2?rect.height:1;
 const delta=T.MathUtils.clamp(event.deltaY*unit,-240,240);
 const nextSpan=T.MathUtils.clamp(viewSpan*Math.exp(delta*.0018),.65,7.5);
 if(nextSpan===viewSpan)return;
 // Orthographic rays are parallel. Preserve the cursor's point on the
 // camera-facing plane by moving the focus by the change in its offset.
 const cursorOffset=vec(pointer.x*viewSpan/2,pointer.y*viewSpan/2,0)
   .applyQuaternion(camera.quaternion);
 viewOffset.addScaledVector(cursorOffset,1-nextSpan/viewSpan);
 viewSpan=nextSpan;
 render(true);
},{passive:false});
render();

const windEnabled=!matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastWindFrame=0;
function windFrame(now){
 // The page's picture is off screen while MR starts: leave the GPU to the headset.
 if(renderer.xr.isPresenting||document.body.classList.contains('entering-mr')){requestAnimationFrame(windFrame);return;}
 if((goldfish.count || goldfish.age>=0 || paperPlane.active || windEnabled || !matchMedia('(prefers-reduced-motion: reduce)').matches) && !document.hidden && now-lastWindFrame>=65){
   const dt=Math.min(.16,(now-lastWindFrame)/1000);
   goldfish.update(dt);paperPlane.update(dt);
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches)elapsed.value+=dt;
   if(windEnabled)vegetation.userData.wind.value+=dt;
   lastWindFrame=now;render();
 }
 requestAnimationFrame(windFrame);
}
requestAnimationFrame(windFrame);

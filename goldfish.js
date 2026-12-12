function createGoldfishEvent(T,scene,camera,canvas,figure,data){
 const button=document.querySelector('#fish'),status=document.querySelector('#status');
 const smooth=T.MathUtils.smoothstep,fish=[],ray=new T.Raycaster();
 const volume=new T.Box3(new T.Vector3(-1.52,.15,-1.37),new T.Vector3(1.48,1.93,1.30));
 const lamps=Array.from({length:8},()=>{
   const l=new T.PointLight(0xffa85c,0,1.15,2);scene.add(l);return l;
 });
 const uniforms={idleBlend:{value:1},attention:{value:0},turn:{value:0},gazePitch:{value:0},
   lampPosition:{value:lamps.map(l=>l.position)},lampPower:{value:new Float32Array(8)}};
 let selected=false,time=0,age=-1;
 // actor-timeline.js, saved by pose-editor.html, replaces the built-in
 // poses and timing when it is present. Version 2 files hold the editor's
 // IK keys and are played on the skeleton (pose-rig.js) frame by frame;
 // older files and the built-in set are morph targets.
 const timeline=typeof actorTimeline!=='undefined'?actorTimeline:null;
 // The skeleton also plays short clips for other events (the paper plane).
 const poseRig=typeof createPoseRig==='function'&&typeof rigData!=='undefined'?createPoseRig(T,rigData,data):null;
 const live=timeline&&timeline.editor?poseRig:null;
 let clip=null,lookAt=null,hold=false;
 const liveKeys=live?timeline.editor.keys.slice().sort((a,b)=>a.t-b.t):null;
 const poses=live?[]:timeline?timeline.keys:data.catchPoses;
 // The reach pose stores the actual fingertip position; use it as the
 // fish's contact point so the gaze and touch choreography meet at the hand.
 const nearest=(list,t)=>list.reduce((a,k)=>Math.abs(k.t-t)<Math.abs(a.t-t)?k:a);
 let contactTip;
 const marked=live&&liveKeys.find(k=>k.contact);
 const contactAt=marked?marked.t:timeline?timeline.contact:7.2;
 if(live){live.sample(liveKeys,contactAt);contactTip=live.tip();}
 else contactTip=new T.Vector3(...(timeline?nearest(timeline.keys,timeline.contact):data.catchPoses[3]).tip);
 const hand=contactTip.add(figure.position);
 const restPivots=data.pivots.map(p=>new T.Vector3(...p));
 const jointOffsets=poses.map(pose=>pose.pivots.map((p,i)=>new T.Vector3(...p).sub(restPivots[i])));
 const movingPivots=restPivots.map(p=>p.clone());
 const base=figure.children[0],action=base.clone();
 action.geometry=base.geometry.clone();action.material=base.material.clone();
 action.geometry.morphTargetsRelative=true;
 action.geometry.morphAttributes.position=poses.map(p=>{
   const bytes=Uint8Array.from(atob(p.offset),c=>c.charCodeAt(0));
   return new T.Float32BufferAttribute(Float32Array.from(new Int16Array(bytes.buffer),x=>x*.001),3);
 });
 const rest=action.geometry.attributes.position,normal=action.geometry.attributes.normal;
 action.geometry.morphAttributes.normal=action.geometry.morphAttributes.position.map(delta=>{
   const shape=new T.BufferGeometry(),points=rest.array.slice();
   for(let i=0;i<points.length;i++)points[i]+=delta.array[i];
   shape.setAttribute('position',new T.BufferAttribute(points,3));shape.setIndex(action.geometry.index);shape.computeVertexNormals();
   const normals=shape.attributes.normal;
   for(let i=0;i<points.length;i++)normals.array[i]-=normal.array[i];
   return normals;
 });
 action.material.emissiveMap=action.material.map;action.material.emissive.setRGB(.48,.49,.55);
 action.updateMorphTargets();action.position.copy(figure.position);figure.visible=false;scene.add(action);
 const sphere=new T.SphereGeometry(1,18,12);
 function texture(w,h,paint){
   const c=document.createElement('canvas');c.width=w;c.height=h;paint(c.getContext('2d'));
   const m=new T.CanvasTexture(c);m.colorSpace=T.SRGBColorSpace;return m;
 }
 // Body: a lathe turned along x (snout at +x), flattened sideways and with a
 // fuller belly. Its uv is a side view: u runs tail to snout, v belly to back,
 // so the coat below is painted as a profile and shows the same on both sides.
 const bodyGeo=(()=>{
   const profile=[[-.094,0],[-.090,.007],[-.080,.010],[-.064,.015],[-.040,.024],[-.010,.033],[.020,.037],[.048,.035],[.072,.029],[.090,.021],[.102,.012],[.108,.004],[.110,0]];
   const g=new T.LatheGeometry(profile.map(([x,r])=>new T.Vector2(r,x)),20);
   g.rotateZ(-Math.PI/2);
   const p=g.attributes.position,uv=g.attributes.uv;
   for(let i=0;i<p.count;i++){
     const x=p.getX(i);let y=p.getY(i),z=p.getZ(i);
     const r=Math.hypot(y,z)||1e-6,up=y/r;
     y*=y<0?1.12:1+.12*Math.max(0,Math.sin(Math.PI*(x+.04)/.13));
     z*=.66;p.setXYZ(i,x,y,z);
     uv.setXY(i,(x+.094)/.204,.5+.5*up);
   }
   g.computeVertexNormals();return g;
 })();
 // Three coats: red-gold, red and white sarasa, pale lemon.
 const COATS=[['#a4301d','#ec6a2c','#ffb04f','#ffe4b4',null],['#b2231c','#dc4127','#f38a4c','#fff0de','#fff4e8'],['#c35a22','#f49a3a','#ffcd6a','#fff1c9',null]];
 const coats=COATS.map(([back,side,flank,belly,patch],id)=>{
   const map=texture(128,64,c=>{
     const g=c.createLinearGradient(0,0,0,64);
     g.addColorStop(0,back);g.addColorStop(.3,side);g.addColorStop(.62,flank);g.addColorStop(1,belly);
     c.fillStyle=g;c.fillRect(0,0,128,64);
     if(patch){c.fillStyle=patch;for(const [x,y,rx,ry] of [[30,40,22,14],[70,52,26,12],[96,18,10,8],[16,22,9,7]]){c.beginPath();c.ellipse(x,y,rx,ry,-.2,0,Math.PI*2);c.fill();}}
     // Scales: rows of small crescents, light rims over a darker shadow.
     for(let row=0;row<9;row++)for(let col=0;col<15;col++){
       const x=10+col*6.2+(row%2)*3.1,y=8+row*5.4;if(x>98)continue;
       c.strokeStyle='rgba(120,30,18,.30)';c.lineWidth=1;c.beginPath();c.arc(x,y,3.4,.35,2.8);c.stroke();
       c.strokeStyle='rgba(255,236,190,.42)';c.beginPath();c.arc(x-.6,y-.6,3.2,3.6,5.1);c.stroke();
     }
     c.fillStyle='rgba(255,246,220,.55)';c.fillRect(12,30,86,1);
     for(let x=14;x<96;x+=6){c.fillStyle='rgba(110,34,20,.45)';c.fillRect(x,33,2,1);}
     c.strokeStyle='rgba(120,32,20,.6)';c.lineWidth=1.5;c.beginPath();c.arc(116,34,20,2.45,3.95);c.stroke();
     c.fillStyle=back;c.fillRect(124,30,4,6);
     const shine=c.createLinearGradient(0,10,0,24);shine.addColorStop(0,'rgba(255,240,210,0)');shine.addColorStop(.5,'rgba(255,240,210,.35)');shine.addColorStop(1,'rgba(255,240,210,0)');
     c.fillStyle=shine;c.fillRect(20,10,90,14);
   });
   map.magFilter=T.NearestFilter;
   return new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffbf88,emissiveIntensity:1.35,roughness:.42});
 });
 // Fins: rays from the base, opaque near the body and fading to a pale
 // translucent edge with a light rim.
 const fins=COATS.map(([back,side,flank])=>{
   const map=texture(64,32,c=>{
     const g=c.createLinearGradient(0,0,64,0);
     g.addColorStop(0,side);g.addColorStop(.55,flank);g.addColorStop(1,'rgba(255,226,190,.25)');
     c.fillStyle=g;c.fillRect(0,0,64,32);
     c.globalCompositeOperation='destination-out';
     const fade=c.createLinearGradient(0,0,64,0);fade.addColorStop(0,'rgba(0,0,0,0)');fade.addColorStop(.6,'rgba(0,0,0,.15)');fade.addColorStop(1,'rgba(0,0,0,.6)');
     c.fillStyle=fade;c.fillRect(0,0,64,32);c.globalCompositeOperation='source-over';
     c.strokeStyle=back;c.globalAlpha=.55;c.lineWidth=1;
     for(let i=1;i<32;i+=3){c.beginPath();c.moveTo(0,16);c.lineTo(62,i);c.stroke();}
     c.globalAlpha=.8;c.fillStyle='#ffe9cc';c.fillRect(61,0,3,32);c.globalAlpha=1;
   });
   return new T.MeshBasicMaterial({map,side:T.DoubleSide,transparent:true,depthWrite:false});
 });
 // Tail fins: solid at the root, fading to a clear tip with no rim.
 const tailFins=COATS.map(([back,side,flank])=>{
   const map=texture(64,32,c=>{
     const g=c.createLinearGradient(0,0,64,0);
     g.addColorStop(0,side);g.addColorStop(.4,flank);g.addColorStop(1,'#ffe6c8');
     c.fillStyle=g;c.fillRect(0,0,64,32);
     c.strokeStyle=back;c.globalAlpha=.45;c.lineWidth=1;
     for(let i=1;i<32;i+=3){c.beginPath();c.moveTo(0,16);c.lineTo(64,i);c.stroke();}
     c.globalAlpha=1;c.globalCompositeOperation='destination-out';
     const fade=c.createLinearGradient(0,0,64,0);fade.addColorStop(0,'rgba(0,0,0,0)');fade.addColorStop(.35,'rgba(0,0,0,.05)');fade.addColorStop(.75,'rgba(0,0,0,.55)');fade.addColorStop(1,'rgba(0,0,0,.82)');
     c.fillStyle=fade;c.fillRect(0,0,64,32);
   });
   return new T.MeshBasicMaterial({map,side:T.DoubleSide,transparent:true,depthWrite:false});
 });
 // A fan with a scalloped, slightly ruffled edge. It points along -x.
 function fan(length,spread,lobes=1,ruffle=.006){
   const points=[0,0,0],uv=[0,.5],indices=[],n=16;
   for(let j=0;j<=n;j++){const u=j/n;
     const scallop=lobes>1?.78+.22*Math.abs(Math.sin(Math.PI*lobes*u)):.66+.34*Math.sin(Math.PI*u);
     points.push(-length*scallop,spread*(u-.5),ruffle*Math.sin(u*13));
     uv.push(1,u);if(j)indices.push(0,j,j+1);
   }
   const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(points,3));
   g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);return g;
 }
 // Tail: two lobes, forked up and down.
 const lobe=fan(.124,.058,1,.008),dorsal=fan(.058,.066,1,.004),pectoral=fan(.044,.040),ventral=fan(.036,.030),anal=fan(.036,.026);
 function part(parent,geo,mat,x,y,z){
   const mesh=new T.Mesh(geo,mat);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
 }
 let serial=0,target=null,gazeTarget=null,nextBubble=0;
 const halo=new T.SpriteMaterial({map:texture(32,32,c=>{
   const g=c.createRadialGradient(16,16,1,16,16,16);
   g.addColorStop(0,'rgba(255,198,104,.43)');g.addColorStop(.48,'rgba(255,162,71,.13)');g.addColorStop(1,'rgba(255,144,60,0)');
   c.fillStyle=g;c.fillRect(0,0,32,32);
 }),transparent:true,depthWrite:false,blending:T.AdditiveBlending});
 function spawn(at){
   const body=new T.Group();body.position.copy(at);body.userData.fish=true;scene.add(body);
   const glow=new T.Sprite(halo);glow.scale.set(.38,.26,1);body.add(glow);
   const kind=serial%3,fin=fins[kind];
   part(body,bodyGeo,coats[kind],0,0,0);
   const flaps=[];
   for(const sign of [-1,1]){
     const pec=part(body,pectoral,fin,.050,-.020,.018*sign);pec.rotation.set(sign*.25,sign*.85,.42);pec.userData.base=sign*.85;flaps.push(pec);
     const ven=part(body,ventral,fin,.004,-.034,.010*sign);ven.rotation.set(sign*.15,sign*.45,.75);
   }
   part(body,dorsal,fin,.030,.036,0).rotation.z=-1.05;
   part(body,anal,fin,-.050,-.024,0).rotation.z=.75;
   const tail=new T.Group();body.add(tail);tail.position.x=-.086;
   const lobes=[-1,1].map(sign=>{const m=part(tail,lobe,tailFins[kind],0,0,0);m.rotation.set(sign*.12,0,sign*.46);return m;});
   const size=.55+Math.random()*.8;
   body.scale.setScalar(size);
   const f={body,tail,lobes,flaps,origin:at.clone(),born:time,id:serial++,phase:Math.random()*6.28,
     speed:.18+Math.random()*.17,roam:at.clone(),goal:randomPoint(),turnIn:.8+Math.random()*2.1,
     burstAt:Infinity,size};
   fish.push(f);
   sceneAudio.fishSpawn(at.x);
   if(!gazeTarget)gazeTarget=f;
 }
 // Bubbles: a clear film with a bright rim, a thin dark outline so they read
 // on pale walls, a window highlight and a warm glint from the fish light.
 const bubbleMap=texture(64,64,c=>{
   const fill=c.createRadialGradient(28,28,2,32,32,27);
   fill.addColorStop(0,'rgba(190,236,246,.05)');fill.addColorStop(.72,'rgba(170,224,240,.16)');fill.addColorStop(.92,'rgba(214,246,255,.62)');fill.addColorStop(1,'rgba(240,252,255,.95)');
   c.fillStyle=fill;c.beginPath();c.arc(32,32,27,0,Math.PI*2);c.fill();
   c.strokeStyle='rgba(24,44,58,.45)';c.lineWidth=1.5;c.beginPath();c.arc(32,32,28.5,0,Math.PI*2);c.stroke();
   c.strokeStyle='rgba(255,255,255,.98)';c.lineWidth=4;c.lineCap='round';c.beginPath();c.arc(32,32,20,3.55,4.55);c.stroke();
   c.fillStyle='#ffffff';c.beginPath();c.arc(20,15,2.6,0,Math.PI*2);c.fill();
   c.strokeStyle='rgba(255,196,128,.85)';c.lineWidth=2.5;c.beginPath();c.arc(32,32,23,.35,1.05);c.stroke();
 });
 // Far away a bubble is only a few pixels: skip mipmaps so the rim stays bright.
 bubbleMap.generateMipmaps=false;bubbleMap.minFilter=T.LinearFilter;
 const bubbles=[],burst=new T.Group();scene.add(burst);burst.visible=false;
 function bubble(parent){
   const b=new T.Sprite(new T.SpriteMaterial({map:bubbleMap,transparent:true,depthWrite:false,toneMapped:false}));parent.add(b);return b;
 }
 const membrane=bubble(burst),shards=[];
 for(let i=0;i<6;i++){
   const arc=new T.Mesh(new T.RingGeometry(.80,1,10,1,0,.64),new T.MeshBasicMaterial({color:0xf2fcff,toneMapped:false,side:T.DoubleSide,transparent:true,depthWrite:false}));
   burst.add(arc);shards.push(arc);
 }
 // Mostly small bubbles with the odd large one.
 const bubbleSize=()=>.019+.048*Math.pow(Math.random(),2.4);
 function emit(pos,velocity,r,life){
   let b=bubbles.find(b=>!b.visible);
   if(!b){b=bubble(scene);bubbles.push(b);}
   b.visible=true;b.position.copy(pos);b.scale.setScalar(r);b.userData={velocity,life,t:0,r,seed:Math.random()*6.28};
 }
 function randomPoint(){
   return new T.Vector3(-1.34+Math.random()*2.68,.48+Math.random()*1.27,-1.18+Math.random()*2.36);
 }
 function school(f,dt){
   f.turnIn-=dt;
   if(f.turnIn<=0){
     f.roam.copy(f.body.position);f.goal=randomPoint();
     f.turnIn=3+Math.random()*4.5;
   }
   f.roam.lerp(f.goal,1-Math.exp(-f.speed*dt));
   const wobble=time*1.1+f.phase;
   return f.roam.clone().add(new T.Vector3(.055*Math.sin(wobble),.09*Math.sin(wobble*.72),.055*Math.cos(wobble*.83)));
 }
 button.onclick=()=>{
   selected=!selected;button.setAttribute('aria-pressed',String(selected));canvas.style.cursor=selected?'crosshair':'grab';
   status.textContent=selected?'点教室放鱼，点五次可引她起身。':'';
 };
 let clicks=0;
 function place(x,y){
   if(!selected)return false;
   const rect=canvas.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(2*(x-rect.left)/rect.width-1,1-2*(y-rect.top)/rect.height),camera);
   const entry=ray.ray.intersectBox(volume,new T.Vector3());if(!entry)return false;
   const reverse=new T.Ray(ray.ray.at(40,new T.Vector3()),ray.ray.direction.clone().negate());
   const far=reverse.intersectBox(volume,new T.Vector3()),at=entry.lerp(far,.48);
   return releaseFish(at);
 }
 function releaseFish(at){
   spawn(at);
   if(age<0)clicks++;
   status.textContent='场上金鱼 '+fish.length+' 条'+(age<0&&clicks<5?' · 再点 '+(5-clicks)+' 次':'');
   if(age<0&&(renderer.xr.isPresenting?fish.length:clicks)>=5&&!hold){age=0;clicks=0;target=null;status.textContent+=' · 她看见了鱼群';}
   return true;
 }
 const contact=contactAt;
 // Pose indices: 0 stand, 1 lead step, 2 bent arm, 3 reach, 4 startled step,
 // 5 look left, 6 look right, 7 back swing; stand-up chain 8 loosen the hug,
 // 9 hands toward the floor, 10 plant both hands, 11 weight over the feet,
 // 12 hips up, hands lift, 13 hands on knees, 14 straightening.
 const rise=[[0,-1],[.30,8],[.62,9],[1.00,10],[1.36,11],[1.76,12],[2.18,13],[2.62,14],[3.10,0]];
 const sitFrom=11.2,riseEnd=rise[rise.length-1][0];
 // Sitting back down replays the stand-up keys in reverse, at the same spacing.
 const sit=rise.slice().reverse().map(([t,pose])=>[sitFrom+riseEnd-t,pose]);
 const builtIn=[...rise,[3.72,0],[4.25,1],[5.62,2],[contact,3],[7.54,3],[7.98,7],[8.48,4],[9.14,5],[9.94,6],[10.72,4],...sit];
 const path=live?liveKeys.map((k,i)=>[k.t,i]):timeline?timeline.keys.map((k,i)=>[k.t,i]):builtIn;
 const endTime=path[path.length-1][0];
 // Keys inside the two chains are passed through rather than stopped at.
 const flowing=timeline?k=>!!timeline.keys[k].flow:k=>k>0&&k<path.length-1&&(k<rise.length-1||k>path.length-sit.length);
 const restPosition=action.geometry.attributes.position.array.slice(),restNormal=action.geometry.attributes.normal.array.slice();
 let atRest=true;
 function animateClip(){
   const geo=action.geometry,pos=geo.attributes.position;
   if(!live)action.morphTargetInfluences.fill(0);
   poseRig.sample(clip.keys,clip.t);poseRig.skin(pos.array);pos.needsUpdate=true;geo.computeVertexNormals();atRest=false;
   poseRig.pivots().forEach((p,j)=>movingPivots[j].copy(p));
 }
 function animateLive(){
   const geo=action.geometry,pos=geo.attributes.position,nrm=geo.attributes.normal;
   if(age<0){
     if(!atRest){pos.array.set(restPosition);nrm.array.set(restNormal);pos.needsUpdate=nrm.needsUpdate=true;atRest=true;}
     movingPivots.forEach((p,j)=>p.copy(restPivots[j]));return;
   }
   live.sample(liveKeys,age);live.skin(pos.array);pos.needsUpdate=true;geo.computeVertexNormals();atRest=false;
   live.pivots().forEach((p,j)=>movingPivots[j].copy(p));
 }
 function animateActor(){
   if(clip){
     uniforms.idleBlend.value=1-smooth(clip.t,0,.45)*(1-smooth(clip.t,clip.end-.45,clip.end));
     return animateClip();
   }
   if(!live&&!atRest){const p=action.geometry.attributes.position;p.array.set(restPosition);p.needsUpdate=true;action.geometry.attributes.normal.array.set(restNormal);action.geometry.attributes.normal.needsUpdate=true;atRest=true;}
   const blend=age<0?0:smooth(age,0,.45)*(1-smooth(age,endTime-.45,endTime));
   uniforms.idleBlend.value=1-blend;
   if(live)return animateLive();
   const w=action.morphTargetInfluences;w.fill(0);
   if(age<path[0][0])return;
   const end=path.findIndex(k=>k[0]>=age);
   if(end<1)return;
   const i=end-1,u=(age-path[i][0])/(path[end][0]-path[i][0]);
   const a=flowing(i),b=flowing(end);
   const h=a&&b?u:a?u*(2-u):b?u*u:u*u*(3-2*u);
   if(path[i][1]>=0)w[path[i][1]]=1-h;
   if(path[i+1][1]>=0)w[path[i+1][1]]+=h;
 }
 function update(dt){
   const previous=age;time+=dt;if(age>=0)age+=dt;
   if(clip){clip.t+=dt;if(clip.t>=clip.end){const done=clip.onEnd;clip=null;if(done)done();}}
   if(age<0&&!clip&&!hold&&(renderer.xr.isPresenting?fish.length:clicks)>=5){age=0;clicks=0;target=null;status.textContent='她看见了鱼群';}
   if(age>=endTime){age=-1;target=null;status.textContent='她坐回了窗下，再点五次放鱼可以重新唤起她。';}
   animateActor();
   if(!live)movingPivots.forEach((pivot,j)=>{
     pivot.copy(restPivots[j]);
     action.morphTargetInfluences.forEach((weight,k)=>{
       if(weight)pivot.addScaledVector(jointOffsets[k][j],weight);
     });
   });
   const head=movingPivots[2].clone().add(figure.position);
   if(age>=2.25&&!target&&age<contact&&fish.length){
     target=fish.reduce((a,b)=>a.body.position.distanceToSquared(hand)<b.body.position.distanceToSquared(hand)?a:b);
     gazeTarget=target;
     const start=target.body.position.clone(),approach=hand.clone().add(new T.Vector3(.36,.07,.16));
     target.route=new T.CatmullRomCurve3([start,start.clone().lerp(approach,.30).add(new T.Vector3(.02,.16,0)),approach,hand]);
   }
   if(previous<contact&&age>=contact){
     const others=fish.filter(f=>f!==target);
     for(let i=others.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[others[i],others[j]]=[others[j],others[i]];}
     if(target)target.burstAt=time+.34;
     others.forEach((f,i)=>{f.burstAt=time+.84+1.95*(i+Math.random()*.7)/Math.max(1,others.length);});
   }
   for(const f of fish){
     const dest=school(f,dt).lerp(f.origin,1-smooth(time-f.born,.2,2.3));
     if(f===target&&f.route){
       dest.copy(f.route.getPointAt(smooth(age,2.25,contact)));
       // After the touch it stays on the fingertip until it bursts.
       if(live&&age>=contact)dest.copy(live.tip().add(figure.position));
     }
     const dir=dest.clone().sub(f.body.position);
     if(dir.lengthSq()>.000001){
       const desired=Math.atan2(-dir.z,dir.x);
       f.body.rotation.y+=Math.atan2(Math.sin(desired-f.body.rotation.y),Math.cos(desired-f.body.rotation.y))*(1-Math.exp(-8*dt));
     }
     if(f===target)f.body.position.copy(dest);
     else f.body.position.lerp(dest,1-Math.exp(-2.7*dt));
     const phase=time*8+f.id;
     f.tail.rotation.y=.4*Math.sin(phase);f.lobes.forEach((m,k)=>m.rotation.y=.32*Math.sin(phase-.65-k*.28));
     f.flaps.forEach((m,k)=>m.rotation.y=m.userData.base+.35*Math.sin(phase*.55+k*1.7));
     if(Number.isFinite(f.burstAt)){
       const inflate=smooth(time,f.burstAt-.32,f.burstAt);
       f.body.scale.setScalar(f.size*(1-inflate));
       if(inflate>0){
         if(!f.shell)f.shell=bubble(scene);
         f.shell.position.copy(f.body.position);f.shell.scale.setScalar(.04+.17*inflate);
       }
     }
   }
   if(gazeTarget&&!fish.includes(gazeTarget))gazeTarget=null;
   if(!gazeTarget&&fish.length){
     gazeTarget=target&&fish.includes(target)?target:fish.reduce((a,b)=>a.body.position.distanceToSquared(head)<b.body.position.distanceToSquared(head)?a:b);
   }
   if(lookAt||gazeTarget){
     const delta=(lookAt||gazeTarget.body.position).clone().sub(head);
     uniforms.attention.value=T.MathUtils.damp(uniforms.attention.value,1,2.4,dt);
     uniforms.turn.value=T.MathUtils.damp(uniforms.turn.value,T.MathUtils.clamp(Math.atan2(delta.x,delta.z),-1.08,1.08),3.2,dt);
     uniforms.gazePitch.value=T.MathUtils.damp(uniforms.gazePitch.value,T.MathUtils.clamp(-Math.atan2(delta.y,Math.hypot(delta.x,delta.z)),-.58,.24),3,dt);
   }else{
     const searching=age>=8.4&&age<11.75;
     uniforms.attention.value=T.MathUtils.damp(uniforms.attention.value,searching?1:0,3,dt);
     const search=searching?.65*Math.sin((age-8.4)*3.2):0;
     uniforms.turn.value=T.MathUtils.damp(uniforms.turn.value,search,2.4,dt);
     uniforms.gazePitch.value=T.MathUtils.damp(uniforms.gazePitch.value,0,3,dt);
   }
   if(fish.length&&time>=nextBubble){
     const f=fish[Math.floor(time*2.7)%fish.length];nextBubble=time+.32;
     // A short train from the mouth, each bubble a little smaller.
     for(let k=0;k<1+(Math.random()<.45);k++)emit(f.body.localToWorld(new T.Vector3(.118+.012*k,.008,0)),new T.Vector3(.018,.15+.03*k,.012),bubbleSize()*(1-.3*k),2.1);
   }
   for(let i=fish.length-1;i>=0;i--){
     const f=fish[i];if(time<f.burstAt)continue;
     const at=f.body.position.clone();
     sceneAudio.fishPop(at.x);
     for(let j=0;j<11;j++){const a=j*2.4;emit(at,new T.Vector3(.25*Math.cos(a),.16+.14*Math.sin(j),.25*Math.sin(a)),bubbleSize()*1.15,1.3+j*.05);}
     scene.remove(f.body);
     if(f.shell){scene.remove(f.shell);f.shell.material.dispose();}
     if(f===target)target=null;
     if(f===gazeTarget)gazeTarget=null;
     fish.splice(i,1);burst.position.copy(at);burst.userData.start=time;
     status.textContent='场上金鱼 '+fish.length+' 条';
   }
   const pop=(time-(burst.userData.start??-10))/.52;
   burst.visible=pop<1;membrane.visible=false;
   if(burst.visible){burst.quaternion.copy((renderer.xr.isPresenting?renderer.xr.getCamera():camera).quaternion);shards.forEach((arc,i)=>{
     const a=i*Math.PI/3;arc.rotation.z=a;arc.scale.setScalar(.09+.11*pop);
     arc.position.set(.14*pop*Math.cos(a),.14*pop*Math.sin(a),0);arc.material.opacity=1-pop;
   });}
   // Pool warm emitters by room octant. Both surfels and scene materials
   // receive the same positions and fade as the bubble closes.
   lamps.forEach(l=>{l.position.set(0,0,0);l.intensity=0;});
   for(const [index,f] of fish.entries()){
     const p=f.body.position,j=fish.length<=8?index:(p.x>0?1:0)+(p.y>1?2:0)+(p.z>0?4:0);
     const w=Math.max(.001,f.body.scale.x);lamps[j].position.addScaledVector(p,w);lamps[j].intensity+=w;
   }
   lamps.forEach((l,i)=>{if(l.intensity)l.position.divideScalar(l.intensity);
     l.intensity=.34*Math.sqrt(l.intensity);uniforms.lampPower.value[i]=l.intensity;});   for(const b of bubbles)if(b.visible){const d=b.userData;d.t+=dt;b.position.addScaledVector(d.velocity,dt);
     d.velocity.y+=.065*dt;b.position.x+=.03*Math.cos(d.t*5+d.seed)*dt;
     // Grows a little as it rises, wobbles, and pops instead of fading out.
     const grow=d.r*(1+.25*d.t/d.life),pop=smooth(d.t,.9*d.life,d.life);
     b.scale.set(grow*(1+.06*Math.sin(d.t*9+d.seed)+.35*pop),grow*(1-.06*Math.sin(d.t*9+d.seed)+.35*pop),1);
     b.material.opacity=Math.min(1,d.t*8)*(1-pop);b.visible=d.t<d.life;}
 }
   // For other events: play a clip of IK keys (pose-editor format) while
   // seated, steer her gaze, and read her right hand.
   function play(keys,onEnd){
     if(!poseRig||age>=0)return false;
     const list=keys.slice().sort((a,b)=>a.t-b.t);
     clip={keys:list,t:0,end:list[list.length-1].t,onEnd};return true;
   }
   function rightHand(){
     const at=v=>v.add(figure.position);
     const quaternion=poseRig.wq(poseRig.bone('RightHand'));
     const fingerDirection=poseRig.tip().sub(poseRig.wp(poseRig.bone('RightHandIndex1'))).normalize();
     return {wrist:at(poseRig.wp(poseRig.bone('RightHand'))),grip:at(poseRig.wp(poseRig.bone('RightHandIndex1'))),
       tip:at(poseRig.tip()),quaternion,fingerDirection,
       palmNormal:new T.Vector3(...rigData.palm.Right).applyQuaternion(quaternion).normalize()};
   }
   function poseAt(keys,t){poseRig.sample(keys.slice().sort((a,b)=>a.t-b.t),t);return rightHand();}
   function touchFish(point){
     const hit=fish.find(f=>time-f.born>.9 && f.burstAt===Infinity && f.body.position.distanceToSquared(point)<.013);
     if(hit)hit.burstAt=time;
   }
   return {releaseFish,touchFish,place,update,uniforms,movingPivots,action,play,rightHand,poseAt,
     set lookAt(v){lookAt=v},set hold(v){hold=v},get busy(){return age>=0||!!clip},get clipTime(){return clip?clip.t:-1},
     get count(){return fish.length},get age(){return age}};
}

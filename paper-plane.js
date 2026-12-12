'use strict';
// A paper plane drifts in and lands beside her. She picks it up, looks at
// it and throws it; along its flight the classroom as it used to be (rows of
// desks, whole windows, a clean board) shows through, then fades again.

// Her clip, in pose-editor key format (rig space). The left arm keeps the
// hug the whole time; the right arm reaches, lifts, winds up and throws.
function createPaperPlane(T,scene,goldfish,roomView){
  // Alpha .5 marks remembered pixels for the page's warm palette. MR has no
  // palette pass and reads alpha as passthrough, so there the surface stays
  // opaque and is graded to the same warm colours directly.
  const memoryOutput=` if(mrView>.5){
   // Follow the page's warm palette by brightness, keeping some of the own hue.
   vec3 own=clamp(gl_FragColor.rgb,0.,1.);float l=dot(own,vec3(.30,.59,.11));
   vec3 warm=mix(vec3(.188,.137,.149),vec3(.396,.216,.169),smoothstep(.08,.24,l));
   warm=mix(warm,vec3(.651,.325,.180),smoothstep(.24,.40,l));
   warm=mix(warm,vec3(.890,.506,.243),smoothstep(.40,.56,l));
   warm=mix(warm,vec3(1.,.718,.486),smoothstep(.56,.74,l));
   warm=mix(warm,vec3(1.,.925,.843),smoothstep(.74,.95,l));
   gl_FragColor.rgb=mix(own,warm,.72);
 }
 gl_FragColor.a=mix(.5,1.,mrView);`;
  const button=document.querySelector('#plane'),status=document.querySelector('#status');
  const V=(x,y,z)=>new T.Vector3(x,y,z),smooth=T.MathUtils.smoothstep;
  const clip=paperPlaneClip();
  const events=typeof paperPlaneTimeline!=='undefined'?paperPlaneTimeline.events||{}:{};
  const GRAB=events.grab??3.42,RELEASE=events.release??5.74;
  // Where her fingers meet the floor and where they let go, found by posing
  // the clip once: the plane lands at the first and leaves from the second.
  function heldPose(hand){
    const up=hand.palmNormal.clone();
    const forward=hand.fingerDirection.clone().addScaledVector(up,-hand.fingerDirection.dot(up)).normalize();
    const right=up.clone().cross(forward).normalize();
    up.copy(forward).cross(right).normalize();
    const quaternion=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right,up,forward));
    // Grip the rear fold beyond the fingertips. Both wings extend away
    // from the hand and turn with the wrist throughout the throw.
    const position=hand.tip.clone().addScaledVector(forward,.112).addScaledVector(up,.045);
    const lowest=Math.min(...[[0,0,.15],[0,0,-.10],[.115,.028,-.10],[-.115,.028,-.10],[0,-.04,-.08]]
      .map(p=>V(...p).applyQuaternion(quaternion).y));
    position.y=Math.max(position.y,.012-lowest);
    return {position,quaternion,forward};
  }
  const grabPose=heldPose(goldfish.poseAt(clip,GRAB));
  const landing=grabPose.position.clone();
  const releasePose=heldPose(goldfish.poseAt(clip,RELEASE));
  const releaseHand=releasePose.position;
  goldfish.poseAt(clip,0);

  // ---------- the plane ----------
  const paper=(()=>{
    const c=document.createElement('canvas');c.width=64;c.height=64;const g=c.getContext('2d');
    g.fillStyle='#f4efe2';g.fillRect(0,0,64,64);
    g.strokeStyle='rgba(120,150,190,.55)';for(let y=6;y<64;y+=7){g.beginPath();g.moveTo(0,y);g.lineTo(64,y);g.stroke();}
    g.strokeStyle='rgba(200,110,110,.5)';g.beginPath();g.moveTo(12,0);g.lineTo(12,64);g.stroke();
    const m=new T.CanvasTexture(c);m.colorSpace=T.SRGBColorSpace;m.magFilter=T.NearestFilter;return m;
  })();
  // A dart folded from a sheet: two wings with a little dihedral and a keel.
  // Its nose points along +z.
  const planeGeo=(()=>{
    const nose=[0,0,.15],tail=[0,0,-.10],left=[.115,.028,-.10],right=[-.115,.028,-.10],keel=[0,-.04,-.08];
    const tris=[[nose,tail,left],[nose,right,tail],[nose,keel,tail],[nose,tail,keel]];
    const pos=[],uv=[];
    for(const tri of tris)for(const p of tri){pos.push(...p);uv.push(.5+p[0]*3,.5+p[2]*3);}
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
  })();
  const plane=new T.Mesh(planeGeo,new T.MeshStandardMaterial({map:paper,emissiveMap:paper,emissive:0x8a8172,roughness:.8,side:T.DoubleSide}));
  plane.name='Paper plane';
  plane.visible=false;scene.add(plane);
  const glow=new T.Sprite(new T.SpriteMaterial({map:(()=>{
    const c=document.createElement('canvas');c.width=c.height=32;const g=c.getContext('2d');
    const r=g.createRadialGradient(16,16,1,16,16,16);r.addColorStop(0,'rgba(255,236,200,.5)');r.addColorStop(1,'rgba(255,236,200,0)');
    g.fillStyle=r;g.fillRect(0,0,32,32);return new T.CanvasTexture(c);})(),transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
  glow.scale.set(.42,.42,1);plane.add(glow);

  // Drifting in from the open side of the room, settling beside her.
  const inPath=new T.CatmullRomCurve3([V(-2.6,2.7,1.6),V(-1.5,2.15,1.05),V(-.55,1.55,.55),V(.05,1.05,-.15),
    V(-.25,.55,-.70),landing.clone().add(V(.10,.16,.12)),landing.clone()]);
  // In MR the visitor throws it instead: along the throw, then gliding down to her.
  let entry=inPath,entryScale=1;
  function thrownPath({from,direction}){
    const dir=direction.clone();dir.y=T.MathUtils.clamp(dir.y,.05,.5);dir.normalize();
    const ahead=from.clone().addScaledVector(dir,.35*from.distanceTo(landing));
    return new T.CatmullRomCurve3([from.clone(),ahead,ahead.clone().lerp(landing,.55).add(V(0,.22,0)),
      landing.clone().add(V(.10,.16,.12)),landing.clone()]);
  }
  // Thrown: a loop drawn over the room. Down past her side, round the open
  // front, up along the board, back across the windows and out over the
  // top-left of the window wall.
  const outPath=new T.CatmullRomCurve3([releaseHand.clone(),releaseHand.clone().addScaledVector(releasePose.forward,.26),V(-.80,.98,-.45),V(-.95,.92,.30),V(-.78,.88,1.00),V(-.25,.88,1.42),
    V(.45,.92,1.36),V(1.00,1.00,.85),V(1.30,1.10,.15),V(1.30,1.22,-.50),V(1.03,1.38,-.95),V(.52,1.50,-1.12),V(.04,1.60,-1.14),
    V(-.37,1.75,-1.27),V(-.64,1.98,-1.55),V(-.88,2.30,-1.85),V(-1.15,2.80,-2.45)]);
  const FLY_IN=Math.min(2.45,Math.max(.1,GRAB-.12)),FLY_OUT=9.0;
  const look=new T.Object3D();
  function orient(curve,u,roll=0){
    const p=curve.getPointAt(u),ahead=curve.getPointAt(Math.min(1,u+.01)),behind=curve.getPointAt(Math.max(0,u-.01));
    const dir=ahead.clone().sub(behind).normalize();
    look.position.copy(p);look.lookAt(p.clone().add(dir));
    // Bank into the turn.
    const turn=ahead.clone().sub(p).normalize().cross(p.clone().sub(behind).normalize()).y;
    look.rotateZ(T.MathUtils.clamp(turn*60,-.7,.7)+roll);
    plane.position.copy(p);plane.quaternion.copy(look.quaternion);
  }

  // ---------- the classroom as it was ----------
  const MAX=64,trail=Array.from({length:MAX},()=>new T.Vector4(0,-99,0,0));
  const reveal={trail:{value:trail},radius:{value:.46}};
  const mats=new Map();
  const wholeReveal={value:0};
  function memory(color,emissive=0x67451b,extra={},whole=false,chalkboard=false){
    const k=color+'/'+emissive+JSON.stringify(extra)+whole+chalkboard;if(mats.has(k))return mats.get(k);
    const m=new T.MeshStandardMaterial(Object.assign({color,emissive,roughness:.85,side:T.DoubleSide},extra));
    m.onBeforeCompile=s=>{
      s.uniforms.trail=reveal.trail;s.uniforms.revealRadius=reveal.radius;s.uniforms.wholeReveal=wholeReveal;s.uniforms.mrView=roomView.mr;s.uniforms.roomInverse=roomView.inverse;
      s.vertexShader='varying vec3 vMemoryPos;uniform mat4 roomInverse;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n vMemoryPos=(roomInverse*modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader='varying vec3 vMemoryPos;uniform vec4 trail['+MAX+'];uniform float revealRadius;uniform float wholeReveal;uniform float mrView;\n'+
        'float bayer4(vec2 p){ivec2 i=ivec2(mod(p,4.));int k=i.x+i.y*4;'+
        'float t[16];t[0]=0.;t[1]=8.;t[2]=2.;t[3]=10.;t[4]=12.;t[5]=4.;t[6]=14.;t[7]=6.;t[8]=3.;t[9]=11.;t[10]=1.;t[11]=9.;t[12]=15.;t[13]=7.;t[14]=13.;t[15]=5.;'+
        'for(int j=0;j<16;j++)if(j==k)return (t[j]+.5)/16.;return .5;}\n'+
        s.fragmentShader.replace('void main() {',`void main() {
 float memory=0.;
 for(int i=0;i<${MAX};i++){vec4 p=trail[i];if(p.w<=0.)continue;
   vec3 q=vMemoryPos-p.xyz;float d=length(q.xz)+max(0.,q.y-.45)*1.2;memory=max(memory,p.w*(1.-smoothstep(revealRadius*.35,revealRadius,d)));}
 ${whole?'memory=max(memory,wholeReveal);':''}
 if(memory<=bayer4(gl_FragCoord.xy))discard;`)
        .replace('#include <opaque_fragment>',chalkboard
          ? '#include <opaque_fragment>'
          : `float goldEdge=(1.-smoothstep(.25,.65,memory))*.18;
 outgoingLight=outgoingLight*vec3(1.25,.86,.72)+diffuseColor.rgb*vec3(.095,.032,.014);
 outgoingLight+=diffuseColor.rgb*vec3(1.,.43,.13)*goldEdge;
 #include <opaque_fragment>`)
        .replace('#include <dithering_fragment>','#include <dithering_fragment>\n'+(chalkboard?' gl_FragColor.a=1.;':memoryOutput));
    };
    // Three caches programs by the callback's source text; tell whole-reveal ones apart.
    m.customProgramCacheKey=()=>'memory'+(whole?'-whole':'')+(chalkboard?'-chalkboard':'');
    mats.set(k,m);return m;
  }
  const room=new T.Group();scene.add(room);room.visible=false;
  const cube=new T.BoxGeometry();
  const box=(c,[x,y,z],[w,h,d],mat)=>{const m=new T.Mesh(cube,mat||memory(c));m.position.set(x,y,z);m.scale.set(w,h,d);room.add(m);return m;};
  const wood=0xe89559,woodEdge=0x9a6040,steel=0x3e4846,wall=0xffdfb9,trim=0xbd8252;
  // Desks face the board on the right wall; the student sits on the -x side.
  const deskTop=memory(wood,0x3c2014),seat=memory(0xc8703e,0x3c2014);
  function desk(x,z){
    box(0,[x,.715,z],[.50,.03,.62],deskTop);box(woodEdge,[x-.02,.58,z],[.42,.02,.56]);
    for(const dx of [-.22,.22])for(const dz of [-.28,.28])box(steel,[x+dx,.35,z+dz],[.03,.70,.03]);
    box(steel,[x+.22,.16,z],[.025,.025,.56]);
    const cx=x-.46;
    box(0,[cx,.43,z],[.36,.03,.36],seat);box(0,[cx-.17,.66,z],[.03,.30,.34],seat);
    for(const dx of [-.15,.15])for(const dz of [-.15,.15])box(steel,[cx+dx,.21,z+dz],[.025,.42,.025]);
    box(steel,[cx-.17,.52,z],[.025,.22,.30]);
  }
  // Books and stationery left on the desks; a few open books whose top page
  // lifts in the wind.
  let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const bookColors=[0x5a7a8c,0xe88e86,0xf2a45a,0xfff0cc,0x8fb0bc,0xb8573a,0x6f8a4a,0xf4b2a8];
  const pick=a=>a[Math.floor(rnd()*a.length)];
  const paperMat=memory(0xfff6e4,0x8a6a48),pages=[];
  function deskItems(x,z){
    const top=.731,side=rnd()>.5?1:-1;
    // A small stack of closed books, pages showing on the edge.
    let y=top;const bx=x+(rnd()-.5)*.14,bz=z+side*.15,turn=(rnd()-.5)*.6,n=1+Math.floor(rnd()*3);
    for(let i=0;i<n;i++){const h=.016+rnd()*.012,c=pick(bookColors);
      const b=box(c,[bx+(rnd()-.5)*.02,y+h/2,bz+(rnd()-.5)*.02],[.13,h,.18]);b.rotation.y=turn+(rnd()-.5)*.3;
      const e=box(0,[b.position.x,b.position.y,b.position.z],[.122,h*.7,.172],paperMat);e.rotation.y=b.rotation.y;e.position.x+=.006;y+=h;}
    // An open book, or a notebook, on the other half.
    const g=new T.Group();g.position.set(x+(rnd()-.5)*.08,top,z-side*.13);g.rotation.y=(rnd()-.5)*.5;room.add(g);
    const cover=new T.Mesh(cube,memory(pick(bookColors)));cover.scale.set(.18,.006,.25);cover.position.y=.003;g.add(cover);
    for(const sd of [-1,1]){const pg=new T.Mesh(cube,paperMat);pg.scale.set(.17,.008,.115);pg.position.set(0,.008,sd*.06);pg.rotation.x=sd*.06;g.add(pg);}
    if(rnd()>.35){const hinge=new T.Group();hinge.position.y=.013;g.add(hinge);
      const leaf=new T.Mesh(cube,paperMat);leaf.scale.set(.165,.002,.112);leaf.position.z=.057;hinge.add(leaf);
      pages.push({hinge,phase:rnd()*6,dir:rnd()>.5?1:-1});if(pages[pages.length-1].dir<0){hinge.rotation.y=Math.PI;}}
    // Pencil case, pencils, an eraser, a ruler.
    const sx=x+(rnd()-.5)*.2,sz=z+(rnd()-.5)*.1;
    if(rnd()>.4){const c=box(pick([0xf4b2a8,0x8fb0bc,0xfff0cc]),[sx,top+.018,sz],[.17,.035,.055]);c.rotation.y=(rnd()-.5)*.8;
      box(0,[sx,top+.036,sz],[.17,.004,.01],memory(0xb8573a,0x301810)).rotation.y=c.rotation.y;}
    for(let i=0,m=1+Math.floor(rnd()*3);i<m;i++){
      const pc=box(pick([0xf2a45a,0xf8c274,0x5a7a8c,0xe88e86]),[x+(rnd()-.5)*.3,top+.005,z+(rnd()-.5)*.4],[.12,.009,.009]);pc.rotation.y=rnd()*3;
      const tip=box(0,[0,0,0],[.012,.009,.009],memory(0x3c2a20,0x100808));tip.position.copy(pc.position).add(V(Math.cos(pc.rotation.y)*.064,0,-Math.sin(pc.rotation.y)*.064));tip.rotation.y=pc.rotation.y;}
    if(rnd()>.5)box(0xf4b2a8,[x+(rnd()-.5)*.3,top+.007,z+(rnd()-.5)*.4],[.028,.014,.018]).rotation.y=rnd()*3;
    if(rnd()>.6)box(0xfff0cc,[x+(rnd()-.5)*.12,top+.002,z+(rnd()-.5)*.3],[.22,.003,.03]).rotation.y=(rnd()-.5)*.6;
  }
  for(const x of [-.95,-.15,.65])for(const z of [-.30,.50,1.30]){desk(x,z);deskItems(x,z);}
  // Teacher's lectern.
  box(0,[1.13,.48,-.58],[.46,.96,.62],memory(woodEdge,0x2a140c));box(0,[1.13,.975,-.58],[.52,.03,.68],deskTop);
  // Whole walls: the low window wall, the wall above the windows, the right wall.
  box(wall,[0,.43,-1.73],[3.44,.86,.10]);
  box(wall,[0,2.30,-1.73],[3.44,.34,.10]);box(wall,[-1.40,1.50,-1.73],[.64,1.30,.10]);
  box(trim,[0,.875,-1.66],[3.44,.04,.16]);
  box(wall,[1.60,1.20,-.15],[.08,2.40,3.10]);
  box(trim,[1.555,.06,-.15],[.03,.12,3.10]);
  // Glass in the window frames, with a pale sky streak.
  const glass=memory(0xffe6b8,0xd89a60);
  for(const [x0,x1,y0,y1] of [[-1.02,-.20,.90,1.47],[-.17,.69,.90,1.47],[.71,1.57,.90,1.47],[-.17,.69,1.50,2.12],[.71,1.57,1.50,2.06]]){
    box(0,[(x0+x1)/2,(y0+y1)/2,-1.675],[x1-x0,y1-y0,.01],glass);
    box(0,[(x0+x1)/2,(y0+y1)/2+.12,-1.668],[(x1-x0)*.9,.06,.004],memory(0xf5a8a0,0xc06a60));
  }
  // The board, written up for the day.
  const boardMap=(()=>{
    const c=document.createElement('canvas');c.width=256;c.height=128;const g=c.getContext('2d');
    g.fillStyle='#3a4a3e';g.fillRect(0,0,256,128);
    g.fillStyle='rgba(220,230,220,.08)';for(let i=0;i<9;i++){g.beginPath();g.ellipse(30+i*27,40+(i%3)*25,30,10,.2,0,7);g.fill();}
    g.fillStyle='#e8eadf';g.font='bold 20px sans-serif';g.fillText('4月12日  晴',14,30);
    g.font='16px sans-serif';g.fillText('值日：',14,60);g.fillText('今天 放学 后',14,86);
    g.strokeStyle='#f0d9a8';g.lineWidth=2;g.beginPath();g.ellipse(196,70,22,11,0,0,7);g.moveTo(218,70);g.lineTo(236,58);g.lineTo(236,82);g.closePath();g.stroke();
    g.fillStyle='#f0d9a8';g.fillRect(187,66,3,3);
    g.strokeStyle='#e8eadf';g.beginPath();g.moveTo(150,110);g.lineTo(190,100);g.lineTo(160,118);g.closePath();g.stroke();
    const m=new T.CanvasTexture(c);m.colorSpace=T.SRGBColorSpace;return m;
  })();
  // The board comes back whole when the plane passes it, not in a strip.
  // Chalk stays lit by the room. Alpha 1 uses the ordinary gray-green palette
  // rather than the warm memory palette's much brighter olive swatches.
  const board=new T.Mesh(new T.PlaneGeometry(1.72,.86),memory(0xffffff,0x000000,{map:boardMap,roughness:1},true,true));
  board.name='Memory chalkboard';
  board.position.set(1.515,1.22,-.55);board.rotation.y=-Math.PI/2;room.add(board);
  const frame=memory(0x9c5236,0x2a140c,{},true);
  box(0,[1.53,1.22,-.55],[.02,.92,1.80],frame);
  box(0,[1.50,.77,-.55],[.08,.025,1.76],frame);
  for(let i=0;i<4;i++)box(0,[1.49,.79,-1.1+i*.13+(i>1?.6:0)],[.012,.012,.07],memory([0xfff8ea,0xf4b2a8,0xf8c274,0x8fb0bc][i],0x806050,{},true));
  box(0,[1.49,.795,-.05],[.03,.03,.10],memory(0xb8573a,0x301810,{},true));
  // Clock above the board, and two lamps.
  const clock=new T.Mesh(new T.CylinderGeometry(.11,.11,.02,16),memory(0xfff4e0,0x9a7050));
  clock.position.set(1.54,1.92,-.55);clock.rotation.z=Math.PI/2;room.add(clock);
  box(0x2b2b2b,[1.53,1.95,-.55],[.005,.07,.008]);box(0x2b2b2b,[1.53,1.92,-.52],[.005,.008,.06]);
  for(const z of [-.6,.6]){box(0xf7f3e6,[.2,2.42,z],[1.2,.04,.08],memory(0xfff2d0,0xe0b080));box(steel,[.2,2.47,z],[1.24,.02,.12]);}
  // A clean floor laid just above the broken tiles.
  const floorMap=(()=>{
    const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');
    g.fillStyle='#f2d2b6';g.fillRect(0,0,64,64);g.fillStyle='#e8c2a4';g.fillRect(0,0,32,32);g.fillRect(32,32,32,32);
    g.strokeStyle='#d0a088';g.strokeRect(0,0,64,64);const m=new T.CanvasTexture(c);m.wrapS=m.wrapT=T.RepeatWrapping;m.repeat.set(7,6);m.colorSpace=T.SRGBColorSpace;return m;
  })();
  const floor=new T.Mesh(new T.PlaneGeometry(3.3,3.0),memory(0xffffff,0x4a2a1a,{map:floorMap}));
  floor.rotation.x=-Math.PI/2;floor.position.set(-.08,.018,-.2);room.add(floor);

  // ---------- petals drifting off the path ----------
  const petalShape=new T.Shape();petalShape.moveTo(0,-.032);petalShape.quadraticCurveTo(.028,-.004,.004,.030);petalShape.lineTo(-.004,.024);petalShape.quadraticCurveTo(-.028,-.004,0,-.032);
  const petalGeo=new T.ShapeGeometry(petalShape,3);
  const petalMat=c=>{const m=new T.MeshBasicMaterial({color:c,side:T.DoubleSide});
    m.onBeforeCompile=s=>{s.uniforms.mrView=roomView.mr;s.fragmentShader='uniform float mrView;\n'+s.fragmentShader.replace('#include <dithering_fragment>','#include <dithering_fragment>\n'+memoryOutput);};return m;};
  const petalMats=[petalMat(0xffd0d4),petalMat(0xf6a8b2),petalMat(0xfff0ea)];
  const petals=Array.from({length:150},(_,i)=>{const m=new T.Mesh(petalGeo,petalMats[i%3]);m.visible=false;scene.add(m);
    return {m,age:0,life:0,v:V(0,0,0),spin:V(0,0,0),phase:0};});
  let petalNext=0,petalClock=0;
  function emitPetal(at){
    const p=petals[petalNext++%petals.length];
    p.m.position.copy(at).add(V((Math.random()-.5)*.35,(Math.random()-.5)*.2,(Math.random()-.5)*.35));
    p.v.set((Math.random()-.5)*.18,-.08-Math.random()*.10,(Math.random()-.5)*.18);
    p.spin.set(Math.random()*4-2,Math.random()*4-2,Math.random()*4-2);p.m.rotation.set(Math.random()*6,Math.random()*6,Math.random()*6);
    p.age=0;p.life=3.5+Math.random()*2.5;p.phase=Math.random()*6;p.m.visible=true;p.m.userData.s=.8+Math.random()*.6;
  }
  let wind=0;
  function updatePetals(dt){
    for(const p of petals){if(!p.m.visible)continue;p.age+=dt;
      if(p.age>p.life){p.m.visible=false;continue;}
      const m=p.m,grounded=m.position.y<=.02;
      if(!grounded){m.position.addScaledVector(p.v,dt);m.position.x+=Math.sin(p.age*2.6+p.phase)*.10*dt;m.position.z+=Math.cos(p.age*2.1+p.phase)*.08*dt+wind*.16*dt;m.position.x+=wind*.05*dt;
        m.rotation.x+=p.spin.x*dt;m.rotation.y+=p.spin.y*dt;m.rotation.z+=p.spin.z*dt;}
      else{m.position.y=.02;m.rotation.x=-Math.PI/2;}
      const fade=1-smooth(p.age,p.life-1,p.life);m.scale.setScalar(Math.max(.01,fade)*m.userData.s);
    }
  }

  // ---------- flowers opening on the floor under the path ----------
  // Each plant is one mesh: curved stems, leaves and petals, shaded in vertex
  // colours. Morph target 0 opens the flower, target 1 bends it downwind, so
  // growing, opening and swaying need no extra meshes.
  const garden=new T.Group();garden.visible=false;scene.add(garden);
  const plantMat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
  plantMat.onBeforeCompile=s=>{s.uniforms.mrView=roomView.mr;s.fragmentShader='uniform float mrView;\n'+s.fragmentShader.replace('#include <dithering_fragment>','#include <dithering_fragment>\n'+memoryOutput);};
  const col=h=>new T.Color(h),UP=V(0,1,0),SUN=V(-.25,.85,.45).normalize();
  const G=(a,b)=>a+(b-a)*rnd();
  function Plant(){
    const P=[],O=[],K=[];
    const put=(pc,po,c)=>{P.push(pc.x,pc.y,pc.z);O.push(po.x,po.y,po.z);K.push(c.r,c.g,c.b);};
    const quad=(a,b,c,d)=>{put(...a);put(...b);put(...c);put(...a);put(...c);put(...d);};
    function ribbon(rows){for(let i=0;i<rows.length-1;i++){const a=rows[i],b=rows[i+1];
      for(let j=0;j<a.pts.length-1;j++)quad([a.pts[j][0],a.pts[j][1],a.c],[a.pts[j+1][0],a.pts[j+1][1],a.c],[b.pts[j+1][0],b.pts[j+1][1],b.c],[b.pts[j][0],b.pts[j][1],b.c]);}}
    function spine(o,r,alphaAt,L,n){const out=[];let p=o.clone();
      for(let i=0;i<=n;i++){const a=alphaAt(i/n),d=r.clone().multiplyScalar(Math.sin(a)).addScaledVector(UP,Math.cos(a));
        out.push({p:p.clone(),nrm:r.clone().multiplyScalar(Math.cos(a)).addScaledVector(UP,-Math.sin(a))});p.addScaledVector(d,L/n);}
      return out;}
    // A petal or leaf: curved along its length, cupped across, with a midrib.
    function blade(o,phi,L,W,profile,alphaC,alphaO,cup,cBase,cTip,closedW=.6,n=4){
      const r=V(Math.cos(phi),0,Math.sin(phi)),t=V(-Math.sin(phi),0,Math.cos(phi));
      const fc=spine(o,r,alphaC,L*(closedW<1?.8:1),n),fo=spine(o,r,alphaO,L,n),rows=[];
      for(let i=0;i<=n;i++){const s=i/n,w=W*profile(s),c=col(cBase).lerp(col(cTip),s);
        const edge=(f,v,k)=>f.p.clone().addScaledVector(t,v*w*k).addScaledVector(f.nrm,-cup*w*k*Math.abs(v));
        rows.push({c,pts:[-1,0,1].map(v=>[edge(fc[i],v,closedW),edge(fo[i],v,1)])});}
      ribbon(rows);}
    function stem(o,top,lean,w,c0,c1,n=5){
      const ctrl=o.clone().lerp(top,.5).add(lean);
      for(const ax of [V(1,0,0),V(0,0,1)]){const rows=[];
        for(let i=0;i<=n;i++){const s=i/n,p=o.clone().multiplyScalar((1-s)*(1-s)).addScaledVector(ctrl,2*s*(1-s)).addScaledVector(top,s*s);
          const a=p.clone().addScaledVector(ax,-w*(1-.35*s)),b=p.clone().addScaledVector(ax,w*(1-.35*s));
          rows.push({c:col(c0).lerp(col(c1),s),pts:[[a,a],[b,b]]});}
        ribbon(rows);}
      return s=>o.clone().multiplyScalar((1-s)*(1-s)).addScaledVector(ctrl,2*s*(1-s)).addScaledVector(top,s*s);}
    function disc(o,rC,rO,h,cIn,cOut,n=8){
      const pc=o.clone().addScaledVector(UP,h*.4),po=o.clone().addScaledVector(UP,h);
      for(let i=0;i<n;i++){const e=(k,r)=>o.clone().add(V(Math.cos(k/n*6.283)*r,0,Math.sin(k/n*6.283)*r));
        put(pc,po,col(cIn));put(e(i,rC),e(i,rO),col(cOut));put(e(i+1,rC),e(i+1,rO),col(cOut));}}
    function build(){
      const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));
      const tmp=new T.BufferGeometry();tmp.setAttribute('position',new T.Float32BufferAttribute(O,3));tmp.computeVertexNormals();
      const N=tmp.attributes.normal.array,cols=K.slice();let H=.01;
      for(let i=0;i<cols.length;i+=3){const l=cols[i]*.3+cols[i+1]*.59+cols[i+2]*.11;
        for(let k=0;k<3;k++)cols[i+k]=cols[i+k]*.5+l*.38+[.94,.86,.8][k]*l*.12;}
      for(let i=1;i<P.length;i+=3)H=Math.max(H,P[i]);
      for(let i=0;i<cols.length;i+=3){
        const lit=.62+.45*Math.abs(N[i]*SUN.x+N[i+1]*SUN.y+N[i+2]*SUN.z),ao=.5+.5*Math.min(1,O[i+1]/.04);
        for(let k=0;k<3;k++)cols[i+k]*=lit*ao;}
      g.setAttribute('color',new T.Float32BufferAttribute(cols,3));
      const bent=P.slice();for(let i=0;i<bent.length;i+=3){const h=Math.max(0,P[i+1])/H;bent[i+2]+=h*h*.05;bent[i+1]-=h*h*.01;}
      g.morphAttributes.position=[new T.Float32BufferAttribute(O,3),new T.Float32BufferAttribute(bent,3)];
      return g;}
    return {blade,stem,disc,build};
  }
  const GREEN_D=0x4a5e3a,GREEN=0x6f8a4a,GREEN_L=0xa2b866;
  const leafShape=s=>Math.pow(Math.sin(Math.PI*Math.min(1,.1+s*.9)),.8);
  function leaves(pl,count,len,wid,a0){
    for(let i=0;i<count;i++){const phi=rnd()*6.283,l=G(len*.7,len),droop=G(.4,.9),o=V(G(-.004,.004),.001,G(-.004,.004));
      pl.blade(o,phi,l,wid,leafShape,s=>a0*.5+.3*s,s=>a0+droop*s,.4,GREEN_D,GREEN_L,1);}}
  function headTop(h){const lean=V(G(-.025,.025),0,G(-.025,.025));return {lean,top:V(lean.x*1.4,h,lean.z*1.4)};}
  function daisy(){
    const pl=Plant(),{lean,top}=headTop(G(.07,.14));pl.stem(V(0,0,0),top,lean,.0017,GREEN_D,GREEN);
    leaves(pl,3+~~(rnd()*3),.045,.008,1.0);
    const n=13+~~(rnd()*6),L=G(.02,.03),droop=G(0,.4),pinkTip=rnd()<.25,prof=s=>[.35,.85,1,.95,.6][Math.round(s*4)];
    for(let i=0;i<n;i++){const lift=G(-.08,.08);pl.blade(top,i/n*6.283+G(-.1,.1),L*G(.85,1.1),.0042,prof,s=>.12-.1*s,s=>1.42+lift+droop*s,.15,0xf6dcc9,pinkTip?0xfbd4cc:0xfff8ea);}
    pl.disc(top,.0035,.0075,.006,0xf8c274,0xd46c3c);return pl.build();}
  function cosmos(){
    const pl=Plant(),{lean,top}=headTop(G(.11,.2)),at=pl.stem(V(0,0,0),top,lean,.0015,GREEN_D,GREEN);
    leaves(pl,4,.05,.0035,.7);
    for(const s of [.35,.6])pl.blade(at(s),rnd()*6.283,.035,.003,leafShape,()=>.9,k=>.9+.5*k,.2,GREEN,GREEN_L,1,3);
    const tone=pick([[0xc47472,0xf4b2a8],[0xe88e86,0xfbd4cc],[0xf4b2a8,0xfff8ea]]),n=8,L=G(.028,.038),prof=s=>[.3,.75,1,1,.8][Math.round(s*4)];
    for(let i=0;i<n;i++)pl.blade(top,i/n*6.283+G(-.08,.08),L,.0105,prof,s=>.1-.08*s,s=>1.2+G(-.1,.1)+.18*s,.22,tone[0],tone[1]);
    pl.disc(top,.003,.005,.005,0xf8c274,0xb8573a);return pl.build();}
  function tulip(){
    const pl=Plant(),{lean,top}=headTop(G(.1,.16));pl.stem(V(0,0,0),top,V(lean.x*.4,0,lean.z*.4),.0026,GREEN_D,GREEN);
    leaves(pl,2,.09,.017,.35);
    const tone=pick([[0xb8573a,0xe88e86],[0xe8874a,0xf8c274],[0xe88e86,0xfbd4cc]]),L=G(.036,.045),prof=s=>[.45,.85,1,.9,.45][Math.round(s*4)];
    for(let i=0;i<6;i++){const outer=i<3,phi=(i%3)/3*6.283+(outer?0:1.047);
      pl.blade(top,phi,L*(outer?1:.95),.017,prof,s=>.04-.18*s,s=>(outer?.5:.34)+(outer?.3:.12)*s,.6,tone[0],tone[1],.75);}
    return pl.build();}
  function sprigs(){
    const pl=Plant(),{lean,top}=headTop(G(.05,.09)),at=pl.stem(V(0,0,0),top,lean,.0013,GREEN_D,GREEN);
    leaves(pl,3,.035,.006,.9);
    const tone=pick([[0x5a7a8c,0x8fb0bc],[0x8fb0bc,0xfff0cc],[0xf6dcc9,0xfff8ea],[0xf4b2a8,0xfbd4cc]]),heads=5+~~(rnd()*5);
    for(let k=0;k<heads;k++){const from=at(G(.45,.8)),to=top.clone().add(V(G(-.03,.03),G(-.025,.012),G(-.03,.03)));
      pl.stem(from,to,V(0,.006,0),.0008,GREEN,GREEN_L,2);
      for(let i=0;i<5;i++)pl.blade(to,i/5*6.283+k,.0075,.0062,s=>[.5,1,1,.8,.4][Math.round(s*4)],()=>.3,()=>1.35,.2,tone[0],tone[1],.6,2);
      pl.disc(to,.001,.0016,.002,0xfbdc9c,0xf2a45a,5);}
    return pl.build();}
  function grass(){
    const pl=Plant();
    for(let i=0,n=4+~~(rnd()*5);i<n;i++){const phi=rnd()*6.283,a0=G(.05,.3),droop=G(.2,.9),o=V(G(-.008,.008),0,G(-.008,.008));
      pl.blade(o,phi,G(.05,.12),.0028,s=>1-s*.92,s=>a0+droop*s*s,s=>a0+droop*s*s,.3,GREEN_D,rnd()<.5?GREEN_L:GREEN,1,4);}
    return pl.build();}
  const flowers=[];
  for(let c=0;c<46;c++){
    const at=outPath.getPointAt(.02+.84*c/45).setY(.019);at.x+=G(-.2,.2);at.z+=G(-.2,.2);
    const main=pick([daisy,daisy,cosmos,sprigs,sprigs,tulip]),n=6+~~(rnd()*7);
    for(let k=0;k<n+4;k++){
      const kind=k>=n?grass:(rnd()<.75?main:pick([daisy,cosmos,sprigs])),a=rnd()*6.283,d=Math.sqrt(rnd())*.16;
      const p=V(at.x+Math.cos(a)*d,.019,at.z+Math.sin(a)*d);
      if(Math.abs(p.x)>1.52||p.z>1.62||p.z<-1.58||Math.hypot(p.x+.29,p.z+1.35)<.33)continue;
      const mesh=new T.Mesh(kind(),plantMat);mesh.position.copy(p);mesh.scale.setScalar(1e-3);garden.add(mesh);
      flowers.push({root:mesh,g:0,size:G(1.15,1.6),phase:rnd()*6,delay:G(0,.8),wait:0});
    }
  }
  function updateFlowers(dt,now,wind){
    for(const f of flowers){
      let target=0;
      for(let i=0;i<trailCount;i++){const p=trail[i];if(p.w<=0)continue;
        const d=Math.hypot(f.root.position.x-p.x,f.root.position.z-p.z);target=Math.max(target,p.w*(1-smooth(d,.2,.5)));}
      // Each plant waits a moment before it starts, so a clump comes up unevenly.
      if(target>.05&&f.g<.01&&f.wait<f.delay){f.wait+=dt;continue;}
      if(target<.01)f.wait=0;
      f.g+=(target-f.g)*Math.min(1,dt*(target>f.g?1.8:.8));
      const grow=smooth(f.g,0,.6),open=smooth(f.g,.35,.95),m=f.root.morphTargetInfluences;
      f.root.scale.setScalar(Math.max(1e-3,grow*f.size));
      m[0]=open;
      // A gust travels across the floor from the windows.
      m[1]=grow*wind*(.55+.45*Math.sin(now*2.4+f.phase*.3-f.root.position.z*3+f.root.position.x));
    }
  }

  // ---------- the event ----------
  let t=-1,trailCount=0,nextTrail=0,released=false,flightU=0,boardBorn=-1;
  const memoryLight=new T.PointLight(0xffb06d,0,2.2,2);
  memoryLight.position.set(-.35,1.05,-.90);scene.add(memoryLight);
  const born=new Float32Array(MAX);
  function start(thrown=null){
    if(t>=0||goldfish.busy)return false;
    if(!goldfish.play(clip,()=>{}))return false;
    entry=thrown?thrownPath(thrown):inPath;entryScale=thrown?.scale||1;plane.scale.setScalar(entryScale);
    t=0;trailCount=0;nextTrail=0;released=false;boardBorn=-1;wholeReveal.value=0;memoryLight.intensity=0;flowers.forEach(f=>{f.g=0;f.wait=0;f.root.scale.setScalar(1e-3);});garden.visible=true;trail.forEach(p=>p.set(0,-99,0,0));
    goldfish.hold=true;plane.visible=true;room.visible=true;
    sceneAudio.setMemory(0);
    status.textContent=thrown?'纸飞机朝她飞去':'一只纸飞机从窗外飘了进来';button.setAttribute('aria-pressed','true');
    return true;
  }
  button.onclick=()=>start();
  function update(dt){
    if(t<0)return;
    t+=dt;
    if(t<FLY_IN){
      const u=entry===inPath?smooth(t,0,FLY_IN)*.85+.15*Math.min(1,t/FLY_IN):1-Math.pow(1-t/FLY_IN,1.6);
      plane.scale.setScalar(T.MathUtils.lerp(entryScale,1,smooth(t,0,FLY_IN)));
      orient(entry,Math.min(1,u),.25*Math.sin(t*3));
      plane.quaternion.slerp(grabPose.quaternion,smooth(t,FLY_IN-.35,FLY_IN));
      plane.position.y+=.03*Math.sin(t*4)*(1-t/FLY_IN);
    }else if(t<GRAB){
      // Settled on the floor, nose a little turned.
      plane.position.copy(landing);
      plane.quaternion.copy(grabPose.quaternion);
    }else if(t<RELEASE){
      const held=heldPose(goldfish.rightHand());
      plane.position.copy(held.position);plane.quaternion.copy(held.quaternion);
      if(t>4.0&&t<4.1)status.textContent='她捡起了纸飞机';
    }else{
      if(!released){released=true;status.textContent='纸飞机飞了出去，经过的地方露出了教室原来的样子';}
      flightU=Math.min(1,(t-RELEASE)/FLY_OUT);
      // Quick off the hand, then a slow glide.
      const u=1-Math.pow(1-flightU,1.6);
      orient(outPath,u,.12*Math.sin((t-RELEASE)*2.2));
      plane.quaternion.copy(releasePose.quaternion).slerp(plane.quaternion.clone(),smooth(t,RELEASE,RELEASE+.30));
      plane.visible=flightU<1;
      if(flightU<1){petalClock+=dt*30;while(petalClock>=1){petalClock--;emitPetal(plane.position);}}
      if(flightU<1&&t>=nextTrail&&trailCount<MAX){
        trail[trailCount].set(plane.position.x,plane.position.y,plane.position.z,0);born[trailCount]=t;trailCount++;nextTrail=t+FLY_OUT/(MAX-4);
      }
    }
    // A breeze from the windows: gusts that rise and settle.
    wind=.55+.3*Math.sin(t*.8)+.15*Math.sin(t*2.1+1);
    updatePetals(dt);updateFlowers(dt,t,wind);
    for(const pg of pages)pg.hinge.rotation.x=-(.08+.5*wind*(.5+.5*Math.sin(t*3.1+pg.phase))*(.6+.4*Math.sin(t*7+pg.phase)));
    if(released&&boardBorn<0&&plane.visible&&Math.hypot(plane.position.x-1.45,plane.position.z+.55)<.9)boardBorn=t;
    if(boardBorn>=0){const a=t-boardBorn;wholeReveal.value=smooth(a,0,.9)*(1-smooth(a,4.2,7.5));}
    // Each trail point opens over half a second, holds, then closes. The
    // reveal is a column under the path: floor, desks and walls below it.
    let open=false;
    for(let i=0;i<trailCount;i++){
      const a=t-born[i],w=smooth(a,.12,.75)*(1-smooth(a,3.2,6.8));trail[i].w=w;if(w>0||a<7.2)open=true;}
    if(petals.some(p=>p.m.visible)||flowers.some(f=>f.g>.01)||(boardBorn>=0&&t-boardBorn<7.5))open=true;
    let memoryAmount=wholeReveal.value;
    for(const p of trail)memoryAmount=Math.max(memoryAmount,p.w);
    sceneAudio.setMemory(memoryAmount);
    let nearMemory=0;
    for(const p of trail)nearMemory=Math.max(nearMemory,p.w*(1-smooth(Math.hypot(p.x+.29,p.z+1.2),.25,1.7)));
    memoryLight.intensity=T.MathUtils.damp(memoryLight.intensity,nearMemory*.42,2.2,dt);
    // The authored head keys take over after she notices the plane.
    goldfish.lookAt=plane.visible&&t>.6&&t<2.55?plane.position:null;
    if(released&&flightU>=1&&!open&&!goldfish.busy){
      t=-1;room.visible=false;garden.visible=false;wholeReveal.value=0;memoryLight.intensity=0;plane.visible=false;goldfish.hold=false;goldfish.lookAt=null;
      sceneAudio.setMemory(0);
      button.setAttribute('aria-pressed','false');status.textContent='教室又回到了现在的样子';
    }
  }
  return {start,update,model:plane,get active(){return t>=0}};
}

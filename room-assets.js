function buildClassroom(T,geometry){
  let seed=82149;
  const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const materials=new Map(), cube=new T.BoxGeometry(), rock=new T.DodecahedronGeometry(1,0);
  function add(shape,position,color,scale=[1,1,1]){
    if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:.88,side:T.DoubleSide}));
    const m=new T.Mesh(shape,materials.get(color));m.position.set(...position);m.scale.set(...scale);geometry.add(m);return m;
  }
  const box=(p,d,c)=>add(cube,p,c,d);
  function prism(profile,depth,color){
    const shape=new T.Shape(profile.map(([x,y])=>new T.Vector2(x,y)));
    return add(new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false}),[0,0,0],color);
  }
  function line(points,r,color){
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    return add(new T.TubeGeometry(path,points.length*2,r,5,false),[0,0,0],color);
  }
  // A broken slab, with independent outlines for concrete, earth and tile.
  const edge=[[-1.72,-1.72],[1.72,-1.72],[1.72,.71],[1.58,.96],[1.61,1.08],[1.34,1.14],
    [1.28,1.34],[.98,1.29],[.77,1.45],[.39,1.40],[.16,1.61],[-.11,1.55],[-.38,1.72],
    [-.83,1.66],[-1.07,1.72],[-1.36,1.58],[-1.44,1.34],[-1.67,1.32],[-1.72,.93]];
  function horizontal(poly,y,d,c){
    const m=prism(poly.map(([x,z])=>[x,-z]),d,c);m.rotation.x=-Math.PI/2;m.position.y=y;return m;
  }
  horizontal(edge,-.16,.13,0x635d4b);
  horizontal(edge.map(([x,z])=>[x*.997,z*.998]),-.04,.034,0x695d46);
  function front(x){return 1.48-.24*x-.12*Math.sin(7*x)}
  for(let i=0;i<7;i++)for(let j=0;j<7;j++){
    const x=-1.70+i*.485,z=-1.70+j*.485,e=.479;
    if(z>front(x)-.12||x< -1.52&&z>.99)continue;
    const corners=[[x,z],[x+e,z],[x+e,Math.min(z+e,front(x+e))],[x+e*.55,Math.min(z+e,front(x+.23))],[x,Math.min(z+e,front(x))]];
    if(corners[2][1]<=z||corners[4][1]<=z)continue;
    horizontal(corners,-.005,.014,[0x96949d,0xa29ca4,0x92909a][Math.floor(rand()*3)]);
  }
  // The unbroken length of the low window wall supports the seated figure.
  const low=prism([[-1.72,0],[1.72,0],[1.72,.86],[-.99,.86],[-1.16,.82],[-1.23,.69],[-1.41,.68],[-1.46,.58],[-1.72,.49]],.12,0x6c797e);
  low.position.z=-1.72;
  box([.32,.873,-1.64],[2.72,.055,.20],0xa8a48a);
  const frame=0x665b60;
  for(const [x,top] of [[-1.04,1.52],[-.18,2.14],[.7,2.14],[1.58,2.06]])
    box([x,(.9+top)/2,-1.665],[.044,top-.9,.057],frame);
  box([.61,2.13,-1.665],[1.65,.045,.065],frame);
  box([.29,1.48,-1.665],[2.60,.037,.064],frame);
  function pane(poly,color){
    const m=prism(poly,.004,color);m.position.z=-1.68;
  }
  pane([[-1.01,.91],[-.21,.91],[-.21,1.46],[-.38,1.46],[-.46,1.35],[-.60,1.41],[-.71,1.28],[-.84,1.36],[-1.01,1.19]],0xa8a4b3);
  pane([[-.15,1.50],[.68,1.50],[.68,2.10],[.09,2.10],[-.01,1.92],[-.15,1.87]],0xc8bac3);
  pane([[.73,.91],[1.55,.91],[1.55,1.42],[1.37,1.27],[1.23,1.31],[.99,1.02],[.89,1.12]],0xa6a2af);
  pane([[.73,2.10],[1.46,2.10],[1.32,1.93],[1.21,2.01],[1.05,1.82]],0xd8c1c2);
  const impact=[.41,1.72];
  for(const end of [[.06,2.03],[.64,2.04],[.66,1.59],[.28,1.51],[-.12,1.70]]){
    const mid=[(impact[0]+end[0])/2+.021,(impact[1]+end[1])/2-.026];
    line([[...impact,-1.673],[...mid,-1.673],[...end,-1.673]],.006,0xe2dfc6);
    line([[...mid,-1.673],[mid[0]+.064,mid[1]+.078,-1.673]],.0038,0x607c75);
  }
  // One projecting toe, a deep undercut and a fractured crown. Each reveal
  // has its own ridge so the broken concrete catches light across its depth.
  const fracture=[[1.27,0],[1.36,.26],[1.28,.34],[.83,.46],[.71,.61],
    [.79,.76],[.61,1.07],[.74,1.39],[.70,1.46],[.39,1.54],[.21,1.81],
    [.28,2.00],[.16,2.04],[-.27,1.88],[-.50,1.94],[-.82,2.22],
    [-1.02,2.17],[-1.49,2.22],[-1.72,2.19]];
  const rightProfile=[[-1.72,0],...fracture];
  function rightPanel(profile,x,d,color){
    const m=prism(profile.map(([z,y])=>[-z,y]),d,color);m.rotation.y=Math.PI/2;m.position.x=x;return m;
  }
  rightPanel(rightProfile,1.60,.30,0xb6a9af);
  rightPanel([[-1.71,0],[1.23,0],[1.31,.24],[1.22,.31],[.81,.42],[.67,.59],[-1.71,.62]],1.593,.01,0x748587);
  const ridges=fracture.map(([z,y],i)=>{
    const prev=fracture[Math.max(0,i-1)],next=fracture[Math.min(i+1,fracture.length-1)];
    const n=new T.Vector2(next[1]-prev[1],prev[0]-next[0]).normalize();
    return [[1.597,y,z],[1.70+rand()*.08,Math.max(0,y+n.y*.064),z+n.x*.064],[1.903,y,z]];
  });
  for(let i=1;i<ridges.length;i++)for(let k=0;k<2;k++){
    const a=ridges[i-1],b=ridges[i];
    for(const pts of [[a[k],a[k+1],b[k]],[b[k],a[k+1],b[k+1]]]){
      const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pts.flat(),3));g.computeVertexNormals();
      add(g,[0,0,0],[0x87785e,0x9f9179,0xa59781,0xb4a48a][Math.floor(rand()*4)]);
      const [p,q,r]=pts.map(v=>new T.Vector3(...v));
      const area=new T.Triangle(p,q,r).getArea();
      for(let j=0;j<Math.floor(area*260);j++){
        const u=Math.sqrt((j+.5)/Math.max(1,Math.floor(area*260))),v=(j*.618+i*.37)%1;
        const at=p.clone().multiplyScalar(1-u).addScaledVector(q,u*(1-v)).addScaledVector(r,u*v);
        const size=.008+.018*((j*.73+i*.27)%1);
        add(rock,at.toArray(),[0x665e52,0x918777,0xc2b89e,0x786d60][(j+i)%4],[size*.75,size,size*1.35]).rotation.x=i+j;
      }
      if(k===0 && pts[0]===a[0]){
        line([a[0],b[0]].map(([x,y,z])=>[x+.009,y+.004,z+.003]),.009,0xc3b59a);
      }
    }
  }
  for(const [y,z,length,tilt] of [[.53,.76,.33,.045],[1.59,.36,.26,-.035]]){
    line([[1.73,y,z-.10],[1.74,y+.018,z+.08],[1.75,y+tilt,z+length],[1.73,y+tilt-.04,z+length+.065]],.014,0x854f50);
  }
  for(const [y,z] of [[.33,1.05],[1.03,.58],[1.51,.41],[1.81,.12],[2.03,-.71]]){
    line([[1.594,y,z],[1.594,y-.05,z-.07],[1.594,y-.13,z-.08],[1.594,y-.19,z-.15]],.005,0x756e58);
  }
  const boardProfile=[[-1.51,.75],[.42,.75],[.42,1.25],[.35,1.29],[.36,1.43],[.22,1.48],[.20,1.66],[-1.51,1.66]];
  rightPanel(boardProfile,1.548,.05,0x665642);
  rightPanel(boardProfile.map(([z,y])=>[z*.97-.014,.5+(y-.5)*.976]),1.538,.015,0x334c50);
  box([1.503,.746,-.54],[.12,.038,1.99],0x96876a);
  // Chalk haze in broad erased arcs with an incomplete fish in the clean center.
  for(let i=0;i<180;i++){
    const z=-1.46+rand()*1.71,y=.79+rand()*.76;
    if(y>1.42&&z>.09)continue;
    const m=add(rock,[1.535,y,z],[0x355449,0x3f594d,0x455d50,0x324e44][i%4],[.006,.004+rand()**2*.018,.024+rand()**2*.10]);m.rotation.x=.14*Math.sin(z*4)+rand()*.13;
  }
  for(const [y,z,l] of [[.83,-.99,.24],[1.32,-1.27,.16],[.88,-.1,.22],[1.46,-.16,.12]])
    line([[1.531,y,z],[1.531,y+.005,z+l*.4],[1.531,y-.006,z+l]],.0045,0x8a9984);
  const fish=[];for(let i=0;i<=19;i++){const a=i/19*6.05;fish.push([1.52,1.24+.072*Math.sin(a),-.56+.162*Math.cos(a)])}
  line(fish,.007,0xa4b29a);line([[1.52,1.24,-.72],[1.52,1.30,-.82],[1.52,1.17,-.81],[1.52,1.24,-.72]],.006,0x90a492);
  for(let i=0;i<9;i++)box([1.49,.772,-.99+i*.10],[.021,.012,.048],i%3?0x9fa18d:0xceccb0);
  for(let i=0;i<115;i++){const x=-1.68+rand()*3.33,z=front(x)-.17+rand()*.43,s=.009+rand()**3*.09;
    const m=add(rock,[x,.008+s*.15,z],[0x746d54,0x555b45,0xa39473][i%3],[s*1.5,s*.58,s]);m.rotation.set(rand(),rand()*4,rand());}
  // Broad clusters thin into individual leaves, stones and specks.
  for(let i=0;i<380;i++){const x=rand()*3.45-1.73, offset=rand()**2*.39,z=front(x)+offset;
    const size=(.005+rand()*.024)*(1-offset*.95);
    add(rock,[x,-.032-rand()*offset*.43,z],[0x586243,0x858267,0x5d5a45][i%3],[size,size*.6,size*1.4]);}
  const faults=[
    [[-1.57,.27],[-1.18,.18],[-1.02,.26],[-.79,.20],[-.67,.03],[-.46,-.03]],
    [[-.79,.20],[-.75,.38],[-.49,.48],[-.38,.68],[-.22,.72]],
    [[.31,1.15],[.39,.94],[.57,.87],[.62,.61],[.85,.48],[.93,.28],[1.25,.16],[1.55,-.09]],
    [[.93,.28],[.88,.12],[1.04,-.10],[1.01,-.30]]];
  function patch(x,z,rx,rz,y,color,n){
    const outline=Array.from({length:n},(_,i)=>{
      const a=i*2*Math.PI/n,s=.65+rand()*.35;
      return [x+rx*s*Math.cos(a),z+rz*s*Math.sin(a)];
    });
    return horizontal(outline,y,.002,color);
  }
  for(const path of faults){
    for(let i=1;i<path.length;i++){
      const [x,z]=path[i-1],[u,v]=path[i],dx=u-x,dz=v-z,len=Math.hypot(dx,dz);
      const s=.010/len;
      horizontal([[x-dz*s,z+dx*s],[u-dz*s*.7,v+dx*s*.7],[u+dz*s*.8,v-dx*s*.8],[x+dz*s,z-dx*s]],.010,.002,0x504d3f);
      for(let j=0;j<4;j++){
        const t=rand(),offset=(rand()-.5)*.09;
        patch(x+t*dx+offset,z+t*dz-offset,.018+rand()*.048,.012+rand()*.035,.012, j%3?0x918b74:0x796f59,6);
      }
    }
  }
  for(const [cx,cz] of [[1.39,.41],[1.45,-.56],[1.22,.74],[-1.32,.55]]){
    for(let i=0;i<14;i++){
      const s=i<2?.068+rand()*.062:.013+rand()*.035;
      const m=add(rock,[cx+(rand()-.5)*.30,.011+s*.35,cz+(rand()-.5)*.38],
        [0x9c927a,0x857c67,0xaca088,0x746e60][i%4],[s*1.28,s*.56,s*.81]);m.rotation.y=rand()*6;
    }
  }
  for(const [cx,cz,rx,rz] of [[-.40,.95,.35,.115],[1.02,-.88,.26,.14],[-.69,-.37,.18,.09]]){
    const outline=Array.from({length:18},(_,i)=>{
      const a=i*Math.PI/9,r=.71+rand()*.29;
      return [Math.cos(a)*rx*r,Math.sin(a)*rz*r];
    });
    for(const [s,y,color] of [[1.13,.012,0x635d50],[1,.015,0x4e686b]]){
      const p=horizontal(outline.map(([x,z])=>[cx+x*s,cz+z*s]),y,.002,color);
      if(s===1){p.material.roughness=.18;}
    }
    patch(cx-.16*rx,cz-.08*rz,rx*.49,rz*.34,.018,0x899fa0,9);
    patch(cx+.36*rx,cz+.23*rz,rx*.23,rz*.09,.019,0xb8c3ad,7);
  }
  const assets=buildPosedAssets(T,geometry,true,makeSeatedCharacter(T,characterData));
  assets.figure.position.set(-.29,.010,-1.594);
  function settle(node,x,z){
    node.position.set(x,0,z);node.updateMatrixWorld(true);
    node.position.y=.009-new T.Box3().setFromObject(node,true).min.y;
  }
  assets.desk.rotation.y=1.4+T.MathUtils.degToRad(15);settle(assets.desk,-1.23,-.38);
  assets.chair.rotation.set(0,.36,Math.PI/2,'YXZ');settle(assets.chair,.86,-.29);
  const vegetation=buildWindGarden(T,geometry,rand,front,faults);
  return {...assets,vegetation};
}


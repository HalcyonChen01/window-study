function buildWindGarden(T,root,random,front,faults=[]){
  const positions=[],colors=[],weights=[];
  const v=(x,y,z)=>new T.Vector3(x,y,z);
  function triangle(a,b,c,color,w1,w2,w3){
    positions.push(...a.toArray(),...b.toArray(),...c.toArray());
    for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b);
    weights.push(w1,w2,w3);
  }
  const tint=(base,t)=>new T.Color(base).multiplyScalar(t);
  const stem=tint(0x68656d,.85);
  function twig(a,b,w1,w2,width){
    const d=v(width,0,.35*width);
    const l=a.clone().sub(d),r=a.clone().add(d),l2=b.clone().sub(d),r2=b.clone().add(d);
    triangle(l,r,l2,stem,w1,w1,w2);triangle(r,r2,l2,stem,w1,w2,w2);
  }
  function leaf(base,tip,width,weight,endWeight,palette){
    const axis=tip.clone().sub(base),across=v(axis.y+.22*axis.z,-axis.x,.35*axis.length()).normalize().multiplyScalar(width);
    const mid=base.clone().lerp(tip,.44),ridge=mid.clone();ridge.z+=width*.30;
    const l=mid.clone().sub(across),r=mid.clone().add(across);
    const a=tint(palette,.75+random()*.17),b=tint(palette,1.04+random()*.15),w=weight*.55+endWeight*.45;
    triangle(base,l,ridge,a,weight,w,w);triangle(l,tip,ridge,a,w,endWeight,w);
    triangle(base,ridge,r,b,weight,w,w);triangle(ridge,tip,r,b,w,endWeight,w);
  }
  const greens=[0x3e5058,0x556567,0x848888,0x67777a,0x9c9894];
  for(let i=0;i<34;i++){
    const x=i<12?-.18+random()*.36:.65+random()*.83;
    const y=2.14, len=.22+random()**1.3*1.01,phase=random()*6.28;
    let prev=v(x,y,-1.60);
    const steps=Math.ceil(len/.066);
    for(let j=1;j<=steps;j++){
      const t=j/steps,p=v(x+Math.sin(phase+4*t)*.063*t,y-len*t,-1.61+.13*t);
      twig(prev,p,(j-1)/steps,t,.006*(1-.5*t));
      const k=j%2?1:-1,end=p.clone().add(v(k*(.044+random()*.054),-.047-random()*.052,.021+random()*.034));
      leaf(p,end,.021+random()*.024,t*.85,t,greens[(i+j)%5]);prev=p;
    }
  }
  for(let i=0;i<88;i++){
    const x=random()*3.40-1.70,z=i<60?front(x)-.27+random()*.36:-1.58+random()*.30;
    if((Math.abs(x+.29)<.52&&z<0)||z>1.85)continue;
    const scale=.10+random()**1.5*.33;
    for(let j=0;j<5;j++){
      const a=random()*6.28,dir=v(Math.cos(a),0,Math.sin(a)),side=v(-dir.z,0,dir.x);
      const at=t=>v(x,.018+scale*(1.6*t-1.15*t*t),z).addScaledVector(dir,scale*t);
      let prev=at(0);
      for(let k=1;k<=7;k++){
        const t=k/8,p=at(t);twig(prev,p,.32*(k-1)/8,.32*t,.0028);prev=p;
        for(const sign of [-1,1]){
          const tip=at(Math.min(1,t+.13)).addScaledVector(side,sign*scale*.25*(1-t*.74));
          leaf(p,tip,scale*.038,.32*t,.41*t,greens[(i+j+k)%5]);
        }
      }
    }
  }
  for(const path of faults)for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],t=.12+random()*.74;
    const origin=v(a[0]+(b[0]-a[0])*t,.016,a[1]+(b[1]-a[1])*t);
    for(let j=0;j<7;j++){
      const angle=random()*Math.PI*2,h=.041+random()**1.4*.13,reach=h*(.32+random()*.48);
      const tip=origin.clone().add(v(Math.cos(angle)*reach,h,Math.sin(angle)*reach));
      leaf(origin,tip,.005+random()*.007,0,.4+random()*.34,greens[(i+j)%5]);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setAttribute('bend',new T.Float32BufferAttribute(weights,1));
  geo.computeVertexNormals();
  const time={value:0},material=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.91});
  material.onBeforeCompile=shader=>{
    shader.uniforms.windTime=time;
    shader.vertexShader='uniform float windTime; attribute float bend;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float phase=windTime*1.65+position.x*2.3+position.z*2.1;
      float sway=(sin(phase)+.35*sin(phase*1.73+position.y*2.6))*bend*bend;
      transformed.x+=.066*sway;
      transformed.z+=.042*sway;
      transformed.y+=.008*sway;
    `);
  };
  const vegetation=new T.Mesh(geo,material);
  vegetation.userData.liveFoliage=true;
  vegetation.userData.wind=time;
  root.add(vegetation);
  return vegetation;
}

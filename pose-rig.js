'use strict';
// The girl's skeleton, shared by pose-editor.html and the classroom scene.
// A key is an IK pose (hips, trunk, head, hand and foot targets). Between
// keys the skeleton is interpolated, never the mesh: IK keys interpolate
// their targets along smooth curves and re-solve, and segments touching the
// seated hug slerp every joint. Linear mesh blending folded limbs whose
// bones turn far between two keys.
function createPoseRig(T,rig,data){
  const V=(x,y,z)=>new T.Vector3(x,y,z);
  const unpack=(s,Type)=>{const b=Uint8Array.from(atob(s),c=>c.charCodeAt(0));return new Type(b.buffer);};
  const SIDES=[['Left',1],['Right',-1]];
  const root=new T.Object3D();root.scale.setScalar(rig.scale);
  const nodes=rig.nodes.map(n=>{const o=new T.Object3D();o.position.fromArray(n.p);o.quaternion.fromArray(n.q);o.scale.fromArray(n.s);return o;});
  rig.nodes.forEach((n,i)=>(n.parent<0?root:nodes[n.parent]).add(nodes[i]));
  const indexOf=name=>rig.nodes.findIndex(n=>n.name===name);
  const named={};rig.nodes.forEach((n,i)=>{if(!(n.name in named))named[n.name]=nodes[i];});
  const bone=name=>named[name];
  const seatedQ=nodes.map(n=>n.quaternion.clone());
  const bindQ={};for(const id in rig.bind)bindQ[id]=new T.Quaternion().fromArray(rig.bind[id]);
  const palmLocal={Left:V(...rig.palm.Left),Right:V(...rig.palm.Right)};
  function setRoot(R){root.position.set(rig.offset[0]+R[0],rig.offset[1]+R[1],rig.offset[2]+R[2]);root.updateMatrixWorld(true);}
  setRoot([0,0,0]);
  const joints=rig.joints.map(i=>nodes[i]);
  const invSeated=joints.map(n=>n.matrixWorld.clone().invert());
  const wp=n=>n.getWorldPosition(V());
  const wq=n=>n.getWorldQuaternion(new T.Quaternion());
  const seatedFoot={},seatedHand={},seatedAnkle={};
  for(const [s] of SIDES){seatedFoot[s]=wq(bone(s+'Foot'));seatedHand[s]=wp(bone(s+'Hand')).toArray();seatedAnkle[s]=wp(bone(s+'Foot')).toArray();}
  function setWorldQ(n,q){n.quaternion.copy(wq(n.parent).invert().multiply(q));n.updateMatrixWorld(true);}
  function aim(n,c,dir){
    const from=wp(c).sub(wp(n)).normalize();
    setWorldQ(n,wq(n).premultiply(new T.Quaternion().setFromUnitVectors(from,dir.clone().normalize())));
  }
  // Two-bone IK: bend direction is the pole projected off the target line.
  function solveLimb(a,b,c,target,pole){
    const r=wp(a),l1=r.distanceTo(wp(b)),l2=wp(b).distanceTo(wp(c));
    const line=target.clone().sub(r),d=T.MathUtils.clamp(line.length(),Math.abs(l1-l2)+1e-6,l1+l2-1e-6);
    line.normalize();
    const along=(l1*l1-l2*l2+d*d)/(2*d);
    const out=pole.clone().addScaledVector(line,-line.dot(pole));
    if(out.lengthSq()<1e-8)out.set(0,1,0);out.normalize();
    const bend=line.clone().multiplyScalar(along).addScaledVector(out,Math.sqrt(Math.max(0,l1*l1-along*along)));
    aim(a,b,bend.clone());aim(b,c,line.multiplyScalar(d).sub(bend));
  }
  function orientHand(side,fingers,palm){
    const h=bone(side+'Hand');aim(h,bone(side+'HandMiddle1'),fingers);
    if(!palm)return;
    const axis=wp(bone(side+'HandMiddle1')).sub(wp(h)).normalize(),q=wq(h);
    const now=palmLocal[side].clone().applyQuaternion(q),want=palm.clone().normalize();
    now.addScaledVector(axis,-now.dot(axis)).normalize();want.addScaledVector(axis,-want.dot(axis)).normalize();
    const angle=Math.atan2(now.clone().cross(want).dot(axis),now.dot(want));
    setWorldQ(h,q.premultiply(new T.Quaternion().setFromAxisAngle(axis,angle)));
  }
  const zero3=()=>[0,0,0];
  function turnWorld(n,axis,angle){if(angle)setWorldQ(n,wq(n).premultiply(new T.Quaternion().setFromAxisAngle(axis.clone().normalize(),angle)));}
  const kneeDefault=(key,sign)=>V((.012+key.splay)*sign,.55,.85).normalize().toArray();
  let sampledHeadYaw=0;
  // Pose the skeleton for one key. handWorld, when given, replaces the
  // hand orientation from the key's palm mode and wrist rotations.
  function solve(key,handWorld){
    sampledHeadYaw=key.headYaw||0;
    if(key.jointPose&&key.jointPose.signature===poseSig(key)){
      nodes.forEach((n,i)=>n.quaternion.fromArray(key.jointPose.locals[i]));
      setRoot(key.R);return;
    }
    nodes.forEach((n,i)=>n.quaternion.copy(seatedQ[i]));
    if(key.base==='seated'){
      setRoot([0,0,0]);turnWorld(bone('Head'),V(0,1,0),sampledHeadYaw);return;
    }
    setRoot(key.R);
    aim(bone('Spine'),bone('Spine1'),V(key.side,1,key.lean));
    aim(bone('Spine1'),bone('Spine2'),V(key.side,1,key.lean));
    aim(bone('Spine2'),bone('Neck'),V(key.side*.85,1,key.lean*.85));
    aim(bone('Head'),bone('HeadTop_End'),V(key.headTilt,1,key.headPitch));
    turnWorld(bone('Head'),V(0,1,0),sampledHeadYaw);
    for(const [s,sign] of SIDES){
      // A dragged knee stores its own bend direction; otherwise the splay slider.
      const kp=key.kneePole&&key.kneePole[s];
      solveLimb(bone(s+'UpLeg'),bone(s+'Leg'),bone(s+'Foot'),V(...key.feet[s]),V(...(kp||kneeDefault(key,sign))));
      setWorldQ(bone(s+'Foot'),key.footWorld?.[s]?new T.Quaternion().fromArray(key.footWorld[s]):seatedFoot[s]);
      const [toeUp,toeOut,roll]=(key.footRot&&key.footRot[s])||zero3();
      const foot=bone(s+'Foot');
      turnWorld(foot,V(0,0,1),roll*sign);turnWorld(foot,V(1,0,0),-toeUp);turnWorld(foot,V(0,1,0),toeOut*sign);
      for(const part of ['Arm','ForeArm','Hand']){const id=indexOf(s+part);nodes[id].quaternion.copy(bindQ[id]);}
      nodes.forEach(n=>n.updateMatrixWorld(true));
      const hand=key.hands[s];
      solveLimb(bone(s+'Arm'),bone(s+'ForeArm'),bone(s+'Hand'),V(...hand.p),V(...hand.pole));
      if(handWorld){setWorldQ(bone(s+'Hand'),handWorld[s]);continue;}
      const fore=wp(bone(s+'Hand')).sub(wp(bone(s+'ForeArm'))).normalize();
      if(hand.q)setWorldQ(bone(s+'Hand'),new T.Quaternion().fromArray(hand.q));
      else if(hand.mode==='flat')orientHand(s,V(.05*sign,-.18,.98),V(0,-1,0));
      else if(hand.mode==='up')orientHand(s,V(-.02*sign,.10,.99),V(-.15*sign,1,0));
      else if(hand.mode==='down')orientHand(s,fore,V(0,-1,0));
      else if(hand.mode==='in')orientHand(s,fore,V(-sign,0,.15));
      else orientHand(s,fore,null);
      const [bend,sideways,twist]=hand.rot||zero3();
      if(bend||sideways||twist){
        const h=bone(s+'Hand'),along=wp(bone(s+'HandMiddle1')).sub(wp(h)).normalize();
        const palm=palmLocal[s].clone().applyQuaternion(wq(h)).normalize(),across=along.clone().cross(palm).normalize();
        turnWorld(h,fore,twist*sign);turnWorld(h,across,-bend*sign);turnWorld(h,palm,sideways*sign);
      }
    }
    root.updateMatrixWorld(true);
  }
  // Per-key solved state, refreshed when the key's pose fields change.
  const cache=new WeakMap();
  const poseSig=key=>JSON.stringify(key,(k,v)=>['t','name','flow','contact','planeEvent','eventOffset','jointPose'].includes(k)?undefined:v);
  function solved(key){
    const sig=poseSig(key),hit=cache.get(key);if(hit&&hit.sig===sig)return hit;
    solve(key);
    const out={sig,R:key.base==='seated'?[0,0,0]:key.R.slice(),locals:nodes.map(n=>n.quaternion.clone()),
      hands:Object.fromEntries(SIDES.map(([s])=>[s,wq(bone(s+'Hand'))]))};
    cache.set(key,out);return out;
  }
  // Every continuous field of an IK key, flattened for curve interpolation.
  function flatten(k){
    const out=[...k.R,k.lean,k.side,k.headPitch,k.headTilt,k.headYaw||0,k.splay];
    for(const [s,sign] of SIDES){
      const h=k.hands[s];
      out.push(...h.p,...h.pole,...k.feet[s],...((k.footRot&&k.footRot[s])||zero3()),
        ...((k.kneePole&&k.kneePole[s])?V(...k.kneePole[s]).normalize().toArray():kneeDefault(k,sign)));
    }
    return out;
  }
  function unflatten(a){
    let i=0;const take=n=>a.slice(i,i+=n);
    const k={base:'ik',R:take(3),lean:a[i++],side:a[i++],headPitch:a[i++],headTilt:a[i++],headYaw:a[i++],splay:a[i++],hands:{},feet:{},footRot:{},kneePole:{}};
    for(const [s] of SIDES){k.hands[s]={mode:'follow',p:take(3),pole:take(3)};k.feet[s]=take(3);k.footRot[s]=take(3);k.kneePole[s]=take(3);}
    return k;
  }
  const isIK=k=>k&&k.base!=='seated'&&!k.jointPose;
  // Fraction along a segment: passes through flowing keys, settles into
  // and out of the others.
  function ease(a,b,u){return a&&b?u:a?u*(2-u):b?u*u:u*u*(3-2*u);}
  // Place the skeleton at time t of a sorted key list.
  function sample(keys,t){
    if(!keys.length){solve({base:'seated'});return;}
    if(t<=keys[0].t||keys.length===1)return pose(keys[0]);
    if(t>=keys[keys.length-1].t)return pose(keys[keys.length-1]);
    let i=0;while(keys[i+1].t<=t)i++;
    const A=keys[i],B=keys[i+1],dt=B.t-A.t,u=(t-A.t)/dt;
    const s=ease(!!A.flow,!!B.flow,u);
    if(isIK(A)&&isIK(B)){
      // Cubic Hermite through the keys; a flowing key gets a Catmull-Rom
      // tangent from its neighbours, any other key a zero velocity.
      const pA=flatten(A),pB=flatten(B),P=keys[i-1],N=keys[i+2];
      // Tangents are limited per value (monotone, Fritsch-Carlson style):
      // a value that peaks at a key stops there, and none overshoots the
      // keys around it, so hips never bob between two equal heights.
      const tan=(key,prev,next)=>{
        if(!key.flow)return null;
        const x=flatten(key),a=isIK(prev)?flatten(prev):x,b=isIK(next)?flatten(next):x;
        const d0=prev?key.t-prev.t:0,d1=next?next.t-key.t:0;
        if(d0+d1<1e-6)return null;
        return x.map((v,j)=>{
          const s0=d0>1e-6?(v-a[j])/d0:0,s1=d1>1e-6?(b[j]-v)/d1:0;
          if(s0*s1<=0)return 0;
          const m=(b[j]-a[j])/(d0+d1),lim=3*Math.min(Math.abs(s0),Math.abs(s1));
          return Math.sign(m)*Math.min(Math.abs(m),lim);
        });
      };
      const mA=tan(A,P,B),mB=tan(B,A,N);
      const u2=u*u,u3=u2*u,h00=2*u3-3*u2+1,h10=u3-2*u2+u,h01=-2*u3+3*u2,h11=u3-u2;
      const mixed=pA.map((x,j)=>h00*x+h01*pB[j]+h10*dt*(mA?mA[j]:0)+h11*dt*(mB?mB[j]:0));
      const qa=solved(A).hands,qb=solved(B).hands;
      const handWorld=Object.fromEntries(SIDES.map(([sd])=>[sd,qa[sd].clone().slerp(qb[sd],s)]));
      solve(unflatten(mixed),handWorld);
      return;
    }
    const a=solved(A),b=solved(B);
    nodes.forEach((n,j)=>n.quaternion.copy(a.locals[j]).slerp(b.locals[j],s));
    setRoot(a.R.map((x,j)=>x+(b.R[j]-x)*s));
    sampledHeadYaw=(A.headYaw||0)*(1-s)+(B.headYaw||0)*s;
  }
  function pose(key){const st=solved(key);nodes.forEach((n,j)=>n.quaternion.copy(st.locals[j]));setRoot(st.R);sampledHeadYaw=key.headYaw||0;}
  // Linear blend skinning relative to the seated pose, in scene units.
  const rest=unpack(data.position,Float32Array).slice();
  const skinJ=unpack(rig.skinJoints,Uint16Array),skinW=unpack(rig.skinWeights,Float32Array);
  function skin(out){
    root.updateMatrixWorld(true);
    const M=joints.map((n,k)=>new T.Matrix4().multiplyMatrices(n.matrixWorld,invSeated[k]).elements);
    for(let i=0,n=rest.length/3;i<n;i++){
      const x=rest[3*i],y=rest[3*i+1],z=rest[3*i+2];let ox=0,oy=0,oz=0;
      for(let k=0;k<4;k++){const w=skinW[4*i+k];if(!w)continue;const e=M[skinJ[4*i+k]];
        ox+=w*(e[0]*x+e[4]*y+e[8]*z+e[12]);oy+=w*(e[1]*x+e[5]*y+e[9]*z+e[13]);oz+=w*(e[2]*x+e[6]*y+e[10]*z+e[14]);}
      out[3*i]=ox;out[3*i+1]=oy;out[3*i+2]=oz;
    }
    return out;
  }
  const pivots=()=>['Spine2','Neck','Head'].map(n=>wp(bone(n)));
  const tip=()=>wp(bone('RightHandIndex3'));
  function capture(){
    const direction=(a,b)=>wp(bone(b)).sub(wp(bone(a))).normalize();
    const spine=direction('Spine','Spine1'),head=direction('Head','HeadTop_End').applyAxisAngle(V(0,1,0),-sampledHeadYaw);
    const key={base:'ik',R:root.position.toArray().map((x,i)=>x-rig.offset[i]),
      lean:spine.z/Math.max(.01,spine.y),side:spine.x/Math.max(.01,spine.y),
      headPitch:head.z/Math.max(.01,head.y),headTilt:head.x/Math.max(.01,head.y),headYaw:sampledHeadYaw,
      splay:0,hands:{},feet:{},footRot:{},footWorld:{},kneePole:{}};
    for(const [s] of SIDES){
      const hip=wp(bone(s+'UpLeg')),ankle=wp(bone(s+'Foot')),knee=wp(bone(s+'Leg'));
      const line=ankle.clone().sub(hip).normalize(),pole=knee.clone().sub(hip);
      pole.addScaledVector(line,-pole.dot(line));
      key.feet[s]=ankle.toArray();key.kneePole[s]=pole.normalize().toArray();
      key.footWorld[s]=wq(bone(s+'Foot')).toArray();key.footRot[s]=zero3();
      const shoulder=wp(bone(s+'Arm')),wrist=wp(bone(s+'Hand')),elbow=wp(bone(s+'ForeArm'));
      const armLine=wrist.clone().sub(shoulder).normalize(),armPole=elbow.sub(shoulder);
      armPole.addScaledVector(armLine,-armPole.dot(armLine));
      key.hands[s]={p:wrist.toArray(),pole:armPole.normalize().toArray(),mode:'follow',
        rot:zero3(),q:wq(bone(s+'Hand')).toArray()};
    }
    // Retain the exact sampled bone rotations, including seated transitions.
    // Changing a pose control then re-solves its captured IK targets.
    key.jointPose={signature:poseSig(key),locals:nodes.map(n=>n.quaternion.toArray())};
    return key;
  }
  return {SIDES,bone,wp,wq,solve,pose,sample,skin,rest,pivots,tip,seatedHand,seatedAnkle,capture};
}

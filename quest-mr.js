(() => {
  const button = document.querySelector('#enter-mr');
  const status = document.querySelector('#status');
  if (!navigator.xr) return;
  navigator.xr.isSessionSupported('immersive-ar').then(ok => {
    button.hidden = !ok;
    if (ok) status.textContent = 'MR v14 · 指向地面捏一下放置 · 双手捏合缩放';
    if (ok) setTimeout(warmUp,1200);
  }).catch(() => {});

  const xr = renderer.xr;
  const eye = new T.PerspectiveCamera(70, 1, .035, 20);
  const up = new T.Vector3(0, 1, 0);
  const seat = figure.position;
  const placementRotation = new T.Quaternion();
  const placementOrigin = new T.Vector3();
  const hands = new Map();
  const helpers = new Set();
  let roomScale = .70;
  let scaling = null;
  const pivot = new T.Vector3(seat.x,0,seat.z+.8);
  const shift = pivot.clone().multiplyScalar(1-roomScale);
  const scaleMatrix = new T.Matrix4().makeScale(roomScale,roomScale,roomScale).setPosition(shift);
  const reveal = {value:1};

  let phase = 'placing', phaseStart = 0;

  // Fade the composed room as one layer, including alpha used by Quest passthrough.
  const fade = new T.Mesh(new T.PlaneGeometry(2,2), new T.ShaderMaterial({
    uniforms:{amount:reveal}, transparent:true, depthTest:false, depthWrite:false,
    blending:T.CustomBlending, blendSrc:T.ZeroFactor, blendDst:T.SrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor, blendDstAlpha:T.SrcAlphaFactor,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform float amount; void main(){gl_FragColor=vec4(0.,0.,0.,amount);}'
  }));
  fade.frustumCulled=false; fade.renderOrder=900; fade.visible=false; scene.add(fade);
  // Arrival: the visitor's own room is there from the first frame, and the motes
  // the page broke into drift back together in it as the classroom outline.
  const ARRIVE = 1800;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let arriveStart = 0;
  const savedBackground = scene.background;
  const savedAlpha = renderer.getClearAlpha();
  let session, base, placedSpace, lastTime = 0, locked = false;
  let candidate = false, active = null;

  // Short hints stand by the room and fade; nothing is fixed to the view.
  let hintText = '', hintUntil = 0, drawnHint = null;
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 1024; labelCanvas.height = 192;
  const labelTexture = new T.CanvasTexture(labelCanvas);
  const label = new T.Mesh(new T.PlaneGeometry(.64, .12),
    new T.MeshBasicMaterial({map:labelTexture, transparent:true, depthTest:false, depthWrite:false}));
  label.renderOrder = 1100; label.visible = false; scene.add(label);

  // The plane she is about to be thrown, resting on the visitor's palm.
  const handPlane = paperPlane.model.clone();
  handPlane.children.forEach(glow => { glow.visible = false; });
  handPlane.visible = false; handPlane.frustumCulled = false; scene.add(handPlane);
  let carry = null;
  // A soft bead marks where a pinch will let a goldfish go.
  const beads = new Map();
  const beadGeometry = new T.SphereGeometry(1,20,14);
  const beadMaterial = new T.MeshBasicMaterial({color:0xffc58a, transparent:true, opacity:.7, depthWrite:false});
  const beadGroup = new T.Group(); scene.add(beadGroup);

  // Headsets draw plain lines one pixel wide, so everything used for aiming is
  // real geometry: a floor frame, an arc from the hand and a landing ring.
  const aimMaterial = (color,opacity) => new T.MeshBasicMaterial({color, opacity, transparent:true,
    depthTest:false, depthWrite:false, side:T.DoubleSide});
  const frameShape = new T.Shape([[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y]) => new T.Vector2(x,y)));
  frameShape.holes.push(new T.Path([[-.965,-.965],[-.965,.965],[.965,.965],[.965,-.965]].map(([x,y]) => new T.Vector2(x,y))));
  // A small pointer on the open side shows which way the room faces.
  const frontShape = new T.Shape([[-.11,-1.05],[.11,-1.05],[0,-1.19]].map(([x,y]) => new T.Vector2(x,y)));
  const footprint = new T.Mesh(new T.ShapeGeometry([frameShape,frontShape]).rotateX(-Math.PI/2).translate(0,.012,0),
    aimMaterial(0xffd599,.85));
  footprint.visible = false; scene.add(footprint);
  const ARC = 28;
  const beam = new T.Group(), arc = new T.InstancedMesh(new T.CylinderGeometry(1,1,1,8,1,true),aimMaterial(0xffd599,.95),ARC);
  const ring = new T.Mesh(new T.RingGeometry(.085,.115,40).rotateX(-Math.PI/2),aimMaterial(0xffe9c8,1));
  const core = new T.Mesh(new T.CircleGeometry(.03,24).rotateX(-Math.PI/2),aimMaterial(0xffe9c8,1));
  arc.instanceMatrix.setUsage(T.DynamicDrawUsage); arc.frustumCulled = false;
  arc.renderOrder = ring.renderOrder = core.renderOrder = 1000;
  beam.add(arc,ring,core); beam.visible = false; scene.add(beam);

  // A sparse sample of the existing surface splats retains the authored silhouette.
  const centers=cloud.geometry.getAttribute('center'), colors=cloud.geometry.getAttribute('tint');
  const count=Math.ceil(centers.count/29);
  const positions=new Float32Array(count*3), tints=new Float32Array(count*3);
  for(let i=0;i<count;i++) {
    const source=Math.min(i*29,centers.count-1);
    positions.set([centers.getX(source),centers.getY(source),centers.getZ(source)],i*3);
    tints.set([colors.getX(source),colors.getY(source),colors.getZ(source)],i*3);
  }
  const particleGeometry=new T.BufferGeometry();
  particleGeometry.setAttribute('position',new T.BufferAttribute(positions,3));
  particleGeometry.setAttribute('color',new T.BufferAttribute(tints,3));
  const particleMaterial=new T.ShaderMaterial({
    uniforms:{time:{value:0},gather:{value:0},scatter:{value:0},alpha:{value:.72}},
    vertexShader:`uniform float time,gather,scatter;attribute vec3 color;varying vec3 tint;
    void main(){
      tint=color;
      float seed=dot(position,vec3(17.13,41.7,93.1));
      vec3 jitter=vec3(sin(seed+time*.5),cos(seed*1.3+time*.4),sin(seed*.7+time*.6));
      vec3 p=position+jitter*.035*(1.-gather);
      // Each mote sets off at its own moment and curls in from around the visitor.
      float own=fract(sin(seed)*43758.5453), far=clamp(scatter*1.5-own*.5,0.,1.);
      far=far*far*(3.-2.*far);
      float turn=own*6.2832+far*1.6;
      p+=vec3(cos(turn)*(1.2+own*2.2),.3+fract(own*7.3)*1.7,sin(turn)*(1.2+own*2.2))*far;
      vec4 view=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*view;
      gl_PointSize=clamp(8./max(.5,-view.z),1.5,5.);
    }`,
    fragmentShader:`uniform float alpha;varying vec3 tint;
    void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;
    gl_FragColor=vec4(max(tint,vec3(.08))*(1.15+.5*(1.-d)),alpha*(1.-smoothstep(.4,1.,d)));
    #include <colorspace_fragment>
    }`,
    transparent:true,depthWrite:false,depthTest:true
  });
  const particles=new T.Points(particleGeometry,particleMaterial);
  particles.frustumCulled=false;particles.renderOrder=925;particles.visible=false;scene.add(particles);
  // Render in the same stereo frame, after the room and its preview opacity pass.
  const handOverlay = new T.Group();
  handOverlay.renderOrder=2000;
  scene.add(handOverlay);
  // Virtual hands: a skinned mesh whose bones are the headset's own joints.
  const handMaterial = new T.ShaderMaterial({
    uniforms:{amount:{value:1}}, transparent:true, depthTest:true, depthWrite:true,
    vertexShader:`attribute float cuff;varying float vCuff;varying vec3 vNormalView,vToEye;
    #include <common>
    #include <skinning_pars_vertex>
    void main(){
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      vec4 view=modelViewMatrix*vec4(transformed,1.);
      vCuff=cuff; vNormalView=normalMatrix*objectNormal; vToEye=-view.xyz;
      gl_Position=projectionMatrix*view;
    }`,
    fragmentShader:`uniform float amount;varying float vCuff;varying vec3 vNormalView,vToEye;
    void main(){
      vec3 n=normalize(vNormalView);
      float facing=clamp(dot(n,normalize(vToEye)),0.,1.), top=n.y*.5+.5;
      vec3 c=mix(vec3(.46,.49,.55),vec3(.80,.80,.80),top*.65+facing*.35);
      c=mix(c,vec3(1.,.91,.78),pow(1.-facing,2.5)*.75);
      float a=vCuff*amount; if(a<.01)discard;
      gl_FragColor=vec4(c,a);
    }`});
  function jointPose(frame, joint, space) {
    return joint && (frame.getJointPose(joint,space) || frame.getPose(joint,space));
  }
  const handMeshes = {};
  function handMesh(side) {
    if (handMeshes[side]) return handMeshes[side];
    const data = HAND_MODELS[side];
    const bytes = text => Uint8Array.from(atob(text),c => c.charCodeAt(0)).buffer;
    const geometry = new T.BufferGeometry(), place = new Float32Array(bytes(data.position));
    const inverse = new Float32Array(bytes(data.inverse));
    const inverses = data.joints.map((_,i) => new T.Matrix4().fromArray(inverse,i*16));
    geometry.setAttribute('position',new T.BufferAttribute(place,3));
    geometry.setAttribute('normal',new T.BufferAttribute(new Int8Array(bytes(data.normal)),4,true));
    geometry.setAttribute('skinIndex',new T.BufferAttribute(new Uint8Array(bytes(data.skinIndex)),4));
    geometry.setAttribute('skinWeight',new T.BufferAttribute(new Uint8Array(bytes(data.skinWeight)),4,true));
    geometry.setIndex(new T.BufferAttribute(new Uint16Array(bytes(data.index)),1));
    // Let the mesh fade out behind the wrist instead of ending in a cut.
    const wrist = inverses[data.joints.indexOf('wrist')], cuff = new Float32Array(place.length/3), p = new T.Vector3();
    for (let i=0;i<cuff.length;i++) cuff[i] = 1-T.MathUtils.smoothstep(p.fromArray(place,i*3).applyMatrix4(wrist).z,-.012,.02);
    geometry.setAttribute('cuff',new T.BufferAttribute(cuff,1));
    const bones = data.joints.map(name => { const bone = new T.Bone(); bone.name = name; return bone; });
    const mesh = new T.SkinnedMesh(geometry,handMaterial);
    mesh.bind(new T.Skeleton(bones,inverses),new T.Matrix4());
    mesh.frustumCulled = false; mesh.renderOrder = 2000; mesh.visible = false;
    handOverlay.add(mesh);
    return handMeshes[side] = {mesh,bones,seen:-1e9};
  }
  const one = new T.Vector3(1,1,1);
  function drawHands(frame,sources,now=0) {
    for (const source of sources) {
      const hand = handMesh(source.handedness === 'left' ? 'left' : 'right');
      const poses = hand.bones.map(bone => jointPose(frame,source.hand.get(bone.name),xr.getReferenceSpace()));
      if (!poses.every(Boolean)) continue;
      poses.forEach((pose,i) => hand.bones[i].matrixWorld.compose(
        part.position.copy(pose.transform.position),part.quaternion.copy(pose.transform.orientation),one));
      hand.seen = now;
    }
    // Hold the last pose through a short tracking gap instead of blinking.
    for (const hand of Object.values(handMeshes)) hand.mesh.visible = !!frame && now-hand.seen < 180;
  }
  const part = new T.Object3D();

  // Gameplay runs in authored coordinates. Apply the anchored scale only for drawing,
  // so newly spawned fish, their light sources and animated meshes share it.
  const savedMatrices = new WeakMap();
  function renderRoom() {
    // Sun and sky only have a direction, which the room scale must not bend.
    const nodes = scene.children.filter(n=>!n.isDirectionalLight && !n.isHemisphereLight &&
      (!helpers.has(n) || n===particles || n===footprint));
    roomView.inverse.value.copy(scaleMatrix).invert();
    for (const node of nodes) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      let saved=savedMatrices.get(node);
      if (!saved) { saved={matrix:new T.Matrix4()}; savedMatrices.set(node,saved); }
      saved.matrix.copy(node.matrix); saved.auto=node.matrixAutoUpdate; saved.visible=node.visible;
      node.matrixAutoUpdate=false;
      node.matrix.premultiply(scaleMatrix); node.matrixWorldNeedsUpdate=true;
      // Keep lamp reach and brightness the same relative to the scaled room.
      if (node.isPointLight) {
        saved.intensity=node.intensity; saved.distance=node.distance;
        node.intensity*=roomScale*roomScale; node.distance*=roomScale;
      }
      if (phase==='placing' && node!==particles && node!==footprint) node.visible=false;
    }
    fade.visible=candidate && reveal.value<1;
    try { renderer.render(scene,eye); }
    finally {
      fade.visible=false; roomView.inverse.value.identity();
      for (const node of nodes) {
        const saved=savedMatrices.get(node);
        node.matrix.copy(saved.matrix); node.matrixAutoUpdate=saved.auto; node.visible=saved.visible;
        if (node.isPointLight) { node.intensity=saved.intensity; node.distance=saved.distance; }
        node.updateMatrixWorld(true);
      }
    }
  }

  for (const node of [label,handPlane,beadGroup,footprint,beam,particles,handOverlay,fade]) helpers.add(node);
  footprint.renderOrder=950;
  function hint(text, now, seconds = 4) { hintText = text; hintUntil = now + seconds*1000; }
  function drawHint(now, viewer) {
    const left = (hintUntil-now)/1000;
    label.visible = left > 0 && !!hintText;
    if (!label.visible) return;
    label.material.opacity = Math.min(1,left/.6);
    if (hintText !== drawnHint) {
      drawnHint = hintText; status.textContent = hintText.replace('\n',' · ');
      const ctx = labelCanvas.getContext('2d'), lines = hintText.split('\n');
      ctx.clearRect(0,0,1024,192);
      ctx.fillStyle = '#ffe4ba'; ctx.strokeStyle = 'rgba(23,33,30,.85)'; ctx.lineWidth = 9; ctx.lineJoin = 'round';
      ctx.font = '50px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lines.forEach((line,i) => { const y = 96+(i-(lines.length-1)/2)*72;
        ctx.strokeText(line,512,y,1000); ctx.fillText(line,512,y,1000); });
      labelTexture.needsUpdate = true;
    }
    // Above the footprint while placing, above the room afterwards.
    if (phase === 'placing' || phase === 'clearing') label.position.set(pivot.x,.55,pivot.z);
    else label.position.set(pivot.x,Math.min(2.25*roomScale+.12,1.85),pivot.z-.8*roomScale);
    label.lookAt(viewer.transform.position.x,viewer.transform.position.y,viewer.transform.position.z);
  }

  // Quest reports pinches itself through select events; the joint distance
  // covers the moments when one of the two signals is missing.
  const selecting = new Set();
  const selectSeen = new Set();
  const onSelectStart = event => { selecting.add(event.inputSource); selectSeen.add(event.inputSource.handedness); };
  const onSelectEnd = event => selecting.delete(event.inputSource);
  const LOST = 280;

  function handState(source, frame, space, now) {
    let state = hands.get(source);
    if (!state) { state = {down:false, armed:false, action:null, seen:now, palmSince:0, quietUntil:0}; hands.set(source,state); }
    const wasDown = state.down;
    let point, pinch, wantDown, wantUp, palm = null;
    if (source.hand) {
      const at = name => { const pose = jointPose(frame,source.hand.get(name),space);
        return pose && new T.Vector3().copy(pose.transform.position); };
      const index = at('index-finger-tip'), thumb = at('thumb-tip');
      if (index && thumb) {
        const distance = index.distanceTo(thumb);
        point = index; pinch = index.clone().lerp(thumb,.5);
        // A resting hand often has thumb and finger close together. Once the
        // headset has reported a pinch for this hand, only its word counts.
        const told = selectSeen.has(source.handedness);
        wantDown = selecting.has(source) || (!told && distance < .015);
        wantUp = !selecting.has(source) && (told || distance > .032);
        state.closed = distance < (state.closed ? .035 : .022);
      }
      const wrist = at('wrist'), a = at('index-finger-phalanx-proximal'), b = at('pinky-finger-phalanx-proximal');
      const middle = at('middle-finger-phalanx-proximal'), tip = at('middle-finger-tip');
      if (wrist && a && b && middle && tip) {
        const facing = a.clone().sub(wrist).cross(b.clone().sub(wrist)).normalize();
        if (source.handedness === 'left') facing.negate();
        const open = tip.distanceTo(wrist) > middle.distanceTo(wrist)*1.35;
        palm = {center:wrist.clone().lerp(middle,.62), facing, forward:middle.clone().sub(wrist).normalize(),
          up:facing.y > .6 && open, level:facing.y > .35, grab:false};
      }
    } else {
      // Controllers: trigger pinches, the grip button holds the plane.
      const pose = frame.getPose(source.gripSpace || source.targetRaySpace, space);
      const aim = frame.getPose(source.targetRaySpace, space);
      if (pose && aim) {
        point = pinch = new T.Vector3().copy(pose.transform.position);
        const trigger = !!source.gamepad?.buttons[0]?.pressed, grip = !!source.gamepad?.buttons[1]?.pressed;
        wantDown = trigger; wantUp = !trigger;
        palm = {center:point.clone(), facing:up.clone(), grab:grip, up:grip, level:grip,
          forward:new T.Vector3(0,0,-1).applyQuaternion(aim.transform.orientation)};
      }
    }
    if (!point) {
      // Fingers hide each other during a pinch: ride out short gaps.
      if (now-state.seen > LOST) { state.down = state.armed = false; state.action = null; state.palmSince = 0; }
      return null;
    }
    state.seen = now;
    if (wantUp) { state.down = false; state.armed = true; }
    else if (wantDown && state.armed) state.down = true;
    if (palm && source.hand) palm.grab = state.closed;
    return {state, point, pinch, palm, pressed:!wasDown && state.down, released:wasDown && !state.down};
  }

  // A thrown arc, as for teleporting: it lands on the floor whichever way the
  // hand points, so aiming never drops out.
  const THROW = 5.5, FALL = 4.9;
  function aimFrom(source, frame, viewer) {
    const origin = new T.Vector3(), direction = new T.Vector3(0,0,-1);
    const pose = frame.getPose(source.targetRaySpace,base);
    if (pose) { origin.copy(pose.transform.position); direction.applyQuaternion(pose.transform.orientation); }
    else {
      // No pointing pose for this hand: aim from the shoulder through the knuckles.
      const knuckle = source.hand && jointPose(frame,source.hand.get('index-finger-phalanx-proximal'),base);
      if (!knuckle) return null;
      origin.copy(knuckle.transform.position);
      const shoulder = new T.Vector3(source.handedness === 'left' ? -.17 : .17,-.22,0)
        .applyAxisAngle(up,new T.Euler().setFromQuaternion(new T.Quaternion().copy(viewer.transform.orientation),'YXZ').y)
        .add(viewer.transform.position);
      direction.copy(origin).sub(shoulder).normalize();
    }
    if (origin.y < .05) return null;
    const rise = direction.y*THROW, time = (rise+Math.sqrt(rise*rise+4*FALL*origin.y))/(2*FALL);
    const at = t => new T.Vector3(origin.x+direction.x*THROW*t, origin.y+rise*t-FALL*t*t, origin.z+direction.z*THROW*t);
    const gaze = new T.Vector3(0,0,-1).applyQuaternion(viewer.transform.orientation);
    return {at, time, hit:at(time).setY(0), score:direction.dot(gaze)*.25+origin.y};
  }
  const drawnOrigin = new T.Vector3(), drawnRotation = new T.Quaternion();
  const toDrawn = point => point.sub(drawnOrigin).applyQuaternion(drawnRotation.clone().invert());
  function drawAim(aim, held) {
    const points = [], slip = aimPoint.clone().sub(aim.hit);
    for (let i=0;i<=ARC;i++) points.push(toDrawn(aim.at(aim.time*i/ARC).addScaledVector(slip,i/ARC)));
    for (let i=0;i<ARC;i++) {
      part.position.copy(points[i]).lerp(points[i+1],.5);
      const step = points[i+1].clone().sub(points[i]), length = step.length(), size = held ? .0065 : .0045;
      part.quaternion.setFromUnitVectors(up,step.normalize());
      part.scale.set(size,length*1.02,size); part.updateMatrix(); arc.setMatrixAt(i,part.matrix);
    }
    arc.instanceMatrix.needsUpdate = true;
    ring.position.copy(toDrawn(aimPoint.clone())).setY(.02); core.position.copy(ring.position);
    ring.scale.setScalar(held ? .7 : 1);
    arc.material.color.set(held ? 0xffffff : 0xffd599);
    beam.visible = true;
  }

  const aimPoint = new T.Vector3();
  let aimTrail = [];
  // The room turns towards the visitor, plus whatever turn they gave it by hand.
  let facing = 0, spin = 0, turning = null;
  const wrap = angle => Math.atan2(Math.sin(angle),Math.cos(angle));
  function setPlacement(viewer) {
    const p = viewer?.transform.position;
    if (p) facing = Math.atan2(p.x-aimPoint.x, p.z-aimPoint.z);
    placementRotation.setFromAxisAngle(up, facing+spin);
    placementOrigin.copy(aimPoint).sub(pivot.clone().applyQuaternion(placementRotation));
    placedSpace = base.getOffsetReferenceSpace(new XRRigidTransform(placementOrigin, placementRotation));
    candidate = true;
  }
  // Hands are sampled in the placed space, which turns with the room: measure in the fixed one.
  const toBase = point => point.clone().applyQuaternion(drawnRotation).add(drawnOrigin);
  const turnText = () => { const d = Math.round(wrap(spin)*180/Math.PI); return d ? (d > 0 ? '向右 ' : '向左 ')+Math.abs(d)+'°' : '正对你'; };

  function clearActions() { for (const state of hands.values()) state.action = null; }
  function rePlace(now) {
    phase = 'clearing'; phaseStart = now; locked = true;
    clearActions(); scaling = null; carry = null; handPlane.visible = false;
  }
  const toRoom = point => point.clone().sub(shift).divideScalar(roomScale);

  // Palm up brings a paper plane; a flick, or letting go of it while the hand
  // moves, sends it to her.
  function updateCarry(samples, now, dt, head) {
    if (carry) {
      const sample = samples.find(([source]) => source === carry.source)?.[1];
      let launch = false;
      if (sample?.palm) {
        const {palm} = sample;
        const at = palm.grab && carry.source.hand ? sample.pinch.clone() : palm.center.clone().addScaledVector(palm.facing,.045);
        if (carry.last && dt > 0) {
          const velocity = palm.center.clone().sub(carry.last).divideScalar((now-carry.lastAt)/1000);
          if (velocity.length() < 8) { carry.velocity.lerp(velocity,.7); carry.trail.push({t:now, v:carry.velocity.clone()}); }
        }
        carry.last = palm.center.clone(); carry.lastAt = now;
        carry.trail = carry.trail.filter(k => now-k.t < 260);
        const best = carry.trail.reduce((a,b) => b.v.length() > a.length() ? b.v : a, new T.Vector3());
        const speed = carry.velocity.length(), settled = now-carry.born > 140;
        // Only a swing towards her counts, so it can go the moment it is clear
        // instead of waiting for the hand to slow down.
        const target = head.clone().multiplyScalar(roomScale).add(shift).sub(at).normalize();
        const towards = v => v.length() > 0 && v.dot(target) > v.length()*.4;
        if (settled && carry.grab && !palm.grab) launch = best.length() > .35 && towards(best);
        else if (settled && !palm.grab) launch = towards(best) &&
          (speed > 1.15 && towards(carry.velocity) || best.length() > .7 && speed < best.length()*.9);
        carry.aimed = towards(best);
        carry.best = best; carry.grab = palm.grab;
        if (palm.level || palm.grab || speed > .5) carry.heldAt = now;
        handPlane.position.copy(at);
        handPlane.lookAt(at.clone().add(palm.forward));
        handPlane.scale.setScalar(carry.size*T.MathUtils.smoothstep(now-carry.born,-60,120));
        handPlane.visible = true;
      } else if (now-carry.lastAt > 50 && carry.aimed && carry.best?.length() > .6) launch = true;
      if (launch) {
        const best = carry.best.clone();
        if (!paperPlane.start({from:toRoom(handPlane.position), direction:best.normalize(), scale:carry.size/roomScale}))
          hint('等她坐回窗下再丢纸飞机',now,2.5);
        else sceneAudio.cue('throw');
        const state = hands.get(carry.source);
        if (state) { state.palmSince = 0; state.action = null; }
        carry = null; handPlane.visible = false;
      } else if (now-carry.heldAt > 700) { carry = null; handPlane.visible = false; }
      return;
    }
    if (paperPlane.active) return;
    for (const [source,sample] of samples) {
      if (!sample?.palm) continue;
      const {state,palm} = sample;
      if (!palm.up || (source.hand && state.closed)) { state.palmSince = 0; continue; }
      if (!state.palmSince) state.palmSince = now;
      if (now-state.palmSince < 130) continue;
      if (goldfish.busy) { hint('等她坐回窗下再丢纸飞机',now,1.5); continue; }
      carry = {source, born:now, heldAt:now, lastAt:now, last:null, velocity:new T.Vector3(), trail:[], best:null,
        grab:palm.grab, size:T.MathUtils.clamp(roomScale*.7,.35,.55)};
      sceneAudio.cue('paper');
      return;
    }
  }

  function updateBeads(samples, show, now = 0) {
    for (const [source,sample] of samples) {
      let bead = beads.get(source);
      if (!bead) { bead = new T.Mesh(beadGeometry,beadMaterial); bead.renderOrder = 2100; bead.scale.setScalar(.001); beads.set(source,bead); beadGroup.add(bead); }
      const on = show && sample?.state.down && sample.state.action === 'fish';
      if (on) bead.position.copy(sample.pinch);
      bead.scale.setScalar(T.MathUtils.lerp(bead.scale.x,!on ? .001 : now-sample.state.pinchedAt < FISH_HOLD ? .004+.005*(now-sample.state.pinchedAt)/FISH_HOLD : .018,.3)); bead.visible = bead.scale.x > .002;
    }
    for (const [source,bead] of beads) if (!samples.some(([s]) => s === source)) { beadGroup.remove(bead); beads.delete(source); }
  }

  let bothSince = 0;
  // How long a pinch must last to make a goldfish, and when the next may start.
  const FISH_HOLD = 220;
  let fishAfter = 0, shortPinches = 0;
  function frame(now, frame) {
    if (!frame || !base) return;
    const baseViewer = frame.getViewerPose(base);
    if (!baseViewer) return;
    const dt = lastTime ? Math.min(.08, (now-lastTime)/1000) : 0;
    lastTime = now;
    if (!candidate) {
      // Start in front of the visitor, so a pinch always has a place to confirm.
      const forward = new T.Vector3(0,0,-1).applyQuaternion(baseViewer.transform.orientation).setY(0);
      if (forward.lengthSq() < .01) forward.set(0,0,-1);
      aimPoint.copy(baseViewer.transform.position).addScaledVector(forward.normalize(),1.6).setY(0);
      setPlacement(baseViewer); xr.setReferenceSpace(placedSpace);
      arriveStart = now;
    }
    const arrival = T.MathUtils.clamp((now-arriveStart)/ARRIVE,0,1), ready = arrival > .55;
    const sources = Array.from(session.inputSources).filter(source =>
      source.hand || (source.targetRayMode === 'tracked-pointer' && source.gamepad));
    for (const source of hands.keys()) if (!sources.includes(source)) hands.delete(source);
    // Everything this frame is measured in the space it will be drawn in.
    drawnOrigin.copy(placementOrigin); drawnRotation.copy(placementRotation);
    const space = xr.getReferenceSpace(), viewer = frame.getViewerPose(space) || baseViewer;
    const samples = sources.map(source => [source, handState(source,frame,space,now)]);
    const tracked = samples.filter(([,sample]) => sample);
    const pinched = tracked.filter(([,sample]) => sample.state.down);
    const head = goldfish.movingPivots[2].clone().add(seat);
    const controller = sources.length > 0 && !sources.some(source => source.hand);
    let nearest = null, nearestDistance = .85;
    beam.visible = false;

    // Two pinches always mean the room itself, never a fish or a placement.
    if (pinched.length >= 2) clearActions();

    if (phase === 'placing') {
      if (pinched.length >= 2) {
        const distance = pinched[0][1].pinch.distanceTo(pinched[1][1].pinch);
        const across = toBase(pinched[1][1].pinch).sub(toBase(pinched[0][1].pinch)), heading = Math.atan2(across.x,across.z);
        if (!scaling && distance > .06) scaling = {distance, scale:roomScale, heading, spin};
        if (scaling) {
          roomScale = T.MathUtils.clamp(scaling.scale*distance/scaling.distance,.15,1.3);
          shift.copy(pivot).multiplyScalar(1-roomScale);
          scaleMatrix.makeScale(roomScale,roomScale,roomScale).setPosition(shift);
          // Turning both hands like a wheel turns the room; ignore it when they are stacked.
          if (Math.hypot(across.x,across.z) > .06) {
            scaling.turn = (scaling.turn||0)+wrap(heading-(scaling.last ?? heading)); scaling.last = heading;
            const turn = Math.sign(scaling.turn)*Math.max(0,Math.abs(scaling.turn)-.07);
            spin = wrap(scaling.spin+turn); setPlacement(null);
          }
        }
      } else if (!pinched.length) scaling = null;
      // Follow the hand held up to point; a pinch freezes the spot it chose.
      const aims = new Map();
      for (const [source] of tracked) { const aim = aimFrom(source,frame,baseViewer); if (aim) aims.set(source,aim); }
      const score = source => aims.get(source).score+(source === active ? .12 : 0);
      const holding = tracked.some(([,sample]) => sample.state.action === 'place');
      if (!locked && !holding && !scaling) {
        const free = tracked.filter(([source,sample]) => aims.has(source) && !sample.state.down).map(([source]) => source);
        if (free.length && (!aims.has(active) || !hands.get(active)?.down)) active = free.sort((a,b) => score(b)-score(a))[0];
      }
      for (const [source,sample] of tracked) {
        if (sample.pressed && pinched.length === 1 && ready) {
          sample.state.action = 'place';
          if (source !== active && aims.has(source)) { aimPoint.copy(aims.get(source).hit); aimTrail = []; }
          // Closing the fingers tips the hand: go back to just before the pinch.
          else if (aimTrail.length) aimPoint.copy(aimTrail[0].p);
          active = source; setPlacement(baseViewer);
          const right = new T.Vector3(1,0,0).applyQuaternion(baseViewer.transform.orientation).setY(0).normalize();
          turning = {source, from:toBase(sample.pinch), right, spin};
        }
        // Still pinching: moving the hand sideways turns the room where it stands.
        if (sample.state.action === 'place' && sample.state.down && turning?.source === source) {
          const moved = toBase(sample.pinch).sub(turning.from).dot(turning.right);
          spin = wrap(turning.spin+Math.sign(moved)*Math.max(0,Math.abs(moved)-.025)*8); setPlacement(null);
        }
        const stick = source.gamepad?.axes?.[2] || 0;
        if (!source.hand && !locked && Math.abs(stick) > .25) { spin = wrap(spin+stick*dt*1.8); setPlacement(null); }
        if (sample.released && sample.state.action === 'place') {
          sample.state.action = null; locked = true; phase = 'revealing'; phaseStart = now; sceneAudio.cue('place');
        }
      }
      const aim = aims.get(active), held = hands.get(active)?.action === 'place';
      if (aim && !locked && !scaling) {
        if (!hands.get(active).down) {
          aimPoint.lerp(aim.hit,1-Math.exp(-16*dt)); setPlacement(baseViewer);
          aimTrail.push({t:now,p:aimPoint.clone()}); aimTrail = aimTrail.filter(k => now-k.t < 110);
        }
        if (ready) drawAim(aim,held);
      }
      if (arrival === 1) hint(!tracked.length ? '请举起双手，或拿起手柄' : scaling ? '缩放 '+Math.round(roomScale*100)+'% · '+turnText()
        : tracked.some(([,sample]) => sample.state.action === 'place') ? '左右移动手旋转 · '+turnText()+'\n松开放置'
        : controller ? '指向地面，推摇杆左右旋转\n扣一下扳机放置 · 双扳机缩放' : '手指向地面，捏住左右移动可旋转\n松开放置 · 双手捏合缩放和旋转',now,1);
    } else if (phase === 'active') {
      // Holding both pinches reopens placement.
      if (pinched.length >= 2 && !carry) {
        if (!bothSince) bothSince = now;
        if (now-bothSince > 900) { bothSince = 0; rePlace(now); }
        else if (now-bothSince > 250) hint('继续捏住，重新调整场景',now,.5);
      } else bothSince = 0;
      if (phase === 'active') updateCarry(samples,now,dt,head);
      for (const [source,sample] of phase === 'active' ? tracked : []) {
        const {state,palm} = sample, carrying = carry?.source === source;
        const tip = toRoom(sample.point), d = roomScale*tip.distanceTo(head);
        if (d < nearestDistance) { nearest = tip; nearestDistance = d; }
        if (!state.down && !carrying && now > state.quietUntil) goldfish.touchFish(tip);
        // A pinch made palm-up belongs to the plane or to Quest's own menu.
        // A short, settled pinch makes a fish; it appears as soon as the bead is full.
        if (sample.pressed && pinched.length === 1 && !carrying && !(source.hand && palm?.up)) {
          state.action = 'fish'; state.pinchedAt = now;
        }
        if (state.action === 'fish' && state.down && now-state.pinchedAt >= FISH_HOLD && now > fishAfter) {
          state.action = null;
          if (goldfish.count >= 8) hint('金鱼已经够多了',now,2);
          else {
            goldfish.releaseFish(toRoom(sample.pinch)); fishAfter = now+500;
            // Do not pop the new fish with the hand that just made it.
            state.quietUntil = now+2600;
            if (!goldfish.busy && goldfish.count < 5) hint('再放 '+(5-goldfish.count)+' 条，她会起身',now,1.8);
          }
        }
        if (sample.released && state.action === 'fish') {
          state.action = null;
          if (shortPinches++ < 2) hint('捏住稍停一下，金鱼就会出现',now,2);
        }
      }
    }

    if (phase === 'revealing') {
      const progress = T.MathUtils.clamp((now-phaseStart)/2200,0,1);
      reveal.value = progress*progress*(3-2*progress);
      if (progress >= 1) {
        phase = 'active'; clearActions(); bothSince = 0;
        hint(controller ? '按住扳机稍停，放出金鱼 · 按住侧键拿纸飞机，丢给她\n双扳机按住不放可重新调整'
          : '捏住稍停，放出金鱼 · 掌心朝上托出纸飞机，丢给她\n双手捏住不放可重新调整',now,9);
      }
    } else if (phase === 'clearing') {
      reveal.value = Math.max(0,1-(now-phaseStart)/400);
      if (reveal.value === 0) { phase = 'placing'; locked = false; clearActions(); }
    } else reveal.value = phase === 'active' ? 1 : 0;

    updateBeads(samples,phase === 'active',now);
    footprint.visible = (phase === 'placing' && ready) || phase === 'clearing';
    footprint.position.set(pivot.x,0,pivot.z);
    particles.visible = phase !== 'active';
    particleMaterial.uniforms.time.value = now/1000;
    particleMaterial.uniforms.gather.value = reveal.value;
    particleMaterial.uniforms.alpha.value = .72*(1-reveal.value)*T.MathUtils.smoothstep(arrival,0,.06);
    particleMaterial.uniforms.scatter.value = calm ? 0 : 1-arrival;
    handMaterial.uniforms.amount.value = T.MathUtils.smoothstep(arrival,0,.2);
    drawHands(frame,sources.filter(source => source.hand),now);
    drawHint(now,viewer);
    if (phase === 'active') {
      paperPlane.update(dt);
      if (!paperPlane.active) goldfish.lookAt = goldfish.busy ? null : carry ? toRoom(handPlane.position) : nearest;
      goldfish.update(dt); elapsed.value += dt;
      if (windEnabled) vegetation.userData.wind.value += dt;
      updateSceneDetails();
    } else {
      goldfish.lookAt = null;
      sceneAudio.setMemory(0);
    }
    renderRoom();
    if (placedSpace && space !== placedSpace) xr.setReferenceSpace(placedSpace);
  }

  function restore() {
    renderer.setAnimationLoop(null); xr.setReferenceSpace(null); xr.enabled = false;
    scene.background = savedBackground; renderer.setClearAlpha(savedAlpha);
    shader.uniforms.mrView.value = 0; goldfish.lookAt = null;
    leavePage.undo(); sceneAudio.setImmersive(false); fishAfter = shortPinches = 0;
    label.visible = handPlane.visible = footprint.visible = beam.visible = particles.visible = false;
    scaling = carry = null; bothSince = hintUntil = 0; drawnHint = null; selecting.clear(); selectSeen.clear(); aimTrail = []; turning = null; spin = 0;
    updateBeads([],false); drawHands(null,[]);
    reveal.value = 1; phase = 'placing'; phaseStart = 0;
    session = base = placedSpace = null;
    locked = candidate = false; active = null; lastTime = 0;
    hands.clear(); placementOrigin.set(0,0,0); placementRotation.identity();
    button.disabled = false; status.textContent = '';
    requestAnimationFrame(() => render());
  }

  // Work the headset would otherwise wait for in the dark: pair the context with
  // the device, build the hands and compile every material as MR draws it.
  let warmed = false;
  async function warmUp() {
    if (warmed || session || button.disabled) return;
    warmed = true;
    try {
      handMesh('left'); handMesh('right');
      if (button.disabled) return;
      renderer.setRenderTarget(null);
      await renderer.compileAsync(scene,eye);
      // Last and not waited for: without a headset attached this may never answer.
      if (!button.disabled) renderer.getContext().makeXRCompatible?.()?.catch(() => {});
    } catch (error) { console.warn('MR warm-up skipped:',error.message); }
  }

  // Page side: the picture breaks into motes, and the headset is asked for while
  // they are still in the air. They keep drifting until it takes over.
  const LEAVE = 1500, ASK_AFTER = 180;
  function leavePage() {
    const rect = canvas.getBoundingClientRect(), shot = document.createElement('canvas');
    shot.width = shot.height = 640;
    render(); shot.getContext('2d').drawImage(canvas,0,0,640,640);
    const veilCanvas = document.createElement('canvas'), ctx = veilCanvas.getContext('2d');
    veilCanvas.id = 'mr-leaving'; veilCanvas.setAttribute('aria-hidden','true');
    veilCanvas.width = innerWidth; veilCanvas.height = innerHeight;
    document.body.append(veilCanvas); document.body.classList.add('entering-mr');
    ctx.imageSmoothingEnabled = false;
    const N = 48, cell = 640/N, size = rect.width/N, motes = [];
    for (let y=0;y<N;y++) for (let x=0;x<N;x++) {
      const angle = Math.random()*Math.PI*2, reach = 40+Math.random()*170;
      motes.push({x,y,dx:Math.cos(angle)*reach,dy:Math.sin(angle)*reach*.6-50-Math.random()*130,
        wait:(1-y/N)*.16+Math.random()*.2,stay:Math.random() < .45 ? .5+Math.random()*.5 : 0,own:Math.random()*6.28});
    }
    const start = performance.now();
    return new Promise(done => {
      const draw = () => {
        if (!veilCanvas.isConnected || xr.isPresenting) return;
        const spent = performance.now()-start, t = Math.min(1,spent/LEAVE);
        ctx.clearRect(0,0,veilCanvas.width,veilCanvas.height);
        for (const m of motes) {
          const k = Math.max(0,Math.min(1,(t-m.wait)/(1-m.wait))), e = calm ? 0 : k*k*(3-2*k);
          const alpha = Math.max(1-k*k,calm ? 0 : m.stay*(.75+.25*Math.sin(spent/700+m.own)));
          if (alpha <= 0) continue;
          const side = (size+.6)*(1-(m.stay ? .62 : .8)*e), inset = (size-side)/2, sway = 14*e*Math.sin(spent/1300+m.own);
          ctx.globalAlpha = alpha;
          ctx.drawImage(shot,m.x*cell,m.y*cell,cell,cell,
            rect.left+m.x*size+inset+m.dx*e+sway,rect.top+m.y*size+inset+m.dy*e+sway*.5,side,side);
        }
        ctx.globalAlpha = 1;
        // Only worth saying when something, such as a permission prompt, holds it up.
        if (spent > 2500) {
          ctx.fillStyle = '#a8b1a3'; ctx.font = '16px system-ui,sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('正在走进教室…',innerWidth/2,innerHeight/2);
        }
        requestAnimationFrame(draw);
      };
      draw();
      setTimeout(done,ASK_AFTER);
    });
  }
  leavePage.undo = () => {
    document.querySelector('#mr-leaving')?.remove();
    document.body.classList.remove('entering-mr');
  };

  button.onclick = async () => {
    button.disabled = true;
    try {
      sceneAudio.setImmersive(true);
      await leavePage();
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking']
      });
      xr.enabled = true; xr.setReferenceSpaceType('local-floor');
      await xr.setSession(session);
      session.addEventListener('end', restore, {once:true});
      const current = session;
      session.addEventListener('visibilitychange', () => { if (session === current) sceneAudio.setAsleep(current.visibilityState === 'hidden'); });
      session.addEventListener('selectstart', onSelectStart);
      session.addEventListener('selectend', onSelectEnd);
      base = xr.getReferenceSpace();
      scene.background = null; renderer.setClearAlpha(0);
      shader.uniforms.mrView.value = 1;
      phase = 'placing'; reveal.value = 0;
      renderer.setAnimationLoop(frame);
    } catch (error) {
      if (session) await session.end().catch(() => {});
      restore(); status.textContent = '无法进入 MR：' + error.message;
    }
  };
  button.title = 'MR v14 · 指向地面，捏一下放置教室';
})();

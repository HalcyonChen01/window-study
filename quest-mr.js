(() => {
  const button = document.querySelector('#enter-mr');
  const status = document.querySelector('#status');
  if (!navigator.xr) return;
  navigator.xr.isSessionSupported('immersive-ar').then(ok => {
    button.hidden = !ok;
    if (ok) status.textContent = 'MR v9 · 指向地面捏一下放置 · 双手捏合缩放';
  }).catch(() => {});

  const xr = renderer.xr;
  const eye = new T.PerspectiveCamera(70, 1, .035, 20);
  const up = new T.Vector3(0, 1, 0);
  const floor = new T.Plane(up, 0);
  const ray = new T.Raycaster();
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
  // Arrival: the page's dark colour lifts off the visitor's own room while the
  // motes the page broke into drift back together as the classroom outline.
  const ARRIVE = 2400;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let arriveStart = 0;
  const veil = new T.Mesh(new T.PlaneGeometry(2,2), new T.ShaderMaterial({
    uniforms:{amount:{value:0}}, transparent:true, depthTest:false, depthWrite:false,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform float amount; void main(){gl_FragColor=vec4(.090,.129,.118,amount);}'
  }));
  veil.frustumCulled=false; veil.renderOrder=910; veil.visible=false; scene.add(veil);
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

  const footprint = new T.LineLoop(new T.BufferGeometry().setFromPoints([
    new T.Vector3(-1, .025, -1), new T.Vector3(1, .025, -1),
    new T.Vector3(1, .025, 1), new T.Vector3(-1, .025, 1)
  ]), new T.LineBasicMaterial({color: 0xffd599}));
  footprint.visible = false; scene.add(footprint);
  const beam = new T.Line(new T.BufferGeometry().setFromPoints([
    new T.Vector3(), new T.Vector3()
  ]), new T.LineBasicMaterial({color: 0xffd599, depthTest: false}));
  beam.visible = false; beam.renderOrder = 1000; scene.add(beam);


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
  // Punch a hand-shaped hole in the room so the headset's own view of the
  // visitor's real hands shows through. Depth keeps it behind nearer objects.
  // The cut fades out towards each outline, so the room meets the skin softly.
  const handMaterial = new T.ShaderMaterial({transparent:true, depthTest:true, depthWrite:false,
    blending:T.CustomBlending, blendSrc:T.ZeroFactor, blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor, blendDstAlpha:T.OneMinusSrcAlphaFactor,
    vertexShader:`varying vec3 vNormalView,vToEye;
    void main(){
      mat3 m=mat3(instanceMatrix);
      vec3 n=normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
      vNormalView=normalMatrix*(m*n);
      vec4 view=modelViewMatrix*instanceMatrix*vec4(position,1.);
      vToEye=-view.xyz; gl_Position=projectionMatrix*view;
    }`,
    fragmentShader:`varying vec3 vNormalView,vToEye;
    void main(){
      float facing=dot(normalize(vNormalView),normalize(vToEye));
      gl_FragColor=vec4(0.,0.,0.,smoothstep(.08,.62,facing));
    }`});
  const jointCounts = {left:0,right:0};
  function jointPose(frame, joint, space) {
    return joint && (frame.getJointPose(joint,space) || frame.getPose(joint,space));
  }
  const handGeometry = new T.SphereGeometry(1,12,8);
  const chains = [
    ['wrist','thumb-metacarpal','thumb-phalanx-proximal','thumb-phalanx-distal','thumb-tip'],
    ...['index','middle','ring','pinky'].map(f => ['wrist',f+'-finger-metacarpal',
      f+'-finger-phalanx-proximal',f+'-finger-phalanx-intermediate',
      f+'-finger-phalanx-distal',f+'-finger-tip'])
  ];
  const jointNames = [...new Set(chains.flat())];
  const modelByHand = new Map();
  const part = new T.Object3D();
  const axis = new T.Vector3(), across = new T.Vector3(), normal = new T.Vector3();
  const orientation = new T.Matrix4();
  function drawHands(frame,sources) {
    jointCounts.left = jointCounts.right = 0;
    for (const [source,mesh] of modelByHand) {
      if (sources.includes(source)) continue;
      handOverlay.remove(mesh); mesh.dispose(); modelByHand.delete(source);
    }
    for (const source of sources) {
      let mesh = modelByHand.get(source);
      if (!mesh) {
        mesh = new T.InstancedMesh(handGeometry,handMaterial,64);
        mesh.renderOrder=2000; mesh.layers.enable(1); mesh.layers.enable(2);
        mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        modelByHand.set(source,mesh); handOverlay.add(mesh);
      }
      let count = 0;
      const joints = new Map();
      for (const name of jointNames) {
        const joint = source.hand.get(name);
        const pose = jointPose(frame,joint,xr.getReferenceSpace());
        if (!pose) continue;
        const point = new T.Vector3().copy(pose.transform.position);
        const radius = T.MathUtils.clamp(pose.radius || .009,.005,.018)*.94;
        joints.set(name,{point,radius});
        part.position.copy(point); part.quaternion.identity(); part.scale.setScalar(radius);
        part.updateMatrix(); mesh.setMatrixAt(count++,part.matrix);
      }
      for (const chain of chains) for (let i=1;i<chain.length;i++) {
        const a=joints.get(chain[i-1]), b=joints.get(chain[i]);
        if (!a || !b) continue;
        axis.subVectors(b.point,a.point);
        const length = axis.length(), radius = (a.radius+b.radius)*.48;
        if (length < .0001) continue;
        part.position.copy(a.point).lerp(b.point,.5);
        part.quaternion.setFromUnitVectors(up,axis.normalize());
        part.scale.set(radius,length*.5+radius*.45,radius);
        part.updateMatrix(); mesh.setMatrixAt(count++,part.matrix);
      }
      const wrist=joints.get('wrist'), index=joints.get('index-finger-phalanx-proximal');
      const pinky=joints.get('pinky-finger-phalanx-proximal');
      if (wrist && index && pinky) {
        part.position.copy(index.point).lerp(pinky.point,.5);
        axis.subVectors(part.position,wrist.point);
        across.subVectors(index.point,pinky.point);
        const length=axis.length(), width=across.length();
        if (length>.015 && width>.012) {
          axis.normalize(); normal.crossVectors(across,axis).normalize();
          across.crossVectors(axis,normal).normalize();
          part.quaternion.setFromRotationMatrix(orientation.makeBasis(across,axis,normal));
          part.position.lerp(wrist.point,.47);
          part.scale.set(width*.54,length*.56,width*.2);
          part.updateMatrix(); mesh.setMatrixAt(count++,part.matrix);
        }
      }
      jointCounts[source.handedness]=joints.size;
      mesh.count=count; mesh.visible=count>0; mesh.instanceMatrix.needsUpdate=true;
    }
  }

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

  for (const node of [label,handPlane,beadGroup,footprint,beam,particles,handOverlay,fade,veil]) helpers.add(node);
  footprint.material.transparent=true; footprint.material.depthTest=false;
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
  const onSelectStart = event => selecting.add(event.inputSource);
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
        wantDown = selecting.has(source) || distance < .022;
        wantUp = !selecting.has(source) && distance > .032;
      }
      const wrist = at('wrist'), a = at('index-finger-phalanx-proximal'), b = at('pinky-finger-phalanx-proximal');
      const middle = at('middle-finger-phalanx-proximal'), tip = at('middle-finger-tip');
      if (wrist && a && b && middle && tip) {
        const facing = a.clone().sub(wrist).cross(b.clone().sub(wrist)).normalize();
        if (source.handedness === 'left') facing.negate();
        const open = tip.distanceTo(wrist) > middle.distanceTo(wrist)*1.45;
        palm = {center:wrist.clone().lerp(middle,.62), facing, forward:middle.clone().sub(wrist).normalize(),
          up:facing.y > .72 && open, level:facing.y > .35, grab:false};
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
    if (palm && source.hand) palm.grab = state.down;
    return {state, point, pinch, palm, pressed:!wasDown && state.down, released:wasDown && !state.down};
  }

  function pointer(source, frame, space) {
    const pose = frame.getPose(source.targetRaySpace, space);
    if (!pose) return false;
    ray.ray.origin.copy(pose.transform.position);
    ray.ray.direction.set(0, 0, -1).applyQuaternion(pose.transform.orientation);
    return true;
  }

  const aimPoint = new T.Vector3();
  function floorHit(frame, source) {
    if (!pointer(source, frame, base) || ray.ray.direction.y > -.08) return null;
    const hit = ray.ray.intersectPlane(floor, new T.Vector3());
    return hit && hit.distanceTo(ray.ray.origin) <= 5 ? hit : null;
  }
  function setPlacement(viewer) {
    const p = viewer.transform.position;
    placementRotation.setFromAxisAngle(up, Math.atan2(p.x-aimPoint.x, p.z-aimPoint.z));
    placementOrigin.copy(aimPoint).sub(pivot.clone().applyQuaternion(placementRotation));
    placedSpace = base.getOffsetReferenceSpace(new XRRigidTransform(placementOrigin, placementRotation));
    candidate = true;
  }

  function clearActions() { for (const state of hands.values()) state.action = null; }
  function rePlace(now) {
    phase = 'clearing'; phaseStart = now; locked = true;
    clearActions(); scaling = null; carry = null; handPlane.visible = false;
  }
  const toRoom = point => point.clone().sub(shift).divideScalar(roomScale);

  // Palm up brings a paper plane; a flick, or letting go of it while the hand
  // moves, sends it to her.
  function updateCarry(samples, now, dt) {
    if (carry) {
      const sample = samples.find(([source]) => source === carry.source)?.[1];
      let launch = false;
      if (sample?.palm) {
        const {palm} = sample;
        const at = palm.grab && carry.source.hand ? sample.pinch.clone() : palm.center.clone().addScaledVector(palm.facing,.045);
        if (carry.last && dt > 0) {
          const velocity = palm.center.clone().sub(carry.last).divideScalar((now-carry.lastAt)/1000);
          if (velocity.length() < 8) { carry.velocity.lerp(velocity,.55); carry.trail.push({t:now, v:carry.velocity.clone()}); }
        }
        carry.last = palm.center.clone(); carry.lastAt = now;
        carry.trail = carry.trail.filter(k => now-k.t < 260);
        const best = carry.trail.reduce((a,b) => b.v.length() > a.length() ? b.v : a, new T.Vector3());
        const speed = carry.velocity.length(), settled = now-carry.born > 350;
        if (settled && carry.grab && !palm.grab) launch = best.length() > .45;
        else if (settled && !palm.grab) launch = best.length() > 1.05 && speed < best.length()*.72;
        carry.best = best; carry.grab = palm.grab;
        if (palm.level || palm.grab || speed > .5) carry.heldAt = now;
        handPlane.position.copy(at);
        handPlane.lookAt(at.clone().add(palm.forward));
        handPlane.scale.setScalar(carry.size*T.MathUtils.smoothstep(now-carry.born,0,300));
        handPlane.visible = true;
      } else if (now-carry.lastAt > 120 && carry.best?.length() > 1.05) launch = true;
      if (launch) {
        const best = carry.best.clone();
        if (!paperPlane.start({from:toRoom(handPlane.position), direction:best.normalize(), scale:carry.size/roomScale}))
          hint('等她坐回窗下再丢纸飞机',now,2.5);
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
      if (!palm.up || (source.hand && state.down)) { state.palmSince = 0; continue; }
      if (!state.palmSince) state.palmSince = now;
      if (now-state.palmSince < 350) continue;
      if (goldfish.busy) { hint('等她坐回窗下再丢纸飞机',now,1.5); continue; }
      carry = {source, born:now, heldAt:now, lastAt:now, last:null, velocity:new T.Vector3(), trail:[], best:null,
        grab:palm.grab, size:T.MathUtils.clamp(roomScale,.45,.8)};
      return;
    }
  }

  function updateBeads(samples, show) {
    for (const [source,sample] of samples) {
      let bead = beads.get(source);
      if (!bead) { bead = new T.Mesh(beadGeometry,beadMaterial); bead.renderOrder = 2100; bead.scale.setScalar(.001); beads.set(source,bead); beadGroup.add(bead); }
      const on = show && sample?.state.down && sample.state.action === 'fish';
      if (on) bead.position.copy(sample.pinch);
      bead.scale.setScalar(T.MathUtils.lerp(bead.scale.x,on ? .016 : .001,.3)); bead.visible = bead.scale.x > .002;
    }
    for (const [source,bead] of beads) if (!samples.some(([s]) => s === source)) { beadGroup.remove(bead); beads.delete(source); }
  }

  let bothSince = 0;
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
    const arrival = T.MathUtils.clamp((now-arriveStart)/ARRIVE,0,1);
    const sources = Array.from(session.inputSources).filter(source =>
      source.hand || (source.targetRayMode === 'tracked-pointer' && source.gamepad));
    for (const source of hands.keys()) if (!sources.includes(source)) hands.delete(source);
    // Everything this frame is measured in the space it will be drawn in.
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
        if (!scaling && distance > .06) scaling = {distance, scale:roomScale};
        if (scaling) {
          roomScale = T.MathUtils.clamp(scaling.scale*distance/scaling.distance,.15,1.3);
          shift.copy(pivot).multiplyScalar(1-roomScale);
          scaleMatrix.makeScale(roomScale,roomScale,roomScale).setPosition(shift);
        }
      } else if (!pinched.length) scaling = null;
      for (const [source,sample] of tracked) {
        if (sample.pressed && pinched.length === 1 && arrival === 1) { sample.state.action = 'place'; active = source; }
        if (sample.released && sample.state.action === 'place') {
          sample.state.action = null; locked = true; phase = 'revealing'; phaseStart = now;
        }
      }
      // Follow whichever hand points at the floor; hold still during a pinch.
      if (!locked && !pinched.length) {
        const order = sources.slice().sort((a,b) => (b === active)-(a === active) || (b.handedness === 'right')-(a.handedness === 'right'));
        for (const source of order) {
          const hit = floorHit(frame,source);
          if (!hit) continue;
          active = source;
          aimPoint.lerp(hit,1-Math.exp(-14*dt)); setPlacement(baseViewer);
          if (pointer(source,frame,space)) {
            const positions = beam.geometry.attributes.position, end = ray.ray.at(hit.distanceTo(
              new T.Vector3().copy(frame.getPose(source.targetRaySpace,base).transform.position)),new T.Vector3());
            positions.setXYZ(0,ray.ray.origin.x,ray.ray.origin.y,ray.ray.origin.z);
            positions.setXYZ(1,end.x,end.y,end.z); positions.needsUpdate = true;
            beam.visible = true; beam.frustumCulled = false;
          }
          break;
        }
      }
      if (arrival === 1) hint(!tracked.length ? '请举起双手，或拿起手柄' : scaling ? '缩放 '+Math.round(roomScale*100)+'%'
        : controller ? '指向地面，扣一下扳机放置\n同时按住双扳机缩放' : '指向地面，捏一下放置\n双手捏合缩放',now,1);
    } else if (phase === 'active') {
      // Holding both pinches reopens placement.
      if (pinched.length >= 2 && !carry) {
        if (!bothSince) bothSince = now;
        if (now-bothSince > 900) { bothSince = 0; rePlace(now); }
        else if (now-bothSince > 250) hint('继续捏住，重新调整场景',now,.5);
      } else bothSince = 0;
      if (phase === 'active') updateCarry(samples,now,dt);
      for (const [source,sample] of phase === 'active' ? tracked : []) {
        const {state,palm} = sample, carrying = carry?.source === source;
        const tip = toRoom(sample.point), d = roomScale*tip.distanceTo(head);
        if (d < nearestDistance) { nearest = tip; nearestDistance = d; }
        if (!state.down && !carrying && now > state.quietUntil) goldfish.touchFish(tip);
        // A pinch made palm-up belongs to the plane or to Quest's own menu.
        if (sample.pressed && pinched.length === 1 && !carrying && !(source.hand && palm?.level)) state.action = 'fish';
        if (sample.released && state.action === 'fish') {
          state.action = null;
          if (goldfish.count >= 10) hint('金鱼已经够多了',now,2);
          else {
            goldfish.releaseFish(toRoom(sample.pinch));
            // Do not pop the new fish with the hand that just made it.
            state.quietUntil = now+2600;
            if (!goldfish.busy && goldfish.count < 5) hint('再放 '+(5-goldfish.count)+' 条，她会起身',now,1.8);
          }
        }
      }
    }

    if (phase === 'revealing') {
      const progress = T.MathUtils.clamp((now-phaseStart)/2200,0,1);
      reveal.value = progress*progress*(3-2*progress);
      if (progress >= 1) {
        phase = 'active'; clearActions(); bothSince = 0;
        hint(controller ? '扣扳机放金鱼 · 按住侧键拿纸飞机，丢给她\n双扳机按住不放可重新调整'
          : '捏一下放金鱼 · 掌心朝上托出纸飞机，丢给她\n双手捏住不放可重新调整',now,9);
      }
    } else if (phase === 'clearing') {
      reveal.value = Math.max(0,1-(now-phaseStart)/400);
      if (reveal.value === 0) { phase = 'placing'; locked = false; clearActions(); }
    } else reveal.value = phase === 'active' ? 1 : 0;

    updateBeads(samples,phase === 'active');
    footprint.visible = (phase === 'placing' && arrival === 1) || phase === 'clearing';
    beam.visible = beam.visible && arrival === 1;
    footprint.position.set(pivot.x,0,pivot.z);
    particles.visible = phase !== 'active';
    particleMaterial.uniforms.time.value = now/1000;
    particleMaterial.uniforms.gather.value = reveal.value;
    particleMaterial.uniforms.alpha.value = .72*(1-reveal.value)*T.MathUtils.smoothstep(arrival,0,.12);
    particleMaterial.uniforms.scatter.value = calm ? 0 : 1-arrival;
    veil.material.uniforms.amount.value = 1-T.MathUtils.smoothstep(arrival,.12,.62);
    veil.visible = veil.material.uniforms.amount.value > 0;
    drawHands(frame,sources.filter(source => source.hand));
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
    leavePage.undo();
    label.visible = veil.visible = handPlane.visible = footprint.visible = beam.visible = particles.visible = false;
    scaling = carry = null; bothSince = hintUntil = 0; drawnHint = null; selecting.clear();
    updateBeads([],false); drawHands(null,[]);
    reveal.value = 1; phase = 'placing'; phaseStart = 0;
    session = base = placedSpace = null;
    locked = candidate = false; active = null; lastTime = 0;
    hands.clear(); placementOrigin.set(0,0,0); placementRotation.identity();
    button.disabled = false; status.textContent = '';
    requestAnimationFrame(() => render());
  }

  // Page side: the picture breaks into motes before the headset takes over.
  // Kept well under the few seconds a click may wait before asking for MR.
  const LEAVE = 1100;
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
        wait:(1-y/N)*.22+Math.random()*.25});
    }
    const start = performance.now();
    return new Promise(done => {
      let finished = false;
      const draw = () => {
        if (finished || !veilCanvas.isConnected) return;
        const t = Math.min(1,(performance.now()-start)/LEAVE);
        ctx.clearRect(0,0,veilCanvas.width,veilCanvas.height);
        for (const m of motes) {
          const k = calm ? t : Math.max(0,Math.min(1,(t-m.wait)/(1-m.wait))), e = calm ? 0 : k*k*(3-2*k);
          if (k >= 1) continue;
          const side = (size+.6)*(1-.8*e), inset = (size-side)/2;
          ctx.globalAlpha = 1-k*k;
          ctx.drawImage(shot,m.x*cell,m.y*cell,cell,cell,
            rect.left+m.x*size+inset+m.dx*e,rect.top+m.y*size+inset+m.dy*e,side,side);
        }
        ctx.globalAlpha = 1;
        if (t < 1) requestAnimationFrame(draw);
      };
      draw();
      // A timer, so a paused page can never hold up the request itself.
      setTimeout(() => {
        finished = true; ctx.globalAlpha = 1; ctx.clearRect(0,0,veilCanvas.width,veilCanvas.height);
        ctx.fillStyle = '#a8b1a3'; ctx.font = '16px system-ui,sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('正在走进教室…',innerWidth/2,innerHeight/2);
        done();
      },LEAVE);
    });
  }
  leavePage.undo = () => {
    document.querySelector('#mr-leaving')?.remove();
    document.body.classList.remove('entering-mr');
  };

  button.onclick = async () => {
    button.disabled = true;
    try {
      await leavePage();
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking']
      });
      xr.enabled = true; xr.setReferenceSpaceType('local-floor');
      await xr.setSession(session);
      session.addEventListener('end', restore, {once:true});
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
  button.title = 'MR v9 · 指向地面，捏一下放置教室';
})();

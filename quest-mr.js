(() => {
  const button = document.querySelector('#enter-mr');
  const status = document.querySelector('#status');
  if (!navigator.xr) return;
  navigator.xr.isSessionSupported('immersive-ar').then(ok => {
    button.hidden = !ok;
    if (ok) status.textContent = 'MR v6 · 指向地面选位 · 双手捏合缩放 · 点击确认';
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
  let scaling = null, suppressPlacement = false;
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
  const savedBackground = scene.background;
  const savedAlpha = renderer.getClearAlpha();
  let session, base, placedSpace, lastTime = 0, locked = false;
  let fishSelected = false;
  let candidate = false, active = null, lastMessage = '', noticeUntil = 0;

  const ui = new T.Group();
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 1024; labelCanvas.height = 160;
  const labelTexture = new T.CanvasTexture(labelCanvas);
  const label = new T.Mesh(new T.PlaneGeometry(.30, .042),
    new T.MeshBasicMaterial({map: labelTexture, transparent: true, depthTest: false}));
  ui.add(label);
  const menu = new T.Mesh(new T.PlaneGeometry(.125, .045),
    new T.MeshBasicMaterial({color: 0xffffff, transparent:true, depthTest:false, depthWrite:false}));
  menu.position.set(.072, -.065, .002); ui.add(menu);
  const exit = new T.Mesh(menu.geometry, menu.material.clone());
  exit.position.set(.072, -.12, .002); ui.add(exit);
  const fishTool = new T.Mesh(menu.geometry, menu.material.clone());
  fishTool.position.set(-.072, -.065, .002); ui.add(fishTool);
  const confirm = new T.Mesh(menu.geometry,menu.material.clone());
  confirm.position.set(-.072,-.065,.002);ui.add(confirm);
  const buttons = [confirm,fishTool,menu,exit];
  for (const [mesh, text] of [[confirm,'确认放置'],[fishTool,'金鱼'],[menu, '调整场景'], [exit, '退出 MR']]) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#253139'; ctx.fillRect(0, 0, 512, 160);
    ctx.fillStyle = '#ffe4bd'; ctx.font = '54px sans-serif';
    ctx.textAlign = 'center'; ctx.fillText(text, 256, 101);
    mesh.material.map = new T.CanvasTexture(canvas); mesh.material.needsUpdate = true;
    mesh.renderOrder = 1001;
  }
  label.renderOrder = 1001;
  ui.visible = false; scene.add(ui);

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
    uniforms:{time:{value:0},gather:{value:0},alpha:{value:.72}},
    vertexShader:`uniform float time,gather;attribute vec3 color;varying vec3 tint;
    void main(){
      tint=color;
      float seed=dot(position,vec3(17.13,41.7,93.1));
      vec3 jitter=vec3(sin(seed+time*.5),cos(seed*1.3+time*.4),sin(seed*.7+time*.6));
      vec3 p=position+jitter*.035*(1.-gather);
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
  const handMaterial = new T.MeshMatcapMaterial({color:0xffdbb6, transparent:true,
    opacity:1, depthTest:false, depthWrite:false});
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
        const radius = T.MathUtils.clamp(pose.radius || .009,.006,.022);
        joints.set(name,{point,radius});
        part.position.copy(point); part.quaternion.identity(); part.scale.setScalar(radius);
        part.updateMatrix(); mesh.setMatrixAt(count++,part.matrix);
      }
      for (const chain of chains) for (let i=1;i<chain.length;i++) {
        const a=joints.get(chain[i-1]), b=joints.get(chain[i]);
        if (!a || !b) continue;
        axis.subVectors(b.point,a.point);
        const length = axis.length(), radius = (a.radius+b.radius)*.52;
        if (length < .0001) continue;
        part.position.copy(a.point).lerp(b.point,.5);
        part.quaternion.setFromUnitVectors(up,axis.normalize());
        part.scale.set(radius,length*.5+radius*.65,radius);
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
          part.scale.set(width*.62,length*.62,width*.24);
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
    const nodes = scene.children.filter(n=>!helpers.has(n) || n===particles || n===footprint);
    for (const node of nodes) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      let saved=savedMatrices.get(node);
      if (!saved) { saved={matrix:new T.Matrix4()}; savedMatrices.set(node,saved); }
      saved.matrix.copy(node.matrix); saved.auto=node.matrixAutoUpdate; saved.visible=node.visible;
      node.matrixAutoUpdate=false;
      node.matrix.premultiply(scaleMatrix); node.matrixWorldNeedsUpdate=true;
      if (phase==='placing' && node!==particles && node!==footprint) node.visible=false;
    }
    fade.visible=candidate && reveal.value<1;
    try { renderer.render(scene,eye); }
    finally {
      fade.visible=false;
      for (const node of nodes) {
        const saved=savedMatrices.get(node);
        node.matrix.copy(saved.matrix); node.matrixAutoUpdate=saved.auto; node.visible=saved.visible;
        node.updateMatrixWorld(true);
      }
    }
  }

  for (const node of [ui,footprint,beam,particles,handOverlay,fade]) helpers.add(node);
  footprint.material.transparent=true; footprint.material.depthTest=false;
  footprint.renderOrder=950; ui.renderOrder=1100;
  function message(text) {

    if (text === lastMessage) return;
    lastMessage = text; status.textContent = text;
    const ctx = labelCanvas.getContext('2d');
    ctx.clearRect(0, 0, 1024, 160);
    ctx.fillStyle = 'rgba(23,33,30,.50)'; ctx.fillRect(0, 0, 1024, 160);
    ctx.fillStyle = '#ffe4ba'; ctx.font = '38px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(text, 512, 95, 990);
    labelTexture.needsUpdate = true;
  }

  function handState(source, frame, space) {
    let state = hands.get(source);
    if (!state) { state = {down: false, armed: false, action: null}; hands.set(source, state); }
    const index = jointPose(frame,source.hand.get('index-finger-tip'), space);
    const thumb = jointPose(frame,source.hand.get('thumb-tip'), space);
    if (!index || !thumb) {
      state.down = false; state.armed = false; state.action = null;
      return null;
    }
    const point = new T.Vector3().copy(index.transform.position);
    const distance = point.distanceTo(thumb.transform.position);
    const wasDown = state.down;
    if (distance > .038) { state.down = false; state.armed = true; }
    else if (distance < .022 && state.armed) state.down = true;
    return {state, point, pressed: !wasDown && state.down,
      released: wasDown && !state.down};
  }

  function pointer(source, frame, space) {
    const pose = frame.getPose(source.targetRaySpace, space);
    if (!pose) return false;
    ray.ray.origin.copy(pose.transform.position);
    ray.ray.direction.set(0, 0, -1).applyQuaternion(pose.transform.orientation);
    return true;
  }

  function aimPlacement(frame, source, viewer) {
    if (!pointer(source, frame, base)) return;
    if (ray.ray.direction.y > -.08) return;
    const hit = ray.ray.intersectPlane(floor, new T.Vector3());
    if (!hit || hit.distanceTo(ray.ray.origin) > 3) return;
    const p = viewer.transform.position;
    placementRotation.setFromAxisAngle(up, Math.atan2(p.x - hit.x, p.z - hit.z));
    const center = new T.Vector3(seat.x, 0, seat.z + .8);
    placementOrigin.copy(hit).sub(center.applyQuaternion(placementRotation));
    placedSpace = base.getOffsetReferenceSpace(new XRRigidTransform(
      placementOrigin, placementRotation));
    candidate = true;
  }

  function rePlace(now) {
    phase = 'clearing'; phaseStart = now;
    locked = true; candidate = true; fishSelected = false; active = null;
    for (const state of hands.values()) state.action = null;
    footprint.visible = true;
    scaling = null; suppressPlacement = true;
  }

  function frame(now, frame) {
    if (!frame || !base) return;
    const viewer = frame.getViewerPose(base);
    if (!viewer) return;
    const dt = lastTime ? Math.min(.08, (now - lastTime) / 1000) : 0;
    lastTime = now;
    const sources = Array.from(session.inputSources).filter(source => source.hand);
    for (const source of hands.keys()) if (!sources.includes(source)) hands.delete(source);
    // Prefer the right hand, retaining the current hand throughout a pinch.
    if (!active || !sources.includes(active) || !hands.get(active)?.down)
      active = sources.find(source => source.handedness === 'right') || sources[0] || null;
    let nearest = null, nearestDistance = .85, tracked = 0;
    const head = goldfish.movingPivots[2].clone().add(seat);
    // Evaluate gestures before changing the placement reference for this frame.
    const space = xr.getReferenceSpace();
    const samples = sources.map(source => [source, handState(source, frame, space)]);
    if (phase==='placing' && samples.filter(([,sample])=>sample?.state.down).length>=2)
      suppressPlacement=true;
    ui.position.copy(viewer.transform.position);
    ui.quaternion.copy(viewer.transform.orientation);
    // Convert the head-following menu into the scene's reference coordinates.
    const matrix = new T.Matrix4().compose(placementOrigin, placementRotation, new T.Vector3(1,1,1));
    if (placedSpace) {
      ui.position.applyMatrix4(matrix.clone().invert());
      ui.quaternion.premultiply(placementRotation.clone().invert());
    }
    ui.translateZ(-.95); ui.translateX(-.40); ui.translateY(-.30);
    fishTool.visible = menu.visible = phase === 'active';
    confirm.visible = phase === 'placing' && candidate;
    const available = buttons.filter(b => b.visible);
    let hovered = null;
    ui.visible = true; ui.updateMatrixWorld(true);
    beam.visible = false;
    for (const [source, sample] of samples) {
      if (!sample) continue;
      tracked++;
      const {state, point, pressed, released} = sample;
      const roomPoint = point.clone().sub(shift).divideScalar(roomScale);
      if (phase === 'active') {
        if (fishSelected) goldfish.touchFish(roomPoint);
        const d = roomScale * roomPoint.distanceTo(head);
        if (d < nearestDistance) { nearest = roomPoint; nearestDistance = d; }
      }
      if (source !== active) continue;
      const hasRay = pointer(source, frame, space);
      const menuHit = hasRay ? ray.intersectObjects(available, false)[0] : null;
      hovered = menuHit?.object;
      if (pressed) {
        if (menuHit) state.action = menuHit.object === confirm ? 'confirm' : menuHit.object === fishTool ? 'toggleFish' : menuHit.object === menu ? 'place' : 'exit';
        else state.action = phase === 'active' && fishSelected ? 'fish' : null;
      }
      if (released) {
        const action = state.action; state.action = null;
        if (action === 'toggleFish' && phase === 'active') {
          fishSelected = !fishSelected;
          continue;
        }
        if (action === 'exit') { session.end(); return; }
        if (action === 'place') { rePlace(now); continue; }
        if (action === 'confirm' && phase === 'placing') { locked = true; phase = 'revealing'; phaseStart = now; }
        if (action === 'fish' && phase === 'active' && fishSelected && !menuHit) {
          goldfish.releaseFish(roomPoint);
          noticeUntil = now + 900;
        }
      }
      
      if (hasRay) {
        const end = menuHit ? menuHit.point : ray.ray.at(.8, new T.Vector3());
        const positions = beam.geometry.attributes.position;
        positions.setXYZ(0, ray.ray.origin.x, ray.ray.origin.y, ray.ray.origin.z);
        positions.setXYZ(1, end.x, end.y, end.z); positions.needsUpdate = true;
        beam.visible = true; beam.frustumCulled = false;
      }
      if (!locked && !suppressPlacement && !state.down && !menuHit) aimPlacement(frame, source, viewer);
    }

    const pinched=samples.filter(([,sample])=>sample?.state.down);
    if (phase==='placing' && pinched.length>=2) {
      const distance=pinched[0][1].point.distanceTo(pinched[1][1].point);
      if (!scaling && distance>.06) scaling={distance,scale:roomScale};
      if (scaling) {
        roomScale=T.MathUtils.clamp(scaling.scale*distance/scaling.distance,.15,1.3);
        shift.copy(pivot).multiplyScalar(1-roomScale);
        scaleMatrix.makeScale(roomScale,roomScale,roomScale).setPosition(shift);
      }
      suppressPlacement=true;
      for(const state of hands.values())state.action=null;
    }
    if (phase==='placing' && !pinched.length) {scaling=null;suppressPlacement=false;}
    if (phase === 'revealing') {
      const progress = T.MathUtils.clamp((now-phaseStart)/2200,0,1);
      reveal.value = progress*progress*(3-2*progress);
      if (progress >= 1) {
        phase = 'active';
        // A pinch started during appearance cannot release a fish later.
        for (const state of hands.values()) state.action = null;
      }
    } else if (phase === 'clearing') {
      reveal.value = Math.max(0,1-(now-phaseStart)/400);
      if (reveal.value === 0) {
        phase = 'placing'; locked = false; active = null;
        for (const state of hands.values()) state.action = null;
      }
    } else reveal.value = phase === 'active' ? 1 : 0;
    for (const b of buttons)
      b.material.color.setHex(b === hovered ? 0xffdfa0 : b === fishTool && fishSelected ? 0x9ae4ba : 0xffffff);
    footprint.visible = candidate && (phase === 'placing' || phase === 'clearing');
    footprint.position.set(seat.x,0,seat.z+.8);
    particles.visible=candidate && phase!=='active';
    particleMaterial.uniforms.time.value=now/1000;
    particleMaterial.uniforms.gather.value=reveal.value;
    particleMaterial.uniforms.alpha.value=.72*(1-reveal.value);
    // Joint samples and the renderer use the same reference space for this frame.
    drawHands(frame,sources);
    if (!tracked) message('请把双手放到面前');
    else if (phase === 'placing')
      message(scaling ? '缩放 '+Math.round(roomScale*100)+'%' : candidate ? '双手捏合缩放 · 确认放置' : '指向地面选位');
    else if (phase === 'revealing') message('教室正在显现');
    else if (phase === 'clearing') message('正在调整场景');
    else if (!fishSelected) message('选择「金鱼」开启互动');
    else message(now < noticeUntil ? '手势已识别' : '捏合松开放鱼');
    if (phase === 'active') {
      paperPlane.update(dt);
      if (!paperPlane.active) goldfish.lookAt = !goldfish.busy ? nearest : null;
      goldfish.update(dt); elapsed.value += dt;
      if (windEnabled) vegetation.userData.wind.value += dt;
      updateSceneDetails();
    } else {
      goldfish.lookAt = null;
      sceneAudio.setMemory(0);
    }
    renderRoom();
    if (placedSpace && space!==placedSpace) xr.setReferenceSpace(placedSpace);
  }

  function restore() {
    renderer.setAnimationLoop(null); xr.setReferenceSpace(null); xr.enabled = false;
    scene.background = savedBackground; renderer.setClearAlpha(savedAlpha);
    shader.uniforms.mrView.value = 0; goldfish.lookAt = null;
    ui.visible = footprint.visible = beam.visible = particles.visible = false;
    scaling=null;suppressPlacement=false;
    drawHands(null,[]); fishSelected = false;
    reveal.value = 1; phase = 'placing'; phaseStart = 0;
    session = base = placedSpace = null;
    locked = candidate = false; active = null; lastTime = 0;
    hands.clear(); placementOrigin.set(0,0,0); placementRotation.identity();
    button.disabled = false; lastMessage = ''; status.textContent = '';
    requestAnimationFrame(() => render());
  }

  button.onclick = async () => {
    button.disabled = true;
    try {
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['local-floor', 'hand-tracking']
      });
      xr.enabled = true; xr.setReferenceSpaceType('local-floor');
      await xr.setSession(session);
      session.addEventListener('end', restore, {once:true});
      base = xr.getReferenceSpace();
      scene.background = null; renderer.setClearAlpha(0);
      shader.uniforms.mrView.value = 1;
      phase = 'placing'; reveal.value = 0;
      renderer.setAnimationLoop(frame);
    } catch (error) {
      if (session) await session.end().catch(() => {});
      restore(); status.textContent = '无法进入 MR，请检查手部追踪权限。' + error.message;
    }
  };
  button.title = 'MR v6 · 指向地面，捏合并松开确认教室位置';
})();

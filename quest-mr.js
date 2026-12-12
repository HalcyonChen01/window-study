(() => {
  const button = document.querySelector('#enter-mr');
  const status = document.querySelector('#status');
  if (!navigator.xr) return;
  navigator.xr.isSessionSupported('immersive-ar').then(ok => {
    button.hidden = !ok;
    if (ok) status.textContent = 'MR v3 · 指向地面，捏合并松开确认位置';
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
  const preparedNodes = new WeakSet();
  const reveal = {value: 1};
  let phase = 'placing', phaseStart = 0;
  const changedMaterials = new Map();
  // One uniform fades the authored materials without replacing their existing shaders.
  function prepareNode(node) {
    if (preparedNodes.has(node)) return;
    preparedNodes.add(node);
    node.traverse(object => {
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material || changedMaterials.has(material)) continue;
      const compile = material.onBeforeCompile;
      const cacheKey = material.customProgramCacheKey;
      changedMaterials.set(material, {compile, cacheKey});
      material.onBeforeCompile = function(program, renderer) {
        compile.call(this, program, renderer);
        program.uniforms.mrAppearance = reveal;
        program.fragmentShader = 'uniform float mrAppearance;\n' + program.fragmentShader;
        program.fragmentShader = program.fragmentShader.replace(/void main\s*\(\s*\)\s*{/, match =>
          match + '\nif(mrAppearance < 1. && (mrAppearance <= 0. || fract(dot(floor(gl_FragCoord.xy),vec2(.754877666,.569840296))) > mrAppearance)) discard;\n');
      };
      material.customProgramCacheKey = function() {
        return cacheKey.call(this) + ':mr-appearance-v3';
      };
      material.needsUpdate = true;
    }
    });
  }
  const savedBackground = scene.background;
  const savedAlpha = renderer.getClearAlpha();
  let session, base, placedSpace, lastTime = 0, locked = false;
  let candidate = false, active = null, lastMessage = '', noticeUntil = 0;

  const ui = new T.Group();
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 1024; labelCanvas.height = 160;
  const labelTexture = new T.CanvasTexture(labelCanvas);
  const label = new T.Mesh(new T.PlaneGeometry(.68, .106),
    new T.MeshBasicMaterial({map: labelTexture, transparent: true, depthTest: false}));
  ui.add(label);
  const menu = new T.Mesh(new T.PlaneGeometry(.21, .065),
    new T.MeshBasicMaterial({color: 0xd9c995, depthTest: false}));
  menu.position.set(-.13, -.10, .002); ui.add(menu);
  const exit = new T.Mesh(menu.geometry, menu.material.clone());
  exit.position.set(.13, -.10, .002); ui.add(exit);
  for (const [mesh, text] of [[menu, '重新放置'], [exit, '退出 MR']]) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#d9c995'; ctx.fillRect(0, 0, 512, 160);
    ctx.fillStyle = '#17211e'; ctx.font = '54px sans-serif';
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


  const outline = new T.Group();
  const outlineMaterial = new T.LineBasicMaterial({
    color: 0xffd599, transparent: true, opacity: .7, depthWrite: false
  });
  function outlinePath(points) {
    const line = new T.Line(new T.BufferGeometry().setFromPoints(
      points.map(p => new T.Vector3(...p))), outlineMaterial);
    outline.add(line);
  }
  const left = seat.x - 1, right = seat.x + 1, back = seat.z - .2;
  outlinePath([[left,0,back],[left,2.1,back],[right,2.1,back],[right,0,back]]);
  outlinePath([[left,.85,back],[right,.85,back]]);
  for (const x of [left+.5,left+1,left+1.5])
    outlinePath([[x,.85,back],[x,2.1,back]]);
  outlinePath([[right,0,back],[right,1.9,back],[right,1.6,back+1],[right,0,back+1]]);
  const personMarker = new T.Mesh(new T.RingGeometry(.13,.15,32),
    new T.MeshBasicMaterial({color:0xffd599, side:T.DoubleSide, transparent:true, opacity:.8}));
  personMarker.rotation.x = -Math.PI/2;
  personMarker.position.set(seat.x,.03,seat.z+.15);
  outline.add(personMarker);
  outline.visible = false; scene.add(outline);

  // Hand bones are drawn after the room with depth testing disabled.
  const handModels = new Map();
  const handMaterial = new T.LineBasicMaterial({
    color:0xffe5bd, transparent:true, opacity:.92, depthTest:false, depthWrite:false
  });
  const tipMaterial = new T.MeshBasicMaterial({
    color:0xfff0d9, transparent:true, opacity:.95, depthTest:false, depthWrite:false
  });
  const chains = [
    ['wrist','thumb-metacarpal','thumb-phalanx-proximal','thumb-phalanx-distal','thumb-tip'],
    ...['index','middle','ring','pinky'].map(finger => ['wrist',finger+'-finger-metacarpal',
      finger+'-finger-phalanx-proximal',finger+'-finger-phalanx-intermediate',
      finger+'-finger-phalanx-distal',finger+'-finger-tip'])
  ];
  const handOverlay = new T.Scene();
  function drawHands(frame, sources) {
    for (const model of handModels.values()) model.group.visible = false;
    const space = xr.getReferenceSpace();
    for (const source of sources) {
      let model = handModels.get(source);
      if (!model) {
        const group = new T.Group();
        const edges = chains.reduce((sum, chain) => sum+chain.length-1,0);
        const positions = new T.BufferAttribute(new Float32Array(edges*6),3);
        const lines = new T.LineSegments(new T.BufferGeometry().setAttribute('position',positions),handMaterial);
        lines.frustumCulled = false; group.add(lines);
        const fingertips = ['thumb-tip','index-finger-tip'].map(name => {
          const mesh = new T.Mesh(new T.SphereGeometry(.009,8,6),tipMaterial);
          group.add(mesh); return {name,mesh};
        });
        handOverlay.add(group); model = {group,positions,lines,fingertips};
        handModels.set(source,model);
      }
      const poses = new Map();
      for (const name of new Set(chains.flat())) {
        const joint = source.hand.get(name);
        if (joint) {
          const pose = frame.getJointPose(joint,space);
          if (pose) poses.set(name,pose.transform.position);
        }
      }
      let count = 0;
      for (const chain of chains) for (let i=1;i<chain.length;i++) {
        const a = poses.get(chain[i-1]), b = poses.get(chain[i]);
        if (!a || !b) continue;
        model.positions.setXYZ(count++,a.x,a.y,a.z);
        model.positions.setXYZ(count++,b.x,b.y,b.z);
      }
      model.positions.needsUpdate = true;
      model.lines.geometry.setDrawRange(0,count);
      for (const {name,mesh} of model.fingertips) {
        mesh.visible = poses.has(name);
        if (mesh.visible) mesh.position.copy(poses.get(name));
      }
      model.group.visible = count > 0;
    }
    for (const [source,model] of handModels) if (!sources.includes(source)) {
      handOverlay.remove(model.group); model.lines.geometry.dispose();
      model.fingertips.forEach(({mesh}) => mesh.geometry.dispose());
      handModels.delete(source);
    }
  }

  function renderRoom() {
    const worldNodes = scene.children.filter(node => !helpers.has(node));
    worldNodes.forEach(prepareNode);
    const hidden = phase === 'placing';
    const visibility = worldNodes.map(node => node.visible);
    if (hidden) worldNodes.forEach(node => node.visible=false);
    renderer.render(scene,eye);
    worldNodes.forEach((node,i) => node.visible=visibility[i]);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(handOverlay,eye);
    renderer.autoClear = autoClear;
  }

  for (const node of [ui,footprint,beam,outline]) helpers.add(node);

  function message(text) {
    if (text === lastMessage) return;
    lastMessage = text; status.textContent = text;
    const ctx = labelCanvas.getContext('2d');
    ctx.clearRect(0, 0, 1024, 160);
    ctx.fillStyle = 'rgba(23,33,30,.92)'; ctx.fillRect(0, 0, 1024, 160);
    ctx.fillStyle = '#ffe4ba'; ctx.font = '38px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(text, 512, 95);
    labelTexture.needsUpdate = true;
  }

  function handState(source, frame, space) {
    let state = hands.get(source);
    if (!state) { state = {down: false, armed: false, action: null}; hands.set(source, state); }
    const index = frame.getJointPose(source.hand.get('index-finger-tip'), space);
    const thumb = frame.getJointPose(source.hand.get('thumb-tip'), space);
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
    xr.setReferenceSpace(placedSpace);
    candidate = true;
  }

  function rePlace(now) {
    phase = 'clearing'; phaseStart = now;
    locked = true; candidate = false; active = null;
    for (const state of hands.values()) state.action = null;
    footprint.visible = false;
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
    ui.position.copy(viewer.transform.position);
    ui.quaternion.copy(viewer.transform.orientation);
    // Convert the head-following menu into the scene's reference coordinates.
    const matrix = new T.Matrix4().compose(placementOrigin, placementRotation, new T.Vector3(1,1,1));
    if (placedSpace) {
      ui.position.applyMatrix4(matrix.clone().invert());
      ui.quaternion.premultiply(placementRotation.clone().invert());
    }
    ui.translateZ(-.75); ui.translateY(-.19);
    ui.visible = true; ui.updateMatrixWorld(true);
    beam.visible = false;
    for (const [source, sample] of samples) {
      if (!sample) continue;
      tracked++;
      const {state, point, pressed, released} = sample;
      if (phase === 'active') {
        goldfish.touchFish(point);
        const d = point.distanceTo(head);
        if (d < nearestDistance) { nearest = point; nearestDistance = d; }
      }
      if (source !== active) continue;
      const hasRay = pointer(source, frame, space);
      const menuHit = hasRay ? ray.intersectObjects([menu, exit], false)[0] : null;
      if (pressed) {
        if (menuHit) state.action = menuHit.object === menu ? 'place' : 'exit';
        else state.action = phase === 'active' ? 'fish' : phase === 'placing' && candidate ? 'confirm' : null;
      }
      if (released) {
        const action = state.action; state.action = null;
        if (action === 'exit') { session.end(); return; }
        if (action === 'place') { rePlace(now); continue; }
        if (action === 'confirm' && phase === 'placing') { locked = true; phase = 'revealing'; phaseStart = now; }
        if (action === 'fish' && phase === 'active') {
          goldfish.releaseFish(point.clone());
          noticeUntil = now + 900;
        }
      }
      if (!locked && !state.down && !menuHit) aimPlacement(frame, source, viewer);
      if (hasRay) {
        const end = menuHit ? menuHit.point : ray.ray.at(.8, new T.Vector3());
        const positions = beam.geometry.attributes.position;
        positions.setXYZ(0, ray.ray.origin.x, ray.ray.origin.y, ray.ray.origin.z);
        positions.setXYZ(1, end.x, end.y, end.z); positions.needsUpdate = true;
        beam.visible = true; beam.frustumCulled = false;
      }
    }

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
        phase = 'placing'; locked = candidate = false; active = null;
        for (const state of hands.values()) state.action = null;
      }
    } else reveal.value = phase === 'active' ? 1 : 0;
    footprint.visible = phase === 'placing' && candidate;
    footprint.position.set(seat.x,0,seat.z+.8);
    outline.visible = candidate && (phase === 'placing' || phase === 'revealing');
    outlineMaterial.opacity = phase === 'revealing' ? .7*(1-reveal.value) : .7;
    personMarker.material.opacity = outlineMaterial.opacity;
    if (!tracked) message('未追踪到手 · 请把双手放到面前并张开');
    else if (phase === 'placing')
      message(candidate ? '捏合并松开确认位置 · 右手指向地面调整' : '请用手指向附近地面');
    else if (phase === 'revealing') message('位置已确认 · 教室正在显现');
    else if (phase === 'clearing') message('正在重新放置');
    else message(now < noticeUntil ? '手势已识别' : '捏合松开放鱼 · 指向下方按钮重新放置');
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
    drawHands(frame,sources);
    renderRoom();
  }

  function restore() {
    renderer.setAnimationLoop(null); xr.setReferenceSpace(null); xr.enabled = false;
    scene.background = savedBackground; renderer.setClearAlpha(savedAlpha);
    shader.uniforms.mrView.value = 0; goldfish.lookAt = null;
    ui.visible = footprint.visible = beam.visible = outline.visible = false;
    for (const model of handModels.values()) model.group.visible=false;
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
  button.title = 'MR v3 · 指向地面，捏合并松开确认教室位置';
})();

(() => {
  const button = document.querySelector('#enter-mr');
  const status = document.querySelector('#status');
  if (!navigator.xr) return;
  navigator.xr.isSessionSupported('immersive-ar').then(ok => {
    button.hidden = !ok;
    if (ok) status.textContent = 'MR v2 · 指向地面，捏合并松开确认位置';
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

  function rePlace() {
    locked = false; candidate = false; active = null;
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
      if (locked) {
        goldfish.touchFish(point);
        const d = point.distanceTo(head);
        if (d < nearestDistance) { nearest = point; nearestDistance = d; }
      }
      if (source !== active) continue;
      const hasRay = pointer(source, frame, space);
      const menuHit = hasRay ? ray.intersectObjects([menu, exit], false)[0] : null;
      if (pressed) {
        if (menuHit) state.action = menuHit.object === menu ? 'place' : 'exit';
        else state.action = locked ? 'fish' : candidate ? 'confirm' : null;
      }
      if (released) {
        const action = state.action; state.action = null;
        if (action === 'exit') { session.end(); return; }
        if (action === 'place') { rePlace(); continue; }
        if (action === 'confirm') { locked = true; noticeUntil = now + 1800; }
        if (action === 'fish') {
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
    footprint.visible = !locked && candidate;
    footprint.position.set(seat.x, 0, seat.z + .8);
    if (!tracked) message('未追踪到手 · 请把双手放到面前并张开');
    else if (!locked) message(candidate ? '捏合并松开确认位置 · 右手指向地面调整' : '请用手指向附近地面');
    else message(now < noticeUntil ? '手势已识别 · 教室位置已固定' : '捏合松开放鱼 · 指向下方按钮重新放置');
    paperPlane.update(dt);
    if (!paperPlane.active) goldfish.lookAt = locked && !goldfish.busy ? nearest : null;
    goldfish.update(dt); elapsed.value += dt;
    if (windEnabled) vegetation.userData.wind.value += dt;
    updateSceneDetails();
    renderer.render(scene, eye);
  }

  function restore() {
    renderer.setAnimationLoop(null); xr.setReferenceSpace(null); xr.enabled = false;
    scene.background = savedBackground; renderer.setClearAlpha(savedAlpha);
    shader.uniforms.mrView.value = 0; goldfish.lookAt = null;
    ui.visible = footprint.visible = beam.visible = false;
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
      renderer.setAnimationLoop(frame);
    } catch (error) {
      if (session) await session.end().catch(() => {});
      restore(); status.textContent = '无法进入 MR，请检查手部追踪权限。' + error.message;
    }
  };
  button.title = 'MR v2 · 指向地面，捏合并松开确认教室位置';
})();

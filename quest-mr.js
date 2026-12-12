(() => {
 const button=document.querySelector('#enter-mr'), status=document.querySelector('#status');
 if(!navigator.xr)return;
 navigator.xr.isSessionSupported('immersive-ar').then(ok=>{button.hidden=!ok;if(ok)status.textContent='进入 MR 后，面向希望放置教室的位置，捏合一次固定，再捏合放鱼。';}).catch(()=>{});
 const xr=renderer.xr, eye=new T.PerspectiveCamera(70,1,.035,20);
 const direction=new T.Vector3(), rotation=new T.Quaternion(), up=new T.Vector3(0,1,0);
 const seat=figure.position, tip=new T.Vector3();
 let session,base,locked=false,previewReady=false,last=0;
 const bg=scene.background, clearAlpha=renderer.getClearAlpha();
 function select(event){
   if(!event.inputSource.hand || !previewReady)return;
   if(!locked){locked=true;return;}
   const joint=event.inputSource.hand.get('index-finger-tip');
   const pose=event.frame.getJointPose(joint,xr.getReferenceSpace());
   if(!pose)return;
   tip.copy(pose.transform.position);
   if(Math.abs(tip.x-seat.x)<=1 && tip.z>=seat.z && tip.z<=seat.z+2)
     goldfish.releaseFish(tip);
 }
 function frame(now,frame){
   if(!frame || !base)return;
   const viewer=frame.getViewerPose(base);
   if(!viewer)return;
   if(!locked){
     const {position,orientation}=viewer.transform;
     direction.set(0,0,-1).applyQuaternion(orientation);
     rotation.setFromAxisAngle(up,Math.atan2(-direction.x,-direction.z));
     // Viewer stands near the open edge, facing the seated figure.
     const origin=new T.Vector3(seat.x,0,seat.z+1.6).applyQuaternion(rotation);
     xr.setReferenceSpace(base.getOffsetReferenceSpace(new XRRigidTransform({
       x:position.x-origin.x,y:0,z:position.z-origin.z
     },rotation)));
     previewReady=true;
   }
   const dt=last?Math.min(.08,(now-last)/1000):0;
   last=now;
   let nearest=null, distance=.85;
   const head=goldfish.movingPivots[2].clone().add(seat);
   for(const source of session.inputSources){
     if(!locked || !source.hand)continue;
     const joint=frame.getJointPose(source.hand.get('index-finger-tip'),xr.getReferenceSpace());
     if(!joint)continue;
     tip.copy(joint.transform.position);
     goldfish.touchFish(tip);
     const d=tip.distanceTo(head);
     if(d<distance){nearest=tip.clone();distance=d;}
   }
   paperPlane.update(dt);
   if(!paperPlane.active)goldfish.lookAt=goldfish.busy?null:nearest;
   goldfish.update(dt);
   elapsed.value+=dt;
   if(windEnabled)vegetation.userData.wind.value+=dt;
   updateSceneDetails();
   renderer.render(scene,eye);
 }
 function restore(){
   renderer.setAnimationLoop(null);
   xr.setReferenceSpace(null);
   xr.enabled=false;
   shader.uniforms.mrView.value=0;scene.background=bg;
   renderer.setClearAlpha(clearAlpha);
   goldfish.lookAt=null;
   session=base=null;locked=previewReady=false;last=0;
   button.disabled=false;status.textContent='';
   requestAnimationFrame(()=>render());
 }
 button.onclick=async()=>{
   button.disabled=true;
   try{
     session=await navigator.xr.requestSession('immersive-ar',{requiredFeatures:['local-floor','hand-tracking']});
     xr.enabled=true;xr.setReferenceSpaceType('local-floor');
     await xr.setSession(session);
     session.addEventListener('end',restore,{once:true});
     base=xr.getReferenceSpace();
     shader.uniforms.mrView.value=1;scene.background=null;renderer.setClearAlpha(0);
     session.addEventListener('select',select);
     renderer.setAnimationLoop(frame);
   }catch(error){
     if(session)await session.end().catch(()=>{});
     restore();status.textContent='无法进入 MR，请检查手部追踪和空间权限。'+error.message;
   }
 };
 button.title='站在入口，面向教室，捏合确认位置。再次捏合放鱼。';
})();

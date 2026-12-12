function decodeBakedSurfels(T, asset){
  const encoded=atob(asset.data);
  if(asset.version!==1 || encoded.length!==asset.count*16)throw Error('点片资源不完整');
  const bytes=Uint8Array.from(encoded,c=>c.charCodeAt(0));
  const data=new DataView(bytes.buffer);
  const center=new Float32Array(asset.count*3), axis=new Int8Array(asset.count*3);
  const tint=new Float32Array(asset.count*3), occlusion=new Uint8Array(asset.count*3);
  const radius=new Float32Array(asset.count);
  const linear=Array.from({length:256},(_,i)=>T.ColorManagement.toWorkingColorSpace(
    new T.Color(i/255,i/255,i/255),T.SRGBColorSpace).r);
  for(let i=0;i<asset.count;i++){
    const start=i*16;
    for(let k=0;k<3;k++){
      const j=i*3+k;
      center[j]=asset.min[k]+asset.span[k]*data.getUint16(start+k*2,true)/65535;
      axis[j]=data.getInt8(start+6+k);
      tint[j]=linear[bytes[start+9+k]];
      occlusion[j]=bytes[start+13+k];
    }
    radius[i]=bytes[start+12]/4096;
  }
  const quad=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2,2));
  const actor=new Uint8Array(asset.count);
  if(asset.figureRange)actor.fill(1,...asset.figureRange);
  quad.setAttribute('actor',new T.InstancedBufferAttribute(actor,1));
  const influence=new Uint8Array(asset.count*3);
  influence.set(Uint8Array.from(atob(asset.actorWeights),c=>c.charCodeAt(0)),asset.figureRange[0]*3);
  quad.setAttribute('rigWeight',new T.InstancedBufferAttribute(influence,3,true));
  for(const [name,values,size,normalized] of [
    ['center',center,3,false],['axis',axis,3,true],['tint',tint,3,false],
    ['occlusion',occlusion,3,true],['radius',radius,1,false]
  ])quad.setAttribute(name,new T.InstancedBufferAttribute(values,size,normalized));
  quad.instanceCount=asset.count;
  return {quad};
}

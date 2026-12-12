function makeSeatedCharacter(T, data){
  function unpack(str,Type){
    const bytes=Uint8Array.from(atob(str),c=>c.charCodeAt(0));
    return new Type(bytes.buffer);
  }
  const geo=new T.BufferGeometry();
  for(const [name,width] of [['position',3],['normal',3],['uv',2]]){
    geo.setAttribute(name,new T.BufferAttribute(unpack(data[name],Float32Array),width));
  }
  geo.setIndex(new T.BufferAttribute(unpack(data.index,Uint16Array),1));
  geo.setAttribute('rigWeight',new T.BufferAttribute(unpack(data.influence,Uint8Array),3,true));
  const rgb=unpack(data.atlas,Uint8Array),rgba=new Uint8Array(512*512*4);
  for(let i=0;i<512*512;i++){
    rgba[i*4]=rgb[i*3];rgba[i*4+1]=rgb[i*3+1];rgba[i*4+2]=rgb[i*3+2];rgba[i*4+3]=255;
  }
  const atlas=new T.DataTexture(rgba,512,512);
  atlas.wrapS=atlas.wrapT=T.RepeatWrapping;
  atlas.magFilter=T.LinearFilter;atlas.minFilter=T.LinearMipmapLinearFilter;
  atlas.generateMipmaps=true;atlas.colorSpace=T.SRGBColorSpace;atlas.needsUpdate=true;
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({map:atlas,color:new T.Color(.8,.8,.8),roughness:.99}));
  mesh.name='Seated character';return mesh;
}

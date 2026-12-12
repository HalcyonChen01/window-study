'use strict';

function createSceneAudio(){
  const button=document.querySelector('#sound');
  const music=document.querySelector('#bg-music');
  const children=document.querySelector('#memory-voices');
  let enabled=true,unlocked=false,context=null,master=null,noise=null;
  let memoryTarget=0,memoryLevel=0,lastFrame=0,lastSpawn=-1,lastPop=-1;
  const voices=new Set();
  music.volume=0;children.volume=0;

  function syncButton(){
    const audible=enabled&&unlocked;
    button.setAttribute('aria-pressed',String(audible));
    button.textContent=audible?'声音 开':'声音 关';
    button.title=audible?'关闭背景音乐和音效':'开启背景音乐和音效';
  }

  function initContext(){
    if(context)return;
    const AudioContext=window.AudioContext||window.webkitAudioContext;
    if(!AudioContext)return;
    context=new AudioContext();
    master=context.createGain();master.gain.value=enabled?.55:0;
    const limiter=context.createDynamicsCompressor();
    limiter.threshold.value=-20;limiter.knee.value=18;limiter.ratio.value=4;
    limiter.attack.value=.004;limiter.release.value=.16;
    master.connect(limiter).connect(context.destination);
    noise=context.createBuffer(1,Math.ceil(context.sampleRate*.20),context.sampleRate);
    const samples=noise.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
  }

  function startMedia(){
    for(const track of [music,children]){
      if(track.getAttribute('src')&&track.paused)track.play().catch(()=>{
        button.title='音频未能播放，点击重试';
        console.warn('Could not play audio:',track.getAttribute('src'),track.error?.message||'Playback was blocked');
      });
    }
  }

  function unlock(){
    if(!enabled||document.hidden)return;
    try{initContext();context?.resume().catch(()=>{});}catch(error){console.warn('Sound effects unavailable',error);}
    unlocked=true;startMedia();syncButton();
  }

  function gesture(event){
    if(event.target.closest?.('#sound'))return;
    if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;
    if(!unlocked&&enabled)unlock();
  }
  document.addEventListener('pointerdown',gesture,{capture:true});
  document.addEventListener('keydown',gesture,{capture:true});
  button.onclick=()=>{
    if(!unlocked){enabled=true;unlock();return;}
    enabled=!enabled;
    if(master&&context)master.gain.setTargetAtTime(enabled?.55:0,context.currentTime,.04);
    if(enabled)unlock();
    else{
      music.pause();children.pause();music.volume=children.volume=0;
      for(const source of voices){try{source.stop();}catch{}}
    }
    syncButton();
  };

  // All media use local HTMLAudioElements so file:// previews can play them
  // without fetching or routing cross-origin media through Web Audio.
  function fade(now){
    const dt=lastFrame?Math.min(1,(now-lastFrame)/1000):0;lastFrame=now;
    const rate=memoryTarget>memoryLevel?1.5:.85;
    memoryLevel+=(memoryTarget-memoryLevel)*(1-Math.exp(-rate*dt));
    if(enabled&&unlocked&&!document.hidden){
      const voiceVolume=memoryLevel*.14;
      children.volume=voiceVolume<.001?0:voiceVolume;
      const musicTarget=.20-.11*memoryLevel;
      music.volume+=(musicTarget-music.volume)*(1-Math.exp(-2*dt));
    }
  }
  // Keep audio fades independent of WebGL frame rate and RAF throttling.
  setInterval(()=>fade(performance.now()),50);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){music.pause();children.pause();context?.suspend().catch(()=>{});}
    else if(enabled&&unlocked)unlock();
  });
  window.addEventListener('pagehide',()=>{
    music.pause();children.pause();context?.suspend().catch(()=>{});
  });

  function voice(source,output,start,duration){
    voices.add(source);
    source.onended=()=>{voices.delete(source);source.disconnect();output.disconnect();};
    source.start(start);source.stop(start+duration);
  }

  function bubble(pop,x=0){
    if(!enabled||!unlocked||!context||context.state!=='running')return;
    const now=context.currentTime;
    if(now-(pop?lastPop:lastSpawn)<(pop?.025:.045))return;
    if(pop)lastPop=now;else lastSpawn=now;
    const pitch=.88+Math.random()*.24;
    const pan=context.createStereoPanner();pan.pan.value=Math.max(-.65,Math.min(.65,x/1.8));
    pan.connect(master);
    const oscillator=context.createOscillator(),gain=context.createGain();
    oscillator.type='sine';
    oscillator.frequency.setValueAtTime((pop?660:390)*pitch,now);
    oscillator.frequency.exponentialRampToValueAtTime((pop?260:690)*pitch,now+(pop?.12:.105));
    gain.gain.setValueAtTime(.0001,now);
    gain.gain.exponentialRampToValueAtTime(pop?.10:.18,now+(pop?.014:.005));
    gain.gain.exponentialRampToValueAtTime(.0001,now+(pop?.19:.24));
    oscillator.connect(gain).connect(pan);
    const duration=pop?.22:.26;
    voice(oscillator,gain,now,duration);
    oscillator.addEventListener('ended',()=>pan.disconnect(),{once:true});
    if(pop){
      const air=context.createBufferSource(),filter=context.createBiquadFilter(),airGain=context.createGain();
      air.buffer=noise;filter.type='bandpass';filter.frequency.value=1400;filter.Q.value=.45;
      airGain.gain.setValueAtTime(.0001,now);
      airGain.gain.exponentialRampToValueAtTime(.018,now+.008);
      airGain.gain.exponentialRampToValueAtTime(.0001,now+.085);
      air.connect(filter).connect(airGain).connect(pan);voice(air,airGain,now,.10);
      air.addEventListener('ended',()=>filter.disconnect(),{once:true});
    }
  }

  syncButton();
  return {
    fishSpawn:x=>bubble(false,x),
    fishPop:x=>bubble(true,x),
    setMemory:level=>{memoryTarget=Math.max(0,Math.min(1,level));}
  };
}

const sceneAudio=createSceneAudio();

'use strict';

// An original, generated bed for when no music file ships with the page:
// sparse felt-piano notes over a slow chord cycle, and wind through the window.
function createAmbience(context,output,random=Math.random){
  const bus=context.createGain(),dry=context.createGain(),wet=context.createGain(),room=context.createConvolver();
  const rate=context.sampleRate,tail=context.createBuffer(2,Math.ceil(rate*3.2),rate);
  for(let c=0;c<2;c++){const d=tail.getChannelData(c);let low=0;
    for(let i=0;i<d.length;i++){low+=((random()*2-1)-low)*.28;d[i]=low*Math.pow(1-i/d.length,2.6);}}
  room.buffer=tail;dry.gain.value=.75;wet.gain.value=.55;
  bus.connect(dry).connect(output);bus.connect(room).connect(wet).connect(output);

  const gust=context.createBuffer(1,rate*6,rate),g=gust.getChannelData(0);let low=0;
  for(let i=0;i<g.length;i++){low+=((random()*2-1)-low)*.06;g[i]=low;}
  // Cross the loop edge so the wind never clicks.
  const edge=rate>>1;for(let i=0;i<edge;i++){const k=i/edge;g[i]=g[i]*k+g[g.length-edge+i]*(1-k);}
  const wind=context.createBufferSource(),windGain=context.createGain(),sway=context.createOscillator(),swayGain=context.createGain();
  wind.buffer=gust;wind.loop=true;wind.loopEnd=(g.length-edge)/rate;
  windGain.gain.value=.16;sway.frequency.value=.07;swayGain.gain.value=.08;
  sway.connect(swayGain).connect(windGain.gain);wind.connect(windGain).connect(output);wind.start();sway.start();

  const hz=n=>440*Math.pow(2,(n-69)/12);
  function note(n,at,level,length=4.5){
    const gain=context.createGain(),soft=context.createBiquadFilter(),pan=context.createStereoPanner();
    soft.type='lowpass';soft.frequency.setValueAtTime(1900,at);soft.frequency.exponentialRampToValueAtTime(500,at+length*.6);
    pan.pan.value=Math.max(-.5,Math.min(.5,(n-67)/30));
    gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(level,at+.018);
    gain.gain.exponentialRampToValueAtTime(level*.35,at+.7);gain.gain.exponentialRampToValueAtTime(.0001,at+length);
    soft.connect(gain).connect(pan).connect(bus);
    [['triangle',1,.8],['sine',2.003,.22]].forEach(([type,ratio,amount],i)=>{
      const osc=context.createOscillator(),mix=context.createGain();
      osc.type=type;osc.frequency.value=hz(n)*ratio;mix.gain.value=amount;
      osc.connect(mix).connect(soft);osc.start(at);osc.stop(at+length+.05);
      osc.onended=()=>{osc.disconnect();mix.disconnect();if(!i){soft.disconnect();gain.disconnect();pan.disconnect();}};
    });
  }
  // Fmaj9, Am7, Dm9, Bbmaj9: bass, then the tones the melody may pick from.
  const chords=[[41,[60,64,67,69,72,76]],[45,[60,64,67,69,72,79]],[38,[60,65,69,72,74,77]],[46,[62,65,69,72,74,81]]];
  const BEAT=.92;let beat=0,next=0,last=-1;
  function schedule(ahead=1.2){
    if(next<context.currentTime)next=context.currentTime+.15;
    while(next<context.currentTime+ahead){
      const [bass,tones]=chords[Math.floor(beat/8)%chords.length],step=beat%8;
      if(step===0){note(bass,next,.17,7);note(bass+12,next+.03,.07,6);}
      if(step===4)note(bass+7,next,.07,5);
      if(step===0||step===3||(step!==7&&random()<.42)){
        let pick=Math.floor(random()*tones.length);if(pick===last)pick=(pick+2)%tones.length;last=pick;
        note(tones[pick],next+random()*.05,.085+random()*.05);
        if(random()<.22)note(tones[(pick+2)%tones.length],next+BEAT/2,.06);
      }
      beat++;next+=BEAT;
    }
  }
  return {schedule};
}

function createSceneAudio(){
  const button=document.querySelector('#sound');
  const music=document.querySelector('#bg-music');
  const children=document.querySelector('#memory-voices');
  let enabled=true,unlocked=false,context=null,master=null,noise=null;
  let ambience=null,bed=null,immersive=false,asleep=false;
  // A headset session marks its page hidden, yet the visitor is right there.
  const away=()=>immersive?asleep:document.hidden;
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
    if(!music.getAttribute('src')){
      bed=context.createGain();bed.gain.value=0;bed.connect(master);ambience=createAmbience(context,bed);
    }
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
    if(!enabled||away())return;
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
    if(enabled&&unlocked&&!away()){
      if(ambience&&context.state==='running'){
        ambience.schedule();bed.gain.setTargetAtTime(2-1.1*memoryLevel,context.currentTime,.8);
      }
      const voiceVolume=memoryLevel*.14;
      children.volume=voiceVolume<.001?0:voiceVolume;
      const musicTarget=.20-.11*memoryLevel;
      music.volume+=(musicTarget-music.volume)*(1-Math.exp(-2*dt));
    }
  }
  // Keep audio fades independent of WebGL frame rate and RAF throttling.
  setInterval(()=>fade(performance.now()),50);
  function follow(){
    if(away()){music.pause();children.pause();context?.suspend().catch(()=>{});}
    else if(enabled&&unlocked)unlock();
  }
  document.addEventListener('visibilitychange',follow);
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

  // Short cues for what the hands do in the headset.
  function cue(kind){
    if(!enabled||!unlocked||!context||context.state!=='running')return;
    const now=context.currentTime;
    if(kind==='place'){
      [65,69,72,76,81].forEach((n,i)=>{
        const osc=context.createOscillator(),gain=context.createGain(),at=now+i*.17;
        osc.frequency.value=440*Math.pow(2,(n-69)/12);
        gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.085,at+.03);gain.gain.exponentialRampToValueAtTime(.0001,at+1.5);
        osc.connect(gain).connect(master);voice(osc,gain,at,1.55);
      });
      return;
    }
    const air=context.createBufferSource(),filter=context.createBiquadFilter(),gain=context.createGain(),long=kind==='throw'?.5:.2;
    air.buffer=noise;air.loop=true;filter.type='bandpass';filter.Q.value=kind==='throw'?.9:.6;
    filter.frequency.setValueAtTime(kind==='throw'?500:3200,now);filter.frequency.exponentialRampToValueAtTime(kind==='throw'?1500:2100,now+long*.4);
    filter.frequency.exponentialRampToValueAtTime(kind==='throw'?420:3800,now+long);
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(kind==='throw'?.22:.09,now+long*.3);
    gain.gain.exponentialRampToValueAtTime(.0001,now+long);
    air.connect(filter).connect(gain).connect(master);voice(air,gain,now,long+.02);
    air.addEventListener('ended',()=>filter.disconnect(),{once:true});
  }

  syncButton();
  return {
    cue,
    setImmersive(on){immersive=on;asleep=false;follow();},
    setAsleep(on){asleep=on;follow();},
    fishSpawn:x=>bubble(false,x),
    fishPop:x=>bubble(true,x),
    setMemory:level=>{memoryTarget=Math.max(0,Math.min(1,level));}
  };
}

const sceneAudio=createSceneAudio();

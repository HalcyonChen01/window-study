'use strict';
// Shared by the scene and the pose editor.
function paperPlaneClip(useSaved=true){
  if(useSaved&&typeof paperPlaneTimeline!=='undefined'&&paperPlaneTimeline.editor?.keys?.length){
    return JSON.parse(JSON.stringify(paperPlaneTimeline.editor.keys)).sort((a,b)=>a.t-b.t);
  }
  const hug={base:'ik',R:[0,-.01,0],lean:.04,side:0,headPitch:.28,headTilt:0,splay:0,
    feet:{Left:[.173,.169,.827],Right:[-.170,.166,.732]},footRot:{},
    kneePole:{Right:[.107,.978,-.181],Left:[-.097,.990,-.106]},
    hands:{Left:{mode:'in',pole:[1,-.57,0],p:[.17,.48,.52],rot:[0,0,0]},Right:{mode:'in',pole:[-1,-.57,0],p:[-.17,.48,.52],rot:[0,0,0]}}};
  const key=(t,name,o={},right=null)=>{
    const k=JSON.parse(JSON.stringify(hug));Object.assign(k,{t,name,flow:true,contact:false},o);
    if(right)Object.assign(k.hands.Right,right);return k;
  };
  const seated=(t,name)=>({t,name,base:'seated',flow:false,contact:false});
  return [
    seated(0,'抱膝坐姿'),
    seated(2.0,'看着飞机落下'),
    key(2.55,'松开右手',{headPitch:.36}),
    key(3.15,'俯身去够',{lean:.62,side:-.36,headPitch:.55},{mode:'flat',p:[-.45,.10,.46],pole:[-.6,.4,-.5]}),
    key(3.45,'捏住',{lean:.6,side:-.34,headPitch:.55,flow:false},{mode:'flat',p:[-.44,.12,.44],pole:[-.6,.4,-.5]}),
    key(4.15,'拿到面前',{lean:.12,side:-.05,headPitch:.42},{mode:'in',p:[-.12,.70,.50],pole:[-.9,-.5,-.1]}),
    key(4.85,'端详',{lean:.08,side:-.03,headPitch:.40,headTilt:-.08,flow:false},{mode:'in',p:[-.10,.73,.52],pole:[-.9,-.5,-.1]}),
    key(5.45,'举手蓄力',{lean:-.12,side:.08,headPitch:.12},{mode:'follow',p:[-.25,.96,.10],pole:[-.55,-.5,-.6]}),
    key(5.80,'掷出',{lean:.26,side:-.04,headPitch:.02},{mode:'follow',p:[-.27,.97,.55],pole:[-.8,-.3,-.1]}),
    key(6.35,'送手',{lean:.18,side:-.02,headPitch:.05},{mode:'down',p:[-.25,.82,.66],pole:[-.8,-.4,-.2]}),
    key(7.45,'收回抱膝',{headPitch:.18}),
    seated(8.10,'抱膝坐姿')
  ];
}


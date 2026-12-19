"use strict";

const gameAudio = (() => {
 // 3/4 at 60 BPM. One letter per bar of the 96-second recording.
 const score="CCeeFFGG"+"aaeeddGG"+"FFeaddBG"+"CCaaFdGG";
 const stepTime=.5, stepsPerBar=6, leadIn=.04;
 const parts=[
  ["keys",3.1,.034],["pad",6.4,.012],["drop",1.4,.018],
  ["bass",4.3,.027],["lead",3.7,.021],["echo",2.3,.018]
 ];
 // The six discovery parts follow the same harmony as the glass and bowed pads.
 const bars={
  C:[[60,0,0,67],[[52,55,59]],[0,0,0,0,83],[36],[76,0,74],[0,0,0,0,67,71]],
  e:[[59,0,64],[[50,55,59]],[0,79],[40],[0,0,71,0,67],[0,0,0,74]],
  F:[[57,0,0,64],[[48,57,64]],[0,0,0,0,81],[41],[72,0,0,69],[0,0,67,0,76]],
  G:[[55,0,62],[[50,55,59]],[0,74],[43],[0,0,67,0,71],[0,0,0,69,0,74]],
  a:[[60,0,0,67],[[52,55,60]],[0,0,0,76],[33],[72,0,0,71],[0,0,64,0,67]],
  d:[[57,0,65],[[48,53,57]],[0,0,0,0,84],[38],[69,0,0,72],[0,0,76,0,69]],
  B:[[58,0,0,65],[[50,53,57]],[0,77],[34],[0,0,74,0,72],[0,0,0,69]]
 };
 const cues={
  pair:[["drop",79,0,.19,.085],["drop",83,.09,.24,.055]],
  trio:[["keys",72,0,.32,.075],["keys",76,.075,.36,.078],["drop",79,.15,.37,.075]],
  bloom:[["keys",60,0,.65,.063],["keys",67,.065,.63,.066],["keys",76,.13,.7,.07],["drop",86,.19,.5,.064]],
  finale:[
   ["bass",36,0,1.3,.063],["pad",52,0,2.1,.044],["pad",55,0,2.1,.044],["pad",59,0,2.1,.04],
   ["keys",60,0,1.5,.09],["keys",67,.095,1.5,.084],["keys",76,.19,1.6,.087],["drop",86,.28,.96,.08]
  ],
  wrong:[["bass",59,0,.14,.052],["bass",55,.09,.17,.047]],
  hint:[["drop",76,0,.23,.053],["drop",81,.1,.24,.05],["drop",86,.2,.3,.047]],
  mix:[["keys",55,0,.17,.053],["keys",60,.065,.18,.05],["keys",64,.13,.2,.047]],
  next:[["keys",57,0,.22,.06],["keys",62,.1,.25,.055],["keys",66,.2,.29,.05]],
  on:[["drop",74,0,.19,.06],["drop",79,.08,.23,.05]]
 };
 let context, keyWave, resumeRequest, music, effects, pendingCue;
 let muted=false, away=false, unlocked=0, timer=null, step=0, startDelay=leadIn;
 let recording, ambient, origin=null, position=0;
 const allowed=()=>!muted&&!away&&!document.hidden;
 const playing=()=>allowed()&&context?.state==="running";
 const frequency=midi=>440*2**((midi-69)/12);

 function makeTrack(){
  const bus=context.createGain();
  bus.connect(context.destination);
  return {bus,voices:new Set(),retired:false};
 }
 function connect(track,source,envelope){
  source.connect(envelope).connect(track.bus);
  track.voices.add(source);
  source.onended=()=>{
   source.disconnect();envelope.disconnect();track.voices.delete(source);
   if(track.retired&&!track.voices.size)track.bus.disconnect();
  };
 }
 function note(track,voice,pitch,at,length,level){
  const oscillator=context.createOscillator(), envelope=context.createGain();
  if(voice==="keys")oscillator.setPeriodicWave(keyWave);
  else oscillator.type=voice==="pad"||voice==="lead"?"triangle":"sine";
  oscillator.frequency.setValueAtTime(frequency(pitch+(voice==="drop"?2.5:0)),at);
  if(voice==="drop")oscillator.frequency.exponentialRampToValueAtTime(frequency(pitch),at+.065);
  envelope.gain.setValueAtTime(.0001,at);
  envelope.gain.exponentialRampToValueAtTime(level,at+(voice==="pad"?.25:voice==="lead"?.046:.01));
  if(voice==="pad")envelope.gain.exponentialRampToValueAtTime(level*.65,at+length*.72);
  envelope.gain.exponentialRampToValueAtTime(.0001,at+length);
  connect(track,oscillator,envelope);
  oscillator.start(at);oscillator.stop(at+length+.01);
 }
 function retire(track){
  if(!track)return;
  track.retired=true;
  if(!track.voices.size){track.bus.disconnect();return}
  const now=context.currentTime;
  track.bus.gain.setTargetAtTime(0,now,.004);
  for(const source of track.voices)source.stop(now+.025);
 }
 function stopParts(){
  clearInterval(timer);timer=null;retire(music);music=null;startDelay=leadIn;
 }
 function stopEffects(){
  retire(effects);effects=null;pendingCue=null;
 }
 function silence(){
  if(origin!==null){position=context.currentTime-origin;origin=null}
  retire(ambient);ambient=null;stopParts();stopEffects();
 }
 async function loadRecording(){
  try{
   const response=await fetch("minamo.flac");
   if(!response.ok)throw new Error(`HTTP ${response.status}`);
   recording=await context.decodeAudioData(await response.arrayBuffer());
  }catch(error){
   console.warn("伴奏を読み込めませんでした。発見パートと効果音のみ再生します",error);
   return;
  }
  syncPlayback();
 }
 function startAmbient(){
  const source=context.createBufferSource(), envelope=context.createGain();
  source.buffer=recording;source.loop=true;
  ambient=makeTrack();connect(ambient,source,envelope);
  const now=context.currentTime;
  envelope.gain.setValueAtTime(0,now);
  envelope.gain.linearRampToValueAtTime(.23,now+.35);
  source.start(now,(now-origin)%recording.duration);
 }
 function tick(){
  if(!playing())return;
  const now=context.currentTime;
  // Skip overdue notes if the browser throttled the timer instead of playing them in a burst.
  step=Math.max(step,Math.ceil((now-origin)/stepTime));
  while(origin+step*stepTime<now+.12){
   const bar=bars[score[Math.floor(step/stepsPerBar)%score.length]], pulse=step%stepsPerBar;
   for(let i=0;i<unlocked;i++){
    const pitches=bar[i][pulse];
    if(!pitches)continue;
    const [voice,length,level]=parts[i];
    for(const pitch of Array.isArray(pitches)?pitches:[pitches])note(music,voice,pitch,origin+step*stepTime,length*stepTime,level);
   }
   step++;
  }
 }
 function syncPlayback(){
  if(!playing())return;
  if(pendingCue){
   effects??=makeTrack();
   const at=context.currentTime+.015;
   for(const [voice,pitch,offset,length,level] of cues[pendingCue])note(effects,voice,pitch,at+offset,length,level);
   pendingCue=null;
  }
  if(!recording&&!unlocked)return;
  // Keep a single sample clock across late loads, discoveries and stage changes.
  origin??=context.currentTime-position;
  if(recording&&!ambient)startAmbient();
  if(!unlocked||timer!==null)return;
  music=makeTrack();step=Math.ceil((context.currentTime+startDelay-origin)/stepTime);startDelay=leadIn;
  tick();timer=setInterval(tick,25);
 }
 function wake(fromGesture=false){
  if(!allowed())return;
  if(!context&&(!fromGesture||!init())){pendingCue=null;return}
  if(context.state==="running"){syncPlayback();return}
  if(context.state==="closed"||(resumeRequest&&!fromGesture))return;
  const request=context.resume();
  resumeRequest=request;
  request.then(()=>{
   if(resumeRequest===request){resumeRequest=null;syncPlayback()}
  },error=>{
   if(resumeRequest===request){
    resumeRequest=null;pendingCue=null;
    console.warn("音を再開できませんでした",error);
   }
  });
 }
 function init(){
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return false;
  try{context=new Audio()}
  catch(error){console.warn("音を初期化できませんでした",error);return false}
  const harmonics=new Float32Array([0,1,.26,.12,0,.055]);
  keyWave=context.createPeriodicWave(new Float32Array(harmonics.length),harmonics);
  context.addEventListener("statechange",()=>{
   if(context.state==="running")syncPlayback();else silence();
  });
  if(window.location.protocol!=="file:")loadRecording();
  return true;
 }
 function play(cue){
  if(!allowed())return;
  pendingCue=cue;wake(true);
 }
 function discover(count){
  unlocked=count;
  if(count<parts.length){play("bloom");return}
  stopParts();stopEffects();
  if(allowed())startDelay=1.08;
  play("finale");
 }
 function toggleMute(){
  muted=!muted;
  if(muted)silence();
  else if(unlocked)wake(true);
  else play("on");
  return muted;
 }
 document.addEventListener("visibilitychange",()=>{
  if(document.hidden)silence();else wake();
 });
 document.addEventListener("click",()=>{if(!playing())wake(true)});
 window.addEventListener("pagehide",()=>{away=true;silence()});
 window.addEventListener("pageshow",()=>{away=false;wake()});
 return {play,discover,toggleMute,reset(){unlocked=0;stopParts();stopEffects()}};
})();

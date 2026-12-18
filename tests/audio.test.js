"use strict";

const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const test=require("node:test");
const vm=require("node:vm");
const source=readFileSync(require.resolve("../audio.js"),"utf8");

function setup(initialState="running"){
 const document=Object.assign(new EventTarget(),{hidden:false});
 const notes=[], tracks=[], intervals=new Set(), resumes=[];
 let clock=0, contexts=0;
 const param=()=>({setValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}});
 class AudioContext extends EventTarget {
  constructor(){super();contexts++;this.destination={};this.state=initialState}
  get currentTime(){return clock}
  createPeriodicWave(){return {}}
  createGain(){
   const track={gain:param(),connect:destination=>{
    track.destination=destination;
    if(destination===this.destination)tracks.push(track);
    return destination;
   },disconnect(){}};
   return track;
  }
  createOscillator(){
   let envelope;
   const voice={
    type:"sine",frequency:param(),setPeriodicWave(){voice.type="keys"},
    get track(){return envelope.destination},
    connect:destination=>{envelope=destination;return destination},
    start:time=>{voice.started=time;notes.push(voice)},stop:time=>{voice.stopped=time}
   };
   return voice;
  }
  resume(){
   return new Promise(resolve=>resumes.push(()=>{
    this.state="running";this.dispatchEvent(new Event("statechange"));resolve();
   }));
  }
 }
 const audio=vm.runInNewContext(source+"\ngameAudio",{
  window:{AudioContext},document,console,
  setInterval:tick=>{intervals.add(tick);return tick},clearInterval:tick=>intervals.delete(tick)
 });
 return {
  audio,notes,tracks,intervals,resumes,get contexts(){return contexts},get clock(){return clock},
  visible(show){document.hidden=!show;document.dispatchEvent(new Event("visibilitychange"))},
  advance(seconds){for(let i=0;i<Math.round(seconds/.025);i++){clock+=.025;for(const tick of intervals)tick()}}
 };
}

test("two- and three-word cues stay separate from the music",()=>{
 const {audio,notes,intervals}=setup();
 audio.play("pair");
 assert.deepEqual(notes.map(note=>note.type),["sine","sine"]);
 audio.play("trio");
 assert.deepEqual(notes.slice(2).map(note=>note.type),["keys","keys","sine"]);
 assert.equal(intervals.size,0);
});

test("each completed set adds actual notes to the arrangement and the finale leaves one loop",()=>{
 const counts=[];
 for(let count=1;count<=6;count++){
  const {audio,notes,tracks,intervals,advance}=setup();
  for(let i=1;i<=count;i++)audio.discover(i);
  advance(11);
  assert.equal(intervals.size,1);
  const music=notes.filter(note=>note.track===tracks.at(-1));
  assert.ok(music.length>0);
  counts.push(music.filter(note=>note.started<music[0].started+9.999).length);
  if(count===1)assert.ok(music.every(note=>note.type==="keys"));
  if(count===6){
   const finale=notes.filter(note=>note.track===tracks.at(-2));
   assert.ok(finale.some(note=>note.type==="triangle"&&note.stopped-note.started>1.5));
   assert.ok(finale.some(note=>note.started<music[0].started&&note.stopped>music[0].started));
  }
 }
 assert.ok(counts.every((count,i)=>i===0||count>counts[i-1]),counts.join(", "));
});

test("unmuting after muted discoveries starts music even without an existing audio context",()=>{
 const player=setup();
 player.audio.toggleMute();
 player.audio.discover(1);
 player.audio.discover(2);
 assert.equal(player.contexts,0);
 player.audio.toggleMute();
 assert.equal(player.contexts,1);
 assert.equal(player.intervals.size,1);
 assert.ok(player.notes.some(note=>note.type==="triangle"));
});

test("hiding, muting and resetting cancel scheduled notes without duplicating playback",()=>{
 const player=setup();
 player.audio.discover(1);
 player.visible(false);
 assert.equal(player.intervals.size,0);
 assert.ok(player.notes.every(note=>note.stopped<=player.clock+.025));
 const previousCount=player.notes.length;
 player.audio.discover(2);
 player.advance(1);
 assert.equal(player.notes.length,previousCount);
 player.visible(true);
 player.visible(true);
 assert.equal(player.intervals.size,1);
 assert.ok(player.notes.slice(previousCount).some(note=>note.type==="triangle"));
 player.audio.toggleMute();
 assert.equal(player.intervals.size,0);
 player.audio.toggleMute();
 assert.equal(player.intervals.size,1);
 player.audio.reset();
 assert.equal(player.intervals.size,0);
 assert.ok(player.notes.every(note=>note.stopped<=player.clock+.025));
 player.visible(false);
 player.visible(true);
 assert.equal(player.intervals.size,0);
});

test("a delayed browser audio resume cannot play a cue from a stage already reset",async()=>{
 const player=setup("suspended");
 player.audio.discover(1);
 assert.equal(player.resumes.length,1);
 player.audio.reset();
 player.resumes[0]();
 await Promise.resolve();
 assert.equal(player.notes.length,0);
 assert.equal(player.intervals.size,0);
});

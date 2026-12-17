"use strict";

const $=id=>document.getElementById(id);
const board=$("board"), progress=$("progress"), toast=$("toast");
const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
const bestKey="kotoba-awa.best.v1";
let stage=0, score=0, completed=0, hints=3, wrong=0, bubbles=[], selected=null;
let pointer=null, toastTimer=0, hintTimer=0, audio=null, muted=false, best=0;
try{best=Number(localStorage.getItem(bestKey))||0}catch(error){console.warn("最高記録を読み込めませんでした",error)}

const paint=(()=>{
 const canvas=$("sky"),ctx=canvas.getContext("2d");let width=0,height=0,stars=[],raf=0;
 function resize(){
  const dpr=Math.min(devicePixelRatio||1,2);width=innerWidth;height=innerHeight;
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
  canvas.style.width=width+"px";canvas.style.height=height+"px";ctx.setTransform(dpr,0,0,dpr,0,0);
  let seed=8077;const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  stars=Array.from({length:Math.min(120,Math.round(width*height/7100))},()=>({x:rand()*width,y:rand()*height,r:.4+rand()*1.25,p:rand()*6.28,s:.5+rand()*1.5}));
  draw(performance.now());
 }
 function draw(t){
  ctx.clearRect(0,0,width,height);
  for(const s of stars){ctx.globalAlpha=.35+.5*(.5+.5*Math.sin(t*.001*s.s+s.p));ctx.fillStyle="#e4f6ff";ctx.beginPath();ctx.arc(s.x,s.y,s.r,0,6.283);ctx.fill()}
  ctx.globalAlpha=1;
  if(!reducedMotion.matches)raf=requestAnimationFrame(draw);
 }
 resize();addEventListener("resize",resize,{passive:true});
 reducedMotion.addEventListener("change",()=>{cancelAnimationFrame(raf);if(!reducedMotion.matches)raf=requestAnimationFrame(draw)});
 return{draw};
})();
function tone(notes,spacing=.075,duration=.17){
 if(muted||!window.AudioContext)return;
 try{
  audio??=new AudioContext();if(audio.state==="suspended")audio.resume();
  notes.forEach((hz,i)=>{const at=audio.currentTime+i*spacing,osc=audio.createOscillator(),gain=audio.createGain();
   osc.type="sine";osc.frequency.value=hz;gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.055,at+.013);gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
   osc.connect(gain).connect(audio.destination);osc.start(at);osc.stop(at+duration+.01);
  });
 }catch(error){console.warn("効果音を再生できませんでした",error)}
}
function showToast(message,hold=1750){
 clearTimeout(toastTimer);toast.textContent=message;toast.classList.add("show");
 toastTimer=setTimeout(()=>toast.classList.remove("show"),hold);
}
function updateHud(){
 $("level").textContent=String(stage+1);$("score").textContent=score.toLocaleString("ja-JP");
 $("sets").textContent=String(completed);$("sets-total").textContent=String(puzzles[stage].length);$("hint-count").textContent=String(hints);
 $("hint").disabled=hints<1;$("hint").setAttribute("aria-label",`ヒント 残り${hints}回`);
}
function bubbleLabel(b){
 const stack=document.createElement("span");stack.className="word-stack";
 for(const [i,word] of b.words.entries()){
  if(i){const join=document.createElement("span");join.className="join";join.textContent="＋";stack.append(join)}
  const label=document.createElement("span");label.textContent=word;stack.append(label);
 }
 const longest=Math.max(...b.words.map(word=>[...word].length));
 stack.style.fontSize=`${Math.min(15,61/longest)}px`;
 return stack;
}
function refreshBubble(b){
 b.node.replaceChildren(bubbleLabel(b));
 b.node.classList.toggle("cluster",b.words.length>1);
 if(b.words.length>1){
  const count=document.createElement("span");count.className="bubble-count";count.textContent=`${b.words.length}/4`;b.node.append(count);
 }
 b.node.setAttribute("aria-label",b.words.join("、")+" の泡");
 b.node.title=b.words.join("、");
}
function renderBoard(shuffle=false){
 if(shuffle){
  for(let i=bubbles.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[bubbles[i],bubbles[j]]=[bubbles[j],bubbles[i]]}
 }
 const fragment=document.createDocumentFragment();
 for(const b of bubbles){
  const slot=document.createElement("div");slot.className="bubble-slot";slot.append(b.node);fragment.append(slot);
 }
 board.replaceChildren(fragment);
}
function renderProgress(){
 progress.replaceChildren();
 puzzles[stage].forEach((group,i)=>{
  const item=document.createElement("span");item.className="progress-item"+(group.done?" done":"")+(group.revealed?"":" locked");
  const dot=document.createElement("span");dot.className="progress-dot";dot.textContent=group.done?"✓":group.revealed?"·":"…";
  dot.setAttribute("aria-hidden","true");
  item.append(dot);item.setAttribute("aria-label",group.done?`${group.category}、完成`:group.revealed?`未発見の仲間 ${i+1}`:`未解放の仲間 ${i+1}`);progress.append(item);
 });
}
function newBubble(word,category,index){
 const node=document.createElement("button");node.type="button";node.className="bubble";node.style.setProperty("--hue",String([189,202,219,265,280,193,248,172][(stage+index)%8]));
 node.style.setProperty("--delay",`${((index*13+stage*7)%19)/-8}s`);node.style.setProperty("--float",`${3.8+(index%5)*.37}s`);
 const bubble={id:`${stage}-${index}`,category,words:[word],node};refreshBubble(bubble);
 node.addEventListener("click",event=>{if(event.detail===0)tapBubble(bubble)});
 
 return bubble;
}
function loadStage(){
 selected=null;pointer=null;completed=0;hints=3;wrong=0;
 const groups=puzzles[stage];groups.forEach((group,i)=>{group.done=false;group.revealed=i<5});
 bubbles=groups.slice(0,5).flatMap((group,groupIndex)=>group.words.map((word,wordIndex)=>newBubble(word,groupIndex,groupIndex*4+wordIndex)));
 renderBoard(true);renderProgress();updateHud();
}
function tapBubble(bubble){
 if(!bubbles.includes(bubble))return;
 if(!selected){selected=bubble;bubble.node.classList.add("selected");return}
 if(selected===bubble){bubble.node.classList.remove("selected");selected=null;return}
 mergeBubbles(selected,bubble);
}
function failMerge(source,target){
 wrong++;
 for(const b of [source,target]){b.node.classList.remove("wrong");void b.node.offsetWidth;b.node.classList.add("wrong")}
 selected=null;
 showToast("仲間がちがうみたい。別の泡を試してみよう");tone([245,196],.09,.12);
}
function mergeBubbles(source,target){
 if(!source||!target||source===target||!bubbles.includes(source)||!bubbles.includes(target))return;
 source.node.classList.remove("selected","hinted");target.node.classList.remove("selected","hinted");
 selected=null;clearTimeout(hintTimer);
 if(source.category!==target.category){failMerge(source,target);return}
 const group=puzzles[stage][target.category];
 const sourceSlot=source.node.closest(".bubble-slot");source.node.classList.add("merging");
 target.words.push(...source.words);bubbles=bubbles.filter(b=>b!==source);sourceSlot?.remove();
 if(target.words.length===group.words.length){
  target.node.classList.add("merging");
  setTimeout(()=>target.node.closest(".bubble-slot")?.remove(),280);
  bubbles=bubbles.filter(b=>b!==target);group.done=true;completed++;
  const bonus=100+stage*25+Math.max(0,4-wrong)*10;score+=bonus;
  renderProgress();updateHud();showToast(`仲間を発見！  +${bonus}`,1800);
   const next=puzzles[stage].find(candidate=>!candidate.revealed);
   if(next){
    next.revealed=true;renderProgress();const nextIndex=puzzles[stage].indexOf(next);
    bubbles.push(...next.words.map((word,wordIndex)=>newBubble(word,nextIndex,nextIndex*4+wordIndex)));
    updateHud();
    setTimeout(()=>{renderBoard(true);showToast("新しい泡がやってきたよ",1800)},330);
   }
  tone([523,659,784,1047],.095,.32);
  if(completed===puzzles[stage].length){setTimeout(showStageClear,850)}
 }else{
  refreshBubble(target);target.node.classList.remove("merging");
  showToast("いい感じ！ あと"+(group.words.length-target.words.length)+"つ");tone([587,784],.08,.16);
 }
 updateHud();
}
function nearestBubble(x,y,source){
 const under=document.elementsFromPoint(x,y).map(el=>el.closest?.(".bubble")).find(node=>node&&node!==source.node&&bubbles.some(b=>b.node===node));
 if(under)return bubbles.find(b=>b.node===under);
 let nearest=null,bestDistance=Infinity;
 const sourceRect=source.node.getBoundingClientRect();const sx=sourceRect.left+sourceRect.width/2,sy=sourceRect.top+sourceRect.height/2;
 for(const candidate of bubbles){
  if(candidate===source)continue;
  const r=candidate.node.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
  const distance=Math.hypot(x-cx,y-cy),reach=Math.max(26,Math.min(r.width,r.height)*.48);
  if(distance<reach&&Math.hypot(sx-cx,sy-cy)<(sourceRect.width+r.width)*.8&&distance<bestDistance){nearest=candidate;bestDistance=distance}
 }
 return nearest;
}
function onPointerDown(event){
 const node=event.target.closest?.(".bubble");if(!node||event.button>0)return;
 const source=bubbles.find(b=>b.node===node);if(!source)return;
 event.preventDefault();node.focus({preventScroll:true});
 pointer={id:event.pointerId,source,x:event.clientX,y:event.clientY,dx:0,dy:0,dragging:false,start:performance.now()};
 try{node.setPointerCapture(event.pointerId)}catch{}
}
function onPointerMove(event){
 if(!pointer||event.pointerId!==pointer.id)return;
 const dx=event.clientX-pointer.x,dy=event.clientY-pointer.y;
 if(!pointer.dragging&&Math.hypot(dx,dy)>8){pointer.dragging=true;pointer.source.node.classList.remove("selected","hinted");pointer.source.node.classList.add("dragging");selected=null}
 if(pointer.dragging){pointer.dx=dx;pointer.dy=dy;pointer.source.node.style.transform=`translate(${dx}px,${dy}px) scale(1.09)`}
}
function onPointerUp(event){
 if(!pointer||event.pointerId!==pointer.id)return;
 const action=pointer;pointer=null;
 const source=action.source;
 if(action.dragging){
  const target=nearestBubble(event.clientX,event.clientY,source);
  source.node.classList.remove("dragging","hinted");source.node.style.transform="";
  if(target)mergeBubbles(source,target);else showToast("仲間の泡に重ねてみてね");
 }else tapBubble(source);
}
board.addEventListener("pointerdown",onPointerDown);
window.addEventListener("pointermove",onPointerMove,{passive:false});window.addEventListener("pointerup",onPointerUp);window.addEventListener("pointercancel",onPointerUp);
board.addEventListener("contextmenu",event=>event.preventDefault());
function giveHint(){
 if(hints<1)return;
 hints--;updateHud();selected?.node.classList.remove("selected");selected=null;
 let first,second;
 for(let category=0;category<puzzles[stage].length&&!first;category++){
  const candidates=bubbles.filter(b=>b.category===category);
  if(candidates.length>=2){[first,second]=candidates;break}
 }
 if(!first){showToast("もう少し泡を重ねてみてね");return}
 first.node.classList.add("hinted");second.node.classList.add("hinted");
 clearTimeout(hintTimer);hintTimer=setTimeout(()=>{first.node.classList.remove("hinted");second.node.classList.remove("hinted")},2400);
 showToast("光る泡どうしが同じ仲間！",2100);tone([659,880,1175],.1,.24);
}
$("hint").addEventListener("click",giveHint);
$("mix").addEventListener("click",()=>{renderBoard(true);showToast("泡をふわっとまぜました");tone([392,523,659],.065,.16)});
function beginAgain(){score=0;stage=0;loadStage();$("game-over").close();$("round-clear").close();showToast("新しい泡が浮かんできたよ",1500)}
$("restart").addEventListener("click",()=>$("restart-dialog").showModal());
$("restart-cancel").addEventListener("click",()=>$("restart-dialog").close());
$("restart-yes").addEventListener("click",()=>{$("restart-dialog").close();beginAgain()});
$("help").addEventListener("click",()=>$("guide").showModal());
$("close-help").addEventListener("click",()=>$("guide").close());
function showStageClear(){
 if(completed!==puzzles[stage].length)return;
 if(stage===puzzles.length-1){
  try{if(score>best){best=score;localStorage.setItem(bestKey,String(best))}}catch(error){console.warn("最高記録を保存できませんでした",error)}
  $("end-score").replaceChildren();const strong=document.createElement("b");strong.textContent=score.toLocaleString("ja-JP");$("end-score").append("今回のスコア ",strong," 点");
  $("game-over").showModal();tone([523,659,784,988,1175],.12,.46);return;
 }
 $("clear-title").textContent=`ステージ ${stage+1} クリア！`;
 $("clear-sub").textContent=`${puzzles[stage].length}つの仲間を見つけたよ。ひと息ついたら、次の泡へ。`;
 const list=$("solved-list");list.replaceChildren();
 for(const group of puzzles[stage]){const row=document.createElement("div");row.className="solved-row";const name=document.createElement("b"),words=document.createElement("span");name.textContent=group.category;words.textContent=group.words.join(" ・ ");row.append(name,words);list.append(row)}
 $("round-clear").showModal();tone([587,740,880,1175],.11,.42);
}
$("continue").addEventListener("click",()=>{$("round-clear").close();stage++;loadStage();showToast("新しいステージへようこそ！",1800);tone([440,587,740],.1,.24)});
$("round-clear").addEventListener("cancel",event=>event.preventDefault());$("game-over").addEventListener("cancel",event=>event.preventDefault());
$("play-again").addEventListener("click",beginAgain);
$("sound").addEventListener("click",()=>{
 muted=!muted;const icon=$("sound-icon");icon.setAttribute("href",muted?"#icon-mute":"#icon-sound");$("sound").setAttribute("aria-label",muted?"音を鳴らす":"音を消す");$("sound").setAttribute("aria-pressed",String(!muted));if(!muted)tone([587,784]);else if(audio)audio.suspend();
});
addEventListener("keydown",event=>{
 if(event.key==="Escape"&&document.querySelector("dialog[open]"))return;
 if(event.key.toLowerCase()==="h"&&!event.repeat)giveHint();
});
loadStage();

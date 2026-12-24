// Built-in safety-net animation. Used when the model's reply is not runnable
// (or lacks __seek). It is a self-contained canvas page with a deterministic
// seeded scene: aurora backdrop, kicker, headline and timed caption cards.
// The page contract matches what the renderer expects: window.__duration and
// window.__seek(t) (returns the wrapped time), plus a rAF-driven live loop.

// JSON is valid inside <script>, except that a literal "</script" in a
// string would close the tag early, so '<' is emitted as a unicode escape.
const embed = (value) => JSON.stringify(String(value ?? '')).replace(/</g, '\\u003c')

function cardList(script, title) {
  const lines = String(script || title || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
  const source = lines.length ? lines : [String(title || '小鲸视频')]
  return source.slice(0, 8)
}

export function fallbackPage({ title, script, styleName, duration, w, h }) {
  const headline = title || '小鲸视频'
  const cards = cardList(script, title)
  const kicker = styleName || 'CODE ANIMATION'
  const scene = [
    `const W=${w},H=${h},CX=W/2,CY=H/2,DURATION=${duration};`,
    `const canvas=document.getElementById('c'),pen=canvas.getContext('2d');`,
    `const origin=performance.now();`,
    `const headline=${embed(headline)},cards=${embed(cards)},kicker=${embed(kicker)};`,
    // xorshift-based generator seeded with a constant so every frame repeats.
    `function stream(seed){let s=seed>>>0;return function(){s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296}}`,
    `const next=stream(20261110);`,
    `const sparks=[];for(let i=0;i<110;i++)sparks.push({x:next()*W,y:next()*H,z:0.4+next()*1.9,v:0.15+next()*0.7,hue:next()});`,
    `const aurora=[{x:0.22,y:0.30,r:0.55,h:188},{x:0.78,y:0.42,r:0.50,h:265},{x:0.52,y:0.82,r:0.46,h:205}];`,
    `function span(v,lo,hi){return v<lo?lo:v>hi?hi:v}`,
    `function ramp(a,b,x){const k=span((x-a)/(b-a),0,1);return k*k*(3-2*k)}`,
    `function font(weight,size){pen.font=weight+' '+size+'px "PingFang SC","Microsoft YaHei",sans-serif'}`,
    `function shrinkToFit(text,size,maxWidth,weight){size=Math.max(18,size);while(size>18){font(weight,size);if(pen.measureText(text).width<=maxWidth)break;size-=2}return size}`,
    `function lines(text,maxWidth){const rows=[];let row='';for(const ch of String(text)){const test=row+ch;if(pen.measureText(test).width>maxWidth&&row){rows.push(row);row=ch}else row=test;if(rows.length>4)break}if(row)rows.push(row);return rows}`,
    `function glow(x,y,r,hue,alpha){const g=pen.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'hsla('+hue+',95%,60%,'+alpha+')');g.addColorStop(0.55,'hsla('+hue+',90%,50%,'+(alpha*0.28)+')');g.addColorStop(1,'hsla('+hue+',90%,50%,0)');pen.fillStyle=g;pen.fillRect(x-r,y-r,r*2,r*2)}`,
    `function draw(t){`,
    `  pen.clearRect(0,0,W,H);`,
    `  pen.fillStyle='#05060a';pen.fillRect(0,0,W,H);`,
    `  for(const a of aurora){const px=CX+(a.x-0.5)*W+Math.sin(t*0.21+a.h)*W*0.07,py=CY+(a.y-0.5)*H+Math.cos(t*0.17+a.h)*H*0.06;glow(px,py,Math.max(W,H)*a.r,a.h,0.16+0.05*Math.sin(t*0.6+a.h))}`,
    `  for(const p of sparks){const py=((p.y - t*26*p.v)%H+H)%H,sx=p.x+Math.sin(t*0.5+p.hue*6.28)*10;pen.beginPath();pen.arc(sx,py,p.z,0,6.2832);pen.fillStyle='hsla('+(185+p.hue*50)+',100%,72%,'+(0.10+0.22*p.v)+')';pen.fill()}`,
    `  pen.textAlign='center';pen.textBaseline='middle';`,
    `  pen.save();pen.globalAlpha=0.7*ramp(0,0.7,t);font(600,Math.max(14,Math.round(H*0.024)));pen.fillStyle='#67e8f9';pen.fillText(kicker,CX,H*0.10);pen.restore();`,
    `  const headIn=ramp(0.15,0.9,t),headOut=1-ramp(DURATION-0.9,DURATION,t);`,
    `  pen.save();pen.globalAlpha=headIn*headOut;pen.shadowColor='rgba(103,232,249,0.9)';pen.shadowBlur=Math.round(H*0.03);`,
    `  const hs=shrinkToFit(headline,Math.round(H*0.1),W*0.84,'800');font(800,hs);pen.fillStyle='#f0fdff';pen.fillText(headline,CX,H*0.225);pen.restore();`,
    `  const from=1.1,to=DURATION-0.9,slots=cards.length;`,
    `  if(to>from){`,
    `    for(let i=0;i<slots;i++){const born=from+(to-from)*i/slots,dies=from+(to-from)*(i+1)/slots,phase=span((t-born)/(dies-born),0,1);if(t<born||t>dies)continue;`,
    `      const alpha=Math.min(1,phase*5,(1-phase)*5),rise=(1-ramp(0,0.3,phase))*Math.round(H*0.035),y=H*(0.40+0.074*i)+rise;`,
    `      pen.save();pen.globalAlpha=alpha;pen.textAlign='left';font(600,Math.max(12,Math.round(H*0.02)));pen.fillStyle='#67e8f9';pen.fillText(String(i+1).padStart(2,'0'),W*0.10,y);`,
    `      pen.textAlign='center';const body=Math.max(18,Math.round(H*0.044)),fit=shrinkToFit(cards[i],body,W*0.76,'700');font(700,fit);pen.fillStyle='#eef9ff';`,
    `      lines(cards[i],W*0.76).forEach(function(row,k){pen.fillText(row,CX,y+k*fit*1.22)});pen.restore();}`,
    `  }`,
    `  const done=span(t/DURATION,0,1);pen.fillStyle='rgba(255,255,255,0.13)';pen.fillRect(W*0.10,H*0.905,W*0.80,Math.max(2,H*0.005));pen.fillStyle='#67e8f9';pen.fillRect(W*0.10,H*0.905,W*0.80*done,Math.max(2,H*0.005));`,
    `  pen.save();pen.globalAlpha=0.5;pen.textAlign='left';font(500,Math.max(11,Math.round(H*0.017)));pen.fillStyle='#a5f3fc';pen.fillText('CODE ANIMATION / '+String(Math.floor(t)).padStart(2,'0')+'s',W*0.10,H*0.947);pen.restore();`,
    `  const veil=Math.max(1-ramp(0,0.45,t),ramp(DURATION-0.75,DURATION,t));if(veil>0){pen.fillStyle='rgba(3,4,8,'+veil+')';pen.fillRect(0,0,W,H)}`,
    `}`,
    `window.__duration=DURATION;window.__fixedT=null;`,
    `window.__seek=function(t){const wrapped=((t%DURATION)+DURATION)%DURATION;window.__fixedT=wrapped;draw(wrapped);return wrapped};`,
    `function loop(){const now=window.__fixedT===null?((performance.now()-origin)/1000)%DURATION:window.__fixedT;draw(now);requestAnimationFrame(loop)}`,
    `requestAnimationFrame(loop);`,
  ].join('\n')

  return [
    '<!doctype html>',
    '<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<style>html,body{margin:0;height:100%;background:#05060a;overflow:hidden;display:flex;align-items:center;justify-content:center}canvas{display:block;max-width:100vw;max-height:100vh}</style>',
    `</head><body><canvas id="c" width="${w}" height="${h}"></canvas>`,
    '<script>',
    "'use strict';",
    scene,
    '</script></body></html>',
  ].join('\n')
}

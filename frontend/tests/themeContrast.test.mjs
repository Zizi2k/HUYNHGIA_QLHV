import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css=readFileSync(new URL('../src/layouts/contrast.css',import.meta.url),'utf8');
const appearance=readFileSync(new URL('../src/layouts/appearance.css',import.meta.url),'utf8');
const studio=readFileSync(new URL('../src/layouts/studio.css',import.meta.url),'utf8');
const midnight=readFileSync(new URL('../src/layouts/midnight.css',import.meta.url),'utf8');
const vars=s=>Object.fromEntries([...s.matchAll(/(--[\w-]+):\s*(#[\da-f]{6})\b/gi)].map(m=>[m[1],m[2]]));
const block=(source,selector)=>vars(source.split(selector+' {')[1]?.split('}')[0]??source.split(selector+'{')[1]?.split('}')[0]??'');
const lum=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
const base=block(appearance,'html[data-hg-theme]');
const light=block(css,'html[data-hg-theme][data-bs-theme="light"]');
const dark=block(css,'html[data-hg-theme][data-bs-theme="dark"]');
for(const id of ['blue','green','purple','ocean','forest','rose','amber','slate','dark','dark-plum','midnight','studio-light','studio-dark']){
  test(id+' text and status pairs reach 4.5:1',()=>{
    const isDark=id.startsWith('dark')||id==='midnight'||id==='studio-dark';
    const colors={...base,...block(appearance,'html[data-hg-theme="'+(id==='midnight'||id==='studio-dark'?'dark':id)+'"]'),...(id==='midnight'?block(midnight,'html[data-hg-design="midnight"][data-hg-theme]'):{}),...(id.startsWith('studio-')?block(studio,'html[data-hg-design="studio"][data-bs-theme="'+(isDark?'dark':'light')+'"]'):{}),...(isDark?dark:light),...(id==='midnight'?block(css,'html[data-hg-theme][data-hg-design="midnight"][data-bs-theme="dark"]'):{})};
    for(const fg of ['ink','muted','accent','success','danger','warning','info'])for(const bg of ['surface','tint','bg']){
      const a=colors['--hg-'+fg],b=colors['--hg-'+bg];
      assert.ok(ratio(a,b)>=4.5,fg+' on '+bg+' '+ratio(a,b).toFixed(2));
    }
    for(const status of ['success','danger','warning','info'])assert.ok(ratio(colors['--hg-'+status],colors['--hg-'+status+'-bg'])>=4.5);
  });
}

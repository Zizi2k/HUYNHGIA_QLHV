const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const jwt=require('jsonwebtoken');
const pool=require('../config/db');
const {authenticate,authorize}=require('../middleware/auth');
const b=require('../controllers/loginBranding');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XHlsAAAAASUVORK5CYII=','base64');
test('logo public read, admin-only upload, invalid content, reset and revoked admin',async t=>{
  process.env.JWT_SECRET='fixture-only-branding';
  const stored=new Map();let active=true;
  t.mock.method(pool,'query',async(sql,params)=>{
    if(sql.startsWith('CREATE TABLE'))return [[]];
    if(sql.startsWith('SELECT role'))return [[{role:'admin',admin_scope:params[0]===2?'HG':'all',status:active?1:0}]];
    if(sql.startsWith('SELECT mime'))return [stored.has(params[0])?[stored.get(params[0])]:[]];
    if(sql.startsWith('INSERT')){stored.set(params[0],{mime:params[1],image:params[2]});return [[]];}
    if(sql.startsWith('DELETE')){stored.delete(params[0]);return [[]];}
    throw Error(sql);
  });
  const app=express();app.get('/logo',b.getLogo);app.put('/logo',authenticate,authorize('admin'),b.requireCurrentAdmin,b.receiveLogo,b.setLogo);app.delete('/logo',authenticate,authorize('admin'),b.requireCurrentAdmin,b.resetLogo);
  app.get('/watermark',b.getWatermark);app.put('/watermark',authenticate,authorize('admin'),b.requireCurrentAdmin,b.receiveLogo,b.setWatermark);app.delete('/watermark',authenticate,authorize('admin'),b.requireCurrentAdmin,b.resetWatermark);
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port+'/logo';
  const admin={id:1,role:'admin'},scoped={id:2,role:'admin'},student={id:3,role:'student'};
  const form=(bytes=png,type='image/png')=>{const f=new FormData();f.append('logo',new Blob([bytes],{type}),'logo.png');return f;};
  const req=(method,user,body,watermark=false)=>fetch(watermark?url.replace('/logo','/watermark'):url,{method,headers:user?{Authorization:'Bearer '+jwt.sign(user,process.env.JWT_SECRET)}:{},body});
  assert.equal((await (await req('GET')).json()).logo,null);
  assert.equal((await req('PUT',null,form())).status,401);
  assert.equal((await req('PUT',student,form())).status,403);
  assert.equal((await req('PUT',scoped,form())).status,403);
  assert.equal((await req('PUT',admin,form('<svg/>','image/svg+xml'))).status,400);
  assert.equal((await req('PUT',admin,form(Buffer.alloc(1024*1024+1)))).status,400);
  assert.equal((await req('PUT',admin,form())).status,200);
  const response=await req('GET');assert.equal(response.headers.get('cache-control'),'no-store');assert.equal((await response.json()).logo,'data:image/png;base64,'+png.toString('base64'));
  assert.equal((await req('PUT',student,form(),true)).status,403);
  assert.equal((await req('PUT',admin,form(),true)).status,200);
  assert.equal((await (await req('GET',null,undefined,true)).json()).watermark,'data:image/png;base64,'+png.toString('base64'));
  active=false;assert.equal((await req('DELETE',admin)).status,403);active=true;
  assert.equal((await req('DELETE',admin)).status,200);assert.equal((await (await req('GET')).json()).logo,null);
  assert.ok((await (await req('GET',null,undefined,true)).json()).watermark);
  assert.equal((await req('DELETE',admin,undefined,true)).status,200);
  assert.equal((await (await req('GET',null,undefined,true)).json()).watermark,null);
});

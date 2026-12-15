const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const jwt=require('jsonwebtoken');
const pool=require('../config/db');
const {authenticate,authorize}=require('../middleware/auth');
const {requireCurrentAdmin}=require('../controllers/loginBranding');
const {getAppearance,setAppearance}=require('../controllers/systemAppearance');
test('shared appearance is public to read, admin-only to change, independently persisted and reversible',async t=>{
  process.env.JWT_SECRET='fixture-only-appearance';
  let row,active=true;
  t.mock.method(pool,'query',async(sql,args)=>{
    if(sql.startsWith('ALTER TABLE users ADD COLUMN teacher_deleted_at'))return [[]];
    if(sql.startsWith('SELECT status FROM users'))return [[{status:1}]];
    if(sql.startsWith('CREATE TABLE'))return [[]];
    if(sql.startsWith('SELECT role'))return [[{role:'admin',admin_scope:args[0]===2?'HG':'all',status:active?1:0}]];
    if(sql.startsWith('SELECT login_design'))return [row?[row]:[]];
    if(sql.startsWith('INSERT')){row={login:args[0],dashboard:args[1]};return [[]];}
    throw Error(sql);
  });
  const app=express();app.use(express.json());app.get('/',getAppearance);app.put('/',authenticate,authorize('admin'),requireCurrentAdmin,setAppearance);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
  const url='http://127.0.0.1:'+server.address().port;
  const admin={id:1,role:'admin'},scoped={id:2,role:'admin'},teacher={id:3,role:'teacher'};
  const put=(user,body)=>fetch(url,{method:'PUT',headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+jwt.sign(user,process.env.JWT_SECRET)}:{})},body:JSON.stringify(body)});
  const get=async()=>{const r=await fetch(url);assert.equal(r.headers.get('cache-control'),'no-store');return r.json();};
  const classic={login:'classic',dashboard:'classic'},newLogin={login:'cinematic',dashboard:'classic'},newDashboard={login:'classic',dashboard:'midnight'};
  assert.deepEqual(await get(),classic);
  assert.equal((await put(null,newLogin)).status,401);
  assert.equal((await put(scoped,newLogin)).status,403);
  assert.equal((await put(teacher,newLogin)).status,403);
  assert.equal((await put(admin,{login:'invalid',dashboard:'classic'})).status,400);
  assert.equal((await put(admin,newLogin)).status,200);assert.deepEqual(await get(),newLogin);
  assert.equal((await put(admin,newDashboard)).status,200);assert.deepEqual(await get(),newDashboard);
  active=false;assert.equal((await put(admin,classic)).status,403);active=true;
  assert.equal((await put(admin,classic)).status,200);assert.deepEqual(await get(),classic);
});

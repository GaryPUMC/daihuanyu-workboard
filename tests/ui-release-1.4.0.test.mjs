import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../',import.meta.url));
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const modules=new Map();
function url(f) {
  if (!modules.has(f)) {
    const code=read(f).replace(/from '([.][^']+)'/g,(_,name)=>"from '"+url(path.join(path.dirname(f),name+'.js'))+"'");
    modules.set(f,'data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  }
  return modules.get(f);
}
const disk=new Map();
const app={globalData:{privacyVisible:false}};
globalThis.getApp=()=>app;
let page;
globalThis.Page=p=>{
  page=p;
  p.setData=(patch,callback)=>{Object.assign(p.data,patch);if(callback)callback();};
};
globalThis.wx={getStorageSync:k=>structuredClone(disk.get(k)),setStorageSync:(k,v)=>disk.set(k,structuredClone(v)),showToast:()=>{}};
const s=await import(url('utils/workspace-store.js'));
const ok=r=>{assert.equal(r.ok,true,r.error);return r;};
const today=s.todayKey();
const seed={name:'虚构甲',gender:'女',patientType:'普通',firstAssistant:'模拟助手',admissionDate:today,
  admissionState:'admitted',department:'整形外科',bed:'15',id:'Q140'};
ok(s.createPatient(seed));
ok(s.saveRound(seed.id,{content:'上午',date:today}));
const old=s.getWorkspace();
old.schemaVersion=14;
delete old.archiveTracking;
const keys=s.workspaceStorageKeys();
disk.set(keys.current,structuredClone(old));
const write=wx.setStorageSync;
wx.setStorageSync=(k,v)=>{if(k===keys.trackingSnapshot)throw Error('空间不足');write(k,v)};
assert.throws(()=>s.getWorkspace(),/空间不足/);
assert.deepEqual(disk.get(keys.current),old);
wx.setStorageSync=write;
const migrated=s.getWorkspace();
assert.equal(migrated.schemaVersion,16);
assert.deepEqual(disk.get(keys.trackingSnapshot),old);
assert.deepEqual(s.getWorkspace(),migrated);
const note=ok(s.saveRound(seed.id,{content:'追加原文',date:today,append:true})).round;
ok(s.saveRound(seed.id,{content:'上午更正',date:today}));
assert.deepEqual(s.getPatientRounds(seed.id).map(r=>r.content).sort(),['上午更正','追加原文'].sort());
ok(s.createPatient({...seed,id:'QOTHER',department:'骨科'}));
assert.equal(s.saveRound('QOTHER',{id:note.id,content:'不能串写'}).ok,false);
const task=ok(s.addTask(seed.id,{title:'模拟超声',result:true,dueTime:'01:20',roundId:note.id})).task;
assert.equal(s.addTask(seed.id,{title:'时间错误',dueTime:'24:15'}).ok,false);
assert.equal(s.addTask(seed.id,{title:'日期错误',dueAt:'2026-02-29'}).ok,false);
assert.equal(s.setTaskDone(seed.id,task.id,true).ok,false);
ok(s.addTask('QOTHER',{title:'模拟其他科室'}));
const shift={start:'20:00',end:'08:00'};
ok(s.setWorkShift(shift));
assert.equal(s.setWorkShift({start:'08:00',end:'08:00'}).ok,false);
const w=await import(url('utils/work-board.js'));
const night=w.shiftRange('2026-12-14 00:20',shift);
assert.equal(night.start,'2026-12-13 20:00');
assert.equal(night.end,'2026-12-14 08:00');
assert.deepEqual(w.shiftRange('2026-12-13 22:10',shift),night);
const board=()=>w.buildWorkBoard(s.getWorkspace(),today+' 00:20');
const find=()=>board().items.find(i=>i.taskId===task.id);
assert.equal(find().group,'shift');
assert.equal(board().items.filter(i=>i.type==='task'&&i.department==='骨科').length,1);
assert.equal(w.buildWorkBoard(s.getWorkspace(),today+' 01:21').items.find(i=>i.taskId===task.id).group,'late');
assert.equal(s.updateTracking(find(),{state:'bad'}).ok,false);
ok(s.updateTracking(find(),{state:'待复核',dueAt:today,dueTime:'03:00'}));
assert.equal(find().state,'待复核');
assert.equal(find().dueTime,'03:00');
ok(s.updatePatient(seed.id,{id:'QNEW',department:'骨科',ward:'骨科'}));
assert.equal(find().department,'骨科');
assert.equal(find().encounterId,migrated.patients[0].encounterId);
ok(s.dischargePatient('QNEW',today));
assert.equal(find().departed,true);
ok(s.addClinicalEvent('QNEW','cooperation-discharge-notice','模拟通知'));
ok(s.archivePatient('QNEW'));
const snapshot=s.getWorkspace();
assert.equal(find().archived,true);
ok(s.updateTracking(find(),{state:'仍需处理',note:'模拟复查'}));
assert.equal(find().done,false);
ok(s.updateTracking(find(),{state:'已核对'}));
assert.equal(find().done,true);
assert.equal(s.getOutstandingDischarges(s.getWorkspace(),'骨科')[0].tasks.length,0);
const doc=board().items.find(i=>i.type==='document'&&i.archived);
ok(s.updateTracking(doc,{state:'已完成'}));
assert.equal(board().items.find(i=>i.key===doc.key).done,true);
assert.deepEqual(s.getWorkspace().archivedPatients,snapshot.archivedPatients);
assert.deepEqual(s.getWorkspace().tasks,snapshot.tasks);
assert.equal(s.updateTracking({...find(),encounterId:'bad'},{state:'待复核'}).ok,false);
ok(s.updateTracking(find(),{state:'待复核'}));
assert.equal(find().done,false);
assert.equal(find().history.length>=4,true);
const restored=s.prepareBackupImport(s.getWorkspace()).workspace;
assert.deepEqual(restored.archiveTracking,s.getWorkspace().archiveTracking);
restored.archiveTracking[0].encounterId='bad';
assert.throws(()=>s.prepareBackupImport(restored));
const pages={};
for(const file of JSON.parse(read('app.json')).pages){
  await import(url(file+'.js'));
  pages[path.basename(file)]=page;
  for(const [,action] of read(file+'.wxml').matchAll(/\b(?:bind|catch):?[\w-]+="([\w]+)"/g)) assert.equal(typeof page[action],'function',file+' '+action);
}
assert.ok(read('pages/home/home.wxml').includes('出院后待归档'));
assert.ok(read('pages/home/home.wxml').includes('本班工作'));
assert.match(read('VERSION'),/^1\.4\.\d+\n/);
const boardPage=pages['work-board'];
boardPage.onLoad({});
boardPage.onShow();
assert.ok(boardPage.data.otherCount>0);
boardPage.onHide();
console.log('1.4.0 shift, append, tracking, transfer, archive, migration, page events passed');

// Boundary times, no false midnight deadline, stale edits and archived documents.
assert.equal(w.shiftRange('2027-01-01 02:15',shift).start,'2026-12-31 20:00');
const nextDay=new Date(Date.parse(today)+86400000).toISOString().slice(0,10);
for (const [time,expected] of [['07:59','shift'],['08:00','outside'],['','shift']]) {
  const scheduled=ok(s.addTask('QOTHER',{title:'跨日测试',dueAt:nextDay,dueTime:time})).task;
  const atNight=w.buildWorkBoard(s.getWorkspace(),today+' 22:00').items.find(i=>i.taskId===scheduled.id);
  assert.equal(atNight.group,expected);
  if (!time) assert.notEqual(w.buildWorkBoard(s.getWorkspace(),nextDay+' 22:00').items.find(i=>i.taskId===scheduled.id).group,'late');
}
const stale=find();
ok(s.updateTracking(stale,{state:'待回报',dueAt:nextDay,dueTime:'01:45'}));
assert.equal(s.updateTracking(stale,{state:'已核对'}).ok,false);
assert.equal(find().state,'待回报');
const completedDoc=board().items.find(i=>i.key===doc.key);
ok(s.updateTracking(completedDoc,{state:'待办'}));
assert.equal(board().items.find(i=>i.key===doc.key).done,false);
const fromShelf=s.getWorkspace();
const site=fromShelf.settings.activeDepartment;
ok(s.setWorkShift(null));
assert.equal(s.getWorkspace().settings.workShift,null);
assert.equal(s.getWorkspace().settings.activeDepartment,site);
boardPage.onLoad({mode:'other'});
boardPage.onShow();
try {
  boardPage.changeTab({currentTarget:{dataset:{index:2}}});
  assert.ok(boardPage.data.groups.flatMap(g=>g.rows).every(row=>!row.title.includes('模拟超声')));
  boardPage.open({currentTarget:{dataset:{key:find().key}}});
  assert.equal(boardPage.data.editor.text,'模拟超声');
  boardPage.checkIdentity();
  assert.ok(boardPage.data.identityOpen);
  boardPage.cancel();
  assert.equal(boardPage.data.identityText,'');
} finally {boardPage.onHide();}
assert.ok(boardPage.data.privacyCurtain);

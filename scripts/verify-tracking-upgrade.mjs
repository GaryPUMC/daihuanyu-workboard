// Run from an extracted v1.3.0 or v1.4.0 source tree. In-memory storage only.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const old=process.cwd();
const current=fileURLToPath(new URL('../',import.meta.url));
const read=(dir,file)=>fs.readFileSync(path.join(dir,file),'utf8');
const url=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64');
function load(dir) {
  return import(url(read(dir,'utils/workspace-store.js').replace("'./patient-draft'",JSON.stringify(url(read(dir,'utils/patient-draft.js'))))));
}
const version=read(old,'VERSION').split('\n')[0];
assert.ok(['1.3.0','1.4.0'].includes(version));
const [a,b]=await Promise.all([load(old),load(current)]);
const files=new Map();
globalThis.wx={getStorageSync:k=>structuredClone(files.get(k)),setStorageSync:(k,v)=>files.set(k,structuredClone(v))};
const ok=r=>{assert.equal(r.ok,true,r.error);return r;};
const date=a.todayKey();
for (const [i,id] of ['LIVE','OUT','ARCHIVED','REVOKED'].entries()) {
  ok(a.createPatient({id,bed:String(i+1),gender:'女',admissionDate:date,name:'虚拟测试',department:'整形外科',
    admissionState:'admitted',firstAssistant:'模拟助手',patientType:'普通'}));
  ok(a.addTask(id,{title:'旧待办'}));
  ok(a.saveRound(id,{date,content:'旧摘要'}));
  ok(a.recordProcedure(id,{name:'模拟甲',date}));
  ok(a.recordProcedure(id,{name:'模拟乙',date}));
  for (const op of a.getPatient(id).procedures) ok(a.addDrain(id,'模拟管',op.id));
}
for(const id of ['OUT','ARCHIVED']){
  ok(a.dischargePatient(id,date));
  ok(a.addClinicalEvent(id,'cooperation-discharge-notice','模拟确认'));
}
ok(a.archivePatient('ARCHIVED'));
ok(a.revokePatientRegistration('REVOKED'));
assert.ok(a.addSettingItem('procedures','虚拟旧库术式'));
const base=a.getWorkspace();
const keys=b.workspaceStorageKeys();
assert.equal(base.schemaVersion,version==='1.4.0'?15:14);
const migrated=b.getWorkspace();
assert.equal(migrated.schemaVersion,16);
assert.deepEqual(files.get(version==='1.4.0'?keys.surgerySnapshot:keys.trackingSnapshot),base);
assert.deepEqual(migrated.settings.unassignedProcedures,['虚拟旧库术式']);
assert.deepEqual(b.procedureNames(migrated.settings,'整形外科'),[]);
assert.deepEqual(b.procedureNames(migrated.settings,'骨科'),[]);
assert.deepEqual(migrated,b.getWorkspace());
for (const name of ['patients','archivedPatients','devices','clinicalEvents','observations','medicalRecordCompletions']) {
  assert.deepEqual(migrated[name],base[name],name);
}
assert.equal(migrated.tasks.length,base.tasks.length);
assert.equal(migrated.tasks.every(t=>!t.result && !t.dueTime),true);
assert.equal(b.getDischargeReadiness(b.getPatient('OUT')).noticeDone,true);
ok(b.restoreRevokedRegistration(migrated.revokedRegistrations[0].id));
ok(b.saveRound('REVOKED',{content:'新增记录',append:true}));
assert.equal(b.getPatientRounds('REVOKED').length,2);
assert.equal(b.getPatientBundle('REVOKED').devices.length,2);
assert.ok(b.prepareBackupImport(base).integrity.ok);
console.log('PASS '+version+' -> 1.4.3: active, discharged, archived, recycle, procedures, devices, snapshot and restart');

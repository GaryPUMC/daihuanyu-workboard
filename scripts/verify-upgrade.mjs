// Execute from the 1.2.6 project with: node /path/to/1.4.3/scripts/verify-upgrade.mjs
// No WeChat storage, clipboard, file mutation or network access.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const origin = process.cwd();
const destination = fileURLToPath(new URL('../',import.meta.url));
const text = (root,file) => fs.readFileSync(path.join(root,file),'utf8');
assert.equal(text(origin,'VERSION').split(/\r?\n/)[0],'1.2.6');
assert.equal(text(destination,'VERSION').split(/\r?\n/)[0],'1.4.3');
const uri = source => 'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
async function load(root) {
  const draft = uri(text(root,'utils/patient-draft.js'));
  return import(uri(text(root,'utils/workspace-store.js').replace("'./patient-draft'",JSON.stringify(draft))));
}
const [oldStore,newStore] = await Promise.all([load(origin),load(destination)]);
const files = new Map();
globalThis.wx = {getStorageSync:key=>structuredClone(files.get(key)),
  setStorageSync:(key,value)=>files.set(key,structuredClone(value))};
const today = oldStore.todayKey();
const yesterday = new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
const seed = {name:'模拟测试',patientType:'普通',department:'整形外科',admissionState:'admitted',gender:'男',
  admissionDate:yesterday,surgeryDate:yesterday,surgeryName:'模拟术式',surgeon:'模拟主刀',firstAssistant:'模拟助手'};
const ok = r=>assert.equal(r.ok,true,r.error);
for(const [i,id] of ['SIMACT','SIMOUT','SIMARC','SIMREC'].entries()) {
  ok(oldStore.createPatient({...seed,id,bed:String(i+1)}));
  ok(oldStore.addTask(id,{title:'模拟待办'}));
  ok(oldStore.saveRound(id,{date:today,content:'模拟文字'}));
  const drain = oldStore.addDrain(id,'模拟管').device;
  ok(oldStore.recordDrainVolume(id,drain.id,'12.5',1));
  ok(oldStore.setMedicalRecordRequirementDone(id,'pod:'+yesterday+':1',true));
}
for(const id of ['SIMOUT','SIMARC']) {
  ok(oldStore.dischargePatient(id,today));
  ok(oldStore.addClinicalEvent(id,'cooperation-discharge-notice','旧版本事件'));
}
ok(oldStore.archivePatient('SIMARC'));
ok(oldStore.revokePatientRegistration('SIMREC'));
const before = oldStore.getWorkspace();
assert.equal(before.schemaVersion,13);
const keys = newStore.workspaceStorageKeys();
const write = wx.setStorageSync;
wx.setStorageSync = (key,value) => {
  if (key===keys.procedureMigrationSnapshot) throw Error('模拟空间不足');
  write(key,value);
};
assert.throws(()=>newStore.getWorkspace(),/模拟空间不足/);
assert.deepEqual(files.get(keys.current),before);
wx.setStorageSync = write;
const migrated = newStore.getWorkspace();
assert.equal(migrated.schemaVersion,16);
assert.deepEqual(files.get(keys.procedureMigrationSnapshot),before);
assert.deepEqual(migrated,newStore.getWorkspace());
for(const type of ['patients','archivedPatients','revokedRegistrations','tasks','rounds','devices','observations','medicalRecordCompletions']) {
  assert.equal(migrated[type].length,before[type].length,type);
}
assert.equal(newStore.getDischargeReadiness(newStore.getPatient('SIMOUT')).noticeDone,false);
assert.ok(newStore.getPatient('SIMARC').archived);
assert.equal(newStore.isPostoperative(newStore.getPatient('SIMACT')),false);
ok(newStore.restoreRevokedRegistration(migrated.revokedRegistrations[0].id));
for(const id of ['SIMACT','SIMREC']) {
  ok(newStore.recordProcedure(id,{date:yesterday,name:'模拟术式',linkLegacy:true}));
  const row = newStore.getMedicalRecordBoard().patients.find(p=>p.id===id);
  assert.equal(row.podCells.find(c=>c.pod===1).done,true);
  const bundle = newStore.getPatientBundle(id);
  assert.equal(bundle.observations[0].value,12.5);
  assert.equal(bundle.devices[0].procedureId,bundle.procedures[0].id);
}
assert.equal(newStore.prepareBackupImport(newStore.getWorkspace()).integrity.ok,true);
console.log('PASS 1.2.6 -> 1.4.3: active, discharged, archived, recycle, failure recovery and repeated startup');

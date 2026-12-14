import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const base = fileURLToPath(new URL('../',import.meta.url));
const read = file => fs.readFileSync(path.join(base,file),'utf8');
const urls = new Map();
function moduleUrl(file) {
  if (!urls.has(file)) {
    const code = read(file).replace(/from '(\.[^']+)'/g,(_,target) =>
      "from '"+moduleUrl(path.join(path.dirname(file),target+'.js'))+"'");
    urls.set(file,'data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  }
  return urls.get(file);
}
const memory = new Map();
let current;
const app = {globalData:{privacyVisible:false}};
globalThis.getApp = () => app;
globalThis.wx = {
  getStorageSync:k=>structuredClone(memory.get(k)),
  setStorageSync:(k,v)=>memory.set(k,structuredClone(v)),
  showToast:()=>{}, hideKeyboard:({complete})=>complete(), nextTick:fn=>fn(),
  setClipboardData:({success})=>success()
};
globalThis.Page = obj => {
  current = obj;
  obj.setData = (patch,done) => {
    for(const [key,value] of Object.entries(patch)) {
      const parts = key.split('.');
      const field = parts.pop();
      const parent = parts.reduce((v,k)=>v[k],obj.data);
      parent[field] = value;
    }
    if(done) done();
  };
};
const pages = {};
for (const file of JSON.parse(read('app.json')).pages) {
  await import(moduleUrl(file+'.js'));
  pages[path.basename(file)] = current;
  const wxml = read(file+'.wxml');
  for (const [,action] of wxml.matchAll(/\b(?:bind|catch):?[\w-]+="([\w]+)"/g)) {
    assert.equal(typeof current[action],'function',file+' missing '+action);
  }
}
assert.match(read('VERSION'),/^1\.4\.\d+\n/);
assert.ok(read('pages/home/home.wxml').includes('出院后待归档'));
assert.ok(!read('pages/patient-detail/patient-detail.js').includes('病历已经整理完毕'));
const detail = read('pages/patient-detail/patient-detail.wxml');
assert.doesNotMatch(detail,/出院时刻|结束时刻|dischargeTime|procedureForm.time|item\.time}}/);
assert.equal((detail.match(/mode="time"/g)||[]).length,1);
assert.match(detail,/mode="time" value="{{editForm.admissionTime}}"/);
assert.match(detail,/class="add-link" bindtap="openProcedure"/);
assert.match(read('pages/home/home.wxml'),/class="section-action" bindtap="goDischargedRecords"/);
const s = await import(moduleUrl('utils/workspace-store.js'));
const id = 'TEST130';
const shift = n=>new Date(Date.parse(s.todayKey())+86400000*n).toISOString().slice(0,10);
const ev=(dataset={},value='')=>({currentTarget:{dataset},detail:{value}});
const p = pages['patient-detail'];
const home=pages.home;
const patients=pages.patients;
patients.onShow();
patients.startCreate();
assert.equal(patients.data.form.surgeryDate,'');
patients.planTomorrow();
assert.equal(patients.data.form.surgeryDate,shift(1));
const seed = {id,name:'虚拟病例甲',admissionDate:shift(-2),admissionTime:'21:20',admissionState:'admitted',gender:'女',age:'36',
  patientType:'普通',surgeryDate:shift(1),surgeryName:'虚拟术式',diagnosis:'虚拟诊断',surgeon:'测试主刀',firstAssistant:'测试一助',bed:'加12A',department:'整形外科'};
assert.equal(s.createPatient(seed).ok,true);
home.onShow();
assert.equal(home.data.privacyVisible,false);
assert.equal(home.data.todayPhotoCount,1);
home.togglePrivacy();
home.previewTodayCooperation(ev({type:'photo'}));
home.confirmDialog();
p.onLoad({id});
p.onShow();
assert.equal(p.data.appointmentTypes[0].done,false);
assert.match(p.data.appointmentTypes[0].desc,/已复制/);
p.copyAppointment(ev({type:'photo'}));
p.confirmDialog();
assert.equal(p.data.appointmentTypes[0].done,false);
p.markContact(ev({type:'photo'}));
p.confirmDialog();
assert.equal(p.data.appointmentTypes[0].done,true);
s.updatePatient(id,{surgeryDate:shift(2)});
p.loadPatient();
assert.equal(p.data.appointmentTypes[0].done,false);
p.alterPlan(ev({state:'deferred'}));
p.confirmDialog();
p.openProcedure(ev());
assert.ok(!('time' in p.data.procedureForm));
p.inputProcedure(ev({field:'name'},'模拟手术甲'));
p.inputProcedure(ev({field:'date'},shift(-1)));
p.saveProcedure();
assert.doesNotMatch(p.data.dialog.message,/undefined|\d+:\d+/);
p.confirmDialog();
p.openProcedure(ev());
p.inputProcedure(ev({field:'name'},'模拟手术甲'));
p.inputProcedure(ev({field:'date'},shift(-1)));
p.saveProcedure();
assert.match(p.data.dialog.title,/同名/);
assert.equal(p.data.dialog.payload.confirmSeparate,true);
p.resetDialog();
p.cancelProcedure();
assert.equal(p.data.postoperative,true);
p.addDrain();
p.inputEditor(ev({},'模拟管'));
p.saveEditor();
const dev = p.data.drains[0];
for (const value of ['12','拔']) {
  p.editDrainCell(ev({deviceName:dev.name,deviceId:dev.id,pod:1}));
  p.inputEditor(ev({},value));
  p.saveEditor();
}
assert.match(p.data.drainTable.rows[0].cells[0].text,/12 mL 拔/);
const records = pages['medical-records'];
const reminderTemplate = read('pages/medical-records/medical-records.wxml');
assert.match(reminderTemplate, /summary\.severe \? 'has-severe' : summary\.overdue \? 'has-overdue' : summary\.pending \? 'has-pending' : ''/);
assert.match(reminderTemplate, /legend-swatch overdue[^<]*<\/text>逾期3～6天/);
for (const tone of ['has-severe','has-overdue','has-pending']) {
  assert.ok(read('pages/medical-records/medical-records.wxss').includes('.summary-panel.' + tone));
}
records.onLoad({});
records.onShow();
const first = records.data.patients[0].pendingCells.find(c=>c.kind==='first');
assert.equal(first.dueDate,shift(-1));
assert.match(first.dateLabel,/05:20/);
p.discharge();
assert.deepEqual(p.data.dialog.payload,{dischargeDate:s.todayKey()});
p.confirmDialog();
p.copyAppointment(ev({type:'discharge-notice'}));
assert.doesNotMatch(p.data.dialog.message,/已经整理/);
p.confirmDialog();
p.markDischargeNoticeSent();
p.confirmDialog();
assert.ok(s.getDischargeReadiness(s.getPatient(id)).noticeDone);
s.revertPatientDischarge(id,'模拟');
s.dischargePatient(id,s.todayKey());
p.loadPatient();
p.markDischargeNoticeSent();
assert.equal(p.data.dialog.action,'mark-discharge-notice');
p.confirmDialog();
assert.ok(s.getDischargeReadiness(s.getPatient(id)).noticeDone);
home.onShow();
assert.equal(home.data.outstanding.length,1);
console.log('Page event binding, simulated copy, surgery, drainage, reminders and re-discharge: passed');

let disk = '';
let corrupt = true;
Object.assign(wx,{
  env:{USER_DATA_PATH:'in-memory'}, showLoading:()=>{},hideLoading:()=>{},
  getRandomValues:({length})=>crypto.getRandomValues(new Uint8Array(length)).buffer,
  arrayBufferToBase64:b=>Buffer.from(b).toString('base64'),
  base64ToArrayBuffer:b=>Uint8Array.from(Buffer.from(b,'base64')).buffer,
  getFileSystemManager:()=>({
    writeFileSync:(_path,data)=>{disk=data;},
    readFileSync:()=>corrupt ? disk.slice(0,-1) : disk
  })
});
const settings = pages.settings;
await settings.performExportBackup('Synthetic-passphrase');
assert.equal(settings.data.dialog.title,'备份失败');
assert.ok(!s.getWorkspace().meta.lastBackupVerification);
corrupt=false;
await settings.performExportBackup('Synthetic-passphrase');
assert.ok(settings.data.backupPath && s.getWorkspace().meta.lastBackupVerification);
assert.ok(!disk.includes('虚拟病例甲'));
// UTC evening belongs to the next day in Beijing.
const checked = s.getWorkspace();
checked.meta.lastBackupVerification = {at:'2026-12-13T19:30:00.000Z',kind:'file-check'};
s.saveWorkspace(checked);
settings.loadSettings();
assert.equal(settings.data.verificationDate,'2026-12-14');
assert.match(read('pages/settings.wxml'),/最近校验：{{verificationDate}}/);
delete checked.meta.lastBackupVerification;
s.saveWorkspace(checked);
settings.loadSettings();
assert.equal(settings.data.verificationDate,'');

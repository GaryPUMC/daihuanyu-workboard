import { archiveProgress, formatBeijingDateTime, getMedicalRecordBoard, maskPatient, trackableTasks, trackingDone, trackingKey } from './workspace-store';

function shiftDate(day,offset) {
  const value=Date.parse(day+'T00:00:00Z');
  return Number.isFinite(value) ? new Date(value+offset*86400000).toISOString().slice(0,10) : '';
}

// A repeating overnight shift belongs to the day on which it started.
export function shiftRange(now,shift) {
  const day=now.slice(0,10);
  if (!shift) return {start:day+' 00:00',end:shiftDate(day,1)+' 00:00'};
  const crosses=shift.end<shift.start;
  const startDay=crosses && now.slice(11,16)<shift.end ? shiftDate(day,-1) : day;
  return {start:startDay+' '+shift.start,end:shiftDate(startDay,crosses ? 1 : 0)+' '+shift.end};
}

export function buildWorkBoard(workspace,now=formatBeijingDateTime(new Date()),currentBoard=null) {
  const range=shiftRange(now,workspace.settings.workShift);
  const items=[];
  const byPatient=new Map();
  for (const task of trackableTasks(workspace)) {
    if (!byPatient.has(task.patientId)) byPatient.set(task.patientId,[]);
    byPatient.get(task.patientId).push(task);
  }
  const documents=new Map();
  const departments=new Set(workspace.patients.map(p=>p.department));
  for (const dept of departments) {
    const board=currentBoard && currentBoard.department===dept ? currentBoard : getMedicalRecordBoard(now.slice(0,10),workspace,dept);
    for (const row of board.patients) if (row.pendingCount) documents.set(row.id,row.pendingCount);
  }
  for (const patient of [...workspace.patients,...workspace.archivedPatients]) {
    const masked=maskPatient(patient,workspace.settings.departmentWards);
    const base={patientId:patient.id,encounterId:patient.encounterId,archived:patient.archived,
      department:patient.department,location:masked.locationLabel,name:masked.displayName,
      departed:Boolean(patient.actualDischargeDate || patient.archived),care:patient.archived?'已归档':masked.careStatus};
    const add=(ref,source)=>{
      const saved=archiveProgress(workspace,patient,ref);
      const state=saved.state || source.trackingState || (source.status==='done'?'已完成':source.result?'待回报':'待办');
      const history=saved.history || source.history || [];
      const dueAt=String(saved.dueAt ?? source.dueAt ?? '').slice(0,10);
      const dueTime=saved.dueTime ?? source.dueTime ?? '';
      const due=dueAt+(dueTime?' '+dueTime:'');
      const done=trackingDone(state);
      const late=due && (dueTime ? due<now : dueAt<now.slice(0,10));
      // Date-only items overlap the whole calendar day. Never invent a deadline at midnight.
      const inShift=due && (dueTime ? due>=range.start && due<range.end
        : dueAt+' 00:00'<range.end && shiftDate(dueAt,1)+' 00:00'>range.start);
      const group=done?'done':late?'late':inShift?'shift':!due?'undated':'outside';
      const key=trackingKey({...base,...ref});
      items.push({...base,...ref,key,title:source.title,important:source.priority==='重要',result:!!source.result,
        done,group,due,dueAt,dueTime,state,history,revision:history.length,count:source.count || 1});
    };
    for (const task of byPatient.get(patient.id) || []) {
      if (patient.archived && task.status==='done') continue;
      add({type:'task',taskId:task.id},task);
    }
    if (patient.archived) patient.archivedPending.forEach((title,index)=>add({type:'document',index},{title}));
    else if (documents.has(patient.id)) add({type:'records'},{title:'核对病历',count:documents.get(patient.id)});
  }
  const order=['late','shift','undated','outside','done'];
  items.sort((a,b)=>order.indexOf(a.group)-order.indexOf(b.group) ||
    (a.dueAt+(a.dueTime || '99:99')).localeCompare(b.dueAt+(b.dueTime || '99:99')) ||
    Number(b.important)-Number(a.important) || a.location.localeCompare(b.location));
  const pending=items.filter(i=>!i.done);
  const count=list=>list.reduce((sum,i)=>sum+i.count,0);
  const own=pending.filter(i=>i.department===workspace.settings.activeDepartment);
  return {range,items,ownCount:count(own),otherCount:count(pending)-count(own),
    lateCount:count(own.filter(i=>i.group==='late')),shiftCount:count(own.filter(i=>i.group==='shift'))};
}

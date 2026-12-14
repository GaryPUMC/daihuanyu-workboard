import { addTask, formatBeijingDateTime, getWorkspace, maskPatient, setWorkShift, todayKey, trackingStates, updateTracking } from '../../utils/workspace-store';
import { buildWorkBoard } from '../../utils/work-board';

const tabs=['未清','本班','追结果','离院','已结清'];
const headings={late:'已逾期',shift:'班内到期',undated:'文书核对',outside:'其他时段',done:'已结清'};
const toast=title=>wx.showToast({title,icon:'none'});
const initial={visible:false,dirty:false,title:''};
Page({
  data:{tabs,tab:0,other:false,visible:false,groups:[],editor:initial,keyboard:0,shift:null,saveError:'',discardPending:false,choosing:false,verifying:false},
  onLoad(options) {
    this.focusId=decodeURIComponent(options.id || '');
    this.setData({tab:options.mode==='departed'?3:0,other:options.mode==='other'});
    this.createOnShow=options.mode==='new';
    this.roundId=decodeURIComponent(options.round || '');
    this.requestedTask=decodeURIComponent(options.task || '');
  },
  onShow() {
    this.refresh();
    if (this.createOnShow) {
      this.createOnShow=false;
      if (this.patient && !this.patient.archived) this.beginCreate(this.patient,true);
      else { this.roundId='';toast('当前患者无法新增待办'); }
    }
    if (this.requestedTask) {
      const row=this.items.find(i=>i.taskId===this.requestedTask && i.patientId===this.focusId);
      this.requestedTask='';
      if (row) this.edit(row);
    }
    clearInterval(this.clock);
    this.clock=setInterval(()=>{if(!this.data.choosing && !this.data.editor.visible && !this.data.privacyCurtain)this.refresh();},30000);
  },
  onHide() { clearInterval(this.clock);this.setData({keyboard:0,visible:false,identityOpen:false,identityText:'',privacyCurtain:true}); },
  onUnload() { clearInterval(this.clock); },
  onPullDownRefresh() { if(!this.data.editor.visible)this.refresh();wx.stopPullDownRefresh(); },
  resumeProtectedPage() { this.setData({privacyCurtain:false});this.refresh(); },
  refresh(w=getWorkspace(),afterRender) {
    const now=formatBeijingDateTime(new Date());
    const board=buildWorkBoard(w,now);
    const department=w.settings.activeDepartment;
    const {tab,other,visible}=this.data;
    const choices=w.patients.filter(p=>(p.department!==department)===other).map(p=>{
      const m=maskPatient(p,w.settings.departmentWards);
      return {encounter:p.encounterId,label:m.locationLabel+'　'+m.displayName,
        detail:(other ? p.department+' · ' : '')+m.careStatus+' · '+m.displayId};
    });
    this.patient=[...w.patients,...w.archivedPatients].find(p=>p.id===this.focusId);
    const masked=this.patient && maskPatient(this.patient,w.settings.departmentWards);
    this.items=board.items;
    const groups={};
    for (const row of board.items) {
      if (this.focusId ? row.patientId!==this.focusId : (row.department!==department)!==other) continue;
      if (row.done!==(tab===4) || (tab===1 && !['late','shift'].includes(row.group)) ||
          (tab===2 && !row.result) || (tab===3 && !row.departed)) continue;
      if (!groups[row.group]) groups[row.group]={key:row.group,title:headings[row.group],count:0,rows:[]};
      const group=groups[row.group];
      group.count+=row.count;
      group.rows.push({key:row.key,justAdded:!!this.addedId && row.taskId===this.addedId,location:row.location,name:row.name,care:row.care,department:row.department,
        important:row.important,state:row.type==='records'?row.count+' 项':row.state,due:row.due,
        title:visible || row.type!=='task' ? row.title : row.result?'结果追踪 · 点开核对':'普通待办 · 点开核对'});
    }
    const shift=w.settings.workShift || null;
    this.setData({choices,groups:Object.values(groups),department,otherCount:board.otherCount,ownCount:board.ownCount,
      shift,now,period:shift ? board.range.start.slice(5)+' 至 '+board.range.end.slice(5) : todayKey()+' 全天',
      focused:!!this.focusId,patientLabel:masked ? masked.locationLabel+'　'+masked.displayName : '未找到患者',
      canCreate:!!this.patient && !this.patient.archived},afterRender);
  },
  changeTab(e) { this.addedId=null;this.setData({tab:Number(e.currentTarget.dataset.index)},()=>this.refresh()); },
  changeScope() { this.addedId=null;this.setData({other:!this.data.other,tab:0},()=>this.refresh()); },
  reveal() { this.setData({visible:!this.data.visible},()=>this.refresh()); },
  chooseShift() {
    this.setData({editor:{visible:true,kind:'shift',title:'选择每日班次',start:'08:00',end:'18:00',
      ...this.data.shift,allDay:!this.data.shift}});
  },
  startAdd(e) {
    if (this.data.editor.visible || this.data.privacyCurtain || this.data.choosing) return;
    const result=e.currentTarget.dataset.kind==='result';
    if (this.focusId) {
      if (!this.patient || this.patient.archived) return toast('当前患者无法新增待办');
      return this.beginCreate(this.patient,result);
    }
    this.setData({choosing:true,chooseResult:result});
  },
  cancelChoice() { this.setData({choosing:false}); },
  selectPatient(e) {
    if (!this.data.choosing || this.data.privacyCurtain) return;
    const encounter=e.currentTarget.dataset.encounter;
    const w=getWorkspace();
    const patient=w.patients.find(p=>p.encounterId===encounter);
    if (!patient || !this.data.choices.some(c=>c.encounter===encounter) ||
        w.settings.activeDepartment!==this.data.department ||
        (patient.department!==this.data.department)!==this.data.other) {
      this.refresh(w);
      return toast('患者或科室已变化，请重选');
    }
    this.beginCreate(patient,this.data.chooseResult,w);
  },
  beginCreate(patient,result,w=getWorkspace()) {
    const roundId=this.roundId;
    this.roundId='';
    const note=roundId && w.rounds.find(r=>r.patientId===patient.id && r.id===roundId);
    if (roundId && !note) return toast('查房记录已变化，请重新打开');
    const masked=maskPatient(patient,w.settings.departmentWards);
    this.target={id:patient.id,encounterId:patient.encounterId,department:patient.department,
      activeDepartment:w.settings.activeDepartment};
    this.setData({choosing:false,editor:{visible:true,kind:'create',title:'添加待办',
      identity:patient.department+' · '+masked.locationLabel+'　'+masked.displayName+(note?' · 查房 '+formatBeijingDateTime(note.createdAt):''),
      dueAt:todayKey(),dueTime:'',text:note ? note.content : '',roundId:note ? note.id : '',result,important:false}});
  },
  open(e) {
    const row=this.items.find(i=>i.key===e.currentTarget.dataset.key);
    if (!row) return;
    if (row.type==='records') return wx.navigateTo({url:'/pages/medical-records/medical-records?focus='+encodeURIComponent(row.patientId)+'&mode='+(row.departed?'discharged':'active')});
    this.edit(row);
  },
  edit(row) {
    this.selected=row;
    this.setData({identityOpen:false});
    this.setData({editor:{visible:true,kind:'update',title:row.archived?'归档后追踪':'更新进度',
      identity:row.department+' · '+row.location+' · '+row.name+' · '+row.care,
      text:row.title,note:'',states:trackingStates(row),state:row.state,dueAt:row.dueAt,dueTime:row.dueTime,
      archived:row.archived,history:row.history.slice().reverse().map(h=>({...h,time:formatBeijingDateTime(h.at)}))}});
  },
  checkIdentity() {
    if (this.data.identityOpen) return this.setData({identityOpen:false,identityText:''});
    const id=(this.selected || this.target).encounterId;
    const w=getWorkspace();
    const p=[...w.patients,...w.archivedPatients].find(p=>p.encounterId===id);
    if (p) this.setData({identityOpen:true,identityText:p.name+' · '+p.id});
  },
  change(e) {
    if (!this.data.editor.visible) return;
    const {field,value}=e.currentTarget.dataset;
    const editor={...this.data.editor,[field]:value===undefined?e.detail.value:value,dirty:true};
    if (field==='dueTime' && !editor.dueAt) editor.dueAt=todayKey();
    if (field==='start' || field==='end') editor.allDay=false;
    this.setData({editor,saveError:''});
  },
  toggle(e) {
    const {field,choice}=e.currentTarget.dataset;
    this.setData({saveError:'',editor:{...this.data.editor,[field]:choice ? choice==='yes' : !this.data.editor[field],dirty:true}});
  },
  keyboard(e) {
    if (this.data.editor.visible) this.setData({keyboard:e.detail.height || 0});
  },
  requestCancel() {
    if (this.data.editor.dirty) this.setData({discardPending:true});
    else this.cancel();
  },
  continueEditing() { this.setData({discardPending:false}); },
  cancel() {
    this.selected=null;
    this.target=null;
    this.pendingTask=null;
    this.setData({editor:initial,keyboard:0,verifying:false,saveError:'',discardPending:false,identityOpen:false,identityText:''});
  },
  save(e) {
    if (!this.data.editor.visible || this.data.privacyCurtain || this.data.discardPending || this.busy) return;
    if (this.pendingTask) return this.verifyAdded();
    this.busy=true;
    const d={...this.data.editor};
    // The native form may contain the final IME text before the last input event.
    const values=e && e.detail && e.detail.value;
    const field=d.kind==='create' ? 'text' : 'note';
    if (d.kind!=='shift' && values && typeof values[field]==='string') d[field]=values[field];
    const fail=saveError=>this.setData({editor:{...d,dirty:true},saveError});
    let result;
    try {
      if (d.kind==='shift') result=setWorkShift(d.allDay?null:{start:d.start,end:d.end});
      else if (d.kind==='create') {
        if (!d.text.trim()) return fail('请填写待办内容');
        const target=this.target;
        const w=getWorkspace();
        const current=w.patients.find(p=>p.id===target.id);
        if (!current || current.encounterId!==target.encounterId || current.department!==target.department ||
            w.settings.activeDepartment!==target.activeDepartment) {
          return fail('患者或科室已变化，请重新选择患者');
        }
        result=addTask(target.id,{title:d.text.trim(),dueAt:d.dueAt,dueTime:d.dueTime,
          result:d.result,priority:d.important?'重要':'普通',roundId:d.roundId,source:d.roundId?'查房转入':'本班工作'});
      } else result=updateTracking(this.selected,d);
      if (!result.ok) return fail(result.error || '未保存，请核对填写内容');
    } catch(error) {
      return fail('未保存，请检查本机存储空间后重试');
    } finally { this.busy=false; }
    if (d.kind==='create') {
      this.pendingTask={task:result.task,draft:d};
      return this.verifyAdded();
    }
    this.cancel();
    this.addedId=null;
    try { this.refresh(); }
    catch(error) { return toast('已保存，列表刷新失败，请重新打开'); }
    toast(d.kind==='update'?'已记录进度':'已保存班次');
  },
  verifyAdded() {
    // If the read fails, the next submission only checks this id. Never insert it twice.
    const {task,draft}=this.pendingTask;
    let w;
    try { w=getWorkspace(); }
    catch(error) {
      return this.setData({editor:{...draft,dirty:true},verifying:true,
        saveError:'暂时无法核实写入结果，请点「核实保存」。请勿重复添加。'});
    }
    const saved=w.tasks.find(t=>t.id===task.id && t.patientId===task.patientId);
    if (!saved) {
      this.pendingTask=null;
      return this.setData({editor:{...draft,dirty:true},verifying:false,
        saveError:'未保存，未读到新记录。请检查本机存储后重试。'});
    }
    this.cancel();
    this.addedId=task.id;
    this.setData({tab:0});
    try {
      this.refresh(w,()=>{
        if (this.addedId===task.id && wx.pageScrollTo) wx.pageScrollTo({selector:'#added-task',duration:0});
      });
    } catch(error) { return toast('已保存，列表刷新失败，请重新打开'); }
    toast(saved.result?'已添加结果追踪':'已添加普通待办');
  },
});

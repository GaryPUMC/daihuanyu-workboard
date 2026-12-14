import { getWorkspace, procedureNames, editProcedureLibrary } from '../../utils/workspace-store';
import { emptyDialog, createDialog } from '../../utils/ui-state';

Page({
  data:{department:'',departments:[],names:[],unassigned:[],targets:[],draft:'',editing:'',dialog:emptyDialog()},
  onShow() { this.refresh(this.data.department); },
  refresh(requested) {
    const settings=getWorkspace().settings;
    const departments=settings.departments;
    const department=departments.includes(requested) ? requested : settings.activeDepartment;
    this.setData({department,departments,departmentIndex:departments.indexOf(department),
      names:procedureNames(settings,department),targets:departments.filter(d=>d!==department),
      unassigned:settings.unassignedProcedures,editing:'',draft:'',dialog:emptyDialog()});
  },
  switchDepartment(e) { this.refresh(this.data.departments[Number(e.detail.value)]); },
  input(e) { this.setData({draft:e.detail.value}); },
  edit(e) {
    const name=this.data.names[e.currentTarget.dataset.index];
    this.setData({editing:name,draft:name});
  },
  cancel() { this.setData({editing:'',draft:''}); },
  save() {
    const {editing,draft,department}=this.data;
    this.apply({department,action:editing?'rename':'add',name:editing || draft,value:draft});
  },
  operate(e) {
    const {action,index}=e.currentTarget.dataset;
    const {department,targets,names,unassigned}=this.data;
    const name=(action==='assign'?unassigned:names)[index];
    const target=action==='move'?targets[Number(e.detail.value)]:'';
    const payload={action,department,name,target};
    if (action==='up' || action==='down') return this.apply(payload);
    const title={remove:'从本科室移除术式？',move:'移动到其他科室？',assign:'确认分配旧术式？'}[action];
    const message=action==='remove'?'从'+department+'移除“'+name+'”。':
      '将“'+name+'”'+(action==='assign'?'分配至':'从'+department+'移至')+(target || department)+'。';
    this.setData({dialog:createDialog({title,message:message+'已有患者的记录不会改变。',payload,
      tone:action==='remove'?'danger':'default',confirmText:action==='remove'?'移除':'确认'})});
  },
  closeDialog() { this.setData({dialog:emptyDialog()}); },
  confirmDialog() {
    const payload=this.data.dialog.payload;
    this.closeDialog();
    if (payload) this.apply(payload);
  },
  apply(payload) {
    const result=editProcedureLibrary(payload);
    if (!result.ok) return wx.showToast({title:result.error,icon:'none'});
    this.refresh(payload.department);
  },
});

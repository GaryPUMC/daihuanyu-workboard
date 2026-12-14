
import { patientDraftErrorText, validatePatientDraft } from './patient-draft';

const LEGACY_STORAGE_KEY = 'daihuanyu_workboard_local_v1';
const PREVIOUS_STORAGE_KEY = 'daihuanyu_workboard_local_v2';
const STORAGE_KEY = 'daihuanyu_workboard_local_v3';
const MIGRATION_SNAPSHOT_KEY = 'daihuanyu_workboard_migration_snapshot_v2';
const RESTORE_SNAPSHOT_KEY = 'daihuanyu_workboard_restore_snapshot_v3';
const SIMULATION_CLEANUP_SNAPSHOT_KEY = 'daihuanyu_workboard_simulation_cleanup_snapshot_v1';
const V4_MIGRATION_SNAPSHOT_KEY = 'daihuanyu_workboard_migration_snapshot_v4';
const PREOP_MIGRATION_SNAPSHOT_KEY = 'daihuanyu_workboard_preop_migration_snapshot_v12';
const MEDICAL_RECORD_MIGRATION_SNAPSHOT_KEY = 'daihuanyu_workboard_medical_record_migration_snapshot_v13';
const PROCEDURE_SNAPSHOT_KEY = 'daihuanyu_workboard_procedure_snapshot_v14';
const TRACKING_SNAPSHOT_KEY = 'daihuanyu_workboard_tracking_snapshot_v15';
const SURGERY_SNAPSHOT_KEY = 'daihuanyu_workboard_surgery_snapshot_v16';
const SCHEMA_VERSION = 16;
const PATIENT_RECORD_KEYS = ['rounds', 'tasks', 'taskDrafts', 'stageLogs', 'devices', 'observations', 'clinicalEvents', 'pathologySpecimens', 'medicalRecordCompletions'];

export const PLASTIC_PATIENT_TYPES = ['普通', '国疗', '日间'];
export const ALLERGY_STATUS_OPTIONS = ['unknown', 'none', 'present'];
const PLASTIC_SURGERY_NAME_CONFIRM_TASK = '与主刀确认手术名称，并核实手术同意书名称';
const PLASTIC_CONSENT_TASK = '核查手术同意书等已签署';

const LEGACY_PREOP_CHECK_KEYS = {
  [PLASTIC_SURGERY_NAME_CONFIRM_TASK]: 'surgeryNameConfirmed',
  [PLASTIC_CONSENT_TASK]: 'consentSigned',
  '核查术前检查已完善并打印化验单': 'testsReviewed',
  '核查入院病史已签字': 'historySigned',
  '完成术前拍照': 'photosCompleted',
};
const LEGACY_PREOP_CHECK_TITLES = {
  surgeryNameConfirmed: '与主刀确认正式术式',
  consentSigned: '核查手术同意书等已签署',
  testsReviewed: '核查术前检查已完善并打印化验单',
  historySigned: '核查入院病史已签字',
  photosCompleted: '完成术前拍照',
};
const BUILTIN_PATH_RULE_IDS = new Set(['rule-preop-1', 'rule-pod-0', 'rule-pod-1', 'rule-discharge']);
const RETIRED_WORKFLOW_TASK_SOURCE = '已退休的系统流程任务';
const MIGRATED_CUSTOM_PATH_SOURCE = '旧路径转普通待办';

const DEFAULT_ROUND_ACTIONS = [
  { id: 'round-action-dressing', title: '换药', category: '查房', priority: '普通', effect: null },
  { id: 'round-action-blood-test', title: '复查血常规', category: '检查', priority: '普通', effect: null },
  { id: 'round-action-drain', title: '记录引流量', category: '术后观察', priority: '重要', postoperativeOnly: true, effect: null },
];

const DEFAULT_SETTINGS = {
  activeDepartment: '整形外科',
  departments: ['轮转通用', '整形外科', '普外科', '骨科', '泌尿外科', '妇产科', '神经外科'],
  archivedDepartments: [],
  // Omit a department here to use its single, hidden default ward. Add two or
  // more wards in Settings to enable an explicit ward selector for that department.
  departmentWards: {},
  departmentProcedures: {}, unassignedProcedures: [],
  diagnoses: [],
  taskCategories: ['查房', '检查', '沟通签字', '术前准备', '术后观察', '出院整理', '其他'],
  conditionTags: ['有引流', '留置导尿', '抗凝中'],
  firstAssistants: ['张明子', '张文超', '李硕', '常国婧'],
  roundActionTemplates: DEFAULT_ROUND_ACTIONS,
  // 默认遮挡。显名仅在本次前台会话内有效。
  privacyMaskEnabled: true,
  clinicalPresetVersion: 5,
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function uniqueId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// All calendar fields in this app use Beijing time (UTC+8), irrespective of device timezone.
export function todayKey(date = new Date()) {
  const beijing = new Date(date.getTime() + 8 * 60 * 60000);
  const year = beijing.getUTCFullYear();
  const month = `${beijing.getUTCMonth() + 1}`.padStart(2, '0');
  const day = `${beijing.getUTCDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatBeijingDateTime(value, withSeconds = false) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const beijing = new Date(date.getTime() + 8 * 60 * 60000);
  const year = beijing.getUTCFullYear();
  const month = `${beijing.getUTCMonth() + 1}`.padStart(2, '0');
  const day = `${beijing.getUTCDate()}`.padStart(2, '0');
  const hour = `${beijing.getUTCHours()}`.padStart(2, '0');
  const minute = `${beijing.getUTCMinutes()}`.padStart(2, '0');
  const second = `${beijing.getUTCSeconds()}`.padStart(2, '0');
  return `${year}-${month}-${day} ${hour}:${minute}${withSeconds ? `:${second}` : ''}`;
}

function localDate(dateString) {
  if (!dateString) return null;
  const parts = `${dateString}`.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((item) => !Number.isFinite(item))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function dayDifference(later, earlier) {
  const one = localDate(later);
  const two = localDate(earlier);
  if (!one || !two) return null;
  return Math.round((one.getTime() - two.getTime()) / 86400000);
}

function validDateKey(value) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function hasActualDischarge(patient) {
  return Boolean(patient && (patient.actualDischargeDate || patient.archived));
}

function validatePatientDates(patient, { enforceDaySurgerySameDay = true } = {}) {
  const fields = [['admissionDate', '入院日期'], ['surgeryDate', '手术日期'], ['plannedDischargeDate', '计划出院日期'], ['actualDischargeDate', '实际出院日期']];
  const invalid = fields.find(([key]) => !validDateKey(`${patient[key] || ''}`));
  if (invalid) return `${invalid[1]}格式无效`;
  const admission = patient.admissionDate || '';
  const surgery = patient.surgeryDate || '';
  const plannedDischarge = patient.plannedDischargeDate || '';
  const actualDischarge = patient.actualDischargeDate || '';
  if (admission && surgery && admission > surgery) return '入院日期不能晚于手术日期';
  if (surgery && plannedDischarge && surgery > plannedDischarge) return '手术日期不能晚于计划出院日期';
  if (!surgery && admission && plannedDischarge && admission > plannedDischarge) return '入院日期不能晚于计划出院日期';
  if ((patient.procedures || []).some(op => actualDischarge && op.date > actualDischarge)) return '实际手术不能晚于实际出院日期';
  if (!surgery && admission && actualDischarge && admission > actualDischarge) return '入院日期不能晚于实际出院日期';
  if (actualDischarge && actualDischarge > todayKey()) return '实际出院日期不能晚于今天';
  if (enforceDaySurgerySameDay && patient.patientType === '日间') {
    if (!admission || !surgery) return '日间患者请填写入院和手术日期';
    if (admission && surgery && admission !== surgery) return '日间手术患者的入院日期与手术日期必须为同一天';
    if (!plannedDischarge) return '日间患者请填写计划出院日期';
    if (plannedDischarge && admission !== plannedDischarge) return '日间患者的计划出院日期必须与入院日期同一天';
    if (actualDischarge && (!admission || !surgery || admission !== actualDischarge || surgery !== actualDischarge)) return '日间患者的入院、手术与实际出院日期必须为同一天';
  }
  return '';
}

function validatePatientClinicalFields(patient) {
  if (patient.allergyStatus === 'present' && !`${patient.allergies || ''}`.trim()) return '请填写过敏史详情，或改为“无／未核实”';
  return '';
}

export function getDepartmentWards(department, settings = {}) {
  const name = `${department || ''}`.trim();
  const mapping = settings.departmentWards && typeof settings.departmentWards === 'object' ? settings.departmentWards : settings;
  const configured = mapping && Array.isArray(mapping[name]) ? Array.from(new Set(mapping[name].map((ward) => `${ward || ''}`.trim()).filter(Boolean))) : [];
  return configured.length ? configured : (name ? [name] : []);
}

function validatePatientWard(patient, settings) {
  const wards = getDepartmentWards(patient.department, settings);
  const ward = `${patient.ward || ''}`.trim();
  if (wards.length > 1 && !ward) return '该科室有多个病房，请选择病房';
  if (ward && !wards.includes(ward)) return `病房“${ward}”不在${patient.department || '当前科室'}的设置中`;
  return '';
}

function validateWorkspacePatientDates(workspace) {
  const options = { enforceDaySurgerySameDay: false };
  const invalid = [...(workspace.patients || []), ...(workspace.archivedPatients || [])].find((patient) => validatePatientDates(patient, options));
  return invalid ? validatePatientDates(invalid, options) : '';
}

function emptyWorkspace() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: clone(DEFAULT_SETTINGS),
    patients: [],
    archivedPatients: [],
    archiveTracking: [],
    rounds: [],
    tasks: [],
    taskDrafts: [],
    stageLogs: [],
    devices: [],
    observations: [],
    clinicalEvents: [],
    pathologySpecimens: [],
    medicalRecordCompletions: [],
    revokedRegistrations: [],
    legacyWorkflow: null,
    meta: { createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  };
}

function inferGender(patient) {
  if (patient.gender) return patient.gender;
  if (/(F|女)\s*$/i.test(patient.ageSex || '')) return '女';
  if (/(M|男)\s*$/i.test(patient.ageSex || '')) return '男';
  return '';
}

function inferAge(patient) {
  if (patient.age !== undefined && patient.age !== null) return (`${patient.age}`.match(/\d+/) || [''])[0];
  const match = `${patient.ageSex || ''}`.match(/\d+/);
  return match ? match[0] : '';
}

export function formatAgeSex(age, gender) {
  const sex = gender === '女' ? 'F' : gender === '男' ? 'M' : '';
  return [age ? `${age}岁` : '', sex].filter(Boolean).join(' / ');
}

function numericOnly(value) {
  const match = `${value || ''}`.match(/\d+/);
  return match ? match[0] : '';
}

function normalizePatient(patient, archived = false, fallbackDepartment = '轮转通用') {
  const gender = inferGender(patient);
  const age = inferAge(patient);
  const legacyConditions = Array.isArray(patient.conditions) ? patient.conditions : [];
  const existingPostop = patient.postopStatus || {};
  const existingIntraop = patient.intraopStatus || {};
  const department = patient.department || fallbackDepartment;
  const rawStage = patient.stage || '';
  const wasDischarged = archived || Boolean(patient.archived) || ['出院', '整理'].includes(rawStage);
  const legacyDischargeDate = patient.dischargeDate || '';
  const patientType = PLASTIC_PATIENT_TYPES.includes(patient.patientType) ? patient.patientType : '';
  const allergyStatus = ALLERGY_STATUS_OPTIONS.includes(patient.allergyStatus) ? patient.allergyStatus : (patient.allergies || patient.allergyHistory ? 'present' : 'unknown');
  if (patient.withdrawnProcedures != null && !Array.isArray(patient.withdrawnProcedures)) throw new Error('已撤销手术格式错误');
  const sourceChecks = patient.preopChecks && typeof patient.preopChecks === 'object' ? patient.preopChecks : {};
  const confirmedSurgeryName = `${patient.confirmedSurgeryName || ''}`.trim();
  const sourceConfirmationAt = patient.surgeryNameConfirmedAt || sourceChecks.surgeryNameConfirmed || '';
  const surgeryNameConfirmedAt = confirmedSurgeryName && sourceConfirmationAt ? sourceConfirmationAt : '';
  const explicitAdmissionState = ['planned', 'admitted'].includes(patient.admissionState) ? patient.admissionState : '';
  // schema 10 及更早版本没有显式入院状态。迁移时保持原有日期语义，
  // 对缺少日期或床位的记录额外标记待核实，不静默补造事实。
  const legacyAdmissionState = wasDischarged || patient.actualDischargeDate
    ? 'admitted'
    : (patient.admissionDate && validDateKey(`${patient.admissionDate}`) && patient.admissionDate > todayKey() ? 'planned' : 'admitted');
  const admissionState = explicitAdmissionState || legacyAdmissionState;
  const admissionStateNeedsReview = Boolean(patient.admissionStateNeedsReview || (!explicitAdmissionState && (!patient.admissionDate || (admissionState === 'admitted' && !String(patient.bed ?? '').trim()))));
  return {
    id: `${patient.id || patient.hospitalId || uniqueId('patient')}`,
    encounterId: patient.encounterId || uniqueId('stay'),
    planId: patient.planId || uniqueId('plan'),
    planState: patient.planState || (patient.surgeryDate ? 'review' : 'none'),
    ...(Array.isArray(patient.withdrawnProcedures) && patient.withdrawnProcedures.length ? {withdrawnProcedures:clone(patient.withdrawnProcedures)} : {}),
    procedures: Array.isArray(patient.procedures) ? clone(patient.procedures) : [],
    admissionTime: patient.admissionTime || '',
    ...(patient.dischargeTime ? {dischargeTime:patient.dischargeTime} : {}), // 旧备份原值，仅保留
    dischargeEventId: patient.actualDischargeDate || wasDischarged ? patient.dischargeEventId || uniqueId('discharge') : '',
    archivedPending: Array.isArray(patient.archivedPending) ? patient.archivedPending.slice() : [],
    name: patient.name || '',
    bed: String(patient.bed ?? '').trim(),
    age,
    gender,
    ageSex: formatAgeSex(age, gender),
    department,
    ward: `${patient.ward || ''}`.trim(),
    patientType,
    diagnosis: patient.diagnosis || '',
    admissionState,
    admissionStateNeedsReview,
    admissionDate: patient.admissionDate || '',
    surgeryDate: patient.surgeryDate || '',
    // v7 and earlier used dischargeDate for both a plan and a completed discharge.
    // Keep that data without guessing: completed records become actual, all others planned.
    plannedDischargeDate: patient.plannedDischargeDate || (!wasDischarged ? legacyDischargeDate : ''),
    actualDischargeDate: patient.actualDischargeDate || (wasDischarged ? legacyDischargeDate : ''),
    allergyStatus,
    allergies: allergyStatus === 'none' ? '' : patient.allergies || patient.allergyHistory || '',
    surgeryName: patient.surgeryName || patient.procedure || '',
    confirmedSurgeryName,
    surgeryNameConfirmedAt,
    surgeon: patient.surgeon || '',
    firstAssistant: patient.firstAssistant || '',
    templateId: patient.templateId || '',
    stage: rawStage,
    conditions: legacyConditions.filter((item) => !['有引流', '留置导尿'].includes(item)),
    legacyDrainPresent: Boolean(patient.legacyDrainPresent || legacyConditions.includes('有引流')),
    postopStatus: {
      urinaryCatheter: existingPostop.urinaryCatheter || (legacyConditions.includes('留置导尿') ? 'present' : 'unknown'),
      monitoring: existingPostop.monitoring || 'unknown',
      oxygen: existingPostop.oxygen || 'unknown',
      antibiotic: existingPostop.antibiotic || 'unknown',
    },
    intraopStatus: {
      assistant: existingIntraop.assistant || 'unknown',
      drain: existingIntraop.drain || 'unknown',
      urinaryCatheter: existingIntraop.urinaryCatheter || 'unknown',
      pathology: existingIntraop.pathology || 'unknown',
    },
    workflowOverride: Array.isArray(patient.workflowOverride) ? patient.workflowOverride : [],
    drainRowCount: Math.max(0, Number(patient.drainRowCount) || 0),
    archived: archived || Boolean(patient.archived),
    archivedAt: patient.archivedAt || '',
    createdAt: patient.createdAt || new Date().toISOString(),
    updatedAt: patient.updatedAt || new Date().toISOString(),
  };
}

function normalizeTask(task, patientId) {
  const dueAt = task.dueAt || (task.due && /^\d{4}-\d{2}-\d{2}/.test(task.due) ? task.due : todayKey());
  return {
    id: task.id || uniqueId('task'), patientId, title: task.title || '',
    result: task.result === true, dueTime: task.dueTime || '', roundId: task.roundId || '',
    trackingState: task.trackingState || '', history: Array.isArray(task.history) ? clone(task.history) : [],
    category: task.category || '其他', priority: task.priority || '普通', dueAt,
    status: task.status || (task.done ? 'done' : 'todo'), source: task.source || '手动添加',
    sourceRef: task.sourceRef || '', stage: task.stage || '', critical: Boolean(task.critical), effect: task.effect || null,
    completionNote: task.completionNote || '', createdAt: task.createdAt || new Date().toISOString(),
    completedAt: task.completedAt || '',
  };
}

function normalizeRound(round, patientId) {
  return {
    id: round.id || uniqueId('round'), patientId, date: round.date || todayKey(),
    append: round.append === true,
    content: typeof round.content === 'string' ? round.content : '',
    createdAt: round.createdAt || new Date().toISOString(), updatedAt: round.updatedAt || round.createdAt || new Date().toISOString(),
  };
}

function normalizeMedicalRecordCompletion(completion, patientId) {
  const pod = completion.pod === null || completion.pod === undefined || completion.pod === '' ? null : Number(completion.pod);
  return {
    id: completion.id || uniqueId('medical-record'), patientId: patientId || completion.patientId || '',
    requirementKey: `${completion.requirementKey || ''}`,
    kind: completion.kind || 'pod', procedureId: completion.procedureId || '',
    pod: Number.isFinite(pod) ? pod : null,
    dueDate: `${completion.dueDate || ''}`.slice(0, 10),
    surgeryDate: `${completion.surgeryDate || ''}`.slice(0, 10),
    dischargeDate: `${completion.dischargeDate || ''}`.slice(0, 10),
    completedAt: completion.completedAt || new Date().toISOString(),
  };
}

function normalizeMedicalRecordCompletions(completions, patientId = '') {
  const result = [];
  const seen = new Set();
  (completions || []).map((item) => normalizeMedicalRecordCompletion(item, patientId || item.patientId))
    .filter((item) => item.patientId && item.requirementKey && item.dueDate && validDateKey(item.dueDate))
    .sort((a, b) => `${b.completedAt}`.localeCompare(`${a.completedAt}`))
    .forEach((item) => {
      const key = `${item.patientId}|${item.requirementKey}`;
      if (seen.has(key)) return;
      seen.add(key);
      result.push(item);
    });
  return result;
}

function normalizePlainTextRounds(rounds, patientId) {
  return (rounds || []).map((item) => normalizeRound(item, patientId || item.patientId))
    .filter((item) => item.content.trim());
}

function hasLegacyStructuredRounds(workspace) {
  if ((workspace.rounds || []).some((item) => typeof item.content !== 'string' || !item.content.trim())) return true;
  return (workspace.revokedRegistrations || []).some((entry) => ((entry.records && entry.records.rounds) || [])
    .some((item) => typeof item.content !== 'string' || !item.content.trim()));
}

function normalizeSettings(settings = {}) {
  const result = { ...clone(DEFAULT_SETTINGS), ...clone(settings) };
  ['departments', 'diagnoses', 'taskCategories', 'conditionTags', 'firstAssistants'].forEach((key) => {
    result[key] = Array.isArray(result[key]) ? Array.from(new Set(result[key].filter(Boolean))) : clone(DEFAULT_SETTINGS[key]);
  });
  if (!result.departments.length) result.departments = clone(DEFAULT_SETTINGS.departments);
  result.archivedDepartments = Array.isArray(result.archivedDepartments)
    ? Array.from(new Set(result.archivedDepartments.map((item) => `${item || ''}`.trim()).filter(Boolean))).filter((item) => !result.departments.includes(item))
    : [];
  const cleanNames = names => Array.from(new Set((Array.isArray(names) ? names : [])
    .filter(name=>typeof name==='string').map(name=>name.trim()).filter(name=>name && name!=='未选择术式')));
  // An older global list has no reliable department attribution.
  result.unassignedProcedures = cleanNames([...cleanNames(settings.unassignedProcedures),...cleanNames(settings.procedures)]);
  delete result.procedures;
  result.departmentProcedures = Object.fromEntries(Object.entries(settings.departmentProcedures || {})
    .map(([dept,names])=>[dept,cleanNames(names)]));
  if (!result.departments.includes(result.activeDepartment)) result.activeDepartment = result.departments.includes(DEFAULT_SETTINGS.activeDepartment) ? DEFAULT_SETTINGS.activeDepartment : result.departments[0];
  const sourceWards = settings.departmentWards && typeof settings.departmentWards === 'object' && !Array.isArray(settings.departmentWards) ? settings.departmentWards : {};
  result.departmentWards = Object.fromEntries(Object.entries(sourceWards)
    .filter(([department]) => result.departments.includes(department) || result.archivedDepartments.includes(department))
    .map(([department, wards]) => [department, Array.from(new Set((Array.isArray(wards) ? wards : []).map((ward) => `${ward || ''}`.trim()).filter(Boolean)))])
    .filter(([, wards]) => wards.length));
  ['stages', 'departmentWorkflows', 'departmentTemplates', 'procedureTemplates', 'stageRequirements'].forEach((key) => { delete result[key]; });
  result.clinicalPresetVersion = 5;
  result.roundActionTemplates = (settings.roundActionTemplates || DEFAULT_ROUND_ACTIONS).map((item, index) => {
    if (typeof item === 'string') return { id: `round-action-custom-${index}`, title: item, category: '查房', priority: '普通', postoperativeOnly: false, effect: null };
    const preset = DEFAULT_ROUND_ACTIONS.find((candidate) => candidate.id === item.id) || {};
    return {
      id: item.id || uniqueId('round-action'), title: item.title || preset.title || '', category: item.category || preset.category || '查房',
      priority: item.priority || preset.priority || '普通',
      postoperativeOnly: item.postoperativeOnly === undefined ? Boolean(preset.postoperativeOnly) : Boolean(item.postoperativeOnly),
      effect: item.effect || preset.effect || null,
    };
  }).filter((item) => item.title && !['round-action-stop-monitor', 'round-action-stop-oxygen', 'round-action-remove-catheter'].includes(item.id) && !['停监护', '停吸氧', '拔尿管'].includes(item.title));
  return result;
}

function normalizeDevice(device, legacy = false) {
  const rawType = `${device.type || device.deviceType || 'drain'}`.trim();
  const type = /drain|引流/i.test(rawType) ? 'drain' : rawType;
  const rawStatus = `${device.status || device.state || ''}`.trim();
  const status = type === 'drain' && /removed|inactive|拔|撤|停用/i.test(rawStatus) ? 'removed' : 'active';
  return {
    id: device.id || device.drainId || uniqueId('device'), patientId: `${device.patientId || device.patient || ''}`,
    procedureId: device.procedureId || '',
    type, name: device.name || device.title || '引流', status,
    placedAt: device.placedAt || device.createdAt || new Date().toISOString(), removedAt: device.removedAt || device.removalAt || '',
    legacy: Boolean(device.legacy || legacy),
  };
}

function normalizeObservation(observation, patient) {
  const rawPod = Number(observation.pod ?? observation.postopDay ?? observation.postoperativeDay);
  const recordedAt = observation.recordedAt || observation.createdAt || observation.at || new Date().toISOString();
  const derivedPod = patient && patient.surgeryDate && recordedAt
    ? dayDifference(`${recordedAt}`.slice(0, 10), patient.surgeryDate)
    : null;
  const pod = Number.isInteger(rawPod) && rawPod >= 1 ? rawPod : Math.max(1, Number.isInteger(derivedPod) ? derivedPod : 1);
  const entryType = observation.entryType === 'removed' || /removed|拔/i.test(`${observation.type || ''}`) ? 'removed' : 'volume';
  const rawValue = observation.value ?? observation.volume ?? observation.amount;
  return {
    id: observation.id || uniqueId('observation'), patientId: `${observation.patientId || observation.patient || ''}`,
    deviceId: observation.deviceId || observation.drainId || observation.device || '',
    type: observation.type || 'drainVolume', entryType, pod,
    value: entryType === 'removed' ? null : Number(rawValue), unit: observation.unit || 'mL',
    recordedAt,
  };
}

function normalizeClinicalEvent(event) {
  return {
    id: event.id || uniqueId('clinical-event'), patientId: event.patientId, type: event.type || '',
    scope: event.scope || '',
    value: event.value || '', note: event.note || '', at: event.at || new Date().toISOString(),
  };
}

function validEventTime(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime());
}

function legacyEventTime(value, patient) {
  const candidates = [value, patient && patient.updatedAt, patient && patient.createdAt];
  return candidates.find((candidate) => candidate && validEventTime(candidate)) || '1970-01-01T00:00:00.000Z';
}

function appendMigratedPreopEvent(events, patient, key, value) {
  if (!patient || !patient.id || !value || !LEGACY_PREOP_CHECK_TITLES[key]) return false;
  const confirmedName = `${patient.confirmedSurgeryName || ''}`.trim();
  let type = 'legacy-preop-check';
  let eventValue = key;
  let note = `旧版记录：${LEGACY_PREOP_CHECK_TITLES[key]}`;
  if (key === 'surgeryNameConfirmed' && confirmedName) {
    type = 'surgery-name-confirmed';
    eventValue = confirmedName;
    note = '由旧版正式术式确认记录迁移';
  } else if (key === 'photosCompleted') {
    type = 'cooperation-photo';
    eventValue = '旧版术前拍照记录已迁移';
    note = '由旧版“完成术前拍照”记录迁移';
  }
  const duplicate = events.some((event) => event.patientId === patient.id && event.type === type
    && (type !== 'legacy-preop-check' || event.value === key));
  if (duplicate) return false;
  events.push(normalizeClinicalEvent({
    id: `migration-preop-v12-${key}-${patient.id}`,
    patientId: patient.id, type, value: eventValue, note, at: legacyEventTime(value, patient),
  }));
  return true;
}

function migratePatientPreopRecord(events, patient, tasks = []) {
  if (!patient || !patient.id) return { patientCount: 0, eventCount: 0 };
  if (patient.withdrawnProcedures != null && !Array.isArray(patient.withdrawnProcedures)) throw new Error('已撤销手术格式错误');
  const sourceChecks = patient.preopChecks && typeof patient.preopChecks === 'object' ? patient.preopChecks : {};
  const values = Object.fromEntries(Object.keys(LEGACY_PREOP_CHECK_TITLES).map((key) => [key, sourceChecks[key] || '']));
  if (!values.surgeryNameConfirmed && patient.surgeryNameConfirmedAt) values.surgeryNameConfirmed = patient.surgeryNameConfirmedAt;
  tasks.filter((task) => task && task.patientId === patient.id && task.status === 'done').forEach((task) => {
    const key = LEGACY_PREOP_CHECK_KEYS[task.title];
    if (key && !values[key]) values[key] = task.completedAt || task.createdAt || patient.updatedAt || patient.createdAt || true;
  });
  const present = Object.entries(values).filter(([, value]) => Boolean(value));
  const eventCount = present.reduce((count, [key, value]) => count + (appendMigratedPreopEvent(events, patient, key, value) ? 1 : 0), 0);
  return { patientCount: present.length ? 1 : 0, eventCount };
}

function migratePreopRecordsToEvents(workspace, source, fromSchemaVersion) {
  const totals = { patientCount: 0, eventCount: 0 };
  const sourceTasks = Array.isArray(source.tasks) ? source.tasks : [];
  [...(source.patients || []), ...(source.archivedPatients || [])].forEach((patient) => {
    const result = migratePatientPreopRecord(workspace.clinicalEvents, patient, [...sourceTasks, ...(patient.tasks || [])]);
    totals.patientCount += result.patientCount;
    totals.eventCount += result.eventCount;
  });
  (source.revokedRegistrations || []).forEach((entry, index) => {
    const target = workspace.revokedRegistrations[index];
    if (!target) return;
    const sourcePatient = (entry && entry.patient) || {};
    const sourceRecords = (entry && entry.records) || {};
    const result = migratePatientPreopRecord(target.records.clinicalEvents, sourcePatient, sourceRecords.tasks || []);
    totals.patientCount += result.patientCount;
    totals.eventCount += result.eventCount;
  });
  workspace.meta.preopMigration = {
    fromSchemaVersion,
    patientCount: totals.patientCount,
    eventCount: totals.eventCount,
    migratedAt: new Date().toISOString(),
  };
  return totals;
}

function normalizeRevokedRegistration(entry, fallbackDepartment = '轮转通用') {
  const patient = normalizePatient((entry && entry.patient) || {}, false, fallbackDepartment);
  const records = (entry && entry.records) || {};
  return {
    id: (entry && entry.id) || uniqueId('revoked-registration'),
    patient,
    records: {
      rounds: normalizePlainTextRounds(records.rounds, patient.id),
      tasks: (records.tasks || []).map((item) => normalizeTask(item, patient.id)),
      taskDrafts: Array.isArray(records.taskDrafts) ? clone(records.taskDrafts) : [],
      stageLogs: Array.isArray(records.stageLogs) ? clone(records.stageLogs) : [],
      devices: (records.devices || []).map((item) => normalizeDevice(item, false)),
      observations: (records.observations || []).map((item) => normalizeObservation(item, patient)),
      clinicalEvents: (records.clinicalEvents || []).map(normalizeClinicalEvent),
      pathologySpecimens: (records.pathologySpecimens || []).map(normalizePathologySpecimen),
      medicalRecordCompletions: normalizeMedicalRecordCompletions(records.medicalRecordCompletions, patient.id),
    },
    revokedAt: (entry && entry.revokedAt) || new Date().toISOString(),
  };
}

function normalizePathologySpecimen(specimen) {
  return {
    id: specimen.id || uniqueId('specimen'), patientId: specimen.patientId,
    name: specimen.name || '手术标本', status: specimen.status || 'retained',
    note: specimen.note || '', createdAt: specimen.createdAt || new Date().toISOString(),
    updatedAt: specimen.updatedAt || specimen.createdAt || new Date().toISOString(),
  };
}

function isSeedDemoPatient(patient) {
  return /^DEMO-/.test(patient.id || '') && /界面演示/.test(patient.diagnosis || '');
}

function isPlasticSimulationPatient(patient) {
  return /^SIM-PLASTIC-/.test(patient.id || '');
}

function purgePlasticSimulationRecords(workspace) {
  const patientIds = new Set([...workspace.patients, ...workspace.archivedPatients].filter(isPlasticSimulationPatient).map((patient) => patient.id));
  if (!patientIds.size) return false;
  workspace.patients = workspace.patients.filter((patient) => !patientIds.has(patient.id));
  workspace.archivedPatients = workspace.archivedPatients.filter((patient) => !patientIds.has(patient.id));
  workspace.rounds = workspace.rounds.filter((item) => !patientIds.has(item.patientId));
  workspace.tasks = workspace.tasks.filter((item) => !patientIds.has(item.patientId));
  workspace.taskDrafts = workspace.taskDrafts.filter((item) => !patientIds.has(item.patientId));
  workspace.stageLogs = workspace.stageLogs.filter((item) => !patientIds.has(item.patientId));
  workspace.devices = workspace.devices.filter((item) => !patientIds.has(item.patientId));
  workspace.observations = workspace.observations.filter((item) => !patientIds.has(item.patientId));
  workspace.clinicalEvents = workspace.clinicalEvents.filter((item) => !patientIds.has(item.patientId));
  workspace.pathologySpecimens = workspace.pathologySpecimens.filter((item) => !patientIds.has(item.patientId));
  workspace.medicalRecordCompletions = workspace.medicalRecordCompletions.filter((item) => !patientIds.has(item.patientId));
  return true;
}

function workflowCompatibility(source = {}) {
  const settings = source.settings || {};
  return {
    retiredAt: new Date().toISOString(),
    stages: clone(settings.stages || []),
    stageRequirements: clone(settings.stageRequirements || {}),
    departmentWorkflows: clone(settings.departmentWorkflows || {}),
    departmentTemplates: clone(settings.departmentTemplates || {}),
    procedureTemplates: clone(settings.procedureTemplates || {}),
    templates: clone(source.templates || []),
    patientStages: [...(source.patients || []), ...(source.archivedPatients || [])].map((patient) => ({ patientId: patient.id, stage: patient.stage || '', workflowOverride: clone(patient.workflowOverride || []) })),
    stageLogs: clone(source.stageLogs || []),
  };
}

function legacyWorkflowTask(task) {
  const sourceRef = `${task.sourceRef || ''}`;
  return ['阶段要求', '已取消的阶段要求', RETIRED_WORKFLOW_TASK_SOURCE, '路径建议'].includes(task.source)
    || sourceRef.startsWith('stage:') || sourceRef.startsWith('rule:');
}

function retireLegacyWorkflowTasks(workspace) {
  workspace.tasks.forEach((task) => {
    if (task.status === 'done' || !legacyWorkflowTask(task)) return;
    const sourceRef = `${task.sourceRef || ''}`;
    const ruleId = sourceRef.startsWith('rule:') ? sourceRef.split(':')[1] : '';
    const customPathTask = task.source === '路径建议' && !BUILTIN_PATH_RULE_IDS.has(ruleId) && !sourceRef.startsWith('drain:');
    if (customPathTask) {
      task.source = MIGRATED_CUSTOM_PATH_SOURCE;
      task.sourceRef = '';
      task.priority = '普通';
    } else {
      task.source = RETIRED_WORKFLOW_TASK_SOURCE;
    }
    task.stage = '';
    task.critical = false;
    task.effect = null;
  });
}

function migrateLegacy(legacy) {
  const workspace = emptyWorkspace();
  if (!legacy || !Array.isArray(legacy.patients)) return workspace;
  workspace.legacyWorkflow = workflowCompatibility(legacy);
  workspace.settings = normalizeSettings(legacy.settings);
  legacy.patients.filter((patient) => !isSeedDemoPatient(patient)).forEach((patient) => {
    workspace.patients.push(normalizePatient(patient, false, workspace.settings.activeDepartment));
    workspace.rounds.push(...normalizePlainTextRounds(patient.rounds, patient.id));
    (patient.tasks || []).forEach((task) => workspace.tasks.push(normalizeTask(task, patient.id)));
    (patient.stageHistory || []).forEach((entry) => workspace.stageLogs.push({
      id: uniqueId('stage-log'), patientId: patient.id, fromStage: '', toStage: entry.stage,
      action: 'legacy', note: '', at: entry.at || new Date().toISOString(),
    }));
  });
  migratePreopRecordsToEvents(workspace, legacy, 1);
  retireLegacyWorkflowTasks(workspace);
  workspace.meta.migratedFrom = 1;
  workspace.meta.migratedAt = new Date().toISOString();
  return workspace;
}

function normalizeWorkspace(saved) {
  if (!saved) return emptyWorkspace();
  const sourceSchemaVersion = Number(saved.schemaVersion || 1);
  if (sourceSchemaVersion > SCHEMA_VERSION) throw new Error('该数据来自更新版本，当前版本不会覆盖它，请先升级小程序后再打开或恢复');
  const appearsFlat = sourceSchemaVersion >= 2 || Array.isArray(saved.archivedPatients) || Array.isArray(saved.devices) || Array.isArray(saved.pathologySpecimens);
  if (!appearsFlat) return migrateLegacy(saved);
  const workspace = emptyWorkspace();
  workspace.settings = normalizeSettings(saved.settings);
  workspace.patients = (saved.patients || []).map((item) => normalizePatient(item, false, workspace.settings.activeDepartment));
  workspace.archivedPatients = (saved.archivedPatients || []).map((item) => normalizePatient(item, true, workspace.settings.activeDepartment));
  const shift=workspace.settings.workShift;
  if (shift && (!shift.start || !shift.end || !validTime(shift.start) || !validTime(shift.end) || shift.start===shift.end)) throw new Error('班次时段无效');
  if (saved.archiveTracking != null && !Array.isArray(saved.archiveTracking)) throw new Error('归档追踪结构异常');
  workspace.archiveTracking = clone(saved.archiveTracking || []);
  workspace.rounds = normalizePlainTextRounds(saved.rounds);
  workspace.tasks = (saved.tasks || []).map((item) => normalizeTask(item, item.patientId));
  workspace.taskDrafts = Array.isArray(saved.taskDrafts) ? clone(saved.taskDrafts) : [];
  workspace.stageLogs = Array.isArray(saved.stageLogs) ? clone(saved.stageLogs) : [];
  workspace.devices = (saved.devices || []).map((item) => normalizeDevice(item, sourceSchemaVersion < 14));
  const patientMap = Object.fromEntries([...workspace.patients, ...workspace.archivedPatients].map((patient) => [patient.id, patient]));
  workspace.observations = (saved.observations || []).map((item) => normalizeObservation(item, patientMap[item.patientId]))
    .filter((item) => item.entryType === 'removed' || Number.isFinite(item.value));
  workspace.clinicalEvents = (saved.clinicalEvents || []).map(normalizeClinicalEvent);
  workspace.pathologySpecimens = (saved.pathologySpecimens || []).map(normalizePathologySpecimen);
  workspace.medicalRecordCompletions = normalizeMedicalRecordCompletions(saved.medicalRecordCompletions);
  workspace.revokedRegistrations = (saved.revokedRegistrations || []).map((entry) => normalizeRevokedRegistration(entry, workspace.settings.activeDepartment));
  workspace.meta = { ...workspace.meta, ...(saved.meta || {}) };
  workspace.legacyWorkflow = saved.legacyWorkflow ? clone(saved.legacyWorkflow) : (sourceSchemaVersion < 10 ? workflowCompatibility(saved) : null);
  if (sourceSchemaVersion < 12) migratePreopRecordsToEvents(workspace, saved, sourceSchemaVersion);
  purgePlasticSimulationRecords(workspace);
  [...workspace.patients, ...workspace.archivedPatients].forEach((patient) => {
    if (patient.legacyDrainPresent && !(patient.withdrawnProcedures || []).some(entry=>entry.devices.length) && !workspace.devices.some((device) => device.patientId === patient.id && device.type === 'drain')) {
      workspace.devices.push(normalizeDevice({ patientId: patient.id, type: 'drain', name: '引流 1', status: 'active' }, true));
    }
  });
  workspace.devices.filter((device) => device.type === 'drain' && device.status === 'removed').forEach((device) => {
    const hasRemovalRecord = workspace.observations.some((item) => item.deviceId === device.id && item.entryType === 'removed');
    if (!hasRemovalRecord) workspace.observations.push(normalizeObservation({
      patientId: device.patientId, deviceId: device.id, entryType: 'removed', pod: null, recordedAt: device.removedAt || new Date().toISOString(),
    }, patientMap[device.patientId]));
  });
  if (sourceSchemaVersion < 10) retireLegacyWorkflowTasks(workspace);
  if (sourceSchemaVersion !== SCHEMA_VERSION) {
    workspace.meta.migratedFrom = sourceSchemaVersion;
    workspace.meta.migratedAt = new Date().toISOString();
  }
  return workspace;
}

export function getWorkspace() {
  const saved = wx.getStorageSync(STORAGE_KEY);
  if (saved) {
    if (Number(saved.schemaVersion || 1) > SCHEMA_VERSION) throw new Error('数据来自更高版本，已停止写入，请升级小程序');
    const needsClinicalUpgrade = Number((saved.settings && saved.settings.clinicalPresetVersion) || 0) < 5;
    const needsSchemaUpgrade = Number(saved.schemaVersion || 1) < SCHEMA_VERSION;
    const hasPlasticSimulationData = [...(saved.patients || []), ...(saved.archivedPatients || [])].some(isPlasticSimulationPatient);
    const needsRoundCleanup = hasLegacyStructuredRounds(saved);
    const workspace = normalizeWorkspace(saved);
    if (needsClinicalUpgrade || needsSchemaUpgrade || hasPlasticSimulationData || needsRoundCleanup) {
      if (needsSchemaUpgrade) {
        const integrity = getWorkspaceIntegrity(workspace);
        if (!integrity.ok) throw new Error('迁移中止，保留原数据：' + integrity.errors[0]);
        const snapshotKey = Number(saved.schemaVersion) === 15 ? SURGERY_SNAPSHOT_KEY : Number(saved.schemaVersion) === 14 ? TRACKING_SNAPSHOT_KEY : Number(saved.schemaVersion) === 13 ? PROCEDURE_SNAPSHOT_KEY : V4_MIGRATION_SNAPSHOT_KEY;
        wx.setStorageSync(snapshotKey, clone(saved));
        if (JSON.stringify(wx.getStorageSync(snapshotKey)) !== JSON.stringify(saved)) throw new Error('升级快照校验未通过，保留原数据');
        if (Number(saved.schemaVersion || 1) < 12) wx.setStorageSync(PREOP_MIGRATION_SNAPSHOT_KEY, clone(saved));
        if (Number(saved.schemaVersion || 1) < 13) wx.setStorageSync(MEDICAL_RECORD_MIGRATION_SNAPSHOT_KEY, clone(saved));
      }
      if (hasPlasticSimulationData) wx.setStorageSync(SIMULATION_CLEANUP_SNAPSHOT_KEY, clone(saved));
      return saveWorkspace(workspace);
    }
    return workspace;
  }
  const previous = wx.getStorageSync(PREVIOUS_STORAGE_KEY);
  if (previous) {
    wx.setStorageSync(MIGRATION_SNAPSHOT_KEY, clone(previous));
    const workspace = normalizeWorkspace(previous);
    return saveWorkspace(workspace);
  }
  const legacy = wx.getStorageSync(LEGACY_STORAGE_KEY);
  if (legacy) wx.setStorageSync(MIGRATION_SNAPSHOT_KEY, clone(legacy));
  const workspace = migrateLegacy(legacy);
  saveWorkspace(workspace);
  return workspace;
}

export function saveWorkspace(workspace) {
  const next = normalizeWorkspace({ ...workspace, schemaVersion: SCHEMA_VERSION });
  next.meta.updatedAt = new Date().toISOString();
  wx.setStorageSync(STORAGE_KEY, next);
  return next;
}

export function setActiveDepartment(department) {
  const workspace = getWorkspace();
  if (!workspace.settings.departments.includes(department)) return false;
  workspace.settings.activeDepartment = department;
  saveWorkspace(workspace);
  return true;
}

export function getPrivacyMaskEnabled() {
  return !(typeof getApp === 'function' && getApp().globalData.privacyVisible);
}

export function setPrivacyMaskEnabled(enabled) {
  if (typeof getApp === 'function') getApp().globalData.privacyVisible = !enabled;
  return Boolean(enabled);
}

export function restoreWorkspace(workspace, { allowDateWarnings = false } = {}) {
  const prepared = prepareBackupImport(workspace, { allowDateWarnings });
  wx.setStorageSync(RESTORE_SNAPSHOT_KEY, clone(getWorkspace()));
  const normalized = prepared.workspace;
  saveWorkspace(normalized);
  return normalized;
}

export function getRestoreSnapshotSummary() {
  const snapshot = wx.getStorageSync(RESTORE_SNAPSHOT_KEY);
  if (!snapshot) return null;
  try {
    const prepared = prepareBackupImport(snapshot, { allowDateWarnings: true });
    return { ...getBackupSummary(prepared.workspace), savedAt: (snapshot.meta && snapshot.meta.updatedAt) || '', dateWarning: prepared.dateWarning || '' };
  } catch (error) {
    return { invalid: true, error: error.message || '恢复前快照无法校验' };
  }
}

export function restorePreviousWorkspace() {
  const snapshot = wx.getStorageSync(RESTORE_SNAPSHOT_KEY);
  if (!snapshot) return { ok: false, error: '暂无可回退的恢复前快照' };
  try {
    const prepared = prepareBackupImport(snapshot, { allowDateWarnings: true });
    wx.setStorageSync(RESTORE_SNAPSHOT_KEY, clone(getWorkspace()));
    saveWorkspace(prepared.workspace);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message || '恢复前快照无法回退' };
  }
}

export function prepareBackupImport(workspace, { allowDateWarnings = false } = {}) {
  if (!workspace || !Array.isArray(workspace.patients)) throw new Error('备份数据结构不完整');
  const sourceSchemaVersion = Number(workspace.schemaVersion || 1);
  if (!Number.isFinite(sourceSchemaVersion) || sourceSchemaVersion < 1) throw new Error('备份数据版本无效');
  if (sourceSchemaVersion > SCHEMA_VERSION) throw new Error('该备份来自更新版本，请先升级小程序后再恢复，当前数据不会被覆盖');
  const normalized = normalizeWorkspace(workspace);
  const dateError = validateWorkspacePatientDates(normalized);
  if (dateError && !allowDateWarnings) throw new Error(`备份中存在无效日期：${dateError}`);
  const integrity = getWorkspaceIntegrity(normalized);
  if (!integrity.ok) throw new Error(`备份关联校验失败：${integrity.errors[0]}`);
  return { workspace: normalized, sourceSchemaVersion, targetSchemaVersion: SCHEMA_VERSION, migrated: sourceSchemaVersion !== SCHEMA_VERSION, integrity, dateWarning: dateError };
}

export function getBackupSummary(workspace) {
  return {
    schemaVersion: workspace.schemaVersion || 1,
    activePatients: (workspace.patients || []).length,
    archivedPatients: (workspace.archivedPatients || []).length,
    rounds: (workspace.rounds || []).length,
    tasks: (workspace.tasks || []).length,
    medicalRecordCompletions: (workspace.medicalRecordCompletions || []).length,
    revokedPatients: (workspace.revokedRegistrations || []).length,
    updatedAt: workspace.meta && workspace.meta.updatedAt ? workspace.meta.updatedAt : '',
    lastBackupVerification: workspace.meta && workspace.meta.lastBackupVerification ? workspace.meta.lastBackupVerification : null,
    preopMigration: workspace.meta && workspace.meta.preopMigration ? clone(workspace.meta.preopMigration) : null,
  };
}

export function getWorkspaceIntegrity(workspace) {
  const source = workspace || getWorkspace();
  const allPatients = [...(source.patients || []), ...(source.archivedPatients || [])];
  const patientIds = allPatients.map((item) => item.id);
  const knownPatientIds = new Set(patientIds);
  const errors = [];
  const trackingKeys = new Set();
  for (const item of source.archiveTracking || []) {
    const patient = source.archivedPatients.find(p=>p.encounterId===item.encounterId);
    const original = patient && trackingSource(source,patient,item);
    const key = trackingKey(item);
    if (!original || original.status==='done' || trackingKeys.has(key) || !trackingStates(original).includes(item.state) ||
        !validTime(item.dueTime) || !validDateKey(item.dueAt) || !Array.isArray(item.history)) errors.push('归档追踪关联或进度异常');
    trackingKeys.add(key);
  }
  const stays = new Set();
  const procedures = new Set();
  const checkStay = (patient, records) => {
    if (!patient.encounterId || stays.has(patient.encounterId)) errors.push('住院标识重复或缺失');
    stays.add(patient.encounterId);
    const taskIds = new Set();
    for (const task of (records.tasks || []).filter(t=>t.patientId===patient.id)) {
      if (taskIds.has(task.id) || !validTime(task.dueTime) ||
          (task.trackingState && (!trackingStates(task).includes(task.trackingState) || trackingDone(task.trackingState)!==(task.status==='done'))) ||
          (task.roundId && !(records.rounds || []).some(r=>r.id===task.roundId && r.patientId===patient.id))) errors.push('待办或查房关联错误');
      taskIds.add(task.id);
    }
    const ids = new Set();
    for (const op of patient.procedures || []) {
      if (!op.id || procedures.has(op.id) || !op.date || !validDateKey(op.date) || !op.name ||
          op.date < patient.admissionDate || op.date > (patient.actualDischargeDate || todayKey()) || patient.admissionState !== 'admitted') {
        errors.push('实际手术关联或日期异常');
      }
      procedures.add(op.id);
      ids.add(op.id);
    }
    for (const entry of patient.withdrawnProcedures || []) {
      const op=entry.operation;
      if (!op || !op.id || !op.date || !validDateKey(op.date) || !op.name || procedures.has(op.id) ||
          !Array.isArray(entry.devices) || !Array.isArray(entry.marks) || !Array.isArray(entry.observations)) {
        errors.push('撤销的手术记录异常');
        continue;
      }
      procedures.add(op.id);
      const linked=new Set(entry.devices.map(d=>d.id));
      if ([...entry.devices,...entry.marks].some(d=>d.patientId!==patient.id || d.procedureId!==op.id) ||
          entry.observations.some(o=>o.patientId!==patient.id || !linked.has(o.deviceId))) errors.push('撤销的手术关联异常');
    }
    for (const key of ['devices','medicalRecordCompletions']) {
      if ((records[key] || []).some(item => item.patientId === patient.id && item.procedureId && !ids.has(item.procedureId))) errors.push('手术关联不一致');
    }
    const deviceIds = new Set((records.devices || []).filter(item => item.patientId === patient.id).map(item => item.id));
    if ((records.observations || []).some(item => item.patientId === patient.id && !deviceIds.has(item.deviceId))) errors.push('引流与患者关联不一致');
  };
  allPatients.forEach(patient => checkStay(patient,source));
  (source.revokedRegistrations || []).forEach(entry => { if (entry.patient) checkStay(entry.patient,entry.records || {}); });
  if (new Set(patientIds).size !== patientIds.length) errors.push('存在重复住院号或病案号');
  PATIENT_RECORD_KEYS.forEach((key) => {
    (source[key] || []).forEach((item) => {
      if (item && item.patientId && !knownPatientIds.has(item.patientId)) errors.push(`${key} 中存在无法关联的患者记录`);
    });
  });
  const deviceIds = new Set((source.devices || []).map((item) => item.id));
  if (deviceIds.size !== (source.devices || []).length) errors.push('引流标识重复');
  (source.observations || []).forEach((item) => {
    if (item.deviceId && !deviceIds.has(item.deviceId)) errors.push('存在无法关联的引流记录');
  });
  (source.revokedRegistrations || []).forEach((entry) => {
    const patientId = entry && entry.patient && entry.patient.id;
    if (!patientId) { errors.push('回收站中存在缺少患者标识的记录'); return; }
    PATIENT_RECORD_KEYS.forEach((key) => {
      (entry.records && entry.records[key] ? entry.records[key] : []).forEach((item) => {
        if (item && item.patientId && item.patientId !== patientId) errors.push('回收站中存在患者关联不一致的记录');
      });
    });
    const revokedDeviceIds = new Set(((entry.records && entry.records.devices) || []).map((item) => item.id));
    ((entry.records && entry.records.observations) || []).forEach((item) => {
      if (item.deviceId && !revokedDeviceIds.has(item.deviceId)) errors.push('回收站中存在无法关联的引流记录');
    });
  });
  return { ok: errors.length === 0, errors: Array.from(new Set(errors)) };
}

export function recordBackupVerification(kind = 'export', sourceSummary = null) {
  const workspace = getWorkspace();
  workspace.meta.lastBackupVerification = {
    at: new Date().toISOString(),
    kind,
    sourceSchemaVersion: Number((sourceSummary && sourceSummary.schemaVersion) || workspace.schemaVersion || SCHEMA_VERSION),
    sourceUpdatedAt: (sourceSummary && sourceSummary.updatedAt) || workspace.meta.updatedAt || '',
  };
  saveWorkspace(workspace);
  return workspace.meta.lastBackupVerification;
}

export function getPatient(id) {
  const workspace = getWorkspace();
  return workspace.patients.find((item) => item.id === id) || workspace.archivedPatients.find((item) => item.id === id);
}

export function getPatientRounds(patientId) {
  return getWorkspace().rounds.filter((item) => item.patientId === patientId && item.content.trim()).sort((a, b) => `${b.date}${b.createdAt}`.localeCompare(`${a.date}${a.createdAt}`));
}

export function getPatientTasks(patientId, includeDone = true) {
  return getWorkspace().tasks.filter((item) => item.patientId === patientId && !legacyWorkflowTask(item) && (includeDone || item.status !== 'done'))
    .sort((a, b) => `${a.status}${a.dueAt}`.localeCompare(`${b.status}${b.dueAt}`));
}

export function getPatientBundle(id) {
  const patient = getPatient(id);
  if (!patient) return null;
  const workspace = getWorkspace();
  return {
    ...patient, rounds: getPatientRounds(id), tasks: getPatientTasks(id),
    devices: workspace.devices.filter((item) => item.patientId === id),
    observations: workspace.observations.filter((item) => item.patientId === id),
    clinicalEvents: workspace.clinicalEvents.filter((item) => item.patientId === id),
    pathologySpecimens: workspace.pathologySpecimens.filter((item) => item.patientId === id),
    medicalRecordCompletions: workspace.medicalRecordCompletions.filter((item) => item.patientId === id),
  };
}

function findPatientIdConflict(workspace, id, excludingId = '') {
  const active = workspace.patients.find((item) => item.id === id && item.id !== excludingId);
  if (active) return { ...active, archived: false };
  const archived = workspace.archivedPatients.find((item) => item.id === id && item.id !== excludingId);
  return archived ? { ...archived, archived: true } : null;
}

function duplicatePatientId(workspace, id, excludingId = '') {
  return Boolean(findPatientIdConflict(workspace, id, excludingId));
}

// New admissions may contain only a planned procedure. Never import clinical facts through a draft.
function newAdmission(value) {
  return normalizePatient({ ...value, admissionStateNeedsReview:false, encounterId:'', procedures:[], withdrawnProcedures:[],
    actualDischargeDate:'', dischargeDate:'', dischargeEventId:'', archived:false, archivedAt:'',
    archivedPending:[], stage:'', planId:'', planState:value.surgeryDate ? 'planned' : 'none',
    surgeryNameConfirmedAt:'', confirmedSurgeryName:'', preopChecks:{} });
}

export function createPatient(patient) {
  const workspace = getWorkspace();
  const validation = validatePatientDraft(patient, {
    today: todayKey(), activeDepartment: workspace.settings.activeDepartment,
    departments: workspace.settings.departments, departmentWards: workspace.settings.departmentWards,
    existingPatients: [...workspace.patients, ...workspace.archivedPatients],
  });
  if (!validation.ok) return { ok: false, error: patientDraftErrorText(validation), fieldErrors: validation.fieldErrors };
  const id = validation.value.id;
  const conflict = findPatientIdConflict(workspace, id);
  if (conflict) return { ok: false, error: `该住院号已存在于${conflict.archived ? '归档' : '在院'}患者（${conflict.department || '未分配科室'}），请先搜索核对` };
  if (validation.value.admissionTime && beyondNow(validation.value.admissionDate,validation.value.admissionTime)) return {ok:false,error:'请核对入院时刻'};
  const normalized = newAdmission(validation.value);
  workspace.patients.unshift(normalized);
  saveWorkspace(workspace);
  return { ok: true, patient: normalized };
}

export function createPatientsAtomically(patients) {
  const workspace = getWorkspace();
  const source = Array.isArray(patients) ? patients : [];
  if (!source.length) return { ok: false, error: '请至少选择一位患者' };
  const ids = new Set([...workspace.patients, ...workspace.archivedPatients].map((item) => item.id));
  const normalizedPatients = [];
  for (const patient of source) {
    const validation = validatePatientDraft(patient, {
      today: todayKey(), activeDepartment: workspace.settings.activeDepartment,
      departments: workspace.settings.departments, departmentWards: workspace.settings.departmentWards,
      existingPatients: [...workspace.patients, ...workspace.archivedPatients, ...normalizedPatients],
    });
    if (!validation.ok) return { ok: false, error: patientDraftErrorText(validation), fieldErrors: validation.fieldErrors };
    const id = validation.value.id;
    if (ids.has(id)) return { ok: false, error: `住院号“${id}”已存在，请重新解析并核对` };
    ids.add(id);
    if (validation.value.admissionTime && beyondNow(validation.value.admissionDate,validation.value.admissionTime)) return {ok:false,error:'请核对入院时刻'};
    normalizedPatients.push(newAdmission(validation.value));
  }
  workspace.patients.unshift(...normalizedPatients);
  saveWorkspace(workspace);
  return { ok: true, patients: normalizedPatients };
}

export function updatePatient(patientId, changes) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  if (!patient) return { ok: false, error: '未找到可编辑的在院患者' };
  const { correctionReason: ignoredCorrectionReason, schedulePlan, ...patientChanges } = changes;
  const validation = validatePatientDraft({ ...patient, ...patientChanges }, {
    today: todayKey(), activeDepartment: workspace.settings.activeDepartment,
    departments: workspace.settings.departments, departmentWards: workspace.settings.departmentWards,
    existingPatients: [...workspace.patients, ...workspace.archivedPatients], originalPatientId: patientId,
  });
  if (!validation.ok) return { ok: false, error: patientDraftErrorText(validation), fieldErrors: validation.fieldErrors };
  const nextId = validation.value.id;
  const conflict = nextId !== patientId ? findPatientIdConflict(workspace, nextId, patientId) : null;
  if (conflict) return { ok: false, error: `该住院号已存在于${conflict.archived ? '归档' : '在院'}患者（${conflict.department || '未分配科室'}），请先搜索核对` };
  const v = validation.value;
  if (v.actualDischargeDate !== patient.actualDischargeDate) return {ok:false,error:'请通过出院或撤回入口更改出院事实'};
  if (v.admissionTime && (!validTime(v.admissionTime) || beyondNow(v.admissionDate,v.admissionTime))) return {ok:false,error:'请核对入院时刻'};
  if (patient.procedures.some(op => v.admissionState !== 'admitted' || op.date < v.admissionDate || (v.patientType === '日间' && op.date !== v.admissionDate))) return {ok:false,error:'入院资料与实际手术冲突'};
  if (patient.patientType === '日间' && v.patientType !== '日间') {
    if (v.plannedDischargeDate === patient.admissionDate) v.plannedDischargeDate = '';
    if (['cancelled','deferred','performed'].includes(patient.planState) && v.surgeryDate === patient.admissionDate) v.surgeryDate = '';
  }
  const explicitPlan = schedulePlan === true;
  if (explicitPlan && patient.actualDischargeDate) return {ok:false,error:'已出院，不能新增排期'};
  const planChanged = patient.surgeryDate !== v.surgeryDate ||
    (explicitPlan && patient.planState!=='planned');
  const resetCooperation = planChanged || ['surgeryName','surgeon','diagnosis','patientType','department'].some(key => patient[key] !== v[key]);
  for (const key of ['encounterId','procedures','withdrawnProcedures','dischargeEventId','dischargeTime','archived','archivedPending','confirmedSurgeryName','surgeryNameConfirmedAt','planState','planId']) v[key] = patient[key];
  if (resetCooperation) v.planId = uniqueId('plan');
  if (planChanged) v.planState = v.surgeryDate ? 'planned' : patient.procedures.length ? 'performed' : 'none';
  if (patient.firstAssistant !== v.firstAssistant && patient.actualDischargeDate) {
    workspace.clinicalEvents.push(normalizeClinicalEvent({patientId,type:'notice-invalidated',value:'一助已变更',scope:patient.dischargeEventId}));
  }
  const previousSurgeryName = patient.surgeryName;
  const previousSurgeon = patient.surgeon;
  const auditFields = [
    ['admissionTime', '入院时刻'], ['name', '姓名'], ['id', '住院号'], ['ward', '病房'], ['bed', '床位'], ['department', '科室'], ['patientType', '患者类别'],
    ['diagnosis', '诊断'], ['allergyStatus', '过敏状态'], ['allergies', '过敏史'], ['surgeryName', '术式草稿'], ['confirmedSurgeryName', '正式术式'],
    ['surgeon', '主刀医生'], ['firstAssistant', '一助医生'], ['admissionState', '入院状态'], ['admissionDate', '入院日期'], ['surgeryDate', '手术日期'], ['plannedDischargeDate', '计划出院日期'], ['actualDischargeDate', '实际出院日期'],
  ];
  const before = Object.fromEntries(auditFields.map(([key]) => [key, `${patient[key] || ''}`]));
  Object.assign(patient, normalizePatient({ ...patient, ...validation.value, id: nextId, admissionStateNeedsReview: false, updatedAt: new Date().toISOString() }));
  // 拟行术式或主刀变更后，正式术式需重新人工核实；其余独立核查记录不自动改写。
  if (!hasActualDischarge(patient) && (planChanged || before.department!==patient.department || patient.surgeryName !== previousSurgeryName || patient.surgeon !== previousSurgeon)) {
    patient.confirmedSurgeryName = '';
    patient.surgeryNameConfirmedAt = '';
  }
  if (nextId !== patientId) {
    for (const entry of patient.withdrawnProcedures || []) {
      for (const record of [...entry.devices,...entry.observations,...entry.marks]) record.patientId=nextId;
    }
    workspace.rounds.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.tasks.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.taskDrafts.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.stageLogs.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.devices.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.observations.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.clinicalEvents.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.pathologySpecimens.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
    workspace.medicalRecordCompletions.forEach((item) => { if (item.patientId === patientId) item.patientId = nextId; });
  }
  const revisions = auditFields.filter(([key]) => before[key] !== `${patient[key] || ''}`)
    .map(([key, label]) => `${label}：${before[key] || '未填写'} → ${patient[key] || '未填写'}`);
  if (revisions.length) workspace.clinicalEvents.push(normalizeClinicalEvent({
    patientId: nextId, type: 'patient-revision', value: '关键资料已修改', note: revisions.join('；'), at: new Date().toISOString(),
  }));
  saveWorkspace(workspace);
  return { ok: true, patient };
}

export function confirmSurgeryName(patientId, confirmedSurgeryName) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  const value = `${confirmedSurgeryName || ''}`.trim();
  if (!patient) return { ok: false, error: '未找到在院患者' };
  if (hasActualDischarge(patient) || !patient.surgeryDate || patient.planState!=='planned') return {ok:false,error:'请先保存手术排期'};
  if (!value) return { ok: false, error: '请填写正式手术名称' };
  const at = new Date().toISOString();
  if (patient.confirmedSurgeryName !== value) patient.planId = uniqueId('plan');
  patient.confirmedSurgeryName = value;
  patient.surgeryNameConfirmedAt = at;
  patient.updatedAt = at;
  workspace.clinicalEvents.push(normalizeClinicalEvent({ patientId, type: 'surgery-name-confirmed', scope:patient.planId, value, note: '已与主刀确认正式术式', at }));
  saveWorkspace(workspace);
  return { ok: true, patient };
}

// Direct discharge is a factual state change. It never consults legacy workflow data.
export function dischargePatient(patientId, selectedDischargeDate = todayKey()) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  if (!patient) return { ok: false, error: '未找到可编辑的在院患者' };
  if (patient.admissionState !== 'admitted') return { ok: false, error: '待入院患者不能确认出院，请先核实入院状态' };
  const dischargeDate = `${selectedDischargeDate || ''}`.trim();
  if (!dischargeDate || !validDateKey(dischargeDate)) return { ok: false, error: '出院日期格式无效' };
  const dateError = validatePatientDates({ ...patient, actualDischargeDate: dischargeDate });
  if (dateError) return { ok: false, error: dateError };
  if (patient.actualDischargeDate !== dischargeDate) delete patient.dischargeTime;
  patient.dischargeEventId = uniqueId('discharge');
  const correctingDischarge = Boolean(patient.actualDischargeDate);
  const dischargedAt = new Date().toISOString();
  patient.actualDischargeDate = dischargeDate;
  patient.updatedAt = dischargedAt;
  workspace.clinicalEvents.push(normalizeClinicalEvent({ patientId, type: correctingDischarge ? 'patient-discharge-corrected' : 'patient-discharged', value: dischargeDate, note: `实际出院日期：${dischargeDate}`, at: dischargedAt }));
  saveWorkspace(workspace);
  return { ok: true, patient };
}

export function revertPatientDischarge(patientId, reason) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  const note = `${reason || ''}`.trim();
  if (!patient) return { ok: false, error: '未找到可编辑的在院患者' };
  if (!patient.actualDischargeDate) return { ok: false, error: '患者尚未确认实际出院日期' };
  if (!note) return { ok: false, error: '请填写撤回出院原因' };
  patient.actualDischargeDate = '';
  delete patient.dischargeTime;
  patient.dischargeEventId = '';
  patient.updatedAt = new Date().toISOString();
  workspace.clinicalEvents.push(normalizeClinicalEvent({ patientId, type: 'patient-discharge-reverted', value: '在院', note, at: patient.updatedAt }));
  saveWorkspace(workspace);
  return { ok: true, patient };
}

// This operation is reserved for a cancelled admission or an accidental local entry.
// Discharged and archived records must remain available for continuity of records.
export function revokePatientRegistration(patientId) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  if (!patient) return { ok: false, error: '仅未出院患者可撤销建档' };
  if (getPatientStatus(patient) === '已出院') return { ok: false, error: '已出院患者不能撤销建档，请保留归档记录' };
  const revokedAt = new Date().toISOString();
  const records = {};
  PATIENT_RECORD_KEYS.forEach((key) => { records[key] = workspace[key].filter((item) => item.patientId === patientId); });
  records.clinicalEvents.unshift(normalizeClinicalEvent({ patientId, type: 'patient-registration-revoked', value: '已移入本地回收站', note: '仅用于临时取消或误建档', at: revokedAt }));
  workspace.revokedRegistrations.unshift(normalizeRevokedRegistration({ id: uniqueId('revoked-registration'), patient: clone(patient), records, revokedAt }));
  workspace.patients = workspace.patients.filter((item) => item.id !== patientId);
  PATIENT_RECORD_KEYS.forEach((key) => {
    workspace[key] = workspace[key].filter((item) => item.patientId !== patientId);
  });
  workspace.stageLogs = workspace.stageLogs.filter((item) => item.patientId !== patientId);
  saveWorkspace(workspace);
  return { ok: true, revokedAt };
}

export function getRevokedRegistrations() {
  const workspace = getWorkspace();
  return (workspace.revokedRegistrations || []).map((entry) => ({
    ...clone(entry),
    restorable: !findPatientIdConflict(workspace, entry.patient.id),
  })).sort((a, b) => `${b.revokedAt}`.localeCompare(`${a.revokedAt}`));
}

export function restoreRevokedRegistration(revocationId) {
  const workspace = getWorkspace();
  const index = workspace.revokedRegistrations.findIndex((item) => item.id === revocationId);
  if (index < 0) return { ok: false, error: '未找到已撤销建档记录' };
  const entry = workspace.revokedRegistrations[index];
  const patientId = entry.patient.id;
  const conflict = findPatientIdConflict(workspace, patientId);
  if (conflict) return { ok: false, error: '当前已有相同住院号，无法恢复' };
  const recordIds = new Set();
  for (const key of PATIENT_RECORD_KEYS) {
    const existingIds = new Set((workspace[key] || []).map((item) => item.id).filter(Boolean));
    for (const item of entry.records[key] || []) {
      if (item.id && recordIds.has(`${key}:${item.id}`)) return { ok: false, error: '回收站记录重复，无法安全恢复' };
      if (item.id && existingIds.has(item.id)) return { ok: false, error: '现有记录与回收站记录冲突，无法安全恢复' };
      recordIds.add(`${key}:${item.id}`);
    }
  }
  const restoredPatient = normalizePatient(entry.patient, false, workspace.settings.activeDepartment);
  workspace.patients.unshift(restoredPatient);
  PATIENT_RECORD_KEYS.forEach((key) => {
    workspace[key].push(...clone(entry.records[key] || []).map((item) => ({ ...item, patientId })));
  });
  workspace.revokedRegistrations.splice(index, 1);
  saveWorkspace(workspace);
  return { ok: true, patient: restoredPatient };
}

export function getDischargeReadiness(patient, suppliedWorkspace) {
  const workspace = suppliedWorkspace || getWorkspace();
  const discharged = Boolean(patient) && hasActualDischarge(patient);
  if (!discharged) return { discharged: false, pendingCriticalTasks: [], noticeDone: false, pendingLabels: [], readyToArchive: false };
  const pendingCriticalTasks = [];
  const last = workspace.clinicalEvents.filter(event => event.patientId === patient.id && event.scope === patient.dischargeEventId &&
    ['notice-invalidated','cooperation-discharge-notice'].includes(event.type)).pop();
  const noticeDone = Boolean(patient.dischargeEventId && last && last.type === 'cooperation-discharge-notice');
  const pendingLabels = [
    ...pendingCriticalTasks.map((task) => task.title),
    ...(noticeDone ? [] : ['待通知一助并标记完成']),
  ];
  return { discharged, pendingCriticalTasks, noticeDone, pendingLabels, readyToArchive: discharged && pendingLabels.length === 0 };
}

export function archivePatient(patientId) {
  const workspace = getWorkspace();
  const index = workspace.patients.findIndex((item) => item.id === patientId);
  if (index < 0) return { ok: false, error: '未找到在院患者' };
  const patient = workspace.patients[index];
  const readiness = getDischargeReadiness(patient, workspace);
  if (!readiness.discharged) return { ok: false, error: '请先确认实际出院日期' };
  if (!readiness.noticeDone) return { ok: false, error: '请先通知一助老师并标记“已通知一助”' };
  const row = getMedicalRecordBoard(todayKey(),workspace,patient.department).patients.find(item=>item.id===patient.id);
  patient.archivedPending = row ? pendingLabels(row) : [];
  workspace.patients.splice(index, 1);
  patient.archived = true;
  patient.archivedAt = new Date().toISOString();
  workspace.archivedPatients.unshift(patient);
  workspace.clinicalEvents.push(normalizeClinicalEvent({ patientId, type: 'patient-archived', value: '已归档', note: '', at: patient.archivedAt }));
  saveWorkspace(workspace);
  return { ok: true };
}

export function saveRound(patientId, round) {
  const workspace = getWorkspace();
  if (!workspace.patients.some((item) => item.id === patientId)) return { ok: false, error: '未找到在院患者' };
  let savedRound = normalizeRound({ ...round, id: round.id || uniqueId('round'), createdAt: round.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() }, patientId);
  if (!savedRound.content.trim()) return { ok: false, error: '查房文字不能为空' };
  if (!validDateKey(savedRound.date)) return {ok:false,error:'查房日期无效'};
  const existingIndex = workspace.rounds.findIndex(item => item.patientId === patientId && (round.id
    ? item.id === round.id && item.date === savedRound.date
    : !round.append && !item.append && item.date === savedRound.date));
  if (round.id && existingIndex < 0) return {ok:false,error:'未找到原查房记录'};
  if (existingIndex >= 0) savedRound.append = workspace.rounds[existingIndex].append;
  if (existingIndex >= 0) savedRound = { ...savedRound, id: workspace.rounds[existingIndex].id, createdAt: workspace.rounds[existingIndex].createdAt };
  if (existingIndex >= 0) workspace.rounds[existingIndex] = savedRound;
  else workspace.rounds.unshift(savedRound);
  saveWorkspace(workspace);
  return { ok: true, round: savedRound };
}

export function addTask(patientId, task) {
  const workspace = getWorkspace();
  if (!workspace.patients.some((item) => item.id === patientId)) return { ok: false, error: '归档患者不能新增任务' };
  const payload = typeof task === 'string' ? { title: task } : task;
  if (!payload.title || !payload.title.trim()) return { ok: false, error: '任务标题不能为空' };
  if (payload.sourceRef && workspace.tasks.some((item) => item.patientId === patientId && item.sourceRef === payload.sourceRef)) {
    return { ok: false, error: '相同来源的任务已存在' };
  }
  if (!validTime(payload.dueTime) || !validDateKey(payload.dueAt)) return {ok:false,error:'请核对日期和时间'};
  if (payload.roundId && !workspace.rounds.some(r=>r.id===payload.roundId && r.patientId===patientId)) return {ok:false,error:'查房来源无效'};
  const { id: ignoredTaskId, ...taskPayload } = payload;
  const saved = normalizeTask({ ...taskPayload, id: uniqueId('task'), dueAt: taskPayload.dueAt || todayKey(), category: taskPayload.category || '其他', priority: taskPayload.priority || '普通', source: taskPayload.source || '手动添加' }, patientId);
  saved.trackingState = saved.result ? '待回报' : '待办';
  saved.history = [trackingEvent(saved, '新增')];
  workspace.tasks.unshift(saved);
  saveWorkspace(workspace);
  return { ok: true, task: saved };
}

export function setTaskDone(patientId, taskId, done, completionNote = '') {
  const workspace = getWorkspace();
  const task = workspace.tasks.find((item) => item.patientId === patientId && item.id === taskId);
  const patient = workspace.patients.find((item) => item.id === patientId);
  if (!task || !patient) return { ok: false, error: '未找到可完成的任务' };
  if (task.result) return {ok:false,error:'请在本班工作中核对结果'};
  task.trackingState = done ? '已完成' : '待办';
  task.history.push(trackingEvent(task,completionNote));
  task.status = done ? 'done' : 'todo';
  task.completionNote = done ? completionNote.trim() : '';
  task.completedAt = done ? new Date().toISOString() : '';
  saveWorkspace(workspace);
  return { ok: true };
}

export function toggleTask(patientId, taskId) {
  const task = getWorkspace().tasks.find((item) => item.patientId === patientId && item.id === taskId);
  return task ? setTaskDone(patientId, taskId, task.status !== 'done') : false;
}

export function addSettingItem(category, value, department) {
  if (category==='procedures') return editProcedureLibrary({action:'add',department,name:value}).ok;
  const workspace = getWorkspace();
  const list = workspace.settings[category];
  if (!Array.isArray(list) || list.includes(value) || (category === 'departments' && (workspace.settings.archivedDepartments || []).includes(value))) return false;
  list.push(value);
  saveWorkspace(workspace);
  return true;
}

export function getDepartmentUsage(department) {
  const workspace = getWorkspace();
  const name = `${department || ''}`.trim();
  const activePatients = workspace.patients.filter((patient) => patient.department === name).length;
  const archivedPatients = workspace.archivedPatients.filter((patient) => patient.department === name).length;
  const revokedPatients = workspace.revokedRegistrations.filter((entry) => entry && entry.patient && entry.patient.department === name).length;
  return { activePatients, archivedPatients, revokedPatients, totalPatients: activePatients + archivedPatients + revokedPatients };
}

export function archiveDepartment(department) {
  const workspace = getWorkspace();
  const name = `${department || ''}`.trim();
  if (!workspace.settings.departments.includes(name)) return { ok: false, error: '该科室不存在或已归档' };
  if (workspace.settings.departments.length <= 1) return { ok: false, error: '请至少保留一个在用科室' };
  if (workspace.settings.activeDepartment === name) return { ok: false, error: '请先切换当前工作科室，再归档' };
  workspace.settings.departments = workspace.settings.departments.filter((item) => item !== name);
  workspace.settings.archivedDepartments = [...(workspace.settings.archivedDepartments || []), name];
  saveWorkspace(workspace);
  return { ok: true };
}

export function restoreDepartment(department) {
  const workspace = getWorkspace();
  const name = `${department || ''}`.trim();
  if (!(workspace.settings.archivedDepartments || []).includes(name)) return { ok: false, error: '该归档科室不存在' };
  workspace.settings.archivedDepartments = workspace.settings.archivedDepartments.filter((item) => item !== name);
  workspace.settings.departments.push(name);
  saveWorkspace(workspace);
  return { ok: true };
}

export function moveDepartment(department, direction) {
  const workspace = getWorkspace();
  const departments = workspace.settings.departments;
  const index = departments.indexOf(department);
  const offset = direction === 'up' ? -1 : direction === 'down' ? 1 : 0;
  const targetIndex = index + offset;
  if (index < 0 || !offset || targetIndex < 0 || targetIndex >= departments.length) return false;
  [departments[index], departments[targetIndex]] = [departments[targetIndex], departments[index]];
  saveWorkspace(workspace);
  return true;
}

export function deleteDepartmentPermanently(department) {
  const workspace = getWorkspace();
  const name = `${department || ''}`.trim();
  const activeDepartments = workspace.settings.departments;
  const archivedDepartments = workspace.settings.archivedDepartments || [];
  const isActive = activeDepartments.includes(name);
  if (!isActive && !archivedDepartments.includes(name)) return { ok: false, error: '该科室不存在' };
  if (isActive && activeDepartments.length <= 1) return { ok: false, error: '请至少保留一个在用科室' };
  if (workspace.settings.activeDepartment === name) return { ok: false, error: '请先切换当前工作科室，再移除' };
  const usage = getDepartmentUsage(name);
  const patientIds = new Set([...workspace.patients, ...workspace.archivedPatients]
    .filter((patient) => patient.department === name).map((patient) => patient.id));
  workspace.patients = workspace.patients.filter((patient) => patient.department !== name);
  const removedStays = new Set(workspace.archivedPatients.filter(p=>p.department===name).map(p=>p.encounterId));
  workspace.archiveTracking = workspace.archiveTracking.filter(item=>!removedStays.has(item.encounterId));
  workspace.archivedPatients = workspace.archivedPatients.filter((patient) => patient.department !== name);
  PATIENT_RECORD_KEYS.forEach((key) => { workspace[key] = workspace[key].filter((item) => !patientIds.has(item.patientId)); });
  workspace.revokedRegistrations = workspace.revokedRegistrations.filter((entry) => !(entry && entry.patient && entry.patient.department === name));
  workspace.settings.departments = activeDepartments.filter((item) => item !== name);
  workspace.settings.archivedDepartments = archivedDepartments.filter((item) => item !== name);
  delete workspace.settings.departmentProcedures[name];
  delete workspace.settings.departmentWards[name];
  saveWorkspace(workspace);
  return { ok: true, usage };
}

export function addDepartmentWard(department, ward) {
  const workspace = getWorkspace();
  const departmentName = `${department || ''}`.trim();
  const wardName = `${ward || ''}`.trim();
  if (!workspace.settings.departments.includes(departmentName)) return { ok: false, error: '未找到该科室' };
  if (!wardName) return { ok: false, error: '请输入病房名称' };
  const configured = workspace.settings.departmentWards[departmentName] || [];
  // The single default ward is virtual. The first explicit value replaces it
  // without changing any historical patient record.
  if (configured.includes(wardName)) return { ok: false, error: '已存在同名病房' };
  workspace.settings.departmentWards[departmentName] = configured.length ? [...configured, wardName] : [wardName];
  saveWorkspace(workspace);
  return { ok: true };
}

export function moveDepartmentWard(department, ward, direction) {
  const workspace = getWorkspace();
  const departmentName = `${department || ''}`.trim();
  const wards = workspace.settings.departmentWards[departmentName];
  const index = Array.isArray(wards) ? wards.indexOf(ward) : -1;
  const offset = direction === 'up' ? -1 : direction === 'down' ? 1 : 0;
  const targetIndex = index + offset;
  if (index < 0 || !offset || targetIndex < 0 || targetIndex >= wards.length) return false;
  [wards[index], wards[targetIndex]] = [wards[targetIndex], wards[index]];
  saveWorkspace(workspace);
  return true;
}

export function removeDepartmentWard(department, ward) {
  const workspace = getWorkspace();
  const departmentName = `${department || ''}`.trim();
  const wardName = `${ward || ''}`.trim();
  const configured = workspace.settings.departmentWards[departmentName] || [];
  if (!configured.includes(wardName)) return { ok: false, error: '该病房不存在' };
  if (configured.length <= 1) return { ok: false, error: '请至少保留一个病房' };
  if ([...workspace.patients, ...workspace.archivedPatients].some((patient) => patient.department === departmentName && patient.ward === wardName)) return { ok: false, error: '该病房仍有关联患者，请先调整患者病房' };
  workspace.settings.departmentWards[departmentName] = configured.filter((item) => item !== wardName);
  saveWorkspace(workspace);
  return { ok: true };
}

export function removeSettingItem(category, value, department) {
  if (category==='procedures') return editProcedureLibrary({action:'remove',department,name:value});
  const workspace = getWorkspace();
  const list = workspace.settings[category];
  if (!Array.isArray(list)) return { ok: false, error: '该设置项不存在' };
  if (!list.includes(value)) return { ok: false, error: '该设置项不存在' };
  if (category === 'departments') {
    if (list.length <= 1) return { ok: false, error: '请至少保留一个在用科室' };
    if (workspace.settings.activeDepartment === value) return { ok: false, error: '请先切换当前工作科室，再移除' };
    if (getDepartmentUsage(value).totalPatients) return { ok: false, error: '该科室仍有关联患者或回收站记录，请归档科室或经二次确认永久删除' };
    delete workspace.settings.departmentProcedures[value];
    delete workspace.settings.departmentWards[value];
  }
  workspace.settings[category] = list.filter((item) => item !== value);
  saveWorkspace(workspace);
  return { ok: true };
}

export function getPOD(surgeryDate, referenceDate = todayKey()) {
  if (!surgeryDate) return null;
  return dayDifference(referenceDate, surgeryDate);
}

function shiftDateKey(dateKey, offset) {
  if (!dateKey || !validDateKey(dateKey)) return '';
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return `${date.getUTCFullYear()}-${`${date.getUTCMonth() + 1}`.padStart(2, '0')}-${`${date.getUTCDate()}`.padStart(2, '0')}`;
}

function shortDateLabel(dateKey) {
  if (!validDateKey(dateKey) || !dateKey) return '';
  const [, month, day] = dateKey.split('-').map(Number);
  return `${month}/${day}`;
}

function medicalRecordPodsThrough(maxPod) {
  const limit = Math.max(9, Math.floor(Number(maxPod) || 0));
  const pods = [1, 2, 3];
  for (let pod = 6; pod <= limit; pod += 3) pods.push(pod);
  return pods;
}

function nextMedicalRecordPod(currentPod) {
  const pod = Math.max(0, Math.floor(Number(currentPod) || 0));
  if (pod < 1) return 1;
  if (pod < 2) return 2;
  if (pod < 3) return 3;
  if (pod < 6) return 6;
  return (Math.floor(pod / 3) + 1) * 3;
}

function podRequirementKey(surgeryDate, pod) {
  return `pod:${surgeryDate}:${pod}`;
}

function dischargeRequirementKey(dischargeDate) {
  return `discharge:${dischargeDate}`;
}

function medicalRecordStatus(dueDate, referenceDate) {
  if (dueDate > referenceDate) return { status: 'future', overdueDays: 0, statusText: '未到' };
  const overdueDays = Math.max(0, dayDifference(referenceDate, dueDate) || 0);
  if (overdueDays === 0) return { status: 'today', overdueDays, statusText: '今日' };
  if (overdueDays >= 7) return { status: 'severe', overdueDays, statusText: `欠${overdueDays}天` };
  if (overdueDays >= 3) return { status: 'overdue', overdueDays, statusText: `欠${overdueDays}天` };
  return { status: 'warning', overdueDays, statusText: `欠${overdueDays}天` };
}

function completionLookup(workspace) {
  return new Map((workspace.medicalRecordCompletions || []).map((item) => [`${item.patientId}|${item.requirementKey}`, item]));
}

function buildMedicalRecordPodCell(patient, pod, referenceDate, completions) {
  const dueDate = shiftDateKey(patient.surgeryDate, pod);
  const requirementKey = patient.procedureId + ':' + podRequirementKey(patient.surgeryDate, pod);
  const afterActualDischarge = Boolean(patient.actualDischargeDate && dueDate > patient.actualDischargeDate);
  if (afterActualDischarge) {
    return { kind: 'pod', pod, dueDate, dateLabel: shortDateLabel(dueDate), requirementKey, status: 'not-applicable', statusText: '—', overdueDays: 0, done: false, actionable: false };
  }
  const completion = completions.get(`${patient.id}|${requirementKey}`);
  if (completion) {
    return { kind: 'pod', pod, dueDate, dateLabel: shortDateLabel(dueDate), requirementKey, status: 'done', statusText: '✓', overdueDays: 0, done: true, actionable: true };
  }
  const state = medicalRecordStatus(dueDate, referenceDate);
  return { kind: 'pod', pod, dueDate, dateLabel: shortDateLabel(dueDate), requirementKey, ...state, done: false, actionable: state.status !== 'future' };
}

function buildMedicalRecordDischargeCell(patient, podCells, referenceDate, completions) {
  const dischargeDate = patient.actualDischargeDate || patient.plannedDischargeDate || '';
  if (!dischargeDate || !validDateKey(dischargeDate)) {
    return { kind: 'discharge', requirementKey: '', dischargeDate: '', dateLabel: '未定', status: 'not-applicable', statusText: '—', overdueDays: 0, done: false, actionable: false, linkedPod: null, windowOpen: false };
  }
  const windowStart = shiftDateKey(dischargeDate, -1);
  const explicitKey = patient.encounterId + ':' + dischargeRequirementKey(dischargeDate);
  const explicitCompletion = completions.get(`${patient.id}|${explicitKey}`);
  const windowPods = podCells.filter((cell) => cell.status !== 'not-applicable' && cell.dueDate >= windowStart && cell.dueDate <= dischargeDate && cell.dueDate <= referenceDate);
  const completedWindowPod = windowPods.find((cell) => cell.done);
  const latestAvailableWindowPod = [...windowPods].sort((a, b) => b.dueDate.localeCompare(a.dueDate))[0];
  const linkedCell = completedWindowPod || latestAvailableWindowPod || null;
  const done = Boolean(explicitCompletion || completedWindowPod);
  const requirementKey = explicitCompletion ? explicitKey : linkedCell ? linkedCell.requirementKey : explicitKey;
  const windowOpen = referenceDate >= windowStart && referenceDate <= dischargeDate;
  let state;
  if (done) state = { status: 'done', overdueDays: 0, statusText: linkedCell && completedWindowPod ? `随POD${linkedCell.pod}` : '✓' };
  else if (referenceDate < windowStart) state = { status: 'future', overdueDays: 0, statusText: '未到' };
  else if (windowOpen) state = { status: linkedCell ? 'linked' : 'window', overdueDays: 0, statusText: linkedCell ? `随POD${linkedCell.pod}` : '待写' };
  else state = medicalRecordStatus(dischargeDate, referenceDate);
  return {
    kind: linkedCell && !explicitCompletion ? 'pod' : 'discharge', requirementKey, dischargeDate, dueDate: linkedCell && !explicitCompletion ? linkedCell.dueDate : dischargeDate,
    dateLabel: `${shortDateLabel(windowStart)}-${shortDateLabel(dischargeDate)}`, ...state, done,
    actionable: done || state.status !== 'future', linkedPod: linkedCell ? linkedCell.pod : null, windowOpen,
  };
}

function pendingMedicalRecordStatuses(status) {
  return ['warning', 'overdue', 'severe', 'today', 'window', 'linked', 'open'].includes(status);
}

function compareMedicalRecordPatients(a, b, wardOrder = []) {
  const wardIndex = (ward) => {
    const index = wardOrder.indexOf(ward);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const wardDifference = wardIndex(a.ward) - wardIndex(b.ward);
  if (wardDifference) return wardDifference;
  const wardNameDifference = `${a.ward || ''}`.localeCompare(`${b.ward || ''}`);
  if (wardNameDifference) return wardNameDifference;
  const leftBed = `${a.bed || ''}`.trim();
  const rightBed = `${b.bed || ''}`.trim();
  const leftBedNumber = /^\d+(?:\.\d+)?$/.test(leftBed) ? Number(leftBed) : Number.MAX_SAFE_INTEGER;
  const rightBedNumber = /^\d+(?:\.\d+)?$/.test(rightBed) ? Number(rightBed) : Number.MAX_SAFE_INTEGER;
  const bedDifference = leftBedNumber - rightBedNumber;
  if (bedDifference) return bedDifference;
  const bedNameDifference = leftBed.localeCompare(rightBed);
  if (bedNameDifference) return bedNameDifference;
  const patientNameDifference = `${a.name || ''}`.localeCompare(`${b.name || ''}`);
  return patientNameDifference || `${a.id || ''}`.localeCompare(`${b.id || ''}`);
}

// Exact deadlines require a real clock time. A date-only entry stays visible for manual review.
function documentCellsFor(patient, ops, referenceDate, completions) {
  const result = [];
  const now = referenceDate === todayKey() ? formatBeijingDateTime(new Date()) : referenceDate + ' 23:59';
  function addAdmission(kind, label, hours) {
    const {admissionDate:date, admissionTime:time, encounterId:scope} = patient;
    if (!date || !validDateKey(date) || date > referenceDate) return;
    const requirementKey = [scope,kind,date].join(':');
    const done = completions.has(patient.id + '|' + requirementKey);
    const clock = Boolean(time && validTime(time));
    const deadline = clock ? formatBeijingDateTime(new Date(Date.parse(date+'T'+time+':00+08:00') + hours*3600000)) : '';
    const dueDate = clock ? deadline.slice(0,10) : date;
    let state = {status:'open',overdueDays:0,statusText:hours+'h · 待核时'};
    if (clock) {
      state = medicalRecordStatus(dueDate,referenceDate);
      if (state.status === 'future') state = {status:'open',overdueDays:0,statusText:'待核对'};
      else if (state.status === 'today' && now > deadline) state = {status:'warning',overdueDays:0,statusText:'已超时'};
    }
    if (done) state = {status:'done',overdueDays:0,statusText:'✓'};
    const dateLabel = clock ? shortDateLabel(dueDate)+' '+deadline.slice(11) : shortDateLabel(date)+' 起';
    result.push({kind,label,requirementKey,dueDate,dateLabel,procedureId:'',done,actionable:true,...state});
  }
  // 手术和出院文书按自然日提示。保留原事件日期作为完成键，避免已确认的记录重新出现。
  function addByDate(kind, label, scope, date, offset, procedureId = '') {
    if (!date || !validDateKey(date) || date > referenceDate) return;
    const requirementKey = [scope,kind,date].join(':');
    const done = completions.has(patient.id + '|' + requirementKey);
    const dueDate = shiftDateKey(date,offset);
    let state = medicalRecordStatus(dueDate,referenceDate);
    if (state.status === 'future') state = {status:'open',overdueDays:0,statusText:'待核对'};
    if (done) state = {status:'done',overdueDays:0,statusText:'✓'};
    result.push({kind,label,requirementKey,dueDate,dateLabel:shortDateLabel(dueDate),procedureId,done,actionable:true,...state});
  }
  const day = patient.patientType === '日间';
  if (!day) {
    addAdmission('first','首次病程',8);
    addAdmission('admission','入院记录',24);
    addAdmission('attending','主治首次查房',48);
  }
  ops.forEach((op,index) => {
    const prefix = ops.length > 1 ? '第'+(index+1)+'台 · ' : '';
    addByDate('postop',prefix+'术后首次病程',op.id,op.date,0,op.id);
    addByDate('operation',prefix+'手术记录',op.id,op.date,1,op.id);
  });
  if (patient.actualDischargeDate) addByDate('summary',day ? '日间入出院记录' : '正式出院记录',patient.dischargeEventId,patient.actualDischargeDate,1);
  return result;
}

function pendingNodes(row) {
  const nodes = [...row.podCells,...row.documentCells,row.dischargeCell];
  const unique = new Map();
  nodes.filter(cell => !cell.done && pendingMedicalRecordStatuses(cell.status)).forEach(cell => {
    if (!unique.has(cell.requirementKey)) unique.set(cell.requirementKey,cell);
  });
  return [...unique.values()];
}

function pendingLabels(row) {
  return pendingNodes(row).map(cell => (cell.label || '出院前病程') + ' ' + cell.dateLabel);
}

export function getOutstandingDischarges(workspace, department, suppliedBoard) {
  const board = suppliedBoard || getMedicalRecordBoard(todayKey(),workspace,department);
  return [...workspace.patients,...workspace.archivedPatients].filter(p=>p.department===department && hasActualDischarge(p)).map(p=>{
    const tasks = workspace.tasks.filter(t=>t.patientId===p.id && t.status!=='done' && !legacyWorkflowTask(t) &&
      !trackingDone(archiveProgress(workspace,p,{type:'task',taskId:t.id}).state));
    const row = board.patients.find(r=>r.id===p.id);
    const records = row ? pendingLabels(row) : (p.archivedPending || []).filter((_,index)=>
      !trackingDone(archiveProgress(workspace,p,{type:'document',index}).state));
    return {id:p.id,archived:p.archived, tasks, records, count:tasks.length+records.length};
  }).filter(entry=>entry.count);
}

export function getMedicalRecordBoard(referenceDate = todayKey(), suppliedWorkspace, department = '') {
  const workspace = suppliedWorkspace || getWorkspace();
  const activeDepartment = department || (workspace.settings && workspace.settings.activeDepartment) || '';
  const eligible = (workspace.patients || []).filter(patient => patient.department === activeDepartment &&
    patient.admissionState === 'admitted' && patient.admissionDate && validDateKey(patient.admissionDate) &&
    patient.admissionDate <= referenceDate && !patient.archived);
  const completions = completionLookup(workspace);
  const pending = [];
  let dischargeWindow = 0;
  let maxDisplayPod = 9;
  const patients = eligible.map(patient => {
    const ops = actualProcedures(patient,referenceDate);
    const end = patient.actualDischargeDate || referenceDate;
    const podCells = [];
    ops.forEach((op,index) => {
      const max = getPOD(op.date,end);
      const limit = patient.actualDischargeDate ? max : nextMedicalRecordPod(max);
      maxDisplayPod = Math.max(maxDisplayPod,limit);
      const context = {...patient,surgeryDate:op.date,procedureId:op.id};
      medicalRecordPodsThrough(limit).reverse().forEach(pod => {
        const label = (ops.length > 1 ? '第'+(index+1)+'台 · ' : '')+'POD'+pod;
        podCells.push({...buildMedicalRecordPodCell(context,pod,referenceDate,completions),
          label,procedureId:op.id,surgeryDate:op.date});
      });
    });
    const documentCells = documentCellsFor(patient,ops,referenceDate,completions);
    const dischargeCell = buildMedicalRecordDischargeCell(patient.patientType === '日间' ? {} : patient,podCells,referenceDate,completions);
    if (!dischargeCell.done && dischargeCell.windowOpen) dischargeWindow++;
    const row = {...patient,currentPod:ops.length ? getPOD(ops[ops.length-1].date,end) : null,
      podCells,documentCells,dischargeCell,discharged:Boolean(patient.actualDischargeDate)};
    const items = pendingNodes(row);
    pending.push(...items);
    return {...row,pendingCount:items.length,hasPending:Boolean(items.length),
      maxOverdueDays:items.reduce((max,item)=>Math.max(max,item.overdueDays || 0),0)};
  });
  const wardOrder = (workspace.settings.departmentWards || {})[activeDepartment] || [];
  patients.sort((a,b)=>compareMedicalRecordPatients(a,b,wardOrder));
  return {referenceDate,department:activeDepartment,podColumns:medicalRecordPodsThrough(maxDisplayPod).reverse(),patients,
    summary:{ pending:pending.length, dischargeWindow,
      severe:pending.filter(c=>c.status==='severe').length,
      overdue:pending.filter(c=>['warning','overdue','severe'].includes(c.status)).length,
      today:pending.filter(c=>c.status==='today').length }};
}

export function setMedicalRecordRequirementDone(patientId, requirementKey, done, referenceDate = todayKey()) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  if (!patient) return { ok: false, error: '未找到患者' };
  const board = getMedicalRecordBoard(referenceDate, workspace, patient.department);
  const row = board.patients.find((item) => item.id === patientId);
  if (!row) return { ok: false, error: '该患者当前没有可核对的病历节点' };
  const requirement = [...row.podCells, ...row.documentCells, row.dischargeCell].find((item) => item.requirementKey === requirementKey);
  if (!requirementKey || !requirement || requirement.status === 'not-applicable') return { ok: false, error: '病历节点已变化，请刷新后重新核对' };
  if (done && !requirement.done && !requirement.actionable) return { ok: false, error: '未来病历节点不能提前完成' };
  workspace.medicalRecordCompletions = (workspace.medicalRecordCompletions || []).filter((item) => !(item.patientId === patientId && item.requirementKey === requirementKey));
  let completion = null;
  if (done) {
    completion = normalizeMedicalRecordCompletion({
      patientId, requirementKey, kind: requirement.kind, pod: requirement.pod,
      dueDate: requirement.dueDate, surgeryDate: requirement.surgeryDate || '', procedureId: requirement.procedureId || '',
      dischargeDate: requirement.dischargeDate || '', completedAt: new Date().toISOString(),
    });
    workspace.medicalRecordCompletions.unshift(completion);
  }
  saveWorkspace(workspace);
  const refreshedRow = getMedicalRecordBoard(referenceDate, workspace, patient.department).patients.find((item) => item.id === patientId);
  const stillSatisfied = Boolean(!done && requirement.kind === 'discharge' && refreshedRow && refreshedRow.dischargeCell.done);
  return {
    ok: true,
    done: Boolean(done),
    completion,
    linkedDischarge: row.dischargeCell.requirementKey === requirementKey && row.dischargeCell.linkedPod !== null,
    stillSatisfied,
    remainingLinkedPod: stillSatisfied ? refreshedRow.dischargeCell.linkedPod : null,
  };
}

// User-visible status is derived only from factual dates; legacy workflow stages are ignored.
export function getPatientStatus(patient, referenceDate = todayKey()) {
  if (!patient) return '在院';
  if (hasActualDischarge(patient)) return '已出院';
  if (patient.admissionState === 'planned' || isPreAdmission(patient, referenceDate)) return '待入院';
  return '在院';
}

// A future admission date represents a planned admission. This is derived at
// display time so it automatically becomes an in-hospital patient on that day.
export function isPreAdmission(patient, referenceDate = todayKey()) {
  if (!patient || hasActualDischarge(patient)) return false;
  if (patient.admissionState === 'planned') return true;
  if (patient.admissionState === 'admitted') return false;
  return Boolean(patient.admissionDate && validDateKey(`${patient.admissionDate}`) && patient.admissionDate > referenceDate);
}

function validTime(time) {
  return !time || /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time);
}

function beyondNow(date, time) {
  return date > todayKey() || (date === todayKey() && time && time > formatBeijingDateTime(new Date()).slice(11,16));
}

export function actualProcedures(patient, referenceDate = todayKey()) {
  if (!patient || patient.admissionState !== 'admitted') return [];
  return (patient.procedures || []).filter(op => op.date && validDateKey(op.date) && op.date <= referenceDate)
    .sort((a,b) => a.date.localeCompare(b.date)); // 同日按登记顺序
}

export function actualSurgeryDate(patient, referenceDate = todayKey()) {
  const ops = actualProcedures(patient,referenceDate);
  return ops.length ? ops[ops.length-1].date : '';
}

export function isPostoperative(patient, referenceDate = todayKey()) {
  return Boolean(actualSurgeryDate(patient,referenceDate));
}

export function changePlan(patientId, state) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find(p => p.id === patientId);
  if (!patient || patient.actualDischargeDate || !['deferred','cancelled','planned'].includes(state)) return {ok:false,error:'当前不能改排期'};
  if (!patient.surgeryDate || !['planned','review'].includes(patient.planState)) return {ok:false,error:'请先核对手术排期'};
  const label = {deferred:'延期，日期待定',cancelled:'取消',planned:'确认排期'}[state];
  workspace.clinicalEvents.push(normalizeClinicalEvent({patientId,type:'patient-revision',value:label,note:patient.surgeryDate+' '+patient.surgeryName,scope:patient.planId}));
  patient.planState = state;
  patient.planId = uniqueId('plan');
  if (state !== 'planned') {
    if (patient.patientType !== '日间') patient.surgeryDate = '';
    patient.confirmedSurgeryName = '';
    patient.surgeryNameConfirmedAt = '';
  }
  saveWorkspace(workspace);
  return {ok:true};
}

// Append an actual operation or correct one explicitly. A copied appointment is never evidence of surgery.
export function recordProcedure(patientId, {id = '',date,name,confirmSeparate = false,linkLegacy = false, keepPlan = false}) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find(p => p.id === patientId);
  if (!patient || patient.admissionState !== 'admitted') return {ok:false,error:'请先核实实际入院'};
  const title = String(name || '').trim();
  if (!title || !date || !validDateKey(date) || date > todayKey() || !patient.admissionDate ||
      date < patient.admissionDate || (patient.actualDischargeDate && date > patient.actualDischargeDate) ||
      (patient.patientType === '日间' && date !== patient.admissionDate)) {
    return {ok:false,error:'请核对实际术式、手术日期和住院日期'};
  }
  const previous = patient.procedures.find(op => op.id === id);
  if (id && !previous) return {ok:false,error:'未找到手术记录'};
  if (!confirmSeparate && patient.procedures.some(op => op.id !== id && op.date === date && op.name === title)) {
    return {ok:false,error:'当天已有同名手术，请核实是否为另一台手术'};
  }
  const op = { ...previous, id:id || uniqueId('op'), date, name:title, confirmedAt:new Date().toISOString() };
  if (previous && previous.date === date && previous.time) op.time = previous.time;
  if (linkLegacy && !id && patient.procedures.length) return {ok:false,error:'请在更正对应台次时关联旧记录'};
  if (linkLegacy) {
    workspace.devices.filter(d => d.patientId === patientId && !d.procedureId).forEach(d => { d.procedureId = op.id; });
    workspace.medicalRecordCompletions.filter(m => m.patientId === patientId && !m.procedureId && m.requirementKey.startsWith('pod:'+date+':'))
      .forEach(m => { m.procedureId = op.id; m.requirementKey = op.id + ':' + m.requirementKey; });
  }
  if (previous) {
    patient.procedures[patient.procedures.indexOf(previous)] = op;
  } else {
    patient.procedures.push(op);
    if (!keepPlan || !['planned','review'].includes(patient.planState)) {
      if (['planned','review'].includes(patient.planState) && patient.surgeryDate) {
        op.priorPlan={date:patient.surgeryDate,name:patient.surgeryName,department:patient.department,
          surgeon:patient.surgeon,state:patient.planState};
      }
      patient.planState = 'performed';
      patient.planId = uniqueId('plan');
      op.closedPlanId=patient.planId;
      if (patient.patientType !== '日间') patient.surgeryDate = '';
      patient.surgeryName = '';
      patient.surgeryNameConfirmedAt = '';
      patient.confirmedSurgeryName = '';
    }
  }
  workspace.clinicalEvents.push(normalizeClinicalEvent({patientId,type:'patient-revision',scope:op.id,
    value:id ? '更正实际手术' : '登记实际手术',
    note:(previous ? previous.date+' '+previous.name+' → ' : '')+date+' '+title}));
  saveWorkspace(workspace);
  return {ok:true,procedure:op};
}

export function isDrainPeriod(patient, referenceDate = todayKey()) {
  return !hasActualDischarge(patient) && isPostoperative(patient, referenceDate);
}

export function isIntraoperativeOrLater(patient, referenceDate = todayKey()) {
  return isPostoperative(patient, referenceDate);
}

export function getEffectiveConditions(patient, suppliedWorkspace) {
  const workspace = suppliedWorkspace || getWorkspace();
  const conditions = new Set(patient.conditions || []);
  if (workspace.devices.some((device) => device.patientId === patient.id && device.type === 'drain' && device.status === 'active')) conditions.add('有引流');
  return Array.from(conditions);
}

export function addRoundActionTemplate(title) {
  const value = `${title || ''}`.trim();
  if (!value) return false;
  const workspace = getWorkspace();
  if (workspace.settings.roundActionTemplates.some((item) => item.title === value)) return false;
  workspace.settings.roundActionTemplates.push({ id: uniqueId('round-action'), title: value, category: '查房', priority: '普通', effect: null });
  saveWorkspace(workspace);
  return true;
}

export function removeRoundActionTemplate(id) {
  const workspace = getWorkspace();
  const before = workspace.settings.roundActionTemplates.length;
  workspace.settings.roundActionTemplates = workspace.settings.roundActionTemplates.filter((item) => item.id !== id);
  if (workspace.settings.roundActionTemplates.length === before) return false;
  saveWorkspace(workspace);
  return true;
}

export function addRoundActionTask(patientId, actionId) {
  const workspace = getWorkspace();
  const action = workspace.settings.roundActionTemplates.find((item) => item.id === actionId);
  if (!action) return { ok: false, error: '未找到快捷操作' };
  const patient = workspace.patients.find((item) => item.id === patientId);
  if (action.postoperativeOnly && !isPostoperative(patient)) return { ok: false, error: '该操作仅在术后可用' };
  return addTask(patientId, {
    title: action.title, category: action.category, priority: action.priority, effect: action.effect,
    dueAt: todayKey(), source: '查房快捷操作', sourceRef: `round-action:${action.id}:${todayKey()}`,
  });
}

export function addDrain(patientId, name, procedureId = '') {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  if (!patient) return { ok: false, error: '未找到在院患者' };
  if (!isDrainPeriod(patient)) return { ok: false, error: '手术当日或术后才能添加引流' };
  const ops = actualProcedures(patient);
  const op = procedureId ? ops.find(item => item.id === procedureId) : ops.length === 1 ? ops[0] : null;
  if (!op) return {ok:false,error:'请选择引流对应的实际手术'};
  const existingNames = new Set(workspace.devices.filter((item) => item.patientId === patientId && item.procedureId === op.id && item.type === 'drain').map((item) => `${item.name || ''}`.trim().toLocaleLowerCase()).filter(Boolean));
  const requestedName = `${name || ''}`.trim();
  let deviceName = requestedName;
  if (!deviceName) {
    let number = 1;
    do { deviceName = `引流 ${number}`; number += 1; } while (existingNames.has(deviceName.toLocaleLowerCase()));
  }
  if (existingNames.has(deviceName.toLocaleLowerCase())) return { ok: false, error: '同一患者的引流名称不能重复' };
  const device = normalizeDevice({ patientId, name: deviceName, procedureId:op.id });
  workspace.devices.push(device);
  saveWorkspace(workspace);
  return { ok: true, device };
}

export function ensureDrainRowCount(patientId, count) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  const nextCount = Math.max(0, Number(count) || 0);
  if (!patient) return { ok: false, error: '未找到在院患者' };
  if (!isDrainPeriod(patient)) return { ok: false, error: '进入手术阶段后才能添加 POD 行' };
  if (nextCount <= (patient.drainRowCount || 0)) return { ok: true, rowCount: patient.drainRowCount || 0 };
  patient.drainRowCount = nextCount;
  patient.updatedAt = new Date().toISOString();
  saveWorkspace(workspace);
  return { ok: true, rowCount: nextCount };
}

export function recordDrainVolume(patientId, deviceId, value, pod, { confirmWarning = false } = {}) {
  const textValue = String(value ?? '').trim();
  const podNumber = Number(pod);
  if (!Number.isInteger(podNumber) || podNumber < 1) return { ok: false, error: '请选择有效的 POD 次数' };
  if (textValue !== '拔' && !/^\d+(\.\d)?$/.test(textValue)) return { ok: false, error: '请输入非负数字（最多一位小数）或“拔”' };
  const number = textValue === '拔' ? null : Number(textValue);
  if (textValue !== '拔' && (!Number.isFinite(number) || number < 0)) return { ok: false, error: '请输入有效的非负引流量' };
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  const device = workspace.devices.find((item) => item.id === deviceId && item.patientId === patientId && item.type === 'drain');
  if (!patient || !device) return { ok: false, error: '未找到引流项目' };
  if (!isDrainPeriod(patient) || !patient.procedures.some(op => op.id === device.procedureId)) return { ok: false, error: '手术当日或术后才能记录引流量' };
  const deviceEntries = workspace.observations.filter((item) => item.deviceId === deviceId).sort((a, b) => a.pod - b.pod);
  const removal = deviceEntries.find((item) => item.entryType === 'removed');
  if (device.status !== 'active' && (!removal || podNumber > removal.pod)) return { ok: false, error: `该引流已在 POD ${removal ? removal.pod : '?'} 拔除，仅可更正拔管当日或此前记录` };
  if (textValue !== '拔' && removal && podNumber > removal.pod) return { ok: false, error: `该引流已在 POD ${removal.pod} 拔除，仅可更正拔管当日或此前记录` };
  if (textValue === '拔' && deviceEntries.some(item => item.entryType === 'volume' && item.pod > podNumber)) {
    return {ok:false,error:'拔管后仍有记录，请先核对 POD '+deviceEntries.filter(item=>item.entryType==='volume' && item.pod>podNumber).map(item=>item.pod).join('、')};
  }
  const recent = deviceEntries.filter((item) => item.entryType === 'volume' && item.pod < podNumber).slice(-1)[0];
  const warning = textValue === '拔' ? '' : number > 10000 ? '引流量超过 10000 mL，请立即核对记录和单位' : recent && recent.value > 0 && number >= recent.value * 3 ? '引流量较前次明显升高，请核对记录和单位' : '';
  if (warning && !confirmWarning) return { ok: false, requiresWarningConfirmation: true, warning };
  if (textValue === '拔') workspace.observations = workspace.observations.filter((item) => item.deviceId !== deviceId || item.entryType !== 'removed' || item.pod === podNumber);
  const observation = normalizeObservation({ patientId, deviceId, value: number, entryType: textValue === '拔' ? 'removed' : 'volume', pod: podNumber });
  const existingIndex = workspace.observations.findIndex((item) => item.deviceId === deviceId && item.pod === podNumber && item.entryType === observation.entryType);
  if (existingIndex >= 0) workspace.observations[existingIndex] = observation;
  else workspace.observations.push(observation);
  const removalRecord = workspace.observations.find((item) => item.deviceId === deviceId && item.entryType === 'removed');
  device.status = removalRecord ? 'removed' : 'active';
  device.removedAt = removalRecord ? removalRecord.recordedAt : '';
  workspace.clinicalEvents.push(normalizeClinicalEvent({ patientId, type: 'drain-status', value: device.status, note: `${device.name} · POD ${podNumber}` }));
  saveWorkspace(workspace);
  return { ok: true, observation, warning };
}

// 只允许移除尚未产生记录的误加列；已有记录请以“拔”结束，避免删除病程证据。
export function removeDrain(patientId, deviceId) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find((item) => item.id === patientId);
  const device = workspace.devices.find((item) => item.id === deviceId && item.patientId === patientId && item.type === 'drain');
  if (!patient || !device || !isDrainPeriod(patient) || !device.procedureId) return { ok: false, error: '未找到可移除的引流项目' };
  if (workspace.observations.some((item) => item.deviceId === deviceId)) return { ok: false, error: '该引流已有记录，不能删除；请记录“拔”结束引流' };
  workspace.devices = workspace.devices.filter((item) => item.id !== deviceId);
  saveWorkspace(workspace);
  return { ok: true };
}

export function undoDrainRemoval(patientId, deviceId) {
  const workspace = getWorkspace();
  const patient = workspace.patients.find(p => p.id === patientId);
  const device = workspace.devices.find(d => d.id === deviceId && d.patientId === patientId);
  if (!isDrainPeriod(patient) || !device || device.status !== 'removed' || !device.procedureId) return {ok:false,error:'无法撤回拔管'};
  workspace.observations = workspace.observations.filter(item => item.deviceId !== deviceId || item.entryType !== 'removed');
  device.status = 'active';
  device.removedAt = '';
  workspace.clinicalEvents.push(normalizeClinicalEvent({patientId,type:'drain-status',value:'撤回拔管',note:device.name}));
  saveWorkspace(workspace);
  return {ok:true};
}

export function recordBatchCopies(ids,type) {
  const workspace = getWorkspace();
  const selected = new Set(ids);
  workspace.patients.filter(p=>selected.has(p.id) && p.planState==='planned').forEach(p=>{
    workspace.clinicalEvents.push(normalizeClinicalEvent({patientId:p.id,type:'copied-'+type,value:'已批量复制',scope:p.planId}));
  });
  saveWorkspace(workspace);
}

export function addClinicalEvent(patientId, type, note) {
  const value = `${note || ''}`.trim();
  if (!value) return { ok: false, error: '请填写记录内容' };
  const workspace = getWorkspace();
  if (!workspace.patients.some((item) => item.id === patientId)) return { ok: false, error: '未找到在院患者' };
  const patient = workspace.patients.find(item => item.id === patientId);
  const notice = type === 'cooperation-discharge-notice';
  if (notice && (!patient.actualDischargeDate || !patient.firstAssistant)) return {ok:false,error:'请确认实际出院并填写一助'};
  const event = normalizeClinicalEvent({ patientId, type, value, scope:notice ? patient.dischargeEventId : patient.planId });
  workspace.clinicalEvents.push(event);
  saveWorkspace(workspace);
  return { ok: true, event };
}

export function taskBucket(task, referenceDate = todayKey()) {
  const due = `${task.dueAt || referenceDate}`.slice(0, 10);
  if (due < referenceDate) return 'overdue';
  if (due === referenceDate && task.dueTime && referenceDate === todayKey() && task.dueTime < formatBeijingDateTime(new Date()).slice(11)) return 'overdue';
  if (due === referenceDate) return 'today';
  return 'upcoming';
}

export function getActiveTasks(workspace = getWorkspace()) {
  const activeIds = new Set(workspace.patients.filter((item) => !hasActualDischarge(item)).map((item) => item.id));
  return workspace.tasks.filter((item) => activeIds.has(item.patientId) && item.status !== 'done' && !legacyWorkflowTask(item));
}

export function getPatientLocation(patient, departmentWards = {}) {
  const bed = String((patient && patient.bed) ?? '').trim();
  const wards = getDepartmentWards(patient && patient.department, { departmentWards });
  const hasMultipleWards = wards.length > 1;
  const requestedWard = `${(patient && patient.ward) || ''}`.trim();
  const ward = requestedWard && wards.includes(requestedWard) ? requestedWard : '';
  const effectiveWard = ward || (!hasMultipleWards ? wards[0] || '' : '');
  if (!effectiveWard && !bed) return '病房及床位待分配';
  if (!effectiveWard) return `病房待分配 · ${bed}床`;
  if (!bed) return hasMultipleWards ? `${effectiveWard} · 床位待分配` : '床位待分配';
  return hasMultipleWards ? `${effectiveWard} · ${bed}床` : `${bed}床`;
}

export function maskPatient(patient, departmentWards = {}) {
  if (!patient) return patient;
  const rawName = patient.name || '';
  const rawId = patient.id || '';
  // Two-character Chinese names must not reveal both characters after masking.
  const name = rawName.length >= 3 ? `${rawName.slice(0, 1)}*${rawName.slice(-1)}` : rawName.length === 2 ? `${rawName.slice(0, 1)}*` : rawName ? '*' : '未命名';
  const id = rawId.length > 4 ? '****' + rawId.slice(-2) : '****';
  const gender = inferGender(patient);
  const genderClass = gender === '女' ? 'female' : gender === '男' ? 'male' : '';
  const patientType = PLASTIC_PATIENT_TYPES.includes(patient.patientType) ? patient.patientType : '待选择';
  const patientTypeClass = patientType === '国疗' ? 'type-national' : patientType === '日间' ? 'type-day' : patientType === '普通' ? 'type-general' : '';
  const bed = String(patient.bed ?? '').trim();
  const locationLabel = getPatientLocation(patient, departmentWards);
  const needsReview = Boolean(
    patient.admissionStateNeedsReview || !`${patient.id || ''}`.trim() || !`${patient.name || ''}`.trim()
    || !['男', '女'].includes(gender) || !PLASTIC_PATIENT_TYPES.includes(patient.patientType)
    || !`${patient.department || ''}`.trim() || !['planned', 'admitted'].includes(patient.admissionState)
    || (patient.admissionState === 'admitted' && !bed) || (patient.surgeryDate && !patient.surgeon)
  );
  const planLabel = {review:'原日期待核实', planned:'拟手术', deferred:'延期', cancelled:'已取消', performed:'已手术', none:'未排期'}[patient.planState] || '待核实';
  const planText = patient.planState==='planned' && patient.surgeryDate
    ? '计划手术 '+patient.surgeryDate+(patient.surgeryNameConfirmedAt && patient.confirmedSurgeryName?' · 术式已确认':' · 术式待确认')
    : (planLabel+' '+(patient.planState==='performed'?actualSurgeryDate(patient):patient.planState==='review'?patient.surgeryDate:'')).trim();
  return { ...patient, planText, bed, bedDisplay: locationLabel, locationLabel, gender, genderClass, patientType, patientTypeClass, needsReview, careStatus: getPatientStatus(patient), displayName: name, displayId: id, ageSex: formatAgeSex(inferAge(patient), gender) };
}

export function workspaceStorageKeys() {
  return { surgerySnapshot:SURGERY_SNAPSHOT_KEY, trackingSnapshot: TRACKING_SNAPSHOT_KEY, procedureMigrationSnapshot: PROCEDURE_SNAPSHOT_KEY, current: STORAGE_KEY, previous: PREVIOUS_STORAGE_KEY, legacy: LEGACY_STORAGE_KEY, migrationSnapshot: MIGRATION_SNAPSHOT_KEY, v4MigrationSnapshot: V4_MIGRATION_SNAPSHOT_KEY, preopMigrationSnapshot: PREOP_MIGRATION_SNAPSHOT_KEY, medicalRecordMigrationSnapshot: MEDICAL_RECORD_MIGRATION_SNAPSHOT_KEY, restoreSnapshot: RESTORE_SNAPSHOT_KEY };
}

// Follow-up state for an archived stay is kept outside the original chart.
export function trackingKey(ref) {
  return JSON.stringify([ref.encounterId,ref.type,ref.type==='task' ? ref.taskId : ref.index]);
}
export function trackingStates(task) {
  return task.result ? ['待回报','待复核','仍需处理','已核对'] : ['待办','已完成'];
}
export function trackingDone(state) {
  return state==='已核对' || state==='已完成';
}
function trackingSource(workspace,patient,ref) {
  if (ref.type==='task') return workspace.tasks.find(t=>t.id===ref.taskId && t.patientId===patient.id && !legacyWorkflowTask(t));
  if (ref.type==='document' && patient.archived && Number.isInteger(ref.index) && patient.archivedPending[ref.index]) return {result:false};
  return null;
}
export function archiveProgress(workspace,patient,ref) {
  if (!patient.archived) return {};
  const key=trackingKey({...ref,encounterId:patient.encounterId});
  return workspace.archiveTracking.find(item=>trackingKey(item)===key) || {};
}
function trackingEvent(task,note) {
  return {at:new Date().toISOString(),state:task.trackingState || task.state,
    dueAt:task.dueAt || '',dueTime:task.dueTime || '',note:String(note || '').trim()};
}
export function setWorkShift(shift) {
  if (shift && (!shift.start || !shift.end || shift.start===shift.end || !validTime(shift.start) || !validTime(shift.end))) {
    return {ok:false,error:'请选择不同的开始与结束时刻'};
  }
  const workspace=getWorkspace();
  workspace.settings.workShift=shift ? {start:shift.start,end:shift.end} : null;
  saveWorkspace(workspace);
  return {ok:true};
}
export function updateTracking(ref,changes) {
  const workspace=getWorkspace();
  const patient=[...workspace.patients,...workspace.archivedPatients].find(p=>p.encounterId===ref.encounterId);
  const source=patient && trackingSource(workspace,patient,ref);
  if (!source || patient.archived!==ref.archived || (patient.archived && source.status==='done')) {
    return {ok:false,error:'事项已变化，请刷新后核对'};
  }
  const previous=archiveProgress(workspace,patient,ref);
  const history=previous.history || source.history || [];
  if (ref.revision!==history.length || (ref.patientId && patient.id!==ref.patientId)) return {ok:false,error:'进度已更新，请重新打开'};
  const state=changes.state;
  const dueAt=changes.dueAt ?? previous.dueAt ?? source.dueAt ?? '';
  const dueTime=changes.dueTime ?? previous.dueTime ?? source.dueTime ?? '';
  if (!trackingStates(source).includes(state) || !validDateKey(dueAt) || !validTime(dueTime) || (!dueAt && (dueTime || ref.type==='task'))) {
    return {ok:false,error:'请核对进度和日期时间'};
  }
  const event=trackingEvent({state,dueAt,dueTime},changes.note);
  const nextHistory=[...history,event];
  if (patient.archived) {
    const entry={type:ref.type,encounterId:patient.encounterId,state,dueAt,dueTime,history:nextHistory};
    if (ref.type==='task') entry.taskId=ref.taskId;
    else entry.index=ref.index;
    if (previous.encounterId) Object.assign(previous,entry);
    else workspace.archiveTracking.push(entry);
  } else {
    Object.assign(source,{trackingState:state,history:nextHistory,dueAt,dueTime,
      status:trackingDone(state)?'done':'todo',completedAt:trackingDone(state)?event.at:'',
      completionNote:trackingDone(state)?event.note:''});
  }
  saveWorkspace(workspace);
  return {ok:true};
}
export function trackableTasks(workspace) {
  return workspace.tasks.filter(t=>!legacyWorkflowTask(t));
}

// The clinical record stores a name, never a live reference to a template.
export function procedureNames(settings, department) {
  const list=department && settings.departmentProcedures && settings.departmentProcedures[department];
  return Array.isArray(list) ? list.slice() : [];
}

export function editProcedureLibrary({department,action,name='',value='',target=''}) {
  const workspace=getWorkspace();
  const settings=workspace.settings;
  const dept=department===undefined ? settings.activeDepartment : department;
  const fail=error=>({ok:false,error});
  if (!settings.departments.includes(dept)) return fail('请先选择在用科室');
  const names=procedureNames(settings,dept);
  const original=String(name).trim();
  const next=action==='rename' ? String(value).trim() : original;
  const index=names.indexOf(original);
  if (!next || ['未选择术式','＋ 自定义新术式'].includes(next)) return fail('请填写有效的术式名称');
  if (action==='add' || action==='assign' || action==='rename') {
    if (names.includes(next) && !(action==='rename' && original===next)) return fail('本科室已有同名术式');
    if (action==='rename') {
      if (index<0) return fail('原术式已变更，请刷新');
      names[index]=next;
    } else {
      if (action==='assign') {
        if (!settings.unassignedProcedures.includes(original)) return fail('该术式已分配');
        settings.unassignedProcedures=settings.unassignedProcedures.filter(item=>item!==original);
      }
      names.push(next);
    }
  } else {
    if (index<0) return fail('术式已变更，请刷新');
    if (action==='up' || action==='down') {
      const to=index+(action==='up'?-1:1);
      if (to<0 || to>=names.length) return fail('已到边界');
      [names[index],names[to]]=[names[to],names[index]];
    } else if (action==='move' || action==='remove') {
      if (action==='move') {
        if (!settings.departments.includes(target) || dept===target) return fail('请选择其他科室');
        const dest=procedureNames(settings,target);
        if (dest.includes(original)) return fail('目标科室已有同名术式');
        settings.departmentProcedures={...settings.departmentProcedures,[target]:[...dest,original]};
      }
      names.splice(index,1);
    } else return fail('未知操作');
  }
  settings.departmentProcedures={...settings.departmentProcedures,[dept]:names};
  saveWorkspace(workspace);
  return {ok:true};
}

export function saveSurgeryPlan(patientId,{surgeryDate,surgeryName,surgeon,planId}) {
  const p=getPatient(patientId);
  if (!p || hasActualDischarge(p) || (planId && p.planId!==planId)) return {ok:false,error:'排期已变化，请重新核对'};
  if (!surgeryDate || !validDateKey(surgeryDate)) return {ok:false,error:'请选择计划手术日'};
  return updatePatient(patientId,{surgeryDate,surgeryName:String(surgeryName || '').trim(),
    surgeon:String(surgeon || '').trim(),schedulePlan:true});
}

export function undoSurgeryName(patientId,planId) {
  const workspace=getWorkspace();
  const p=workspace.patients.find(item=>item.id===patientId);
  if (!p || hasActualDischarge(p) || p.planId!==planId || !p.surgeryNameConfirmedAt) return {ok:false,error:'原确认已变更，请刷新'};
  workspace.clinicalEvents.push(normalizeClinicalEvent({patientId,type:'patient-revision',scope:planId,
    value:'撤销术式确认',note:p.surgeryDate+' '+p.confirmedSurgeryName}));
  p.confirmedSurgeryName='';
  p.surgeryNameConfirmedAt='';
  p.planId=uniqueId('plan');
  p.updatedAt=new Date().toISOString();
  saveWorkspace(workspace);
  return {ok:true};
}

// Retain all linked records as a unit. Reinstatement uses the original identifiers.
export function undoProcedure(patientId,id) {
  const workspace=getWorkspace();
  const p=workspace.patients.find(item=>item.id===patientId);
  const index=p ? p.procedures.findIndex(op=>op.id===id) : -1;
  if (index<0) return {ok:false,error:'找不到可撤销的手术'};
  const [operation]=p.procedures.splice(index,1);
  const linked=r=>r.patientId===patientId && r.procedureId===id;
  const devices=workspace.devices.filter(linked);
  const deviceIds=new Set(devices.map(d=>d.id));
  const observed=r=>r.patientId===patientId && deviceIds.has(r.deviceId);
  const entry={operation,index,devices,observations:workspace.observations.filter(observed),
    marks:workspace.medicalRecordCompletions.filter(linked),at:new Date().toISOString()};
  workspace.devices=workspace.devices.filter(r=>!linked(r));
  workspace.observations=workspace.observations.filter(r=>!observed(r));
  workspace.medicalRecordCompletions=workspace.medicalRecordCompletions.filter(r=>!linked(r));
  p.withdrawnProcedures=[entry,...(p.withdrawnProcedures || [])];
  const plan=operation.priorPlan;
  if (p.planState==='performed' && operation.closedPlanId===p.planId && plan && !p.actualDischargeDate &&
      plan.department===p.department && plan.surgeon===p.surgeon && plan.date>=p.admissionDate &&
      (!p.plannedDischargeDate || plan.date<=p.plannedDischargeDate) &&
      (p.patientType!=='日间' || plan.date===p.admissionDate)) {
    p.planState=plan.state;
    p.surgeryName=plan.name;
    p.surgeryDate=plan.date;
    p.planId=uniqueId('plan');
    entry.reopenedPlanId=p.planId;
  } else if (p.planState==='performed' && !p.procedures.length) p.planState='none';
  p.updatedAt=entry.at;
  workspace.clinicalEvents.push(normalizeClinicalEvent({patientId,type:'patient-revision',scope:id,
    value:'撤销实际手术登记',note:operation.date+' '+operation.name}));
  const integrity=getWorkspaceIntegrity(workspace);
  if (!integrity.ok) return {ok:false,error:integrity.errors[0]};
  saveWorkspace(workspace);
  return {ok:true,reopened:!!entry.reopenedPlanId};
}

export function restoreProcedure(patientId,id) {
  const workspace=getWorkspace();
  const p=workspace.patients.find(item=>item.id===patientId);
  const entry=p && (p.withdrawnProcedures || []).find(item=>item.operation.id===id);
  if (!entry) return {ok:false,error:'找不到撤销记录'};
  const op=entry.operation;
  if (p.admissionState!=='admitted' || !p.admissionDate || (p.patientType==='日间' && op.date!==p.admissionDate) ||
      p.procedures.some(other=>other.id===id) || workspace.devices.some(d=>entry.devices.some(old=>old.id===d.id))) {
    return {ok:false,error:'当前住院状态或关联记录存在冲突'};
  }
  p.withdrawnProcedures=p.withdrawnProcedures.filter(item=>item!==entry);
  p.procedures.splice(entry.index,0,op);
  workspace.devices.push(...entry.devices);
  workspace.observations.push(...entry.observations);
  workspace.medicalRecordCompletions.push(...entry.marks);
  if (entry.reopenedPlanId===p.planId || p.planState==='none') {
    p.planState='performed';
    p.surgeryDate=p.patientType==='日间'?p.admissionDate:'';
    p.surgeryName=''; p.confirmedSurgeryName=''; p.surgeryNameConfirmedAt='';
    p.planId=uniqueId('plan');
    op.closedPlanId=p.planId;
  }
  p.updatedAt=new Date().toISOString();
  workspace.clinicalEvents.push(normalizeClinicalEvent({patientId,type:'patient-revision',scope:id,
    value:'恢复实际手术登记',note:op.date+' '+op.name}));
  const integrity=getWorkspaceIntegrity(workspace);
  if (!integrity.ok) return {ok:false,error:integrity.errors[0]};
  saveWorkspace(workspace);
  return {ok:true};
}

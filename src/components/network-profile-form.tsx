"use client";
import {useClock24h} from "@/components/ui/project-clock-provider";

import {useEffect,useRef,useState} from 'react';
import {Gauge,Coins,Clock,Settings,Save,Download,Upload,Database,Eye,Check,X,Package,Users,Gift,Router,ShieldCheck,CalendarClock,Copy} from 'lucide-react';
import ProjectDateTimeInput, {formatLocalDateTime} from "@/components/ui/project-date-time-input";
import {normalizeProfile} from '@/app/backend/services/profile-definition.service';
import {profileRateLimit,readProfileQueue} from '@/app/backend/services/profile-rate-limit';
import ProjectInput from '@/components/ui/project-input';
import ProjectDropdown from '@/components/ui/project-dropdown';
import ProjectButton from '@/components/ui/project-button';
import ProjectCheckbox from '@/components/ui/project-checkbox';
import ProjectDialog from '@/components/ui/project-dialog';
import {ProjectInfoCard,ProjectCardIcon} from '@/components/ui/project-info-card';
export type ProfileReference={id:number;code:string;name_ar:string;is_enabled:number;bps_factor?:number;bytes_factor?:number;seconds_per_unit?:number;calculation_kind?:string};
export type ProfileReferences={speedUnits:ProfileReference[];dataUnits:ProfileReference[];timeUnits:ProfileReference[];currencies:ProfileReference[];settings:{timezone:string;grace_policy:string;global_grace_days:number;default_currency_id:number}};
const queueDefaults={burstEnabled:false,burstDownload:'',burstUpload:'',thresholdDownload:'',thresholdUpload:'',secondsDownload:'10',secondsUpload:'10',priority:'',minimumEnabled:false,minimumDownload:'',minimumUpload:''};

function zoneParts(date:Date,zone:string){
 return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  .formatToParts(date).reduce<Record<string,string>>((result,part)=>({...result,[part.type]:part.value}),{});
}
function zoneDateTime(date:Date,zone:string){
 const p=zoneParts(date,zone);
 return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
function offerInstant(local:string,zone:string,original?:string){
 if(original&&zoneDateTime(new Date(original),zone)===local)return original;
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))return '';
 const target=Date.parse(local+'Z');
 if(!Number.isFinite(target))return '';
 let guess=target;
 for(let i=0;i<5;i++){
  const formatted=zoneDateTime(new Date(guess),zone);
  if(formatted===local)return new Date(guess).toISOString();
  guess+=target-Date.parse(formatted+'Z');
 }
 return '';
}
function storedOfferInstant(value:unknown){
 if(!value)return '';
 if(value instanceof Date)return Number.isFinite(value.getTime())?value.toISOString():'';
 const text=String(value).replace(' ','T');
 const date=new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(text)?text:text+'Z');
 return Number.isFinite(date.getTime())?date.toISOString():'';
}
const initial=(refs:ProfileReferences)=>({...queueDefaults,name:'',description:'',packageType:'prepaid',enabled:true,downloadValue:'',downloadUnitId:String(refs.speedUnits.find(u=>u.code==='Mbps')?.id||''),uploadValue:'',uploadUnitId:String(refs.speedUnits.find(u=>u.code==='Mbps')?.id||''),unlimited:true,quotaValue:'',quotaUnitId:String(refs.dataUnits.find(u=>u.code==='GB')?.id||''),sessions:'1',exhaustionAction:'stop',reducedDownloadValue:'',reducedDownloadUnitId:String(refs.speedUnits.find(u=>u.code==='Mbps')?.id||''),reducedUploadValue:'',reducedUploadUnitId:String(refs.speedUnits.find(u=>u.code==='Mbps')?.id||''),expiryMode:'duration',startsAt:'creation',duration:'30',unitId:String(refs.timeUnits.find(u=>u.code==='day')?.id||''),expiryDay:'1',expiryTime:'00:00',graceDays:'0',renewalPolicy:'reset',price:'0',currencyId:String(refs.settings.default_currency_id||''),isGift:false,offerEnabled:false,offerPrice:'',offerEndsAt:'',dailyPackageId:'',mikrotikGroup:'',framedPool:''});
function existing(refs:ProfileReferences,row:any){const form=initial(refs);if(!row)return form;const speed=(value:any,id:any)=>String(Number(value)/Number(refs.speedUnits.find(unit=>Number(unit.id)===Number(id))?.bps_factor||1000000));const queue=readProfileQueue(row.queue_settings);
const amount=(value:number|undefined,id:any)=>value==null?'':speed(value,id);
const instant=storedOfferInstant(row.offer_ends_at);
return {...form,burstEnabled:Boolean(queue?.burst),
 burstDownload:amount(queue?.burst?.burstDownload,row.download_unit_id),burstUpload:amount(queue?.burst?.burstUpload,row.upload_unit_id),
 thresholdDownload:amount(queue?.burst?.thresholdDownload,row.download_unit_id),thresholdUpload:amount(queue?.burst?.thresholdUpload,row.upload_unit_id),
 secondsDownload:String(queue?.burst?.secondsDownload??10),secondsUpload:String(queue?.burst?.secondsUpload??10),
 priority:String(queue?.priority??''),minimumEnabled:queue?.minimumDownload!=null,
 minimumDownload:amount(queue?.minimumDownload,row.download_unit_id),minimumUpload:amount(queue?.minimumUpload,row.upload_unit_id),
 name:row.name,description:row.description||'',packageType:row.package_type,enabled:Boolean(row.is_enabled),downloadValue:speed(row.download_bps,row.download_unit_id),uploadValue:speed(row.upload_bps,row.upload_unit_id),downloadUnitId:String(row.download_unit_id||form.downloadUnitId),uploadUnitId:String(row.upload_unit_id||form.uploadUnitId),unlimited:row.quota_bytes===null,quotaValue:row.quota_bytes===null?'':String(Number(row.quota_bytes)/Number(refs.dataUnits.find(unit=>Number(unit.id)===Number(row.quota_unit_id))?.bytes_factor||1000000000)),quotaUnitId:String(row.quota_unit_id||form.quotaUnitId),sessions:String(row.simultaneous_sessions),exhaustionAction:row.quota_exhaustion_action||'stop',reducedDownloadValue:row.reduced_download_bps?speed(row.reduced_download_bps,row.reduced_download_unit_id):'',reducedUploadValue:row.reduced_upload_bps?speed(row.reduced_upload_bps,row.reduced_upload_unit_id):'',reducedDownloadUnitId:String(row.reduced_download_unit_id||form.reducedDownloadUnitId),reducedUploadUnitId:String(row.reduced_upload_unit_id||form.reducedUploadUnitId),expiryMode:row.validity_mode==='calendar_monthly'?'calendar_monthly':row.validity_mode==='fixed_day'?'fixed_day':'duration',startsAt:row.starts_at||'creation',duration:String(row.duration_value||30),unitId:String(row.duration_unit_id||form.unitId),expiryDay:String(row.expiry_day||1),expiryTime:String(row.expiry_time||'00:00:00').slice(0,5),graceDays:String(row.grace_days||0),renewalPolicy:row.quota_renewal_policy||'reset',price:String(row.base_price),currencyId:String(row.currency_id||form.currencyId),isGift:Boolean(row.is_gift),offerEnabled:row.offer_price!==null,offerPrice:String(row.offer_price||''),offerEndsAt:instant?zoneDateTime(new Date(instant),(refs.settings.timezone||'Asia/Damascus')):'',dailyPackageId:String(row.daily_package_id||''),mikrotikGroup:row.mikrotik_group||'',framedPool:row.framed_pool||''};}
type Form=ReturnType<typeof initial>;
function StatusSwitch({checked,onChange,label,description,disabled=false}:{checked:boolean;onChange:(value:boolean)=>void;label:string;description:string;disabled?:boolean}){
 const Mark=checked?Check:X;
 return <div className={`flex flex-wrap items-center justify-between gap-4 rounded-[18px] border p-4 transition-colors duration-300 ${checked?'border-emerald-500/35 bg-emerald-50/70 dark:border-emerald-400/25 dark:bg-emerald-400/[.07]':'border-red-500/30 bg-red-50/70 dark:border-red-400/25 dark:bg-red-400/[.06]'}`} dir="rtl">
  <div><p className={`text-sm font-bold ${checked?'text-emerald-700 dark:text-emerald-300':'text-red-700 dark:text-red-300'}`}>{label} · {checked?'مفعّل':'متوقف'}</p><p className="mt-1 text-[11px] text-slate-500">{description}</p></div>
  <button type="button" role="switch" aria-checked={checked} aria-label={`${label}: ${checked?'مفعّل':'متوقف'}`} disabled={disabled} onClick={()=>onChange(!checked)} className={`flex h-10 w-[72px] shrink-0 items-center rounded-full p-1 shadow-inner transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${checked?'justify-end bg-emerald-500 focus-visible:ring-emerald-500':'justify-start bg-red-500 focus-visible:ring-red-500'}`} dir="ltr"><span className="grid h-8 w-8 place-items-center rounded-full bg-white text-slate-700 shadow-md transition-transform duration-300"><Mark className={`h-4 w-4 ${checked?'text-emerald-600':'text-red-600'}`}/></span></button>
 </div>;
}
// Preview uses the network zone and calendar arithmetic; it is not subscription activation.
function preview(form:Form,refs:ProfileReferences,clock24h:boolean=true){try{const zone=refs.settings.timezone||'Asia/Damascus',now=new Date(),unit=refs.timeUnits.find(u=>String(u.id)===form.unitId);const parts=(date:Date)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric',hourCycle:'h23'}).formatToParts(date).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));const local=parts(now);const utc=(p:any)=>Date.UTC(p.year,p.month-1,p.day,p.hour||0,p.minute||0,p.second||0);const resolve=(p:any)=>{let date=new Date(utc(p));for(let i=0;i<5;i++){const offset=utc(p)-utc(parts(date));if(!offset)return date;date=new Date(date.getTime()+offset);}throw new Error('ZONE');};let end:Date;if(form.packageType==='daily')end=new Date(now.getTime()+86400000);else if(form.expiryMode==='calendar_monthly'){let year=local.year,month=local.month+1;if(month===13){month=1;year++;}end=resolve({year,month,day:1,hour:0,minute:0,second:0});}else if(form.expiryMode==='fixed_day'){const day=Number(form.expiryDay);if(!Number.isInteger(day)||day<1||day>31)return 'حدد يومًا من 1 إلى 31';let year=local.year,month=local.month;const [hour,minute]=form.expiryTime.split(':').map(Number);if(!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)return 'حدد ساعة ودقيقة صحيحتين';const candidate=()=>resolve({year,month,day:Math.min(day,new Date(Date.UTC(year,month,0)).getUTCDate()),hour,minute});end=candidate();if(end<=now){month++;if(month===13){month=1;year++;}end=candidate();}}else{const n=Number(form.duration);if(!Number.isInteger(n)||n<1||!unit)return 'أكمل مدة الصلاحية';if(unit.calculation_kind==='calendar'){const month=new Date(Date.UTC(local.year,local.month-1+n,1)),day=Math.min(local.day,new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate());end=resolve({...local,year:month.getUTCFullYear(),month:month.getUTCMonth()+1,day});}else end=new Date(now.getTime()+n*Number(unit.seconds_per_unit)*1000);}return new Intl.DateTimeFormat('ar',{timeZone:zone,dateStyle:'medium',timeStyle:'short',hour12:!clock24h}).format(end);}catch{return 'تعذر حساب المعاينة لهذه القيم.';}}
const fieldSteps:Partial<Record<keyof Form,number>>={
 name:0,description:0,packageType:0,enabled:0,
 expiryMode:2,startsAt:2,duration:2,unitId:2,expiryDay:2,expiryTime:2,graceDays:2,price:2,currencyId:2,
 offerPrice:3,offerEndsAt:3,dailyPackageId:3,mikrotikGroup:3,framedPool:3,
};

export default function NetworkProfileForm({references:refs,profiles,busy,errors,onSave,record,copyFrom,checkName}:{record?:any;copyFrom?:any;checkName:(name:string,id?:number)=>Promise<boolean>;references:ProfileReferences;profiles:{id:number;name:string;package_type?:string;is_enabled:number}[];busy:boolean;errors:Record<string,string>;onSave:(form:Form)=>Promise<boolean>}){
 const clock24h=useClock24h();
 const source=record??copyFrom;
 const zone=refs.settings.timezone||'Asia/Damascus';
 const [form,setForm]=useState(()=>{
  const values=existing(refs,source);
  return copyFrom?{...values,name:'',offerEnabled:values.offerEnabled&&Date.parse(storedOfferInstant(copyFrom.offer_ends_at))>Date.now()}:values;
 });
 const [advancedEnabled,setAdvancedEnabled]=useState(()=>Boolean(source&&(source.is_gift||(source.offer_price!=null&&(!copyFrom||Date.parse(storedOfferInstant(source.offer_ends_at))>Date.now()))||source.daily_package_id||source.mikrotik_group||source.framed_pool)));
 const [review,setReview]=useState(false),[step,setStep]=useState(0),[validating,setValidating]=useState(false);
 const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({});
 const [focusKey,setFocusKey]=useState<keyof Form|null>(null);
 const [ratePreview,setRatePreview]=useState('');
 const [copied,setCopied]=useState(false);
 const formRef=useRef<HTMLFormElement>(null),nameCheck=useRef(0);
 useEffect(()=>()=>{nameCheck.current++;},[]);
 const free=form.packageType==='free',daily=form.packageType==='daily';

 function showErrors(next:Record<string,string>){
  const key=Object.keys(next)[0] as keyof Form|undefined;
  if(!key)return;
  setFieldErrors(current=>({...current,...next}));
  const target=fieldSteps[key]??1;
  if(target===3)setAdvancedEnabled(true);
  setStep(target);
  setFocusKey(key);
 }
 useEffect(()=>{if(Object.keys(errors).length)showErrors(errors);},[errors]);
 useEffect(()=>{
  if(!focusKey)return;
  formRef.current?.querySelector<HTMLElement>(`[data-profile-field="${focusKey}"] :is(input,button,textarea)`)?.focus();
  setFocusKey(null);
 },[focusKey,step]);
 const set=(key:keyof Form,value:any)=>{
  if(key==='name')nameCheck.current++;
  setForm(current=>({...current,[key]:value}));
  setFieldErrors(current=>({...current,[key]:''}));
 };
 async function validateName(name:string,focus=false){
  const cleaned=name.trim();
  if(!cleaned||cleaned===record?.name)return true;
  const sequence=++nameCheck.current;
  let message='';
  try{if(!await checkName(cleaned,record?.id))message='اسم البروفايل مستخدم في هذه الشبكة.';}
  catch{message='تعذر التحقق من الاسم. أعد المحاولة.';}
  if(sequence!==nameCheck.current)return false;
  if(message&&focus)showErrors({name:message});
  else setFieldErrors(current=>({...current,name:message}));
  return !message;
 }
 function submission(){
  return {...form,isGift:advancedEnabled&&form.isGift,offerEnabled:advancedEnabled&&form.offerEnabled,
   offerPrice:advancedEnabled?form.offerPrice:'',
   offerEndsAt:advancedEnabled&&form.offerEndsAt?offerInstant(form.offerEndsAt,zone,storedOfferInstant(source?.offer_ends_at)):'',
   dailyPackageId:advancedEnabled?form.dailyPackageId:'',mikrotikGroup:advancedEnabled?form.mikrotikGroup:'',framedPool:advancedEnabled?form.framedPool:''};
 }
 async function openReview(){
  if(step<2||validating)return;
  if(!formRef.current?.reportValidity())return;
  setValidating(true);
  try{
   const definition=normalizeProfile(submission(),refs);
   if(!await validateName(form.name,true))return;
   setRatePreview(profileRateLimit(definition.policy.download_bps,definition.policy.upload_bps,readProfileQueue(definition.policy.queue_settings)));
   setCopied(false);
   setReview(true);
  }catch(error){
   showErrors((error as {fields?:Record<string,string>}).fields??{name:'تعذر التحقق من القيم.'});
  }finally{setValidating(false);}
 }
 const field=(key:keyof Form,label:string,type='text',required=false)=><div className="min-w-0" data-profile-field={key}>
  <label className="block text-xs font-semibold">{label}{type==='datetime-local'||type==='time'?
   <ProjectDateTimeInput mode={type==='time'?'time':'datetime'} timeZone={zone} disabled={busy||validating} required={required} value={String(form[key])} invalid={Boolean(fieldErrors[key])} onChange={value=>set(key,value)}/>:
   <ProjectInput className="mt-2" disabled={busy||validating} type={type} required={required} step={type==='number'?'any':undefined} min={type==='number'?0:undefined} maxLength={key==='description'?5000:150} value={String(form[key])} aria-invalid={Boolean(fieldErrors[key])} onBlur={key==='name'?event=>void validateName(event.currentTarget.value):undefined} onChange={event=>set(key,event.target.value)}/>}
  </label>{fieldErrors[key]&&<p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-300">{fieldErrors[key]}</p>}
 </div>;
 const dropdown=(key:keyof Form,label:string,options:{value:string;label:string}[],Icon=Settings)=><div className="min-w-0 text-xs font-semibold" data-profile-field={key}>
  {label}<ProjectDropdown disabled={busy||validating} searchable icon={Icon} className="mt-2" value={String(form[key])} onChange={value=>set(key,value)} options={options}/>
  {fieldErrors[key]&&<p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-300">{fieldErrors[key]}</p>}
 </div>;
 const options=(rows:ProfileReference[])=>rows.filter(u=>u.is_enabled).map(u=>({value:String(u.id),label:`${u.name_ar} (${u.code})`}));const amount=(value:keyof Form,unit:keyof Form,label:string,rows:ProfileReference[],Icon=Gauge)=><div className="min-w-0"><div className="mb-2 flex items-center gap-2"><ProjectCardIcon icon={Icon}/><span className="text-xs font-semibold">{label}</span></div><div className="grid gap-2 sm:grid-cols-2">{field(value,'القيمة','number',true)}{dropdown(unit,'الوحدة',options(rows),Icon)}</div></div>;
 const speedUnit=(direction:'download'|'upload')=>refs.speedUnits.find(unit=>String(unit.id)===form[direction+'UnitId' as 'downloadUnitId'|'uploadUnitId'])?.code??'';
 const directions=[{title:'التنزيل',suffix:'Download',unit:speedUnit('download')},{title:'الرفع',suffix:'Upload',unit:speedUnit('upload')}] as const;
 const rateTitle=(label:string,unit:string)=>unit?`${label} (${unit})`:label;
 const shownValues=(values:Form,advanced:boolean)=>{
  const unit=(id:string,rows:ProfileReference[])=>rows.find(row=>String(row.id)===id)?.code??'';
  const withUnit=(value:string,id:string,rows:ProfileReference[])=>[value,unit(id,rows)].filter(Boolean).join(' ');
  const yesNo=(value:boolean)=>value?'نعم':'لا';
  const down=(value:string)=>withUnit(value,values.downloadUnitId,refs.speedUnits);
  const up=(value:string)=>withUnit(value,values.uploadUnitId,refs.speedUnits);
  return {
   'الاسم':values.name,'الوصف':values.description,
   'النوع':({free:'مجاني',daily:'يومي',addon:'إضافة',prepaid:'أساسي مسبق الدفع'} as Record<string,string>)[values.packageType],
   'حالة التفعيل':values.enabled?'مفعّل':'موقوف',
   'سرعة التنزيل':down(values.downloadValue),'سرعة الرفع':up(values.uploadValue),
   'عدد الجلسات':values.sessions,
   'حصة البيانات':values.unlimited?'غير محدودة':withUnit(values.quotaValue,values.quotaUnitId,refs.dataUnits),
   'عند نفاد الحصة':values.unlimited?'':values.exhaustionAction==='stop'?'إيقاف الخدمة':`تخفيض السرعة إلى ${withUnit(values.reducedDownloadValue,values.reducedDownloadUnitId,refs.speedUnits)} تنزيل و${withUnit(values.reducedUploadValue,values.reducedUploadUnitId,refs.speedUnits)} رفع`,
   'ترحيل الحصة المتبقية':values.unlimited?'':yesNo(values.renewalPolicy==='carry_over'),
   'الصلاحية':values.packageType==='daily'?'24 ساعة من التفعيل':values.expiryMode==='calendar_monthly'?'الشهر التقويمي':values.expiryMode==='fixed_day'?`يوم ${values.expiryDay} الساعة ${values.expiryTime}`:withUnit(values.duration,values.unitId,refs.timeUnits),
   'بدء الصلاحية':values.packageType==='daily'||values.expiryMode==='calendar_monthly'?'':values.startsAt==='activation'?'التفعيل اليدوي':values.startsAt==='first_connection'?'أول اتصال ناجح':'إنشاء الخط',
   'مهلة السماح':String(refs.settings.grace_policy==='global'?refs.settings.global_grace_days:values.graceDays),
   'السعر':values.packageType==='free'?'مجاني':withUnit(values.price,values.currencyId,refs.currencies),
   'الهدية':yesNo(advanced&&values.packageType!=='free'&&values.isGift),
   'العرض':advanced&&values.packageType!=='free'&&values.offerEnabled?`${values.offerPrice} · ${formatLocalDateTime(values.offerEndsAt,clock24h)}`:'',
   'البروفايل اليومي المرتبط':advanced&&values.packageType==='prepaid'?profiles.find(profile=>String(profile.id)===values.dailyPackageId)?.name??'':'',
   'PPP Profile':advanced?values.mikrotikGroup:'','IP Pool':advanced?values.framedPool:'',
   'سرعة الزيادة':values.burstEnabled?`${down(values.burstDownload)} تنزيل و${up(values.burstUpload)} رفع`:'',
   'عتبة السماح بالزيادة':values.burstEnabled?`${down(values.thresholdDownload)} تنزيل و${up(values.thresholdUpload)} رفع`:'',
   'مدة قياس المتوسط':values.burstEnabled?`${values.secondsDownload} ث تنزيل و${values.secondsUpload} ث رفع`:'',
   'أولوية الطابور':values.priority,
   'الحد الأدنى للسرعة':values.minimumEnabled?`${down(values.minimumDownload)} تنزيل و${up(values.minimumUpload)} رفع`:'',
  };
 };
 const currentValues=shownValues(form,advancedEnabled);
 const previousValues=record?shownValues(existing(refs,record),true):null;
 const changes=previousValues?(Object.keys(currentValues) as (keyof typeof currentValues)[]).filter(key=>currentValues[key]!==previousValues[key]):[];
return <form ref={formRef} noValidate className="space-y-4" onKeyDown={e=>{const target=e.target as HTMLInputElement;if(e.key!=='Enter'||target.tagName!=='INPUT'||target.type==='checkbox')return;e.preventDefault();if(!target.reportValidity())return;const fields=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input:not([disabled]),button:not([disabled])')).filter(el=>el.offsetParent!==null);fields[fields.indexOf(target)+1]?.focus();}} onSubmit={event=>{event.preventDefault();void openReview();}}>
<div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="خطوات إنشاء البروفايل">{[{label:'بيانات البروفايل',icon:Gauge},{label:'السرعة والاستهلاك',icon:Database},{label:'الصلاحية والسعر',icon:Coins},{label:'الخيارات المتقدمة',icon:Settings}].map(({label,icon:Icon},index)=>{const active=step===index,complete=index<step;return <button key={label} type="button" disabled={busy||validating||index>step} onClick={()=>index<step&&setStep(index)} aria-current={active?'step':undefined} className={`flex min-h-[58px] min-w-0 items-center gap-2.5 rounded-[16px] border px-3 py-3 text-right text-xs font-semibold transition-all duration-200 disabled:cursor-not-allowed ${active?'border-[#8bb9f0] bg-[#e9f2ff] text-[#0758e9] shadow-[0_4px_14px_rgba(20,121,255,.10)] dark:border-[#4c8dff] dark:bg-white/[.07] dark:text-[#d8d2dc]':complete?'border-emerald-500/35 bg-emerald-50/70 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/[.07] dark:text-emerald-300':'border-[#d7e3ef] bg-white/70 text-slate-500 dark:border-white/[.10] dark:bg-white/[.025] dark:text-slate-400'}`}><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${active?'bg-[#0758e9]/10 text-[#0758e9] dark:bg-white/[.10] dark:text-[#8ab5ff]':complete?'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300':'bg-slate-100 text-slate-500 dark:bg-white/[.06] dark:text-slate-400'}`}><Icon className="h-[18px] w-[18px]"/></span><span className="min-w-0 flex-1 leading-5">{label}</span><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-black/[.045] text-[10px] tabular-nums dark:bg-white/[.08]">{index+1}</span></button>;})}</div>
{step===0&&<ProjectInfoCard><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Gauge}/><h3 className="font-semibold">بيانات البروفايل</h3></div><div className="grid gap-4 sm:grid-cols-2">{field('name','اسم البروفايل','text',true)}{dropdown('packageType','نوع البروفايل',[{value:'prepaid',label:'أساسي مسبق الدفع'},{value:'daily',label:'يومي'},{value:'addon',label:'إضافة'},{value:'free',label:'مجاني — خارج الحسابات المالية'}],Gauge)}{field('description','الوصف')}<div className="sm:col-span-2"><StatusSwitch checked={form.enabled} disabled={busy||validating} onChange={value=>set('enabled',value)} label="حالة البروفايل" description="عند الإيقاف لن يُتاح هذا البروفايل للاستخدام الجديد."/></div></div></ProjectInfoCard>}
{step===1&&<ProjectInfoCard><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Database} tone="connections"/><div><h3 className="font-semibold">السرعة والاستهلاك</h3><p className="mt-1 text-xs text-slate-500">اضبط سرعة الرفع والتنزيل وحدود الاستخدام.</p></div></div><div className="space-y-4"><section className="rounded-[20px] border border-[#cbd9e8] bg-[#f7faff] p-4 dark:border-white/[.10] dark:bg-white/[.025]"><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Gauge}/><div><h4 className="text-sm font-semibold">سرعة الاتصال</h4><p className="mt-1 text-[11px] text-slate-500">تظهر السرعتان معًا لتسهيل المراجعة.</p></div></div><div className="grid gap-4 md:grid-cols-2">{amount('downloadValue','downloadUnitId','سرعة التنزيل',refs.speedUnits,Download)}{amount('uploadValue','uploadUnitId','سرعة الرفع',refs.speedUnits,Upload)}</div></section>
<section className="space-y-4 rounded-[20px] border border-slate-200 p-4 dark:border-white/10">
 <h4 className="flex items-center gap-2 text-sm font-semibold"><ProjectCardIcon icon={Settings}/>إعدادات السرعة المتقدمة</h4>
 <label className="flex items-center gap-2 text-sm"><ProjectCheckbox checked={form.burstEnabled} disabled={busy||validating} onChange={event=>set('burstEnabled',event.target.checked)}/>زيادة مؤقتة للسرعة (Burst)</label>
 {form.burstEnabled&&<div className="grid items-start gap-4 sm:grid-cols-2">{directions.map(({title,suffix,unit})=><div key={suffix} className="min-w-0 space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-white/[.04]">
  <h5 className="text-sm font-semibold">{title}</h5>
  {field(`burst${suffix}`,rateTitle('السرعة القصوى أثناء الزيادة',unit),'number',true)}
  {field(`threshold${suffix}`,rateTitle('عتبة السماح بالزيادة',unit),'number',true)}
  {field(`seconds${suffix}`,'مدة قياس متوسط الاستخدام (ثوانٍ)','number',true)}
 </div>)}<p className="text-xs text-slate-500 sm:col-span-2">يسمح MikroTik بالزيادة عندما ينخفض متوسط الاستخدام عن العتبة خلال مدة القياس.</p></div>}
 {dropdown('priority','أولوية الطابور',[{value:'',label:'افتراضية'},...Array.from({length:8},(_,index)=>({value:String(index+1),label:index===0?'1 · الأعلى':index===7?'8 · الأدنى':String(index+1)}))])}
 <label className="flex items-center gap-2 text-sm"><ProjectCheckbox checked={form.minimumEnabled} disabled={busy||validating} onChange={event=>set('minimumEnabled',event.target.checked)}/>تحديد الحد الأدنى للسرعة</label>
 {form.minimumEnabled&&<div className="grid gap-4 sm:grid-cols-2">{directions.map(({title,suffix,unit})=><div key={suffix}>{field(`minimum${suffix}`,rateTitle('الحد الأدنى لسرعة '+title,unit),'number',true)}</div>)}</div>}
</section>
<div className="grid gap-4 sm:grid-cols-2"><div className="rounded-[18px] border border-slate-200 bg-white p-3 dark:border-white/[.10] dark:bg-white/[.025]">{field('sessions','عدد الاتصالات المتزامنة','number',true)}</div><label className="flex min-h-[76px] cursor-pointer items-center gap-3 rounded-[18px] border border-slate-200 bg-white px-4 text-xs font-semibold dark:border-white/[.10] dark:bg-white/[.025]"><ProjectCheckbox checked={form.unlimited} disabled={busy||validating} onChange={e=>set('unlimited',e.target.checked)}/><span><span className="block">بيانات غير محدودة</span><span className="mt-1 block text-[11px] font-normal text-slate-500">بدون حد لحجم الاستهلاك</span></span></label></div>{!form.unlimited&&<section className="rounded-[20px] border border-[#cbd9e8] bg-[#f7faff] p-4 dark:border-white/[.10] dark:bg-white/[.025]"><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Database}/><div><h4 className="text-sm font-semibold">حدود الاستهلاك</h4><p className="mt-1 text-[11px] text-slate-500">حدد الإجراء عند نفاد الحصة وما يحدث عند التجديد.</p></div></div><div className="grid gap-3 md:grid-cols-2">
<div className="rounded-[18px] border border-sky-200/70 bg-sky-50/60 p-4 dark:border-sky-400/15 dark:bg-sky-400/[.05]"><div className="mb-3 flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-300"><Database className="h-4 w-4"/></span><span className="text-xs font-bold">حجم الحصة</span></div>{amount('quotaValue','quotaUnitId','حجم البيانات',refs.dataUnits,Database)}</div>
<div className="rounded-[18px] border border-amber-200/70 bg-amber-50/60 p-4 dark:border-amber-400/15 dark:bg-amber-400/[.05]"><div className="mb-3 flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-300"><Settings className="h-4 w-4"/></span><span className="text-xs font-bold">إجراء نفاد الحصة</span></div>{dropdown('exhaustionAction','عند نفاد البيانات',[{value:'stop',label:'إيقاف الخدمة'},{value:'reduce_speed',label:'تخفيض السرعة'}])}</div>
{form.exhaustionAction==='reduce_speed'&&<div className="md:col-span-2 rounded-[18px] border border-violet-200/70 bg-violet-50/50 p-4 dark:border-violet-400/15 dark:bg-violet-400/[.04]"><div className="mb-3 flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-300"><Gauge className="h-4 w-4"/></span><span className="text-xs font-bold">السرعة بعد نفاد الحصة</span></div><div className="grid gap-4 sm:grid-cols-2">{amount('reducedDownloadValue','reducedDownloadUnitId','سرعة التنزيل المخفضة',refs.speedUnits,Download)}{amount('reducedUploadValue','reducedUploadUnitId','سرعة الرفع المخفضة',refs.speedUnits,Upload)}</div></div>}
<div className="rounded-[18px] border border-emerald-200/70 bg-emerald-50/50 p-4 dark:border-emerald-400/15 dark:bg-emerald-400/[.04]"><div className="mb-3 flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"><Clock className="h-4 w-4"/></span><span className="text-xs font-bold">عند تجديد الباقة</span></div>{dropdown('renewalPolicy','حجم البيانات المتبقي عند التجديد',[{value:'reset',label:'تصفير المتبقي'},{value:'carry_over',label:'ترحيل المتبقي'}])}</div>
</div></section>}</div><p className="mt-4 text-xs text-slate-500">Mbps = مليون بت/ثانية، وGB = مليار بايت. الوحدات من مراجع الشبكة.</p></ProjectInfoCard>}
{step===2&&<><ProjectInfoCard><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Clock} tone="memory"/><h3 className="font-semibold">الصلاحية والسعر</h3></div><div className="grid gap-4 sm:grid-cols-2">{daily?<p className="text-sm">البروفايل اليومي: 24 ساعة من التفعيل.</p>:<>{dropdown('expiryMode','طريقة الانتهاء',[{value:'duration',label:'مدة زمنية'},{value:'fixed_day',label:'يوم موحد شهريًا'},{value:'calendar_monthly',label:'الشهر التقويمي'}],Clock)}{form.expiryMode!=='calendar_monthly'&&dropdown('startsAt','بدء احتساب الصلاحية',[{value:'creation',label:'عند إنشاء الخط'},{value:'activation',label:'عند التفعيل اليدوي'},{value:'first_connection',label:'عند أول اتصال ناجح'}],Clock)}{form.expiryMode==='calendar_monthly'&&<p className="rounded-xl border border-sky-200/70 bg-sky-50/70 p-3 text-xs leading-5 text-slate-600 dark:border-white/10 dark:bg-white/[.035] dark:text-slate-300">يبدأ الاشتراك عند إنشاء الخط، وتنتهي صلاحيته عند بداية الشهر التقويمي التالي.</p>}{form.expiryMode==='fixed_day'?<>{field('expiryDay','يوم الانتهاء (1–31)','number',true)}{field('expiryTime','وقت الانتهاء (ساعة ودقيقة)','time',true)}</>:form.expiryMode==='calendar_monthly'?<p className="rounded-xl border border-sky-200/70 bg-sky-50/70 p-3 text-xs leading-5 text-slate-600 dark:border-white/10 dark:bg-white/[.035] dark:text-slate-300">تنتهي الصلاحية عند بداية الشهر التقويمي التالي وفق توقيت الشبكة.</p>:<>{field('duration','مدة الصلاحية','number',true)}{dropdown('unitId','وحدة الزمن',options(refs.timeUnits),Clock)}</>}</>}{!free&&<>{field('price','السعر','number',true)}{dropdown('currencyId','العملة',options(refs.currencies),Coins)}</>}{refs.settings.grace_policy==='global'?<p className="text-xs text-slate-500">مهلة السماح من إعداد الشبكة: {refs.settings.global_grace_days} يومًا.</p>:field('graceDays','مهلة السماح بالأيام','number',true)}</div><section className="mt-4 overflow-hidden rounded-[20px] border border-sky-200/80 bg-gradient-to-br from-sky-50 via-white to-indigo-50 p-4 shadow-sm dark:border-sky-400/20 dark:from-sky-400/[.08] dark:via-white/[.02] dark:to-indigo-400/[.06]"><div className="flex min-w-0 items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-300"><CalendarClock className="h-5 w-5"/></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-bold text-slate-600 dark:text-slate-300">تاريخ الانتهاء المتوقع</p><span className="rounded-full bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-700 dark:text-sky-300">{daily?'24 ساعة من التفعيل':form.expiryMode==='calendar_monthly'?'من إنشاء الخط':form.startsAt==='first_connection'?'من أول اتصال الآن':form.startsAt==='activation'?'من التفعيل الآن':'من إنشاء الخط الآن'}</span></div><p className="mt-2 break-words text-xl font-extrabold leading-8 tracking-tight text-sky-700 dark:text-sky-300 sm:text-2xl">{preview(form,refs,clock24h)}</p><p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500"><Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-300"/>حسب توقيت <bdi dir="ltr">{refs.settings.timezone}</bdi></p></div></div><div className="mt-4 flex items-start gap-2 rounded-xl border border-sky-200/60 bg-white/70 px-3 py-2.5 text-xs leading-5 text-slate-600 dark:border-white/[.06] dark:bg-white/[.035] dark:text-slate-300"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500"/><p>{form.expiryMode==='calendar_monthly'?'تنتهي هذه الصلاحية عند بداية الشهر التقويمي التالي.':form.expiryMode==='fixed_day'?'ينتهي الموعد في اليوم والوقت المحددين، ويُستخدم آخر يوم في الشهر إذا لم يوجد اليوم المحدد.':'تُحسب الصلاحية بحسب المدة ووحدة الزمن المحددتين.'}</p></div></section>{free&&<p className="mt-3 text-sm text-emerald-600">مجاني؛ لا يدخل في الفواتير أو الإيرادات أو المستحقات.</p>}</ProjectInfoCard></>}{step===3&&<ProjectInfoCard><div className="mb-4 flex items-center gap-3"><ProjectCardIcon icon={Settings} tone="memory"/><div><h3 className="font-semibold">الخيارات المتقدمة</h3><p className="mt-1 text-xs text-slate-500">اختيارية؛ فعّلها فقط عند استخدام خصائص العروض أو ربط الراوتر.</p></div></div><StatusSwitch checked={advancedEnabled} disabled={busy||validating} onChange={setAdvancedEnabled} label="الخيارات المتقدمة" description={advancedEnabled?"سيتم حفظ القيم التي تختارها أدناه.":"لن يتم تطبيق أي عرض أو ربط إضافي."}/>{advancedEnabled?<div className="mt-5 space-y-5"><section className="rounded-[20px] border border-slate-200 p-4 dark:border-white/[.10]"><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Coins}/><h4 className="text-sm font-semibold">العروض والهدايا</h4></div><div className="grid gap-4 sm:grid-cols-2">{!free&&<><label className="flex min-h-12 items-center gap-2 rounded-[14px] border border-slate-200 px-3 text-xs dark:border-white/[.10]"><ProjectCheckbox checked={form.isGift} disabled={busy||validating} onChange={e=>set('isGift',e.target.checked)}/>هدية</label><label className="flex min-h-12 items-center gap-2 rounded-[14px] border border-slate-200 px-3 text-xs dark:border-white/[.10]"><ProjectCheckbox checked={form.offerEnabled} disabled={busy||validating} onChange={e=>set('offerEnabled',e.target.checked)}/>عرض بسعر مخفض</label>{form.offerEnabled&&<>{field('offerPrice','سعر العرض','number',true)}{field('offerEndsAt','نهاية العرض · '+zone,'datetime-local',true)}</>}</>}</div></section>{form.packageType==='prepaid'&&<section className="rounded-[20px] border border-slate-200 p-4 dark:border-white/[.10]"><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Gauge}/><h4 className="text-sm font-semibold">الباقة المرتبطة</h4></div>{dropdown('dailyPackageId','بروفايل يومي اختياري',[{value:'',label:'بدون ربط'},...profiles.filter(p=>p.package_type==='daily'&&p.is_enabled).map(p=>({value:String(p.id),label:p.name}))])}</section>}<section className="rounded-[20px] border border-slate-200 p-4 dark:border-white/[.10]"><div className="mb-4 flex items-center gap-2"><ProjectCardIcon icon={Settings}/><h4 className="text-sm font-semibold">إعدادات الراوتر</h4></div><div className="grid gap-4 sm:grid-cols-2">{field('mikrotikGroup','اسم PPP Profile على الراوتر')}{field('framedPool','اسم IP Pool على الراوتر')}</div></section></div>:<div className="mt-5 rounded-[16px] border border-dashed border-red-400/50 p-4 text-xs leading-6 text-slate-500">فعّل المفتاح لإظهار إعدادات العرض والهدية وربط الباقة والراوتر.</div>}</ProjectInfoCard>}
<div className="flex flex-wrap items-center justify-between gap-3"><ProjectButton variant="secondary" type="button" disabled={busy||validating||step===0} onClick={()=>setStep(value=>Math.max(0,value-1))}>السابق</ProjectButton>{step<2?<ProjectButton type="button" disabled={busy||validating} onClick={()=>{if(formRef.current?.reportValidity())setStep(value=>Math.min(2,value+1));}}>التالي</ProjectButton>:step===2?<div className="flex flex-wrap items-center gap-2"><ProjectButton variant="secondary" type="button" disabled={busy||validating} onClick={()=>setStep(3)}><Settings/>الخيارات المتقدمة</ProjectButton><ProjectButton type="submit" disabled={busy||validating}><Eye/>مراجعة قبل الحفظ</ProjectButton></div>:<ProjectButton type="submit" disabled={busy||validating}><Eye/>مراجعة قبل الحفظ</ProjectButton>}</div>
<ProjectDialog open={review} title="مراجعة البروفايل" onClose={()=>setReview(false)} footer={<ProjectButton disabled={busy||validating} onClick={async()=>{setReview(false);const success=await onSave(submission());if(success)setForm(initial(refs));}}><Save/>{busy?'جارٍ الحفظ…':'حفظ البروفايل'}</ProjectButton>}><div className="space-y-5 pb-2">
<div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-blue-200/70 bg-gradient-to-l from-blue-50 to-white p-4 dark:border-blue-400/15 dark:from-blue-400/[.08] dark:to-white/[.02]"><div className="flex min-w-0 items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-300"><Package className="h-5 w-5"/></span><div className="min-w-0"><h3 className="truncate text-base font-bold">{form.name||'بروفايل جديد'}</h3><p className="mt-1 text-xs text-slate-500">راجع تفاصيل الباقة قبل اعتماد الحفظ.</p></div></div><span className={`rounded-full px-3 py-1.5 text-xs font-bold ${form.enabled?'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300':'bg-red-100 text-red-700 dark:bg-red-400/10 dark:text-red-300'}`}>{form.enabled?'مفعّل':'موقوف'}</span></div>
<div className="grid items-start gap-4 sm:grid-cols-2">
<section className="min-w-0 rounded-[18px] border border-blue-200/70 bg-blue-50/40 p-4 dark:border-blue-400/15 dark:bg-blue-400/[.035]"><div className="mb-3 flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-300"><Package className="h-4 w-4"/></span><h4 className="text-sm font-bold">بيانات البروفايل</h4></div><p className="text-sm font-semibold">{form.packageType==='free'?'مجاني':form.packageType==='daily'?'يومي':form.packageType==='addon'?'إضافة':'أساسي مسبق الدفع'}</p>{form.description&&<p className="mt-2 break-words text-xs leading-5 text-slate-500">{form.description}</p>}</section>
<section className="rounded-[18px] border border-cyan-200/70 bg-cyan-50/40 p-4 dark:border-cyan-400/15 dark:bg-cyan-400/[.035]"><div className="mb-3 flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-300"><Gauge className="h-4 w-4"/></span><h4 className="text-sm font-bold">السرعة والاتصالات</h4></div><div className="grid grid-cols-2 gap-3"><div className="rounded-xl border border-white/80 bg-white/70 p-3 dark:border-white/[.06] dark:bg-white/[.035]"><div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-500"><Download className="h-3.5 w-3.5 text-blue-500"/>التنزيل</div><p className="text-sm font-bold">{form.downloadValue} {refs.speedUnits.find(u=>String(u.id)===form.downloadUnitId)?.code}</p></div><div className="rounded-xl border border-white/80 bg-white/70 p-3 dark:border-white/[.06] dark:bg-white/[.035]"><div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-500"><Upload className="h-3.5 w-3.5 text-violet-500"/>الرفع</div><p className="text-sm font-bold">{form.uploadValue} {refs.speedUnits.find(u=>String(u.id)===form.uploadUnitId)?.code}</p></div></div><p className="mt-3 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><Users className="h-4 w-4 text-cyan-600"/>الاتصالات المتزامنة: <b>{form.sessions}</b></p></section>
<section className="rounded-[18px] border border-indigo-200/70 bg-indigo-50/40 p-4 dark:border-indigo-400/15 dark:bg-indigo-400/[.035] sm:col-span-2"><div className="mb-3 flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"><Database className="h-4 w-4"/></span><h4 className="text-sm font-bold">حدود الاستهلاك</h4></div>{form.unlimited?<p className="text-sm font-semibold">بيانات غير محدودة</p>:<><p className="text-sm font-semibold">{form.quotaValue} {refs.dataUnits.find(u=>String(u.id)===form.quotaUnitId)?.code}</p><p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{form.exhaustionAction==='stop'?'إيقاف الخدمة عند نفاد الحصة':`خفض السرعة بعد النفاد: تنزيل ${form.reducedDownloadValue} ${refs.speedUnits.find(u=>String(u.id)===form.reducedDownloadUnitId)?.code} · رفع ${form.reducedUploadValue} ${refs.speedUnits.find(u=>String(u.id)===form.reducedUploadUnitId)?.code}`}</p><p className="mt-1 text-xs text-slate-500">التجديد: {form.renewalPolicy==='reset'?'تصفير المتبقي':'ترحيل المتبقي'}</p></>}</section>
<section className="rounded-[18px] border border-violet-200/70 bg-violet-50/40 p-4 dark:border-violet-400/15 dark:bg-violet-400/[.035] sm:col-span-2"><div className="mb-3 flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-300"><CalendarClock className="h-4 w-4"/></span><h4 className="text-sm font-bold">الصلاحية ومهلة السماح</h4></div><p className="text-sm">{daily?'24 ساعة من التفعيل':form.expiryMode==='calendar_monthly'?'حتى بداية الشهر التقويمي التالي':form.expiryMode==='fixed_day'?`الانتهاء يوم ${form.expiryDay} من الشهر عند الساعة ${formatLocalDateTime(form.expiryTime,clock24h,"time")}`:`${form.duration} ${refs.timeUnits.find(u=>String(u.id)===form.unitId)?.name_ar||'وحدة زمن'}`}</p>{!daily&&form.expiryMode!=='calendar_monthly'&&<p className="mt-2 text-xs text-slate-600 dark:text-slate-300">بداية الصلاحية: {form.startsAt==='first_connection'?'أول اتصال ناجح':form.startsAt==='activation'?'التفعيل اليدوي':'إنشاء الخط'}</p>}<p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{refs.settings.grace_policy==='global'? `مهلة الشبكة: ${refs.settings.global_grace_days} يوم`:`مهلة الباقة: ${form.graceDays} يوم`}</p><p className="mt-2 rounded-xl bg-white/70 px-3 py-2 text-xs text-violet-700 dark:bg-white/[.04] dark:text-violet-300">موعد الانتهاء المتوقع: {preview(form,refs,clock24h)} · {refs.settings.timezone}</p></section>
<section className="rounded-[18px] border border-amber-200/70 bg-amber-50/45 p-4 dark:border-amber-400/15 dark:bg-amber-400/[.035]"><div className="mb-3 flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-300"><Coins className="h-4 w-4"/></span><h4 className="text-sm font-bold">السعر والعروض</h4></div>{free?<p className="text-sm font-semibold">مجاني، خارج الحسابات المالية</p>:<><p className="text-sm font-bold">{form.price} {refs.currencies.find(u=>String(u.id)===form.currencyId)?.code||''}</p>{advancedEnabled&&form.isGift&&<p className="mt-2 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300"><Gift className="h-4 w-4"/>الباقة هدية</p>}{advancedEnabled&&form.offerEnabled&&<p className="mt-2 text-xs text-amber-700 dark:text-amber-300">سعر العرض: {form.offerPrice} · ينتهي: {formatLocalDateTime(form.offerEndsAt,clock24h)}</p>}</>}</section>
{advancedEnabled&&(form.dailyPackageId||form.mikrotikGroup||form.framedPool)&&<section className="rounded-[18px] border border-rose-200/70 bg-rose-50/40 p-4 dark:border-rose-400/15 dark:bg-rose-400/[.035]"><div className="mb-3 flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-300"><Router className="h-4 w-4"/></span><h4 className="text-sm font-bold">الربط وإعدادات الراوتر</h4></div>{form.dailyPackageId&&<p className="text-xs leading-5"><Package className="me-2 inline h-4 w-4 text-blue-500"/>الباقة اليومية: {profiles.find(p=>String(p.id)===form.dailyPackageId)?.name||'—'}</p>}{form.mikrotikGroup&&<p className="mt-2 break-words text-xs"><Router className="me-2 inline h-4 w-4 text-rose-500"/>PPP Profile: {form.mikrotikGroup}</p>}{form.framedPool&&<p className="mt-2 break-words text-xs"><Database className="me-2 inline h-4 w-4 text-cyan-600"/>IP Pool: {form.framedPool}</p>}</section>}
</div>
{record&&<section className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-white/10">
 <h4 className="font-semibold">التغييرات في الإصدار الجديد</h4>
 {changes.length?<ul className="space-y-1">{changes.map(key=><li key={key} className="break-words">{key} · من <bdi>{previousValues?.[key]||'—'}</bdi> إلى <bdi>{currentValues[key]||'—'}</bdi></li>)}</ul>:<p>القيم مطابقة للإصدار الحالي.</p>}
 <p className="text-xs text-slate-500">تستخدم الاشتراكات الحالية الإصدار المرتبط بها حتى تُنقل إلى إصدار آخر.</p>
</section>}
<section className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-white/10">
 <h4 className="font-semibold">القيمة المرسلة إلى MikroTik</h4>
 <p className="text-xs text-slate-500">ترتيب السرعات في الصيغة هو الرفع ثم التنزيل.</p>
 <div className="flex flex-wrap items-center gap-2"><code dir="ltr" className="break-all">{ratePreview}</code><ProjectButton type="button" variant="ghost" onClick={async()=>{try{await navigator.clipboard.writeText(ratePreview);setCopied(true);}catch{setCopied(false);}}}><Copy/>{copied?'نُسخت القيمة':'نسخ القيمة'}</ProjectButton></div>
</section><p className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-white/[.025]"><ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600"/>سيُحفظ إصدار مستقل بالوحدات والسياسة المختارة.</p></div></ProjectDialog></form>;}

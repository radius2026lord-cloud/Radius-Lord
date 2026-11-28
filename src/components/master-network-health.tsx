"use client";
import MasterNetworkIncidents from "@/components/master-network-incidents";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {Activity,ShieldCheck,Router,Database,Cable,Clock3,RefreshCw,ListFilter,ChevronDown,CheckCircle2,AlertTriangle,WifiOff,Layers,Eye,Server,Network} from "lucide-react";
import {useAuth} from "@/components/auth/auth-provider";
import {CollectionToolbar,CollectionState,useCollectionDisplay} from "@/components/ui/collection-display";
import {ProjectInfoCard,ProjectCardIcon,type InfoCardTone} from "@/components/ui/project-info-card";
import {ProjectFilterGroup} from "@/components/ui/project-filter-panel";
import ProjectDropdown from "@/components/ui/project-dropdown";
import ProjectButton from "@/components/ui/project-button";
import CircularProgress from "@/components/ui/circular-progress";
import FloatingNotice from "@/components/ui/floating-notice";
import {useClock24h} from "@/components/ui/project-clock-provider";

type Signal="ok"|"failed"|"unknown"|"stale"|"pending"|"not_applicable";
type Health="healthy"|"attention"|"disconnected"|"unknown"|"stale"|"pending";
type Device={id:number;name:string;state:Signal;checkedAt:string|null;lastSuccessAt:string|null;code:string|null};
type Item={nasCount:number|null;nasInventory:Array<{id:number;name:string;enabled:boolean;configured?:boolean;authenticatedAt?:string|null;accountedAt?:string|null}>;id:number;name:string;slug:string;environmentId:number;environmentStatus:string;tenantStatus:string;timezone:string;connectionMode:"ovpn"|"direct"|"unknown";state:Health;queued:boolean;checkedAt:string|null;reason:string|null;database:{state:Signal;checkedAt:string|null;lastSuccessAt:string|null;latencyMs:number|null;reason:string|null};api:{state:Signal;total:number;connected:number;checkedAt:string|null;devices:Device[]};ovpn:{state:Signal;total:number;connected:number;readAt:string|null;tunnels?:Array<{nasId:number;name:string;state:string;readAt:string|null;lastSeenAt?:string|null}>;gateways:Array<{id:number;name:string;unavailable:boolean;stale:boolean}>}};
type Report={generatedAt:string;items:Item[];gateways:Array<{id:number;name:string;state:string;networks:number}>};
const endpoint="/api/billing/admin/network-health";
const categories:Array<{key:Health|"all";label:string;icon:typeof Activity;tone:InfoCardTone}>=[{key:"all",label:"كل الشبكات",icon:Layers,tone:"info"},{key:"healthy",label:"سليمة",icon:CheckCircle2,tone:"success"},{key:"attention",label:"تحتاج مراجعة",icon:AlertTriangle,tone:"warning"},{key:"disconnected",label:"انقطاع الأنفاق",icon:WifiOff,tone:"danger"},{key:"unknown",label:"تعذّر التحقق",icon:ShieldCheck,tone:"warning"},{key:"stale",label:"قراءة قديمة",icon:Clock3,tone:"memory"},{key:"pending",label:"بانتظار الفحص",icon:Activity,tone:"pending"}];
const signalLabel:Record<Signal,string>={ok:"سليم",failed:"تعذّر الاتصال",unknown:"تعذّر التحقق",stale:"قراءة قديمة",pending:"بانتظار الفحص",not_applicable:"ربط محلي"};
const signalTone:Record<Signal,InfoCardTone>={ok:"success",failed:"danger",unknown:"warning",stale:"memory",pending:"pending",not_applicable:"info"};
function ageState(state:Signal,at:string|null,ttl:number,now:number):Signal{return at&&now-Date.parse(at)>ttl&&!["pending","not_applicable"].includes(state)?"stale":state;}
function aged(item:Item,now:number):Item{
 const database={...item.database,state:ageState(item.database.state,item.database.checkedAt,7*60000,now)};
 const devices=item.api.devices.map(d=>({...d,state:ageState(d.state,d.checkedAt,6*60000,now)}));
 const api={...item.api,devices,connected:devices.filter(d=>d.state==='ok').length,state:ageState(item.api.state,item.api.checkedAt,6*60000,now)};
 const ovpn={...item.ovpn,state:ageState(item.ovpn.state,item.ovpn.readAt,3*60000,now)};
 const states=[database.state,api.state,...(item.connectionMode==='direct'?[]:[ovpn.state])];
 const state:Health=item.environmentStatus!=='ready'?'unknown':item.state==='disconnected'&&ovpn.state==='failed'?'disconnected':states.includes('failed')?'attention':states.includes('unknown')?'unknown':states.includes('stale')?'stale':states.includes('pending')?'pending':'healthy';
 return {...item,database,api,ovpn,state};
}
function needsFollowUp(item:Item){
 return item.state!=='healthy'||item.nasInventory.some(nas=>nas.enabled&&(!nas.configured||!nas.authenticatedAt||!nas.accountedAt));
}
export default function MasterNetworkHealth(){
 const {isMasterAdmin,loading:authLoading}=useAuth(),router=useRouter(),clock24h=useClock24h();
 const {view,setView}=useCollectionDisplay<number>('master-network-health','grid');
 const [tab,setTab]=useState<'current'|'incidents'>('current');
 const [report,setReport]=useState<Report|null>(null),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[query,setQuery]=useState(''),[status,setStatus]=useState('all'),[mode,setMode]=useState('all'),[channel,setChannel]=useState('all'),[gateway,setGateway]=useState('all'),[filtersOpen,setFiltersOpen]=useState(false),[limit,setLimit]=useState('24'),[page,setPage]=useState(1),[pending,setPending]=useState<number[]>([]),[elapsed,setElapsed]=useState(0);
 const [expanded,setExpanded]=useState<number|null>(null);
 const clock=useRef({server:0,start:0}),busy=useRef(false),alive=useRef(true),request=useRef<AbortController|null>(null);
 const load=useCallback(async(manual=false)=>{
  if(busy.current)return;busy.current=true;if(manual)setRefreshing(true);
  const controller=new AbortController();request.current=controller;
  try{const response=await fetch(endpoint,{credentials:'include',cache:'no-store',signal:controller.signal}),data=await response.json();if(!response.ok)throw new Error(data.message||'تعذر تحميل صحة الشبكات.');if(alive.current){clock.current={server:Date.parse(data.generatedAt),start:performance.now()};setElapsed(0);setReport(data);if(manual)setMessage('تم تحديث عرض القراءات المحفوظة.');}}
  catch(e){if(alive.current&&!controller.signal.aborted)setError(e instanceof Error?e.message:'تعذر تحميل صحة الشبكات.');}
  finally{busy.current=false;if(alive.current){setLoading(false);setRefreshing(false);if(controller.signal.aborted)queueMicrotask(()=>void load());}}
 },[]);
 useEffect(()=>{alive.current=true;if(isMasterAdmin)void load();return()=>{alive.current=false;request.current?.abort();};},[isMasterAdmin,load]);
 useEffect(()=>{if(!isMasterAdmin||tab!=='current')return;void load();const timer=setInterval(()=>{if(document.visibilityState==='visible')void load();},15000);return()=>clearInterval(timer);},[isMasterAdmin,load,tab]);
 useEffect(()=>{const timer=setInterval(()=>setElapsed(performance.now()-clock.current.start),10000);return()=>clearInterval(timer);},[]);
 useEffect(()=>setPage(1),[query,status,mode,channel,gateway,limit]);
 async function enqueue(item:Item){if(pending.includes(item.environmentId))return;setPending(p=>[...p,item.environmentId]);try{const response=await fetch(`${endpoint}/${item.environmentId}/check`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'}),data=await response.json();if(!response.ok)throw new Error(data.message);if(alive.current){setMessage(data.message);setReport(current=>current?{...current,items:current.items.map(row=>row.environmentId===item.environmentId?{...row,queued:true}:row)}:current);}}catch(e){if(alive.current)setError(e instanceof Error?e.message:'تعذر طلب الفحص.');}finally{if(alive.current)setPending(p=>p.filter(id=>id!==item.environmentId));}}
 const now=clock.current.server+elapsed;
 const items=useMemo(()=>(report?.items??[]).map(item=>aged(item,now)),[report,now]);
 const gateways=useMemo(()=>Array.from(new Map(items.flatMap(item=>item.ovpn.gateways.map(g=>[g.id,g] as const))).values()),[items]);
 const visible=items.filter(item=>(status==='all'||status==='follow-up'&&needsFollowUp(item)||item.state===status)&&(mode==='all'||item.connectionMode===mode)&&(gateway==='all'||item.ovpn.gateways.some(g=>g.id===Number(gateway)))&&(channel==='all'||channel==='database'&&item.database.state!=='ok'||channel==='api'&&item.api.state!=='ok'||channel==='ovpn'&&item.connectionMode!=='direct'&&item.ovpn.state!=='ok')&&(!query.trim()||`${item.name} ${item.id} ${item.environmentId}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
 const pageCount=Math.max(1,Math.ceil(visible.length/Number(limit))),safePage=Math.min(page,pageCount),shown=visible.slice((safePage-1)*Number(limit),safePage*Number(limit));
 const stamp=(value:string|null,zone:string)=>{if(!value||!Number.isFinite(Date.parse(value)))return 'لم تصل قراءة';try{return new Date(value).toLocaleString('ar',{timeZone:zone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:!clock24h});}catch{return 'وقت غير متاح';}};
 const activeFilters=[mode,channel,gateway].filter(v=>v!=='all').length;
 if(authLoading||loading&&isMasterAdmin)return <CollectionState loading>جارٍ تحميل صحة الشبكات…</CollectionState>;
 if(!isMasterAdmin)return <CollectionState>هذه الصفحة خاصة بالإدارة المركزية.</CollectionState>;
 function signalCard(item:Item,kind:'ovpn'|'api'|'database'){
  const db=kind==='database',ovpn=kind==='ovpn',signal=db?item.database.state:ovpn?item.ovpn.state:item.api.state;
  const title=db?'قاعدة البيانات':ovpn?'OVPN':'API',Icon=db?Database:ovpn?Router:Cable;
  const total=ovpn?item.ovpn.total:item.api.total,connected=ovpn?item.ovpn.connected:item.api.connected;
  const measured=signal==='ok'||signal==='failed';
  const value=db?(measured?signal==='ok'?100:0:null):signal==='not_applicable'?null:measured&&total>0?100*connected/total:null;
  const text=db?(signal==='ok'?'✓':signal==='failed'?'!':'—'):signal==='not_applicable'?'محلي':measured?`${connected}/${total}`:'—';
  const affected=ovpn?(item.ovpn.tunnels??[]).filter(t=>t.state==='disconnected').map(t=>t.name):item.api.devices.filter(d=>d.state==='failed').map(d=>d.name);
  return <ProjectInfoCard tone={signalTone[signal]} className="!p-3 flex h-full min-h-[190px] flex-col"><div className="flex min-h-[72px] min-w-0 items-center gap-3"><CircularProgress label={db?'نتيجة الاتصال بقاعدة البيانات':`نسبة الأجهزة المتصلة عبر ${title}`} value={value} valueText={text} size="xs" tone={signal==='ok'?'success':signal==='failed'?'danger':signal==='stale'?'pending':'info'}/><div className="min-w-0 flex-1"><p className="flex items-center gap-2 text-xs font-medium"><ProjectCardIcon icon={Icon} tone={signalTone[signal]}/>{title}</p><p className="mt-1 text-xs">{signalLabel[signal]}</p>{db&&signal==='ok'&&<p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{item.database.latencyMs} ms · اتصال واستعلام</p>}{!db&&signal!=='not_applicable'&&<p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{total?`${total} جهاز ضمن الفحص`:'لا توجد أجهزة جاهزة للفحص'}</p>}</div></div><p className="mt-2 min-h-[49px] break-words border-t border-current/10 pt-2 text-[10px] leading-5 text-slate-500 dark:text-slate-400">{signal==='not_applicable'?'الاتصال عبر الشبكة المحلية':stamp(db?item.database.checkedAt:ovpn?item.ovpn.readAt:item.api.checkedAt,item.timezone)}</p>{affected.length>0&&<p className="mt-1 break-words text-[10px] leading-5 text-red-600 dark:text-red-300">{affected.join('، ')}</p>}{db&&item.database.reason&&<p className="mt-1 text-[10px] leading-5">{item.database.reason}</p>}</ProjectInfoCard>;
 }
 return <div dir="rtl" className="space-y-4 min-w-0 max-w-full text-slate-700 dark:text-slate-200">
 <div role="tablist" aria-label="عرض صحة الشبكات" onKeyDown={event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?'current':event.key==='End'?'incidents':tab==='current'?'incidents':'current';setTab(next);document.getElementById('network-health-'+next+'-tab')?.focus();}}} className="flex flex-wrap items-center gap-2 rounded-[18px] border border-slate-200 bg-white p-2 dark:border-white/10 dark:bg-[#13263b]">
 <ProjectButton role="tab" id="network-health-current-tab" aria-selected={tab==='current'} tabIndex={tab==='current'?0:-1} aria-controls="network-health-current-panel" variant={tab==='current'?'primary':'ghost'} onClick={()=>setTab('current')}><ShieldCheck/>الحالة الحالية</ProjectButton>
 <ProjectButton role="tab" id="network-health-incidents-tab" aria-selected={tab==='incidents'} tabIndex={tab==='incidents'?0:-1} aria-controls="network-health-incidents-panel" variant={tab==='incidents'?'primary':'ghost'} onClick={()=>setTab('incidents')}><Clock3/>سجل الأعطال</ProjectButton>
 </div>
 <div role="tabpanel" id="network-health-incidents-panel" aria-labelledby="network-health-incidents-tab" hidden={tab!=='incidents'}>{tab==='incidents'&&<MasterNetworkIncidents/>}</div>
 <div role="tabpanel" id="network-health-current-panel" aria-labelledby="network-health-current-tab" hidden={tab!=='current'} className="space-y-4">
 <CollectionToolbar hostingerStyle responsive title="صحة الشبكات" description="مراقبة سريعة لاتصال الشبكات وخدماتها؛ النتائج تتحدث دوريًا من الخلفية" icon={ShieldCheck} view={view} onViewChange={setView} selectionMode={false} onSelectionModeChange={()=>{}} showSelectionControl={false} query={query} onQueryChange={setQuery} searchPlaceholder="بحث باسم الشبكة أو رقمها" searchAction={<button type="button" aria-expanded={filtersOpen} aria-controls="network-health-filters" onClick={()=>setFiltersOpen(v=>!v)} className="flex h-8 items-center gap-1 rounded-full px-2 text-[10px] hover:bg-slate-100 dark:hover:bg-white/5"><ListFilter className="h-3.5 w-3.5 text-blue-500"/>تصفية{activeFilters>0&&<span>{activeFilters}</span>}<ChevronDown className={`h-3 w-3 transition-transform ${filtersOpen?'rotate-180':''}`}/></button>} primaryAction={<ProjectButton variant="secondary" disabled={refreshing} onClick={()=>void load(true)}><RefreshCw className={refreshing?'animate-spin':''}/>تحديث العرض</ProjectButton>}/>
 <div id="network-health-filters" className={`grid transition-[grid-template-rows,opacity] duration-300 ${filtersOpen?'grid-rows-[1fr] opacity-100':'grid-rows-[0fr] opacity-0'}`} aria-hidden={!filtersOpen} inert={!filtersOpen}><div className="min-h-0 overflow-hidden"><div className="grid auto-rows-fr items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4 pb-1">
 <ProjectFilterGroup title="طريقة الربط" icon={Network} tone="connection"><ProjectDropdown compact bareOptionIcons value={mode} onChange={setMode} options={[{value:'all',label:'كل طرق الربط'},{value:'ovpn',label:'كلاود · OVPN',icon:Router},{value:'direct',label:'ربط محلي',icon:Network},{value:'unknown',label:'لم يُحدد بعد'}]}/></ProjectFilterGroup>
 <ProjectFilterGroup title="الخدمة التي تحتاج متابعة" icon={Activity} tone="connection"><ProjectDropdown compact bareOptionIcons value={channel} onChange={setChannel} options={[{value:'all',label:'كل الخدمات'},{value:'ovpn',label:'OVPN',icon:Router},{value:'api',label:'API',icon:Cable},{value:'database',label:'قاعدة البيانات',icon:Database}]}/></ProjectFilterGroup>
 <ProjectFilterGroup title="بوابة CHR" icon={Server} tone="server"><ProjectDropdown compact bareOptionIcons value={gateway} onChange={setGateway} options={[{value:'all',label:'كل البوابات'},...gateways.map(g=>({value:String(g.id),label:g.name,icon:Server}))]}/></ProjectFilterGroup>
 <ProjectFilterGroup title="إعادة ضبط التصفية" icon={ListFilter} tone="category"><ProjectButton variant="secondary" onClick={()=>{setStatus('all');setMode('all');setChannel('all');setGateway('all');setQuery('');}}>عرض جميع الشبكات</ProjectButton></ProjectFilterGroup>
 </div></div></div>
 <ProjectButton variant={status==='follow-up'?'primary':'secondary'} aria-pressed={status==='follow-up'} onClick={()=>setStatus(current=>current==='follow-up'?'all':'follow-up')}>تحتاج متابعة · {items.filter(needsFollowUp).length}</ProjectButton>
 <div className="grid auto-rows-fr grid-cols-2 items-stretch gap-3 sm:grid-cols-3 xl:grid-cols-7">{categories.map(c=>{const count=c.key==='all'?items.length:items.filter(i=>i.state===c.key).length,percent=items.length?Math.round(100*count/items.length):0;return <button type="button" key={c.key} aria-pressed={status===c.key} onClick={()=>setStatus(c.key)} className={`h-full min-w-0 rounded-[18px] text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${status===c.key?'ring-2 ring-blue-400/60':''}`}><ProjectInfoCard tone={c.tone} className="!p-3 flex h-full min-h-[134px] flex-col"><div className="flex min-h-9 items-center justify-between gap-2"><ProjectCardIcon icon={c.icon} tone={c.tone}/><span className="text-[11px]">{c.label}</span></div><strong className="mt-2 block text-2xl tabular-nums">{count}</strong><div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-400/15"><div className="h-full rounded-full bg-current opacity-60 transition-[width] duration-500" style={{width:percent+'%'}}/></div><p className="mt-1 text-[9px] text-slate-500 dark:text-slate-400">{percent}%</p></ProjectInfoCard></button>;})}</div>
 {report?.gateways.map(g=><ProjectInfoCard key={g.id} tone="warning" className="flex flex-wrap items-center gap-2 !p-3"><ProjectCardIcon icon={Server} tone="warning"/><p className="flex-1 text-xs leading-6">{g.name} · {g.state==='unknown'?'تعذّر فحص البوابة':'قراءة البوابة قديمة'} · {g.networks} شبكات مرتبطة. لا تُعدّ هذه النتيجة تأكيدًا لانقطاع أنفاقها.</p><ProjectButton variant="ghost" onClick={()=>{setGateway(String(g.id));setFiltersOpen(true);}}>عرض الشبكات</ProjectButton></ProjectInfoCard>)}
 <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#13263b]"><p className="flex items-center gap-2 text-xs"><Network className="h-4 w-4 text-blue-500"/>الشبكات المعروضة <strong className="text-lg tabular-nums">{visible.length}</strong></p><div className="flex items-center gap-3"><span className="text-[11px]">عدد العناصر</span><div className="w-36"><ProjectDropdown compact bareOptionIcons value={limit} onChange={setLimit} options={[12,24,48,96].map(n=>({value:String(n),label:`${n} عنصرًا`}))}/></div></div></div>
 {!shown.length?<CollectionState>{report?'لا توجد شبكات مطابقة للتصفية.':'تعذر تحميل البيانات؛ أعد تحديث العرض.'}</CollectionState>:<div className={view==='grid'?'grid auto-rows-fr grid-cols-1 items-stretch gap-4 xl:grid-cols-2':'grid auto-rows-fr grid-cols-1 items-stretch gap-4'}>{shown.map(item=>{const category=categories.find(c=>c.key===item.state)!;return <article key={item.environmentId} className="flex h-full min-w-0 max-w-full flex-col rounded-[22px] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#13263b]">
 <button type="button" aria-expanded={expanded===item.environmentId} aria-controls={`network-detail-${item.environmentId}`} onClick={()=>setExpanded(current=>current===item.environmentId?null:item.environmentId)} className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg text-right">
  <span className="flex items-center gap-2 font-semibold"><Network className="h-4 w-4 text-blue-500"/>{item.name}</span>
  <span className="flex flex-wrap items-center gap-3 text-xs"><ProjectCardIcon icon={category.icon} tone={category.tone}/>
   {item.nasCount===0?'لا توجد أجهزة NAS':category.label}
   {item.nasCount!==null&&item.nasCount>0&&<span>متصلة <bdi>{item.connectionMode==='direct'?item.api.connected:item.ovpn.state==='stale'||item.ovpn.state==='unknown'?'—':item.ovpn.connected}/{item.nasCount}</bdi></span>}
   <span>آخر فحص: {stamp(item.checkedAt,item.timezone)}</span><ChevronDown className="h-4 w-4"/>
  </span>
 </button>
 <div id={`network-detail-${item.environmentId}`} hidden={expanded!==item.environmentId} className="mt-4 space-y-3 border-t border-slate-200 pt-3 dark:border-white/10">
  {item.reason&&<p className="text-xs">{item.reason}</p>}
  <div className="grid gap-3 sm:grid-cols-3">{signalCard(item,'ovpn')}{signalCard(item,'api')}{signalCard(item,'database')}</div>
  <ul className="space-y-2">{item.nasInventory.map(nas=>{
   const connection=item.connectionMode==='direct'?item.api.devices.find(d=>d.id===nas.id):item.ovpn.tunnels?.find(t=>t.nasId===nas.id);
   const connected=connection?.state===(item.connectionMode==='direct'?'ok':'connected')&&item.ovpn.state!=='stale'&&item.ovpn.state!=='unknown';
   const lastConnectedAt=connection&&('lastSuccessAt' in connection?connection.lastSuccessAt:connection.lastSeenAt??null);
   return <li key={nas.id} className="rounded-lg bg-slate-100 p-2 text-xs dark:bg-white/5">
    <strong>{nas.name}</strong> · {!nas.enabled?'متوقف':nas.configured===false?'التجهيز غير مكتمل':connected?nas.authenticatedAt&&nas.accountedAt?'تم التحقق من RADIUS':'متصل · بانتظار تحقق RADIUS':lastConnectedAt?'الاتصال غير مؤكد':'بانتظار أول اتصال'}
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1"><span>آخر اتصال: {stamp(lastConnectedAt??null,item.timezone)}</span><span>المصادقة: {stamp(nas.authenticatedAt??null,item.timezone)}</span><span>المحاسبة: {stamp(nas.accountedAt??null,item.timezone)}</span></div>
   </li>;
  })}</ul>
  <div className="flex flex-wrap gap-2"><ProjectButton variant="secondary" disabled={pending.includes(item.environmentId)||item.queued||item.environmentStatus!=='ready'} onClick={()=>void enqueue(item)}><RefreshCw/>طلب فحص</ProjectButton><ProjectButton variant="ghost" onClick={()=>router.push('/Dashboard/networks/'+item.id)}><Eye/>إدارة الشبكة</ProjectButton></div>
 </div>
 </article>;})}</div>}
 {pageCount>1&&<div className="flex items-center justify-center gap-3"><ProjectButton variant="secondary" disabled={safePage<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>السابق</ProjectButton><span className="text-xs">{safePage} / {pageCount}</span><ProjectButton variant="secondary" disabled={safePage>=pageCount} onClick={()=>setPage(p=>p+1)}>التالي</ProjectButton></div>}
 <p className="text-[10px] leading-6 text-slate-500 dark:text-slate-400">تحديث العرض يقرأ النتائج المحفوظة. طلب الفحص يُنفّذ تدريجيًا ضمن حدود الاتصالات؛ OVPN يتبع فحص CHR الدوري، وAPI يتبع أهلية الشبكة وصلاحية الوصول المعتمدة. التفاصيل الكاملة متاحة من بطاقة الشبكة.</p>
 </div>
 <FloatingNotice error={error} message={message} onDismiss={()=>{setError('');setMessage('');}}/>
 </div>;
}

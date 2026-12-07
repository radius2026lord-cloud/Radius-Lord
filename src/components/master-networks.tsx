"use client";
import {useRouter} from "next/navigation";
import {useEffect,useMemo,useRef,useState} from "react";
import {ArrowRight,History,Network,RefreshCw,Filter,Database,Users,Activity,Clock3,CheckCircle2,AlertTriangle,Layers,ListFilter,ChevronDown,ArrowUpDown,Hash,Eye,X,UserRound,Server,Wifi,WifiOff,Router,CalendarClock,ShieldCheck,Power,Package,Rows3,Copy,ExternalLink,KeyRound,Radio} from "lucide-react";
import {CollectionToolbar,CollectionGrid,CollectionCard,CollectionState,useCollectionDisplay} from "@/components/ui/collection-display";
import {useClock24h} from "@/components/ui/project-clock-provider";
import CircularProgress from "@/components/ui/circular-progress";
import ProjectTooltip from "@/components/ui/project-tooltip";
import ProjectDropdown from "@/components/ui/project-dropdown";
import {ProjectFilterGroup,ProjectFilterChoices} from "@/components/ui/project-filter-panel";
import BulkSelectionBar from "@/components/ui/bulk-selection-bar";
import ProjectButton from "@/components/ui/project-button";
import ProjectDialog from "@/components/ui/project-dialog";
import NetworkAccessRecovery from "@/components/network-access-recovery";
import FloatingNotice from "@/components/ui/floating-notice";
import {ProjectInfoCard,ProjectCardIcon,type InfoCardTone} from "@/components/ui/project-info-card";
type Metrics={totalPppoeAccounts?:number;connectedPppoeAccounts?:number;totalHotspotAccounts?:number;connectedHotspotAccounts?:number;hotspotSessions?:number;totalSubscribers:number;connectedSubscribers:number;disconnectedSubscribers:number;newSubscribers24h:number;activeSessions:number;totalNas:number;connectedNas:number};
type TunnelState="connected"|"disconnected"|"partial"|"pending"|"unavailable"|"stale"|"unlinked";
type ConnectionEvent={at:string;state:"connected"|"disconnected"|"unknown";previousState:"connected"|"disconnected"|"unknown"|null;durationSeconds:number|null;baseline:boolean;tunnelId:number;nasId:number;gatewayId:number};
type Tunnel={username?:string;address?:string;since?:string|null;tunnelId:number;nasId:number;name:string;gatewayId:number;gateway:string;state:TunnelState;readAt:string|null;lastSeenAt:string|null};
type GatewayHealth={id:number;name:string;total:number;connected:number;disconnected:number;unavailable:boolean;stale:boolean;pending:boolean;attemptedAt:string|null;readAt:string|null};
function gatewayAffected(gateway:GatewayHealth){
 return gateway.unavailable||gateway.stale||gateway.disconnected>0;
}
function matchesGateway(item:NetworkRow,filter:string){
 if(filter==="all")return true;
 const affected=filter.startsWith("affected:");
 const id=Number(affected?filter.slice(9):filter);
 return Boolean(item.ovpn?.gateways?.some(gateway=>gateway.id===id&&(!affected||gatewayAffected(gateway))));
}
type ApiIncident={nasId:number;name:string;port:number|null;code:string|null;startedAt:string;lastFailureAt:string;recoveredAt:string|null};
type NetworkHealth={queued?:boolean;database?:{state:string;reason?:string|null};id:number;environmentId:number;state:string;reason:string|null;checkedAt:string|null;connectionMode:string;nasCount:number|null;nasInventory:Array<{id:number;name:string;enabled:boolean;configured?:boolean;authenticatedAt?:string|null;accountedAt?:string|null}>;api:{incidents?:ApiIncident[];usable?:boolean;state?:string;connected:number;devices:Array<{id:number;state:string;port?:number|null;code?:string|null;checkedAt?:string|null;lastSuccessAt?:string|null}>};ovpn:{connected:number;state:string;tunnels?:Array<{nasId:number;state:string;lastSeenAt?:string|null}>}};
type NetworkRow={hostingName?:string|null;provisioningStatus?:string|null;provisioningStep?:string|null;provisioningError?:string|null;phpMyAdminUrl?:string|null;ovpn?:{gateways?:GatewayHealth[];state:TunnelState;total:number;connected:number;disconnected:number;readAt:string|null;history?:ConnectionEvent[];tunnels?:Tunnel[]};systemUrl?:string|null;planLimits?:{pppoe:number;nas:number}|null;upgradeRequest?:{requestedAt:string;requestedPppoeLimit:number|null;requestedNasLimit:number|null;includeRenewal:boolean}|null;renewalRequest?:{status:string;requestedAt:string;subscriptionId:number;expiresAt:string}|null;planName:string|null;startsAt:string|null;metrics:Metrics|null;metricsReadAt:string|null;metricsStatus:string;metricsStale:boolean;id:number;name:string;slug:string;status:string;licenseNumber:string;ownerName:string;environmentId:number|null;environmentStatus:string|null;databaseName:string|null;databaseServerName:string|null;subscriptionStatus:string|null;expiresAt:string|null;reportedAt:string|null;lastSeenAt:string|null;onlineUsers:number|null;activeSessions:number|null;databaseStatus:string|null;radiusStatus:string|null};
const labels:Record<string,string>={ready:"جاهزة",provisioning:"جارٍ التجهيز",pending:"بانتظار التجهيز",failed:"تحتاج معالجة",active:"نشط",disabled:"غير مفعّل",expired:"منتهي",healthy:"سليم",unknown:"غير معروف"};
const label=(value:string|null)=>value?labels[value]||"غير محدد":"غير متاح";
function date(value:string|null){if(!value)return "لم تصل قراءة";const d=new Date(value);return Number.isNaN(d.getTime())?"غير متاح":d.toLocaleString("ar");}
function expiryState(item:NetworkRow,days:number,now:number){
 const end=item.expiresAt?Date.parse(item.expiresAt):NaN;
 const start=item.startsAt?Date.parse(item.startsAt):NaN;
 if(item.subscriptionStatus==="expired"||(Number.isFinite(end)&&end<=now))return "expired";
 if(!Number.isFinite(start)||start>now)return "pending";
 if(item.subscriptionStatus!=="active"||!Number.isFinite(end))return "other";
 return end-now<=days*86400000?"soon":"current";
}
const subscriptionLabels={expired:"منتهٍ",pending:"لم يبدأ",soon:"قريب من الانتهاء",current:"ساري",other:"غير ساري أو غير محدد"};
const tunnelLabels:Record<TunnelState,{label:string;tone:InfoCardTone}>={
 connected:{label:"متصل",tone:"success"},partial:{label:"متصلة مع انقطاع بعض أجهزة NAS",tone:"warning"},
 disconnected:{label:"انقطاع كامل",tone:"danger"},unavailable:{label:"تعذّر الفحص",tone:"warning"},
 stale:{label:"قراءة قديمة",tone:"warning"},pending:{label:"بانتظار الفحص",tone:"pending"},
 unlinked:{label:"غير مربوط",tone:"info"},
};
function hasTunnelReading(state:TunnelState){
 return state==="connected"||state==="disconnected"||state==="partial";
}

function operationalState(item:NetworkRow,days:number,now:number){
 const expiry=expiryState(item,days,now);
 if(expiry==="expired")return "expired";
 if(item.status!=="active"||item.environmentStatus!=="ready"||expiry==="other")return "suspended";
 if(expiry==="pending")return "pending";
 return expiry==="soon"?"soon":"active";
}
function connectionState(item:NetworkRow,health?:NetworkHealth){
 if(item.environmentStatus==="failed"||item.provisioningStatus==="failed")return "setup_failed";
 if(item.environmentStatus!=="ready")return "setup";
 if(health?.nasCount===0)return "empty";
 if(health?.state==="stale")return "stale";
 if(health?.state==="unknown")return "unknown";
 if(item.ovpn?.state==="partial")return "partial";
 if(health?.state==="disconnected"||item.ovpn?.state==="disconnected")return "disconnected";
 if(health?.state==="attention")return "attention";
 if(health?.nasInventory.some(device=>device.enabled&&(!device.configured||!device.authenticatedAt||!device.accountedAt)))return "radius_pending";
 return health?.state==="healthy"?"healthy":"unknown";
}
const healthLabels:Record<string,string>={setup_failed:"تعثّر التجهيز",setup:"قيد التجهيز",empty:"لا توجد أجهزة NAS",partial:"اتصال جزئي",disconnected:"منقطعة",attention:"تحتاج متابعة",radius_pending:"بانتظار تحقق RADIUS",healthy:"اتصال سليم",stale:"قراءة قديمة",unknown:"حالة الاتصال غير مؤكدة"};

const issueOptions=[
 {value:"setup_failed",label:"تعثّر التجهيز"},
 {value:"database",label:"قاعدة البيانات"},
 {value:"tunnel",label:"انقطاع OVPN"},
 {value:"api",label:"تعذّر API"},
 {value:"radius_pending",label:"بانتظار تحقق RADIUS"},
 {value:"stale",label:"قراءات قديمة"},
 {value:"unknown",label:"قراءات غير مؤكدة"},
];
function networkIssues(item:NetworkRow,health?:NetworkHealth){
 const state=connectionState(item,health);
 if(state==="setup_failed")return [{kind:state,reason:item.provisioningError||healthLabels[state],severity:4}];
 if(item.environmentStatus!=="ready"||state==="empty")return [];
 const issues:Array<{kind:string;reason:string;severity:number;affected?:number}>=[];
 if(health?.database?.state==="failed")issues.push({kind:"database",reason:health.database.reason||"تعذّر الوصول إلى قاعدة البيانات",severity:4});
 if(state==="disconnected"||state==="partial"||health?.ovpn.state==="failed"){
  const affected=item.ovpn?.disconnected||health?.ovpn.tunnels?.filter(t=>t.state==="disconnected").length;
  issues.push({kind:"tunnel",reason:"انقطاع OpenVPN",severity:state==="disconnected"?4:3,affected});
 }
 if(health?.api.state==="failed")issues.push({kind:"api",reason:"تعذّر الاتصال عبر API",severity:3,affected:health.api.devices.filter(d=>d.state==="failed").length});
 if(state==="stale"||item.ovpn?.state==="stale")issues.push({kind:"stale",reason:"قراءات الاتصال قديمة",severity:2});
 if(state==="radius_pending"){
  const pending=health?.nasInventory.filter(n=>n.enabled&&(!n.configured||!n.authenticatedAt||!n.accountedAt))??[];
  issues.push({kind:state,reason:pending.some(n=>n.configured===false)?"تجهيز RADIUS غير مكتمل":healthLabels[state],severity:1,affected:pending.length});
 }
 if(!issues.length&&(state==="unknown"||state==="attention"))issues.push({kind:"unknown",reason:health?.reason||healthLabels[state],severity:1});
 return issues.sort((a,b)=>b.severity-a.severity);
}

const apiFailureLabels:Record<string,string>={
 NAS_API_TCP_REFUSED:"رفض الاتصال",
 NAS_API_TCP_TIMEOUT:"انتهت مهلة الاتصال",
 NAS_API_ROUTE_UNAVAILABLE:"مسار الاتصال غير متاح",
};
function describeNasApi(api:NetworkHealth["api"]["devices"][number]|undefined,usable:boolean){
 const port=api?.port? ` · TCP/${api.port}`:"";
 if(!usable)return "بانتظار قراءة حديثة"+port;
 if(api?.state==="failed")return (apiFailureLabels[api.code??""]||"تعذّر الاتصال")+port;
 if(api?.state==="ok")return "متاح"+port;
 return (api?.state==="stale"?"قراءة قديمة":"غير مؤكد")+port;
}

function ConnectionRing({label,percent,tone,className=""}:{label:string;percent:number|null;tone:string;className?:string}){
 const color=tone.includes("rose")?"danger":tone.includes("amber")?"warning":tone.includes("emerald")?"success":tone.includes("violet")?"pending":"info";
 return <CircularProgress value={percent} label={label} caption="متصل" size={className?"md":"xs"} tone={color}/>;
}

function ConnectionChart({title,connected,total,Icon,tone,sessions}:{title:string;connected?:number;total?:number;Icon:typeof Users;tone:string;sessions?:number}){
 const available=typeof connected==="number"&&typeof total==="number";
 const percent=available&&total>0?Math.max(0,Math.min(100,Math.round(100*connected/total))):0;
 return <div className="flex h-full min-w-0 flex-col gap-3 rounded-2xl border border-slate-200/80 p-3 dark:border-white/10">
 <p className="flex items-center gap-2 text-xs font-semibold"><Icon className={`h-4 w-4 shrink-0 ${tone}`}/>{title}</p>
 <div className="flex min-w-0 items-center gap-3">
 <ConnectionRing label={title} percent={available?percent:null} tone={tone}/>
 <dl className="min-w-0 flex-1 space-y-1 text-xs"><div className="flex flex-wrap justify-between gap-x-2"><dt className="text-slate-500 dark:text-slate-400">الإجمالي</dt><dd className="font-semibold tabular-nums">{total??"—"}</dd></div><div className="flex flex-wrap justify-between gap-x-2"><dt className="text-slate-500 dark:text-slate-400">متصل</dt><dd className={`font-semibold tabular-nums ${tone}`}>{connected??"—"}</dd></div><div className="flex flex-wrap justify-between gap-x-2"><dt className="text-slate-500 dark:text-slate-400">غير متصل</dt><dd className="tabular-nums">{available?Math.max(0,total-connected):"—"}</dd></div></dl>
 </div>
 <p className="mt-auto border-t border-slate-200 pt-2 text-[10px] text-slate-500 dark:border-white/10 dark:text-slate-400">{!available?"بانتظار القراءة":sessions!==undefined?"الجلسات النشطة · "+sessions:"نسبة الاتصال · "+percent+"%"}</p>
 </div>;
}
function DateStamp({value,empty}:{value:string|null;empty:string}){
 const clock24h=useClock24h();
 const parsed=value?new Date(value):null;
 if(!parsed||Number.isNaN(parsed.getTime()))return <span className="text-slate-500 dark:text-slate-400">{empty}</span>;
 return <time dateTime={parsed.toISOString()} className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
 <bdi dir="ltr" className="text-sm font-semibold tabular-nums">{new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"2-digit",year:"numeric"}).format(parsed)}</bdi>
 <bdi className="whitespace-nowrap text-xs tabular-nums text-slate-500 dark:text-slate-400">{new Intl.DateTimeFormat("ar",{hour:"2-digit",minute:"2-digit",hour12:!clock24h}).format(parsed)}</bdi>
 </time>;
}
function SubscriptionDates({item,days,now}:{item:NetworkRow;days:number;now:number}){
 const expiry=item.expiresAt?Date.parse(item.expiresAt):NaN;
 const remaining=expiry-now;
 const start=item.startsAt?Date.parse(item.startsAt):NaN;
 const valid=Number.isFinite(start)&&Number.isFinite(expiry)&&expiry>start;
 const elapsed=Number.isFinite(start)?Math.max(0,Math.floor((now-start)/86400000)):null;
 const percent=valid?Math.max(0,Math.min(100,Math.round(100*(now-start)/(expiry-start)))):0;
 const remainingText=remaining<=0?"انتهى الاشتراك":remaining<86400000?Math.floor(remaining/3600000)+" ساعة و "+Math.floor(remaining%3600000/60000)+" دقيقة":Math.ceil(remaining/86400000)+" يوم";
 const expired=Number.isFinite(expiry)&&remaining<=0;
 const approaching=Number.isFinite(expiry)&&remaining>0&&remaining<=days*86400000;
 return <div className={`min-w-0 space-y-3 rounded-2xl border p-4 text-xs shadow-sm ${expired||approaching?"border-amber-300 bg-amber-50/70 dark:border-amber-400/30 dark:bg-amber-500/[.07]":"border-blue-200 bg-[#f3f7fd] dark:border-blue-300/20 dark:bg-blue-400/[.06]"}`}>
 <p className="flex min-w-0 items-start gap-2 font-semibold"><Package className="h-4 w-4 shrink-0 text-violet-500"/><span className="break-words leading-5">{item.planName||"الخطة غير محددة"}</span></p>{item.upgradeRequest&&<div className="mt-2 space-y-1 text-xs text-violet-700 dark:text-violet-300"><p className="flex items-center gap-2"><Package className="h-4 w-4 shrink-0"/>طلب ترقية السعة</p><p className="leading-6">{item.upgradeRequest.requestedPppoeLimit!==null?`PPPoE المطلوب: ${item.upgradeRequest.requestedPppoeLimit.toLocaleString('ar')}`:''}{item.upgradeRequest.requestedPppoeLimit!==null&&item.upgradeRequest.requestedNasLimit!==null?' · ':''}{item.upgradeRequest.requestedNasLimit!==null?`NAS المطلوب: ${item.upgradeRequest.requestedNasLimit.toLocaleString('ar')}`:''}{item.upgradeRequest.includeRenewal?' · مع تجديد الاشتراك':''}</p></div>}{item.renewalRequest&&<p className="mt-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300"><CalendarClock className="h-4 w-4 shrink-0"/>طلب تجديد مسجل · {date(item.renewalRequest.requestedAt)}</p>}
 <div><p className="text-slate-500 dark:text-slate-400">بدء الاشتراك</p><DateStamp value={item.startsAt} empty="لم يبدأ"/></div>
 <div className="border-t border-blue-200/70 pt-3 dark:border-white/10"><p className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400"><CalendarClock className="h-4 w-4 shrink-0 text-amber-500"/>انتهاء الاشتراك</p><DateStamp value={item.expiresAt} empty="لم يُحدد"/>{Number.isFinite(expiry)&&remaining>0&&<p className="mt-2 text-slate-500 dark:text-slate-400">متبقٍ {Math.ceil(remaining/86400000)} يوم</p>}</div>
 <div className="grid grid-cols-2 gap-3 border-t border-blue-200/70 pt-3 dark:border-white/10"><div><p className="text-slate-500 dark:text-slate-400">مضى على التفعيل</p><p className="mt-1 text-base font-semibold tabular-nums">{elapsed===null?"—":elapsed+" يوم"}</p></div><div><p className="text-slate-500 dark:text-slate-400">المتبقي</p><p className="mt-1 break-words text-base font-semibold tabular-nums">{Number.isFinite(expiry)?remainingText:"—"}</p></div></div>
 {valid&&<div><div role="progressbar" aria-label="المدة المنقضية من الاشتراك" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-blue-100 dark:bg-white/10"><div className={`h-full rounded-full ${approaching||expired?"bg-amber-500":"bg-blue-500"}`} style={{width:percent+"%"}}/></div><p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{percent}% من مدة الاشتراك انقضت</p></div>}
 {(approaching||expired)&&<p role="status" className="flex items-start gap-1.5 border-t border-amber-200 pt-2 leading-5 text-amber-700 dark:border-amber-400/20 dark:text-amber-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0"/>{expired?"انتهى الاشتراك، يلزم التجديد":"بادر بتجديد الخطة"}</p>}
 </div>;
}
function readingLabel(item:NetworkRow){
 return item.metricsStatus==="unavailable"?"تعذرت آخر قراءة":!item.metricsReadAt?"بانتظار أول قراءة":item.metricsStale?"قراءة قديمة":"قراءة حديثة";
}

function matchesNetworkQuery(item:NetworkRow,query:string){
 const search=query.trim().toLowerCase().replace(/[٠-٩۰-۹]/g,digit=>String(digit.charCodeAt(0)-(digit<="٩"?0x660:0x6f0)));
 const environment=search.match(/^(?:env-([0-9]+)|rl-e([0-9]+)(?:-[a-z0-9]+)*|rl-radius-env-([0-9]+)(?:\s*\|\s*.*)?)$/);
 if(environment)return item.environmentId===Number(environment[1]??environment[2]??environment[3]);
 return (search!==""&&String(item.environmentId??"")===search)
  ||[item.id,item.name,item.ownerName,item.licenseNumber,item.databaseName].some(value=>String(value??"").toLowerCase().includes(search));
}

async function copyNetworkValue(value:string){
   if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);
   else{
    const field=document.createElement("textarea");field.value=value;field.readOnly=true;field.style.position="fixed";field.style.opacity="0";
    const focused=document.activeElement;
    document.body.appendChild(field);field.select();
    try{if(!document.execCommand("copy"))throw Error("COPY_FAILED");}finally{field.remove();if(focused instanceof HTMLElement)focused.focus();}
   }
}

function EnvironmentNumber({id,onCopy}:{id:number|null;onCopy:(value:string)=>void}){
 if(id==null)return null;
 return <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
  <span>رقم البيئة</span><bdi dir="ltr" className="font-mono font-semibold">{id}</bdi>
  <ProjectButton variant="ghost" size="icon" aria-label="نسخ رقم البيئة" title="نسخ رقم البيئة" onClick={event=>{event.stopPropagation();onCopy(String(id));}} onKeyDown={event=>event.stopPropagation()}><Copy className="size-4"/></ProjectButton>
 </div>;
}

function DatabaseActions({item,copy}:{item:NetworkRow;copy:(value:string)=>void}){
 const name=item.databaseName;
 if(!name)return <span>لم تُجهّز</span>;
 return <div className="flex min-w-0 flex-wrap items-center gap-2">
  <bdi dir="ltr" className="break-all font-mono">{name}</bdi>
  <ProjectButton variant="ghost" size="icon" aria-label="نسخ اسم قاعدة البيانات" title="نسخ اسم قاعدة البيانات" onClick={()=>copy(name)}><Copy className="size-4"/></ProjectButton>
  {item.phpMyAdminUrl&&<a href={item.phpMyAdminUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg px-2 py-1 text-xs font-semibold text-blue-700 underline underline-offset-4 dark:text-blue-300">فتح في phpMyAdmin</a>}
 </div>;
}

const networkReturnKey="lord-radius:master-networks:return";

const defaultNetworkFilters = {
 subscriptionFilter: "all", readingFilter: "all", serverFilter: "all", validityFilter: "all",
 requestFilter: "all", tunnelFilter: "all", gatewayFilter: "all", connectionFilter: "all",
 linkMode: "all", setupFilter: "all",
};
type NetworkFilters = typeof defaultNetworkFilters;

type NetworkListReturn = {
 connectionFilter?:string; linkMode?:string; setupFilter?:string;
 query:string; filter:string; filtersOpen:boolean; subscriptionFilter:string; readingFilter:string;
 serverFilter:string; validityFilter:string; requestFilter:string; tunnelFilter?:string; gatewayFilter?:string; sort:string; descending:boolean;
 pageSize:string; page:number; scrollTop:number;
};

function networkFilterKey(state:Pick<NetworkListReturn,"query"|"filter"|"subscriptionFilter"|"readingFilter"|"serverFilter"|"validityFilter"|"requestFilter"|"tunnelFilter"|"gatewayFilter"|"pageSize"|"connectionFilter"|"linkMode"|"setupFilter">){
 return JSON.stringify([state.query,state.filter,state.subscriptionFilter,state.readingFilter,state.serverFilter,state.validityFilter,state.requestFilter,state.tunnelFilter??"all",state.gatewayFilter??"all",state.connectionFilter??"all",state.linkMode??"all",state.setupFilter??"all",state.pageSize]);
}

export default function MasterNetworks({networkId}:{networkId?:number}){
 const router=useRouter();
 const listRoot=useRef<HTMLDivElement>(null);
 const lastFilterKey=useRef<string|null>(null);
 const [returnScroll,setReturnScroll]=useState<number|null>(null);
 const [items,setItems]=useState<NetworkRow[]>([]),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(""),[revision,setRevision]=useState(0);
 const [now,setNow]=useState(()=>Date.now());
 const [networkFilters, setNetworkFilters] = useState(defaultNetworkFilters);
 const [mobileFilters, setMobileFilters] = useState<NetworkFilters | null>(null);
 const { subscriptionFilter, readingFilter, serverFilter, validityFilter, requestFilter, tunnelFilter, gatewayFilter, connectionFilter, linkMode, setupFilter } = networkFilters;
 const mobileFiltersOpen = mobileFilters !== null;
 useEffect(() => {
  if (!mobileFiltersOpen) return;
  const widerScreen = window.matchMedia("(min-width: 768px)");
  const closeOnResize = () => { if (widerScreen.matches) setMobileFilters(null); };
  widerScreen.addEventListener("change", closeOnResize);
  return () => widerScreen.removeEventListener("change", closeOnResize);
 }, [mobileFiltersOpen]);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
 const [reminderDays,setReminderDays]=useState(7);
 const [hasLoaded,setHasLoaded]=useState(false);
 const [health,setHealth]=useState<Record<number,NetworkHealth>>({});
 useEffect(()=>{
  const controller=new AbortController();
  async function readHealth(){
   if(document.visibilityState==="hidden")return;
   try{
    const response=await fetch("/api/billing/admin/network-health",{credentials:"include",cache:"no-store",signal:controller.signal});
    if(!response.ok)throw Error();
    const report=await response.json();
    if(!controller.signal.aborted)setHealth(Object.fromEntries((report.items as NetworkHealth[]).map(item=>[item.environmentId,item])));
   }catch{if(!controller.signal.aborted)setHealth({});}
  }
  void readHealth();
  const timer=setInterval(()=>void readHealth(),30000);
  return()=>{clearInterval(timer);controller.abort();};
 },[revision]);
 const [query,setQuery]=useState(""),[filter,setFilter]=useState("all"),[filtersOpen,setFiltersOpen]=useState(false);
 const [sort,setSort]=useState("name"),[descending,setDescending]=useState(false),[pageSize,setPageSize]=useState("50"),[page,setPage]=useState(1);
 const {view,setView,selected:selection,setSelected:setSelection,toggle,setAll,selectionMode,setSelectionMode,hydrated}=useCollectionDisplay<number>("master-networks","row");
 useEffect(()=>{
  const controller=new AbortController();
  let inFlight=false;
  async function read(){
   if(inFlight||controller.signal.aborted)return;
   inFlight=true;setRefreshing(true);
   try{
    const response=await fetch("/api/billing/admin/networks"+(networkId?`?networkId=${networkId}`:""),{credentials:"include",cache:"no-store",signal:controller.signal});
    const body=await response.json();
    if(!response.ok)throw Error(body.message||"تعذر تحميل الشبكات.");
    if(controller.signal.aborted)return;
    setItems(body.items||[]);setReminderDays(body.reminderSettings?.expiryDays??7);
    setError("");setHasLoaded(true);
   }catch(reason){
    if(controller.signal.aborted)return;
    const message=reason instanceof Error?reason.message:"تعذر تحميل الشبكات.";
    setError(message);
   }finally{
    inFlight=false;
    if(!controller.signal.aborted){setLoading(false);setRefreshing(false);}
   }
  }
  const refreshVisible=()=>{if(document.visibilityState==="visible")void read();};
  void read();
  const timer=setInterval(refreshVisible,60000);
  document.addEventListener("visibilitychange",refreshVisible);
  return()=>{controller.abort();clearInterval(timer);document.removeEventListener("visibilitychange",refreshVisible);};
 },[revision,networkId]);
 const selected=networkId?items.find(item=>Number(item.id)===networkId):undefined;
 const matchesFilters=(item:NetworkRow)=>(subscriptionFilter==="all"||(subscriptionFilter==="active"?["current","soon"].includes(expiryState(item,reminderDays,now)):expiryState(item,reminderDays,now)==="expired"))
 &&matchesGateway(item,gatewayFilter)
 &&(tunnelFilter==="all"||(item.ovpn?.state??"pending")===tunnelFilter)
 &&(requestFilter==="all"||(requestFilter==="renewal"?Boolean(item.renewalRequest||item.upgradeRequest?.includeRenewal):Boolean(item.upgradeRequest)))
 &&(validityFilter==="all"||expiryState(item,reminderDays,now)===validityFilter)
 &&(serverFilter==="all"||item.databaseServerName===serverFilter)
 &&(readingFilter==="all"||(readingFilter==="fresh"?item.metricsStatus==="ok"&&!item.metricsStale:readingFilter==="failed"?item.metricsStatus==="unavailable":item.metricsStale))
 &&(connectionFilter==="all"||(connectionFilter.startsWith("issue:")
   ?networkIssues(item,health[item.environmentId??0]).some(issue=>issue.kind===connectionFilter.slice(6))
   :connectionState(item,health[item.environmentId??0])===connectionFilter))
 &&(linkMode==="all"||health[item.environmentId??0]?.connectionMode===linkMode)
 &&(setupFilter==="all"||(setupFilter==="failed"?connectionState(item,health[item.environmentId??0])==="setup_failed":setupFilter==="ready"?item.environmentStatus==="ready":connectionState(item,health[item.environmentId??0])==="setup"))
 &&matchesNetworkQuery(item,query);
 const baseItems=useMemo(()=>items.filter(matchesFilters),[items,query,subscriptionFilter,readingFilter,serverFilter,validityFilter,requestFilter,tunnelFilter,gatewayFilter,reminderDays,now,health,connectionFilter,linkMode,setupFilter]);
 const filtered=useMemo(()=>baseItems.filter(item=>filter==="all"||(filter==="follow-up"?networkIssues(item,health[item.environmentId??0]).length>0:operationalState(item,reminderDays,now)===filter)).sort((a,b)=>{
 if(filter==="follow-up"){
  const severity=(item:NetworkRow)=>networkIssues(item,health[item.environmentId??0])[0]?.severity??0;
  const priority=severity(b)-severity(a);
  if(priority)return priority;
 }
 if(sort==="expiry"){
 const left=a.expiresAt?Date.parse(a.expiresAt):NaN,right=b.expiresAt?Date.parse(b.expiresAt):NaN;
 if(!Number.isFinite(left)||!Number.isFinite(right))return Number.isFinite(left)?-1:Number.isFinite(right)?1:a.id-b.id;
 return (descending?right-left:left-right)||a.id-b.id;
 }
 const comparison=sort==="id"?a.id-b.id:sort==="subscribers"?(a.metrics?.totalSubscribers??-1)-(b.metrics?.totalSubscribers??-1):a.name.localeCompare(b.name,"ar");
 return descending?-comparison:comparison;
 }),[baseItems,filter,sort,descending,reminderDays,now,health]);
 const activeFilters = Object.values(networkFilters).filter((value) => value !== "all").length;
 const effectivePageSize=pageSize==="all"?Math.max(1,filtered.length):Number(pageSize);
 const pageCount=Math.max(1,Math.ceil(filtered.length/effectivePageSize));
 const currentPage=Math.min(page,pageCount);
 const visible=filtered.slice((currentPage-1)*effectivePageSize,currentPage*effectivePageSize);
 const allVisibleSelected=visible.length>0&&visible.every(item=>selection.has(item.id));
 const filterKey=networkFilterKey({query,filter,pageSize,...networkFilters});
 useEffect(()=>{
  if(lastFilterKey.current!==null&&lastFilterKey.current!==filterKey){
   setPage(1);
   setSelection(new Set());
  }
  lastFilterKey.current=filterKey;
 },[filterKey,setSelection]);

 useEffect(()=>{
  if(networkId)return;
  try{
   const raw=sessionStorage.getItem(networkReturnKey);
   if(!raw)return;
   const saved=JSON.parse(raw) as NetworkListReturn;
   lastFilterKey.current=networkFilterKey(saved);
   setQuery(saved.query);setFilter(saved.filter);setFiltersOpen(saved.filtersOpen);
   setNetworkFilters({
    subscriptionFilter:saved.subscriptionFilter??"all",readingFilter:saved.readingFilter??"all",serverFilter:saved.serverFilter??"all",
    validityFilter:saved.validityFilter??"all",requestFilter:saved.requestFilter??"all",tunnelFilter:saved.tunnelFilter??"all",gatewayFilter:saved.gatewayFilter??"all",
    connectionFilter:saved.connectionFilter??"all",linkMode:saved.linkMode??"all",setupFilter:saved.setupFilter??"all",
   });
   setSort(saved.sort);setDescending(saved.descending);setPageSize(saved.pageSize);setPage(saved.page);
   setReturnScroll(saved.scrollTop);
  }catch{/* List navigation still works when session storage is unavailable. */}
 },[networkId]);

 useEffect(()=>{
  if(networkId||!hasLoaded||!hydrated||returnScroll===null)return;
  const frame=requestAnimationFrame(()=>{
   const workspace=listRoot.current?.closest<HTMLElement>(".workspace-scroll");
   workspace?.scrollTo({top:returnScroll,behavior:"instant"});
   try{sessionStorage.removeItem(networkReturnKey);}catch{}
   setReturnScroll(null);
  });
  return()=>cancelAnimationFrame(frame);
 },[networkId,hasLoaded,hydrated,returnScroll]);

 function openNetwork(id:number){
  const saved:NetworkListReturn={
    query,filter,filtersOpen,sort,descending,pageSize,page:currentPage,...networkFilters,
   scrollTop:listRoot.current?.closest<HTMLElement>(".workspace-scroll")?.scrollTop??0,
  };
  try{sessionStorage.setItem(networkReturnKey,JSON.stringify(saved));}catch{}
  router.push("/Dashboard/networks/"+id);
 }
 const serverOptions=[{value:"all",label:"كل الخوادم"},...Array.from(new Set(items.map(item=>item.databaseServerName).filter((name):name is string=>Boolean(name)))).map(name=>({value:name,label:name}))];
 const gatewayGroups=useMemo(()=>{
  const groups=new Map<number,{id:number;name:string;networks:number;affectedNetworks:number;total:number;disconnected:number;unknown:number;unavailable:boolean;stale:boolean}>();
  for(const item of items){
   for(const gateway of item.ovpn?.gateways??[]){
    const current=groups.get(gateway.id)??{id:gateway.id,name:gateway.name,networks:0,affectedNetworks:0,total:0,disconnected:0,unknown:0,unavailable:false,stale:false};
    current.networks++;
    current.total+=gateway.total;
    current.affectedNetworks+=Number(gatewayAffected(gateway));
    current.disconnected+=gateway.disconnected;
    current.unknown+=gateway.unavailable||gateway.stale||gateway.pending?gateway.total:0;
    current.unavailable||=gateway.unavailable;
    current.stale||=gateway.stale;
    groups.set(gateway.id,current);
   }
  }
  return [...groups.values()].sort((a,b)=>b.affectedNetworks-a.affectedNetworks||a.name.localeCompare(b.name,"ar"));
 },[items]);
 function openGatewayAlert(id:number){
  setQuery("");setFilter("all");setNetworkFilters({...defaultNetworkFilters,gatewayFilter:"affected:"+id});setFiltersOpen(true);
 }

 function updateFilterField(key: keyof NetworkFilters, value: string) {
  if (mobileFiltersOpen) setMobileFilters((current) => current && { ...current, [key]: value });
  else setNetworkFilters((current) => ({ ...current, [key]: value }));
 }

 function toggleConnectionFilter(value: string) {
  setNetworkFilters((current) => ({ ...current, connectionFilter: current.connectionFilter === value ? "all" : value }));
 }
 const editableFilters = mobileFilters ?? networkFilters;
 const filterFields = <>
   <ProjectFilterGroup icon={CheckCircle2} title="الاشتراك" tone="subscription"><ProjectFilterChoices value={editableFilters.subscriptionFilter} onChange={(value) => updateFilterField("subscriptionFilter", value)} items={[{value:"all",label:"الكل",icon:Layers,accent:"text-blue-500"},{value:"active",label:"نشط",icon:CheckCircle2,accent:"text-emerald-600"},{value:"expired",label:"منتهي",icon:Clock3,accent:"text-amber-600"}]}/></ProjectFilterGroup>
   <ProjectFilterGroup icon={CalendarClock} title="صلاحية الاشتراك" tone="subscription"><ProjectDropdown compact bareOptionIcons value={editableFilters.validityFilter} onChange={(value) => updateFilterField("validityFilter", value)} options={[{value:"all",label:"كل الاشتراكات"},{value:"current",label:"ساري"},{value:"soon",label:"قريب من الانتهاء"},{value:"expired",label:"منتهي"},{value:"pending",label:"لم يبدأ"},{value:"other",label:"حالة أخرى أو موعد غير محدد"}]}/></ProjectFilterGroup>
   <ProjectFilterGroup icon={Activity} title="حداثة مؤشرات التشغيل" tone="connection"><ProjectDropdown compact bareOptionIcons value={editableFilters.readingFilter} onChange={(value) => updateFilterField("readingFilter", value)} options={[{value:"all",label:"كل القراءات"},{value:"fresh",label:"قراءة حديثة"},{value:"stale",label:"قديمة أو لم تصل"},{value:"failed",label:"تعذرت آخر قراءة"}]}/></ProjectFilterGroup>
   <ProjectFilterGroup icon={Router} title="اتصال OpenVPN" tone="connection">
    <ProjectDropdown compact bareOptionIcons value={editableFilters.tunnelFilter} onChange={(value) => updateFilterField("tunnelFilter", value)} options={[{value:"all",label:"كل حالات الاتصال"},...Object.entries(tunnelLabels).map(([value,status])=>({value,label:status.label,icon:Router}))]}/>
   </ProjectFilterGroup>
   <ProjectFilterGroup icon={Server} title="خادم اتصال CHR" tone="server">
    <ProjectDropdown compact searchable value={editableFilters.gatewayFilter} onChange={(value) => updateFilterField("gatewayFilter", value)} options={[{value:"all",label:"كل خوادم CHR"},...gatewayGroups.flatMap(gateway=>[{value:String(gateway.id),label:gateway.name,icon:Server},{value:"affected:"+gateway.id,label:"المتأثرة على "+gateway.name,icon:AlertTriangle}])]}/>
   </ProjectFilterGroup>
   <ProjectFilterGroup icon={Package} title="طلبات الاشتراك" tone="subscription">
    <ProjectDropdown compact bareOptionIcons value={editableFilters.requestFilter} onChange={(value) => updateFilterField("requestFilter", value)} options={[
     {value:"all",label:"كل الشبكات"},
     {value:"renewal",label:"لديها طلب تجديد"},
     {value:"upgrade",label:"لديها طلب ترقية"},
    ]}/>
   </ProjectFilterGroup>
   <ProjectFilterGroup icon={Database} title="خادم قاعدة البيانات" tone="server"><ProjectDropdown compact bareOptionIcons searchable value={editableFilters.serverFilter} onChange={(value) => updateFilterField("serverFilter", value)} options={serverOptions}/></ProjectFilterGroup>
   <ProjectFilterGroup icon={Activity} title="صحة الاتصال" tone="connection"><ProjectDropdown compact value={editableFilters.connectionFilter} onChange={(value) => updateFilterField("connectionFilter", value)} options={[{value:"all",label:"كل الحالات"},...Object.entries(healthLabels).map(([value,label])=>({value,label})),...issueOptions.map(({value,label})=>({value:"issue:"+value,label:"سبب المتابعة · "+label}))]}/></ProjectFilterGroup>
   <ProjectFilterGroup icon={Server} title="حالة البيئة" tone="server"><ProjectDropdown compact value={editableFilters.setupFilter} onChange={(value) => updateFilterField("setupFilter", value)} options={[{value:"all",label:"كل البيئات"},{value:"ready",label:"جاهزة"},{value:"setup",label:"قيد التجهيز"},{value:"failed",label:"متعثرّة"}]}/></ProjectFilterGroup>
   <ProjectFilterGroup icon={Router} title="طريقة الربط" tone="connection"><ProjectDropdown compact value={editableFilters.linkMode} onChange={(value) => updateFilterField("linkMode", value)} options={[{value:"all",label:"كل الطرق"},{value:"ovpn",label:"OpenVPN"},{value:"direct",label:"ربط مباشر"}]}/></ProjectFilterGroup>
 </>;
 const filterLabel = <>
   <ListFilter aria-hidden="true" className="text-[#547493] dark:text-blue-200" />
   <span>تصفية</span>
   {activeFilters > 0 && <span className="rounded-full bg-[#476b8f] px-1.5 text-white">{activeFilters}</span>}
 </>;
 const filterButtonLabel = activeFilters ? "تصفية الشبكات، الفلاتر المفعّلة " + activeFilters : "تصفية الشبكات";
 const filterActions = <>
   <ProjectDialog
     open={mobileFiltersOpen}
     title="تصفية الشبكات"
     placement="bottom"
     compact
     maxHeightClassName="max-h-[85dvh]"
     onClose={() => setMobileFilters(null)}
     trigger={<ProjectButton variant="ghost" className="h-9 gap-1 rounded-full px-1.5 py-0 text-[11px] md:hidden" aria-label={filterButtonLabel} onClick={() => setMobileFilters(networkFilters)}>{filterLabel}</ProjectButton>}
     footer={<>
       <ProjectButton variant="secondary" className="min-h-11 flex-1" disabled={!Object.values(editableFilters).some((value) => value !== "all")} onClick={() => setMobileFilters(defaultNetworkFilters)}>مسح التصفية</ProjectButton>
       <ProjectButton className="min-h-11 flex-1" onClick={() => { if (mobileFilters) setNetworkFilters(mobileFilters); setMobileFilters(null); }}>تطبيق</ProjectButton>
     </>}
   >
     <div className="grid min-w-0 items-start gap-4 [&_button]:min-h-11">{filterFields}</div>
   </ProjectDialog>
   <ProjectButton variant="ghost" className="hidden h-8 gap-1 rounded-full px-1.5 py-0 text-[11px] md:inline-flex" aria-label={filterButtonLabel} aria-expanded={filtersOpen} aria-controls={filtersOpen ? "master-network-filters" : undefined} onClick={() => setFiltersOpen(value => !value)}>
     {filterLabel}
     <ChevronDown aria-hidden="true" className={filtersOpen ? "rotate-180" : ""} />
   </ProjectButton>
 </>;
 const states=[
 {value:"all",title:"كل الشبكات",Icon:Layers,tone:"info" as const,ink:"text-blue-700 dark:text-blue-200"},
 {value:"active",title:"نشطة",Icon:CheckCircle2,tone:"success" as const,ink:"text-emerald-700 dark:text-emerald-200"},
 {value:"soon",title:"قريبة من الانتهاء",Icon:CalendarClock,tone:"warning" as const,ink:"text-orange-700 dark:text-orange-200"},
 {value:"expired",title:"منتهية",Icon:Clock3,tone:"warning" as const,ink:"text-amber-700 dark:text-amber-200"},
 {value:"pending",title:"لم يبدأ الاشتراك",Icon:Clock3,tone:"pending" as const,ink:"text-violet-700 dark:text-violet-300"},
 {value:"suspended",title:"موقوفة",Icon:Power,tone:"danger" as const,ink:"text-rose-700 dark:text-rose-200"}];
 return <div ref={listRoot} dir="rtl" className="space-y-4">
 {networkId&&<div className="flex justify-end"><ProjectButton variant="back" onClick={()=>router.push("/Dashboard/networks")}><ArrowRight aria-hidden="true"/>العودة إلى الشبكات</ProjectButton></div>}
 {!networkId&&<>
 <CollectionToolbar hostingerStyle responsive title="الشبكات" description="حالة الاشتراك والاتصال لكل شبكة" icon={Network} view={view} onViewChange={setView} selectionMode={selectionMode} onSelectionModeChange={value=>{setSelectionMode(value);if(!value)setSelection(new Set());}} selectionAcrossViews showSelectionControl selectionLabel="تحديد الشبكات" allSelected={allVisibleSelected} onToggleAll={()=>setAll(visible.map(item=>item.id),!allVisibleSelected)} query={query} onQueryChange={setQuery} searchPlaceholder="بحث بالاسم، المالك، رقم البيئة أو الرخصة" searchAction={filterActions} primaryAction={<ProjectButton variant="secondary" disabled={refreshing} onClick={()=>setRevision(value=>value+1)}><RefreshCw className={refreshing?'animate-spin':''}/>تحديث</ProjectButton>}/>
 {gatewayGroups.some(gateway=>gateway.affectedNetworks>0)&&<section aria-label="تنبيهات خوادم CHR" className="grid items-start gap-4 md:grid-cols-2">
  {gatewayGroups.filter(gateway=>gateway.affectedNetworks>0).map(gateway=><ProjectInfoCard key={gateway.id} tone={gateway.unavailable||gateway.stale?"warning":"danger"} className="min-w-0 space-y-3">
   <h2 className="flex min-w-0 items-center gap-2 font-semibold"><ProjectCardIcon icon={Server} tone={gateway.unavailable||gateway.stale?"warning":"danger"}/><span className="break-words">{gateway.name}</span></h2>
   <p className="text-sm">{gateway.unavailable?"تعذّر فحص خادم CHR":gateway.stale?"قراءة CHR قديمة":"انقطاع أنفاق OpenVPN"}</p>
   <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs"><span className="flex items-center gap-1"><Network className="size-4 text-blue-500"/>{gateway.affectedNetworks} شبكات متأثرة</span>{gateway.disconnected>0&&<span className="flex items-center gap-1"><WifiOff className="size-4 text-rose-500"/>{gateway.disconnected} أجهزة NAS منقطعة</span>}{gateway.unknown>0&&<span className="flex items-center gap-1"><AlertTriangle className="size-4 text-amber-500"/>{gateway.unknown} أجهزة تحتاج تحققًا</span>}</div>
   <ProjectButton variant="secondary" onClick={()=>openGatewayAlert(gateway.id)}><Eye/>عرض الشبكات المتأثرة</ProjectButton>
  </ProjectInfoCard>)}
 </section>}
  {filtersOpen && !mobileFiltersOpen && <div id="master-network-filters" className="hidden min-w-0 items-start gap-4 rounded-2xl border border-slate-200 p-3 dark:border-white/10 md:grid md:grid-cols-2 xl:grid-cols-3">
    {filterFields}
    {(activeFilters > 0 || query || filter !== "all") && <ProjectButton variant="ghost" onClick={() => { setNetworkFilters(defaultNetworkFilters); setQuery(""); setFilter("all"); }}>مسح التصفية</ProjectButton>}
  </div>}
 <div className="flex flex-wrap gap-2"><ProjectButton variant="secondary" aria-pressed={filter==="follow-up"} onClick={()=>setFilter(filter==="follow-up"?"all":"follow-up")}>تحتاج انتباهًا</ProjectButton><ProjectButton variant="secondary" aria-pressed={connectionFilter==="setup"} onClick={()=>toggleConnectionFilter("setup")}>قيد التجهيز</ProjectButton><ProjectButton variant="secondary" aria-pressed={connectionFilter==="empty"} onClick={()=>toggleConnectionFilter("empty")}>لا توجد أجهزة NAS</ProjectButton></div>
 <div role="group" aria-label="تصفية حسب حالة الشبكة" className="grid items-stretch gap-4 min-[480px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
 {states.map(({value,title,Icon,tone,ink})=>{const count=value==="all"?baseItems.length:baseItems.filter(item=>operationalState(item,reminderDays,now)===value).length,percent=baseItems.length?Math.round(count/baseItems.length*100):0;
 return <ProjectButton key={value} variant="secondary" aria-pressed={filter===value} onClick={()=>setFilter(current=>current===value?"all":value)} className="group !h-auto !min-h-0 !w-full !justify-start !rounded-[18px] !border-0 !bg-transparent !p-0 !shadow-none">
 <ProjectInfoCard tone={tone} className={`!min-h-[130px] !w-full !border-t-[3px] !p-4 text-right transition-transform group-hover:-translate-y-1 motion-reduce:transform-none ${ink} ${filter===value?"ring-2 ring-slate-400 shadow-md dark:ring-blue-300/70":""}`}>
 <span className="flex items-start justify-between gap-2"><span className="text-[11px] font-semibold">{title}</span><Icon className="h-5 w-5"/></span>
 <span className="mt-3 flex items-baseline gap-1.5"><b className="text-2xl tabular-nums">{count.toLocaleString("ar")}</b><span className="text-xs">شبكة</span>{filter===value&&<span className="mr-auto flex items-center gap-1 text-[10px]"><CheckCircle2 className="size-3.5"/>محدد</span>}</span>
 <span className="mt-3 block h-1 rounded-full bg-slate-200 dark:bg-white/10"><span className="block h-full rounded-full bg-current" style={{width:percent+"%"}}/></span><span className="mt-1 block text-[10px]">{percent.toLocaleString("ar")}٪</span>
 </ProjectInfoCard></ProjectButton>})}
 </div>
 <div className="grid min-w-0 items-center gap-3 rounded-2xl border border-[#d7e2ed] bg-white p-3 dark:border-white/[.12] dark:bg-[#10243a] lg:grid-cols-[minmax(180px,.8fr)_minmax(0,1.4fr)_minmax(180px,.8fr)]">
 <div role="status" className="flex min-w-0 items-center gap-3"><Network className="size-5 shrink-0 text-slate-500"/><div className="min-w-0 flex-1"><p className="text-[11px] font-semibold">ملفات الشبكات</p><p className="text-[10px] text-slate-500 dark:text-slate-400">{filtered.length!==items.length?`من أصل ${items.length.toLocaleString("ar")} شبكة`:"الشبكات التي اكتمل تجهيزها"}</p></div><strong className="text-2xl tabular-nums">{filtered.length.toLocaleString("ar")}</strong></div>
 <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10 lg:border-r lg:border-t-0 lg:pr-3 lg:pt-0"><span className="flex items-center gap-1.5 text-[11px]"><ArrowUpDown className="size-4"/>الترتيب</span><ProjectDropdown compact bareOptionIcons className="min-w-0 flex-1 lg:max-w-[260px]" value={sort} onChange={setSort} options={[{value:"expiry",label:"موعد انتهاء الاشتراك",icon:CalendarClock},{value:"name",label:"اسم الشبكة",icon:Network},{value:"id",label:"معرّف الشبكة",icon:Hash},{value:"subscribers",label:"عدد مشتركي PPPoE",icon:Users}]}/><ProjectButton variant="secondary" size="icon" aria-label={descending?"ترتيب تصاعدي":"ترتيب تنازلي"} onClick={()=>setDescending(value=>!value)}><ArrowUpDown className="h-4 w-4"/></ProjectButton></div>
 <div className="flex min-w-0 items-center justify-between gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10 lg:border-r lg:border-t-0 lg:pr-3 lg:pt-0"><span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-slate-600 dark:text-slate-300"><Rows3 aria-hidden="true" className="h-4 w-4 shrink-0"/>عدد العناصر</span><ProjectDropdown bareOptionIcons value={pageSize} onChange={setPageSize} compact className="w-[124px] max-w-full" placeholder="العدد" options={[{value:"50",label:"50 عنصرًا"},{value:"100",label:"100 عنصر"},{value:"150",label:"150 عنصر"},{value:"all",label:"كل النتائج"}]}/></div>
 </div>
 {gatewayFilter!=="all"&&<div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs dark:border-amber-400/20 dark:bg-amber-500/10"><Server className="size-4 text-amber-600"/><span>{gatewayFilter.startsWith("affected:")?"الشبكات المتأثرة على ":"الشبكات المرتبطة بـ "}{gatewayGroups.find(gateway=>gateway.id===Number(gatewayFilter.replace("affected:","")))?.name??"CHR"}</span><ProjectButton variant="ghost" onClick={()=>setNetworkFilters((current) => ({ ...current, gatewayFilter: "all" }))}><X/>مسح</ProjectButton></div>}
 <BulkSelectionBar count={selection.size} noun="الشبكات" allSelected={allVisibleSelected} onToggleAll={()=>setAll(visible.map(item=>item.id),!allVisibleSelected)} onClearSelection={()=>setSelection(new Set())}/>
 {hasLoaded&&error&&<ProjectInfoCard tone="warning" role="status">تعذر تحديث القائمة. تُعرض آخر بيانات متاحة.</ProjectInfoCard>}
 {loading?<CollectionState loading>جارٍ تحميل الشبكات…</CollectionState>:error&&!hasLoaded?<CollectionState><p role="alert">{error}</p><ProjectButton onClick={()=>setRevision(value=>value+1)}>إعادة المحاولة</ProjectButton></CollectionState>:!filtered.length?<CollectionState>لا توجد شبكات مطابقة.</CollectionState>:<CollectionGrid className={view==="row"?"!grid-cols-1":""}>{visible.map(item=>{
  const reading=health[item.environmentId??0],state=connectionState(item,reading);
  const issue=networkIssues(item,reading)[0];
  const latestApiIncident=reading?.api.incidents?.[0];
  const connected=reading?.connectionMode==="direct"?reading.api.connected:reading?.ovpn.connected;
  const count=reading?.nasCount??0;
  const measured=count>0&&connected!=null&&!["unknown","stale","setup","setup_failed"].includes(state);
  const expiry=expiryState(item,reminderDays,now);
  const StatusIcon=state==="healthy"?CheckCircle2:state==="disconnected"?WifiOff:Activity;
  return <CollectionCard key={item.id} hostingerStyle selectionMode={selectionMode} selected={selection.has(item.id)} onToggle={()=>toggle(item.id)} onOpen={()=>openNetwork(item.id)}>
   <button type="button" onClick={event=>{event.stopPropagation();if(selectionMode)toggle(item.id);else openNetwork(item.id);}} aria-label={`عرض بيانات ${item.name}`} className={`w-full items-center gap-3 rounded-xl text-right ${view==="row"?"grid sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_auto]":"grid grid-cols-[minmax(0,1fr)_auto]"}`}>
    <span className="flex min-w-0 items-center gap-2"><ProjectCardIcon icon={Network}/><span className="min-w-0"><strong className="block break-words text-sm">{item.name}</strong><small className="block break-words text-slate-500 dark:text-slate-400">{item.ownerName||"مالك غير محدد"} · <bdi>{item.environmentId!=null?`ENV-${item.environmentId}`:`#${item.id}`}</bdi></small></span></span>
    <span className="flex items-center gap-1.5 text-xs"><StatusIcon className={`size-4 shrink-0 ${state==="healthy"?"text-emerald-600":"text-amber-600"}`}/>{healthLabels[state]}</span>
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"><span className="inline-flex items-center gap-1"><CalendarClock className="size-4 text-blue-500"/>{subscriptionLabels[expiry]}</span>{count>0&&<span className="inline-flex items-center gap-1"><Router className="size-4 text-violet-500"/><bdi>{measured?connected:"—"}/{count}</bdi> NAS</span>}</span>
    <span className="flex justify-end"><Eye className="size-4 text-blue-600 dark:text-blue-300"/></span>
   </button>
   {(issue||reading?.checkedAt)&&<div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-xs dark:border-white/10">{issue&&<span className="break-words text-amber-700 dark:text-amber-300">{issue.reason}{issue.affected? ` · ${issue.affected}${count>0?` من ${count}`:""} NAS`:""}</span>}{reading?.checkedAt&&<span className="text-slate-500 dark:text-slate-300">آخر فحص · {date(reading.checkedAt)}</span>}</div>}
   {latestApiIncident&&<p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">{latestApiIncident.name} · {latestApiIncident.recoveredAt?"عاد اتصال API":"آخر فشل API رُصد"} · {date(latestApiIncident.recoveredAt??latestApiIncident.lastFailureAt)}</p>}
  </CollectionCard>;
 })}</CollectionGrid>}
 <div className="flex items-center justify-between"><ProjectButton variant="secondary" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>السابق</ProjectButton><span className="text-xs">{currentPage} / {pageCount}</span><ProjectButton variant="secondary" disabled={currentPage===pageCount} onClick={()=>setPage(currentPage+1)}>التالي</ProjectButton></div>
 </>}
 {networkId&&loading&&<CollectionState loading>جارٍ تحميل ملف الشبكة…</CollectionState>}
 {networkId&&!loading&&!selected&&<CollectionState>{error?<><p role="alert">{error}</p><ProjectButton onClick={()=>setRevision(value=>value+1)}>إعادة المحاولة</ProjectButton></>:"الشبكة غير موجودة أو غير متاحة."}</CollectionState>}
 {selected&&<NetworkDetails item={selected} health={health[selected.environmentId??0]} days={reminderDays} now={now} error={error} refreshing={refreshing} onRefresh={()=>setRevision(value=>value+1)}/>}
 </div>;
}

function UsageBar({title,used,limit}:{title:string;used?:number;limit?:number}){
 const fraction=typeof used==="number"&&typeof limit==="number"&&limit>0?Math.min(100,Math.round(used/limit*100)):null;
 return <div className="space-y-2">
  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
   <h4 className="font-semibold">{title}</h4>
   <span>{used?.toLocaleString("ar")??"القراءة غير متاحة"}{limit===0?" · غير محدود":typeof limit==="number"?" / "+limit.toLocaleString("ar"):" · الحد غير متاح"}</span>
  </div>
  {fraction!==null&&<div role="progressbar" aria-label={title} aria-valuenow={fraction} aria-valuetext={used+" من "+limit} className="h-2 overflow-hidden rounded-full bg-blue-100 dark:bg-white/10"><div className={`h-full rounded-full ${fraction>=100?"bg-amber-500":"bg-blue-600"}`} style={{width:fraction+"%"}}/></div>}
 </div>;
}

function observedDuration(seconds:number){
 const minutes=Math.floor(Math.max(0,seconds)/60);
 return minutes<1?"أقل من دقيقة":minutes<60?minutes+" دقيقة":Math.floor(minutes/60)+" ساعة"+(minutes%60?" و "+minutes%60+" دقيقة":"");
}

const observedLabels={connected:"متصل",disconnected:"منقطع",unknown:"تعذّر التحقق"};
function TunnelTimeline({tunnel,events,now}:{tunnel:Tunnel;events:ConnectionEvent[];now:number}){
 const start=now-86400000;
 const ordered=events.filter(event=>event.tunnelId===tunnel.tunnelId&&Date.parse(event.at)<=now).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const marks:Array<{at:number;state:ConnectionEvent["state"]}>=[{at:start,state:"unknown"}];
 for(const event of ordered){
  const at=Date.parse(event.at);
  if(at<=start)marks[0]={at:start,state:event.state};
  else marks.push({at,state:event.state});
 }
 // A successful observation is evidence only until the monitoring freshness limit.
 const readAt=Date.parse(tunnel.readAt??"");
 if(Number.isFinite(readAt)&&readAt+180000<now){
  marks.push({at:Math.max(start,readAt+180000),state:"unknown"});
  marks.sort((a,b)=>a.at-b.at);
 }
 const segments=marks.map((mark,index)=>({...mark,end:marks[index+1]?.at??now})).filter(mark=>mark.end>mark.at);
 return <div className="space-y-1.5">
  <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10" dir="ltr" aria-label={"سجل اتصال "+tunnel.name+" خلال 24 ساعة"}>
   {segments.map((segment,index)=><span key={index} className="block h-full min-w-0 shrink-0 [&>span]:h-full [&>span]:w-full" style={{width:((segment.end-segment.at)/86400000*100)+"%"}}>
    <ProjectTooltip label={observedLabels[segment.state]+" · "+date(new Date(segment.at).toISOString())+" — "+date(new Date(segment.end).toISOString())}>
     <span className={"block h-full w-full "+(segment.state==="connected"?"bg-emerald-500":segment.state==="disconnected"?"bg-rose-500":"bg-slate-300 dark:bg-slate-600")}/>
    </ProjectTooltip>
   </span>)}

  </div>
  <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400"><span>منذ 24 ساعة</span><span>الآن</span></div>
 </div>;
}

function NetworkDetails({item,health,days,now,error,refreshing,onRefresh}:{item:NetworkRow;health?:NetworkHealth;days:number;now:number;error:string;refreshing:boolean;onRefresh:()=>void}){
 const [notice,setNotice]=useState({message:"",error:"",warning:""});
 const [checking,setChecking]=useState(false),[diagnosing,setDiagnosing]=useState(false);
 async function diagnose(){
  if(diagnosing||!item.environmentId)return;
  setDiagnosing(true);
  try{
   const response=await fetch(`/api/billing/admin/network-health/${item.environmentId}/check`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:"{}"});
   const payload=await response.json();
   if(!response.ok)throw Error(payload.message||"تعذر طلب التشخيص.");
   setNotice({message:payload.message,error:"",warning:""});
   onRefresh();
   document.getElementById("network-ovpn")?.scrollIntoView({block:"start"});
  }catch(error){setNotice({message:"",error:error instanceof Error?error.message:"تعذر طلب التشخيص.",warning:""});}
  finally{setDiagnosing(false);}
 }
 const [checkSummary,setCheckSummary]=useState("");
 const [checkWaitUntil,setCheckWaitUntil]=useState(0);
 const [checkClock,setCheckClock]=useState(()=>Date.now());
 useEffect(()=>{
  if(!checkWaitUntil)return;
  const timer=setInterval(()=>{const current=Date.now();setCheckClock(current);if(current>=checkWaitUntil)clearInterval(timer);},1000);
  return ()=>clearInterval(timer);
 },[checkWaitUntil]);
 const checkWait=Math.max(0,Math.ceil((checkWaitUntil-checkClock)/1000));
 const [recoveryOpen,setRecoveryOpen]=useState(false);
 const [historyNas,setHistoryNas]=useState("all");
 const [historyLimit,setHistoryLimit]=useState(20);
 const expiry=expiryState(item,days,now);
 const ovpn=item.ovpn;
 const tunnelStatus=ovpn?.state??"pending";
 const tunnelDisplay=tunnelLabels[tunnelStatus];
 const direct=health?.connectionMode==="direct";
 const connectionTotal=health?.nasCount??ovpn?.total??0;
 const connectedNas=direct?health?.api.connected:ovpn?.connected;
 const connectionPercent=connectionTotal>0&&connectedNas!=null&&(direct?health?.state!=="stale"&&health?.state!=="unknown":hasTunnelReading(tunnelStatus))
  ?Math.round(100*connectedNas/connectionTotal):null;
 const connectionInk=tunnelStatus==="connected"?"text-emerald-600 dark:text-emerald-300":tunnelStatus==="disconnected"?"text-rose-600 dark:text-rose-300":tunnelDisplay.tone==="warning"?"text-amber-700 dark:text-amber-300":"text-sky-600 dark:text-sky-300";
 const ConnectionIcon=tunnelStatus==="connected"?CheckCircle2:tunnelStatus==="disconnected"?WifiOff:tunnelDisplay.tone==="warning"?AlertTriangle:Router;
 const tunnels=[...(ovpn?.tunnels??[])].sort((left,right)=>Number(left.state==="connected")-Number(right.state==="connected"));
 const history=ovpn?.history??[];
 const filteredHistory=history.filter(event=>historyNas==="all"||String(event.tunnelId)===historyNas);
 const affectedGateways=Array.from(new Set(tunnels.filter(tunnel=>tunnel.state==="disconnected").map(tunnel=>tunnel.gateway)));

 const environment=item.environmentStatus?label(item.environmentStatus):"لم تُجهّز";
 const readAt=Date.parse(item.metricsReadAt??"");
 const elapsed=Number.isFinite(readAt)?Math.max(0,Math.floor((now-readAt)/60000)):null;
 const reading=elapsed===null?readingLabel(item):`${readingLabel(item)} · آخر قراءة منذ ${elapsed.toLocaleString("ar")} دقيقة`;
 const stale=item.metricsStale||item.metricsStatus==="unavailable";
 const metrics=item.metrics;
 const limit=item.planLimits;
 const alerts=[
  ...(expiry==="expired"||expiry==="soon"?[{text:expiry==="expired"?"انتهى اشتراك الشبكة":"اقترب موعد انتهاء الاشتراك",href:"#network-subscription"}]:[]),
  ...(!stale&&limit&&limit.nas>0&&metrics&&metrics.totalNas>=limit.nas?[{text:"بلغت الشبكة حد أجهزة NAS",href:"#network-subscription"}]:[]),
  ...(!stale&&limit&&limit.pppoe>0&&typeof metrics?.totalPppoeAccounts==="number"&&metrics.totalPppoeAccounts>=limit.pppoe?[{text:"بلغت الشبكة حد حسابات PPPoE",href:"#network-subscription"}]:[]),
  ...(item.metricsReadAt&&stale||item.metricsStatus==="unavailable"?[{text:"تأخرت مؤشرات التشغيل أو تعذرت قراءتها",href:"#network-overview"}]:[]),
 ];
 let portal:string|undefined;
 try{const url=new URL(item.systemUrl??"");if(item.environmentStatus==="ready"&&["https:","http:"].includes(url.protocol)&&!url.username&&!url.password)portal=url.href;}catch{/* Missing or invalid environment URL. */}
 async function checkConnection(){
  if(checking||checkWait)return;
  setChecking(true);setCheckSummary("");setNotice({message:"",error:"",warning:""});
  try{
   const response=await fetch("/api/billing/admin/networks/"+encodeURIComponent(item.slug)+"/connection-check",{method:"POST",credentials:"include",cache:"no-store",headers:{"Content-Type":"application/json"},body:"{}"});
   const payload=await response.json();
   const wait=Number(payload.retryAfter);
   if(Number.isFinite(wait)&&wait>0){setCheckWaitUntil(Date.now()+wait*1000);setCheckClock(Date.now());}
   if(!response.ok){
    if(response.status===429){setNotice({message:"",error:"",warning:payload.message});return;}
    throw Error(payload.message||"تعذر فحص الاتصال.");
   }
   const unavailable=payload.results?.filter((result:{status:string})=>result.status==="unavailable").length??0;
   const message="اكتمل فحص الاتصال · "+date(payload.completedAt);
   const checked=payload.results?.filter((result:{cached:boolean})=>!result.cached).length??0;
   setCheckSummary(message+" · فُحص "+checked+" خوادم"+(unavailable?" · تعذّر فحص "+unavailable:""));
   setNotice(unavailable?{message:"",error:"",warning:"تعذّر فحص "+unavailable+" من خوادم CHR. راجع حالة الاتصال المحدّثة."}:{message,error:"",warning:""});
  }catch(error){setNotice({message:"",warning:"",error:error instanceof Error?error.message:"تعذر فحص الاتصال."});}
  finally{setChecking(false);onRefresh();}
 }
 async function copy(value:string,message:string){
  try{
   await copyNetworkValue(value);
   setNotice({message,error:"",warning:""});
  }catch{setNotice({message:"",error:"تعذر النسخ في هذا المتصفح.",warning:""});}
 }
 const summary=[`الشبكة: ${item.name}`,`الرخصة: ${item.licenseNumber||"غير متاحة"}`,`الاشتراك: ${subscriptionLabels[expiry]}`,`البيئة: ${environment}`,`OpenVPN: ${tunnelDisplay.label}`,`قاعدة البيانات: ${label(item.databaseStatus)}`,`FreeRADIUS: ${label(item.radiusStatus)}`,`آخر قراءة: ${date(item.metricsReadAt)} · ${readingLabel(item)}`].join("\n");
 return <section aria-label="ملف الشبكة" className="space-y-4">
  <FloatingNotice {...notice} onDismiss={()=>setNotice({message:"",error:"",warning:""})}/>
  {recoveryOpen&&<NetworkAccessRecovery slug={item.slug} networkName={item.name} copy={copy} onClose={()=>setRecoveryOpen(false)}/>}
  <ProjectInfoCard tone="info" className="flex flex-wrap items-start justify-between gap-4">
   <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center gap-2"><ProjectCardIcon icon={Network}/><h1 className="break-words text-xl font-bold">{item.name}</h1></div>
    <div className="flex flex-wrap items-center gap-3 text-sm"><span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold ${connectionInk}`}><Hash className="size-4"/>{item.id}</span><span className="flex items-center gap-1.5"><UserRound className="size-4 text-violet-500"/>{item.ownerName||"المالك غير محدد"}</span></div>
    <EnvironmentNumber id={item.environmentId} onCopy={value=>void copy(value,"نُسخ رقم البيئة.")}/>
    <p className="flex items-center gap-1.5 text-xs"><Server className="size-4 text-blue-500"/>{item.hostingName||"الاستضافة غير محددة"}</p>
    {portal&&<div className="flex flex-wrap items-center gap-2 text-xs"><bdi className="break-all">{portal}</bdi><ProjectButton variant="ghost" onClick={()=>void copy(portal,"نُسخ رابط البوابة.")}><Copy/>نسخ الرابط</ProjectButton></div>}
    {item.licenseNumber&&<div className="flex flex-wrap items-center gap-2 text-xs">الرخصة <bdi className="break-all font-mono">{item.licenseNumber}</bdi><ProjectButton variant="ghost" aria-label="نسخ الرخصة" onClick={()=>void copy(item.licenseNumber,"تم نسخ رقم الرخصة.")}><Copy className="size-4"/></ProjectButton></div>}
   </div>
   <div className="flex flex-wrap items-center gap-2">
    {portal&&<ProjectButton onClick={()=>window.open(portal,"_blank","noopener,noreferrer")}><ExternalLink className="size-4"/>فتح واجهة الشبكة</ProjectButton>}
    {item.environmentStatus==="ready"&&<ProjectButton variant="secondary" onClick={()=>setRecoveryOpen(true)}><KeyRound className="size-4 text-violet-600 dark:text-violet-300"/>إعادة تعيين كلمة المرور</ProjectButton>}
    {item.environmentStatus==="ready"&&<ProjectButton variant="secondary" disabled={diagnosing} onClick={()=>void diagnose()}><Activity/>{diagnosing?"جارٍ طلب التشخيص…":"تشخيص"}</ProjectButton>}
    <ProjectButton variant="secondary" onClick={()=>void copy(summary,"تم نسخ ملخص الشبكة.")}><Copy className="size-4"/>نسخ ملخص الشبكة</ProjectButton>
    <ProjectButton variant="ghost" disabled={refreshing} onClick={onRefresh}><RefreshCw className={`size-4 ${refreshing?"animate-spin":""}`}/>تحديث</ProjectButton>
   </div>
  </ProjectInfoCard>
  <div id="network-connection" aria-label="حالة الشبكة" className="space-y-3">
   <ProjectInfoCard tone={tunnelDisplay.tone} className="flex min-w-0 flex-wrap items-center gap-4 sm:flex-nowrap sm:gap-5">
    <ConnectionRing label="نسبة أجهزة NAS المتصلة" percent={connectionPercent} tone={connectionInk} className="sm:size-24"/>
    <div className="min-w-0 flex-1 space-y-2">
     <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-xs"><ConnectionIcon className={`size-4 shrink-0 ${connectionInk}`}/>{health?.connectionMode==="direct"?"اتصال الشبكة بالربط المباشر":"اتصال الشبكة عبر OpenVPN"}</p>
      {item.environmentStatus==="ready"&&(ovpn?.total??0)>0&&<ProjectButton variant="secondary" disabled={checking||checkWait>0} onClick={()=>void checkConnection()}><RefreshCw className={checking?"animate-spin":""}/>{checking?"جارٍ الفحص…":checkWait>0?"إعادة الفحص بعد "+checkWait+" ث":"فحص الاتصال الآن"}</ProjectButton>}
     </div>
     <h2 className={`text-lg font-bold ${connectionInk}`}>{healthLabels[connectionState(item,health)]}</h2>
     {checkSummary&&<p role="status" className="text-xs">{checkSummary}</p>}
     {connectionPercent!==null&&<p className="text-sm"><bdi className="font-semibold">{connectedNas} / {connectionTotal}</bdi> أجهزة NAS متصلة</p>}
     {!direct&&ovpn&&hasTunnelReading(tunnelStatus)&&<div className="flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-emerald-500/10 px-2 py-1 text-emerald-700 dark:text-emerald-300">متصل {ovpn.connected}</span><span className="rounded-full bg-rose-500/10 px-2 py-1 text-rose-700 dark:text-rose-300">منقطع {ovpn.disconnected}</span></div>}
     {tunnelStatus==="partial"&&affectedGateways.length>0&&<p className="break-words text-xs">أجهزة متأثرة على خوادم الاتصال · {affectedGateways.join("، ")}</p>}
     <p className="text-xs">FreeRADIUS · {label(item.radiusStatus)}</p>
     {(direct?health?.checkedAt:ovpn?.readAt)&&<p className="text-xs">آخر فحص · {date((direct?health?.checkedAt:ovpn?.readAt)??null)}</p>}
     {tunnels.length>0&&<a href="#network-ovpn" className="inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-4"><Router className="size-3.5"/>عرض الربط</a>}
    </div>
   </ProjectInfoCard>
  </div>
  {error&&<ProjectInfoCard tone="warning"><p role="alert">{error} · تُعرض آخر بيانات متاحة.</p></ProjectInfoCard>}
  {alerts.length>0&&<ProjectInfoCard tone="warning">
   <h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={AlertTriangle} tone="warning"/>تنبيهات تحتاج متابعة</h2>
   <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">{alerts.map(alert=><li key={alert.text}><a className="underline underline-offset-4" href={alert.href}>{alert.text}</a></li>)}</ul>
  </ProjectInfoCard>}
  <div className="grid items-start gap-4 lg:grid-cols-2">
   <section id="network-subscription" className="scroll-mt-4"><ProjectInfoCard className="space-y-4">
    <h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={Package}/>الاشتراك وحدود الخطة</h2>
    <SubscriptionDates item={item} days={days} now={now}/>
    <UsageBar title="حسابات PPPoE" used={metrics?.totalPppoeAccounts} limit={limit?.pppoe}/>
    <UsageBar title="أجهزة NAS" used={metrics?.totalNas} limit={limit?.nas}/>
   </ProjectInfoCard></section>
   <section><ProjectInfoCard className="space-y-3">
    <h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={Database}/>قاعدة البيانات</h2>
    <DatabaseActions item={item} copy={value=>void copy(value,"نُسخ اسم قاعدة البيانات.")}/>
    <dl className="grid gap-3 text-xs sm:grid-cols-2">
     <div><dt>خادم البيانات</dt><dd>{item.databaseServerName||"غير محدد"}</dd></div>
     <div><dt>حالة الاتصال</dt><dd>{health?.database?.state==="ok"?"سليم":label(item.databaseStatus)}</dd></div>
    </dl>
   </ProjectInfoCard></section>
  </div>
  <ProjectInfoCard className="space-y-2">
   <h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={Server}/>التجهيز</h2><p className="text-sm">{environment}</p>
   {item.provisioningStep&&<p className="text-xs">آخر مرحلة · <bdi>{item.provisioningStep}</bdi></p>}
   {item.provisioningError&&<p className="text-xs text-rose-700 dark:text-rose-300"><bdi>{item.provisioningError}</bdi></p>}
   {item.provisioningStatus==="failed"&&<a className="text-xs underline" href="/Dashboard/subscriptions/provisioning">متابعة طلب التجهيز</a>}
  </ProjectInfoCard>
  <section id="network-overview" className="scroll-mt-4">
   <ProjectInfoCard className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={Activity} tone="info"/>الحسابات والجلسات</h2><span className={`text-xs ${stale?"text-amber-700 dark:text-amber-300":"text-slate-500 dark:text-slate-400"}`}>{reading}</span></div>
    <div className="grid gap-3 sm:grid-cols-2">
     <ConnectionChart title="حسابات PPPoE" connected={metrics?.connectedPppoeAccounts} total={metrics?.totalPppoeAccounts} sessions={metrics?.activeSessions} Icon={Radio} tone="text-emerald-600 dark:text-emerald-300"/>
     <ConnectionChart title="حسابات الهوتسبوت" connected={metrics?.connectedHotspotAccounts} total={metrics?.totalHotspotAccounts} sessions={metrics?.hotspotSessions} Icon={Wifi} tone="text-violet-600 dark:text-violet-300"/>
    </div>
    {metrics&&<dl className="grid gap-3 sm:grid-cols-3">{[
     {title:"ملفات مشتركي PPPoE",value:metrics.totalSubscribers,Icon:Users,tone:"info"},
     {title:"المشتركون المتصلون",value:metrics.connectedSubscribers,Icon:Wifi,tone:"success"},
     {title:"مشتركون جدد خلال 24 ساعة",value:metrics.newSubscribers24h,Icon:Activity,tone:"connections"},
    ].map(({title,value,Icon,tone})=><div key={title} className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 p-2 dark:border-white/10"><ProjectCardIcon icon={Icon} tone={tone as InfoCardTone}/><div><dt className="text-xs">{title}</dt><dd className="font-semibold tabular-nums">{value?.toLocaleString("ar")??"—"}</dd></div></div>)}</dl>}
   </ProjectInfoCard>
  </section>
  <section id="network-ovpn" className="scroll-mt-4">
   <ProjectInfoCard className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={Router}/>تشخيص اتصال أجهزة NAS</h2><span className="text-xs text-slate-500 dark:text-slate-400">سجل مرئي لآخر 24 ساعة</span></div>
    {health?.queued&&<p role="status" className="text-xs">طلب الفحص قيد الانتظار · النتائج المعروضة من آخر قراءة.</p>}
    <div className="flex flex-wrap gap-3 text-[11px]"><span className="text-emerald-700 dark:text-emerald-300">● متصل</span><span className="text-rose-700 dark:text-rose-300">● منقطع</span><span className="text-slate-500 dark:text-slate-400">● غير مؤكد أو لم يُرصد</span></div>
    {item.environmentId!=null&&tunnels.length>0&&<div className="flex flex-wrap items-center gap-2 text-xs">
     <span>تسميات RADIUS للتجهيز الجديد</span>
     {["auth","acct","nonat"].map(kind=>{const name=`rl-e${item.environmentId}-radius-${kind}`;return <ProjectButton key={kind} variant="ghost" aria-label={`نسخ ${name}`} onClick={()=>void copy(name,"نُسخ اسم القاعدة.")}><bdi dir="ltr">{name}</bdi><Copy className="size-3.5"/></ProjectButton>;})}
    </div>}
    {health?.nasInventory.length? <ul className="grid gap-3 sm:grid-cols-2">{health.nasInventory.map(nas=>{
     const api=health.api.devices.find(device=>device.id===nas.id),tunnel=health.ovpn.tunnels?.find(device=>device.nasId===nas.id);
     const usable=health.database?.state==="ok"&&health.api.usable!==false;
     const link=health.connectionMode==="direct"?usable&&api?.state==="ok":tunnel?.state==="connected";
     const apiResult=nas.enabled?describeNasApi(api,usable):"الجهاز متوقف";
     const diagnostic=!nas.enabled?"متوقف":!usable?"بانتظار قراءة حديثة":nas.configured===false?"التجهيز غير مكتمل":link?nas.authenticatedAt&&nas.accountedAt?"رُصدت مصادقة ومحاسبة RADIUS":"متصل · بانتظار تحقق RADIUS":tunnel?.state==="disconnected"?"النفق منقطع":"بانتظار الاتصال";
     const action=!nas.enabled?null:!usable?"أعد الفحص للحصول على قراءة حديثة.":tunnel?.state==="disconnected"?"راجع جلسة OpenVPN على بوابة CHR.":api?.state==="failed"?"تحقق من منفذ API المعتمد وتفعيل الخدمة على الجهاز.":nas.configured===false?"راجع سكربت الربط وتطبيقه على الجهاز.":link&&(!nas.authenticatedAt||!nas.accountedAt)?"اختبر اتصال PPPoE وتحقق من وصول المصادقة والمحاسبة.":null;
     const checks=[
      ["الربط",health.connectionMode==="direct"?"مباشر":tunnelLabels[tunnel?.state as TunnelState]?.label??"بانتظار تحقق"],
      ["آخر اتصال",date((health.connectionMode==="direct"?api?.lastSuccessAt:tunnel?.lastSeenAt)??null)],
      ["API",apiResult],
      ["آخر فحص API",date(api?.checkedAt??null)],
      ["آخر مصادقة ناجحة",date(nas.authenticatedAt??null)],
      ["آخر محاسبة مرصودة",date(nas.accountedAt??null)],
      ["قاعدة البيانات",[item.databaseName,health.database?.state==="ok"?"متاحة":health.database?.reason||"بانتظار تحقق"].filter(Boolean).join(" · ")],
     ];
     return <li key={nas.id}><ProjectInfoCard className="min-w-0 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong className="break-words">{nas.name}</strong><ProjectButton variant="ghost" onClick={()=>void copy([nas.name,diagnostic,...checks.map(([name,value])=>name+" · "+value),...(action?[action]:[])].join("\n"),"نُسخ تقرير الجهاز.")}><Copy/>نسخ التشخيص</ProjectButton></div>
      <p>{diagnostic}</p>
      <dl className="grid gap-2 sm:grid-cols-2">{checks.map(([name,value])=><div key={name} className="min-w-0"><dt className="text-slate-500 dark:text-slate-400">{name}</dt><dd className="break-words"><bdi>{value}</bdi></dd></div>)}</dl>
      {action&&<p className="border-t border-slate-200 pt-2 dark:border-white/10">{action}</p>}
     </ProjectInfoCard></li>;
    })}</ul>:null}
    {!tunnels.length?<p className="text-sm">{health?.connectionMode==="direct"?"طريقة الربط: مباشر":ovpn?.state==="unlinked"?"لا توجد أجهزة NAS مرتبطة عبر OpenVPN.":"بانتظار بيانات أجهزة NAS."}</p>:
     <ul className="grid gap-3 sm:grid-cols-2">{tunnels.map(tunnel=><li key={tunnel.nasId+":"+tunnel.gatewayId}>
      <ProjectInfoCard tone={tunnelLabels[tunnel.state].tone} className="min-w-0 space-y-3">
       <div className="flex flex-wrap items-center justify-between gap-2"><strong className="break-words">{tunnel.name}</strong><span className="text-xs">{tunnel.state==="disconnected"?"غير متصل":tunnelLabels[tunnel.state].label}</span></div>
       <p className="flex items-center gap-2 text-xs"><Server className="size-4"/>خادم الاتصال · {tunnel.gateway}</p>
       <dl className="space-y-1 text-xs">
        {([{label:"مستخدم OVPN",value:tunnel.username},{label:"عنوان النفق",value:tunnel.address}] as const).map(({label,value})=>value&&<div key={label} className="flex flex-wrap items-center gap-2"><dt>{label}</dt><dd><bdi dir="ltr" className="break-all font-mono">{value}</bdi></dd><ProjectButton variant="ghost" size="icon" aria-label={`نسخ ${label}`} onClick={()=>void copy(value,`تم نسخ ${label}.`)}><Copy className="size-4"/></ProjectButton></div>)}
       </dl>
       <p className="flex items-center gap-2 text-xs"><Clock3 className="size-4"/>آخر ظهور متصل · {date(tunnel.lastSeenAt)}</p>
       <dl className="grid gap-2 border-t border-slate-200/70 pt-2 text-xs dark:border-white/10">
        {hasTunnelReading(tunnel.state)&&tunnel.since&&<div className="flex flex-wrap justify-between gap-2"><dt>الحالة مرصودة منذ</dt><dd>{date(tunnel.since)}</dd></div>}
        <div className="flex flex-wrap justify-between gap-2"><dt>آخر فحص ناجح</dt><dd>{date(tunnel.readAt)}</dd></div>
       </dl>
       <TunnelTimeline tunnel={tunnel} events={history} now={now}/>
      </ProjectInfoCard>
     </li>)}</ul>}
   </ProjectInfoCard>
  </section>
  <section id="network-history" className="space-y-4 scroll-mt-4">
   <ProjectInfoCard className="space-y-3">
    <h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={History} tone="connections"/>سجل أعطال API والتعافي</h2>
    {!health?.api.incidents?.length?<p className="text-sm text-slate-500 dark:text-slate-400">لا توجد أعطال API مسجّلة منذ تفعيل السجل.</p>:
     <ol className="divide-y divide-slate-200 dark:divide-white/10">{health.api.incidents.map(incident=>{
      const duration=incident.recoveredAt?Date.parse(incident.recoveredAt)-Date.parse(incident.startedAt):Date.parse(incident.lastFailureAt)-Date.parse(incident.startedAt);
      return <li key={incident.nasId+":"+incident.startedAt} className="space-y-1 py-3 text-xs">
       <p className="break-words font-semibold">{incident.name} · {apiFailureLabels[incident.code??""]||"تعذّر الاتصال"} {incident.port&&<bdi>TCP/{incident.port}</bdi>}</p>
       <p>أول فشل · {date(incident.startedAt)} · آخر فشل · {date(incident.lastFailureAt)}</p>
       <p className={incident.recoveredAt?"text-emerald-700 dark:text-emerald-300":"text-amber-700 dark:text-amber-300"}>{incident.recoveredAt?`عاد الاتصال · ${date(incident.recoveredAt)}`:"بانتظار نجاح مؤكد"}{duration>0&&` · ${incident.recoveredAt?"مدة الانقطاع":"المدة المرصودة"} ${observedDuration(Math.floor(duration/1000))}`}</p>
      </li>;
     })}</ol>}
   </ProjectInfoCard>
   <ProjectInfoCard className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
     <div><h2 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={History} tone="connections"/>سجل انقطاع الاتصال وعودته</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">توقيت اكتشاف الحالة حسب الفحص الدوري. المدد تقريبية، ويبدأ السجل من تفعيل المراقبة.</p></div>
     <ProjectDropdown compact value={historyNas} onChange={value=>{setHistoryNas(value);setHistoryLimit(20);}} options={[{value:"all",label:"كل أجهزة NAS"},...tunnels.map(tunnel=>({value:String(tunnel.tunnelId),label:tunnel.name,icon:Router}))]}/>
    </div>
    {health?.queued&&<p role="status" className="text-xs">طلب الفحص قيد الانتظار · النتائج المعروضة من آخر قراءة.</p>}
    <div className="flex flex-wrap gap-3 text-[11px]"><span className="text-emerald-700 dark:text-emerald-300">● متصل</span><span className="text-rose-700 dark:text-rose-300">● منقطع</span><span className="text-slate-500 dark:text-slate-400">● غير مؤكد أو لم يُرصد</span></div>
    {!filteredHistory.length?<p className="rounded-xl bg-slate-50 p-4 text-sm dark:bg-white/[.03]">بانتظار أول رصد لحالة الاتصال.</p>:
     <ol className="divide-y divide-slate-200 dark:divide-white/10">{filteredHistory.slice(0,historyLimit).map(event=>{
      const tunnel=tunnels.find(tunnel=>tunnel.tunnelId===event.tunnelId);
      const connected=event.state==="connected",unknown=event.state==="unknown";
      const Icon=unknown?AlertTriangle:connected?CheckCircle2:WifiOff;
      const title=unknown?"تعذّر التحقق من الاتصال":event.baseline?(connected?"رُصد اتصال الجهاز":"رُصد الجهاز غير متصل"):connected?"عودة الاتصال":"اكتشاف انقطاع";
      return <li key={event.at+":"+event.tunnelId+":"+event.state} className="grid min-w-0 items-start gap-3 py-3 sm:grid-cols-[minmax(180px,1fr)_minmax(180px,1fr)_minmax(180px,1fr)]">
       <div className="flex min-w-0 items-start gap-2"><Icon className={`mt-0.5 size-4 shrink-0 ${unknown?"text-amber-600":connected?"text-emerald-600":"text-rose-600"}`}/><div><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{date(event.at)}</p></div></div>
       <div className="min-w-0 text-xs"><p className="break-words font-semibold">{tunnel?.name||"NAS #"+event.nasId}</p><p className="mt-1 break-words text-slate-500 dark:text-slate-400">{tunnel?.gateway||"CHR #"+event.gatewayId}</p></div>
       <p className="text-xs">{event.durationSeconds!==null?(event.previousState==="disconnected"?"مدة الانقطاع المرصود · ":"مدة الاتصال المرصود · ")+observedDuration(event.durationSeconds):unknown?"تحتاج الحالة إلى فحص ناجح جديد":"بدء رصد الحالة"}</p>
      </li>;
     })}</ol>}
    {filteredHistory.length>historyLimit&&<ProjectButton variant="secondary" onClick={()=>setHistoryLimit(value=>value+20)}>عرض أحداث أقدم</ProjectButton>}
    {history.length>=200&&<p className="text-xs text-slate-500 dark:text-slate-400">تُعرض أحدث 200 واقعة للشبكة.</p>}
   </ProjectInfoCard>
  </section>
 </section>;
}

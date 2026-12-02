"use client";
import {ProjectFilterGroup as SubscriberFilterGroup,ProjectFilterChoices as SubscriberFilterChoices} from "@/components/ui/project-filter-panel";
import {lineStatePalette} from "@/lib/line-state-palette";
import {useClock24h} from "@/components/ui/project-clock-provider";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Image from "next/image";
import { Activity, Archive, ArrowDownUp, ArrowLeft, BadgeCheck, CalendarDays, Camera, Check, CheckCircle2, ChevronDown, CircleX, Clock3, Copy, CreditCard, Download, Eye, EyeOff, FileText, Gauge, HardDrive, Hash, Images, Laptop, ListChecks, ListFilter, MapPin, MoreHorizontal, Phone, Plus, Radio, RefreshCw, Router, Rows3, ScanLine, Search, Server, ShieldAlert, ShieldCheck, SlidersHorizontal, Tags, Trash2, Upload, UserRound, Users, Wifi, WifiOff, Wrench, X, Zap, type LucideIcon } from "lucide-react";
import { CollectionCard, CollectionGrid, CollectionMobileCard, CollectionMobileList, CollectionTable, CollectionTableBody, CollectionState, CollectionToolbar, CollectionSelectionBox, CollectionSelectionBar, CollectionBulkActions, useCollectionDisplay } from "@/components/ui/collection-display";
import { ProjectCardIcon, ProjectInfoCard } from "@/components/ui/project-info-card";
import ProjectButton from "@/components/ui/project-button";
import ProjectDropdown from "@/components/ui/project-dropdown";
import ProjectDateTimeInput, {formatLocalDateTime} from "@/components/ui/project-date-time-input";
import ProjectInput from "@/components/ui/project-input";
import PppoeInput from "@/components/ui/pppoe-input";
import ProjectTooltip from "@/components/ui/project-tooltip";
import ProjectDialog from "@/components/ui/project-dialog";
import ProjectCheckbox from "@/components/ui/project-checkbox";
import ProjectFieldNotice from "@/components/ui/project-field-notice";
import ProjectLocationMap from "@/components/ui/project-location-map";
import FloatingNotice from "@/components/ui/floating-notice";
import NetworkActivity from "@/components/network-activity";
import SubscriberIdentityImport, { type IdentityDocumentDraft, type IdentityImagesDraft } from "@/components/subscriber-identity-import";
import { SubscriberCardDesigner, SubscriberCardPrintDialog } from "@/components/subscriber-card-designer";

type Category = { id:number; name:string };
type SubscriberServer = { address:string; name:string };
type SubscriberPppoeLine={simultaneous_sessions_override?:number|null;profile_sessions?:number|string|null;customer_id:number;id:number;line_name:string|null;username:string;status:"enabled"|"disabled";lifecycle:"pending"|"active"|"ended"|"cancelled"|null;starts_at?:string|null;expires_at:string|null;grace_expires_at?:string|null;service_timezone?:string|null;service_name:string|null;download_bps?:number|string|null;upload_bps?:number|string|null;upload_bytes?:number|string;download_bytes?:number|string;quota_allowance_bytes?:number|string|null;used_bytes?:number|string;live_sessions:number|string;speed_boost_expires_at?:string|null;speed_boost_download_bps?:number|string|null;speed_boost_upload_bps?:number|string|null};
type SubscriberHotspotLine={customer_id:number;id:number;username:string;status:"enabled"|"disabled";lifecycle:"pending"|"active"|"ended"|"cancelled"|null;expires_at:string|null;service_name:string|null;upload_bytes?:number|string;download_bytes?:number|string;live_sessions:number|string};

function ExpiryNetworkClock({zone,clock24h}:{zone:string;clock24h:boolean}){
 const [now,setNow]=useState(()=>new Date());
 useEffect(()=>{const timer=window.setInterval(()=>setNow(new Date()),1000);return()=>window.clearInterval(timer);},[]);
 const time=now.toLocaleTimeString("ar-u-ca-gregory",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:!clock24h,timeZone:zone});
 const date=now.toLocaleDateString("ar-u-ca-gregory",{day:"numeric",month:"long",year:"numeric",timeZone:zone});
 return <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-300"><Clock3 className="h-4 w-4"/>الوقت الحالي</span><span className="flex flex-wrap items-center gap-2 font-semibold tabular-nums"><bdi>{time}</bdi><span className="text-slate-500 dark:text-slate-300">· {date}</span></span></div>;
}

function TemporarySpeedRemaining({expiresAt}:{expiresAt:string}){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),30_000);return()=>window.clearInterval(timer);},[]);
 const expires=Date.parse(expiresAt);if(!Number.isFinite(expires))return null;
 const minutes=Math.max(0,Math.ceil((expires-now)/60_000));
 if(minutes===0)return <span>انتهى الوقت</span>;
 const days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60),mins=minutes%60;
 const parts=[days?days.toLocaleString("ar")+" يوم":"",hours?hours.toLocaleString("ar")+" س":"",mins?mins.toLocaleString("ar")+" د":""].filter(Boolean);
 return <span>متبقي {parts.join(" ")}</span>;
}
type Subscriber = {
  id:number; manager_id:number; first_name:string; last_name:string; phone:string|null;
  address:string|null; latitude:string|number|null; longitude:string|number|null; notes:string|null;
  status:"active"|"suspended"; created_at:string; pppoe_count:number|string; hotspot_count:number|string;
  categories:string|null; category_ids?:string|null; server_addresses?:string|null;
  is_online?:boolean|number; has_current_subscription?:boolean|number; has_expired_subscription?:boolean|number;
  payment_code?:string; identity_verified:boolean|number; pppoe_lines?:SubscriberPppoeLine[];hotspot_lines?:SubscriberHotspotLine[];
};
function dashboardPppoeLineMatches(line:SubscriberPppoeLine,filter:string,expiryDays=7,quotaPercent=80,accountSuspended=false){
 if(!filter||filter==="new_today"||filter==="total_lines")return true;
 switch(filter){
  case "connected":return quickLineMatches(line,"connected",accountSuspended);
  case "active_disconnected":return quickLineMatches(line,"disconnected",accountSuspended);
  case "expired":return quickLineMatches(line,"expired",accountSuspended);
  case "suspended":return quickLineMatches(line,"disabled",accountSuspended);
  case "pending":return quickLineMatches(line,"pending",accountSuspended);
  case "quota_exhausted":return quickLineMatches(line,"quota",accountSuspended);
  case "expiring_soon":{const end=line.expires_at?Date.parse(String(line.expires_at).replace(/^([0-9-]+) ([0-9:]+)$/,"$1T$2Z")):NaN;return line.status==="enabled"&&["active","pending"].includes(String(line.lifecycle))&&Number.isFinite(end)&&end>Date.now()&&end<=Date.now()+expiryDays*86400000;}
  case "quota_approaching":{const quota=Number(line.quota_allowance_bytes||0),used=Number(line.used_bytes||0);return line.status==="enabled"&&["active","pending"].includes(String(line.lifecycle))&&quota>0&&used/quota*100>=quotaPercent;}
  default:return true;
 }
}
type SubscriberLineSelection={key:string;item:Subscriber;line:SubscriberLine;kind:"pppoe"|"hotspot"};
type SubscriberDetail=Subscriber & {payment_code:string|null;manager_name:string|null;identity_verified:boolean|number;identity_front_image:boolean|number;identity_back_image:boolean|number};
type SubscriberAuditEvent={id:number;actor_snapshot:any;actor_kind:string;action_code:string;target_type:string;target_id:number|null;before_data:any;after_data:any;result:string;failure_code?:string|null;occurred_at:string};
type SubscriberRadiusSession={id:number;username:string;session_id:string;nas_ip:string;started_at:string|null;last_update:string|null;stopped_at:string|null;session_seconds:number|string|null;upload_bytes:number|string|null;download_bytes:number|string|null;framed_ip:string|null;calling_station:string|null;terminate_cause:string|null};
type SubscriberAuthAttempt={id:number;username:string;reply:string;occurred_at:string};
function mergeActivityPage<T extends {id:number}>(current:T[],incoming:T[]){const byId=new Map(current.map(item=>[item.id,item]));for(const item of incoming)byId.set(item.id,item);return [...byId.values()];}
type SubscriberLine={
 last_radius_auth?:{reply:string|null;at:string|null}|null;
 last_radius_accounting?:{at:string|null;ip:string|null;nasIp:string|null;nasName:string|null;status:"live"|"closed"|"stale";terminateCause:string|null}|null;
 simultaneous_sessions_override?:number|null;profile_sessions?:number|string|null;id:number;customer_id?:number;customer_name?:string|null;kind:"pppoe"|"hotspot";username:string;line_name?:string|null;service_name?:string|null;status:string;lifecycle?:string|null;starts_at?:string|null;service_timezone?:string|null;expires_at?:string|null;grace_expires_at?:string|null;download_bps?:number|string|null;upload_bps?:number|string|null;speed_boost_expires_at?:string|null;speed_boost_download_bps?:number|string|null;speed_boost_upload_bps?:number|string|null;quota_allowance_bytes?:string|number|null;used_bytes?:string|number;quota_exhaustion_action?:string|null;upload_bytes:string|number;download_bytes:string|number;live_sessions:number|string;session_seconds?:number|string|null;session_started_at?:string|null;last_seen:string|null;framed_ip:string|null;calling_station:string|null;nas_ip:string|null;nas_name?:string|null;address?:string|null;latitude?:string|number|null;longitude?:string|number|null;service_type_name?:string|null;connection_method_name?:string|null;connection_method_code?:string|null;distribution_box_serial?:string|null;distribution_box_description?:string|null;station_vendor?:"ubnt"|"mimosa"|"mikrotik"|"other"|null;station_ip_address?:string|null;station_device_name?:string|null;station_device_id?:number|null;incomplete_fields?:string[];documentation_missing?:boolean};
type HotspotPackage={package_version_id:number;name:string;version_no:number;download_bps:string|number;upload_bps:string|number;duration_value:number;duration_unit_name:string|null;duration_unit_code:string;simultaneous_sessions:number};
type HotspotForm={packageVersionId:string;username:string;password:string;isGift:boolean;bindFirstMac:boolean};
type CreatedHotspot={id:number;username:string;password:string;login_mode:"code"|"username_password";package_name?:string;version_no?:number};
const blankHotspotForm:HotspotForm={packageVersionId:"",username:"",password:"",isGift:false,bindFirstMac:false};
type PppoePackage={package_version_id:number;name:string;version_no:number;download_bps:string|number;upload_bps:string|number;quota_bytes:string|number|null;simultaneous_sessions:number;package_type:string;duration_value?:number|string;duration_unit_name?:string|null;validity_mode?:string;starts_at?:string|null;expiry_day?:number|string|null;expiry_time?:string|null;seconds_per_unit?:number|string|null;calculation_kind?:string|null;service_timezone?:string|null;grace_days?:number};
type PppoeNas={nas_id:number;name:string;address:string;vendor:string};
type PppoeForm={simultaneousSessions:string;lineName:string;packageVersionId:string;serverId:string;username:string;password:string;expiresAtOverride:string;serviceTypeId:string;connectionMethodId:string;distributionBoxSerial:string;distributionBoxDescription:string;stationDeviceId:string;createStation:boolean;stationPoolId:string;stationVendor:""|"ubnt"|"mimosa"|"mikrotik";stationSerial:string;stationParentApId:string;address:string;latitude:string;longitude:string};
type PppoeServiceType={id:number;code:string;name:string};
type PppoeConnectionMethod={id:number;service_type_id:number;code:string;name:string};
type PppoeEquipmentStation={id:number;name:string;vendor:string;model:string|null;management_ip:string;serial_number:string|null;parent_ap_name:string|null};
type PppoeEquipmentPool={id:number;name:string;cidr:string;range_start:string;range_end:string};
type PppoeEquipmentAp={id:number;name:string;vendor:string;model:string|null;management_ip:string};
type CreatedPppoe={id:number;username:string;password:string;line_name:string|null;package_name:string;version_no:number;lifecycle:string};
const blankPppoeForm:PppoeForm={simultaneousSessions:"",lineName:"",packageVersionId:"",serverId:"all",username:"",password:"",expiresAtOverride:"",serviceTypeId:"",connectionMethodId:"",distributionBoxSerial:"",distributionBoxDescription:"",stationDeviceId:"",createStation:false,stationPoolId:"",stationVendor:"",stationSerial:"",stationParentApId:"",address:"",latitude:"",longitude:""};
// لاحقًا عند استيراد الهوية، تُملأ الحقول الفارغة فقط ولا تُستبدل القيم التي أدخلها المستخدم.
type Draft = { firstName:string; lastName:string; phone:string; address:string; notes:string; categoryId:string; status:"active"|"suspended" };
const blank:Draft={firstName:"",lastName:"",phone:"",address:"",notes:"",categoryId:"",status:"active"};
const statusLabel={active:"مفعّل",suspended:"غير مفعّل"} as const;
type AvailabilityLine=Pick<SubscriberLine,"status"|"live_sessions">&Partial<Pick<SubscriberLine,"lifecycle"|"starts_at"|"expires_at"|"grace_expires_at"|"quota_allowance_bytes"|"used_bytes">>;
type QuickLineFilter="all"|"connected"|"disconnected"|"pending"|"disabled"|"expired"|"quota";
const quickLineOptions=[
 {value:"all",label:"كل الخطوط",icon:ListChecks,tone:"text-slate-600 dark:text-slate-300",card:"!border-slate-200 !bg-white dark:!border-white/15 dark:!bg-[#10243a]",active:"!border-slate-400 ring-slate-400/25"},
 {value:"connected",label:"متصل",icon:Wifi,tone:lineStatePalette.connected.ink,card:lineStatePalette.connected.card,active:lineStatePalette.connected.active},
 {value:"disconnected",label:"مفعّل · غير متصل",icon:WifiOff,tone:lineStatePalette.online.ink,card:lineStatePalette.online.card,active:lineStatePalette.online.active},
 {value:"pending",label:"غير مفعّل",icon:Clock3,tone:lineStatePalette.pending.ink,card:lineStatePalette.pending.card,active:lineStatePalette.pending.active},
 {value:"disabled",label:"موقوف إداريًا",icon:CircleX,tone:lineStatePalette.disabled.ink,card:lineStatePalette.disabled.card,active:lineStatePalette.disabled.active},
 {value:"expired",label:"منتهي",icon:CalendarDays,tone:lineStatePalette.expired.ink,card:lineStatePalette.expired.card,active:lineStatePalette.expired.active},
 {value:"quota",label:"نفد الحجم",icon:Gauge,tone:lineStatePalette.quota.ink,card:lineStatePalette.quota.card,active:lineStatePalette.quota.active}
] as const;
function quickLineMatches(line:AvailabilityLine,filter:QuickLineFilter,suspended=false){
 if(filter==="all")return true;
 const state=lineAvailabilityState(line,suspended);
 switch(filter){
  case "connected":return state.connected;
  case "disconnected":return !state.connected&&state.idTone==="online";
  case "pending":return state.idTone==="pending";
  case "disabled":return state.reason?.icon===CircleX&&(suspended||line.status==="disabled");
  case "expired":return state.reason?.icon===CalendarDays;
  case "quota":return state.reason?.icon===Gauge;
 }
}
type LineIdTone=keyof typeof lineStatePalette;
function lineAvailabilityState(line:AvailabilityLine,accountSuspended=false){
 const connected=Number(line.live_sessions)>0,deadline=line.grace_expires_at||line.expires_at,expiry=deadline?Date.parse(deadline):NaN;
 let reason:{label:string;hint:string;icon:LucideIcon;tone:string}|null=null;
 const danger=lineStatePalette.disabled.ink,warning=lineStatePalette.expired.ink;
 if(accountSuspended||line.status==="disabled")reason={label:"موقوف إداريًا",hint:accountSuspended?"ملف المشترك موقوف إداريًا.":"الخط موقوف إداريًا؛ تسجيل الدخول غير مسموح.",icon:CircleX,tone:danger};
 else if(line.lifecycle==="cancelled")reason={label:"اشتراك ملغى",hint:"أُلغي الاشتراك.",icon:CircleX,tone:danger};
 else if(Number.isFinite(expiry)&&expiry<=Date.now())reason={label:"انتهى الاشتراك",hint:"انتهى موعد الصلاحية ومهلة السماح إن وجدت.",icon:CalendarDays,tone:warning};
 else if(line.lifecycle==="ended")reason={label:"اشتراك منتهٍ",hint:"دورة الاشتراك منتهية؛ قد تكون أُنهيت يدويًا.",icon:CalendarDays,tone:warning};
 else if(line.lifecycle==="pending")reason={label:"غير مفعّل",hint:line.starts_at==="first_connection"?"تبدأ الصلاحية عند أول اتصال ناجح.":"لم تبدأ دورة الاشتراك؛ ينتظر التفعيل.",icon:Clock3,tone:lineStatePalette.pending.ink};
 else{
  let exhausted=false;
  try{exhausted=line.quota_allowance_bytes!=null&&line.used_bytes!=null&&BigInt(String(line.quota_allowance_bytes))>0n&&BigInt(String(line.used_bytes))>=BigInt(String(line.quota_allowance_bytes));}catch{/* Unknown quota values do not establish exhaustion. */}
  if(exhausted)reason={label:"نفد حجم الباقة",hint:"بلغ الاستهلاك المسجل حجم الباقة؛ يُطبّق الإجراء المحدد في البروفايل.",icon:Gauge,tone:lineStatePalette.quota.ink};
 }
 const idTone:LineIdTone=reason?(reason.icon===Clock3?"pending":reason.icon===Gauge?"quota":reason.tone===danger?"disabled":"expired"):connected?"connected":"online";
 return {connected,reason,idTone};
}
function LineAvailability({line,accountSuspended=false}:{line:AvailabilityLine;accountSuspended?:boolean}){
 const {connected,reason}=lineAvailabilityState(line,accountSuspended);
 const ConnectionIcon=connected?Wifi:WifiOff,ReasonIcon=reason?.icon;
 return <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] font-medium">
 <span className={`inline-flex items-center gap-1.5 ${connected?lineStatePalette.connected.ink:lineStatePalette.online.ink}`}><ConnectionIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0"/>{connected?"متصل":"غير متصل حاليًا"}</span>
 {reason&&ReasonIcon&&<ProjectTooltip label={reason.hint}><span className={`inline-flex min-w-0 items-center gap-1.5 ${reason.tone}`}><ReasonIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0"/><span>{reason.label}</span></span></ProjectTooltip>}
 </div>;
}

const inputClass="border-[#9fb8d2] bg-white text-[#17386d] placeholder:text-slate-400 focus:border-[#0758e9] dark:border-white/15 dark:bg-[#17263b] dark:text-[#dce8fa]";
function IdentityVerificationBadge({verified,onClick}:{verified:boolean|number;onClick?:()=>void}){
 const isVerified=verified===true||Number(verified)===1;
 const StatusIcon=isVerified?BadgeCheck:ShieldAlert;
 const badgeClass=`inline-flex h-7 w-[84px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[10px] leading-none font-semibold transition-colors ${isVerified?"text-[#0758e9] dark:text-blue-300":"text-[#9a6a12] dark:text-amber-300"}`;
 const label=isVerified?"موثق":"غير موثق";
 return <ProjectTooltip label={isVerified?"تم حفظ بيانات المشترك بعد قراءة باركود الهوية":onClick?"انقر لبدء توثيق الحساب بالهوية":"لم تُحفظ بيانات الهوية لهذا المشترك بعد"}>{onClick&&!isVerified?<button type="button" aria-label="توثيق حساب المشترك بالهوية" onClick={event=>{event.stopPropagation();onClick();}} className={`${badgeClass} cursor-pointer hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 dark:hover:bg-amber-500/[.08]`}><StatusIcon className="h-3.5 w-3.5"/>{label}</button>:<span className={badgeClass}><StatusIcon className="h-3.5 w-3.5"/>{label}</span>}</ProjectTooltip>;
}
type SuggestField="firstName"|"lastName"|"address";
function SubscriberAutocomplete({endpoint,field,value,onChange,icon:Icon,placeholder,required=true,compact=false,invalid=false}:{endpoint:string;field:SuggestField;value:string;onChange:(value:string)=>void;icon:any;placeholder:string;required?:boolean;compact?:boolean;invalid?:boolean}){
 const [suggestions,setSuggestions]=useState<string[]>([]),[open,setOpen]=useState(false),[active,setActive]=useState(0),[dismissedValue,setDismissedValue]=useState("");
 useEffect(()=>{const query=value.trim();if(query.length<2||query===dismissedValue){setSuggestions([]);setOpen(false);return;}let live=true;const timer=window.setTimeout(async()=>{try{const response=await fetch(`${endpoint}/subscribers/suggestions?field=${field}&q=${encodeURIComponent(query)}`,{credentials:"include",cache:"no-store"});if(!response.ok)throw new Error();const data=await response.json();if(live){setSuggestions(Array.isArray(data.items)?data.items.filter((item:any)=>typeof item==="string"):[]);setActive(0);setOpen(true);}}catch{if(live){setSuggestions([]);setOpen(false);}}},180);return()=>{live=false;window.clearTimeout(timer);};},[endpoint,field,value,dismissedValue]);
 const choose=(value:string)=>{setDismissedValue(value);onChange(value);setOpen(false);};
 const update=(value:string)=>{setDismissedValue("");onChange(value);};
 return <div className="relative min-w-0"><div className="relative"><Icon aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 z-[1] h-4 w-4 -translate-y-1/2 text-sky-600"/><ProjectInput required={required} aria-invalid={invalid||undefined} className={`${inputClass} pr-10 ${compact?"!text-[14px] placeholder:!text-[10px]":""} ${invalid?"!border-rose-500 focus:!border-rose-500 focus:!ring-rose-100 dark:!border-rose-400":""}`} value={value} onChange={event=>update(event.target.value)} onFocus={()=>{if(suggestions.length)setOpen(true);}} onBlur={()=>window.setTimeout(()=>setOpen(false),120)} onKeyDown={event=>{if(!open||!suggestions.length)return;if(event.key==="ArrowDown"){event.preventDefault();setActive(index=>(index+1)%suggestions.length);}else if(event.key==="ArrowUp"){event.preventDefault();setActive(index=>(index-1+suggestions.length)%suggestions.length);}else if(event.key==="Tab"){choose(suggestions[active]||suggestions[0]);}else if(event.key==="Escape"){setOpen(false);}}} maxLength={field==="address"?10000:100} placeholder={placeholder} autoComplete="off" aria-autocomplete="list" aria-expanded={open&&suggestions.length>0}/></div>{open&&suggestions.length>0&&<div role="listbox" className="absolute inset-x-0 top-[calc(100%+6px)] z-50 max-h-52 overflow-y-auto rounded-xl border border-[#b8cde2] bg-white p-1.5 shadow-[0_14px_34px_rgba(31,56,86,.18)] dark:border-white/15 dark:bg-[#1b2b3f]">{suggestions.map((item,index)=><button key={item} type="button" role="option" aria-selected={active===index} tabIndex={-1} onMouseEnter={()=>setActive(index)} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(item)} className={`flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-right text-xs transition ${active===index?"bg-blue-50 text-[#0758e9] dark:bg-blue-500/10 dark:text-blue-200":"text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5"}`}><Icon className="h-4 w-4 shrink-0 text-sky-600"/><span className="truncate">{item}</span></button>)}</div>}</div>;
}


export default function NetworkSubscribers({endpoint,basePath,networkName="",tab="list",onTabChange,canCreate=true,canChangeStatus=true,canVerifyIdentity=true,canViewActivity=true,detailId=null,onOpenSubscriber,onBackToSubscribers,onAddHotspot,canAddPppoe=false,dashboardFilter="",dashboardTimezone="Asia/Damascus",dashboardExpiryDays=7,dashboardQuotaPercent=80,onClearDashboardFilter,fromDashboard=false,onBackToDashboard,canEditCardTemplate=false}:{endpoint:string;basePath:string;networkName?:string;tab?:"list"|"create"|"activity"|"card-design";onTabChange:(value:"list"|"create"|"activity"|"card-design")=>void;canEditCardTemplate?:boolean;canCreate?:boolean;canChangeStatus?:boolean;canVerifyIdentity?:boolean;canViewActivity?:boolean;detailId:number|null;onOpenSubscriber:(id:number)=>void;onBackToSubscribers:()=>void;onAddHotspot?:(id:number)=>void;canAddPppoe?:boolean;dashboardFilter?:string;dashboardTimezone?:string;dashboardExpiryDays?:number;dashboardQuotaPercent?:number;onClearDashboardFilter?:()=>void;fromDashboard?:boolean;onBackToDashboard?:()=>void}){
 const [items,setItems]=useState<Subscriber[]>([]);
 const clock24h=useClock24h();
 const [printCardOpen,setPrintCardOpen]=useState(false);
 const [cardTemplateApproved,setCardTemplateApproved]=useState(false);
 useEffect(()=>{let live=true;const load=()=>fetch(`${endpoint}/subscriber-card-template`,{credentials:"include",cache:"no-store"}).then(response=>response.ok?response.json():null).then(body=>{if(live)setCardTemplateApproved(Boolean(body?.approved));}).catch(()=>{if(live)setCardTemplateApproved(false);});const updated=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.endpoint===endpoint)setCardTemplateApproved(Boolean(detail.approved));};void load();window.addEventListener("rl-subscriber-card-template-updated",updated);return()=>{live=false;window.removeEventListener("rl-subscriber-card-template-updated",updated);};},[endpoint]);
 const [categories,setCategories]=useState<Category[]>([]);
 const [servers,setServers]=useState<SubscriberServer[]>([]);
 const [loading,setLoading]=useState(true);
 const [refreshing,setRefreshing]=useState(false);
 const [listRecovering,setListRecovering]=useState(false);
 const listRequest=useRef<{endpoint:string;controller:AbortController}|null>(null);
 const lineRevision=useRef(0),lineContext=useRef({endpoint,detailId});lineContext.current={endpoint,detailId};
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [query,setQuery]=useState("");
 const [sortField,setSortField]=useState<"name"|"id"|"phone"|"category"|"status"|"identity_verified">("name");
 const [sortDirection,setSortDirection]=useState<"asc"|"desc">("asc");
 const [statusFilter,setStatusFilter]=useState<"all"|"active"|"suspended">("all");
 const [verificationFilter,setVerificationFilter]=useState<"all"|"verified"|"unverified">("all");
 const [connectionFilter,setConnectionFilter]=useState<"all"|"online"|"offline">("all");
 const [subscriptionFilter,setSubscriptionFilter]=useState<"all"|"expired"|"current">("all");
 const [quickLineFilter,setQuickLineFilter]=useState<QuickLineFilter>("all");
 const [createdTodayFilter,setCreatedTodayFilter]=useState(false);
 const [categoryFilter,setCategoryFilter]=useState("");
 const [serverFilter,setServerFilter]=useState("");
 const [profileFilter,setProfileFilter]=useState("");
 const [nameFilter,setNameFilter]=useState("");
 const [serviceTabByCustomer,setServiceTabByCustomer]=useState<Record<number,"pppoe"|"hotspot">>({});
 const [filterPanelOpen,setFilterPanelOpen]=useState(false);
 const [stage,setStage]=useState<"form"|"review">("form");
 const [entryMode,setEntryMode]=useState<"manual"|"identity">("manual");
 const [identityAvailableOnDevice,setIdentityAvailableOnDevice]=useState<boolean|null>(null);
 const [selectionMode,setSelectionMode]=useState(false);
 const [selectedLineKeys,setSelectedLineKeys]=useState<string[]>([]);
 const [pageSize,setPageSize]=useState<number|"all">(50);
 useEffect(()=>{setStatusFilter("all");setConnectionFilter("all");setSubscriptionFilter("all");setCreatedTodayFilter(dashboardFilter==='new_today');},[dashboardFilter]);
 const [currentPage,setCurrentPage]=useState(1);
 const [pendingBulkLineAction,setPendingBulkLineAction]=useState<"enable"|"disable"|"disconnect"|"renew"|null>(null);
 const [pendingBulkLineRefs,setPendingBulkLineRefs]=useState<SubscriberLineSelection[]>([]);
 const [pendingBulkLineScope,setPendingBulkLineScope]=useState<"selected"|"filter">("selected");
 const [draft,setDraft]=useState<Draft>(blank);
 const [identityDocument,setIdentityDocument]=useState<IdentityDocumentDraft|null>(null);
 const [identityImages,setIdentityImages]=useState<IdentityImagesDraft>({front:null,back:null});
 const [fieldError,setFieldError]=useState("");
 const [subscriberCreatedNotice,setSubscriberCreatedNotice]=useState("");
 const {view,setView}=useCollectionDisplay<number>("network-subscribers","row");
 const [detail,setDetail]=useState<SubscriberDetail|null>(null);
 const [detailLines,setDetailLines]=useState<SubscriberLine[]>([]);
 const [activityFiltersOpen,setActivityFiltersOpen]=useState(false);
 const [activityKind,setActivityKind]=useState("all");
 const [detailActivity,setDetailActivity]=useState<SubscriberAuditEvent[]>([]);
 const [detailSessions,setDetailSessions]=useState<SubscriberRadiusSession[]>([]);
 const [detailAuthAttempts,setDetailAuthAttempts]=useState<SubscriberAuthAttempt[]>([]);
 const [selectedActivityId,setSelectedActivityId]=useState<string|null>(null);
 const [activityHasMore,setActivityHasMore]=useState(false);
 const [activityOffset,setActivityOffset]=useState(0);
 const [activityPageBusy,setActivityPageBusy]=useState(false);
 const [detailLoading,setDetailLoading]=useState(false);
 const [detailError,setDetailError]=useState("");
 const [detailTab,setDetailTab]=useState<"profile"|"lines"|"finance"|"activity">("profile");
 const [lineSearch,setLineSearch]=useState("");
 const [lineTypeFilter,setLineTypeFilter]=useState<"all"|"pppoe"|"hotspot">("all");
 const [lineStatusFilter,setLineStatusFilter]=useState<"all"|"active"|"pending"|"ended"|"disabled">("all");
 const [hotspotOpen,setHotspotOpen]=useState(false);
 const [hotspotBusy,setHotspotBusy]=useState(false);
 const [hotspotLoading,setHotspotLoading]=useState(false);
 const [hotspotError,setHotspotError]=useState("");
 const [hotspotUsernameWarning,setHotspotUsernameWarning]=useState("");
 const [hotspotPasswordWarning,setHotspotPasswordWarning]=useState("");
 const [hotspotNoticeError,setHotspotNoticeError]=useState("");
 const [hotspotPackages,setHotspotPackages]=useState<HotspotPackage[]>([]);
 const [hotspotForm,setHotspotForm]=useState<HotspotForm>(blankHotspotForm);
 const [createdHotspot,setCreatedHotspot]=useState<CreatedHotspot|null>(null);
 const [hotspotCopied,setHotspotCopied]=useState(false);
 const [pppoeOpen,setPppoeOpen]=useState(false);
 const [pppoeBusy,setPppoeBusy]=useState(false);
 const [pppoeUsernameCheckBusy,setPppoeUsernameCheckBusy]=useState(false);
 const [pppoeUsernameCheck,setPppoeUsernameCheck]=useState<"idle"|"checking"|"available"|"taken"|"error">("idle");
 const [pppoeCheckedUsername,setPppoeCheckedUsername]=useState("");
 const [showPppoePassword,setShowPppoePassword]=useState(false);
 const [pppoeStep,setPppoeStep]=useState<1|2|3>(1);
 const [pppoeLoading,setPppoeLoading]=useState(false);
 const [pppoeError,setPppoeError]=useState("");
 const [pppoeUsernameWarning,setPppoeUsernameWarning]=useState("");
 const [pppoePasswordWarning,setPppoePasswordWarning]=useState("");
 const [pppoeNoticeError,setPppoeNoticeError]=useState("");
 const [pppoeNoticeMessage,setPppoeNoticeMessage]=useState("");
 const [pppoeNoticeWarning,setPppoeNoticeWarning]=useState("");
 const [pendingDisconnectLine,setPendingDisconnectLine]=useState<SubscriberLine|null>(null);
 const [pppoePackages,setPppoePackages]=useState<PppoePackage[]>([]);
 const [pppoeLineBusyId,setPppoeLineBusyId]=useState<number|null>(null);
 const [pppoeArchiveLine,setPppoeArchiveLine]=useState<SubscriberLine|null>(null);
 const [pppoeEndLine,setPppoeEndLine]=useState<SubscriberLine|null>(null);
 type QueueReading={address:string;maxLimit:string|null;burstLimit:string|null;burstThreshold:string|null;burstTime:string|null;priority:string|null;limitAt:string|null};
 type SpeedReading={download:string|null;upload:string|null;expected:string|null;reason:string;boostUntil:string|null;truncated:boolean;results:Array<{name:string;error?:string;queues?:QueueReading[]}>};
 const [speedCheck,setSpeedCheck]=useState<{line:SubscriberLine;data?:SpeedReading;error?:string}|null>(null);
 const speedCheckRequest=useRef(0);
 async function inspectAppliedSpeed(line:SubscriberLine){
  const request=++speedCheckRequest.current;
  setSpeedCheck({line});
  try{
   const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/applied-speed`,{credentials:"include",cache:"no-store"});
   const data=await response.json();
   if(!response.ok)throw new Error(data.message);
   if(request===speedCheckRequest.current)setSpeedCheck({line,data});
  }catch(error){
   if(request===speedCheckRequest.current)setSpeedCheck({line,error:error instanceof Error?error.message:"تعذر فحص السرعة."});
  }
 }
 const queueRateBps=(value:string)=>{
  const match=/^(\d+(?:\.\d+)?)([kmg]?)$/i.exec(value);
  return match?Number(match[1])*(({k:1e3,m:1e6,g:1e9} as Record<string,number>)[match[2].toLowerCase()]??1):null;
 };
 const speedPair=(value:string|null|undefined)=>{
  const [upload="",download=upload]=(value??"").trim().split("/");
  return {upload,download};
 };
 const formatQueueRate=(raw:string,zero:string)=>{
  const bps=queueRateBps(raw);
  return bps===null?"غير متاح":bps===0?zero:bitRateLabel(bps);
 };
 const formatQueueTime=(raw:string)=>{
  const seconds=/^(\d+(?:\.\d+)?)s?$/.exec(raw);
  if(seconds)return Number(seconds[1])===0?"غير مفعّل":`${seconds[1]} ثانية`;
  return raw||"غير متاح";
 };
 const compareQueueMax=(expected:string|null,actual:string|null)=>{
  if(!expected||!actual)return "تعذر مقارنة سقف السرعة";
  const [up,down=up]=expected.trim().split(/\s+/)[0].split("/");
  const [observedUp,observedDown]=actual.split("/");
  if(!observedDown)return "تعذر مقارنة سقف السرعة";
  const speeds=[up,down,observedUp,observedDown].map(queueRateBps);
  if(speeds.includes(null))return "تعذر مقارنة سقف السرعة";
  return speeds[0]===speeds[2]&&speeds[1]===speeds[3]?"سقف السرعة مطابق":"سقف السرعة مختلف";
 };
 const [sessionLine,setSessionLine]=useState<SubscriberLine|null>(null);
 const [sessionLimit,setSessionLimit]=useState("");
 const [sessionLimitError,setSessionLimitError]=useState("");
 async function saveSessionLimit(){
  if(!sessionLine||pppoeLineBusyId!==null)return;
  setPppoeLineBusyId(sessionLine.id);setSessionLimitError("");
  try{
   const response=await fetch(`${endpoint}/pppoe/lines/${sessionLine.id}/session-limit`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({simultaneousSessions:sessionLimit||null})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.message);
   applyLineResult(sessionLine,{simultaneous_sessions_override:data.simultaneousSessions});
   void refreshLineResult(Number(sessionLine.customer_id||detail?.id));
   setSessionLine(null);setPppoeNoticeMessage("تم حفظ حد الاتصالات المتزامنة.");
  }catch(error){setSessionLimitError(error instanceof Error?error.message:"تعذر حفظ الحد.");}
  finally{setPppoeLineBusyId(null);}
 }
 const [profileLine,setProfileLine]=useState<SubscriberLine|null>(null),[profileVersion,setProfileVersion]=useState("");
 const [profileApplyMode,setProfileApplyMode]=useState<"preserve"|"restart">("preserve");
 const [profileLoading,setProfileLoading]=useState(false),[profileError,setProfileError]=useState("");
 const profileRequest=useRef(0);
 const [profileChoices,setProfileChoices]=useState<{subscriptionId:number;currentPackageVersionId:number;current:{versionNo:number|null;downloadBps:string|number|null;uploadBps:string|number|null;quotaBytes:string|number|null};expiresAt:string|null;timeZone:string;canPreserve:boolean;packages:Array<{packageVersionId:number;versionNo:number;name:string;downloadBps:string;uploadBps:string;quotaBytes:string|null;expiresAt:string}>}|null>(null);
 const [renewLine,setRenewLine]=useState<SubscriberLine|null>(null);
 const [renewMode,setRenewMode]=useState<"package"|"manual">("package");
 const [renewOptions,setRenewOptions]=useState<{subscriptionId:number;replacesActive:boolean;packageName:string;timeZone:string;packageExpiry:string;validityMode:string;policyLabel:string;policyDescription:string}|null>(null);
 const [renewLoading,setRenewLoading]=useState(false),[renewError,setRenewError]=useState(""),[renewDate,setRenewDate]=useState(""),[renewDateValid,setRenewDateValid]=useState(true);
 const renewRequest=useRef(0);
 const [bulkRenewMode,setBulkRenewMode]=useState<"package"|"manual">("package"),[bulkRenewDate,setBulkRenewDate]=useState(""),[bulkRenewDateValid,setBulkRenewDateValid]=useState(true);
 const [pppoeUsageHistory,setPppoeUsageHistory]=useState<{line:SubscriberLine;sessions:any[]}|null>(null);
 const [pppoeUsageHistoryLoading,setPppoeUsageHistoryLoading]=useState(false);
 const [pppoeUsageHistoryError,setPppoeUsageHistoryError]=useState("");
 const [pppoeExpiryLine,setPppoeExpiryLine]=useState<SubscriberLine|null>(null);
 const [pppoeExpiryValue,setPppoeExpiryValue]=useState("");
 const [pppoeExpiryValid,setPppoeExpiryValid]=useState(true);
 const [pppoeOverrideValid,setPppoeOverrideValid]=useState(true);
 const [pppoeExpiryError,setPppoeExpiryError]=useState("");
 const [pppoeSpeedBoostLine,setPppoeSpeedBoostLine]=useState<SubscriberLine|null>(null);
 const [pppoeSpeedBoostDownload,setPppoeSpeedBoostDownload]=useState("");
 const [pppoeSpeedBoostUpload,setPppoeSpeedBoostUpload]=useState("");
 const [pppoeSpeedBoostDuration,setPppoeSpeedBoostDuration]=useState("30");
 const [pppoeSpeedBoostUnit,setPppoeSpeedBoostUnit]=useState("minute");
 const [pppoeSpeedLine,setPppoeSpeedLine]=useState<SubscriberLine|null>(null);
 const [pppoeSpeedRate,setPppoeSpeedRate]=useState({upload:0,download:0,intervalMs:0});
 const pppoeGraphEndRef=useRef(0);
 const [speedRefresh,setSpeedRefresh]=useState<1000|5000>(5000);
 const speedRefreshRef=useRef(speedRefresh);
 const speedSegment=useRef(0);
 const [pppoeSpeedHistory,setPppoeSpeedHistory]=useState<Array<{at:number;upload:number;download:number;segment:number}>>([]);
 const [monitorQueue,setMonitorQueue]=useState<{key:string;upload:number;download:number;burstUpload:number|null;burstDownload:number|null}|null>(null);
 const [pppoeGraphPoint,setPppoeGraphPoint]=useState<number|null>(null);
 const [pppoeLiveTraffic,setPppoeLiveTraffic]=useState<{uploadBytes:string;downloadBytes:string;checkedAt:string;lastSeen:string|null;connected:boolean;customerName:string|null;serverName:string|null;serverAddress:string|null;pingMs:number|null;pingLoss:number|null;pingStatus:"ok"|"timeout"|"unavailable"|"offline";pingError:"permission"|"command_failed"|null;error:string|null}>({uploadBytes:'0',downloadBytes:'0',checkedAt:'',lastSeen:null,connected:false,customerName:null,serverName:null,serverAddress:null,pingMs:null,pingLoss:null,pingStatus:"offline",pingError:null,error:null});
 type ReportPoint={at:number;upload:number;download:number;duration:number;segment:number};
 type SpeedMeasurement={start:number;end:number;ip:string;session:string;points:ReportPoint[];interrupted:boolean;limits:{upload:number;download:number;burstUpload:number|null;burstDownload:number|null}|null;expected:{upload:number;download:number}};
 const runningMeasurement=useRef<SpeedMeasurement|null>(null);
 const [measurement,setMeasurement]=useState<SpeedMeasurement|null>(null);
 const [measurementLeft,setMeasurementLeft]=useState(0);
 const [trafficSession,setTrafficSession]=useState<{identity:string;count:number;ip:string}|null>(null);
 const [reportFile,setReportFile]=useState<File|null>(null);
 const [reportError,setReportError]=useState("");
 const [whatsappConfirm,setWhatsappConfirm]=useState(false);
 const pppoeSpeedSampleRef=useRef<{at:number;sampledAt:number|null;upload:number;download:number;identity:string}|null>(null);
 const pendingPppoeMonitorRef=useRef<{customerId:number;lineId:number}|null>(null);
 const [pppoeServers,setPppoeServers]=useState<PppoeNas[]>([]);
 const [pppoeServiceTypes,setPppoeServiceTypes]=useState<PppoeServiceType[]>([]);
 const [pppoeConnectionMethods,setPppoeConnectionMethods]=useState<PppoeConnectionMethod[]>([]);
 const [pppoeEquipmentStations,setPppoeEquipmentStations]=useState<PppoeEquipmentStation[]>([]);
 const [pppoeEquipmentPools,setPppoeEquipmentPools]=useState<PppoeEquipmentPool[]>([]);
 const [pppoeEquipmentAps,setPppoeEquipmentAps]=useState<PppoeEquipmentAp[]>([]);
 const [pppoeForm,setPppoeForm]=useState<PppoeForm>(blankPppoeForm);
 const [createdPppoe,setCreatedPppoe]=useState<CreatedPppoe|null>(null);
 const [pppoeCopied,setPppoeCopied]=useState(false);
 const pppoeUsernameRef=useRef<HTMLInputElement>(null);
 const pppoePasswordRef=useRef<HTMLInputElement>(null);
 const hotspotUsernameRef=useRef<HTMLInputElement>(null);
 const hotspotPasswordRef=useRef<HTMLInputElement>(null);
 const [identityPhotosOpen,setIdentityPhotosOpen]=useState(false);
 const [identityPhotosLoading,setIdentityPhotosLoading]=useState(false);
 const [identityPhotosError,setIdentityPhotosError]=useState("");
 const [identityPhotos,setIdentityPhotos]=useState<{front:string|null;back:string|null}>({front:null,back:null});
 const [identityVerifyOpen,setIdentityVerifyOpen]=useState(false);
 const [identityCaptureDialogOpen,setIdentityCaptureDialogOpen]=useState(false);
 const [identityVerifyDocument,setIdentityVerifyDocument]=useState<IdentityDocumentDraft|null>(null);
 const [identityVerifyImages,setIdentityVerifyImages]=useState<IdentityImagesDraft>({front:null,back:null});
 const [identityVerifyNames,setIdentityVerifyNames]=useState({firstName:"",lastName:""});
 const [identityVerifyError,setIdentityVerifyError]=useState("");
 const lastOpenedId=useRef<number|null>(null);
 const pendingDetailTab=useRef<"profile"|"lines"|"finance"|"activity"|null>(null);
 const pendingIdentityVerificationId=useRef<number|null>(null);
 useEffect(()=>()=>{Object.values(identityPhotos).forEach(url=>{if(url)URL.revokeObjectURL(url);});},[identityPhotos]);
 useEffect(()=>{
  const checkDevice=()=>{
   const mobileAgent=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
   const available=!mobileAgent;
   setIdentityAvailableOnDevice(available);
   if(!available)setEntryMode("manual");
  };
  checkDevice();
  window.addEventListener("resize",checkDevice);
  return()=>window.removeEventListener("resize",checkDevice);
 },[]);
 useEffect(()=>{if(!detailId){setDetail(null);setDetailLines([]);setDetailActivity([]);setDetailSessions([]);setDetailAuthAttempts([]);setActivityHasMore(false);setActivityOffset(0);setDetailError("");return;}let live=true;setDetailLoading(true);setDetailError("");setDetailTab(pendingDetailTab.current||"profile");pendingDetailTab.current=null;setLineSearch("");setLineTypeFilter("all");setLineStatusFilter("all");fetch(`${endpoint}/subscribers/${detailId}`,{credentials:"include",cache:"no-store"}).then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر تحميل ملف المشترك.");if(live){const item=data.item||null,accounts=Array.isArray(data.accounts)?data.accounts:[];setDetail(item);setDetailLines(accounts);setDetailActivity(Array.isArray(data.activity)?data.activity:[]);setDetailSessions(Array.isArray(data.sessions)?data.sessions:[]);setDetailAuthAttempts(Array.isArray(data.authAttempts)?data.authAttempts:[]);setActivityHasMore(Boolean(data.activityHasMore));setActivityOffset(0);const pendingMonitor=pendingPppoeMonitorRef.current;if(pendingMonitor?.customerId===detailId){pendingPppoeMonitorRef.current=null;const target=accounts.find((line:any)=>line.kind==="pppoe"&&Number(line.id)===pendingMonitor.lineId);if(target){setDetailTab("lines");setPppoeSpeedLine(target as SubscriberLine);}}if(pendingIdentityVerificationId.current===detailId){if(!canVerifyIdentity||identityAvailableOnDevice===false)pendingIdentityVerificationId.current=null;else if(identityAvailableOnDevice===true){pendingIdentityVerificationId.current=null;if(item&&Number(item.identity_verified)!==1){setIdentityVerifyNames({firstName:"",lastName:""});setIdentityVerifyDocument(null);setIdentityVerifyImages({front:null,back:null});setIdentityVerifyError("");setIdentityVerifyOpen(true);}}}}}).catch(error=>{if(live)setDetailError(error instanceof Error?error.message:"تعذر تحميل ملف المشترك.");}).finally(()=>{if(live)setDetailLoading(false);});return()=>{live=false;};},[endpoint,detailId,canVerifyIdentity,identityAvailableOnDevice]);
 useEffect(()=>{
  if(!pppoeSpeedLine||!pppoeSpeedLine.customer_id)return;
  let live=true;
  let nextPingAt=0;
  let consecutiveFailures=0;
  const controller=new AbortController();
  runningMeasurement.current=null;setMeasurement(null);setMeasurementLeft(0);setTrafficSession(null);setReportFile(null);setReportError("");setWhatsappConfirm(false);speedSegment.current=0;pppoeGraphEndRef.current=0;pppoeSpeedSampleRef.current=null;setPppoeSpeedRate({upload:0,download:0,intervalMs:0});setPppoeSpeedHistory([]);setPppoeGraphPoint(null);setMonitorQueue(null);setPppoeLiveTraffic({uploadBytes:'0',downloadBytes:'0',checkedAt:'',lastSeen:null,connected:false,customerName:pppoeSpeedLine.customer_name||null,serverName:pppoeSpeedLine.nas_name||null,serverAddress:pppoeSpeedLine.nas_ip||null,pingMs:null,pingLoss:null,pingStatus:"offline",pingError:null,error:null});
  const read=async()=>{
   const includePing=speedRefreshRef.current!==1000&&Date.now()>=nextPingAt;
   if(includePing)nextPingAt=Date.now()+15_000;
   try{const response=await fetch(`${endpoint}/subscribers/${pppoeSpeedLine.customer_id}/pppoe-lines/${pppoeSpeedLine.id}/traffic?ping=${includePing?"1":"0"}`,{credentials:"include",cache:"no-store",signal:controller.signal}),data=await response.json();if(!live)return;if(!response.ok)throw new Error(data.message||"تعذر قراءة حركة الخط من API.");consecutiveFailures=0;const now=Date.now(),traffic=data.traffic,upload=Number(traffic?.uploadBytes||0),download=Number(traffic?.downloadBytes||0),previous=pppoeSpeedSampleRef.current;
   pppoeGraphEndRef.current=now;
   const ip=String(traffic?.framedIp||data.session?.framedIp||"");
   const identity=[data.server?.address,traffic?.activeSessionId||data.session?.startedAt,ip,traffic?.sessionCount].join("|");
   const sampledAt=Number.isFinite(traffic?.sampledAt)?Number(traffic.sampledAt):null;
   const elapsed=previous?(sampledAt!==null&&previous.sampledAt!==null?sampledAt-previous.sampledAt:now-previous.at):0;
   let nextRate={upload:0,download:0};const rateAvailable=Boolean(previous&&previous.identity===identity&&data.connected&&traffic?.connected&&upload>=previous.upload&&download>=previous.download&&elapsed>0&&elapsed<=Math.max(12_000,speedRefreshRef.current*3));if(previous&&rateAvailable){const seconds=elapsed/1000;nextRate={upload:Math.max(0,(upload-previous.upload)*8/seconds),download:Math.max(0,(download-previous.download)*8/seconds)};}pppoeSpeedSampleRef.current=data.connected&&traffic?.connected?{at:now,sampledAt,upload,download,identity}:null;setPppoeSpeedRate({...nextRate,intervalMs:rateAvailable?elapsed:0});setPppoeLiveTraffic(current=>({uploadBytes:String(traffic?.uploadBytes||'0'),downloadBytes:String(traffic?.downloadBytes||'0'),checkedAt:data.checkedAt||new Date(now).toISOString(),lastSeen:data.session?.lastSeen||null,connected:Boolean(data.connected&&traffic?.connected),customerName:data.customer?.name||pppoeSpeedLine.customer_name||null,serverName:data.server?.name||null,serverAddress:data.server?.address||null,pingMs:traffic?.ping?.averageMs??(data.connected&&!includePing?current.pingMs:null),pingLoss:traffic?.ping?.packetLoss??(data.connected&&!includePing?current.pingLoss:null),pingStatus:traffic?.ping?.status||(data.connected?(includePing?"unavailable":current.pingStatus):"offline"),pingError:traffic?.ping?(traffic.ping.reason==="permission"?"permission":traffic.ping.reason==="command_failed"?"command_failed":null):data.connected&&!includePing?current.pingError:null,error:null}));setPppoeSpeedLine(current=>current&&current.id===pppoeSpeedLine.id?{...current,session_started_at:data.session?.startedAt||current.session_started_at,last_seen:data.session?.lastSeen||current.last_seen,session_seconds:data.traffic?.sessionSeconds??(data.connected?current.session_seconds:null),framed_ip:data.traffic?.framedIp||data.session?.framedIp||null,nas_ip:data.server?.address||current.nas_ip,nas_name:data.server?.name||current.nas_name,live_sessions:data.connected?1:0}:current);
   const count=Number(traffic?.sessionCount)||0;
   setTrafficSession(data.connected&&traffic?.connected?{ip,identity,count}:null);
   if(!rateAvailable)speedSegment.current++;
   const segment=speedSegment.current;
   const active=runningMeasurement.current;
   if(active&&now<=active.end){
    if(!data.connected||!traffic?.connected||count!==1||identity!==active.session)active.interrupted=true;
    else if(previous&&previous.at>=active.start){
     if(rateAvailable)active.points.push({at:now,duration:elapsed,segment,...nextRate});
     else active.interrupted=true;
    }
   }
   if(rateAvailable)setPppoeSpeedHistory(history=>[...history.filter(point=>point.at>=now-120_000),{at:now,segment,...nextRate}].slice(-121));}catch(error){if(live){consecutiveFailures++;pppoeGraphEndRef.current=Date.now();if(runningMeasurement.current)runningMeasurement.current.interrupted=true;pppoeSpeedSampleRef.current=null;setPppoeLiveTraffic(current=>({...current,error:error instanceof Error?error.message:"تعذر قراءة حركة الخط من API."}));}}};
  let timer=0;
  const poll=async()=>{
   const started=performance.now();
   await read();
   if(!live)return;
   const interval=speedRefreshRef.current;
   const retryDelay=consecutiveFailures?Math.min(5_000,1_000*2**Math.min(consecutiveFailures,3)):0;
   timer=window.setTimeout(poll,Math.max(100,retryDelay,interval-(performance.now()-started)));
  };
  void poll();
  return()=>{live=false;window.clearTimeout(timer);controller.abort();pppoeSpeedSampleRef.current=null;};
 },[endpoint,pppoeSpeedLine?.customer_id,pppoeSpeedLine?.id]);
 useEffect(()=>{
  if(detailId!==null||loading)return;
  const storageKey="rl:network-subscribers:return-focus:"+endpoint;
  let id=lastOpenedId.current;
  if(id===null){try{const saved=Number(sessionStorage.getItem(storageKey));if(Number.isSafeInteger(saved)&&saved>0)id=saved;}catch{}}
  if(id===null)return;
  let frame=0,attempts=0,cancelled=false;
  const restoreFocus=()=>{
   if(cancelled)return;
   const targets=Array.from(document.querySelectorAll<HTMLElement>("[data-focus-target-id=\""+id+"\"]"));
   const target=targets.find(element=>element.getClientRects().length>0&&window.getComputedStyle(element).visibility!=="hidden");
   if(target){target.scrollIntoView({block:"center",behavior:"smooth"});target.focus({preventScroll:true});lastOpenedId.current=null;try{sessionStorage.removeItem(storageKey);}catch{};return;}
   if(++attempts<8)frame=requestAnimationFrame(restoreFocus);
  };
  frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(restoreFocus);});
  return()=>{cancelled=true;cancelAnimationFrame(frame);};
 },[detailId,loading,endpoint]);

 const load=async({silent=false}:{silent?:boolean}={})=>{
  if(listRequest.current?.endpoint===endpoint&&!listRequest.current.controller.signal.aborted)return;
  listRequest.current?.controller.abort();
  const request={endpoint,controller:new AbortController()},signal=request.controller.signal;
  listRequest.current=request;
  const pause=(milliseconds:number)=>new Promise<void>(resolve=>{
   const finish=()=>{window.clearTimeout(timer);signal.removeEventListener("abort",finish);resolve();};
   const timer=window.setTimeout(finish,milliseconds);
   signal.addEventListener("abort",finish,{once:true});if(signal.aborted)finish();
  });
  if(!silent)setLoading(true);
  setRefreshing(true);setError("");setListRecovering(false);
  try{
   for(let attempt=0;!signal.aborted;attempt++){
    if(!navigator.onLine){setListRecovering(true);await pause(30_000);continue;}
    try{
     const response=await fetch(endpoint+"/subscribers",{credentials:"include",cache:"no-store",signal});
     const data=await response.json().catch(()=>null);
     if(!response.ok)throw Object.assign(new Error(data?.message||"تعذر تحميل المشتركين."),{retryable:data?.retryable===true&&[429,503].includes(response.status)});
     if(signal.aborted||listRequest.current!==request)return;
     if(!data||!Array.isArray(data.items))throw new Error("تعذر قراءة قائمة المشتركين. أعد المحاولة.");
     setItems(data.items);setCategories(data.categories||[]);setServers(data.servers||[]);setError("");setListRecovering(false);
     return;
    }catch(e){
     if(signal.aborted)return;
     if(!(e instanceof TypeError)&&!(e as {retryable?:boolean})?.retryable)throw e;
     setListRecovering(true);
     await pause(document.hidden?30_000:Math.min(30_000,1000*2**Math.min(attempt,5))+Math.floor(Math.random()*250));
    }
   }
  }catch(e){if(!signal.aborted&&listRequest.current===request){setListRecovering(false);setError(e instanceof Error?e.message:"تعذر تحميل المشتركين.");}}
  finally{if(listRequest.current===request){listRequest.current=null;if(!signal.aborted){setLoading(false);setRefreshing(false);}}}
 };
 useEffect(()=>{void load();const timer=!detailId&&tab==="list"?window.setInterval(()=>void load({silent:true}),30_000):null;return()=>{if(timer!==null)window.clearInterval(timer);listRequest.current?.controller.abort();};},[endpoint,detailId,tab]);
 useEffect(()=>{if(!detailId)return;let live=true;const timer=window.setInterval(async()=>{const revision=lineRevision.current;try{const response=await fetch(`${endpoint}/subscribers/${detailId}?activity=0`,{credentials:"include",cache:"no-store"}),data=await response.json();if(!response.ok||!live||lineRevision.current!==revision)return;setDetail(data.item||null);setDetailLines(Array.isArray(data.accounts)?data.accounts:[]);}catch{}},30_000);return()=>{live=false;window.clearInterval(timer);};},[endpoint,detailId]);
 useEffect(()=>{if(!detailId||!canViewActivity||detailTab!=="activity"||activityKind!=="all")return;let live=true;const timer=window.setInterval(async()=>{try{const response=await fetch(`${endpoint}/subscribers/${detailId}`,{credentials:"include",cache:"no-store"}),data=await response.json();if(!response.ok||!live)return;setDetailActivity(current=>mergeActivityPage(current,Array.isArray(data.activity)?data.activity:[]));setDetailSessions(current=>mergeActivityPage(current,Array.isArray(data.sessions)?data.sessions:[]));setDetailAuthAttempts(current=>mergeActivityPage(current,Array.isArray(data.authAttempts)?data.authAttempts:[]));if(activityOffset===0)setActivityHasMore(Boolean(data.activityHasMore));}catch{}},60_000);return()=>{live=false;window.clearInterval(timer);};},[endpoint,detailId,detailTab,canViewActivity,activityOffset]);

 const openHotspotDialog=async()=>{
  if(!detail)return;
  setHotspotOpen(true);setHotspotLoading(true);setHotspotError("");setHotspotUsernameWarning("");setHotspotPasswordWarning("");setHotspotNoticeError("");setCreatedHotspot(null);
  setHotspotForm(blankHotspotForm);
  try{const response=await fetch(endpoint+"/hotspot/standalone",{credentials:"include",cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر تحميل باقات الهوتسبوت.");const packages=Array.isArray(data.packages)?data.packages:[];setHotspotPackages(packages);setHotspotForm(blankHotspotForm);}
  catch(error){setHotspotNoticeError(error instanceof Error?error.message:"تعذر تحميل باقات الهوتسبوت.");}
  finally{setHotspotLoading(false);}
 };
 const closeHotspotDialog=()=>{if(hotspotBusy)return;setHotspotOpen(false);setHotspotError("");setHotspotUsernameWarning("");setHotspotPasswordWarning("");setHotspotNoticeError("");setCreatedHotspot(null);setHotspotForm(blankHotspotForm);};
 const setHotspotField=(key:keyof HotspotForm,value:string|boolean)=>setHotspotForm(form=>({...form,[key]:value}));
 const createHotspot=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(!detail||hotspotBusy)return;
  if(hotspotUsernameWarning||hotspotPasswordWarning){const message=hotspotUsernameWarning||hotspotPasswordWarning;setHotspotError(message);(hotspotUsernameWarning?hotspotUsernameRef:hotspotPasswordRef).current?.focus();return;}
  const username=hotspotForm.username.trim().toLowerCase(),password=hotspotForm.password;
  if(!hotspotForm.packageVersionId){setHotspotError("اختر باقة هوتسبوت متاحة.");return;}
  if(!/^[a-z0-9_.@-]{1,64}$/.test(username)){setHotspotError("أدخل اسم مستخدم من 1 إلى 64 محرفًا لاتينيًا صغيرًا أو رقمًا، ويمكن استخدام . _ @ -.");return;}
  if(password.length>0&&(Array.from(password).length>15||/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(password))){setHotspotError("كلمة المرور اختيارية؛ تقبل حتى 15 محرفًا غير عربي.");return;}
  const loginMode=password.length>0?"username_password":"code";
  setHotspotBusy(true);setHotspotError("");
  try{
   const response=await fetch(endpoint+"/hotspot/standalone",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({customerId:detail.id,packageVersionId:Number(hotspotForm.packageVersionId),loginMode,username,password,isGift:hotspotForm.isGift,bindFirstMac:hotspotForm.bindFirstMac})});
   const data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر إنشاء الحساب الفردي.");
   setCreatedHotspot(data.item);setHotspotError("");
   const refresh=await fetch(`${endpoint}/subscribers/${detail.id}`,{credentials:"include",cache:"no-store"});const refreshed=await refresh.json();if(refresh.ok){setDetail(refreshed.item||detail);setDetailLines(Array.isArray(refreshed.accounts)?refreshed.accounts:[]);void load({silent:true});}
  }catch(error){setHotspotNoticeError(error instanceof Error?error.message:"تعذر إنشاء الحساب الفردي.");}
  finally{setHotspotBusy(false);}
 };
 const copyCreatedHotspot=async()=>{if(!createdHotspot)return;try{await navigator.clipboard.writeText(createdHotspot.login_mode==="code"?createdHotspot.username:createdHotspot.username+"\t"+createdHotspot.password);setHotspotCopied(true);window.setTimeout(()=>setHotspotCopied(false),1400);}catch{setHotspotNoticeError("تعذر نسخ بيانات الدخول.");}};
 const selectedHotspotPackage=hotspotPackages.find(item=>String(item.package_version_id)===hotspotForm.packageVersionId);
 const openPppoeDialog=async()=>{
  if(!detail)return;
  setPppoeOpen(true);setPppoeStep(1);setPppoeUsernameCheck("idle");setPppoeCheckedUsername("");setShowPppoePassword(false);setPppoeLoading(true);setPppoeError("");setPppoeUsernameWarning("");setPppoePasswordWarning("");setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");setCreatedPppoe(null);setPppoeForm({...blankPppoeForm,address:detail.address||"",latitude:detail.latitude==null?"":String(detail.latitude),longitude:detail.longitude==null?"":String(detail.longitude)});
  try{const [response,equipmentResponse]=await Promise.all([fetch(endpoint+"/pppoe/lines/packages",{credentials:"include",cache:"no-store"}),fetch(`${endpoint}/equipment/customer-options?customerId=${detail.id}`,{credentials:"include",cache:"no-store"})]);const [data,equipment]=await Promise.all([response.json(),equipmentResponse.json()]);if(!response.ok)throw new Error(data.message||"تعذر تحميل باقات PPPoE.");if(!equipmentResponse.ok)throw new Error(equipment.message||"تعذر تحميل قطع المشترك ونطاقات IP.");setPppoePackages(Array.isArray(data.packages)?data.packages:[]);setPppoeServers(Array.isArray(data.servers)?data.servers:[]);setPppoeServiceTypes(Array.isArray(data.serviceTypes)?data.serviceTypes:[]);setPppoeConnectionMethods(Array.isArray(data.connectionMethods)?data.connectionMethods:[]);setPppoeEquipmentStations(Array.isArray(equipment.stations)?equipment.stations:[]);setPppoeEquipmentPools(Array.isArray(equipment.pools)?equipment.pools:[]);setPppoeEquipmentAps(Array.isArray(equipment.aps)?equipment.aps:[]);}
  catch(error){setPppoeNoticeError(error instanceof Error?error.message:"تعذر تحميل باقات PPPoE.");}
  finally{setPppoeLoading(false);}
 };
 const closePppoeDialog=()=>{if(pppoeBusy)return;setPppoeOpen(false);setPppoeStep(1);setPppoeUsernameCheck("idle");setPppoeCheckedUsername("");setShowPppoePassword(false);setPppoeError("");setPppoeUsernameWarning("");setPppoePasswordWarning("");setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");setCreatedPppoe(null);setPppoeForm(blankPppoeForm);};
 const setPppoeField=(key:keyof PppoeForm,value:string)=>setPppoeForm(form=>({...form,[key]:value}));
 const selectedPppoeServiceType=pppoeServiceTypes.find(item=>String(item.id)===pppoeForm.serviceTypeId);
 const availablePppoeConnectionMethods=pppoeConnectionMethods.filter(item=>String(item.service_type_id)===pppoeForm.serviceTypeId);
 const selectedPppoeConnectionMethod=availablePppoeConnectionMethods.find(item=>String(item.id)===pppoeForm.connectionMethodId);
 const selectedPppoeStation=pppoeEquipmentStations.find(item=>String(item.id)===pppoeForm.stationDeviceId);
 const selectedStationPool=pppoeEquipmentPools.find(item=>String(item.id)===pppoeForm.stationPoolId);
 const generatedPppoeStationName=detail?`${detail.first_name} ${detail.last_name}_${pppoeForm.lineName.trim()||"اسم الخط"}`.slice(0,150):"";
 const validPppoeUsername=/^[a-z0-9_.@-]{1,64}$/.test(pppoeForm.username.trim().toLowerCase());
 useEffect(()=>{
  const username=pppoeForm.username.trim().toLowerCase();
  if(!pppoeOpen||!validPppoeUsername||pppoeUsernameWarning){setPppoeUsernameCheck("idle");setPppoeCheckedUsername("");return;}
  const controller=new AbortController();setPppoeUsernameCheck("checking");setPppoeCheckedUsername(username);
  const timer=window.setTimeout(async()=>{try{const response=await fetch(`${endpoint}/pppoe/lines/username-availability?username=${encodeURIComponent(username)}`,{credentials:"include",cache:"no-store",signal:controller.signal});const data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر التحقق من اسم المستخدم.");if(!controller.signal.aborted)setPppoeUsernameCheck(data.available?"available":"taken");}catch{if(!controller.signal.aborted)setPppoeUsernameCheck("error");}},450);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[endpoint,pppoeOpen,pppoeForm.username,pppoeUsernameWarning,validPppoeUsername]);
 const requestPppoeUsernameCheck=async(username:string):Promise<"available"|"taken"|"error">=>{
  setPppoeUsernameCheckBusy(true);setPppoeUsernameCheck("checking");setPppoeCheckedUsername(username);
  try{const response=await fetch(`${endpoint}/pppoe/lines/username-availability?username=${encodeURIComponent(username)}`,{credentials:"include",cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر التحقق من اسم المستخدم.");const result=data.available?"available":"taken";setPppoeUsernameCheck(result);return result;}
  catch{setPppoeUsernameCheck("error");return "error";}
  finally{setPppoeUsernameCheckBusy(false);}
 };
 const continuePppoeStep=async()=>{
  setPppoeError("");
  if(pppoeStep===1){
   if(!pppoeOverrideValid){setPppoeError("أكمل موعد الانتهاء المخصص أو امسح الحقل.");return;}
   if(!pppoeForm.packageVersionId){setPppoeError("اختر بروفايل خدمة متاحًا أولًا.");return;}
   if(!pppoeServers.length){setPppoeError("أضف سيرفرًا مفعّلًا بخدمة PPP أولًا.");return;}
   if(!pppoeForm.serverId){setPppoeError("اختر كل السيرفرات أو سيرفرًا واحدًا.");return;}
   setPppoeStep(2);window.requestAnimationFrame(()=>pppoeUsernameRef.current?.focus());return;
  }
  if(pppoeUsernameWarning||pppoePasswordWarning){setPppoeError(pppoeUsernameWarning||pppoePasswordWarning);return;}
  if(!/^[a-z0-9_.@-]{1,64}$/.test(pppoeForm.username.trim().toLowerCase())){setPppoeError("أدخل اسم مستخدم صحيحًا قبل المتابعة.");pppoeUsernameRef.current?.focus();return;}
  if(!pppoeForm.password||pppoeForm.password.length>64||/[\u0000-\u001f\u007f\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(pppoeForm.password)){setPppoeError("أدخل كلمة مرور صحيحة قبل المتابعة.");pppoePasswordRef.current?.focus();return;}
  const username=pppoeForm.username.trim().toLowerCase();
  const usernameAvailability=await requestPppoeUsernameCheck(username);
  if(usernameAvailability!=="available"){setPppoeError(usernameAvailability==="error"?"تعذر التحقق من توفر اسم المستخدم. تحقق من الاتصال ثم حاول مجددًا.":"اسم مستخدم PPPoE مستخدم مسبقًا. اختر اسمًا آخر؛ لا يرتبط هذا الاسم باسم الباقة.");pppoeUsernameRef.current?.focus();return;}
  setPppoeStep(3);window.requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('[data-pppoe-step="3"] button')?.focus());
 };
 const createPppoe=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(!detail||pppoeBusy)return;
  if(!pppoeOverrideValid){setPppoeError("أكمل موعد الانتهاء المخصص أو امسح الحقل.");setPppoeStep(1);return;}
  if(pppoeUsernameWarning||pppoePasswordWarning){const message=pppoeUsernameWarning||pppoePasswordWarning;setPppoeError(message);(pppoeUsernameWarning?pppoeUsernameRef:pppoePasswordRef).current?.focus();return;}
  const username=pppoeForm.username.trim().toLowerCase(),password=pppoeForm.password;
  if(!pppoeForm.packageVersionId){setPppoeError("اختر بروفايل خدمة متاحًا.");return;}
  if(!/^[a-z0-9_.@-]{1,64}$/.test(username)){setPppoeError("أدخل اسم مستخدم من 1 إلى 64 محرفًا لاتينيًا صغيرًا أو رقمًا، ويمكن استخدام . _ @ -.");pppoeUsernameRef.current?.focus();return;}
  if(!password||password.length>64||/[\u0000-\u001f\u007f\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(password)){setPppoeError("أدخل كلمة مرور من 1 إلى 64 محرفًا غير عربي.");pppoePasswordRef.current?.focus();return;}
  if(!pppoeServers.length){setPppoeError("أضف سيرفرًا مفعّلًا بخدمة PPP أولًا.");return;}
  if(!pppoeForm.serverId){setPppoeError("اختر كل سيرفرات PPP أو سيرفرًا واحدًا.");return;}
  if((pppoeForm.latitude&&!pppoeForm.longitude)||(!pppoeForm.latitude&&pppoeForm.longitude)){setPppoeError("أدخل خط العرض والطول معًا لتحديد الموقع بدقة.");return;}
  if(selectedPppoeServiceType?.code==="wifi_outdoor"&&!pppoeForm.connectionMethodId){setPppoeError("اختر طريقة الاتصال لهذا النوع من الخدمة.");return;}
  const isOutdoorBox=selectedPppoeServiceType?.code==="wifi_outdoor"&&selectedPppoeConnectionMethod?.code==="distribution_box";
  const isOutdoorStation=selectedPppoeServiceType?.code==="wifi_outdoor"&&selectedPppoeConnectionMethod?.code==="station";
  if(isOutdoorBox&&!pppoeForm.distributionBoxSerial.trim()){setPppoeError("أدخل الرقم التسلسلي لعلبة التوزيع.");return;}
  if(isOutdoorStation&&!pppoeForm.createStation&&!pppoeForm.stationDeviceId){setPppoeError("اختر قطعة Station مسجلة أو أضف قطعة جديدة.");return;}
  if(isOutdoorStation&&pppoeForm.createStation&&(!pppoeForm.stationVendor||!pppoeForm.stationPoolId)){setPppoeError("اختر نوع القطعة ونطاق IP للإدارة.");return;}
  if(isOutdoorStation&&pppoeForm.createStation&&!pppoeForm.lineName.trim()){setPppoeError("أدخل اسم الخط في خطوة بيانات الدخول ليُستخدم في اسم القطعة تلقائيًا.");return;}
  setPppoeBusy(true);setPppoeError("");
  try{const response=await fetch(endpoint+"/pppoe/lines",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({customerId:detail.id,packageVersionId:Number(pppoeForm.packageVersionId),simultaneousSessions:pppoeForm.simultaneousSessions||null,lineName:pppoeForm.lineName,allowedNasId:pppoeForm.serverId==="all"?null:Number(pppoeForm.serverId),username,password,expiresAtOverride:pppoeForm.expiresAtOverride||null,serviceTypeId:pppoeForm.serviceTypeId||null,connectionMethodId:pppoeForm.connectionMethodId||null,distributionBoxSerial:pppoeForm.distributionBoxSerial||null,distributionBoxDescription:pppoeForm.distributionBoxDescription||null,stationDeviceId:isOutdoorStation&&!pppoeForm.createStation?Number(pppoeForm.stationDeviceId):null,newStation:isOutdoorStation&&pppoeForm.createStation?{poolId:Number(pppoeForm.stationPoolId),name:generatedPppoeStationName,vendor:pppoeForm.stationVendor,model:null,serialNumber:pppoeForm.stationSerial,macAddress:null,parentApId:pppoeForm.stationParentApId?Number(pppoeForm.stationParentApId):null,address:pppoeForm.address,latitude:pppoeForm.latitude,longitude:pppoeForm.longitude}:null,address:pppoeForm.address||null,latitude:pppoeForm.latitude||null,longitude:pppoeForm.longitude||null})});const data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر إنشاء خط PPPoE.");setCreatedPppoe({...data.item,password});const refresh=await fetch(`${endpoint}/subscribers/${detail.id}`,{credentials:"include",cache:"no-store"});const refreshed=await refresh.json();if(refresh.ok){setDetail(refreshed.item||detail);setDetailLines(Array.isArray(refreshed.accounts)?refreshed.accounts:[]);void load({silent:true});}}
  catch(error){const message=error instanceof Error?error.message:"تعذر إنشاء خط PPPoE.";if(message.includes("مستخدمًا مسبقًا")||message.includes("محجوز مسبقًا")){setPppoeUsernameCheck("taken");setPppoeCheckedUsername(username);setPppoeError(message);pppoeUsernameRef.current?.focus();}else setPppoeNoticeError(message);}
  finally{setPppoeBusy(false);}
 };
 const copyCreatedPppoe=async()=>{if(!createdPppoe)return;try{await navigator.clipboard.writeText(createdPppoe.username+"\t"+createdPppoe.password);setPppoeCopied(true);window.setTimeout(()=>setPppoeCopied(false),1400);}catch{setPppoeNoticeError("تعذر نسخ بيانات الدخول.");}};
 const updatePppoeLine=async(line:SubscriberLine,action:"activate"|"enable"|"disable")=>{
  const customerId=Number(line.customer_id||detail?.id);if(!customerId||line.kind!=="pppoe"||pppoeLineBusyId!==null)return;
  setPppoeLineBusyId(line.id);setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");
  try{
   const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/${action==="activate"?"activate":"status"}`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:action==="activate"?"{}":JSON.stringify({status:action==="enable"?"enabled":"disabled"})});
   const result=await response.json();if(!response.ok)throw new Error(result.message||"تعذر تحديث خط PPPoE.");
   applyLineResult(line,{...(result.status?{status:result.status}:{}),...(result.lifecycle?{lifecycle:result.lifecycle}:{}),...(result.expiresAt?{expires_at:utcResultDate(result.expiresAt)}:{}),...(result.graceExpiresAt?{grace_expires_at:utcResultDate(result.graceExpiresAt)}:{})});void refreshLineResult(customerId);
   if(action==="activate"&&result.lifecycle==="ended")setPppoeNoticeWarning("انتهت صلاحية الخط قبل تفعيله.");
   else if(action==="disable"&&result.disconnectPending)setPppoeNoticeWarning("أُوقف تسجيل الدخول الجديد، لكن لم يصل تأكيد فصل الجلسة الحالية. سيعيد النظام المحاولة تلقائيًا.");
   else setPppoeNoticeMessage(result.awaitingFirstConnection?"تم إتاحة الحساب؛ تبدأ الصلاحية عند أول اتصال ناجح.":action==="activate"?"تم بدء الخدمة واحتساب موعد الانتهاء.":action==="disable"?"تم إيقاف خط PPPoE.":"تم تفعيل خط PPPoE.");
  }catch(error){setPppoeNoticeError(error instanceof Error?error.message:"تعذر تحديث خط PPPoE.");}
  finally{setPppoeLineBusyId(null);}
 };
 const utcResultDate=(value:string|null|undefined)=>value?(/[zZ]|[+-]\d\d:\d\d$/.test(value)?value:value.replace(" ","T")+"Z"):null;
 const applyLineResult=(line:SubscriberLine,patch:Partial<SubscriberPppoeLine>,remove=false)=>{
  if(lineContext.current.endpoint!==endpoint)return;
  lineRevision.current++;
  listRequest.current?.controller.abort();listRequest.current=null;
  setLoading(false);setRefreshing(false);setListRecovering(false);
  const customerId=Number(line.customer_id||detail?.id);
  setItems(current=>current.map(item=>Number(item.id)!==customerId?item:{...item,pppoe_count:remove?Math.max(0,Number(item.pppoe_count)-1):item.pppoe_count,pppoe_lines:(item.pppoe_lines||[]).filter(entry=>!remove||Number(entry.id)!==Number(line.id)).map(entry=>Number(entry.id)===Number(line.id)?{...entry,...patch}:entry)}));
  if(Number(lineContext.current.detailId)===customerId)setDetailLines(current=>current.filter(entry=>!remove||entry.kind!=="pppoe"||Number(entry.id)!==Number(line.id)).map(entry=>entry.kind==="pppoe"&&Number(entry.id)===Number(line.id)?{...entry,...patch}:entry));
 };
 const refreshLineResult=async(customerId:number)=>{
  if(lineContext.current.endpoint!==endpoint)return;
  if(Number(lineContext.current.detailId)!==customerId){void load({silent:true});return;}
  const revision=lineRevision.current;
  try{const response=await fetch(`${endpoint}/subscribers/${customerId}`,{credentials:"include",cache:"no-store"}),body=await response.json();
   if(response.ok&&lineContext.current.endpoint===endpoint&&Number(lineContext.current.detailId)===customerId&&lineRevision.current===revision){setDetail(body.item||detail);setDetailLines(Array.isArray(body.accounts)?body.accounts:[]);}
  }catch{/* The committed result remains visible; the existing refresh handles recovery. */}
 };
 const showAppliedResult=(message:string,result:{applicationStatus?:string;disconnectPending?:boolean})=>{
  if(result.disconnectPending||result.applicationStatus==="pending"){setPppoeNoticeWarning(message+" حُفظ التغيير، والتطبيق ينتظر إعادة اتصال الخط.");return;}
  setPppoeNoticeMessage(message+(result.applicationStatus==="reconnect_requested"?" طُلبت إعادة اتصال الجلسة لتطبيق الإعدادات.":result.applicationStatus==="next_login"?" تُطبّق الإعدادات عند الاتصال القادم.":""));
 };
 const runPppoeLineAction=async(line:SubscriberLine,action:"renew"|"disconnect"|"archive"|"end",renewal?:{mode:"package"|"manual";expiresAt?:string;expectedSubscriptionId?:number})=>{
  const customerId=Number(line.customer_id||detail?.id);if(!customerId||line.kind!=="pppoe"||pppoeLineBusyId!==null)return;
  let succeeded=false;setPppoeLineBusyId(line.id);setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");
  try{
   const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/${action}`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(renewal||{})});
   const result=await response.json();if(!response.ok)throw new Error(result.message||"تعذر تنفيذ الإجراء على خط PPPoE.");
   if(action==="renew"){succeeded=true;applyLineResult(line,result.lineUpdate||{});setRenewLine(null);showAppliedResult("تم تجديد الباقة.",result);void refreshLineResult(customerId);return;}
   if(action==="disconnect"){
    const attempted=Number(result.attempted)||0,acknowledged=Number(result.acknowledged)||0;
    if(result.disconnectPending)setPppoeNoticeWarning("لم يتأكد قطع الجلسة. راجع اتصال السيرفر ثم أعد المحاولة.");
    else if(attempted===0)setPppoeNoticeWarning("لا توجد جلسة نشطة لهذا الخط حاليًا.");
    else if(acknowledged===attempted&&result.verified===true)setPppoeNoticeMessage("تم قطع الجلسة بنجاح.");
    else setPppoeNoticeWarning("لم يتأكد قطع الجلسة من السيرفر.");
    succeeded=true;
    if(detailId===customerId)void(async()=>{try{const refreshedResponse=await fetch(`${endpoint}/subscribers/${customerId}`,{credentials:"include",cache:"no-store"}),refreshed=await refreshedResponse.json();if(refreshedResponse.ok){setDetail(refreshed.item||detail);setDetailLines(Array.isArray(refreshed.accounts)?refreshed.accounts:[]);}}catch{/* Keep the disconnect result visible even if the detail refresh fails. */}})();
    else void load({silent:true});
    return;
   }
   applyLineResult(line,action==="end"?{lifecycle:"ended"}:{},action==="archive");
   succeeded=true;showAppliedResult(action==="archive"?"تم حذف الخط من القائمة وأُرشف مع الاحتفاظ بسجل الاشتراكات.":"تم إنهاء الاشتراك وإيقاف تسجيل الدخول.",result);void refreshLineResult(customerId);
  }catch(error){const message=error instanceof Error?error.message:"تعذر تنفيذ الإجراء على خط PPPoE.";if(action==="renew"){if(succeeded)setPppoeNoticeWarning("تم التجديد، لكن تعذر تحديث العرض. اضغط تحديث.");else setRenewError(message);}else setPppoeNoticeError(message);}
  finally{setPppoeLineBusyId(null);if(action==="disconnect")setPendingDisconnectLine(null);if(action==="archive"&&succeeded)setPppoeArchiveLine(null);if(action==="end"&&succeeded)setPppoeEndLine(null);}
 };
 const savePppoeSpeedBoost=async()=>{
  const line=pppoeSpeedBoostLine;if(!line||pppoeLineBusyId!==null)return;
  setPppoeLineBusyId(line.id);setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");
  try{
   const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/speed-boost`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({downloadMbps:Number(pppoeSpeedBoostDownload),uploadMbps:Number(pppoeSpeedBoostUpload),durationValue:Number(pppoeSpeedBoostDuration),durationUnit:pppoeSpeedBoostUnit})}),result=await response.json();
   if(!response.ok)throw new Error(result.message||"تعذر رفع سرعة الخط مؤقتًا.");
   applyLineResult(line,{speed_boost_expires_at:utcResultDate(result.expiresAt),speed_boost_download_bps:String(Number(pppoeSpeedBoostDownload)*1_000_000),speed_boost_upload_bps:String(Number(pppoeSpeedBoostUpload)*1_000_000)});
   setPppoeSpeedBoostLine(null);setPppoeNoticeMessage(`تم تطبيق تنزيل ${pppoeSpeedBoostDownload} Mbps ورفع ${pppoeSpeedBoostUpload} Mbps حتى ${detailDate(result.expiresAt)} دون فصل الجلسة.`);
   void refreshLineResult(Number(line.customer_id||detail?.id));
  }catch(error){setPppoeNoticeError(error instanceof Error?error.message:"تعذر رفع سرعة الخط مؤقتًا.");}
  finally{setPppoeLineBusyId(null);}
 };
 const openPppoeSpeedBoost=(line:SubscriberLine)=>{setPppoeSpeedBoostLine(line);setPppoeSpeedBoostDownload(line.download_bps?String(Number(line.download_bps)/1_000_000):"");setPppoeSpeedBoostUpload(line.upload_bps?String(Number(line.upload_bps)/1_000_000):"");setPppoeSpeedBoostDuration("30");setPppoeSpeedBoostUnit("minute");};
 const openPppoeUsageHistory=async(line:SubscriberLine)=>{setPppoeUsageHistory({line,sessions:[]});setPppoeUsageHistoryError("");setPppoeUsageHistoryLoading(true);try{const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/usage-history`,{credentials:"include",cache:"no-store"}),data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر تحميل سجل استهلاك الخط.");setPppoeUsageHistory({line,sessions:Array.isArray(data.sessions)?data.sessions:[]});}catch(error){setPppoeUsageHistoryError(error instanceof Error?error.message:"تعذر تحميل سجل استهلاك الخط.");}finally{setPppoeUsageHistoryLoading(false);}};
 const openPppoeExpiryEditor=(line:SubscriberLine)=>{setPppoeExpiryLine(line);setPppoeExpiryError("");setPppoeExpiryValue("");if(line.expires_at){try{const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:line.service_timezone||"Asia/Damascus",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(line.expires_at)).filter(part=>part.type!=="literal").map(part=>[part.type,part.value]));setPppoeExpiryValue(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`);}catch{}}};
 const savePppoeExpiry=async()=>{if(!pppoeExpiryLine||!pppoeExpiryValue||pppoeLineBusyId!==null)return;if(!pppoeExpiryValid)return;setPppoeExpiryError("");setPppoeLineBusyId(pppoeExpiryLine.id);setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");try{const response=await fetch(`${endpoint}/pppoe/lines/${pppoeExpiryLine.id}/expiry`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({expiresAt:pppoeExpiryValue})}),result=await response.json();if(!response.ok){if(["PPPOE_LINE_EXPIRY_INVALID","PPPOE_LINE_EXPIRY_PAST"].includes(result.code)){setPppoeExpiryError(result.message);return;}throw new Error(result.message||"تعذر تعديل موعد انتهاء الاشتراك.");}applyLineResult(pppoeExpiryLine,result.lineUpdate||{expires_at:utcResultDate(result.expiresAt),grace_expires_at:utcResultDate(result.graceExpiresAt)});setPppoeNoticeMessage("تم حفظ تاريخ الانتهاء؛ تستخدمه الاتصالات القادمة.");setPppoeExpiryLine(null);void refreshLineResult(Number(pppoeExpiryLine.customer_id||detail?.id));}catch(error){setPppoeNoticeError(error instanceof Error?error.message:"تعذر تعديل موعد انتهاء الاشتراك.");}finally{setPppoeLineBusyId(null);}};
 const closeRenewal=()=>{if(pppoeLineBusyId!==null)return;renewRequest.current++;setRenewLine(null);setRenewLoading(false);};
 const openRenewal=async(line:SubscriberLine)=>{
  if(pppoeLineBusyId!==null)return;
  const request=++renewRequest.current;
  setRenewLine(line);setRenewMode("package");setRenewOptions(null);setRenewDate("");setRenewDateValid(true);setRenewError("");setRenewLoading(true);
  try{
   const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/renew-options`,{credentials:"include",cache:"no-store"}),data=await response.json();
   if(request!==renewRequest.current)return;
   if(!response.ok)throw new Error(data.message||"تعذر تحميل خيارات التجديد.");
   setRenewOptions(data);
  }catch(error){if(request===renewRequest.current)setRenewError(error instanceof Error?error.message:"تعذر تحميل خيارات التجديد.");}
  finally{if(request===renewRequest.current)setRenewLoading(false);}
 };
 const closeProfileChange=()=>{if(pppoeLineBusyId!==null)return;profileRequest.current++;setProfileLine(null);setProfileLoading(false);};
 const openProfileChange=async(line:SubscriberLine)=>{
  if(pppoeLineBusyId!==null)return;
  const request=++profileRequest.current;
  setProfileLine(line);setProfileChoices(null);setProfileVersion("");setProfileError("");setProfileLoading(true);setProfileApplyMode("preserve");
  try{const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/profile-options`,{credentials:"include",cache:"no-store"}),data=await response.json();
   if(profileRequest.current!==request)return;if(!response.ok)throw new Error(data.message||"تعذر تحميل الباقات المتاحة.");
   setProfileChoices(data);setProfileApplyMode(data.canPreserve?"preserve":"restart");
  }catch(error){if(profileRequest.current===request)setProfileError(error instanceof Error?error.message:"تعذر تحميل الباقات.");}
  finally{if(profileRequest.current===request)setProfileLoading(false);}
 };
 const saveProfileChange=async()=>{
  if(!profileLine||!profileChoices||!profileVersion||pppoeLineBusyId!==null)return;
  setPppoeLineBusyId(profileLine.id);setProfileError("");setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");
  try{const response=await fetch(`${endpoint}/pppoe/lines/${profileLine.id}/profile`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({packageVersionId:Number(profileVersion),expectedSubscriptionId:profileChoices.subscriptionId,mode:profileApplyMode})}),data=await response.json();
   if(!response.ok)throw new Error(data.message||"تعذر تغيير بروفايل الخط.");
   applyLineResult(profileLine,data.lineUpdate||{});
   setProfileLine(null);showAppliedResult("تم تغيير البروفايل إلى "+data.packageName+".",data);
   void refreshLineResult(Number(profileLine.customer_id||detail?.id));
  }catch(error){setProfileError(error instanceof Error?error.message:"تعذر تغيير البروفايل.");}
  finally{setPppoeLineBusyId(null);}
 };
 const selectedChangeProfile=profileChoices?.packages.find(item=>String(item.packageVersionId)===profileVersion);
 const subscriberPppoeActions=(line:SubscriberLine):Array<{value:string;label:string;icon:LucideIcon;danger?:boolean;iconTileClassName?:string;iconClassName?:string}>=>{
  const actions:Array<{value:string;label:string;icon:LucideIcon;danger?:boolean;iconTileClassName?:string;iconClassName?:string}>=[
   {value:"applied_speed",label:"فحص السرعة المطبّقة",icon:Gauge},
   {value:"session_limit",label:"حد الاتصالات المتزامنة",icon:Wifi},
   {value:"profile",label:"تغيير البروفايل",icon:Radio,iconClassName:"text-blue-600 dark:text-blue-300"},
   {value:"monitor",label:"مراقبة السرعة",icon:Gauge,iconTileClassName:"bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300"},
   {value:"history",label:"سجل الاستهلاك",icon:Activity,iconTileClassName:"bg-violet-50 text-violet-700 dark:bg-violet-400/10 dark:text-violet-300"},
   {value:"speed_boost",label:"رفع سرعة مؤقتة",icon:Zap,iconTileClassName:"bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300"},
   {value:"expiry",label:"تعديل تاريخ الانتهاء",icon:CalendarDays,iconTileClassName:"bg-blue-50 text-blue-700 dark:bg-blue-400/10 dark:text-blue-300"},
  ];
  const ended=line.lifecycle==="ended"||line.lifecycle==="cancelled";
  if(line.lifecycle==="pending")actions.push({value:"activate",label:"بدء الخدمة",icon:CheckCircle2,iconTileClassName:"bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300"});
  else if(!ended&&line.status==="enabled")actions.push({value:"disable",label:"إيقاف الخط",icon:CircleX,iconTileClassName:"bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300"});
  else if(!ended)actions.push({value:"enable",label:"تفعيل الخط",icon:CheckCircle2,iconTileClassName:"bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300"});
  actions.push({value:"renew",label:"تجديد الباقة",icon:CreditCard,iconTileClassName:"bg-teal-50 text-teal-700 dark:bg-teal-400/10 dark:text-teal-300"});
  actions.push({value:"disconnect",label:"طرد الجلسة النشطة",icon:WifiOff,iconTileClassName:"bg-orange-50 text-orange-700 dark:bg-orange-400/10 dark:text-orange-300"});
  if(!ended)actions.push({value:"end",label:"إنهاء الاشتراك",icon:CircleX,iconTileClassName:"bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300"});
  actions.push({value:"archive",label:"حذف الخط",icon:Trash2,danger:true,iconTileClassName:"bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300"});
  return actions;
 };
 const dispatchPppoeLineAction=(line:SubscriberLine,action:string)=>{
  if(action==="applied_speed"){void inspectAppliedSpeed(line);return;}
  if(action==="session_limit"){setSessionLine(line);setSessionLimit(String(line.simultaneous_sessions_override??""));setSessionLimitError("");return;}
  if(action==="profile"){void openProfileChange(line);return;}
  if(action==="monitor"){setPppoeSpeedLine({...line,customer_id:Number(line.customer_id||detail?.id)});return;}
  if(action==="history"){void openPppoeUsageHistory(line);return;}
  if(action==="speed_boost"){if(Number(line.live_sessions)<1){setPppoeNoticeWarning("لا يمكن رفع السرعة مؤقتًا؛ الخط غير متصل حاليًا.");return;}openPppoeSpeedBoost(line);return;}
  if(action==="expiry"){openPppoeExpiryEditor(line);return;}
  if(action==="activate"||action==="enable"||action==="disable"){void updatePppoeLine(line,action);return;}
  if(action==="disconnect"){if(pppoeLineBusyId===null)setPendingDisconnectLine(line);return;}
  if(action==="renew"){void openRenewal(line);return;}
  if(action==="end"){setPppoeEndLine(line);return;}
  if(action==="archive"){setPppoeArchiveLine(line);}
 };
 const dispatchPppoeDetailAction=(line:SubscriberLine,action:string)=>dispatchPppoeLineAction({...line,customer_id:Number(line.customer_id||detail?.id)},action);
 // List summaries do not carry the detail API's kind discriminator.
 const dispatchSubscriberPppoeAction=(item:Subscriber,line:SubscriberLine,action:string)=>dispatchPppoeLineAction({...line,kind:"pppoe",customer_id:Number(line.customer_id||item.id),customer_name:line.customer_name||`${item.first_name} ${item.last_name}`.trim()},action);
 const selectedPppoePackage=pppoePackages.find(item=>String(item.package_version_id)===pppoeForm.packageVersionId);
 const filteredDetailLines=useMemo(()=>{
  const query=lineSearch.trim().toLocaleLowerCase();
  return detailLines.filter(line=>{
   const state=line.lifecycle==="pending"?"pending":line.lifecycle==="ended"?"ended":line.status==="disabled"?"disabled":"active";
   if(lineTypeFilter!=="all"&&line.kind!==lineTypeFilter)return false;
   if(lineStatusFilter!=="all"&&state!==lineStatusFilter)return false;
   if(!query)return true;
   return [line.username,line.line_name,line.service_name,line.service_type_name,line.connection_method_name,line.address,line.nas_ip].some(value=>String(value||"").toLocaleLowerCase().includes(query));
  });
 },[detailLines,lineSearch,lineTypeFilter,lineStatusFilter]);
 const categoryOptions=useMemo(()=>[
  {value:"",label:"كل التصنيفات",icon:Tags,iconTileClassName:"bg-violet-50 text-violet-700 dark:bg-violet-400/10 dark:text-violet-200"},
  ...categories.map(category=>({value:String(category.id),label:category.name,hint:`${items.filter(item=>(item.category_ids||"").split(",").includes(String(category.id))).length.toLocaleString("ar")} مشترك`,icon:Tags,iconTileClassName:"bg-violet-50 text-violet-700 dark:bg-violet-400/10 dark:text-violet-200"}))
 ],[categories,items]);
 const serverOptions=useMemo(()=>[
  {value:"",label:"كل السيرفرات",icon:Server,iconTileClassName:"bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-200"},
  ...servers.map(server=>({value:server.address,label:server.name,hint:`${items.filter(item=>(item.server_addresses||"").split(",").includes(server.address)).length.toLocaleString("ar")} مشترك`,icon:Server,iconTileClassName:"bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-200"}))
 ],[servers,items]);
 const profileOptions=useMemo(()=>{const names=Array.from(new Set(items.flatMap(item=>(item.pppoe_lines||[]).map(line=>String(line.service_name||"").trim()).filter(Boolean)))).sort((a,b)=>a.localeCompare(b,"ar"));const iconTileClassName="bg-blue-50 text-blue-700 dark:bg-blue-400/10 dark:text-blue-200";return [{value:"",label:"كل البروفايلات",icon:Radio,iconTileClassName},...names.map(name=>({value:name,label:name,hint:`${items.filter(item=>(item.pppoe_lines||[]).some(line=>line.service_name===name)).length.toLocaleString("ar")} مشترك`,icon:Radio,iconTileClassName}))];},[items]);
 const nameOptions=useMemo(()=>{const iconTileClassName="bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-200";return [{value:"",label:"كل الأسماء",icon:Users,iconTileClassName},...items.map(item=>({value:String(item.id),label:`${item.first_name} ${item.last_name}`.trim(),hint:item.phone||"ملف المشترك",icon:UserRound,iconTileClassName}))].sort((a,b)=>a.value===""?-1:b.value===""?1:a.label.localeCompare(b.label,"ar"));},[items]);
 const activeFilterCount=Number(quickLineFilter!=="all")+Number(Boolean(dashboardFilter))+Number(statusFilter!=="all")+Number(verificationFilter!=="all")+Number(connectionFilter!=="all")+Number(subscriptionFilter!=="all")+Number(createdTodayFilter&&!dashboardFilter)+Number(Boolean(nameFilter))+Number(Boolean(categoryFilter))+Number(Boolean(serverFilter))+Number(Boolean(profileFilter));
 const clearSubscriberFilters=()=>{setQuickLineFilter("all");onClearDashboardFilter?.();setStatusFilter("all");setVerificationFilter("all");setConnectionFilter("all");setSubscriptionFilter("all");setCreatedTodayFilter(false);setNameFilter("");setCategoryFilter("");setServerFilter("");setProfileFilter("");};
 const toggleSubscriberFilterPanel=()=>{const next=!filterPanelOpen;setFilterPanelOpen(next);if(!next)return;requestAnimationFrame(()=>requestAnimationFrame(()=>{const panel=document.getElementById("subscriber-filter-panel");if(!panel)return;const behavior=window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth";panel.scrollIntoView({behavior,block:"center",inline:"nearest"});}));};
 const selectedName=items.find(item=>String(item.id)===nameFilter);
 const dashboardFilterLabels:Record<string,string>={total_lines:"مشتركو PPPoE",connected:"خطوط PPPoE المتصلة",active_disconnected:"خطوط PPPoE المفعّلة غير المتصلة",expired:"خطوط PPPoE منتهية الاشتراك",suspended:"خطوط PPPoE الموقوفة",pending:"خطوط PPPoE غير المفعّلة",quota_exhausted:"خطوط PPPoE التي نفد حجمها",expiring_soon:"اشتراكات قاربت على الانتهاء",quota_approaching:"باقات قاربت على الاستهلاك",new_today:"مشتركون أضيفوا اليوم"};
 const dashboardToken=dashboardFilter?{key:"dashboard",label:dashboardFilterLabels[dashboardFilter]||"تصفية من لوحة التحكم",icon:Activity,clear:()=>onClearDashboardFilter?.()}:null;
 const activeFilterTokens=[
  ...(quickLineFilter!=="all"?[{key:"quick-line",label:"حالة الخط: "+quickLineOptions.find(option=>option.value===quickLineFilter)?.label,icon:ListFilter,clear:()=>setQuickLineFilter("all")}]:[]),
   ...(dashboardToken?[dashboardToken]:[]),
  ...(statusFilter!=="all"?[{key:"status",label:`التفعيل: ${statusLabel[statusFilter]}`,icon:ShieldCheck,clear:()=>setStatusFilter("all" as const)}]:[]),
  ...(connectionFilter!=="all"?[{key:"connection",label:`الاتصال: ${connectionFilter==="online"?"متصل":"غير متصل"}`,icon:Wifi,clear:()=>setConnectionFilter("all" as const)}]:[]),
  ...(subscriptionFilter!=="all"?[{key:"subscription",label:`الاشتراك: ${subscriptionFilter==="expired"?"منتهي":"ساري"}`,icon:Clock3,clear:()=>setSubscriptionFilter("all" as const)}]:[]),
  ...(!dashboardFilter&&createdTodayFilter?[{key:"created-today",label:"أُضيف اليوم",icon:CalendarDays,clear:()=>setCreatedTodayFilter(false)}]:[]),
  ...(verificationFilter!=="all"?[{key:"verification",label:`التوثيق: ${verificationFilter==="verified"?"موثق":"غير موثق"}`,icon:BadgeCheck,clear:()=>setVerificationFilter("all" as const)}]:[]),
  ...(categoryFilter?[{key:"category",label:`التصنيف: ${categories.find(category=>String(category.id)===categoryFilter)?.name||"محدد"}`,icon:Tags,clear:()=>setCategoryFilter("")}]:[]),
  ...(serverFilter?[{key:"server",label:`السيرفر: ${servers.find(server=>server.address===serverFilter)?.name||serverFilter}`,icon:Server,clear:()=>setServerFilter("")}]:[]),
  ...(profileFilter?[{key:"profile",label:`البروفايل: ${profileFilter}`,icon:Radio,clear:()=>setProfileFilter("")}]:[]),
  ...(nameFilter?[{key:"name",label:"الاسم: "+(selectedName?[selectedName.first_name,selectedName.last_name].filter(Boolean).join(" "):"محدد"),icon:UserRound,clear:()=>setNameFilter("")}]:[]),
 ];
 const baseFiltered=useMemo(()=>{
  const q=query.trim().toLowerCase();
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:dashboardTimezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const isToday=(value:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:dashboardTimezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value))===today;
  const matchesDashboard=(item:Subscriber)=>{if(!dashboardFilter)return true;if(dashboardFilter==="new_today")return Boolean(item.pppoe_lines?.length)&&isToday(item.created_at);if(dashboardFilter==="total_lines")return Boolean(item.pppoe_lines?.length);return (item.pppoe_lines||[]).some(line=>dashboardPppoeLineMatches(line,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent,item.status==="suspended"));};
  return items.filter(item=>matchesDashboard(item)&&(!nameFilter||String(item.id)===nameFilter)&&(!createdTodayFilter||isToday(item.created_at))&&(statusFilter==="all"||item.status===statusFilter)&&(verificationFilter==="all"||(verificationFilter==="verified"?Number(item.identity_verified)===1:Number(item.identity_verified)!==1))&&(connectionFilter==="all"||(connectionFilter==="online"?Number(item.is_online)===1:Number(item.is_online)!==1))&&(subscriptionFilter==="all"||(subscriptionFilter==="expired"?Number(item.has_expired_subscription)===1:Number(item.has_current_subscription)===1))&&(!categoryFilter||(item.category_ids||"").split(",").includes(categoryFilter))&&(!serverFilter||(item.server_addresses||"").split(",").includes(serverFilter))&&(!profileFilter||(item.pppoe_lines||[]).some(line=>line.service_name===profileFilter&&dashboardPppoeLineMatches(line,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent,item.status==="suspended")))&&(!q||[
   item.first_name,item.last_name,item.phone,item.address,item.categories,...(item.pppoe_lines||[]).flatMap(line=>[line.username,line.line_name,line.service_name])
  ].some(value=>String(value||"").toLowerCase().includes(q))));
 },[items,query,nameFilter,statusFilter,verificationFilter,connectionFilter,subscriptionFilter,createdTodayFilter,dashboardTimezone,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent,categoryFilter,serverFilter,profileFilter]);
 const quickCandidateLines=(item:Subscriber):AvailabilityLine[]=>[
  ...(item.pppoe_lines||[]).filter(line=>(!profileFilter||line.service_name===profileFilter)&&dashboardPppoeLineMatches(line,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent,item.status==="suspended")),
  ...(!profileFilter?item.hotspot_lines||[]:[])
 ];
 const quickLineCounts=useMemo(()=>{
  const counts:Record<QuickLineFilter,number>={all:0,connected:0,disconnected:0,pending:0,disabled:0,expired:0,quota:0};
  for(const item of baseFiltered)for(const line of quickCandidateLines(item))for(const option of quickLineOptions)if(quickLineMatches(line,option.value,item.status==="suspended"))counts[option.value]++;
  return counts;
 },[baseFiltered,profileFilter,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent]);
 const filtered=useMemo(()=>quickLineFilter==="all"?baseFiltered:baseFiltered.filter(item=>quickCandidateLines(item).some(line=>quickLineMatches(line,quickLineFilter,item.status==="suspended"))),[baseFiltered,quickLineFilter,profileFilter,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent]);
 const [activityFilterLoading,setActivityFilterLoading]=useState(false);
 const [activityFilterError,setActivityFilterError]=useState("");
 useEffect(()=>{
  if(!detailId||!canViewActivity||detailTab!=="activity")return;
  const controller=new AbortController();
  setActivityFilterLoading(true);
  setActivityFilterError("");
  setSelectedActivityId(null);
  setActivityOffset(0);
  setActivityHasMore(false);
  fetch(`${endpoint}/subscribers/${detailId}?activityKind=${activityKind}`,{credentials:"include",cache:"no-store",signal:controller.signal}).then(async response=>{
   if(!response.ok)throw Error();
   const data=await response.json();
   if(controller.signal.aborted)return;
   setDetailActivity(data.activity||[]);
   setDetailSessions(data.sessions||[]);
   setDetailAuthAttempts(data.authAttempts||[]);
   setActivityHasMore(Boolean(data.activityHasMore));
  }).catch(()=>{if(!controller.signal.aborted)setActivityFilterError("تعذر تحميل نتائج التصفية.");}).finally(()=>{if(!controller.signal.aborted)setActivityFilterLoading(false);});
  return ()=>controller.abort();
 },[endpoint,detailId,canViewActivity,detailTab,activityKind]);
 const loadOlderSubscriberActivity=async()=>{if(!detailId||!canViewActivity||!activityHasMore||activityPageBusy)return;const nextOffset=activityOffset+100;setActivityPageBusy(true);try{const response=await fetch(`${endpoint}/subscribers/${detailId}?activityOffset=${nextOffset}&activityKind=${activityKind}`,{credentials:"include",cache:"no-store"}),data=await response.json();if(!response.ok)return;setDetailActivity(current=>mergeActivityPage(current,Array.isArray(data.activity)?data.activity:[]));setDetailSessions(current=>mergeActivityPage(current,Array.isArray(data.sessions)?data.sessions:[]));setDetailAuthAttempts(current=>mergeActivityPage(current,Array.isArray(data.authAttempts)?data.authAttempts:[]));setActivityOffset(nextOffset);setActivityHasMore(Boolean(data.activityHasMore));}catch{}finally{setActivityPageBusy(false)}};
 const sortedFiltered=useMemo(()=>{
  const collator=new Intl.Collator("ar",{numeric:true,sensitivity:"base"});
  const valueFor=(item:Subscriber):string|number=>{
   switch(sortField){
    case "id":return item.id;
    case "phone":return item.phone||"";
    case "category":return item.categories||"";
    case "status":return item.status==="active"?0:1;
    case "identity_verified":return Number(item.identity_verified)===1?0:1;
    default:return `${item.first_name} ${item.last_name}`.trim();
   }
  };
  return [...filtered].sort((a,b)=>{
   const left=valueFor(a),right=valueFor(b);
   const order=typeof left==="number"&&typeof right==="number"?left-right:collator.compare(String(left),String(right));
   return sortDirection==="asc"?order:-order;
  });
 },[filtered,sortField,sortDirection]);
 const totalPages=pageSize==="all"?1:Math.max(1,Math.ceil(sortedFiltered.length/pageSize));
 const visibleSubscribers=useMemo(()=>{
  if(pageSize==="all")return sortedFiltered;
  const start=(currentPage-1)*pageSize;
  return sortedFiltered.slice(start,start+pageSize);
 },[sortedFiltered,pageSize,currentPage]);
 useEffect(()=>{setCurrentPage(1);setSelectedLineKeys([]);setPendingBulkLineAction(null);setPendingBulkLineRefs([]);},[query,nameFilter,statusFilter,verificationFilter,connectionFilter,subscriptionFilter,createdTodayFilter,categoryFilter,serverFilter,profileFilter,quickLineFilter]);
 useEffect(()=>{if(currentPage>totalPages)setCurrentPage(totalPages);},[currentPage,totalPages]);
 const sortHeader=(field:typeof sortField,label:string)=>{
  const active=sortField===field;
  const ariaSort=active?(sortDirection==="asc"?"ascending":"descending"):"none";
  return <button type="button" aria-label={`ترتيب حسب ${label}${active?(sortDirection==="asc"?" تصاعديًا":" تنازليًا"):""}`} onClick={event=>{event.stopPropagation();if(active)setSortDirection(direction=>direction==="asc"?"desc":"asc");else{setSortField(field);setSortDirection("asc");}}} className={`group/sort inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6b9bc9] ${active?"text-[#174c7c] dark:text-blue-200":"text-[#53677d] hover:bg-[#edf3f8] hover:text-[#174c7c] dark:text-slate-300 dark:hover:bg-white/[.07] dark:hover:text-white"}`}><span>{label}</span><span className={`grid h-5 w-5 place-items-center rounded ${active?"bg-[#e6eff7] text-[#315f87] dark:bg-blue-400/10 dark:text-blue-200":"text-slate-400 opacity-70 group-hover/sort:opacity-100 dark:text-slate-500"}`}>{active?<ChevronDown className={`h-3.5 w-3.5 transition-transform ${sortDirection==="asc"?"rotate-180":""}`}/>:<ArrowDownUp className="h-3.5 w-3.5"/>}</span></button>;
 };

 const setField=<K extends keyof Draft,>(key:K,value:Draft[K])=>setDraft(old=>({...old,[key]:value}));
 const handleIdentityNameChange=useCallback((field:"firstName"|"lastName",value:string)=>setDraft(old=>({...old,[field]:value})),[]);
 const applyIdentityValues=(values:Partial<Pick<Draft,"firstName"|"lastName"|"phone"|"address">>)=>setDraft(old=>{
  const next={...old};
  if(!next.firstName.trim()&&values.firstName)next.firstName=values.firstName.slice(0,100);
  if(!next.lastName.trim()&&values.lastName)next.lastName=values.lastName.slice(0,100);
  if(!next.phone.trim()&&values.phone){const phone=values.phone.replace(/\D/g,"").slice(0,15);if(phone)next.phone=phone;}
  if(!next.address.trim()&&values.address)next.address=values.address.slice(0,10000);
  return next;
 });
 const lineSelectionKey=(kind:"pppoe"|"hotspot",id:number)=>`${kind}:${id}`;
 const lineSelectionsFor=(item:Subscriber):SubscriberLineSelection[]=>[
  ...(item.pppoe_lines||[]).filter(line=>(!profileFilter||line.service_name===profileFilter)&&dashboardPppoeLineMatches(line,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent,item.status==="suspended")&&quickLineMatches(line,quickLineFilter,item.status==="suspended")).map(line=>({key:lineSelectionKey("pppoe",line.id),item,kind:"pppoe" as const,line:{...line,kind:"pppoe",customer_id:item.id,customer_name:`${item.first_name} ${item.last_name}`.trim()} as unknown as SubscriberLine})),
  ...(!profileFilter?(item.hotspot_lines||[]).filter(line=>quickLineMatches(line,quickLineFilter,item.status==="suspended")).map(line=>({key:lineSelectionKey("hotspot",line.id),item,kind:"hotspot" as const,line:{...line,kind:"hotspot",customer_id:item.id,customer_name:`${item.first_name} ${item.last_name}`.trim()} as unknown as SubscriberLine})):[])
 ];
 const visibleLineSelections=visibleSubscribers.flatMap(lineSelectionsFor);
 const filteredLineSelections=filtered.flatMap(lineSelectionsFor);
 const selectedLineSelections=filteredLineSelections.filter(ref=>selectedLineKeys.includes(ref.key));
 const allSelected=visibleLineSelections.length>0&&visibleLineSelections.every(ref=>selectedLineKeys.includes(ref.key));
 const allFilteredSelected=filteredLineSelections.length>0&&filteredLineSelections.every(ref=>selectedLineKeys.includes(ref.key));
 const toggleLineSelection=(key:string)=>setSelectedLineKeys(current=>current.includes(key)?current.filter(value=>value!==key):[...current,key]);
 const toggleAll=()=>setSelectedLineKeys(current=>allSelected?current.filter(key=>!visibleLineSelections.some(ref=>ref.key===key)):Array.from(new Set([...current,...visibleLineSelections.map(ref=>ref.key)])));
 const toggleAllFiltered=()=>setSelectedLineKeys(current=>allFilteredSelected?current.filter(key=>!filteredLineSelections.some(ref=>ref.key===key)):Array.from(new Set([...current,...filteredLineSelections.map(ref=>ref.key)])));
 const changeLineSelectionMode=(enabled:boolean)=>{setSelectionMode(enabled);if(!enabled){setSelectedLineKeys([]);setPendingBulkLineAction(null);setPendingBulkLineRefs([]);}};
 const bulkActionsFor=(refs:SubscriberLineSelection[],scope:"selected"|"filter")=>{const allPppoe=refs.length>0&&refs.every(ref=>ref.kind==="pppoe"),suffix=scope==="filter"?"المطابقة للتصفية":"المحددة";return [
  ...(canChangeStatus?[{value:"enable" as const,label:`تفعيل الخطوط ${suffix}`,icon:CheckCircle2,iconClassName:"text-emerald-600",iconTileClassName:"bg-emerald-50 dark:bg-emerald-400/10"},{value:"disable" as const,label:`إيقاف الخطوط ${suffix}`,icon:CircleX,iconClassName:"text-rose-600",iconTileClassName:"bg-rose-50 dark:bg-rose-400/10"}]:[]),
  ...(allPppoe&&refs.some(ref=>Number(ref.line.live_sessions)>0)?[{value:"disconnect" as const,label:`فصل الجلسات ${suffix}`,icon:WifiOff,iconClassName:"text-orange-600",iconTileClassName:"bg-orange-50 dark:bg-orange-400/10"}]:[]),
  ...(allPppoe?[{value:"renew" as const,label:`تجديد الباقات ${suffix}`,icon:CreditCard,iconClassName:"text-teal-600",iconTileClassName:"bg-teal-50 dark:bg-teal-400/10"}]:[])
 ];};
 const bulkLineActions=bulkActionsFor(selectedLineSelections,"selected");
 type BulkProfileRow={line:SubscriberLine;subscriptionId?:number;currentVersionId?:number;sessions?:number;error?:string;result?:string};
 const [bulkProfileRows,setBulkProfileRows]=useState<BulkProfileRow[]|null>(null);
 const [bulkProfileTargets,setBulkProfileTargets]=useState<Array<{packageVersionId:number;name:string;versionNo:number}>>([]);
 const [bulkProfileVersion,setBulkProfileVersion]=useState("");
 const [bulkProfileBusy,setBulkProfileBusy]=useState(false);
 const [bulkProfileDone,setBulkProfileDone]=useState(false);
 async function previewBulkProfiles(){
  if(bulkProfileBusy)return;
  const lines=selectedLineSelections.filter(entry=>entry.kind==="pppoe").map(entry=>entry.line);
  if(lines.length<2)return;
  setBulkProfileRows([]);setBulkProfileTargets([]);setBulkProfileVersion("");setBulkProfileDone(false);setBulkProfileBusy(true);
  const rows:BulkProfileRow[]=[];
  let targets:typeof bulkProfileTargets|null=null;
  for(const line of lines){
   try{
    const response=await fetch(`${endpoint}/pppoe/lines/${line.id}/profile-options`,{credentials:"include",cache:"no-store"});
    const data=await response.json();
    if(!response.ok)throw new Error(data.message);
    if(!data.canPreserve||data.blockedReason)throw new Error(data.blockedReason||"لا توجد دورة نشطة يمكن الاحتفاظ بها.");
    const available:typeof bulkProfileTargets=data.packages;
    targets=targets===null?available:targets.filter(target=>available.some(item=>item.packageVersionId===target.packageVersionId));
    rows.push({line,subscriptionId:data.subscriptionId,currentVersionId:data.currentPackageVersionId,sessions:data.liveSessions});
   }catch(error){rows.push({line,error:error instanceof Error?error.message:"تعذرت معاينة الخط."});}
  }
  setBulkProfileRows(rows);setBulkProfileTargets(targets??[]);setBulkProfileBusy(false);
 }
 const bulkProfileEligible=bulkProfileRows?.filter(row=>!row.error&&row.currentVersionId!==Number(bulkProfileVersion))??[];
 async function applyBulkProfiles(){
  if(!bulkProfileVersion||bulkProfileBusy||bulkProfileDone||!bulkProfileEligible.length)return;
  setBulkProfileBusy(true);
  for(const row of bulkProfileEligible){
   let result:string;
   try{
    const response=await fetch(`${endpoint}/pppoe/lines/${row.line.id}/profile`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({packageVersionId:Number(bulkProfileVersion),expectedSubscriptionId:row.subscriptionId,expectedPackageVersionId:row.currentVersionId,mode:"preserve"})});
    const data=await response.json();
    if(!response.ok)throw new Error(data.message);
    applyLineResult(row.line,data.lineUpdate??{});
    result=data.applicationStatus==="pending"?"حُفظ النقل · تطبيق الجلسة قيد الانتظار":"تم النقل";
   }catch(error){result=error instanceof Error?error.message:"تعذر تأكيد النقل.";}
   setBulkProfileRows(current=>current?.map(item=>item.line.id===row.line.id?{...item,result}:item)??null);
  }
  setBulkProfileBusy(false);setBulkProfileDone(true);
  const customerId=Number(detail?.id??bulkProfileEligible[0]?.line.customer_id);
  if(customerId>0)void refreshLineResult(customerId);
 }
 const filteredBulkLineActions=bulkActionsFor(filteredLineSelections,"filter");
 const queueBulkLineAction=(action:"enable"|"disable"|"disconnect"|"renew",refs:SubscriberLineSelection[],scope:"selected"|"filter")=>{if(refs.length<2||busy)return;setBulkRenewMode("package");setBulkRenewDate("");setBulkRenewDateValid(true);setPendingBulkLineRefs([...refs]);setPendingBulkLineScope(scope);setPendingBulkLineAction(action);};
 const runSelectedLineAction=async(action:"enable"|"disable"|"disconnect"|"renew")=>{
  const refs=[...pendingBulkLineRefs];if(refs.length<2||busy||action==="renew"&&bulkRenewMode==="manual"&&(!bulkRenewDate||!bulkRenewDateValid))return;
  setBusy(true);setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");
  let succeeded=0;const failures:string[]=[];
  try{
   for(const ref of refs){
    try{
     const path=ref.kind==="pppoe"?`${endpoint}/pppoe/lines/${ref.line.id}/${action==="enable"&&ref.line.lifecycle==="pending"?"activate":action==="enable"||action==="disable"?"status":action}`:`${endpoint}/hotspot/standalone/${ref.line.id}/status`;
     const body=action==="enable"||action==="disable"?JSON.stringify({status:action==="enable"?"enabled":"disabled"}):action==="renew"?JSON.stringify({mode:bulkRenewMode,...(bulkRenewMode==="manual"?{expiresAt:bulkRenewDate}:{})}):"{}";
     const response=await fetch(path,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:action==="enable"&&ref.kind==="pppoe"&&ref.line.lifecycle==="pending"?"{}":body});
      const result=await response.json();if(!response.ok)throw new Error(result.message||"تعذر تنفيذ الإجراء.");
      if(action==="disconnect"){
       if(result.disconnectPending||result.verified!==true)throw new Error("لم يتأكد طرد الجلسة من NAS.");
       if(Number(result.attempted)===0)continue;
      }
      succeeded++;
    }catch(error){failures.push(`${ref.line.username}: ${error instanceof Error?error.message:"تعذر التنفيذ"}`);}
   }
   if(succeeded)await load({silent:true});
   if(failures.length)setPppoeNoticeWarning(`نُفّذ الإجراء على ${succeeded} خط، وتعذر على ${failures.length}. ${failures.slice(0,2).join("؛ ")}`);
   else if(action==="disconnect"&&succeeded===0)setPppoeNoticeMessage("لا توجد جلسات نشطة بين الخطوط المحددة.");
   else setPppoeNoticeMessage(action==="enable"?`تم تفعيل ${succeeded} خط.`:action==="disable"?`تم إيقاف ${succeeded} خط.`:action==="renew"?`تم تجديد ${succeeded} باقة.`:`تم إرسال طلب الفصل إلى ${succeeded} خط.`);
   setSelectedLineKeys([]);setPendingBulkLineAction(null);setPendingBulkLineRefs([]);
  }catch(error){setPppoeNoticeError(error instanceof Error?error.message:"تعذر تنفيذ الإجراء الجماعي.");}
  finally{setBusy(false);}
 };
 const startCreate=()=>{setDraft({...blank,categoryId:categories.length===1?String(categories[0].id):""});setIdentityDocument(null);setIdentityImages({front:null,back:null});setFieldError("");setStage("form");setEntryMode("manual");onTabChange("create");};
 const advanceOnEnter=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key!=="Enter"||event.defaultPrevented||event.nativeEvent.isComposing)return;
  const current=event.target;
  if(!(current instanceof HTMLInputElement)||current.disabled)return;
  if(!current.value.trim()){if(current.required)current.reportValidity();return;}
  if(!current.checkValidity()){event.preventDefault();current.reportValidity();return;}
  const fields=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input:not([type="hidden"]),textarea,button[aria-haspopup="listbox"]')).filter(field=>!field.hasAttribute("disabled")&&field.getClientRects().length>0);
  const index=fields.indexOf(current);
  if(index<0)return;
  event.preventDefault();
  fields.slice(index+1)[0]?.focus();
 };
 const changeEntryMode=(mode:"manual"|"identity")=>{
  if(mode===entryMode)return;
  setEntryMode(mode);setFieldError("");setIdentityDocument(null);setIdentityImages({front:null,back:null});
  setDraft(current=>mode==="identity"?{...current,firstName:"",lastName:""}:current);
 };
 const review=()=>{
  const firstName=draft.firstName.trim();
  const lastName=draft.lastName.trim();
  if(!firstName||!lastName){setFieldError("تحقق من حقلي الاسم والكنية في بيانات الهوية.");return;}
  if(!draft.categoryId){setFieldError("اختر تصنيفًا لإتمام حفظ المشترك.");document.querySelector<HTMLElement>("[data-subscriber-category]")?.scrollIntoView({behavior:"smooth",block:"center"});return;}
  if(entryMode==="identity"){
   setDraft(current=>({...current,firstName,lastName}));
   if(identityDocument?.captureMethod!=="qr"){setFieldError("اقرأ باركود الهوية قبل متابعة الحفظ.");return;}
   if(!identityDocument.nationalNumber.trim()){setFieldError("أكمل الرقم الوطني المستخرج من الهوية قبل الحفظ.");return;}
   if(!draft.phone.trim()||!draft.address.trim()){setFieldError("في إدخال الهوية، أكمل رقم الهاتف والعنوان يدويًا.");return;}
  }
  if(draft.phone.trim()&&!/^[0-9]{1,15}$/.test(draft.phone)){setFieldError("رقم الهاتف يجب أن يتكوّن من أرقام فقط، وبحد أقصى 15 رقمًا.");return;}
  setFieldError("");setStage("review");
 };
 const save=async()=>{
  setBusy(true);setFieldError("");
  try{
   const response=await fetch(`${endpoint}/subscribers`,{
    method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({...draft,entryMode,categoryId:draft.categoryId||null,identityDocument:entryMode==="identity"&&identityDocument?.captureMethod==="qr"?identityDocument:null,identityImages:entryMode==="identity"?identityImages:null})
   });
   const data=await response.json();
   if(!response.ok){
    const backendFields=data.fields&&typeof data.fields==="object"?Object.values(data.fields).filter((value):value is string=>typeof value==="string"):[];
    throw new Error(backendFields.length?backendFields.join(" "):data.message||"تعذر حفظ المشترك.");
   }
   const createdSubscriberId=Number(data?.item?.id);
   if(!Number.isSafeInteger(createdSubscriberId)||createdSubscriberId<1)throw new Error("تم حفظ المشترك، لكن تعذر فتح ملفه لعدم استلام رقم صالح.");
   setSubscriberCreatedNotice(`تمت إضافة المشترك ${draft.firstName.trim()} ${draft.lastName.trim()} بنجاح. يمكنك الآن إضافة خط PPPoE أو حساب Hotspot.`);
   setDraft(blank);setIdentityDocument(null);setIdentityImages({front:null,back:null});setSelectedLineKeys([]);setStage("form");pendingDetailTab.current="lines";onOpenSubscriber(createdSubscriberId);
  }catch(e){setFieldError(e instanceof Error?e.message:"تعذر حفظ المشترك.");setStage("form");}
  finally{setBusy(false);}
 };
 const openIdentityPhotos=async()=>{
  if(!detail)return;
  setIdentityPhotosOpen(true);setIdentityPhotosLoading(true);setIdentityPhotosError("");setIdentityPhotos(current=>{Object.values(current).forEach(url=>{if(url)URL.revokeObjectURL(url);});return {front:null,back:null};});
  const next:{front:string|null;back:string|null}={front:null,back:null};
  try{
   for(const side of ["front","back"] as const){
    if(!Number(side==="front"?detail.identity_front_image:detail.identity_back_image))continue;
    const response=await fetch(`${endpoint}/subscribers/${detail.id}/identity-images/${side}`,{credentials:"include",cache:"no-store"});
    if(!response.ok)throw new Error("تعذر تحميل صور الهوية المحفوظة.");
    next[side]=URL.createObjectURL(await response.blob());
   }
   setIdentityPhotos(current=>{Object.values(current).forEach(url=>{if(url)URL.revokeObjectURL(url);});return next;});
  }catch(error){Object.values(next).forEach(url=>{if(url)URL.revokeObjectURL(url);});setIdentityPhotosError(error instanceof Error?error.message:"تعذر تحميل صور الهوية.");}
  finally{setIdentityPhotosLoading(false);}
 };
 const closeIdentityPhotos=()=>{setIdentityPhotosOpen(false);setIdentityPhotos(current=>{Object.values(current).forEach(url=>{if(url)URL.revokeObjectURL(url);});return {front:null,back:null};});};
 const startIdentityVerification=()=>{setIdentityVerifyNames({firstName:"",lastName:""});setIdentityVerifyDocument(null);setIdentityVerifyImages({front:null,back:null});setIdentityVerifyError("");setIdentityCaptureDialogOpen(false);setIdentityVerifyOpen(true);};
 const saveIdentityVerification=async()=>{
  if(!detail)return;
  if(identityVerifyDocument?.captureMethod!=="qr"||!identityVerifyDocument?.nationalNumber.trim()){
   setIdentityVerifyError("اقرأ باركود الهوية وتأكد من استخراج الرقم الوطني قبل الحفظ.");return;
  }
  if(!identityVerifyNames.firstName.trim()||!identityVerifyNames.lastName.trim()){
   setIdentityVerifyError("تعذر استخراج الاسم والكنية من الباركود. أعد قراءة الهوية بوضوح.");return;
  }
  setBusy(true);setIdentityVerifyError("");
  try{
   const response=await fetch(`${endpoint}/subscribers`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"identity-verify",id:detail.id,firstName:identityVerifyNames.firstName,lastName:identityVerifyNames.lastName,identityDocument:identityVerifyDocument,identityImages:identityVerifyImages})});
   const data=await response.json();
   if(!response.ok){const fields=data.fields&&typeof data.fields==="object"?Object.values(data.fields).filter((value):value is string=>typeof value==="string"):[];throw new Error(fields.length?fields.join(" "):data.message||"تعذر توثيق حساب المشترك.");}
   setDetail(current=>current?{...current,identity_verified:1,identity_front_image:identityVerifyImages.front?1:current.identity_front_image,identity_back_image:identityVerifyImages.back?1:current.identity_back_image}:current);
   setItems(current=>current.map(item=>item.id===detail.id?{...item,identity_verified:1}:item));
   setIdentityVerifyOpen(false);setIdentityVerifyDocument(null);setIdentityVerifyImages({front:null,back:null});
   void load({silent:true});
  }catch(caught){setIdentityVerifyError(caught instanceof Error?caught.message:"تعذر توثيق حساب المشترك.");}
  finally{setBusy(false);}
 };
 const changeStatus=async(item:Subscriber)=>{
  const nextStatus=item.status==="active"?"suspended":"active";
  setBusy(true);setError("");
  try{
   const response=await fetch(endpoint+"/subscribers",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"status",id:item.id,status:nextStatus})});
   const data=await response.json();if(!response.ok)throw new Error(data.message||"تعذر تحديث حالة المشترك.");
   setItems(current=>current.map(row=>row.id===item.id?{...row,status:nextStatus}:row));
   await load({silent:true});
  }catch(e){setError(e instanceof Error?e.message:"تعذر تحديث حالة المشترك.");}
  finally{setBusy(false);}
 };
 const changeHotspotLineStatus=async(item:Subscriber,line:SubscriberHotspotLine,nextStatus:"enabled"|"disabled")=>{
  if(!canChangeStatus||pppoeLineBusyId!==null)return;
  setPppoeLineBusyId(line.id);setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");
  try{
   const response=await fetch(`${endpoint}/hotspot/standalone/${line.id}/status`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:nextStatus})});
   const result=await response.json();if(!response.ok)throw new Error(result.message||"تعذر تحديث خط Hotspot.");
   setItems(current=>current.map(row=>row.id===item.id?{...row,hotspot_lines:(row.hotspot_lines||[]).map(currentLine=>currentLine.id===line.id?{...currentLine,status:nextStatus}:currentLine)}:row));
   await load({silent:true});
   if(nextStatus==="disabled"&&result.disconnectPending)setPppoeNoticeWarning("أُوقف تسجيل الدخول، لكن لم يصل تأكيد فصل جلسة Hotspot الحالية.");
   else setPppoeNoticeMessage(nextStatus==="disabled"?(Number(result.disconnectAttempted)>0?"تم إيقاف خط Hotspot وفصل جلسته النشطة.":"تم إيقاف الخط؛ لا توجد جلسة نشطة."):"تم تفعيل خط Hotspot.");
  }catch(error){setPppoeNoticeError(error instanceof Error?error.message:"تعذر تحديث خط Hotspot.");}
  finally{setPppoeLineBusyId(null);}
 };
 const openSubscriber=(id:number)=>{if(selectionMode)return;lastOpenedId.current=id;try{sessionStorage.setItem("rl:network-subscribers:return-focus:"+endpoint,String(id));}catch{}onOpenSubscriber(id);};
 const openSubscriberLines=(id:number)=>{if(selectionMode){openSubscriber(id);return;}pendingDetailTab.current="lines";openSubscriber(id);};
 const openSubscriberForVerification=(id:number)=>{if(selectionMode)return;if(canVerifyIdentity&&identityAvailableOnDevice===true)pendingIdentityVerificationId.current=id;openSubscriber(id);};
 const bytesLabel=(value:string|number)=>{let n=Number(value||0);if(!Number.isFinite(n)||n<0)n=0;const units=["بايت","KB","MB","GB","TB"];let u=0;while(n>=1024&&u<units.length-1){n/=1024;u++;}return n.toLocaleString("ar",{maximumFractionDigits:2})+" "+units[u];};
 const bitRateLabel=(value:number)=>{const n=Number.isFinite(value)&&value>0?value:0;return n>=1_000_000?(n/1_000_000).toLocaleString("ar",{maximumFractionDigits:2})+" Mbps":n>=1_000?(n/1_000).toLocaleString("ar",{maximumFractionDigits:2})+" Kbps":Math.round(n).toLocaleString("ar")+" bps";};
 const sessionDurationLabel=(value:any)=>{const total=Math.max(0,Math.floor(Number(value)||0)),days=Math.floor(total/86400),hours=Math.floor(total%86400/3600),minutes=Math.floor(total%3600/60),seconds=total%60;return [days?`${days} يوم`:"",hours?`${hours} ساعة`:"",minutes?`${minutes} دقيقة`:"",`${seconds} ثانية`].filter(Boolean).join(" · ");};
 const monitorIp=pppoeLiveTraffic.connected?pppoeSpeedLine?.framed_ip??"":"";
 const monitorId=pppoeSpeedLine?.id;
 const monitorKey=monitorId&&monitorIp&&trafficSession?.count===1?`${endpoint}/pppoe/lines/${monitorId}/applied-speed#${trafficSession.identity}`:"";
 useEffect(()=>{
  if(!monitorKey)return;
  const controller=new AbortController();
  let live=true;
  const refresh=async()=>{
   setMonitorQueue(null);
   try{
    const response=await fetch(monitorKey.split("#")[0],{credentials:"include",cache:"no-store",signal:controller.signal});
    if(!response.ok)return;
    const data:SpeedReading=await response.json();
    const matches=data.results.flatMap(device=>device.queues??[]).filter(queue=>queue.address===monitorIp);
    if(!live||matches.length!==1||!matches[0].maxLimit)return;
    const [up,down]=matches[0].maxLimit.split("/").map(queueRateBps);
    if(up==null||down==null)return;
    const burst=speedPair(matches[0].burstLimit);
    setMonitorQueue({key:monitorKey,upload:up,download:down,burstUpload:queueRateBps(burst.upload),burstDownload:queueRateBps(burst.download)});
   }catch{/* The measured traffic remains available if the queue cannot be read. */}
  };
  void refresh();
  return()=>{live=false;controller.abort();};
 },[monitorKey,monitorIp]);
 const verifiedQueue=monitorQueue?.key===monitorKey?monitorQueue:null;
 const historyWindowMs=120_000;
 const pppoeGraphLatest=pppoeSpeedHistory[pppoeSpeedHistory.length-1]?.at??0;
 const pppoeGraphEnd=Math.max(pppoeGraphLatest,pppoeGraphEndRef.current);
 const visibleSpeedHistory=pppoeSpeedHistory.filter(point=>point.at>=pppoeGraphEnd-historyWindowMs);
 const pppoeSpeedGraphRawMaximum=Math.max(100,...visibleSpeedHistory.map(point=>Math.max(point.upload,point.download)));
 const pppoeSpeedGraphPower=10**Math.floor(Math.log10(pppoeSpeedGraphRawMaximum));
 const pppoeSpeedGraphUnit=pppoeSpeedGraphRawMaximum/pppoeSpeedGraphPower;
 const pppoeSpeedGraphMaximum=(pppoeSpeedGraphUnit<=1?1:pppoeSpeedGraphUnit<=2?2:pppoeSpeedGraphUnit<=5?5:10)*pppoeSpeedGraphPower;
 const pppoeSpeedAxisUnit=pppoeSpeedGraphMaximum>=1_000_000?"Mbps":pppoeSpeedGraphMaximum>=1_000?"Kbps":"bps";
 const pppoeSpeedAxisDivisor=pppoeSpeedAxisUnit==="Mbps"?1_000_000:pppoeSpeedAxisUnit==="Kbps"?1_000:1;
 const pppoeSpeedAxisLabel=(fraction:number)=>((pppoeSpeedGraphMaximum*fraction)/pppoeSpeedAxisDivisor).toLocaleString("ar",{maximumFractionDigits:2});
 const pppoeGraphX=(at:number)=>708-(pppoeGraphEnd-at)/historyWindowMs*684;
 const pppoeGraphY=(bps:number)=>178-Math.min(1,bps/pppoeSpeedGraphMaximum)*154;
 const pppoeSpeedPath=(key:"upload"|"download")=>visibleSpeedHistory.map((point,index)=>{
  const previous=visibleSpeedHistory[index-1];
  const command=previous&&point.segment===previous.segment?"L":"M";
  return `${command}${pppoeGraphX(point.at)},${pppoeGraphY(point[key])}`;
 }).join(" ");
 const monitorSampleTime=(value:string|number)=>new Date(value).toLocaleTimeString("ar",{timeStyle:"medium",timeZone:dashboardTimezone,hour12:!clock24h});
 const selectedGraphPoint=visibleSpeedHistory.find(point=>point.at===pppoeGraphPoint);
 const graphRateAvailable=!pppoeLiveTraffic.error&&pppoeGraphLatest>0&&pppoeGraphLatest===pppoeSpeedSampleRef.current?.at;
 const pppoeBoostActive=Boolean(pppoeSpeedLine?.speed_boost_expires_at&&new Date(pppoeSpeedLine.speed_boost_expires_at).getTime()>Date.now());
 const pppoeAppliedUpload=Number(pppoeBoostActive?pppoeSpeedLine?.speed_boost_upload_bps:pppoeSpeedLine?.upload_bps)||0;
 const pppoeAppliedDownload=Number(pppoeBoostActive?pppoeSpeedLine?.speed_boost_download_bps:pppoeSpeedLine?.download_bps)||0;
 const monitorSessionRows=[
  {label:"عنوان IP الحالي",icon:Router,value:monitorIp||"غير متاح"},
  {label:"مدة الجلسة",icon:Clock3,value:pppoeSpeedLine?.session_seconds!=null?sessionDurationLabel(pppoeSpeedLine.session_seconds):"غير متاحة"},
  {label:"زمن الاستجابة",icon:Activity,value:pppoeLiveTraffic.pingMs!==null?`${pppoeLiveTraffic.pingMs.toLocaleString("ar",{maximumFractionDigits:1})} ms · فقدان ${pppoeLiveTraffic.pingLoss??"—"}%`:pppoeLiveTraffic.pingStatus==="timeout"?"لا يستجيب":pppoeLiveTraffic.pingError==="permission"?"صلاحية الاختبار غير مفعّلة":pppoeLiveTraffic.pingStatus==="unavailable"?"تعذر القياس":"جارٍ القياس"},
 ];
 const monitorLimitLabel=(applied:number|undefined,expected:number)=>applied===0?"بلا حد":applied!=null?bitRateLabel(applied):expected>0?bitRateLabel(expected):"غير متاح";
 function closeSpeedMonitor(){
  runningMeasurement.current=null;
  setMeasurementLeft(0);
  setMeasurement(null);
  setReportFile(null);
  setWhatsappConfirm(false);
  setPppoeSpeedLine(null);
 }
 function startSpeedMeasurement(){
  if(!trafficSession?.ip||trafficSession.count!==1||pppoeLiveTraffic.error||runningMeasurement.current)return;
  const start=Date.now();
  runningMeasurement.current={start,end:start+60_000,ip:trafficSession.ip,session:trafficSession.identity,points:[],interrupted:false,limits:verifiedQueue,expected:{upload:pppoeAppliedUpload,download:pppoeAppliedDownload}};
  setMeasurement(null);setReportFile(null);setReportError("");setMeasurementLeft(60);
 }
 const measuring=measurementLeft>0;
 useEffect(()=>{
  if(!measuring)return;
  const timer=window.setInterval(()=>{
   const run=runningMeasurement.current;
   if(!run)return;
   const left=Math.max(0,Math.ceil((run.end-Date.now())/1000));
   setMeasurementLeft(left);
   if(left)return;
   runningMeasurement.current=null;
   const last=run.points[run.points.length-1]?.at??run.start;
   setMeasurement({...run,interrupted:run.interrupted||run.points.length<2||run.end-last>Math.max(12_000,speedRefreshRef.current*3)});
  },250);
  return()=>window.clearInterval(timer);
 },[measuring]);
 function measurementStats(points:ReportPoint[],direction:"upload"|"download"){
  const duration=points.reduce((sum,point)=>sum+point.duration,0);
  return duration?{average:points.reduce((sum,point)=>sum+point[direction]*point.duration,0)/duration,peak:Math.max(...points.map(point=>point[direction]))}:null;
 }
 const capturePppoeUsageReport=async()=>{
  const line=pppoeSpeedLine,run=measurement;if(!line||!run)return null;
  const reportCustomerName=(line.customer_name||`${detail?.first_name||""} ${detail?.last_name||""}`).trim();
  const capturedAt=new Date();
  const canvas=document.createElement("canvas");canvas.width=1200;canvas.height=900;
  const ctx=canvas.getContext("2d");if(!ctx){throw new Error("تعذر إنشاء صورة التقرير على هذا المتصفح.");}
  let networkLogo:HTMLImageElement|null=null;
  try{const response=await fetch(`${endpoint}/logo`,{credentials:"include",cache:"no-store"});if(response.ok){const objectUrl=URL.createObjectURL(await response.blob());networkLogo=await new Promise<HTMLImageElement|null>(resolve=>{const image=document.createElement("img");image.onload=()=>resolve(image);image.onerror=()=>resolve(null);image.src=objectUrl;});URL.revokeObjectURL(objectUrl);}}catch{/* Keep the report usable when no network logo is configured. */}
  const rounded=(x:number,y:number,w:number,h:number,r:number,color:string)=>{ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fillStyle=color;ctx.fill();};
  const write=(value:string,x:number,y:number,size:number,color:string,bold=false,align:"right"|"left"="right")=>{ctx.direction="rtl";ctx.textAlign=align;ctx.textBaseline="alphabetic";ctx.font=`${bold?700:500} ${size}px Arial, sans-serif`;ctx.fillStyle=color;ctx.fillText(value,x,y);};
  ctx.fillStyle="#eef2f6";ctx.fillRect(0,0,canvas.width,canvas.height);
  rounded(32,30,1136,152,24,"#142d47");
  write("Radius Lord · تقرير استهلاك PPPoE",1060,76,27,"#ffffff",true);
  write(`الشبكة: ${networkName||"Radius Lord"}`,1060,108,16,"#bfcee0",true);
  write(`اسم المشترك: ${reportCustomerName||"—"}   ·   اسم اليوزر: ${line.username}`,1060,139,17,"#dce9f6",true);
  write(`الباقة: ${line.service_name||"—"}`,1060,165,14,"#bfcee0");
  rounded(48,52,260,86,16,"#1d3a58");
  write("وقت التقاط التقرير",288,83,12,"#bfcee0",true);
  write(capturedAt.toLocaleString("ar",{dateStyle:"medium",timeStyle:"short",timeZone:dashboardTimezone,hour12:!clock24h}),288,112,16,"#ffffff",true);
  rounded(1072,45,90,90,20,"#ffffff");ctx.strokeStyle="#d7e4f1";ctx.lineWidth=1;ctx.stroke();
  if(networkLogo&&networkLogo.naturalWidth>0&&networkLogo.naturalHeight>0){const scale=Math.min(78/networkLogo.naturalWidth,78/networkLogo.naturalHeight),w=networkLogo.naturalWidth*scale,h=networkLogo.naturalHeight*scale;ctx.drawImage(networkLogo,1117-w/2,90-h/2,w,h);}
  else{const initials=(networkName||"RL").trim().slice(0,2).toUpperCase();ctx.direction="ltr";ctx.textAlign="center";ctx.textBaseline="middle";ctx.font="700 27px Arial, sans-serif";ctx.fillStyle="#0758e9";ctx.fillText(initials,1117,90);}
  const statsLabel=(direction:"upload"|"download")=>{
   const stats=measurementStats(run.points,direction);
   return stats?`${bitRateLabel(stats.average)} · ${bitRateLabel(stats.peak)}`:"لا توجد قراءات";
  };
  const cards=[
   {label:"متوسط وذروة الرفع",value:statsLabel("upload")},
   {label:"متوسط وذروة التنزيل",value:statsLabel("download")},
   {label:"عنوان IP للجلسة",value:run.ip},
   {label:run.limits?"السقف المقروء من MikroTik":"السقف المتوقع من البروفايل",
    value:`تنزيل ${monitorLimitLabel(run.limits?.download,run.expected.download)} · رفع ${monitorLimitLabel(run.limits?.upload,run.expected.upload)}`},
  ];
  cards.forEach((card,index)=>{const x=32+index*286;rounded(x,202,274,102,18,"#ffffff");write(card.label,x+250,236,14,"#64748b",false);write(card.value,x+250,270,index===3?15:19,"#17386d",true);});
  rounded(32,324,1136,354,22,"#ffffff");write("سرعة الرفع والتنزيل خلال فترة القياس",1128,367,20,"#17386d",true);
  const gx=142,gy=405,gw=968,gh=214;
  const maximum=Math.max(1000,run.limits?.burstUpload??0,run.limits?.burstDownload??0,run.limits?.upload??run.expected.upload,run.limits?.download??run.expected.download,...run.points.map(point=>Math.max(point.upload,point.download)));
  ctx.strokeStyle="#e2e8f0";ctx.lineWidth=1;ctx.font="500 13px Arial, sans-serif";ctx.fillStyle="#64748b";ctx.textAlign="right";
  for(let i=0;i<=4;i++){const y=gy+i*gh/4;ctx.beginPath();ctx.moveTo(gx,y);ctx.lineTo(gx+gw,y);ctx.stroke();ctx.fillText(bitRateLabel(maximum*(1-i/4)),gx-12,y+4);}
  ctx.textAlign="center";ctx.font="500 12px Arial, sans-serif";ctx.fillStyle="#64748b";
  [["0s",0],["15s",.25],["30s",.5],["45s",.75],["60s",1]].forEach(([label,fraction])=>ctx.fillText(String(label),gx+gw*Number(fraction),gy+gh+24));
  ctx.save();
  ctx.strokeStyle="#64748b";ctx.setLineDash([5,5]);
  for(const limit of new Set([run.limits?.upload,run.limits?.download])){
   if(!limit)continue;
   const y=gy+gh-limit/maximum*gh;
   ctx.beginPath();ctx.moveTo(gx,y);ctx.lineTo(gx+gw,y);ctx.stroke();
  }
  ctx.restore();
  const drawPath=(key:"upload"|"download",color:string)=>{
   ctx.beginPath();
   for(const [index,point] of run.points.entries()){
    const previous=run.points[index-1];
    const x=gx+(point.at-run.start)/60_000*gw;
    const y=gy+gh-Math.min(1,point[key]/maximum)*gh;
    if(!previous||point.segment!==previous.segment)ctx.moveTo(x,y);
    else ctx.lineTo(x,y);
   }
   ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.lineJoin="round";ctx.stroke();
  };
  drawPath("download","#0284c7");drawPath("upload","#8b5cf6");
  write("● تنزيل",1128,650,15,"#0284c7",true);
  write("● رفع",1030,650,15,"#8b5cf6",true);
  rounded(32,698,1136,166,22,"#ffffff");
  const zone=line.service_timezone||dashboardTimezone;
  write(run.interrupted?"قياس غير مكتمل · انقطاع أو تغيّر في الجلسة":"قياس مكتمل · 60 ثانية",1128,742,19,run.interrupted?"#92400e":"#166534",true);
  write(`الفترة · ${detailDate(new Date(run.start).toISOString(),zone)} → ${detailDate(new Date(run.end).toISOString(),zone)}`,1128,782,16,"#475569");
  const burstLabel=(value:number|null|undefined)=>value==null?"غير متاح":value===0?"غير مفعّل":bitRateLabel(value);
  write(`Burst · تنزيل ${burstLabel(run.limits?.burstDownload)} · رفع ${burstLabel(run.limits?.burstUpload)}`,1128,824,16,"#475569");
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
  if(!blob)throw new Error("تعذر إنشاء صورة التقرير.");
  return new File([blob],`pppoe-speed-${line.username}-${capturedAt.toISOString().replace(/[:.]/g,"-")}.png`,{type:"image/png"});

 };

 useEffect(()=>{
  if(!measurement)return;
  let live=true;
  void capturePppoeUsageReport().then(file=>{if(live)setReportFile(file);}).catch(()=>{if(live)setReportError("تعذر تجهيز صورة التقرير.");});
  return()=>{live=false;};
 },[measurement]);
 function downloadSpeedReport(){
  if(!reportFile)return;
  const url=URL.createObjectURL(reportFile);
  const anchor=document.createElement("a");
  anchor.href=url;anchor.download=reportFile.name;
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1500);
 }
 const reportCustomerId=pppoeSpeedLine?.customer_id;
 const reportPhone=(Number(detail?.id)===Number(reportCustomerId)?detail?.phone:items.find(item=>Number(item.id)===Number(reportCustomerId))?.phone)??"";
 const whatsappDigits=String(reportPhone).replace(/[\s()-]/g,"").replace(/^(?:\+|00)/,"");
 const whatsappNumber=/^[1-9]\d{7,14}$/.test(whatsappDigits)?whatsappDigits:"";
 const shareSpeedReport=async()=>{
  if(!reportFile)return;
  try{await navigator.share({files:[reportFile]});}
  catch(error){if((error as Error).name!=="AbortError")setReportError("تعذرت مشاركة الصورة. يمكنك تنزيلها.");}
 };
 const canShareReport=Boolean(reportFile&&typeof navigator!=="undefined"&&navigator.canShare?.({files:[reportFile]}));

 const pppoePackageInfo=(item:PppoePackage)=>{const validity=item.validity_mode==="calendar_monthly"?"شهري حتى بداية الشهر التالي":item.validity_mode==="fixed_day"?`يوم ${item.expiry_day||"—"} من الشهر عند ${String(item.expiry_time||"00:00").slice(0,5)}`:`${item.duration_value||"—"} ${item.duration_unit_name||"وحدة زمن"}`;return `${(Number(item.download_bps)/1e6).toLocaleString("ar")} Mbps تنزيل · ${(Number(item.upload_bps)/1e6).toLocaleString("ar")} Mbps رفع · ${item.quota_bytes?bytesLabel(item.quota_bytes):"حجم غير محدود"} · ${validity} · ${Number(item.simultaneous_sessions).toLocaleString("ar")} جلسة متزامنة`;};
 const pppoeExpiryPreview=(item:PppoePackage)=>{const zone=item.service_timezone||"Asia/Damascus",startsAt=item.starts_at||"creation";if(item.validity_mode!=="calendar_monthly"&&startsAt!=="creation")return startsAt==="first_connection"?"يُحدد بعد أول اتصال ناجح":"يُحدد عند التفعيل اليدوي";try{const now=new Date(),parts=(date:Date)=>Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",second:"numeric",hourCycle:"h23"}).formatToParts(date).filter(part=>part.type!=="literal").map(part=>[part.type,Number(part.value)])) as {year:number;month:number;day:number;hour:number;minute:number;second:number},utc=(p:{year:number;month:number;day:number;hour:number;minute:number;second:number})=>Date.UTC(p.year,p.month-1,p.day,p.hour||0,p.minute||0,p.second||0),local=parts(now),resolve=(p:{year:number;month:number;day:number;hour:number;minute:number;second:number})=>{let result=new Date(utc(p));for(let i=0;i<5;i++){const offset=utc(p)-utc(parts(result));if(!offset)return result;result=new Date(result.getTime()+offset);}throw new Error("timezone");};let end:Date;if(item.validity_mode==="calendar_monthly"){const year=local.month===12?local.year+1:local.year,month=local.month===12?1:local.month+1;end=resolve({year,month,day:1,hour:0,minute:0,second:0});}else if(item.validity_mode==="fixed_day"){const day=Number(item.expiry_day),[hour,minute]=String(item.expiry_time||"00:00").split(":").map(Number);if(!Number.isInteger(day)||day<1||day>31||!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)return "تحقق من يوم ووقت الانتهاء في البروفايل";let year=local.year,month=local.month;const candidate=()=>resolve({year,month,day:Math.min(day,new Date(Date.UTC(year,month,0)).getUTCDate()),hour,minute,second:0});end=candidate();if(end<=now){month++;if(month===13){month=1;year++;}end=candidate();}}else{const amount=Number(item.duration_value),unitSeconds=Number(item.seconds_per_unit);if(!Number.isFinite(amount)||amount<1)return "مدة الباقة غير مكتملة";if(item.calculation_kind==="calendar"){const next=new Date(Date.UTC(local.year,local.month-1+amount,1)),year=next.getUTCFullYear(),month=next.getUTCMonth()+1,day=Math.min(local.day,new Date(Date.UTC(year,month,0)).getUTCDate());end=resolve({...local,year,month,day});}else if(Number.isFinite(unitSeconds)&&unitSeconds>0)end=new Date(now.getTime()+amount*unitSeconds*1000);else return "تعذر حساب مدة الباقة";}return new Intl.DateTimeFormat("ar",{timeZone:zone,dateStyle:"medium",timeStyle:"short",hour12:!clock24h}).format(end)+` · ${zone}`;}catch{return "تعذر حساب موعد الانتهاء";}};
 const detailDate=(value:string|null,zone?:string|null)=>{if(!value)return "—";const date=new Date(value);return Number.isNaN(date.getTime())?"—":date.toLocaleString("ar",{dateStyle:"medium",timeStyle:"short",hour12:!clock24h,...(zone?{timeZone:zone}:{})});};
 const expiryRemaining=(value?:string|null)=>{if(!value)return null;const expires=Date.parse(value);if(!Number.isFinite(expires))return null;const remaining=expires-Date.now();if(remaining<=0)return {label:"انتهى الاشتراك",className:"border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-300/15 dark:bg-rose-500/[.08] dark:text-rose-300"};const days=Math.ceil(remaining/86_400_000);const label=days===1?"باقي يوم واحد":days===2?"باقي يومين":`باقي ${days.toLocaleString("ar")} أيام`;return {label,className:days<=3?"border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-300/15 dark:bg-amber-500/[.08] dark:text-amber-200":"border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-300/15 dark:bg-emerald-500/[.08] dark:text-emerald-200"};};
 const detailTabs:Array<{tab:"profile"|"lines"|"finance"|"activity";Icon:LucideIcon;label:string}>=[{tab:"profile",Icon:UserRound,label:"بيانات المشترك"},{tab:"lines",Icon:Router,label:"الخطوط"},{tab:"finance",Icon:CreditCard,label:"السجل المالي"}];if(canViewActivity)detailTabs.push({tab:"activity",Icon:Activity,label:"سجل النشاط"});
 const activityActionLabel=(code:string)=>({"subscribers.create":"إضافة ملف المشترك","subscribers.status":"تعديل حالة المشترك","subscribers.identity.verify":"توثيق هوية المشترك","subscribers.card.print":"طلب طباعة بطاقة المشترك","pppoe.line.create":"إضافة خط PPPoE","pppoe.import.create":"استيراد خط PPPoE","pppoe.line.speed_boost":"تفعيل سرعة مؤقتة","pppoe.line.speed_boost.revert":"إعادة السرعة الأصلية","pppoe.line.enable":"تفعيل الخط","pppoe.line.activate":"تفعيل الخط","pppoe.line.disable":"إيقاف الخط","pppoe.line.archive":"أرشفة الخط","pppoe.subscription.renew":"تجديد الاشتراك","pppoe.line.renew":"تجديد الاشتراك","pppoe.line.profile_change":"تغيير بروفايل الخط","pppoe.subscription.end":"إنهاء الاشتراك","pppoe.subscription.expiry.update":"تعديل انتهاء الاشتراك","pppoe.line.expire":"انتهاء الاشتراك","pppoe.line.first_connection":"أول اتصال بالخط","pppoe.line.quota_reduce":"خفض السرعة لاستهلاك الباقة","pppoe.line.quota_stop":"إيقاف الخط لاستهلاك الباقة","hotspot.standalone.create":"إضافة حساب Hotspot","hotspot.standalone.enable":"تفعيل حساب Hotspot","hotspot.standalone.disable":"إيقاف حساب Hotspot"} as Record<string,string>)[code]||"عملية مسجّلة";
 const auditDataSummary=(value:any)=>{if(!value||typeof value!=="object")return "";const labels:Record<string,string>={status:"الحالة",firstName:"الاسم الأول",lastName:"الكنية",phone:"الهاتف",address:"العنوان",categoryId:"التصنيف",lineName:"اسم الخط",username:"اسم المستخدم",packageVersionId:"إصدار الباقة",subscriptionId:"الاشتراك",downloadBps:"تنزيل (بت/ث)",uploadBps:"رفع (بت/ث)",boostedRateLimit:"السرعة المؤقتة",originalRateLimit:"السرعة الأصلية",expiresAt:"الانتهاء",lifecycle:"دورة الاشتراك",allowedNasId:"NAS",serviceTypeId:"نوع الخدمة",connectionMethodId:"طريقة التوصيل",revertedAt:"وقت استعادة السرعة",activeSessionUpdated:"تحديث الجلسة",batchId:"دفعة الاستيراد",rowNumber:"رقم الصف",identityVerified:"توثيق الهوية",frontImage:"صورة الوجه الأمامي",backImage:"صورة الوجه الخلفي"};return Object.entries(value).filter(([key,val])=>!/(password|secret|national.?number|image.?data|token)/i.test(key)&&val!=null&&typeof val!=="object").map(([key,val])=>`${labels[key]||key}: ${String(val)}`).join(" · ");};
 const auditEntries=useMemo(()=>{const entries:any[]=[];for(const row of detailActivity)entries.push({id:`log-${row.id}`,kind:"log",at:row.occurred_at,title:activityActionLabel(row.action_code),username:"",actor:row.actor_snapshot?.full_name||(row.actor_kind==="system"?"النظام":"مدير الشبكة"),description:[auditDataSummary(row.before_data)?`قبل: ${auditDataSummary(row.before_data)}`:"",auditDataSummary(row.after_data)?`بعد: ${auditDataSummary(row.after_data)}`:""].filter(Boolean).join(" · ")||auditDataSummary(row.before_data)||auditDataSummary(row.after_data),row});for(const session of detailSessions){entries.push({id:`session-start-${session.id}`,kind:"connect",at:session.started_at,title:"بدء جلسة اتصال",username:session.username,actor:`NAS ${session.nas_ip||"—"}`,description:[session.framed_ip?`IP ${session.framed_ip}`:"",session.calling_station?`MAC ${session.calling_station}`:""].filter(Boolean).join(" · "),session});if(session.stopped_at)entries.push({id:`session-stop-${session.id}`,kind:"disconnect",at:session.stopped_at,title:"انتهاء جلسة اتصال",username:session.username,actor:`NAS ${session.nas_ip||"—"}`,description:[session.terminate_cause?`السبب ${session.terminate_cause}`:"",`${bytesLabel(session.upload_bytes||0)} رفع`,`${bytesLabel(session.download_bytes||0)} تنزيل`].filter(Boolean).join(" · "),session});else if(session.last_update&&Date.now()-Date.parse(session.last_update)>6*60_000)entries.push({id:`session-stale-${session.id}`,kind:"disconnect",at:session.last_update,title:"توقف تحديث الجلسة من NAS",username:session.username,actor:`NAS ${session.nas_ip||"—"}`,description:"لم يصل تحديث محاسبة خلال 6 دقائق؛ وقت الانقطاع الدقيق غير متوفر من NAS.",session});}for(const auth of detailAuthAttempts)entries.push({id:`auth-${auth.id}`,kind:auth.reply==="Access-Accept"?"auth-ok":"auth-fail",at:auth.occurred_at,title:auth.reply==="Access-Accept"?"نجاح المصادقة":"رفض المصادقة",username:auth.username,actor:"RADIUS",description:"محاولة مصادقة عبر RADIUS"});return entries.sort((a,b)=>Date.parse(String(b.at||""))-Date.parse(String(a.at||"")));},[detailActivity,detailSessions,detailAuthAttempts]);
 const selectedActivity=auditEntries.find(entry=>entry.id===selectedActivityId);
 const visibleAuditEntries=auditEntries.filter(entry=>activityKind==="all"||entry.kind===activityKind);
 const subscriberIdBadge=(id:number,tone:"default"|LineIdTone="default")=>{const palette=tone==="default"?lineStatePalette.online.id:lineStatePalette[tone].id,iconPalette=tone==="default"?lineStatePalette.online.icon:lineStatePalette[tone].icon;return <span dir="rtl" aria-label={`معرّف المشترك ${id}`} className={`inline-flex h-8 items-center gap-1.5 rounded-full border-2 px-2.5 text-[10px] font-semibold tracking-wide shadow-[inset_0_1px_0_rgba(255,255,255,.8)] transition-[background-color,border-color,box-shadow] duration-200 ${palette}`}><span className={`grid h-5 w-5 place-items-center rounded-full ${iconPalette}`}><Hash className="h-3.5 w-3.5"/></span><strong className="font-bold tabular-nums">{id}</strong></span>;};
 const statusPill=(item:Subscriber|SubscriberDetail)=>{
  const state=subscriberIdTone(item),states=[...(item.pppoe_lines||[]),...(item.hotspot_lines||[])].map(line=>lineAvailabilityState(line,item.status==="suspended"));
  const commonReason=states.length&&states.every(entry=>entry.reason?.label===states[0].reason?.label)?states[0].reason:null;
  const label=commonReason?.label||(state==="disabled"?"موقوف إداريًا":state==="pending"?"غير مفعّل":state==="quota"?"نفد حجم الباقة":state==="expired"?"اشتراك متوقف":state==="connected"?"متصل":"مفعّل · غير متصل");
  const Icon=commonReason?.icon||(state==="disabled"?CircleX:state==="pending"?Clock3:state==="quota"?Gauge:state==="expired"?CalendarDays:state==="connected"?Wifi:WifiOff);
  const tone=lineStatePalette[state].ink;
  return <span className={`inline-flex items-center gap-1.5 text-[10px] font-medium ${tone}`}><Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0"/>{label}</span>;
 };
 const actions=(item:Subscriber)=>{if(!canChangeStatus)return null;const enabled=item.status==="active";return <ProjectTooltip label={enabled?"إيقاف حساب المشترك":"تفعيل حساب المشترك"} disabled={busy}><button type="button" role="switch" aria-checked={enabled} aria-label={"ملف "+item.first_name+" "+item.last_name+": "+(enabled?"مفعّل":"غير مفعّل")+"، اضغط لتبديل الحالة"} disabled={busy} onClick={event=>{event.stopPropagation();void changeStatus(item)}} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a9fc4] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${enabled?"bg-[#1769aa] hover:bg-[#125b96]":"bg-[#cbd5df] hover:bg-[#b9c6d2] dark:bg-slate-600 dark:hover:bg-slate-500"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-[left,right] duration-200 motion-reduce:transition-none ${enabled?"right-0.5":"left-0.5"}`}/></button></ProjectTooltip>};
 const subscriberIdTone=(item:Subscriber):LineIdTone=>{
  if(item.status==="suspended")return "disabled";
  const states=[...(item.pppoe_lines||[]),...(item.hotspot_lines||[])].map(line=>lineAvailabilityState(line).idTone);
  if(states.length){
   if(states.every(tone=>tone===states[0]))return states[0];
   if(states.includes("connected"))return "connected";
   if(states.includes("online"))return "online";
   if(states.includes("expired"))return "expired";
   if(states.includes("quota"))return "quota";
   if(states.includes("pending"))return "pending";
   return "disabled";
  }
  if(Number(item.has_expired_subscription)===1&&Number(item.has_current_subscription)!==1)return "expired";
  return Number(item.is_online)===1?"connected":"online";
 };
 const subscriberLinesView=(item:Subscriber)=>{
  const pppoeLines=(item.pppoe_lines||[]).filter(line=>(!profileFilter||line.service_name===profileFilter)&&dashboardPppoeLineMatches(line,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent,item.status==="suspended")&&quickLineMatches(line,quickLineFilter,item.status==="suspended"));
  const hotspotLines=(item.hotspot_lines||[]).filter(line=>!profileFilter&&quickLineMatches(line,quickLineFilter,item.status==="suspended"));
  const entries=[
   ...pppoeLines.map((line,index)=>({kind:"pppoe" as const,line:line as any,number:index+1,total:pppoeLines.length})),
   ...hotspotLines.map((line,index)=>({kind:"hotspot" as const,line:line as any,number:index+1,total:hotspotLines.length}))
  ];
  if(!entries.length)return <div className="rounded-xl border border-dashed border-[#d9e3ed] bg-[#f8fafc] px-3 py-4 text-center text-xs text-slate-500 dark:border-white/[.10] dark:bg-white/[.025] dark:text-slate-300">لا توجد خطوط مطابقة للفلاتر</div>;
  return <div className={entries.length>1?"grid h-full min-w-0 items-stretch gap-3":"h-full min-w-0"} style={entries.length>1?{gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,390px),1fr))"}:undefined}>{entries.map(entry=>{
   const line=entry.line,lineSelected=selectionMode&&selectedLineKeys.includes(lineSelectionKey(entry.kind,line.id)),pppoe=entry.kind==="pppoe",connected=Number(line.live_sessions||0)>0,remaining=expiryRemaining(line.expires_at),expiresAt=line.expires_at?Date.parse(line.expires_at):NaN,expired=line.lifecycle==="ended"||line.lifecycle==="cancelled"||remaining?.label==="انتهى الاشتراك"||Number.isFinite(expiresAt)&&expiresAt<=Date.now(),disabled=line.status!=="enabled"||item.status==="suspended",kindLabel=pppoe?"PPPoE":"Hotspot",profileName=line.service_name||"بلا بروفايل",downloadBps=Number(line.download_bps||0),uploadBps=Number(line.upload_bps||0),speedPart=(bps:number)=>bps>0?(bps/1_000_000).toLocaleString("en-US",{maximumFractionDigits:2})+"M":"—",totalBytes=Number(line.upload_bytes||0)+Number(line.download_bytes||0),quotaBytes=pppoe?Math.max(0,Number(line.quota_allowance_bytes)||0):0,quotaUsed=pppoe?Math.max(0,Number(line.used_bytes)||0):0,quotaPercent=quotaBytes>0?Math.min(100,quotaUsed/quotaBytes*100):0,boostExpiresAt=pppoe?line.speed_boost_expires_at||null:null,boostActive=Boolean(boostExpiresAt&&Number.isFinite(Date.parse(boostExpiresAt))&&Date.parse(boostExpiresAt)>Date.now()),ServiceIcon=pppoe?Radio:Wifi;
   const hotspotOptions=[{value:"toggle",label:line.status==="enabled"?"إيقاف الخط":"تفعيل الخط",icon:line.status==="enabled"?CircleX:CheckCircle2,iconTileClassName:line.status==="enabled"?"bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300":"bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300"}];
   return <article key={entry.kind+"-"+line.id} className={`h-full rounded-xl border bg-white p-3 shadow-[0_2px_8px_rgba(42,65,88,.05)] dark:bg-[#122941] ${lineSelected?"border-sky-400 ring-2 ring-sky-500/15 dark:border-sky-300/60 dark:ring-sky-300/20":"border-[#cbd8e5] dark:border-white/[.14]"}`}><div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><div className="flex min-w-0 items-center gap-2"><span className={pppoe?"grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-400/[.10] dark:text-sky-200":"grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-400/[.10] dark:text-violet-200"}><ServiceIcon className="h-5 w-5"/></span><div className="min-w-0 flex-1"><div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"><p className="min-w-0 truncate text-[13px] font-bold leading-5 text-[#173c61] dark:text-white">{line.line_name||("خط "+kindLabel)}</p><span className="shrink-0 text-[10px] font-medium text-slate-500 dark:text-slate-400">{kindLabel} · {entry.number}/{entry.total}</span></div><span className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-md bg-[#f3f7fb] px-2 py-1 dark:bg-white/[.06]"><UserRound className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400"/><span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">اسم المستخدم</span><bdi dir="ltr" className="truncate font-mono text-[11px] font-semibold text-[#315d82] dark:text-[#dce6f4] dark:font-medium">{line.username}</bdi></span></div></div><div className="flex shrink-0 items-center gap-2">{selectionMode&&<CollectionSelectionBox checked={selectedLineKeys.includes(lineSelectionKey(entry.kind,line.id))} label={"تحديد خط "+line.username} onChange={()=>toggleLineSelection(lineSelectionKey(entry.kind,line.id))}/>}<LineAvailability line={line} accountSuspended={item.status==="suspended"}/><div onClick={event=>event.stopPropagation()}>{pppoe?<ProjectDropdown value="" onChange={action=>dispatchSubscriberPppoeAction(item,line,action)} options={subscriberPppoeActions(line)} bareOptionIcons menuHeader={<div className="min-w-0"><p className="break-words text-sm font-bold text-[#17386d] dark:text-white">{[item.first_name,item.last_name].filter(Boolean).join(" ")}</p><p className="mt-1 break-words text-xs font-medium text-slate-500 dark:text-slate-300">{line.line_name||line.username}</p></div>} placeholder={pppoeLineBusyId===line.id?"جارٍ…":"إجراءات"} compact icon={MoreHorizontal} nowrapLabel triggerClassName="!h-8 !min-h-8 !rounded-full !border-[#c6d9eb] !bg-[#f0f6fc] !px-2.5 !text-[#285b87] shadow-sm hover:!border-[#96b5d3] hover:!bg-[#e6f1fb] focus-visible:!ring-2 focus-visible:!ring-[#8fb4da] dark:!border-white/[.12] dark:!bg-[#142b42] dark:!text-sky-200 dark:hover:!bg-white/[.08]" disabled={pppoeLineBusyId===line.id||selectedLineSelections.length>=2}/>:<ProjectDropdown value="" onChange={()=>void changeHotspotLineStatus(item,line,line.status==="enabled"?"disabled":"enabled")} options={hotspotOptions} bareOptionIcons menuHeader={<div className="min-w-0"><p className="break-words text-sm font-bold text-[#17386d] dark:text-white">{[item.first_name,item.last_name].filter(Boolean).join(" ")}</p><p className="mt-1 break-words text-xs font-medium text-slate-500 dark:text-slate-300">{line.line_name||line.username}</p></div>} placeholder={pppoeLineBusyId===line.id?"جارٍ…":"إجراءات"} compact icon={MoreHorizontal} nowrapLabel triggerClassName="!h-8 !min-h-8 !rounded-full !border-[#c6d9eb] !bg-[#f0f6fc] !px-2.5 !text-[#285b87] shadow-sm hover:!border-[#96b5d3] hover:!bg-[#e6f1fb] focus-visible:!ring-2 focus-visible:!ring-[#8fb4da] dark:!border-white/[.12] dark:!bg-[#142b42] dark:!text-sky-200 dark:hover:!bg-white/[.08]" disabled={pppoeLineBusyId===line.id||!canChangeStatus||selectedLineSelections.length>=2}/>}</div></div></div><div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-[#dce6ef] bg-[#f8fafc] px-3 py-2 dark:border-white/[.10] dark:bg-white/[.035]"><div className="flex min-w-0 items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-blue-50 text-blue-700 dark:bg-blue-400/[.10] dark:text-blue-200"><Gauge className="h-4 w-4"/></span><div className="min-w-0"><span className="block text-[9px] text-slate-500 dark:text-slate-400">بروفايل الخدمة</span><strong className="block truncate text-[11px] font-semibold text-slate-700 dark:text-slate-100">{profileName}</strong></div></div>{pppoe?<div className="flex shrink-0 items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 dark:border-sky-300/15 dark:bg-sky-400/[.08]"><span className="text-[9px] font-medium text-slate-600 dark:text-slate-300">السرعة المطبقة</span><span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-800 dark:text-cyan-100"><Download className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-200"/><bdi dir="ltr" className="font-mono">{speedPart(downloadBps)}</bdi></span><span className="h-4 w-px bg-sky-200 dark:bg-white/15"/><span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-800 dark:text-blue-100"><Upload className="h-3.5 w-3.5 text-blue-700 dark:text-blue-200"/><bdi dir="ltr" className="font-mono">{speedPart(uploadBps)}</bdi></span></div>:<span className="rounded-md border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[10px] font-medium text-violet-800 dark:border-violet-300/15 dark:bg-violet-400/[.08] dark:text-violet-200">السرعة حسب الباقة</span>}</div><div className="mt-2 grid grid-cols-1 items-stretch gap-2 sm:grid-cols-3"><div className="flex h-full min-h-[82px] flex-col justify-center rounded-lg border border-[#e3eaf1] bg-[#f4f7fa] px-3 py-2.5 dark:border-white/[.08] dark:bg-white/[.035]"><p className="text-[9px] text-slate-500 dark:text-slate-400">استهلاك جميع الجلسات</p><div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]"><bdi dir="ltr" className="font-medium tabular-nums text-[#274c70] dark:text-slate-100">{bytesLabel(totalBytes)}</bdi><span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300"><Download className="h-3 w-3 text-sky-600 dark:text-sky-300"/><bdi dir="ltr" className="font-normal tabular-nums">{bytesLabel(line.download_bytes||0)}</bdi></span><span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300"><Upload className="h-3 w-3 text-emerald-600 dark:text-emerald-300"/><bdi dir="ltr" className="font-normal tabular-nums">{bytesLabel(line.upload_bytes||0)}</bdi></span></div></div><div className="flex h-full min-h-[82px] flex-col justify-center rounded-lg border border-[#e3eaf1] bg-[#f4f7fa] px-3 py-2.5 dark:border-white/[.08] dark:bg-white/[.035]">{quotaBytes>0?<><div className="flex items-center justify-between gap-2 text-[9px] text-slate-600 dark:text-slate-300"><span>حصة الباقة</span><bdi dir="ltr" className="shrink-0 tabular-nums">{bytesLabel(quotaUsed)} / {bytesLabel(quotaBytes)}</bdi></div><div role="progressbar" aria-label={"استهلاك حصة باقة "+line.username} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(quotaPercent)} className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10"><span className={quotaPercent>=90?"block h-full rounded-full bg-rose-500":"block h-full rounded-full bg-amber-500"} style={{width:quotaPercent+"%"}}/></div></>:<p className="text-[9px] text-slate-500 dark:text-slate-400">لا يوجد حد استهلاك للباقة</p>}{boostActive&&<div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[9px] font-medium text-amber-800 dark:text-amber-200"><Zap className="h-3 w-3 text-amber-600 dark:text-amber-300"/>سرعة مؤقتة <bdi dir="ltr" className="font-mono">{speedPart(Number(line.speed_boost_download_bps||0))}/{speedPart(Number(line.speed_boost_upload_bps||0))}</bdi><TemporarySpeedRemaining expiresAt={boostExpiresAt!}/></div>}</div><div className="flex h-full min-h-[82px] flex-col justify-center gap-1.5 rounded-lg border border-[#e3eaf1] bg-[#f4f7fa] px-3 py-2.5 dark:border-white/[.08] dark:bg-white/[.035]"><span className="inline-flex items-center gap-1.5 text-[9px] font-medium text-slate-500 dark:text-slate-400"><CalendarDays className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300"/>تاريخ الانتهاء</span><span className="text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-100">{line.expires_at?detailDate(line.expires_at,pppoe?line.service_timezone:undefined):"دون انتهاء"}</span>{remaining&&<span className={"inline-flex w-fit items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-semibold "+remaining.className}><Clock3 className="h-3.5 w-3.5 shrink-0"/>{remaining.label}</span>}</div></div></article>;
  })}</div>;
 };
 const subscriberLineToggle=(item:Subscriber,_entry:unknown)=>actions(item);
 const identityContactFields=entryMode==="identity"?<section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[.025]" aria-label="بيانات التواصل قبل تصوير الهوية"><h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-[#17386d] dark:text-slate-100"><Phone className="h-4 w-4 text-emerald-600"/>بيانات التواصل</h3><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-[11px] font-medium">رقم الهاتف *<ProjectInput required type="tel" inputMode="numeric" pattern="[0-9]{1,15}" title="أرقام فقط، بحد أقصى 15 رقمًا" autoComplete="tel" className={inputClass} value={draft.phone} onChange={event=>setField("phone",event.target.value.replace(/\D/g,"").slice(0,15))} maxLength={15}/></label><label data-subscriber-field="address" className="block space-y-1 text-[11px] font-medium">العنوان *<SubscriberAutocomplete endpoint={endpoint} field="address" value={draft.address} onChange={value=>setField("address",value)} icon={MapPin} placeholder="اكتب حرفين لعرض العناوين المحفوظة"/></label></div></section>:null;

 return <div className="space-y-3 text-[13px] sm:space-y-4">

<FloatingNotice message={subscriberCreatedNotice} onDismiss={()=>setSubscriberCreatedNotice("")}/>
<SubscriberCardPrintDialog open={printCardOpen} onClose={()=>setPrintCardOpen(false)} endpoint={endpoint} basePath={basePath} networkName={networkName} person={detail?{id:detail.id,first_name:detail.first_name,last_name:detail.last_name,phone:detail.phone}:null}/>
<FloatingNotice error={pppoeNoticeError} warning={pppoeNoticeWarning} message={pppoeNoticeMessage} onDismiss={()=>{setPppoeNoticeError("");setPppoeNoticeWarning("");setPppoeNoticeMessage("");}}/>
 <ProjectDialog open={Boolean(speedCheck)} title="فحص السرعة المطبّقة" onClose={()=>{speedCheckRequest.current++;setSpeedCheck(null);}}>
  {speedCheck?.error?<p role="alert">{speedCheck.error}</p>:!speedCheck?.data?<CollectionState loading>جارٍ فحص طابور الخط…</CollectionState>:(()=>{
   const {data,line}=speedCheck;
   const expected=speedPair(data.expected?.trim().split(/\s+/)[0]);
   const source=data.reason==="quota"?"سرعة مخفّضة بعد نفاد الحصة":data.reason==="boost"?`رفع مؤقت حتى ${detailDate(data.boostUntil,line.service_timezone)}`:data.reason==="override"?"إعداد سرعة خاص باليوزر":"سرعة البروفايل";
   const directions=[{key:"download",label:"التنزيل",Icon:Download},{key:"upload",label:"الرفع",Icon:Upload}] as const;
   return <div className="space-y-4 text-sm">
    <ProjectInfoCard className="space-y-3">
     <h3 className="flex items-center gap-2 font-semibold"><ProjectCardIcon icon={Gauge} tone="info"/>السرعة المتوقعة</h3>
     <p className="text-xs text-slate-600 dark:text-slate-300">{source}</p>
     <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      {directions.map(({key,label,Icon})=><div key={key} className="min-w-0 rounded-xl border border-slate-200 p-3 dark:border-white/10">
       <p className="flex items-center gap-2 text-xs font-semibold"><Icon aria-hidden="true" className={key==="download"?"h-4 w-4 text-sky-600":"h-4 w-4 text-violet-600"}/>{label}</p>
       <p className="mt-1 font-semibold"><bdi>{formatQueueRate(expected[key],"بلا حد")}</bdi></p>
       <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">البروفايل · <bdi>{data[key]==null?"غير متاح":formatQueueRate(String(data[key]),"بلا حد")}</bdi></p>
      </div>)}
     </div>
     {data.expected&&<details className="text-xs text-slate-600 dark:text-slate-300"><summary className="cursor-pointer">قيمة RADIUS التقنية</summary><code dir="ltr" className="mt-2 block break-all">{data.expected}</code></details>}
    </ProjectInfoCard>
    {!data.results.length&&<p>لا توجد جلسة نشطة للفحص في سجل المحاسبة.</p>}
    {data.results.map((device,index)=><ProjectInfoCard key={index} className="space-y-3">
     <h3 className="flex min-w-0 items-center gap-2 font-semibold"><ProjectCardIcon icon={Server} tone="info"/><span className="break-words">{device.name}</span></h3>
     {device.error?<p role="status" className="break-words">تعذرت قراءة MikroTik · <bdi>{device.error}</bdi></p>:!device.queues?.length?<p>لا توجد جلسة نشطة للفحص على هذا الجهاز.</p>:device.queues.map((queue,i)=>{
      const max=speedPair(queue.maxLimit);
      const burst=speedPair(queue.burstLimit);
      const threshold=speedPair(queue.burstThreshold);
      const time=speedPair(queue.burstTime);
      const minimum=speedPair(queue.limitAt);
      const priority=speedPair(queue.priority);
      const result=compareQueueMax(data.expected,queue.maxLimit);
      const matched=result==="سقف السرعة مطابق";
      const different=result==="سقف السرعة مختلف";
      const ResultIcon=matched?CheckCircle2:different?ShieldAlert:Search;
      return <div className="min-w-0 space-y-3 border-t border-slate-200 pt-3 dark:border-white/10" key={i}>
       <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-xs"><Wifi aria-hidden="true" className="h-4 w-4 text-sky-600"/>الجلسة <bdi>{queue.address||"العنوان غير متاح"}</bdi></p>
        <p className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${matched?"bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300":different?"bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300":"bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200"}`}><ResultIcon aria-hidden="true" className="h-4 w-4"/>{result}</p>
       </div>
       {queue.maxLimit===null?<p className="text-xs">تعذّر تحديد طابور هذه الجلسة.</p>:<div className="grid min-w-0 items-start gap-2 sm:grid-cols-2">
        {directions.map(({key,label,Icon})=>{
         const hasBurst=queueRateBps(burst[key]);
         return <div key={key} className="min-w-0 space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/10">
          <h4 className="flex items-center gap-2 text-xs font-semibold"><Icon aria-hidden="true" className={key==="download"?"h-4 w-4 text-sky-600":"h-4 w-4 text-violet-600"}/>{label}</h4>
          <dl className="space-y-1.5 text-xs">
           <div className="flex justify-between gap-2"><dt>السقف المطبّق</dt><dd className="font-semibold"><bdi>{formatQueueRate(max[key],"بلا حد")}</bdi></dd></div>
           <div className="flex justify-between gap-2"><dt>الزيادة المؤقتة (Burst)</dt><dd><bdi>{formatQueueRate(burst[key],"غير مفعّلة")}</bdi></dd></div>
           {hasBurst!==null&&hasBurst>0&&<>
            <div className="flex justify-between gap-2"><dt>عتبة السماح بالزيادة</dt><dd><bdi>{formatQueueRate(threshold[key],"صفر")}</bdi></dd></div>
            <div className="flex justify-between gap-2"><dt>نافذة قياس المتوسط</dt><dd><bdi>{formatQueueTime(time[key])}</bdi></dd></div>
           </>}
           <div className="flex justify-between gap-2"><dt>الحد الأدنى</dt><dd><bdi>{formatQueueRate(minimum[key],"دون حد أدنى")}</bdi></dd></div>
           <div className="flex justify-between gap-2"><dt>الأولوية</dt><dd><bdi>{priority[key]&&priority[key]!=="0"?priority[key]:"غير متاحة"}</bdi></dd></div>
          </dl>
         </div>;
        })}
       </div>}
      </div>;
     })}
    </ProjectInfoCard>)}
    {data.truncated&&<p>عُرضت نتائج أول ثمانية أجهزة NAS.</p>}
   </div>;
  })()}
 </ProjectDialog>
 <ProjectDialog open={Boolean(sessionLine)} title="حد الاتصالات المتزامنة" onClose={()=>setSessionLine(null)} busy={pppoeLineBusyId!==null} footer={<ProjectButton disabled={pppoeLineBusyId!==null} onClick={()=>void saveSessionLimit()}>حفظ الحد</ProjectButton>}>
  <label className="block space-y-2 text-sm">عدد الجلسات لهذا اليوزر
   <ProjectInput type="number" min={1} max={65535} step={1} value={sessionLimit} onChange={event=>setSessionLimit(event.target.value)} placeholder="حسب البروفايل"/>
  </label>
  <p className="mt-2 text-xs text-slate-500">اترك الحقل فارغًا لاعتماد البروفايل{sessionLine?.profile_sessions?` · ${sessionLine.profile_sessions} جلسة`:""}. يطبّق الحد عند الاتصال التالي.</p>
  {sessionLimitError&&<p role="alert" className="mt-2 text-sm text-rose-600">{sessionLimitError}</p>}
 </ProjectDialog>
 <ProjectDialog open={Boolean(profileLine)} title="تغيير بروفايل الخط" description="اختر الباقة المتاحة وطريقة تطبيقها." onClose={closeProfileChange} busy={pppoeLineBusyId!==null} hostingerStyle compact maxWidth="max-w-lg" footer={<><ProjectButton variant="secondary" disabled={pppoeLineBusyId!==null} onClick={closeProfileChange}>إلغاء</ProjectButton><ProjectButton disabled={pppoeLineBusyId!==null||profileLoading||!selectedChangeProfile||Number(profileVersion)===profileChoices?.currentPackageVersionId} onClick={()=>void saveProfileChange()}><Radio/>{pppoeLineBusyId!==null?"جارٍ التطبيق…":"تطبيق البروفايل"}</ProjectButton></>}>
 {profileLine&&<div className="space-y-3"><ProjectInfoCard tone="info" className="p-3"><p className="text-sm font-bold">{profileLine.customer_name||[detail?.first_name,detail?.last_name].filter(Boolean).join(" ")||profileLine.username}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{profileLine.line_name||profileLine.username} · {profileLine.service_name||"البروفايل الحالي"}</p></ProjectInfoCard>
 {profileLoading?<CollectionState loading>جارٍ تحميل الباقات المتاحة…</CollectionState>:profileChoices&&<><ProjectDropdown value={profileVersion} onChange={value=>{setProfileVersion(value);setProfileError("");}} options={profileChoices.packages.filter(item=>item.packageVersionId!==profileChoices.currentPackageVersionId).map(item=>({value:String(item.packageVersionId),label:item.name,hint:`تنزيل ${bitRateLabel(Number(item.downloadBps))} · رفع ${bitRateLabel(Number(item.uploadBps))}`,icon:Radio}))} searchable fieldStyle portalZIndex={10002} placeholder="اختر البروفايل الجديد" searchPlaceholder="بحث في الباقات المتاحة" disabled={pppoeLineBusyId!==null}/>
 {!profileChoices.packages.some(item=>item.packageVersionId!==profileChoices.currentPackageVersionId)&&<p className="text-xs text-slate-500 dark:text-slate-300">لا توجد باقات أخرى مفعّلة متاحة لهذا الخط.</p>}
 <div role="radiogroup" aria-label="طريقة تطبيق البروفايل" className="grid gap-2">{([{value:"preserve",label:"الاحتفاظ بالانتهاء والاستهلاك",hint:"تغيير إعدادات الخدمة دون بدء دورة جديدة",disabled:!profileChoices.canPreserve},{value:"restart",label:"بدء باقة جديدة من الآن",hint:"مدة واستهلاك جديدان وفق الباقة المختارة",disabled:false}] as const).map(option=><ProjectButton key={option.value} role="radio" aria-checked={profileApplyMode===option.value} variant="secondary" disabled={option.disabled||pppoeLineBusyId!==null} onClick={()=>{setProfileApplyMode(option.value);setProfileError("");}} className={`!h-auto !min-h-12 !justify-start !gap-2 !rounded-xl !px-3 !py-2.5 ${profileApplyMode===option.value?"!border-blue-400 !bg-blue-50 dark:!border-blue-300/50 dark:!bg-blue-400/10":""}`}><span className="min-w-0 flex-1 text-right"><span className="block text-xs font-semibold">{option.label}</span><span className="mt-1 block text-[10px] font-normal text-slate-500 dark:text-slate-300">{option.hint}</span></span>{profileApplyMode===option.value&&<Check className="h-4 w-4 text-blue-600 dark:text-blue-300"/>}</ProjectButton>)}</div>
 {selectedChangeProfile&&<><ProjectInfoCard tone="info" className="min-w-0 space-y-2 p-3"><p className="flex items-center gap-2 text-xs font-semibold"><ArrowDownUp className="h-4 w-4 text-blue-600 dark:text-blue-300"/>مقارنة البروفايل</p>
 <div className="grid grid-cols-[minmax(70px,.9fr)_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2 border-b border-slate-200 pb-2 text-[11px] font-semibold dark:border-white/10"><span>البيان</span><span className="flex items-center gap-1 text-slate-500 dark:text-slate-300"><Clock3 className="h-3.5 w-3.5 shrink-0"/>الحالي</span><span className="flex items-center gap-1 text-blue-700 dark:text-blue-300"><ArrowLeft className="h-3.5 w-3.5 shrink-0"/>بعد التغيير</span></div>
 <dl className="space-y-1.5">{[
 {label:"البروفايل",icon:Radio,tone:"text-blue-600 dark:text-blue-300",before:`${profileLine.service_name||"—"} · إصدار ${profileChoices.current?.versionNo??"—"}`,after:`${selectedChangeProfile.name} · إصدار ${selectedChangeProfile.versionNo??"—"}`},
 {label:"التنزيل",icon:Download,tone:"text-sky-600 dark:text-sky-300",before:profileChoices.current?.downloadBps?bitRateLabel(Number(profileChoices.current.downloadBps)):"—",after:bitRateLabel(Number(selectedChangeProfile.downloadBps)),numeric:true},
 {label:"الرفع",icon:Upload,tone:"text-violet-600 dark:text-violet-300",before:profileChoices.current?.uploadBps?bitRateLabel(Number(profileChoices.current.uploadBps)):"—",after:bitRateLabel(Number(selectedChangeProfile.uploadBps)),numeric:true},
 {label:"الحجم",icon:HardDrive,tone:"text-teal-600 dark:text-teal-300",before:profileChoices.current?.quotaBytes===undefined?"—":profileChoices.current.quotaBytes?bytesLabel(profileChoices.current.quotaBytes):"غير محدود",after:selectedChangeProfile.quotaBytes?bytesLabel(selectedChangeProfile.quotaBytes):"غير محدود"},
 {label:"المستهلك",icon:Gauge,tone:"text-amber-600 dark:text-amber-300",before:profileLine.used_bytes==null?"—":bytesLabel(profileLine.used_bytes),after:profileApplyMode==="preserve"?(profileLine.used_bytes==null?"—":bytesLabel(profileLine.used_bytes)):bytesLabel(0)}
 ].map(row=><div key={row.label} className="grid min-w-0 grid-cols-[minmax(70px,.9fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 rounded-xl border border-slate-200/70 bg-white/80 px-2 py-2.5 text-[11px] dark:border-white/[.07] dark:bg-white/[.025]"><dt className="flex min-w-0 flex-wrap items-center gap-1.5 font-medium text-slate-600 dark:text-slate-200"><row.icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${row.tone}`}/><span>{row.label}</span></dt><dd className="min-w-0 break-words text-slate-500 dark:text-slate-300"><bdi dir={row.numeric?"ltr":undefined}>{row.before}</bdi></dd><dd className={`flex min-w-0 items-center gap-1 break-words font-semibold ${row.before===row.after?"text-slate-700 dark:text-slate-100":"text-blue-700 dark:text-blue-300"}`}><span className="min-w-0 break-words"><bdi dir={row.numeric?"ltr":undefined}>{row.after}</bdi></span>{row.before===row.after&&<Check aria-label="دون تغيير" className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-300"/>}</dd></div>)}</dl>
 <p className="text-[10px] leading-5 text-slate-500 dark:text-slate-300">{profileApplyMode==="preserve"?"يبقى الاستهلاك المسجل وسعر الدورة الحالية؛ يتغير حجم الباقة وفق البروفايل المختار.":"تبدأ دورة جديدة باستهلاك صفري وإعدادات الباقة المختارة."}</p>
 </ProjectInfoCard>
 <ProjectInfoCard tone="info" className="min-w-0 space-y-2 p-3"><p className="flex items-center gap-1.5 text-xs"><CalendarDays className="h-4 w-4"/>تاريخ الانتهاء</p><div><p className="text-[10px] text-slate-500 dark:text-slate-300">الحالي</p><p className="mt-1 break-words text-xs">{detailDate(profileChoices.expiresAt,profileChoices.timeZone)}</p></div><div><p className="text-[10px] text-slate-500 dark:text-slate-300">{profileApplyMode==="preserve"?"بعد التغيير · يبقى كما هو":"بعد التغيير · موعد متوقع"}</p><p className="mt-1 break-words text-base font-bold text-[#17386d] dark:text-white">{detailDate(profileApplyMode==="preserve"?profileChoices.expiresAt:selectedChangeProfile.expiresAt,profileChoices.timeZone)}</p></div><p className="text-[10px] text-slate-500 dark:text-slate-300">{profileChoices.timeZone}</p><p className="text-[10px] text-slate-500 dark:text-slate-300">{profileApplyMode==="preserve"?"يبقى موعد الانتهاء الحالي محفوظًا.":"يُحتسب الموعد النهائي من وقت تأكيد التطبيق."}</p></ProjectInfoCard></>}
 {profileApplyMode==="restart"&&<ProjectInfoCard tone="warning" className="p-3"><p className="text-xs leading-5 text-amber-900 dark:text-amber-100">ستُنهى الدورة الحالية وتُلغى مدتها المتبقية، وتبدأ الباقة المختارة باستهلاك جديد.</p></ProjectInfoCard>}
 <p className="text-[10px] leading-5 text-slate-500 dark:text-slate-300">يُطبّق التغيير على هذا الخط فقط. ستُطلب إعادة اتصال جلسته لتطبيق إعدادات البروفايل كاملةً.</p></>}
 {profileError&&<ProjectFieldNotice>{profileError}</ProjectFieldNotice>}</div>}
 </ProjectDialog>
 <ProjectDialog open={Boolean(renewLine)} title="تجديد الباقة" description="اختر طريقة تحديد موعد انتهاء الدورة الجديدة." onClose={closeRenewal} busy={pppoeLineBusyId!==null} maxWidth="max-w-lg" hostingerStyle compact footer={<><ProjectButton variant="secondary" disabled={pppoeLineBusyId!==null} onClick={closeRenewal}>إلغاء</ProjectButton><ProjectButton disabled={pppoeLineBusyId!==null||renewLoading||!renewOptions||renewMode==="manual"&&(!renewDate||!renewDateValid)} onClick={()=>renewLine&&void runPppoeLineAction(renewLine,"renew",{mode:renewMode,expectedSubscriptionId:renewOptions?.subscriptionId,...(renewMode==="manual"?{expiresAt:renewDate}:{})})}><CreditCard/>{pppoeLineBusyId!==null?"جارٍ التجديد…":"تأكيد التجديد"}</ProjectButton></>}>
 {renewLine&&<div className="space-y-3"><ProjectInfoCard tone="info" className="p-3"><p className="text-sm font-bold">{renewLine.customer_name||[detail?.first_name,detail?.last_name].filter(Boolean).join(" ")||renewLine.username}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{renewLine.line_name||renewLine.username}{renewOptions?.packageName?` · ${renewOptions.packageName}`:""}</p></ProjectInfoCard>
 {renewOptions?.replacesActive&&<ProjectInfoCard tone="warning" className="p-3"><p className="text-xs leading-5 text-amber-900 dark:text-amber-100">الباقة ما زالت سارية؛ سيبدأ التجديد من الآن وتُلغى المدة المتبقية.</p></ProjectInfoCard>}
 {renewLoading?<CollectionState loading>جارٍ تحميل خيارات التجديد…</CollectionState>:renewOptions&&<><div role="radiogroup" aria-label="طريقة التجديد" className="grid gap-2">
 {([{value:"package",label:`حسب البروفايل: ${renewOptions.policyLabel}`,hint:renewOptions.policyDescription,icon:Clock3,disabled:false},{value:"manual",label:"تحديد يدوي لهذا الخط",hint:"تاريخ ووقت انتهاء خاصان بالخط المحدد",icon:CalendarDays,disabled:false}] as const).map(option=><ProjectButton key={option.value} role="radio" aria-checked={renewMode===option.value} variant="secondary" disabled={option.disabled||pppoeLineBusyId!==null} onClick={()=>{setRenewMode(option.value);setRenewError("");}} className={`!h-auto !min-h-14 !w-full !justify-start !gap-3 !rounded-xl !px-3 !py-2.5 ${renewMode===option.value?"!border-blue-400 !bg-blue-50 dark:!border-blue-300/50 dark:!bg-blue-400/10":""}`}><option.icon className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300"/><span className="min-w-0 flex-1 text-right"><span className="block text-xs font-semibold">{option.label}</span><span className="mt-1 block text-[10px] font-normal text-slate-500 dark:text-slate-300">{option.hint}</span></span>{renewMode===option.value&&<Check className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300"/>}</ProjectButton>)}
 </div>
 {renewMode==="manual"?<div className="space-y-2"><ExpiryNetworkClock zone={renewOptions.timeZone} clock24h={clock24h}/><label htmlFor="pppoe-renew-date" className="block text-xs font-semibold">تاريخ ووقت الانتهاء</label><ProjectDateTimeInput id="pppoe-renew-date" value={renewDate} onChange={setRenewDate} onValidityChange={setRenewDateValid} timeZone={renewOptions.timeZone} required disabled={pppoeLineBusyId!==null}/>{renewDate&&renewDateValid&&<ProjectInfoCard tone="info" className="space-y-1 p-3"><p className="flex items-center gap-2 text-xs"><CalendarDays className="h-4 w-4"/>تاريخ انتهاء الخط بعد التجديد</p><p dir="ltr" className="text-right text-base font-bold tabular-nums">{formatLocalDateTime(renewDate,clock24h)}</p><p className="text-[10px] text-slate-500 dark:text-slate-300">{renewOptions.timeZone}</p><p className="text-[10px] text-slate-500 dark:text-slate-300">لهذا الخط فقط؛ تبقى إعدادات البروفايل كما هي.</p></ProjectInfoCard>}</div>:<ProjectInfoCard tone="info" className="space-y-1 p-3"><p className="flex items-center gap-2 text-xs"><CalendarDays className="h-4 w-4"/>موعد الانتهاء المتوقع</p><p className="text-base font-bold">{detailDate(renewOptions.packageExpiry,renewOptions.timeZone)}</p><p className="text-[10px] text-slate-500 dark:text-slate-300">{renewOptions.timeZone}</p><p className="text-[10px] text-slate-500 dark:text-slate-300">يُحتسب الموعد النهائي عند تأكيد التجديد.</p></ProjectInfoCard>}</>}
 {renewError&&<ProjectFieldNotice>{renewError}</ProjectFieldNotice>}
 </div>}
 </ProjectDialog>
 <ProjectDialog open={pendingDisconnectLine!==null} title="تأكيد قطع الجلسة" description="سيُحدد السيرفر المتصل به الحساب، ثم تُقطع جلسته الحالية." onClose={()=>setPendingDisconnectLine(null)} busy={pppoeLineBusyId!==null} hostingerStyle compact maxWidth="max-w-md" footer={<><ProjectButton variant="secondary" disabled={pppoeLineBusyId!==null} onClick={()=>setPendingDisconnectLine(null)}>إلغاء</ProjectButton><ProjectButton disabled={pppoeLineBusyId!==null||!pendingDisconnectLine} onClick={()=>pendingDisconnectLine&&void runPppoeLineAction(pendingDisconnectLine,"disconnect")}><WifiOff/>{pppoeLineBusyId!==null?"جارٍ قطع الجلسة…":"تأكيد القطع"}</ProjectButton></>}><p className="text-sm leading-6">هل تريد قطع الجلسة الحالية للحساب <bdi dir="ltr" className="font-mono">{pendingDisconnectLine?.username}</bdi>؟</p></ProjectDialog>
<ProjectDialog open={pppoeOpen} title={createdPppoe?"تم إنشاء خط PPPoE":"إضافة خط PPPoE"} description={createdPppoe?"احفظ بيانات الدخول لإرسالها إلى المشترك.":"سيُربط الخط بملف المشترك المفتوح ويُسند إلى إصدار الباقة الحالي."} onClose={closePppoeDialog} busy={pppoeBusy} maxWidth="max-w-4xl" hostingerStyle compact bodyClassName="!p-2 sm:!p-3" titleClassName="!text-[#202124] dark:!text-white" headerAccessory={<span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#e5e5e8] bg-[#f4f4f5] text-[#0758e9] dark:border-white/[.10] dark:bg-[#172b40] dark:text-blue-300"><Radio className="h-5 w-5" strokeWidth={2}/></span>}>
 {createdPppoe?<div className="space-y-4"><div className="rounded-[20px] border border-[#e4e4e7] bg-white p-4 dark:border-white/[.12] dark:bg-[#0d243b]"><div className="flex items-center gap-2 text-sm font-semibold text-[#202124] dark:text-slate-100"><CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-300"/>أُنشئ الخط وربط بالمشترك {detail?.first_name} {detail?.last_name}</div><p className="mt-1 text-xs text-[#5f6368] dark:text-slate-300">{createdPppoe.line_name||createdPppoe.package_name} · الباقة: {createdPppoe.package_name} · الإصدار {createdPppoe.version_no}</p><p className="mt-1 text-[10px] text-amber-700 dark:text-amber-200">{createdPppoe.lifecycle==="active"?"الاشتراك نشط وفق سياسة الباقة.":createdPppoe.lifecycle==="ended"?"انتهت صلاحية الاشتراك.":"الاشتراك بانتظار بدء الخدمة أو أول اتصال."}</p></div><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-[18px] border border-[#e4e4e7] bg-white p-4 dark:border-white/[.10] dark:bg-[#0d243b]"><p className="text-xs text-[#5f6368] dark:text-slate-400">اسم المستخدم</p><p dir="ltr" className="mt-2 break-all font-mono text-lg font-semibold text-[#202124] dark:text-white">{createdPppoe.username}</p></div><div className="rounded-[18px] border border-[#e4e4e7] bg-white p-4 dark:border-white/[.10] dark:bg-[#0d243b]"><p className="text-xs text-[#5f6368] dark:text-slate-400">كلمة المرور</p><p dir="ltr" className="mt-2 break-all font-mono text-lg font-semibold text-[#202124] dark:text-white">{createdPppoe.password}</p></div></div><div className="flex flex-wrap justify-end gap-2"><ProjectButton variant="secondary" onClick={()=>void copyCreatedPppoe()}>{pppoeCopied?<Check/>:<Copy/>}{pppoeCopied?"تم النسخ":"نسخ بيانات الدخول"}</ProjectButton><ProjectButton onClick={closePppoeDialog}><Check/>تم</ProjectButton></div></div>:<form id="subscriber-pppoe-form" autoComplete="off" noValidate onSubmit={createPppoe} className="space-y-2" onKeyDown={event=>{if(event.key!=="Enter"||event.nativeEvent.isComposing)return;if(event.target===pppoeUsernameRef.current){event.preventDefault();pppoePasswordRef.current?.focus();return;}if(event.target===pppoePasswordRef.current){event.preventDefault();if(pppoeStep<3)void continuePppoeStep();else event.currentTarget.requestSubmit();}}}>
 <style jsx global>{`@keyframes pppoeStepReveal{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}.pppoe-step-panel{animation:pppoeStepReveal 260ms cubic-bezier(.2,.8,.25,1) both}@media(prefers-reduced-motion:reduce){.pppoe-step-panel{animation:none}}`}</style>
 {pppoeError&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-400/20 dark:bg-red-500/[.06] dark:text-red-200">{pppoeError}</div>}
 <div className="flex items-center gap-3 rounded-[18px] border border-[#e4e4e7] bg-white px-3 py-2 dark:border-white/[.12] dark:bg-[#0d243b]"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e6f4f1] text-[#008f78] dark:bg-emerald-500/10 dark:text-emerald-300"><UserRound className="h-4 w-4"/></span><div className="min-w-0"><p className="text-[10px] text-[#5f6368] dark:text-slate-400">المشترك</p><p className="truncate text-lg font-semibold text-[#202124] dark:text-white">{detail?.first_name} {detail?.last_name}</p></div></div>
  <div className="relative overflow-hidden rounded-[20px] border border-[#dce7f3] bg-gradient-to-l from-[#f5f9ff] via-white to-[#f8fbff] px-3 py-2 dark:border-white/[.10] dark:from-[#10263d] dark:via-[#0d243b] dark:to-[#10263d]" aria-label="خطوات إنشاء خط PPPoE">
   <div aria-hidden="true" className="absolute inset-x-[16.66%] top-[22px] h-[2px] bg-[#dbe5f0] dark:bg-white/[.12]"><span className={`block h-full origin-right bg-gradient-to-l from-[#0758e9] to-[#42a5ff] transition-[width] duration-500 ease-out ${pppoeStep===1?"w-0":pppoeStep===2?"w-1/2":"w-full"}`}/></div>
   <ol dir="rtl" className="relative grid grid-cols-3 gap-2">
    {([[1,"الباقة والسيرفر","اختيار الخدمة"],[2,"بيانات الدخول","اسم المستخدم وكلمة المرور"],[3,"الموقع والتركيب","العنوان والقطعة"]] as const).map(([step,title,hint])=>{const current=pppoeStep===step,done=pppoeStep>step;return <li key={step} aria-current={current?"step":undefined} className={`flex min-w-0 flex-col items-center gap-1 text-center transition-colors duration-300 ${current?"text-[#0758e9] dark:text-blue-200":done?"text-emerald-700 dark:text-emerald-300":"text-[#53677d] dark:text-slate-400"}`}><span className={`grid h-7 w-7 place-items-center rounded-full border-2 text-[11px] font-bold shadow-sm transition-all duration-300 ${current?"scale-110 border-[#0758e9] bg-[#0758e9] text-white shadow-[0_5px_14px_rgba(7,88,233,.25)]":done?"border-emerald-500 bg-emerald-500 text-white":"border-[#cbd7e4] bg-white text-[#53677d] dark:border-white/20 dark:bg-[#17314c] dark:text-slate-300"}`}>{done?<Check className="h-3.5 w-3.5" strokeWidth={3}/>:step}</span><span className="truncate text-[10px] font-bold sm:text-[11px]">{title}</span><span className="hidden text-[9px] opacity-75 sm:block">{hint}</span></li>})}
   </ol>
  </div>
  {pppoeLoading?<CollectionState loading>جارٍ تحميل بروفايلات الخدمة...</CollectionState>:!pppoePackages.length?<CollectionState>{pppoeServers.length===0?"أضف جهاز NAS مفعّلًا بخدمة PPP من تبويب خوادم NAS أولًا.":"لا توجد بروفايلات خدمة أساسية مفعّلة. فعّل بروفايلًا أساسيًا أو مجانيًا من تبويب بروفايلات الخدمة؛ البروفايلات اليومية والإضافية لا تُستخدم لهذا الخط."}</CollectionState>:<>
   <section data-pppoe-step="1" className={pppoeStep===1?"space-y-2 pppoe-step-panel":"hidden"}>
    <div className="grid gap-2 sm:grid-cols-2">
  <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="block h-5 leading-5">بروفايل الخدمة *</span><ProjectDropdown portalZIndex={10002} value={pppoeForm.packageVersionId} onChange={value=>{setPppoeField("packageVersionId",value);setPppoeError("");}} options={pppoePackages.map(item=>({value:String(item.package_version_id),label:item.name,hint:`الإصدار ${item.version_no} · ${item.package_type==="free"?"مجانية":item.package_type==="prepaid"?"مسبقة الدفع":item.package_type}`,info:pppoePackageInfo(item)}))} placeholder="اختر بروفايل الخدمة" searchable searchPlaceholder="ابحث باسم البروفايل أو نوعه" fieldStyle disabled={pppoeLoading}/></label>
  <label className="min-w-0 space-y-1 text-xs font-medium"><span>حد الاتصالات المتزامنة لهذا الخط</span><ProjectInput type="number" min={1} max={65535} step={1} value={pppoeForm.simultaneousSessions} onChange={event=>setPppoeField("simultaneousSessions",event.target.value)} placeholder={selectedPppoePackage?`حسب البروفايل · ${selectedPppoePackage.simultaneous_sessions}`:"حسب البروفايل"}/></label>
  <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="block h-5 leading-5">السيرفر *</span><ProjectDropdown portalZIndex={10002} value={pppoeForm.serverId} onChange={value=>{setPppoeField("serverId",value);setPppoeError("");}} options={[{value:"all",label:"كل السيرفرات",hint:"جميع أجهزة NAS المفعّلة بخدمة PPP"},...pppoeServers.map(item=>({value:String(item.nas_id),label:item.name,hint:`${item.vendor==="mikrotik"?"MikroTik":""} ${item.address}`.trim()}))]} placeholder="اختر الكل أو سيرفرًا واحدًا" searchable searchPlaceholder="ابحث عن السيرفر" fieldStyle disabled={pppoeLoading||!pppoeServers.length}/></label>
    </div>
    {pppoeServers.length===0&&!pppoeLoading&&<div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-300/20 dark:bg-amber-500/[.06] dark:text-amber-200">أضف سيرفرًا مفعّلًا بخدمة PPP أولًا.</div>}
     {selectedPppoePackage&&<section className="rounded-[18px] border border-[#e4e4e7] bg-white px-2.5 py-2 dark:border-white/[.12] dark:bg-[#0d243b]"><h3 className="mb-1 flex items-center gap-2 text-xs font-semibold text-[#202124] dark:text-slate-100"><Radio className="h-[18px] w-[18px] text-[#0758e9] dark:text-blue-300"/>ملخص الباقة</h3><div className="grid gap-x-4 gap-y-1.5 text-[11px] text-[#202124] dark:text-slate-300 sm:grid-cols-2 lg:grid-cols-3"><p>التنزيل: {(Number(selectedPppoePackage.download_bps)/1e6).toLocaleString("ar")} Mbps</p><p>الرفع: {(Number(selectedPppoePackage.upload_bps)/1e6).toLocaleString("ar")} Mbps</p><p>المدة: {selectedPppoePackage.validity_mode==="calendar_monthly"?"شهر تقويمي":selectedPppoePackage.validity_mode==="fixed_day"?`حتى يوم ${selectedPppoePackage.expiry_day||"—"} من الشهر`: `${selectedPppoePackage.duration_value&&selectedPppoePackage.duration_value!=="null"?selectedPppoePackage.duration_value:"—"} ${selectedPppoePackage.duration_unit_name||""}`}</p><p>الحجم: {selectedPppoePackage.quota_bytes?bytesLabel(selectedPppoePackage.quota_bytes):"غير محدود"}</p><p>الجلسات المتزامنة: {Number(selectedPppoePackage.simultaneous_sessions).toLocaleString("ar")}</p><p>بداية الصلاحية: {selectedPppoePackage.validity_mode==="calendar_monthly"?"إنشاء الخط":selectedPppoePackage.starts_at==="first_connection"?"أول اتصال ناجح":selectedPppoePackage.starts_at==="activation"?"التفعيل اليدوي":"إنشاء الخط"}</p></div><div className="mt-1 rounded-xl border border-sky-100 bg-sky-50/70 px-2.5 py-1.5 dark:border-sky-300/10 dark:bg-sky-500/[.06]"><p className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-800 dark:text-sky-200"><CalendarDays className="h-4 w-4"/>موعد الانتهاء {pppoeForm.expiresAtOverride?"المخصص":"المتوقع"}</p><p className="mt-1 text-xs font-bold text-[#17386d] dark:text-white" dir={pppoeForm.expiresAtOverride?"ltr":undefined}>{pppoeForm.expiresAtOverride?`${formatLocalDateTime(pppoeForm.expiresAtOverride,clock24h)} · ${selectedPppoePackage.service_timezone||"Asia/Damascus"}`:pppoeExpiryPreview(selectedPppoePackage)}</p>{pppoeForm.expiresAtOverride?<p className="mt-1 text-[10px] font-medium text-[#53677d] dark:text-slate-300">سيحل هذا الموعد محل سياسة انتهاء البروفايل لهذا الخط فقط.</p>:selectedPppoePackage.validity_mode==="fixed_day"?<p className="mt-1 text-[10px] text-[#53677d] dark:text-slate-300">وقت الانتهاء المحدد في البروفايل: {formatLocalDateTime(String(selectedPppoePackage.expiry_time||"00:00").slice(0,5),clock24h,"time")}.</p>:<p className="mt-1 text-[10px] text-[#53677d] dark:text-slate-300">يمكنك إدخال موعد مخصص أعلاه أو ترك الموعد وفق إعداد البروفايل.</p>}</div></section>}
   </section>
   <section data-pppoe-step="2" className={pppoeStep===2?"space-y-2 pppoe-step-panel":"hidden"}>
    <div className="grid gap-x-2 gap-y-1.5 sm:grid-cols-2">
  <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="block h-5 leading-5">اسم مستخدم PPPoE *</span><PppoeInput ref={pppoeUsernameRef} required aria-label="اسم مستخدم PPPoE" invalid={Boolean(pppoeUsernameWarning||pppoeUsernameCheck==="taken")} aria-invalid={Boolean(pppoeUsernameWarning||pppoeUsernameCheck==="taken")} aria-describedby="pppoe-username-help" name="pppoe-access-username" dir="ltr" autoComplete="off" maxLength={64} value={pppoeForm.username} onChange={event=>{const raw=event.target.value,arabic=/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(raw);setPppoeUsernameWarning(arabic?"اسم المستخدم لا يقبل الأحرف العربية؛ استخدم أحرفًا لاتينية وأرقامًا.":"");setPppoeField("username",raw.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/gu,"").slice(0,64).toLowerCase());setPppoeUsernameCheck("idle");setPppoeCheckedUsername("");setPppoeError("");}} placeholder="اكتب اسم مستخدم PPPoE"/><span id="pppoe-username-help" aria-live="polite" className={`block h-8 leading-4 text-[10px] font-normal line-clamp-2 ${pppoeUsernameWarning||pppoeUsernameCheck==="taken"||pppoeUsernameCheck==="error"?"text-amber-700 dark:text-amber-300":pppoeUsernameCheck==="available"?"text-emerald-700 dark:text-emerald-300":"text-[#5f6368] dark:text-slate-400"}`}>{pppoeUsernameWarning||(pppoeCheckedUsername!==pppoeForm.username.trim().toLowerCase()?"اسم المستخدم خاص بخط PPPoE؛ يمكن أن يختلف عن اسم الباقة.":pppoeUsernameCheck==="checking"?"جارٍ التحقق من توفر اسم المستخدم...":pppoeUsernameCheck==="available"?"اسم المستخدم متاح.":pppoeUsernameCheck==="taken"?"هذا الاسم مستخدم في حساب RADIUS آخر؛ أدخل اسمًا مختلفًا عن اسم الباقة.":pppoeUsernameCheck==="error"?"تعذر التحقق الآن؛ سيُعاد التحقق قبل المتابعة.":"أحرف لاتينية صغيرة وأرقام، ويمكن استخدام . _ @ -.")}</span></label>
 <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="block h-5 leading-5">كلمة مرور PPPoE *</span><span className="relative block"><PppoeInput ref={pppoePasswordRef} required aria-label="كلمة مرور PPPoE" invalid={Boolean(pppoePasswordWarning)} aria-invalid={Boolean(pppoePasswordWarning)} aria-describedby="pppoe-password-help" name="pppoe-access-secret" className="!pr-11" dir="ltr" type="text" style={{WebkitTextSecurity:showPppoePassword?"none":"disc"} as any} autoComplete="off" maxLength={64} value={pppoeForm.password} onChange={event=>{const raw=event.target.value,arabic=/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(raw);setPppoePasswordWarning(arabic?"كلمة المرور لا تقبل الأحرف العربية؛ استخدم أحرفًا غير عربية.":"");setPppoeField("password",raw.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/gu,"").slice(0,64));setPppoeError("");}} placeholder="اكتب كلمة المرور"/><button type="button" aria-label={showPppoePassword?"إخفاء كلمة المرور":"إظهار كلمة المرور"} aria-pressed={showPppoePassword} onClick={()=>setShowPppoePassword(value=>!value)} className="absolute left-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-[#53677d] transition-colors hover:bg-[#edf4fb] hover:text-[#0758e9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8fb4da] dark:text-slate-300 dark:hover:bg-white/[.08] dark:hover:text-white">{showPppoePassword?<EyeOff className="h-4 w-4"/>:<Eye className="h-4 w-4"/>}</button></span><span id="pppoe-password-help" className={`block h-8 leading-4 text-[10px] font-normal line-clamp-2 ${pppoePasswordWarning?"text-amber-700 dark:text-amber-300":"text-[#5f6368] dark:text-slate-400"}`}>{pppoePasswordWarning||"من 1 إلى 64 محرفًا؛ لا تُقبل الأحرف العربية."}</span></label>
  <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="block h-5 leading-5">اسم الخط <span className="font-normal text-[#5f6368] dark:text-slate-400">(اختياري)</span></span><PppoeInput aria-label="اسم الخط" maxLength={150} value={pppoeForm.lineName} onChange={event=>setPppoeField("lineName",event.target.value)} placeholder="مثال: المنزل أو الفرع"/></label>
  <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="flex h-5 items-center gap-1.5 leading-5"><CalendarDays className="h-3.5 w-3.5 text-sky-600 dark:text-sky-300"/>موعد انتهاء مخصص <span className="font-normal text-[#53677d] dark:text-slate-300">(اختياري)</span></span><ProjectDateTimeInput onValidityChange={setPppoeOverrideValid} value={pppoeForm.expiresAtOverride} timeZone={selectedPppoePackage?.service_timezone||"Asia/Damascus"} onChange={value=>setPppoeField("expiresAtOverride",value)}/><span id="pppoe-expiry-help" className="block h-4 truncate text-[9px] font-normal leading-4 text-[#53677d] dark:text-slate-300">اتركه فارغًا لاستخدام انتهاء البروفايل. الموعد المخصص يطبّق على هذا الخط وفق توقيت الشبكة {selectedPppoePackage?.service_timezone||"Asia/Damascus"}.</span></label>
    </div>
   </section>
   <section data-pppoe-step="3" className={pppoeStep===3?"space-y-2 pppoe-step-panel":"hidden"}>
    <section className="rounded-[20px] border border-[#e4e4e7] bg-[#f7f8fa] p-3 dark:border-white/[.12] dark:bg-[#0d243b]" aria-label="معلومات تركيب وموقع الخط"><h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#202124] dark:text-slate-100"><Wrench className="h-4 w-4 text-[#0758e9] dark:text-blue-300"/>معلومات التركيب والموقع <span className="text-[10px] font-normal text-[#5f6368] dark:text-slate-400">اختيارية</span></h3>
     <div className="grid items-start gap-2 sm:grid-cols-2">
      <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="block h-5 leading-5">نوع التوصيل</span><ProjectDropdown portalZIndex={10002} fieldStyle value={pppoeForm.serviceTypeId} onChange={value=>{setPppoeForm(form=>({...form,serviceTypeId:value,connectionMethodId:"",distributionBoxSerial:"",distributionBoxDescription:"",stationDeviceId:"",createStation:false,stationPoolId:"",stationVendor:"",stationSerial:"",stationParentApId:""}));setPppoeError("");}} options={pppoeServiceTypes.map(item=>({value:String(item.id),label:item.name}))} placeholder="اختر نوع التوصيل" disabled={pppoeLoading}/></label>
      {selectedPppoeServiceType?.code==="wifi_outdoor"&&<label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="block h-5 leading-5">مسار الخط *</span><ProjectDropdown portalZIndex={10002} fieldStyle value={pppoeForm.connectionMethodId} onChange={value=>{setPppoeForm(form=>({...form,connectionMethodId:value,distributionBoxSerial:"",distributionBoxDescription:"",stationDeviceId:"",createStation:false,stationPoolId:"",stationVendor:"",stationSerial:"",stationParentApId:""}));setPppoeError("");}} options={availablePppoeConnectionMethods.map(item=>({value:String(item.id),label:item.code==="distribution_box"?"خط شارع":item.code==="station"?"Station":item.name}))} placeholder="اختر خط شارع أو Station" disabled={pppoeLoading||!availablePppoeConnectionMethods.length}/></label>}
      {selectedPppoeServiceType?.code==="wifi_outdoor"&&selectedPppoeConnectionMethod?.code==="distribution_box"&&<div className="rounded-[14px] border border-[#dce7f3] bg-white p-2.5 dark:border-white/[.10] dark:bg-[#0d243b] sm:col-span-2"><p className="mb-2 flex items-center gap-2 text-[11px] font-semibold text-[#202124] dark:text-slate-100"><Router className="h-4 w-4 text-blue-600 dark:text-blue-300"/>علبة التوزيع</p><div className="grid gap-2 sm:grid-cols-2"><label className="min-w-0 space-y-1 text-[11px] font-medium text-[#202124] dark:text-slate-200"><span className="block h-4">الرقم التسلسلي SN *</span><PppoeInput required aria-label="الرقم التسلسلي لعلبة التوزيع" invalid={pppoeError.includes("الرقم التسلسلي")} value={pppoeForm.distributionBoxSerial} onChange={event=>{setPppoeField("distributionBoxSerial",event.target.value.slice(0,100));setPppoeError("");}} maxLength={100} placeholder="أدخل SN العلبة"/></label><label className="min-w-0 space-y-1 text-[11px] font-medium text-[#202124] dark:text-slate-200"><span className="block h-4">وصف العلبة</span><PppoeInput aria-label="وصف علبة التوزيع" value={pppoeForm.distributionBoxDescription} onChange={event=>setPppoeField("distributionBoxDescription",event.target.value.slice(0,500))} maxLength={500} placeholder="الموقع أو وصف مختصر"/></label></div></div>}
      {selectedPppoeServiceType?.code==="wifi_outdoor"&&selectedPppoeConnectionMethod?.code==="station"&&<div className="rounded-[14px] border border-[#dce7f3] bg-white p-2.5 dark:border-white/[.10] dark:bg-[#0d243b] sm:col-span-2">
       <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold text-[#202124] dark:text-slate-100"><Router className="h-4 w-4 text-blue-600 dark:text-blue-300"/>محطة المشترك</p>
       <div className="mb-2 flex flex-wrap gap-2">
        <button type="button" aria-pressed={!pppoeForm.createStation} onClick={()=>{setPppoeForm(form=>({...form,createStation:false}));setPppoeError("");}} className={!pppoeForm.createStation?"rounded-full border border-[#0758e9] bg-[#eaf2ff] px-3 py-1.5 text-[10px] font-semibold text-[#0758e9] dark:border-blue-300/30 dark:bg-blue-400/10 dark:text-blue-200":"rounded-full border border-[#e4e4e7] px-3 py-1.5 text-[10px] font-semibold text-[#53677d] hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"}>اختيار قطعة مسجلة</button>
        <button type="button" aria-pressed={pppoeForm.createStation} onClick={()=>{setPppoeForm(form=>({...form,createStation:true,stationDeviceId:""}));setPppoeError("");}} className={pppoeForm.createStation?"rounded-full border border-[#0758e9] bg-[#eaf2ff] px-3 py-1.5 text-[10px] font-semibold text-[#0758e9] dark:border-blue-300/30 dark:bg-blue-400/10 dark:text-blue-200":"rounded-full border border-[#e4e4e7] px-3 py-1.5 text-[10px] font-semibold text-[#53677d] hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"}><Plus className="ml-1 inline h-3 w-3"/>تسجيل Station جديدة</button>
       </div>
       {!pppoeForm.createStation?<div className="grid items-start gap-2 sm:grid-cols-2">
        <label className="min-w-0 space-y-1 text-[11px] font-medium text-[#202124] dark:text-slate-200"><span className="block h-4">القطعة المسجلة *</span><ProjectDropdown searchable portalZIndex={10002} fieldStyle className={pppoeError.includes("Station")?"!border-rose-500":""} value={pppoeForm.stationDeviceId} onChange={value=>{setPppoeField("stationDeviceId",value);setPppoeError("");}} options={pppoeEquipmentStations.map(item=>({value:String(item.id),label:item.name,hint:[item.vendor.toUpperCase(),item.model,item.management_ip].filter(Boolean).join(" · ")}))} placeholder={pppoeEquipmentStations.length?"اختر Station لهذا المشترك":"لا توجد Station مسجلة لهذا المشترك"} disabled={!pppoeEquipmentStations.length}/></label>
        {selectedPppoeStation?<div className="rounded-xl border border-[#dce7f3] bg-[#f7f9fb] px-3 py-2 text-[10px] text-[#53677d] dark:border-white/10 dark:bg-white/[.03] dark:text-slate-300"><p className="font-semibold text-[#202124] dark:text-slate-100">{selectedPppoeStation.name}</p><p dir="ltr" className="mt-1 text-right">{selectedPppoeStation.management_ip}{selectedPppoeStation.parent_ap_name?" · AP: "+selectedPppoeStation.parent_ap_name:""}</p></div>:<p className="self-center text-[10px] text-[#53677d] dark:text-slate-400">اختر قطعة مسجلة، أو سجّل واحدة جديدة من الزر أعلاه.</p>}
       </div>:<div className="grid items-start gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0 rounded-[14px] border border-[#dce7f3] bg-[#f7f9fb] px-3 py-2.5 dark:border-white/[.10] dark:bg-[#102136] sm:col-span-2"><span className="block text-[10px] font-medium text-[#53677d] dark:text-slate-300">اسم القطعة الذي سيُسجّل تلقائيًا</span><bdi dir="auto" className="mt-1 block break-words text-xs font-semibold text-[#17386d] dark:text-white">{generatedPppoeStationName}</bdi><span className="mt-1 block text-[10px] text-[#53677d] dark:text-slate-400">اسم المشترك_اسم الخط. أدخل اسم الخط في الخطوة السابقة لربط القطعة به.</span></div>
        <label className="min-w-0 space-y-1 text-[11px] font-medium text-[#202124] dark:text-slate-200"><span className="block h-4">نوع القطعة *</span><ProjectDropdown portalZIndex={10002} fieldStyle value={pppoeForm.stationVendor} onChange={value=>{setPppoeField("stationVendor",value as PppoeForm["stationVendor"]);setPppoeError("");}} options={[{value:"ubnt",label:"UBNT"},{value:"mimosa",label:"Mimosa"},{value:"mikrotik",label:"MikroTik"}]} placeholder="اختر نوع القطعة"/></label>
        <label className="min-w-0 space-y-1 text-[11px] font-medium text-[#202124] dark:text-slate-200"><span className="block h-4">نطاق IP للإدارة *</span><ProjectDropdown portalZIndex={10002} fieldStyle value={pppoeForm.stationPoolId} onChange={value=>{setPppoeField("stationPoolId",value);setPppoeError("");}} options={pppoeEquipmentPools.map(item=>({value:String(item.id),label:item.name,hint:item.cidr}))} placeholder={pppoeEquipmentPools.length?"اختر نطاق العناوين":"أضف نطاقًا من تبويب القطع أولًا"} disabled={!pppoeEquipmentPools.length}/></label>

        <label className="min-w-0 space-y-1 text-[11px] font-medium text-[#202124] dark:text-slate-200"><span className="block h-4">الرقم التسلسلي</span><PppoeInput aria-label="الرقم التسلسلي" value={pppoeForm.stationSerial} onChange={event=>setPppoeField("stationSerial",event.target.value.slice(0,120))} maxLength={120} placeholder="SN"/></label>

        <label className="min-w-0 space-y-1 text-[11px] font-medium text-[#202124] dark:text-slate-200 lg:col-span-3"><span className="block h-4">نقطة الوصول AP المرتبطة <span className="font-normal text-[#53677d] dark:text-slate-400">(اختياري)</span></span><ProjectDropdown searchable portalZIndex={10002} fieldStyle value={pppoeForm.stationParentApId} onChange={value=>setPppoeField("stationParentApId",value)} options={[{value:"",label:"بدون ربط الآن"},...pppoeEquipmentAps.map(item=>({value:String(item.id),label:item.name,hint:[item.vendor.toUpperCase(),item.management_ip].filter(Boolean).join(" · ")}))]} placeholder="اختر AP إن كانت معلومة"/></label>
        <p className="lg:col-span-3 rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-2 text-[10px] leading-5 text-sky-800 dark:border-sky-300/10 dark:bg-sky-500/[.06] dark:text-sky-200">{selectedStationPool?<>سيخصص النظام تلقائيًا أول IP متاح من {selectedStationPool.name} ({selectedStationPool.range_start} – {selectedStationPool.range_end}) ويحجزه للقطعة عند الحفظ.</>:"لن يُطلب إدخال IP يدويًا؛ اختر نطاق الإدارة بعد إعداده في تبويب القطع."}</p>
       </div>}
      </div>}
    </div>
   </section>
   <section className="space-y-2 rounded-[20px] border border-[#e4e4e7] bg-[#f7f8fa] p-3 dark:border-white/[.12] dark:bg-[#0d243b]" aria-label="عنوان وموقع الخط">
    <h3 className="flex items-center gap-2 text-xs font-semibold text-[#202124] dark:text-slate-100"><MapPin className="h-4 w-4 text-rose-500"/>العنوان والموقع <span className="text-[10px] font-normal text-[#5f6368] dark:text-slate-400">اختياري</span></h3>
    <div className="grid items-start gap-2 sm:grid-cols-2">
     <label className="min-w-0 space-y-1 text-xs font-medium text-[#202124] dark:text-slate-200 sm:col-span-2"><span className="block h-5 leading-5">عنوان موقع الخط</span><SubscriberAutocomplete compact endpoint={endpoint} field="address" value={pppoeForm.address} onChange={value=>setPppoeForm(form=>({...form,address:value,...(value!==form.address?{latitude:"",longitude:""}:{})}))} icon={MapPin} placeholder="اكتب أول حرفين لعرض العناوين المحفوظة" required={false}/></label>
     <div className="min-w-0 space-y-2 sm:col-span-2"><div><p className="text-xs font-medium text-[#202124] dark:text-slate-200">تحديد الموقع على الخريطة</p><p className="mt-1 text-[10px] leading-4 text-[#5f6368] dark:text-slate-400">انقر على الخريطة لاختيار نقطة، أو استخدم موقع الجهاز الحالي، ثم ثبّت الموقع.</p></div><ProjectLocationMap compact active={pppoeOpen&&!createdPppoe&&pppoeStep===3} latitude={pppoeForm.latitude} longitude={pppoeForm.longitude} disabled={pppoeBusy||Boolean(createdPppoe)} onChange={(latitude,longitude)=>setPppoeForm(form=>({...form,latitude,longitude}))}/></div>
    </div>
   </section>
   </section>
  </>}
 <div className="flex items-center justify-between gap-2 pt-0.5">
  <div className="flex gap-2"><ProjectButton type="button" variant="secondary" disabled={pppoeBusy} onClick={closePppoeDialog}>إلغاء</ProjectButton>{pppoeStep>1&&<ProjectButton type="button" variant="secondary" disabled={pppoeBusy} onClick={()=>{setPppoeError("");setPppoeStep(step=>step===3?2:1);}}>رجوع</ProjectButton>}</div>
  {pppoeStep<3?<div className="flex flex-col items-end gap-1"><ProjectButton type="button" disabled={pppoeBusy||pppoeLoading||pppoeUsernameCheckBusy} onClick={()=>void continuePppoeStep()}>{pppoeUsernameCheckBusy?"جارٍ التحقق من اسم المستخدم...":"التالي"}<ArrowLeft/></ProjectButton><span className="text-[10px] text-[#53677d] dark:text-slate-300">{pppoeStep===1?"اختر بروفايل الخدمة والسيرفر للمتابعة.":"أكمل بيانات الدخول؛ سيتحقق النظام من توفر اسم المستخدم قبل فتح خطوة الموقع والتركيب."}</span></div>:<ProjectButton type="submit" disabled={pppoeBusy||pppoeLoading||Boolean(pppoeUsernameWarning||pppoePasswordWarning)||!pppoePackages.length||!pppoeServers.length||!pppoeForm.serverId||!pppoeForm.packageVersionId||!validPppoeUsername||!pppoeForm.password}><Plus/>{pppoeBusy?"جارٍ إنشاء الخط...":"إنشاء وربط الخط"}</ProjectButton>}
 </div>
 </form>}
</ProjectDialog>
<FloatingNotice error={hotspotNoticeError} onDismiss={()=>setHotspotNoticeError("")}/>
<ProjectDialog open={hotspotOpen} title={createdHotspot?"تم إنشاء حساب الهوتسبوت":"إضافة حساب هوتسبوت فردي"} description={createdHotspot?"احفظ بيانات الدخول لإرسالها إلى المشترك.":"سيُربط الحساب تلقائيًا بملف المشترك المفتوح."} onClose={closeHotspotDialog} busy={hotspotBusy} maxWidth="max-w-4xl" hostingerStyle compact titleClassName="!text-[#202124] dark:!text-white" headerAccessory={<span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#e5e5e8] bg-[#f4f4f5] text-[#0758e9] dark:border-white/[.10] dark:bg-[#172b40] dark:text-blue-300"><Wifi className="h-5 w-5" strokeWidth={2}/></span>}>
 {createdHotspot?<div className="space-y-4"><div className="rounded-[20px] border border-[#e4e4e7] bg-white p-4 dark:border-white/[.12] dark:bg-[#0d243b]"><div className="flex items-center gap-2 text-sm font-semibold text-[#202124] dark:text-slate-100"><CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-300"/>أُنشئ الحساب وربط بالمشترك {detail?.first_name} {detail?.last_name}</div><p className="mt-1 text-xs text-[#5f6368] dark:text-slate-300">{createdHotspot.package_name||"باقة الهوتسبوت"}{createdHotspot.version_no?` · الإصدار ${createdHotspot.version_no}`:""}</p></div><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-[18px] border border-[#e4e4e7] bg-white p-4 dark:border-white/[.10] dark:bg-[#0d243b]"><p className="text-xs text-[#5f6368] dark:text-slate-400">اسم المستخدم</p><p dir="ltr" className="mt-2 break-all font-mono text-lg font-semibold text-[#202124] dark:text-white">{createdHotspot.username}</p></div>{createdHotspot.login_mode==="username_password"&&<div className="rounded-[18px] border border-[#e4e4e7] bg-white p-4 dark:border-white/[.10] dark:bg-[#0d243b]"><p className="text-xs text-[#5f6368] dark:text-slate-400">كلمة المرور</p><p dir="ltr" className="mt-2 break-all font-mono text-lg font-semibold text-[#202124] dark:text-white">{createdHotspot.password}</p></div>}</div><div className="flex flex-wrap justify-end gap-2"><ProjectButton variant="secondary" onClick={()=>void copyCreatedHotspot()}>{hotspotCopied?<Check/>:<Copy/>}{hotspotCopied?"تم النسخ":"نسخ بيانات الدخول"}</ProjectButton><ProjectButton onClick={closeHotspotDialog}><Check/>تم</ProjectButton></div></div>:<form id="subscriber-hotspot-form" onSubmit={createHotspot} className="space-y-2.5" onKeyDown={event=>{if(event.key!=="Enter"||event.nativeEvent.isComposing)return;if(event.target===hotspotUsernameRef.current){event.preventDefault();if(!hotspotForm.packageVersionId){setHotspotError("اختر باقة هوتسبوت أولًا.");event.currentTarget.querySelector<HTMLButtonElement>("[aria-haspopup=\"listbox\"]")?.focus();return;}hotspotPasswordRef.current?.focus();return;}if(event.target===hotspotPasswordRef.current){event.preventDefault();event.currentTarget.requestSubmit();}}}>
 {hotspotError&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-400/20 dark:bg-red-500/[.06] dark:text-red-200">{hotspotError}</div>}
 <div className="flex items-center gap-3 rounded-[18px] border border-[#e4e4e7] bg-white px-3 py-2 dark:border-white/[.12] dark:bg-[#0d243b]"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e6f4f1] text-[#008f78] dark:bg-emerald-500/10 dark:text-emerald-300"><UserRound className="h-4 w-4" strokeWidth={1.8}/></span><div className="min-w-0"><p className="text-[10px] text-[#5f6368] dark:text-slate-400">المشترك المرتبط</p><p className="truncate text-base font-semibold text-[#202124] dark:text-slate-100">{detail?.first_name} {detail?.last_name}</p>{detail?.phone&&<p dir="ltr" className="mt-0.5 text-right text-xs text-[#5f6368] dark:text-slate-300">{detail.phone}</p>}</div><span className="mr-auto rounded-full bg-[#f4f4f5] px-2.5 py-1 text-[10px] font-medium text-[#5f6368] dark:bg-white/[.07] dark:text-slate-300">مرتبط بملف المشترك</span></div>
 {hotspotLoading?<CollectionState loading>جارٍ تحميل الباقات والإعدادات...</CollectionState>:<>
 {!hotspotPackages.length?<CollectionState>لا توجد باقات هوتسبوت متاحة. أضف باقة مفعّلة أولًا.</CollectionState>:<>
 <section className="rounded-[18px] border border-[#e4e4e7] bg-white p-3 dark:border-white/[.10] dark:bg-[#0d243b]"><h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#202124] dark:text-slate-100"><Wifi className="h-[18px] w-[18px] text-[#0758e9] dark:text-blue-300" strokeWidth={2}/>بيانات الحساب</h3><div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3"><label className="min-w-0 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="mb-1 block h-5 leading-5">باقة الهوتسبوت</span><ProjectDropdown fieldStyle portalZIndex={10002} value={hotspotForm.packageVersionId} onChange={value=>{setHotspotField("packageVersionId",value);setHotspotError("");window.requestAnimationFrame(()=>hotspotUsernameRef.current?.focus());}} options={hotspotPackages.map(item=>({value:String(item.package_version_id),label:`${item.name} · v${item.version_no}`}))}/></label>
 <label className="min-w-0 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="mb-1 block h-5 leading-5">اسم المستخدم</span><ProjectInput ref={hotspotUsernameRef} required aria-label="اسم المستخدم" aria-invalid={Boolean(hotspotUsernameWarning)} aria-describedby={hotspotUsernameWarning?"hotspot-username-help hotspot-username-warning":"hotspot-username-help"} className={`!h-12 !border-[#dedee2] !bg-white !text-[13px] !font-medium !text-[#17386d] placeholder:!text-[11px] placeholder:!font-normal placeholder:!text-[#5f6368] focus:!border-[#8fb4da] focus:!ring-[#dceafa] dark:focus:!border-[#6f9bc6] dark:focus:!ring-[#6f9bc6]/20 dark:!border-white/[.13] dark:!bg-[#102136] dark:!text-white dark:placeholder:!text-slate-400 dark:focus:!bg-[#102136]} ${hotspotUsernameWarning?"!border-amber-500 focus:!border-amber-500 focus:!ring-amber-100 dark:!border-amber-400 dark:focus:!ring-amber-400/15":""}`} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={64} value={hotspotForm.username} onChange={event=>{const raw=event.target.value;const containsArabic=/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(raw);setHotspotUsernameWarning(containsArabic?"لا يمكن إدخال الأحرف العربية في اسم المستخدم؛ استخدم الأحرف اللاتينية والأرقام.":"");const username=raw.replace(/[^a-zA-Z0-9_.@-]/g,"").toLowerCase().slice(0,64);setHotspotField("username",username);setHotspotError("");}} placeholder="أدخل اسم المستخدم يدويًا"/><span id="hotspot-username-help" className="block text-[10px] font-normal text-[#5f6368] dark:text-slate-400">المسموح: أحرف لاتينية وأرقام و . _ @ -</span>{hotspotUsernameWarning&&<ProjectFieldNotice id="hotspot-username-warning">{hotspotUsernameWarning}</ProjectFieldNotice>}</label>
 <label className="min-w-0 text-xs font-medium text-[#202124] dark:text-slate-200"><span className="mb-1 block h-5 whitespace-nowrap leading-5">كلمة المرور <span className="font-normal text-[#5f6368] dark:text-slate-400">(اختيارية)</span></span><ProjectInput ref={hotspotPasswordRef} aria-label="كلمة المرور (اختيارية)" aria-invalid={Boolean(hotspotPasswordWarning)} aria-describedby={hotspotPasswordWarning?"hotspot-password-help hotspot-password-warning":"hotspot-password-help"} className={`!h-12 !border-[#dedee2] !bg-white !text-[13px] !font-medium !text-[#17386d] placeholder:!text-[11px] placeholder:!font-normal placeholder:!text-[#5f6368] focus:!border-[#8fb4da] focus:!ring-[#dceafa] dark:focus:!border-[#6f9bc6] dark:focus:!ring-[#6f9bc6]/20 dark:!border-white/[.13] dark:!bg-[#102136] dark:!text-white dark:placeholder:!text-slate-400 dark:focus:!bg-[#102136] ${hotspotPasswordWarning?"!border-amber-500 focus:!border-amber-500 focus:!ring-amber-100 dark:!border-amber-400 dark:focus:!ring-amber-400/15":""}`} dir="ltr" type="password" autoComplete="new-password" maxLength={30} value={hotspotForm.password} onChange={event=>{const raw=event.target.value;const containsArabic=/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(raw);setHotspotPasswordWarning(containsArabic?"لا يمكن إدخال الأحرف العربية في كلمة المرور؛ استخدم أحرفًا غير عربية.":"");const value=Array.from(raw.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/gu,"")).slice(0,15).join("");setHotspotField("password",value);setHotspotError("");}} placeholder="أدخلها إذا كان الحساب يتطلبها"/><span id="hotspot-password-help" className="block text-[10px] font-normal text-[#5f6368] dark:text-slate-400">حتى 15 محرفًا؛ اتركها فارغة للدخول باسم المستخدم فقط.</span>{hotspotPasswordWarning&&<ProjectFieldNotice id="hotspot-password-warning">{hotspotPasswordWarning}</ProjectFieldNotice>}</label>
 </div></section>
 <div className="grid gap-2 sm:grid-cols-2"><label className="flex min-h-10 items-center gap-2 rounded-[16px] border border-[#e4e4e7] bg-white px-3 text-xs font-medium text-[#202124] dark:border-white/[.10] dark:bg-[#0d243b] dark:text-slate-200"><ProjectCheckbox checked={hotspotForm.isGift} onChange={event=>setHotspotField("isGift",event.target.checked)}/>احتساب الحساب كهدية</label><label className="flex min-h-10 items-center gap-2 rounded-[16px] border border-[#e4e4e7] bg-white px-3 text-xs font-medium text-[#202124] dark:border-white/[.10] dark:bg-[#0d243b] dark:text-slate-200"><ProjectCheckbox checked={hotspotForm.bindFirstMac} onChange={event=>setHotspotField("bindFirstMac",event.target.checked)}/>ربط الحساب بأول MAC يتصل</label></div>
 {selectedHotspotPackage&&<section className="rounded-[18px] border border-[#e4e4e7] bg-white px-3 py-2.5 dark:border-white/[.12] dark:bg-[#0d243b]"><h3 className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-[#202124] dark:text-slate-100"><Wifi className="h-[18px] w-[18px] text-[#0758e9] dark:text-blue-300" strokeWidth={2}/>ملخص الباقة</h3><div className="grid gap-x-4 gap-y-1 text-[11px] text-[#202124] dark:text-slate-300 sm:grid-cols-2 lg:grid-cols-4"><p>التنزيل: {(Number(selectedHotspotPackage.download_bps)/1e6).toLocaleString("ar")} Mbps</p><p>الرفع: {(Number(selectedHotspotPackage.upload_bps)/1e6).toLocaleString("ar")} Mbps</p><p>المدة: {selectedHotspotPackage.duration_value} {selectedHotspotPackage.duration_unit_name||selectedHotspotPackage.duration_unit_code}</p><p>الجلسات المتزامنة: {selectedHotspotPackage.simultaneous_sessions}</p></div></section>}
 <div className="flex justify-end gap-2 pt-0.5"><ProjectButton type="button" variant="secondary" disabled={hotspotBusy} onClick={closeHotspotDialog}>إلغاء</ProjectButton><ProjectButton type="submit" disabled={hotspotBusy||hotspotLoading||Boolean(hotspotUsernameWarning||hotspotPasswordWarning)||!hotspotPackages.length||!hotspotForm.packageVersionId||!/^[a-z0-9_.@-]{1,64}$/.test(hotspotForm.username.trim())}><Plus/>{hotspotBusy?"جارٍ إنشاء الحساب...":"إنشاء وربط الحساب"}</ProjectButton></div>
 </>}
 </>}
 </form>}
 </ProjectDialog>
{detailId?(detailLoading?<CollectionState loading>جارٍ تحميل ملف المشترك وخطوطه...</CollectionState>:detailError?<CollectionState>{detailError}<div className="mt-3"><ProjectButton variant="secondary" onClick={onBackToSubscribers}><ArrowLeft/>العودة للقائمة</ProjectButton></div></CollectionState>:detail?<section className="space-y-4">
 
 <div className="flex flex-wrap items-center justify-end gap-2">{Number(detail.identity_verified)===1&&<ProjectButton type="button" variant="secondary" onClick={()=>void openIdentityPhotos()}><Images/>عرض صور الهوية</ProjectButton>}<ProjectButton variant="secondary" onClick={onBackToSubscribers}><ArrowLeft/>العودة للقائمة</ProjectButton></div>
 <article className="overflow-hidden rounded-2xl border border-[#c5d7e9] bg-gradient-to-br from-white via-[#f8fbff] to-[#eef5fc] p-4 shadow-[0_5px_18px_rgba(58,84,112,.07)] dark:border-white/[.12] dark:from-[#142b43] dark:via-[#10263d] dark:to-[#0d2238]">
  <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><ProjectCardIcon icon={UserRound}/><div className="min-w-0"><h2 className="break-words text-sm font-bold text-[#17386d] dark:text-slate-100">{detail.first_name} {detail.last_name}</h2><p className="mt-1 text-[10px] text-slate-500">ملف المشترك #{detail.id}</p></div></div><div className="flex flex-wrap items-center gap-2">{statusPill(detail)}<IdentityVerificationBadge verified={detail.identity_verified} onClick={Number(detail.identity_verified)!==1&&canVerifyIdentity&&identityAvailableOnDevice===true?startIdentityVerification:undefined}/>{Number(detail.identity_verified)===1&&cardTemplateApproved&&<ProjectButton variant="secondary" onClick={()=>setPrintCardOpen(true)}><CreditCard/>طباعة البطاقة</ProjectButton>}</div></div>
  {Number(detail.identity_verified)!==1&&<div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3 dark:border-amber-300/15 dark:bg-amber-500/[.06]"><div className="flex min-w-0 items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"/><div><p className="text-xs font-semibold text-amber-800 dark:text-amber-200">هذا الحساب غير موثق</p><p className="mt-1 text-[10px] leading-5 text-amber-800/80 dark:text-amber-100/70">وثّق بيانات المشترك بقراءة باركود الهوية من القارئ المتصل.</p></div></div><ProjectButton disabled={!canVerifyIdentity||identityAvailableOnDevice!==true||busy} onClick={startIdentityVerification}><ScanLine/>توثيق الحساب بالهوية</ProjectButton>{identityAvailableOnDevice===false&&<p className="w-full text-[10px] text-amber-800 dark:text-amber-200">التوثيق بالهوية متاح من متصفح اللابتوب فقط.</p>}{!canVerifyIdentity&&<p className="w-full text-[10px] text-amber-800 dark:text-amber-200">لا تملك صلاحية تعديل ملفات المشتركين.</p>}</div>}
  {Number(detail.identity_verified)===1&&<p className="mt-3 flex items-center gap-2 border-t border-blue-100 pt-3 text-[10px] text-blue-700 dark:border-white/10 dark:text-blue-200"><BadgeCheck className="h-4 w-4"/>تم التحقق من بيانات الهوية لهذا الحساب.</p>}
 </article>
 <div className={`relative isolate grid w-full max-w-[760px] ${canViewActivity?"grid-cols-4":"grid-cols-3"} overflow-hidden rounded-[16px] border border-[#c5d7e9] bg-[#e8f0f8] p-1 shadow-inner dark:border-white/[.12] dark:bg-[#071b2f]`} role="tablist" aria-label="أقسام ملف المشترك">
  <span aria-hidden="true" style={{width:canViewActivity?"calc(25% - 3px)":"calc(33.333% - 3px)"}} className={`pointer-events-none absolute inset-y-1 right-1 z-0 rounded-[12px] bg-gradient-to-br from-[#0758e9] to-[#2879f5] shadow-[0_5px_14px_rgba(7,88,233,.28)] dark:from-[#203653] dark:to-[#263e5d] dark:shadow-none dark:ring-1 dark:ring-inset dark:ring-[#476589] transition-transform duration-[420ms] ease-[cubic-bezier(.22,.8,.25,1)] motion-reduce:transition-none ${detailTab==="profile"?"translate-x-0":detailTab==="lines"?"-translate-x-full":detailTab==="finance"?"-translate-x-[200%]":"-translate-x-[300%]"}`}/>
  {detailTabs.map(({tab,Icon,label})=><button key={tab} type="button" role="tab" aria-selected={detailTab===tab} onClick={()=>{setDetailTab(tab);}} className={`relative z-10 flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-[12px] px-1.5 text-[10px] font-semibold transition-colors duration-[420ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90 motion-reduce:transition-none sm:gap-2 sm:px-3 sm:text-xs ${detailTab===tab?"text-white dark:text-[#dce6f4]":"text-slate-600 hover:text-[#0758e9] dark:text-slate-300 dark:hover:text-white"}`}><Icon className={`h-4 w-4 shrink-0 transition-colors duration-[420ms] motion-reduce:transition-none ${detailTab===tab?"text-white dark:text-[#dce6f4]":"text-blue-600"}`}/><span className="truncate">{label}</span>{tab==="lines"&&<span className={`rounded-full px-1.5 py-0.5 text-[9px] transition-colors duration-[420ms] motion-reduce:transition-none ${detailTab===tab?"bg-white/20 text-white":"bg-white/80 text-blue-700 dark:bg-white/[.08] dark:text-blue-200"}`}>{detailLines.length.toLocaleString("ar")}</span>}</button>)}
</div>
 {detailTab==="profile"?<div className="space-y-3 ui-state-enter"><h3 className="flex items-center gap-2 px-1 text-xs font-bold text-[#17386d] dark:text-slate-100"><ProjectCardIcon icon={FileText}/>بيانات الملف</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
 {[{label:"رقم الهاتف",value:detail.phone||"—",icon:Phone,tone:"text-emerald-600"},{label:"العنوان",value:detail.address||"—",icon:MapPin,tone:"text-rose-500"},{label:"التصنيف",value:detail.categories||"بلا تصنيف",icon:Tags,tone:"text-violet-600"},{label:"كود الدفع",value:detail.payment_code||"—",icon:CreditCard,tone:"text-amber-600"},{label:"المدير المسؤول",value:detail.manager_name||"—",icon:Users,tone:"text-cyan-600"},{label:"تاريخ إضافة الملف",value:detailDate(detail.created_at),icon:CalendarDays,tone:"text-blue-600"}].map(field=><div key={field.label} className="rounded-xl border border-[#b8cce0] bg-[#f3f8fd] p-3 shadow-[0_3px_10px_rgba(55,85,115,.06)] transition-colors hover:border-[#8fb5dc] dark:border-white/[.12] dark:bg-[#142b43] dark:hover:border-white/[.20]"><div className="flex items-center gap-2 text-[10px] text-slate-500"><span className="grid h-8 w-8 place-items-center rounded-[10px] bg-white shadow-sm dark:bg-white/[.06]"><field.icon className={`h-4 w-4 ${field.tone}`}/></span>{field.label}</div><div className="mt-2 break-words text-xs font-bold text-[#19395e] dark:text-slate-100">{field.value}</div></div>)}</div>{detail.notes&&<div className="mt-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3 dark:border-blue-300/10 dark:bg-blue-500/[.06]"><div className="flex items-center gap-2 text-[10px] text-slate-500"><FileText className="h-4 w-4 text-blue-600"/>ملاحظات</div><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5">{detail.notes}</p></div>}</div>
 :detailTab==="lines"?<div className="space-y-3 ui-state-enter">
 {(onAddHotspot||canAddPppoe)&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c5d7e9] bg-[#f5f9fd] p-3 dark:border-white/[.12] dark:bg-white/[.035]"><div className="min-w-0"><h3 className="text-xs font-bold text-[#17386d] dark:text-slate-100">إضافة خط أو حساب للمشترك</h3><p className="mt-1 text-[10px] text-slate-500 dark:text-slate-300">ستُربط الخدمة تلقائيًا بملف هذا المشترك.</p></div><div className="flex flex-wrap gap-2">{canAddPppoe&&<ProjectButton onClick={()=>void openPppoeDialog()}><Radio/>إضافة خط PPPoE</ProjectButton>}{onAddHotspot&&<ProjectButton variant="secondary" onClick={()=>void openHotspotDialog()}><Wifi/>إضافة حساب هوتسبوت</ProjectButton>}</div></div>}
 <div className="grid gap-2 rounded-2xl border border-[#d8e2ec] bg-white p-3 dark:border-white/[.10] dark:bg-[#102136] sm:grid-cols-[minmax(0,1fr)_180px_180px]"><label className="relative min-w-0"><Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71859a]"/><ProjectInput aria-label="ابحث في خطوط المشترك" value={lineSearch} onChange={event=>setLineSearch(event.target.value)} className="!h-10 !pr-9 !text-xs !text-[#17386d] dark:!text-white" placeholder="ابحث بالاسم أو المستخدم أو العنوان"/></label><ProjectDropdown compact value={lineTypeFilter} onChange={value=>setLineTypeFilter(value as typeof lineTypeFilter)} options={[{value:"all",label:"كل أنواع الخطوط"},{value:"pppoe",label:"PPPoE"},{value:"hotspot",label:"Hotspot"}]} placeholder="نوع الخط"/><ProjectDropdown compact value={lineStatusFilter} onChange={value=>setLineStatusFilter(value as typeof lineStatusFilter)} options={[{value:"all",label:"كل الحالات"},{value:"active",label:"نشط"},{value:"pending",label:"بانتظار التفعيل"},{value:"ended",label:"منتهي"},{value:"disabled",label:"موقوف إداريًا"}]} placeholder="حالة الخط"/>{(lineSearch||lineTypeFilter!=="all"||lineStatusFilter!=="all")&&<div className="flex items-center justify-between gap-2 text-[10px] font-medium text-slate-600 dark:text-slate-300 sm:col-span-3"><span>المعروض {filteredDetailLines.length.toLocaleString("ar")} من {detailLines.length.toLocaleString("ar")} خط</span><button type="button" onClick={()=>{setLineSearch("");setLineTypeFilter("all");setLineStatusFilter("all");}} className="rounded-lg px-2 py-1 text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-white/[.06]">مسح البحث والفلاتر</button></div>}</div>
 {filteredDetailLines.length?<div className="grid items-start gap-3 xl:grid-cols-2">{filteredDetailLines.map(line=><article key={`${line.kind}-${line.id}`} className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-[#a9c2da] bg-white shadow-[0_6px_18px_rgba(58,84,112,.08)] dark:border-white/[.14] dark:bg-[#10263d] dark:shadow-none">
  <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#ccdae8] bg-[#f1f7fd] px-4 py-3 dark:border-white/[.10] dark:bg-white/[.035]"><div className="flex min-w-0 items-center gap-2.5"><ProjectCardIcon icon={line.kind==="pppoe"?Radio:Wifi}/><div className="min-w-0"><h3 className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#17386d] dark:text-slate-100">{line.kind==="pppoe"?"PPPoE":"Hotspot"} · {line.line_name||line.service_name||"خدمة مفعّلة"}{line.speed_boost_expires_at&&Date.parse(line.speed_boost_expires_at)>Date.now()&&<span title={`تنزيل ${Number(line.speed_boost_download_bps||0)/1_000_000} Mbps · رفع ${Number(line.speed_boost_upload_bps||0)/1_000_000} Mbps · حتى ${detailDate(line.speed_boost_expires_at)}`} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-400/10 dark:text-amber-200"><Zap className="h-3 w-3"/>سرعة مؤقتة</span>}</h3><p dir="ltr" className="mt-1 break-all text-[11px] text-slate-500 dark:text-[#dce6f4] dark:font-medium">{line.username}</p>{line.kind==="pppoe"&&Boolean(line.incomplete_fields?.length)&&<p className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-300"><ShieldAlert className="h-3.5 w-3.5"/>بيانات غير مكتملة: {line.incomplete_fields?.map(field=>field==="phone"?"الهاتف":field==="address"?"عنوان الخط":"نوع التوصيل").join("، ")}</p>}{line.documentation_missing&&<p className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-rose-700 dark:text-rose-300"><ShieldAlert className="h-3.5 w-3.5"/>التوثيق غير مكتمل</p>}</div></div>
  <LineAvailability line={line} accountSuspended={detail?.status==="suspended"}/>
</header>
  {line.kind==="pppoe"&&(line.service_type_name||line.connection_method_name||line.address||line.latitude!=null||line.distribution_box_serial||line.station_ip_address)&&<div className="grid gap-2 border-b border-slate-200/80 bg-[#fbfdff] px-4 py-3 text-[10px] dark:border-white/[.08] dark:bg-white/[.015] sm:grid-cols-2"><div className="flex min-w-0 items-start gap-2"><Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600"/><span className="min-w-0 break-words"><strong className="text-slate-600 dark:text-[#aabbd1] dark:font-medium">نوع وطريقة الاتصال: </strong>{[line.service_type_name,line.connection_method_code==="distribution_box"?"خط شارع":line.connection_method_code==="station"?"Station":line.connection_method_name].filter(Boolean).join(" · ")||"—"}</span></div><div className="flex min-w-0 items-start gap-2"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500"/><span className="min-w-0 break-words"><strong className="text-slate-600 dark:text-[#aabbd1] dark:font-medium">موقع الخط: </strong>{line.address||"—"}{line.latitude!=null&&line.longitude!=null&&<span dir="ltr" className="mr-1 text-slate-500 dark:text-slate-400">({line.latitude}, {line.longitude})</span>}</span></div>{line.distribution_box_serial&&<div className="min-w-0 break-words sm:col-span-2"><strong className="text-slate-600 dark:text-[#aabbd1] dark:font-medium">علبة الشارع · SN: </strong><bdi dir="ltr">{line.distribution_box_serial}</bdi>{line.distribution_box_description&&<span className="mr-2 text-slate-500 dark:text-slate-400">{line.distribution_box_description}</span>}</div>}{(line.station_device_name||line.station_vendor||line.station_ip_address)&&<div className="min-w-0 break-words sm:col-span-2"><strong className="text-slate-600 dark:text-slate-300">القطعة: </strong>{line.station_device_name|| (line.station_vendor==="ubnt"?"UBNT":line.station_vendor==="mimosa"?"Mimosa":line.station_vendor==="mikrotik"?"MikroTik":"أخرى")}<span className="mx-2 text-slate-400">·</span><strong className="text-slate-600 dark:text-slate-300">IP: </strong><bdi dir="ltr">{line.station_ip_address||"—"}</bdi></div>}</div>}
  <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3"><div className="rounded-xl bg-blue-50/70 p-2.5 dark:bg-white/[.045]"><div className="text-[10px] text-slate-500 dark:text-slate-300">السحب الصادر</div><div className="mt-1 text-xs font-bold dark:font-medium dark:text-[#dce6f4]">{bytesLabel(line.upload_bytes)}</div></div><div className="rounded-xl bg-cyan-50/70 p-2.5 dark:bg-white/[.045]"><div className="text-[10px] text-slate-500 dark:text-slate-300">السحب الوارد</div><div className="mt-1 text-xs font-bold dark:font-medium dark:text-[#dce6f4]">{bytesLabel(line.download_bytes)}</div></div><div className="rounded-xl bg-violet-50/70 p-2.5 dark:bg-white/[.045]"><div className="text-[10px] text-slate-500 dark:text-slate-300">الجلسات الحالية</div><div className="mt-1 text-xs font-bold dark:font-medium dark:text-[#dce6f4]">{Number(line.live_sessions).toLocaleString("ar")}</div></div></div>
  {line.kind==="pppoe"&&line.quota_allowance_bytes!=null&&<div className="space-y-1.5 border-t border-slate-200/80 px-3 py-2.5 dark:border-white/[.08]"><div className="flex flex-wrap items-center justify-between gap-2 text-[10px]"><span className="text-slate-500 dark:text-slate-300">استهلاك الباقة</span><strong>{bytesLabel(line.used_bytes||0)} من {bytesLabel(line.quota_allowance_bytes)}</strong></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/[.08]"><span className="block h-full rounded-full bg-blue-600 transition-[width] duration-300 dark:bg-blue-400" style={{width:`${Math.min(100,Math.round(Number(line.used_bytes||0)/Math.max(1,Number(line.quota_allowance_bytes))*100))}%`}}/></div></div>}
  {line.kind==="pppoe"&&<div className="space-y-3 border-t border-slate-200/80 px-3 py-3 dark:border-white/[.08]">{line.expires_at&&<ProjectInfoCard tone="info" className="flex items-start gap-3 p-3"><ProjectCardIcon icon={CalendarDays} tone="info"/><div className="min-w-0"><p className="text-[10px] font-semibold text-slate-600 dark:text-[#aabbd1] dark:font-medium">موعد انتهاء الاشتراك</p><p className="mt-1 text-base font-bold leading-6 text-[#17386d] dark:text-[#dce6f4] dark:font-semibold"><bdi>{detailDate(line.expires_at,line.service_timezone)}</bdi></p>{expiryRemaining(line.expires_at)&&<span className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold ${expiryRemaining(line.expires_at)!.className}`}>{expiryRemaining(line.expires_at)!.label}</span>}<p className="mt-1 text-[10px] text-slate-600 dark:text-slate-300">توقيت الشبكة: <bdi dir="ltr">{line.service_timezone||"Asia/Damascus"}</bdi></p>{line.grace_expires_at&&<p className="mt-1 text-[10px] font-medium text-amber-700 dark:text-amber-200">تنتهي مهلة السماح: <bdi>{detailDate(line.grace_expires_at,line.service_timezone)}</bdi></p>}</div></ProjectInfoCard>}
  {line.lifecycle==="pending"&&line.status==="enabled"&&line.starts_at==="first_connection"&&<p className="text-[10px] text-amber-700 dark:text-amber-200">تبدأ الصلاحية عند تسجيل أول اتصال ناجح.</p>}
  {line.kind==="pppoe"&&(line.simultaneous_sessions_override!=null||line.profile_sessions!=null)&&<p className="text-xs">الاتصالات المتزامنة · {line.simultaneous_sessions_override??line.profile_sessions} · {line.simultaneous_sessions_override!=null?"حد مخصص":"حسب البروفايل"}</p>}
  {line.kind==="pppoe"&&line.last_radius_auth!==undefined&&(()=>{
   const auth=line.last_radius_auth, accounting=line.last_radius_accounting;
   const authLabel=auth?.reply==="Access-Accept"?"قُبل الدخول":auth?.reply==="Access-Reject"?"رُفض الدخول":auth?"نتيجة غير حاسمة":"لا توجد محاولة مسجلة";
   const accountingLabel=accounting?.status==="live"?"جلسة نشطة حسب المحاسبة":accounting?.status==="closed"?"انتهت آخر جلسة":accounting?"تحديث المحاسبة متأخر":"لا توجد جلسة مسجلة";
   return <div className="space-y-2 border-t border-slate-200/80 p-3 dark:border-white/[.08]">
    <h3 className="text-sm font-semibold">تشخيص الخط</h3>
    <div className="grid gap-2 sm:grid-cols-2">
     <ProjectInfoCard tone={auth?.reply==="Access-Reject"?"warning":"info"} className="space-y-1 p-3">
      <h4 className="text-xs font-semibold">آخر محاولة دخول إلى RADIUS</h4>
      <p className="text-xs">{authLabel}{auth?.at&&<> · {detailDate(auth.at,line.service_timezone)}</>}</p>
      {auth?.reply==="Access-Reject"&&<p className="text-xs">لم يسجّل RADIUS سبب الرفض في هذا السجل.</p>}
     </ProjectInfoCard>
     <ProjectInfoCard tone={accounting?.status==="stale"?"warning":"info"} className="space-y-1 p-3">
      <h4 className="text-xs font-semibold">آخر سجل محاسبة</h4>
      <p className="text-xs">{accountingLabel}{accounting?.at&&<> · {detailDate(accounting.at,line.service_timezone)}</>}</p>
      {accounting&&<p className="text-xs">سيرفر الجلسة <bdi>{accounting.nasName||accounting.nasIp||"غير مسجل"}</bdi> · عنوان IP المسجّل <bdi>{accounting.ip||"غير مسجل"}</bdi></p>}
      {accounting?.status==="closed"&&accounting.terminateCause&&<p className="text-xs">سبب إنهاء الجلسة <bdi>{accounting.terminateCause}</bdi></p>}
     </ProjectInfoCard>
    </div>
   </div>;
  })()}
  {line.kind==="pppoe"&&<div className="flex justify-start"><div className="w-full max-w-[230px]"><ProjectDropdown value="" onChange={value=>dispatchPppoeDetailAction(line,value)} options={subscriberPppoeActions(line)} bareOptionIcons menuHeader={<div className="min-w-0"><p className="break-words text-sm font-bold text-[#17386d] dark:text-white">{[detail.first_name,detail.last_name].filter(Boolean).join(" ")}</p><p className="mt-1 break-words text-xs font-medium text-slate-500 dark:text-slate-300">{line.line_name||line.username}</p></div>} placeholder={pppoeLineBusyId===line.id?"جارٍ…":"إجراءات"} compact icon={MoreHorizontal} nowrapLabel triggerClassName="!h-9 !min-h-9 !rounded-full !border-[#c6d9eb] !bg-[#f0f6fc] !px-2.5 !text-[#285b87] shadow-sm hover:!border-[#96b5d3] hover:!bg-[#e6f1fb] focus-visible:!ring-2 focus-visible:!ring-[#8fb4da] dark:!border-white/[.12] dark:!bg-[#142b42] dark:!text-sky-200 dark:hover:!bg-white/[.08]" disabled={pppoeLineBusyId===line.id||selectedLineSelections.length>=2}/></div></div>}</div>}
  {Number(line.live_sessions)>0&&<div className="grid gap-2 border-t border-slate-200/80 px-4 py-3 text-[10px] dark:border-white/[.08] sm:grid-cols-2"><div className="flex items-center gap-2"><Activity className="h-4 w-4 text-emerald-600"/>آخر تحديث: {detailDate(line.last_seen)}</div><div className="flex items-center gap-2"><Router className="h-4 w-4 text-blue-600"/>NAS: <span dir="ltr">{line.nas_ip||"—"}</span></div><div className="flex items-center gap-2"><Radio className="h-4 w-4 text-violet-600"/>IP الجلسة: <span dir="ltr">{line.framed_ip||"—"}</span></div><div className="flex items-center gap-2"><Wifi className="h-4 w-4 text-cyan-600"/>MAC: <span dir="ltr">{line.calling_station||"—"}</span></div></div>}</article>)}</div>:<CollectionState>{detailLines.length?"لا توجد خطوط تطابق البحث والفلاتر المحددة.":"لا توجد خطوط خدمة مرتبطة بهذا المشترك."}</CollectionState>}
 </div>:detailTab==="finance"?<div className="ui-state-enter"><ProjectInfoCard tone="pending" className="flex items-start gap-3 p-4"><ProjectCardIcon icon={CreditCard} tone="pending"/><div><h3 className="text-sm font-semibold text-[#17386d] dark:!text-[#dce6f4] dark:font-medium">السجل المالي للمشترك</h3><p className="mt-1 text-xs leading-5 text-slate-600 dark:!text-[#aabbd1] dark:font-normal">سيظهر هنا سجل الاشتراكات والفواتير والتحصيلات عند تفعيل دورة الحسابات المالية في المشروع.</p></div></ProjectInfoCard></div>:<section className="ui-state-enter space-y-3" aria-label="سجل النشاط والتوثيق"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="flex items-center gap-2 text-sm font-bold text-[#17386d] dark:!text-[#dce6f4] dark:font-medium"><Activity className="h-4 w-4 text-blue-600 dark:text-blue-300"/>سجل النشاط والاتصال</h3><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-[#aabbd1]">تعديلات المشترك والخطوط ومحاولات RADIUS وجلسات الاتصال والفصل.</p></div><span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-800 dark:border-blue-300/15 dark:bg-blue-400/[.08] dark:text-blue-200">{auditEntries.length.toLocaleString("ar")} حدث</span></div><div className="flex flex-wrap items-center gap-2">
 <ProjectButton variant="secondary" aria-expanded={activityFiltersOpen} aria-controls="subscriber-activity-filters" onClick={()=>setActivityFiltersOpen(open=>!open)}>تصفية <ChevronDown className="h-4 w-4"/></ProjectButton>
 {activityKind!=="all"&&<ProjectButton variant="ghost" disabled={activityPageBusy} onClick={()=>setActivityKind("all")}>مسح التصفية</ProjectButton>}
 </div>
 {activityFiltersOpen&&<div id="subscriber-activity-filters"><SubscriberFilterGroup icon={Activity} title="نوع العملية" tone="category"><SubscriberFilterChoices value={activityKind} onChange={value=>{if(!activityPageBusy)setActivityKind(value);}} items={[
 {value:"all",label:"كل العمليات",icon:Activity,accent:"text-blue-500"},
 {value:"log",label:"إجراءات الإدارة",icon:FileText,accent:"text-violet-500"},
 {value:"connect",label:"بدء الاتصال",icon:Wifi,accent:"text-emerald-600"},
 {value:"disconnect",label:"انتهاء الاتصال أو توقف تحديثه",icon:WifiOff,accent:"text-amber-600"},
 {value:"auth-ok",label:"نجاح المصادقة",icon:CheckCircle2,accent:"text-emerald-600"},
 {value:"auth-fail",label:"رفض المصادقة",icon:CircleX,accent:"text-rose-600"}
 ]}/></SubscriberFilterGroup></div>}{activityFilterLoading?<CollectionState loading>جارٍ تحميل الأحداث…</CollectionState>:activityFilterError?<CollectionState>{activityFilterError}</CollectionState>:visibleAuditEntries.length?<div className="space-y-2">{visibleAuditEntries.map(entry=>{const Icon=entry.kind==="connect"||entry.kind==="auth-ok"?CheckCircle2:entry.kind==="disconnect"||entry.kind==="auth-fail"?WifiOff:entry.kind==="log"?FileText:Activity;const tone=entry.kind==="auth-fail"||entry.row?.failure_code?"danger":entry.kind==="connect"||entry.kind==="auth-ok"?"success":entry.kind==="disconnect"?"warning":"info";
 return <article key={entry.id} dir="rtl" className="rl-surface rounded-[20px] bg-white dark:bg-[#0d243b]">
  <button type="button" onClick={()=>setSelectedActivityId(entry.id)} className="grid w-full grid-cols-2 items-center gap-3 rounded-[20px] p-3 text-right hover:bg-slate-50 focus-visible:outline focus-visible:outline-blue-500 dark:hover:bg-white/5 sm:grid-cols-3 sm:p-4 xl:grid-cols-5">
   <div className="min-w-0"><p className="text-[9px] font-medium text-slate-500 dark:text-slate-400">الخط / اسم المستخدم</p><bdi className="mt-1 block break-all text-xs font-medium text-slate-700 dark:text-slate-200">{entry.username||"—"}</bdi></div>
   <div className="min-w-0"><p className="text-[9px] font-medium text-slate-500 dark:text-slate-400">الإجراء</p><p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#17386d] dark:text-slate-100"><ProjectCardIcon icon={Icon} tone={tone}/>{entry.title}</p></div>
   <div className="min-w-0"><p className="text-[9px] font-medium text-slate-500 dark:text-slate-400">تم بواسطة</p><p className="mt-1 break-words text-xs text-slate-700 dark:text-slate-200">{entry.actor||"—"}</p></div>
   <div className="min-w-0"><p className="text-[9px] font-medium text-slate-500 dark:text-slate-400">وقت العملية</p><time className="mt-1 block text-[11px] text-slate-600 dark:text-slate-300">{detailDate(entry.at)}</time></div>
   <div className="min-w-0"><p className="text-[9px] font-medium text-slate-500 dark:text-slate-400">العنصر</p><p className="mt-1 break-words text-xs text-slate-700 dark:text-slate-200">{entry.row?.target_type?<bdi>{entry.row.target_type} #{entry.row.target_id??"—"}</bdi>:"—"}</p></div>
  </button>
 </article>})}</div>:<CollectionState>{activityKind==="all"?"لا توجد أحداث مسجلة لهذا المشترك حتى الآن.":"لا توجد أحداث مطابقة للتصفية."}</CollectionState>}{activityHasMore&&<div className="flex justify-center"><ProjectButton variant="secondary" disabled={activityPageBusy} onClick={()=>void loadOlderSubscriberActivity()}>{activityPageBusy?"جارٍ تحميل الأحداث…":"تحميل أحداث أقدم"}<ChevronDown className="h-4 w-4"/></ProjectButton></div>}</section>}
 <ProjectDialog open={detailTab==="activity"&&Boolean(selectedActivity)} title={selectedActivity?.title||"تفاصيل العملية"} onClose={()=>setSelectedActivityId(null)}>
 {selectedActivity&&<dl className="grid gap-3 text-sm sm:grid-cols-2">
 {[
 ["وقت العملية",detailDate(selectedActivity.at)],
 ["تم بواسطة",selectedActivity.actor],
 ["الخط / اسم المستخدم",selectedActivity.username],
 ["قبل العملية",auditDataSummary(selectedActivity.row?.before_data)],
 ["بعد العملية",auditDataSummary(selectedActivity.row?.after_data)],
 ["التفاصيل",selectedActivity.row?null:selectedActivity.description],
 ["رمز الخطأ",selectedActivity.row?.failure_code],
 ].map(([label,value])=>value?<div key={label} className="rounded-xl border border-slate-200 p-3 dark:border-white/10"><dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 break-words"><bdi>{value}</bdi></dd></div>:null)}
 </dl>}
 </ProjectDialog>
 <ProjectDialog open={identityVerifyOpen} title="توثيق حساب المشترك" description="اقرأ باركود الهوية ثم التقط وجهيها اختياريًا لحفظهما مع الملف." onClose={()=>{if(!busy&&!identityCaptureDialogOpen)setIdentityVerifyOpen(false);}} busy={busy||identityCaptureDialogOpen} maxWidth="max-w-4xl" footer={<><ProjectButton variant="secondary" disabled={busy||identityCaptureDialogOpen} onClick={()=>setIdentityVerifyOpen(false)}><X/>إلغاء</ProjectButton><ProjectButton disabled={busy||identityCaptureDialogOpen||identityVerifyDocument?.captureMethod!=="qr"||!identityVerifyDocument?.nationalNumber.trim()||!identityVerifyNames.firstName.trim()||!identityVerifyNames.lastName.trim()} onClick={()=>void saveIdentityVerification()}><BadgeCheck/>حفظ التوثيق</ProjectButton></>}>{identityVerifyError&&<p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{identityVerifyError}</p>}<SubscriberIdentityImport currentValues={{}} onApply={values=>setIdentityVerifyNames(current=>({...current,...values}))} onNameChange={(field,value)=>setIdentityVerifyNames(current=>({...current,[field]:value}))} onIdentityDocumentChange={setIdentityVerifyDocument} onIdentityImagesChange={setIdentityVerifyImages} onBackToList={()=>setIdentityVerifyOpen(false)} onCaptureDialogChange={setIdentityCaptureDialogOpen}/></ProjectDialog>
 <ProjectDialog open={identityPhotosOpen} title="صور هوية المشترك" description="الصور المحفوظة عند إضافة ملف المشترك." onClose={closeIdentityPhotos} maxWidth="max-w-4xl" footer={<ProjectButton variant="secondary" onClick={closeIdentityPhotos}><X/>إغلاق</ProjectButton>}>{(Number(detail.identity_front_image)||Number(detail.identity_back_image))===0?<div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-white/[.03]">لم تُحفظ صور وجهي الهوية لهذا المشترك.</div>:<div className="grid gap-4 sm:grid-cols-2">{([ ["front","الوجه الأمامي",detail.identity_front_image], ["back","الوجه الخلفي",detail.identity_back_image] ] as const).filter(([, , available])=>Number(available)>0).map(([side,label])=><figure key={side} className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[.03]"><figcaption className="mb-2 text-xs font-bold">{label}</figcaption>{identityPhotos[side]?<Image src={identityPhotos[side]!} alt={label} width={1200} height={800} unoptimized className="max-h-[65vh] w-full rounded-xl object-contain"/>:<div className="grid min-h-48 place-items-center rounded-xl bg-white text-xs text-slate-500 dark:bg-white/[.03]">{identityPhotosLoading?"جارٍ تحميل الصورة…":identityPhotosError||"الصورة غير متاحة."}</div>}</figure>)}</div>}</ProjectDialog>
</section>:<CollectionState>تعذر العثور على ملف المشترك.</CollectionState>):tab==="card-design"?<section className="space-y-3"><div className="flex justify-start"><ProjectButton variant="secondary" onClick={()=>onTabChange("list")}><ArrowLeft/>العودة إلى المشتركين</ProjectButton></div><SubscriberCardDesigner endpoint={endpoint} basePath={basePath} networkName={networkName} canEdit={canEditCardTemplate}/></section>:tab==="activity"?<NetworkActivity endpoint={endpoint} basePath={basePath} kind="subscribers"/>:tab==="create"?<section className="space-y-4">{fieldError&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">{fieldError}</p>}
{stage==="form"?<div className="space-y-4" onKeyDown={advanceOnEnter}><section className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/[.025]">
<div className="flex flex-wrap items-center gap-2"><div className={`relative isolate grid min-w-0 flex-1 ${identityAvailableOnDevice?"grid-cols-2":"grid-cols-1"} rounded-[14px] border border-[#c5d7e9] bg-[#e8f0f8] p-1 dark:border-white/[.12] dark:bg-[#071b2f]`} role="tablist" aria-label="طريقة إدخال بيانات المشترك">
<span aria-hidden="true" className={`pointer-events-none absolute inset-y-1 rounded-[11px] bg-[#0758e9] shadow-sm transition-[left,right,width] duration-300 ease-out motion-reduce:transition-none ${identityAvailableOnDevice?"w-[calc(50%-4px)]":"right-1 w-[calc(100%-8px)]"} ${entryMode==="manual"?"right-1":"left-1"}`}/>
<button type="button" role="tab" aria-selected={entryMode==="manual"} onClick={()=>changeEntryMode("manual")} className={`relative z-10 flex min-h-11 items-center justify-center gap-2 rounded-[11px] px-2 text-[11px] font-semibold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 motion-reduce:transition-none sm:text-xs ${entryMode==="manual"?"text-white":"text-slate-600 hover:text-[#0758e9] dark:text-slate-300 dark:hover:text-white"}`}><UserRound className={`h-4 w-4 ${entryMode==="manual"?"text-white":"text-blue-600"}`}/>إدخال يدوي</button>
{identityAvailableOnDevice&&<button type="button" role="tab" aria-selected={entryMode==="identity"} onClick={()=>changeEntryMode("identity")} className={`relative z-10 flex min-h-11 items-center justify-center gap-2 rounded-[11px] px-2 text-[11px] font-semibold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 motion-reduce:transition-none sm:text-xs ${entryMode==="identity"?"text-white":"text-slate-600 hover:text-[#0758e9] dark:text-slate-300 dark:hover:text-white"}`}><span className="relative grid h-5 w-5 place-items-center"><span aria-hidden="true" className={`absolute inset-0 rounded-full ${entryMode==="identity"?"bg-white/25":"bg-blue-400/20"} ${entryMode==="identity"?"animate-ping motion-reduce:animate-none":""}`}/><ScanLine className={`relative h-4 w-4 ${entryMode==="identity"?"text-white":"text-blue-600"}`}/></span>عن طريق الهوية</button>}
</div>{entryMode==="manual"&&<ProjectButton type="button" variant="secondary" onClick={()=>onTabChange("list")}><ArrowLeft/>العودة للقائمة</ProjectButton>}</div>
{!identityAvailableOnDevice&&<ProjectInfoCard tone="warning" className="mt-3"><div className="flex items-start gap-2.5"><ProjectCardIcon icon={Laptop} tone="warning"/><p className="text-[10px] leading-5 text-amber-900 dark:text-amber-100">إضافة بيانات المشترك عن طريق الهوية متاحة من متصفح اللابتوب فقط بعد تثبيت إضافة Lord Radius وربط قارئ الهوية. استخدم الإدخال اليدوي على الهاتف.</p></div></ProjectInfoCard>}
<p key={entryMode} className="ui-state-enter mt-2 text-center text-[10px] text-slate-500">{entryMode==="manual"?"الاسم والكنية":"التقاط بيانات الهوية"}</p>
</section>{entryMode==="identity"&&<div className="ui-state-enter"><SubscriberIdentityImport currentValues={{firstName:draft.firstName,lastName:draft.lastName}} onApply={applyIdentityValues} onNameChange={handleIdentityNameChange} onIdentityDocumentChange={setIdentityDocument} onIdentityImagesChange={setIdentityImages} onBackToList={()=>onTabChange("list")} renderBeforeCapture={identityContactFields}/></div>}{entryMode==="manual"&&<section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[.025]"><h3 className="mb-1 flex items-center gap-2 text-xs font-bold text-[#17386d]"><UserRound className="h-4 w-4 text-blue-600"/>الاسم والكنية</h3><p className="mb-3 text-[10px] text-slate-500">أدخل اسم المشترك وكنيته، ويمكنك إضافة الهاتف والعنوان. اكتب حرفين لعرض الاقتراحات. Tab يختار الاقتراح، وEnter ينتقل للحقل التالي بعد إدخال قيمة صحيحة.</p><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-[11px] font-medium">الاسم *<SubscriberAutocomplete endpoint={endpoint} field="firstName" value={draft.firstName} onChange={value=>setField("firstName",value)} icon={UserRound} placeholder="اكتب حرفين لعرض الاقتراحات"/></label><label className="space-y-1 text-[11px] font-medium">الكنية *<SubscriberAutocomplete endpoint={endpoint} field="lastName" value={draft.lastName} onChange={value=>setField("lastName",value)} icon={UserRound} placeholder="اكتب حرفين لعرض الاقتراحات"/></label></div></section>}{entryMode==="manual"&&<section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[.025]"><h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-[#17386d]"><Phone className="h-4 w-4 text-emerald-600"/>بيانات التواصل <span className="text-[10px] font-normal text-slate-500">اختيارية</span></h3><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-[11px] font-medium">رقم الهاتف<ProjectInput type="tel" inputMode="numeric" pattern="[0-9]{1,15}" title="أرقام فقط، وبحد أقصى 15 رقمًا" autoComplete="tel" className={inputClass} value={draft.phone} onChange={e=>setField("phone",e.target.value.replace(/\D/g,"").slice(0,15))} maxLength={15}/></label><label data-subscriber-field="address" className="space-y-1 text-[11px] font-medium">العنوان<SubscriberAutocomplete endpoint={endpoint} field="address" value={draft.address} onChange={value=>setField("address",value)} icon={MapPin} placeholder="اكتب حرفين لعرض العناوين المحفوظة" required={false}/></label></div></section>}<section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[.025]"><h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-[#17386d]"><Tags className="h-4 w-4 text-violet-600"/>تفاصيل إضافية</h3><div data-subscriber-category className="space-y-1 text-[11px] font-medium">التصنيف *<ProjectDropdown icon={Tags} value={draft.categoryId} onChange={value=>{setField("categoryId",value);if(value)requestAnimationFrame(()=>{const button=document.querySelector<HTMLElement>("[data-subscriber-review] button");button?.scrollIntoView({behavior:"smooth",block:"center"});button?.focus({preventScroll:true});});}} options={[{value:"",label:"بلا تصنيف"},...categories.map(category=>({value:String(category.id),label:category.name}))]} placeholder="اختر تصنيفًا"/></div><label className="mt-3 block space-y-1 text-[11px] font-medium">ملاحظات إضافية<textarea className={`min-h-20 w-full rounded-xl border p-3 text-xs outline-none focus:ring-2 focus:ring-blue-500/20 ${inputClass}`} value={draft.notes} onChange={e=>setField("notes",e.target.value)} maxLength={10000}/></label></section><section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[.025]"><h3 className="mb-2 flex items-center gap-2 text-xs font-bold"><ShieldCheck className="h-4 w-4 text-emerald-600"/>حالة ملف المشترك</h3><div className="grid grid-cols-2 gap-2">{(["active","suspended"] as const).map(value=><button key={value} type="button" onClick={()=>setField("status",value)} className={`h-9 rounded-xl border text-xs font-semibold ${draft.status===value?value==="active"?"border-emerald-300 bg-emerald-50 text-emerald-700":"border-red-300 bg-red-50 text-red-600":"border-slate-200 text-slate-500"}`}>{statusLabel[value]}</button>)}</div></section><div data-subscriber-review className="flex justify-end"><ProjectButton onClick={review}><BadgeCheck/>مراجعة البيانات</ProjectButton></div></div>:<ProjectDialog open={stage==="review"} title="مراجعة بيانات المشترك" description="راجع المعلومات المستخرجة والمدخلة قبل الحفظ." onClose={()=>setStage("form")} busy={busy} maxWidth="max-w-3xl" footer={<><ProjectButton variant="secondary" disabled={busy} onClick={()=>setStage("form")}>رجوع للتعديل</ProjectButton><ProjectButton disabled={busy} onClick={()=>void save()}><Check/>تأكيد الحفظ</ProjectButton></>}><div className="space-y-4"><section className="rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50/80 via-white to-slate-50 p-4 shadow-sm dark:border-white/10 dark:from-[#17263b] dark:via-[#142338] dark:to-[#122033]"><div className="mb-4"><h3 className="flex items-center gap-2 text-xs font-bold text-[#17386d] dark:text-slate-100"><BadgeCheck className="h-4 w-4 text-blue-600"/>البيانات المدخلة</h3></div><dl className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{[{k:"الاسم والكنية",v:draft.firstName+" "+draft.lastName,icon:UserRound,tone:"text-blue-600",iconBg:"bg-blue-50 dark:bg-blue-500/10"},{k:"رقم الهاتف",v:draft.phone,icon:Phone,tone:"text-emerald-600",iconBg:"bg-emerald-50 dark:bg-emerald-500/10"},{k:"العنوان",v:draft.address,icon:MapPin,tone:"text-rose-600",iconBg:"bg-rose-50 dark:bg-rose-500/10"},{k:"الحالة",v:statusLabel[draft.status],icon:ShieldCheck,tone:"text-emerald-600",iconBg:"bg-emerald-50 dark:bg-emerald-500/10"},{k:"التصنيف",v:categories.find(x=>String(x.id)===draft.categoryId)?.name||"بلا تصنيف",icon:Tags,tone:"text-violet-600",iconBg:"bg-violet-50 dark:bg-violet-500/10"}].map(field=>{const Icon=field.icon;return <div key={field.k} className="min-w-0 rounded-xl border border-slate-200/80 bg-white/90 p-3 shadow-[0_2px_8px_rgba(31,56,86,.04)] dark:border-white/10 dark:bg-white/[.035]"><div className="flex items-center gap-2"><span className={"grid h-8 w-8 shrink-0 place-items-center rounded-lg "+field.iconBg}><Icon className={"h-4 w-4 "+field.tone}/></span><dt className="text-[10px] font-medium text-slate-500">{field.k}</dt></div><dd className="mt-2 break-words text-xs font-semibold text-[#17386d] dark:text-slate-100">{field.v||"—"}</dd></div>})}</dl>{identityDocument?.captureMethod==="qr"&&<section className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-300/10 dark:bg-emerald-500/[.06]"><div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200"><BadgeCheck className="h-4 w-4"/>بيانات الهوية التي ستُحفظ<IdentityVerificationBadge verified={1}/></div><dl className="mt-3 grid gap-2 text-[10px] sm:grid-cols-2"><div><dt className="text-slate-500">اسم الأب</dt><dd className="mt-1 font-semibold">{identityDocument.fatherName||"—"}</dd></div><div><dt className="text-slate-500">اسم الأم</dt><dd className="mt-1 font-semibold">{identityDocument.motherName||"—"}</dd></div><div><dt className="text-slate-500">محل وتاريخ الولادة</dt><dd className="mt-1 font-semibold">{identityDocument.birthPlaceDate||"—"}</dd></div><div><dt className="text-slate-500">الرقم الوطني</dt><dd className="mt-1 font-semibold" dir="ltr">{identityDocument.nationalNumber||"—"}</dd></div></dl></section>}{draft.notes&&<div className="mt-3 rounded-xl border border-amber-100 bg-amber-50/70 p-3 dark:border-amber-300/10 dark:bg-amber-500/[.06]"><div className="flex items-center gap-2 text-[10px] font-semibold text-amber-700 dark:text-amber-200"><FileText className="h-4 w-4"/>ملاحظات إضافية</div><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-slate-700 dark:text-slate-200">{draft.notes}</p></div>}</section><p className="text-[11px] leading-5 text-slate-500">سيُسند الملف تلقائيًا إلى مديرك الحالي. عند الاستيراد من الهوية تُحفظ بيانات الهوية وحالة مصدرها؛ تُحفظ صور الوجهين الملتقطة اختياريًا مع ملف المشترك.</p></div></ProjectDialog>}</section>:<>
 {fromDashboard&&!detailId&&<div className="flex justify-start"><button type="button" onClick={onBackToDashboard} className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#cbd9e7] bg-white px-3 text-[11px] font-semibold text-[#315d82] shadow-sm transition hover:border-[#9fb8d2] hover:bg-[#f5f9fd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 dark:border-white/[.12] dark:bg-[#10243a] dark:text-sky-200 dark:hover:bg-white/[.06]"><ArrowLeft className="h-4 w-4"/>العودة إلى لوحة الرئيسية</button></div>}
 <CollectionToolbar icon={Users} title="المشتركون" description="ملفات الأشخاص وحسابات الخدمة المرتبطة بهم" view={view} onViewChange={setView} selectionMode={selectionMode} onSelectionModeChange={changeLineSelectionMode} selectionLabel="تحديد الخطوط" allSelected={allSelected} onToggleAll={toggleAll} selectionAcrossViews showSelectionControl query={query} onQueryChange={setQuery} searchPlaceholder="بحث بالاسم أو الهاتف أو التصنيف" hostingerStyle searchAction={<button type="button" aria-label="تصفية المشتركين" aria-expanded={filterPanelOpen} aria-controls="subscriber-filter-panel" onClick={toggleSubscriberFilterPanel} className={`group inline-flex h-8 items-center gap-1.5 rounded-full border border-transparent px-2 text-[10px] font-semibold transition-colors duration-200 focus-visible:rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 dark:border-transparent ${filterPanelOpen?"bg-[#eaf1f8] text-[#315d8b] dark:bg-blue-500/[.10] dark:text-blue-200":"bg-transparent text-slate-600 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-white/[.06]"}`}><ListFilter className={`h-3.5 w-3.5 text-[#547493] transition-transform duration-300 motion-reduce:transition-none dark:text-slate-400 ${filterPanelOpen?"rotate-90":"group-hover:rotate-[-6deg]"}`}/><span className="hidden min-[380px]:inline">تصفية</span>{activeFilterCount>0&&<span className="grid h-4 min-w-4 place-items-center rounded-full bg-[#6684a3] px-1 text-[9px] text-white">{activeFilterCount}</span>}<ChevronDown className={`h-3 w-3 text-slate-400 transition-transform duration-200 ${filterPanelOpen?"rotate-180":""}`}/></button>} primaryAction={<div className="flex flex-wrap items-center gap-2">{canEditCardTemplate&&<ProjectButton variant="ghost" onClick={()=>onTabChange("card-design")}><CreditCard className="h-4 w-4"/>تصميم بطاقة المشترك</ProjectButton>}<ProjectButton variant="secondary" disabled={loading||refreshing} onClick={()=>void load({silent:true})} aria-label="تحديث محتوى المشتركين" aria-busy={refreshing}><RefreshCw className={`h-4 w-4 ${refreshing?"animate-spin motion-reduce:animate-none":""}`}/>{refreshing?"جارٍ التحديث…":"تحديث"}</ProjectButton>{canCreate&&<ProjectButton onClick={startCreate}><Plus/>إضافة بيانات مشترك</ProjectButton>}</div>}/>
 <div role="group" aria-label="تصفية الخطوط حسب الحالة" className="grid min-w-0 grid-cols-1 items-stretch gap-4 min-[480px]:grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
 {quickLineOptions.map(option=>{
  const selected=quickLineFilter===option.value,cardInk=option.tone;
  const percent=quickLineCounts.all>0?Math.round(quickLineCounts[option.value]/quickLineCounts.all*100):0;
  const tone=option.value==="connected"?"success":option.value==="disabled"?"danger":option.value==="pending"?"memory":option.value==="expired"||option.value==="quota"?"warning":"info";
  return <ProjectButton key={option.value} variant="secondary" disabled={loading&&!items.length} aria-label={`${option.label}: ${quickLineCounts[option.value]} خط. ${selected?"اضغط لإلغاء التصفية":"اضغط لعرض الخطوط المطابقة"}`} aria-pressed={selected} onClick={()=>setQuickLineFilter(current=>current===option.value?"all":option.value)} className="group !h-auto !min-h-0 !w-full !justify-start !rounded-[18px] !border-0 !bg-transparent !p-0 !shadow-none focus-visible:!ring-2 focus-visible:!ring-blue-400">
   <ProjectInfoCard tone={tone} className={`!min-h-[110px] !w-full !border-t-[3px] !p-3 text-right ${cardInk} ${option.card} ${selected?option.active:""} transition-[border-color,background-color,box-shadow,transform] duration-200 group-hover:-translate-y-1 group-hover:shadow-lg group-active:scale-[.98] motion-reduce:transform-none ${selected?"shadow-md ring-2":""}`}>
    <span className="flex min-w-0 items-start justify-between gap-2"><span className={`min-h-5 min-w-0 whitespace-normal text-[11px] font-semibold leading-5 ${cardInk}`}>{option.label}</span><option.icon aria-hidden="true" className={`h-5 w-5 shrink-0 ${cardInk}`} strokeWidth={1.8}/></span>
    <span className="mt-2 flex min-w-0 items-baseline gap-1.5"><b className={`text-2xl font-bold leading-none tabular-nums ${cardInk}`} aria-label={quickLineCounts[option.value]+" خط"}>{quickLineCounts[option.value].toLocaleString("ar")}</b><span className={`text-[10px] font-normal text-slate-600 dark:text-slate-300`}>خط</span><span className="mr-auto inline-flex items-center gap-1 self-center text-[10px] font-medium">{selected?<><Check className="h-3.5 w-3.5"/><span>محدد</span></>:<ArrowLeft aria-hidden="true" className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"/>}</span></span>
    <span className="mt-2 block h-1 overflow-hidden rounded-full bg-black/[.05] dark:bg-white/10" aria-hidden="true"><span className="block h-full rounded-full bg-current transition-[width] duration-300 motion-reduce:transition-none" style={{width:`${percent}%`}}/></span><span className={`mt-1.5 block text-[9px] font-normal text-slate-600 dark:text-slate-300`}>{percent.toLocaleString("ar")}٪</span>
   </ProjectInfoCard>
  </ProjectButton>;
 })}
 </div>

<div className="space-y-3">{filterPanelOpen&&<section id="subscriber-filter-panel" aria-label="خيارات تصفية المشتركين" className="ui-state-enter min-w-0 w-full scroll-mt-3 rounded-[22px] border border-[#d6dee7] bg-[#e9eef3] p-3 shadow-[0_3px_12px_rgba(58,84,112,.06)] dark:border-white/[.12] dark:bg-[#10243a] dark:shadow-[0_3px_16px_rgba(0,0,0,.14)] sm:p-4">
 <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 pb-3 dark:border-white/10">
  <div className="min-w-0"><h3 className="flex items-center gap-2 text-xs font-bold text-[#17386d] dark:text-slate-100"><SlidersHorizontal className="h-4 w-4 text-blue-600 dark:text-blue-300"/>تصفية المشتركين</h3><p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">تُطبّق الاختيارات مباشرة على نتائج البحث.</p></div>
  <div className="flex shrink-0 items-center gap-1.5">{activeFilterCount>0&&<button type="button" onClick={clearSubscriberFilters} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-white/[.06]">مسح الكل</button>}<button type="button" onClick={()=>setFilterPanelOpen(false)} aria-label="إغلاق خيارات التصفية" className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-white hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:hover:bg-white/[.07]"><X className="h-4 w-4"/></button></div>
 </div>
 <div className="mb-2 text-[10px] font-bold text-slate-500 dark:text-slate-400">الحالات</div>
 <div className="grid min-w-0 grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-4">
  <SubscriberFilterGroup icon={ShieldCheck} title="التفعيل" tone="activation"><SubscriberFilterChoices value={statusFilter} onChange={setStatusFilter} items={[{value:"all",label:"الكل",icon:Users,accent:"text-blue-500"},{value:"active",label:"مفعّل",icon:CheckCircle2,accent:"text-emerald-600"},{value:"suspended",label:"غير مفعّل",icon:CircleX,accent:"text-rose-700"}]}/></SubscriberFilterGroup>
  <SubscriberFilterGroup icon={Wifi} title="الاتصال" tone="connection"><SubscriberFilterChoices value={connectionFilter} onChange={setConnectionFilter} items={[{value:"all",label:"الكل",icon:Router,accent:"text-blue-500"},{value:"online",label:"متصل",icon:Wifi,accent:"text-emerald-600"},{value:"offline",label:"غير متصل",icon:WifiOff,accent:"text-slate-500"}]}/></SubscriberFilterGroup>
  <SubscriberFilterGroup icon={Clock3} title="الاشتراك" tone="subscription"><SubscriberFilterChoices value={subscriptionFilter} onChange={setSubscriptionFilter} items={[{value:"all",label:"الكل",icon:Clock3,accent:"text-blue-500"},{value:"expired",label:"منتهي",icon:CircleX,accent:"text-rose-600"},{value:"current",label:"ساري",icon:CheckCircle2,accent:"text-emerald-600"}]}/></SubscriberFilterGroup>
  <SubscriberFilterGroup icon={BadgeCheck} title="التوثيق" tone="identity"><SubscriberFilterChoices value={verificationFilter} onChange={setVerificationFilter} items={[{value:"all",label:"الكل",icon:Users,accent:"text-blue-500"},{value:"verified",label:"موثق",icon:BadgeCheck,accent:"text-emerald-600"},{value:"unverified",label:"غير موثق",icon:ShieldAlert,accent:"text-rose-600"}]}/></SubscriberFilterGroup>
 </div>
 <div className="mb-2 mt-3 text-[10px] font-bold text-slate-500 dark:text-slate-400">تحديد المشترك والخدمة</div>
 <div className="grid min-w-0 grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-4">
  <SubscriberFilterGroup icon={UserRound} title="اسم المشترك" tone="identity"><ProjectDropdown bareOptionIcons value={nameFilter} onChange={setNameFilter} options={nameOptions} compact searchable icon={UserRound} searchPlaceholder="ابحث باسم المشترك" placeholder="كل الأسماء"/></SubscriberFilterGroup>
  <SubscriberFilterGroup icon={Tags} title="التصنيف" tone="category"><ProjectDropdown bareOptionIcons value={categoryFilter} onChange={setCategoryFilter} options={categoryOptions} compact searchable icon={Tags} searchPlaceholder="ابحث عن تصنيف" placeholder="كل التصنيفات"/></SubscriberFilterGroup>
  <SubscriberFilterGroup icon={Server} title="السيرفر" tone="server"><ProjectDropdown bareOptionIcons value={serverFilter} onChange={setServerFilter} options={serverOptions} compact searchable icon={Server} searchPlaceholder="ابحث عن سيرفر" placeholder="كل السيرفرات"/></SubscriberFilterGroup>
  <SubscriberFilterGroup icon={Radio} title="بروفايل الخدمة" tone="server"><ProjectDropdown bareOptionIcons value={profileFilter} onChange={setProfileFilter} options={profileOptions} compact searchable icon={Radio} searchPlaceholder="ابحث عن بروفايل" placeholder="كل البروفايلات"/></SubscriberFilterGroup>
 </div>
 {activeFilterCount>0&&<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-2 dark:border-violet-300/15 dark:bg-violet-400/[.06]" dir="rtl"><div className="flex min-w-0 items-center gap-2 text-[10px] text-violet-900 dark:text-violet-100"><ListChecks className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-300"/><span>تطبيق إجراء على {filteredLineSelections.length.toLocaleString("ar")} خط مطابق لعوامل التصفية</span></div>{filteredLineSelections.length>=2&&filteredBulkLineActions.length>0?<div className="w-full min-w-0 sm:w-[260px]"><ProjectDropdown bareOptionIcons value="" onChange={value=>queueBulkLineAction(value as "enable"|"disable"|"disconnect"|"renew",filteredLineSelections,"filter")} options={filteredBulkLineActions.map(action=>({value:action.value,label:action.label,icon:action.icon,iconClassName:action.iconClassName,iconTileClassName:action.iconTileClassName}))} compact icon={ListChecks} placeholder="تطبيق إجراءات على النتائج" disabled={busy}/></div>:<span className="text-[9px] text-violet-700 dark:text-violet-200">{filteredLineSelections.length===0?"لا توجد خطوط مطابقة للتصفية.":filteredLineSelections.length<2?"يلزم وجود خطين مطابقين على الأقل.":"لا توجد إجراءات جماعية متاحة لهذه النتائج."}</span>}</div>}
</section>}</div>
{!loading&&<div className="ui-state-enter grid min-w-0 grid-cols-1 items-center gap-3 rounded-2xl border border-[#d7e2ed] bg-white p-3 dark:border-white/[.12] dark:bg-[#10243a] lg:grid-cols-[minmax(180px,.8fr)_minmax(0,1.4fr)_minmax(180px,.8fr)]">
 <div role="status" aria-live="polite" className="flex min-w-0 items-center gap-3">
 <Users aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-300"/>
 <div className="min-w-0 flex-1"><span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-100">{activeFilterCount||query.trim()?"المشتركون المطابقون" :"ملفات المشتركين"}</span><span className="mt-0.5 block text-[9px] text-slate-500 dark:text-slate-400">{filtered.length!==items.length?"من أصل "+items.length.toLocaleString("ar") :"عدد الملفات؛ لكل مشترك صفر أو أكثر من الخطوط"}</span></div>
 <strong className="text-2xl font-bold tabular-nums text-[#17386d] dark:text-white">{filtered.length.toLocaleString("ar")}</strong>
 </div>
 <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10 lg:border-r lg:border-t-0 lg:pr-3 lg:pt-0"><span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300"><ArrowDownUp aria-hidden="true" className="h-4 w-4"/>الترتيب</span><ProjectDropdown bareOptionIcons value={sortField} onChange={value=>{setSortField(value as typeof sortField);setSortDirection("asc");}} compact icon={ArrowDownUp} className="min-w-0 flex-1 lg:max-w-[260px]" placeholder="اختر طريقة الترتيب" options={[{value:"name",label:"اسم المشترك",icon:UserRound,iconClassName:"text-slate-500 dark:text-slate-300",iconTileClassName:"bg-blue-50 dark:bg-blue-400/10"},{value:"id",label:"المعرّف",icon:Hash,iconClassName:"text-slate-500 dark:text-slate-300",iconTileClassName:"bg-violet-50 dark:bg-violet-400/10"},{value:"phone",label:"رقم الهاتف",icon:Phone,iconClassName:"text-slate-500 dark:text-slate-300",iconTileClassName:"bg-emerald-50 dark:bg-emerald-400/10"},{value:"category",label:"التصنيف",icon:Tags,iconClassName:"text-slate-500 dark:text-slate-300",iconTileClassName:"bg-amber-50 dark:bg-amber-400/10"},{value:"status",label:"حالة التفعيل",icon:ShieldCheck,iconClassName:"text-slate-500 dark:text-slate-300",iconTileClassName:"bg-sky-50 dark:bg-sky-400/10"},{value:"identity_verified",label:"حالة التوثيق",icon:BadgeCheck,iconClassName:"text-slate-500 dark:text-slate-300",iconTileClassName:"bg-teal-50 dark:bg-teal-400/10"}]}/><ProjectTooltip label={sortDirection==="asc"?"ترتيب تصاعدي؛ اضغط لعكسه":"ترتيب تنازلي؛ اضغط لعكسه"}><ProjectButton variant="ghost" size="icon" aria-label={sortDirection==="asc"?"تبديل إلى ترتيب تنازلي":"تبديل إلى ترتيب تصاعدي"} onClick={()=>setSortDirection(direction=>direction==="asc"?"desc":"asc")} className="!h-9 !w-9 !border-0 !bg-transparent !text-slate-500 dark:!text-slate-300"><ArrowDownUp className={`h-4 w-4 transition-transform ${sortDirection==="desc"?"rotate-180":""}`}/></ProjectButton></ProjectTooltip></div>
 <div className="flex min-w-0 items-center justify-between gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10 lg:border-r lg:border-t-0 lg:pr-3 lg:pt-0"><span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-slate-600 dark:text-slate-300"><Rows3 aria-hidden="true" className="h-4 w-4 shrink-0"/>عدد العناصر</span><ProjectDropdown bareOptionIcons value={pageSize==="all"?"all":String(pageSize)} onChange={value=>{setPageSize(value==="all"?"all":Number(value));setCurrentPage(1);}} compact className="w-[124px] max-w-full" placeholder="العدد" options={[{value:"50",label:"50 عنصرًا"},{value:"100",label:"100 عنصر"},{value:"150",label:"150 عنصر"},{value:"all",label:"كل النتائج"}]}/></div>
  {activeFilterTokens.length>0&&<div aria-label="الفلاتر المختارة" className="col-span-full flex min-h-11 min-w-0 flex-wrap content-center items-center gap-1.5 rounded-xl border border-[#d6dee7] bg-[#e9eef3] px-3 py-2 dark:border-white/[.12] dark:bg-[#10243a] sm:basis-full"><span className="ml-1 shrink-0 text-[10px] font-semibold text-slate-600 dark:text-slate-300">تصفية حسب</span>{activeFilterTokens.map(token=>{const Icon=token.icon;return <span key={token.key} className="inline-flex max-w-full items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-800 dark:border-blue-300/15 dark:bg-blue-400/[.09] dark:text-blue-100"><Icon className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-300"/><span className="max-w-[220px] truncate">{token.label}</span><button type="button" onClick={token.clear} aria-label={`إزالة ${token.label}`} className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-blue-700 hover:bg-blue-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-blue-100 dark:hover:bg-white/15"><X className="h-3 w-3"/></button></span>})}</div>}
</div>}

{selectionMode&&filteredLineSelections.length>=2&&selectedLineSelections.length<2&&<section className="ui-state-enter flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-violet-200 bg-violet-50/80 px-3 py-2.5 text-xs dark:border-violet-300/15 dark:bg-violet-400/[.06]" dir="rtl"><span className="inline-flex items-center gap-2 text-violet-900 dark:text-violet-100"><ListChecks className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-300"/><span>توجد {filteredLineSelections.length.toLocaleString("ar")} خطوط مطابقة؛ يمكنك تحديدها كلها لتنفيذ إجراء جماعي.</span></span><button type="button" disabled={busy} onClick={toggleAllFiltered} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-violet-300 bg-white px-3 font-semibold text-violet-800 transition hover:bg-violet-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-400 disabled:opacity-50 dark:border-violet-300/20 dark:bg-[#172b40] dark:text-violet-200 dark:hover:bg-violet-400/[.12]"><CheckCircle2 className="h-4 w-4"/>تحديد كل النتائج</button></section>}
{selectionMode&&selectedLineSelections.length>=2&&<CollectionSelectionBar count={selectedLineSelections.length} noun="خط" onClear={()=>setSelectedLineKeys([])}><CollectionBulkActions label="إجراءات النتائج المطابقة" allSelected={allFilteredSelected} selectAllLabel="تحديد كل النتائج المطابقة" onToggleAll={toggleAllFiltered} onClearSelection={()=>setSelectedLineKeys([])} items={[...(selectedLineSelections.filter(entry=>entry.kind==="pppoe").length>=2?[{label:"نقل إلى إصدار بروفايل",icon:Radio,tone:"primary" as const,disabled:busy,onClick:()=>void previewBulkProfiles()}]:[]),...bulkLineActions.map(action=>({label:action.label,icon:action.icon,tone:action.value==="disable"?"danger" as const:action.value==="enable"?"success" as const:action.value==="renew"?"primary" as const:"warning" as const,disabled:busy,onClick:()=>queueBulkLineAction(action.value as "enable"|"disable"|"disconnect"|"renew",selectedLineSelections,"selected")}))]}/></CollectionSelectionBar>}
{listRecovering&&items.length>0&&<ProjectInfoCard tone="pending" className="p-3"><p role="status" aria-live="polite" className="flex items-center gap-2 text-xs"><RefreshCw className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"/>جارٍ استعادة الاتصال وتحديث المشتركين تلقائيًا…</p></ProjectInfoCard>}
{error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}
{loading&&!items.length?<CollectionState loading>{listRecovering?"جارٍ استعادة الاتصال تلقائيًا…":"جارٍ تحميل المشتركين..."}</CollectionState>:error&&!items.length?<CollectionState>تعذر تحميل قائمة المشتركين. اضغط «تحديث» لإعادة المحاولة.</CollectionState>:!filtered.length?<CollectionState>{query||activeFilterCount>0?"لا توجد نتائج مطابقة.":"لا يوجد مشتركين بعد."}</CollectionState>:view==="grid"?<CollectionGrid>{visibleSubscribers.flatMap(item=>{
 const pppoeLines=(item.pppoe_lines||[]).filter(line=>(!profileFilter||line.service_name===profileFilter)&&dashboardPppoeLineMatches(line,dashboardFilter,dashboardExpiryDays,dashboardQuotaPercent,item.status==="suspended")&&quickLineMatches(line,quickLineFilter,item.status==="suspended"));
 const hotspotLines=(item.hotspot_lines||[]).filter(line=>!profileFilter&&quickLineMatches(line,quickLineFilter,item.status==="suspended"));
 const entries=[
  ...pppoeLines.map((line,index)=>({kind:"pppoe" as const,line,index:index+1,total:pppoeLines.length})),
  ...hotspotLines.map((line,index)=>({kind:"hotspot" as const,line,index:index+1,total:hotspotLines.length})),
 ];
 if(!entries.length)return [<CollectionCard key={`subscriber-${item.id}`} hostingerStyle focusTargetId={item.id} selected={false} selectionMode={false} onOpen={()=>openSubscriber(item.id)}><div className="flex min-h-[312px] flex-col"><div className="flex min-w-0 items-center justify-between gap-2 border-b border-[#e9ebee] pb-3 dark:border-white/[.08]"><div className="flex min-w-0 items-center gap-2">{subscriberIdBadge(item.id,item.status==="suspended"?"disabled":"default")}<div className="min-w-0"><div className="flex min-w-0 flex-wrap items-center gap-1.5"><h3 className="truncate text-sm font-medium text-[#17386d] dark:text-[#dce6f4] dark:font-medium">{item.first_name} {item.last_name}</h3><IdentityVerificationBadge verified={item.identity_verified} onClick={Number(item.identity_verified)!==1&&canVerifyIdentity&&identityAvailableOnDevice===true?()=>openSubscriberForVerification(item.id):undefined}/></div></div></div>{statusPill(item)}</div><div className="mt-4 flex flex-1 items-center justify-center rounded-xl border border-dashed border-[#d9e3ed] bg-[#f8fafc] text-xs font-medium text-slate-500 dark:border-white/[.10] dark:bg-white/[.025] dark:text-slate-300">لا توجد خطوط مرتبطة بهذا المشترك</div><div className="mt-3 flex min-h-9 justify-end border-t border-[#e9ebee] pt-3 dark:border-white/[.08]">{actions(item)}</div></div></CollectionCard>];
 return entries.map(entry=>{
  const line=entry.line as unknown as SubscriberLine,kind=entry.kind,connected=Number(line.live_sessions)>0,enabled=line.status==="enabled",remaining=expiryRemaining(line.expires_at),expiryTime=line.expires_at?Date.parse(line.expires_at):NaN,expired=line.lifecycle==="ended"||line.lifecycle==="cancelled"||Boolean(remaining?.label==="انتهى الاشتراك")||Number.isFinite(expiryTime)&&expiryTime<=Date.now();
  const ServiceIcon=kind==="pppoe"?Radio:Wifi;
  const speedPart=(bps:number|string|null|undefined)=>{const value=Number(bps||0)/1_000_000;return value>0?`${value.toLocaleString("en-US",{maximumFractionDigits:2})}M`:"—"};
  const speedLabel=entry.kind==="pppoe"?`${speedPart(entry.line.download_bps)}/${speedPart(entry.line.upload_bps)}`:"حسب الباقة";
  const boostExpiresAt=kind==="pppoe"?line.speed_boost_expires_at||null:null;
  const boostActive=Boolean(boostExpiresAt&&Number.isFinite(Date.parse(boostExpiresAt))&&Date.parse(boostExpiresAt)>Date.now());
  const quotaBytes=kind==="pppoe"?Math.max(0,Number(line.quota_allowance_bytes)||0):0;
  const quotaUsedBytes=kind==="pppoe"?Math.max(0,Number(line.used_bytes)||0):0;
  const quotaPercent=quotaBytes>0?Math.min(100,quotaUsedBytes/quotaBytes*100):0;
  const profileName=entry.line.service_name||"بلا بروفايل";
  const expiry=entry.line.expires_at?detailDate(entry.line.expires_at,entry.kind==="pppoe"?entry.line.service_timezone:undefined):"دون انتهاء";
  return <CollectionCard key={`account-${item.id}-${kind}-${line.id}`} hostingerStyle focusTargetId={item.id} selected={selectedLineKeys.includes(lineSelectionKey(kind,line.id))} selectionMode={selectionMode} onToggle={()=>toggleLineSelection(lineSelectionKey(kind,line.id))} onOpen={()=>openSubscriber(item.id)}><div className="flex min-h-[312px] flex-col">
   <div className="flex min-w-0 items-center gap-2 border-b border-[#e9ebee] pb-3 dark:border-white/[.08]"><div className="flex min-w-0 items-center gap-2">{subscriberIdBadge(item.id,lineAvailabilityState(line,item.status==="suspended").idTone)}<div className="min-w-0"><div className="flex min-w-0 items-center gap-1.5"><h3 className="min-w-0 max-w-[180px] truncate text-sm font-semibold text-[#17386d] dark:text-[#dce6f4] dark:font-medium">{item.first_name} {item.last_name}</h3><IdentityVerificationBadge verified={item.identity_verified} onClick={Number(item.identity_verified)!==1&&canVerifyIdentity&&identityAvailableOnDevice===true?()=>openSubscriberForVerification(item.id):undefined}/></div></div></div></div>
   <div className="mt-3 flex min-w-0 items-center gap-2"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${kind==="pppoe"?"bg-[#eaf2fb] text-[#3974aa] dark:bg-blue-400/[.10] dark:text-blue-200":"bg-teal-50 text-teal-700 dark:bg-teal-400/[.10] dark:text-teal-200"}`}><ServiceIcon className="h-4 w-4"/></span><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{kind==="pppoe"?"PPPoE":"Hotspot"} · الخط {entry.index} من {entry.total}</span><span dir="ltr" className="max-w-[145px] truncate font-mono text-xs font-medium text-[#173c61] dark:text-[#dce6f4] dark:font-medium">{line.username}</span></div></div></div>
   <div className="mt-2.5"><LineAvailability line={line} accountSuspended={item.status==="suspended"}/></div>
   <div className="mt-3 rounded-xl border border-[#e3eaf1] bg-[#f8fafc] px-3 py-2 dark:border-white/[.08] dark:bg-white/[.025]"><div className="flex min-w-0 items-center justify-between gap-2"><span className="inline-flex shrink-0 items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400"><Gauge className="h-3 w-3 text-blue-600 dark:text-blue-300"/>بروفايل السرعة</span><strong className="min-w-0 truncate text-[11px] font-medium text-[#365f82] dark:text-slate-200">{profileName}</strong></div>{speedLabel!=="—"&&speedLabel!==profileName&&<p dir="ltr" className="mt-1 text-left text-[10px] font-medium text-slate-600 dark:text-slate-400">السرعة المعتمدة: {speedLabel}</p>}{boostActive&&<div className="mt-1.5 flex min-w-0 items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-800 dark:border-amber-300/25 dark:bg-amber-400/[.10] dark:text-amber-100"><span className="inline-flex min-w-0 items-center gap-1"><Zap className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300"/>سرعة مؤقتة <b dir="ltr" className="truncate">{speedPart(line.speed_boost_download_bps)}/{speedPart(line.speed_boost_upload_bps)}</b></span><TemporarySpeedRemaining expiresAt={boostExpiresAt!}/></div>}</div><div className="mt-3 rounded-xl border border-[#d9e3ed] bg-[#f8fafc] px-3 py-2.5 dark:border-white/[.12] dark:bg-white/[.045]"><div className="flex min-w-0 items-center justify-between gap-2"><span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"><HardDrive className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-300"/>استهلاك جميع الجلسات</span><strong className="shrink-0 text-[13px] font-medium tabular-nums text-[#274c70] dark:text-white"><span dir="ltr">{bytesLabel(Number(line.upload_bytes||0)+Number(line.download_bytes||0))}</span></strong></div><div className="mt-2 flex items-center justify-between gap-3 border-t border-[#dfe7ef] pt-2 text-[10px] dark:border-white/[.10]"><span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><Download className="h-3.5 w-3.5 text-sky-600 dark:text-sky-300"/>تنزيل <b dir="ltr" className="font-medium tabular-nums text-slate-700 dark:text-slate-200">{bytesLabel(line.download_bytes||0)}</b></span><span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><Upload className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300"/>رفع <b dir="ltr" className="font-normal tabular-nums text-slate-700 dark:text-slate-200">{bytesLabel(line.upload_bytes||0)}</b></span></div><div className="mt-1.5 min-h-5 border-t border-[#e6ebf0] pt-1.5 dark:border-white/[.07]">{quotaBytes>0?<><div className="flex min-w-0 items-center justify-between gap-2 text-[9px]"><span className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300"><Gauge className="h-3 w-3 text-amber-600 dark:text-amber-300"/>استهلاك حصة الباقة</span><span dir="ltr" className="shrink-0 text-slate-600 dark:text-slate-300">{bytesLabel(quotaUsedBytes)} / {bytesLabel(quotaBytes)}</span></div><div role="progressbar" aria-label="استهلاك حصة الباقة" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(quotaPercent)} className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10"><span className={`block h-full rounded-full transition-[width] duration-500 ${quotaPercent>=90?"bg-rose-500":"bg-amber-500"}`} style={{width:`${quotaPercent}%`}}/></div></>:<div className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400"><Gauge className="h-3 w-3 text-slate-400"/>لا يوجد حد استهلاك للباقة</div>}</div></div>
   <div className="mt-3 flex min-w-0 items-center justify-between gap-2 border-t border-[#e9ebee] pt-2 dark:border-white/[.08]"><span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[10px] text-slate-600 dark:text-slate-400"><CalendarDays className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-300"/>{expiry}</span>{remaining&&<span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-semibold ${remaining.className}`}><Clock3 className="h-3.5 w-3.5"/>{remaining.label}</span>}</div>
   <div className="mt-auto flex min-h-9 items-end justify-between gap-2 pt-3" onClick={event=>event.stopPropagation()}>{entry.kind==="pppoe"?<ProjectDropdown value="" onChange={action=>dispatchSubscriberPppoeAction(item,entry.line as unknown as SubscriberLine,action)} options={subscriberPppoeActions(entry.line as unknown as SubscriberLine)} bareOptionIcons menuHeader={<div className="min-w-0"><p className="break-words text-sm font-bold text-[#17386d] dark:text-white">{[item.first_name,item.last_name].filter(Boolean).join(" ")}</p><p className="mt-1 break-words text-xs font-medium text-slate-500 dark:text-slate-300">{line.line_name||line.username}</p></div>} placeholder={pppoeLineBusyId===line.id?"جارٍ…":"إجراءات"} compact icon={MoreHorizontal} nowrapLabel triggerClassName="!h-9 !min-h-9 !rounded-full !border-[#c6d9eb] !bg-[#f0f6fc] !px-2.5 !text-[#285b87] shadow-sm hover:!border-[#96b5d3] hover:!bg-[#e6f1fb] focus-visible:!ring-2 focus-visible:!ring-[#8fb4da] dark:!border-white/[.12] dark:!bg-[#142b42] dark:!text-sky-200 dark:hover:!bg-white/[.08]" disabled={pppoeLineBusyId===line.id||selectedLineSelections.length>=2}/>:<span className="h-9"/>}{!selectionMode&&subscriberLineToggle(item,entry)}</div>
  </div></CollectionCard>;
 });
})}</CollectionGrid>:<><section aria-label="قائمة المشتركين" className="ui-state-enter hidden space-y-3 md:block">{visibleSubscribers.map(item=><article key={item.id} data-focus-target-id={item.id} tabIndex={-1} onClick={()=>openSubscriber(item.id)} className={`grid min-w-0 items-stretch gap-3 rounded-[22px] border p-3 transition-[transform,border-color,background-color,box-shadow] duration-200 hover:-translate-y-px hover:border-[#9fb8d2] hover:shadow-[0_6px_18px_rgba(37,57,80,.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6b9bc9] motion-reduce:transition-none ${"border-[#e4e4e7] bg-white dark:border-white/[.12] dark:bg-[#0d243b]"}`} style={{gridTemplateColumns:"minmax(235px,280px) minmax(0,1fr)"}}><section aria-label={"بيانات المشترك "+item.first_name+" "+item.last_name} className="flex h-full min-w-0 flex-col rounded-[20px] border border-[#e4e4e7] bg-white p-3 dark:border-white/[.12] dark:bg-[#0d243b]"><div className="flex min-w-0 items-center gap-2">{subscriberIdBadge(item.id,subscriberIdTone(item))}<h3 className="min-w-0 truncate text-[13px] font-semibold text-[#17386d] dark:text-[#dce6f4] dark:font-medium">{item.first_name} {item.last_name}</h3></div><div className="mt-2 flex min-w-0 items-center justify-between gap-2"><span className="shrink-0">{statusPill(item)}</span><IdentityVerificationBadge verified={item.identity_verified} onClick={Number(item.identity_verified)!==1&&canVerifyIdentity&&identityAvailableOnDevice===true?()=>openSubscriberForVerification(item.id):undefined}/></div><div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#e2e8ef] pt-2.5 text-[10px] dark:border-white/[.09]"><div className="min-w-0"><span className="block text-slate-500 dark:text-slate-400">الهاتف</span><bdi dir="ltr" className="mt-0.5 block truncate text-right font-medium text-slate-700 dark:text-slate-200">{item.phone||"—"}</bdi></div><div className="min-w-0"><span className="block text-slate-500 dark:text-slate-400">التصنيف</span><span className="mt-0.5 block truncate font-medium text-slate-700 dark:text-slate-200">{item.categories||"بدون تصنيف"}</span></div></div>{!selectionMode&&<div className="mt-auto flex items-center justify-between border-t border-[#e2e8ef] pt-2 dark:border-white/[.09]" onClick={event=>event.stopPropagation()}><span className="text-[10px] text-slate-500 dark:text-slate-400">تفعيل الحساب</span>{actions(item)}</div>}</section><div className="min-w-0">{subscriberLinesView(item)}</div></article>)}</section><CollectionMobileList>{visibleSubscribers.map(item=><CollectionMobileCard key={item.id} hostingerStyle focusTargetId={item.id} onOpen={()=>openSubscriber(item.id)}><div className="flex min-w-0 items-center justify-between gap-2 border-b border-[#e9ebee] pb-2.5 dark:border-white/[.08]"><div className="flex min-w-0 items-center gap-2">{subscriberIdBadge(item.id,subscriberIdTone(item))}<div className="min-w-0"><h3 className="truncate text-xs font-medium text-[#17386d] dark:text-[#dce6f4] dark:font-medium">{item.first_name} {item.last_name}</h3><IdentityVerificationBadge verified={item.identity_verified} onClick={Number(item.identity_verified)!==1&&canVerifyIdentity&&identityAvailableOnDevice===true?()=>openSubscriberForVerification(item.id):undefined}/></div></div>{statusPill(item)}</div><div className="mt-2 grid grid-cols-2 gap-2 text-[10px]"><div dir="ltr" className="text-right text-slate-600 dark:text-slate-300">{item.phone||"—"}</div><div className="truncate text-right text-slate-600 dark:text-slate-300">{item.categories||"بدون تصنيف"}</div></div><div className="mt-3">{subscriberLinesView(item)}</div>{!selectionMode&&<div className="mt-3 flex justify-end border-t border-[#e9ebee] pt-3 dark:border-white/[.08]">{actions(item)}</div>}</CollectionMobileCard>)}</CollectionMobileList></>}
{!loading&&filtered.length>0&&<nav aria-label="صفحات المشتركين" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#cbd9e7] bg-white px-3 py-2 text-[11px] shadow-sm dark:border-white/[.12] dark:bg-[#10243a]">
 <span className="text-slate-600 dark:text-slate-300">عرض <b className="tabular-nums text-[#17386d] dark:text-white">{(pageSize==="all"?1:(currentPage-1)*pageSize+1).toLocaleString("ar")}–{(pageSize==="all"?filtered.length:Math.min(currentPage*pageSize,filtered.length)).toLocaleString("ar")}</b> من <b className="tabular-nums text-[#17386d] dark:text-white">{filtered.length.toLocaleString("ar")}</b> نتيجة</span>
 {pageSize!=="all"&&<div className="flex items-center gap-1.5"><span className="min-w-[76px] text-center font-medium text-slate-500 dark:text-slate-400">صفحة {currentPage.toLocaleString("ar")} من {totalPages.toLocaleString("ar")}</span><button type="button" aria-label="الصفحة التالية" disabled={currentPage>=totalPages} onClick={()=>setCurrentPage(page=>Math.min(totalPages,page+1))} className="grid h-8 w-8 place-items-center rounded-lg border border-[#d7e2ed] bg-white text-[#315f87] transition hover:bg-[#edf4fb] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-white/10 dark:bg-white/[.04] dark:text-blue-200"><ChevronDown className="h-4 w-4 rotate-90"/></button><button type="button" aria-label="الصفحة السابقة" disabled={currentPage<=1} onClick={()=>setCurrentPage(page=>Math.max(1,page-1))} className="grid h-8 w-8 place-items-center rounded-lg border border-[#d7e2ed] bg-white text-[#315f87] transition hover:bg-[#edf4fb] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-white/10 dark:bg-white/[.04] dark:text-blue-200"><ChevronDown className="h-4 w-4 -rotate-90"/></button></div>}
</nav>}

</>}
 <ProjectDialog open={bulkProfileRows!==null} title="نقل خطوط PPPoE إلى إصدار بروفايل" busy={bulkProfileBusy} onClose={()=>{if(!bulkProfileBusy)setBulkProfileRows(null);}} footer={<ProjectButton disabled={bulkProfileBusy||bulkProfileDone||!bulkProfileVersion||!bulkProfileEligible.length} onClick={()=>void applyBulkProfiles()}>تأكيد نقل الخطوط المؤهلة</ProjectButton>}>
  {bulkProfileBusy&&!bulkProfileRows?.length?<CollectionState loading>جارٍ فحص الخطوط المحددة…</CollectionState>:<div className="space-y-3 text-sm">
   <ProjectDropdown value={bulkProfileVersion} disabled={bulkProfileBusy||bulkProfileDone} onChange={setBulkProfileVersion} placeholder="اختر الإصدار المستهدف" options={bulkProfileTargets.map(target=>({value:String(target.packageVersionId),label:`${target.name} · إصدار ${target.versionNo}`}))}/>
   <p>يُحفظ موعد الانتهاء والاستهلاك المسجّل. قد تُعاد مصادقة الجلسات النشطة لتطبيق الإصدار.</p>
   {bulkProfileVersion&&<p>{bulkProfileEligible.length} خط مؤهل · {bulkProfileEligible.reduce((total,row)=>total+(row.sessions??0),0)} جلسة مرصودة وقت المعاينة</p>}
   <ul className="divide-y divide-slate-200 dark:divide-white/10">{bulkProfileRows?.map(row=><li key={row.line.id} className="flex flex-wrap justify-between gap-2 py-2"><bdi>{row.line.username}</bdi><span>{row.result||row.error||(bulkProfileVersion&&row.currentVersionId===Number(bulkProfileVersion)?"على الإصدار نفسه":`${row.sessions??0} جلسة مرصودة`)}</span></li>)}</ul>
  </div>}
 </ProjectDialog>
 <ProjectDialog open={pendingBulkLineAction!==null} title={pendingBulkLineAction==="enable"?"تأكيد تفعيل الخطوط":pendingBulkLineAction==="disable"?"تأكيد إيقاف الخطوط":pendingBulkLineAction==="disconnect"?"تأكيد فصل الجلسات":pendingBulkLineAction==="renew"?"تأكيد تجديد الباقات":"إجراء جماعي"} description={`سيُطبّق الإجراء على ${pendingBulkLineRefs.length.toLocaleString("ar")} خط ${pendingBulkLineScope==="filter"?"مطابق لعوامل التصفية":"محدد"}. راجع الحسابات قبل التأكيد.`} onClose={()=>{if(!busy){setPendingBulkLineAction(null);setPendingBulkLineRefs([]);}}} busy={busy} maxWidth="max-w-lg" footer={<><ProjectButton variant="secondary" disabled={busy} onClick={()=>{setPendingBulkLineAction(null);setPendingBulkLineRefs([]);}}>إلغاء</ProjectButton><ProjectButton disabled={busy||!pendingBulkLineAction||pendingBulkLineRefs.length<2||pendingBulkLineAction==="renew"&&bulkRenewMode==="manual"&&(!bulkRenewDate||!bulkRenewDateValid)} onClick={()=>pendingBulkLineAction&&void runSelectedLineAction(pendingBulkLineAction)}>{pendingBulkLineAction==="disable"?<CircleX/>:pendingBulkLineAction==="disconnect"?<WifiOff/>:pendingBulkLineAction==="renew"?<CreditCard/>:<CheckCircle2/>}{busy?"جارٍ التنفيذ…":"تأكيد الإجراء"}</ProjectButton></>}>{pendingBulkLineAction&&<div className="space-y-3"><p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900 dark:border-sky-300/15 dark:bg-sky-400/[.07] dark:text-sky-100">{pendingBulkLineAction==="enable"?"سيتم تفعيل الخطوط المختارة.":pendingBulkLineAction==="disable"?"سيتم إيقاف الخطوط المختارة ومنع تسجيل الدخول عليها.":pendingBulkLineAction==="disconnect"?"سيُرسل طلب فصل للجلسات النشطة فقط.":"سيتم تجديد اشتراك كل خط PPPoE مختار."}</p>{pendingBulkLineAction==="renew"&&<div className="space-y-3"><ProjectInfoCard tone="warning" className="p-3"><p className="text-xs leading-5 text-amber-900 dark:text-amber-100">إذا كانت إحدى الباقات سارية، سيبدأ تجديدها من الآن وتُلغى مدتها المتبقية.</p></ProjectInfoCard><ProjectDropdown value={bulkRenewMode} onChange={value=>setBulkRenewMode(value==="manual"?"manual":"package")} disabled={busy} fieldStyle options={[{value:"package",label:"حسب البروفايل الخاص بكل خط",icon:Clock3},{value:"manual",label:"تحديد موعد انتهاء يدوي",icon:CalendarDays}]}/>{bulkRenewMode==="manual"&&<div className="space-y-2"><ProjectDateTimeInput required value={bulkRenewDate} onChange={setBulkRenewDate} onValidityChange={setBulkRenewDateValid} timeZone={pendingBulkLineRefs[0]?.line.service_timezone||"Asia/Damascus"} disabled={busy}/><p className="text-[10px] text-slate-500 dark:text-slate-300">يُطبّق الموعد على الخطوط المختارة بتوقيت الشبكة.</p></div>}</div>}<div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 text-xs dark:border-white/10 dark:bg-white/[.025]">{pendingBulkLineRefs.slice(0,12).map(ref=><div key={ref.key} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-slate-700 dark:text-slate-200"><span className="min-w-0 truncate">{ref.item.first_name} {ref.item.last_name} · {ref.line.line_name||ref.line.username}</span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] text-slate-500 dark:bg-white/[.07] dark:text-slate-300">{ref.kind==="pppoe"?"PPPoE":"Hotspot"}</span></div>)}{pendingBulkLineRefs.length>12&&<p className="px-2 pt-1 text-[10px] text-slate-500">و{(pendingBulkLineRefs.length-12).toLocaleString("ar")} خطوط أخرى</p>}</div></div>}</ProjectDialog>
 <ProjectDialog open={Boolean(pppoeArchiveLine)} title="حذف خط PPPoE" description="سيُحذف الخط من قائمة المشترك ويُوقف تسجيل الدخول، مع أرشفة بياناته وسجل الاشتراكات للمراجعة." onClose={()=>{if(pppoeLineBusyId===pppoeArchiveLine?.id)return;setPppoeArchiveLine(null);}} busy={pppoeLineBusyId===pppoeArchiveLine?.id} maxWidth="max-w-lg" footer={<><ProjectButton variant="secondary" disabled={pppoeLineBusyId===pppoeArchiveLine?.id} onClick={()=>setPppoeArchiveLine(null)}>إلغاء</ProjectButton><ProjectButton disabled={!pppoeArchiveLine||pppoeLineBusyId===pppoeArchiveLine?.id} onClick={()=>pppoeArchiveLine&&void runPppoeLineAction(pppoeArchiveLine,"archive")}><Trash2/>تأكيد حذف الخط</ProjectButton></>}>{pppoeArchiveLine&&<div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-300/15 dark:bg-amber-500/[.06] dark:text-amber-100"><p className="font-semibold">{pppoeArchiveLine.line_name||pppoeArchiveLine.service_name||"خط PPPoE"}</p><p dir="ltr" className="mt-1 text-left font-mono">{pppoeArchiveLine.username}</p></div>}</ProjectDialog>
 <ProjectDialog open={Boolean(pppoeEndLine)} title="إنهاء اشتراك PPPoE" description="سيُنهى الاشتراك الحالي ويُمنع تسجيل الدخول، ثم يُطلب فصل أي جلسة قائمة. يبقى الخط وسجله محفوظين ويمكن تجديده لاحقًا." onClose={()=>{if(pppoeLineBusyId===pppoeEndLine?.id)return;setPppoeEndLine(null);}} busy={pppoeLineBusyId===pppoeEndLine?.id} maxWidth="max-w-lg" footer={<><ProjectButton variant="secondary" disabled={pppoeLineBusyId===pppoeEndLine?.id} onClick={()=>setPppoeEndLine(null)}>إلغاء</ProjectButton><ProjectButton disabled={!pppoeEndLine||pppoeLineBusyId===pppoeEndLine?.id} onClick={()=>pppoeEndLine&&void runPppoeLineAction(pppoeEndLine,"end")}><CircleX/>تأكيد إنهاء الاشتراك</ProjectButton></>}>{pppoeEndLine&&<div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 dark:border-rose-300/15 dark:bg-rose-500/[.06] dark:text-rose-100"><p className="font-semibold">{pppoeEndLine.line_name||pppoeEndLine.service_name||"خط PPPoE"}</p><p dir="ltr" className="mt-1 text-left font-mono">{pppoeEndLine.username}</p></div>}</ProjectDialog>
 <ProjectDialog open={Boolean(pppoeExpiryLine)} title="تعديل تاريخ انتهاء الاشتراك" description={pppoeExpiryLine?`بتوقيت الشبكة ${pppoeExpiryLine.service_timezone||"Asia/Damascus"}`:""} onClose={()=>{if(pppoeLineBusyId!==pppoeExpiryLine?.id)setPppoeExpiryLine(null);}} busy={pppoeLineBusyId===pppoeExpiryLine?.id} maxWidth="max-w-lg" footer={<><ProjectButton variant="secondary" disabled={pppoeLineBusyId===pppoeExpiryLine?.id} onClick={()=>setPppoeExpiryLine(null)}>إلغاء</ProjectButton><ProjectButton disabled={!pppoeExpiryValue||!pppoeExpiryValid||pppoeLineBusyId===pppoeExpiryLine?.id} onClick={()=>void savePppoeExpiry()}><CalendarDays/>حفظ الموعد</ProjectButton></>}>{pppoeExpiryLine&&<div className="space-y-3"><div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-white/[.03]"><p className="font-semibold">{pppoeExpiryLine.line_name||pppoeExpiryLine.service_name||"خط PPPoE"}</p><p dir="ltr" className="mt-1 font-mono text-slate-600 dark:text-slate-300">{pppoeExpiryLine.username}</p></div><ExpiryNetworkClock zone={pppoeExpiryLine.service_timezone||"Asia/Damascus"} clock24h={clock24h}/><div className="space-y-1.5"><label htmlFor="pppoe-expiry-input" className="text-xs font-semibold">تاريخ ووقت الانتهاء</label><ProjectDateTimeInput id="pppoe-expiry-input" value={pppoeExpiryValue} required timeZone={pppoeExpiryLine.service_timezone||"Asia/Damascus"} disabled={pppoeLineBusyId===pppoeExpiryLine.id} invalid={Boolean(pppoeExpiryError)} onValidityChange={setPppoeExpiryValid} onChange={value=>{setPppoeExpiryValue(value);setPppoeExpiryError("");}}/></div>{pppoeExpiryError&&<ProjectFieldNotice id="pppoe-expiry-error">{pppoeExpiryError}</ProjectFieldNotice>}</div>}</ProjectDialog>
 <ProjectDialog open={Boolean(pppoeUsageHistory)} title="سجل استهلاك PPPoE" description={pppoeUsageHistory?`آخر جلسات RADIUS للمستخدم ${pppoeUsageHistory.line.username}`:""} onClose={()=>{if(!pppoeUsageHistoryLoading)setPppoeUsageHistory(null);}} busy={pppoeUsageHistoryLoading} maxWidth="max-w-3xl" footer={<ProjectButton variant="secondary" disabled={pppoeUsageHistoryLoading} onClick={()=>setPppoeUsageHistory(null)}><X/>إغلاق</ProjectButton>}>{pppoeUsageHistoryError?<p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-300/15 dark:bg-rose-500/[.06] dark:text-rose-200">{pppoeUsageHistoryError}</p>:pppoeUsageHistoryLoading?<CollectionState>جارٍ تحميل سجل الاستهلاك…</CollectionState>:pppoeUsageHistory?.sessions.length?<div className="max-h-[65vh] space-y-2 overflow-y-auto">{pppoeUsageHistory.sessions.map((session:any,index:number)=><article key={`${session.started_at||"session"}-${index}`} className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 text-[11px] dark:border-white/10 dark:bg-white/[.025] sm:grid-cols-2 lg:grid-cols-4"><div className="flex items-center gap-2 text-slate-600 dark:text-slate-300"><Clock3 className="h-4 w-4 shrink-0 text-blue-600"/><span>بدأت: {detailDate(session.started_at)}</span></div><div>انتهت: <strong>{session.stopped_at?detailDate(session.stopped_at):"جلسة قائمة"}</strong></div><div>رفع: <strong>{bytesLabel(session.upload_bytes)}</strong></div><div>تنزيل: <strong>{bytesLabel(session.download_bytes)}</strong></div><div>المدة: <strong>{Number(session.session_seconds||0).toLocaleString("ar")} ثانية</strong></div><div>NAS: <bdi dir="ltr">{session.nas_ip||"—"}</bdi></div><div>IP: <bdi dir="ltr">{session.framed_ip||"—"}</bdi></div><div>MAC: <bdi dir="ltr">{session.calling_station_id||"—"}</bdi></div></article>)}</div>:<CollectionState>لا توجد جلسات محفوظة لهذا الخط في RADIUS.</CollectionState>}</ProjectDialog>
 <ProjectDialog open={Boolean(pppoeSpeedBoostLine)} title="تحديد سرعة مؤقتة لخط PPPoE" description="حدّد التنزيل والرفع كلٌّ على حدة. يطبّق التغيير عبر RADIUS CoA دون فصل الجلسة، ثم تعود السرعة الأصلية تلقائيًا عند انتهاء المدة." onClose={()=>{if(pppoeLineBusyId!==pppoeSpeedBoostLine?.id)setPppoeSpeedBoostLine(null);}} busy={pppoeLineBusyId===pppoeSpeedBoostLine?.id} maxWidth="max-w-lg" hostingerStyle compact footer={<><ProjectButton variant="secondary" disabled={pppoeLineBusyId===pppoeSpeedBoostLine?.id} onClick={()=>setPppoeSpeedBoostLine(null)}>إلغاء</ProjectButton><ProjectButton disabled={!pppoeSpeedBoostLine||Number(pppoeSpeedBoostLine.live_sessions)<1||!Number(pppoeSpeedBoostDownload)||!Number(pppoeSpeedBoostUpload)||pppoeLineBusyId===pppoeSpeedBoostLine?.id} onClick={()=>void savePppoeSpeedBoost()}><Zap/>تطبيق السرعتين مؤقتًا</ProjectButton></>} headerAccessory={<span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-300/20 dark:bg-amber-400/10 dark:text-amber-200"><Zap className="h-5 w-5"/></span>}>
  {pppoeSpeedBoostLine&&<div className="space-y-3"><div className="rounded-2xl border border-[#e3e6ea] bg-white p-3 dark:border-white/10 dark:bg-[#10243a]"><div className="flex items-center justify-between gap-2"><div><p className="text-xs font-bold text-[#17386d] dark:text-white">{pppoeSpeedBoostLine.line_name||pppoeSpeedBoostLine.service_name||"خط PPPoE"}</p><p dir="ltr" className="mt-1 text-left font-mono text-[11px] text-slate-500 dark:text-slate-300">{pppoeSpeedBoostLine.username}</p></div><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${Number(pppoeSpeedBoostLine.live_sessions)>0?"bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-200":"bg-amber-50 text-amber-800 dark:bg-amber-400/10 dark:text-amber-200"}`}>{Number(pppoeSpeedBoostLine.live_sessions)>0?<><Wifi className="h-3.5 w-3.5"/>الجلسة متصلة</>:<><WifiOff className="h-3.5 w-3.5"/>يتطلب جلسة متصلة</>}</span></div></div><div className="grid gap-3 sm:grid-cols-2"><label className="block space-y-1.5 text-[11px] font-semibold text-[#17386d] dark:text-slate-100"><span className="flex items-center gap-1.5"><Download className="h-3.5 w-3.5 text-sky-600 dark:text-sky-300"/>سرعة التنزيل (Mbps)</span><ProjectInput type="number" inputMode="decimal" min="0.001" max="1000000" step="0.001" required value={pppoeSpeedBoostDownload} onChange={event=>setPppoeSpeedBoostDownload(event.target.value)} placeholder="مثال: 10" className="!text-sm"/></label><label className="block space-y-1.5 text-[11px] font-semibold text-[#17386d] dark:text-slate-100"><span className="flex items-center gap-1.5"><Upload className="h-3.5 w-3.5 text-violet-600 dark:text-violet-300"/>سرعة الرفع (Mbps)</span><ProjectInput type="number" inputMode="decimal" min="0.001" max="1000000" step="0.001" required value={pppoeSpeedBoostUpload} onChange={event=>setPppoeSpeedBoostUpload(event.target.value)} placeholder="مثال: 3" className="!text-sm"/></label></div><div className="grid gap-3 sm:grid-cols-2"><label className="block space-y-1.5 text-[11px] font-semibold text-[#17386d] dark:text-slate-100">المدة<ProjectInput type="number" min={1} max={pppoeSpeedBoostUnit==="day"?30:pppoeSpeedBoostUnit==="hour"?720:43200} value={pppoeSpeedBoostDuration} onChange={event=>setPppoeSpeedBoostDuration(event.target.value)} className="!text-sm"/></label><label className="block space-y-1.5 text-[11px] font-semibold text-[#17386d] dark:text-slate-100">وحدة المدة<ProjectDropdown value={pppoeSpeedBoostUnit} onChange={setPppoeSpeedBoostUnit} options={[{value:"minute",label:"دقيقة"},{value:"hour",label:"ساعة"},{value:"day",label:"يوم"}]} placeholder="اختر الوحدة" fieldStyle/></label></div>{Number(pppoeSpeedBoostLine.live_sessions)<1&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-[10px] leading-5 text-amber-900 dark:border-amber-300/15 dark:bg-amber-400/[.07] dark:text-amber-100">الخيار ظاهر للخط، لكن لا توجد جلسة متصلة الآن. اتصل الخط أولًا لتطبيق السرعة دون فصل المستخدم.</p>}<p className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-[10px] leading-5 text-sky-900 dark:border-sky-300/15 dark:bg-sky-400/[.07] dark:text-sky-100">القيم بالميغابت/ثانية. سيحفظ النظام الإعداد بالترتيب الذي يتطلبه RADIUS (رفع/تنزيل)، ويرجع تلقائيًا إلى القيم الأصلية عند انتهاء المدة.</p></div>}
 </ProjectDialog>
 <ProjectDialog open={whatsappConfirm} title="مشاركة التقرير عبر واتساب" onClose={()=>setWhatsappConfirm(false)} footer={<ProjectButton onClick={()=>{
  if(!whatsappNumber||!reportFile)return;
  window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent("مرحبًا، هذا تقرير قياس سرعة اتصالك خلال الفترة الموضّحة في الصورة.")}`,"_blank","noopener,noreferrer");
  downloadSpeedReport();setWhatsappConfirm(false);
 }}>تنزيل وفتح واتساب</ProjectButton>}>
  <p>رقم العميل <bdi dir="ltr">+{whatsappNumber}</bdi></p><p className="mt-2 text-sm">أرفق الصورة التي تُنزّل الآن داخل المحادثة ثم أرسلها.</p>
 </ProjectDialog>
 <ProjectDialog open={Boolean(pppoeSpeedLine)} title="مراقبة استهلاك PPPoE" description="سرعات مباشرة وبيانات الجلسة الحالية." onClose={closeSpeedMonitor} maxWidth="max-w-4xl" heightClassName="h-[calc(100dvh-56px)]" maxHeightClassName="max-h-[780px]" compact hostingerStyle bodyClassName="!block !min-h-0 !flex-1 !overflow-y-auto !p-2 sm:!p-3" titleClassName="!text-[#202124] dark:!text-white" headerAccessory={<span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#e5e5e8] bg-[#f4f4f5] text-[#0758e9] dark:border-white/[.10] dark:bg-[#172b40] dark:text-blue-300"><Gauge className="h-5 w-5"/></span>} footer={<><ProjectButton variant="secondary" onClick={closeSpeedMonitor}><X/>إغلاق</ProjectButton><ProjectButton onClick={startSpeedMeasurement} disabled={measuring||trafficSession?.count!==1||!trafficSession.ip||Boolean(pppoeLiveTraffic.error)}><Clock3/>{measuring?`باقي ${measurementLeft} ثانية`:"ابدأ القياس"}</ProjectButton>
 {reportFile&&<><ProjectButton variant="secondary" onClick={downloadSpeedReport}><Download/>تنزيل التقرير</ProjectButton>{canShareReport&&<ProjectButton variant="secondary" onClick={()=>void shareSpeedReport()}>مشاركة الصورة</ProjectButton>}{whatsappNumber&&<ProjectButton variant="secondary" onClick={()=>setWhatsappConfirm(true)}>تنزيل وفتح واتساب</ProjectButton>}</>}</>}>
  {pppoeSpeedLine&&<div className="space-y-3">
   <section aria-label="المشترك والخط قيد المراقبة" className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-[#d9e4ee] bg-gradient-to-l from-[#f3f8fd] via-white to-white p-3 dark:border-white/[.10] dark:from-[#132c45] dark:via-[#10243a] dark:to-[#10243a]"><div className="flex min-w-0 items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-200"><UserRound className="h-5 w-5"/></span><div className="min-w-0"><p className="truncate text-[10px] font-medium text-slate-500 dark:text-slate-300">المشترك</p><h3 className="truncate text-[17px] font-normal text-[#17386d] dark:text-white">{pppoeLiveTraffic.customerName||pppoeSpeedLine.customer_name||`${detail?.first_name||""} ${detail?.last_name||""}`.trim()||"مشترك غير محدد"}</h3><p className="mt-0.5 truncate text-[10px] text-slate-600 dark:text-slate-300"><bdi dir="ltr" className="font-mono">{pppoeSpeedLine.username}</bdi>{pppoeSpeedLine.line_name?<> · {pppoeSpeedLine.line_name}</>:null}</p><p className="mt-1 inline-flex min-w-0 items-center gap-1.5 truncate text-[9px] font-medium text-slate-500 dark:text-slate-300"><Server className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-300"/>السيرفر: {pppoeLiveTraffic.serverName||pppoeSpeedLine.nas_name||"غير محدد"} <bdi dir="ltr" className="font-mono">{pppoeLiveTraffic.serverAddress||pppoeSpeedLine.nas_ip||""}</bdi></p></div></div><span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-bold ${pppoeLiveTraffic.connected?"bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200":"bg-rose-100 text-rose-800 dark:bg-rose-400/10 dark:text-rose-200"}`}>{pppoeLiveTraffic.connected?<Wifi className="h-3.5 w-3.5"/>:<WifiOff className="h-3.5 w-3.5"/>}{pppoeLiveTraffic.connected?"متصل":pppoeLiveTraffic.error?"حالة الجلسة غير مؤكدة":pppoeLiveTraffic.checkedAt?"غير متصل":"جارٍ التحقق"}</span></section>
   {pppoeLiveTraffic.connected&&<section aria-label="بيانات الجلسة">
    <CollectionTable rowCards minWidth="0" hostingerStyle>
     <CollectionTableBody rowCards>
      {monitorSessionRows.map(({label,icon:Icon,value})=><tr key={label}>
       <th scope="row" className="w-40 px-3 py-2 text-start font-medium text-slate-600 dark:text-slate-300"><span className="flex items-center gap-2"><Icon className="h-4 w-4 text-sky-600" aria-hidden="true"/>{label}</span></th>
       <td className="px-3 py-2"><bdi>{value}</bdi></td>
      </tr>)}
     </CollectionTableBody>
    </CollectionTable>
    <CollectionMobileList>
     <ProjectInfoCard tone="info" className="divide-y divide-slate-200 px-3 dark:divide-white/10">
      {monitorSessionRows.map(({label,icon:Icon,value})=><div key={label} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
       <span className="flex items-center gap-2"><Icon className="h-4 w-4 text-sky-600" aria-hidden="true"/>{label}</span><bdi>{value}</bdi>
      </div>)}
     </ProjectInfoCard>
    </CollectionMobileList>
   </section>}
   {trafficSession&&trafficSession.count!==1&&<p className="text-xs text-amber-700 dark:text-amber-300">التقرير يتطلب جلسة واحدة. تظهر حركة الجلسات المتعددة مجمّعة في المراقبة المباشرة.</p>}
   {measurement&&<p role="status" className="text-xs">{measurement.interrupted?"قياس غير مكتمل":"اكتمل قياس دقيقة"} · {measurement.points.length} قراءة{!reportFile&&!reportError?" · جارٍ تجهيز الصورة":""}</p>}
   {reportError&&<p role="alert" className="text-xs text-red-600">{reportError}</p>}
   <section aria-label="مخطط سرعة الاتصال" className="space-y-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#10243a]">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h3 className="flex items-center gap-2 text-sm font-semibold"><Activity aria-hidden="true" className="h-4 w-4 text-sky-600"/>حركة الخط</h3>
     <div className="flex flex-wrap items-center gap-3">
      <span className="text-xs text-slate-500 dark:text-slate-300">آخر دقيقتين · مقياس تلقائي ({pppoeSpeedAxisUnit})</span>
      <div className="flex items-center gap-2 text-xs">
       <span>فترة التحديث</span>
       <ProjectDropdown compact icon={RefreshCw} className="min-w-[130px]" value={String(speedRefresh)}
        options={[{value:"1000",label:"كل ثانية"},{value:"5000",label:"كل 5 ثوانٍ"}]}
        onChange={value=>{const interval=value==="1000"?1000:5000;speedRefreshRef.current=interval;setSpeedRefresh(interval);}}/>
      </div>
     </div>
    </div>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-100 pb-2 text-xs dark:border-white/10">
     <span className="flex items-center gap-1.5"><Gauge className="h-4 w-4 text-violet-600" aria-hidden="true"/>{verifiedQueue?"السقف المطبّق":"السقف المتوقع"} · <bdi>{monitorLimitLabel(verifiedQueue?.download,pppoeAppliedDownload)}</bdi> تنزيل · <bdi>{monitorLimitLabel(verifiedQueue?.upload,pppoeAppliedUpload)}</bdi> رفع</span>
    </div>
    <div className="relative h-[220px] sm:h-[280px]">
     <svg viewBox="0 0 780 200" preserveAspectRatio="none" role="img" aria-label="سرعة التنزيل والرفع خلال آخر دقيقتين" className="block h-full w-full"
      onPointerMove={event=>{
       const rect=event.currentTarget.getBoundingClientRect();
       if(!rect.width||!visibleSpeedHistory.length)return;
       const x=(event.clientX-rect.left)/rect.width*780;
       const t=pppoeGraphEnd-(708-x)/684*historyWindowMs;
       const point=visibleSpeedHistory.reduce((closest,item)=>Math.abs(item.at-t)<Math.abs(closest.at-t)?item:closest);
       setPppoeGraphPoint(Math.abs(point.at-t)<=Math.max(2500,speedRefresh/2)?point.at:null);
      }} onPointerLeave={()=>setPppoeGraphPoint(null)} onPointerCancel={()=>setPppoeGraphPoint(null)}>
      {[1,.75,.5,.25,0].map(fraction=>{
       const y=pppoeGraphY(pppoeSpeedGraphMaximum*fraction);
       return <line key={fraction} x1="24" x2="708" y1={y} y2={y} stroke="currentColor" vectorEffect="non-scaling-stroke" className="text-slate-200 dark:text-white/10"/>;
      })}
      {verifiedQueue&&[...new Set([verifiedQueue.download,verifiedQueue.upload])].filter(value=>value>0&&value<=pppoeSpeedGraphMaximum).map(value=><line key={value} x1="24" x2="708" y1={pppoeGraphY(value)} y2={pppoeGraphY(value)} stroke="#64748b" strokeDasharray="5 5" vectorEffect="non-scaling-stroke"/>)}
      <path d={pppoeSpeedPath("download")} fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
      <path d={pppoeSpeedPath("upload")} fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
      {visibleSpeedHistory.map((point,index)=>point.segment!==visibleSpeedHistory[index-1]?.segment&&point.segment!==visibleSpeedHistory[index+1]?.segment&&<g key={point.at}>
       <circle cx={pppoeGraphX(point.at)} cy={pppoeGraphY(point.download)} r="2" fill="#0284c7"/>
       <circle cx={pppoeGraphX(point.at)} cy={pppoeGraphY(point.upload)} r="2" fill="#8b5cf6"/>
      </g>)}
      {selectedGraphPoint&&<line x1={pppoeGraphX(selectedGraphPoint.at)} x2={pppoeGraphX(selectedGraphPoint.at)} y1="24" y2="178" stroke="currentColor" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" className="text-slate-500"/>}
     </svg>
     <div aria-hidden="true" dir="ltr" className="pointer-events-none absolute inset-0 text-[11px] tabular-nums text-slate-500 dark:text-slate-300">
      {[1,.75,.5,.25,0].map(fraction=><span key={fraction} className="absolute left-[92%] -translate-y-1/2" style={{top:`${pppoeGraphY(pppoeSpeedGraphMaximum*fraction)/2}%`}}>{pppoeSpeedAxisLabel(fraction)}</span>)}
     </div>
     {selectedGraphPoint&&<div className={`pointer-events-none absolute top-0 z-10 rounded-xl bg-slate-900 px-3 py-2 text-xs leading-5 text-white shadow-lg ${pppoeGraphX(selectedGraphPoint.at)>390?"-translate-x-full":""}`}
      style={{left:`${pppoeGraphX(selectedGraphPoint.at)/7.8}%`}}>
      <div className="text-slate-300">{monitorSampleTime(selectedGraphPoint.at)}</div>
      <div className="flex items-center gap-2"><Download className="h-3.5 w-3.5 text-sky-300" aria-hidden="true"/>تنزيل <bdi>{bitRateLabel(selectedGraphPoint.download)}</bdi></div>
      <div className="flex items-center gap-2"><Upload className="h-3.5 w-3.5 text-violet-300" aria-hidden="true"/>رفع <bdi>{bitRateLabel(selectedGraphPoint.upload)}</bdi></div>
     </div>}
     {!visibleSpeedHistory.length&&<div className="pointer-events-none absolute inset-0 grid place-items-center">
      <span className="rounded-lg bg-white px-3 py-2 text-xs text-slate-600 dark:bg-[#10243a] dark:text-slate-200">{pppoeLiveTraffic.error?"تعذرت قراءة السرعة":pppoeLiveTraffic.checkedAt&&!pppoeLiveTraffic.connected?"لا توجد جلسة نشطة":"بانتظار قراءات السرعة"}</span>
     </div>}
    </div>
    <div dir="ltr" className="flex justify-between pr-[9%] pl-[3%] text-[10px] text-slate-500 dark:text-slate-300"><span>−120s</span><span>−60s</span><span>الآن</span></div>

    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-xs" aria-label="قراءات السرعة">
     <span className="flex items-center gap-1.5"><Download aria-hidden="true" className="h-4 w-4 text-sky-600"/>تنزيل <bdi className="font-semibold">{graphRateAvailable?bitRateLabel(pppoeSpeedRate.download):"غير متاح"}</bdi></span>
     <span className="flex items-center gap-1.5"><Upload aria-hidden="true" className="h-4 w-4 text-violet-600"/>رفع <bdi className="font-semibold">{graphRateAvailable?bitRateLabel(pppoeSpeedRate.upload):"غير متاح"}</bdi></span>
     {graphRateAvailable&&pppoeSpeedRate.intervalMs>0&&<span className="text-slate-500 dark:text-slate-300">بين العينتين <bdi>{(pppoeSpeedRate.intervalMs/1000).toLocaleString("ar",{maximumFractionDigits:2})}</bdi> ث</span>}
     {pppoeLiveTraffic.checkedAt&&<span className="text-slate-500 dark:text-slate-300">آخر قراءة {monitorSampleTime(pppoeLiveTraffic.checkedAt)}</span>}
    </div>
   </section>
   {!pppoeLiveTraffic.connected&&!pppoeLiveTraffic.error&&pppoeLiveTraffic.checkedAt&&(<section aria-label="حالة الاتصال وآخر ظهور" className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3 dark:border-rose-300/15 dark:bg-rose-400/[.06]"><div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-400/10 dark:text-rose-200"><WifiOff className="h-5 w-5"/></span><div className="min-w-0 flex-1"><h3 className="text-sm font-bold text-rose-800 dark:text-rose-200">المشترك غير متصل</h3><p className="mt-1 text-[10px] leading-5 text-rose-800/80 dark:text-rose-100/80">لا توجد جلسة PPPoE نشطة الآن. تظهر أدناه آخر مرة سجل فيها RADIUS اتصالًا لهذا الخط.</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><div className="flex min-w-0 items-center gap-2 rounded-xl border border-rose-200/80 bg-white/80 px-3 py-2 text-[10px] text-rose-900 dark:border-rose-300/10 dark:bg-white/[.03] dark:text-rose-100"><Clock3 className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300"/><span className="min-w-0">آخر ظهور: <strong>{pppoeLiveTraffic.lastSeen||pppoeSpeedLine.last_seen?detailDate(pppoeLiveTraffic.lastSeen||pppoeSpeedLine.last_seen):"لا يوجد سجل اتصال سابق"}</strong></span></div><div className="flex min-w-0 items-center gap-2 rounded-xl border border-rose-200/80 bg-white/80 px-3 py-2 text-[10px] text-rose-900 dark:border-rose-300/10 dark:bg-white/[.03] dark:text-rose-100"><Server className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300"/><span className="min-w-0 truncate">السيرفر: <strong>{pppoeLiveTraffic.serverName||pppoeSpeedLine.nas_name||"غير محدد"}</strong> <bdi dir="ltr">{pppoeLiveTraffic.serverAddress||pppoeSpeedLine.nas_ip||""}</bdi></span></div></div></div></div></section>)}
   {pppoeLiveTraffic.error&&<p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-[10px] font-medium text-amber-900 dark:border-amber-300/20 dark:bg-amber-300/[.07] dark:text-amber-100">تعذرت قراءة السرعة من NAS · {pppoeLiveTraffic.error}</p>}
  </div>}
 </ProjectDialog>
</div>;
}





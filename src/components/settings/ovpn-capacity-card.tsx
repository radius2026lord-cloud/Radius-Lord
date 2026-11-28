"use client";

import {useCallback,useEffect,useState} from "react";
import {ProjectInfoCard} from "@/components/ui/project-info-card";
import ProjectButton from "@/components/ui/project-button";

type Reservation={id:number;networkName:string;environmentId:number;username:string;address:string};
type Capacity={total:number;available:number;assigned:number;reserved:number;held:number;other:number;checkedAt:string;reservations:Reservation[]};

export default function OvpnCapacityCard({gatewayId}:{gatewayId:number}){
 const endpoint=`/api/admin/platform-settings/ovpn-gateways/${gatewayId}`;
 const [report,setReport]=useState<Capacity|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const load=useCallback(async(signal?:AbortSignal)=>{
  const response=await fetch(endpoint+"/capacity",{cache:"no-store",credentials:"include",signal});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message);
  if(!signal?.aborted)setReport(data);
 },[endpoint]);
 useEffect(()=>{
  const controller=new AbortController();
  setReport(null);setMessage("");
  void load(controller.signal).catch(error=>{if(!controller.signal.aborted)setMessage(error.message);});
  return ()=>controller.abort();
 },[load]);
 async function refresh(reservation?:Reservation){
  if(busy)return;
  if(reservation&&!window.confirm(`تحرير ${reservation.address} من حجز ${reservation.networkName}؟`))return;
  setBusy(true);setMessage("");
  try{
   if(reservation){
    const response=await fetch(`${endpoint}/reservations/${reservation.id}/release`,{method:"POST",credentials:"include"});
    const data=await response.json();
    if(!response.ok)throw new Error(data.message);
    setMessage(data.message);
   }
   await load();
  }catch(error){setMessage(error instanceof Error?error.message:"تعذّر تحديث السعة.");}
  finally{setBusy(false);}
 }
 return <ProjectInfoCard className="space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">سعة عناوين OVPN</h2><ProjectButton variant="secondary" disabled={busy} onClick={()=>void refresh()}>تحديث السعة</ProjectButton></div>
  {report&&<>
   <p className="text-xs">آخر فحص: {new Date(report.checkedAt).toLocaleString("ar")}</p>
   <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
    {([["الإجمالي",report.total],["المتاح",report.available],["مخصص لأجهزة NAS",report.assigned],["حجوزات قديمة",report.reserved],["قيد التجهيز",report.held],["استخدام آخر على CHR",report.other]] as const).map(([label,value])=><div key={label}><dt>{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}
   </dl>
   <h3 className="text-sm font-semibold">الحجوزات القديمة</h3>
   {report.reservations.length===0?<p className="text-xs">لا توجد حجوزات قديمة.</p>:<ul className="space-y-2">{report.reservations.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2 text-xs dark:border-white/10"><div><strong>{row.networkName}</strong> · <bdi>ENV-{row.environmentId}</bdi><div><bdi>{row.address}</bdi> · <bdi>{row.username}</bdi></div></div><ProjectButton variant="secondary" disabled={busy} onClick={()=>void refresh(row)}>تحرير العنوان</ProjectButton></li>)}</ul>}
  </>}
  {message&&<p className="text-xs" role="status">{message}</p>}
 </ProjectInfoCard>;
}

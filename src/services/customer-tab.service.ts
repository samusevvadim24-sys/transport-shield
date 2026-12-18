/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/lib/supabase";
import { INSPECTION_BASE_SELECT, formatInspectionItem } from "@/lib/inspection-format";

export { formatInspectionItem };

export const PAGE_SIZE = 30;

function dates(a:string,b:string){ let startIso=null,endIso=null; if(a){const[y,m,d]=a.split("-").map(Number);startIso=new Date(y,m-1,d).toISOString();} if(b){const[y,m,d]=b.split("-").map(Number);endIso=new Date(y,m-1,d+1).toISOString();} return{startIso,endIso}; }
function journal(q:any,status:string,startIso:string|null,endIso:string|null){ const range=(query:any,column:string)=>{ if(startIso)query=query.gte(column,startIso); if(endIso)query=query.lt(column,endIso); return query; }; if(["Допущен","Не допущен","Явиться"].includes(status))return range(q.eq("overall_status",status),"completed_at"); if(status==="Ожидание")return range(q.eq("overall_status",status),"requested_at"); if(status==="Аннулирован")return range(q.eq("overall_status",status),"annulled_at"); if(status!=="Все")return q.eq("overall_status",status); if(startIso&&endIso)return q.or(`and(completed_at.gte."${startIso}",completed_at.lt."${endIso}"),and(overall_status.eq.Ожидание,requested_at.gte."${startIso}",requested_at.lt."${endIso}"),and(overall_status.eq.Аннулирован,annulled_at.gte."${startIso}",annulled_at.lt."${endIso}")`); if(startIso)return q.or(`completed_at.gte."${startIso}",and(overall_status.eq.Ожидание,requested_at.gte."${startIso}"),and(overall_status.eq.Аннулирован,annulled_at.gte."${startIso}")`); if(endIso)return q.or(`completed_at.lt."${endIso}",and(overall_status.eq.Ожидание,requested_at.lt."${endIso}"),and(overall_status.eq.Аннулирован,annulled_at.lt."${endIso}")`); return q; }
function searchFilter(q:any,s:string){if(!s.trim())return q;const x=s.trim();return q.not("drivers","is",null).or(`name.ilike.%${x}%,car_number.ilike.%${x}%,driver_id.ilike.%${x}%,license_number.ilike.%${x}%`,{foreignTable:"drivers"});}

export async function fetchInspectionsData({currentPage,statusFilter,startDateFilter,endDateFilter,search}:{currentPage:number;statusFilter:string;startDateFilter:string;endDateFilter:string;search:string}){const {startIso,endIso}=dates(startDateFilter,endDateFilter);let q=supabase.from("inspections").select(INSPECTION_BASE_SELECT,{count:"exact"});q=journal(q,statusFilter,startIso,endIso);q=searchFilter(q,search).order("completed_at",{ascending:false,nullsFirst:true}).order("created_at",{ascending:false}).range((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE-1);const{data,error,count}=await q;if(error)throw error;return{formatted:(data||[]).map(formatInspectionItem),totalCount:count??0};}

export async function fetchStatusCounts({startDateFilter,endDateFilter,search}:{startDateFilter:string;endDateFilter:string;search:string}){const{startIso,endIso}=dates(startDateFilter,endDateFilter);const empty={"Все":0,"Допущен":0,"Ожидание":0,"Не допущен":0,"Явиться":0,"Аннулирован":0};let ids:null|(string|number)[]=null;if(search.trim()){const{data,error}=await supabase.from("drivers").select("id").or(`name.ilike.%${search.trim()}%,car_number.ilike.%${search.trim()}%,driver_id.ilike.%${search.trim()}%,license_number.ilike.%${search.trim()}%`);if(error)return{...empty};ids=(data||[]).map((x:any)=>x.id);if(!ids.length)return{...empty};}const get=async(s:string|null)=>{let q=supabase.from("inspections").select("id",{count:"exact",head:true});q=journal(q,s??"Все",startIso,endIso);if(ids)q=q.in("driver_id",ids);const{count}=await q;return count??0;};const[a,b,c,d,e,f]=await Promise.all([get(null),get("Допущен"),get("Ожидание"),get("Не допущен"),get("Явиться"),get("Аннулирован")]);return{"Все":a,"Допущен":b,"Ожидание":c,"Не допущен":d,"Явиться":e,"Аннулирован":f};}

export async function fetchSingleInspection(id:string|number){const{data,error}=await supabase.from("inspections").select(INSPECTION_BASE_SELECT).eq("id",id).maybeSingle();return error||!data?null:formatInspectionItem(data);}

async function action(id:string, actionName:string, extra:Record<string,unknown> = {}) {
  try {
    const response = await fetch("/api/admin/inspections/actions", { method:"POST", headers:{"Content-Type":"application/json"}, credentials:"include", body:JSON.stringify({id, action:actionName, ...extra}) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body?.error || "Не удалось выполнить операцию") as Error & { code?: string; status?: number };
      error.code = typeof body?.code === "string" ? body.code : "";
      error.status = response.status;
      return { data:null, error, code:error.code };
    }
    return { data:body?.data ?? null, error:null, code:"" };
  } catch (error) { return { data:null, error:error instanceof Error ? error : new Error("Ошибка сети"), code:"" }; }
}

export type InspectionMedicalInput = { systolic: number; diastolic: number; alcohol: number; drug: boolean };
export type InspectionMechanicInput = { issues: string[] };
export type InspectionResultPayload = { medical?: InspectionMedicalInput | null; mechanic?: InspectionMechanicInput | null };

export async function completeInspection(docId:string, version:number, payload:InspectionResultPayload){return action(docId,"complete",{version, ...payload});}
export async function correctInspection(docId:string, version:number, reason:string, payload:InspectionResultPayload){return action(docId,"correct",{version, reason, ...payload});}
export async function annulInspection(docId:string, version:number, reason:string){return action(docId,"annul",{version, reason});}
export async function repeatInspection(docId:string){return action(docId,"repeat");}
export async function updateInspectionSummon(docId:string, version:number){return action(docId,"summon",{version});}

import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const bucket = "employer-payslip-snapshots";
const period = z.string().regex(/^\d{4}-(0[1-9]|1[012])$/);
const snapshot = z.object({
  layout:z.literal(5), showDocName:z.literal(true), id:z.string().uuid(), period,
  time:z.string().regex(/^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/),
  name:z.string().min(1).max(250), version:z.number().int().min(1).max(99999),
  rows:z.array(z.tuple([z.string().max(250),z.string().max(300),z.string().max(80)])).max(300),
  c:z.string().max(80), classPass:z.boolean(),coach:z.boolean(),
  expenseIds:z.array(z.string().uuid()).max(500)
});
async function allowed(){
  const db=await createClient();const {data:{user}}=await db.auth.getUser();
  if(!user)return false;
  const {data}=await db.from("profiles").select("role,active").eq("id",user.id).single();
  return data?.role==="employer" && data.active===true;
}
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
async function archive(create:boolean){
  const storage=createAdminClient().storage;
  const {data,error}=await storage.getBucket(bucket);
  if(data?.public)throw Error("Archive is not private");
  if(error){
    if(!/not found|does not exist/i.test(error.message))throw error;
    if(!create)return null;
    const result=await storage.createBucket(bucket,{public:false,allowedMimeTypes:["application/json"],fileSizeLimit:500000});
    if(result.error&&!/exist/i.test(result.error.message))throw result.error;
    const checked=await storage.getBucket(bucket);if(!checked.data||checked.data.public)throw Error("Archive unavailable");
  }
  return storage.from(bucket);
}
export async function GET(req:Request){
 if(!await allowed())return reply({error:"未有權限"},403);
 const q=new URL(req.url).searchParams,p=q.get("period"),file=q.get("file");
 if(!period.safeParse(p).success||!p||(file&&!/^[a-f0-9-]{36}_[1-9]\d{0,4}\.json$/i.test(file)))return reply({error:"無效資料"},400);
 try{
 const store=await archive(false);if(!store)return file?reply({},404):reply([]);
 if(file){const v=await store.download(p+"/"+file);if(v.error)return reply({},404);return reply(JSON.parse(await v.data.text()))}
 const records=[];for(let offset=0;;offset+=100){const {data,error}=await store.list(p,{offset,limit:100,sortBy:{column:"name",order:"asc"}});if(error)throw error;
 for(const f of data){const m=/^([a-f0-9-]{36})_(\d+)\.json$/i.exec(f.name);if(m)records.push({id:m[1],version:Number(m[2]),created:f.created_at,file:f.name})}if(data.length<100)break}
 return reply(records);
 }catch{return reply({error:"讀取糧單紀錄失敗"},503)}
}
export async function POST(req:Request){
 if(req.headers.get("origin")!==new URL(req.url).origin)return reply({},403);
 if(!await allowed())return reply({},403);
 const data=snapshot.safeParse(await req.json().catch(()=>null));if(!data.success)return reply({error:"糧單資料不完整"},400);
 const r=data.data;
 try{const store=await archive(true);if(!store)throw Error();
 const {error}=await store.upload(r.period+"/"+r.id+"_"+r.version+".json",new Blob([JSON.stringify(r)],{type:"application/json"}),{upsert:false,contentType:"application/json"});
 if(error){if(/exist|duplicate/i.test(error.message))return reply({error:"版本已存在，請重新開啟確認視窗。"},409);throw error}
 return reply({ok:true},201);
 }catch{return reply({error:"未能儲存糧單紀錄"},503)}
}

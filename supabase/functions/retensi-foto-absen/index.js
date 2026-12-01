// Authentication is the high-entropy Vault secret, checked by a service-role-only RPC.
const url = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async(req)=>{
 if(req.method!=='POST') return json({error:'Method not allowed'},405);
 const secret=req.headers.get('x-cleanup-secret')??'';
 if(!url||!key) return json({error:'Unconfigured'},503);
 if(!/^[a-f0-9]{64}$/.test(secret)) return json({error:'Unauthorized'},401);
 const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 const rpc=async(name,args)=>{
  const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('rpc');
  const text=await r.text();return text?JSON.parse(text):null;
 };
 let paths;
 try {paths=await rpc('antrean_foto_absen_bersih',{p_kunci:secret});}catch{return json({error:'Authorization or database unavailable'},403);}
 let body;try{body=await req.json();}catch{return json({error:'Invalid JSON'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid JSON object'},400);
 if(body.dry_run!==false)return json({dry_run:true,eligible_batch:paths.length});
 let removed=0,storageStatus=0,storageMessage="";
 try{
  for(let batch=0;batch<10&&paths.length;batch++){
   const job=await rpc('foto_absen_siapkan_hapus',{p_paths:paths,p_otomatis:true,p_kunci:secret});
   if(!job.id)break;
   let success=false;
   try{
    const r=await fetch(url+'/storage/v1/object/absensi',{method:'DELETE',headers,body:JSON.stringify({prefixes:job.files.map(f=>f.path)}),signal:AbortSignal.timeout(20000)});
    if(!r.ok){storageStatus=r.status;try{const e=await r.json();storageMessage=String(e.message??e.error??e.code??'storage').slice(0,200);}catch{}console.error('attendance_cleanup_storage',storageStatus,storageMessage);throw Error('storage');}
    success=true;removed+=job.files.length;
   }finally{await rpc('foto_absen_selesaikan_hapus',{p_id:job.id,p_berhasil:success,p_kunci:secret});}
   paths=await rpc('antrean_foto_absen_bersih',{p_kunci:secret});
  }
  return json({removed,remaining_batch:paths.length});
 }catch{return json({error:'Cleanup incomplete; inspect activity log',removed,storageStatus,storageMessage},500);}
});

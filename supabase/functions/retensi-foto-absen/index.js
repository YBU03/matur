// Authentication is the high-entropy Vault secret, checked by a service-role-only RPC.
const url = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const anon = Deno.env.get('SUPABASE_ANON_KEY');
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async(req)=>{
 if(req.method!=='POST') return json({error:'Method not allowed'},405);
 if(!url||!key) return json({error:'Unconfigured'},503);
 let body;try{body=await req.json();}catch{return json({error:'Invalid JSON'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid JSON object'},400);
 const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 const rpc=async(name,args)=>{
  const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('rpc');
  const text=await r.text();return text?JSON.parse(text):null;
 };
 const userRpc=async(name,args,token)=>{
  const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:anon??key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('user_rpc');
  const text=await r.text();return text?JSON.parse(text):null;
 };
 const auth=req.headers.get('authorization')??'';
 const userToken=auth.match(/^Bearer\s+(.+)$/i)?.[1]??'';
 if(body.manual_paths!==undefined){
  if(!anon||!userToken)return json({error:'Sesi Admin tidak tersedia. Muat ulang lalu coba kembali.'},401);
  if(!Array.isArray(body.manual_paths)||!body.manual_paths.length||body.manual_paths.length>100||body.manual_paths.some(p=>typeof p!=='string'||!p||p.length>1024||p.startsWith('/')||p.split('/').some(x=>x==='.'||x==='..')))return json({error:'Pilihan foto tidak valid.'},400);
  let job;
  try{job=await userRpc('foto_absen_siapkan_hapus',{p_paths:[...new Set(body.manual_paths)],p_otomatis:false},userToken);}catch{return json({error:'Admin tidak berwenang atau daftar foto berubah. Muat ulang daftar.'},403);}
  if(!job?.id)return json({removed:0,alreadyCleaned:true});
  let success=false,storageStatus=0;
  try{
   const paths=(job.files??[]).map(f=>f.path);
   if(!paths.length)return json({error:'Daftar foto berubah. Muat ulang daftar.'},409);
   const r=await fetch(url+'/storage/v1/object/absensi',{method:'DELETE',headers,body:JSON.stringify({prefixes:paths}),signal:AbortSignal.timeout(20000)});
   if(!r.ok){storageStatus=r.status;console.error('attendance_manual_cleanup_storage',storageStatus);return json({error:'Storage menolak penghapusan. Catatan absensi tetap utuh.',storageStatus},500);}
   success=true;
   try{await userRpc('foto_absen_selesaikan_hapus',{p_id:job.id,p_berhasil:true},userToken);}catch{return json({error:'Foto telah dihapus, tetapi status audit belum selesai. Periksa Log Aktivitas.',removed:paths.length},500);}
   return json({removed:paths.length});
  }finally{
   if(!success){try{await userRpc('foto_absen_selesaikan_hapus',{p_id:job.id,p_berhasil:false},userToken);}catch{}}
  }
 }
 const secret=req.headers.get('x-cleanup-secret')??'';
 if(!/^[a-f0-9]{64}$/.test(secret)) return json({error:'Unauthorized'},401);
 let paths;
 try {paths=await rpc('antrean_foto_absen_bersih',{p_kunci:secret});}catch{return json({error:'Authorization or database unavailable'},403);}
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

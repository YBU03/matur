import { pathToFileURL } from 'node:url';

export async function smoke(origin, request = fetch) {
  const base = new URL(origin);
  if (base.username || base.password || base.search || base.hash || base.pathname !== '/' ||
      (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname)))) throw Error('Use an HTTPS origin or loopback HTTP origin');
  const results = [];
  // No authentication, POST, file upload, checkout, or response-body logging.
  for (const path of ['/login','/pos','/manifest.webmanifest','/sw.js']) {
    try {
      const r = await request(new URL(path,base),{method:'GET',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'User-Agent':'Matoer-Hosting-Smoke/1.0'}});
      results.push({path,status:r.status,ok:r.status===200});
      await r.body?.cancel();
    } catch {results.push({path,status:null,ok:false});}
  }
  return {ok:results.every(r=>r.ok),results,limitations:['HTTP reachability only; a login screen with status 200 does not prove POS works','Redirects fail deliberately: inspect manually, do not silently switch origin']};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result=await smoke(process.argv[2]);
    process.stdout.write(JSON.stringify(result)+'\n');process.exitCode=result.ok?0:1;
  } catch {process.stdout.write(JSON.stringify({ok:false,error:'Invalid origin'})+'\n');process.exitCode=1;}
}

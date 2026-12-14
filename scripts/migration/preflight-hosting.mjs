import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Read-only checks. Never print values, hashes, tokens or server response bodies.
export function checkEnvironment(env) {
  const errors = [];
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','PIN_PEPPER']) {
    if (typeof env[key] !== 'string' || !env[key].trim()) errors.push(`MISSING:${key}`);
  }
  if (env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      const url = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
      if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co') || url.username || url.password || url.pathname !== '/' || url.search || url.hash) errors.push('INVALID:SUPABASE_ORIGIN');
    } catch { errors.push('INVALID:SUPABASE_ORIGIN'); }
  }
  const push = ['NEXT_PUBLIC_VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','PUSH_SECRET'];
  const configured = push.filter(key => env[key]?.trim());
  if (configured.length && configured.length !== push.length) errors.push('INCOMPLETE:PUSH_CONFIGURATION');
  if (env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY) {
    const value = env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY;
    const bytes = Buffer.from(value, 'base64');
    if (bytes.toString('base64') !== value || ![16,24,32].includes(bytes.length)) errors.push('INVALID:SERVER_ACTIONS_KEY');
  }
  return errors;
}
export async function checkArtifact(root) {
  const errors = [];
  for (const path of ['package-lock.json','node_modules/next/dist/bin/next','.next/BUILD_ID']) {
    try { if (!(await readFile(`${root}/${path}`)).length) errors.push(`EMPTY:${path}`); }
    catch { errors.push(`MISSING:${path}`); }
  }
  return errors;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const errors = [...checkEnvironment(process.env), ...await checkArtifact(process.cwd())];
  process.stdout.write(JSON.stringify({ok:errors.length===0,errors,limitations:['Not an auth/checkout test','Does not compare PIN_PEPPER or public build variables with the existing host','Does not prove VPS capacity or APK compatibility']})+'\n');
  process.exitCode = errors.length ? 1 : 0;
}

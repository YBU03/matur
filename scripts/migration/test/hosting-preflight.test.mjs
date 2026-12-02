import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkEnvironment} from '../preflight-hosting.mjs';
import {smoke} from '../smoke-hosting.mjs';

test('missing and partial credentials fail without returning secret values',()=>{
 const secret='private-test-value';
 const errors=checkEnvironment({NEXT_PUBLIC_SUPABASE_URL:'https://example.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:secret,PIN_PEPPER:secret,VAPID_PRIVATE_KEY:secret});
 assert.deepEqual(errors,['INCOMPLETE:PUSH_CONFIGURATION']);assert.ok(!JSON.stringify(errors).includes(secret));
 assert.ok(checkEnvironment({}).includes('MISSING:PIN_PEPPER'));
 assert.ok(checkEnvironment({NEXT_PUBLIC_SUPABASE_URL:'https://example.supabase.co.attacker.test'}).includes('INVALID:SUPABASE_ORIGIN'));
});
test('smoke never follows a redirect or writes transactions and a single failed route fails the run',async()=>{
 const calls=[];
 const result=await smoke('https://staging.example.test',async(url,options)=>{
  calls.push({url:url.href,options});return new Response(null,{status:url.pathname==='/pos'?302:200});
 });
 assert.equal(result.ok,false);assert.equal(calls.length,4);
 assert.ok(calls.every(c=>c.options.method==='GET'&&c.options.redirect==='manual'));
 await assert.rejects(()=>smoke('http://external.example.test'),/HTTPS/);
 await assert.rejects(()=>smoke('https://user:pass@example.test'),/HTTPS/);
});

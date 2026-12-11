import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('admin sign-in on the admin URL replaces the form with the password change screen', async ()=>{
 const listeners=new Map();
 const main={innerHTML:'Sign in', focus(){}};
 const context={
  main,
  location:{hash:'#admin'},
  document:{addEventListener(event,handler){listeners.set(event,handler);}},
  fetch:async()=>({ok:true,json:async()=>({user:{role:'admin',mustChangePassword:true}})}),
  $:selector=>selector==='button[type="submit"]'?{}:null,
  FormData:class{*[Symbol.iterator](){yield ['email','fixture@example.test'];}},
  notify(){},
  async loadPublic(){},
  escapeHTML:String
 };
 const script=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const ready=runInNewContext(script+'\nnew Promise(resolve=>{const submit=busyForm;busyForm=async (...args)=>{await submit(...args);resolve();};});',context);
 listeners.get('submit')({preventDefault(){},target:{matches:()=>true,dataset:{form:'login'}}});
 await ready;
 assert.equal(context.location.hash,'#admin');
 assert.match(main.innerHTML,/Choose your own password/);
});

import { permissionsFor } from './staff-access.mjs';
import { randomBytes, scrypt as rawScrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt=promisify(rawScrypt);
export const id=()=>randomBytes(18).toString('hex');
export const digest=s=>createHash('sha256').update(s).digest('hex');
export async function hashPassword(password){
 if(typeof password!=='string'||password.length<8||password.length>200)throw Object.assign(new Error('Use a password of 8–200 characters.'),{status:400});
 const salt=randomBytes(16).toString('hex');
 const key=await scrypt(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024});
 return `scrypt$${salt}$${key.toString('hex')}`;
}
export async function verifyPassword(password,encoded){
 if(typeof password!=='string'||password.length>200)return false;
 const [,salt,hash]=encoded.split('$');
 const key=await scrypt(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024});
 const expected=Buffer.from(hash,'hex');return expected.length===key.length&&timingSafeEqual(expected,key);
}
export function publicUser(u){
 if(!u)return null;
 const {experience,...profile}=JSON.parse(u.profile);
 return {id:u.id,name:u.name,email:u.email,role:u.role,status:u.status,profile,
  ...(u.role==='admin'?{staffLevel:u.staff_level??null,staffPermissions:permissionsFor(u.staff_level,u.staff_pages)}:{}),mustChangePassword:!!u.must_change,requiresEmailVerification:!!u.requires_email_verification,created:u.created};
}

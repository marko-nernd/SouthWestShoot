import { connectStore } from '../lib/store.mjs';
import { hashPassword,id } from '../lib/auth.mjs';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const args=process.argv.slice(2),email=args[args.indexOf('--email')+1],output=args[args.indexOf('--output')+1];
if(!args.includes('--email')||!args.includes('--output')||!/^\S+@\S+\.\S+$/.test(email))throw new Error('Usage: node scripts/create-admin.mjs --email owner@example.com --output /private/path/admin-access.txt');
const store=await connectStore();
try{
 if(await store.one('SELECT 1 FROM users WHERE email=?',email.toLowerCase()))throw new Error('An account already exists for this email. Use the recovery script to reset it.');
 const password=randomBytes(18).toString('base64url');
 // Write the access note exclusively before creating an account. Never print the password.
 await writeFile(output,`Southwest Shoot administrator\nEmail: ${email.toLowerCase()}\nTemporary password: ${password}\nSign in: ${process.env.APP_ORIGIN || 'http://localhost:3000'}/#login\nChange this temporary password on first sign-in.\nKeep this note private and delete it after changing your password.\n`,{mode:0o600,flag:'wx'});
 const uid=id();await store.run("INSERT INTO users(id,email,name,role,password,status,must_change,created) VALUES(?,?,?,'admin',?,'approved',1,?)",uid,email.toLowerCase(),'Marko',await hashPassword(password),new Date().toISOString());
 await store.audit(uid,'admin.created','CLI provisioning');console.log('Admin account created. Private access instructions saved to:',output);
}finally{await store.db.close();}

import { connectStore } from '../lib/store.mjs';
import { digest,id } from '../lib/auth.mjs';
import { writeFile } from 'node:fs/promises';
const args=process.argv.slice(2),email=args[args.indexOf('--email')+1],output=args[args.indexOf('--output')+1];
if(!args.includes('--email')||!args.includes('--output'))throw new Error('Usage: node scripts/reset-account.mjs --email owner@example.com --output /private/path/reset.txt');
const s=await connectStore();try{const u=await s.one('SELECT id FROM users WHERE email=?',email.toLowerCase());if(!u)throw new Error('Account not found.');const token=id();await writeFile(output,`Open your Southwest Shoot site with this fragment to reset your password:\n#reset/${token}\nExpires in 60 minutes. This link works once.\n`,{mode:0o600,flag:'wx'});await s.run('DELETE FROM resets WHERE user_id=?',u.id);await s.run('INSERT INTO resets VALUES(?,?,?)',digest(token),u.id,Date.now()+3600000);console.log('Private recovery note saved to:',output);}finally{await s.db.close();}

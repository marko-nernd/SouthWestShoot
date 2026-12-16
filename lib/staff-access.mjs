export const staffSchema = `
CREATE TABLE IF NOT EXISTS staff_access(
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 level TEXT NOT NULL CHECK(level IN ('super-admin','admin','manager','editor')),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 CHECK(level<>'super-admin' OR enabled=1)
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_single_super_admin ON staff_access(level) WHERE level='super-admin';
CREATE UNIQUE INDEX IF NOT EXISTS staff_single_active_admin ON staff_access(level) WHERE level='admin' AND enabled=1;
`;

const common = ['overview', 'security'];
const operations = ['shoots', 'members', 'attendance', 'notifications', 'media'];
const content = ['website', 'media'];
const admin = [...new Set([...common, ...operations, ...content, 'payments', 'settings', 'emails', 'activity', 'api', 'admin-operations'])];
export const staffPermissions = {
 'super-admin': [...admin, 'staff'],
 admin,
 manager: [...common, ...operations],
 editor: [...common, ...content]
};

export const permissionsFor = level => Object.hasOwn(staffPermissions, level) ? staffPermissions[level] : [];
export const canStaff = (user, permission) => user?.status==='approved' && !user?.must_change
 && !user?.requires_email_verification && permissionsFor(user?.staff_level).includes(permission);

export function adminPermission(path, method) {
 const resource = path.split('/')[3];
 switch(resource) {
  case 'staff': return 'staff';
  case 'events': case 'removed-drafts': case 'destination-travel': return 'shoots';
  case 'requests': return 'attendance';
  case 'members': return method==='DELETE'?'admin-operations':'members';
  case 'users': return 'members';
  case 'payments': return 'payments';
  case 'notifications': return 'notifications';
  case 'media': return method==='DELETE'?'admin-operations':'media';
  case 'partners': case 'slides': case 'settings': return 'website';
  case 'branding': case 'maintenance': case 'checkout-fees': case 'discounts': return 'settings';
  case 'email-templates': return 'emails';
  case 'activity': return 'activity';
  case 'overview': return 'overview';
  default: return 'admin-operations';
 }
}

export const editorWebsiteFields = ['headline','accent','intro','communityTitle','communityAccent',
 'communityCopy','communityImage','communityImageAlt','communityImagePosition'];

export async function staffIdentity(store, user) {
 if(user?.role!=='admin')return user;
 const {one,run}=store;
 const owner=await one("SELECT user_id FROM staff_access WHERE level='super-admin'");
 if(!owner){
  // Select the same existing owner across concurrent requests and keep that assignment permanent.
  await run(`INSERT INTO staff_access(user_id,level)
   SELECT id,'super-admin' FROM users WHERE role='admin' AND status='approved'
    ORDER BY created,id LIMIT 1 ON CONFLICT DO NOTHING`);
 }
 const access=await one('SELECT level,enabled FROM staff_access WHERE user_id=?',user.id);
 return {...user,staff_level:access?.enabled?access.level:null};
}

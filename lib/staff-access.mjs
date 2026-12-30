export const staffSchema = `
CREATE TABLE IF NOT EXISTS staff_access(
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 level TEXT NOT NULL CHECK(level IN ('super-admin','admin','manager','editor')),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 CHECK(level<>'super-admin' OR enabled=1)
);
CREATE TABLE IF NOT EXISTS staff_page_access(
 user_id TEXT PRIMARY KEY REFERENCES staff_access(user_id) ON DELETE CASCADE,
 pages TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_single_super_admin ON staff_access(level) WHERE level='super-admin';
DROP INDEX IF EXISTS staff_single_active_admin;
`;

export const staffAdminLimit = 3;

const common = ['overview', 'security'];
export const staffPages = {
 shoots:'Manage shoots', travel:'Destination travel', members:'Members & approvals', attendance:'Attendance requests',
 payments:'Payments', notifications:'Notifications', website:'Website content', media:'Media Library',
 settings:'Settings', emails:'Email templates', activity:'Activity log', api:'API'
};
export const defaultStaffPages = {
 manager:['shoots','travel','members','attendance','notifications','media'],
 editor:['website','media']
};
const admin = [...common,...Object.keys(staffPages),'admin-operations'];
export const permissionsFor = (level, pages) => {
 if(level==='super-admin')return [...admin,'staff'];
 if(level==='admin')return admin;
 return Object.hasOwn(defaultStaffPages,level)?[...common,...(pages??defaultStaffPages[level])]:[];
};
export const canStaff = (user, permission) => user?.status==='approved' && !user?.must_change
 && !user?.requires_email_verification && permissionsFor(user?.staff_level,user?.staff_pages).includes(permission);

export function adminPermission(path, method) {
 const resource = path.split('/')[3];
 switch(resource) {
  case 'staff': return 'staff';
  case 'lockouts': return 'admin-operations';
  case 'events': return path.endsWith('/delete-draft')?'admin-operations':'shoots';
  case 'removed-drafts': return 'shoots';
  case 'destination-travel': return 'travel';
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
 const access=await one(`SELECT a.level,a.enabled,p.pages FROM staff_access a
  LEFT JOIN staff_page_access p ON p.user_id=a.user_id WHERE a.user_id=?`,user.id);
 return {...user,staff_level:access?.enabled?access.level:null,staff_pages:access?.pages?JSON.parse(access.pages):undefined};
}

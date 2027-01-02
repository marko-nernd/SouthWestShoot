let currentUser=null,accountPageVersion=0,adminData=null;
async function api(url,method='GET',data){const response=await fetch(url,{method,credentials:'same-origin',headers:method==='GET'?{}:{'Content-Type':'application/json','X-SW-Request':'1'},...(data===undefined?{}:{body:JSON.stringify(data)})});const result=await response.json();if(!response.ok)throw Object.assign(new Error(result.error||'Request failed.'),{status:response.status,retryAfter:Number(response.headers?.get('Retry-After'))});return result;}
async function loadSession(){currentUser=(await api('/api/me')).user;}
let notificationBadge={userId:null,count:0,ratings:0,dueSoon:0,locked:0},notificationRequest=0;
const canReadNotifications=user=>user&&!user.requiresEmailVerification&&!user.mustChangePassword&&(user.role!=='admin'||user.staffPermissions?.includes('notifications'));
function unreadBadge(user) {
 const count=notificationBadge.userId===user.id?notificationBadge.count:0;
 return `<span class="notification-count" data-unread-count ${count?'':'hidden'} aria-label="${count} unread notifications">${count>99?'99+':count}</span>`;
}
function ratingAlertBadge(user){
 const count=notificationBadge.userId===user.id?notificationBadge.ratings:0;
 return `<span class="notification-count rating-alert-count" data-rating-alert-count ${count?'':'hidden'} aria-label="${count} shoots with ratings pending">${count>99?'99+':count}</span>`;
}
let lockBadgeTimeout;
function lockoutBadge(user,summary=false){
 const n=notificationBadge.userId===user.id?notificationBadge.locked:0;
 return `<span class="notification-count lockout-alert" data-lockout-badge ${n?'':'hidden'} aria-label="${n} locked ${n===1?'account':'accounts'}">${summary?uiIcon('lock'):''}<span>${n>99?'99+':n}</span></span>`;
}
function refreshLockBadge(count,nextExpiryMs){
 if(lockBadgeTimeout)clearTimeout(lockBadgeTimeout);
 notificationBadge.locked=count;
 for(const badge of $$('[data-lockout-badge]')){
  badge.querySelector('span').textContent=count>99?'99+':count;
  badge.hidden=!count;
  badge.setAttribute('aria-label',count+' locked '+(count===1?'account':'accounts'));
 }
 for(const link of $$('[data-lockout-alert]'))link.hidden=!count;
 if(count&&nextExpiryMs>0){
  lockBadgeTimeout=setTimeout(()=>{if(!document.hidden)void refreshNotificationBadge();},nextExpiryMs+50);
 }
}
async function refreshNotificationBadge(){
 const user=currentUser;
 if(!canReadNotifications(user))return;
 const request=++notificationRequest;
 try{
  const {unread,ratingAlerts,lockouts}=await api('/api/notifications/unread');
  if(currentUser?.id!==user.id||request!==notificationRequest)return;
  notificationBadge={userId:user.id,count:unread,ratings:ratingAlerts?.pending??0,dueSoon:ratingAlerts?.dueSoon??0};
  for(const badge of $$('[data-unread-count]')){
   badge.textContent=unread>99?'99+':unread;
   badge.hidden=!unread;
   badge.setAttribute('aria-label',unread+' unread notification'+(unread===1?'':'s'));
  }
  if(user.role==='admin'&&user.staffPermissions?.includes('admin-operations'))refreshLockBadge(lockouts?.count??0,lockouts?.nextExpiryMs);
  const {ratings,dueSoon}=notificationBadge;
  for(const badge of $$('[data-rating-alert-count]')){
   badge.textContent=ratings>99?'99+':ratings;
   badge.hidden=!ratings;
   badge.setAttribute('aria-label',ratings+' shoots with ratings pending'+(dueSoon?', '+dueSoon+' due within 14 days':''));
   badge.classList.toggle('rating-alert-urgent',dueSoon>0);
  }
 }catch{}
}
const workspaceIcons={
 discover:'compass',creatives:'users',overview:'dashboard',staff:'shield',members:'users',shoots:'calendar','destination-travel':'suitcase',
 requests:'clipboard',payments:'card',notifications:'bell',website:'website',media:'images',
 settings:'settings',emails:'mail',security:'lock',lockouts:'lock',profile:'profile',portfolio:'images',
 api:'dev','tester-invites':'user-plus',activity:'activity','settings/maintenance':'tools','verify-email':'mail'
};
const menuLabel=(id,label)=>`<span class="icon-label">${uiIcon(workspaceIcons[id]||workspaceIcons.overview)}${label}</span>`;
const memberLinks=[
 ['overview','Dashboard','#dashboard'],['requests','My Shoots','#dashboard/requests'],
 ['discover','Discover','#shoots'],['creatives','Creatives','#members'],
 ['notifications','Messages','#dashboard/notifications'],['payments','Payments','#dashboard/payments'],
 ['profile','My Profile','#dashboard/profile']
];
function memberNav(user,active){
 return memberLinks.map(([key,label,href])=>{
  const count=key==='notifications'?unreadBadge(user):key==='requests'?ratingAlertBadge(user):'';
  return `<a href="${href}"${active===key?' aria-current="page"':''}>${menuLabel(key,label)}${count}</a>`;
 }).join('');
}
function accountMenu(user) {
 const links=user.requiresEmailVerification?[['#verify-email','Verify email']]:[['#admin','Admin dashboard'],['#admin/security','My password']];
 const member=user.role!=='admin'&&!user.requiresEmailVerification;
 const showInbox=canReadNotifications(user);
 const showLocks=showInbox&&user.role==='admin'&&user.staffPermissions?.includes('admin-operations');
 return `<details class="account-menu" data-account-menu>
  <summary>${avatar(user)}<span>Account</span>${showInbox?unreadBadge(user):''}${showLocks?lockoutBadge(user,true):''}${showInbox&&user.role!=='admin'?ratingAlertBadge(user):''}<span class="account-menu-caret" aria-hidden="true">⌄</span></summary>
  <nav class="account-menu-panel" aria-label="Account">
   ${showInbox&&!member?`<a href="#admin/notifications" class="account-notification-link">${menuLabel('notifications','Notifications')}${unreadBadge(user)}</a>`:''}
   ${showLocks?`<a href="#admin/lockouts" class="account-notification-link" data-lockout-alert ${notificationBadge.userId===user.id&&notificationBadge.locked?'':'hidden'}>${menuLabel('lockouts','Sign-in lockouts')}${lockoutBadge(user)}</a>`:''}
   ${member?memberNav(user):links.map(([href,label])=>`<a href="${href}">${menuLabel(href.split('/').at(1)||href.slice(1),label)}</a>`).join('')}
   <button type="button" data-logout>${uiIcon('logout')}Sign out</button>
  </nav>
 </details>`;
}
function updateAccountHeader() {
 updateFooterSocialIcons();
 const contact=$('footer a[href^="mailto:"]');
 if(contact)contact.href='mailto:'+siteSettings.contactEmail;
 const isMember=currentUser&&currentUser.role!=='admin'&&!currentUser.requiresEmailVerification;
 const homeLink=$('.desktop-nav [data-route="home"]'),shootsLink=$('.desktop-nav [data-route="shoots"]');
 if(homeLink&&shootsLink){
  homeLink.textContent=isMember?'Home':'Discover';
  shootsLink.textContent=isMember?'Discover':'The shoots';
 }
 const mobile=$('#mobile-nav');
 if(mobile){
  mobile.innerHTML=isMember
   ?memberNav(currentUser)+'<a href="#about">Our community</a><button type="button" data-logout class="icon-label">'+uiIcon('logout')+'Sign out</button>'
   :`<a href="#home">Discover</a><a href="#shoots">The shoots</a><a href="#members">Models &amp; photographers</a><a href="#about">Our community</a>
     ${currentUser?`<a href="${currentUser.requiresEmailVerification?'#verify-email':'#admin'}">${currentUser.requiresEmailVerification?'Verify email':'Admin dashboard'}</a>`:'<a href="#login">Sign in</a>'}
     <a href="#saved">Saved shoots</a>`;
 }
 const actions=$('#account-actions');
 if(actions)actions.innerHTML=currentUser?accountMenu(currentUser):'<a class="account-nav" href="#login">Sign in</a><a class="button small" href="#signup">Join us ↗</a>';
 if(currentUser?.id!==notificationBadge.userId){
  if(lockBadgeTimeout)clearTimeout(lockBadgeTimeout);
  notificationBadge={userId:null,count:0,ratings:0,dueSoon:0,locked:0};
 }
 void refreshNotificationBadge();
}
const esc=v=>escapeHTML(v);
const field=(label,name,value='',type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const area=(label,name,value='',extra='')=>`<label>${label}<textarea name="${name}" rows="4" ${extra}>${esc(value)}</textarea></label>`;
const checked=v=>v?'checked':'';
const badge=s=>`<span class="status status-${esc(s)}">${esc(s)}</span>`;
const staffLabels={'super-admin':'Super Admin',admin:'Admin',manager:'Manager',editor:'Editor'};
const hasStaff=permission=>Boolean(currentUser?.staffPermissions?.includes(permission));
const staffPagePermission=page=>({requests:'attendance',operations:'admin-operations',lockouts:'admin-operations','destination-travel':'travel','shoot-preview':'shoots','tester-invites':'admin-operations','settings/maintenance':'settings'})[page]||page||'overview';
const roleLabel=r=>r==='model'?'Model':r==='photographer'?'Photographer':'Administrator';
const formMessage='<p class="form-message" role="status" aria-live="polite"></p>';
function avatar(user,size=''){const p=user.profile||{};return p.avatar?`<img class="member-avatar ${size}" src="/media/${esc(p.avatar)}" alt="${esc(user.name)}">`:`<span class="member-avatar initials ${size}" aria-hidden="true">${esc(user.name?.split(' ').map(n=>n[0]).join('').slice(0,2).toUpperCase()||'SW')}</span>`;}
function page(title,eyebrow,content,description=''){return `<section class="page-heading account-heading"><p class="eyebrow"><span class="dot"></span> ${esc(brandText(eyebrow))}</p><h1>${title}</h1>${description?`<p>${description}</p>`:''}</section>${content}`;}
function supportPage(user,categories) {
 return page('Email <em>support.</em>','SOUTHWEST SHOOT',`<section class="account-narrow work-panel">
  <p class="panel-intro">Your request will be sent from your ${esc(roleLabel(user.role).toLowerCase())} account.</p>
  <form class="platform-form" data-form="support">
   <div class="form-grid">
    ${field('Name','memberName',user.name,'text','readonly disabled')}
    ${field('Reply email','memberEmail',user.email,'email','readonly disabled')}
   </div>
   <label>Problem category<select name="category" required>
    <option value="">Choose a category</option>
    ${Object.entries(categories).map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join('')}
   </select></label>
   ${field('Subject','subject','','text','required maxlength="120"')}
   ${field('Shoot name or booking reference (optional)','reference','','text','maxlength="160"')}
   ${area('Describe the problem','message','','required maxlength="4000"')}
   ${formMessage}<button class="button" type="submit">Send support request ↗</button>
  </form>
 </section>`);
}
function passwordForm(required=false) {
 return `<section class="work-panel"><h2>${required?'Choose your own password.':'Change your password.'}</h2>
  <p class="panel-intro">${required?'Your account uses a temporary password. Choose a new password to continue.':'Changing your password signs out all other sessions.'}</p>
  <form data-form="password" class="platform-form security-form">
   ${field('Current password','current','','password','autocomplete="current-password" required')}
   ${field('New password','password','','password','autocomplete="new-password" minlength="8" maxlength="200" aria-describedby="change-strength-label change-strength-hint" required')}
   ${passwordStrengthMeter('change')}
   ${field('Confirm new password','confirm','','password','autocomplete="new-password" minlength="8" maxlength="200" required')}
   ${formMessage}<button class="button" type="submit">Save new password ↗</button>
  </form></section>`;
}
function nameFields(user, requireLast=false) {
 const [first='',...rest]=(user?.name??'').trim().split(/\s+/);
 const profile=user?.profile??{};
 return field('First name','firstName',profile.firstName??first,'text','required maxlength="50" autocomplete="given-name"')+
  field('Last name','lastName',profile.lastName??rest.join(' '),'text',`maxlength="50" autocomplete="family-name"${requireLast?' required':''}`);
}
const specialtyOptions=['Glamour','Bikini','Swimwear','Boudoir','Beauty','Fashion','Editorial','Portrait','Fitness','Lifestyle','Commercial','Runway','Cosplay','Alternative','Fine Art','Explicit'];
function specialtyFields(profile) {
 const checkedItems=new Set(profile.specialtyList??String(profile.specialties??'').split(',').map(item=>item.trim()).filter(Boolean));
 const choices=[...new Set([...specialtyOptions,...checkedItems])];
 return `<fieldset class="profile-fieldset"><legend>Specialties</legend><div class="specialty-options">${choices.map(item=>
  `<label class="check-label"><input type="checkbox" name="specialty" value="${esc(item)}" ${checked(checkedItems.has(item))}> ${esc(item)}</label>`).join('')}</div></fieldset>`;
}
function numberSelect(label, name, value, min, max, unit) {
 return `<label>${label}<select name="${name}"><option value="">Select ${unit}</option>${Array.from({length:max-min+1},(_,i)=>{
  const number=min+i;
  return `<option value="${number}" ${value!==''&&String(value)===String(number)?'selected':''}>${number} ${unit}</option>`;
 }).join('')}</select></label>`;
}
const cameraBrands=[
 'AGFA','AJA','Apple','ARRI','Bell & Howell','Blackmagic Design','Bolex','Bronica','Canon','Casio','Contax','DJI',
 'Epson','FLIR','Fujifilm','GE','GoPro','Hasselblad','Hewlett-Packard','Hitachi','Holga','Insta360','JVC','Kodak',
 'Konica','Konica Minolta','Kyocera','Leica','Linhof','Lomography','Mamiya','Minolta','Minox','Nikon','Olympus',
 'OM System','Panasonic','Pentax','Phase One','Polaroid','RED','Ricoh','Rollei','Samsung','Sanyo','Sigma','Sony',
 'Tachihara','Toyo','Vivitar','Wista','Xiaomi','Yashica','Zenit','Z CAM','Zeiss'
].sort((a,b)=>a.localeCompare(b));
function cameraEquipmentFields(profile,key){
 const brand=profile.cameraBrand??'',optionsId='camera-brands-'+key;
 return `<fieldset class="profile-fieldset"><legend>${uiIcon('camera')}Camera / equipment</legend><div class="form-grid">
  ${field('Camera brand','cameraBrand',brand,'text',`list="${esc(optionsId)}" maxlength="50" placeholder="Choose or enter a manufacturer"`)}
  <datalist id="${esc(optionsId)}">${cameraBrands.map(name=>`<option value="${esc(name)}"></option>`).join('')}</datalist>
  <div data-camera-model ${brand?'':'hidden'}>${field('Camera model (optional)','cameraModel',profile.cameraModel,'text',`maxlength="69" ${brand?'':'disabled'}`)}</div>
 </div>${!brand&&profile.camera?`<small>Current equipment ${esc(profile.camera)}</small>`:''}</fieldset>`;
}
const bustCups='AAA AA A B C D DD DDD E EE F FF G GG H HH I J JJ K KK L M N O P'.split(' ');
function modelAttributeEditor(profile) {
 return modelAttributes.length?`<fieldset class="profile-fieldset">
  <legend>${uiIcon('profile')}Appearance and sizing</legend>
  <div class="form-grid">${modelAttributes.map(({key,label,icon,options})=>`<label>
   <span class="icon-label">${uiIcon(icon)}${esc(label)}</span><select name="${esc(key)}">
    <option value="">Not specified</option>
    ${options.map(value=>`<option value="${esc(value)}" ${profile[key]===value?'selected':''}>${esc(value)}</option>`).join('')}
   </select></label>`).join('')}</div>
 </fieldset>`:'';
}
function modelSizeFields(profile,preselectDefaults=false) {
 const oldHeight=profile.height?.match(/^(\d)\s*(?:ft|['′])\s*(\d{1,2})\s*(?:in|["″])?$/i);
 const oldSizes=profile.measurements?.match(/^\s*(\d{2,3})\s*[-–/]\s*(\d{2,3})\s*[-–/]\s*(\d{2,3})(?:\s*in)?\s*$/i);
 const preselectMeasurements=preselectDefaults&&!profile.measurements&&
  ['bustInches','waistInches','hipsInches'].every(key=>profile[key]===undefined);
 const preselectBra=preselectDefaults&&profile.bustBand===undefined&&!profile.bustInches&&!profile.measurements;
 const band=profile.bustBand??(preselectBra?36:''),cup=profile.bustCup??(preselectBra?'C':'');
 const sizeOptions=(choices,value)=>choices.map(option=>`<option value="${option}" ${String(option)===String(value)?'selected':''}>${option}</option>`).join('');
 return `<fieldset class="profile-fieldset"><legend>${uiIcon('height')}Height</legend><div class="form-grid">
  ${numberSelect('Feet','heightFeet',profile.heightFeet??oldHeight?.[1]??'',3,8,'ft')}
  ${numberSelect('Inches','heightInches',profile.heightInches??oldHeight?.[2]??'',0,11,'in')}
 </div>${profile.height&&!oldHeight&&profile.heightFeet===undefined?`<small>Current height ${esc(profile.height)}</small>`:''}</fieldset>
 <fieldset class="profile-fieldset"><legend>${uiIcon('weight')}Weight</legend>
  <label>Weight (lbs)<select name="weightLbs">
   <option value="">Select weight</option>
   ${Array.from({length:156},(_,index)=>95+index).map(value=>`<option value="${value}" ${String(profile.weightLbs)===String(value)?'selected':''}>${value} lbs</option>`).join('')}
   <option value="250+" ${profile.weightLbs==='250+'?'selected':''}>250+ lbs</option>
  </select></label>
 </fieldset>
 <fieldset class="profile-fieldset"><legend>${uiIcon('tape')}Measurements (inches)</legend><div class="measurement-fields">
  ${numberSelect('Bust circumference','bustInches',profile.bustInches??oldSizes?.[1]??'',15,100,'in')}
  ${numberSelect('Waist','waistInches',profile.waistInches??oldSizes?.[2]??(preselectMeasurements?39:''),15,100,'in')}
  ${numberSelect('Hips','hipsInches',profile.hipsInches??oldSizes?.[3]??(preselectMeasurements?43:''),15,100,'in')}
 </div><small>Measure bust circumference around the fullest part of your chest.${preselectMeasurements?' Waist and hips start at 39 in and 43 in. Change them to your measurements or leave them blank.':''}</small>
 ${profile.measurements&&!oldSizes&&profile.bustInches===undefined?`<small>Current measurements ${esc(profile.measurements)}</small>`:''}</fieldset>
 <fieldset class="profile-fieldset"><legend class="profile-stat-bra">${uiIcon('bra')}Bra size</legend><div class="form-grid">
  <label>Band (in)<select name="bustBand"><option value="">Select band</option>${sizeOptions(Array.from({length:24},(_,i)=>24+i*2),band)}</select></label>
  <label>Cup<select name="bustCup"><option value="">Select cup</option>${sizeOptions(bustCups,cup)}</select></label>
 </div><small>Enter the band and cup shown on your bra label.${preselectBra?' 36C is preselected. Choose your size or leave both fields blank.':''}</small></fieldset>
 ${modelAttributeEditor(profile)}`;
}
function socialFields(profile) {
 const instagram=profile.instagram?.match(/^https?:\/\/(?:www\.)?instagram\.com\/([a-z0-9._]+)\/?(?:[?#].*)?$/i)?.[1];
 return field('Instagram username','instagramHandle',profile.instagramHandle??instagram??'','text','maxlength="31" autocapitalize="none" spellcheck="false" placeholder="@username"')+
  field('X username','xHandle',profile.xHandle,'text','maxlength="16" autocapitalize="none" spellcheck="false" placeholder="@username"')+
  field('YouTube handle','youtubeHandle',profile.youtubeHandle,'text','maxlength="31" autocapitalize="none" spellcheck="false" placeholder="@username"');
}
function loginPasswordField(){
 return `<div class="login-password">
  <label for="login-password">Password</label>
  <div class="login-password-control">
   <input id="login-password" name="password" type="password" autocomplete="current-password" maxlength="200" required aria-describedby="login-feedback">
   <button class="login-eye" type="button" data-login-eye aria-label="Show password" title="Show password" aria-controls="login-password">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">
     <path d="M2 12C4.6 6.8 8 4.5 12 4.5S19.4 6.8 22 12c-2.6 5.2-6 7.5-10 7.5S4.6 17.2 2 12Z"/>
     <circle cx="12" cy="12" r="3.25"/><path class="eye-slash" d="M3 3l18 18"/>
    </svg>
   </button>
  </div>
  <p id="login-feedback" class="form-message" role="status" aria-live="polite" aria-atomic="true"></p>
 </div>`;
}
function toggleLoginPassword(button){
 const input=button.form.elements.namedItem('password');
 const show=input.type==='password';
 input.type=show?'text':'password';
 button.setAttribute('aria-label',button.title=show?'Hide password':'Show password');
}
function authPage(kind){const signup=kind==='signup';return `<section class="auth-layout"><div class="auth-story"><p class="eyebrow"><span class="dot"></span> THE ${esc(siteTitle())} COMMUNITY</p><h1>${signup?'Your people.<br>Your next <em>chapter.</em>':'Back to<br><em>creating.</em>'}</h1><p>${signup?'A space for models and photographers to connect, build a portfolio, and join the next shoot.':'Your profile, shoot requests, and creative connections. Right where you left them.'}</p><img src="assets/hero.jpg" alt="South Mountain, Arizona"><span>ROOTED IN ARIZONA. BUILT AROUND YOU.</span></div><div class="auth-card"><p class="eyebrow">${signup?'MAKE YOURSELF AT HOME':'WELCOME BACK'}</p><h2>${signup?'Join the community.':'Sign in.'}</h2><form class="platform-form" data-form="${kind}">${signup?`<div class="form-grid">${nameFields(undefined,true)}</div>${field('Referral code (optional)','referral',typeof location!=='undefined'&&location.search?new URLSearchParams(location.search).get('ref')||'':'','text','maxlength="60"')}`:''}${field('Email address','email','','email','autocomplete="email" required')}${signup?`<label>I’m joining as<select name="role" required><option value="model">Model</option><option value="photographer">Photographer</option></select></label>`:''}${signup?field('Password','password','','password','autocomplete="new-password" minlength="8" maxlength="200" required'):loginPasswordField()}${signup?'<label class="check-label"><input type="checkbox" name="marketing"> Email me shoot offers and promotions</label><small>Use at least 8 characters. An admin reviews every new account.</small>':''}${signup?formMessage:''}<button class="button" type="submit">${signup?'Create my account':'Sign in'} ↗</button></form><p class="auth-switch">${signup?'Already part of the community? <a href="#login">Sign in</a>':'New around here? <a href="#signup">Create an account</a>'}</p>${signup?'':`<p class="help-copy">Forgot your password? <a href="#forgot-password">Send a reset link</a>.</p>`}</div></section>`;}
function profileForm() {
 const p=currentUser.profile??{},model=currentUser.role==='model';
 return `<section class="work-panel"><div class="panel-heading"><div><p class="eyebrow">YOUR PUBLIC PROFILE</p><h2>Make your introduction.</h2></div><div data-profile-avatar>${avatar(currentUser)}</div></div>
  <p class="panel-intro">You choose when your profile is public. Admin approval is also required before it appears in the directory.</p>
  <label class="upload-label">Change profile photo<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="avatar"></label>
  <p class="form-message" id="upload-status" role="status"></p>
  <form class="platform-form" data-form="profile">
   <div class="form-grid">${nameFields(currentUser)}${locationField(p.location,'profile')}</div>
   ${specialtyFields(p)}${area('About you','bio',p.bio,'maxlength="2500"')}${model?modelSizeFields(p,true):cameraEquipmentFields(p,'profile')}
   <div class="form-grid">${field('Website','website',p.website,'url','placeholder="https://…"')}${field('Portfolio website','portfolioUrl',p.portfolioUrl,'url','placeholder="https://…"')}${socialFields(p)}</div>
   <label class="check-label"><input type="checkbox" name="available" ${checked(p.available)}> Available for collaborations</label>
   <label class="check-label"><input type="checkbox" name="published" ${checked(p.published)}> Publish my profile after admin approval</label>
   ${formMessage}<button class="button" type="submit">Save my profile ↗</button>
  </form></section>`;
}
const portfolioPhotoLimit=role=>role==='model'?10:3;
function portfolioThumbnail(ref,name,index){
 const title=`Portfolio photo ${index+1} by ${name}`;
 return `<button type="button" class="portfolio-thumbnail" data-view-portfolio="${esc(ref)}" data-photo-title="${esc(title)}"
  aria-label="View ${esc(title)} at full size" aria-haspopup="dialog">
  <img src="/media/${encodeURIComponent(ref)}" alt="" loading="lazy">
 </button>`;
}
function portfolioPanel(){
 const p=currentUser.profile||{},photos=p.portfolio??[],limit=portfolioPhotoLimit(currentUser.role);
 return `<section class="work-panel">
  <h2>Selected work</h2>
  <p class="panel-intro">Add up to ${limit} portfolio photos (${photos.length} uploaded), plus a separate profile photo. Crop JPEG, PNG or WebP images up to 30 MB. Photos are automatically compressed for storage.</p>
  <div class="avatar-editor">${avatar(currentUser)}
   <label class="upload-label">Upload profile photo<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="avatar"></label>
   ${p.avatar?'<button type="button" class="quiet-button" data-remove-avatar aria-haspopup="dialog">Remove photo</button>':''}
  </div>
  ${photos.length>1?'<p class="help-copy">Drag a photo using its grip to reorder it. Changes save automatically.</p>':''}
  <div class="portfolio-grid" data-portfolio-gallery data-portfolio-reorder>${photos.map((ref,index)=>`<div data-portfolio-item="${esc(ref)}">
   ${portfolioThumbnail(ref,currentUser.name,index)}
   <button type="button" data-remove-portfolio="${esc(ref)}" aria-haspopup="dialog" aria-label="Remove portfolio photo ${index+1}">×</button>
   ${photos.length>1?`<div class="portfolio-order-controls">
    <button type="button" data-move-portfolio="earlier" aria-label="Move photo ${index+1} earlier" ${index===0?'disabled':''}>←</button>
    <span data-portfolio-drag title="Drag to reorder" aria-hidden="true">⠿</span>
    <button type="button" data-move-portfolio="later" aria-label="Move photo ${index+1} later" ${index===photos.length-1?'disabled':''}>→</button>
   </div>`:''}
  </div>`).join('')}</div>
  ${photos.length<limit?'<label class="upload-label">+ Add portfolio photo<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="portfolio"></label>':`<p class="help-copy">Remove a photo to make room. Selected work has ${limit} upload slots.</p>`}
  <p class="form-message" id="upload-status" role="status"></p>
  <dialog id="photo-delete-dialog" class="photo-delete-dialog" aria-labelledby="photo-delete-title" aria-describedby="photo-delete-description"></dialog>
 </section>`;
}
function photoRemovalConfirmation(kind,id){
 const label=kind==='avatar'?'profile photo':'portfolio photo';
 return `<h2 id="photo-delete-title">Remove ${label}?</h2>
  <img class="photo-delete-preview" src="/media/${encodeURIComponent(id)}" alt="Photo to remove">
  <p id="photo-delete-description">The photo will be removed from your profile. Its stored file will be permanently deleted if no other profile references remain.</p>
  <form class="platform-form" data-form="photo-delete" data-kind="${kind}" data-id="${esc(id)}">
   ${formMessage}
   <div class="form-actions">
    <button type="button" class="quiet-button" data-close autofocus>Cancel</button>
    <button type="submit" class="quiet-button danger">Remove photo</button>
   </div>
  </form>`;
}
function paymentLabel(payment) {
 if (payment.status === 'paid') {
  if (payment.refunded_cents === payment.amount_cents) return 'Refunded';
  if (payment.refunded_cents > 0) return 'Partially refunded';
  return 'Paid';
 }
 return payment.status === 'expired' ? 'Checkout expired' : 'Awaiting payment';
}
function requestPayment(request) {
 const payment = request.payment;
 const amount = payment?.amount_cents ?? request.admissionCents;
 if (!amount || (request.status!=='approved'&&!(request.automatic&&request.status==='pending'))) return '';
 if (payment?.status === 'paid') return `<p>${paymentLabel(payment)} · ${formatPrice(amount)}</p>`;
 if (request.event.status !== 'published' || Date.parse(request.event.startsAt) <= Date.now()) return '<p>Payments closed</p>';
 if (!request.paymentsEnabled) return `<p>${formatPrice(amount)} · Online payments unavailable</p>`;
 if(request.automatic&&request.status==='pending'&&payment?.status==='expired')return `<button class="button small" data-rebook="${esc(request.event_id)}">Request the spot again ↗</button>`;
 return `<a class="button small" href="#checkout/${encodeURIComponent(request.id)}">Pay ${formatPrice(amount)} ↗</a>`;
}
const transactionDate=new Intl.DateTimeFormat('en-US',{
 dateStyle:'medium',timeStyle:'short',timeZone:'America/Phoenix'
});
function transactionTime(value) {
 const date=new Date(value);
 return value&&Number.isFinite(date.getTime())?`<time datetime="${date.toISOString()}">${esc(transactionDate.format(date))} AZ</time>`:'';
}
function invoiceQr(request) {
 if(!request.invoiceQr)return '';
 return `<figure class="transaction-qr">
  <img src="${esc(request.invoiceQr)}" alt="QR code to open this invoice" width="132" height="132" loading="lazy">
  <figcaption>Show this QR at shoot check-in or scan to open your invoice. Sign-in is required.</figcaption>
 </figure>`;
}
function transactionDetails(request) {
 const {event,payment}=request;
 const refunded=Number(payment.refunded_cents);
 const paid=payment.status==='paid';
 const fields=[
  ['Amount',formatPrice(payment.amount_cents)+' USD'],
  ['Payment status',esc(paymentLabel(payment))],
  ['Admission',esc(roleLabel(currentUser.role))],
  ['Booking status',badge(request.status)],
  ['Checkout started',transactionTime(payment.created)],
  ['Last updated',transactionTime(payment.updated)],
  ['Booking reference',esc(request.id)]
 ];
 if(payment.service_fee_cents||payment.processing_fee_cents!=null){
  const discount=payment.discount_cents??0;
  const subtotal=payment.amount_cents-payment.service_fee_cents-(payment.processing_fee_cents??0)+discount;
  const villa=request.villaCents;
  const breakdown=villa==null?[['Admission subtotal',formatPrice(subtotal)+' USD']]:[
   ['Shoot admission',formatPrice(subtotal-villa)+' USD'],['Host villa lodging',formatPrice(villa)+' USD'],
   ['Subtotal',formatPrice(subtotal)+' USD']
  ];
  if(discount)breakdown.push(['Discount'+(payment.discount_code?' · '+esc(payment.discount_code):''),'−'+formatPrice(discount)+' USD']);
  if(payment.service_fee_cents)breakdown.push(['Service fee',formatPrice(payment.service_fee_cents)+' USD']);
  if(payment.processing_fee_cents)breakdown.push(['Processing fee',formatPrice(payment.processing_fee_cents)+' USD']);
  fields.splice(1,0,...breakdown);
 }
 if(refunded>0)fields.splice(2,0,['Refunded',formatPrice(refunded)+' USD'],['Net paid',formatPrice(payment.amount_cents-refunded)+' USD']);
 if(event.location)fields.splice(2,0,['Location',esc(event.location)]);
 return `<div class="transaction-details">
  <div>${eventScheduleMarkup(event)}${event.description?`<p class="transaction-description">${esc(brandText(event.description))}</p>`:''}
   <dl class="transaction-facts">${fields.filter(([,value])=>value).map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
   ${paid?'':requestPayment(request)}
  </div>
  ${invoiceQr(request)}
 </div>`;
}
const ledgerDateFormat=new Intl.DateTimeFormat('en-US',{month:'numeric',day:'numeric',year:'numeric',timeZone:'America/Phoenix'});
function ledgerDate(value,timeZone) {
 const date=new Date(value);
 if(!value||!Number.isFinite(date.getTime()))return '—';
 const formatter=timeZone?new Intl.DateTimeFormat('en-US',{month:'numeric',day:'numeric',year:'numeric',timeZone}):ledgerDateFormat;
 return `<time datetime="${date.toISOString()}">${formatter.format(date)}</time>`;
}
function ledgerTable(label,columns,rows) {
 return `<div class="admin-payment-scroll" tabindex="0" role="region" aria-label="${esc(label)}">
  <table class="admin-payment-table"><thead><tr>${columns.map(column=>`<th scope="col">${esc(column)}</th>`).join('')}</tr></thead>
  <tbody>${rows}</tbody></table>
 </div>`;
}
const ratingsComplete=request=>request.ratingSubmitted===true&&!(request.peerRatingsPending>0);
const ratingsPending=request=>!request.ratingExpired&&(request.ratingSubmitted===false||request.peerRatingsPending>0);
const ratingDueSoon=request=>ratingsPending(request)&&Number.isFinite(request.ratingDaysRemaining)&&request.ratingDaysRemaining<=14;
function ratingDeadline(request){
 if(!request.ratingDueOn)return '';
 const date=new Date(request.ratingDueOn+'T00:00:00Z');
 const formatted=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(date);
 const days=request.ratingDaysRemaining;
 return ratingDueSoon(request)?(days===0?'Due today':days===1?'Due tomorrow':`Due in ${days} days`)+` · ${formatted}`:`Due ${formatted}`;
}
function ratingAlertMarkup(requests){
 const pending=requests.filter(ratingsPending);
 if(!pending.length)return '';
 const urgent=pending.filter(ratingDueSoon);
 return `<aside class="rating-alert ${urgent.length?'rating-alert-urgent':''}" role="status">
  <div><strong>${pending.length} ${pending.length===1?'shoot has':'shoots have'} pending ratings</strong>
   <p>${urgent.length?`${urgent.length} ${urgent.length===1?'shoot is':'shoots are'} due within 14 days. `:""}Please submit your feedback before the 3-month rating period expires.</p></div>
  <a class="quiet-button" href="#dashboard/requests/ratings">Complete ratings ↗</a>
 </aside>`;
}

function signedReleaseTable(copies){
 if(!copies.length)return '<p>No signed release forms yet.</p>';
 const rows=[...copies].sort((a,b)=>String(b.signed_at).localeCompare(String(a.signed_at))||b.version-a.version).map(copy=>`<tr>
  <td>${esc(brandText(copy.eventTitle))}</td>
  <td>${esc(copy.title)} <small class="rating-event-date">Version ${esc(copy.version)}</small></td>
  <td>${transactionTime(copy.signed_at)||'—'}</td>
  <td><a href="${esc(copy.downloadUrl)}" download>Download PDF ↗</a></td>
 </tr>`).join('');
 return ledgerTable('Signed release forms',['Shoot','Release','Signed','Download'],rows);
}

function confirmedBooking(request){
 if(request.status!=='approved'||request.cancellation)return false;
 const payment=request.payment;
 return payment?payment.status==='paid'&&(payment.refunded_cents??0)<payment.amount_cents:!request.admissionCents;
}
function eventPass(request){
 if(!request.checkinQr||!confirmedBooking(request)||request.isPastShoot)return '';
 return `<button type="button" class="button small" data-event-pass>Show QR pass</button>
  <template><section class="member-pass">
   <p class="eyebrow">My event pass</p><h2 id="request-status-title">${esc(brandText(request.event.title))}</h2>
   <img src="${esc(request.checkinQr)}" width="260" height="260" alt="Check-in QR code">
   <strong>${esc(currentUser.name)}</strong>
   <p>${request.checkedInAt?'Checked in':'Show this code at check-in'}</p>
   ${request.release?.canSign&&!request.release.signed?' <p>Sign your release before check-in.</p>':''}
  </section></template>`;
}
function shootCountdown(event){
 const start=Date.parse(event.startsAt),now=Date.now();
 const dateOnly=/^\d{4}-\d{2}-\d{2}$/.test(event.startsAt);
 if(!dateOnly&&start<=now)return 'In progress';
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:event.timeZone||'America/Phoenix',year:'numeric',month:'2-digit',day:'2-digit'});
 const startDay=dateOnly?event.startsAt:day.format(start);
 const days=(Date.parse(startDay)-Date.parse(day.format(now)))/86_400_000;
 return days<0?'In progress':days===0?'Today':days===1?'Tomorrow':`In ${days} days`;
}
function nextShootCard(request){
 if(!request)return `<section class="member-panel member-empty">
  <div><h2>My next shoot</h2><p>You have no upcoming confirmed shoots.</p></div>
  <a class="button small" href="#shoots">Browse shoots ↗</a></section>`;
 const {event}=request,url='/shoots/'+encodeURIComponent(event.id);
 return `<section class="member-panel next-shoot">
  ${event.image?`<a class="next-flyer" href="${url}"><img src="${esc(asset(event.image))}" alt="${esc(brandText(event.title))} flyer"></a>`:''}
  <div class="next-info">
   <div class="next-label"><span class="eyebrow">My next shoot</span><strong>${shootCountdown(event)}</strong></div>
   <h2><a href="${url}">${esc(brandText(event.title))}</a></h2>
   <span class="booking-confirmed">✓ ${request.checkedInAt?'Checked in':'Confirmed'}</span>
   <div class="next-meta">${uiIcon('calendar')}<div>${eventScheduleMarkup(event)}</div></div>
   ${event.location?`<div class="next-meta">${uiIcon('pin')}${esc(event.location)}</div>`:''}
   <div class="dashboard-actions">
    ${eventPass(request)}
    <button type="button" class="quiet-button" data-view-request-status="${esc(request.id)}">View booking</button>
    ${request.invoiceQr?`<a class="member-link" href="#invoice/${encodeURIComponent(request.id)}">Open invoice</a>`:''}
    ${event.category==='Destination'?`<a class="member-link" href="${url}">Travel details ↗</a>`:''}
   </div>
  </div></section>`;
}
function memberTasks(requests){
 const rows=[];
 for(const request of requests){
  const {payment,event}=request;
  const title=esc(brandText(event.title));
  if(!request.cancellation&&(!payment||payment.status==='pending'||payment.status==='expired'&&!request.automatic)&&isOpen(event)){
   const action=requestPayment(request);
   if(action)rows.push(`<li><div><small>Payment</small>${title}</div>${action}</li>`);
  }
  if(request.release?.canSign&&!request.release.signed){
   rows.push(`<li><div><small>Release form</small>${title}</div><a class="quiet-button" href="#invoice/${encodeURIComponent(request.id)}">Sign release</a></li>`);
  }
  if(ratingsPending(request)){
   rows.push(`<li><div><small>Rating${request.ratingDueOn?' · '+esc(ratingDeadline(request)):''}</small>${title}</div>
    <button type="button" class="quiet-button" data-open-request-rating="${esc(request.id)}">Rate shoot</button></li>`);
  }
 }
 if(!rows.length)return '';
 return `<section class="member-panel member-tasks"><h2>Action required</h2>
  <ul>${rows.join('')}</ul></section>`;
}
function profileProgress(user,publicMember){
 const p=user.profile??{};
 const fields=[
  ['Profile photo',p.avatar,'portfolio'],['Location',p.location],['Bio',p.bio?.trim()],
  ['Specialties',p.specialtyList?.length||p.specialties],['Portfolio photo',p.portfolio?.length,'portfolio'],
  user.role==='model'?['Height',p.height||p.heightFeet]:['Camera brand',p.cameraBrand||p.camera]
 ];
 const missing=fields.filter(([,value])=>!value);
 const percent=Math.round(100*(fields.length-missing.length)/fields.length);
 return `<section class="member-panel member-progress">
  <div><h2>Profile completion</h2><strong>${percent}%</strong></div>
  <progress value="${percent}" max="100" aria-label="Profile completion"></progress>
  ${missing.length?`<p>Still to add</p><ul>${missing.map(([label,,target])=>`<li><a href="#dashboard/${target||'profile'}">${label} ↗</a></li>`).join('')}</ul>`:'<p>All six profile items are complete.</p>'}
  <div class="dashboard-actions">
   <a class="member-link" href="${esc(publicMember?.profileUrl||'/#dashboard/preview')}" target="_blank" rel="noopener noreferrer">View Profile ↗</a>
   <a class="member-link" href="#dashboard/profile">Edit Profile</a>
   <a class="member-link" href="#dashboard/portfolio">Manage Photos</a>
  </div></section>`;
}
function recommendedShoots(catalog,requests,user){
 const reserved=new Set(requests.filter(r=>['approved','pending'].includes(r.status)).map(r=>r.event.id));
 const [city,state]=String(user.profile?.location||'').toLowerCase().split(',').map(s=>s.trim());
 const rank=event=>{
  const parts=String(event.location||'').toLowerCase().split(',').map(s=>s.trim());
  if(city&&parts.includes(city)&&(!state||parts.includes(state)))return 2;
  return state&&parts.includes(state)?1:0;
 };
 return catalog.filter(event=>isOpen(event)&&!reserved.has(event.id)&&!event.alreadyAttending&&!event.bookingCancelled
  &&!event.availability?.[user.role+'Full']&&!['waiting','offered'].includes(event.waitlist?.status))
  .sort((a,b)=>rank(b)-rank(a)||Date.parse(a.startsAt)-Date.parse(b.startsAt)).slice(0,3);
}
function memberDashboard(requests,user,publicMember,catalog=[]){
 const active=requests.filter(({event,isPastShoot})=>event.status==='published'&&
  !(isPastShoot??(Date.parse(event.endsAt||event.startsAt)<=Date.now())))
  .sort((a,b)=>Date.parse(a.event.startsAt)-Date.parse(b.event.startsAt));
 const next=active.find(confirmedBooking);
 const reviewing=active.filter(request=>request.status==='pending'&&!request.automatic).length;
 const recommendations=recommendedShoots(catalog,requests,user);
 const signed=requests.flatMap(request=>(request.releaseCopies??[]).map(copy=>({...copy,eventTitle:copy.eventTitle||request.event.title})));
 const firstName=user.profile?.firstName||user.name?.trim().split(/\s+/)[0];
 return `<div class="member-dashboard">
  <header class="member-welcome"><h1>${firstName?`Welcome, ${esc(firstName)}`:'Welcome back'}</h1>
   ${reviewing?`<a class="member-link" href="#dashboard/requests/pending">${reviewing} awaiting review ↗</a>`:
    '<a class="member-link" href="#dashboard/requests">My Shoots ↗</a>'}</header>
  ${nextShootCard(next)}
  <div class="member-summary">${memberTasks(requests)}${profileProgress(user,publicMember)}</div>
  ${recommendations.length?`<section class="member-discover">
   <div class="panel-heading"><h2>Upcoming shoots for you</h2><a class="member-link" href="#shoots">View all ↗</a></div>
   <div class="member-picks">${recommendations.map(event=>`<a href="/shoots/${encodeURIComponent(event.id)}">
    ${event.image?`<img src="${esc(asset(event.image))}" alt="" loading="lazy">`:''}
    <div><small>${esc(eventDate(event))}</small><strong>${esc(brandText(event.title))}</strong><span>${esc(event.location)}</span></div>
   </a>`).join('')}</div>
  </section>`:''}
  ${signed.length?`<details class="member-panel member-documents"><summary>Signed release forms (${signed.length})</summary>
   ${signedReleaseTable(signed)}<a class="member-link" href="#dashboard/releases">All release forms ↗</a></details>`:''}
 </div>`;
}
function memberPayments(requests) {
 const transactions=requests.filter(request=>request.payment).sort((a,b)=>Date.parse(b.payment.created)-Date.parse(a.payment.created));
 return `<section class="work-panel"><h2>Payments &amp; transactions</h2>
  ${currentUser.id?.startsWith('model-qa-')&&sitePaymentsTestMode?'<button type="button" class="quiet-button" data-repeat-model-test>Run another model test</button>':''}
  ${transactions.length?ledgerTable('My payment transactions',['Date','Event','Amount','Status','Actions'],transactions.map(request=>{
   const {event,payment}=request, receiptId='receipt-'+esc(request.id);
   return `<tr><td>${ledgerDate(payment.created)}</td><td>${esc(brandText(event.title))}</td><td>${formatPrice(payment.amount_cents)}</td>
    <td>${esc(paymentLabel(payment))}${Number(payment.live_mode)===0?' · Stripe test':''}</td>
    <td><div class="ledger-actions">
     ${payment.status==='paid'?'':requestPayment(request)}
     <a href="#invoice/${encodeURIComponent(request.id)}">Open invoice ↗</a>
     ${request.invoiceQr?`<button type="button" data-view-receipt aria-expanded="false" aria-controls="${receiptId}">View QR</button>`:''}
    </div></td></tr>
    ${request.invoiceQr?`<tr id="${receiptId}" class="ledger-receipt" hidden><td colspan="5">${invoiceQr(request)}</td></tr>`:''}`;
  }).join('')):'<div class="empty"><h3>No transactions yet</h3><p>Payments for your shoots will appear here.</p><a href="#shoots" class="button">Explore shoots ↗</a></div>'}
 </section>`;
}
let stripeScript,activeStripeCheckout;
function stopStripeCheckout() {
 activeStripeCheckout?.destroy();
 activeStripeCheckout=null;
}
function loadStripeJs() {
 if(window.Stripe)return Promise.resolve(window.Stripe);
 stripeScript??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://js.stripe.com/endive/stripe.js';
  script.onload=()=>window.Stripe?resolve(window.Stripe):reject(new Error('Stripe could not load.'));
  script.onerror=()=>{script.remove();reject(new Error('Stripe could not load.'));};
  document.head.append(script);
 }).catch(error=>{stripeScript=null;throw error;});
 return stripeScript;
}
let capturedDiscount='';
function captureDiscountLink() {
 const url=new URL(location.href);
 if(!url.searchParams.has('discount'))return;
 capturedDiscount=(url.searchParams.get('discount')||'').slice(0,33);
 try {sessionStorage.setItem('sw-discount-code',capturedDiscount);}catch{}
 url.searchParams.delete('discount');
 history.replaceState(null,'',url);
}
function takeDiscountLink() {
 let code=capturedDiscount;
 capturedDiscount='';
 try{
  code=sessionStorage.getItem('sw-discount-code')||code;
  sessionStorage.removeItem('sw-discount-code');
 }catch{}
 return code;
}
function checkoutPage(request,{role=currentUser.role,previewLinks}={}) {
 const {event,payment}=request;
 const total=payment?.amount_cents??request.admissionCents;
 const fee=payment?.service_fee_cents??0;
 const processing=payment?.processing_fee_cents;
 const discount=payment?.discount_cents??0,villa=request.villaCents;
 const subtotal=total-fee-(processing??0)+discount;
 return page('Complete your <em>booking.</em>',previewLinks?'PRIVATE CHECKOUT PREVIEW':'CHECKOUT',`${previewLinks??''}<section class="booking-checkout">
  <div class="work-panel booking-summary"><p class="eyebrow">YOUR RESERVATION</p><h2>${esc(brandText(event.title))}</h2>
   <div>${eventScheduleMarkup(event)}</div>${previewLinks&&!event.startsAt?'<p>Dates to be announced</p>':''}${event.location?`<p>${esc(event.location)}</p>`:''}
   <dl><div class="booking-admission"><dt>${esc(roleLabel(role))} admission</dt><dd data-checkout-admission>${formatPrice(subtotal-(villa??0))}</dd></div>
   ${villa!=null?`<div><dt>Host villa lodging</dt><dd>${formatPrice(villa)}</dd></div>
    <div><dt>Subtotal</dt><dd data-checkout-subtotal>${formatPrice(subtotal)}</dd></div>`:''}
   <div data-checkout-discount ${discount?'':'hidden'}><dt>Discount</dt><dd>−${formatPrice(discount)}</dd></div>
   <div data-checkout-fee ${fee?'':'hidden'}><dt>Service fee</dt><dd>${formatPrice(fee)}</dd></div>
   <div data-checkout-processing ${processing!=null?'':'hidden'}><dt>Processing fee</dt><dd>${formatPrice(processing??0)}</dd></div>
   <div class="booking-total"><dt>Total</dt><dd data-payment-total>${formatPrice(total)} USD</dd></div></dl>
   ${previewLinks?'<p>Sample reservation for this unpublished shoot.</p>':`<form class="platform-form checkout-discount-form" data-form="checkout-discount" data-id="${esc(request.id)}">
    ${field('Discount code','discountCode',payment?.discount_code||'','text','maxlength="32" autocomplete="off" required')}
    <div class="form-actions"><button class="quiet-button" type="submit">Apply code</button>
     ${payment?.discount_code?'<button class="quiet-button" type="submit" name="remove" formnovalidate>Remove code</button>':''}</div>
    ${formMessage}
   </form>
   <p>${request.automatic?'Your spot is held during checkout and confirmed when payment succeeds.':'Your booking is awaiting payment.'}</p>
   <a class="text-button" href="#dashboard/payments">My payments ↗</a>`}
  </div>
  <div class="work-panel booking-payment"><h2>Payment</h2>
   ${request.paymentsTestMode?'<p class="notice">Stripe test mode. No money is collected.</p>':''}
   ${previewLinks?`<div class="booking-payment-form booking-preview-payment">
    <div class="booking-preview-card" aria-label="Sample card fields">
     <span>Card number</span><div>1234 1234 1234 1234</div>
     <span>Expiration · Security code</span><div>MM / YY · CVC</div>
    </div>
    <p class="help-copy">Preview only. No booking or charge is created.</p>
    <button type="button" class="button" disabled>Pay ${formatPrice(total)}</button>
   </div>`:`<form class="booking-payment-form" data-payment-form>
    <div data-stripe-checkout aria-label="Card details"></div>
    <p data-checkout-status role="status" aria-live="polite">Loading secure payment…</p>
    <button type="submit" class="button" data-payment-submit disabled>Pay ${formatPrice(total)}</button>
    <p class="checkout-disclaimer">By paying, you agree to the cancellation policy. Refunds are based on the total paid and the time before the shoot starts. More than 60 days: 100%. Over 30 days and up to 60 days: 75%. 30 days or less, before the shoot starts: 50%.</p>
   </form>`}
  </div>
 </section>`);
}

function draftCheckoutLinks(event,role,includeVilla){
 const path='#admin/shoot-preview/'+encodeURIComponent(event.id);
 return `<nav class="form-actions draft-checkout-nav" aria-label="Draft checkout previews">
  <a class="quiet-button" href="${path}">Draft event</a>
  ${['model','photographer'].map(option=>`<a class="quiet-button" href="${path}/${option}${includeVilla===false?'/admission':''}"
   ${role===option?'aria-current="page"':''}>${roleLabel(option)} checkout</a>`).join('')}
  ${role&&event.destinationTravel?.villa?.[role]?.spots?`<a class="quiet-button" href="${path}/${role}${includeVilla?'/admission':''}">
   ${includeVilla?'Preview admission only':'Preview with villa'}</a>`:''}
 </nav>`;
}
function draftCheckoutPreview(event,role,checkoutFees,includeVilla){
 const admission=admissionPrice(event,role),villa=event.destinationTravel?.villa?.[role];
 const villaCents=includeVilla&&villa?.spots>0?villa.priceCents:undefined;
 const subtotal=admission+(villaCents??0),fee=subtotal?checkoutFees.serviceCents:0;
 const processing=Math.round(subtotal*checkoutFees.processingBps/10000);
 const sample={event,villaCents,payment:{amount_cents:subtotal+fee+processing,service_fee_cents:fee,processing_fee_cents:processing}};
 return checkoutPage(sample,{role,previewLinks:draftCheckoutLinks(event,role,includeVilla)});
}
async function mountBookingCheckout(requestId,hash) {
 const target=$('[data-stripe-checkout]');
 const status=$('[data-checkout-status]');
 const form=$('[data-payment-form]');
 const button=$('[data-payment-submit]');
 const total=$('[data-payment-total]');
 if(!target||!status||!form||!button||!total)return;
 try{
  const linkedCode=takeDiscountLink();
  let payment;
  if(linkedCode){
   try {
    payment=await api('/api/billing/checkout','POST',{requestId,discountCode:linkedCode});
    if(target.isConnected){
     notify('Discount code applied.');
     stopStripeCheckout();
     await renderAccountPage(hash);
    }
    return;
   }catch(error){if(target.isConnected)notify(error.message,'warning');}
  }
  payment=await api('/api/billing/checkout','POST',{requestId});
  if(!target.isConnected)return;
  if(Number.isInteger(payment.totalCents)){
   total.textContent=formatPrice(payment.totalCents)+' USD';
   const subtotal=payment.totalCents-payment.serviceFeeCents-payment.processingFeeCents+(payment.discountCents??0);
   $('[data-checkout-admission]').textContent=formatPrice(subtotal-(payment.villaCents??0));
   const subtotalText=$('[data-checkout-subtotal]');
   if(subtotalText)subtotalText.textContent=formatPrice(subtotal);
   const fee=$('[data-checkout-fee]'),processing=$('[data-checkout-processing]');
   $('dd',fee).textContent=formatPrice(payment.serviceFeeCents);
   $('dd',processing).textContent=formatPrice(payment.processingFeeCents);
   fee.hidden=!payment.serviceFeeCents;
   processing.hidden=!payment.processingFeeCents;
   const discount=$('[data-checkout-discount]');
   if(discount){
    discount.hidden=!payment.discountCents;
    $('dd',discount).textContent='−'+formatPrice(payment.discountCents??0);
   }
  }
  if(!payment.publishableKey||!payment.clientSecret)throw new Error('On-site checkout is temporarily unavailable.');
  const Stripe=await loadStripeJs();
  if(!target.isConnected)return;
  const checkout=Stripe(payment.publishableKey).initCheckoutElementsSdk({
   clientSecret:Promise.resolve(payment.clientSecret),
   elementsOptions:{appearance:{
    theme:'night',
    variables:{
     colorPrimary:'#f67b25',colorBackground:'#252321',colorText:'#f5f2eb',
     colorDanger:'#ff9d93',fontFamily:'Barlow, Arial, sans-serif',borderRadius:'4px'
    },
    rules:{
     '.Input':{border:'1px solid #6b6058',boxShadow:'none'},
     '.Input:focus':{border:'1px solid #f67b25',boxShadow:'0 0 0 1px #f67b25'},
     '.Label':{fontWeight:'600'}
    }
   }}
  });
  const result=await checkout.loadActions();
  if(!target.isConnected)return;
  if(result.type!=='success')throw new Error(result.error?.message||'The payment form could not load.');
  const {actions}=result;
  let confirming=false;
  let canConfirm=false;
  function updatePayment(session) {
   const amount=session.total.total.amount;
   total.textContent=amount;
   button.textContent=confirming?'Confirming payment…':'Pay '+amount;
   canConfirm=session.canConfirm;
   button.disabled=!canConfirm||confirming;
  }
  checkout.on('change',updatePayment);
  const card=checkout.createPaymentElement();
  activeStripeCheckout=card;
  card.mount(target);
  updatePayment(actions.getSession());
  status.textContent='';
  form.addEventListener('submit',async event=>{
   event.preventDefault();
   if(!canConfirm||confirming||form.dataset?.discountApplying)return;
   confirming=true;
   updatePayment(actions.getSession());
   status.textContent='';
   try{
    const confirmation=await actions.confirm({redirect:'if_required'});
    if(confirmation.type==='error')throw new Error(confirmation.error.message);
    if(location.hash.slice(1)===hash)location.hash='invoice/'+encodeURIComponent(requestId);
   }catch(error){
    status.textContent=error.message||'Payment could not be confirmed. Please try again.';
    confirming=false;
    updatePayment(actions.getSession());
   }
  });
 }catch(error){
  if(!target.isConnected)return;
  status.textContent=error.message;
  const link=document.createElement('a');
  link.href='#invoice/'+encodeURIComponent(requestId);
  link.className='text-button';
  link.textContent='View booking status ↗';
  target.replaceChildren(link);
 }
}
const ratingSteps=request=>[{key:'event',submitted:request.ratingSubmitted,target:null},
 ...(request.peerRatingTargets??[]).map(target=>({key:'peer:'+target.id,submitted:target.submitted,target}))];
function ratingWizardState(request){
 const {id,ratingSubmitted,peerRatingTargets,peerRatingsPending,ratingDueOn,ratingDaysRemaining,ratingExpired}=request;
 return {id,ratingSubmitted,peerRatingTargets,peerRatingsPending,ratingDueOn,ratingDaysRemaining,ratingExpired};
}
function shootRatingCard(request,step,preview,moreSteps){
 const target=step.target,label=target?`Rate ${esc(target.name)}`:'Rate this shoot';
 const radioName=preview?'preview-stars-'+(request.id||'event')+'-'+(target?.id||'event'):'stars';
 const choices=Array.from({length:10},(_,index)=>{
  const stars=(index+1)/2;
  return `<label class="shoot-rating-step"><input type="radio" name="${esc(radioName)}" value="${stars}"
   aria-label="${stars} ${stars===1?'star':'stars'}" required><span aria-hidden="true">★</span></label>`;
 }).join('');
 return `${preview?'<div class="platform-form shoot-rating-form">':`<form class="platform-form shoot-rating-form" data-form="shoot-rating" data-id="${esc(request.id)}"
  ${target?`data-target-user-id="${esc(target.id)}"`:''}>`}
  <fieldset><legend>${label}</legend>
   ${target?`<div class="rating-attendee">${avatar({name:target.name,profile:{avatar:target.avatar}})}<span>${esc(roleLabel(target.role))}</span></div>`:''}
   <div class="shoot-rating-stars">${choices}</div>
  </fieldset>
  <label>Comment (optional)<textarea name="comment" rows="3" maxlength="1000" placeholder="Share feedback about ${target?'this attendee':'this shoot'}." ></textarea></label>
  ${target?'<label>Would you work with this person again?<select name="workAgain"><option value="">Choose a preference (optional)</option><option value="yes">Yes, I would work with them again</option><option value="no">No, I would prefer not to work with them again</option></select></label>':''}
  ${preview?'':formMessage}
  <div class="rating-wizard-actions">
   <button type="button" class="quiet-button" data-rating-skip="${esc(step.key)}">Skip for now</button>
   ${preview?`<button type="button" class="button" data-rating-preview-next>${moreSteps?'Next preview ↗':'Finish preview'}</button>`:
    `<button type="submit" class="button">${moreSteps?'Submit &amp; continue ↗':'Submit rating'}</button>`}
  </div>${preview?'</div>':'</form>'}`;
}
function shootRatingWizardStep(request,preview=false,skipped=[]){
 const steps=ratingSteps(request),total=steps.length;
 const pending=steps.filter(step=>!step.submitted);
 const completed=total-pending.length;
 if(!pending.length)return `<div class="rating-wizard-complete" data-rating-complete>
  <span class="rating-wizard-check" aria-hidden="true">✓</span>
  <h3 data-rating-heading tabindex="-1">${preview?'Preview complete':'All ratings submitted'}</h3>
  <p>${preview?'This preview has not saved any ratings.':'Thank you for sharing your feedback.'}</p>
  <button type="button" class="button" ${preview?'data-rating-preview-reset':'data-rating-done'}>${preview?'Start preview again':'Done'}</button>
 </div>`;
 if(request.ratingExpired)return `<div class="rating-wizard-complete">
  <h3 data-rating-heading tabindex="-1">Rating period expired</h3>
  <p>The three-month rating period has ended. Any ratings you submitted are saved.</p>
  <button type="button" class="quiet-button" data-rating-done>Done</button>
 </div>`;
 const remaining=pending.filter(step=>!skipped.includes(step.key)),step=remaining[0];
 if(!step)return `<div class="rating-wizard-complete">
  <h3 data-rating-heading tabindex="-1">${pending.length} ${pending.length===1?'rating remains':'ratings remain'}</h3>
  <p>Skipped ratings will remain pending until the deadline. You can come back later.</p>
  <button type="button" class="button" data-rating-review-skipped>Review skipped ratings</button>
  ${preview?'':'<button type="button" class="quiet-button" data-rating-done>Done for now</button>'}
 </div>`;
 return `<div class="rating-wizard-progress">
  <div><h3 data-rating-heading tabindex="-1">Rate your experience</h3><span>Step ${steps.indexOf(step)+1} of ${total}</span></div>
  <progress value="${completed}" max="${total}" aria-label="Ratings completed"></progress>
 </div>
 <p class="panel-intro rating-wizard-privacy">Private feedback · Admin and Super Admin only</p>
 ${request.ratingDueOn?`<p class="rating-wizard-deadline ${ratingDueSoon(request)?'rating-due-soon':''}">${esc(ratingDeadline(request))}</p>`:''}
 ${shootRatingCard(request,step,preview,remaining.length>1)}`;
}
function shootRatingPanel(request,preview=false) {
 if(typeof request.ratingSubmitted!=='boolean')return '';
 const state=ratingWizardState(request);
 return `<section class="shoot-rating-panel" data-rating-panel data-rating-state="${esc(JSON.stringify(state))}" data-rating-skipped="[]"${preview?' data-rating-preview':''}>
  ${shootRatingWizardStep(state,preview)}
 </section>`;
}
function renderRatingWizard(panel,request,skipped=JSON.parse(panel.dataset.ratingSkipped||'[]')){
 const state=ratingWizardState(request);
 panel.dataset.ratingState=JSON.stringify(state);
 panel.dataset.ratingSkipped=JSON.stringify(skipped);
 panel.innerHTML=shootRatingWizardStep(state,panel.hasAttribute('data-rating-preview'),skipped);
 $('[data-rating-heading]',panel)?.focus();
}
function requestStatusDetails(request) {
 const {event,status,payment,admissionCents,cancellation,cancellationQuote}=request;
 const amount=payment?.amount_cents??admissionCents;
 const paid=payment?.status==='paid';
 const paymentStatus=amount===0?'Free admission':request.automatic&&payment?.status==='expired'?'Reservation expired':status==='approved'||request.automatic?'Unpaid':'Awaiting approval';
 const testMode=payment?Number(payment.live_mode)===0:request.paymentsTestMode;
 const refundDue=cancellation?Math.max(0,cancellation.refund_total_cents-(payment?.refunded_cents??0)):0;
 return `
  ${request.note?`<p class="request-note">${esc(request.note)}</p>`:''}
  ${!paid&&request.villaCents!=null?`<p>Host villa lodging · ${formatPrice(request.villaCents)}</p>`:''}
  ${testMode&&amount>0?'<p class="panel-intro">Stripe test mode. No money is collected.</p>':''}
  ${paid?transactionDetails(request):`<div>${eventScheduleMarkup(event)}</div>${event.location?`<p>${esc(event.location)}</p>`:''}
   <p>Request status ${badge(status)}</p>
   ${status==='approved'||request.automatic?`<p>Payment status <strong>${paymentStatus}</strong>${amount?` · ${formatPrice(amount)}`:''}</p>`:''}
   ${requestPayment(request)}`}
  ${cancellation?`<p class="notice"><strong>Attendance cancelled.</strong> ${refundDue?`Refund requested for ${formatPrice(refundDue)}.`:'No refund balance remains.'}</p>`:''}
  ${cancellationQuote?`<button type="button" class="quiet-button danger" data-cancel-attendance="${esc(request.id)}" data-refund-cents="${cancellationQuote.remaining}">Cancel attendance</button>`:''}
  ${payment?.status==='pending'?`<button class="quiet-button" type="button" data-refresh-request="${esc(request.id)}">Refresh payment status</button>`:''}
  ${request.release||request.checkinQr||request.checkedInAt||request.releaseCopies?.length?bookingOperations(request):''}
  ${shootRatingPanel(request)}`;
}
function requestStatusPage(request) {
 const paid=request.payment?.status==='paid';
 const title=paid?'Payment details':request.admissionCents>0&&(request.status==='approved'||request.automatic)?'Event invoice':'Shoot request';
 return page(title,'SOUTHWEST SHOOT',`<section class="account-narrow work-panel">
  <h2>${esc(brandText(request.event.title))}</h2>
  ${requestStatusDetails(request)}
  <div class="invoice-links"><a class="text-button" href="#dashboard/payments">My payments ↗</a>
  <a class="text-button" href="#dashboard/requests">My Shoots ↗</a></div>
 </section>`);
}
function requestAttendees(request) {
 const members=request.attendingPhotographers??request.attendingModels;
 if(!members)return '';
 const role=request.attendingPhotographers?'photographer':'model';
 return `<section class="request-attendees"><h3>Confirmed ${role}s</h3>
  ${members.length?`<ul>${members.map(person=>`<li>
   <a href="${profileHref(person)}" target="_blank" rel="noopener noreferrer" aria-label="View ${esc(person.name)}’s profile (opens in a new tab)">
    ${avatar({name:person.name,profile:{avatar:person.avatar}})}<span>${esc(person.name)}</span>
   </a>
  </li>`).join('')}</ul>`:`<p>No confirmed ${role} profiles to show yet.</p>`}
 </section>`;
}
async function showRequestStatus(requestId,ratingsOnly=false) {
 const dialog=$('#request-status-dialog'),content=$('[data-request-status-content]',dialog);
 dialog.dataset.requestId=requestId;
 content.innerHTML='<h2 id="request-status-title">Shoot request status</h2><p role="status">Loading booking…</p>';
 if(!dialog.open)dialog.showModal();
 try{
  const {request}=await api('/api/my-requests/'+encodeURIComponent(requestId));
  if(dialog.open&&dialog.dataset.requestId===requestId){
   const details=ratingsOnly?shootRatingPanel(request)||'<p>Ratings are currently unavailable for this booking.</p>':
    requestStatusDetails(request)+requestAttendees(request);
   content.innerHTML=`<h2 id="request-status-title">${esc(brandText(request.event.title))}</h2>${details}`;
  }
 }catch(error){
  if(dialog.open&&dialog.dataset.requestId===requestId)content.innerHTML=`<h2 id="request-status-title">Shoot request status</h2><p class="error-copy">${esc(error.message)}</p>`;
 }
}
function verificationRequiredPage() {
 const signedIn=currentUser?.requiresEmailVerification;
 return page('Check your <em>email.</em>','EMAIL VERIFICATION',`<section class="account-narrow work-panel">
  ${signedIn?`<h2>Verify your email to continue</h2>
   <p class="panel-intro">Open the verification link sent to <strong>${esc(currentUser.email)}</strong> to unlock your dashboard. Check your spam folder if you don’t see it.</p>
   <div class="form-actions"><button class="quiet-button" type="button" data-resend-verification>Resend verification email</button>
    <button class="quiet-button" type="button" data-logout>Sign out</button></div>`
   :'<p class="panel-intro">Open the verification link from your email. Sign in to request another message.</p><a class="button" href="#login">Sign in ↗</a>'}
 </section>`);
}
async function verificationPanel() {
 const {verified,configured}=await api('/api/email-verification');
 return `<section class="work-panel"><h2>Email verification</h2><p class="panel-intro">${verified?'Your email address is verified.':'Verify your email address to confirm where we send your account and event updates.'}</p>
  ${!verified&&configured?'<button class="quiet-button" data-resend-verification>Send verification email</button>':''}</section>`;
}
const securityCodeField=()=>field('Verification code','code','','text','inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" minlength="8" maxlength="8" required');
function changeEmailPanel() {
 return `<section class="work-panel"><h2>Change your email</h2>
  <p class="panel-intro">We’ll send a confirmation link to your current email, <strong>${esc(currentUser.email)}</strong>. The link expires in one hour. After confirming, sign in with your new email and your existing password.</p>
  <form data-form="email-change-request" class="platform-form security-form">
   ${field('New email address','email','','email','autocomplete="email" maxlength="254" required')}
   ${field('Current password','password','','password','autocomplete="current-password" required')}
   ${formMessage}<button class="quiet-button" type="submit">Send confirmation link</button>
  </form>
 </section>`;
}
function deleteAccountPanel() {
 return `<section class="work-panel"><h2>Delete your account</h2>
  <p class="panel-intro">Permanently delete your account, profile, and uploaded media. Your account cannot be restored.</p>
  <button class="quiet-button danger" type="button" data-open-delete-account>Delete account</button>
  <dialog id="delete-account-dialog" aria-labelledby="delete-account-title">
   <button class="close" type="button" data-close aria-label="Close account deletion">×</button>
   <h2 id="delete-account-title">Permanently delete your account?</h2>
   <p class="delete-account-warning"><strong>This cannot be undone.</strong> Your profile, uploaded photos, and access to your bookings will be removed.</p>
   <p>Payment records are kept without your ${esc(siteTitle())} account details.</p>
   <form data-form="delete-account-code" class="platform-form security-form">
    <p>Send a verification code to <strong>${esc(currentUser.email)}</strong>.</p>
    ${formMessage}<button class="quiet-button" type="submit">Send verification code</button>
   </form>
   <form data-form="delete-account-confirm" class="platform-form security-form security-code-step" hidden>
    <p data-code-recipient></p>${securityCodeField()}${formMessage}
    <div class="form-actions"><button class="quiet-button" type="button" data-close>Cancel</button>
     <button class="quiet-button danger" type="submit">Permanently delete account</button></div>
   </form>
  </dialog>
 </section>`;
}
async function showAccountCodeStep(form,purpose,request) {
 const container=form.parentElement;
 const step=$(`[data-form="${purpose}-confirm"]`,container);
 const {address}=await api(request.route,'POST',request.data);
 $('[data-code-recipient]',step).textContent='Code sent to '+address+'. It expires in 15 minutes.';
 step.hidden=false;
 form.reset();
 $('.form-message',form).textContent='';
 $('[name="code"]',step).focus();
}
function requestRatingStatus(request) {
 const pending=ratingsPending(request);
 const submitted=ratingsComplete(request);
 const label=submitted?'Submitted':request.ratingExpired?'Expired':pending?'Pending':request.ratingOpensNextDay?'Opens tomorrow':'Unavailable';
 const tone=submitted?'approved':pending||request.ratingOpensNextDay?'pending':'unavailable';
 if(pending)return `<button type="button" class="status status-pending request-rating" data-request-rating-status="${esc(request.id)}" data-open-request-rating="${esc(request.id)}" aria-label="Pending — open rating form">Pending</button>`;
 return `<span class="status status-${tone} request-rating" data-request-rating-status="${esc(request.id)}">${label}</span>`;
}
function requestRows(requests,view='upcoming') {
 const pendingOnly=view==='ratings';
 const pending=view==='pending';
 const closed=request=>request.isPastShoot||request.cancellation||['declined','withdrawn'].includes(request.status);
 const shootDate=request=>Date.parse(request.event.startsAt||request.event.endsAt||request.event.year);
 const upcoming=requests.filter(request=>!closed(request)&&confirmedBooking(request)!==pending)
  .sort((a,b)=>shootDate(a)-shootDate(b));
 const past=requests.filter(request=>closed(request)&&(!pendingOnly||ratingsPending(request))).sort((a,b)=>shootDate(b)-shootDate(a));
 const table=(bookings,completed)=>{
  const title=pendingOnly?'Past shoots with pending ratings':completed?'Past shoots':pending?'Pending requests':'Upcoming shoots';
  const rows=bookings.map(request=>{
   const {event,payment}=request;
   const paymentStatus=payment?paymentLabel(payment):request.admissionCents===0?'Free':'—';
   return `<tr><td>${ledgerDate(event.startsAt||event.endsAt,event.timeZone)}</td><td>${esc(brandText(event.title))}</td><td>${badge(request.status)}</td><td>${esc(paymentStatus)}</td>
    ${completed?`<td>${requestRatingStatus(request)}${ratingsPending(request)&&request.ratingDueOn?`<small class="rating-due-date ${ratingDueSoon(request)?'rating-due-soon':''}">${esc(ratingDeadline(request))}</small>`:''}</td>`:''}
    <td><div class="ledger-actions">
     ${completed||payment?.status==='paid'?'':requestPayment(request)}
     <button type="button" ${ratingsPending(request)?'data-open-request-rating':'data-view-request-status'}="${esc(request.id)}">${ratingsPending(request)?'Rate event &amp; attendees':'View status'} ↗</button>
     ${completed?'':eventPass(request)}
     ${!completed&&request.release?.canSign&&!request.release.signed?`<a href="#invoice/${encodeURIComponent(request.id)}">Sign release ↗</a>`:''}
     ${!completed&&request.canWithdraw?`<button type="button" data-withdraw="${esc(request.id)}">Withdraw</button>`:''}
    </div></td></tr>`;
  }).join('');
  const columns=['Shoot date','Event','Booking','Payment',...(completed?['Ratings']:[]),'Actions'];
  return `<section class="work-panel">${pendingOnly?`<div class="panel-heading"><h2>${title}</h2><a class="quiet-button" href="#dashboard/requests">All shoots ↗</a></div>`:`<h2>${title}</h2>`}
   ${rows?ledgerTable(title,columns,rows):pendingOnly?'<p>You’re all caught up. No ratings pending.</p>':`<p>No ${completed?'past shoots':pending?'pending requests':'upcoming shoots'}.</p>${!completed&&!requests.length?'<a href="#shoots" class="text-button">Explore shoots ↗</a>':''}`}
  </section>`;
 };
 return pendingOnly||view==='past'?table(past,true):table(upcoming,false);
}
function adminUserLink(id,role,name) {
 if(!id||id.startsWith('deleted-'))return esc(name);
 const url=role==='admin'?'#admin/security':'#admin/members/'+encodeURIComponent(id);
 return `<a href="${url}">${esc(name)}</a>`;
}
function adminPagination(label,page,pages,pageLink) {
 return pages>1?`<nav class="archive-pagination" aria-label="${esc(label)}">
  ${page>1?`<a class="chip" href="${pageLink(page-1)}">Previous</a>`:''}
  <span>Page ${page} of ${pages}</span>
  ${page<pages?`<a class="chip" href="${pageLink(page+1)}">Next</a>`:''}
 </nav>`:'';
}
const mediaPageLink=(page,owner)=>`#admin/media/${page}${owner?'/'+encodeURIComponent(owner):''}`;
const mediaPurposeLabels={profile:'Member photo',event:'Shoot flyer',partner:'Partner logo',logo:'Website logo',favicon:'Favicon','email-logo':'Email logo',community:'Community section image',slide:'Homepage slide','slide-video':'Homepage slide video'};
function mediaFileSize(bytes){
 const size=Number(bytes);
 return size>=1024*1024?(size/(1024*1024)).toFixed(1)+' MB':Math.max(1,Math.round(size/1024))+' KB';
}
function adminMedia({media,owners=[],ownerId,page,pages,total,bundled=false}) {
 return `<section class="work-panel admin-media"><h2>${bundled?'Assets':'Media library'}</h2>
  <div class="admin-media-toolbar">
   <a class="quiet-button" href="${bundled?'#admin/media':'#admin/media/assets'}">${bundled?'← Media library':`${uiIcon('images')} Assets folder ↗`}</a>
   ${bundled?'':`<label>Uploaded by <select data-media-owner><option value="">All users</option>
    ${owners.map(owner=>`<option value="${esc(owner.id)}"${owner.id===ownerId?' selected':''}>${esc(owner.name)} · ${esc(owner.email)}</option>`).join('')}
   </select></label>`}
   <p>${total} ${bundled?'bundled':'uploaded'} ${total===1?'file':'files'}</p>
  </div>
  ${media.length?`<div class="admin-media-grid">${media.map(file=>{
   const url=esc(file.path||'/media/'+encodeURIComponent(file.id));
   const date=file.created?new Date(file.created).toLocaleDateString('en-US',{timeZone:'America/Phoenix'}):'';
   const label=file.name||mediaPurposeLabels[file.purpose]||'Upload';
   return `<article class="admin-media-item">
    <button type="button" class="admin-media-open" data-admin-media-open="${esc(file.id)}" ${bundled?'data-bundled-media':''} aria-haspopup="dialog"
     aria-label="View ${esc(bundled?label:label+' by '+(file.owner||'unknown uploader'))}">${file.mime==='video/mp4'?'<span class="admin-media-video">MP4 video ↗</span>':`<img src="${url}" alt="" loading="lazy" width="240" height="180">`}</button>
    <strong>${esc(label)}</strong>${bundled?'':`<span>${adminUserLink(file.owner_id,file.owner_role,file.owner||'Unknown uploader')}</span>`}
    <small>${esc(mediaFileSize(file.size))} · ${date?esc(date)+' · ':''}${esc(file.mime.replace('image/','').toUpperCase())}</small>
   </article>`;
  }).join('')}</div>`:`<p>${ownerId?'No uploads by this user.':'Uploaded member photos, shoot flyers, and partner logos will appear here.'}</p>`}
  ${bundled?'':adminPagination('Media pages',page,pages,n=>mediaPageLink(n,ownerId))}
  <dialog id="admin-media-dialog" aria-labelledby="admin-media-title">
   <button class="close" type="button" data-close aria-label="Close media details">×</button>
   <h2 id="admin-media-title">Media details</h2>
   <div data-admin-media-content></div>
  </dialog>
 </section>`;
}
function adminMediaDetails(file,uses,usageToken=''){
 const url=esc(file.path||'/media/'+encodeURIComponent(file.id));
 const purpose=file.name||mediaPurposeLabels[file.purpose]||'Upload';
 return `<div class="admin-media-preview">${file.mime==='video/mp4'?
  `<video src="${url}" controls playsinline preload="metadata"></video>`:
  `<img src="${url}" alt="${esc(purpose)}">`}</div>
  <dl class="admin-media-facts">
   <div><dt>${file.bundled?'Asset':'Purpose'}</dt><dd>${esc(purpose)}</dd></div>
   ${file.bundled?'':`<div><dt>Uploaded by</dt><dd>${adminUserLink(file.owner_id,file.owner_role,file.owner||'Unknown uploader')}</dd></div>
    <div><dt>Uploaded</dt><dd>${esc(transactionTime(file.created))}</dd></div>`}
   <div><dt>File</dt><dd>${esc(mediaFileSize(file.size))} · ${esc(file.mime)}</dd></div>
  </dl>
  <section class="admin-media-usage">
   <h3>Where it’s used</h3>
   ${uses.length?`<ul>${uses.map(use=>`<li><span>${esc(use.type)}</span> <a href="${esc(use.href)}" data-media-usage-link>${esc(brandText(use.label))}</a></li>`).join('')}</ul>
    ${file.bundled?'':'<p class="notice">This file is still in use. Deleting it removes it from the locations listed above. Places that require an image will use a default.</p>'}`:'<p>No current references found.</p>'}
  </section>
  <div class="form-actions">
   <a class="quiet-button" href="${url}" target="_blank" rel="noopener noreferrer">Open file ↗</a>
   ${file.bundled||!hasStaff('admin-operations')?'':`<button type="button" class="quiet-button danger" data-media-delete-start>Delete</button>`}
  </div>
  ${file.bundled?'<p class="help-copy">This image is part of the website code.</p>':!hasStaff('admin-operations')?'':`<form class="platform-form media-delete-form" data-form="admin-media-delete" data-id="${esc(file.id)}" data-usage-token="${esc(usageToken)}" hidden>
   <h3>Delete this file?</h3>
   <p>This permanently removes the file from the Media Library and storage.${uses.length?' It also removes the references listed under Where it’s used.':''}</p>
   ${formMessage}
   <div class="form-actions">
    <button type="button" class="quiet-button" data-media-delete-cancel>Cancel</button>
    <button type="submit" class="quiet-button danger">Delete permanently</button>
   </div>
  </form>`}`;
}
let adminMediaRequest=0;
async function openAdminMedia(uploadId,bundled=false){
 const request=++adminMediaRequest;
 const dialog=$('#admin-media-dialog'),content=$('[data-admin-media-content]',dialog);
 content.innerHTML='<p role="status">Loading media details…</p>';
 dialog.showModal();
 try{
  const {file,uses,usageToken}=await api('/api/admin/media/'+(bundled?'assets/':'')+encodeURIComponent(uploadId));
  if(request===adminMediaRequest&&dialog.open&&dialog.isConnected)content.innerHTML=adminMediaDetails(file,uses,usageToken);
 }catch(error){
  if(request===adminMediaRequest&&dialog.open&&dialog.isConnected)content.textContent=error.message;
 }
}
let adminTransactions=new Map();
function adminPaymentStatus(payment) {
 if(payment.refund_status==='pending')return 'Refund processing';
 if(payment.refund_total_cents>payment.refunded_cents&&!payment.refund_status)return 'Refund requested';
 if(['failed','canceled'].includes(payment.refund_status))return 'Refund failed';
 if(payment.status==='expired'&&payment.cancelled_attempt!=null)return 'Cancelled';
 return paymentLabel(payment);
}
function adminPaymentActions(payment,liveMode) {
 const refunded=payment.status==='paid'&&payment.refunded_cents===payment.amount_cents;
 const partial=payment.refund_status==='succeeded'&&!refunded;
 const cancel=payment.status==='pending';
 const available=(payment.refund_total_cents??payment.amount_cents)-payment.refunded_cents;
 const refund=payment.status==='paid'&&payment.payment_intent&&available>0&&!payment.refund_status;
 return `<select data-admin-payment-action="${esc(payment.request_id)}" aria-label="Actions for ${esc(payment.name)} · ${esc(brandText(payment.eventTitle))}"${refunded||partial?' class="refunded-action"':''}${payment.live_mode===liveMode&&(cancel||refund)?'':' disabled'}>
  <option value="">${refunded?'Refunded':partial?'Partial refund':'Actions'}</option>
  ${cancel?'<option value="cancel">Cancel payment</option>':''}
  ${refund?'<option value="refund">Refund payment</option>':''}
 </select>`;
}
function paymentActionDialog(payment,action) {
 const refund=action==='refund';
 const amount=(payment.refund_total_cents??payment.amount_cents)-payment.refunded_cents;
 const title=refund?'Refund payment?':'Cancel payment?';
 return `<h2 id="payment-action-title">${title}</h2>
  <p>${esc(brandText(payment.eventTitle))} · ${esc(payment.name)}</p>
  <p>${refund?`Refund <strong>${formatPrice(amount)}</strong> to the original payment method.${payment.refund_percent?` The member cancelled under the ${payment.refund_percent}% refund tier.`:''}`:'Close this pending checkout. Any spot held by it will become available.'}</p>
  ${payment.live_mode?'':'<p>Stripe test transaction. No real money will move.</p>'}
  <form class="platform-form" data-form="admin-payment-action" data-id="${esc(payment.request_id)}" data-attempt="${payment.attempt}" data-amount="${amount}" data-action="${action}">
   ${formMessage}<div class="form-actions">
    <button class="quiet-button" type="button" data-close autofocus>Go back</button>
    <button class="button" type="submit">${refund?'Confirm refund':'Confirm cancellation'}</button>
   </div>
  </form>`;
}
function adminPayments(data) {
 adminTransactions=new Map(data.transactions.map(payment=>[payment.request_id,payment]));
 const received = data.transactions.filter(payment => payment.status === 'paid');
 return `<section class="work-panel"><h2>Event payments</h2>${data.configured ? '' : '<p class="notice">Stripe setup is required to accept payments.</p>'}
 ${data.configured?'<button class="quiet-button" data-check-stripe>Check Stripe connection</button><p class="panel-intro" data-stripe-result role="status"></p>':''}
 ${data.testMode?'<button class="quiet-button" data-start-test-checkout>Run $1 test checkout</button>':''}
 ${data.testMode&&data.embedded?'<button class="quiet-button" data-start-model-test>Create private model test</button><div data-model-test-details></div>':''}
 ${data.configured?`<details class="checkout-config"><summary>On-site checkout · ${data.embedded?'Enabled':'Set up'}</summary>
 ${data.publishableKeyInEnvironment?'<p>Managed in SiteGround through STRIPE_PUBLISHABLE_KEY.</p>':`<form class="platform-form" data-form="checkout-config">
  ${field('Stripe publishable key','publishableKey','','text',`required autocomplete="off" placeholder="pk_${data.testMode?'test':'live'}_…"`)}
  ${formMessage}<button class="quiet-button" type="submit">Save publishable key</button>
 </form>`}</details>`:''}
 <p class="panel-intro">${data.transactions.length} payment records.</p>
 ${received.length ? `<p class="panel-intro">Net collected · Live ${formatPrice(netCollected(received, 1))} · Test ${formatPrice(netCollected(received, 0))}</p>` : ''}
 ${data.transactions.length?`<div class="admin-payment-scroll" tabindex="0" role="region" aria-label="Event payment transactions"><table class="admin-payment-table">
  <thead><tr><th scope="col">Date</th><th scope="col">Event</th><th scope="col">User</th><th scope="col">Status</th><th scope="col">Stripe</th><th scope="col">Actions</th></tr></thead>
  <tbody>${data.transactions.map(payment=>{
   const stripeLink=payment.payment_intent?'https://dashboard.stripe.com/'+(payment.live_mode?'':'test/')+'payments/'+encodeURIComponent(payment.payment_intent):'';
   return `<tr><td>${ledgerDate(payment.created)}</td><td>${esc(brandText(payment.eventTitle))}</td>
    <td>${adminUserLink(payment.user_id,payment.user_role,payment.name)}</td>
    <td>${esc(adminPaymentStatus(payment))} · ${formatPrice(payment.amount_cents)}${payment.live_mode?'':' · Test'}</td>
    <td>${stripeLink?`<a href="${stripeLink}" target="_blank" rel="noopener noreferrer">Open in Stripe ↗</a>`:'—'}</td><td>${adminPaymentActions(payment,data.liveMode)}</td></tr>`;
  }).join('')}</tbody></table></div>`:''}
  <dialog id="payment-action-dialog" class="payment-action-dialog" aria-labelledby="payment-action-title"></dialog>
 </section>`;
}
function notificationList(data,admin=false){
 const base=`#${admin?'admin':'dashboard'}/notifications`;
 return `<section class="work-panel"><h2>${admin?'Conversations':'Messages'}</h2>
  ${data.messages.length?`<div class="notification-list">${data.messages.map(item=>{
   const unread=Number(item.unread_replies)||(!admin&&!item.read_at);
   return `<a class="notification-message notification-thread-link" href="${base}/thread/${encodeURIComponent(item.id)}">
    <span class="notification-title"><strong>${esc(item.subject)}</strong>
     <span class="notification-state">${unread?(admin?'New reply':'New'):''}</span></span>
    <span class="notification-meta">${admin?esc(item.recipient):esc(siteTitle())} · ${transactionTime(item.latest||item.created)}</span>
   </a>`;
  }).join('')}</div>`:`<p class="panel-intro">${admin?'Messages you send will appear here.':'No messages yet.'}</p>`}
  ${adminPagination('Notification pages',data.page,data.pages,n=>base+'/'+n)}
 </section>`;
}
function notificationConversation({thread,replies},admin){
 const base=`#${admin?'admin':'dashboard'}/notifications`;
 const messages=[{author_role:'admin',message:thread.message,created:thread.created},...replies];
 return `<section class="work-panel"><a class="text-button" href="${base}">← ${admin?'All notifications':'Inbox'}</a>
  <h2>${esc(thread.subject)}</h2>
  ${admin?`<p class="panel-intro">With ${adminUserLink(thread.recipient_id,thread.role,thread.recipient)}</p>`:''}
  <ol class="notification-conversation">${messages.map(message=>`<li class="notification-body">
   <div class="notification-meta"><strong>${message.author_role==='admin'?esc(siteTitle()):esc(admin?thread.recipient:'You')}</strong> · ${transactionTime(message.created)}</div>
   <p>${esc(message.message)}</p></li>`).join('')}</ol>
  ${['approved','pending'].includes(thread.status)?`<form class="platform-form notification-compose" data-form="notification-reply" data-id="${esc(thread.id)}">
   ${area('Reply','message','','required maxlength="4000"')}${formMessage}
   <div class="form-actions"><button type="submit" class="button">Send reply</button><button type="button" class="quiet-button" data-refresh-notification>Refresh conversation</button></div>
  </form>`:'<p class="panel-intro">This member account is inactive.</p>'}
 </section>`;
}
function adminNotifications(data,recipient){
 return `<section class="work-panel"><h2>Send a notification</h2>
  ${data.recipients.length?`<form class="platform-form notification-compose" data-form="send-notification">
   <label>Recipient<select name="recipient" required><option value="">Choose a member</option>
    <option value="all-members">All members (${data.recipients.length})</option>
    ${data.recipients.map(user=>`<option value="${esc(user.id)}" ${user.id===recipient?'selected':''}>${esc(user.name)} · ${esc(user.email)}</option>`).join('')}
   </select></label>
   ${field('Subject','subject','','text','required maxlength="120"')}
   ${area('Message','message','','required maxlength="4000"')}
   ${formMessage}<button class="button" type="submit">Send notification</button>
  </form>`:'<p class="panel-intro">There are no active members to message yet.</p>'}
 </section>${notificationList(data,true)}`;
}
function netCollected(payments, liveMode) {
 return payments.filter(payment => payment.live_mode === liveMode)
  .reduce((total, payment) => total + payment.amount_cents - payment.refunded_cents, 0);
}
const adminPageIntro={
 lockouts:'Five incorrect passwords lock sign-in for 15 minutes. Verify the person’s identity before unlocking. They can refresh the sign-in page to try again.',
 'tester-invites':'Send a branded invitation to someone you want to help test the site.',
 overview:'Open the tools available to your staff account.',
 operations:'Manage event check-in, waitlists, release forms, reminders, analytics, inactive accounts, and backups.',
 staff:'Manage staff accounts and assign access levels.',
 members:'Review new applications and manage member profiles, account status, and email verification.',
 'destination-travel':'Save flight, hotel, ride, and check-in details as a set. Choose that set in any Destination shoot.',
 shoots:'Create and publish shoots, set prices and capacity, and manage past events.',
 requests:'See who is attending each shoot and review older manual requests. Paid reservations confirm automatically after Stripe verifies payment. Pending checkouts hold a spot until they expire or are cancelled.',
 payments:'Review event transactions, check Stripe status, and cancel or refund eligible payments.',
 notifications:'Notify a single member or all active members, and respond to replies in private conversations.',
 website:'Edit the community section, homepage slides, contact details, and partner carousel.',
 media:'Open an upload to see its details and where it is used. Delete files that are no longer in use.',
 api:'Find public and authenticated endpoints for an iOS or Android app.',
 emails:'Edit the messages sent for accounts and bookings.',
 settings:'Set the website style, manage checkout fees and discount codes, control maintenance mode, and edit email templates.',
 activity:'See who made the latest updates and open a person’s full activity history.',
 security:'Change your admin password and manage verification for your email address.'
};
function memberWorkspace(active,body){
 const sections=[
  [['requests','Upcoming'],['requests/pending','Pending'],['requests/past','Past'],['waitlists','Waitlists'],['releases','Releases']],
  [['notifications','Inbox'],['collaborations','Collaborations']],
  [['profile','Edit profile'],['portfolio','Manage photos'],['security','Account settings']]
 ];
 const group=sections.find(items=>items.some(([key])=>key===active));
 const selected=group?.[0][0]??active;
 const sectionName=memberLinks.find(([key])=>key===selected)[1];
 const tabs=group?`<nav class="member-tabs" aria-label="${sectionName}">
  ${group.map(([key,label])=>`<a href="#dashboard/${key}"${active===key?' aria-current="page"':''}>${label}${key==='requests/past'?ratingAlertBadge(currentUser):''}</a>`).join('')}
  ${selected==='profile'?'<a href="#dashboard/preview" target="_blank" rel="noopener">View profile ↗</a>':''}
 </nav>`:'';
 return `<section class="workspace member-workspace">
  <aside class="workspace-nav">
   <div class="workspace-person">${avatar(currentUser)}<div><strong>${esc(currentUser.name)}</strong><span>${roleLabel(currentUser.role)}</span></div></div>
   <nav aria-label="Member workspace">${memberNav(currentUser,selected)}</nav>
   <button data-logout class="icon-label">${uiIcon('logout')}Sign out</button>
  </aside>
  <div class="workspace-main">
   ${active==='overview'?'':`<h1 class="visually-hidden">${sectionName}</h1>`}
   ${currentUser.status==='pending'?'<div class="notice">Your membership is awaiting approval. You can edit your profile and add photos while you wait.</div>':''}
   ${tabs}${body}
  </div>
 </section>`;
}
function workspaceShell(active,body,admin=false,current=active){
 if(!admin)return memberWorkspace(active,body);
 const tabs=[['overview','Overview'],['staff','Staff access'],['members','Members & approvals'],['lockouts','Sign-in lockouts'],['shoots','Manage shoots'],
   ...(!hasStaff('shoots')?[['destination-travel','Destination travel']]:[]),['requests','Attendance requests'],
   ['payments','Payments'],['operations','Operations'],['notifications','Notifications'],['website','Website content'],['media','Media'],
   ['settings','Settings'],['emails','Email templates'],['security','My password']];
 const link=([id,label])=>{
  const href='admin/'+id;
  const selected=current===id?' aria-current="page"':id==='shoots'&&active==='destination-travel'?' aria-current="location"':'';
  return `<a href="#${href}"${selected}>${menuLabel(id,label)}<span aria-hidden="true">↗</span></a>`;
 };
 const visible=([id])=>hasStaff(staffPagePermission(id));
 const tools=[
  ['api','API'],['tester-invites','Tester Invites'],['activity','Activity Log'],['settings/maintenance','Maintenance Mode']
 ].filter(visible);
 const developer=tools.length?`<details class="workspace-developer"${tools.some(([id])=>id===current)?' open':''}>
  <summary>${uiIcon('dev')}Developer</summary><div class="workspace-developer-links">${tools.map(link).join('')}</div>
 </details>`:'';
 return `<section class="workspace"><aside class="workspace-nav"><div class="workspace-person">${avatar(currentUser)}<strong>${esc(currentUser.name)}</strong><span>${esc(staffLabels[currentUser.staffLevel]||roleLabel(currentUser.role))}</span></div>
  <nav aria-label="Admin workspace">${tabs.filter(visible).map(link).join('')}${developer}</nav>
  <button data-logout class="quiet-button icon-label">${uiIcon('logout')}Sign out</button></aside>
  <div class="workspace-main"><p class="admin-page-intro">${adminPageIntro[active]}</p>${body}</div></section>`;
}
const socialIcons={
 instagram:'<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/>',
 x:'<path fill="currentColor" d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-7.5L5.4 22H2.2l7.3-8.5L1.8 2h6.5l4.5 6.9L18.9 2ZM17.8 20h1.7L7.4 3.9H5.6L17.8 20Z"/>',
 youtube:'<rect x="1" y="4" width="22" height="16" rx="5" fill="currentColor"/><path d="m10 8 6 4-6 4z" fill="var(--social-icon-cutout)"/>',
 facebook:'<path fill="currentColor" d="M24 12.1A12 12 0 1 0 10.1 24v-8.5H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9V24A12 12 0 0 0 24 12.1Z"/>'
};
const socialIcon=key=>socialIcons[key]?'<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">'+socialIcons[key]+'</svg>':'';
function updateFooterSocialIcons() {
 for(const key of ['instagram','facebook']){
  const link=$('footer a[href*="'+key+'.com"]');
  if(link&&!link.querySelector('svg'))link.insertAdjacentHTML('afterbegin',socialIcon(key));
 }
}
function socialLinks(profile,extras=false) {
 const socials=[['instagram','Instagram'],['x','X'],['youtube','YouTube']];
 if(extras)socials.push(['website','Website'],['portfolioUrl','Portfolio']);
 const links=socials.filter(([key])=>profile[key]);
 return links.length?`<div class="profile-links">${links.map(([key,label])=>`<a href="${esc(profile[key])}" target="_blank" rel="noopener noreferrer" class="text-button">${socialIcon(key)}${label} ↗</a>`).join('')}</div>`:'';
}
function blurredProfile(u) {
 return `<div class="creative-image guest-preview" aria-hidden="true"><span class="guest-silhouette"></span>${u.preview?`<img src="${esc(u.preview)}" alt="" loading="lazy">`:''}</div>`;
}
function memberCard(u) {
 if(u.blurred)return `<article class="creative-card guest-profile"><a href="${profileHref(u)}" aria-label="Preview ${roleLabel(u.role).toLowerCase()} profile">${blurredProfile(u)}<p class="eyebrow">${roleLabel(u.role)}</p></a>${socialLinks(u.profile)}</article>`;
 return `<a href="${profileHref(u)}" class="creative-card creative-card-member" aria-label="View profile of ${esc(u.name)}, ${roleLabel(u.role)}">
  <div class="creative-image">
   ${u.profile.avatar?`<img src="/media/${esc(u.profile.avatar)}" alt="" loading="lazy">`:`<span class="creative-initials" aria-hidden="true">${esc(u.name.slice(0,1))}</span>`}
   <div class="creative-card-identity"><h3>${esc(u.name)}${u.verified?' <span class="studio-badge" title="Verified member" aria-label="Verified member">✓</span>':''}</h3><p>${roleLabel(u.role)}</p></div>
   <span class="creative-card-action" aria-hidden="true">View profile ↗</span>
  </div>
 </a>`;
}
function directory(members){return page('Find your <em>people.</em>','MODELS & PHOTOGRAPHERS',`<section class="section light directory-section"><div class="toolbar"><div class="filters" aria-label="Filter members"><button class="chip active" data-member-role="all" aria-pressed="true">Everyone</button><button class="chip" data-member-role="model" aria-pressed="false">Models</button><button class="chip" data-member-role="photographer" aria-pressed="false">Photographers</button></div>${currentUser?'<label><span class="visually-hidden">Search creatives</span><input class="search" id="member-search" type="search" placeholder="Search name or location…"></label>':'<a class="text-button" href="#login">Sign in to view profiles ↗</a>'}</div>${currentUser?.status==='approved'&&currentUser.role!=='admin'?'<a class="text-button creative-saved" href="#dashboard/collaborations">Favorites &amp; collaborations ↗</a>':''}<div class="creative-grid" id="member-results">${members.length?members.map(memberCard).join(''):'<div class="empty"><h2>Make the first introduction.</h2><p>Approved members appear here when they choose to publish their profiles.</p><a href="#signup" class="button">Join the community ↗</a></div>'}</div></section>`,`Meet the models and photographers behind the work. Find your next creative connection.`);}
let directoryMembers=[],directoryRole='all';
function filterMembers(){const query=$('#member-search')?.value.toLowerCase()??'';const rows=directoryMembers.filter(u=>(directoryRole==='all'||u.role===directoryRole)&&[u.name,u.profile.location,u.profile.specialties].filter(Boolean).join(' ').toLowerCase().includes(query));$('#member-results').innerHTML=rows.length?rows.map(memberCard).join(''):'<div class="empty"><h2>No matches yet.</h2><p>Try another name, location, or role.</p></div>';}
function profileStatCards(stats) {
 const facts=stats.filter(([,value])=>value);
 return facts.length?`<dl class="creative-stats">${facts.map(([label,value,icon])=>`<div>
  <dt class="profile-stat-label${icon==='bra'?' profile-stat-bra':''}">${uiIcon(icon)}<span>${label}</span></dt>
  <dd>${esc(value)}</dd></div>`).join('')}</dl>`:'';
}
function memberProfileStats(u) {
 const p=u.profile,model=u.role==='model';
 const overview=[['Location',p.location,'pin'],['Availability',p.available?'Open to collaborate':'','calendar']];
 let details='';
 if(model){
  const stats=[['Weight',p.weightLbs?`${p.weightLbs} lbs`:'','weight'],['Height',p.height,'height']];
  const measurements=[['Bust circumference',p.bustInches,'bust'],['Waist',p.waistInches,'waist'],['Hips',p.hipsInches,'hips']]
   .filter(([,value])=>Number(value)>0);
  stats.push(...(measurements.length?measurements.map(([label,value,icon])=>[label,`${value} in`,icon]):[['Measurements',p.measurements,'tape']]));
  if(p.bustBand&&p.bustCup)stats.push(['Bra size',`${p.bustBand} ${p.bustCup}`,'bra']);
  stats.push(...modelAttributes.map(({key,label,icon})=>[label,p[key],icon]));
  details=`<details class="model-stats-disclosure">
   <summary><span class="icon-label">${uiIcon('tape')}Stats</span><span class="model-stats-chevron" aria-hidden="true"></span></summary>
   ${profileStatCards(stats)||'<p class="model-stats-empty">No stats added yet.</p>'}
  </details>`;
 }else overview.push(['Camera / equipment',[p.cameraBrand,p.cameraModel].filter(Boolean).join(' ')||p.camera,'camera']);
 const specialties=p.specialtyList??String(p.specialties??'').split(',').map(item=>item.trim()).filter(Boolean);
 const cards=profileStatCards(model?overview.slice(0,1):overview);
 const availability=model?profileStatCards(overview.slice(1)):'';
 return `${model?`<div class="model-profile-facts${cards?'':' model-profile-facts-empty'}">${cards}${details}
  ${availability?`<div class="model-profile-availability">${availability}</div>`:''}</div>`:cards}
  ${specialties.length?`<section class="creative-specialties"><h2 class="eyebrow icon-label">${uiIcon('specialties')}Specialties</h2><ul>${specialties.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></section>`:''}`;
}
function memberPortfolioContent(u){
 const photos=u.profile.portfolio;
 return photos?.length?`<h2 class="portfolio-title">Selected work.</h2><div class="public-portfolio" data-portfolio-gallery>
  ${photos.map((ref,index)=>portfolioThumbnail(ref,u.name,index)).join('')}</div>`:'';
}
function memberProfileContent(u,includePortfolio=true) {
 const p=u.profile;
 if(u.blurred)return `<div class="profile-cover guest-profile">${blurredProfile(u)}<div>${socialLinks(p)}<a class="button" href="/#login">Sign in to view this profile ↗</a></div></div>`;
 return `<div class="profile-cover">${avatar(u,'large')}<div>
  <p class="eyebrow">${roleLabel(u.role)}</p><p>${esc(p.bio||'This creative is still writing their introduction.')}</p>
  ${memberProfileStats(u)}
  ${socialLinks(p,true)}</div></div>
  ${includePortfolio?memberPortfolioContent(u):''}`;
}
function memberProfile(u) {
 return page(u.blurred?'Creative profile':esc(u.name),u.blurred?'SOUTHWEST SHOOT':'MEET THE CREATIVE',
  `<section class="section profile-page">${u.verified?'<span class="studio-badge">✓ Verified member</span>':''}
   ${typeof u.favorite==='boolean'?`<button class="quiet-button" data-creative="favorite" data-member-id="${esc(u.id)}" data-enabled="${!u.favorite}">${u.favorite?'Remove favorite':'Save favorite'}</button>`:''}
   ${memberProfileContent(u)}</section>`);
}
function ownProfilePreview(user,publicMember) {
 return page(esc(user.name),'PUBLIC PROFILE PREVIEW',`<section class="section profile-page">
  <div class="dashboard-actions"><a class="quiet-button" href="/#dashboard">Back to dashboard</a>
   <a class="quiet-button" href="/#dashboard/profile">Edit profile</a>
   ${publicMember?.profileUrl?`<a class="quiet-button" href="${profileHref(publicMember)}">Open published profile ↗</a>`:''}</div>
  <p class="notice">${publicMember?'This is how your profile looks to signed-in members.':'Only you can see this preview. Your profile is not listed in Creatives.'}</p>
  ${memberProfileContent(user)}</section>`);
}
async function renderNamedProfile(role,segment) {
 const version=++accountPageVersion,path=location.pathname;
 const isCurrent=()=>version===accountPageVersion&&location.pathname===path&&!location.hash;
 main.innerHTML='<section class="section"><p role="status">Loading profile…</p></section>';
 try{
  const {member}=await api('/api/profiles/'+role+'/'+segment);
  if(!isCurrent())return;
  if(member.profileUrl!==path)history.replaceState(null,'',member.profileUrl+location.search);
  main.innerHTML=memberProfile(member);
  renderBreadcrumbs('member',member.blurred?'Creative profile':member.name);
  document.title=(member.blurred?'Creative profile':member.name)+' — '+siteTitle();
 }catch(error){
  if(isCurrent())main.innerHTML=page('Profile unavailable','SOUTHWEST SHOOT',`<section class="section"><p>${esc(error.message)}</p><a class="text-button" href="/#members">Browse creatives ↗</a></section>`);
 }
}
async function openShootProfile(memberId,adminPreview=false) {
 const dialog=$('#shoot-profile-dialog');
 const title=$('#shoot-profile-title',dialog),content=$('[data-shoot-profile-content]',dialog);
 title.textContent='Creative profile';
 content.innerHTML='<p role="status">Loading profile…</p>';
 const loading=content.firstElementChild;
 if(!dialog.open)dialog.showModal();
 dialog.scrollTop=0;
 try {
  const id=encodeURIComponent(memberId);
  const {member}=await api(adminPreview?'/api/admin/members/'+id+'/preview':'/api/members/'+id);
  if(!dialog.open||!loading.isConnected)return;
  title.textContent=member.blurred?'Creative profile':member.name;
  content.innerHTML=member.blurred?memberProfileContent(member):`<div class="profile-cover shoot-mini-profile">
   ${avatar(member,'large')}<div><p class="eyebrow">${roleLabel(member.role)}</p>
    ${memberProfileStats(member)}${socialLinks(member.profile)}
   </div></div>
   ${member.profileUrl?`<a class="text-button" href="${profileHref(member)}">Open full profile ↗</a>`:''}`;
 }catch(error){
  if(dialog.open&&loading.isConnected)loading.textContent=error.message;
 }
}
const memberStatusOptions=status=>['pending','approved','declined','suspended'].map(s=>`<option ${s===status?'selected':''} value="${s}">${s[0].toUpperCase()+s.slice(1)}</option>`).join('');
function adminOverview(d){const pending=d.users.filter(u=>u.role!=='admin'&&u.status==='pending'),open=d.events.filter(isOpen);return `<div class="panel-heading"><div><p class="eyebrow">YOUR COMMUNITY, AT A GLANCE</p><h2>Welcome back, ${esc(currentUser.name.split(' ')[0])}.</h2></div><a href="#admin/shoots" class="button">Manage shoots ↗</a></div><div class="stat-grid"><a href="#admin/members" ${hasStaff('members')?'':'hidden'}><span>Members awaiting review</span><strong>${pending.length}</strong></a><a href="#admin/members" ${hasStaff('members')?'':'hidden'}><span>Approved creatives</span><strong>${d.users.filter(u=>u.role!=='admin'&&u.status==='approved').length}</strong></a><a href="#admin/requests" ${hasStaff('attendance')?'':'hidden'}><span>Pending shoot requests</span><strong>${d.requests.filter(r=>r.status==='pending'&&r.payment_status!=='expired').length}</strong></a><a href="#admin/shoots"><span>Upcoming shoots</span><strong>${open.length}</strong></a></div><section class="work-panel" ${hasStaff('members')?'':'hidden'}><h2>Next up.</h2>${pending.length?pending.slice(0,5).map(u=>`<div class="review-row"><div><strong>${esc(u.name)}</strong><p>${roleLabel(u.role)} · ${esc(u.email)}</p></div><button class="button small" data-status-user="${esc(u.id)}" data-status="approved">Approve member ↗</button></div>`).join(''):'<p class="panel-intro">No members waiting for review. New applications will appear here.</p>'}<div class="notice">Only approved members can request places on upcoming shoots.</div></section>`;}
function memberEditForm(user) {
 const p=user.profile;
 return `<form class="platform-form" data-form="member-edit" data-id="${esc(user.id)}">
  <div class="form-grid">
   ${nameFields(user)}
   ${field('Email address','email',user.email,'email','required maxlength="254"'+(hasStaff('admin-operations')?'':' readonly'))}
   ${locationField(p.location,user.id)}
   ${field('Website','website',p.website,'url')}${field('Portfolio website','portfolioUrl',p.portfolioUrl,'url')}${socialFields(p)}
  </div>
  ${specialtyFields(p)}${user.role==='model'?modelSizeFields(p):cameraEquipmentFields(p,user.id)}
  ${area('Bio','bio',p.bio,'maxlength="2500"')}
  ${hasStaff('admin-operations')?'<small>If you change the email address, the member will sign in and verify it again.</small>':''}
  ${formMessage}<button class="button" type="submit">Save member details ↗</button>
 </form>`;
}
function memberRoleCorrection(user) {
 return `<section class="member-role-panel">
  <p>Account type <strong>${roleLabel(user.role)}</strong></p>
  ${user.canChangeRole?`<details class="member-role-correction">
   <summary>Correct account type</summary>
   <form class="platform-form" data-form="member-role" data-id="${esc(user.id)}">
    <p class="help-copy">Use this when a member chose the wrong type at signup.</p>
    <label>New account type<select name="role" required>
     <option value="">Choose a type</option>
     ${['model','photographer'].map(role=>`<option value="${role}" ${user.role===role?'disabled':''}>${roleLabel(role)}</option>`).join('')}
    </select></label>
    ${formMessage}<button type="submit" class="quiet-button">Save account type</button>
   </form>
  </details>`:'<p class="help-copy">This account type is tied to existing shoot requests.</p>'}
 </section>`;
}
let adminMemberRecords=new Map();
function formatLockTime(seconds){
 return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}
function signInLockoutPanel({accounts}){
 const rows=accounts.map(account=>`<tr data-lock-expires="${account.expires}">
  <td><strong>${esc(account.name)}</strong></td>
  <td>${esc(account.email)}</td>
  <td>${esc(roleLabel(account.role))}</td>
  <td>${account.failures}</td>
  <td><strong class="lockout-clock"></strong></td>
  <td><button type="button" class="quiet-button" data-unlock-login="${esc(account.id)}" aria-label="Unlock ${esc(account.name)}">Unlock</button></td>
 </tr>`).join('');
 return `<section class="work-panel" data-lockout-panel>
  <div class="panel-heading"><h2>Locked accounts (<span data-lock-count>${accounts.length}</span>)</h2>
   <button type="button" class="quiet-button" data-refresh-locks>Refresh</button></div>
  <div data-lock-list>${rows?ledgerTable('Locked accounts',['Name','Email','Role','Failed attempts','Time left','Action'],rows):''}</div>
  <p role="status" data-no-locks ${rows?'hidden':''}>No accounts are currently locked.</p>
 </section>`;
}
function startLockoutClock(version,serverTime){
 const panel=$('[data-lockout-panel]');
 if(!panel)return;
 const offset=serverTime-Date.now();
 function tick(){
  if(!panel.isConnected||accountPageVersion!==version)return;
  const now=Date.now()+offset;
  let count=0;
  for(const row of panel.querySelectorAll('[data-lock-expires]')){
   const left=Math.ceil((Number(row.dataset.lockExpires)-now)/1000);
   if(left<=0){row.remove();continue;}
   row.querySelector('.lockout-clock').textContent=formatLockTime(left);
   count++;
  }
  panel.querySelector('[data-lock-count]').textContent=count;
  panel.querySelector('[data-no-locks]').hidden=!!count;
  panel.querySelector('[data-lock-list]').hidden=!count;
  if(count)setTimeout(tick,1000);
 }
 tick();
}
function adminMembers(members) {
 adminMemberRecords=new Map(members.map(member=>[member.id,member]));
 const rows=members.map(user=>`<tr data-member-search="${esc([user.name,user.email,user.role,user.status].join(' ').toLowerCase())}" data-type="${esc(user.role)}" data-status="${esc(user.status)}">
  <td><a class="member-table-person member-admin-link" href="#admin/members/${encodeURIComponent(user.id)}">${avatar(user)}${esc(user.name)}</a></td>
  <td>${roleLabel(user.role)}</td>
  <td>${esc(user.email)}</td>
  <td>${badge(user.status)}</td>
  <td>${transactionTime(user.lastLoginAt)||'Not recorded'}</td>
  <td><div class="ledger-actions"><button type="button" data-edit-member="${esc(user.id)}" aria-label="Edit ${esc(user.name)}">Edit ↗</button></div></td>
 </tr>`).join('');
 return `<section class="work-panel admin-members"><div class="panel-heading"><h2>Members & approvals</h2><span class="count-label">${members.length} ${members.length===1?'member':'members'}</span></div>
 ${members.length?`<div class="form-grid member-filters">
  <label>Search members<input type="search" id="admin-member-search" placeholder="Name or email"></label>
  <label>Type<select id="admin-member-role"><option value="">All types</option><option value="model">Model</option><option value="photographer">Photographer</option></select></label>
  <label>Status<select id="admin-member-status"><option value="">All statuses</option>${memberStatusOptions('')}</select></label>
 </div>
 ${ledgerTable('Members & approvals',['Name','Type','Email','Status','Last login','Actions'],rows)}
 <p id="admin-member-empty" hidden>No matching members.</p>
 <dialog id="admin-member-dialog" aria-labelledby="admin-member-dialog-title"></dialog>`:'<p>No member accounts yet.</p>'}</section>`;
}
function adminMemberProfile(user,ratings,releaseCopies){
 adminMemberRecords=new Map([[user.id,user]]);
 const average=ratings?.length?(ratings.reduce((sum,rating)=>sum+rating.half_stars,0)/(2*ratings.length)).toFixed(2):null;
 const rows=ratings?.map(rating=>`<tr>
  <td>${esc(rating.name)} <small>${esc(roleLabel(rating.role))}</small></td>
  <td><a class="member-admin-link" href="/shoots/${encodeURIComponent(rating.event_id)}">${esc(brandText(rating.eventTitle))}</a>${rating.eventStartsAt?`<small class="rating-event-date">${ledgerDate(rating.eventStartsAt,rating.eventTimeZone)}</small>`:''}</td>
  <td><strong>${rating.half_stars/2} / 5</strong></td>
  <td>${esc(collaborationPreference(rating.work_again))}</td>
  <td class="rating-comment">${rating.comment?esc(rating.comment):'—'}</td>
  <td>${ledgerDate(rating.created)}</td>
 </tr>`).join('');
 return `<section class="work-panel admin-member-profile">
  <div class="panel-heading"><h2>${esc(user.name)}</h2><button type="button" class="quiet-button" data-edit-member="${esc(user.id)}">Edit member ↗</button></div>
  <p>${esc(user.email)} · ${esc(roleLabel(user.role))} · ${badge(user.status)}</p>
  <a class="text-button" href="#admin/members">← Members &amp; approvals</a>
  ${memberProfileContent(user,false)}
  ${ratings?`<section class="admin-member-ratings">
   <h3>Private ratings received</h3>
   <div class="member-average-rating"><strong>${average??'—'}</strong><span>/ 5 · ${ratings.length} ${ratings.length===1?'rating':'ratings'}</span></div>
   ${rows?ledgerTable('Individual attendee ratings',['Reviewer','Event attended','Rating','Work together again','Comment','Submitted'],rows):'<p>No ratings received yet.</p>'}
  </section>`:''}
  ${Array.isArray(releaseCopies)?`<section class="admin-member-releases">
   <div class="panel-heading"><h3>Signed release forms</h3><span class="count-label">${releaseCopies.length} ${releaseCopies.length===1?'signed copy':'signed copies'}</span></div>
   ${signedReleaseTable(releaseCopies)}
  </section>`:''}
  ${memberPortfolioContent(user)}
  <dialog id="admin-member-dialog" aria-labelledby="admin-member-dialog-title"></dialog>
 </section>`;
}
function showMemberEditor(userId) {
 const user=adminMemberRecords.get(userId),dialog=$('#admin-member-dialog');
 if(!user||!dialog||(dialog.open&&dialog.dataset.memberId===userId))return;
 dialog.dataset.memberId=userId;
 dialog.innerHTML=`<button class="close" type="button" data-close aria-label="Close member editor">×</button>
  <h2 id="admin-member-dialog-title">${esc(user.name)}</h2>
  <div class="member-editor-content">
   <p class="muted">Joined ${ledgerDate(user.created)} · ${user.emailVerified?'Email verified':'Email verification pending'}</p>
   ${memberRoleCorrection(user)}
   <label class="account-status-label">Account status<select data-member-status="${esc(user.id)}">${memberStatusOptions(user.status)}</select></label>
   <div class="member-account-actions">
    ${['approved','pending'].includes(user.status)&&!user.id.startsWith('model-qa-')?`<a class="quiet-button" href="#admin/notifications/to/${encodeURIComponent(user.id)}">Send message</a>`:''}
    ${hasStaff('admin-operations')?`<button class="quiet-button" type="button" data-reset-user="${esc(user.id)}">Create password reset link</button>
    <button class="quiet-button danger" type="button" data-delete-member="${esc(user.id)}">Delete member</button>`:''}
   </div>
   <div class="reset-result" id="reset-${esc(user.id)}"></div>
   ${memberEditForm(user)}
   ${user.profile.portfolio?.length?`<div class="portfolio-grid">${user.profile.portfolio.map(ref=>`<img src="/media/${esc(ref)}" alt="Member portfolio image" loading="lazy">`).join('')}</div>`:''}
  </div>`;
 if(!dialog.open)dialog.showModal();
}
function filterAdminMembers() {
 const query=$('#admin-member-search').value.trim().toLowerCase();
 const role=$('#admin-member-role').value,status=$('#admin-member-status').value;
 let matches=0;
 for(const row of $$('[data-member-search]')){
  row.hidden=!(row.dataset.memberSearch.includes(query)&&(!role||role===row.dataset.type)&&(!status||status===row.dataset.status));
  if(!row.hidden)matches++;
 }
 $('#admin-member-empty').hidden=matches>0;
}
function emailSettings(templates) {
 return `<section class="work-panel"><div class="panel-heading"><h2>Email templates</h2></div>
  <p class="panel-intro">Edit the subject, heading, message, and button text. Placeholders fill in member and event details. The app supplies the links and the invoice QR code.</p>
  ${templates.map(template=>`<details class="email-template" id="email-template-${esc(template.id)}"><summary>${esc(template.label)} <span>${template.custom?'Customized':'Default'}</span></summary>
   <form class="platform-form" data-form="email-template" data-id="${esc(template.id)}">
    ${field('Subject','subject',template.subject,'text','required maxlength="180"')}
    ${field('Heading','heading',template.heading,'text','required maxlength="120"')}
    ${area('Message','body',template.body,'required maxlength="5000"')}
    <small>Available placeholders ${template.tokens.map(token=>`<code>{${esc(token)}}</code>`).join(' ')}</small>
    ${field('Button text','action',template.action,'text','required maxlength="80"')}${formMessage}
    <div class="form-actions"><button type="submit" class="button">Save template ↗</button>${template.custom?`<button type="button" class="quiet-button" data-restore-template="${esc(template.id)}">Restore default</button>`:''}</div>
   </form>
  </details>`).join('')}
 </section>`;
}
const admissionField = (event, role) => field(`${roleLabel(role)} admission (USD)`,`${role}Price`,(admissionPrice(event,role)/100).toFixed(2),'number','required min="0" max="999999.99" step="0.01"');
function shootRoleFields(event,role) {
 const required=(!event.id||event.modelSpots!==undefined)?' required':'';
 const spots=field(`${roleLabel(role)} spots`,`${role}Spots`,event[`${role}Spots`]??(event.id?'':10),'number',
  `min="${(event.occupiedSpots??event.approvedSpots)?.[role]??0}" max="10000" step="1"${required}`);
 return `<fieldset class="shoot-role-fields"><legend>${roleLabel(role)}s</legend>
  ${admissionField(event,role)}${spots}
 </fieldset>`;
}
function adminSpotSummary(event) {
 const approved=event.approvedSpots??{model:0,photographer:0};
 const occupied=event.occupiedSpots??approved;
 if(event.modelSpots===undefined){
  const left=Math.max(0,event.capacity-occupied.model-occupied.photographer);
  return `<span title="${approved.model} models and ${approved.photographer} photographers confirmed">${left}/${event.capacity} shared</span>`;
 }
 return `Models ${event.modelSpots-occupied.model}/${event.modelSpots} · Photographers ${event.photographerSpots-occupied.photographer}/${event.photographerSpots}`;
}
function scheduleRow(day={}) {
 return `<div class="shoot-day-row" data-shoot-day>
  ${field('Date','shootDate',day.date,'date')}
  ${field('Start time','startTime',day.startTime,'time')}
  ${field('End time','endTime',day.endTime,'time')}
  <div class="form-actions shoot-day-actions">
   <button type="button" class="quiet-button" data-duplicate-shoot-day>Duplicate</button>
   <button type="button" class="quiet-button" data-remove-shoot-day>Remove date</button>
  </div>
 </div>`;
}
function legacyScheduleDay(event) {
 if(!event.startsAt)return {};
 const [date,startTime]=new Intl.DateTimeFormat('sv-SE',{timeZone:event.timeZone||'America/Phoenix',dateStyle:'short',timeStyle:'short'}).format(new Date(event.startsAt)).split(' ');
 return {date,startTime};
}
function scheduleEditor(event) {
 const days=event.schedule?.length?event.schedule:[legacyScheduleDay(event)];
 const legacy=event.startsAt&&!event.schedule?.length;
 const timeZone=event.timeZone||(event.startsAt?'America/Phoenix':'');
 const zones=['UTC',...(Intl.supportedValuesOf?.('timeZone')??['America/Phoenix'])];
 return `<fieldset class="shoot-schedule-editor" ${legacy?'data-legacy-day':''}><legend>Shoot schedule (event local time)</legend>
  <label class="shoot-time-zone">Event time zone
   <input name="timeZone" list="shoot-time-zones" value="${esc(timeZone)}" placeholder="Search by city or region" autocomplete="off" maxlength="100">
   <datalist id="shoot-time-zones">${zones.map(zone=>`<option value="${esc(zone)}">`).join('')}</datalist>
  </label>
  <div class="shoot-schedule-rows" data-shoot-days>${days.map(scheduleRow).join('')}</div>
  <button type="button" class="quiet-button" data-add-shoot-day>Add another date</button>
 </fieldset>`;
}
const sortedShoots = events => [...events].sort((a,b)=>
 (Date.parse(b.startsAt||`${b.year||'1900'}-01-01`)||0)-(Date.parse(a.startsAt||`${a.year||'1900'}-01-01`)||0));
function destinationTravelFields(travel) {
 const url=(label,name)=>field(label,name,travel[name],'url','maxlength="1000" placeholder="https://…"');
 const notes=(label,name,placeholder)=>area(label,name,travel[name],`maxlength="1200" placeholder="${placeholder}"`);
 return `<fieldset class="destination-travel-group"><legend>${uiIcon('plane')}Flights</legend>
   <div class="form-grid">
    ${field('Recommended airport','airport',travel.airport,'text','maxlength="160" placeholder="Airport name or code"')}
    ${url('Flight information link','flightUrl')}
   </div>
   ${notes('Flight details','flightInfo','Recommended arrival and departure windows or suggested flights')}
  </fieldset>
  <fieldset class="destination-travel-group"><legend>${uiIcon('bed')}Hotel</legend>
   <div class="form-grid">
    ${field('Hotel name','hotelName',travel.hotelName,'text','maxlength="160"')}
    ${url('Hotel booking link','hotelUrl')}
   </div>
   ${notes('Hotel details','hotelInfo','Address, room block, booking deadline, or check-in time')}
  </fieldset>
  <fieldset class="destination-travel-group"><legend>${uiIcon('car')}Rides and parking</legend>
   <div class="form-grid">${field('Meeting point or address','meetingPoint',travel.meetingPoint,'text','maxlength="240" placeholder="Hotel lobby, trailhead, or street address"')}
    ${url('Map link','mapUrl')}${url('Ride or shuttle link','rideUrl')}</div>
   ${notes('Ride details','transportation','Airport pickup, shuttle times, rideshare, or parking instructions')}
  </fieldset>
  <fieldset class="destination-travel-group"><legend>${uiIcon('id')}Check-in and ID</legend>
   <label>Passport or ID required<select name="idRequirement"><option value="">Not specified</option>
    ${Object.entries(destinationIdLabels).map(([value,label])=>`<option value="${value}" ${travel.idRequirement===value?'selected':''}>${label}</option>`).join('')}
   </select></label>
   ${notes('ID notes','idNotes','Documents guests should bring')}
   ${notes('Arrival and check-in','arrival','Where to check in and what time to arrive')}
  </fieldset>`;
}
function hostVillaFields(villa){
 const roleFields=(role,label)=>`<div class="form-grid">
  ${field(label+' villa price (USD)',role+'VillaPrice',villa?.[role]?.priceCents/100||'0','number','min="0" step="0.01" max="999999.99" required')}
  ${field(label+' villa spots',role+'VillaSpots',villa?.[role]?.spots??0,'number','min="0" step="1" max="10000" required')}
 </div>`;
 return `<fieldset class="destination-travel-group">
  <legend>${uiIcon('villa')}Host villa</legend>
  <label class="check-label"><input type="checkbox" name="villaEnabled" data-villa-toggle ${villa?'checked':''}> Host offers villa lodging</label>
  <fieldset class="villa-options" data-villa-options ${villa?'':'disabled hidden'}>
   <p class="help-copy">Guests can add one villa spot during booking. Limits apply separately to each shoot using this travel set.</p>
   ${roleFields('model','Model')}${roleFields('photographer','Photographer')}
  </fieldset>
 </fieldset>`;
}
function destinationTravelDraft(set) {
 return {name:set.name.slice(0,113)+' (copy)',travel:set.travel};
}
function adminDestinationTravel({sets,editor,fromShoot}) {
 const editing=editor?.id;
 const list=sets.map(set=>`<tr><td><strong>${esc(set.name)}</strong></td><td>${esc(set.travel.airport||'—')}</td><td>${esc(set.travel.hotelName||'—')}</td>
  <td><div class="ledger-actions">
   <a class="quiet-button" href="#admin/destination-travel/edit/${encodeURIComponent(set.id)}">Edit</a>
   <a class="quiet-button" href="#admin/destination-travel/duplicate/${encodeURIComponent(set.id)}">Duplicate</a>
  </div></td></tr>`).join('');
 return `<div class="panel-heading"><h2>Destination travel</h2><a class="button small" href="#admin/destination-travel/new">+ New travel set</a></div>
 ${editor?`<section class="work-panel"><h2>${editing?'Edit travel set':'New travel set'}</h2>
  <form class="platform-form" data-form="destination-travel-set" data-id="${esc(editing||'')}">
   ${field('Travel set name','setName',editor.name,'text','required maxlength="120" placeholder="e.g. Sedona weekend"')}
   <p class="help-copy">The set name appears in Admin. The details below appear on every published shoot using the set. ${fromShoot?'After saving, select this set in the shoot editor.':''}</p>
   ${destinationTravelFields(editor.travel??{})}${hostVillaFields(editor.travel?.villa)}${formMessage}
   <div class="form-actions"><button type="submit" class="button">Save travel set</button><a class="quiet-button" href="#admin/destination-travel">Cancel</a></div>
  </form></section>`:''}
 ${list?ledgerTable('Saved travel sets',['Set name','Airport','Hotel','Actions'],list):'<p>No destination travel sets yet.</p>'}`;
}
function destinationTravelEditor(event,sets=[]) {
 const active=event.category==='Destination',legacy=!!event.destinationTravel&&!event.destinationTravelSetId;
 return `<fieldset class="destination-travel-editor" data-destination-travel ${active?'':'hidden disabled'} data-destination-only>
  <legend>${uiIcon('suitcase')}Destination travel</legend>
  <label>Travel set<select name="destinationTravelSetId">
   <option value="">No travel set</option>
   ${legacy?'<option value="existing" selected>Keep existing shoot travel details</option>':''}
   ${sets.map(set=>`<option value="${esc(set.id)}" ${event.destinationTravelSetId===set.id?'selected':''}>${esc(set.name)}</option>`).join('')}
  </select></label>
  <p class="help-copy">Changes to the selected set appear on every shoot using it.</p>
  <div class="form-actions">
   <a class="quiet-button" href="#admin/destination-travel">Manage travel sets ↗</a>
   ${legacy?`<a class="quiet-button" href="#admin/destination-travel/from/${encodeURIComponent(event.id)}">Copy existing details to a new set ↗</a>`:''}
  </div>
 </fieldset>`;
}
function beforeBookingEditor(event) {
 const booking=event.beforeBooking??{};
 return `<fieldset class="destination-travel-editor" data-before-booking data-destination-only ${event.category==='Destination'?'':'hidden disabled'}>
  <legend>${uiIcon('clipboard')}Before You Book</legend>
  <p class="help-copy">Use the destination’s local time. Include the day or date in each window if it helps travelers plan.</p>
  ${area('What’s included','included',booking.included,'maxlength="2000" placeholder="Shoot sessions, meals, transfers, or other inclusions"')}
  <div class="form-grid">
   ${field('Recommended arrival (local time)','arrivalWindow',booking.arrivalWindow,'text','maxlength="300" placeholder="e.g. Friday, noon–4 PM"')}
   ${field('Recommended departure (local time)','departureWindow',booking.departureWindow,'text','maxlength="300" placeholder="e.g. Monday, after 11 AM"')}
  </div>
  ${area('Model packing list','modelPacking',booking.modelPacking,'maxlength="2000" placeholder="One item per line"')}
  ${area('Photographer packing list','photographerPacking',booking.photographerPacking,'maxlength="2000" placeholder="One item per line"')}
 </fieldset>`;
}
function eventFlyerFields(event){
 const images=[['/assets/flyer-turkey.jpg','Turkey Thong original flyer'],['/assets/flyer-spring.jpg','Spring original flyer'],
  ['/assets/flyer-frosty.jpg','Frosty original flyer'],['/assets/hero.jpg','South Mountain'],['/assets/pool.jpg','Poolside'],['/assets/studio.jpg','Studio']];
 const current=event.image||'/assets/hero.jpg';
 if(!images.some(([url])=>url===current))images.push([current,'Current flyer']);
 return `<fieldset class="destination-travel-editor event-flyer-field">
  <legend>Flyer / cover image</legend>
  <img class="event-flyer-preview" data-event-flyer-preview src="${esc(asset(current))}" alt="Selected shoot flyer">
  <label>Selected flyer<select name="image" id="event-image">${images.map(([url,label])=>`<option value="${esc(url)}" ${url===current?'selected':''}>${esc(label)}</option>`).join('')}</select></label>
  <div class="form-actions">
   <button type="button" class="quiet-button" data-open-flyer-library>Choose existing flyer</button>
   <label class="upload-label">Upload a new flyer<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="event"></label>
  </div>
  <p class="form-message" id="event-upload-status" role="status"></p>
  <dialog class="community-library" data-flyer-library aria-labelledby="flyer-library-title">
   <button type="button" class="close" data-close aria-label="Close flyer picker">×</button>
   <h2 id="flyer-library-title" tabindex="-1">Choose a flyer</h2>
   <div class="form-actions">
    <button type="button" class="quiet-button" data-flyer-source="shoot-flyers" aria-pressed="true">Media Library</button>
    <button type="button" class="quiet-button" data-flyer-source="bundled" aria-pressed="false">Assets</button>
   </div>
   <div data-image-library-results></div>
  </dialog>
 </fieldset>`;
}
function setEventFlyer(form,url,label,message){
 const select=form.elements.image;
 if(!Array.from(select.options).some(option=>option.value===url))select.add(new Option(label,url));
 select.value=url;
 $('[data-event-flyer-preview]',form).src=asset(url);
 $('#event-upload-status',form).textContent=message;
}
function eventEditor(e={},sets=[]){const categories=new Set(['Studio','House','Outside','Destination','Seasonal','Editorial','Lifestyle',e.category].filter(Boolean));return `<section class="work-panel"><h2>${e.id?'Edit shoot.':'Create a shoot.'}</h2><form data-form="event" data-id="${esc(e.id||'')}" class="platform-form"><div class="form-grid">${field('Shoot title','title',e.title,'text','required maxlength="160"')}<label>Category<select name="category">${[...categories].map(s=>`<option ${s===e.category?'selected':''}>${esc(s)}</option>`).join('')}</select></label><div class="shoot-location">${field('Location','location',e.location,'text','maxlength="200"')}</div>${shootRoleFields(e,'model')}${shootRoleFields(e,'photographer')}<p class="capacity-total">Total capacity <output data-capacity-total>${e.capacity??20}</output></p><label>Publication status<select name="status">${['draft','published','archived'].map(s=>`<option value="${s}" ${s===(e.status||'draft')?'selected':''}>${s==='draft'?'Draft — private':s==='published'?'Published — requests open':'Archived — past event'}</option>`).join('')}</select></label>${field('Archive year (for past events)','year',e.year||new Date().getFullYear(),'number','min="2000" max="2100"')}</div>${scheduleEditor(e)}${beforeBookingEditor(e)}${destinationTravelEditor(e,sets)}${eventFlyerFields(e)}${area('Description / shoot brief','description',e.description,'maxlength="5000"')}${e.id&&e.modelSpots===undefined?`<p class="help-copy">This shoot currently has ${e.capacity} shared spots. Enter both limits to split capacity by role.</p>`:''}<p class="help-copy">Publishing requires a future date and location. Set either price to zero for free admission for that role. Approved members can pay from their workspace.</p>${formMessage}<div class="form-actions"><button class="button" type="submit">${e.id?'Save changes':'Create shoot'} ↗</button><button type="button" class="quiet-button" data-cancel-event>Cancel</button></div></form></section>`;}
function adminShootDate(event) {
 const calendarDate=value=>new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00-07:00':value);
 const start=calendarDate(event.startsAt),end=calendarDate(event.endsAt);
 if(!event.startsAt||!Number.isFinite(start.getTime()))return event.status==='archived'&&event.year?esc(event.year):'Unscheduled';
 const formatter=event.timeZone?new Intl.DateTimeFormat('en-US',{month:'numeric',day:'numeric',year:'numeric',timeZone:event.timeZone}):ledgerDateFormat;
 const startLabel=formatter.format(start);
 const endLabel=end>start?formatter.format(end):startLabel;
 const date=(value,label)=>`<time datetime="${esc(value)}">${label}</time>`;
 return date(event.startsAt,startLabel)+(startLabel===endLabel?'':`–${date(event.endsAt,endLabel)}`);
}
function adminShoots({events,removedDrafts=[]}) {
 const rows=sortedShoots(events).map(event=>`<tr>
  <td>${adminShootDate(event)}</td>
  <td><div class="admin-shoot-title"><img src="${esc(asset(event.image))}" alt="" loading="lazy" width="24" height="32"><strong>${esc(brandText(event.title))}</strong></div></td>
  <td>${esc(event.location||'—')}</td>
  <td>${adminSpotSummary(event)}</td>
  <td>Models ${admissionLabel(admissionPrice(event,'model'))} · Photographers ${admissionLabel(admissionPrice(event,'photographer'))}</td>
  <td>${badge(event.status)}</td>
  <td><div class="ledger-actions"><button type="button" data-studio="duplicate" data-event-id="${esc(event.id)}">Duplicate</button><button type="button" data-edit-event="${esc(event.id)}" aria-label="Edit ${esc(brandText(event.title))}">Edit ↗</button>
   ${event.status==='draft'?`<a class="quiet-button" href="#admin/shoot-preview/${encodeURIComponent(event.id)}" aria-label="Preview ${esc(brandText(event.title))}">Preview ↗</a>
   <button type="button" data-remove-draft="${esc(event.id)}" aria-label="Remove ${esc(brandText(event.title))}">Remove</button>`:''}
   ${event.ratingsAvailable&&hasStaff('admin-operations')?`<a class="quiet-button" href="${shootUrl(event.id)}">View ratings ↗</a>`:''}
  </div></td>
 </tr>`).join('');
 const removed=removedDrafts.slice().sort((a,b)=>b.removedDraftAt.localeCompare(a.removedDraftAt)).map(draft=>`<tr>
  <td>${esc(brandText(draft.title))}</td><td><div class="ledger-actions"><button type="button" data-restore-draft="${esc(draft.id)}"
   aria-label="Restore ${esc(brandText(draft.title))}">Restore</button>
   ${hasStaff('admin-operations')?`<button type="button" class="danger" data-delete-draft="${esc(draft.id)}"
    aria-label="Permanently delete ${esc(brandText(draft.title))}" aria-haspopup="dialog">Delete permanently</button>`:''}
  </div></td></tr>`).join('');
 return `<div class="panel-heading"><h2>Manage shoots</h2><div class="form-actions">
  ${hasStaff('travel')?`<a class="quiet-button icon-label" href="#admin/destination-travel">${uiIcon('suitcase')}Destination Travel</a>`:''}
  <button class="button small" type="button" data-new-event>+ New shoot</button>
 </div></div>
  <div id="event-editor"></div>
  <div class="admin-shoot-list">${rows?ledgerTable('Manage shoots',['Date','Shoot','Location','Spots left','Admission','Status','Actions'],rows):'<p>No shoots yet.</p>'}</div>
  ${removed?`<details class="work-panel" data-removed-drafts><summary>Removed drafts (${removedDrafts.length})</summary>
   ${ledgerTable('Removed drafts',['Shoot','Actions'],removed)}</details>`:''}
  ${removed&&hasStaff('admin-operations')?`<dialog id="delete-draft-dialog" aria-labelledby="delete-draft-title">
   <button class="close" type="button" data-close aria-label="Close draft deletion">×</button>
   <h2 id="delete-draft-title">Permanently delete draft?</h2>
   <div data-delete-draft-content></div>
  </dialog>`:''}`;
}
async function openDraftDeletion(eventId){
 const dialog=$('#delete-draft-dialog'),content=$('[data-delete-draft-content]',dialog);
 dialog.dataset.eventId=eventId;
 content.innerHTML='<p role="status">Checking the draft and its flyer…</p>';
 dialog.showModal();
 try{
  const draft=await api('/api/admin/events/'+encodeURIComponent(eventId)+'/delete-draft');
  if(!dialog.open||!dialog.isConnected||dialog.dataset.eventId!==eventId)return;
  content.innerHTML=`<form class="platform-form" data-form="delete-draft" data-id="${esc(eventId)}" data-usage-token="${esc(draft.usageToken)}">
   <p><strong>${esc(brandText(draft.title))}</strong> will be removed from the website and database. This cannot be undone.</p>
   ${draft.image?`<section class="admin-media-usage">
    <h3>Draft flyer</h3><img class="event-flyer-preview" src="${esc(asset(draft.image))}" alt="Draft flyer">
    <h3>Other places using the flyer</h3>
    ${draft.uses.length?`<ul>${draft.uses.map(use=>`<li><span>${esc(use.type)}</span> <a href="${esc(use.href)}" target="_blank" rel="noopener">${esc(brandText(use.label))}</a></li>`).join('')}</ul>`:'<p>No other uses found.</p>'}
    ${draft.uploadId?`<label class="check-label"><input type="checkbox" name="uploadId" value="${esc(draft.uploadId)}"> Also permanently delete this flyer</label>
     ${draft.uses.length?'<p class="notice">Deleting the flyer also removes it from the places listed above. Pages that require an image will use a default.</p>':''}`:`<p class="help-copy">${draft.bundled?'This flyer stays with the site assets.':'The uploaded flyer could not be found.'}</p>`}
   </section>`:''}
   ${formMessage}<div class="form-actions">
    <button type="button" class="quiet-button" data-close>Cancel</button>
    <button type="submit" class="quiet-button danger">Delete permanently</button>
   </div>
  </form>`;
  $('[data-close]',content).focus();
 }catch(error){
  if(dialog.open&&dialog.isConnected&&dialog.dataset.eventId===eventId)content.textContent=error.message;
 }
}
function attendanceAction(request) {
 const {status,automatic,payment_status,amount_cents,refunded_cents}=request;
 if(status==='withdrawn')return '';
 if(payment_status==='paid'&&refunded_cents<amount_cents){
  const label=status==='approved'?'Confirmed by payment':status==='pending'&&automatic?'Payment received. Confirming spot…':'Payment received';
  return label;
 }
 if(status==='pending'&&automatic){
  return payment_status==='expired'?'Checkout expired':'Waiting for checkout';
 }
 const canApprove=!automatic&&status!=='approved';
 const canDecline=status!=='declined'&&(!payment_status||payment_status==='expired'||refunded_cents===amount_cents);
 return canApprove||canDecline?`<div class="ledger-actions">
  ${canApprove?`<button class="quiet-button" data-request-decision="${esc(request.id)}" data-status="approved">Approve</button>`:''}
  ${canDecline?`<button class="quiet-button danger" data-request-decision="${esc(request.id)}" data-status="declined">Decline</button>`:''}
 </div>`:'';
}
function adminRequests({requests}) {
 const rows=requests.map(request=>`<tr>
  <td>${transactionTime(request.created)}</td>
  <td>${esc(brandText(request.eventTitle))}</td>
  <td>${adminUserLink(request.user_id,request.role,request.name)}</td>
  <td>${roleLabel(request.role)}</td>
  <td>${esc(request.email)}</td>
  <td>${badge(request.status)}</td>
  <td>${attendanceAction(request)||'—'}</td>
  <td>${request.note?`<div class="ledger-actions"><button type="button" data-attendance-note="${esc(request.note)}">View note</button></div>`:'—'}</td>
 </tr>`).join('');
 return `<section class="work-panel admin-attendance"><h2>Attendance requests</h2>
  ${rows?ledgerTable('Attendance requests',['Requested','Shoot','Member','Type','Email','Status','Actions','Note'],rows):'<p>No requests yet. Publish a future shoot so approved members can reserve a spot.</p>'}
  <dialog id="attendance-note-dialog" aria-labelledby="attendance-note-title">
   <button class="close" type="button" data-close aria-label="Close attendance note">×</button>
   <h2 id="attendance-note-title">Attendance note</h2>
   <p class="request-note" data-attendance-note-text></p>
  </dialog>
 </section>`;
}
function partnerRow(logo={},index=0,list=[logo]) {
 return `<div class="partner-edit-row" data-partner-row>
  <div class="partner-edit-preview">${logo.image?`<img src="${esc(asset(logo.image))}" alt="">`:'<span>No icon</span>'}</div>
  <div>${field('Partner name','partnerName',logo.name,'text','required maxlength="100"')}
   <input type="hidden" name="partnerImage" value="${esc(logo.image)}">
   <div class="form-actions">
    <button type="button" class="quiet-button" data-open-website-library="partnerImage">Choose from Media Library</button>
    <label class="upload-label">Upload or replace icon<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="partner"></label>
   </div>
   <p class="form-message" data-partner-upload-status role="status"></p>
  </div>
  <div class="partner-row-actions">
   <button type="button" class="quiet-button" data-move-partner="up" ${index===0?'disabled':''}>Move up</button>
   <button type="button" class="quiet-button" data-move-partner="down" ${index===list.length-1?'disabled':''}>Move down</button>
   <button type="button" class="quiet-button danger" data-remove-partner>Remove</button>
  </div>
 </div>`;
}
function updatePartnerMoves(rows) {
 const items=$$('[data-partner-row]',rows);
 items.forEach((item,index)=>{
  $('[data-move-partner="up"]',item).disabled=index===0;
  $('[data-move-partner="down"]',item).disabled=index===items.length-1;
 });
}
function adminPartners(logos,columns) {
 return `<section class="work-panel"><h2>Partner icons</h2><p class="panel-intro">Edit the logos shown in the In good company carousel.</p>
  <form class="platform-form" data-form="partners">
   ${field('Columns per slide','columns',columns,'number','min="1" max="24" step="1" required')}
   <div data-partner-rows>${logos.map(partnerRow).join('')}</div>
   ${formMessage}<div class="form-actions"><button class="button" type="submit">Save partner icons ↗</button><button class="quiet-button" type="button" data-add-partner>Add partner</button></div>
   ${websiteMediaDialog('partner-library')}
  </form></section>`;
}
function testerInvites(configured,maintenance) {
 return `<section class="work-panel">
  <h2>Invite a tester</h2>
  <p class="panel-intro">The email links to signup. Testers verify their email and go through the usual member approval process.</p>
  ${maintenance?'<p class="notice">Maintenance is on. Testers can open their invitation, and can sign up once maintenance ends.</p>':''}
  ${configured?'':'<p class="notice" role="status">Email delivery is unavailable. Check the site’s SMTP settings.</p>'}
  <form class="platform-form" data-form="tester-invite">
   ${field('Email address','email','','email','maxlength="254" required')}
   ${field('Name (optional)','name','','text','maxlength="120"')}
   ${area('Personal note (optional)','note','','maxlength="1000"')}
   ${formMessage}<button type="submit" class="button"${configured?'':' disabled'}>Send invitation ↗</button>
  </form>
  ${hasStaff('emails')?'<p class="panel-intro"><a class="text-button" href="#admin/emails">Edit the Tester invitation email template ↗</a></p>':''}
 </section>`;
}
function adminMaintenance(enabled) {
 return `<section id="admin-maintenance" class="work-panel" tabindex="-1">
  <h2>Maintenance mode</h2><p class="panel-intro">Pause member changes, sign-ups, and new bookings while you make updates. Visitors can browse and admins can keep working. Stripe can still finish payments already in progress.</p>
  <p class="panel-intro">Bookmark <a class="text-button" href="/admin">/admin</a> to sign in during maintenance. You can turn maintenance off directly from <a class="text-button" href="/admin/settings">Admin Settings</a>.</p>
  <form class="platform-form" data-form="maintenance">
   <label class="check-label"><input type="checkbox" name="enabled" ${enabled?'checked':''}> Turn on maintenance mode</label>
   ${formMessage}<button type="submit" class="button">Save maintenance setting</button>
  </form>
 </section>`;
}
let slideMediaChoices;
function slideOptionList(choices,selected) {
 return Object.entries(choices).map(([url,label])=>`<option value="${esc(url)}"${url===selected?' selected':''}>${esc(label)}</option>`).join('');
}
function slideMediaPreview(image,video){
 return video?`<video src="${esc(asset(video))}" ${image?`poster="${esc(asset(image))}"`:''} controls muted playsinline preload="metadata" aria-label="Slide video preview"></video>`
  :image?`<img src="${esc(asset(image))}" alt="">`:'<span>No preview</span>';
}
function updateSlideMediaPreview(row){
 $('.slide-edit-preview',row).innerHTML=slideMediaPreview($('[name=slideImage]',row).value,$('[name=slideVideo]',row).value);
}
function setSlideMedia(row,field,url,label,message){
 const select=$('[name="'+field+'"]',row);
 if(!Array.from(select.options).some(option=>option.value===url))select.add(new Option(label,url));
 select.value=url;
 updateSlideMediaPreview(row);
 $('[data-slide-upload-status]',row).textContent=message;
}
function slideRow(slide={},index=0,list=[slide]) {
 const choices={...slideMediaChoices.images};
 if(slide.image?.startsWith('/media/'))choices[slide.image]='Uploaded image';
 const videos={...slideMediaChoices.videos};
 if(slide.video?.startsWith('/media/'))videos[slide.video]='Uploaded MP4 video';
 return `<fieldset class="slide-edit-row" data-slide-row>
  <legend>Slide ${index+1}</legend>
  <div class="slide-edit-media">
   <div class="slide-edit-preview">${slideMediaPreview(slide.image,slide.video)}</div>
   <div class="slide-edit-actions">
    <button type="button" class="quiet-button" data-move-slide="up" ${index===0?'disabled':''}>Move up</button>
    <button type="button" class="quiet-button" data-move-slide="down" ${index===list.length-1?'disabled':''}>Move down</button>
    <button type="button" class="quiet-button danger" data-remove-slide>Delete slide</button>
   </div>
  </div>
  <div class="form-grid">
   ${field('Headline','slideHeadline',slide.headline,'text','required maxlength="80"')}
   ${field('Accent line','slideAccent',slide.accent,'text','maxlength="80"')}
   ${field('Text above headline','slideEyebrow',slide.eyebrow,'text','maxlength="100"')}
   ${field('Caption','slideCaption',slide.caption,'text','maxlength="120"')}
   <div class="slide-media-choice"><label>Background image<select name="slideImage" required><option value="">Choose an image</option>${slideOptionList(choices,slide.image)}</select></label>
    <button type="button" class="quiet-button" data-open-website-library="slideImage">Choose image from Media Library</button></div>
   <div class="slide-media-choice"><label>Background video<select name="slideVideo"><option value="">None</option>${slideOptionList(videos,slide.video)}</select></label>
    <button type="button" class="quiet-button" data-open-website-library="slideVideo">Choose video from Media Library</button></div>
  </div>
  <label class="upload-label">Upload background image<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="slide"></label>
  <label class="upload-label">Upload MP4 video<input type="file" accept="video/mp4,.mp4" data-slide-video-upload></label>
  <small>MP4 up to 20 MB.</small>
  <p class="form-message" data-slide-upload-status role="status"></p>
 </fieldset>`;
}
function updateSlideOrder(rows) {
 const items=$$('[data-slide-row]',rows);
 items.forEach((row,index)=>{
  $('legend',row).textContent='Slide '+(index+1);
  $('[data-move-slide="up"]',row).disabled=index===0;
  $('[data-move-slide="down"]',row).disabled=index===items.length-1;
 });
}
function adminSlides({slides,images,videos}) {
 slideMediaChoices={images,videos};
 return `<section class="work-panel"><h2>Homepage slides</h2>
  <p class="panel-intro">The first slide opens on the homepage. Save to publish the order and apply additions or deletions.</p>
  <form class="platform-form" data-form="slides">
   <div data-slide-rows>${slides.map(slideRow).join('')}</div>
   ${formMessage}<div class="form-actions"><button class="button" type="submit">Save slides</button>
    <button class="quiet-button" type="button" data-add-slide>Add slide</button></div>
   ${websiteMediaDialog('slide-library')}
  </form>
 </section>`;
}
function checkoutSettings(fees,discounts) {
 const percent=value=>(value/100).toFixed(2);
 const discountForm=(discount={})=>`<form class="platform-form" data-form="save-discount" data-code="${esc(discount.code)}">
  <div class="form-grid">
   ${discount.code?'':field('Discount code','code','','text','required minlength="3" maxlength="32"')}
   ${field('Percent off admission','rate',discount.code?percent(discount.rate_bps):'','number','min="0.01" max="100" step="0.01" required')}
  </div>
  <label class="check-label"><input name="enabled" type="checkbox" ${discount.enabled??true?'checked':''}> Active</label>
  ${formMessage}<button class="quiet-button" type="submit">${discount.code?'Save discount':'Create discount'}</button>
 </form>`;
 return `<section class="work-panel"><h2>Global checkout fees</h2>
  <p class="panel-intro">These settings apply to paid shoots. The processing fee is calculated on admission after any discount.</p>
  <form class="platform-form" data-form="checkout-fees">
   <div class="form-grid">${field('Service fee (USD)','service',percent(fees.serviceCents),'number','min="0" step="0.01" required')}
    ${field('Processing fee (%)','processing',percent(fees.processingBps),'number','min="0" max="100" step="0.01" required')}</div>
   ${formMessage}<button class="button" type="submit">Save checkout fees</button>
  </form>
 </section>
 <section class="work-panel"><h2>Discount codes and QR links</h2>
  <p class="panel-intro">Members can enter a code at checkout or scan its QR code to apply it to their next checkout.</p>
  ${discountForm()}
  ${discounts.map(discount=>`<details class="email-template"><summary>${esc(discount.code)} <span>${discount.enabled?'Active':'Inactive'}</span></summary>
   <div class="form-actions discount-code-actions">
    <a class="quiet-button" href="${esc(discount.link)}" target="_blank" rel="noopener">Open discount link</a>
    <a class="quiet-button" href="/api/admin/discounts/${encodeURIComponent(discount.code)}/qr" download="${esc(discount.code)}-qr.gif">Download QR code</a>
   </div>
   ${discountForm(discount)}
  </details>`).join('')}
 </section>`;
}
const brandingImageSettings={
 siteLogo:{label:'Website logo',purpose:'logo',original:'/assets/logo.png',help:'Displayed in the site header.'},
 siteFavicon:{label:'Favicon',purpose:'favicon',original:'/assets/favicon.svg',help:'Displayed in browser tabs. A square image works best.'},
 emailLogo:{label:'Email logo',purpose:'email-logo',original:'/assets/logo.png',help:'Embedded in emails sent by the website.'}
};
function adminBrandingImages(settings){
 return Object.entries(brandingImageSettings).map(([key,{label,original,help}])=>`<section class="work-panel"><h2>${label}</h2>
  <form class="platform-form website-logo-editor" data-form="branding-image" data-asset="${key}">
   <div class="website-logo-preview ${key==='siteFavicon'?'favicon-preview':''}"><img src="${esc(settings[key]||original)}" alt="${label} preview" data-brand-image-preview></div>
   <input name="image" type="hidden" value="${esc(settings[key]||original)}">
   <label>Upload ${label.toLowerCase()}<input type="file" accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg" data-brand-image-file></label>
   <p class="help-copy">${help} PNG, JPEG, or WebP under 5 MB. Self-contained SVG up to 512 KB.</p>
   ${formMessage}<div class="form-actions"><button class="button" type="submit">Save ${label.toLowerCase()}</button>
   <button class="quiet-button" type="button" data-reset-brand-image>Restore original</button></div>
  </form>
 </section>`).join('');
}
function adminBranding(branding,defaults=branding) {
 const colors=[['background','Dark page background'],['surface','Dark cards and panels'],['paper','Light sections'],['accent','Accent and primary buttons']];
 const fonts=[['headings','Headings and titles'],['body','Body copy'],['navigation','Navigation and buttons'],['labels','Form labels and small text']];
 return `<section class="work-panel"><h2>Global appearance</h2>
  <div class="appearance-layout">
  <form class="platform-form" data-form="branding" data-branding-defaults="${esc(JSON.stringify(defaults))}">
   ${field('Website title','title',branding.title,'text','required maxlength="80"')}
   <fieldset class="appearance-controls"><legend>Color scheme</legend><div class="form-grid">
    ${colors.map(([key,label])=>field(label,key,branding.colors[key],'color')).join('')}
   </div></fieldset>
   <fieldset class="appearance-controls"><legend>Fonts by content type</legend><div class="form-grid">
    ${fonts.map(([key,label])=>`<label>${label}<select name="${key}">${Object.keys(siteFontFamilies).map(font=>
     `<option ${branding.fonts[key]===font?'selected':''}>${font}</option>`).join('')}</select></label>`).join('')}
   </div></fieldset>
   ${formMessage}<div class="form-actions">
    <button class="button" type="submit">Save global appearance</button>
    <button class="quiet-button" type="button" data-reset-branding>Reset colors and fonts</button>
   </div>
  </form>
  <div class="appearance-preview" data-branding-preview>
   <p class="eyebrow">Live preview</p>
   <div class="appearance-preview-page">
    <nav class="appearance-preview-nav"><strong data-preview-title>${esc(branding.title)}</strong><span>The Shoots</span></nav>
    <div class="appearance-preview-panel">
     <h3>Find your next shoot</h3>
     <p>Meet photographers and models, explore events, and plan your next session.</p>
     <small>UPCOMING SHOOT</small>
     <span class="button small">Browse shoots ↗</span>
    </div>
    <div class="appearance-preview-light"><h3>Desert studio shoot</h3><p>Phoenix, AZ</p></div>
   </div>
  </div>
  </div>
 </section>`;
}
function brandingFormData(form) {
 const {title,background,surface,paper,accent,headings,body,navigation,labels}=Object.fromEntries(new FormData(form));
 return {title,colors:{background,surface,paper,accent},fonts:{headings,body,navigation,labels}};
}
function updateBrandingPreview(form) {
 const branding=brandingFormData(form),preview=$('[data-branding-preview]',form.parentElement);
 applyBrandingTokens(preview.style,branding);
 $('[data-preview-title]',preview).textContent=branding.title||'Website title';
}
function websiteMediaSources(){
 return `<div class="form-actions website-media-sources">
  <button type="button" class="quiet-button" data-website-source="library" aria-pressed="true">Media Library</button>
  <button type="button" class="quiet-button" data-website-source="assets" aria-pressed="false">Assets</button>
 </div>`;
}
function websiteMediaDialog(id){
 return `<dialog class="community-library" data-website-library aria-labelledby="${id}-title">
  <button type="button" class="close" data-close aria-label="Close Media Library">×</button>
  <h2 id="${id}-title" tabindex="-1">Choose media</h2>
  ${websiteMediaSources()}<div data-image-library-results></div>
 </dialog>`;
}
function adminCommunity(settings,images){
 const selected=settings.communityImage||defaultCommunityPhoto;
 const choices={...images};
 if(selected.startsWith('/media/'))choices[selected]='Current uploaded image';
 return `<section class="work-panel community-editor">
  <h2>Community section</h2>
  <p class="panel-intro">Replace the photo or edit the text on the homepage and Our community page. The preview updates as you edit.</p>
  <form class="platform-form" data-form="community">
   <fieldset class="community-editor-layout">
    <div class="community-editor-controls">
     <label>Section image<select name="communityImage">${slideOptionList(choices,selected)}</select></label>
     <button type="button" class="quiet-button" data-open-community-library>Choose from Media Library</button>
     <button type="button" class="quiet-button" data-select-community-file>Upload new image</button>
     <input type="file" accept="image/jpeg,image/png,image/webp" data-community-file hidden>
     <p class="help-copy" data-community-file-status role="status">JPEG, PNG, or WebP under 5 MB.</p>
     ${field('Image description','communityImageAlt',settings.communityImageAlt??defaultCommunityPhotoAlt,'text','maxlength="200"')}
     <label>Image focus<select name="communityImagePosition">${slideOptionList({top:'Top',center:'Center',bottom:'Bottom'},settings.communityImagePosition||'center')}</select></label>
     <button type="button" class="quiet-button" data-reset-community-image>Restore original photo</button>
     ${field('Heading','communityTitle',settings.communityTitle,'text','maxlength="80" required')}
     ${field('Accent line','communityAccent',settings.communityAccent,'text','maxlength="80"')}
     ${area('Introduction','communityCopy',settings.communityCopy,'maxlength="2000"')}
    </div>
    <div class="community-editor-canvas">
     <p class="eyebrow">Live preview</p>
     ${communityBlock(settings,true)}
    </div>
   </fieldset>
   ${formMessage}<div class="form-actions"><button class="button" type="submit">Publish community section</button></div>
   <dialog class="community-library" data-media-field="communityImage" aria-labelledby="community-library-title">
    <button type="button" class="close" data-close aria-label="Close Media Library">×</button>
    <h2 id="community-library-title" tabindex="-1">Choose a website image</h2>
    <p class="panel-intro">Select a photo to preview it. Publishing makes the selected photo visible on the website.</p>
    ${websiteMediaSources()}
    <div data-image-library-results></div>
   </dialog>
  </form>
 </section>`;
}
function updateCommunityPreview(form,photo){
 const preview=$('.community-editor-canvas',form),controls=form.elements;
 for(const node of $$('[data-preview-community]',preview))node.textContent=brandText(controls[node.dataset.previewCommunity].value);
 const frame=$('.community-image',preview),image=$('img',frame);
 frame.dataset.position=controls.communityImagePosition.value;
 image.alt=controls.communityImageAlt.value;
 if(photo)image.src=photo;
}
async function loadImageLibrary(dialog,page=1,kind='website-images'){
 const results=$('[data-image-library-results]',dialog);
 const flyer=dialog.hasAttribute('data-flyer-library'),video=dialog.dataset.mediaField==='slideVideo';
 results.innerHTML='<p role="status">Loading media…</p>';
 const loading=results.firstElementChild;
 try{
  const library=await api('/api/admin/media?kind='+encodeURIComponent(kind)+'&page='+page);
  if(!dialog.open||results.firstElementChild!==loading)return;
  const cards=library.media.filter(file=>video?file.mime==='video/mp4':['image/jpeg','image/png','image/webp'].includes(file.mime)).map(file=>{
   const label=file.name||mediaPurposeLabels[file.purpose]||'Website image';
   const date=file.created?transactionDate.format(new Date(file.created))+' AZ':'';
   const url=file.path||'/media/'+encodeURIComponent(file.id);
   return `<button type="button" class="community-library-image" data-image-library-choice="${esc(url)}" data-image-label="${esc(label)}"
    aria-label="Use ${esc(label)}${date?' uploaded '+esc(date):''}">
    ${video?'<span class="website-media-video">MP4 video</span>':`<img src="${esc(url)}" alt="" loading="lazy" width="240" height="180">`}
    <strong>${esc(label)}</strong>${date?`<small>${esc(date)}</small>`:''}
   </button>`;
  }).join('');
  results.innerHTML=cards?`<div class="community-library-grid">${cards}</div>`:
   `<p>${flyer?'No flyers in this folder yet.':video?'No MP4 videos in this folder yet.':'No compatible website images in this folder yet.'}</p>`;
  if(library.pages>1)results.insertAdjacentHTML('beforeend',`<nav class="archive-pagination" aria-label="Media Library pages">
   <button type="button" class="quiet-button" data-image-library-page="${library.page-1}" data-image-kind="${esc(kind)}" ${library.page===1?'disabled':''}>Previous</button>
   <span>Page ${library.page} of ${library.pages}</span>
   <button type="button" class="quiet-button" data-image-library-page="${library.page+1}" data-image-kind="${esc(kind)}" ${library.page===library.pages?'disabled':''}>Next</button>
  </nav>`);
 }catch(error){if(results.firstElementChild===loading)results.textContent=error.message;}
}
function loadWebsiteSource(dialog,source){
 for(const button of $$('[data-website-source]',dialog))button.setAttribute('aria-pressed',String(button.dataset.websiteSource===source));
 const kind=source==='assets'?'bundled':dialog.dataset.mediaField==='slideVideo'?'website-videos':'website-images';
 void loadImageLibrary(dialog,1,kind);
}
function loadFlyerSource(dialog,kind){
 for(const button of $$('[data-flyer-source]',dialog))button.setAttribute('aria-pressed',String(button.dataset.flyerSource===kind));
 void loadImageLibrary(dialog,1,kind);
}
function adminWebsite(s){return `<section class="work-panel"><h2>Website content</h2><form class="platform-form" data-form="settings">${area('Home introduction','intro',s.intro,'maxlength="500"')}${hasStaff('settings')?field('Public contact email','contactEmail',s.contactEmail,'email','required'):''}${formMessage}<button class="button" type="submit">Save website content ↗</button></form></section>`;}
const activityPersonName=person=>person.name||(person.actor==='system'?'System':'Former account');
function staffLevelOptions(selected){
 return ['admin','manager','editor'].map(level=>`<option value="${level}" ${selected===level?'selected':''}>${staffLabels[level]}</option>`).join('');
}
let staffDefaultPages={};
function staffPageChecks(pages,selection,level){
 const locked=level==='admin';
 return `<fieldset class="profile-fieldset" data-staff-pages ${locked?'hidden disabled':''}><legend>Admin pages</legend>
  <div class="form-grid">${Object.entries(pages).map(([key,label])=>`<label class="check-label">
   <input type="checkbox" name="staffPage" value="${esc(key)}" ${checked(selection.includes(key))}> ${esc(label)}</label>`).join('')}</div>
 </fieldset>`;
}
function adminStaff({staff,pages,defaults,adminLimit=3}){
 staffDefaultPages=defaults;
 const activeAdmins=staff.filter(person=>person.enabled&&person.level==='admin').length;
 const adminFilled=activeAdmins>=adminLimit;
 return `<section class="work-panel">
  <h2>Staff access</h2>
  <p>One Super Admin manages staff access. Admin slots in use: ${activeAdmins} of ${adminLimit}. You can add multiple Managers or Editors.</p>
  <ul>
   <li><strong>Admin</strong> manages site operations, payments, and settings.</li>
   <li>Staff invitations are emailed and expire after 24 hours. Pending invitations reserve an Admin slot.</li>
   <li>Choose which pages each Manager and Editor can open.</li>
  </ul>
 </section>
 <section class="work-panel"><h2>Staff accounts</h2>
  ${!staff.length?'<p>No staff accounts added yet.</p>':''}
  ${staff.filter(person=>person.level!=='super-admin').map(person=>`<details class="email-template">
   <summary>${esc(person.name)} <span>${esc(staffLabels[person.level]||'Unassigned')} · ${!person.enabled?'Disabled':person.setupPending?'Setup pending':'Active'}</span></summary>
   <p>${esc(person.email)}</p>
   <form class="platform-form" data-form="staff-access" data-id="${esc(person.id)}">
    <label>Staff level<select name="level" data-staff-level>${staffLevelOptions(person.level||'editor')}</select></label>
    <label class="check-label"><input type="checkbox" name="enabled" ${checked(person.enabled)}> Enable account access</label>
    ${staffPageChecks(pages,person.pages??defaults[person.level||'editor']??[],person.level)}
    ${formMessage}<button class="quiet-button" type="submit">Save access</button>
   </form>
   ${person.setupPending&&person.enabled?`<form class="platform-form" data-form="staff-setup" data-id="${esc(person.id)}">
    ${formMessage}<button type="submit" class="quiet-button">Resend setup email</button></form>`:''}
   <button type="button" class="quiet-button danger" data-remove-staff="${esc(person.id)}" data-staff-name="${esc(person.name)}">Delete access</button>
  </details>`).join('')}
 </section>
 <section class="work-panel"><h2>Add staff account</h2>
  <form class="platform-form" data-form="staff-invite">
   ${field('Name','name','','text','required maxlength="100"')}
   ${field('Email','email','','email','required')}
   <label>Staff level<select name="level" data-staff-level>
    ${adminFilled?'':'<option value="admin">Admin</option>'}<option value="manager">Manager</option><option value="editor" selected>Editor</option>
   </select></label>
   ${staffPageChecks(pages,defaults.editor,'editor')}
   ${formMessage}<button class="button" type="submit">Create account and send invitation</button>
  </form>
 </section>
 <dialog id="staff-delete-dialog" class="staff-delete-dialog" aria-labelledby="staff-delete-title" aria-describedby="staff-delete-description"></dialog>`;
}
function staffDeleteConfirmation(id,name){
 return `<h2 id="staff-delete-title">Delete staff access?</h2>
  <p id="staff-delete-description">Permanently remove <strong>${esc(name)}</strong>’s staff account. This signs them out and cancels any pending setup link.</p>
  <form class="platform-form" data-form="staff-delete" data-id="${esc(id)}">
   ${formMessage}
   <div class="form-actions">
    <button type="button" class="quiet-button" data-close autofocus>Cancel</button>
    <button type="submit" class="quiet-button danger">Confirm delete</button>
   </div>
  </form>`;
}
function adminActivity({people,activity,person,page,pages}) {
 if(people){
  const rows=people.map(entry=>`<tr>
   <td><a href="#admin/activity/person/${encodeURIComponent(entry.actor)}">${esc(activityPersonName(entry))}</a></td>
   <td>${transactionTime(entry.created)}</td>
   <td>${esc(entry.action.replaceAll('.',' · '))}</td>
   <td><span class="activity-detail" title="${esc(entry.detail)}">${esc(entry.detail)}</span></td>
   <td>${entry.update_count}</td>
  </tr>`).join('');
  return `<section class="work-panel"><h2>Recent activity by person</h2>
   ${rows?ledgerTable('Recent activity by person',['Person','Latest update','Action','Details','Updates'],rows):'<p>No activity recorded yet.</p>'}
   ${adminPagination('Activity pages',page,pages,n=>`#admin/activity/${n}`)}
  </section>`;
 }
 const name=activityPersonName(person);
 const rows=activity.map(entry=>`<tr>
  <td>${transactionTime(entry.created)}</td>
  <td>${esc(entry.action.replaceAll('.',' · '))}</td>
  <td><span class="activity-detail" title="${esc(entry.detail)}">${esc(entry.detail)}</span></td>
 </tr>`).join('');
 return `<section class="work-panel">
  <div class="dashboard-actions"><a class="quiet-button" href="#admin/activity">Back to recent activity</a>
   ${person.user_id?`<span>Account · ${adminUserLink(person.user_id,person.role,name)}</span>`:''}</div>
  <h2>${esc(name)} · Activity</h2>
  ${rows?ledgerTable(name+' activity',['Date and time','Action','Details'],rows):'<p>No activity recorded yet.</p>'}
  ${adminPagination('Activity history pages',page,pages,n=>`#admin/activity/person/${encodeURIComponent(person.actor)}/${n}`)}
 </section>`;
}
const passwordStrengthLabels=['Enter a password','Weak','Fair','Strong','Very strong'];
function passwordStrength(value) {
 if(!value)return 0;
 const common=/^(?:password|passw0rd|qwerty|letmein|welcome|admin|iloveyou|abcdefgh|abcd1234|123456789?)(?:[\d!@#$%&*_+-]*)$/i;
 const distinct=new Set(value.toLowerCase()).size;
 if(value.length<8||distinct<5||common.test(value))return 1;
 const variety=[/[a-z]/,/[A-Z]/,/\d/,/[^a-zA-Z0-9]/].filter(pattern=>pattern.test(value)).length;
 if((value.length>=16&&distinct>=8&&variety>=3)||(value.length>=22&&distinct>=10))return 4;
 if((value.length>=12&&variety>=3)||(value.length>=16&&distinct>=8))return 3;
 return 2;
}
function passwordStrengthMeter(prefix) {
 return `<div class="password-strength" data-password-strength="0">
  <div><span>Password strength</span><strong id="${prefix}-strength-label" data-strength-label role="status">Enter a password</strong></div>
  <meter min="0" max="4" value="0" aria-label="Password strength" aria-valuetext="Enter a password"></meter>
  <small id="${prefix}-strength-hint">Use at least 8 characters. A longer, unique passphrase is stronger.</small>
 </div>`;
}
function resetPasswordForm(token) {
 return `<section class="account-narrow work-panel"><form class="platform-form" data-form="reset" data-token="${esc(token||'')}">
  ${field('New password','password','','password','minlength="8" maxlength="200" autocomplete="new-password" aria-describedby="reset-strength-label reset-strength-hint" required')}
  ${passwordStrengthMeter('reset')}
  ${field('Confirm password','confirm','','password','minlength="8" maxlength="200" autocomplete="new-password" required')}
  ${formMessage}<button class="button" type="submit">Reset password ↗</button>
 </form></section>`;
}
let emailVerificationAttempt;
function verifyEmailLink(token) {
 if(emailVerificationAttempt?.token!==token){
  const promise=api('/api/verify-email','POST',{token}).catch(error=>{
   if(emailVerificationAttempt?.promise===promise)emailVerificationAttempt=null;
   throw error;
  });
  emailVerificationAttempt={token,promise};
 }
 return emailVerificationAttempt.promise;
}
function adminApiPanel(){
 const base=location.origin+'/api/v1';
 const endpoints=[
  ['site','Read the site title, logo path, and brand colors.','site'],
  ['shoots','List public shoots. Filter by published or archived status and follow pagination.nextPage.','shoots?status=published'],
  ['shoots/{id}','Read the shoot description, schedule, admission prices, and any Destination travel and Before You Book details.','shoots/turkey']
 ];
 const memberRoutes=[
  ['POST /auth/sign-in','Exchange a member email and password for a bearer token.'],
  ['POST /auth/sign-out','Revoke the current device token.'],
  ['GET /me','Read the signed-in member and their verification or approval status.'],
  ['PATCH /me/profile','Update the member’s own profile.'],
  ['POST /me/photos','Upload a profile or portfolio image.'],
  ['GET /me/photos/{id}','Load a photo the member can access.'],
  ['GET /bookings','Read the member’s reservations.'],
  ['POST /bookings','Reserve a spot. Free bookings confirm immediately. Paid bookings return a checkout URL.'],
  ['GET /bookings/{id}','Check payment and reservation status.'],
  ['GET /payments','List the member’s bookings that have a payment record.'],
  ['POST /checkout','Resume payment or apply a discount to a pending booking.'],
  ['GET /bookings/{id}/qr','Load the QR image for an eligible paid booking.'],
  ['POST /bookings/{id}/cancel','Cancel an eligible booking using the current refund quote.']
 ];
 const memberRows=memberRoutes.map(([path,description])=>`<tr><td><code>${path}</code></td><td>${description}</td></tr>`).join('');
 const rows=endpoints.map(([path,description,example])=>`<tr>
  <td><code>GET /${path}</code></td><td>${description}</td>
  <td><a class="quiet-button" href="${esc(base+'/'+example)}" target="_blank" rel="noopener noreferrer">Open JSON</a></td>
 </tr>`).join('');
 return `<section class="work-panel"><h2>Mobile app API</h2>
  <p class="panel-intro">Use these read-only JSON endpoints for the first version of the app. Start with the shoot list, then fetch the selected shoot by its ID.</p>
  <p class="panel-intro">Base URL <code>${esc(base)}</code></p>
  ${ledgerTable('Public API endpoints',['Endpoint','What it returns','Example'],rows)}
  <p class="panel-intro">Resolve image and website paths against ${esc(location.origin)}. Admission amounts are in USD cents. The list returns up to 25 shoots per page.</p>
 </section><section class="work-panel">
  <h2>Member API</h2>
  <p class="panel-intro">Use <code>Authorization: Bearer &lt;accessToken&gt;</code> for member requests. Send JSON writes with <code>Content-Type: application/json</code> and <code>X-SW-Request: 1</code>.</p>
  ${ledgerTable('Member API endpoints',['Endpoint','What it does'],memberRows)}
  <p class="notice">Open the checkout URL in the system browser. Refresh the booking when the member returns to the app so the server can verify payment with Stripe.</p>
 </section>`;
}
async function renderAccountPage(hash){const version=++accountPageVersion;const [view,sub,tabPage,tabUser,detailPage]=hash.split('/');main.innerHTML='<section class="section"><p class="eyebrow" role="status">LOADING YOUR WORKSPACE…</p></section>';const show=(html,crumb)=>{if(version===accountPageVersion&&location.hash.slice(1)===hash){main.innerHTML=html;if(crumb)renderBreadcrumbs(hash,crumb);}};try{
 if(view==='login'||view==='signup'){show(currentUser?page('You’re signed in.','WELCOME BACK',`<section class="section"><a class="button" href="#${currentUser.role==='admin'?'admin':'dashboard'}">Open my workspace ↗</a><button class="quiet-button" data-logout>Sign out</button></section>`):authPage(view));return;}
 if(view==='forgot-password'){
  show(page('Reset your <em>password.</em>','ACCOUNT RECOVERY',`<section class="account-narrow work-panel">
   <form class="platform-form" data-form="forgot-password">${field('Email address','email','','email','autocomplete="email" required')}${formMessage}<button class="button">Send reset link ↗</button></form>
   <a class="text-button" href="#login">Back to sign in ↗</a>
  </section>`));return;
 }
 if(view==='confirm-email-change'){
  show(page('Confirming your <em>email change…</em>','ACCOUNT SETTINGS',`<section class="account-narrow work-panel">
   <p role="status">Checking your confirmation link…</p>
  </section>`));
  try{
   await api('/api/account/email-change/confirm','POST',{token:sub});
   if(version!==accountPageVersion||location.hash.slice(1)!==hash)return;
   await loadSession().catch(()=>{currentUser=null;});
   await loadPublic().catch(()=>{priceRole=null;});
   if(version!==accountPageVersion||location.hash.slice(1)!==hash)return;
   updateAccountHeader();
   location.replace('#login');
   notify('Email updated. Sign in with your new email and existing password.');
  }catch(error){
   const next=currentUser?(currentUser.role==='admin'?'admin/security':'dashboard/security'):'login';
   show(page('Check your <em>confirmation link.</em>','ACCOUNT SETTINGS',`<section class="account-narrow work-panel">
    <p class="panel-intro error-copy" role="alert">${esc(error.message)}</p>
    <a class="button" href="#${next}">${currentUser?'Account settings':'Sign in'} ↗</a>
   </section>`));
  }
  return;
 }
 if(view==='unsubscribe'){
  show(page('Email preferences','PROMOTIONS',`<section class="section"><button class="button" data-creative="unsubscribe" data-code="${esc(sub||'')}">Unsubscribe from promotions</button></section>`));return;
 }
 if(view==='verify-email'){
  if(!sub){
   if(currentUser&&!currentUser.requiresEmailVerification){location.hash=currentUser.role==='admin'?'admin':'dashboard';return;}
   show(verificationRequiredPage());return;
  }
  show(page('Verifying your <em>email…</em>','ACCOUNT SECURITY',`<section class="account-narrow work-panel">
   <p role="status">Checking your verification link…</p>
  </section>`));
  try{
   await verifyEmailLink(sub);
   if(version!==accountPageVersion||location.hash.slice(1)!==hash)return;
   await loadSession();
   await loadPublic().catch(()=>{priceRole=null;});
   if(version!==accountPageVersion||location.hash.slice(1)!==hash)return;
   const next=!currentUser?'login':currentUser.requiresEmailVerification?'verify-email':currentUser.role==='admin'?'admin':'dashboard';
   location.replace('#'+next);
   notify(next==='login'?'Email verified. Sign in to open your dashboard.':'Email verified.');
  }catch(error){
   const action=currentUser?.requiresEmailVerification?['verify-email','Request a new verification email']:
    currentUser?[currentUser.role==='admin'?'admin':'dashboard','Open my dashboard']:['login','Sign in'];
   show(page('Check your <em>verification link.</em>','ACCOUNT SECURITY',`<section class="account-narrow work-panel">
    <p class="panel-intro error-copy" role="alert">${esc(error.message)}</p>
    <a class="button" href="#${action[0]}">${action[1]} ↗</a>
   </section>`));
  }
  return;
 }
 if(view==='reset'){show(page('A fresh <em>start.</em>','ACCOUNT RECOVERY',resetPasswordForm(sub)));return;}
 if(view==='members'){const d=await api('/api/members');directoryMembers=d.members;directoryRole='all';show(directory(d.members));return;}
 if(view==='member'){const d=await api('/api/members/'+encodeURIComponent(sub));show(memberProfile(d.member),d.member.blurred?'Creative profile':d.member.name);return;}
 if(!currentUser){show(authPage('login'));return;}
 if(currentUser.requiresEmailVerification){show(verificationRequiredPage());return;}
 if(currentUser.mustChangePassword){show(page('Make this account <em>yours.</em>','FIRST SIGN-IN',`<div class="account-narrow">${passwordForm(true)}<button class="quiet-button" data-logout>Sign out</button></div>`));return;}
 if(view==='support'){
  const {categories}=await api('/api/support');
  show(supportPage(currentUser,categories));return;
 }
 if(view==='checkout'){
  const {request}=await api('/api/my-requests/'+encodeURIComponent(sub||''));
  if(version!==accountPageVersion)return;
  if(request.payment?.status==='paid'||(request.automatic&&request.payment?.status==='expired')||!request.admissionCents){
   location.hash='invoice/'+encodeURIComponent(request.id);
   return;
  }
  show(checkoutPage(request));
  await mountBookingCheckout(request.id,hash);
  return;
 }
 if(view==='invoice'){
  if(currentUser.role==='admin'&&hasStaff('admin-operations')){
   location.hash='admin/operations/check-in/-/'+encodeURIComponent(sub||'');
   return;
  }
  const {request}=await api('/api/my-requests/'+encodeURIComponent(sub||''));
  show(requestStatusPage(request));return;
 }
 if(sub==='notifications'&&tabPage==='thread'&&tabUser&&
    ((view==='admin'&&currentUser.role==='admin')||(view==='dashboard'&&currentUser.role!=='admin'))){
  const admin=currentUser.role==='admin',path='/api/notifications/'+encodeURIComponent(tabUser);
  const data=await api(path);
  const thread=workspaceShell(sub,notificationConversation(data,admin),admin);
  show(admin?page('Notifications','SOUTHWEST SHOOT',thread):thread);
  if(version===accountPageVersion){
   api(path,'PATCH',{through:data.replies.at(-1)?.id}).then(refreshNotificationBadge).catch(()=>{});
  }
  return;
 }
 if(view==='dashboard'){
  if(currentUser.role==='admin'){show(page('Your admin <em>workspace.</em>','WELCOME BACK',`<section class="section"><a class="button" href="#admin">Open admin workspace ↗</a></section>`));return;}
  if(sub==='preview'){
   const {member}=currentUser.status==='approved'&&currentUser.profile?.published
    ?await api('/api/members/'+encodeURIComponent(currentUser.id)).catch(()=>({})):{};
   show(ownProfilePreview(currentUser,member),'Public profile preview');
   return;
  }
  const active=['collaborations','profile','portfolio','requests','waitlists','releases','payments','notifications','security'].includes(sub)?sub:'overview';
  let content;
  if(active==='profile'){
   const {requests}=await api('/api/my-requests');
   content=ratingAlertMarkup(requests)+profileForm();
  }
  else if(active==='collaborations')content=currentUser.status==='approved'?creativePanel(await api('/api/creative/workspace')):'<p>Collaborations open after approval.</p>';
  else if(active==='portfolio')content=portfolioPanel();
  else if(active==='waitlists')content=memberWaitlistPanel((await api('/api/operations/waitlists')).entries);
  else if(active==='notifications'){
   const [data,{requests}]=await Promise.all([api('/api/notifications?page='+encodeURIComponent(tabPage||'1')),api('/api/my-requests')]);
   content=ratingAlertMarkup(requests)+notificationList(data);
  }
  else if(active==='security')content=passwordForm()+await verificationPanel()+changeEmailPanel()+deleteAccountPanel();
  else {
   const {requests}=await api('/api/my-requests');
   if(active==='overview'){
    const {member}=currentUser.status==='approved'&&currentUser.profile?.published
     ?await api('/api/members/'+encodeURIComponent(currentUser.id)).catch(()=>({})):{};
    content=memberDashboard(requests,currentUser,member,events);
   }else content=active==='payments'?memberPayments(requests):active==='releases'?memberReleasePanel(requests):requestRows(requests,tabPage||'upcoming');
  }
  const section=active==='requests'&&['past','ratings','pending'].includes(tabPage)
   ?'requests/'+(tabPage==='ratings'?'past':tabPage):active;
  show(workspaceShell(section,content));
  return;
 }
 if(view==='admin'){
  if(currentUser.role!=='admin'){show(page('Admin access <em>only.</em>','WORKSPACE ACCESS',`<section class="section"><p>Your member account cannot manage the website.</p><a class="button" href="#dashboard">Open my workspace ↗</a></section>`));return;}
  if(!hasStaff(staffPagePermission(sub))){
   show(page('Workspace access','SOUTHWEST SHOOT ADMIN',workspaceShell('overview','<section class="work-panel"><p>Your staff role does not have access to this page.</p><a class="quiet-button" href="#admin/overview">Open overview</a></section>',true)));
   return;
  }
  if(sub==='lockouts'){
   const data=await api('/api/admin/lockouts');
   if(version!==accountPageVersion)return;
   show(page('Sign-in lockouts','SOUTHWEST SHOOT ADMIN',workspaceShell(sub,signInLockoutPanel(data),true)));
   startLockoutClock(version,data.now);
   refreshLockBadge(data.accounts.length,data.accounts.length?data.accounts[0].expires-data.now:0);
   return;
  }
  if(sub==='operations'){
   const content=await adminOperationsPage(tabPage,tabUser,detailPage);
   show(page('Operations','SOUTHWEST SHOOT ADMIN',workspaceShell('operations',content,true)));
   return;
  }
  if(sub==='staff'){
   const data=await api('/api/admin/staff');
   show(page('Staff access','SOUTHWEST SHOOT ADMIN',workspaceShell('staff',adminStaff(data),true)));
   return;
  }
  if(sub==='api'){
   show(page('API','SOUTHWEST SHOOT ADMIN',workspaceShell('api',adminApiPanel(),true)));
   return;
  }
  if(sub==='shoot-preview'){
   const {event,checkoutFees}=await api('/api/admin/events/'+encodeURIComponent(tabPage||'')+'/preview');
   const role=['model','photographer'].includes(tabUser)?tabUser:null;
   const content=role?draftCheckoutPreview(event,role,checkoutFees,detailPage!=='admission'):
    draftCheckoutLinks(event)+shootPage(event,{preview:true});
   show(content,brandText(event.title));
   return;
  }
  if(sub==='security'){show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell('security',passwordForm()+await verificationPanel()+changeEmailPanel(),true)));return;}
  if(sub==='notifications'){
   const recipient=tabPage==='to'?tabUser:'';
   const data=await api('/api/admin/notifications?page='+encodeURIComponent(recipient?'1':tabPage||'1'));
   show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell(sub,adminNotifications(data,recipient),true)));
   return;
  }
  if(sub==='destination-travel'){
   const fromShoot=tabPage==='from'&&tabUser;
   const {sets,draft}=await api('/api/admin/destination-travel'+(fromShoot?'?fromShoot='+encodeURIComponent(fromShoot):''));
   const selected=sets.find(set=>set.id===tabUser);
   let editor=null;
   if(tabPage==='edit')editor=selected;
   if(tabPage==='duplicate'&&selected)editor=destinationTravelDraft(selected);
   if(tabPage==='new'||fromShoot)editor=draft??{};
   show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell(sub,adminDestinationTravel({sets,editor,fromShoot}),true)));
   return;
  }
  if(sub==='website'){
   const [{partners,columns},slides]=await Promise.all([api('/api/admin/partners'),api('/api/admin/slides')]);
   show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell('website',adminCommunity(siteSettings,slides.images)+adminSlides(slides)+adminWebsite(siteSettings)+adminPartners(partners,columns),true)));
   return;
  }
  if(sub==='members'){
   const {members}=await api('/api/admin/members'+(tabPage?'?member='+encodeURIComponent(tabPage):''));
   if(tabPage){
    const member=members.find(person=>person.id===decodeURIComponent(tabPage));
    if(!member)throw new Error('Member not found.');
    const profilePath='/api/admin/members/'+encodeURIComponent(member.id);
    const [received,releases]=hasStaff('admin-operations')?await Promise.all([api(profilePath+'/ratings'),api(profilePath+'/releases')]):[];
    show(page('Member profile','SOUTHWEST SHOOT ADMIN',workspaceShell('members',adminMemberProfile(member,received?.ratings,releases?.releaseCopies),true)),member.name);
   }else show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell('members',adminMembers(members),true)));
   return;
  }
  if(sub==='tester-invites'){
   const {configured,maintenance}=await api('/api/admin/tester-invites');
   show(page('Tester invites','SOUTHWEST SHOOT ADMIN',workspaceShell(sub,testerInvites(configured,maintenance),true)));
   return;
  }
  if(sub==='emails'){
   const {templates}=await api('/api/admin/email-templates');
   show(page('Email templates','SOUTHWEST SHOOT ADMIN',workspaceShell('emails',emailSettings(templates),true)));
   return;
  }
  if(sub==='settings'){
   const [{templates},{enabled},{defaults},fees,{discounts}]=await Promise.all([
    hasStaff('emails')?api('/api/admin/email-templates'):{templates:[]},api('/api/admin/maintenance'),api('/api/admin/branding'),
    api('/api/admin/checkout-fees'),api('/api/admin/discounts')
   ]);
   const maintenanceShortcut=tabPage==='maintenance';
   show(page('Settings','SOUTHWEST SHOOT ADMIN',workspaceShell('settings',adminBranding(siteSettings.branding,defaults)+adminBrandingImages(siteSettings)+checkoutSettings(fees,discounts)+adminMaintenance(enabled)+(templates.length?emailSettings(templates):''),true,maintenanceShortcut?'settings/maintenance':'settings')));
   if(version===accountPageVersion&&location.hash.slice(1)===hash){
    updateBrandingPreview($('[data-form="branding"]',main));
    if(maintenanceShortcut)$('#admin-maintenance',main)?.focus();
   }
   return;
  }
  if(sub==='activity'){
   const history=tabPage==='person'&&tabUser;
   const params=new URLSearchParams(history?{actor:decodeURIComponent(tabUser),page:detailPage||'1'}:{view:'people',page:tabPage||'1'});
   const data=await api('/api/admin/activity?'+params);
   show(page('Activity log','SOUTHWEST SHOOT ADMIN',workspaceShell(sub,adminActivity(data),true)),
    data.person?activityPersonName(data.person):undefined);
   return;
  }
  if(sub==='media'){
   const params=new URLSearchParams({page:tabPage||'1'});
   if(tabPage==='assets')params.set('kind','bundled');
   else if(tabUser)params.set('owner',decodeURIComponent(tabUser));
   const data=await api('/api/admin/media?'+params);
   show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell(sub,adminMedia(data),true)));
   return;
  }
  if(sub==='payments'){
   const returned=new URL(location.href);
   const requestId=returned.searchParams.get('stripe_test');
   if(requestId){
    await api('/api/admin/payments/test-status','POST',{requestId});
    returned.searchParams.delete('stripe_test');
    history.replaceState(null,'',returned);
   }
   const data=await api('/api/admin/payments');
   show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell('payments',adminPayments(data),true)));
   return;
  }
  if(!sub||sub==='overview'){
   if(!hasStaff('shoots')){
    show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell('overview',
     `<section class="work-panel"><h2>Your workspace</h2>
      <p>Open an assigned page from the workspace menu.</p></section>`,true)));
    return;
   }
  }
  const [d,travel,removed]=await Promise.all([
   api('/api/admin/overview'),sub==='shoots'?api('/api/admin/destination-travel'):null,
   sub==='shoots'?api('/api/admin/removed-drafts'):null
  ]);
  adminData={...d,travelSets:travel?.sets??[]};const active=['overview','shoots','requests'].includes(sub)?sub:'overview';const content={overview:()=>adminOverview(d),shoots:()=>adminShoots({...d,removedDrafts:removed?.drafts}),requests:()=>adminRequests(d)}[active]();show(page('Behind the <em>scenes.</em>','SOUTHWEST SHOOT ADMIN',workspaceShell(active,content,true)));return;
 }
 }catch(e){show(page('Let’s try <em>that again.</em>','SOUTHWEST SHOOT',`<section class="section"><p class="error-copy">${esc(e.message)}</p><a href="#login" class="button">Sign in ↗</a></section>`));}}
function profilePayload() {
 const {avatar,portfolio=[]}=currentUser.profile??{};
 return {avatar,portfolio};
}
async function movePortfolioPhoto(source,target,focusDirection){
 const photos=[...(currentUser?.profile?.portfolio??[])];
 const from=photos.indexOf(source),to=photos.indexOf(target);
 if(from<0||to<0||from===to||profilePhotoChangeInProgress)return;
 const userId=currentUser.id;
 photos.splice(from,1);
 photos.splice(to,0,source);
 profilePhotoChangeInProgress=true;
 const status=$('#upload-status');
 if(status)status.textContent='Saving photo order…';
 try{
  const {user}=await api('/api/profile/portfolio-order','PATCH',{portfolio:photos});
  if(currentUser?.id!==userId)return;
  currentUser=user;
  if(location.hash==='#dashboard/portfolio'){
   await renderAccountPage('dashboard/portfolio');
   if(focusDirection){
    const item=$$('[data-portfolio-item]').find(tile=>tile.dataset.portfolioItem===source);
    if(item)($(`[data-move-portfolio="${focusDirection}"]:not(:disabled)`,item)??$('[data-move-portfolio]:not(:disabled)',item))?.focus();
   }
  }
  notify('Photo order saved.');
 }catch(error){
  if(error.status===409&&currentUser?.id===userId){
   await loadSession().catch(()=>{});
   if(location.hash==='#dashboard/portfolio')await renderAccountPage('dashboard/portfolio');
  }
  notify(error.message,'danger');
 }finally{
  profilePhotoChangeInProgress=false;
  if(status)status.textContent='';
 }
}
let portfolioDrag=null;
document.addEventListener('pointerdown',e=>{
 const handle=e.target.closest('[data-portfolio-drag]');
 if(!handle||e.button!==0||portfolioDrag||profilePhotoChangeInProgress)return;
 const tile=handle.closest('[data-portfolio-item]');
 e.preventDefault();
 handle.setPointerCapture(e.pointerId);
 portfolioDrag={tile,pointerId:e.pointerId,x:e.clientX,y:e.clientY,target:null};
 tile.classList.add('portfolio-dragging');
});
document.addEventListener('pointermove',e=>{
 const drag=portfolioDrag;
 if(!drag||drag.pointerId!==e.pointerId)return;
 drag.tile.style.transform=`translate(${e.clientX-drag.x}px,${e.clientY-drag.y}px)`;
 const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-portfolio-item]');
 const target=hit&&hit!==drag.tile&&hit.parentElement===drag.tile.parentElement?hit:null;
 if(target!==drag.target){
  drag.target?.classList.remove('portfolio-drop-target');
  drag.target=target;
  target?.classList.add('portfolio-drop-target');
 }
});
function finishPortfolioDrag(e,save){
 const drag=portfolioDrag;
 if(!drag||drag.pointerId!==e.pointerId)return;
 portfolioDrag=null;
 drag.tile.style.transform='';
 drag.tile.classList.remove('portfolio-dragging');
 drag.target?.classList.remove('portfolio-drop-target');
 if(save&&drag.target)void movePortfolioPhoto(drag.tile.dataset.portfolioItem,drag.target.dataset.portfolioItem);
}
document.addEventListener('pointerup',e=>finishPortfolioDrag(e,true));
document.addEventListener('pointercancel',e=>finishPortfolioDrag(e,false));
document.addEventListener('lostpointercapture',e=>finishPortfolioDrag(e,false));
async function bookShoot(eventId,includeVilla) {
 const result=await api('/api/requests','POST',{eventId,prepareOnly:true,includeVilla});
 const hash=(result.status==='approved'?'invoice/':'checkout/')+encodeURIComponent(result.requestId);
 if(route==='shoot'){location.assign('/#'+hash);return;}
 if(location.hash.slice(1)===hash)await renderAccountPage(hash);else location.hash=hash;
 if(result.status==='approved')notify('Your spot is confirmed.');
}
async function refreshAccount(){await Promise.all([loadSession(),loadPublic()]);updateAccountHeader();}
async function leaveAccount(message,type='success') {
 currentUser=null;
 if(location.pathname&&location.pathname!=='/'){location.assign('/');return;}
 await loadPublic().catch(()=>{priceRole=null;events=[];});
 if(location.hash==='#home')render();else location.hash='home';
 notify(message,type);
}
function waitForSignIn(form,seconds){
 const button=form.querySelector('button[type="submit"]'),email=form.elements.namedItem('email');
 const address=email.value.trim().toLowerCase(),until=Date.now()+seconds*1000;
 const original=button.textContent;
 button.dataset.loginCooldown='';
 function tick(){
  if(!form.isConnected)return;
  const left=Math.ceil((until-Date.now())/1000);
  if(left<=0||address!==email.value.trim().toLowerCase()){
   button.disabled=false;
   delete button.dataset.loginCooldown;
   button.textContent=original;
   form.querySelector('.form-message').textContent='';
   return;
  }
  button.textContent=`Try again in ${formatLockTime(left)}`;
  setTimeout(tick,1000);
 }
 tick();
}
async function busyForm(form,fn){
 const button=$('button[type="submit"]',form)||$('button',form),message=$('.form-message',form);
 if(button.disabled)return;
 const signingIn=form.dataset?.form==='login';
 let locked=false;
 button.disabled=true;
 if(message){
  message.classList.remove('error-copy');
  message.textContent=signingIn?'Signing in…':'Saving…';
 }
 try{await fn();}
 catch(e){
  if(!message){notify(e.message,'danger');return;}
  message.textContent=e.message;
  message.classList.add('error-copy');
  if(signingIn&&e.status===429&&e.retryAfter>0){
   locked=true;
   waitForSignIn(form,e.retryAfter);
  }
 }finally{
  if(!locked)button.disabled=false;
 }
}
document.addEventListener('submit',e=>{const form=e.target;if(!form.matches('[data-form]'))return;e.preventDefault();busyForm(form,async()=>{
 const formData=new FormData(form),data=Object.fromEntries(formData),kind=form.dataset.form;
 if(kind==='profile'||kind==='member-edit'){
  data.specialtyList=formData.getAll('specialty');
  delete data.specialty;
 }
 if(kind==='delete-draft'){
  await api('/api/admin/events/'+encodeURIComponent(form.dataset.id)+'/delete-draft','DELETE',
   {confirm:true,uploadId:data.uploadId,usageToken:form.dataset.usageToken});
  form.closest('dialog').close();
  await Promise.all([loadPublic(),renderAccountPage(location.hash.slice(1))]);
  const removed=$('[data-removed-drafts]');
  if(removed)removed.open=true;
  notify(data.uploadId?'Draft and flyer permanently deleted.':'Draft permanently deleted.');
  return;
 }
 if(kind==='admin-media-delete'){
  const hash=location.hash.slice(1);
  await api('/api/admin/media/'+encodeURIComponent(form.dataset.id),'DELETE',{confirm:true,usageToken:form.dataset.usageToken});
  form.closest('dialog')?.close();
  if(location.hash.slice(1)===hash)await renderAccountPage(hash);
  notify('Media file deleted.');
  return;
 }
 if(kind==='admin-payment-action'){
  const {id,action,attempt,amount}=form.dataset;
  const result=await api('/api/admin/payments/'+encodeURIComponent(id)+'/'+action,'POST',{attempt:Number(attempt),amount:Number(amount)});
  form.closest('dialog').close();
  if(location.hash.slice(1)==='admin/payments')await renderAccountPage('admin/payments');
  const messages={cancelled:'Payment cancelled.',refunded:'Payment refunded.',refund_pending:'Stripe is processing the refund.',refund_failed:'The refund failed. Open Stripe for details.'};
  notify(messages[result.status],{refund_pending:'warning',refund_failed:'danger'}[result.status]??'success');
  return;
 }
 if(kind==='photo-delete'){
  if(profilePhotoChangeInProgress)throw new Error('Finish the current photo change first.');
  const profile=profilePayload(),id=form.dataset.id;
  if(form.dataset.kind==='avatar'){
   if(profile.avatar!==id)throw new Error('Your profile photo has changed. Close this dialog and try again.');
   profile.avatar='';
  }else profile.portfolio=profile.portfolio.filter(ref=>ref!==id);
  profilePhotoChangeInProgress=true;
  try{
   currentUser=(await api('/api/profile','PATCH',profile)).user;
   if(form.isConnected){
    form.closest('dialog').close();
    await renderAccountPage(location.hash.slice(1));
   }
   notify('Image removed from your profile.');
  }finally{profilePhotoChangeInProgress=false;}
  return;
 }
 if(kind==='staff-delete'){
  await api('/api/admin/staff/'+encodeURIComponent(form.dataset.id),'DELETE');
  if(form.isConnected){
   form.closest('dialog').close();
   const hash=location.hash.slice(1);
   if(hash==='admin/staff')await renderAccountPage(hash);
  }
  notify('Staff access deleted.');
  return;
 }
 if(kind==='staff-invite'||kind==='staff-access'||kind==='staff-setup'){
  const id=encodeURIComponent(form.dataset.id||'');
  const pages=data.level==='admin'?undefined:$$('[name="staffPage"]:checked',form).map(input=>input.value);
  const result=kind==='staff-invite'?await api('/api/admin/staff','POST',{name:data.name,email:data.email,level:data.level,pages})
   :kind==='staff-setup'?await api('/api/admin/staff/'+id+'/setup','POST',{})
   :await api('/api/admin/staff/'+id,'PATCH',{level:data.level,enabled:form.elements.enabled.checked,pages});
  if(!form.isConnected)return;
  await renderAccountPage(location.hash.slice(1));
  if(kind==='staff-access')notify('Staff access updated.');
  else if(result.emailSent)notify('Setup email sent. The link expires in 24 hours.');
  else notify('Email delivery failed. Use Resend setup email on the pending staff account.','warning');
  return;
 }
 if(kind==='tester-invite'){
  await api('/api/admin/tester-invites','POST',{email:data.email,name:data.name,note:data.note});
  if(form.isConnected){
   form.reset();
   const message=$('.form-message',form);
   message.classList.remove('error-copy');
   message.textContent='Invitation sent.';
  }
  notify('Tester invitation sent.');
  return;
 }
 if(kind==='maintenance'){
  const enabled=form.elements.enabled.checked;
  await api('/api/admin/maintenance','PATCH',{enabled});
  siteMaintenance=enabled;
  updateMaintenanceNotice();
  $('.form-message',form).textContent=enabled?'Maintenance mode is on.':'Maintenance mode is off.';
  return;
 }
 if(kind==='checkout-config'){
  await api('/api/admin/payments/embedded','PATCH',{publishableKey:data.publishableKey});
  await renderAccountPage(location.hash.slice(1));
  notify('On-site checkout is enabled.');
  return;
 }
 if(kind==='signup'||kind==='login'){
  if(kind==='signup')data.marketing=formData.has('marketing');
  const result=await api('/api/'+kind,'POST',data);
  currentUser=result.user;
  await loadPublic().catch(()=>{priceRole=null;});
  updateAccountHeader();
  if(currentUser.requiresEmailVerification){
   location.hash='verify-email';
   if(kind==='signup')notify(result.verificationEmailSent?'Verification email sent.':'Account created. Use Resend verification email to try again.',result.verificationEmailSent?'success':'warning');
   return;
  }
  const workspace=currentUser.role==='admin'?'admin':'dashboard';
  const activeHash=location.hash.slice(1);
  if(activeHash==='support'||activeHash.split('/')[0]===workspace||activeHash.startsWith('invoice/')||activeHash.startsWith('checkout/')){
   // Signing in from a protected route keeps its URL, so no hashchange fires.
   await renderAccountPage(activeHash);
   main.focus({preventScroll:true});
  }else{
   location.hash=workspace;
  }
  notify(kind==='signup'?'Account created. Your application is awaiting review.':'Welcome back.');
 }
 if(kind==='notification-reply'){
  await api('/api/notifications/'+encodeURIComponent(form.dataset.id),'POST',{message:data.message});
  if(form.isConnected){
   await renderAccountPage(location.hash.slice(1));
   notify('Reply sent.');
  }
  return;
 }
 if(kind==='send-notification'){
  const broadcast=data.recipient==='all-members';
  if(broadcast&&!window.confirm('Send this notification to all active members? Each member will get a private conversation.')){
   $('.form-message',form).textContent='';
   return;
  }
  const result=await api('/api/admin/notifications','POST',data);
  if(form.isConnected){
   const hash=location.hash.slice(1);
   if(/^admin\/notifications\/\d+$/.test(hash))location.hash='admin/notifications';
   else await renderAccountPage(hash);
   notify(broadcast?`Notification sent to ${result.sent} member${result.sent===1?'':'s'}.`:'Notification sent.');
  }
  return;
 }
 if(kind==='support'){
  await api('/api/support','POST',data);
  form.reset();
  const message=$('.form-message',form);
  message.classList.remove('error-copy');
  message.textContent='Request sent. Replies will go to your account email.';
 }
 if(kind==='profile'){currentUser=(await api('/api/profile','PATCH',{...data,available:form.elements.available.checked,published:form.elements.published.checked})).user;notify('Profile saved.');$('.form-message',form).textContent='Your profile is saved.';updateAccountHeader();}
 if(kind==='password'){if(data.password!==data.confirm)throw new Error('New passwords do not match.');await api('/api/password','POST',data);await refreshAccount();notify('Password changed. Other sessions have been signed out.');render();}
 if(kind==='email-change-request'){
  await api('/api/account/email-change','POST',data);
  form.reset();
  const message=$('.form-message',form);
  message.classList.remove('error-copy');
  message.textContent='Confirmation link sent to your current email address.';
  return;
 }
 if(kind==='past-attendee'){
  const eventId=form.dataset.eventId;
  await api('/api/admin/events/'+encodeURIComponent(eventId)+'/attendees','POST',{memberId:data.memberId});
  const holder=$('[data-shoot-admin-roster]');
  if(holder)await loadAdminShootAttendees(eventId,holder);
  await loadPublic();
  notify('Past attendance recorded.');
  return;
 }
 if(kind==='shoot-rating'){
  const {id}=form.dataset,panel=form.closest('[data-rating-panel]');
  const skip=$('[data-rating-skip]',form);
  if(skip)skip.disabled=true;
  let ratings;
  try{
   ({ratings}=await api('/api/requests/'+encodeURIComponent(id)+'/rating','POST',{stars:Number(data.stars),targetUserId:form.dataset.targetUserId,
   comment:data.comment,workAgain:data.workAgain}));
  }finally{if(skip)skip.disabled=false;}
  if(typeof ratings?.ratingSubmitted!=='boolean'){
   if(panel?.isConnected)panel.innerHTML='<p>Rating saved. Reopen the rating wizard to continue.</p>';
   return;
  }
  const request={id,...ratings};
  if(panel?.isConnected)renderRatingWizard(panel,request);
  if(ratingsComplete(request)){
   for(const button of document.querySelectorAll('[data-open-request-rating]')){
    if(button.dataset.openRequestRating===id&&!button.hasAttribute('data-request-rating-status')){
     delete button.dataset.openRequestRating;
     button.dataset.viewRequestStatus=id;
     button.textContent='View status ↗';
    }
   }
   for(const indicator of document.querySelectorAll('[data-request-rating-status]')){
    if(indicator.dataset.requestRatingStatus===id)indicator.outerHTML=requestRatingStatus(request);
   }
  }
  void refreshNotificationBadge();
  notify('Rating submitted.');
  return;
 }
 if(kind==='delete-account-code')await showAccountCodeStep(form,'delete-account',{route:'/api/account/delete/code',data});
 if(kind==='delete-account-confirm'){
  const {confirmationSent}=await api('/api/account/delete/confirm','POST',data);
  form.closest('dialog').close();
  await leaveAccount(confirmationSent?'Your account was permanently deleted.':'Your account was permanently deleted. The confirmation email could not be sent.',confirmationSent?'success':'warning');
 }
 if(kind==='forgot-password'){
  await api('/api/forgot-password','POST',data);
  $('.form-message',form).textContent='If an account matches that address, a reset link will arrive by email.';
 }
 if(kind==='reset'){if(data.password!==data.confirm)throw new Error('Passwords do not match.');await api('/api/reset-password','POST',{token:form.dataset.token,password:data.password});currentUser=null;location.hash='login';notify('Password reset. Sign in with your new password.');}
 if(kind==='member-edit'||kind==='member-role'){
  const correctingRole=kind==='member-role';
  await api('/api/admin/members/'+encodeURIComponent(form.dataset.id)+(correctingRole?'/role':''),'PATCH',data);
  const hash=location.hash.slice(1);
  await renderAccountPage(hash);
  if(location.hash.slice(1)===hash)showMemberEditor(form.dataset.id);
  notify(correctingRole?'Account type corrected.':'Member details saved.');
 }
 if(kind==='email-template'){
  await api('/api/admin/email-templates/'+encodeURIComponent(form.dataset.id),'PATCH',data);
  await renderAccountPage(location.hash.slice(1));
  const editor=document.getElementById('email-template-'+form.dataset.id);
  if(editor){editor.open=true;$('summary',editor).focus();}
  notify('Email template saved.');
 }
 if(kind==='slides'){
  if($('input[data-upload="slide"]:disabled,input[data-slide-video-upload]:disabled',form))throw new Error('Wait for the image to finish uploading.');
  const slides=$$('[data-slide-row]',form).map(row=>Object.fromEntries(['headline','accent','eyebrow','caption','image','video']
   .map(key=>[key,$('[name=slide'+key[0].toUpperCase()+key.slice(1)+']',row).value])));
  await api('/api/admin/slides','PATCH',{slides});
  await loadPublic();
  $('.form-message',form).textContent='Homepage slides saved.';
  notify('Homepage slides saved.');
 }
 if(kind==='partners'){
  if($('input[data-upload="partner"]:disabled',form))throw new Error('Wait for the icon to finish uploading.');
  const partners=$$('[data-partner-row]',form).map(row=>({name:$('[name=partnerName]',row).value,image:$('[name=partnerImage]',row).value}));
  await api('/api/admin/partners','PATCH',{partners,columns:Number(data.columns)});
  await loadPublic();
  $('.form-message',form).textContent='Partner carousel saved.';
  notify('Partner icons saved.');
 }
 if(kind==='checkout-discount'){
  const paymentForm=$('[data-payment-form]'),payButton=$('[data-payment-submit]');
  const wasDisabled=payButton.disabled,hash=location.hash.slice(1),remove=e.submitter?.name==='remove';
  paymentForm.dataset.discountApplying='true';
  payButton.disabled=true;
  try{
   await api('/api/billing/checkout','POST',{requestId:form.dataset.id,discountCode:remove?'':data.discountCode});
   if(location.hash.slice(1)===hash){
    stopStripeCheckout();
    await renderAccountPage(hash);
    notify(remove?'Discount removed.':'Discount code applied.');
   }
  }finally{
   delete paymentForm.dataset.discountApplying;
   payButton.disabled=wasDisabled;
  }
 }
 if(kind==='checkout-fees'){
  await api('/api/admin/checkout-fees','PATCH',{serviceCents:Math.round(Number(data.service)*100),processingBps:Math.round(Number(data.processing)*100)});
  await loadPublic();
  notify('Global checkout fees saved.');
  $('.form-message',form).textContent='Your checkout fees are saved.';
 }
 if(kind==='save-discount'){
  await api('/api/admin/discounts','PATCH',{code:form.dataset.code||data.code,rateBps:Math.round(Number(data.rate)*100),enabled:form.elements.enabled.checked});
  await renderAccountPage(location.hash.slice(1));
  notify('Discount code saved.');
 }
 if(kind==='branding-image'){
  const key=form.dataset.asset,{label,purpose}=brandingImageSettings[key];
  const input=$('[data-brand-image-file]',form),reset=$('[data-reset-brand-image]',form),file=input.files[0];
  const message=$('.form-message',form);
  message.classList.remove('error-copy');
  input.disabled=reset.disabled=true;
  try{
   if(file){
    const image=brandingImageFile(file);
    const upload=await api('/api/uploads','POST',{purpose,data:await imageDataUrl(image)});
    data.image=form.elements.image.value=upload.url;
    input.value='';
   }
   const result=await api('/api/admin/settings','PATCH',{[key]:data.image});
   siteSettings=result.settings;
   applySiteAppearance();
   $('[data-brand-image-preview]',form).src=siteSettings[key];
   message.textContent=label+' saved.';
   notify(message.textContent);
  }finally{input.disabled=reset.disabled=false;}
  return;
 }
 if(kind==='branding'){
  await api('/api/admin/settings','PATCH',{branding:brandingFormData(form)});
  await loadPublic();
  render();
  notify('Global appearance saved.');
 }
 if(kind==='community'){
  const layout=$('.community-editor-layout',form),fileInput=$('[data-community-file]',form);
  const file=fileInput.files[0],message=$('.form-message',form);
  layout.disabled=true;
  message.classList.remove('error-copy');
  try{
   if(file){
    validateWebsiteImage(file);
    const upload=await api('/api/uploads','POST',{data:await imageDataUrl(file),purpose:'community'});
    form.elements.communityImage.add(new Option('Uploaded image',upload.url,true,true));
    data.communityImage=upload.url;
    fileInput.value='';
   }
   const result=await api('/api/admin/settings','PATCH',data);
   siteSettings=result.settings;
   $('[data-community-file-status]',form).textContent='JPEG, PNG, or WebP under 5 MB.';
   updateCommunityPreview(form,asset(result.settings.communityImage));
   message.textContent='Community section published.';
   notify('Community section published.');
  }finally{layout.disabled=false;}
 }
 if(kind==='settings'){await api('/api/admin/settings','PATCH',data);await loadPublic();notify('Website content saved.');$('.form-message',form).textContent='Your changes are saved.';}
 if(kind==='destination-travel-set'){
  const {setName,villaEnabled,modelVillaPrice,modelVillaSpots,photographerVillaPrice,photographerVillaSpots,...travel}=data;
  if(villaEnabled)travel.villa={
   model:{priceCents:Math.round(Number(modelVillaPrice)*100),spots:Number(modelVillaSpots)},
   photographer:{priceCents:Math.round(Number(photographerVillaPrice)*100),spots:Number(photographerVillaSpots)}
  };
  const setId=form.dataset.id;
  await api('/api/admin/destination-travel'+(setId?'/'+encodeURIComponent(setId):''),setId?'PATCH':'POST',{name:setName,travel});
  if(form.isConnected)location.hash='admin/destination-travel';
  await loadPublic().catch(()=>{});
  notify('Travel set saved.');
  return;
 }
 if(kind==='event'){
  const {modelSpots,photographerSpots,shootDate,startTime,endTime,timeZone,destinationTravelSetId,
   included,arrivalWindow,departureWindow,modelPacking,photographerPacking,...fields}=data;
  const beforeBooking=fields.category==='Destination'?{included,arrivalWindow,departureWindow,modelPacking,photographerPacking}:undefined;
  const days=$$('[data-shoot-day]',form).map(row=>({date:$('[name=shootDate]',row).value,startTime:$('[name=startTime]',row).value,endTime:$('[name=endTime]',row).value})).filter(day=>day.date||day.startTime||day.endTime);
  const previous=adminData?.events.find(event=>event.id===form.dataset.id);
  const legacy=previous&&$('[data-legacy-day]',form)&&legacyScheduleDay(previous);
  const zone=timeZone.trim();
  if(days.length&&!zone)throw new Error('Choose the time zone where the shoot takes place.');
  const keepLegacy=legacy&&zone===(previous.timeZone||'America/Phoenix')&&days.length===1&&days[0].date===legacy.date&&days[0].startTime===legacy.startTime&&!days[0].endTime;
  if((modelSpots==='')!==(photographerSpots===''))throw new Error('Enter both limits to split spots by role.');
  const spots=modelSpots===''?{}:{modelSpots:Number(modelSpots),photographerSpots:Number(photographerSpots)};
  const payload={...fields,...spots,timeZone:zone,beforeBooking,destinationTravelSetId:destinationTravelSetId==='existing'?undefined:destinationTravelSetId,photographerPriceCents:Math.round(Number(data.photographerPrice)*100),modelPriceCents:Math.round(Number(data.modelPrice)*100),...(keepLegacy?{}:{schedule:days})};await api('/api/admin/events'+(form.dataset.id?'/'+form.dataset.id:''),form.dataset.id?'PATCH':'POST',payload);await loadPublic();await renderAccountPage(location.hash.slice(1));notify('Shoot saved.');}
 });});
async function accountAction(button,fn){if(button.disabled)return;button.disabled=true;try{await fn();}catch(e){notify(e.message,'danger');}finally{button.disabled=false;}}
document.addEventListener('click',e=>{
 const lockButton=e.target.closest('[data-refresh-locks],[data-unlock-login]');
 if(lockButton){
  void accountAction(lockButton,async()=>{
   const userId=lockButton.dataset.unlockLogin;
   if(userId){
    const row=lockButton.closest('[data-lock-expires]');
    if(!confirm(`Unlock sign-in for ${row.cells[1].textContent} now? They’ll still need their password.`))return;
    await api('/api/admin/lockouts','POST',{userId,expires:Number(row.dataset.lockExpires)});
    void refreshNotificationBadge();
    notify('Account unlocked. They can refresh the sign-in page and try again.');
   }
   if(location.hash==='#admin/lockouts')await renderAccountPage('admin/lockouts');
  });
  return;
 }
 const eye=e.target.closest('[data-login-eye]');
 if(eye){toggleLoginPassword(eye);return;}
 const menu=$('[data-account-menu]');
 if(menu?.open&&(!menu.contains(e.target)||e.target.closest('.account-menu-panel a')))menu.open=false;
 if(e.target.closest('[data-lockout-alert]')&&location.hash==='#admin/lockouts'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
  e.preventDefault();
  void renderAccountPage('admin/lockouts');
  return;
 }
 const profile=e.target.closest('[data-shoot-profile]');
 if(profile&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
  e.preventDefault();
  void openShootProfile(profile.dataset.shootProfile,profile.hasAttribute('data-admin-preview'));
  return;
 }
 if(e.target.closest('#mobile-nav a')){
  $('#mobile-nav').hidden=true;
  $('.menu-toggle').setAttribute('aria-expanded','false');
 }
 const usageLink=e.target.closest('[data-media-usage-link]');
 if(usageLink)usageLink.closest('dialog')?.close();
 const b=e.target.closest('button');if(!b)return;
 if(b.matches('[data-admin-media-open]'))void openAdminMedia(b.dataset.adminMediaOpen,b.hasAttribute('data-bundled-media'));
 if(b.matches('[data-media-delete-start],[data-media-delete-cancel]')){
  const dialog=b.closest('dialog'),form=$('[data-form="admin-media-delete"]',dialog);
  const confirming=b.hasAttribute('data-media-delete-start');
  form.hidden=!confirming;
  $(confirming?'[data-media-delete-cancel]':'[data-media-delete-start]',dialog).focus();
 }
 if(b.matches('[data-restore-template]'))accountAction(b,async()=>{
  const id=b.dataset.restoreTemplate;
  await api('/api/admin/email-templates/'+encodeURIComponent(id),'DELETE',{});
  await renderAccountPage(location.hash.slice(1));
  const editor=document.getElementById('email-template-'+id);
  if(editor){editor.open=true;$('summary',editor).focus();}
  notify('Default template restored.');
 });
 if(b.matches('[data-resend-verification]'))accountAction(b,async()=>{
  const result=await api('/api/email-verification','POST',{});
  if(result.verified&&currentUser?.requiresEmailVerification){
   await loadSession();
   if(!currentUser?.requiresEmailVerification){
    await loadPublic().catch(()=>{priceRole=null;});
    location.hash=currentUser?'dashboard':'login';
   }
  }
  notify(result.verified?'Your email address is already verified.':'New verification email sent. Use the latest link.');
 });
 if(b.matches('[data-reset-brand-image]')){
  const form=b.form,{original}=brandingImageSettings[form.dataset.asset];
  $('[data-brand-image-file]',form).value='';
  form.elements.image.value=original;
  $('[data-brand-image-preview]',form).src=original;
  const message=$('.form-message',form);
  message.classList.remove('error-copy');
  message.textContent='Original image selected. Save to publish it.';
 }
 if(b.matches('[data-reset-branding]')){
  const form=b.closest('form'),defaults=JSON.parse(form.dataset.brandingDefaults);
  for(const [name,value] of Object.entries({...defaults.colors,...defaults.fonts}))form.elements.namedItem(name).value=value;
  updateBrandingPreview(form);
  $('.form-message',form).textContent='Original colors and fonts restored in the preview. Save to publish.';
 }
 if(b.matches('[data-rebook]'))accountAction(b,()=>bookShoot(b.dataset.rebook));
 if(b.matches('[data-logout]'))accountAction(b,async()=>{
  await api('/api/logout','POST',{});
  await leaveAccount('Signed out.');
 });
 if(b.matches('[data-refresh-notification]'))void renderAccountPage(location.hash.slice(1));
 if(b.matches('[data-open-delete-account]'))$('#delete-account-dialog').showModal();
 if(b.matches('[data-view-receipt]')){
  const row=document.getElementById(b.getAttribute('aria-controls'));
  if(!row)return;
  row.hidden=!row.hidden;
  b.setAttribute('aria-expanded',String(!row.hidden));
  b.textContent=row.hidden?'View QR':'Hide QR';
 }
 if(b.matches('[data-repeat-model-test]'))accountAction(b,async()=>{
  await api('/api/billing/model-test/repeat','POST',{});
  await loadPublic();
  location.hash='shoots';
 });
 if(b.matches('[data-start-model-test]'))accountAction(b,async()=>{
  const {email,password}=await api('/api/admin/payments/model-test','POST',{});
  const details=$('[data-model-test-details]',b.parentElement);
  details.innerHTML='<p>The private test shoot is ready. Opening it signs this browser into the test model.</p><button class="quiet-button" type="button">Open test shoot as model</button>';
  const openButton=$('button',details);
  openButton.addEventListener('click',()=>accountAction(openButton,async()=>{
   const {user}=await api('/api/login','POST',{email,password});
   currentUser=user;
   await loadPublic();
   location.hash='shoots';
  }));
 });
 if(b.matches('[data-start-test-checkout]'))accountAction(b,async()=>{
  const {url}=await api('/api/admin/payments/test','POST',{});
  location.assign(url);
 });
 if(b.matches('[data-check-stripe]'))accountAction(b,async()=>{
  const output=$('[data-stripe-result]',b.parentElement);
  output.textContent='Checking Stripe…';
  try{
   const status=await api('/api/admin/payments/connection','POST',{});
   const messages={
    connected:`Stripe accepted the ${status.testMode?'test':'live'} key. ${status.checkoutReadable?'Checkout read access verified.':'Checkout read access could not be verified.'}`,
    rejected:'Stripe rejected the configured key.',
    restricted:'Stripe denied access with the configured key.',
    unreachable:'The app could not reach Stripe.',
    unconfigured:'No Stripe key is configured.'
   };
   output.textContent=messages[status.status]+(status.accountId?` Account: ${status.accountName?status.accountName+' · ':''}${status.accountId}.`:'');
  }catch(error){output.textContent=error.message;}
 });
 if(b.matches('[data-edit-member]'))showMemberEditor(b.dataset.editMember);
 if(b.matches('[data-attendance-note]')){
  const dialog=$('#attendance-note-dialog');
  $('[data-attendance-note-text]',dialog).textContent=b.dataset.attendanceNote;
  dialog.showModal();
 }
 if(b.matches('[data-status-user]'))accountAction(b,async()=>{await api('/api/admin/users/'+b.dataset.statusUser,'PATCH',{status:b.dataset.status});await renderAccountPage(location.hash.slice(1));notify('Member approved.');});
 if(b.matches('[data-request-decision]'))accountAction(b,async()=>{await api('/api/admin/requests/'+b.dataset.requestDecision,'PATCH',{status:b.dataset.status});await loadPublic();await renderAccountPage(location.hash.slice(1));notify('Attendance request updated.');});
 if(b.matches('[data-withdraw]'))accountAction(b,async()=>{await api('/api/requests/'+b.dataset.withdraw,'PATCH',{});await loadPublic();await renderAccountPage(location.hash.slice(1));notify('Request withdrawn.');});
 if(b.matches('[data-reset-user]'))accountAction(b,async()=>{const d=await api('/api/admin/reset/'+b.dataset.resetUser,'POST',{}),container=$('#reset-'+b.dataset.resetUser);container.innerHTML=`<p class="help-copy">Send this private link directly to the member. It expires in 60 minutes and works once. No email has been sent.</p><label>Private reset link<input readonly value="${esc(location.origin+'/'+d.path)}"></label>`;});
 if(b.matches('[data-remove-staff]')){
  const dialog=$('#staff-delete-dialog');
  dialog.innerHTML=staffDeleteConfirmation(b.dataset.removeStaff,b.dataset.staffName);
  dialog.showModal();
 }
 if(b.matches('[data-delete-member]')){
  const member=adminMemberRecords.get(b.dataset.deleteMember);
  if(member&&window.confirm(`Permanently delete ${member.name} and all their uploaded files? Any payment history will be kept without their account details.`)){
   accountAction(b,async()=>{
    await api('/api/admin/members/'+encodeURIComponent(member.id),'DELETE');
    await loadPublic();
    if(location.hash==='#admin/members')await renderAccountPage('admin/members');
    else location.hash='admin/members';
    notify('Member and uploads deleted.');
   });
  }
 }
 if(b.matches('[data-open-community-library]')){
  const dialog=$('.community-library',b.form);
  dialog.showModal();
  $('[tabindex="-1"]',dialog).focus();
  loadWebsiteSource(dialog,'library');
 }
 if(b.matches('[data-open-website-library]')){
  const dialog=$('[data-website-library]',b.form);
  dialog.dataset.mediaField=b.dataset.openWebsiteLibrary;
  dialog.mediaTarget=b.closest('[data-slide-row],[data-partner-row]');
  $('[tabindex="-1"]',dialog).textContent=dialog.dataset.mediaField==='slideVideo'?'Choose a background video':'Choose a website image';
  dialog.showModal();
  $('[tabindex="-1"]',dialog).focus();
  loadWebsiteSource(dialog,'library');
 }
 if(b.matches('[data-website-source]'))loadWebsiteSource(b.closest('dialog'),b.dataset.websiteSource);
 if(b.matches('[data-open-flyer-library]')){
  const dialog=$('[data-flyer-library]',b.form);
  dialog.showModal();
  $('#flyer-library-title',dialog).focus();
  loadFlyerSource(dialog,'shoot-flyers');
 }
 if(b.matches('[data-flyer-source]'))loadFlyerSource(b.closest('dialog'),b.dataset.flyerSource);
 if(b.matches('[data-image-library-page]')){
  const dialog=b.closest('dialog');
  $('[tabindex="-1"]',dialog).focus();
  void loadImageLibrary(dialog,Number(b.dataset.imageLibraryPage),b.dataset.imageKind);
 }
 if(b.matches('[data-image-library-choice]')){
  const form=b.form,dialog=b.closest('dialog'),url=b.dataset.imageLibraryChoice;
  if(dialog.hasAttribute('data-flyer-library')){
   setEventFlyer(form,url,b.dataset.imageLabel,'Flyer selected. Save the shoot to apply it.');
   dialog.close();
   return;
  }
  if(dialog.hasAttribute('data-website-library')){
   const row=dialog.mediaTarget,field=dialog.dataset.mediaField;
   if(row?.isConnected){
    if(field==='partnerImage'){
     $('[name=partnerImage]',row).value=url;
     $('.partner-edit-preview',row).innerHTML=`<img src="${esc(url)}" alt="">`;
     $('[data-partner-upload-status]',row).textContent='Icon selected. Save partner icons to publish it.';
    }else setSlideMedia(row,field,url,b.dataset.imageLabel,'Media selected. Save slides to publish it.');
   }
   dialog.close();
   return;
  }
  const select=form.elements.communityImage;
  if(!Array.from(select.options).some(option=>option.value===url)){
   select.add(new Option('Media Library image',url));
  }
  if(select.value!==url&&form.elements.communityImageAlt.value===defaultCommunityPhotoAlt)form.elements.communityImageAlt.value='';
  select.value=url;
  $('[data-community-file]',form).value='';
  $('[data-community-file-status]',form).textContent='Media Library image selected. Publish to apply it.';
  updateCommunityPreview(form,url);
  b.closest('dialog').close();
 }
 if(b.matches('[data-select-community-file]'))$('[data-community-file]',b.form).click();
 if(b.matches('[data-reset-community-image]')){
  const form=b.form,controls=form.elements;
  controls.communityImage.value=defaultCommunityPhoto;
  controls.communityImageAlt.value=defaultCommunityPhotoAlt;
  controls.communityImagePosition.value='center';
  $('[data-community-file]',form).value='';
  $('[data-community-file-status]',form).textContent='Original photo selected. Publish to apply it.';
  updateCommunityPreview(form,defaultCommunityPhoto);
 }
 if(b.matches('[data-add-slide]')){
  const rows=$('[data-slide-rows]',b.closest('form'));
  if(rows.children.length>=12){notify('You can add up to 12 homepage slides.','warning');return;}
  rows.insertAdjacentHTML('beforeend',slideRow());
  updateSlideOrder(rows);
  $('[name=slideHeadline]',rows.lastElementChild).focus();
 }
 if(b.matches('[data-move-slide]')){
  const row=b.closest('[data-slide-row]'),rows=row.parentElement;
  if(b.dataset.moveSlide==='up')row.previousElementSibling?.before(row);
  else row.nextElementSibling?.after(row);
  updateSlideOrder(rows);
  (b.disabled?$('button[data-move-slide]:not(:disabled)',row):b)?.focus();
 }
 if(b.matches('[data-remove-slide]')){
  const row=b.closest('[data-slide-row]'),rows=row.parentElement,form=b.closest('form');
  if($('input[data-upload="slide"]:disabled,input[data-slide-video-upload]:disabled',row)){notify('Wait for the image to finish uploading.','warning');return;}
  row.remove();
  updateSlideOrder(rows);
  $('[data-add-slide]',form).focus();
 }
 if(b.matches('[data-add-partner]')){
  const rows=$('[data-partner-rows]',b.closest('form'));
  if(rows.children.length>=24){notify('You can add up to 24 partner icons.','warning');return;}
  rows.insertAdjacentHTML('beforeend',partnerRow());
  updatePartnerMoves(rows);
  $('[name=partnerName]',rows.lastElementChild).focus();
 }
 if(b.matches('[data-move-partner]')){
  const row=b.closest('[data-partner-row]'),rows=row.parentElement;
  if(b.dataset.movePartner==='up')row.previousElementSibling?.before(row);
  else row.nextElementSibling?.after(row);
  updatePartnerMoves(rows);
  (b.disabled?$('button[data-move-partner]:not(:disabled)',row):b)?.focus();
 }
 if(b.matches('[data-remove-partner]')){
  const form=b.closest('form');
  b.closest('[data-partner-row]').remove();
  updatePartnerMoves($('[data-partner-rows]',form));
  $('[data-add-partner]',form).focus();
 }
 if(b.matches('[data-event-pass]')){
  const dialog=$('#request-status-dialog');
  delete dialog.dataset.requestId;
  $('[data-request-status-content]',dialog).replaceChildren(b.nextElementSibling.content.cloneNode(true));
  dialog.showModal();
  return;
 }
 if(b.matches('[data-view-request-status]'))accountAction(b,()=>showRequestStatus(b.dataset.viewRequestStatus));
 if(b.matches('[data-open-request-rating]'))accountAction(b,()=>showRequestStatus(b.dataset.openRequestRating,true));
 if(b.matches('[data-rating-skip],[data-rating-review-skipped],[data-rating-preview-next],[data-rating-preview-reset]')){
  const panel=b.closest('[data-rating-panel]');
  const request=JSON.parse(panel.dataset.ratingState),skipped=JSON.parse(panel.dataset.ratingSkipped||'[]');
  if(b.hasAttribute('data-rating-skip'))skipped.push(b.dataset.ratingSkip);
  else if(b.hasAttribute('data-rating-review-skipped'))skipped.length=0;
  else if(b.hasAttribute('data-rating-preview-reset')){
   request.ratingSubmitted=false;
   skipped.length=0;
   for(const target of request.peerRatingTargets??[])target.submitted=false;
  }else{
   const step=ratingSteps(request).find(step=>!step.submitted&&!skipped.includes(step.key));
   if(step?.target)step.target.submitted=true;
   else if(step)request.ratingSubmitted=true;
  }
  renderRatingWizard(panel,request,skipped);
 }
 if(b.matches('[data-rating-done]')){
  const dialog=b.closest('dialog');
  if(dialog)dialog.close();
  else location.hash='dashboard/requests/ratings';
 }
 if(b.matches('[data-refresh-request]'))accountAction(b,()=>b.closest('#request-status-dialog')
  ?showRequestStatus(b.dataset.refreshRequest):renderAccountPage(location.hash.slice(1)));
 if(b.matches('[data-cancel-attendance]')){
  const refundCents=Number(b.dataset.refundCents),requestId=b.dataset.cancelAttendance;
  if(!window.confirm(`Cancel your attendance and release your spot? ${refundCents?`${siteTitle()} will review a refund request for ${formatPrice(refundCents)}.`:'There is no additional refund due.'}`))return;
  accountAction(b,async()=>{
   await api('/api/requests/'+encodeURIComponent(requestId)+'/cancel-attendance','POST',{refundCents});
   await loadPublic();
   await renderAccountPage(location.hash.slice(1));
   if($('#request-status-dialog').open)await showRequestStatus(requestId);
   notify('Attendance cancelled.');
  });
 }
 if(b.matches('[data-delete-draft]'))void openDraftDeletion(b.dataset.deleteDraft);
 if(b.matches('[data-remove-draft],[data-restore-draft]')){
  const eventId=b.dataset.removeDraft||b.dataset.restoreDraft,removed=b.hasAttribute('data-remove-draft');
  accountAction(b,async()=>{
   await api('/api/admin/events/'+encodeURIComponent(eventId)+'/draft-disposition','POST',{removed});
   await renderAccountPage(location.hash.slice(1));
   notify(removed?'Draft removed. You can restore it under Removed drafts.':'Draft restored.');
  });
 }
 if(b.matches('[data-new-event],[data-edit-event]')){const e=b.dataset.editEvent?adminData.events.find(e=>e.id===b.dataset.editEvent):{};$('#event-editor').innerHTML=eventEditor(e,adminData.travelSets);$('#event-editor').scrollIntoView({behavior:'smooth',block:'start'});$('[name=title]',$('#event-editor')).focus({preventScroll:true});}
 if(b.matches('[data-cancel-event]'))$('#event-editor').innerHTML='';
 if(b.matches('[data-add-shoot-day],[data-duplicate-shoot-day]')){
  const rows=$('[data-shoot-days]',b.closest('form'));
  if(rows.children.length>=30){notify('A shoot can have up to 30 dates.','warning');return;}
  const source=b.closest('[data-shoot-day]');
  if(source){
   const times={startTime:$('[name=startTime]',source).value,endTime:$('[name=endTime]',source).value};
   source.insertAdjacentHTML('afterend',scheduleRow(times));
   $('[name=shootDate]',source.nextElementSibling).focus();
  }else{
   rows.insertAdjacentHTML('beforeend',scheduleRow());
   $('[name=shootDate]',rows.lastElementChild).focus();
  }
 }
 if(b.matches('[data-remove-shoot-day]')){
  const row=b.closest('[data-shoot-day]'),rows=row.parentElement;
  if(rows.children.length===1)rows.innerHTML=scheduleRow();else row.remove();
  $('[name=shootDate]',rows.lastElementChild).focus();
 }
 if(b.matches('[data-move-portfolio]')){
  const source=b.closest('[data-portfolio-item]').dataset.portfolioItem;
  const photos=currentUser.profile?.portfolio??[];
  const target=photos[photos.indexOf(source)+(b.dataset.movePortfolio==='earlier'?-1:1)];
  if(target)void movePortfolioPhoto(source,target,b.dataset.movePortfolio);
 }
 if(b.matches('[data-remove-avatar],[data-remove-portfolio]')){
  const kind=b.hasAttribute('data-remove-avatar')?'avatar':'portfolio';
  const id=kind==='avatar'?currentUser.profile?.avatar:b.dataset.removePortfolio;
  const dialog=$('#photo-delete-dialog');
  if(id&&dialog){
   dialog.innerHTML=photoRemovalConfirmation(kind,id);
   dialog.showModal();
  }
 }
 if(b.matches('[data-member-role]')){directoryRole=b.dataset.memberRole;$$('[data-member-role]').forEach(el=>{el.classList.toggle('active',el===b);el.setAttribute('aria-pressed',String(el===b));});filterMembers();}
 if(b.matches('[data-apply]')){
  if(!currentUser){location.assign('/#login');notify('Sign in or create an account to request a spot.','warning');return;}
  if(currentUser.status!=='approved'||currentUser.role==='admin'){notify(currentUser.role==='admin'?'Manage attendance from your admin workspace.':'Your account needs admin approval first.','warning');return;}
  const villa=$('[data-include-villa]',b.closest('.shoot-page')??main);
  accountAction(b,()=>bookShoot(b.dataset.apply,villa?.checked));
 }
});
document.addEventListener('close',e=>{
 if(e.target.id==='request-status-dialog'&&location.hash.startsWith('#dashboard')&&$('[data-rating-complete]',e.target)){
  void renderAccountPage(location.hash.slice(1));
 }
},true);
document.addEventListener('toggle',e=>{
 if(e.target.open&&e.target.matches('[data-account-menu]'))void refreshNotificationBadge();
},true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshNotificationBadge();});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 const menu=$('[data-account-menu]');
 if(!menu?.open)return;
 menu.open=false;
 $('summary',menu).focus();
 e.preventDefault();
});
document.addEventListener('input',e=>{
 if(e.target.matches('[name="cameraBrand"]')){
  const model=$('[data-camera-model]',e.target.form);
  model.hidden=!e.target.value.trim();
  $('input',model).disabled=model.hidden;
 }

 if(e.target.form?.matches('[data-form="branding"]'))updateBrandingPreview(e.target.form);
 if(e.target.form?.matches('[data-form="community"]')&&e.target.matches('input[type="text"],textarea')){
  updateCommunityPreview(e.target.form);
 }
 if(e.target.matches('[data-form="reset"] [name="password"], [data-form="password"] [name="password"]')){
  const meter=$('[data-password-strength]',e.target.form);
  const score=passwordStrength(e.target.value),label=passwordStrengthLabels[score];
  if(meter.dataset.passwordStrength!==String(score)){
   meter.dataset.passwordStrength=String(score);
   const progress=$('meter',meter);
   progress.value=score;
   progress.setAttribute('aria-valuetext',label);
   $('[data-strength-label]',meter).textContent=label;
  }
 }
 if(e.target.matches('[name=modelSpots],[name=photographerSpots]')){
  const form=e.target.form;
  const models=form.elements.modelSpots.value,photographers=form.elements.photographerSpots.value;
  $('[data-capacity-total]',form).textContent=models||photographers?String(Number(models)+Number(photographers)):(adminData?.events.find(event=>event.id===form.dataset.id)?.capacity??0);
 }
 if(e.target.id==='member-search')filterMembers();
 if(e.target.id==='admin-member-search')filterAdminMembers();
});
const imageDataUrl=blob=>new Promise((resolve,reject)=>{
 const reader=new FileReader();
 reader.onload=()=>resolve(reader.result);
 reader.onerror=()=>reject(new Error('Unable to read this image.'));
 reader.readAsDataURL(blob);
});
function brandingImageFile(file){
 if(file.type==='image/svg+xml'||(!file.type&&/\.svg$/i.test(file.name))){
  if(file.size>512*1024)throw new Error('Choose an SVG no larger than 512 KB.');
  return file.type?file:new Blob([file],{type:'image/svg+xml'});
 }
 validateWebsiteImage(file);
 return file;
}
function validateWebsiteImage(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Choose a JPEG, PNG, or WebP image.');
 if(file.size>5*1024*1024)throw new Error('Choose an image smaller than 5 MB.');
}
let profilePhotoChangeInProgress=false;
document.addEventListener('change',event=>{
 const select=event.target;
 if(select.matches('[data-villa-toggle]')){
  const options=$('[data-villa-options]',select.closest('form'));
  options.disabled=options.hidden=!select.checked;
 }
 if(select.matches('[data-include-villa]')){
  const shoot=events.find(event=>event.id===select.dataset.includeVilla);
  const summary=$('[data-shoot-admission]',select.closest('.shoot-page'));
  if(shoot&&summary)summary.innerHTML=shootAdmission(shoot,select.checked);
 }

 if(!select.matches('[data-staff-level]'))return;
 const group=$('[data-staff-pages]',select.form);
 group.hidden=group.disabled=select.value==='admin';
 for(const input of $$('[name="staffPage"]',group))input.checked=(staffDefaultPages[select.value]??[]).includes(input.value);
});
document.addEventListener('change',async e=>{
 const input=e.target;
 if(input.matches('[data-brand-image-file]')&&input.files.length){
  const file=input.files[0],form=input.form,message=$('.form-message',form);
  try{
   const preview=await imageDataUrl(brandingImageFile(file));
   if(input.files[0]!==file)return;
   $('[data-brand-image-preview]',form).src=preview;
   message.classList.remove('error-copy');
   message.textContent='Image selected. Save to publish it.';
  }catch(error){
   if(input.files[0]!==file)return;
   input.value='';
   $('[data-brand-image-preview]',form).src=form.elements.image.value;
   message.classList.add('error-copy');
   message.textContent=error.message;
  }
  return;
 }
 if(input.form?.matches('[data-form="community"]')){
  const form=input.form,status=$('[data-community-file-status]',form),select=form.elements.communityImage;
  if(input.matches('[data-community-file]')&&input.files.length){
   const file=input.files[0];
   try{
    validateWebsiteImage(file);
    const preview=await imageDataUrl(file);
    if(file!==input.files[0])return;
    updateCommunityPreview(form,preview);
    status.textContent=file.name+' selected. Publish to use this image.';
   }catch(error){
    if(file!==input.files[0])return;
    input.value='';
    updateCommunityPreview(form,asset(select.value));
    status.textContent=error.message;
   }
  }else if(input===select){
   $('[data-community-file]',form).value='';
   updateCommunityPreview(form,asset(select.value));
   status.textContent='Image selected. Publish to apply it.';
  }else if(input===form.elements.communityImagePosition)updateCommunityPreview(form);
  return;
 }
 if(input.id==='event-image'&&input.form){
  $('[data-event-flyer-preview]',input.form).src=asset(input.value);
  $('#event-upload-status',input.form).textContent='Flyer selected. Save the shoot to apply it.';
  return;
 }
 if(input.matches('[data-form="event"] [name="category"]')){
  const destination=input.value==='Destination';
  for(const section of $$('[data-destination-only]',input.form)){
   section.hidden=!destination;
   section.disabled=!destination;
  }
  return;
 }
 if(input.matches('[data-slide-video-upload]')&&input.files?.length){
  const row=input.closest('[data-slide-row]'),file=input.files[0],status=$('[data-slide-upload-status]',row);
  input.disabled=true;
  try{
   if(file.size>20*1024*1024)throw new Error('Choose an MP4 video no larger than 20 MB.');
   status.textContent='Uploading video…';
   const response=await fetch('/api/admin/slides/video',{method:'POST',headers:{'Content-Type':'video/mp4','X-SW-Request':'1'},body:file});
   if(response.status===413)throw new Error('This video exceeds the upload limit. Try a smaller file.');
   const upload=await response.json();
   if(!response.ok)throw new Error(upload.error||'Video upload failed.');
   setSlideMedia(row,'slideVideo',upload.url,'Uploaded MP4 video','Video uploaded. Save slides to publish it.');
  }catch(error){status.textContent=error.message;}
  finally{input.disabled=false;input.value='';}
  return;
 }
 if(input.matches('[name=slideImage],[name=slideVideo]')){
  updateSlideMediaPreview(input.closest('[data-slide-row]'));
  return;
 }
 if(input.matches('[data-media-owner]')){
  location.hash=mediaPageLink(1,input.value);
  return;
 }
 if(input.matches('[data-admin-payment-action]')){
  const action=input.value,payment=adminTransactions.get(input.dataset.adminPaymentAction);
  input.value='';
  if(payment&&['cancel','refund'].includes(action)){
   const dialog=$('#payment-action-dialog');
   dialog.innerHTML=paymentActionDialog(payment,action);
   dialog.showModal();
  }
  return;
 }
 if(input.matches('#admin-member-role,#admin-member-status'))filterAdminMembers();
 if(input.matches('[data-member-status]')){
  const memberId=input.dataset.memberStatus,hash=location.hash.slice(1);
  input.disabled=true;
  try{
   await api('/api/admin/users/'+encodeURIComponent(memberId),'PATCH',{status:input.value});
   await renderAccountPage(hash);
   if(location.hash.slice(1)===hash)showMemberEditor(memberId);
   notify('Member status updated.');
  }catch(err){input.value=adminMemberRecords.get(memberId)?.status??input.value;notify(err.message,'danger');}
  finally{input.disabled=false;}
 }
 if(!input.matches('[data-upload]')||!input.files?.length)return;
 const purpose=input.dataset.upload,eventFlyer=purpose==='event',partner=purpose==='partner',slide=purpose==='slide';
 const profileUpload=!eventFlyer&&!partner&&!slide,slideItem=slide?input.closest('[data-slide-row]'):null,partnerItem=partner?input.closest('[data-partner-row]'):null;
 if(purpose==='portfolio'&&(currentUser.profile?.portfolio?.length??0)>=portfolioPhotoLimit(currentUser.role)){
  input.value='';
  notify('Remove a portfolio photo before adding another.','warning');
  return;
 }
 if(profileUpload&&profilePhotoChangeInProgress){input.value='';notify('Finish the current photo first.','warning');return;}
 const status=slide?$('[data-slide-upload-status]',slideItem):partner?$('[data-partner-upload-status]',partnerItem):$(eventFlyer?'#event-upload-status':'#upload-status');
 input.disabled=true;
 if(profileUpload)profilePhotoChangeInProgress=true;
 if(status)status.textContent='';
 try {
  const file=input.files[0];
  if(!profileUpload&&file.size>5*1024*1024)throw new Error('Choose an image smaller than 5 MB.');
  const image=profileUpload?await cropProfileImage(file,purpose):file;
  if(!image)return;
  if(status)status.textContent='Uploading image…';
  const data=await imageDataUrl(image);
  const upload=await api('/api/uploads','POST',{data,purpose:purpose==='avatar'?'profile':purpose});
  if(eventFlyer){
   if(input.form?.isConnected)setEventFlyer(input.form,upload.url,'Uploaded event flyer','Flyer uploaded. Save the shoot to use it.');
   return;
  }
  if(slide){
   setSlideMedia(slideItem,'slideImage',upload.url,'Uploaded image','Image uploaded. Save slides to publish it.');
   return;
  }
  if(partner){
   $('[name=partnerImage]',partnerItem).value=upload.url;
   $('.partner-edit-preview',partnerItem).innerHTML=`<img src="${esc(upload.url)}" alt="">`;
   if(status)status.textContent='Icon uploaded. Save partner icons to publish it.';
   return;
  }
  currentUser=purpose==='portfolio'?upload.user:(await api('/api/profile','PATCH',{avatar:upload.id})).user;
  const avatarHolder=$('[data-profile-avatar]');
  if(avatarHolder&&purpose==='avatar')avatarHolder.innerHTML=avatar(currentUser);
  else await renderAccountPage(location.hash.slice(1));
  if(status)status.textContent='';
  notify(purpose==='avatar'?'Profile photo saved.':'Portfolio image saved.');
 }catch(error){
  if(status)status.textContent=error.message;
  notify(error.message,'danger');
 }finally{
  if(profileUpload)profilePhotoChangeInProgress=false;
  input.disabled=false;
  input.value='';
 }
});

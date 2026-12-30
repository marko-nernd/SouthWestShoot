const operationTabs=[['check-in','QR Check-in'],['waitlists','Waitlists'],['releases','Release Forms'],['reminders','Reminders'],['analytics','Profit & Analytics'],['schedule','Schedules'],['reliability','Reliability'],['referrals','Referrals'],['campaigns','Campaigns'],['tests','Test center'],['inactive','Inactive Accounts'],['backups','Backups']];
const operationPath=(section,eventId)=>'#admin/operations/'+section+(eventId?'/'+encodeURIComponent(eventId):'');
const operationTime=value=>value?transactionTime(typeof value==='number'||/^\d{12,}$/.test(String(value))?new Date(Number(value)).toISOString():value)||'—':'—';
const operationButton=(label,action,attributes='',danger=false)=>`<button type="button" class="quiet-button ${danger?'danger':''}" data-operation-action="${action}" ${attributes}>${esc(label)}</button>`;
const operationForm=(action,fields,button='Save',attributes='')=>`<form class="platform-form operations-form" data-operation-form="${action}" ${attributes}>${fields}${formMessage}<button class="quiet-button" type="submit">${esc(button)}</button></form>`;
const opsTable=(label,columns,rows,empty='No records yet.')=>rows.length?ledgerTable(label,columns,rows.join('')):`<p class="panel-intro">${esc(empty)}</p>`;
const opsStatus=value=>badge(value);
function operationEventPicker(section,data){
 return `<label class="operation-picker">Shoot<select data-operation-event="${section}">
  ${data.events.map(event=>`<option value="${esc(event.id)}" ${event.id===data.event?.id?'selected':''}>${esc(event.title)} · ${ledgerDate(event.startsAt)}</option>`).join('')}
 </select></label>`;
}
function adminOperationNav(section,eventId){
 return `<nav class="operation-tabs" aria-label="Operations">
  ${operationTabs.filter(([key])=>key!=='backups'||hasStaff('staff')).map(([key,label])=>`<a href="${operationPath(key,['check-in','waitlists','releases','schedule'].includes(key)?eventId:null)}" ${key===section?'aria-current="page"':''}>${label}</a>`).join('')}
 </nav>`;
}
function checkInPanel(data){
 const rows=(data.attendees??[]).map(person=>`<tr ${data.focus===person.id?'class="checkin-focused"':''}><td>${esc(person.name)}</td><td>${roleLabel(person.role)}</td>
  <td>${person.release?opsStatus(person.release.signed?'signed':'pending'):'—'}</td><td>${person.checked_at?operationTime(person.checked_at):opsStatus('pending')}</td>
  <td>${person.checked_at?operationButton('Undo','undo-check-in',`data-request-id="${esc(person.id)}"`):operationButton('Check in','check-in',`data-request-id="${esc(person.id)}" ${person.release&&!person.release.signed?'disabled':''}`)}</td></tr>`);
 const checked=(data.attendees??[]).filter(person=>person.checked_at).length;
 return `<section class="work-panel"><h2>QR check-in</h2>
  <p class="panel-intro">Scan a member’s invoice or check-in QR using your phone’s camera while signed in as admin, or paste the QR link or booking reference below. Review the attendee and confirm check-in.</p>
  ${operationForm('scan',field('QR link or booking reference','booking','','text','required placeholder="Paste a booking link"'),'Find booking')}
  ${operationEventPicker('check-in',data)}
  ${data.event?`<p class="operation-summary"><strong>${checked} / ${data.attendees.length}</strong> checked in</p>${opsTable('Check-in roster',['Member','Role','Release','Checked in','Action'],rows,'No confirmed attendees.')}`:'<p>No shoots available.</p>'}
 </section>`;
}
function waitlistPanel(data){
 const rows=role=>(data.waitlist??[]).filter(entry=>entry.role===role).map(entry=>`<tr><td>${esc(entry.name)}</td><td>${operationTime(entry.joined_at)}</td><td>${opsStatus(entry.status)}</td><td>${operationTime(entry.offer_until)}</td>
  <td><div class="ledger-actions">${entry.status==='waiting'?operationButton('Offer spot','offer',`data-event-id="${esc(entry.event_id)}" data-member-id="${esc(entry.user_id)}"`):''}
   ${['waiting','offered'].includes(entry.status)?operationButton('Remove','remove-waitlist',`data-event-id="${esc(entry.event_id)}" data-member-id="${esc(entry.user_id)}"`,true):''}</div></td></tr>`);
 return `<section class="work-panel"><h2>Role waitlists</h2><p class="panel-intro">Waiting members receive an offer for up to 24 hours when capacity opens. The spot is held until the offer deadline, shoot start, or completed booking.</p>
  ${operationEventPicker('waitlists',data)}
  ${['model','photographer'].map(role=>`<h3 class="operation-subtitle">${roleLabel(role)}s · ${data.spots?.[role]??0} spots available</h3>${opsTable(roleLabel(role)+' waitlist',['Name','Joined','Status','Offer deadline','Actions'],rows(role),'No waitlist entries.')}`).join('')}
 </section>`;
}
function releaseCopyLinks(copies){
 return copies.length?`<ul class="release-copy-list">${copies.map(copy=>`<li><a href="${esc(copy.downloadUrl)}" download>Download signed PDF ↗</a><small>${esc(copy.title)} · v${esc(copy.version)} · ${operationTime(copy.signed_at)}</small></li>`).join('')}</ul>`:'';
}
function releaseAdminPanel(data){
 const form=data.form??{},eventId=data.event?.id;
 const defaults=(data.defaults??[]).map(template=>`<details class="release-record release-template">
  <summary>${roleLabel(template.role)} default · ${template.enabled?'Enabled':'Disabled'} · v${template.version}</summary>
  ${operationForm('release-default-save',field('Release title','title',template.title,'text','required maxlength="160"')+
   area('Release text','body',template.body,'required maxlength="12000"')+
   `<label class="check-label"><input type="checkbox" name="enabled" ${checked(template.enabled)}> Enable this default for ${roleLabel(template.role).toLowerCase()}s</label>`,
   'Save default',`data-role="${esc(template.role)}"`)}
 </details>`).join('');
 const mode=!data.form||Number(form.enabled)===2?'defaults':Number(form.enabled)===1?'custom':'disabled';
 const rows=(data.attendees??[]).map(person=>`<tr><td>${esc(person.name)}</td><td>${roleLabel(person.role)}</td><td>${person.release?opsStatus(person.release.signed?'signed':'pending'):'—'}</td><td>${operationTime(person.release?.signed_at)}</td></tr>`);
 const signatures=(data.signatures??[]).map(signature=>`<details class="release-record"><summary>${esc(signature.name)} · ${signature.source==='event'?'Shoot release':roleLabel(signature.source)+' default'} · v${signature.version} · ${operationTime(signature.signed_at)}</summary>
  <h3>${esc(signature.title)}</h3>${signature.downloadUrl?releaseCopyLinks([signature]):''}<div class="release-text">${esc(signature.body)}</div><p>Signed by <strong>${esc(signature.signer)}</strong></p><p class="help-copy">Document hash ${esc(signature.document_hash)}</p></details>`).join('');
 return `<section class="work-panel"><h2>Default release forms</h2>
  <p class="panel-intro">Review and edit the model and photographer agreements, then enable each role when ready. Shoots using role defaults use the matching agreement. Signed copies preserve the original wording.</p>
  <div class="release-default-grid">${defaults}</div>
 </section><section class="work-panel"><h2>Shoot release forms</h2>${eventId?`
  ${operationEventPicker('releases',data)}
  <p class="panel-intro">Use the role defaults, write a custom release for both roles, or disable releases for this shoot. Members sign the required form before check-in.</p>
  ${operationForm('release-save',`<label>Release requirement<select name="mode">
   ${[['defaults','Use model and photographer defaults'],['custom','Use a custom shoot release'],['disabled','No release required']].map(([value,label])=>`<option value="${value}" ${mode===value?'selected':''}>${label}</option>`).join('')}
   </select></label>`+field('Custom release title','title',form.title||'Event release','text','maxlength="160"')+
   area('Custom release text','body',form.body||'','maxlength="12000"'),'Save shoot release',`data-event-id="${esc(eventId)}"`)}
  ${form.version&&mode==='custom'?`<p class="help-copy">Current custom version ${form.version}</p>`:''}
  <h3 class="operation-subtitle">Current signature status</h3>${opsTable('Release status',['Member','Role','Status','Signed'],rows,'No confirmed attendees.')}
  <h3 class="operation-subtitle">Signed copies</h3>${signatures||'<p>No signatures yet.</p>'}`:'<p>No shoots available.</p>'}
 </section>`;
}
function reminderAdminPanel(data){
 const rows=(data.deliveries??[]).map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.eventTitle)}</td><td>${item.hours_before===168?'7 days':item.hours_before===24?'24 hours':'2 hours'}</td><td>${operationTime(item.sent_at)}</td></tr>`);
 return `<section class="work-panel"><h2>Automated event reminders</h2><p class="panel-intro">${data.emailConfigured?'Email delivery is configured.':'Email delivery is currently unconfigured.'} Reminders are sent to confirmed attendees once per selected interval.</p>
  ${operationForm('reminders-settings',`<label class="check-label"><input type="checkbox" name="enabled" ${checked(data.settings.enabled)}> Enable automatic reminders</label>
   ${[[168,'7 days before'],[24,'24 hours before'],[2,'2 hours before']].map(([hours,label])=>`<label class="check-label"><input type="checkbox" name="hours" value="${hours}" ${checked(data.settings.hours.includes(hours))}> ${label}</label>`).join('')}`)}
  ${operationButton('Process reminders and waitlists now','reminders-run')}
  <h3 class="operation-subtitle">Recent deliveries</h3>${opsTable('Reminder history',['Member','Shoot','Reminder','Sent'],rows,'No reminders sent yet.')}
 </section>`;
}
function analyticsPanel(data){
 const events=data.events??[],sum=key=>events.reduce((total,event)=>total+Number(event[key]??0),0);
 const active=(data.members??[]).filter(member=>member.status==='approved').reduce((total,member)=>total+member.count,0);
 const costed=events.filter(row=>row.profit!=null);
 const profit=costed.reduce((total,row)=>total+row.profit,0);
 const stats=[['Recorded profit',costed.length?formatPrice(profit):'—'],['Approved creatives',active],['Confirmed bookings',sum('modelCount')+sum('photographerCount')],['Live net revenue',formatPrice(sum('gross')-sum('refunds'))],['Checked in',sum('checkins')]];
 const rows=events.map(event=>`<tr><td><a class="member-admin-link" href="/shoots/${encodeURIComponent(event.id)}">${esc(event.title)}</a></td><td>${event.modelCount}</td><td>${event.photographerCount}</td><td>${event.checkins}</td><td>${event.waitlist}</td>
  <td>${formatPrice(event.gross)}</td><td>${formatPrice(event.refunds)}</td><td>${formatPrice(event.testGross)}</td>
  <td>${operationForm('expense',`<input type="number" aria-label="Event expenses in USD" min="0" step=".01" name="amount" value="${event.expense===null?'':(event.expense/100).toFixed(2)}" required>`,'Save',`data-event-id="${esc(event.id)}"`)}</td>
  <td>${event.expense===null?'—':formatPrice(event.profit)}</td><td>${event.margin==null?'—':event.margin.toFixed(1)+'%'}</td></tr>`);
 return `<section class="work-panel"><h2>Admin analytics</h2><div class="stat-grid operation-stats">${stats.map(([label,value])=>`<div><span>${label}</span><strong>${esc(value)}</strong></div>`).join('')}</div>
  <p class="panel-intro">Live payments and refunds are shown separately from Stripe test payments. Profit subtracts refunds and recorded expenses from live revenue. Include provider fees in expenses. Only shoots with saved expenses count toward recorded profit.</p>
  ${opsTable('Event analytics',['Shoot','Models','Photographers','Check-ins','Waitlist','Live gross','Refunds','Test gross','Expenses ($)','Profit','Margin'],rows)}
 </section>`;
}
function inactiveAdminPanel(data){
 const rows=(data.members??[]).map(member=>`<tr><td><a href="#admin/members/${encodeURIComponent(member.id)}">${esc(member.name)}</a></td><td>${roleLabel(member.role)}</td><td>${operationTime(member.activity_at)}</td>
  <td>${member.paused_at?opsStatus('paused'):member.warned_at?opsStatus('warned'):opsStatus('eligible')}</td>
  <td>${operationTime(member.warned_at)}</td><td>${operationTime(member.delete_after)}</td><td><div class="ledger-actions">
  ${operationButton(member.paused_at?'Resume':'Pause',member.paused_at?'inactive-resume':'inactive-pause',`data-member-id="${esc(member.id)}"`)}
  ${member.warned_at?operationForm('inactive-extend','<input type="number" min="1" max="365" name="days" value="30" aria-label="Extend deadline by days" required>','Extend days',`data-member-id="${esc(member.id)}"`):''}</div></td></tr>`);
 return `<section class="work-panel"><h2>Inactive account management</h2><p class="panel-intro">After 18 months without signing in, members receive a 90-day warning. Pause an account to prevent automatic deletion, extend a warned account’s deadline, or resume the process with a new warning.</p>
  ${opsTable('Inactive members',['Member','Role','Last activity','Status','Warning sent','Deletion deadline','Actions'],rows,'No inactive accounts awaiting action.')}
 </section>`;
}
function backupAdminPanel(data){
 const files=data.backups??[];
 return `<section class="work-panel"><h2>Automated backups</h2><p class="panel-intro">Daily backup archives include a database export and uploaded media. They are stored privately on the hosting server and can be downloaded by Super Admin.</p>
  ${operationForm('backup-settings',`<label class="check-label"><input type="checkbox" name="enabled" ${checked(data.settings.enabled)}> Enable daily backups</label>`+
   field('Number of backups to keep','retention',data.settings.retention,'number','min="1" max="30" required'))}
  ${operationButton(data.running?'Backup running…':'Create backup now','backup-now',data.running?'disabled':'')}
  ${data.lastError?`<p class="error-copy">${esc(data.lastError)}</p>`:''}
  <h3 class="operation-subtitle">Backup archives</h3>${opsTable('Available backups',['Created','Size','Download'],files.map(file=>`<tr><td>${operationTime(file.created)}</td><td>${(file.size/1024/1024).toFixed(2)} MB</td><td><a href="/api/admin/operations/backups/${encodeURIComponent(file.name)}" download>Download ↗</a></td></tr>`),'No successful backups yet.')}
 </section>`;
}
async function adminOperationsPage(section='check-in',eventId,bookingId){
 section=operationTabs.some(([key])=>key===section)?section:'check-in';
 if(['schedule','reliability','referrals','campaigns','tests'].includes(section))return studioPanel(section,eventId);
 const query=new URLSearchParams({section,...(eventId&&eventId!=='-'?{event:eventId}:{}),...(bookingId?{booking:bookingId}:{})});
 const data=await api('/api/admin/operations?'+query);
 const panels={'check-in':checkInPanel,waitlists:waitlistPanel,releases:releaseAdminPanel,reminders:reminderAdminPanel,analytics:analyticsPanel,inactive:inactiveAdminPanel,backups:backupAdminPanel};
 return adminOperationNav(section,data.event?.id)+panels[section](data);
}
function memberWaitlistPanel(entries){
 return `<section class="work-panel"><h2>My waitlists</h2>${opsTable('Shoot waitlists',['Shoot','Date','Status','Offer deadline','Actions'],entries.map(entry=>`<tr><td><a href="/shoots/${encodeURIComponent(entry.event.id)}">${esc(entry.event.title)}</a></td><td>${ledgerDate(entry.event.startsAt)}</td><td>${opsStatus(entry.status)}</td><td>${operationTime(entry.offer_until)}</td>
  <td><div class="ledger-actions">${entry.status==='offered'?'<a href="/shoots/'+encodeURIComponent(entry.event.id)+'">Claim spot ↗</a>':''}${['waiting','offered'].includes(entry.status)?operationButton('Leave','leave-waitlist',`data-event-id="${esc(entry.event.id)}"`):''}</div></td></tr>`),'No waitlist entries. Join from a fully booked shoot.')}</section>`;
}
function memberReleasePanel(requests){
 const rows=requests.filter(request=>request.release||request.releaseCopies?.length).map(request=>{
  const release=request.release;
  return `<tr><td>${esc(request.event.title)}</td><td>${ledgerDate(request.event.startsAt)}</td><td>${opsStatus(!release||release.signed?'signed':release.canSign?'pending':'closed')}</td><td>
   ${release?`<a href="#invoice/${encodeURIComponent(request.id)}">${release.signed?'View signed release':release.canSign?'Sign release ↗':'View release'}</a>`:''}
   ${releaseCopyLinks(request.releaseCopies??[])}</td></tr>`;
 });
 return `<section class="work-panel"><h2>My release forms</h2>${opsTable('Release forms',['Shoot','Date','Status','Action'],rows,'No release forms required for your confirmed shoots.')}</section>`;
}
function bookingOperations(request){
 const release=request.release,copies=request.releaseCopies??[];
 return `${request.checkedInAt?`<p class="notice">Checked in · ${operationTime(request.checkedInAt)}</p>`:''}
  ${['apple','google'].filter(provider=>request.wallets?.[provider]).map(provider=>`<a class="quiet-button" href="/api/creative/pass/${provider}/${encodeURIComponent(request.id)}">Add to ${provider==='apple'?'Apple':'Google'} Wallet</a>`).join('')}
  ${request.checkinQr?'<a class="quiet-button" href="/#dashboard/collaborations">Personal schedule & passes ↗</a>':''}
  ${request.checkinQr&&!request.invoiceQr?`<figure class="transaction-qr"><img src="${esc(request.checkinQr)}" alt="Check-in QR code" width="132" height="132"><figcaption>Show this QR at check-in.</figcaption></figure>`:''}
  ${release?`<section class="booking-release"><h3>${esc(release.title)}</h3>
   ${release.signed?`<p class="status status-approved">Signed · ${operationTime(release.signed_at)}</p><p>Signed by ${esc(release.signer)}</p>`:''}
   ${release.body?`<div class="release-text">${esc(release.body)}</div>`:''}
   ${!release.signed&&release.canSign&&release.body?operationForm('sign-release',field('Full legal name','signer','','text','required maxlength="160"')+
    '<label class="check-label"><input type="checkbox" name="consent" required> I have read and agree to the release. Typing my name constitutes my electronic signature.</label>',
    'Sign release',`data-request-id="${esc(request.id)}" data-version="${release.version}" data-source="${esc(release.source||'event')}"`):!release.signed&&!release.canSign?'<p class="help-copy">Release signing is closed for this shoot.</p>':''}
  </section>`:''}
  ${copies.length?`<section class="booking-release"><h3>Signed release copies</h3>${releaseCopyLinks(copies)}</section>`:''}`;
}
function waitlistAction(shoot){
 const entry=shoot.waitlist;
 if(entry?.status==='offered')return `<p class="notice">Your spot is reserved until ${operationTime(entry.offer_until)}. Complete your booking to claim it.</p>`;
 if(entry?.status==='waiting')return `<p class="notice">You are on the ${roleLabel(entry.role).toLowerCase()} waitlist.</p>${operationButton('Leave waitlist','leave-waitlist',`data-event-id="${esc(shoot.id)}"`)}`;
 return operationButton('Join '+roleLabel(currentUser.role).toLowerCase()+' waitlist','join-waitlist',`data-event-id="${esc(shoot.id)}"`);
}
async function completeOperation(action,fields,element){
 if(action==='scan'){
  const value=String(fields.booking??'').trim();
  const match=value.match(/#invoice\/([a-zA-Z0-9_-]{1,100})$/)||value.match(/^([a-zA-Z0-9_-]{1,100})$/);
  if(!match)throw new Error('Paste an invoice QR link or a valid booking reference.');
  location.hash='admin/operations/check-in/-/'+encodeURIComponent(match[1]);return;
 }
 if(action==='join-waitlist'||action==='leave-waitlist'){
  await api('/api/operations/waitlists',action==='join-waitlist'?'POST':'DELETE',{eventId:fields.eventId});
  await loadPublic();
  if(location.hash.startsWith('#dashboard'))await renderAccountPage(location.hash.slice(1));else render();
  notify(action==='join-waitlist'?'You joined the waitlist.':'You left the waitlist.');
  return;
 }
 if(action==='sign-release'){
  const result=await api('/api/operations/release/'+encodeURIComponent(fields.requestId),'POST',{signer:fields.signer,consent:fields.consent,version:Number(fields.version),source:fields.source});
  if($('#request-status-dialog')?.open)await showRequestStatus(fields.requestId);
  else await renderAccountPage(location.hash.slice(1));
  notify(result.emailSent?'Release signed. A PDF copy was emailed to you.':result.emailConfigured?'Release signed. Download your PDF now. Email delivery will retry.':'Release signed. Your PDF is ready to download.');return;
 }
 await api('/api/admin/operations','POST',{action,...fields});
 await renderAccountPage(location.hash.slice(1));
 notify(action==='backup-now'?'Backup created.':'Changes saved.');
}
document.addEventListener('submit',event=>{
 const form=event.target;
 if(!form.matches('[data-operation-form]'))return;
 event.preventDefault();
 const data=new FormData(form),fields={...form.dataset,...Object.fromEntries(data)};
 delete fields.operationForm;
 fields.enabled=data.has('enabled');
 fields.consent=data.has('consent');
 if(form.dataset.operationForm==='reminders-settings')fields.hours=data.getAll('hours').map(Number);
 if(form.dataset.operationForm==='expense')fields.amountCents=Math.round(Number(fields.amount)*100);
 busyForm(form,()=>completeOperation(form.dataset.operationForm,fields,form));
});
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-operation-action]');
 if(!button)return;
 const {operationAction:action,...fields}=button.dataset;
 accountAction(button,()=>completeOperation(action,fields,button));
});
document.addEventListener('change',event=>{
 if(event.target.matches('[data-operation-event]'))location.hash=operationPath(event.target.dataset.operationEvent,event.target.value);
});

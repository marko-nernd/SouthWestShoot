let displayedSessions=[];
const creativeUrl='/api/creative/workspace';
const studioUrl='/api/admin/studio/';
function studioButton(label,action,values={},member=false){
 const attrs=Object.entries(values).map(([key,value])=>'data-'+key+'="'+esc(String(value))+'"').join(' ');
 return `<button type="button" class="quiet-button" data-${member?'creative':'studio'}="${esc(action)}" ${attrs}>${esc(label)}</button>`;
}
const creativeButton=(label,action,values)=>studioButton(label,action,values,true);
const studioOptions=rows=>rows.map(row=>`<option value="${esc(row.id)}">${esc(row.name||row.title)} ${esc(row.role||'')}</option>`).join('');
const studioBlock=(title,body)=>`<section class="work-panel studio-panel"><h2>${esc(title)}</h2>${body}</section>`;
const studioPost=(section,data)=>api(studioUrl+section,'POST',data);
function slotTime(slot,zone){
 const fmt=new Intl.DateTimeFormat('en-US',{timeZone:zone||'America/Phoenix',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
 return `<strong>${esc(fmt.formatRange(new Date(slot.starts_at),new Date(slot.ends_at)))}</strong> · ${esc(slot.location)}<br>${esc(slot.note)}`;
}
function creativePanel(data){
 const profile=person=>`<a class="text-button" href="${esc(person.url)}">${esc(person.name)} ↗</a>`;
 const invite=(person,event)=>{
  const act=(label,state)=>creativeButton(label,'pair',{'event-id':event.eventId,'member-id':person.id,state});
  if(!person.state||person.state==='cancelled'&&!person.incoming)return act('Request collaboration','requested');
  if(person.state==='requested')return person.incoming?act('Accept','accepted')+act('Decline','declined'):'Sent '+act('Withdraw','cancelled');
  if(person.state==='accepted')return 'Confirmed '+act('Cancel','cancelled');
  return esc(person.state);
 };
 const shoots=data.shoots.map(event=>{
  const passes=['apple','google'].filter(provider=>data.wallets[provider]).map(provider=>
   `<a class="quiet-button" href="/api/creative/pass/${provider}/${esc(event.requestId)}">Add to ${provider==='apple'?'Apple':'Google'} Wallet</a>`).join('');
  return studioBlock(event.title,`<p>${esc(event.location)} · ${esc(event.zone)} · ${ledgerDate(event.startsAt)}</p>
   <div class="studio-row"><a class="quiet-button" href="#invoice/${esc(event.requestId)}">Booking & QR code</a>${passes}</div>
   <h3>My schedule</h3>${event.slots.map(slot=>`<p>${slotTime(slot,event.zone)}</p>`).join('')||'<p>No individual times assigned yet.</p>'}
   <h3>Collaborators</h3>${event.people.map(person=>`<div class="studio-row">${profile(person)} ${invite(person,event)}</div>`).join('')||'<p>No matching public profiles yet.</p>'}`);
 }).join('');
 return (shoots||studioBlock('Collaborations','<p>Book a shoot to connect with confirmed models or photographers and see your personal schedule.</p><a class="text-button" href="#shoots">Browse shoots ↗</a>'))+
 studioBlock('Favorites',data.favorites.map(person=>`<div class="studio-row">${profile(person)} ${creativeButton('Remove','favorite',{'member-id':person.id,enabled:false})}</div>`).join('')||'<p>Open a creative’s profile to save it here.</p>')+
 studioBlock('Collaboration history',data.history.map(e=>`<p>${esc(e.title)} · ${ledgerDate(e.startsAt)}<br>${e.partners.map(profile).join(' · ')||'Checked in'}</p>`).join('')||'<p>After a shoot, confirmed collaborations appear here when both people check in.</p>')+
 studioBlock('Invite a creative',`<p>Earn one referral credit when a new member signs up through your link and checks in for the first time.</p>
 ${field('Your invitation link','invitation',location.origin+'/?ref='+data.code+'#signup','text','readonly')}
 ${data.referrals.map(r=>`<p>${esc(r.status)} ${esc(r.reward||'')}</p>`).join('')}`)+
 studioBlock('Shoot promotions',`<p>${data.marketing?'You receive promotional emails.':'You are opted out of promotional emails.'}</p>${creativeButton(data.marketing?'Unsubscribe':'Email me shoot offers','marketing',{enabled:!data.marketing})}`);
}
function schedulePanel(data){
 const {event,attendees,slots,complete,open}=data;
 if(!event)return '<p>Create a shoot to start scheduling.</p>';
 const act=(label,action,attrs)=>studioButton(label,action,{'event-id':event.id,...attrs});
 const roster=attendees.map(row=>`<tr><td>${esc(row.name)}</td><td>${esc(row.role)}</td><td>${row.checkedAt?'Checked in':row.noShow?'No-show':'Unmarked'}</td>
  <td>${complete&&!row.checkedAt?act(row.noShow?'Clear':'Mark no-show',row.noShow?'clear':'missed',{'request-id':row.id}):''}</td></tr>`);
 displayedSessions=slots;
 const sessions=slots.map(slot=>`<tr><td>${esc(slot.name)}</td><td>${slotTime(slot,event.timeZone)}</td><td>${open?act('Edit','edit-slot',{'slot-id':slot.id})+act('Remove','remove-slot',{'slot-id':slot.id}):''}</td></tr>`);
 return operationEventPicker('schedule',data)+`<p>${esc(event.timeZone||'America/Phoenix')} · ${esc(event.schedule?.map(d=>d.date+' '+d.startTime+'–'+d.endTime).join(' / ')||operationTime(event.startsAt))}</p>`+
 (open&&attendees.length?`<form class="platform-form" data-studio-form="slot" data-zone="${esc(event.timeZone||'America/Phoenix')}"><input type="hidden" name="slotId"><input type="hidden" name="eventId" value="${esc(event.id)}">
 <div class="form-grid"><label>Attendee<select name="requestId">${studioOptions(attendees)}</select></label>
 ${field('Date','date',event.schedule?.[0]?.date||'','date','required')}${field('Start','start','','time','required')}${field('End','end','','time','required')}
 ${field('Meeting point','location',event.location,'text','maxlength="200" required')}${field('Instructions','note','','text','maxlength="400"')}</div>
 ${formMessage}<button class="button" type="submit">Assign & notify</button><button class="quiet-button" data-studio="cancel-edit" data-cancel-edit type="button" hidden>Cancel edit</button></form>`:'')+
 opsTable('Sessions',['Member','Local session',''],sessions,'No sessions assigned.')+opsTable('Attendance',['Member','Role','Attendance',''],roster);
}
function campaignPanel(data){
 return `<p class="panel-intro">Only members who opt in receive promotions. Filters apply together. ${data.configured?'':'Configure email and CAMPAIGN_POSTAL_ADDRESS to enable delivery.'}</p>
 <form class="platform-form" data-studio-form="campaign">
 <div class="form-grid"><label>Audience<select name="role"><option value="all">All creatives</option><option value="model">Models</option><option value="photographer">Photographers</option></select></label>
 ${field('Location contains','location')}<label>Checked in at<select name="past"><option value="">Any attendance history</option>${studioOptions(data.events)}</select></label></div>
 ${field('Subject','subject','','text','maxlength="180" required')}<label>Message<textarea name="message" rows="6" maxlength="4000" required></textarea></label>
 ${formMessage}<div class="studio-row"><button type="submit" class="button">Preview audience</button>
 <button type="submit" class="quiet-button" value="preview-mail" ${data.configured?'':'disabled'}>Email preview to me</button></div><div data-preview-send></div></form>`+
 opsTable('Campaign history',['Date','Subject','Status','Recipients'],data.history.map(h=>`<tr><td>${operationTime(h.created)}</td><td>${esc(h.subject)}</td><td>${esc(h.state)}</td><td>${h.count}</td></tr>`));
}
async function studioPanel(section,eventId){
 const data=await api(studioUrl+section+(eventId?'?event='+encodeURIComponent(eventId):''));
 const shell=(title,body)=>adminOperationNav(section,data.event?.id)+studioBlock(title,body);
 if(section==='schedule')return shell('Individual schedules',schedulePanel(data));
 if(section==='reliability')return shell('Attendance & verification',
 '<p>Staff only. Attendance percentage counts check-ins divided by check-ins, recorded no-shows and cancellations for completed shoots. Unmarked bookings are excluded. Award a badge after reviewing the member.</p>'+
 opsTable('Reliability',['Creative','Role','Attended','Cancelled','Missed','Attendance','Public badge'],data.members.map(m=>`<tr><td>${esc(m.name)}</td><td>${esc(m.role)}</td><td>${m.attended}</td><td>${m.cancelled}</td><td>${m.missed}</td><td>${m.score==null?'—':m.score+'%'}</td><td>${studioButton(m.verified_at?'Remove verification':'Verify','badge',{'member-id':m.id,enabled:!m.verified_at})}</td></tr>`)));
 if(section==='referrals')return shell('Referral credits','<p>One credit per referred member after their first check-in. Record the reward after you provide it.</p>'+
 opsTable('Rewards',['Invited by','New member','Status','Reward'],data.rows.map(r=>`<tr><td>${esc(r.referrerName||'Former member')}</td><td>${esc(r.name)}</td><td>${esc(r.status)}</td><td>${r.status==='earned'?studioButton('Record reward','redeem',{'member-id':r.invitee}):esc(r.reward||'—')}</td></tr>`)));
 if(section==='campaigns')return shell('Promotional emails',campaignPanel(data));
 const status=value=>value?'Configured':'Setup required';
 return shell('Test center',`<p>Apple Wallet · ${status(data.wallets.apple)} &nbsp; Google Wallet · ${status(data.wallets.google)}</p>
 <p>SMTP · ${status(data.email)} &nbsp; Stripe · ${status(data.stripe)}</p>
 <div class="studio-row">${studioButton('Check Stripe connection','stripe')} ${studioButton('Email my account','email')}
 <a class="quiet-button" href="/api/admin/studio/sample-pdf" download>Download sample release PDF</a></div>
 <label>Notification recipient<select id="studio-recipient"><option value="">Choose a member</option>${studioOptions(data.recipients)}</select></label>
 ${studioButton('Send test notification','notification')}<p role="status" id="studio-result"></p>`);
}
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-creative],[data-studio]');
 if(!button)return;
 event.preventDefault();
 accountAction(button,async()=>{
  const {studio,creative,enabled,...values}=button.dataset;
  const input={...values,enabled:enabled==='true',action:studio||creative};
  if(studio==='edit-slot'){
   const slot=displayedSessions.find(row=>row.id===input.slotId);
   const form=document.querySelector('[data-studio-form="slot"]');
   const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:form.dataset.zone,dateStyle:'short',timeStyle:'short',hourCycle:'h23'});
   const [date,start]=fmt.format(new Date(slot.starts_at)).split(' ');
   const end=fmt.format(new Date(slot.ends_at)).split(' ')[1];
   const fields={slotId:slot.id,requestId:slot.request_id,date,start,end,location:slot.location,note:slot.note};
   for(const [key,value] of Object.entries(fields))form.elements.namedItem(key).value=value;
   form.elements.namedItem('requestId').disabled=true;
   form.querySelector('button[type=submit]').textContent='Update & notify';
   form.querySelector('[data-cancel-edit]').hidden=false;
   form.elements.namedItem('date').focus();
   return;
  }
  if(studio==='cancel-edit'){
   await renderAccountPage(location.hash.slice(1));return;
  }
  if(creative==='unsubscribe'){
   await api('/api/creative/unsubscribe','POST',{code:input.code});
   button.parentElement.textContent='You have unsubscribed from promotional emails.';return;
  }
  if(creative){
   await api(creativeUrl,'POST',input);
   if(creative==='favorite'&&!location.hash.startsWith('#dashboard')){
    button.dataset.enabled=String(!input.enabled);
    button.textContent=input.enabled?'Remove favorite':'Save favorite';
    notify(input.enabled?'Profile saved to favorites.':'Favorite removed.');
    return;
   }
  }
  else if(studio==='duplicate'){
   if(!confirm('Copy this shoot and its scheduled dates into an unpublished draft?'))return;
   const {event:copy}=await studioPost('duplicate',input);
   await renderAccountPage(location.hash.slice(1));
   document.querySelector('[data-edit-event="'+CSS.escape(copy.id)+'"]')?.click();
   notify('Draft created. Review dates before publishing.');return;
  }else{
   const section=location.hash.split('/')[2];
   if(section==='tests'){
    if(studio==='notification'){
     const select=document.getElementById('studio-recipient');
     if(!select.value||!confirm('Send a test notification to '+select.selectedOptions[0].textContent+'?'))return;
     input.memberId=select.value;input.confirm=true;
    }
    const result=await studioPost(section,input);
    document.getElementById('studio-result').textContent=studio==='stripe'?'Stripe · '+result.status:result.ok?'Test sent.':'Test failed. Check email configuration.';
    return;
   }
   if(studio==='redeem'){
    input.reward=prompt('Describe the reward already given to the referring member.');
    if(!input.reward?.trim())return;
   }
   if(['remove-slot','missed'].includes(studio)&&!confirm('Confirm this schedule or attendance change?'))return;
   await studioPost(section,input);
  }
  await renderAccountPage(location.hash.slice(1));
  notify('Changes saved.');
 });
});
document.addEventListener('input',event=>{
 const form=event.target.closest('[data-studio-form="campaign"]');
 if(form)form.querySelector('[data-preview-send]').replaceChildren();
});
document.addEventListener('submit',event=>{
 const form=event.target.closest('[data-studio-form]');
 if(!form)return;
 event.preventDefault();
 const input=Object.fromEntries(new FormData(form)),button=event.submitter;
 accountAction(button||form.querySelector('button'),async()=>{
  if(form.dataset.studioForm==='slot'){
   await studioPost('schedule',{...input,requestId:form.elements.namedItem('requestId').value,action:'slot'});
   await renderAccountPage(location.hash.slice(1));notify('Session assigned.');return;
  }
  const action=button?.value||'preview',preview=form.querySelector('[data-preview-send]');
  const message=form.querySelector('.form-message');
  if(action==='send'&&!confirm('Send this campaign to '+button.dataset.total+' opted-in members?'))return;
  const result=await studioPost('campaigns',{...input,action,confirm:action==='send',fingerprint:button?.dataset.fingerprint});
  if(action==='send'){
   await renderAccountPage(location.hash.slice(1));notify(result.queued+' emails queued.');return;
  }
  if(action==='preview-mail'){message.textContent=result.ok?'Preview sent to your email.':'Check email settings.';return;}
  message.textContent=result.total+' matching subscribers';
  preview.innerHTML=result.total&&form.querySelector('[value="preview-mail"]:enabled')?`<button class="button" type="submit" value="send" data-total="${result.total}" data-fingerprint="${esc(result.fingerprint)}">Confirm and send to ${result.total}</button>`:'';
 });
});

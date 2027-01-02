import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext as runScript} from 'node:vm';
import {brandText} from '../lib/branding.mjs';
import {modelAttributes} from '../lib/model-attributes.mjs';
const iconSource=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split('\n')[0];
const uiIcon=runScript(iconSource+'\nuiIcon');
const runInNewContext=(source,context)=>{
 context.brandText??=brandText;
 context.uiIcon??=uiIcon;
 context.modelAttributes??=modelAttributes;
 context.siteTitle??=()=> 'Southwest Shoot';
 return runScript(source,context);
};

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

test('password reset displays live strength feedback without rejecting a valid short password', async ()=>{
 const listeners=new Map(),main={innerHTML:''};
 const context={
  main,location:{hash:'#reset/example'},escapeHTML:String,
  document:{addEventListener(event,handler){listeners.set(event,handler);}}
 };
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const strength=runInNewContext(source+'\npasswordStrength',context);
 await runInNewContext('renderAccountPage("reset/example")',context);
 assert.match(main.innerHTML,/<meter min="0" max="4"/);
 assert.match(main.innerHTML,/aria-describedby="reset-strength-label reset-strength-hint"/);
 assert.match(main.innerHTML,/minlength="8"/);
 assert.equal(strength(''),0);
 assert.equal(strength('12345678'),1);
 assert.equal(strength('QuietTrail45'),3);
 const label={},attributes={};
 const progress={setAttribute(name,value){attributes[name]=value;}};
 const meter={dataset:{passwordStrength:'0'}};
 context.$=selector=>selector==='[data-password-strength]'?meter:selector==='meter'?progress:label;
 listeners.get('input')({target:{value:'Copper!Desert-Orbit47',matches:selector=>selector.includes('reset')}});
 assert.equal(progress.value,4);
 assert.equal(attributes['aria-valuetext'],'Very strong');
 assert.equal(label.textContent,'Very strong');
});

test('profile cropping bounds output, compresses the selected crop, and falls back to JPEG', async ()=>{
 const draws=[],encodes=[];
 const canvas={width:0,height:0,getContext:()=>({
  fillRect(){draws.push(['background']);},
  drawImage(_image,...rect){draws.push(rect);}
 }),toBlob(callback,type,quality){
  encodes.push({type,quality,width:this.width,height:this.height});
  const blob=type==='image/webp'?{type:'image/png',size:600000}:{type,size:quality>.8?600000:110000};
  callback(blob);
 }};
 const script=readFileSync(new URL('../public/image-editor.js',import.meta.url),'utf8');
 const ctx={document:{createElement:()=>canvas}};
 const {cropBounds,compressProfileCrop}=runInNewContext(script+'\n({cropBounds,compressProfileCrop})',ctx);
 const image={width:4000,height:3000};
 const square=cropBounds(image.width,image.height,1,2,1,0);
 assert.deepEqual([...Object.values(square)],[2500,0,1500,1500]);
 const cropped=await compressProfileCrop(image,square,true);
 assert.equal(cropped.type,'image/jpeg');
 assert.ok(cropped.size<=250*1024);
 assert.deepEqual(encodes.map(encode=>[encode.type,encode.width,encode.height]),[
  ['image/webp',512,512],['image/jpeg',512,512],['image/jpeg',512,512]
 ]);
 assert.deepEqual(draws[0],[2500,0,1500,1500,0,0,512,512]);
 assert.deepEqual(draws[1],['background']);
 const original=cropBounds(image.width,image.height,image.width/image.height,1,.5,.5);
 await compressProfileCrop(image,original,false);
 assert.deepEqual(draws.at(-1),[0,0,4000,3000,0,0,1600,1200]);
});

test('members can open Payments and see transaction details and the invoice QR',async()=>{
 const request={
  id:'booking-fixture',status:'approved',invoiceQr:'/api/my-requests/booking-fixture/qr',
  event:{title:'Desert shoot',category:'Outside',location:'Phoenix, AZ'},
  payment:{amount_cents:100,status:'paid',refunded_cents:0,live_mode:0,created:'2026-12-11T16:00:00Z',updated:'2026-12-11T16:03:00Z'}
 };
 const main={innerHTML:''};
 const context={
  main,location:{hash:'#dashboard/payments'},member:{role:'model',name:'Fixture',status:'approved'},
  escapeHTML:String,formatPrice:cents=>'$'+(cents/100).toFixed(2),eventScheduleMarkup:()=>'<time>March 13, 10 AM AZ</time>',
  document:{addEventListener(){}},
  fetch:async path=>{assert.equal(path,'/api/my-requests');return {ok:true,json:async()=>({requests:[request]})};}
 };
 const script=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 await runInNewContext(script+'\ncurrentUser=member;renderAccountPage("dashboard/payments")',context);
 assert.match(main.innerHTML,/href="#dashboard\/payments" aria-current="page"/);
 assert.match(main.innerHTML,/Desert shoot/);
 assert.match(main.innerHTML,/<table class="admin-payment-table">/);
 assert.match(main.innerHTML,/\$1\.00/);
 assert.match(main.innerHTML,/View QR/);
 assert.match(main.innerHTML,/Stripe test/);
 assert.match(main.innerHTML,/src="\/api\/my-requests\/booking-fixture\/qr"/);
 assert.match(main.innerHTML,/href="#invoice\/booking-fixture"/);
});

test('the themed payment form validates, retries errors, and opens the invoice after confirmation',async()=>{
 const calls=[];
 const elements={
  '[data-stripe-checkout]':{isConnected:true},
  '[data-checkout-status]':{textContent:'Loading secure payment…'},
  '[data-payment-form]':{addEventListener(event,handler){assert.equal(event,'submit');submit=handler;}},
  '[data-payment-submit]':{disabled:true},
  '[data-payment-total]':{}
 };
 const checkout=elements['[data-stripe-checkout]'];
 const status=elements['[data-checkout-status]'];
 const button=elements['[data-payment-submit]'];
 let submit,change,canConfirm=false,declined=true,clientSecret;
 const getSession=()=>({canConfirm,total:{total:{amount:'$52.50'}}});
 const context={
  $:selector=>elements[selector],
  location:{hash:'#checkout/booking-fixture'},
  escapeHTML:String,
  document:{addEventListener(){}},
  fetch:async(path,options)=>{
   assert.equal(path,'/api/billing/checkout');
   assert.deepEqual(JSON.parse(options.body),{requestId:'booking-fixture'});
   return {ok:true,json:async()=>({publishableKey:'pk_test_fixture',clientSecret:'cs_test_fixture_secret'})};
  },
  window:{Stripe(key){
   assert.equal(key,'pk_test_fixture');
   return {initCheckoutElementsSdk(options){
    clientSecret=options.clientSecret;
    assert.equal(options.elementsOptions.appearance.variables.colorPrimary,'#f67b25');
    return {
     loadActions:async()=>({type:'success',actions:{getSession,async confirm(options){
      assert.equal(options.redirect,'if_required');
      assert.equal(button.disabled,true);
      calls.push('confirmed');
      return declined?{type:'error',error:{message:'Card declined'}}:{type:'success'};
     }}}),
     on(event,handler){assert.equal(event,'change');change=handler;},
     createPaymentElement:()=>({mount(target){assert.equal(target,checkout);calls.push('mounted');},destroy(){calls.push('destroyed');}})
    };
   }};
  }}
 };
 const script=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 await runInNewContext(script+'\nmountBookingCheckout("booking-fixture","checkout/booking-fixture")',context);
 assert.equal(await clientSecret,'cs_test_fixture_secret');
 assert.deepEqual(calls,['mounted']);
 assert.equal(status.textContent,'');
 assert.equal(button.disabled,true);
 assert.equal(button.textContent,'Pay $52.50');
 assert.equal(elements['[data-payment-total]'].textContent,'$52.50');
 canConfirm=true;
 change(getSession());
 assert.equal(button.disabled,false);
 await submit({preventDefault(){}});
 assert.equal(status.textContent,'Card declined');
 assert.equal(button.disabled,false);
 declined=false;
 await submit({preventDefault(){}});
 assert.equal(context.location.hash,'invoice/booking-fixture');
 runInNewContext('stopStripeCheckout()',context);
 assert.deepEqual(calls,['mounted','confirmed','confirmed','destroyed']);
});

test('Admin Payments renders one compact row with the member and Stripe links',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const html=runInNewContext(source+'\nadminPayments(data)',{
  document:{addEventListener(){}},escapeHTML:String,formatPrice:cents=>'$'+(cents/100).toFixed(2),
  data:{configured:false,transactions:[{
   amount_cents:5375,refunded_cents:0,live_mode:0,status:'paid',created:'2026-12-12T18:00:00Z',
   eventTitle:'Sandbox shoot',user_role:'model',user_id:'test-model',name:'Test Model',payment_intent:'pi_test_fixture'
  }]}
 });
 assert.match(html,/<th scope="col">Date<\/th><th scope="col">Event<\/th><th scope="col">User<\/th><th scope="col">Status<\/th>/);
 assert.match(html,/<tbody><tr>/);
 assert.match(html,/href="#admin\/members\/test-model">Test Model<\/a>/);
 assert.match(html,/Paid · \$53\.75 · Test/);
 assert.match(html,/dashboard\.stripe\.com\/test\/payments\/pi_test_fixture/);
});

test('admin payment actions show the exact refund and require confirmation in a popup',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={
  document:{addEventListener(){}},escapeHTML:String,formatPrice:cents=>'$'+(cents/100).toFixed(2),
  paid:{request_id:'test',attempt:2,eventTitle:'Photo shoot',name:'Model',amount_cents:5375,refunded_cents:100,live_mode:0,status:'paid',payment_intent:'pi_test'}
 };
 const result=runInNewContext(source+'\n[adminPaymentActions(paid,0),paymentActionDialog(paid,"refund"),adminPaymentActions({...paid,refunded_cents:paid.amount_cents},0)]',context);
 assert.match(result[0],/<option value="refund">Refund payment<\/option>/);
 assert.doesNotMatch(result[0],/<option value="cancel">/);
 assert.match(result[1],/Refund <strong>\$52\.75<\/strong>/);
 assert.match(result[1],/Go back/);
 assert.match(result[1],/Confirm refund/);
 assert.match(result[2],/class="refunded-action" disabled/);
 assert.match(result[2],/<option value="">Refunded<\/option>/);
});

test('member shoot requests separate upcoming and past shoots with private rating completion status',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const event=(title,startsAt)=>({title,status:'published',startsAt});
 const request={id:'held-model',automatic:true,status:'pending',paymentsEnabled:true,admissionCents:5000,
  event:event('Desert shoot','2099-03-13T17:00:00Z'),payment:{status:'pending',amount_cents:5375,refunded_cents:0}};
 const paid={status:'paid',amount_cents:5375,refunded_cents:0};
 const past=(id,title,startsAt,ratings)=>({...request,id,isPastShoot:true,canWithdraw:false,status:'approved',event:event(title,startsAt),payment:paid,...ratings});
 const requests=[
  past('past-paid','Old rated shoot','2020-01-01T17:00:00Z',{ratingSubmitted:true,peerRatingsPending:0}),
  request,
  {...request,id:'future-free',canWithdraw:true,payment:null,admissionCents:0,status:'approved',event:event('First upcoming shoot','2099-01-02T17:00:00Z')},
  past('past-pending','Pending attendee ratings','2021-01-01T17:00:00Z',{ratingSubmitted:true,peerRatingsPending:1,ratingDueOn:'2021-04-01',ratingDaysRemaining:14}),
  past('past-expired','Expired shoot','2020-03-01T17:00:00Z',{ratingSubmitted:false,peerRatingsPending:0,ratingExpired:true}),
  past('past-next-day','Just completed shoot','2022-01-01T17:00:00Z',{ratingOpensNextDay:true}),
  {...past('past-unavailable','Unpaid past shoot','2020-02-01T17:00:00Z',{}),payment:null,status:'declined'}
 ];
 const {upcoming,pending,history,empty,filtered,allDone}=runInNewContext(source+`
  ({upcoming:requestRows(requests),pending:requestRows(requests,'pending'),history:requestRows(requests,'past'),
    empty:requestRows([])+requestRows([],'past'),filtered:requestRows(requests,'ratings'),allDone:requestRows([],'ratings')})`,{
  document:{addEventListener(){}},escapeHTML:String,formatPrice:cents=>'$'+(cents/100).toFixed(2),requests
 });
 assert.match(upcoming,/<h2>Upcoming shoots<\/h2>/);
 assert.match(upcoming,/<table class="admin-payment-table">/);
 assert.match(pending,/href="#checkout\/held-model">Pay \$53\.75/);
 assert.match(pending,/data-view-request-status="held-model">View status/);
 assert.match(upcoming,/data-withdraw="future-free"/);
 assert.match(upcoming,/First upcoming shoot/);
 assert.doesNotMatch(upcoming,/Desert shoot/);
 assert.doesNotMatch(pending,/First upcoming shoot/);
 assert.doesNotMatch(upcoming,/data-request-rating-status|Old rated shoot/);
 assert.match(history,/<th scope="col">Ratings<\/th>/);
 assert.match(history,/<span class="status status-approved request-rating" data-request-rating-status="past-paid">Submitted<\/span>/);
 assert.match(history,/<button type="button" class="status status-pending request-rating" data-request-rating-status="past-pending" data-open-request-rating="past-pending"[^>]*>Pending<\/button>/);
 assert.match(history,/data-request-rating-status="past-next-day">Opens tomorrow/);
 assert.match(history,/data-request-rating-status="past-expired">Expired/);
 assert.match(history,/Due in 14 days/);
 assert.match(history,/data-request-rating-status="past-unavailable">Unavailable/);
 assert.match(history,/data-open-request-rating="past-pending">Rate event &amp; attendees/);
 assert.doesNotMatch(history,/data-withdraw|#checkout\/|Desert shoot/);
 assert.ok(history.indexOf('Just completed shoot')<history.indexOf('Old rated shoot'));
 assert.match(empty,/No upcoming shoots/);
 assert.match(empty,/No past shoots/);
 assert.match(filtered,/Past shoots with pending ratings/);
 assert.match(filtered,/All shoots/);
 assert.match(filtered,/Pending attendee ratings/);
 assert.doesNotMatch(filtered,/Upcoming shoots|Old rated shoot|Unpaid past shoot|Just completed shoot|Expired shoot/);
 assert.match(allDone,/No ratings pending/);
});

test('Admin activity and filtered media link to uploader or actor, and paid bookings have no manual approval',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {adminActivity,adminMedia,attendanceAction,shootRoleFields}=runInNewContext(
  source+'\n({adminActivity,adminMedia,attendanceAction,shootRoleFields})',
  {escapeHTML:String,admissionPrice:()=>5000,document:{addEventListener(){}}}
 );
 const person={id:'member-id',name:'Fixture Member',email:'fixture@example.test'};
 const created='2026-12-11T16:00:00Z';
 const recent={actor:person.id,user_id:person.id,name:person.name,action:'profile.updated',detail:'Profile photo',created,update_count:3};
 const activity=adminActivity({people:[recent],page:1,pages:2});
 assert.equal((activity.match(/<tbody><tr>/g)||[]).length,1);
 assert.match(activity,/<a href="#admin\/activity\/person\/member-id">Fixture Member<\/a>/);
 assert.match(activity,/#admin\/activity\/2/);
 const history=adminActivity({person:recent,activity:[recent],page:1,pages:2});
 assert.match(history,/<h2>Fixture Member · Activity<\/h2>/);
 assert.match(history,/<a href="#admin\/members\/member-id">Fixture Member<\/a>/);
 assert.match(history,/#admin\/activity\/person\/member-id\/2/);
 assert.match(history,/href="#admin\/activity">Back to recent activity/);
 const media=adminMedia({media:[{id:'upload',owner_id:person.id,owner:person.name,size:1024,created,mime:'image\/webp'}],
  owners:[person],ownerId:person.id,page:2,pages:3,total:55});
 assert.match(media,/<option value="">All users<\/option>/);
 assert.match(media,/<option value="member-id" selected>/);
 assert.match(media,/<a href="#admin\/members\/member-id">Fixture Member<\/a>/);
 assert.match(media,/#admin\/media\/3\/member-id/);
 assert.equal(attendanceAction({status:'approved',automatic:true,payment_status:'paid',amount_cents:5000,refunded_cents:0}),'Confirmed by payment');
 for(const role of ['model','photographer']){
  const fields=shootRoleFields({},role);
  assert.match(fields,new RegExp('<fieldset[^>]*>[\\s\\S]*name="'+role+'Price"[\\s\\S]*name="'+role+'Spots"[\\s\\S]*</fieldset>'));
 }
});


test('View status opens the booking details in place with links to the opposite role',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const content={innerHTML:''},dialog={dataset:{},open:false,showModal(){this.open=true;}};
 const request={id:'booking-id',status:'approved',admissionCents:0,event:{title:'Desert shoot'}};
 const context={
  $:selector=>selector==='#request-status-dialog'?dialog:content,
  document:{addEventListener(){}},escapeHTML:String,eventScheduleMarkup:()=>'<time>June 15</time>',
  location:{hash:'#dashboard/requests'},profileHref:person=>person.profileUrl,
  fetch:async url=>{
   assert.equal(url,'/api/my-requests/booking-id');
   return {ok:true,json:async()=>({request})};
  }
 };
 runInNewContext(source,context);
 for(const [key,role] of [['attendingPhotographers','photographer'],['attendingModels','model']]){
  request[key]=[{id:role+'-id',name:'Example '+role,avatar:role+'-photo',profileUrl:'/'+role+'/example-'+role}];
  await context.showRequestStatus('booking-id');
  assert.equal(dialog.open,true);
  assert.equal(context.location.hash,'#dashboard/requests');
  assert.match(content.innerHTML,/Desert shoot/);
  assert.match(content.innerHTML,/Free admission/);
  assert.ok(content.innerHTML.includes('Confirmed '+role+'s'));
  assert.ok(content.innerHTML.includes('href="/'+role+'/example-'+role+'" target="_blank" rel="noopener noreferrer"'));
  assert.ok(content.innerHTML.includes('src="/media/'+role+'-photo"'));
  delete request[key];
 }
 request.ratingSubmitted=false;
 request.peerRatingTargets=[{id:'peer',name:'Example attendee',role:'photographer',submitted:false}];
 await context.showRequestStatus('booking-id',true);
 assert.equal(context.location.hash,'#dashboard/requests');
 assert.match(content.innerHTML,/Desert shoot/);
 assert.match(content.innerHTML,/Rate your experience/);
 assert.match(content.innerHTML,/data-form="shoot-rating"/);
 assert.match(content.innerHTML,/Rate this shoot/);
 assert.match(content.innerHTML,/Step 1 of 2/);
 assert.doesNotMatch(content.innerHTML,/Rate Example attendee/);
 assert.doesNotMatch(content.innerHTML,/Request status|Free admission|Confirmed photographers/);
});

test('admin member and attendance information stays in a compact table row',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const appSource=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const node={addEventListener(){}};
 const collaborationPreference=runInNewContext(appSource+'\ncollaborationPreference',{
  document:{querySelector:()=>node,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}}
 });
 const {adminMembers,adminRequests,adminMemberProfile}=runInNewContext(source+'\n({adminMembers,adminRequests,adminMemberProfile})',{
  document:{addEventListener(){}},escapeHTML:String,collaborationPreference
 });
 const recorded='2026-12-11T16:00:00Z';
 const member={id:'member-id',name:'Example Model',role:'model',email:'model@example.test',status:'approved',lastLoginAt:recorded,profile:{}};
 const memberRows=adminMembers([member,{...member,id:'second-member',lastLoginAt:null}]);
 const attendance=adminRequests({requests:[{id:'request-id',created:recorded,user_id:member.id,
  name:member.name,role:member.role,email:member.email,eventTitle:'Desert shoot',status:'approved',automatic:true,
  payment_status:'paid',amount_cents:5000,refunded_cents:0,note:'Arrival note'}]});
 assert.match(memberRows,/<th scope="col">Last login<\/th>/);
 assert.equal((memberRows.match(/<tr data-member-search=/g)||[]).length,2);
 assert.match(memberRows,/<time datetime="2026-12-11T16:00:00.000Z">.*9:00 AM AZ/);
 assert.match(memberRows,/Not recorded/);
 assert.match(memberRows,/data-edit-member="member-id"/);
 assert.match(memberRows,/href="#admin\/members\/member-id"/);
 const ratingsPage=adminMemberProfile(member,[
  {name:'Example Photographer',role:'photographer',event_id:'event-1',eventTitle:'Desert shoot',half_stars:9,created:recorded,comment:'Great communication',work_again:'yes'},
  {name:'Another Model',role:'model',event_id:'event-2',eventTitle:'Beach shoot',half_stars:10,created:recorded}
 ],[{eventTitle:'Desert shoot',title:'Model release',version:2,signed_at:recorded,
  downloadUrl:'/api/admin/operations/release-copy/booking/model/2'}]);
 assert.match(ratingsPage,/Private ratings received/);
 assert.match(ratingsPage,/Signed release forms/);
 assert.match(ratingsPage,/Model release/);
 assert.match(ratingsPage,/Version 2/);
 assert.match(ratingsPage,/href="\/api\/admin\/operations\/release-copy\/booking\/model\/2" download/);
 assert.doesNotMatch(adminMemberProfile(member,undefined),/Signed release forms/);
 assert.match(ratingsPage,/<strong>4.75<\/strong>/);
 assert.match(ratingsPage,/Individual attendee ratings/);
 assert.match(ratingsPage,/Example Photographer/);
 assert.match(ratingsPage,/Work together again/);
 assert.match(ratingsPage,/<td>Yes<\/td>/);
 assert.match(ratingsPage,/Great communication/);
 assert.match(ratingsPage,/Not provided/);
 assert.match(ratingsPage,/href="\/shoots\/event-1">Desert shoot/);
 assert.equal((attendance.match(/<tbody><tr>/g)||[]).length,1);
 assert.match(attendance,/#admin\/members\/member-id/);
 assert.match(attendance,/Desert shoot/);
 assert.match(attendance,/Confirmed by payment/);
 assert.match(attendance,/data-attendance-note="Arrival note"/);
 assert.doesNotMatch(attendance,/data-request-decision/);
});


test('the shoot flyer editor previews the saved image and offers both image sources',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {eventFlyerFields}=runInNewContext(source+'\n({eventFlyerFields})',{
  document:{addEventListener(){}},escapeHTML:String,asset:String
 });
 const markup=eventFlyerFields({image:'/media/assets/flyer-frosty.jpg'});
 assert.match(markup,/data-event-flyer-preview src="\/media\/assets\/flyer-frosty.jpg"/);
 assert.match(markup,/data-flyer-source="shoot-flyers"[^>]+>Media Library/);
 assert.match(markup,/data-flyer-source="bundled"[^>]+>Assets/);
 assert.match(markup,/value="\/media\/assets\/flyer-frosty.jpg" selected/);
});

test('members can drag portfolio photos to a new position and save the entire order',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const member={id:'member',name:'Example Member',role:'model',profile:{portfolio:['one','two','three']}};
 const listeners=new Map(),writes=[];
 const gallery={},tile=id=>({dataset:{portfolioItem:id},parentElement:gallery,style:{},classList:new Set()});
 const first=tile('one'),third=tile('three');
 for(const item of [first,third])item.classList.remove=item.classList.delete.bind(item.classList);
 let capture;
 const handle={closest:()=>first,setPointerCapture(id){capture=id;}};
 const context={
  member,
  document:{addEventListener(name,handler){listeners.set(name,handler);},elementFromPoint:()=>({closest:()=>third})},
  $:()=>null,$$:()=>[],escapeHTML:String,location:{hash:'#dashboard/portfolio'},notify(){},
  fetch:async (url,options)=>{
   assert.equal(url,'/api/profile/portfolio-order');
   assert.equal(options.method,'PATCH');
   const {portfolio}=JSON.parse(options.body);writes.push(portfolio);
   return {ok:true,json:async()=>({user:{...member,profile:{portfolio}}})};
  }
 };
 const {portfolioPanel,awaitSave}=runInNewContext(source+`
 currentUser=member;
 renderAccountPage=async()=>{};
 const originalMove=movePortfolioPhoto;
 let move;
 movePortfolioPhoto=(...args)=>move=originalMove(...args);
 ({portfolioPanel,awaitSave:()=>move})
 `,context);
 assert.match(portfolioPanel(),/data-portfolio-item="one"/);
 assert.match(portfolioPanel(),/data-portfolio-drag/);
 assert.match(portfolioPanel(),/data-move-portfolio="earlier"/);
 const down=()=>listeners.get('pointerdown')({button:0,pointerId:7,clientX:20,clientY:20,preventDefault(){},
  target:{closest:()=>handle}});
 const move=()=>listeners.get('pointermove')({pointerId:7,clientX:240,clientY:20});
 down();
 assert.equal(capture,7);
 move();
 assert.equal(first.classList.has('portfolio-dragging'),true);
 assert.equal(third.classList.has('portfolio-drop-target'),true);
 listeners.get('pointercancel')({pointerId:7});
 assert.equal(writes.length,0);
 assert.equal(first.style.transform,'');
 down();
 move();
 listeners.get('pointerup')({pointerId:7});
 await awaitSave();
 assert.deepEqual(writes,[['two','three','one']]);
 assert.equal(third.classList.has('portfolio-drop-target'),false);
 const trigger={dataset:{movePortfolio:'earlier'},matches:selector=>selector==='[data-move-portfolio]',closest:()=>first};
 listeners.get('click')({target:{closest:selector=>selector==='button'?trigger:null}});
 await awaitSave();
 assert.deepEqual(writes[1],['two','one','three']);
});

test('removing a portfolio or profile photo requires a confirmed deletion',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const member={id:'member',name:'Example Member',role:'model',profile:{avatar:'avatar-image',portfolio:['photo-one','photo-two']}};
 const listeners=new Map(),writes=[],button={disabled:false};
 const dialog={innerHTML:'',open:false,showModal(){this.open=true;},close(){this.open=false;}};
 const context={
  member,document:{addEventListener(name,handler){listeners.set(name,handler);}},
  $:selector=>selector==='#photo-delete-dialog'?dialog:selector==='button[type="submit"]'?button:null,
  escapeHTML:String,location:{hash:'#dashboard/portfolio'},notify(){},
  FormData:class{*[Symbol.iterator](){}},
  fetch:async (url,options)=>{
   assert.equal(url,'/api/profile');
   assert.equal(options.method,'PATCH');
   const profile=JSON.parse(options.body);writes.push(profile);
   return {ok:true,json:async()=>({user:{...member,profile}})};
  }
 };
 const {portfolioPanel,awaitSave}=runInNewContext(source+`
 currentUser=member;
 renderAccountPage=async()=>{};
 const originalBusyForm=busyForm;
 let pendingSave;
 busyForm=(...args)=>pendingSave=originalBusyForm(...args);
 ({portfolioPanel,awaitSave:()=>pendingSave})
 `,context);
 assert.match(portfolioPanel(),/id="photo-delete-dialog"/);
 const click=(kind,id)=>{
  const trigger={dataset:{removePortfolio:id},hasAttribute:()=>kind==='avatar',
   matches:selector=>selector==='[data-remove-avatar],[data-remove-portfolio]'};
  listeners.get('click')({target:{closest:selector=>selector==='button'?trigger:null}});
 };
 click('portfolio','photo-one');
 assert.equal(dialog.open,true);
 assert.match(dialog.innerHTML,/Remove portfolio photo\?/);
 assert.match(dialog.innerHTML,/src="\/media\/photo-one"/);
 assert.match(dialog.innerHTML,/data-close autofocus>Cancel/);
 assert.match(dialog.innerHTML,/type="submit"[^>]*>Remove photo/);
 assert.equal(writes.length,0);
 dialog.close();
 assert.equal(writes.length,0);
 const confirm=async(kind,id)=>{
  click(kind,id);
  listeners.get('submit')({preventDefault(){},target:{matches:()=>true,isConnected:true,
   dataset:{form:'photo-delete',kind,id},closest:()=>dialog}});
  await awaitSave();
  assert.equal(dialog.open,false);
 };
 await confirm('portfolio','photo-one');
 assert.deepEqual(writes[0],{avatar:'avatar-image',portfolio:['photo-two']});
 click('avatar','avatar-image');
 assert.match(dialog.innerHTML,/Remove profile photo\?/);
 assert.equal(writes.length,1);
 await confirm('avatar','avatar-image');
 assert.deepEqual(writes[1],{avatar:'',portfolio:['photo-two']});
});

test('media details expose references and require a separate delete confirmation',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {adminMediaDetails}=runInNewContext(source+'\ncurrentUser={staffPermissions:["admin-operations"]};({adminMediaDetails})',{
  document:{addEventListener(){}},escapeHTML:value=>String(value??''),brandText:String
 });
 const file={id:'image-id',purpose:'event',mime:'image/png',size:10240,created:'2026-01-03T12:00:00Z',owner:'Organizer'};
 const unused=adminMediaDetails(file,[]);
 assert.match(unused,/No current references found/);
 assert.match(unused,/data-form="admin-media-delete" data-id="image-id" data-usage-token="" hidden/);
 assert.match(unused,/Delete permanently/);
 const used=adminMediaDetails(file,[{type:'Shoot flyer',label:'Media fixture · removed draft',href:'#admin/shoots'}],'reviewed-token');
 assert.match(used,/data-media-delete-start>Delete/);
 assert.match(used,/This file is still in use/);
 assert.match(used,/data-usage-token="reviewed-token"/);
 assert.match(used,/#admin\/shoots" data-media-usage-link>Media fixture · removed draft/);
 assert.doesNotMatch(adminMediaDetails({...file,bundled:true},[]),/data-media-delete-start/);
});

test('only destination shoots can choose a reusable travel set',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {destinationTravelEditor,destinationTravelFields,beforeBookingEditor}=runInNewContext(source+'\n({destinationTravelEditor,destinationTravelFields,beforeBookingEditor})',{
  document:{addEventListener(){}},escapeHTML:value=>String(value??''),destinationIdLabels:{passport:'Passport'}
 });
 assert.match(destinationTravelEditor({category:'Studio'}),/data-destination-travel hidden disabled/);
 const sets=[{id:'tucson',name:'Tucson weekend'}];
 const destination=destinationTravelEditor({category:'Destination',destinationTravelSetId:'tucson'},sets);
 assert.doesNotMatch(destination,/hidden disabled/);
 assert.match(destination,/name="destinationTravelSetId"/);
 assert.match(destination,/<option value="tucson" selected>Tucson weekend<\/option>/);
 assert.doesNotMatch(destination,/name="flightInfo"/);
 const legacy=destinationTravelEditor({id:'old-shoot',category:'Destination',destinationTravel:{meetingPoint:'Visitor center'}},sets);
 assert.match(legacy,/value="existing" selected/);
 assert.match(legacy,/#admin\/destination-travel\/from\/old-shoot/);
 const fields=destinationTravelFields({meetingPoint:'Visitor center',idRequirement:'passport'});
 for(const name of ['mapUrl','transportation','flightInfo','hotelUrl','rideUrl','idRequirement'])assert.match(fields,new RegExp('name="'+name+'"'));
 assert.match(fields,/name="meetingPoint" type="text" value="Visitor center"/);
 assert.match(fields,/value="passport" selected/);
 assert.match(beforeBookingEditor({category:'Studio'}),/data-before-booking data-destination-only hidden disabled/);
 const bookingFields=beforeBookingEditor({category:'Destination',beforeBooking:{arrivalWindow:'Friday by 4 PM'}});
 assert.doesNotMatch(bookingFields,/hidden disabled/);
 assert.match(bookingFields,/value="Friday by 4 PM"/);
 for(const name of ['included','departureWindow','modelPacking','photographerPacking'])assert.match(bookingFields,new RegExp('name="'+name+'"'));
});


test('duplicating a travel set prefills a new entry without reusing its ID',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {destinationTravelDraft,adminDestinationTravel}=runInNewContext(source+'\n({destinationTravelDraft,adminDestinationTravel})',{
  document:{addEventListener(){}},escapeHTML:value=>String(value??''),destinationIdLabels:{passport:'Passport'}
 });
 const original={id:'abc123',name:'Punta Cana',travel:{airport:'PUJ',hotelName:'Example Hotel',idRequirement:'passport'}};
 const draft=destinationTravelDraft(original);
 assert.equal(draft.id,undefined);
 assert.equal(draft.name,'Punta Cana (copy)');
 assert.deepEqual(draft.travel,original.travel);
 assert.equal(destinationTravelDraft({...original,name:'X'.repeat(120)}).name.length,120);
 const page=adminDestinationTravel({sets:[original],editor:draft});
 assert.match(page,/#admin\/destination-travel\/duplicate\/abc123">Duplicate<\/a>/);
 assert.match(page,/#admin\/destination-travel\/edit\/abc123">Edit<\/a>/);
 assert.match(page,/data-form="destination-travel-set" data-id=""/);
 assert.match(page,/value="Punta Cana \(copy\)"/);
 assert.match(page,/value="PUJ"/);
});

test('a shoot avatar opens the member’s profile in a popup without navigating',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const title={},content={firstElementChild:{isConnected:true}},dialog={open:false,showModal(){this.open=true;}};
 const model={id:'model-id',role:'model',name:'Example Model',profileUrl:'/model/example-model',
  profile:{avatar:'portrait',bio:'My profile bio',height:'5 ft 8 in',weightLbs:'250+',dressSize:'4',shoeSize:'7.5',hairColor:'Black',location:'Phoenix, AZ',bustBand:36,bustCup:'DD',bustInches:39,waistInches:28,hipsInches:40,available:true,instagram:'https://www.instagram.com/example'}};
 const photographer={id:'photo-id',role:'photographer',name:'Example Photographer',profileUrl:'/photographer/example-photographer',
  profile:{cameraBrand:'Canon',cameraModel:'EOS R5'}};
 const context={model,photographer,
  $:selector=>({'#shoot-profile-dialog':dialog,'#shoot-profile-title':title,'[data-shoot-profile-content]':content})[selector],
  document:{addEventListener(){}},escapeHTML:String,profileHref:person=>person.profileUrl,location:{pathname:'/shoots/destination'},
  fetch:async url=>{
   assert.ok(['/api/members/model-id','/api/members/photo-id'].includes(url));
   return {ok:true,json:async()=>({member:url.endsWith('model-id')?model:photographer})};
  }
 };
 await runInNewContext(source+'\nopenShootProfile("model-id")',context);
 assert.equal(dialog.open,true);
 assert.equal(context.location.pathname,'/shoots/destination');
 assert.equal(title.textContent,'Example Model');
 assert.match(content.innerHTML,/src="\/media\/portrait"/);
 assert.doesNotMatch(content.innerHTML,/My profile bio/);
 assert.match(content.innerHTML,/Phoenix, AZ/);
 assert.match(content.innerHTML,/5 ft 8 in/);
 assert.match(content.innerHTML,/<dd>36 DD<\/dd>/);
 const fullModel=runInNewContext('memberProfile(model)',context);
 assert.match(fullModel,/<dd>36 DD<\/dd>/);
 for(const html of [content.innerHTML,fullModel]){
  assert.match(html,/<details class="model-stats-disclosure">/);
  assert.match(html,/<dd>250\+ lbs<\/dd>/);
  assert.match(html,/<dd>7.5<\/dd>/);
  assert.ok(html.includes('/icons.svg#dress'));
  assert.ok(html.includes('/icons.svg#shoe'));
  assert.match(html,/<dd>Black<\/dd>/);
 }
 for(const icon of ['pin','calendar','height','weight','bra','bust','waist','hips']){
  assert.ok(content.innerHTML.includes('/icons.svg#'+icon));
  assert.ok(fullModel.includes('/icons.svg#'+icon));
 }
 assert.match(content.innerHTML,/www.instagram.com\/example/);
 assert.match(content.innerHTML,/href="\/model\/example-model"/);
 await runInNewContext('openShootProfile("photo-id")',context);
 assert.match(content.innerHTML,/<dd>Canon EOS R5<\/dd>/);
 const fullPhotographer=runInNewContext('memberProfile(photographer)',context);
 assert.match(fullPhotographer,/<dd>Canon EOS R5<\/dd>/);
 assert.doesNotMatch(fullPhotographer,/model-stats-disclosure/);
 assert.ok(content.innerHTML.includes('/icons.svg#camera'));
 assert.ok(fullPhotographer.includes('/icons.svg#camera'));
});

test('member sign-in opens the dashboard and the header menu offers sign out',async()=>{
 const listeners=new Map(),actions={innerHTML:''},main={innerHTML:'',focus(){}};
 const member={id:'demo',role:'photographer',name:'Jamie Example',status:'approved',profile:{bio:'Saved member introduction'}};
 const location={
  value:'#login',
  get hash(){return this.value;},
  set hash(value){this.value='#'+value.replace(/^#/,'');}
 };
 const context={
  main,location,member,events:[],
  document:{addEventListener(event,handler){listeners.set(event,handler);}},
  fetch:async path=>({ok:true,json:async()=>path==='/api/login'?{user:member}
   :path==='/api/members/demo'?{member:{...member,profileUrl:'/photographer/jamie-example'}}:{requests:[]}}),
  renderBreadcrumbs(){},profileHref:profile=>profile.profileUrl,
  $:selector=>selector==='button[type="submit"]'?{}:selector==='#account-actions'?actions:null,
  FormData:class{*[Symbol.iterator](){yield ['email','fixture@example.test'];}},
  notify(){},async loadPublic(){},isOpen:()=>true,escapeHTML:String
 };
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const ready=runInNewContext(source+'\nnew Promise(resolve=>{const submit=busyForm;busyForm=async (...args)=>{await submit(...args);resolve();};});',context);
 listeners.get('submit')({preventDefault(){},target:{matches:()=>true,dataset:{form:'login'}}});
 await ready;
 assert.equal(location.hash,'#dashboard');
 assert.match(actions.innerHTML,/<details class="account-menu"/);
 assert.match(actions.innerHTML,/href="#dashboard">.*>Dashboard<\/span>/);
 assert.match(actions.innerHTML,/data-logout>.*>Sign out/);
 await context.renderAccountPage('dashboard');
 assert.match(main.innerHTML,/Welcome, Jamie/);
 assert.match(main.innerHTML,/href="#dashboard" aria-current="page">.*>Dashboard<\/span>/);
 assert.match(main.innerHTML,/You have no upcoming confirmed shoots/);
 assert.match(main.innerHTML,/href="\/#dashboard\/preview" target="_blank" rel="noopener noreferrer">View Profile/);
 location.hash='dashboard/preview';
 await context.renderAccountPage('dashboard/preview');
 assert.match(main.innerHTML,/PUBLIC PROFILE PREVIEW/);
 assert.match(main.innerHTML,/Only you can see this preview/);
 assert.match(main.innerHTML,/Saved member introduction/);
 assert.match(main.innerHTML,/href="\/#dashboard">Back to dashboard/);
 assert.doesNotMatch(main.innerHTML,/Open published profile/);
 member.profile.published=true;
 await context.renderAccountPage('dashboard/preview');
 assert.match(main.innerHTML,/href="\/photographer\/jamie-example">Open published profile/);
 assert.match(main.innerHTML,/Saved member introduction/);
 location.hash='dashboard';
 await context.renderAccountPage('dashboard');
 assert.match(main.innerHTML,/href="\/photographer\/jamie-example" target="_blank" rel="noopener noreferrer">View Profile/);
});

test('member navigation groups related tools and suggests available shoots by location and role',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={document:{addEventListener(){}},escapeHTML:String,isOpen:event=>event.status==='published'};
 const {memberNav,memberWorkspace,recommendedShoots,profileProgress}=runInNewContext(source+`
  currentUser={role:'model',id:'example',name:'Test',status:'approved'};
  ({memberNav,memberWorkspace,recommendedShoots,profileProgress})`,context);
 const event={status:'published',location:'Phoenix, AZ',startsAt:'2099-01-01'};
 const catalog=[{...event,id:'far',location:'Denver, CO'},{...event,id:'booked'},{...event,id:'draft',status:'draft'},
  {...event,id:'local',availability:{modelFull:true}},{...event,id:'near',location:'Mesa, AZ',availability:{photographerFull:true}}];
 for(const role of ['model','photographer']){
  const user={id:'example',role,profile:{location:event.location}};
  const picks=recommendedShoots(catalog,[{status:'approved',event:{id:'booked'}}],user);
  assert.deepEqual(picks.map(item=>item.id),[role==='model'?'near':'local','far']);
  assert.match(memberNav(user),/Dashboard.*My Shoots.*Discover.*Creatives.*Messages.*Payments.*My Profile/);
  assert.match(profileProgress(user),role==='model'?/Height/:/Camera brand/);
 }
 assert.match(memberWorkspace('security',''),/Edit profile.*Manage photos.*Account settings/);
 assert.match(memberWorkspace('notifications',''),/Inbox.*Collaborations/);
 assert.match(memberWorkspace('requests',''),/Upcoming.*Pending.*Past.*Waitlists.*Releases/);
});

test('member dashboard highlights the next confirmed shoot, its invoice, and unpaid reservations',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const event=(id,title,startsAt)=>({id,title,startsAt,status:'published',location:'Phoenix, AZ'});
 const user={name:'Jamie Example',role:'model',status:'approved',profile:{published:true,avatar:'photo'}};
 const requests=[
  {id:'late',status:'approved',admissionCents:0,event:event('late-shoot','Later shoot','2099-08-01')},
  {id:'paid',status:'approved',admissionCents:5000,checkinQr:'/pass',invoiceQr:'/qr',release:{canSign:true,signed:false},payment:{status:'paid',amount_cents:5000,refunded_cents:0},event:event('next-shoot','Desert studio','2099-04-01')},
  {id:'unpaid',status:'pending',automatic:true,paymentsEnabled:true,admissionCents:2500,payment:{status:'pending',amount_cents:2813},event:event('unpaid-shoot','Poolside shoot','2099-03-01')},
  {id:'cancelled',status:'withdrawn',admissionCents:0,event:event('cancelled-shoot','Cancelled shoot','2099-01-01'),
   releaseCopies:[{eventTitle:'Original shoot title',title:'Earlier release',version:1,signed_at:'2020-01-01T10:00:00Z',downloadUrl:'/api/operations/release-copy/cancelled/event/1'}]},
  {id:'past',status:'approved',ratingSubmitted:false,event:event('past-shoot','Past shoot','2020-01-01'),
   releaseCopies:[{title:'Participation release',version:1,signed_at:'2020-01-02T10:00:00Z',downloadUrl:'/api/operations/release-copy/past/model/1'}]}
 ];
 const [html,emptyRatings]=runInNewContext(source+'\ncurrentUser=user;[memberDashboard(requests,user),memberDashboard(requests.filter(request=>request.id!=="past"),user)]',{
  user,requests,document:{addEventListener(){}},escapeHTML:String,
  isOpen:event=>event.status==='published'&&Date.parse(event.startsAt)>Date.now(),
  eventScheduleMarkup:()=>'<time>April 1</time>',formatPrice:cents=>'$'+(cents/100).toFixed(2)
 });
 assert.match(html,/My next shoot/);
 assert.match(html,/In \d+ days/);
 assert.match(html,/Show QR pass/);
 assert.match(html,/src="\/pass"/);
 assert.match(html,/Action required/);
 assert.match(html,/href="#invoice\/paid">Sign release/);
 assert.match(html,/data-open-request-rating="past"/);
 assert.doesNotMatch(emptyRatings,/Rate shoot/);
 assert.match(html,/Profile completion/);
 assert.match(html,/17%/);
 assert.match(html,/href="#checkout\/unpaid">Pay \$28\.13/);
 assert.match(html,/href="\/shoots\/next-shoot">Desert studio/);
 assert.match(html,/href="#invoice\/paid">Open invoice/);
 assert.doesNotMatch(html,/<h2>Your profile<\/h2>/);
 assert.match(html,/View Profile[\s\S]*?Edit Profile[\s\S]*?Manage Photos/);
 assert.match(html,/Signed release forms/);
 assert.match(html,/All release forms/);
 assert.match(html,/href="\/api\/operations\/release-copy\/past\/model\/1" download/);
 assert.match(html,/href="\/api\/operations\/release-copy\/cancelled\/event\/1" download/);
 assert.match(html,/Original shoot title/);
 assert.ok(html.indexOf('Participation release')<html.indexOf('Earlier release'));
 assert.doesNotMatch(html,/Cancelled shoot/);
});


test('Account settings shows password security, an email confirmation link request and two-step deletion',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={document:{addEventListener(){}},escapeHTML:value=>String(value??'')};
 const [password,email,deletion]=runInNewContext(source+`\ncurrentUser={email:'example@example.test'};[passwordForm(),changeEmailPanel(),deleteAccountPanel()]`,context);
 assert.match(password,/class="platform-form security-form"/);
 assert.match(password,/aria-describedby="change-strength-label change-strength-hint"/);
 assert.match(password,/<meter min="0" max="4"/);
 assert.match(email,/data-form="email-change-request"/);
 assert.match(email,/confirmation link to your current email/);
 assert.match(email,/autocomplete="current-password"/);
 assert.match(deletion,/<dialog id="delete-account-dialog"/);
 assert.match(deletion,/data-form="delete-account-confirm"[^>]+hidden/);
 assert.match(deletion,/Permanently delete account/);
 assert.match(deletion,/<strong>This cannot be undone.<\/strong>/);
});


test('global appearance exposes a title, color controls, and separate typography fields',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const branding={title:'Southwest Shoot',colors:{background:'#121619',surface:'#191f21',paper:'#f5f2eb',accent:'#f67b25'},
  fonts:{headings:'Barlow',body:'Barlow',navigation:'Barlow',labels:'Barlow'}};
 const context={document:{addEventListener(){}},escapeHTML:value=>String(value??''),branding,
  siteFontFamilies:{Barlow:'Barlow, sans-serif',Georgia:'Georgia, serif'}};
 const [settings,signup]=runInNewContext(source+'\n[adminBranding(branding),authPage("signup")]',context);
 assert.match(settings,/Website title/);
 assert.match(settings,/Live preview/);
 assert.match(settings,/data-reset-branding/);
 assert.equal((settings.match(/type="color"/g)||[]).length,4);
 for(const type of Object.keys(branding.fonts))assert.ok(settings.includes('<select name="'+type+'">'));
 assert.doesNotMatch(signup,/name="published"|Show my profile on Creatives/);
});

test('appearance preview uses unsaved values and reset restores the original styling without saving',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const listeners=new Map(),title={},message={},preview={style:{}};
 const defaults={title:'Southwest Shoot',colors:{background:'#121619',surface:'#191f21',paper:'#f5f2eb',accent:'#f67b25'},
  fonts:{headings:'Barlow',body:'Barlow',navigation:'Barlow',labels:'Barlow'}};
 const inputs=new Map(Object.entries({title:'Custom title',...defaults.colors,...defaults.fonts,accent:'#123456',headings:'Georgia'})
  .map(([key,value])=>[key,{value}]));
 const form={parentElement:{},dataset:{brandingDefaults:JSON.stringify(defaults)},elements:{namedItem:key=>inputs.get(key)}};
 let applied;
 const context={
  form,document:{addEventListener(event,handler){listeners.set(event,handler);}},escapeHTML:String,
  applyBrandingTokens:(style,branding)=>{assert.equal(style,preview.style);applied=branding;},
  FormData:class{*[Symbol.iterator](){for(const [key,input] of inputs)yield [key,input.value];}},
  $:selector=>({'[data-branding-preview]':preview,'[data-preview-title]':title,'.form-message':message})[selector]
 };
 runInNewContext(source+'\nupdateBrandingPreview(form)',context);
 assert.equal(applied.colors.accent,'#123456');
 assert.equal(applied.fonts.headings,'Georgia');
 assert.equal(title.textContent,'Custom title');
 const reset={matches:selector=>selector==='[data-reset-branding]',closest:()=>form};
 listeners.get('click')({target:{closest:selector=>selector==='button'?reset:null}});
 assert.equal(applied.colors.accent,defaults.colors.accent);
 assert.equal(applied.fonts.headings,defaults.fonts.headings);
 assert.equal(title.textContent,'Custom title');
 assert.match(message.textContent,/Save to publish/);
});

test('an unverified member sees the email verification prompt when opening the dashboard',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const main={innerHTML:''};
 const context={
  main,location:{hash:'#dashboard'},document:{addEventListener(){}},escapeHTML:String,
  fetch:async()=>assert.fail('The dashboard should not load data until the email is verified')
 };
 await runInNewContext(source+`\ncurrentUser={role:'model',email:'queued@example.test',requiresEmailVerification:true};renderAccountPage('dashboard')`,context);
 assert.match(main.innerHTML,/Verify your email to continue/);
 assert.match(main.innerHTML,/queued@example.test/);
 assert.match(main.innerHTML,/Resend verification email/);
 assert.doesNotMatch(main.innerHTML,/Upcoming confirmed shoots/);
});


test('the footer support page requires sign-in and shows verified account details with problem choices',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const main={innerHTML:''};
 const context={
  main,location:{hash:'#support'},document:{addEventListener(){}},escapeHTML:value=>String(value??''),
  fetch:async path=>{
   assert.equal(path,'/api/support');
   return {ok:true,json:async()=>({categories:{profile:'Profile or photos',other:'Other'}})};
  }
 };
 runInNewContext(source,context);
 await context.renderAccountPage('support');
 assert.doesNotMatch(main.innerHTML,/data-form="support"/);
 assert.match(main.innerHTML,/data-form="login"/);
 await runInNewContext(`currentUser={role:'model',name:'Example Model',email:'member@example.test'};renderAccountPage('support')`,context);
 assert.match(main.innerHTML,/data-form="support"/);
 assert.match(main.innerHTML,/value="member@example.test" readonly disabled/);
 assert.match(main.innerHTML,/<option value="profile">Profile or photos<\/option>/);
 assert.match(main.innerHTML,/Describe the problem/);
});


test('admins can open a separate account type correction only for members without shoot requests',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={
  document:{addEventListener(){}},escapeHTML:value=>String(value??''),
  member:{id:'member-id',role:'model',canChangeRole:true}
 };
 const html=runInNewContext(source+'\nmemberRoleCorrection(member)',context);
 assert.match(html,/Account type <strong>Model<\/strong>/);
 assert.match(html,/<summary>Correct account type<\/summary>/);
 assert.match(html,/data-form="member-role"/);
 assert.match(html,/<option value="model" disabled>Model<\/option>/);
 assert.match(html,/<option value="photographer" >Photographer<\/option>/);
 const locked=runInNewContext('memberRoleCorrection({...member,canChangeRole:false})',context);
 assert.match(locked,/existing shoot requests/);
 assert.doesNotMatch(locked,/<select/);
});


test('an email verification link confirms automatically and redirects to the correct page',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 for(const [user,destination] of [[{role:'model',requiresEmailVerification:false},'#dashboard'],[null,'#login']]){
  const requests=[],location={hash:'#verify-email/email-token',replace(hash){this.hash=hash;}};
  const main={innerHTML:''},messages=[];
  const context={
   main,location,document:{addEventListener(){}},escapeHTML:String,
   notify:message=>messages.push(message),async loadPublic(){},
   fetch:async (path,options)=>{
    requests.push(path);
    if(path==='/api/verify-email'){
     assert.equal(options.method,'POST');
     assert.deepEqual(JSON.parse(options.body),{token:'email-token'});
     return {ok:true,json:async()=>({ok:true})};
    }
    return {ok:true,json:async()=>({user})};
   }
  };
  await runInNewContext(source+'\nrenderAccountPage("verify-email/email-token")',context);
  assert.deepEqual(requests,['/api/verify-email','/api/me']);
  assert.equal(location.hash,destination);
  assert.match(messages[0],/Email verified/);
  assert.doesNotMatch(main.innerHTML,/data-form="verify-email"|Verify email ↗/);
 }
});

test('an expired email verification link offers a clear way to request a replacement',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const main={innerHTML:''},location={hash:'#verify-email/expired'};
 const context={
  main,location,document:{addEventListener(){}},escapeHTML:String,
  fetch:async()=>({ok:false,status:400,json:async()=>({error:'This verification link has expired.'})})
 };
 await runInNewContext(source+'\ncurrentUser={role:"model",requiresEmailVerification:true};renderAccountPage("verify-email/expired")',context);
 assert.equal(location.hash,'#verify-email/expired');
 assert.match(main.innerHTML,/This verification link has expired/);
 assert.match(main.innerHTML,/href="#verify-email">Request a new verification email/);
});

test('Manage shoots uses short Arizona dates for single-day, multi-day, and archived shoots',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {adminShootDate}=runInNewContext(source+'\n({adminShootDate})',{
  document:{addEventListener(){}},escapeHTML:String
 });
 assert.equal(adminShootDate({startsAt:'2027-03-08',endsAt:'2027-03-08T20:00:00-07:00'}),'<time datetime="2027-03-08">3/8/2027</time>');
 assert.match(adminShootDate({startsAt:'2027-03-08T23:00:00-07:00',endsAt:'2027-03-10T14:00:00-07:00'}),/>3\/8\/2027<\/time>–<time[^>]+>3\/10\/2027<\/time>/);
 assert.equal(adminShootDate({status:'archived',year:'2024'}),'2024');
 assert.equal(adminShootDate({status:'draft',year:'2027'}),'Unscheduled');
});

test('new model measurement forms suggest waist and hips without replacing stored values',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {modelSizeFields}=runInNewContext(source+'\n({modelSizeFields})',{
  document:{addEventListener(){}},escapeHTML:String
 });
 const selected=(html,name)=>html.match(new RegExp('<select name="'+name+'">([^]*?)</select>'))[1].match(/value="(\d+)" selected/)?.[1];
 const fresh=modelSizeFields({},true);
 for(const {key,options} of modelAttributes){
  assert.ok(fresh.includes('name="'+key+'"'));
  assert.ok(fresh.includes('value="'+options[0]+'"'));
 }
 assert.match(fresh,/<option value="95"[^>]*>95 lbs/);
 assert.match(fresh,/<option value="250\+"[^>]*>250\+ lbs/);
 assert.match(modelSizeFields({weightLbs:'250+'}),/<option value="250\+" selected>/);
 assert.match(modelSizeFields({weightLbs:140}),/<option value="140" selected>/);
 assert.equal(selected(fresh,'waistInches'),'39');
 assert.equal(selected(fresh,'hipsInches'),'43');
 assert.equal(selected(fresh,'bustInches'),undefined);
 const saved=modelSizeFields({waistInches:27,hipsInches:37},true);
 assert.equal(selected(saved,'waistInches'),'27');
 assert.equal(selected(saved,'hipsInches'),'37');
 assert.equal(selected(modelSizeFields({waistInches:'',hipsInches:''},true),'waistInches'),undefined);
 assert.equal(selected(modelSizeFields({measurements:'35-26-37'},true),'waistInches'),'26');
 assert.equal(selected(modelSizeFields({}),'waistInches'),undefined);
});

test('Developer groups the allowed admin links and shortcuts to the Settings maintenance panel',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={
  document:{addEventListener(){}},
  escapeHTML:String
 };
 const render=runInNewContext(source+`\n(permissions,current='overview')=>{
  currentUser={name:'Staff Fixture',role:'admin',staffLevel:'admin',status:'approved',staffPermissions:permissions};
  return workspaceShell(current==='settings/maintenance'?'settings':current,adminMaintenance(false),true,current);
 }`,context);
 const hrefs=markup=>[...markup.matchAll(/href="(#admin\/[^"]+)"/g)].map(([,href])=>href);
 const overview=render(['overview','api','admin-operations','activity','settings']);
 const [mainNav,developer]=overview.match(/<nav[^>]*>([\s\S]*?)<\/nav>/)[1].split('<details');
 assert.deepEqual(hrefs(mainNav),['#admin/overview','#admin/lockouts','#admin/operations','#admin/settings']);
 assert.deepEqual(hrefs(developer),['#admin/api','#admin/tester-invites','#admin/activity','#admin/settings/maintenance']);
 const settings=render(['overview','settings'],'settings/maintenance');
 assert.doesNotMatch(settings,/href="#admin\/lockouts"/);
 assert.match(settings,/<details class="workspace-developer" open>/);
 assert.match(settings,/href="#admin\/settings\/maintenance" aria-current="page"/);
 assert.match(settings,/id="admin-maintenance" class="work-panel" tabindex="-1"/);
 assert.doesNotMatch(settings,/href="#admin\/(api|tester-invites|activity)"/);
 const activity=render(['overview','activity'],'activity');
 assert.match(activity,/<details class="workspace-developer" open>/);
 assert.match(activity,/href="#admin\/activity" aria-current="page"/);
 assert.doesNotMatch(activity,/href="#admin\/settings\/maintenance"/);
 assert.doesNotMatch(render(['overview','members']),/class="workspace-developer"/);
});

test('staff account dropdown offers a separate, cancelable delete confirmation',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const {adminStaff,staffDeleteConfirmation}=runInNewContext(source+'\n({adminStaff,staffDeleteConfirmation})',{
  document:{addEventListener(){}},escapeHTML:value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;')
 });
 const markup=adminStaff({staff:[
  {id:'staff-1',name:'Test Staff',level:'admin',enabled:true,email:'staff@example.test'},
  {id:'owner',name:'Owner',level:'super-admin',enabled:true,email:'owner@example.test'},
 ],pages:{},defaults:{editor:[]}});
 const details=markup.match(/<details[^>]*>[\s\S]*?<\/details>/)[0];
 assert.match(details,/<summary>Test Staff/);
 assert.match(details,/type="button"[^>]+data-remove-staff="staff-1"[^>]*>Delete access<\/button>/);
 assert.doesNotMatch(markup,/data-remove-staff="owner"/);
 const dialog=staffDeleteConfirmation('staff-1','Test <Staff>');
 assert.match(dialog,/Test &lt;Staff&gt;/);
 assert.match(dialog,/data-form="staff-delete" data-id="staff-1"/);
 assert.match(dialog,/type="button"[^>]*data-close autofocus>Cancel/);
 assert.match(dialog,/type="submit"[^>]*>Confirm delete/);
});

test('shoot ratings show five stars with half steps and hide the submitted score',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={document:{addEventListener(){}},escapeHTML:value=>String(value??'')};
 const [eligible,submitted,unavailable,preview]=runInNewContext(source+`\n
  [shootRatingPanel({id:'booking',ratingSubmitted:false}),
   shootRatingPanel({id:'booking',ratingSubmitted:true}),shootRatingPanel({id:'booking'}),shootRatingPanel({ratingSubmitted:false},true)]`,context);
 assert.deepEqual(Array.from(eligible.matchAll(/name="stars" value="([^"]+)"/g),match=>Number(match[1])),
  [0.5,1,1.5,2,2.5,3,3.5,4,4.5,5]);
 assert.match(submitted,/All ratings submitted/);
 assert.doesNotMatch(submitted,/name="stars"/);
 assert.equal(unavailable,'');
 assert.match(preview,/Finish preview/);
 assert.doesNotMatch(preview,/data-form="shoot-rating"/);
 const peer=runInNewContext(`shootRatingPanel({id:'booking',ratingSubmitted:true,peerRatingTargets:[
  {id:'target',name:'Example photographer',role:'photographer',submitted:false}]})`,context);
 assert.match(peer,/Rate Example photographer/);
 assert.match(peer,/data-target-user-id="target"/);
 assert.match(peer,/name="comment"[^>]*maxlength="1000"/);
 assert.match(peer,/name="workAgain"/);
 assert.match(peer,/<option value="yes">/);
 assert.match(peer,/<option value="no">/);
 assert.match(eligible,/name="comment"/);
 assert.doesNotMatch(eligible,/name="workAgain"/);
 assert.equal((peer.match(/name="stars"/g)||[]).length,10);
 assert.match(peer,/Step 2 of 2/);
 const multiple=runInNewContext(`shootRatingPanel({id:'booking',ratingSubmitted:false,peerRatingTargets:[
  {id:'first',name:'First attendee',role:'photographer',submitted:false},
  {id:'second',name:'Second attendee',role:'model',submitted:false}]})`,context);
 assert.match(multiple,/Step 1 of 3/);
 assert.match(multiple,/Submit &amp; continue/);
 assert.equal((multiple.match(/data-form="shoot-rating"/g)||[]).length,1);
 assert.doesNotMatch(multiple,/Rate First attendee|Rate Second attendee/);
});

test('rating wizard advances after each confirmed submission and marks the booking complete',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const listeners=new Map(),writes=[];
 const heading={focus(){}},panel={isConnected:true,innerHTML:'',dataset:{ratingSkipped:'[]'},hasAttribute:()=>false};
 const indicator={dataset:{requestRatingStatus:'booking'},outerHTML:''};
 const action={dataset:{openRequestRating:'booking'},hasAttribute:()=>false,textContent:''};
 const targets=[{id:'photo',name:'Example Photographer',role:'photographer',submitted:false}];
 const context={
  document:{addEventListener(name,handler){listeners.set(name,handler);},querySelectorAll(selector){
   return selector==='[data-open-request-rating]'?[action]:selector==='[data-request-rating-status]'?[indicator]:[];
  }},
  $:selector=>selector==='[data-rating-heading]'?heading:selector==='button[type="submit"]'?{disabled:false}:null,
  escapeHTML:String,notify(){},FormData:class{*[Symbol.iterator](){yield ['stars','4.5'];}},
  fetch:async (url,options)=>{
   assert.equal(url,'/api/requests/booking/rating');
   writes.push(JSON.parse(options.body));
   if(writes.length===2)targets[0].submitted=true;
   return {ok:true,json:async()=>({ok:true,ratings:{ratingSubmitted:true,peerRatingsPending:targets[0].submitted?0:1,peerRatingTargets:targets}})};
  }
 };
 const {awaitSave}=runInNewContext(source+`
 const originalBusyForm=busyForm;
 let pending;
 busyForm=(...args)=>pending=originalBusyForm(...args);
 ({awaitSave:()=>pending})
 `,context);
 const submit=async targetUserId=>{
  listeners.get('submit')({preventDefault(){},target:{matches:()=>true,dataset:{form:'shoot-rating',id:'booking',targetUserId},
   closest:()=>panel}});
  await awaitSave();
 };
 await submit(undefined);
 assert.match(panel.innerHTML,/Step 2 of 2/);
 assert.match(panel.innerHTML,/Rate Example Photographer/);
 assert.equal((panel.innerHTML.match(/data-form="shoot-rating"/g)||[]).length,1);
 assert.equal(indicator.outerHTML,'');
 await submit('photo');
 assert.match(panel.innerHTML,/All ratings submitted/);
 assert.doesNotMatch(panel.innerHTML,/data-form="shoot-rating"/);
 assert.match(indicator.outerHTML,/status-approved.*Submitted/);
 assert.equal(action.dataset.viewRequestStatus,'booking');
 assert.equal(writes[1].targetUserId,'photo');
});

test('skipping a rating advances without submission and leaves it pending for later',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const request={id:'booking',ratingSubmitted:false,peerRatingsPending:1,ratingDaysRemaining:14,ratingDueOn:'2026-12-31',
  peerRatingTargets:[{id:'photo',name:'Example Attendee',role:'photographer',avatar:'portrait',submitted:false}]};
 const listeners=new Map(),panel={dataset:{ratingState:JSON.stringify(request),ratingSkipped:'[]'},innerHTML:'',hasAttribute:()=>false};
 const context={request,document:{addEventListener(name,handler){listeners.set(name,handler);}},$:()=>null,escapeHTML:String,
  fetch(){throw new Error('Skipping must not submit a rating');}};
 const {initial,alert,expired}=runInNewContext(source+`
 ({initial:shootRatingPanel(request),alert:ratingAlertMarkup([request]),
 expired:shootRatingPanel({...request,ratingExpired:true})})
 `,context);
 assert.match(initial,/Skip for now/);
 assert.match(initial,/Due in 14 days/);
 assert.match(alert,/due within 14 days/);
 assert.match(expired,/Rating period expired/);
 assert.doesNotMatch(expired,/data-form="shoot-rating"/);
 const click=(attribute,key)=>{
  const b={dataset:{ratingSkip:key},hasAttribute:name=>name===attribute,
   matches:selector=>selector==='[data-rating-skip],[data-rating-review-skipped],[data-rating-preview-next],[data-rating-preview-reset]',
   closest:()=>panel};
  listeners.get('click')({target:{closest:selector=>selector==='button'?b:null}});
 };
 click('data-rating-skip','event');
 assert.match(panel.innerHTML,/Step 2 of 2/);
 assert.match(panel.innerHTML,/Rate Example Attendee/);
 assert.match(panel.innerHTML,/src="\/media\/portrait"/);
 click('data-rating-skip','peer:photo');
 assert.match(panel.innerHTML,/2 ratings remain/);
 assert.match(panel.innerHTML,/Done for now/);
 assert.doesNotMatch(panel.innerHTML,/data-rating-complete/);
 click('data-rating-review-skipped');
 assert.match(panel.innerHTML,/Rate this shoot/);
 assert.equal(JSON.parse(panel.dataset.ratingState).ratingSubmitted,false);
});

test('draft checkout previews calculate each role without rendering a live Stripe form',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={document:{addEventListener(){}},escapeHTML:value=>String(value??''),eventScheduleMarkup:()=> '',
  admissionPrice:(event,role)=>event[role+'PriceCents'],formatPrice:cents=>'$'+(cents/100).toFixed(2)};
 const [model,photo,admission]=runInNewContext(source+`
 const event={id:'travel',title:'Punta Cana',modelPriceCents:5000,photographerPriceCents:7500,
  destinationTravel:{villa:{model:{priceCents:8000,spots:4},photographer:{priceCents:11000,spots:4}}}};
 const fees={serviceCents:250,processingBps:250};
 [draftCheckoutPreview(event,'model',fees,true),draftCheckoutPreview(event,'photographer',fees,true),
  draftCheckoutPreview(event,'model',fees,false)]`,context);
 assert.match(model,/Host villa lodging<\/dt><dd>\$80.00/);
 assert.match(model,/data-payment-total>\$135.75 USD/);
 assert.match(photo,/Host villa lodging<\/dt><dd>\$110.00/);
 assert.match(photo,/data-payment-total>\$192.13 USD/);
 assert.match(admission,/data-payment-total>\$53.75 USD/);
 assert.doesNotMatch(admission,/Host villa lodging<\/dt>/);
 for(const html of [model,photo,admission]){
  assert.match(html,/Preview only/);
  assert.doesNotMatch(html,/data-payment-form|data-stripe-checkout/);
 }
});


test('Operations exposes all seven admin tools and member release and waitlist controls',async()=>{
 const account=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const operations=readFileSync(new URL('../public/operations.js',import.meta.url),'utf8');
 const context={document:{addEventListener(){}},escapeHTML:String,formatPrice:cents=>'$'+(cents/100).toFixed(2)};
 const html=runInNewContext(account+'\n'+operations+`\n
 currentUser={role:'admin',staffPermissions:['admin-operations','staff']};
 const event={id:'event',title:'Fixture Shoot',startsAt:'2099-01-01T20:00:00Z'};
 const data={events:[event],event,attendees:[{id:'booking',name:'Member',role:'model',release:{signed:false}}],focus:'booking'};
 [adminOperationNav('check-in','event'),checkInPanel(data),
  releaseAdminPanel({...data,defaults:[{role:'model',title:'Model release',body:'Default model terms',version:1,enabled:false},{role:'photographer',title:'Photographer release',body:'Default photographer terms',version:1,enabled:true}],form:{title:'Release',body:'Example',version:1,enabled:1},signatures:[]}),
  bookingOperations({id:'booking',checkinQr:'/qr',release:{title:'Release',body:'Example',source:'model',version:1,canSign:true,signed:false},releaseCopies:[{title:'Previous release',version:1,downloadUrl:'/api/operations/release-copy/booking/event/1'}]}),
  memberWaitlistPanel([{event,role:'model',status:'offered',offer_until:Date.now()+3600000}])]
 `,context);
 for(const label of ['QR Check-in','Waitlists','Release Forms','Reminders','Analytics','Inactive Accounts','Backups'])assert.ok(html[0].includes(label));
 assert.match(html[1],/checkin-focused/);
 assert.match(html[1],/data-operation-action="check-in"[^>]*disabled/);
 assert.match(html[2],/data-operation-form="release-save"/);
 assert.match(html[2],/Default model terms/);
 assert.match(html[2],/Default photographer terms/);
 assert.match(html[2],/data-operation-form="release-default-save"/);
 assert.match(html[3],/data-source="model"/);
 assert.match(html[3],/Download signed PDF/);
 assert.match(html[3],/data-operation-form="sign-release"/);
 assert.match(html[3],/electronic signature/);
 assert.match(html[4],/Claim spot/);
});

test('the sign-in eye toggles only the current password and errors sit directly below it',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={document:{addEventListener(){}},escapeHTML:String};
 const [page,toggle]=runInNewContext(source+'\n[authPage("login"),toggleLoginPassword]',context);
 assert.match(page,/type="password" autocomplete="current-password"/);
 assert.match(page,/type="button" data-login-eye aria-label="Show password"/);
 assert.match(page,/aria-describedby="login-feedback"/);
 assert.ok(page.indexOf('data-login-eye')<page.indexOf('id="login-feedback"'));
 assert.ok(page.indexOf('id="login-feedback"')<page.indexOf('type="submit"'));
 assert.equal((page.match(/class="form-message"/g)||[]).length,1);
 const input={type:'password',value:'Sample only'};
 const eye={form:{elements:{namedItem:key=>key==='password'?input:null}},setAttribute(k,v){this[k]=v;}};
 toggle(eye);
 assert.equal(input.type,'text');
 assert.equal(eye['aria-label'],'Hide password');
 toggle(eye);
 assert.equal(input.type,'password');
 assert.equal(input.value,'Sample only');
 assert.equal(eye['aria-label'],'Show password');
});

test('the sign-in lockout panel escapes names and removes expired rows on the server clock',()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const row={dataset:{lockExpires:'901000'},querySelector:()=>clock,remove(){rows.length=0;}};
 const clock={},rows=[row],count={},empty={},list={},elements={'[data-lock-count]':count,'[data-no-locks]':empty,'[data-lock-list]':list};
 const root={isConnected:true,querySelector:selector=>elements[selector],querySelectorAll:()=>rows};
 let time=5000,next;
 const context={document:{addEventListener(){}},$:()=>root,escapeHTML:s=>String(s).replaceAll('<','&lt;'),
  Date:{now:()=>time},setTimeout:fn=>{next=fn;},fixture:{accounts:[{name:'<creative>',id:'test',role:'model',email:'fixture@example.test',expires:901000,failures:5}]}};
 const html=runInNewContext(source+'\nstartLockoutClock(accountPageVersion,1000); signInLockoutPanel(fixture)',context);
 assert.match(html,/data-unlock-login="test"/);
 assert.doesNotMatch(html,/<creative>/);
 assert.equal(clock.textContent,'15:00');
 assert.equal(count.textContent,1);
 assert.equal(empty.hidden,true);
 time+=899000;next();assert.equal(clock.textContent,'0:01');
 time+=1000;next();assert.equal(count.textContent,0);
 assert.equal(empty.hidden,false);
 assert.equal(list.hidden,true);
});

test('the admin account menu keeps lockouts separate from the unread inbox',async()=>{
 const source=readFileSync(new URL('../public/account.js',import.meta.url),'utf8');
 const context={document:{addEventListener(){}},escapeHTML:String,avatar:()=>'',
  fetch:async()=>({ok:true,json:async()=>({unread:3,lockouts:{count:2,nextExpiryMs:4000}})}),
  $$:()=>[],clearTimeout(){},setTimeout:()=>0};
 const [active,empty,limited,member]=await runInNewContext(source+`
 (async()=>{
  currentUser={role:'admin',id:'test',staffPermissions:['notifications','admin-operations']};
  await refreshNotificationBadge();
  const active=accountMenu(currentUser);
  refreshLockBadge(0,0);
  return [active,accountMenu(currentUser),accountMenu({...currentUser,staffPermissions:['notifications']}),accountMenu({role:'model',id:'member'})];
 })()`,context);
 assert.match(active,/href="#admin\/lockouts"[^>]*data-lockout-alert [^>]*>.*Sign-in lockouts/);
 assert.match(active,/aria-label="2 locked accounts"/);
 assert.match(active,/aria-label="3 unread notifications"/);
 assert.match(empty,/data-lockout-alert hidden/);
 for(const menu of [limited,member])assert.doesNotMatch(menu,/data-lockout-alert|data-lockout-badge/);
});

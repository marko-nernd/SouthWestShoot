import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');

test('breadcrumbs link to parent pages and display the current page as text',()=>{
 const nav={innerHTML:''};
 const node={addEventListener(){}};
 const {renderBreadcrumbs}=runInNewContext(script+'\n({renderBreadcrumbs})',{
  document:{querySelector:id=>id==='#breadcrumbs'?nav:node,querySelectorAll:()=>[],addEventListener(){}},
  window:{addEventListener(){}}
 });
 renderBreadcrumbs('admin/destination-travel/edit/id');
 assert.match(nav.innerHTML,/<a href="\/#admin\/shoots">Manage shoots<\/a>/);
 assert.match(nav.innerHTML,/<a href="\/#admin\/destination-travel">Destination travel<\/a>/);
 assert.match(nav.innerHTML,/<span aria-current="page">Edit travel set<\/span>/);
 renderBreadcrumbs('admin/shoot-preview/id','A < & B');
 assert.match(nav.innerHTML,/<span aria-current="page">A &lt; &amp; B<\/span>/);
 renderBreadcrumbs('dashboard/payments');
 assert.match(nav.innerHTML,/<a href="\/#dashboard">Dashboard<\/a>/);
 assert.match(nav.innerHTML,/<span aria-current="page">Payments<\/span>/);
 renderBreadcrumbs('home');
 assert.equal(nav.innerHTML,'<ol role="list"><li><span aria-current="page">Home</span></li></ol>');
});

test('The Shoots archive expands eligible events and pages them newest first',()=>{
 const fixed='2026-12-11T12:00:00-07:00';
 class FixedDate extends Date {
  constructor(...args){super(...(args.length?args:[fixed]));}
  static now(){return Date.parse(fixed);}
 }
 const listeners=new Map();
 const nodes=new Map([...['#main','#year','#inquiry-form','#event-results','#shoot-archives','#archived-event-results','#archive-pagination','#shoot-archive-title'].map(id=>[id,{
  hidden:true,innerHTML:'',addEventListener(){},focus(){this.focused=true;}
 }])]);
 const context={Date:FixedDate,window:{addEventListener(){}},document:{querySelector:id=>nodes.get(id),querySelectorAll:()=>[],addEventListener:(name,fn)=>listeners.set(name,fn)}};
 const archive=runInNewContext(script+'\n({isArchivedShoot,archiveSlice,shoots,renderEvents})',context);
 assert.equal(archive.isArchivedShoot({startsAt:'2025-12-11T12:00:00-07:00'}),true);
 assert.equal(archive.isArchivedShoot({startsAt:'2025-12-11T12:00:01-07:00'}),false);
 assert.equal(archive.isArchivedShoot({startsAt:'2025-12-10T10:00:00-07:00',endsAt:'2025-12-12T12:00:00-07:00'}),false);
 assert.equal(archive.isArchivedShoot({year:'2024'}),true);
 assert.equal(archive.isArchivedShoot({year:'2025'}),false);
 runInNewContext(`events=[{id:'recent',title:'Recent event',year:'2026',startsAt:'2026-11-01',status:'archived',category:'Studio'},...Array.from({length:8},(_,index)=>({id:'old'+index,title:'Older '+index,year:'2024',startsAt:'2024-01-0'+(index+1),category:'Studio',status:'archived'}))];route='shoots';`,context);
 assert.match(archive.shoots(),/data-archive-toggle aria-expanded="false"/);
 assert.ok(!archive.shoots(true).includes('data-archive-toggle'));
 archive.renderEvents();
 assert.match(nodes.get('#event-results').innerHTML,/Recent event/);
 assert.ok(!nodes.get('#event-results').innerHTML.includes('Older '));
 const toggle={matches:selector=>selector==='[data-archive-toggle]',setAttribute(key,value){this[key]=value;}};
 const click=button=>listeners.get('click')({target:{closest:selector=>selector==='button'?button:null}});
 click(toggle);
 assert.equal(toggle['aria-expanded'],'true');
 assert.equal(nodes.get('#shoot-archives').hidden,false);
 assert.match(nodes.get('#archived-event-results').innerHTML,/Older 7/);
 assert.ok(!nodes.get('#archived-event-results').innerHTML.includes('Older 0'));
 assert.match(nodes.get('#archive-pagination').innerHTML,/Page 1 of 2/);
 click({matches:selector=>selector==='[data-archive-page]',dataset:{archivePage:'2'}});
 assert.match(nodes.get('#archived-event-results').innerHTML,/Older 0/);
 assert.equal(nodes.get('#shoot-archive-title').focused,true);
 assert.match(nodes.get('#archive-pagination').innerHTML,/Page 2 of 2/);
});

test('partner logos rotate every four seconds and advance by the visible width',()=>{
 let timer,delay,lastScroll;
 const pause={dataset:{}},controls={querySelector:()=>pause};
 const carousel={querySelector:()=>controls,matches:()=>false};
 const track={clientWidth:600,scrollWidth:800,scrollLeft:0,closest:()=>carousel,scrollTo({left}){lastScroll=left;this.scrollLeft=left;}};
 const fixture={addEventListener(){}};
 const context={
  document:{hidden:false,querySelector:selector=>selector==='[data-partner-track]'?track:fixture,querySelectorAll:()=>[],addEventListener(){}},
  window:{addEventListener(){}},matchMedia:()=>({matches:false}),clearInterval(){},
  setInterval(callback,ms){timer=callback;delay=ms;}
 };
 runInNewContext(script+'\nstartPartnerCarousel()',context);
 assert.equal(delay,4000);
 assert.equal(controls.hidden,false);
 timer();assert.equal(lastScroll,200);
 timer();assert.equal(lastScroll,0);
 pause.dataset.paused='true';timer();assert.equal(lastScroll,0);
});

test('shoot cards link to shareable full pages with guest pricing and registration',()=>{
 const node={addEventListener(){}};
 const context={
  document:{querySelector:()=>node,querySelectorAll:()=>[],addEventListener(){}},
  window:{addEventListener(){}},currentUser:null,admissionPrice:()=>5000,formatPrice:()=>'$50.00'
 };
 const {card,shootPage}=runInNewContext(script+'\n({card,shootPage})',context);
 const event={id:'desert',title:'Desert shoot',description:'Meet at the studio',location:'Phoenix',status:'published',startsAt:'2099-05-01',image:'/assets/hero.jpg',modelPriceCents:5000,photographerPriceCents:5000,availability:{remaining:4}};
 assert.match(card(event),/href="\/shoots\/desert"/);
 assert.doesNotMatch(card(event),/data-event=/);
 const details=shootPage(event);
 assert.match(details,/<h1>Desert shoot<\/h1>/);
 assert.match(details,/Meet at the studio/);
 assert.match(details,/Register to Get a Spot/);
 assert.doesNotMatch(details,/<dialog/);
 const confirmed=shootPage({...event,alreadyAttending:true,attendingModels:[{id:'model-id',name:'Hidden Name',preview:'/api/member-preview/model-id'}]});
 assert.match(confirmed,/Already attending/);
 assert.doesNotMatch(confirmed,/data-apply|Hidden Name/);
 assert.match(confirmed,/href="\/#member\/model-id"/);
 assert.match(confirmed,/src="\/api\/member-preview\/model-id"/);
 assert.match(shootPage(null),/Shoot unavailable/);
});


test('homepage slides rotate every four seconds with the video button on the first slide',()=>{
 let advance,interval;
 const button=()=>({dataset:{},classList:{toggle(){}},setAttribute(){},addEventListener(){}});
 const nodes=new Map(['#main','#year','#inquiry-form','[data-hero-film]','[data-hero-media]','#hero-title','#hero-eyebrow','#hero-kicker','#hero-caption','#video-toggle'].map(selector=>[selector,button()]));
 const context={
  document:{hidden:false,querySelector:selector=>nodes.get(selector),querySelectorAll:()=>[],addEventListener(){}},
  window:{addEventListener(){}},matchMedia:()=>({matches:false}),clearInterval(){},
  setInterval(callback,ms){advance=callback;interval=ms;}
 };
 runInNewContext(script+`
siteSlides=[{headline:'First',image:'/assets/hero.jpg',video:'/assets/hero.mp4'},{headline:'Second',image:'/assets/pool.jpg',video:'/assets/pool.mp4'}];startHeroCarousel();showSlide(0);`,context);
 assert.equal(interval,4000);
 assert.equal(nodes.get('#video-toggle').hidden,false);
 assert.doesNotMatch(runInNewContext('home()',context),/Pause slides/);
 advance();assert.equal(nodes.get('#hero-title').innerHTML,'Second');
 assert.equal(nodes.get('#video-toggle').hidden,true);
 runInNewContext('heroPaused=true',context);
 advance();assert.equal(nodes.get('#hero-title').innerHTML,'Second');
 runInNewContext('heroPaused=false',context);
 advance();assert.equal(nodes.get('#hero-title').innerHTML,'First');
 assert.equal(nodes.get('#video-toggle').hidden,false);
});

test('shoot cards place the short Arizona date and time on the flyer',()=>{
 const node={addEventListener(){}};
 const context={document:{querySelector:()=>node,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}}};
 const {card,shootDateBadge}=runInNewContext(script+'\nroute="shoots";({card,shootDateBadge})',context);
 const event={id:'desert',title:'Desert shoot',status:'published',startsAt:'2099-05-01T16:00:00Z',endsAt:'2099-05-03T19:00:00Z',image:'/assets/hero.jpg'};
 const html=card(event);
 assert.ok(html.indexOf('class="event-date-badge"')<html.indexOf('class="event-meta"'));
 assert.match(html,/May 1.{1,5}3/);
 assert.match(html,/<span>9 AM<\/span>/);
 assert.doesNotMatch(html,/class="shoot-date"/);
 assert.match(shootDateBadge({startsAt:'2099-05-01'}),/May 1/);
 assert.doesNotMatch(shootDateBadge({startsAt:'2099-05-01'}),/ AM | PM /);
 assert.match(shootDateBadge({year:'2024'}),/2024/);
 const individual=shootDateBadge({...event,schedule:[
  {date:'2099-05-01',startTime:'09:00',endTime:'12:00'},
  {date:'2099-05-03',startTime:'13:30',endTime:'17:00'}
 ]});
 assert.match(individual,/<strong>May 1<\/strong>\s*<span>9 AM<\/span>/);
 assert.match(individual,/<strong>May 3<\/strong>\s*<span>1:30 PM<\/span>/);
});

test('homepage shoot cards reuse the flyer date badge and show title, location and type on one metadata row',()=>{
 const node={addEventListener(){}};
 const context={document:{querySelector:()=>node,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}}};
 const {card,shootDateBadge}=runInNewContext(script+'\nroute="home";({card,shootDateBadge})',context);
 const event={id:'desert',title:'Desert shoot',location:'Scottsdale, AZ',category:'Studio',status:'published',startsAt:'2099-05-01T16:00:00Z',image:'/assets/hero.jpg'};
 const html=card(event);
 assert.ok(html.includes(shootDateBadge(event)));
 assert.match(html,/<div class="event-meta home-event-meta">\s*<h3><a[^>]+>Desert shoot<\/a><\/h3>\s*<span[^>]+>Scottsdale, AZ<\/span><span[^>]+>Studio<\/span>/);
 assert.doesNotMatch(html,/class="shoot-date"/);
});

test('destination details and the admin payment and attendee summary have distinct sections',()=>{
 const node={addEventListener(){}};
 const context={
  document:{querySelector:()=>node,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}},
  currentUser:{role:'admin'},formatPrice:cents=>'$'+(cents/100).toFixed(2),avatar:()=>'<span class="member-avatar"></span>'
 };
 const {shootPage,adminShootSummary}=runInNewContext(script+'\n({shootPage,adminShootSummary})',context);
 const event={category:'Destination',title:'Travel shoot',id:'travel',status:'published',startsAt:'2099-05-01',image:'/assets/hero.jpg',
  destinationTravel:{meetingPoint:'Trailhead',mapUrl:'https://example.test/map',airport:'TUS',transportation:'Carpool',arrival:'9 AM check-in',hotelName:'Desert Inn',idRequirement:'passport'}};
 const details=shootPage(event);
 assert.match(details,/icons\.svg#suitcase[^>]*\/><\/svg>Destination travel<\/h2>/);
 assert.match(details,/Trailhead/);
 assert.match(details,/9 AM check-in/);
 assert.match(details,/Desert Inn/);
 assert.match(details,/Passport/);
 assert.match(details,/href="https:\/\/example.test\/map"/);
 assert.doesNotMatch(shootPage({...event,category:'House'}),/Destination travel/);
 const preview=shootPage({...event,status:'draft',startsAt:'',schedule:[]},{preview:true});
 assert.match(preview,/Private draft preview/);
 assert.match(preview,/Dates to be announced/);
 assert.match(preview,/Desert Inn/);
 assert.doesNotMatch(preview,/Request a Spot|Admin event details|Register to Get a Spot/);
 const withBooking=shootPage({...event,beforeBooking:{included:'Two shoots',arrivalWindow:'Friday by 4 PM',
  modelPacking:'Wardrobe\nBeach shoes',photographerPacking:'Camera <bag>'}});
 assert.match(withBooking,/icons\.svg#clipboard[^>]*\/><\/svg>Before You Book<\/h2>/);
 assert.match(withBooking,/Recommended arrival \(local time\)/);
 assert.match(withBooking,/<li>Wardrobe<\/li><li>Beach shoes<\/li>/);
 assert.match(withBooking,/<li>Camera &lt;bag&gt;<\/li>/);
 assert.doesNotMatch(withBooking,/Recommended departure/);
 assert.doesNotMatch(shootPage(event),/Before You Book/);
 const admin=adminShootSummary({model:[{id:'model',name:'Example Model'}],photographer:[]},0,5375);
 assert.match(admin,/<dt>Live payments<\/dt><dd>\$0.00/);
 assert.match(admin,/<dt>Stripe test payments<\/dt><dd>\$53.75/);
 assert.match(admin,/Confirmed photographers <span>0/);
 assert.match(admin,/Confirmed models <span>1/);
 assert.match(admin,/href="\/#admin\/members\/model"/);
});


test('signed-in shoot pages show both confirmed rosters with names reserved for avatar tooltips',()=>{
 const node={addEventListener(){}};
 const event={id:'travel',title:'Travel shoot',status:'published',startsAt:'2099-05-01',image:'/assets/hero.jpg',
  alreadyAttending:true,attendingModels:[{id:'old-public-circle',avatar:'photo'}]};
 const context={
  document:{querySelector:()=>node,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}},
  currentUser:{role:'model'},avatar:user=>`<img src="/media/${user.profile.avatar}" alt="">`
 };
 const {shootPage,shootRosters,shootRosterAvatars}=runInNewContext(script+'\n({shootPage,shootRosters,shootRosterAvatars})',context);
 assert.match(shootPage(event),/data-shoot-member-roster/);
 assert.doesNotMatch(shootPage(event),/old-public-circle|Admin event details/);
 context.currentUser.role='photographer';
 assert.match(shootPage(event),/data-shoot-member-roster/);
 const both=shootRosters({model:[{id:'model-123',name:'Example Model',avatar:'photo'}],photographer:[]});
 assert.match(both,/Confirmed models <span>1/);
 assert.match(both,/Confirmed photographers <span>0/);
 const row=shootRosterAvatars([{id:'model-123',name:'Example Model',avatar:'photo'}]);
 assert.match(row,/href="\/#member\/model-123"/);
 assert.match(row,/aria-haspopup="dialog"/);
 assert.match(row,/src="\/media\/photo"/);
 assert.match(row,/<span class="shoot-roster-name" aria-hidden="true">Example Model<\/span>/);
});


test('published appearance settings apply the global palette and font families',()=>{
 const css=new Map(),child={addEventListener(){}},branding={title:'Desert Creatives',
  colors:{background:'#111122',surface:'#223344',paper:'#fafafa',accent:'#ffa955'},
  fonts:{headings:'Georgia',body:'System UI',navigation:'Arial',labels:'Verdana'}};
 const context={branding,document:{documentElement:{style:{setProperty:(key,val)=>css.set(key,val)}},
  querySelector:selector=>selector==='#main'||selector==='#year'||selector==='#inquiry-form'?child:null,
  querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}}};
 assert.equal(runInNewContext(script+'\nsiteSettings.branding=branding;applySiteAppearance();siteTitle()',context),'Desert Creatives');
 assert.equal(css.get('--orange'),'#ffa955');
 assert.equal(css.get('--panel'),'#223344');
 assert.equal(css.get('--font-headings'),'Georgia, serif');
 assert.equal(css.get('--font-labels'),'Verdana, sans-serif');
});

test('success, warning, and danger notifications display for four seconds',()=>{
 const stub={addEventListener(){}},icon={},label={},message={};
 const toast={
  dataset:{},hidden:true,open:false,
  querySelector:selector=>({'[data-toast-icon]':icon,'[data-toast-label]':label,'[data-toast-message]':message})[selector],
  matches:()=>toast.open,showPopover(){this.open=true;},hidePopover(){this.open=false;}
 };
 let latestTimer=0,delay;
 const pending=new Map();
 const context={
  document:{querySelector:selector=>selector==='.toast'?toast:stub,querySelectorAll:()=>[],addEventListener(){}},
  window:{addEventListener(){}},
  setTimeout(callback,ms){delay=ms;pending.set(++latestTimer,callback);return latestTimer;},
  clearTimeout(id){pending.delete(id);}
 };
 const notify=runInNewContext(script+'\nnotify',context);
 for(const [tone,title] of [['success','Success'],['warning','Warning'],['danger','Error']]){
  notify('Test '+tone,tone);
  assert.equal(toast.hidden,false);
  assert.equal(toast.open,true);
  assert.equal(toast.dataset.tone,tone);
  assert.equal(label.textContent,title);
  assert.equal(message.textContent,'Test '+tone);
  assert.equal(delay,4000);
  assert.equal(pending.size,1);
 }
 pending.get(latestTimer)();
 assert.equal(toast.open,false);
 assert.equal(toast.hidden,true);
 notify('Dismiss me');
 runInNewContext('dismissToast()',context);
 assert.equal(toast.hidden,true);
 assert.equal(pending.has(latestTimer),false);
});


test('the community editor and public section use the same image, framing, and text',()=>{
 const node={addEventListener(){}};
 const context={document:{querySelector:()=>node,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}}};
 const {communityBlock}=runInNewContext(script+'\n({communityBlock})',context);
 const settings={communityImage:'/media/testphoto',communityImageAlt:'Studio "portrait"',communityImagePosition:'top',communityTitle:'Make connections',communityAccent:'Together',communityCopy:'An introduction'};
 for(const editing of [false,true]){
  const html=communityBlock(settings,editing);
  assert.match(html,/data-position="top"/);
  assert.match(html,/src="\/media\/testphoto" alt="Studio &quot;portrait&quot;"/);
  assert.match(html,/Make connections/);
  assert.equal(html.includes('data-select-community-file'),editing);
 }
});


test('portfolio photos open one viewer and advance by buttons or arrow keys',()=>{
 const nodes=new Map(['#main','#year','#inquiry-form','#media-content','#media-dialog'].map(key=>[key,{
  innerHTML:'',open:false,addEventListener(){},showModal(){assert.equal(this.open,false);this.open=true;}
 }]));
 const photo={},title={},position={};
 nodes.get('#media-content').querySelector=key=>({'img':photo,'#media-title':title,'[data-portfolio-position]':position})[key];
 const listeners=new Map();
 const context={document:{querySelector:key=>nodes.get(key),querySelectorAll:()=>[],addEventListener:(name,callback)=>listeners.set(name,callback)},window:{addEventListener(){}}};
 runInNewContext(script,context);
 const gallery={querySelectorAll:()=>thumbnails};
 const thumbnails=[1,2,3,4].map(n=>({
  dataset:{viewPortfolio:'upload-'+n,photoTitle:'Portfolio photo '+n},closest:()=>gallery,matches:selector=>selector==='[data-view-portfolio]'
 }));
 const click=button=>listeners.get('click')({target:{closest:selector=>selector==='button'?button:null}});
 click(thumbnails[0]);
 assert.equal(nodes.get('#media-dialog').open,true);
 assert.match(nodes.get('#media-content').innerHTML,/src="\/media\/upload-1"/);
 assert.match(nodes.get('#media-content').innerHTML,/Next photo/);
 click({dataset:{portfolioStep:'1'},matches:selector=>selector==='[data-portfolio-step]'});
 assert.equal(photo.src,'/media/upload-2');
 assert.equal(position.textContent,'2 / 4');
 listeners.get('keydown')({key:'ArrowLeft',preventDefault(){}});
 assert.equal(photo.src,'/media/upload-1');
 listeners.get('keydown')({key:'ArrowLeft',preventDefault(){}});
 assert.equal(photo.src,'/media/upload-4');
 assert.equal(title.textContent,'Portfolio photo 4');
});

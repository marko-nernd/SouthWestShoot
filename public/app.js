const uiIcon=name=>`<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${name}"/></svg>`;
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const main = $('#main');
let events = [
 {id:'turkey',title:'Turkey Thong 2',category:'Studio',year:'2024',image:'flyer-turkey.jpg',description:'An original Southwest Shoot studio event. Explore the flyer from the archive and get in touch about future shoots.',source:'https://southwestshoot.com/spring-studio-shoot/'},
 {id:'spring',title:'Spring Studio Shoot',category:'Studio',year:'2024',image:'flyer-spring.jpg',description:'A look back at Southwest Shoot’s spring studio production. Original event flyer from the Southwest Shoot media library.',source:'https://southwestshoot.com/wp-content/uploads/2024/02/SpringShoot.jpg'},
 {id:'frosty',title:'Frosty Thong',category:'Seasonal',year:'2023',image:'flyer-frosty.jpg',description:'A seasonal production from the Southwest Shoot archive. View the original flyer and connect with the team for new dates.',source:'https://southwestshoot.com/wp-content/uploads/2023/12/Frosty-Thong.jpg'}
];
const media = [
 {id:'mountain',title:'South Mountain',type:'Film',image:'hero.jpg',video:'hero.mp4',caption:'On location in the Arizona desert.'},
 {id:'pool',title:'Poolside, Southwest style',type:'Film',image:'pool.jpg',video:'pool.mp4',caption:'An original Southwest Shoot film from the archive.'},
 {id:'studio',title:'Inside the studio',type:'Photo',image:'studio.jpg',caption:'Electric Eye Studios, from the Southwest Shoot location archive.'},
 {id:'portrait',title:'In the frame',type:'Photo',image:'portrait.jpg',caption:'Photography from the Southwest Shoot archive.'},
 ...events.map(e=>({id:e.id,title:e.title,type:'Flyer',image:e.image,caption:`Original event flyer · ${e.year} · Past event`}))
];
let saved;
try {saved = new Set(JSON.parse(localStorage.getItem('sw-saved') || '[]').filter(id => typeof id === 'string'));} catch {saved = new Set();}
let route = '', category = 'All shoots', search = '', toastTimer;
let siteSlides,heroSlideIndex=0,heroTimer,heroPaused=false;
const arrow = '<span aria-hidden="true">↗</span>';
let sitePartners=[],partnerTimer,partnerResize;
function partners() {
 if(!sitePartners.length)return '';
 return `<section class="partner-carousel" aria-labelledby="partner-title"><div class="partner-header"><h2 id="partner-title">In good company</h2>
  <div class="partner-controls" data-partner-controls hidden>
   <button class="quiet-button" type="button" data-partner-slide="-1" aria-label="Previous partners">‹</button>
   <button class="quiet-button" type="button" data-partner-pause>Pause</button>
   <button class="quiet-button" type="button" data-partner-slide="1" aria-label="Next partners">›</button>
  </div></div>
  <div class="partner-track" data-partner-track${Number.isInteger(partnerColumns)?` style="--chosen-partner-columns:${partnerColumns}"`:''}>${sitePartners.map(logo=>`<div class="partner-icon"><img src="${escapeHTML(asset(logo.image))}" alt="${escapeHTML(logo.name)}" loading="lazy"></div>`).join('')}</div>
 </section>`;
}
function movePartnerCarousel(track,direction) {
 const max=track.scrollWidth-track.clientWidth;
 if(max<=1)return;
 const end=track.scrollLeft>=max-2,start=track.scrollLeft<2;
 const next=direction>0?(end?0:Math.min(max,track.scrollLeft+track.clientWidth)):(start?max:Math.max(0,track.scrollLeft-track.clientWidth));
 track.scrollTo({left:next,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
function startPartnerCarousel() {
 clearInterval(partnerTimer);
 partnerResize?.disconnect();
 const track=$('[data-partner-track]');
 if(!track)return;
 const carousel=track.closest('.partner-carousel');
 const controls=$('[data-partner-controls]',carousel),pause=$('[data-partner-pause]',controls);
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 pause.dataset.paused=String(reducedMotion.matches);
 pause.textContent=reducedMotion.matches?'Play':'Pause';
 const updateControls=()=>{controls.hidden=track.scrollWidth-track.clientWidth<=1;};
 updateControls();
 if(typeof ResizeObserver==='function'){
  partnerResize=new ResizeObserver(updateControls);
  partnerResize.observe(track);
 }
 partnerTimer=setInterval(()=>{
  if(!document.hidden&&!controls.hidden&&pause.dataset.paused!=='true'&&!carousel.matches(':hover, :focus-within'))movePartnerCarousel(track,1);
 },4000);
}
const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const asset=v=>v?.startsWith('/')?v:'assets/'+v;
let siteSettings={headline:'Create something',accent:'out here.',intro:'Bring your camera. Bring your ideas. Find your people in the Southwest.',communityTitle:'Less scrolling.',communityAccent:'More creating.',communityCopy:'A place for models and photographers to meet, make work, and build something together.',contactEmail:'southwestshoot@gmail.com'};
let modelAttributes=[];
let priceRole=null,sitePaymentsEnabled=false,sitePaymentsTestMode=false,siteMaintenance=false,partnerColumns=null;
const siteFontFamilies={
 Barlow:'Barlow, Arial, sans-serif',Arial:'Arial, sans-serif',Georgia:'Georgia, serif',
 'System UI':'system-ui, sans-serif','Courier New':'"Courier New", monospace',Verdana:'Verdana, sans-serif'
};
function siteTitle(){return siteSettings.branding?.title??'Southwest Shoot';}
function brandText(value){return String(value??'').replace(/\bSouthwest Shoot\b/gi,()=>siteTitle());}
const brandHtml=value=>escapeHTML(brandText(value));
function readableText(hex) {
 const channels=hex.slice(1).match(/../g).map(value=>parseInt(value,16)/255);
 const luminance=channels.reduce((total,value,index)=>total+[0.2126,0.7152,0.0722][index]*
  (value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4),0);
 return luminance>0.179?'#121619':'#f5f2eb';
}
function applyBrandingTokens(style,branding) {
 const {background,surface,paper,accent}=branding.colors;
 for(const [token,value] of Object.entries({ink:background,panel:surface,paper,orange:accent,
  'text-on-page':readableText(background),'text-on-paper':readableText(paper),'text-on-accent':readableText(accent)})){
  style.setProperty('--'+token,value);
 }
 for(const [type,font] of Object.entries(branding.fonts))style.setProperty('--font-'+type,siteFontFamilies[font]);
}
const defaultSiteLogo='/assets/logo.png';
function applySiteAppearance() {
 const branding=siteSettings.branding;
 if(!branding)return;
 applyBrandingTokens(document.documentElement.style,branding);
 $('meta[name="theme-color"]')?.setAttribute('content',branding.colors.background);
 const title=siteTitle(),brand=$('.brand'),footer=$('.footer-brand');
 const favicon=$('link[rel="icon"]'),faviconUrl=siteSettings.siteFavicon||'/assets/favicon.svg';
 favicon?.setAttribute('href',faviconUrl);
 $('meta[name="description"]')?.setAttribute('content',title+' brings models and photographers together. Explore shoots, watch films, and connect with the Arizona creative community.');
 brand?.setAttribute('aria-label',title+' home');
 const logo=$('.brand img'),logoUrl=siteSettings.siteLogo||defaultSiteLogo;
 if(logo){
  logo.setAttribute('alt',title);
  logo.setAttribute('src',logoUrl);
  if(logoUrl!==defaultSiteLogo)logo.setAttribute('data-custom-logo','');
  else logo.removeAttribute?.('data-custom-logo');
 }
 if(footer&&title!=='Southwest Shoot'){
  const words=title.split(/\s+/),last=words.pop();
  footer.innerHTML=escapeHTML(words.join(' '))+(words.length?' ':'')+`<span>${escapeHTML(last)}</span>`;
 }else if(footer)footer.innerHTML='SOUTHWEST <span>SHOOT.</span>';
 $$('[data-site-title]').forEach(element=>element.textContent=title);
}
async function loadPublic(){const data=await api('/api/public');events=data.events;modelAttributes=data.modelAttributes??[];priceRole=data.priceRole;sitePaymentsEnabled=data.paymentsEnabled;sitePaymentsTestMode=data.paymentsTestMode;shootServiceFee=data.serviceFeeCents;shootProcessingRate=data.processingFeeRate;sitePartners=data.partners??[];partnerColumns=data.partnerColumns;siteMaintenance=data.maintenance===true;updateMaintenanceNotice();siteSettings=data.settings;siteSlides=data.slides;applySiteAppearance();}
function updateMaintenanceNotice() {
 const notice=$('#maintenance-notice');
 if(!notice)return;
 notice.hidden=!siteMaintenance;
 if(siteMaintenance)notice.textContent='Maintenance in progress. You can browse, but sign-ups, bookings, and account changes are paused.';
}
const usd = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD'});
const formatPrice = cents => usd.format(Number(cents)/100);
const shootLocalZone=event=>event.timeZone||'America/Phoenix';
const shootDateOnly=value=>/^\d{4}-\d{2}-\d{2}$/.test(value);
const eventDate=event=>event.startsAt?new Intl.DateTimeFormat('en-US',shootDateOnly(event.startsAt)
 ?{dateStyle:'medium',timeZone:'UTC'}
 :{dateStyle:'medium',timeStyle:'short',timeZone:shootLocalZone(event)}).format(new Date(event.startsAt)):event.year;
const admissionPrice = (event, role) => (role === 'photographer' ? event.photographerPriceCents : event.modelPriceCents) ?? event.priceCents ?? 0;
const admissionLabel = cents => cents ? formatPrice(cents) : 'Free';
let shootServiceFee=250,shootProcessingRate=0.025;
function shootRolePrices(event) {
 return `<p class="shoot-role-prices">Photographers <strong>${admissionLabel(admissionPrice(event,'photographer'))}</strong> · Models <strong>${admissionLabel(admissionPrice(event,'model'))}</strong></p>`;
}
function shootAdmission(event,includeVilla=false) {
 if(priceRole!==currentUser?.role)return '<p>Admission pricing is temporarily unavailable.</p>';
 if (!Number.isInteger(event.admissionCents)) return '<p>Admission pricing is temporarily unavailable.</p>';
 const admission=event.admissionCents,villa=includeVilla?event.villaOffer?.priceCents:null;
 const subtotal=admission+(villa??0),processing=Math.round(subtotal*shootProcessingRate);
 return `<dl class="shoot-price">
  <div class="shoot-price-admission"><dt>${roleLabel(currentUser.role)} admission</dt><dd>${admissionLabel(admission)}</dd></div>
  ${villa!=null?`<div><dt>Host villa lodging</dt><dd>${formatPrice(villa)}</dd></div><div><dt>Subtotal</dt><dd>${formatPrice(subtotal)}</dd></div>`:''}
  ${subtotal?`<div><dt>Service fee</dt><dd>${formatPrice(shootServiceFee)}</dd></div>
  <div><dt>Processing fee (${new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:2}).format(shootProcessingRate)})</dt><dd>${formatPrice(processing)}</dd></div>
  <div class="shoot-price-total"><dt>Total</dt><dd>${formatPrice(subtotal+shootServiceFee+processing)}</dd></div>`:''}
 </dl>`;
}
function shootVillaOption(event){
 const offer=event.villaOffer;
 if(!offer)return '';
 if(!offer.remaining)return '<p class="help-copy">Host villa lodging is sold out for your role.</p>';
 return `<label class="shoot-villa-option"><input type="checkbox" data-include-villa="${escapeHTML(event.id)}">
  <span class="villa-option-label">${uiIcon('villa')}Add host villa lodging <strong>${formatPrice(offer.priceCents)}</strong>
   <small>${offer.remaining} ${offer.remaining===1?'spot':'spots'} available</small></span></label>`;
}
const eventDateMarkup = event => event.startsAt
 ? `<time datetime="${escapeHTML(event.startsAt)}">${escapeHTML(eventDate(event))}</time>`
 : escapeHTML(event.year);
const shootClock=timeZone=>new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone});
const shootBadgeDay=timeZone=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone});
const shootWallClock=shootClock('UTC');
const shootWallBadgeDay=shootBadgeDay('UTC');
const shootScheduleDay=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
function eventScheduleMarkup(event) {
 if(!event.schedule?.length)return eventDateMarkup(event);
 return `<ul class="shoot-schedule">${event.schedule.map(day=>{
  const start=new Date(`${day.date}T${day.startTime}:00Z`);
  const end=new Date(`${day.date}T${day.endTime}:00Z`);
  return `<li><time datetime="${escapeHTML(day.date)}">${shootScheduleDay.format(start)}</time><span>${shootWallClock.format(start)}–${shootWallClock.format(end)} local</span></li>`;
 }).join('')}</ul>`;
}
function shootDateBadge(event) {
 if(event.schedule?.length>1){
  const shown=event.schedule.slice(0,3),remaining=event.schedule.length-shown.length;
  return `<div class="event-date-badge event-date-badge-days">${shown.map(day=>{
   const localStart=`${day.date}T${day.startTime}`;
   const start=new Date(localStart+':00Z');
   return `<time datetime="${escapeHTML(localStart)}"><strong>${shootWallBadgeDay.format(start)}</strong>
    <span>${shootWallClock.format(start).replace(':00','')}</span></time>`;
  }).join('')}${remaining?`<span>+${remaining} ${remaining===1?'date':'dates'}</span>`:''}</div>`;
 }
 const startValue=event.startsAt,dateOnly=shootDateOnly(startValue);
 const start=new Date(startValue);
 if(!startValue||!Number.isFinite(start.getTime())){
  return event.year?`<span class="event-date-badge"><strong>${escapeHTML(event.year)}</strong></span>`:'';
 }
 const zone=dateOnly?'UTC':shootLocalZone(event),day=shootBadgeDay(zone);
 const end=new Date(event.endsAt);
 const date=Number.isFinite(end.getTime())&&end>start?day.formatRange(start,end):day.format(start);
 const time=dateOnly?'':shootClock(zone).format(start).replace(':00','');
 return `<time class="event-date-badge" datetime="${escapeHTML(startValue)}">
  <strong>${escapeHTML(date)}</strong>
  ${time?`<span>${escapeHTML(time)}</span>`:''}
 </time>`;
}
const isOpen=e=>e.status==='published'&&Date.parse(e.startsAt)>Date.now();
function shootAvailability(event) {
 const {remaining,modelFull,photographerFull}=event.availability??{};
 return `<ul class="shoot-availability">
  ${Number.isInteger(remaining) && remaining>0 ? `<li>${remaining} ${remaining===1?'spot':'spots'} left</li>` : ''}
  ${modelFull ? '<li class="shoot-sold-out">No more model spots left.</li>' : ''}
  ${photographerFull ? '<li class="shoot-sold-out">No more photographer spots left.</li>' : ''}
 </ul>`;
}
const profileHref=person=>escapeHTML(person.profileUrl||'/#member/'+encodeURIComponent(person.id));
function confirmedModelCircles(event) {
 const models=event.attendingModels?.filter(Boolean);
 if(!models?.length)return '';
 return `<div class="confirmed-models"><div class="confirmed-model-circles">${models.map(model=>{
  const source=model.avatar?'/media/'+encodeURIComponent(model.avatar):model.preview;
  const image=source?`<img src="${escapeHTML(source)}" alt="" loading="lazy">`:'•';
  return `<a class="confirmed-model-circle" href="${profileHref(model)}" aria-label="View attending model’s profile">${image}</a>`;
 }).join('')}</div><span>Models attending</span></div>`;
}
const shootUrl=id=>'/shoots/'+encodeURIComponent(id);
function card(event) {
 const past=!isOpen(event),url=shootUrl(event.id);
 const inHome=route==='home',dateOnFlyer=inHome||route==='shoots';
 const title=brandHtml(event.title),location=(event.location?brandHtml(event.location):escapeHTML(siteTitle())),type=escapeHTML(event.category);
 const isSaved=saved.has(event.id);
 return `<article class="event-card">
  <div class="event-image">
   <a href="${url}" aria-label="View ${title} details"><img src="${escapeHTML(asset(event.image))}" alt="${title} event flyer" loading="lazy"></a>
   ${dateOnFlyer?shootDateBadge(event):''}
   <span class="tag">${past?'Past shoot · '+escapeHTML(event.year):event.availability?.remaining===0?'Shoot is full':'Accepting requests'}</span>
   <button class="save-button" data-save="${escapeHTML(event.id)}" aria-label="${isSaved?'Unsave':'Save'} ${title}" aria-pressed="${isSaved}">${isSaved?'♥':'♡'}</button>
  </div>
  ${inHome?`<div class="event-meta home-event-meta">
   <h3><a href="${url}" title="${title}">${title}</a></h3>
   <span title="${location}">${location}</span><span title="${type}">${type}</span>
  </div>`:`<div class="event-meta"><span>${type}${past?' / Archive':''}</span><span>${location}</span></div>
   ${dateOnFlyer?'':`<div class="shoot-date">${eventScheduleMarkup(event)}</div>`}
   <h3><a href="${url}">${title}</a></h3>`}
  <div class="event-bottom">${past?'<span>Models + photographers</span>':shootAvailability(event)}<a href="${url}">${past?'View the flyer':'View shoot'} ↗</a></div>
  ${confirmedModelCircles(event)}
 </article>`;
}
function cta(){return `<section class="cta-strip"><div><h2>You bring the vision.<br>We’ll find the light.</h2><p>Models, photographers, and good company. There’s room for you here.</p></div><button class="button" data-inquire>Let’s create together ${arrow}</button></section>`;}
const defaultCommunityPhoto='/assets/studio.jpg';
const defaultCommunityPhotoAlt='Photography studio with an infinity wall';
function communityBlock(settings,editing=false){
 const photo=escapeHTML(asset(settings.communityImage||defaultCommunityPhoto));
 const position=escapeHTML(settings.communityImagePosition||'center');
 return `<div class="community">
  <div class="community-image" data-position="${position}">
   <img src="${photo}" alt="${escapeHTML(settings.communityImageAlt??defaultCommunityPhotoAlt)}" loading="lazy">
   <span>BUILT AROUND THE PEOPLE BEHIND THE WORK</span>
   ${editing?'<button type="button" class="community-change-image" data-select-community-file>Replace image</button>':''}
  </div>
  <div class="community-copy">
   <p class="eyebrow"><span class="dot"></span> THIS IS ${escapeHTML(siteTitle())}</p>
   <h2><span data-preview-community="communityTitle">${brandHtml(settings.communityTitle)}</span><br><em data-preview-community="communityAccent">${brandHtml(settings.communityAccent)}</em></h2>
   <p data-preview-community="communityCopy">${brandHtml(settings.communityCopy)}</p>
   <p>Come to create content, learn more about photography, or connect with people who share your passion. From studio sets to desert light, it starts with showing up.</p>
   ${editing?`<span class="text-button">Find your people ${arrow}</span>`:`<a class="text-button" href="#members">Find your people ${arrow}</a>`}
  </div>
 </div>`;
}
function community(){return `<section class="section">${communityBlock(siteSettings)}${partners()}</section>`;}
function heroTitle(slide) {
 return brandHtml(slide.headline)+(slide.accent?`<br><em>${brandHtml(slide.accent)}</em>`:'');
}
function heroMedia(slide) {
 if(!slide?.image)return '';
 const image=escapeHTML(asset(slide.image));
 return slide.video
  ? `<video class="hero-media" poster="${image}" src="${escapeHTML(asset(slide.video))}" muted loop playsinline preload="metadata" aria-hidden="true"></video>`
  : `<img class="hero-media" src="${image}" alt="">`;
}
function home(){
 const slides=siteSlides??[];
 const slide=slides[0]??siteSettings;
 return `<section class="hero" aria-label="${escapeHTML(siteTitle())} highlights">
 <div data-hero-media>${heroMedia(slide)}</div><div class="hero-shade"></div>
 <div class="hero-copy"><p class="eyebrow" id="hero-kicker" ${slide.eyebrow?'':'hidden'}><span class="dot"></span><span id="hero-eyebrow">${brandHtml(slide.eyebrow)}</span></p>
 <h1 id="hero-title">${heroTitle(slide)}</h1><p>${brandHtml(siteSettings.intro)}</p>
 <div class="hero-buttons"><a class="button" href="#shoots">Explore the shoots ${arrow}</a><button class="text-button" data-hero-film ${slide.video?'':'hidden'}><span aria-hidden="true">▷</span> Watch the film</button></div></div>
 <span class="hero-side">MODELS + PHOTOGRAPHERS + COMMUNITY</span>
 <div class="hero-bottom"><span class="hero-caption" id="hero-caption">${brandHtml(slide.caption)}</span>
  <div class="hero-controls">${slides.length>1?slides.map((item,index)=>`<button class="slide-dot ${index===0?'active':''}" data-slide="${index}" aria-label="Show ${brandHtml(item.headline)}" aria-pressed="${index===0}">${String(index+1).padStart(2,'0')}</button>`).join(''):''}
   <button id="video-toggle" ${slide.video?'':'hidden'} aria-label="Play background video">▶</button></div>
 </div></section><div class="ticker"><span>MADE IN THE SOUTHWEST</span><b aria-hidden="true">✳</b><span>BUILT FOR THE CREATIVE COMMUNITY</span><b aria-hidden="true">✳</b><span>MAKE YOUR NEXT CONNECTION</span></div><section class="section light"><div class="section-head"><div><p class="eyebrow">GOOD LIGHT. GOOD COMPANY.</p><h2>Every shoot has a story.</h2></div><p>A look back at the shoots that brought us together. Find your inspiration for the next one.</p></div><div class="event-grid">${[...events].sort((a,b)=>Number(isOpen(b))-Number(isOpen(a))).slice(0,3).map(card).join('')}</div></section>${community()}${cta()}`;}
const archivePageSize=6;
let archivesOpen=false,archivePage=1;
function shootEnd(event) {
 return [event.endsAt,event.startsAt,`${event.year}-12-31T23:59:59-07:00`].map(value=>Date.parse(value)).find(Number.isFinite)??NaN;
}
function isArchivedShoot(event,now=new Date()) {
 const cutoff=new Date(now),month=cutoff.getUTCMonth();
 cutoff.setUTCFullYear(cutoff.getUTCFullYear()-1);
 if(cutoff.getUTCMonth()!==month)cutoff.setUTCDate(0);
 return shootEnd(event)<=cutoff.getTime();
}
function archiveSection() {
 return `<div class="shoot-archive"><button class="chip archive-toggle" type="button" data-archive-toggle aria-expanded="${archivesOpen}" aria-controls="shoot-archives">Archives <span aria-hidden="true">⌄</span></button>
 <section id="shoot-archives" aria-labelledby="shoot-archive-title" ${archivesOpen?'':'hidden'}>
  <h2 id="shoot-archive-title" tabindex="-1">Archived shoots</h2>
  <div class="event-grid" id="archived-event-results"></div>
  <div id="archive-pagination"></div>
 </section></div>`;
}
function shoots(isSaved=false){return `<section class="page-heading"><p class="eyebrow"><span class="dot"></span> ${isSaved?'YOUR COLLECTION':'SHOOTS & EXPERIENCES'}</p><h1>${isSaved?'Keep the inspiration.':'Find your next <em>shoot.</em>'}</h1><p>${isSaved?'Your saved shoots, kept on this device. Revisit a flyer or reach out about a future production.':'Explore upcoming shoots, request a spot, and revisit past productions.'}</p></section><section class="section light" style="padding-top:35px"><div class="toolbar"><div class="filters" aria-label="Filter shoots">${['All shoots',...new Set(events.map(e=>e.category))].map(c=>`<button class="chip ${category===c?'active':''}" data-category="${escapeHTML(c)}" aria-pressed="${category===c}">${escapeHTML(c)}</button>`).join('')}</div><label><span class="visually-hidden">Search shoots</span><input class="search" type="search" placeholder="Search the shoots…" value="" id="event-search"></label></div><div class="event-grid" id="event-results"></div>${!isSaved&&events.some(event=>isArchivedShoot(event))?archiveSection():''}</section>${cta()}`;}
function matchesShootFilters(event) {
 return (category==='All shoots'||event.category===category)&&event.title.toLowerCase().includes(search.trim().toLowerCase());
}
function archiveSlice(list,page) {
 const ordered=[...list].sort((a,b)=>shootEnd(b)-shootEnd(a));
 const pages=Math.max(1,Math.ceil(ordered.length/archivePageSize));
 const current=Math.min(Math.max(1,page),pages);
 return {current,pages,items:ordered.slice((current-1)*archivePageSize,current*archivePageSize)};
}
function renderArchiveResults() {
 const results=$('#archived-event-results');
 if(!results||!archivesOpen)return;
 const list=events.filter(event=>isArchivedShoot(event)&&matchesShootFilters(event));
 const {current,pages,items}=archiveSlice(list,archivePage);
 archivePage=current;
 results.innerHTML=items.length?items.map(card).join(''):'<div class="empty"><p>No archived shoots match your search.</p></div>';
 $('#archive-pagination').innerHTML=pages>1?`<nav class="archive-pagination" aria-label="Archive pages">
  <button class="chip" type="button" data-archive-page="${current-1}" ${current===1?'disabled':''}>Previous</button>
  <span aria-live="polite">Page ${current} of ${pages}</span>
  <button class="chip" type="button" data-archive-page="${current+1}" ${current===pages?'disabled':''}>Next</button>
 </nav>`:'';
}
function renderEvents() {
 const list=events.filter(event=>matchesShootFilters(event)&&(route==='saved'?saved.has(event.id):!isArchivedShoot(event)))
  .sort((a,b)=>Number(isOpen(b))-Number(isOpen(a)));
 const emptyHeading=route==='saved'&&!saved.size?'A little inspiration, saved.':'No shoots found.';
 const emptyCopy=route==='saved'&&!saved.size?'Tap the heart on a shoot to keep it here.':route==='shoots'&&events.some(event=>isArchivedShoot(event)&&matchesShootFilters(event))?'Browse the archives below for older shoots.':'Try another search or filter.';
 $('#event-results').innerHTML=list.length?list.map(card).join(''):`<div class="empty"><h2>${emptyHeading}</h2><p>${emptyCopy}</p>${route==='saved'?`<a class="button" href="#shoots">Browse all shoots ${arrow}</a>`:''}</div>`;
 if(route==='shoots')renderArchiveResults();
}
function updateCount(){$$('.saved-count').forEach(e=>e.textContent=saved.size);}
const breadcrumbPages={
 shoots:'The shoots', members:'Creatives', about:'Our community', saved:'Saved shoots',
 login:'Sign in', signup:'Join the community', support:'Support', 'verify-email':'Verify email', 'confirm-email-change':'Confirm email change',
 'forgot-password':'Forgot password', reset:'Reset password', 'mobile-payment':'Return to the app', invoice:'Shoot request', checkout:'Checkout'
};
const workspaceBreadcrumbs={
 admin:{lockouts:'Sign-in lockouts',operations:'Operations','tester-invites':'Tester invites',staff:'Staff access',members:'Members & approvals',shoots:'Manage shoots',requests:'Attendance requests',payments:'Payments',
  notifications:'Notifications',website:'Website content',media:'Media',settings:'Settings',emails:'Email templates',api:'API',activity:'Activity log',security:'My password'},
 dashboard:{waitlists:'My waitlists',releases:'Release forms',profile:'My profile',preview:'Public profile preview',portfolio:'Manage photos',requests:'My Shoots',payments:'Payments',
  collaborations:'Collaborations',notifications:'Messages',security:'Account settings'}
};
function breadcrumbTrail(hash,title=''){
 const [view,sub,detail]=hash.split('/');
 const crumbs=[['Home','/#home']];
 if(view==='shoot'||view==='member'){
  const parent=view==='shoot'?'shoots':'members';
  crumbs.push([breadcrumbPages[parent],'/#'+parent],[title||(view==='shoot'?'Shoot details':'Creative profile')]);
 }else if(view==='admin'||view==='dashboard'){
  const pages=workspaceBreadcrumbs[view],base='/#'+view;
  crumbs.push([view==='admin'?'Admin':'Dashboard',base]);
  if(view==='admin'&&['destination-travel','shoot-preview'].includes(sub)){
   crumbs.push([pages.shoots,base+'/shoots']);
   if(sub==='shoot-preview')crumbs.push([title||'Draft preview']);
   else{
    crumbs.push(['Destination travel',base+'/destination-travel']);
    const travelActions={new:'New travel set',edit:'Edit travel set',duplicate:'Duplicate travel set',from:'Copy shoot travel'};
    if(Object.hasOwn(travelActions,detail))crumbs.push([travelActions[detail]]);
   }
  }else if(Object.hasOwn(pages,sub)){
   crumbs.push([pages[sub],base+'/'+sub]);
   if(view==='admin'&&sub==='activity'&&detail==='person')crumbs.push([title||'Activity history']);
   if(view==='admin'&&sub==='media'&&detail==='assets')crumbs.push(['Assets']);
   if(view==='admin'&&sub==='settings'&&detail==='maintenance')crumbs.push(['Maintenance Mode']);
   if(sub==='notifications'&&detail==='thread')crumbs.push(['Conversation']);
   if(view==='admin'&&sub==='members'&&detail)crumbs.push([title||'Member profile']);
   if(view==='dashboard'&&sub==='requests'&&['ratings','pending','past'].includes(detail)){
    crumbs.push([{ratings:'Pending ratings',pending:'Pending',past:'Past'}[detail]]);
   }
   if(view==='admin'&&sub==='operations'&&detail)crumbs.push([({'check-in':'QR Check-in',waitlists:'Waitlists',releases:'Release Forms',reminders:'Reminders',analytics:'Profit & Analytics',schedule:'Schedules',reliability:'Reliability',referrals:'Referrals',campaigns:'Campaigns',tests:'Test center',inactive:'Inactive Accounts',backups:'Backups'})[detail]||'Operations']);
  }
 }else if(Object.hasOwn(breadcrumbPages,view)){
  if(view==='forgot-password'||view==='reset')crumbs.push([breadcrumbPages.login,'/#login']);
  if(view==='invoice'||view==='checkout')crumbs.push(['My Shoots','/#dashboard/requests']);
  crumbs.push([breadcrumbPages[view]]);
 }
 return crumbs;
}
function renderBreadcrumbs(hash,title){
 const nav=$('#breadcrumbs');
 if(!nav)return;
 const crumbs=breadcrumbTrail(hash,title);
 nav.innerHTML='<ol role="list">'+crumbs.map(([label,href],index)=>{
  const text=escapeHTML(label);
  return '<li>'+(index===crumbs.length-1?'<span aria-current="page">'+text+'</span>':'<a href="'+href+'">'+text+'</a>')+'</li>';
 }).join('')+'</ol>';
}
function render(){stopStripeCheckout();
const profilePath=location.pathname?.match(/^\/(model|photographer)\/([^/]+)\/?$/);
const shootPath=location.pathname?.match(/^\/shoots\/([A-Za-z0-9_-]+)\/?$/);
const shoot=shootPath?events.find(event=>event.id===shootPath[1]):null;
const hash=location.hash.slice(1)||(profilePath?'member':shootPath?'shoot':'home'),next=hash.split('/')[0];route=['home','shoot','shoots','about','saved','login','signup','dashboard','admin','members','member','reset','forgot-password','verify-email','unsubscribe','confirm-email-change','invoice','checkout','support','mobile-payment'].includes(next)?next:'home';
updateAccountHeader();
renderBreadcrumbs(route===next?hash:route,shoot?.title?brandText(shoot.title):'');
if(route==='member'&&profilePath&&!location.hash)void renderNamedProfile(profilePath[1],profilePath[2]);
else if(['login','signup','dashboard','admin','members','member','reset','forgot-password','verify-email','unsubscribe','confirm-email-change','invoice','checkout','support'].includes(route)){renderAccountPage(hash);}
else {main.innerHTML=route==='mobile-payment'?`<section class="page-heading"><h1>Return to the app</h1>
 <p>Open the Southwest Shoot app and check your booking for the latest payment status.</p></section>`:route==='shoot'?shootPage(shoot):route==='home'?home():route==='shoots'||route==='saved'?shoots(route==='saved'):`<section class="page-heading"><p class="eyebrow"><span class="dot"></span> ROOTED IN THE SOUTHWEST</p><h1>Make work.<br><em>Make connections.</em></h1><p>A creative community for people who would rather be out making something.</p></section>${community()}${cta()}`;
if(route==='shoot'&&shoot){
 const adminRoster=$('[data-shoot-admin-roster]',main);
 const memberRoster=$('[data-shoot-member-roster]',main);
 if(adminRoster)void loadAdminShootAttendees(shoot.id,adminRoster);
 if(memberRoster)void loadMemberShootAttendees(shoot.id,memberRoster);
}
if(['shoots','saved'].includes(route)){$('#event-search').value=search;renderEvents();}}
$$('[data-route]').forEach(a=>{if(a.dataset.route===(route==='shoot'?'shoots':route))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
$('#mobile-nav').hidden=true;$('.menu-toggle').setAttribute('aria-expanded','false');updateCount();document.title=`${{home:'Create something out here.',shoot:brandText(shoot?.title)||'Shoot unavailable',shoots:'The shoots',about:'Our community',saved:'Saved shoots',members:'Meet the creatives',member:'Creative profile',login:'Sign in',signup:'Join the community',dashboard:'Dashboard',admin:'Admin workspace',reset:'Reset password','forgot-password':'Forgot password','verify-email':'Verify email', 'confirm-email-change':'Confirm email change',invoice:'Shoot request',checkout:'Checkout',support:'Support','mobile-payment':'Return to the app'}[route]} — ${siteTitle()}`;
startPartnerCarousel();
startHeroCarousel();
if(route==='home'&&!matchMedia('(prefers-reduced-motion: reduce)').matches)playHero();}
function playHero(){
 const video=$('video.hero-media');
 if(!video)return;
 video.play().then(()=>{
  if(video!==$('video.hero-media')||heroSlideIndex!==0)return;
  const toggle=$('#video-toggle');
  toggle?.setAttribute('aria-label','Pause background video');
  if(toggle)toggle.textContent='Ⅱ';
 }).catch(()=>{});
}
const toastTypes={
 success:{label:'Success',icon:'✓'},
 warning:{label:'Warning',icon:'!'},
 danger:{label:'Error',icon:'×'}
};
function dismissToast() {
 const toast=$('.toast');
 if(!toast)return;
 clearTimeout(toastTimer);
 if(toast.hidePopover&&toast.matches(':popover-open'))toast.hidePopover();
 toast.hidden=true;
}
function notify(message,type='success') {
 const toast=$('.toast');
 if(!toast||!message)return;
 const tone=Object.hasOwn(toastTypes,type)?type:'success';
 const {label,icon}=toastTypes[tone];
 clearTimeout(toastTimer);
 toast.dataset.tone=tone;
 $('[data-toast-icon]',toast).textContent=icon;
 $('[data-toast-label]',toast).textContent=label;
 $('[data-toast-message]',toast).textContent=message;
 toast.hidden=false;
 if(toast.showPopover&&!toast.matches(':popover-open'))toast.showPopover();
 toastTimer=setTimeout(dismissToast,4000);
}
function collaborationPreference(value){
 return value==='yes'?'Yes':value==='no'?'No':'Not provided';
}
function shootRatingRows(ratings){
 return ratings.map(rating=>`<li><div class="shoot-rating-feedback"><span>${escapeHTML(rating.name)} <small>${escapeHTML(rating.role)}</small></span>
  ${Object.hasOwn(rating,'work_again')?`<p class="rating-preference">Work together again: <strong>${collaborationPreference(rating.work_again)}</strong></p>`:''}
  ${rating.comment?`<p class="rating-comment">${escapeHTML(rating.comment)}</p>`:''}</div>
  <strong class="rating-score">${rating.half_stars/2} / 5</strong></li>`).join('');
}
function ratingAverage(ratings){
 return ratings.length?(ratings.reduce((total,rating)=>total+rating.half_stars,0)/(2*ratings.length)).toFixed(2):'—';
}
function adminPeerRatingGroups(peerRatings){
 if(!peerRatings.length)return '<p>No attendee ratings submitted yet.</p>';
 const groups=new Map();
 for(const rating of peerRatings){
  if(!groups.has(rating.target_user_id))groups.set(rating.target_user_id,[]);
  groups.get(rating.target_user_id).push(rating);
 }
 return [...groups.entries()].map(([id,ratings])=>`<section class="peer-rating-group">
  <h4><a href="/#admin/members/${encodeURIComponent(id)}">${escapeHTML(ratings[0].target_name)}</a>
   <small>${escapeHTML(ratings[0].target_role)}</small></h4>
  <p>Average <strong>${ratingAverage(ratings)} / 5</strong> · ${ratings.length} ${ratings.length===1?'review':'reviews'}</p>
  <ul>${shootRatingRows(ratings)}</ul>
 </section>`).join('');
}
function adminShootSummary(attendees,liveNetCents,testNetCents,ratings,peerRatings) {
 const rows=ratings?shootRatingRows(ratings):'';
 return `<dl class="shoot-admin-payments">
  <div><dt>Live payments</dt><dd>${formatPrice(liveNetCents)}</dd></div>
  ${testNetCents?`<div class="shoot-admin-test-payments"><dt>Stripe test payments</dt><dd>${formatPrice(testNetCents)}</dd></div>`:''}
 </dl>
 ${shootRosters(attendees,true)}
 ${ratings?`<section class="shoot-admin-ratings"><h3>Private event ratings (${ratings.length})</h3>
  ${rows?`<p>Average <strong>${ratingAverage(ratings)} / 5</strong></p><ul>${rows}</ul>`:'<p>No event ratings submitted yet.</p>'}
 </section>`:''}
 ${peerRatings?`<section class="shoot-admin-ratings"><h3>Private attendee ratings (${peerRatings.length})</h3>
  ${adminPeerRatingGroups(peerRatings)}
 </section>`:''}`;
}
function adminPastAttendancePanel(eventId,candidates){
 if(!candidates?.length)return '';
 return `<form class="platform-form shoot-past-attendance" data-form="past-attendee" data-event-id="${escapeHTML(eventId)}">
  <h3>Record past attendance</h3>
  <label>Member<select name="memberId" required><option value="">Choose a member</option>
   ${candidates.map(member=>`<option value="${escapeHTML(member.id)}">${escapeHTML(member.name)} · ${escapeHTML(member.role)}</option>`).join('')}
  </select></label>
  <p class="help-copy">Record free attendance for this completed shoot so the member can submit a rating.</p>
  ${formMessage}<button class="quiet-button" type="submit">Confirm attendance</button>
 </form>`;
}
function ratingWorkflowPreview(attendees){
 const people=[...attendees.model.map(person=>({...person,role:'model'})),
  ...attendees.photographer.map(person=>({...person,role:'photographer'}))];
 const examples=[people.find(person=>person.role==='model'),people.find(person=>person.role==='photographer')].filter(Boolean)
  .map((person,index)=>({...person,half_stars:index===0?9:10,comment:index===0?'Great location and an organized shoot.':'Enjoyed the experience.'}));
 if(!examples.length)return '';
 const peers=examples.flatMap(reviewer=>examples.filter(target=>target.id!==reviewer.id).map(target=>({
  ...reviewer,target_user_id:target.id,target_name:target.name,target_role:target.role,comment:"Professional and easy to collaborate with.",work_again:"yes"
 })));
 return `<details class="shoot-admin-ratings rating-workflow-preview">
  <summary>Preview rating workflow</summary>
  <p class="panel-intro">Ratings are available the next day. These example scores are never saved.</p>
  ${examples.map(person=>`<details class="member-rating-preview"><summary>${escapeHTML(person.name)} · ${escapeHTML(person.role)} view</summary>
   ${shootRatingPanel({id:person.id,ratingSubmitted:false,peerRatingTargets:people.filter(target=>target.id!==person.id)},true)}
  </details>`).join('')}
  <h3 class="rating-preview-admin">Example event ratings</h3>
  <p>Average <strong>${ratingAverage(examples)} / 5</strong></p>
  <ul>${shootRatingRows(examples)}</ul>
  <h3 class="rating-preview-admin">Example attendee ratings received</h3>
  ${adminPeerRatingGroups(peers)}
 </details>`;
}
const destinationIdLabels={
 none:'No ID required by the organizer', 'photo-id':'Government-issued photo ID',
 passport:'Passport', 'passport-or-id':'Passport or government-issued photo ID'
};
function beforeBookingSection(shoot) {
 const booking=shoot.beforeBooking;
 if(shoot.category!=='Destination'||!booking)return '';
 const details=[
  ['What’s included',booking.included],
  ['Recommended arrival (local time)',booking.arrivalWindow],
  ['Recommended departure (local time)',booking.departureWindow]
 ].filter(([,value])=>value);
 const packing=[
  ['What models should bring',booking.modelPacking],
  ['What photographers should bring',booking.photographerPacking]
 ].filter(([,value])=>value);
 if(!details.length&&!packing.length)return '';
 return `<section class="shoot-travel before-booking"><h2 class="icon-label">${uiIcon('clipboard')}Before You Book</h2>
  ${details.length?`<dl>${details.map(([label,value])=>`<div><dt>${label}</dt><dd>${brandHtml(value)}</dd></div>`).join('')}</dl>`:''}
  ${packing.map(([label,value])=>`<section class="before-booking-pack"><h3>${label}</h3><ul>
   ${value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>`<li>${brandHtml(line)}</li>`).join('')}
  </ul></section>`).join('')}
 </section>`;
}
function destinationTravelSection(shoot) {
 if(shoot.category!=='Destination'||!shoot.destinationTravel)return '';
 const travel=shoot.destinationTravel;
 const groups=[
  ['plane','Flights',[['Recommended airport',travel.airport],['Flight details',travel.flightInfo]],[['Flight information',travel.flightUrl]]],
  ['bed','Hotel',[['Hotel',travel.hotelName],['Hotel details',travel.hotelInfo]],[['Book hotel',travel.hotelUrl]]],
  ['car','Rides and parking',[['Meeting point',travel.meetingPoint],['Ride details',travel.transportation]],[['Open map',travel.mapUrl],['Ride or shuttle information',travel.rideUrl]]],
  ['id','Check-in and ID',[['ID requirement',destinationIdLabels[travel.idRequirement]],['ID notes',travel.idNotes],['Arrival and check-in',travel.arrival]],[]]
 ].map(([icon,heading,entries,links])=>{
  const rows=entries.filter(([,value])=>value);
  const actions=links.filter(([,url])=>url);
  if(!rows.length&&!actions.length)return '';
  return `<section class="shoot-travel-group"><h3 class="icon-label">${uiIcon(icon)}${heading}</h3>
   ${rows.length?`<dl>${rows.map(([label,value])=>`<div><dt>${label}</dt><dd>${brandHtml(value)}</dd></div>`).join('')}</dl>`:''}
   ${actions.map(([label,url])=>`<a class="text-button" href="${escapeHTML(url)}" rel="noopener noreferrer" target="_blank">${label} ${arrow}</a>`).join('')}
  </section>`;
 }).join('');
 return groups?`<section class="shoot-travel"><h2 class="icon-label">${uiIcon('suitcase')}Destination travel</h2>${groups}</section>`:'';
}
async function loadAdminShootAttendees(eventId,holder) {
 try{
  const {attendees,liveNetCents,testNetCents,ratings,peerRatings,pastAttendeeCandidates}=await api('/api/admin/events/'+encodeURIComponent(eventId)+'/attendees');
  if(!holder.isConnected)return;
  holder.innerHTML=adminShootSummary(attendees,liveNetCents,testNetCents,ratings,peerRatings)
   +adminPastAttendancePanel(eventId,pastAttendeeCandidates)+(ratings?ratingWorkflowPreview(attendees):'');
 }catch(error){if(holder.isConnected)holder.textContent=error.message;}
}
function shootRosterAvatars(members,admin=false) {
 if(!members.length)return '<p class="shoot-roster-message">None confirmed</p>';
 return `<ul class="shoot-roster-avatars">${members.map(member=>`<li>
  <a href="${admin?'/#admin/members/'+encodeURIComponent(member.id):profileHref(member)}" data-shoot-profile="${escapeHTML(member.id)}"
   ${admin?'data-admin-preview':''} aria-haspopup="dialog" aria-label="View ${escapeHTML(member.name)}’s profile${member.testPayment?' (test booking)':''}">
   ${avatar({name:member.name,profile:{avatar:member.avatar}})}
   <span class="shoot-roster-name" aria-hidden="true">${escapeHTML(member.name)}${member.testPayment?' · Test booking':''}</span>
  </a>
 </li>`).join('')}</ul>`;
}
function shootRosters(attendees,admin=false) {
 return `${Object.values(attendees).some(members=>members.some(member=>member.testPayment))?'<p class="notice shoot-roster-notice">Includes Stripe test bookings. No money was collected for those bookings.</p>':''}<div class="shoot-rosters">${[['model','Confirmed models'],['photographer','Confirmed photographers']].map(([role,label])=>{
  const members=attendees[role];
  return `<section class="shoot-roster-group">
   <h3>${label} <span>${members.length}</span></h3>
   ${shootRosterAvatars(members,admin)}
  </section>`;
 }).join('')}</div>`;
}
async function loadMemberShootAttendees(eventId,holder) {
 try{
  const {attendees}=await api('/api/events/'+encodeURIComponent(eventId)+'/attendees');
  if(holder.isConnected)holder.innerHTML=shootRosters(attendees);
 }catch(error){if(holder.isConnected)holder.textContent=error.message;}
}
function shootPage(shoot,{preview=false}={}) {
 const back=preview?'<a class="shoot-back" href="/#admin/shoots">← Manage shoots</a>':'<a class="shoot-back" href="/#shoots">← All shoots</a>';
 if(!shoot)return `<section class="section shoot-page">${back}<h1>Shoot unavailable</h1><p>This shoot may have been moved or removed.</p></section>`;
 const open=isOpen(shoot),role=currentUser?.role,admin=role==='admin';
 const adminDetails=admin&&currentUser.staffPermissions?.includes('shoots')!==false;
 const canSeeRosters=['model','photographer'].includes(role)&&!currentUser.requiresEmailVerification;
 const full=shoot.availability?.remaining===0;
 const roleFull=(role==='model'&&shoot.availability?.modelFull)||(role==='photographer'&&shoot.availability?.photographerFull);
 const action=admin?'':shoot.ratingRequestId
  ? `<p class="notice shoot-attendance-status"><strong>Ratings are open</strong><br>Rate the event and other attendees. <button type="button" class="text-button rating-entry-button" data-open-request-rating="${escapeHTML(shoot.ratingRequestId)}">Rate event &amp; attendees ↗</button></p>`
  : shoot.alreadyAttending
  ? '<p class="notice shoot-attendance-status"><strong>Already attending</strong><br>Your spot is confirmed. <a href="/#dashboard/requests">My Shoots</a></p>'
  : shoot.bookingCancelled?'<p class="notice shoot-attendance-status"><strong>Attendance cancelled</strong><br><a href="/#dashboard/payments">View refund status</a></p>':!open
  ? `<p>Past event. Dates and prices on this flyer are historical.</p><button class="button outline" data-inquire>Ask about future shoots ${arrow}</button>`
  : siteMaintenance?'<p class="notice">Bookings are paused during maintenance.</p>':!currentUser
   ? `${shootRolePrices(shoot)}<a class="button" href="/#signup">Register to Get a Spot ${arrow}</a>`
   : `${shoot.waitlist?.status==='offered'?waitlistAction(shoot):''}
    ${!full&&!roleFull?shootVillaOption(shoot):''}
    ${(full||roleFull||shoot.waitlist?.status==='waiting')&&currentUser.status==='approved'&&['model','photographer'].includes(role)&&!currentUser.requiresEmailVerification?
      waitlistAction(shoot):`<button class="button" data-apply="${escapeHTML(shoot.id)}" ${full||roleFull?'disabled':''}>${full?'Shoot is full':roleFull?`${roleLabel(role)} spots are full`:`Request a Spot ${arrow}`}</button>`}
    <div data-shoot-admission>${shootAdmission(shoot)}</div>`;
 return `<section class="section shoot-page">
  ${back}
  ${preview?'<p class="notice">Private draft preview. This shoot has not been published.</p>':''}
  <header class="shoot-page-head"><h1>${brandHtml(shoot.title)}</h1>
   <div class="shoot-date">${preview&&!shoot.startsAt?'Dates to be announced':eventScheduleMarkup(shoot)}</div>
   ${shoot.location?`<p>${brandHtml(shoot.location)}</p>`:''}
  </header>
  <div class="shoot-page-details">
   <div class="shoot-page-flyer"><img src="${escapeHTML(asset(shoot.image))}" alt="${brandHtml(shoot.title)} flyer"></div>
   <div class="shoot-page-booking">
    ${preview?'':action}
    ${shoot.description?`<p class="shoot-description">${brandHtml(shoot.description)}</p>`:''}
    ${beforeBookingSection(shoot)}
    ${destinationTravelSection(shoot)}
    ${preview?'':adminDetails?`<section class="shoot-admin-details"><h2>Admin event details</h2>${currentUser.staffPermissions?.includes('admin-operations')?`<a class="quiet-button" href="/#admin/operations/check-in/${encodeURIComponent(shoot.id)}">Open event operations ↗</a>`:''}<div data-shoot-admin-roster aria-live="polite">Loading attendees and payments…</div></section>`
     :`${open&&!shoot.alreadyAttending?shootAvailability(shoot):''}
      ${canSeeRosters?`<section class="shoot-member-roster"><h2 class="visually-hidden">Confirmed attendees</h2><div data-shoot-member-roster aria-live="polite">Loading confirmed attendees…</div></section>`:confirmedModelCircles(shoot)}`}
   </div>
  </div>
 </section>`;
}
let portfolioViewer=null;
function openMedia(item,gallery=null) {
 if(!item)return;
 portfolioViewer=gallery;
 const holder=$('#media-content');
 const image=escapeHTML(asset(item.image));
 const mediaMarkup=item.video
  ? `<video src="${escapeHTML(asset(item.video))}" poster="${image}" controls playsinline preload="metadata"></video>`
  : `<img src="${image}" alt="${brandHtml(item.title)}">`;
 holder.innerHTML=`${mediaMarkup}<h2 id="media-title">${brandHtml(item.title)}</h2>
  ${gallery?.photos.length>1?`<nav class="portfolio-viewer-controls" aria-label="Portfolio photos">
   <button type="button" class="quiet-button" data-portfolio-step="-1" aria-label="Previous photo">←</button>
   <span data-portfolio-position aria-live="polite">${gallery.index+1} / ${gallery.photos.length}</span>
   <button type="button" class="quiet-button" data-portfolio-step="1" aria-label="Next photo">→</button>
  </nav>`:''}
  ${item.caption?`<p>${brandHtml(item.caption)}</p>`:''}`;
 $('#media-dialog').showModal();
 if(item.video)$('video',holder).play().catch(()=>{});
 $('video.hero-media')?.pause();
}
function openPortfolioPhoto(button) {
 const collection=button.closest('[data-portfolio-gallery]');
 const thumbnails=collection?$$('[data-view-portfolio]',collection):[button];
 const photos=thumbnails.map(photo=>({image:'/media/'+encodeURIComponent(photo.dataset.viewPortfolio),title:photo.dataset.photoTitle}));
 const index=thumbnails.indexOf(button);
 if(index>=0)openMedia(photos[index],{photos,index});
}
function stepPortfolioPhoto(direction) {
 const gallery=portfolioViewer;
 if(!gallery||gallery.photos.length<2||!$('#media-dialog').open)return;
 gallery.index=(gallery.index+direction+gallery.photos.length)%gallery.photos.length;
 const {image,title}=gallery.photos[gallery.index],holder=$('#media-content');
 const photo=$('img',holder);
 photo.alt=title;
 photo.src=image;
 $('#media-title',holder).textContent=title;
 $('[data-portfolio-position]',holder).textContent=`${gallery.index+1} / ${gallery.photos.length}`;
}
function showSlide(index) {
 const slide=siteSlides?.[index];
 if(!slide)return;
 heroSlideIndex=index;
 $('[data-hero-film]').hidden=!slide.video;
 $('[data-hero-media]').innerHTML=heroMedia(slide);
 $('#hero-title').innerHTML=heroTitle(slide);
 $('#hero-eyebrow').textContent=brandText(slide.eyebrow);
 $('#hero-kicker').hidden=!slide.eyebrow;
 $('#hero-caption').textContent=brandText(slide.caption);
 $$('[data-slide]').forEach(button=>{
  const selected=Number(button.dataset.slide)===index;
  button.classList.toggle('active',selected);
  button.setAttribute('aria-pressed',String(selected));
 });
 const toggle=$('#video-toggle');
 toggle.hidden=index!==0||!slide.video;
 toggle.textContent='▶';
 toggle.setAttribute('aria-label','Play background video');
 if(slide.video&&!matchMedia('(prefers-reduced-motion: reduce)').matches)playHero();
}
function startHeroCarousel() {
 clearInterval(heroTimer);
 heroSlideIndex=0;
 heroPaused=false;
 if(!$('#video-toggle')||(siteSlides?.length??0)<2||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 heroTimer=setInterval(()=>{
  if(!document.hidden&&!heroPaused&&!$('dialog[open]')){
   showSlide((heroSlideIndex+1)%siteSlides.length);
  }
 },4000);
}
document.addEventListener('click',e=>{
 if(e.target.closest('.skip')){e.preventDefault();main.focus();main.scrollIntoView();return;}
 const b=e.target.closest('button');if(!b)return;
 if(b.matches('[data-toast-close]')){dismissToast();return;}
 if(b.matches('[data-inquire]')){inquiry();return;}
 if(b.matches('[data-close]')){b.closest('dialog').close();return;}
 if(b.matches('[data-save]')){const id=b.dataset.save;saved.has(id)?saved.delete(id):saved.add(id);let persisted=true;try{localStorage.setItem('sw-saved',JSON.stringify([...saved]));}catch{persisted=false;}updateCount();if(route==='saved')renderEvents();else $$(`[data-save="${id}"]`).forEach(el=>{el.textContent=saved.has(id)?'♥':'♡';el.setAttribute('aria-pressed',String(saved.has(id)));el.setAttribute('aria-label',`${saved.has(id)?'Unsave':'Save'} ${brandText(events.find(x=>x.id===id).title)}`);});notify(persisted?(saved.has(id)?'Added to your saved shoots':'Removed from saved shoots'):'Browser storage is unavailable. This change applies only to this visit.',persisted?'success':'warning');}
 if(b.matches('[data-view-portfolio]')){openPortfolioPhoto(b);return;}
 if(b.matches('[data-portfolio-step]')){stepPortfolioPhoto(Number(b.dataset.portfolioStep));return;}
 if(b.matches('[data-media]'))openMedia(media.find(x=>x.id===b.dataset.media));
 if(b.matches('[data-hero-film]')){
  const slide=siteSlides?.[heroSlideIndex];
  if(slide?.video)openMedia({...slide,title:slide.headline});
 }
 if(b.matches('[data-partner-slide]'))movePartnerCarousel($('[data-partner-track]',b.closest('.partner-carousel')),Number(b.dataset.partnerSlide));
 if(b.matches('[data-partner-pause]')){
  b.dataset.paused=String(b.dataset.paused!=='true');
  b.textContent=b.dataset.paused==='true'?'Play':'Pause';
 }
 if(b.matches('[data-archive-toggle]')){
  archivesOpen=!archivesOpen;
  b.setAttribute('aria-expanded',String(archivesOpen));
  $('#shoot-archives').hidden=!archivesOpen;
  if(archivesOpen)renderArchiveResults();
 }
 if(b.matches('[data-archive-page]')){
  archivePage=Number(b.dataset.archivePage);
  renderArchiveResults();
  $('#shoot-archive-title').focus();
 }
 if(b.matches('[data-category]')){archivePage=1;category=b.dataset.category;$$('[data-category]').forEach(el=>{el.classList.toggle('active',el===b);el.setAttribute('aria-pressed',String(el===b));});renderEvents();}
 if(b.matches('[data-slide]')){
  heroPaused=false;
  showSlide(Number(b.dataset.slide));
 }
 if(b.id==='video-toggle'){
  const video=$('video.hero-media');
  if(!video)return;
  heroPaused=!video.paused;
  if(!heroPaused)playHero();
  else{
   video.pause();
   b.textContent='▶';
   b.setAttribute('aria-label','Play background video');
  }
 }
 if(b.matches('.menu-toggle')){const open=$('#mobile-nav').hidden;$('#mobile-nav').hidden=!open;b.setAttribute('aria-expanded',String(open));}
});
document.addEventListener('keydown',e=>{
 if(!portfolioViewer||!$('#media-dialog').open||!['ArrowLeft','ArrowRight'].includes(e.key))return;
 e.preventDefault();
 stepPortfolioPhoto(e.key==='ArrowLeft'?-1:1);
});
document.addEventListener('input',e=>{if(e.target.id==='event-search'){archivePage=1;search=e.target.value;renderEvents();}});
$('#inquiry-form').addEventListener('submit',e=>{e.preventDefault();const data=new FormData(e.target);const body=`Name: ${data.get('name')}\nRole: ${data.get('role')}\n\n${data.get('message')}`;location.href=`mailto:${siteSettings.contactEmail}?subject=${encodeURIComponent(siteTitle()+' — '+data.get('role')+' inquiry')}&body=${encodeURIComponent(body)}`;notify('Continue in your email app to send your inquiry.','warning');});
$$('dialog').forEach(d=>{d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});d.addEventListener('close',()=>{if(d.id==='media-dialog'){portfolioViewer=null;$('video',d)?.pause();$('#media-content').innerHTML='';}});});
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);main.focus({preventScroll:true});});
document.addEventListener('visibilitychange',()=>{if(document.hidden)$$('video').forEach(v=>v.pause());});
$('#year').textContent=new Date().getFullYear();
window.addEventListener('DOMContentLoaded',async()=>{
 setInterval(()=>{if(!document.hidden)void refreshNotificationBadge();},45000);
 captureDiscountLink();try{await Promise.all([loadPublic(),loadSession()]);}catch{notify('Unable to connect. Try refreshing the page.','danger');}render();
 if(new URLSearchParams(location.search).get('checkout')==='returned'){
  history.replaceState(null,'',location.pathname+location.hash);
  notify('Waiting for Stripe confirmation. Refresh shortly if your booking still shows as pending.','warning');
 }
},{once:true});

function locationField(value,id) {
 const list=`location-options-${escapeHTML(id)}`;
 return `<div class="location-picker"><label>Location<input name="location" type="text" value="${escapeHTML(value)}" maxlength="120"
  placeholder="City, state" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false"
  aria-controls="${list}" data-location-input></label>
  <div class="location-options" id="${list}" role="listbox" aria-label="U.S. cities and towns" hidden></div></div>`;
}

const locationSearches=new WeakMap();
function closeLocationList(input) {
 const state=locationSearches.get(input);
 if(state){clearTimeout(state.timer);state.controller?.abort();}
 input.setAttribute('aria-expanded','false');
 input.removeAttribute('aria-activedescendant');
 document.getElementById(input.getAttribute('aria-controls')).hidden=true;
}
function chooseLocation(input,value) {
 input.value=value;
 closeLocationList(input);
}
function searchLocations(input) {
 closeLocationList(input);
 const state={active:-1,values:[]};
 locationSearches.set(input,state);
 state.timer=setTimeout(async()=>{
  state.controller=new AbortController();
  try {
   const response=await fetch('/api/locations?q='+encodeURIComponent(input.value),{signal:state.controller.signal});
   if(!response.ok)return;
   const {locations}=await response.json();
   if(state.controller.signal.aborted||document.activeElement!==input)return;
   const list=document.getElementById(input.getAttribute('aria-controls'));
   state.values=locations;
   list.innerHTML=locations.map((location,index)=>`<button id="${list.id}-${index}" type="button" role="option" aria-selected="false"
    tabindex="-1" data-location-choice="${index}">${escapeHTML(location)}</button>`).join('');
   list.hidden=!locations.length;
   input.setAttribute('aria-expanded',String(!!locations.length));
  }catch{ /* Input validation still runs if suggestions are temporarily unavailable. */ }
 },125);
}

document.addEventListener('focusin',event=>{
 if(event.target.matches('[data-location-input]'))searchLocations(event.target);
});
document.addEventListener('input',event=>{
 if(event.target.matches('[data-location-input]'))searchLocations(event.target);
});
document.addEventListener('focusout',event=>{
 if(event.target.matches('[data-location-input]'))closeLocationList(event.target);
});
document.addEventListener('pointerdown',event=>{
 if(event.target.closest('[data-location-choice]'))event.preventDefault();
});
document.addEventListener('click',event=>{
 const option=event.target.closest('[data-location-choice]');
 if(!option)return;
 const input=option.closest('.location-picker').querySelector('[data-location-input]');
 const {values}=locationSearches.get(input);
 chooseLocation(input,values[Number(option.dataset.locationChoice)]);
});
document.addEventListener('keydown',event=>{
 const input=event.target;
 if(!input.matches('[data-location-input]'))return;
 if(event.key==='Escape'){
  if(input.getAttribute('aria-expanded')==='true'){event.preventDefault();closeLocationList(input);}
  return;
 }
 const state=locationSearches.get(input);
 if(input.getAttribute('aria-expanded')!=='true'||!state?.values.length)return;
 if(event.key==='Enter'&&state.active>=0){
  event.preventDefault();
  chooseLocation(input,state.values[state.active]);
  return;
 }
 if(!['ArrowDown','ArrowUp'].includes(event.key))return;
 event.preventDefault();
 const list=document.getElementById(input.getAttribute('aria-controls'));
 const next=event.key==='ArrowDown'?state.active+1:state.active-1;
 state.active=Math.min(state.values.length-1,Math.max(0,next));
 Array.from(list.children).forEach((option,index)=>option.setAttribute('aria-selected',String(index===state.active)));
 const option=list.children[state.active];
 input.setAttribute('aria-activedescendant',option.id);
 option.scrollIntoView({block:'nearest'});
});

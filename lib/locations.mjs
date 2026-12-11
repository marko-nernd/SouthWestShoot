import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const states={
 AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'
};
const normalize=value=>value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const source=gunzipSync(readFileSync(new URL('./us-locations.tsv.gz',import.meta.url))).toString('utf8');
const places=source.trim().split('\n').map(row=>{
 const tab=row.indexOf('\t'),state=row.slice(0,tab),city=row.slice(tab+1),key=normalize(city);
 return {label:`${city}, ${state}`,city:key,state:state.toLowerCase(),fullState:normalize(states[state])};
});
const exact=new Map(places.map(place=>[`${place.city} ${place.state}`,place.label]));
const labels=new Set(places.map(place=>place.label));
export const canonicalLocation=value=>labels.has(value)?value:exact.get(normalize(value));

export function findLocations(value) {
 const [cityFilter,stateFilter]=value.split(',').map(normalize);
 const matches=[];
 for(const place of places){
  const match=stateFilter===undefined
   ? place.city.startsWith(cityFilter)||`${place.city} ${place.state}`.startsWith(cityFilter)||`${place.city} ${place.fullState}`.startsWith(cityFilter)
   : place.city.startsWith(cityFilter)&&(place.state.startsWith(stateFilter)||place.fullState.startsWith(stateFilter));
  if(match)matches.push(place.label);
  if(matches.length===10)break;
 }
 return matches;
}

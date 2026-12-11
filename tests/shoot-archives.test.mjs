import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');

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

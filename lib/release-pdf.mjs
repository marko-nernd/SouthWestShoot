import PDFDocument from 'pdfkit';
import {fileURLToPath} from 'node:url';

const font=fileURLToPath(new URL('./fonts/NotoSans-Regular.ttf',import.meta.url));
const date=value=>{
 const parsed=new Date(value);
 return value&&Number.isFinite(parsed.getTime())?parsed.toISOString():'';
};
export const releaseFilename=(requestId,source,version)=>'signed-release-'+requestId+'-'+source+'-v'+version+'.pdf';

export function releasePdf(snapshot,signature,source,requestId,branding){
 return new Promise((resolve,reject)=>{
  const doc=new PDFDocument({size:'LETTER',margins:{top:112,bottom:58,left:48,right:48},bufferPages:true,
   info:{Title:signature.title,Author:branding.title,Subject:'Signed event release',CreationDate:new Date(signature.signed_at)}});
  const chunks=[];
  doc.on('data',chunk=>chunks.push(chunk));
  doc.on('error',reject);
  doc.on('end',()=>resolve(Buffer.concat(chunks)));
  const facts=[
   ['Shoot',snapshot.title],['Location',snapshot.location],['Scheduled start (UTC)',date(snapshot.startsAt)],
   ['Scheduled end (UTC)',date(snapshot.endsAt)],['Event time zone',snapshot.timeZone],
   ['Participant type',source==='event'?snapshot.role:source],['Release version',String(signature.version)],
   ['Booking reference',requestId],['Signed by',signature.signer],['Signed at (UTC)',date(signature.signed_at)],
   ['Document reference',signature.document_hash]
  ];
  doc.font(font).fillColor('#202629').fontSize(22).text(signature.title,{lineGap:2});
  doc.moveDown(.4).fontSize(10).fillColor('#57615e').text('Signed electronic copy');
  doc.moveDown(.9).fillColor('#202629').fontSize(10);
  for(const [label,value] of facts){
   if(value)doc.text(label+': '+String(value),{lineGap:2});
  }
  doc.moveDown(1);
  doc.fontSize(11).text(signature.body,{lineGap:3});
  doc.moveDown(1);
  doc.fillColor('#40554a').fontSize(11).text('Electronically signed by '+signature.signer,{lineGap:2});
  doc.fontSize(10).text(date(signature.signed_at));
  // Buffer pages so the logo and page numbers do not interfere with text wrapping.
  const pages=doc.bufferedPageRange();
  for(let i=pages.start;i<pages.start+pages.count;i++){
   doc.switchToPage(i);
   const {width,height}=doc.page;
   const bottomMargin=doc.page.margins.bottom;
   doc.page.margins.bottom=0;
   doc.rect(0,0,width,82).fill(branding.colors.background);
   doc.rect(0,82,width,3).fill(branding.colors.accent);
   if(branding.logo)doc.image(branding.logo,48,13,{fit:[180,55],align:'left',valign:'center'});
   doc.font(font).fontSize(10).fillColor(branding.colors.paper).text(branding.title,242,32,{width:width-290,align:'right',lineBreak:false});
   doc.fontSize(9).fillColor('#57615e').text('Signed release · '+(i-pages.start+1)+' / '+pages.count,48,height-33,{width:width-96,align:'right',lineBreak:false});
   doc.page.margins.bottom=bottomMargin;
  }
  doc.end();
 });
}

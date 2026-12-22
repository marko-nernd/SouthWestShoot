import {escapeHtml} from './branding.mjs';

export const defaultReleaseTemplates={
 model:{
  title:'Model participation and image release',
  body:`1. Participation and consent

I confirm that I am at least 18 years old and voluntarily participating in the shoot identified on this form. I consent to being photographed or filmed by the organizer and authorized participants within the concepts, wardrobe, poses and locations that I agree to during the event. I may decline a pose, wardrobe change, physical contact or activity and may stop a session at any time.

2. Permission to use images

I grant the organizer and participating photographers a non-exclusive permission to use approved images of me from this shoot in their portfolios, websites, social media and unpaid promotion of their photographic work or this event. Any paid advertisement, sale or licensing to third parties, explicit content, or materially different use requires separate written permission.

Images must be used respectfully and must not falsely imply my endorsement of an unrelated product, service or cause. I do not consent to deceptive manipulation, sexualized alterations outside the agreed concept, deepfakes, or AI training using my likeness without separate written permission.

3. Image delivery and compensation

Any fees, compensation, credits or image delivery commitments are governed by the event booking and any separate written agreement. I understand that photography is a creative process and that the organizer does not promise a particular number or style of images unless separately agreed.

4. Conduct and safety

I will follow reasonable event and venue rules, communicate my boundaries and report unsafe or inappropriate conduct. I understand that location shoots may involve environmental or travel risks and will disclose any relevant limitations to the organizer. This agreement does not waive rights that cannot legally be waived.

5. Electronic agreement

I have read this release and have had an opportunity to ask questions. I agree to its terms for the identified shoot and consent to signing electronically. I understand that my signed copy will be available in my account.`,
  enabled:false,version:1
 },
 photographer:{
  title:'Photographer participation and image-use agreement',
  body:`1. Participation and conduct

I confirm that I am at least 18 years old and voluntarily participating in the shoot identified on this form. I will follow the organizer's instructions, venue rules and agreed creative concepts. I will respect every participant's boundaries, obtain consent before changing wardrobe or poses, and stop photographing or filming when consent is withdrawn.

2. Model permissions and image use

I will obtain and respect the relevant model's permission before publishing, sharing or commercially using their likeness. Images made at this shoot may be used within the purposes and limitations of the applicable model release or separate written agreement. I will obtain additional written permission for paid advertising, third-party licensing, sale, explicit content or any materially different use.

I will not create deceptive or sexualized alterations beyond the agreed concept, produce deepfakes, use a participant's likeness for AI training, or share private or unauthorized images without separate written permission.

3. Copyright and promotion

I retain the copyright in images I create to the extent provided by law and any separate written agreement. For photographs that I voluntarily deliver and approve for event promotion, I grant the organizer a non-exclusive permission to display those images on its website, social media and unpaid promotion of this event. The organizer will provide appropriate photographer credit where reasonably practicable. Other uses require separate written permission.

4. Equipment, conduct and delivery

I am responsible for using my equipment safely, respecting venue property and fulfilling any separately agreed delivery, pricing or credit commitments. I will report unsafe or inappropriate conduct and cooperate with reasonable event safety procedures. This agreement does not waive rights that cannot legally be waived.

5. Electronic agreement

I have read this agreement and have had an opportunity to ask questions. I agree to its terms for the identified shoot and consent to signing electronically. I understand that my signed copy will be available in my account.`,
  enabled:false,version:1
 }
};

export function releaseDocument(snapshot,signature,source,requestId){
 const date=value=>{
  const parsed=new Date(value);
  return value&&Number.isFinite(parsed.getTime())?parsed.toISOString():'';
 };
 const role=source==='event'?snapshot.role:source;
 const facts=[
  ['Shoot',snapshot.title],['Location',snapshot.location],['Scheduled start',date(snapshot.startsAt)],
  ['Event time zone',snapshot.timeZone],['Participant type',role],
  ['Release version',String(signature.version)],['Booking reference',requestId],
  ['Signed by',signature.signer],['Signed at (UTC)',date(signature.signed_at)],
  ['Document reference',signature.document_hash]
 ];
 return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(signature.title)} — signed copy</title>
<style>body{font:16px/1.6 Arial,sans-serif;color:#212529;margin:0;background:#f4f4f4}main{max-width:760px;background:#fff;margin:24px auto;padding:36px}h1{font-size:25px;line-height:1.2;margin:0 0 10px}h2{font-size:19px;margin-top:26px}dl{display:grid;grid-template-columns:145px 1fr;gap:7px 14px;font-size:14px}dt{font-weight:bold}dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}article{white-space:pre-wrap;overflow-wrap:anywhere;border-top:1px solid #bbb;padding-top:24px;margin-top:24px}.signature{border-top:1px solid #bbb;margin-top:24px;padding-top:12px;color:#40554a}@media(max-width:520px){main{margin:0;padding:20px}dl{grid-template-columns:1fr;gap:3px}dd{margin-bottom:8px}}@media print{body{background:white}main{margin:0;padding:0;max-width:none}}</style></head>
<body><main><h1>${escapeHtml(signature.title)}</h1><p>Signed electronic copy</p>
<dl>${facts.filter(([,value])=>value).map(([label,value])=>`<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>
<article>${escapeHtml(signature.body)}</article>
<div class="signature"><strong>Electronically signed by ${escapeHtml(signature.signer)}</strong><br>${escapeHtml(date(signature.signed_at))}</div></main></body></html>`;
}

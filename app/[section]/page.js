import Link from 'next/link';
const pages = {
 events: ['Events','Your next shoot starts here.','This is where upcoming events will appear.','No events published yet.'],
 models: ['Models','Meet your next collaborator.','A directory for talent, portfolios, and creative connections.','No model profiles published yet.'],
 photographers: ['Photographers','Find the eye your idea needs.','A directory for photographers and their work.','No photographer profiles published yet.'],
 host: ['Host','Bring the idea. Build the experience.','Plan a shoot, share the brief, and bring your crew together.','Event creation will be added here.'],
 membership: ['Membership','Start simple. Grow when you are ready.','A space to explain your membership options and benefits.','Membership plans are not configured yet.'],
 login: ['Member access','Welcome back.','Your member workspace will live here.','Sign-in is not enabled in this starter.']
};
export function generateStaticParams() { return Object.keys(pages).map(section=>({section})); }
export const dynamicParams = false;
export default async function Page({params}) { const {section}=await params; const [label,title,description,empty]=pages[section]; return <><section className="page-heading"><p className="eyebrow">{label}</p><h1>{title}</h1><p>{description}</p></section><section><article className="empty"><span className="pill">Getting started</span><h2>{empty}</h2><p>This page is ready for your content. This basic version does not collect personal information or process payments.</p><Link className="button secondary" href="/">Back to home</Link></article></section></>; }

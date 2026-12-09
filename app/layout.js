import './globals.css';
import Link from 'next/link';
export const metadata = { title: 'SouthWestShoot', description: 'A starting point for creative events and connections.' };
const links = [['Events','events'],['Models','models'],['Photographers','photographers'],['Host','host'],['Membership','membership']];
export default function Layout({children}) { return <html lang="en"><body><a className="skip" href="#content">Skip to content</a><header><Link className="brand" href="/">SOUTHWEST<span>SHOOT</span></Link><nav aria-label="Main navigation">{links.map(([label,path])=><Link key={path} href={'/'+path+'/'}>{label}</Link>)}</nav><Link className="button secondary" href="/login/">Sign in</Link></header><main id="content">{children}</main><footer><strong>SouthWestShoot</strong><span>Creative people. Clear plans. Better shoots.</span><small>Starter website — accounts and payments are not enabled.</small></footer></body></html>; }

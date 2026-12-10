import { redirect,notFound } from 'next/navigation';
const routes={events:'shoots',shoots:'shoots',models:'members',photographers:'members',members:'members',login:'login',signup:'signup',admin:'admin',dashboard:'dashboard',about:'about',host:'admin/shoots',membership:'signup'};
export default async function Page({params}){const {section}=await params;const destination=routes[section];if(!destination)notFound();redirect('/#'+destination);}

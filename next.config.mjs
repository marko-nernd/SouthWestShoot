// Keep SiteGround's standard Next.js server build and its platform-provided PORT.
const securityHeaders=[
 {key:'X-Content-Type-Options',value:'nosniff'},
 {key:'X-Frame-Options',value:'DENY'},
 {key:'Referrer-Policy',value:'same-origin'},
 {key:'Content-Security-Policy',value:"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' mailto:"}
];
export default {
 outputFileTracingRoot:process.cwd(),
 trailingSlash:false,
 images:{unoptimized:true},
 serverExternalPackages:['pg'],
 async headers(){return [{source:'/:path*',headers:securityHeaders}];}
};

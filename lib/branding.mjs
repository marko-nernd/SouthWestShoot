export const originalSiteTitle='Southwest Shoot';
export const defaultBrandAssets={
 siteLogo:'/assets/logo.png',
 siteFavicon:'/assets/favicon.svg',
 emailLogo:'/assets/logo.png'
};
export const brandAssetPurposes={siteLogo:'logo',siteFavicon:'favicon',emailLogo:'email-logo'};

export function brandText(text,title=originalSiteTitle){
 return String(text??'').replace(/\bSouthwest Shoot\b/gi,()=>title);
}

export const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({
 '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[char]));

import { supabase } from '@/integrations/supabase/client';
// Visitor source: UTM always wins and overrides any stored source (e.g. an
// earlier direct visit), else first-touch referrer host, else direct.
export type VisitorSource={source:string;utm_source:string|null;utm_medium:string|null;utm_campaign:string|null;referrer_host:string|null};
const KEY='xpenzy_source',VID='xpenzy_visitor_id',DAY='xpenzy_tracked_day_v3';
function hostSource(h:string){if(/instagram/.test(h))return'instagram';if(/youtube|youtu\.be/.test(h))return'youtube';if(/facebook|fb\./.test(h))return'facebook';if(/google/.test(h))return'google';if(/whatsapp/.test(h))return'other';return h?'other':'direct';}
export function getVisitorSource():VisitorSource{
 const q=new URLSearchParams(location.search);
 const utm=q.get('utm_source')?.toLowerCase()||null;
 if(utm){ // UTM present: override stored direct/first-touch source
  let rh:string|null=null;try{rh=document.referrer?new URL(document.referrer).hostname:null;}catch{/*ignore*/}
  const src:VisitorSource={source:hostSource(utm),utm_source:utm,utm_medium:q.get('utm_medium'),utm_campaign:q.get('utm_campaign'),referrer_host:rh};
  try{localStorage.setItem(KEY,JSON.stringify(src));}catch{/*ignore*/}return src;}
 try{const s=localStorage.getItem(KEY);if(s)return JSON.parse(s);}catch{/*ignore*/}
 let rh:string|null=null;try{rh=document.referrer?new URL(document.referrer).hostname:null;}catch{/*ignore*/}
 const src:VisitorSource={source:hostSource(rh||''),utm_source:null,utm_medium:q.get('utm_medium'),utm_campaign:q.get('utm_campaign'),referrer_host:rh};
 try{localStorage.setItem(KEY,JSON.stringify(src));}catch{/*ignore*/}return src;}
function visitorId(){try{let v=localStorage.getItem(VID);if(!v){v=crypto.randomUUID();localStorage.setItem(VID,v);}return v;}catch{return 'anon';}}
const inFlight=new Set<string>();
export async function trackVisit(){try{
 // Bot/headless browsers never track (server /api/visit filters too).
 if((navigator as any).webdriver||/bot|crawl|spider|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed/i.test(navigator.userAgent))return;
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 const s=getVisitorSource();
 // Dedup per visitor/day/source: a direct visit earlier today must not
 // block a later Instagram/YouTube/Facebook UTM visit the same day.
 const dayKey=`${today}:${s.source}:${location.pathname}`;
 let tracked:string[]=[];try{tracked=JSON.parse(localStorage.getItem(DAY)||'[]');if(!Array.isArray(tracked))tracked=[];}catch{tracked=[];}
 if(tracked.includes(dayKey)||inFlight.has(dayKey))return;
 inFlight.add(dayKey); // double-fire guard: React remount/route race
 // Mark before the request so a second call in the same tick cannot duplicate.
 try{localStorage.setItem(DAY,JSON.stringify([...tracked.filter(k=>k.startsWith(today)),dayKey]));}catch{}
 const payload={visitor_id:visitorId(),source:s.source,utm_source:s.utm_source,utm_medium:s.utm_medium,utm_campaign:s.utm_campaign,referrer_host:s.referrer_host,landing_path:location.pathname};
 let ok=false; try{const r=await fetch('/api/visit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),keepalive:true});ok=r.ok;}catch{}
 if(!ok){const ua=navigator.userAgent;const{error}=await (supabase as any).rpc('track_visit_v2',{p_visitor_id:payload.visitor_id,p_source:s.source,p_utm_source:s.utm_source,p_utm_medium:s.utm_medium,p_utm_campaign:s.utm_campaign,p_referrer_host:s.referrer_host,p_landing_path:location.pathname,p_device:/Mobi|Android|iPhone/i.test(ua)?'Mobile':'Desktop',p_browser:/Edg\//.test(ua)?'Edge':/Chrome\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'Other',p_os:/iPhone|iPad/.test(ua)?'iOS':/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':'Other'});ok=!error;
  if(!ok){const{error:e2}=await (supabase as any).rpc('track_visit',{p_visitor_id:payload.visitor_id,p_source:s.source,p_utm_source:s.utm_source,p_utm_medium:s.utm_medium,p_utm_campaign:s.utm_campaign,p_referrer_host:s.referrer_host,p_landing_path:location.pathname});ok=!e2;}}
 inFlight.delete(dayKey);
 if(!ok)try{localStorage.setItem(DAY,JSON.stringify(tracked.filter(k=>k.startsWith(today))));}catch{}
 }catch{/*tracking never blocks app*/}}
export async function captureLead(email:string,kind:string,consent:boolean){const s=getVisitorSource();
 const{error}=await (supabase as any).rpc('capture_lead',{p_email:email.trim(),p_kind:kind,p_source:s.source,p_consent:consent});if(error)throw error;}
export async function saveUserSource(userId:string,email:string|null){try{const s=getVisitorSource();
 await (supabase as any).from('user_sources').insert({user_id:userId,email,source:s.source,utm_source:s.utm_source,utm_medium:s.utm_medium,utm_campaign:s.utm_campaign});}catch{/*already saved / SQL pending*/}}

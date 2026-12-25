import { supabase } from '@/integrations/supabase/client';
// First-touch visitor source: UTM wins, else referrer host, else direct.
export type VisitorSource={source:string;utm_source:string|null;utm_medium:string|null;utm_campaign:string|null;referrer_host:string|null};
const KEY='xpenzy_source',VID='xpenzy_visitor_id',DAY='xpenzy_tracked_day';
function hostSource(h:string){if(/instagram/.test(h))return'instagram';if(/youtube|youtu\.be/.test(h))return'youtube';if(/facebook|fb\./.test(h))return'facebook';if(/google/.test(h))return'google';if(/whatsapp/.test(h))return'other';return h?'other':'direct';}
export function getVisitorSource():VisitorSource{try{const s=localStorage.getItem(KEY);if(s)return JSON.parse(s);}catch{/*ignore*/}
 const q=new URLSearchParams(location.search);let rh:string|null=null;try{rh=document.referrer?new URL(document.referrer).hostname:null;}catch{/*ignore*/}
 const utm=q.get('utm_source')?.toLowerCase()||null;
 const src:VisitorSource={source:utm?hostSource(utm):hostSource(rh||''),utm_source:utm,utm_medium:q.get('utm_medium'),utm_campaign:q.get('utm_campaign'),referrer_host:rh};
 try{localStorage.setItem(KEY,JSON.stringify(src));}catch{/*ignore*/}return src;}
function visitorId(){try{let v=localStorage.getItem(VID);if(!v){v=crypto.randomUUID();localStorage.setItem(VID,v);}return v;}catch{return 'anon';}}
export async function trackVisit(){try{const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 if(localStorage.getItem(DAY)===today)return;const s=getVisitorSource();
 const{error}=await (supabase as any).rpc('track_visit',{p_visitor_id:visitorId(),p_source:s.source,p_utm_source:s.utm_source,p_utm_medium:s.utm_medium,p_utm_campaign:s.utm_campaign,p_referrer_host:s.referrer_host,p_landing_path:location.pathname});
 if(!error)localStorage.setItem(DAY,today);}catch{/*tracking never blocks app*/}}
export async function captureLead(email:string,kind:string,consent:boolean){const s=getVisitorSource();
 const{error}=await (supabase as any).rpc('capture_lead',{p_email:email.trim(),p_kind:kind,p_source:s.source,p_consent:consent});if(error)throw error;}
export async function saveUserSource(userId:string,email:string|null){try{const s=getVisitorSource();
 await (supabase as any).from('user_sources').insert({user_id:userId,email,source:s.source,utm_source:s.utm_source,utm_medium:s.utm_medium,utm_campaign:s.utm_campaign});}catch{/*already saved / SQL pending*/}}

import { supabase } from '@/integrations/supabase/client';
// Visitor source: UTM always wins and overrides any stored source (e.g. an
// earlier direct visit), else first-touch referrer host, else direct.
export type VisitorSource={source:string;utm_source:string|null;utm_medium:string|null;utm_campaign:string|null;referrer_host:string|null};
const KEY='xpenzy_source',VID='xpenzy_visitor_id',DAY='xpenzy_tracked_day';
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
export async function trackVisit(){try{const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 const s=getVisitorSource();
 // Dedup per visitor/day/source: a direct visit earlier today must not
 // block a later Instagram/YouTube/Facebook UTM visit the same day.
 const dayKey=`${today}:${s.source}`;
 let tracked:string[]=[];try{tracked=JSON.parse(localStorage.getItem(DAY)||'[]');if(!Array.isArray(tracked))tracked=[];}catch{tracked=[];}
 if(tracked.includes(dayKey))return;
 const{error}=await (supabase as any).rpc('track_visit',{p_visitor_id:visitorId(),p_source:s.source,p_utm_source:s.utm_source,p_utm_medium:s.utm_medium,p_utm_campaign:s.utm_campaign,p_referrer_host:s.referrer_host,p_landing_path:location.pathname});
 if(!error)localStorage.setItem(DAY,JSON.stringify([...tracked.filter(k=>k.startsWith(today)),dayKey]));}catch{/*tracking never blocks app*/}}
export async function captureLead(email:string,kind:string,consent:boolean){const s=getVisitorSource();
 const{error}=await (supabase as any).rpc('capture_lead',{p_email:email.trim(),p_kind:kind,p_source:s.source,p_consent:consent});if(error)throw error;}
export async function saveUserSource(userId:string,email:string|null){try{const s=getVisitorSource();
 await (supabase as any).from('user_sources').insert({user_id:userId,email,source:s.source,utm_source:s.utm_source,utm_medium:s.utm_medium,utm_campaign:s.utm_campaign});}catch{/*already saved / SQL pending*/}}

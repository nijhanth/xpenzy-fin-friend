// Cloudflare Pages Function: city from edge (request.cf), IP never stored/sent.
export async function onRequestPost({request,env}:any){
 try{
  const b=await request.json(); const cf=request.cf||{}; const ua=request.headers.get('user-agent')||'';
  // Bot filter: crawlers/headless/automation never become visitor rows.
  // Cloudflare verified-bot / bot score used when present; IP never stored.
  const bm=cf.botManagement||{};
  const botUa=/bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|selenium|webdriver|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|facebookexternalhit|whatsapp|telegrambot|discordbot|twitterbot|linkedinbot|applebot|bingpreview|google-inspectiontool|adsbot|mediapartners-google|apis-google|feedfetcher|python-requests|curl\/|wget|axios|node-fetch|go-http-client|java\/|libwww|scrapy|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot/i;
  if(!ua||botUa.test(ua)||bm.verifiedBot===true||(typeof bm.score==='number'&&bm.score>0&&bm.score<30))
   return new Response(null,{status:204});
  const device=/iPad|Tablet/i.test(ua)?'Tablet':/Mobi|Android|iPhone/i.test(ua)?'Mobile':'Desktop';
  const browser=/Edg\//.test(ua)?'Edge':/Chrome\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':/Firefox\//.test(ua)?'Firefox':'Other';
  const os=/iPhone|iPad/.test(ua)?'iOS':/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':/Mac OS/.test(ua)?'macOS':'Other';
  const url=env.VITE_SUPABASE_URL||'https://vlafgohsqzhzqtcmlapt.supabase.co', key=env.VITE_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_A5cdyOopLgqfSVDTibrXvg_EeWqrCUP';
  const r=await fetch(`${url}/rest/v1/rpc/track_visit_v2`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
   body:JSON.stringify({p_visitor_id:b.visitor_id,p_source:b.source,p_utm_source:b.utm_source,p_utm_medium:b.utm_medium,p_utm_campaign:b.utm_campaign,p_referrer_host:b.referrer_host,p_landing_path:b.landing_path,p_city:cf.city||request.headers.get('cf-ipcity')||null,p_region:cf.region||request.headers.get('cf-region')||null,p_country:cf.country||request.headers.get('cf-ipcountry')||null,p_device:device,p_browser:browser,p_os:os})});
  // Non-2xx (e.g. SQL not run yet) tells the client to use its fallback RPC.
  return new Response(null,{status:r.ok?204:500});
 }catch{return new Response(null,{status:500});}
}

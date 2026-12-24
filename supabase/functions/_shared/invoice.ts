// Premium invoice PDF + email (no features section, matching approved
// samples). SMTP secrets (names only): INVOICE_SMTP_HOST, INVOICE_SMTP_PORT,
// INVOICE_SMTP_USER, INVOICE_SMTP_PASSWORD, INVOICE_FROM_EMAIL.
// Falls back to SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM.
// @ts-nocheck
const fmtDate=(iso)=>iso?new Date(iso).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}):'—';
const money=(paise)=>'₹'+(Number(paise||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2});
const esc=(s)=>String(s??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export async function invoicePdfBytes(p){
  const mod=await import('npm:jspdf@3.0.3'); const jsPDF=mod.jsPDF||mod.default?.jsPDF||mod.default;
  const doc=new jsPDF({unit:'mm',format:'a4'});
  const plan=p.plan==='premium'?'Premium':'Standard';
  const months=p.billing_months===3?'3 months':'1 month';
  const regularPaise=Number(p.regular_amount_paise||0);
  const hasOffer=regularPaise&&regularPaise!==Number(p.amount_paise);
  const offPct=hasOffer?Math.round((1-Number(p.amount_paise)/regularPaise)*100):0;
  // Font with ₹ glyph (Noto Sans) fetched at runtime; fallback helvetica+Rs.
  let font='helvetica', rupee='Rs. ';
  try{
    const load=async(url,name,style)=>{
      const buf=await (await fetch(url)).arrayBuffer();
      const bytes=new Uint8Array(buf); let bin='';
      for(let i=0;i<bytes.length;i+=8192) bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
      doc.addFileToVFS(name,btoa(bin)); doc.addFont(name,'NotoSans',style);
    };
    await load('https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@main/hinted/ttf/NotoSans/NotoSans-Regular.ttf','NotoSans-Regular.ttf','normal');
    await load('https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@main/hinted/ttf/NotoSans/NotoSans-Bold.ttf','NotoSans-Bold.ttf','bold');
    font='NotoSans'; rupee='₹';
  }catch{ /* fallback */ }
  const money=(paise)=>rupee+(Number(paise||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2});
  const setF=(style,size,r,g,b)=>{doc.setFont(font,style);doc.setFontSize(size);doc.setTextColor(r,g,b);};
  // ---- Header: emerald gradient + decorative circles + gold rule ----
  for(let x=0;x<210;x+=1){
    const t=x/210;
    doc.setFillColor(Math.round(4+2*t),Math.round(120-42*t),Math.round(87-28*t));
    doc.rect(x,0,1.05,46,'F');
  }
  try{
    doc.setGState(new doc.GState({opacity:0.14})); doc.setFillColor(255,255,255);
    doc.circle(178,4,30,'F'); doc.circle(202,44,20,'F'); doc.circle(120,-16,24,'F');
    doc.setGState(new doc.GState({opacity:1}));
  }catch{ /* opacity optional */ }
  doc.setFillColor(212,175,55); doc.rect(0,46,210,1.1,'F');
  // Logo in white rounded tile (real Xpenzy logo)
  doc.setFillColor(255,255,255); doc.roundedRect(14,10,26,26,5,5,'F');
  try{
    const buf=await (await fetch('https://xpenzy.in/xpenzy-logo.png')).arrayBuffer();
    const bytes=new Uint8Array(buf); let bin='';
    for(let i=0;i<bytes.length;i+=8192) bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
    doc.addImage('data:image/png;base64,'+btoa(bin),'PNG',16.5,12.5,21,21);
  }catch{ setF('bold',20,6,95,70); doc.text('X',27,27,{align:'center'}); }
  setF('bold',25,255,255,255); doc.text('Xpenzy',45,21);
  setF('normal',10,209,250,229); doc.text('Your money, organised.',45,28);
  setF('normal',9,167,243,208); doc.text('xpenzy.in  ·  support@xpenzy.in',45,34);
  setF('bold',11,245,197,66); doc.text('P A Y M E N T   R E C E I P T',196,15,{align:'right'});
  setF('bold',10,255,255,255); doc.text(`Receipt No: ${p.invoice_number}`,196,21.5,{align:'right'});
  setF('normal',9.5,209,250,229);
  doc.text(new Date(p.paid_at||p.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'}),196,27.5,{align:'right'});
  // Gold PAID pill with check
  doc.setFillColor(212,175,55); doc.roundedRect(168,31,28,8,4,4,'F');
  setF('bold',10,60,45,0); doc.text('✓ PAID',182,36.6,{align:'center'});
  // ---- Mint amount hero + offer badge ----
  doc.setFillColor(236,253,245); doc.roundedRect(14,54,182,34,5,5,'F');
  doc.setDrawColor(167,243,208); doc.roundedRect(14,54,182,34,5,5,'S');
  doc.setFillColor(212,175,55); doc.roundedRect(14,54,2.2,34,1,1,'F');
  setF('bold',9,107,114,128); doc.text('A M O U N T   P A I D',23,63);
  setF('bold',30,6,60,45); doc.text(money(p.amount_paise),23,77);
  if(hasOffer){
    const amtW=doc.getTextWidth(money(p.amount_paise));
    setF('normal',13,120,120,120); doc.text(money(regularPaise),27+amtW,77);
    doc.setDrawColor(185,28,28); doc.setLineWidth(0.5);
    doc.line(26+amtW,78.5,29+amtW+doc.getTextWidth(money(regularPaise)),74.5);
    // Offer badge
    doc.setFillColor(6,78,59); doc.roundedRect(128,59,60,24,4,4,'F');
    setF('bold',16,245,197,66); doc.text(`${offPct}% OFF`,158,68,{align:'center'});
    setF('normal',8.5,255,255,255);
    doc.text(p.discount_source==='price_lock'?'Christmas price locked':'Christmas & New Year offer',158,73.5,{align:'center'});
    setF('normal',8.5,167,243,208); doc.text(`You saved ${money(regularPaise-Number(p.amount_paise))}`,158,79,{align:'center'});
  }
  setF('normal',9.5,90,110,100); doc.text(`${plan} plan  ·  ${months}  ·  one-time payment, no autopay`,23,84.5);
  // ---- Billed to / Plan ----
  let y=98;
  const label=(x,text)=>{setF('bold',9,180,140,20);doc.text(text,x,y);doc.setFillColor(212,175,55);doc.rect(x,y+1.6,9,0.7,'F');};
  label(14,'B I L L E D   T O'); label(112,'P L A N');
  setF('bold',11.5,25,45,38); doc.text(String(p.email||'—'),14,y+8);
  doc.text(`${plan}  ·  ${months}`,112,y+8);
  setF('normal',9.5,120,130,125); doc.text('Xpenzy account holder',14,y+13.5);
  doc.text(plan==='Premium'?'All features, highest limits':'More limits, no ads',112,y+13.5);
  // ---- Plan validity timeline ----
  y=122;
  setF('bold',9,107,114,128); doc.text('P L A N   V A L I D I T Y',14,y);
  y+=7;
  doc.setDrawColor(209,250,229); doc.setLineWidth(1.6); doc.line(16,y,194,y);
  doc.setDrawColor(4,120,87); doc.line(16,y,34,y);
  doc.setFillColor(4,120,87); doc.circle(16,y,2.6,'F');
  doc.setFillColor(255,255,255); doc.setDrawColor(4,120,87); doc.setLineWidth(0.7); doc.circle(194,y,2.6,'FD');
  const days=p.period_start&&p.period_end?Math.round((new Date(p.period_end)-new Date(p.period_start))/86400000):(p.billing_months===3?90:30);
  setF('bold',10,25,45,38); doc.text(`Starts  ${fmtDate(p.period_start)}`,14,y+7);
  doc.text(`Expires  ${fmtDate(p.period_end)}`,196,y+7,{align:'right'});
  setF('normal',9.5,120,130,125); doc.text(`${days} days of ${plan}`,105,y+7,{align:'center'});
  // ---- Payment details striped ----
  y+=16;
  setF('bold',9,107,114,128); doc.text('P A Y M E N T   D E T A I L S',14,y);
  y+=4;
  const rows=[['Plan',`${plan} · ${months} (one-time, no autopay)`],
    ...(hasOffer?[['Regular price',money(regularPaise)],
      [p.discount_source==='price_lock'?'Christmas price locked':`Festival offer (${offPct}% off)`,'- '+money(regularPaise-Number(p.amount_paise))]]:[]),
    ['Amount paid',money(p.amount_paise)],
    ['Payment date',fmtDate(p.paid_at||p.created_at)],
    ['Validity',`${fmtDate(p.period_start)}  to  ${fmtDate(p.period_end)}`],
    ...(p.payment_method?[['Payment method',String(p.payment_method).toUpperCase()]]:[]),
    ...(p.razorpay_payment_id?[['Razorpay Payment ID',p.razorpay_payment_id]]:[]),
    ...(p.razorpay_order_id?[['Razorpay Order ID',p.razorpay_order_id]]:[]),
    ['Status','Paid']];
  rows.forEach(([k,v],i)=>{
    if(i%2===0){doc.setFillColor(240,250,244);doc.roundedRect(14,y,182,8.6,2,2,'F');}
    setF('normal',10,90,110,100); doc.text(k,19,y+5.8);
    if(k==='Status'){
      doc.setDrawColor(4,120,87); doc.setLineWidth(0.4); doc.roundedRect(172,y+1.2,19,6.2,3.1,3.1,'S');
      setF('bold',9,4,120,87); doc.text('✓ Paid',181.5,y+5.6,{align:'center'});
    }else{
      const green=k.startsWith('Festival')||k.startsWith('Christmas');
      setF(k==='Amount paid'?'bold':'normal',10,green?4:25,green?150:45,green?87:38);
      doc.text(doc.splitTextToSize(String(v),105),191,y+5.8,{align:'right'});
    }
    y+=8.6;
  });
  // ---- Good to know cream box ----
  y+=5;
  doc.setFillColor(255,251,235); doc.roundedRect(14,y,182,22,4,4,'F');
  doc.setDrawColor(253,230,138); doc.roundedRect(14,y,182,22,4,4,'S');
  setF('bold',9,150,110,10); doc.text('G O O D   T O   K N O W',20,y+7);
  setF('normal',9.5,107,83,16);
  doc.text('No refunds — once paid, your plan stays active until its expiry date.',20,y+13);
  doc.text('Manual renewal only, no autopay. Money is never taken automatically.',20,y+18.5);
  // ---- Footer ----
  y+=30;
  doc.setDrawColor(220,230,224); doc.setLineWidth(0.3); doc.line(14,y-4,196,y-4);
  setF('bold',11,6,78,59); doc.text('Thank you for choosing Xpenzy',105,y+2,{align:'center'});
  setF('normal',9,120,130,125);
  doc.text('Keep this receipt for your records. Questions?  support@xpenzy.in  ·  xpenzy.in',105,y+8,{align:'center'});
  doc.setFillColor(6,60,45); doc.rect(0,290,210,7,'F');
  return new Uint8Array(doc.output('arraybuffer'));
}

export function invoiceEmailHtml(p){
  const plan=p.plan==='premium'?'Premium':'Standard';
  const regular=p.regular_amount_paise&&Number(p.regular_amount_paise)!==Number(p.amount_paise)?money(p.regular_amount_paise):'';
  const saved=regular?money(Number(p.regular_amount_paise)-Number(p.amount_paise)):'';
  return `<!DOCTYPE html><html><body style="margin:0;background:#eef3f0;font-family:Arial,sans-serif;color:#17352a">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f0;padding:28px 12px"><tr><td align="center">
  <table width="640" cellpadding="0" cellspacing="0" style="max-width:100%;background:#fff;border-radius:24px;overflow:hidden">
  <tr><td style="background:linear-gradient(135deg,#064e3b,#059669);padding:34px 40px;color:#fff">
  <div style="font-size:28px;font-weight:800">Xpenzy</div>
  <div style="margin-top:14px;font-size:22px;font-weight:800">Payment successful 🎉</div>
  <p style="color:#d1fae5;line-height:1.6">Your ${plan} plan is active till <b>${esc(fmtDate(p.period_end))}</b>. Invoice <b>${esc(p.invoice_number)}</b> is attached.</p>
  <span style="background:#f5c542;color:#5a4000;font-weight:800;border-radius:999px;padding:6px 14px">PAID</span></td></tr>
  <tr><td style="padding:30px 40px">
  <div style="background:#ecfdf5;border-radius:18px;padding:22px;text-align:center">
  <div style="color:#065f46">${plan} · ${p.billing_months===3?'3 months':'1 month'}</div>
  <div style="font-size:38px;font-weight:800;color:#064e3b;margin:8px 0">${esc(money(p.amount_paise))}</div>
  ${regular?`<div style="color:#6b7280"><s>${esc(regular)}</s> · <b style="color:#065f46">You saved ${esc(saved)}</b></div>`:''}
  <div style="margin-top:12px;color:#374151">${esc(fmtDate(p.period_start))} → ${esc(fmtDate(p.period_end))}</div></div>
  <table width="100%" cellpadding="8" cellspacing="0" style="margin-top:22px;font-size:14px">
  <tr><td style="color:#6b7280">Invoice no</td><td align="right"><b>${esc(p.invoice_number)}</b></td></tr>
  <tr style="background:#f7faf8"><td style="color:#6b7280">Payment date</td><td align="right">${esc(fmtDate(p.paid_at||p.created_at))}</td></tr>
  ${p.payment_method?`<tr><td style="color:#6b7280">Method</td><td align="right">${esc(String(p.payment_method).toUpperCase())}</td></tr>`:''}
  ${p.razorpay_payment_id?`<tr style="background:#f7faf8"><td style="color:#6b7280">Razorpay Payment ID</td><td align="right">${esc(p.razorpay_payment_id)}</td></tr>`:''}
  </table>
  <p style="text-align:center;margin:26px 0"><a href="https://xpenzy.in/app?screen=subscription&invoice=1" style="background:#047857;color:#fff;text-decoration:none;font-weight:700;border-radius:999px;padding:13px 26px">View invoice</a></p>
  <p style="text-align:center;font-size:12px;color:#7a8b83">Same invoice PDF is attached and available in Subscription → Payment history.</p>
  <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:16px;padding:16px;font-size:13px;line-height:1.6;color:#6b5310"><b>Good to know</b><br>No autopay — money is never taken automatically. We remind you before expiry; renewal is your choice. No refunds; plan stays active until ${esc(fmtDate(p.period_end))}.</div>
  </td></tr>
  <tr><td style="background:#064e3b;padding:24px;text-align:center;color:#d1fae5">
  <b style="color:#fff">Thank you for choosing Xpenzy 💚</b><br>
  <a href="mailto:support@xpenzy.in" style="color:#fde68a">support@xpenzy.in</a> · <a href="https://xpenzy.in" style="color:#fde68a">xpenzy.in</a></td></tr>
  </table></td></tr></table></body></html>`;
}

// Chunked base64 for the PDF attachment. denomailer only treats a
// Uint8Array as binary when encoding:'binary' is set; without it the
// bytes go through text encoding and the PDF corrupts (Gmail then
// cannot preview it). Base64 string + encoding:'base64' is explicit.
const bytesToBase64=(bytes)=>{
  let bin='';
  for(let i=0;i<bytes.length;i+=0x8000){
    bin+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  }
  return btoa(bin);
};

// Claim-first idempotent send: verify + webhook + app retry can all call
// this; only the claim winner sends, sent_at stops every later call.
export async function sendInvoiceEmail(admin, orderId, force=false){
  try{
    let {data:claimed,error:claimError}=await admin.rpc('claim_invoice_email',{p_order_id:orderId});
    if(claimError) return {ok:false,reason:'claim_failed'};
    if(!claimed&&force){
      // Resend after a recorded failure (e.g. PDF error): release the
      // stale claim only when an error was recorded and nothing sent.
      await admin.from('payment_orders').update({invoice_email_claimed_at:null})
        .eq('id',orderId).is('invoice_email_sent_at',null).not('invoice_email_error','is',null);
      ({data:claimed}=await admin.rpc('claim_invoice_email',{p_order_id:orderId}));
    }
    if(!claimed) return {ok:true,skipped:true};
    const {data:p}=await admin.from('payment_orders').select('*').eq('id',orderId).maybeSingle();
    if(!p?.email) throw new Error('no_email');
    if(!p.invoice_number){
      const {data:num}=await admin.rpc('ensure_invoice_number',{p_order_id:orderId});
      p.invoice_number=num;
    }
    const host=Deno.env.get('INVOICE_SMTP_HOST')||Deno.env.get('SMTP_HOST')||'';
    const user=Deno.env.get('INVOICE_SMTP_USER')||Deno.env.get('SMTP_USER')||'';
    const pass=Deno.env.get('INVOICE_SMTP_PASSWORD')||Deno.env.get('SMTP_PASS')||'';
    const port=Number(Deno.env.get('INVOICE_SMTP_PORT')||Deno.env.get('SMTP_PORT')||465);
    const from=Deno.env.get('INVOICE_FROM_EMAIL')||Deno.env.get('SMTP_FROM')||'Xpenzy <support@xpenzy.in>';
    if(!host||!user||!pass) throw new Error('smtp_not_configured');
    const pdf=await invoicePdfBytes(p);
    const {SMTPClient}=await import('https://deno.land/x/denomailer@1.6.0/mod.ts');
    const client=new SMTPClient({connection:{hostname:host,port,tls:port===465,auth:{username:user,password:pass}}});
    const plan=p.plan==='premium'?'Premium':'Standard';
    await client.send({from,to:p.email,
      subject:`Your Xpenzy ${plan} invoice — ${money(p.amount_paise)}`,
      content:`Payment successful. ${plan} active till ${fmtDate(p.period_end)}. Invoice ${p.invoice_number} attached.`,
      html:invoiceEmailHtml(p),
      attachments:[{filename:`xpenzy-invoice-${p.invoice_number}.pdf`,content:bytesToBase64(pdf),encoding:'base64',contentType:'application/pdf'}]});
    await client.close();
    await admin.from('payment_orders').update({invoice_email_sent_at:new Date().toISOString(),invoice_email_error:null}).eq('id',orderId);
    return {ok:true,sent:true};
  }catch(e){
    const reason=String(e?.message||e).slice(0,180);
    console.error('invoice email failed',reason);
    // Release claim so a later verify/webhook/app retry can send.
    await admin.from('payment_orders').update({invoice_email_claimed_at:null,invoice_email_error:reason}).eq('id',orderId).is('invoice_email_sent_at',null);
    return {ok:false,reason};
  }
}

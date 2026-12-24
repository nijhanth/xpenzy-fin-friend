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
    doc.setFillColor(Math.round(6-4*t),Math.round(95-51*t),Math.round(70-36*t));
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
  setF('bold',11,245,197,66); doc.text('P A Y M E N T   I N V O I C E',196,15,{align:'right'});
  setF('bold',10,255,255,255); doc.text(`Invoice No: ${p.invoice_number}`,196,21.5,{align:'right'});
  setF('normal',9.5,209,250,229);
  doc.text(new Date(p.paid_at||p.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'}),196,27.5,{align:'right'});
  // Gold PAID pill with check
  doc.setFillColor(212,175,55); doc.roundedRect(168,31,28,8,4,4,'F');
  setF('bold',10,255,255,255); doc.text('✓ PAID',182,36.6,{align:'center'});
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
  doc.text('Keep this invoice for your records. Questions?  support@xpenzy.in  ·  xpenzy.in',105,y+8,{align:'center'});
  doc.setFillColor(6,60,45); doc.rect(0,290,210,7,'F');
  return new Uint8Array(doc.output('arraybuffer'));
}

export function invoiceEmailHtml(p){
  const plan=p.plan==='premium'?'Premium':'Standard';
  const months=p.billing_months===3?'3 months':'1 month';
  const days=p.period_start&&p.period_end?Math.max(1,Math.round((new Date(p.period_end)-new Date(p.period_start))/86400000)):(p.billing_months===3?90:30);
  const regularPaise=Number(p.regular_amount_paise||0);
  const hasOffer=regularPaise&&regularPaise!==Number(p.amount_paise);
  const offPct=hasOffer?Math.round((1-Number(p.amount_paise)/regularPaise)*100):0;
  const offerLabel=p.discount_source==='price_lock'?'Christmas price locked':'Christmas & New Year offer';
  const longDate=p.paid_at||p.created_at?new Date(p.paid_at||p.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'}):'—';
  // Same layout/colours as the invoice PDF (approved premium design):
  // emerald gradient header + circles + gold rule, mint amount hero with
  // gold left bar + dark offer box, Billed to / Plan, validity timeline,
  // striped payment details, cream Good-to-know, centred thank-you,
  // dark bottom strip. Email-only content kept: welcome line + buttons.
  // Dark-mode safe: explicit colour on every text node, bgcolor + solid
  // gradient backgrounds so Gmail dark mode does not invert header text.
  const detailRows=[
    ['Plan',`${plan} · ${months} (one-time, no autopay)`,''],
    ...(hasOffer?[['Regular price',esc(money(regularPaise)),''],
      [p.discount_source==='price_lock'?'Christmas price locked':`Festival offer (${offPct}% off)`,'- '+esc(money(regularPaise-Number(p.amount_paise))),'green']]:[]),
    ['Amount paid',esc(money(p.amount_paise)),'bold'],
    ['Payment date',esc(fmtDate(p.paid_at||p.created_at)),''],
    ['Validity',`${esc(fmtDate(p.period_start))} to ${esc(fmtDate(p.period_end))}`,''],
    ...(p.payment_method?[['Payment method',esc(String(p.payment_method).toUpperCase()),'']]:[]),
    ...(p.razorpay_payment_id?[['Razorpay Payment ID',esc(p.razorpay_payment_id),'']]:[]),
    ...(p.razorpay_order_id?[['Razorpay Order ID',esc(p.razorpay_order_id),'']]:[]),
    ['Status','<span style="display:inline-block;border:1.5px solid #047857;color:#047857;font-weight:700;font-size:12px;padding:3px 14px;border-radius:999px">✓ Paid</span>',''],
  ];
  const rowsHtml=detailRows.map(([k,v,kind],i)=>`<tr class="${i%2===0?'stripe':''}"${i%2===0?' bgcolor="#f0faf4"':''}><td class="mut" style="padding:10px 14px;color:#5a6e64;font-size:14px">${k}</td><td class="txt" align="right" style="padding:10px 14px;color:${kind==='green'?'#049657':'#192d26'};font-size:14px;${kind==='bold'?'font-weight:800':''}">${v}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>Your Xpenzy ${plan} invoice — ${esc(money(p.amount_paise))}</title>
<style>
:root{color-scheme:light dark}
.hdr,.hdr *{color:#ffffff!important}
.hdr .gold{color:#f5c542!important}
.hdr .sub{color:#d1fae5!important}
.hdr .sub2{color:#a7f3d0!important}
@media only screen and (max-width:600px){
 .pad{padding-left:20px!important;padding-right:20px!important}
 .hdr-pad{padding:26px 20px 22px!important}
 .hdr-r{display:block!important;width:100%!important;text-align:left!important;padding-top:18px!important}
 .offer{display:block!important;width:100%!important;padding:14px 0 0!important}
 .amt{font-size:38px!important}
}
@media (prefers-color-scheme:dark){
 body,.wrap{background:#0b1712!important}
 .card{background:#101d17!important}
 .txt{color:#e8f5ee!important}
 .mut{color:#9db8ab!important}
 .mint{background:#0f2e21!important;border-color:#1d4d38!important}
 .amt{color:#6ee7b7!important}
 .stripe{background:#16281f!important}
 .note{background:#2a2110!important;border-color:#6b5310!important;color:#fde68a!important}
 .note *{color:#fde68a!important}
 .btn2{background:#101d17!important;color:#6ee7b7!important;border-color:#6ee7b7!important}
 .rule{background:#1d4d38!important}
}
[data-ogsc] .hdr,[data-ogsc] .hdr *{color:#ffffff!important}
[data-ogsb] .hdr{background:#064e3b!important}
</style></head>
<body style="margin:0;padding:0;background:#eef3f0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,'Noto Sans',sans-serif;color:#192d26">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Payment successful. ${plan} is active till ${esc(fmtDate(p.period_end))}. Invoice attached.</div>
<table role="presentation" class="wrap" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef3f0" style="background:#eef3f0;padding:28px 12px"><tr><td align="center">
<table role="presentation" class="card" width="640" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="width:640px;max-width:100%;background:#ffffff;overflow:hidden">
<tr><td class="hdr hdr-pad" bgcolor="#064e3b" style="background:#064e3b;background-image:radial-gradient(circle at 88% -30%,rgba(255,255,255,.16) 0 120px,transparent 121px),radial-gradient(circle at 102% 115%,rgba(255,255,255,.13) 0 84px,transparent 85px),linear-gradient(90deg,#065f46 0%,#064e3b 45%,#022c22 100%);padding:34px 40px 30px;color:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="76" valign="top"><span style="display:inline-block;background:#ffffff;border-radius:18px;padding:7px"><img src="https://xpenzy.in/xpenzy-logo.png" width="62" height="62" alt="Xpenzy" style="display:block;border-radius:12px;background:#ffffff"></span></td>
<td valign="top" style="padding-left:16px;color:#ffffff"><div style="font-size:36px;font-weight:800;letter-spacing:-.02em;line-height:1.05;color:#ffffff">Xpenzy</div><div class="sub" style="font-size:14px;margin-top:4px;color:#d1fae5">Your money, organised.</div><div class="sub2" style="font-size:12.5px;margin-top:4px;color:#a7f3d0">xpenzy.in · support@xpenzy.in</div></td>
</tr></table></td>
<td class="hdr-r" width="215" valign="top" align="right" style="color:#ffffff">
<div class="gold" style="font-size:13px;font-weight:800;letter-spacing:.32em;color:#f5c542">PAYMENT INVOICE</div>
<div style="font-size:14px;font-weight:700;margin-top:8px;color:#ffffff">Invoice No: ${esc(p.invoice_number)}</div>
<div class="sub" style="font-size:13px;margin-top:5px;color:#d1fae5">${esc(longDate)}</div>
<div style="margin-top:10px"><span style="display:inline-block;background:#d4af37;background-image:linear-gradient(#d4af37,#d4af37);color:#ffffff;font-weight:800;font-size:13px;letter-spacing:.08em;padding:8px 26px;border-radius:999px">✓ PAID</span></div>
</td>
</tr></table>
</td></tr>
<tr><td style="height:4px;background:#d4af37;background-image:linear-gradient(#d4af37,#d4af37);font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td class="pad" style="padding:28px 40px 0">
<div style="font-size:11px;font-weight:800;letter-spacing:.22em;color:#047857">PAYMENT SUCCESSFUL</div>
<h1 class="txt" style="margin:7px 0 6px;font-size:27px;line-height:1.2;letter-spacing:-.02em;color:#063c2d">Welcome to ${plan} 🎉</h1>
<p class="mut" style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#5a6e64">Thank you for choosing Xpenzy. Your ${plan} plan is now active till <b class="txt" style="color:#192d26">${esc(fmtDate(p.period_end))}</b> — invoice <b class="txt" style="color:#192d26">${esc(p.invoice_number)}</b> is attached.</p>
<table role="presentation" class="mint" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ecfdf5" style="background:#ecfdf5;border:1px solid #a7f3d0;border-left:6px solid #d4af37;border-radius:16px"><tr><td style="padding:22px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top"><div style="font-size:11px;font-weight:800;letter-spacing:.28em;color:#6b7280">AMOUNT PAID</div>
<div style="margin-top:7px"><span class="amt" style="font-size:44px;font-weight:800;letter-spacing:-.03em;color:#063c2d">${esc(money(p.amount_paise))}</span>${hasOffer?` <span class="mut" style="font-size:18px;color:#787878;text-decoration:line-through;text-decoration-color:#b91c1c">${esc(money(regularPaise))}</span>`:''}</div>
<div class="mut" style="font-size:12.5px;margin-top:6px;color:#5a6e64;white-space:nowrap">${plan} plan · ${months} · one-time payment, no autopay</div></td>
${hasOffer?`<td class="offer" width="205" valign="middle" align="right" style="padding-left:18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#064e3b" style="background:#064e3b;background-image:linear-gradient(#064e3b,#064e3b);border-radius:14px"><tr><td align="center" style="padding:16px 12px"><div style="font-size:25px;font-weight:800;color:#f5c542">${offPct}% OFF</div><div style="font-size:12.5px;margin-top:4px;color:#ffffff">${offerLabel}</div><div style="font-size:12.5px;margin-top:4px;color:#a7f3d0">You saved ${esc(money(regularPaise-Number(p.amount_paise)))}</div></td></tr></table></td>`:''}
</tr></table></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px"><tr>
<td width="52%" valign="top"><div style="font-size:11px;font-weight:800;letter-spacing:.28em;color:#b48c14">BILLED TO</div><div style="width:34px;height:3px;background:#d4af37;margin-top:6px;border-radius:99px"></div>
<div class="txt" style="font-size:16px;font-weight:700;margin-top:10px;color:#192d26;word-break:break-all">${esc(p.email||'—')}</div><div class="mut" style="font-size:13px;margin-top:3px;color:#78827d">Xpenzy account holder</div></td>
<td valign="top"><div style="font-size:11px;font-weight:800;letter-spacing:.28em;color:#b48c14">PLAN</div><div style="width:34px;height:3px;background:#d4af37;margin-top:6px;border-radius:99px"></div>
<div class="txt" style="font-size:16px;font-weight:700;margin-top:10px;color:#192d26">${plan} · ${months}</div><div class="mut" style="font-size:13px;margin-top:3px;color:#78827d">${plan==='Premium'?'All features, highest limits':'More limits, no ads'}</div></td>
</tr></table>
<div style="font-size:11px;font-weight:800;letter-spacing:.28em;color:#6b7280;margin-top:30px">PLAN VALIDITY</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px"><tr>
<td width="14"><span style="display:inline-block;width:13px;height:13px;border-radius:50%;background:#047857"></span></td>
<td><div style="height:5px;background:#d1fae5;border-radius:99px"><div style="width:12%;height:5px;background:#047857;border-radius:99px;font-size:0">&nbsp;</div></div></td>
<td width="14" align="right"><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#ffffff;border:2.5px solid #047857"></span></td>
</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px"><tr>
<td class="txt" style="font-size:14px;color:#192d26"><b>Starts</b>&nbsp; ${esc(fmtDate(p.period_start))}</td>
<td class="mut" align="center" style="font-size:13px;color:#78827d">${days} days of ${plan}</td>
<td class="txt" align="right" style="font-size:14px;color:#192d26"><b>Expires</b>&nbsp; ${esc(fmtDate(p.period_end))}</td>
</tr></table>
<div style="font-size:11px;font-weight:800;letter-spacing:.28em;color:#6b7280;margin:30px 0 12px">PAYMENT DETAILS</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px"><tr>
<td align="center" style="padding-right:6px"><a href="https://xpenzy.in/app?screen=subscription&amp;invoice=1" style="display:block;background:#065f46;background-image:linear-gradient(135deg,#065f46,#022c22);color:#ffffff;text-decoration:none;font-weight:800;font-size:15px;padding:15px 18px;border-radius:14px">⬇ View invoice</a></td>
<td align="center" style="padding-left:6px"><a class="btn2" href="https://xpenzy.in/app" style="display:block;background:#ffffff;color:#047857;border:1.5px solid #047857;text-decoration:none;font-weight:800;font-size:15px;padding:13px 18px;border-radius:14px">Open Xpenzy</a></td>
</tr></table>
<p class="mut" style="text-align:center;font-size:12.5px;color:#78827d;margin:11px 0 0">The same invoice PDF is attached and also available in Subscription → Payment history.</p>
<div class="note" style="background:#fffbeb;border:1px solid #fde68a;border-radius:16px;padding:18px 20px;margin:26px 0 0">
<div style="font-size:11px;font-weight:800;letter-spacing:.28em;color:#966e0a">GOOD TO KNOW</div>
<div style="font-size:13.5px;line-height:1.65;margin-top:8px;color:#6b5310">No refunds — once paid, your plan stays active until its expiry date.<br>Manual renewal only, no autopay. Money is never taken automatically. We will remind you before expiry, and renewal is always your choice.</div></div>
<div class="rule" style="height:1px;background:#dce6e0;margin:30px 0 20px"></div>
<div align="center" style="padding-bottom:26px">
<div class="txt" style="font-size:17px;font-weight:800;color:#064e3b">Thank you for choosing Xpenzy 💚</div>
<div class="mut" style="font-size:13px;line-height:1.65;margin-top:6px;color:#78827d">Keep this invoice for your records. Questions? <a href="mailto:support@xpenzy.in" style="color:#047857;font-weight:700;text-decoration:none">support@xpenzy.in</a> · <a href="https://xpenzy.in" style="color:#047857;font-weight:700;text-decoration:none">xpenzy.in</a></div>
</div>
</td></tr>
<tr><td style="height:14px;background:#063c2d;background-image:linear-gradient(#063c2d,#063c2d);font-size:0;line-height:0">&nbsp;</td></tr>
</table>
<div class="mut" style="font-size:11px;color:#8aa096;margin-top:16px">You received this email because a payment was made for your Xpenzy account.</div>
</td></tr></table></body></html>`;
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

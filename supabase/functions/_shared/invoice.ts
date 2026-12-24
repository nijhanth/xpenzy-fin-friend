// Premium invoice PDF + email (no features section, matching approved
// samples). SMTP secrets (names only): INVOICE_SMTP_HOST, INVOICE_SMTP_PORT,
// INVOICE_SMTP_USER, INVOICE_SMTP_PASSWORD, INVOICE_FROM_EMAIL.
// Falls back to SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM.
// @ts-nocheck
const fmtDate=(iso)=>iso?new Date(iso).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}):'—';
const money=(paise)=>'Rs. '+(Number(paise||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2});
const esc=(s)=>String(s??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export async function invoicePdfBytes(p){
  const jspdfMod=await import('npm:jspdf@3.0.3');
  const jsPDF=jspdfMod.jsPDF||jspdfMod.default?.jsPDF||jspdfMod.default;
  if(typeof jsPDF!=='function') throw new Error('jspdf_constructor_missing');
  const doc=new jsPDF({unit:'mm',format:'a4'});
  const plan=p.plan==='premium'?'Premium':'Standard';
  const regular=p.regular_amount_paise&&Number(p.regular_amount_paise)!==Number(p.amount_paise)?money(p.regular_amount_paise):null;
  const saved=regular?money(Number(p.regular_amount_paise)-Number(p.amount_paise)):null;
  // Emerald header + gold rule
  doc.setFillColor(6,78,59); doc.rect(0,0,210,42,'F');
  doc.setFillColor(4,120,87); doc.rect(0,42,210,1.6,'F');
  doc.setFillColor(245,197,66); doc.rect(0,43.6,210,0.8,'F');
  doc.setTextColor(255,255,255); doc.setFont('helvetica','bold'); doc.setFontSize(24);
  doc.text('Xpenzy',15,19);
  doc.setFont('helvetica','normal'); doc.setFontSize(10);
  doc.text('xpenzy.in  ·  support@xpenzy.in',15,27);
  doc.setFont('helvetica','bold'); doc.setFontSize(14);
  doc.text('Payment Receipt / Invoice',195,19,{align:'right'});
  doc.setFont('helvetica','normal'); doc.setFontSize(10);
  doc.text(`Invoice No: ${p.invoice_number}`,195,27,{align:'right'});
  doc.setFillColor(245,197,66); doc.roundedRect(172,31,23,7,3.5,3.5,'F');
  doc.setTextColor(90,64,0); doc.setFont('helvetica','bold'); doc.setFontSize(9);
  doc.text('PAID',183.5,35.8,{align:'center'});
  // Amount hero
  doc.setFillColor(236,253,245); doc.roundedRect(15,54,180,34,4,4,'F');
  doc.setTextColor(6,95,70); doc.setFont('helvetica','normal'); doc.setFontSize(10);
  doc.text(`${plan} · ${p.billing_months===3?'3 months':'1 month'}`,22,64);
  doc.setTextColor(6,78,59); doc.setFont('helvetica','bold'); doc.setFontSize(28);
  doc.text(money(p.amount_paise),22,79);
  if(regular){doc.setFontSize(11);doc.setTextColor(110,110,110);doc.setFont('helvetica','normal');
    doc.text(regular,188,68,{align:'right'});
    doc.setTextColor(6,95,70);doc.setFont('helvetica','bold');
    doc.text(`You saved ${saved}`,188,76,{align:'right'});}
  // Billed / validity
  let y=102;
  const col=(x,label,value)=>{doc.setTextColor(120,120,120);doc.setFont('helvetica','normal');doc.setFontSize(9);
    doc.text(label.toUpperCase(),x,y);doc.setTextColor(25,45,38);doc.setFont('helvetica','bold');doc.setFontSize(11);
    doc.text(doc.splitTextToSize(value,82),x,y+6);};
  col(15,'Billed to',p.email||'—');
  col(110,'Validity',`${fmtDate(p.period_start)} to ${fmtDate(p.period_end)}`);
  y+=24;
  // Details table (striped)
  const rows=[['Payment date',fmtDate(p.paid_at||p.created_at)],
    ['Plan',`${plan} (${p.billing_months===3?'3 months':'1 month'}, one-time, no autopay)`],
    ...(regular?[['Regular price',regular]]:[]),
    ['Amount paid',money(p.amount_paise)],
    ...(p.payment_method?[['Payment method',String(p.payment_method).toUpperCase()]]:[]),
    ...(p.razorpay_payment_id?[['Razorpay Payment ID',p.razorpay_payment_id]]:[]),
    ...(p.razorpay_order_id?[['Razorpay Order ID',p.razorpay_order_id]]:[]),
    ['Status','Paid']];
  rows.forEach(([k,v],i)=>{if(i%2===0){doc.setFillColor(247,250,248);doc.rect(15,y-5,180,10,'F');}
    doc.setTextColor(110,110,110);doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text(k,19,y+1.5);
    doc.setTextColor(25,45,38);doc.setFont('helvetica',k==='Amount paid'||k==='Status'?'bold':'normal');
    doc.text(doc.splitTextToSize(v,100),191,y+1.5,{align:'right'});y+=10;});
  y+=8;
  doc.setFillColor(255,251,235);doc.roundedRect(15,y,180,24,3,3,'F');
  doc.setTextColor(122,91,0);doc.setFont('helvetica','bold');doc.setFontSize(10);doc.text('Good to know',20,y+8);
  doc.setFont('helvetica','normal');doc.setFontSize(9);
  doc.text(doc.splitTextToSize('No autopay — money is never taken automatically. No refunds; your plan stays active until its expiry date. Questions: support@xpenzy.in',170),20,y+15);
  doc.setTextColor(6,78,59);doc.setFont('helvetica','bold');doc.setFontSize(12);
  doc.text('Thank you for choosing Xpenzy',105,282,{align:'center'});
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
      subject:`Your Xpenzy ${plan} invoice — ${money(p.amount_paise).replace('Rs. ','₹')}`,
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

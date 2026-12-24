// Premium Payment Receipt / Invoice PDF (approved sample, no features
// section, no GST claim). Invoice no XPZ-YYYY-000001 is assigned
// server-side by ensure_invoice_number() on first use after payment.
import { supabase } from '@/integrations/supabase/client';

export interface InvoicePayment {
  id: string; email?: string | null; plan: string; billing_months: number;
  amount_paise: number; regular_amount_paise?: number | null;
  discount_source?: string | null; status: string;
  payment_method?: string | null; razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null; paid_at?: string | null;
  period_start?: string | null; period_end?: string | null;
  invoice_number?: string | null; created_at: string;
}
const fmtDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—';
const money = (paise: number) => 'Rs. ' + (Number(paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 });

export async function invoicePdfBytes(p){
  const {default:jsPDF}=await import('jspdf');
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
  return doc.output('blob') as Blob;
}


async function invoiceBlob(p: InvoicePayment, email?: string | null) {
  if (p.status !== 'paid') throw new Error('Invoice is available after payment succeeds.');
  let invoiceNumber = p.invoice_number || null;
  if (!invoiceNumber) {
    const { data, error } = await supabase.rpc('ensure_invoice_number' as never, { p_order_id: p.id } as never);
    if (error || !data) throw new Error('Could not assign invoice number. Please try again.');
    invoiceNumber = String(data);
  }
  const blob = await invoicePdfBytes({ ...p, email: email || p.email, invoice_number: invoiceNumber });
  return { blob, filename: `xpenzy-invoice-${invoiceNumber}.pdf` };
}

export async function downloadPaymentInvoice(p: InvoicePayment, email?: string | null) {
  const { blob, filename } = await invoiceBlob(p, email);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function viewPaymentInvoice(p: InvoicePayment, email?: string | null) {
  // Open the tab first (user tap) so popup blockers allow it, then
  // point it at the generated PDF.
  const tab = window.open('', '_blank');
  try {
    const { blob } = await invoiceBlob(p, email);
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url;
    else window.location.href = url;
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

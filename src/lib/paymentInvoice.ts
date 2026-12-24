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

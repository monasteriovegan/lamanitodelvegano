'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { guardarViaPagoPedido } from '../actions';
import { PAYMENT_CHANNELS, paymentChannelLabel } from '@/lib/orders/payment-channel';

export default function PaymentChannelEditor({id,value}: {id:number;value?:string|null}) {
  const router = useRouter();
  const [channel,setChannel] = useState(value || '');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  async function save() {
    setBusy(true); setMessage('');
    try {
      await guardarViaPagoPedido(id,channel || null);
      setMessage('Vía de pago guardada.');
      router.refresh();
    } catch { setMessage('No se pudo guardar. Revisa tus permisos.'); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-white">
    <label htmlFor="payment-channel">Vía de pago</label>
    <select id="payment-channel" className="rounded border border-white/20 bg-[#101815] px-3 py-2" value={channel} onChange={e=>setChannel(e.target.value)}>
      <option value="">Sin registrar</option>
      {PAYMENT_CHANNELS.map(c=><option key={c} value={c}>{paymentChannelLabel(c)}</option>)}
    </select>
    <button type="button" disabled={busy || channel === (value || '')} onClick={()=>void save()} className="rounded border border-neon/40 px-3 py-2 text-neon disabled:opacity-50">Guardar vía</button>
    <span role="status">{message}</span>
  </div>;
}

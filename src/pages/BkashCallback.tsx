import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { getPendingOrder, clearPendingOrder } from '@/services/bkashService';
import { createOrder as createOrderApi } from '@/services/api';
import { CheckCircle, XCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { trackPurchase } from '@/lib/pixelEvents';
import { recordOrder } from '@/lib/fraudChecker';
import { clearCheckoutDraft } from '@/lib/checkoutDraft';

type Status = 'processing' | 'success' | 'failed' | 'cancelled';

/** Payment verification logic is unchanged; only presentation and wording were updated. */
export default function BkashCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>('processing');
  const [message, setMessage] = useState('পেমেন্ট যাচাই করা হচ্ছে…');
  const [orderId, setOrderId] = useState('');
  const [trxId, setTrxId] = useState('');

  useEffect(() => {
    const bkashStatus = searchParams.get('status');
    const paymentID = searchParams.get('paymentID');
    const trxIDParam = searchParams.get('trxID');
    const errorParam = searchParams.get('error');

    if (bkashStatus === 'cancel') {
      setStatus('cancelled');
      setMessage('আপনি পেমেন্ট বাতিল করেছেন। কোনো টাকা কাটা হয়নি।');
      clearPendingOrder();
      return;
    }

    if (bkashStatus === 'failure' || (!bkashStatus && !paymentID)) {
      setStatus('failed');
      setMessage(errorParam ? decodeURIComponent(errorParam) : 'পেমেন্ট সম্পন্ন হয়নি। আবার চেষ্টা করুন।');
      clearPendingOrder();
      return;
    }

    if (bkashStatus === 'success') {
      if (trxIDParam) setTrxId(trxIDParam);
      (async () => {
        try {
          const pendingOrder = getPendingOrder();
          if (pendingOrder) {
            pendingOrder.paymentTxnId = trxIDParam || '';
            pendingOrder.payment = 'bkash';
            pendingOrder.status = 'confirmed';
            try {
              await createOrderApi(pendingOrder);
            } catch {
              // Order may already exist from server-side callback — ignore
            }
            setOrderId(pendingOrder.orderId);
            recordOrder(pendingOrder.customerPhone, pendingOrder.total);
            trackPurchase(
              pendingOrder.orderId,
              pendingOrder.total,
              pendingOrder.items?.map((i) => ({ id: i.productId || '', quantity: i.quantity, name: i.productName, price: i.price, category: '' })) || [],
              pendingOrder.delivery,
              pendingOrder.couponCode,
              { name: pendingOrder.customerName, phone: pendingOrder.customerPhone, district: pendingOrder.district },
            );
          }
          clearPendingOrder();
          clearCheckoutDraft();
          setStatus('success');
          setMessage('পেমেন্ট সফল হয়েছে');
        } catch {
          clearPendingOrder();
          setStatus('success');
          setMessage('পেমেন্ট সফল হয়েছে');
        }
      })();
      return;
    }

    setStatus('failed');
    setMessage('পেমেন্টের অবস্থা যাচাই করা যায়নি। আমাদের সাথে যোগাযোগ করুন।');
    clearPendingOrder();
  }, [searchParams]);

  return (
    <div className="container flex min-h-[60vh] items-center justify-center py-10">
      <div className="surface w-full max-w-md space-y-4 p-6 text-center md:p-8" role={status === 'processing' ? 'status' : 'alert'}>
        {status === 'processing' && (
          <>
            <Loader2 className="mx-auto h-12 w-12 animate-spin text-muted-foreground" aria-hidden="true" />
            <h1 className="text-xl">{message}</h1>
            <p className="text-[15px] text-muted-foreground">অনুগ্রহ করে এই পেজটি বন্ধ করবেন না।</p>
          </>
        )}
        {status === 'success' && (
          <>
            <CheckCircle className="mx-auto h-12 w-12 text-success" aria-hidden="true" />
            <h1 className="text-xl">{message}</h1>
            {orderId && <p className="text-[15px] text-muted-foreground">অর্ডার আইডি: <span className="font-mono font-bold text-foreground">{orderId}</span></p>}
            {trxId && <p className="text-[15px] text-muted-foreground">TrxID: <span className="font-mono font-bold text-foreground">{trxId}</span></p>}
            <p className="text-[15px] text-muted-foreground">আমরা শীঘ্রই আপনার সাথে যোগাযোগ করবো।</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" onClick={() => navigate(orderId ? `/track-order?oid=${encodeURIComponent(orderId)}` : '/track-order')}>অর্ডার ট্র্যাক করুন</Button>
              <Button onClick={() => navigate('/')}>হোমে যান</Button>
            </div>
          </>
        )}
        {(status === 'failed' || status === 'cancelled') && (
          <>
            <XCircle className="mx-auto h-12 w-12 text-destructive" aria-hidden="true" />
            <h1 className="text-xl">{message}</h1>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" onClick={() => navigate('/')}>হোমে যান</Button>
              <Button onClick={() => navigate('/cart')}>আবার চেষ্টা করুন</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

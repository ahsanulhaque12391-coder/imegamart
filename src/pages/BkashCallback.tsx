import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { getPendingOrder, clearPendingOrder } from '@/services/bkashService';
import { CheckCircle, XCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { trackPurchase } from '@/lib/pixelEvents';
import { recordOrder } from '@/lib/fraudChecker';
import { clearCheckoutDraft } from '@/lib/checkoutDraft';
import { useCart } from '@/contexts/CartContext';

type Status = 'processing' | 'success' | 'failed' | 'cancelled';

/** Only known outcome codes are shown; nothing from the URL is rendered as text. */
const FAILURE_MESSAGES: Record<string, string> = {
  amount_mismatch: 'পেমেন্টের পরিমাণ অর্ডারের মোটের সাথে মেলেনি, তাই অর্ডারটি নিশ্চিত হয়নি। টাকা কেটে থাকলে আমাদের সাথে যোগাযোগ করুন।',
  invoice_mismatch: 'পেমেন্টটি এই অর্ডারের সাথে মেলেনি, তাই অর্ডারটি নিশ্চিত হয়নি। টাকা কেটে থাকলে আমাদের সাথে যোগাযোগ করুন।',
  duplicate_payment: 'এই অর্ডারের পেমেন্ট আগেই হয়ে গেছে। দ্বিতীয় পেমেন্টটি ফেরতের জন্য আমাদের সাথে যোগাযোগ করুন।',
  not_configured: 'bKash পেমেন্ট এখন চালু নেই। অন্য পদ্ধতিতে অর্ডার করুন।',
};

/**
 * The order already exists (it was created before payment). The server marks
 * it paid only after bKash confirms exactly its total; this page just reports
 * the outcome it was redirected with.
 */
export default function BkashCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { clearCart } = useCart();
  const [status, setStatus] = useState<Status>('processing');
  const [message, setMessage] = useState('পেমেন্ট যাচাই করা হচ্ছে…');
  const [orderId, setOrderId] = useState('');
  const [trxId, setTrxId] = useState('');

  useEffect(() => {
    const bkashStatus = searchParams.get('status');
    const serverOrderId = (searchParams.get('orderId') || '').replace(/[^A-Za-z0-9_-]/g, '');
    const trxIDParam = (searchParams.get('trxID') || '').replace(/[^A-Za-z0-9]/g, '');
    const errorCode = searchParams.get('error') || '';
    const eventId = searchParams.get('eventId') || undefined;
    const pending = getPendingOrder();

    if (bkashStatus === 'cancel') {
      setStatus('cancelled');
      setMessage('আপনি পেমেন্ট বাতিল করেছেন। কোনো টাকা কাটা হয়নি, এবং অর্ডারটিও বাতিল করা হয়েছে।');
      clearPendingOrder();
      return;
    }

    if (bkashStatus === 'success' && serverOrderId) {
      setOrderId(serverOrderId);
      if (trxIDParam) setTrxId(trxIDParam);
      if (pending && pending.orderId === serverOrderId) {
        recordOrder(pending.customerPhone, pending.total);
        // Same backend event identity as the server copy, so the two deduplicate.
        trackPurchase(
          serverOrderId,
          pending.total,
          pending.items?.map((i) => ({ id: i.productId || '', quantity: i.quantity, name: i.productName, price: i.price, category: '', variant: i.variant || undefined })) || [],
          pending.delivery,
          pending.couponCode,
          { name: pending.customerName, phone: pending.customerPhone, district: pending.district },
          eventId,
        );
      }
      clearPendingOrder();
      clearCheckoutDraft();
      clearCart();
      setStatus('success');
      setMessage('পেমেন্ট সফল হয়েছে');
      return;
    }

    if (serverOrderId) setOrderId(serverOrderId);
    setStatus('failed');
    setMessage(FAILURE_MESSAGES[errorCode] || 'পেমেন্ট সম্পন্ন হয়নি। আবার চেষ্টা করুন।');
    clearPendingOrder();
  }, [searchParams, clearCart]);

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
            {orderId && status === 'failed' && <p className="text-[15px] text-muted-foreground">অর্ডার আইডি: <span className="font-mono font-bold text-foreground">{orderId}</span></p>}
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

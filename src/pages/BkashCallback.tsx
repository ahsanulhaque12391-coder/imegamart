import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { getPendingOrder, clearPendingOrder } from '@/services/bkashService';
import { CheckCircle, XCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PageHead from '@/components/seo/PageHead';
import { trackOrderPlaced } from '@/lib/pixelEvents';
import { recordOrder } from '@/lib/fraudChecker';
import { clearCheckoutDraft } from '@/lib/checkoutDraft';
import { clearBuyNowItem } from '@/lib/buyNowItem';
import { useCart } from '@/contexts/CartContext';

type Status = 'processing' | 'success' | 'failed' | 'cancelled';

/** Only known outcome codes are shown; nothing from the URL is rendered as text. */
const FAILURE_MESSAGES: Record<string, string> = {
  amount_mismatch: 'The payment amount did not match the order total, so the order was not confirmed. If money was deducted, please contact us.',
  invoice_mismatch: 'The payment did not match this order, so the order was not confirmed. If money was deducted, please contact us.',
  duplicate_payment: 'This order was already paid. Please contact us to refund the second payment.',
  not_configured: 'bKash payment is not available right now. Please choose another method.',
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
  const [message, setMessage] = useState('Verifying payment…');
  const [orderId, setOrderId] = useState('');
  const [trxId, setTrxId] = useState('');
  // A Buy Now order never touched the cart, so neither success nor retry may.
  const [wasBuyNow, setWasBuyNow] = useState(false);

  useEffect(() => {
    const bkashStatus = searchParams.get('status');
    const serverOrderId = (searchParams.get('orderId') || '').replace(/[^A-Za-z0-9_-]/g, '');
    const trxIDParam = (searchParams.get('trxID') || '').replace(/[^A-Za-z0-9]/g, '');
    const errorCode = searchParams.get('error') || '';
    const pending = getPendingOrder();
    const buyNow = Boolean(pending?.buyNow);
    setWasBuyNow(buyNow);

    if (bkashStatus === 'cancel') {
      setStatus('cancelled');
      setMessage('You cancelled the payment. No money was deducted and the order was cancelled.');
      clearPendingOrder();
      return;
    }

    if (bkashStatus === 'success' && serverOrderId) {
      setOrderId(serverOrderId);
      if (trxIDParam) setTrxId(trxIDParam);
      if (pending && pending.orderId === serverOrderId) {
        recordOrder(pending.customerPhone, pending.total);
        trackOrderPlaced(
          serverOrderId,
          pending.total,
          pending.items?.map((i) => ({ id: i.productId || '', quantity: i.quantity, name: i.productName, price: i.price })) || [],
        );
      }
      clearPendingOrder();
      clearCheckoutDraft();
      if (buyNow) clearBuyNowItem(); else clearCart();
      setStatus('success');
      setMessage('Payment successful');
      return;
    }

    if (serverOrderId) setOrderId(serverOrderId);
    setStatus('failed');
    setMessage(FAILURE_MESSAGES[errorCode] || 'Payment was not completed. Please try again.');
    clearPendingOrder();
  }, [searchParams, clearCart]);

  return (
    <div className="container flex min-h-[60vh] items-center justify-center py-10">
      <PageHead path="/bkash/callback" />
      <div className="surface w-full max-w-md space-y-4 p-6 text-center md:p-8" role={status === 'processing' ? 'status' : 'alert'}>
        {status === 'processing' && (
          <>
            <Loader2 className="mx-auto h-12 w-12 animate-spin text-muted-foreground" aria-hidden="true" />
            <h1 className="text-xl">{message}</h1>
            <p className="text-[15px] text-muted-foreground">Please do not close this page.</p>
          </>
        )}
        {status === 'success' && (
          <>
            <CheckCircle className="mx-auto h-12 w-12 text-success" aria-hidden="true" />
            <h1 className="text-xl">{message}</h1>
            {orderId && <p className="text-[15px] text-muted-foreground">Order ID: <span className="font-mono font-bold text-foreground">{orderId}</span></p>}
            {trxId && <p className="text-[15px] text-muted-foreground">TrxID: <span className="font-mono font-bold text-foreground">{trxId}</span></p>}
            <p className="text-[15px] text-muted-foreground">We will contact you shortly.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" onClick={() => navigate(orderId ? `/track-order?oid=${encodeURIComponent(orderId)}` : '/track-order')}>Track order</Button>
              <Button onClick={() => navigate('/')}>Go home</Button>
            </div>
          </>
        )}
        {(status === 'failed' || status === 'cancelled') && (
          <>
            <XCircle className="mx-auto h-12 w-12 text-destructive" aria-hidden="true" />
            <h1 className="text-xl">{message}</h1>
            {orderId && status === 'failed' && <p className="text-[15px] text-muted-foreground">Order ID: <span className="font-mono font-bold text-foreground">{orderId}</span></p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" onClick={() => navigate('/')}>Go home</Button>
              <Button onClick={() => navigate(wasBuyNow ? '/checkout?mode=buynow' : '/cart')}>Try again</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

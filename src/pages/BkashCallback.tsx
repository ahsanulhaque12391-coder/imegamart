import { useEffect, useState } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { useSearchParams, useNavigate } from 'react-router-dom';
import { getPendingOrder, clearPendingOrder } from '@/services/bkashService';
import { createOrder as createOrderApi } from '@/services/api';
import { CheckCircle, XCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { trackPurchase } from '@/lib/pixelEvents';
import { recordOrder } from '@/lib/fraudChecker';

type Status = 'processing' | 'success' | 'failed' | 'cancelled';

export default function BkashCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>('processing');
  const [message, setMessage] = useState('পেমেন্ট যাচাই করা হচ্ছে...');
  const [orderId, setOrderId] = useState('');
  const [trxId, setTrxId] = useState('');

  useEffect(() => {
    const bkashStatus = searchParams.get('status');
    const paymentID = searchParams.get('paymentID');
    const trxIDParam = searchParams.get('trxID');
    const errorParam = searchParams.get('error');

    if (bkashStatus === 'cancel') {
      setStatus('cancelled');
      setMessage('আপনি পেমেন্ট বাতিল করেছেন।');
      clearPendingOrder();
      return;
    }

    if (bkashStatus === 'failure' || (!bkashStatus && !paymentID)) {
      setStatus('failed');
      const errorMsg = errorParam
        ? decodeURIComponent(errorParam)
        : 'পেমেন্ট ব্যর্থ হয়েছে। আবার চেষ্টা করুন।';
      setMessage(errorMsg);
      clearPendingOrder();
      return;
    }

    // bKash payment was executed server-side via callback.php
    // If status=success, payment is already verified and order updated in DB
    if (bkashStatus === 'success') {
      if (trxIDParam) setTrxId(trxIDParam);

      // Create the order record from pending data if it exists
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
              pendingOrder.items?.map((i) => ({
                id: i.productId || '', quantity: i.quantity, name: i.productName,
                price: i.price, category: '',
              })) || [],
              pendingOrder.delivery,
              pendingOrder.couponCode,
              { name: pendingOrder.customerName, phone: pendingOrder.customerPhone, district: pendingOrder.district },
            );
          }
          clearPendingOrder();
          setStatus('success');
          setMessage('পেমেন্ট সফল হয়েছে!');
        } catch (err) {
          // Payment was successful even if order creation had issues
          clearPendingOrder();
          setStatus('success');
          setMessage('পেমেন্ট সফল হয়েছে!');
        }
      })();
      return;
    }

    // Fallback: unknown status
    setStatus('failed');
    setMessage('পেমেন্ট স্ট্যাটাস যাচাই করা যায়নি।');
    clearPendingOrder();
  }, [searchParams]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <div className="bg-background border rounded-xl p-8 max-w-md w-full text-center space-y-4 shadow-lg">
        {status === 'processing' && (
          <>
            <Loader2 className="w-16 h-16 text-primary animate-spin mx-auto" />
            <h2 className="text-lg font-heading font-bold">{message}</h2>
            <p className="text-sm text-muted-foreground">অনুগ্রহ করে অপেক্ষা করুন...</p>
          </>
        )}

        {status === 'success' && (
          <>
            <div className="w-16 h-16 rounded-full bg-success/10 flex items-center justify-center mx-auto">
              <CheckCircle className="w-10 h-10 text-success" />
            </div>
            <h2 className="text-lg font-heading font-bold text-success">{message}</h2>
            {orderId && <p className="text-sm text-muted-foreground">অর্ডার আইডি: <span className="font-mono font-bold text-foreground">{orderId}</span></p>}
            {trxId && <p className="text-sm text-muted-foreground">TrxID: <span className="font-mono font-bold text-foreground">{trxId}</span></p>}
            <p className="text-sm text-muted-foreground">আমরা শীঘ্রই আপনার সাথে যোগাযোগ করবো</p>
            <Button className="w-full" onClick={() => navigate('/')}>🏠 হোমে যান</Button>
          </>
        )}

        {(status === 'failed' || status === 'cancelled') && (
          <>
            <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mx-auto">
              <XCircle className="w-10 h-10 text-destructive" />
            </div>
            <h2 className="text-lg font-heading font-bold text-destructive">{message}</h2>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => navigate('/')}>হোমে যান</Button>
              <Button className="flex-1" onClick={() => navigate('/cart')}>আবার চেষ্টা করুন</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

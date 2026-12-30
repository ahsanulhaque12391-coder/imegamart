import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface OrderBarProps {
  price: string;
  /** One short line under the price, for example how to pay. */
  note?: string;
  label: string;
  onOrder: () => void;
  chat?: { href: string; label: string; onClick: () => void };
  /** Id of the order form on the page itself: while it is on the screen the bar is away. */
  formId?: string;
}

/**
 * Phones: the price and the order button stay in sight on a product page. On a phone's first screen there is
 * room for the photo and the name only, so both used to be one and a half screens down. The bar stands where
 * the bottom menu is, and the menu steps aside for it (data-order-bar, see MobileBottomNav).
 */
export default function OrderBar({ price, note, label, onOrder, chat, formId }: OrderBarProps) {
  const [away, setAway] = useState(false);

  useEffect(() => {
    const form = formId ? document.getElementById(formId) : null;
    if (!form) return;
    const seen = new IntersectionObserver(([entry]) => setAway(entry.isIntersecting));
    seen.observe(form);
    return () => seen.disconnect();
  }, [formId]);

  useEffect(() => {
    if (away) return;
    const root = document.documentElement;
    root.dataset.orderBar = '';
    return () => { delete root.dataset.orderBar; };
  }, [away]);

  if (away) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-[45] rounded-t-[24px] border-t border-gray-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(15,23,42,0.12)] backdrop-blur-xl md:hidden print:hidden">
      <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
        {chat && (
          <a href={chat.href} target="_blank" rel="noopener noreferrer" onClick={chat.onClick} aria-label={chat.label}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-border text-foreground">
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </a>
        )}
        <div className="min-w-0">
          <p className="font-heading text-xl font-bold leading-tight tabular-nums text-foreground">{price}</p>
          {note && <p className="whitespace-nowrap text-[13px] leading-tight text-muted-foreground">{note}</p>}
        </div>
        <Button size="lg" className="min-w-0 flex-1 px-3 text-[17px] font-bold" onClick={onOrder}>{label}</Button>
      </div>
    </div>
  );
}

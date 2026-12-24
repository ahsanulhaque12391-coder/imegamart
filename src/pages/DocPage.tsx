import { Fragment } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { delivery as words, docs } from '../../public/api/utils/page_text.json';
import { useContactInfo, useDeliveryCharges } from '@/hooks/useSettings';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import PageHead from '@/components/seo/PageHead';
import PolicyLayout from '@/components/common/PolicyLayout';

type DocPath = keyof typeof docs;
/** Kinds: p, note (a quiet paragraph), ul, ol, and slot for what comes from the shop's settings. */
interface Section { h?: string; b: (string | string[])[][] }

const linkClass = 'tap-safe font-medium text-foreground underline underline-offset-4';

/** [words](address) in a text becomes a link. */
function Text({ children }: { children: string }) {
  return (
    <>
      {children.split(/(\[[^\]]+\]\([^)\s]+\))/).map((part, i) => {
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
        if (!link) return <Fragment key={i}>{part}</Fragment>;
        return link[2].startsWith('/')
          ? <Link key={i} to={link[2]} className={linkClass}>{link[1]}</Link>
          : <a key={i} href={link[2]} className={linkClass}>{link[1]}</a>;
      })}
    </>
  );
}

function DeliveryCharges() {
  const { data: delivery } = useDeliveryCharges();
  const fmt = useFormat();
  const { t } = useI18n();
  if (!delivery) return <p>{words.unknown}</p>;
  const line = (text: string, amount: number) => text.replace('{{places}}', t('zone.sub_dhaka.places')).replace('{{amount}}', fmt.price(amount));
  return (
    <ul>
      <li>{line(words.inside, delivery.insideDhaka)}</li>
      <li>{line(words.suburb, delivery.suburbDhaka)}</li>
      <li>{line(words.outside, delivery.outsideDhaka)}</li>
      {delivery.freeDeliveryMinAmount && <li>{line(words.free, delivery.freeDeliveryMinAmount)}</li>}
    </ul>
  );
}

/**
 * The policies, the terms and About us. The texts are in public/api/utils/page_text.json, because
 * the server puts them into the first HTML too (public/api/utils/first_page.php).
 */
export default function DocPage() {
  const path = useLocation().pathname.toLowerCase().replace(/\/+$/, '') as DocPath;
  const { data: contact } = useContactInfo();
  const doc = docs[path];
  // Only what the shop owner has filled in (admin → Content → Contact) is shown.
  const business = [
    ['Address', contact?.address], ['Phone', contact?.phone], ['Email', contact?.email], ['Trade licence no.', contact?.tradeLicense],
    ['DBID', contact?.dbid], ['BIN', contact?.bin], ['Complaints', contact?.complaintContact],
  ].filter((row): row is [string, string] => Boolean(row[1]));

  return (
    <>
      <PageHead path={path} />
      <PolicyLayout title={doc.title}>
        {(doc.sections as Section[]).map((section, n) => {
          if (section.b[0][1] === 'business' && business.length === 0) return null;
          return (
            <section key={n}>
              {section.h && <h2>{section.h}</h2>}
              {section.b.map(([kind, value], i) => {
                if (value === 'delivery') return <DeliveryCharges key={i} />;
                if (value === 'business') {
                  return (
                    <dl key={i} className="grid gap-x-4 gap-y-1 sm:grid-cols-[11rem_1fr]">
                      {business.map(([label, text]) => (
                        <div key={label} className="contents">
                          <dt className="font-medium text-foreground">{label}</dt>
                          <dd className="mb-2 break-words sm:mb-0">{text}</dd>
                        </div>
                      ))}
                    </dl>
                  );
                }
                if (typeof value === 'string') return <p key={i} className={kind === 'note' ? 'text-[15px] text-muted-foreground' : undefined}><Text>{value}</Text></p>;
                const List = kind === 'ol' ? 'ol' : 'ul';
                return <List key={i}>{value.map((item) => <li key={item}><Text>{item}</Text></li>)}</List>;
              })}
            </section>
          );
        })}
      </PolicyLayout>
    </>
  );
}

"""Builds immbd-gtm-container.json, a GTM web container to import (Admin -> Import Container).

    python -I deploy/gtm/build_container.py

The site pushes GA4 ecommerce events to the dataLayer, each carrying the same
`event_id` its server CAPI call uses. This container turns them into GA4 events
and Meta Pixel events that Meta deduplicates against CAPI. After importing, set
the two constants (GA4 Measurement ID, Meta Pixel ID) and publish.
"""
import json
import os

EVENTS = ['page_view', 'view_item_list', 'select_item', 'view_item', 'add_to_cart', 'remove_from_cart',
          'view_cart', 'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase', 'search']
META_EVENTS = ['page_view', 'view_item', 'add_to_cart', 'begin_checkout', 'add_payment_info', 'purchase', 'search']
IDS = {'account': '0', 'container': '0'}


def base(extra):
    return {'accountId': IDS['account'], 'containerId': IDS['container'], **extra}


def tpl(key, value, kind='TEMPLATE'):
    return {'type': kind, 'key': key, 'value': value}


def regex_trigger(trigger_id, name, events):
    return base({
        'triggerId': trigger_id, 'name': name, 'type': 'CUSTOM_EVENT',
        'customEventFilter': [{'type': 'MATCH_REGEX', 'parameter': [
            tpl('arg0', '{{_event}}'), tpl('arg1', '^(' + '|'.join(events) + ')$')]}],
    })


def constant(var_id, name, value):
    return base({'variableId': var_id, 'name': name, 'type': 'c', 'parameter': [tpl('value', value)]})


def dlv(var_id, name, key):
    return base({'variableId': var_id, 'name': name, 'type': 'v', 'parameter': [
        tpl('dataLayerVersion', '2', 'INTEGER'), tpl('setDefaultValue', 'false', 'BOOLEAN'), tpl('name', key)]})


META_HTML = r"""<script>
(function () {
  var PIXEL = String({{Meta Pixel ID}} || '');
  if (!/^[0-9]{6,20}$/.test(PIXEL) || /^0+$/.test(PIXEL)) return;
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
  n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
  document,'script','https://connect.facebook.net/en_US/fbevents.js');

  var ev = {{Event}};
  var eventId = {{DLV - event_id}};
  var ec = {{DLV - ecommerce}} || {};
  var ud = {{DLV - user_data}};

  // Advanced matching: the pixel hashes these itself. Re-init when the
  // checkout supplies them; otherwise init once per page load.
  var match = {};
  // Keep the visitor id index.html gave the pixel when re-initialising with a customer's details.
  var uid = (document.cookie.match(/(?:^|; )_imm_uid=([^;]+)/) || [])[1];
  if (uid) match.external_id = decodeURIComponent(uid);
  if (ud) {
    if (ud.email) match.em = ud.email;
    if (ud.phone_number) match.ph = String(ud.phone_number).replace(/\D/g, '');
    if (ud.first_name) match.fn = ud.first_name;
    if (ud.last_name) match.ln = ud.last_name;
    match.country = 'bd';
  }
  if (!window.__immFbInit || ud) {
    fbq('init', PIXEL, match);
    window.__immFbInit = true;
  }

  var names = {page_view: 'PageView', view_item: 'ViewContent', add_to_cart: 'AddToCart',
    begin_checkout: 'InitiateCheckout', add_payment_info: 'AddPaymentInfo', purchase: 'Purchase', search: 'Search'};
  var name = names[ev];
  if (!name) return;
  // index.html already sent this load's first PageView with this id.
  if (ev === 'page_view' && eventId && eventId === window.__immFirstPageViewId) return;

  var items = ec.items || [], ids = [], contents = [], count = 0;
  for (var i = 0; i < items.length; i++) {
    var q = items[i].quantity || 1;
    ids.push(String(items[i].item_id));
    contents.push({id: String(items[i].item_id), quantity: q, item_price: items[i].price});
    count += q;
  }
  var params = {content_ids: ids, contents: contents, content_type: 'product',
    value: ec.value, currency: ec.currency || 'BDT'};
  if (ev === 'page_view') params = {};
  if (ev === 'search') params = {search_string: {{DLV - search_term}}};
  if (ev === 'view_item' && items[0]) params.content_name = items[0].item_name;
  if (ev === 'begin_checkout' || ev === 'purchase') params.num_items = count;
  if (ev === 'purchase') params.order_id = ec.transaction_id;

  // Same id the site sent to CAPI, so Meta counts the browser and server copies once.
  fbq('track', name, params, eventId ? {eventID: eventId} : {});
})();
</script>"""

tags = [
    base({
        'tagId': '1', 'name': 'GA4 - Google tag', 'type': 'googtag',
        'parameter': [
            tpl('tagId', '{{GA4 Measurement ID}}'),
            # The site pushes its own page_view on every SPA route change.
            {'type': 'LIST', 'key': 'configSettingsTable', 'list': [{'type': 'MAP', 'map': [
                tpl('parameter', 'send_page_view'), tpl('parameterValue', 'false')]}]},
        ],
        'firingTriggerId': ['2147479553'], 'tagFiringOption': 'ONCE_PER_LOAD',
    }),
    base({
        'tagId': '2', 'name': 'GA4 - Ecommerce events', 'type': 'gaawe',
        'parameter': [
            tpl('eventName', '{{Event}}'),
            tpl('measurementIdOverride', '{{GA4 Measurement ID}}'),
            tpl('sendEcommerceData', 'true', 'BOOLEAN'),
            tpl('getEcommerceDataFrom', 'dataLayer'),
            {'type': 'LIST', 'key': 'eventSettingsTable', 'list': [{'type': 'MAP', 'map': [
                tpl('parameter', 'search_term'), tpl('parameterValue', '{{DLV - search_term}}')]}]},
        ],
        'firingTriggerId': ['10'], 'tagFiringOption': 'ONCE_PER_EVENT',
        'setupTag': [{'tagName': 'GA4 - Google tag'}],
    }),
    base({
        'tagId': '3', 'name': 'Meta Pixel - All events (deduplicated with CAPI)', 'type': 'html',
        'parameter': [tpl('html', META_HTML), tpl('supportDocumentWrite', 'false', 'BOOLEAN')],
        'firingTriggerId': ['11'], 'tagFiringOption': 'ONCE_PER_EVENT',
        # No consent check: the shop has no cookie banner and discloses the tags in its privacy policy.
        'consentSettings': {'consentStatus': 'NOT_NEEDED'},
    }),
]

container = {
    'exportFormatVersion': 2,
    'exportTime': '2026-10-14 00:00:00',
    'containerVersion': base({
        'path': 'accounts/0/containers/0/versions/0', 'containerVersionId': '0',
        'container': base({'path': 'accounts/0/containers/0', 'name': 'immbd.com',
                           'publicId': 'GTM-XXXXXXX', 'usageContext': ['WEB']}),
        'tag': tags,
        'trigger': [
            regex_trigger('10', 'CE - GA4 ecommerce events', EVENTS),
            regex_trigger('11', 'CE - Meta events', META_EVENTS),
        ],
        'variable': [
            constant('20', 'GA4 Measurement ID', 'G-XXXXXXXXXX'),
            constant('21', 'Meta Pixel ID', '000000000000000'),
            dlv('22', 'DLV - event_id', 'event_id'),
            dlv('23', 'DLV - ecommerce', 'ecommerce'),
            dlv('24', 'DLV - user_data', 'user_data'),
            dlv('25', 'DLV - search_term', 'search_term'),
        ],
        'builtInVariable': [base({'type': 'EVENT', 'name': 'Event'})],
    }),
}

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'immbd-gtm-container.json')
with open(out, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(container, f, ensure_ascii=False, indent=2)
print(out)

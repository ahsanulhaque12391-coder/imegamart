import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, PenLine } from 'lucide-react';
import { areasInDistrict, findArea, type Area } from '@/lib/areas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface AreaComboboxProps {
  id: string;
  label: string;
  /** Bengali district name. Empty until one is chosen, which disables the field. */
  district: string;
  /** A thana id when one was picked from the list, otherwise the typed text. */
  value: string;
  onSelect: (area: Area) => void;
  /** The customer named somewhere our table does not have. */
  onFreeText: (text: string) => void;
  onFocus?: () => void;
  invalid?: boolean;
  describedBy?: string;
}

/** Does this thana answer what has been typed so far? Either script, either name. */
function matches(area: Area, q: string): boolean {
  if (!q) return true;
  const lower = q.toLowerCase();
  return area.nameBn.includes(q)
    || area.name.toLowerCase().includes(lower)
    || Boolean(area.parent && area.parent.toLowerCase().includes(lower));
}

function sameName(area: Area, q: string): boolean {
  return area.nameBn === q || area.name.toLowerCase() === q.toLowerCase();
}

/**
 * Thana / upazila picker for one district.
 *
 * Two things the customer has to be able to do, and the second is why this is
 * not a plain <select>:
 *
 *   1. Pick from the list. The district above has already cut 603 thanas down
 *      to a dozen-odd, so opening the field shows all of them with nothing
 *      typed — most people will never type at all.
 *   2. Write their own. Our table is upazila-level and Bangladesh is not: a
 *      customer whose place is a union, a bazar or a brand-new thana must be
 *      able to say so rather than pick the nearest wrong name. Typed text is
 *      kept as typed and goes to the courier; what it costs to deliver falls
 *      back to the district rule, which is exactly what orders.php does with
 *      a thana it does not recognise (zoneForDistrict).
 *
 * Leaving the field commits whatever is in it, so there is no state where the
 * customer has written their area, moved on, and silently lost it.
 */
export default function AreaCombobox({
  id, label, district, value, onSelect, onFreeText, onFocus, invalid, describedBy,
}: AreaComboboxProps) {
  const { t } = useI18n();
  const listId = useId();
  const selected = value ? findArea(value) : undefined;
  const options = useMemo(() => [...areasInDistrict(district)].sort((a, b) => a.name.localeCompare(b.name)), [district]);

  const display = selected ? selected.name : value;
  const [query, setQuery] = useState(display);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // True while the customer is typing: stops the effect below from overwriting
  // what they are half-way through with the committed value.
  const typingRef = useRef(false);

  // A change made elsewhere — draft restore, a new district, a reset — has to
  // show in the field.
  useEffect(() => {
    if (typingRef.current) return;
    setQuery(display);
  }, [display]);

  const trimmed = query.trim();
  const results = useMemo(() => {
    if (!open) return [];
    // A pristine, already-chosen field lists its whole district again rather
    // than the one row that matches itself.
    const q = selected && query === selected.name ? '' : trimmed;
    return options.filter((a) => matches(a, q));
  }, [open, options, query, selected, trimmed]);

  // The escape hatch, offered whenever what is typed is not already a thana we
  // list — including when it matches nothing at all, which is the case it
  // exists for.
  const freeTextRow = trimmed.length >= 2 && !options.some((a) => sameName(a, trimmed))
    ? trimmed
    : '';
  const rowCount = results.length + (freeTextRow ? 1 : 0);

  useEffect(() => { setActive(0); }, [rowCount]);

  /** Write back whatever the field says. Called on blur and on Enter. */
  const commit = (text: string) => {
    typingRef.current = false;
    const next = text.trim();
    if (!next) {
      if (value) onFreeText('');
      return;
    }
    const exact = options.find((a) => sameName(a, next));
    if (exact) {
      if (exact.id !== value) onSelect(exact);
      setQuery(exact.name);
      return;
    }
    if (next !== value) onFreeText(next);
  };

  const choose = (area: Area) => {
    typingRef.current = false;
    setQuery(area.name);
    setOpen(false);
    onSelect(area);
    inputRef.current?.focus();
  };

  const chooseFreeText = () => {
    typingRef.current = false;
    setOpen(false);
    onFreeText(trimmed);
    inputRef.current?.focus();
  };

  // On a phone the list opens below the fold, behind the fixed order bar:
  // bring it into view (scroll-mb on the list keeps it clear of that bar).
  useEffect(() => {
    if (open) listRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [open]);

  // Clicking outside is "I'm done", not "I chose nothing".
  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      if (rowCount === 0) return;
      setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % rowCount : (i - 1 + rowCount) % rowCount));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && active < results.length) choose(results[active]);
      else if (open && freeTextRow) chooseFreeText();
      else { commit(query); setOpen(false); }
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const disabled = !district;

  return (
    <div ref={rootRef} className="relative">
      <div className="mfield">
        <input
          ref={inputRef}
          id={id}
          name="area"
          type="text"
          role="combobox"
          autoComplete="off"
          placeholder=" "
          disabled={disabled}
          aria-expanded={open && rowCount > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active < rowCount ? `${listId}-${active}` : undefined}
          aria-required="true"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          value={query}
          onChange={(e) => { typingRef.current = true; setQuery(e.target.value); setOpen(true); }}
          onFocus={() => { setOpen(true); onFocus?.(); }}
          onBlur={() => commit(query)}
          onKeyDown={handleKeyDown}
          className="mfield-control pr-10"
        />
        <label htmlFor={id} className="mfield-label">
          {disabled ? t('checkout.areaNeedsDistrict') : label}
        </label>
        {/* A thana that is not on our list is a normal answer, not an error,
            so it is marked rather than flagged. */}
        {!selected && value !== '' && (
          <PenLine
            className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
        )}
      </div>

      {open && rowCount > 0 && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          // Not `label`: the combobox already answers to that, and two things
          // announcing themselves as "Thana / area" is ambiguous to a screen
          // reader (and to getByLabel) in exactly the same way.
          aria-label={t('checkout.areaListLabel')}
          className="absolute z-50 mt-1 max-h-64 w-full scroll-mb-28 lg:scroll-mb-4 overflow-y-auto rounded-card border border-border bg-popover py-1 shadow-overlay"
        >
          {results.map((area, i) => (
            <li
              key={area.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, not click: blur would close the list first.
              onMouseDown={(e) => { e.preventDefault(); choose(area); }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                'flex cursor-pointer items-center gap-2 px-3.5 py-2.5 text-[15px]',
                i === active && 'bg-secondary',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="font-medium">{area.name}</span>
                {area.parent && <span className="text-muted-foreground"> · {area.parent}</span>}
              </span>
              {area.id === value && <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />}
            </li>
          ))}

          {freeTextRow && (
            <li
              id={`${listId}-${results.length}`}
              role="option"
              aria-selected={active === results.length}
              onMouseDown={(e) => { e.preventDefault(); chooseFreeText(); }}
              onMouseEnter={() => setActive(results.length)}
              className={cn(
                'flex cursor-pointer items-start gap-2 px-3.5 py-2.5 text-[15px]',
                results.length > 0 && 'mt-1 border-t border-border pt-2.5',
                active === results.length && 'bg-secondary',
              )}
            >
              <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t('checkout.areaUseTyped', { text: freeTextRow })}</span>
                <span className="block text-sm text-muted-foreground">{t('checkout.areaUseTypedHint')}</span>
              </span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

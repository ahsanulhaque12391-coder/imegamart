import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MapPin, Check } from 'lucide-react';
import { searchAreas, findArea, type Area } from '@/lib/areas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface AreaComboboxProps {
  id: string;
  /** Selected area id, or '' when nothing is chosen yet. */
  value: string;
  onSelect: (area: Area) => void;
  /** Fired when the customer clears or edits away from a valid choice. */
  onClear: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  invalid?: boolean;
  describedBy?: string;
}

/**
 * Thana / upazila picker.
 *
 * A listbox over the generated area table, matched on English name, Bengali
 * name or district in either script — so "dhan", "ধান" and "Dhaka" all reach
 * Dhanmondi. Choosing a row is what sets the delivery zone, so the selection
 * has to be explicit: free text alone never counts as an answer.
 *
 * Keyboard: ArrowUp/Down move, Enter picks, Escape closes, Tab leaves.
 */
export default function AreaCombobox({
  id, value, onSelect, onClear, onFocus, onBlur, invalid, describedBy,
}: AreaComboboxProps) {
  const { t } = useI18n();
  const listId = useId();
  const selected = value ? findArea(value) : undefined;

  const label = (a: Area) => `${a.name}, ${a.district}`;

  const [query, setQuery] = useState(() => (selected ? label(selected) : ''));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // True while the customer is typing: stops the effect below from overwriting
  // what they are half-way through with the previously selected label.
  const typingRef = useRef(false);

  // Selection made elsewhere (draft restore, reset) must show in the field.
  useEffect(() => {
    if (typingRef.current) return;
    setQuery(selected ? label(selected) : '');
  }, [selected]);

  const results = useMemo(() => {
    if (!open) return [];
    // A pristine, already-selected field lists nothing until they start editing.
    if (selected && query === label(selected)) return [];
    return searchAreas(query);
  }, [open, query, selected]);

  useEffect(() => { setActive(0); }, [results.length]);

  // Clicking outside is "I'm done", not "I chose something".
  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const choose = (area: Area) => {
    typingRef.current = false;
    setQuery(label(area));
    setOpen(false);
    onSelect(area);
    inputRef.current?.focus();
  };

  const handleChange = (next: string) => {
    typingRef.current = true;
    setQuery(next);
    setOpen(true);
    // Editing away from the chosen row drops the selection, so a stale zone can
    // never survive behind text that no longer matches it.
    if (selected && next !== label(selected)) onClear();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      if (results.length === 0) return;
      setActive((i) => (e.key === 'ArrowDown'
        ? (i + 1) % results.length
        : (i - 1 + results.length) % results.length));
      return;
    }
    if (e.key === 'Enter' && open && results[active]) {
      e.preventDefault();
      choose(results[active]);
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          name="area"
          type="text"
          role="combobox"
          autoComplete="off"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          aria-required="true"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          placeholder={t('checkout.areaPlaceholder')}
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => { setOpen(true); onFocus?.(); }}
          onBlur={onBlur}
          onKeyDown={handleKeyDown}
          className="field-control pl-9"
        />
      </div>

      {open && results.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('checkout.areaLabel')}
          className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-popover py-1 shadow-overlay"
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
                'flex cursor-pointer items-center gap-2 px-3 py-2 text-[15px]',
                i === active && 'bg-accent text-accent-foreground',
              )}
            >
              <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{area.nameBn}</span>
                <span className="text-muted-foreground"> · {area.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {area.parent ? `${area.parent}, ${area.district}` : area.district}
                </span>
              </span>
              {area.id === value && <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

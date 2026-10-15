import { Plus, X, PackageOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * "What's in the box" lines, shown on the PDP above the specification table.
 * Blank lines are dropped on save; an empty list renders no section.
 */
export default function BoxContentsEditor({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  const add = () => onChange([...items, '']);
  const update = (idx: number, value: string) => onChange(items.map((v, i) => (i === idx ? value : v)));
  const remove = (idx: number) => onChange(items.filter((_, i) => i !== idx));

  return (
    <div className="space-y-3 rounded-xl border bg-secondary/20 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <PackageOpen className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">What is in the box</span>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={add} className="h-7 gap-1 text-xs">
          <Plus className="h-3 w-3" /> Add item
        </Button>
      </div>

      {items.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Without items this section is not shown on the product page.
        </p>
      )}

      {items.map((line, i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            value={line}
            onChange={(e) => update(i, e.target.value)}
            placeholder="e.g. 1 × USB charging cable"
            maxLength={200}
            className="flex-1 rounded-lg border px-2.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <button
            type="button"
            onClick={() => remove(i)}
            aria-label={`Line ${i + 1} Delete`}
            className="shrink-0 rounded-lg p-1.5 text-destructive transition-colors hover:bg-destructive/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

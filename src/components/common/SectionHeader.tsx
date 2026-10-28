import { Link } from 'react-router-dom';

interface SectionHeaderProps {
  title: string;
  id?: string;
  description?: string;
  action?: { href: string; label: string };
}

/** Title on the left (Montserrat 22/28px), a brand-ink "See all" text link on the right. */
export default function SectionHeader({ title, id, description, action }: SectionHeaderProps) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4 md:mb-6">
      <div className="min-w-0">
        <h2 id={id} className="text-[1.375rem] md:text-[1.75rem]">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && (
        <Link
          to={action.href}
          className="tap-safe inline-flex shrink-0 items-center text-sm font-medium text-brand-ink underline underline-offset-4 transition-colors hover:text-primary-hover"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}

import { cn } from "../../lib/utils";

export function Badge({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn(
        "text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      {label}
    </span>
  );
}

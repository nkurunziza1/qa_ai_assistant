import { ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

type ButtonVariant = "primary" | "secondary" | "outline";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground hover:opacity-90 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-100",
  secondary: "bg-secondary text-secondary-foreground hover:opacity-90",
  outline: "bg-muted text-foreground hover:bg-muted/80",
};

export function Button({ className, variant = "primary", ...props }: ButtonProps) {
  return (
    <button
      className={cn("px-4 py-2.5 rounded-xl text-sm font-medium transition disabled:opacity-60", variants[variant], className)}
      {...props}
    />
  );
}

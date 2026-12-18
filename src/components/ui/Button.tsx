import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'glass' | 'outline' | 'soft';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent-gradient text-on-accent font-semibold shadow-[0_8px_24px_-10px_color-mix(in_oklab,var(--accent)_70%,transparent)] hover:brightness-110 active:brightness-95',
  secondary: 'bg-surface-2 text-fg border border-line hover:bg-surface-3 active:bg-surface-3',
  outline: 'bg-transparent text-fg border border-line-strong hover:bg-surface-2',
  ghost: 'bg-transparent text-fg-muted hover:text-fg hover:bg-surface-2 active:bg-surface-3',
  danger: 'bg-danger-soft text-danger border border-transparent hover:border-danger/40',
  glass: 'glass text-fg border border-line hover:bg-surface-2/80',
  soft: 'bg-accent-soft text-accent-ink hover:bg-accent/20',
};

const sizes: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-xs gap-1.5 rounded-lg',
  sm: 'h-9 px-3 text-[13px] gap-1.5 rounded-[11px]',
  md: 'h-11 px-4 text-sm gap-2 rounded-[13px]',
  lg: 'h-13 px-6 text-[15px] gap-2.5 rounded-2xl',
};

const iconSizes: Record<ButtonSize, number> = { xs: 14, sm: 16, md: 18, lg: 20 };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  loading?: boolean;
  fullWidth?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, loading, fullWidth, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium transition-[background,color,border-color,filter,transform,opacity] duration-150 select-none',
        'active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100',
        variants[variant],
        sizes[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={iconSizes[size]} /> : Icon ? <Icon size={iconSizes[size]} strokeWidth={2} aria-hidden /> : null}
      {children != null && <span className="truncate">{children}</span>}
      {IconRight && !loading ? <IconRight size={iconSizes[size]} strokeWidth={2} aria-hidden /> : null}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  /** Accessible label (also used as tooltip). */
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  loading?: boolean;
}

const iconBtnSizes: Record<ButtonSize, string> = {
  xs: 'size-7 rounded-lg',
  sm: 'size-9 rounded-[11px]',
  md: 'size-11 rounded-[13px]',
  lg: 'size-13 rounded-2xl',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, variant = 'ghost', size = 'md', active, loading, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center transition-[background,color,transform] duration-150 active:scale-95 disabled:opacity-40',
        variants[variant],
        iconBtnSizes[size],
        active && 'bg-accent-soft text-accent-ink hover:bg-accent-soft',
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={iconSizes[size]} /> : <Icon size={iconSizes[size]} strokeWidth={2} aria-hidden />}
    </button>
  );
});

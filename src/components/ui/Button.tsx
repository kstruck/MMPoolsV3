import React from 'react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'premium' | 'secondary' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BASE =
    'inline-flex items-center justify-center gap-2 font-body font-bold ' +
    'transition-ui duration-150 fine:hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 ' +
    'focus-visible:ring-[color:var(--focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--page)] ' +
    'disabled:translate-y-0 disabled:cursor-not-allowed disabled:shadow-none disabled:bg-cream disabled:text-faint disabled:border-line';

const VARIANTS: Record<ButtonVariant, string> = {
    // The one brand action: orange fill, INK label (white on orange fails contrast).
    primary: 'bg-gold-500 text-navy-900 hover:bg-gold-400',
    // Paid / upgrade actions: ink with an orange edge, so it is not a second primary.
    premium: 'bg-navy-900 text-gold-400 border-[1.5px] border-gold-500 hover:bg-navy-800',
    secondary: 'bg-navy-900 text-[#faf5e9] hover:bg-navy-700 dark:bg-navy-600 dark:hover:bg-navy-700',
    ghost:
        'border-[1.5px] border-navy-900 text-navy-900 hover:bg-navy-900 hover:text-[#faf5e9] ' +
        'dark:border-[color:var(--line)] dark:text-[color:var(--text)] dark:hover:bg-white/10 dark:hover:text-white',
};

const SIZES: Record<ButtonSize, string> = {
    sm: 'text-[14px] px-4 py-2 rounded-md',
    md: 'text-[15px] px-6 py-[13px] rounded-md',
    lg: 'text-[16px] px-7 py-4 rounded-md',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    ({ variant = 'primary', size = 'md', className, type = 'button', ...props }, ref) => (
        <button
            ref={ref}
            type={type}
            className={cn(BASE, VARIANTS[variant], SIZES[size], className)}
            {...props}
        />
    )
);
Button.displayName = 'Button';

/** Anchor styled as a Button — for links / router navigation. */
export interface ButtonLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
}

export const ButtonLink = React.forwardRef<HTMLAnchorElement, ButtonLinkProps>(
    ({ variant = 'primary', size = 'md', className, ...props }, ref) => (
        <a ref={ref} className={cn(BASE, VARIANTS[variant], SIZES[size], className)} {...props} />
    )
);
ButtonLink.displayName = 'ButtonLink';

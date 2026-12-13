import React from 'react';
import { cn } from './cn';

export type BadgeStatus =
    | 'live'
    | 'paid'
    | 'unpaid'
    | 'open'
    | 'locked'
    | 'canceled'
    | 'winner'
    | 'everyScore';

const STYLES: Record<BadgeStatus, string> = {
    live: 'bg-brandred-600 text-white',
    paid: 'bg-[#E4F5EC] text-[#0F7B4A] border border-[#BEE7D0]',
    unpaid: 'bg-[#FBEEDD] text-[#B4530A] border border-[#F2D6B0]',
    open: 'bg-[#ffe1cc] text-[#6b2703] border border-[#ffc7a5]',
    locked: 'bg-cream text-muted border border-line',
    canceled: 'bg-brandred-600/10 text-brandred-600 border border-brandred-600/30',
    winner: 'bg-gold-500 text-navy-900',
    everyScore: 'bg-[#5B2A86] text-white',
};

const LABELS: Record<BadgeStatus, string> = {
    live: 'Live',
    paid: 'Paid',
    unpaid: 'Unpaid',
    open: 'Open',
    locked: 'Locked',
    canceled: 'Canceled',
    winner: 'Winner',
    everyScore: 'Every Score',
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
    status: BadgeStatus;
}

export const Badge: React.FC<BadgeProps> = ({ status, className, children, ...props }) => (
    <span
        className={cn(
            'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-[5px] leading-none',
            'font-display font-extrabold uppercase text-[11px] tracking-[0.08em]',
            STYLES[status],
            className
        )}
        {...props}
    >
        {status === 'live' && (
            <span className="size-1.5 rounded-full bg-white animate-live-pulse" aria-hidden="true" />
        )}
        {children ?? LABELS[status]}
    </span>
);

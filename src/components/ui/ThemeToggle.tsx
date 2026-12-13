import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { cn } from './cn';

/** Outline theme toggle — lives on the themed header.
 *
 * `compact` drops the word and leaves the icon. The signed-out header has no
 * account menu to fold this into, so at 1024–1279px it is the ~40px that
 * decides whether the nav row fits without wrapping. */
export const ThemeToggle: React.FC<{ className?: string; compact?: boolean }> = ({ className, compact = false }) => {
    const { theme, toggleTheme } = useTheme();
    return (
        <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className={cn(
                'inline-flex items-center gap-2 rounded-md border border-line px-2.5 min-h-[36px]',
                'font-body font-bold text-[13px] text-muted',
                'transition-colors hover:border-[color:var(--text)] hover:text-[color:var(--text)]',
                className
            )}
        >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            {!compact && <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>}
        </button>
    );
};

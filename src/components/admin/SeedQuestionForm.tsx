import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { PropSeed } from '../../types';
import { buildSeedPayload, canAddSeedOption, canRemoveSeedOption, seedFormOptions, seedFormProblem } from './seedQuestion';

interface SeedQuestionFormProps {
    /** The seed being edited, or null to add a new one. */
    seed: PropSeed | null;
    availableCategories: string[];
    onSave: (seed: Partial<PropSeed>) => Promise<void>;
    onCancel: () => void;
}

const inputCls = 'w-full bg-card border border-line p-2 rounded font-body text-[color:var(--text)]';

/**
 * Add or edit one seed question. A question has 2 to 10 answers. Mount it with
 * `key={seed?.id ?? 'new'}` so the boxes start from the seed in hand.
 */
export const SeedQuestionForm: React.FC<SeedQuestionFormProps> = ({ seed, availableCategories, onSave, onCancel }) => {
    const [text, setText] = useState(seed?.text ?? '');
    const [options, setOptions] = useState<string[]>(() => seedFormOptions(seed));
    const [categories, setCategories] = useState<string[]>(
        () => seed?.categories ?? (seed?.category ? [seed.category] : ['Game']),
    );
    const [saving, setSaving] = useState(false);

    const problem = seedFormProblem(text, options);
    const touched = text !== '' || options.some((o) => o !== '');

    const save = async () => {
        if (problem || saving) return;
        setSaving(true);
        try {
            await onSave({ ...buildSeedPayload(text, options, categories), ...(seed ? { id: seed.id } : {}) });
            if (!seed) {
                setText('');
                setOptions(seedFormOptions(null));
                setCategories(['Game']);
            }
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="grid gap-4 bg-surface border border-line p-4 rounded-lg">
            <input
                className={inputCls}
                aria-label="Question text"
                placeholder="Question Text (e.g. Who wins the coin toss?)"
                value={text}
                onChange={(e) => setText(e.target.value)}
            />
            <div className="grid gap-2">
                {options.map((option, index) => (
                    <div key={index} className="flex gap-2">
                        <input
                            className={inputCls}
                            aria-label={`Answer ${index + 1}`}
                            placeholder={`Answer ${index + 1}`}
                            value={option}
                            onChange={(e) => setOptions(options.map((o, i) => (i === index ? e.target.value : o)))}
                        />
                        {canRemoveSeedOption(options) && (
                            <button
                                type="button"
                                aria-label={`Remove answer ${index + 1}`}
                                onClick={() => setOptions(options.filter((_, i) => i !== index))}
                                className="px-2 text-muted hover:text-brandred-500 border border-line rounded bg-card"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>
                ))}
                {canAddSeedOption(options) && (
                    <button
                        type="button"
                        onClick={() => setOptions([...options, ''])}
                        className="justify-self-start flex items-center gap-1 text-xs font-display font-bold uppercase tracking-[0.05em] text-navy-700 dark:text-gold-400 hover:underline"
                    >
                        <Plus size={14} /> Add option
                    </button>
                )}
                <p className="text-xs text-muted">A question has 2 to 10 answers.</p>
            </div>

            <div>
                <span className="text-xs text-muted font-display font-bold uppercase tracking-[0.08em] mb-2 block">Categories</span>
                <div className="flex flex-wrap gap-2">
                    {availableCategories.map((cat) => (
                        <button
                            key={cat}
                            type="button"
                            onClick={() => setCategories(categories.includes(cat) ? categories.filter((c) => c !== cat) : [...categories, cat])}
                            className={`px-3 py-1 rounded-full text-xs font-display font-bold uppercase tracking-[0.05em] transition-ui border ${categories.includes(cat)
                                ? 'bg-navy-800 text-white dark:bg-[#f6f0e2] dark:text-[#191915] border-navy-700'
                                : 'bg-card text-muted border-line hover:border-navy-600'
                                }`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>
            </div>
            {touched && problem && <p className="text-xs text-brandred-500" role="alert">{problem}</p>}
            <div className="flex justify-end gap-2">
                {seed && (
                    <button
                        type="button"
                        onClick={onCancel}
                        className="px-4 py-2 text-muted hover:text-[color:var(--text)] font-display font-bold uppercase tracking-[0.05em]"
                    >
                        Cancel
                    </button>
                )}
                <button
                    type="button"
                    onClick={save}
                    disabled={!!problem || saving}
                    className="bg-gold-500 hover:bg-gold-400 disabled:opacity-50 disabled:cursor-not-allowed text-navy-900 px-6 py-2 rounded font-display font-bold uppercase tracking-[0.05em] shadow-red-cta"
                >
                    {seed ? 'Update Seed' : 'Add Seed'}
                </button>
            </div>
        </div>
    );
};

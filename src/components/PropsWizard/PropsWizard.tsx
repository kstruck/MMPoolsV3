import React, { useState } from 'react';
import { WizardStepGame } from '../WizardStepGame';
import { WizardStepBranding } from '../WizardStepBranding';
import { PropsManager } from '../Props/PropsManager';
import { dbService } from '../../services/dbService';
import { Loader, ArrowLeft, Check, AlertTriangle, Mail, Lock, Users, QrCode, Plus, Trash2 } from 'lucide-react';
import type { GameState, PropQuestion, PropsPool } from '../../types';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '../ui';
import { useToast } from '../ui/Toast';
import { getUserMessage } from '../../utils/errorMessages';
import { propPayoutsProblem } from '../Props/propsBoard';
import { changedPropsPoolFields, lockChangeProblem, lockInputValue, propLockEditable, propQuestionsFrozen } from '../Props/propsEdit';

interface PropsWizardProps {
    user: any;
    onCancel: () => void;
    onComplete: (poolId: string) => void;
    /** The pool to edit. This screen only edits: a new pool is made in the create wizard. */
    initialData?: PropsPool;
    embedded?: boolean;
    /** A super admin may still change the questions after a card exists. */
    isSuperAdmin?: boolean;
}

const STEPS = [
    { title: 'Game Selection' },
    { title: 'Branding' },
    { title: 'Details' },
    { title: 'Props Setup' },
    { title: 'Final' },
];

const CONTROL =
    'w-full rounded-md border-[1.5px] border-line bg-page px-4 py-3 font-body text-[15px] text-[color:var(--text)] placeholder:text-faint focus:border-navy-600 focus:bg-surface focus:outline-none transition-colors';
const LABEL =
    'block font-display font-bold uppercase text-[12px] tracking-[0.08em] text-muted mb-1';

export const PropsWizard: React.FC<PropsWizardProps> = ({ user, onCancel, onComplete, initialData, embedded, isSuperAdmin = false }) => {
    // All hooks must run unconditionally (rules-of-hooks). The login guard is
    // applied AFTER the hooks below — never as an early return before them.
    const [step, setStep] = useState(0);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [showQRCode, setShowQRCode] = useState(false); // For Final Step
    const toast = useToast();

    // The pool as it was when this screen opened. A save writes only what
    // differs from it, so nothing changed elsewhere since is written over.
    const [before] = useState<Partial<PropsPool>>(() => (initialData ? { ...initialData } : {}));
    const [config, setConfig] = useState<Partial<PropsPool>>(() => (initialData ? { ...initialData } : {}));

    // Login guard — after all hooks so hook order stays stable across renders.
    if (!user) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[50vh] text-muted font-body">
                <AlertTriangle size={48} className="text-gold-500 mb-4" />
                <h2 className="text-xl font-display font-bold uppercase text-[color:var(--text)] mb-2">Login Required</h2>
                <p>You must be signed in to edit a pool.</p>
                <div className="mt-6 flex gap-4">
                    <Button variant="ghost" onClick={onCancel}>Cancel</Button>
                </div>
            </div>
        );
    }

    const updateConfig = (updates: Partial<PropsPool>) => {
        setConfig(prev => ({ ...prev, ...updates }));
    };

    // Edit only. A new Side Hustle pool is made in the create wizard, through
    // the server; this screen has no create path.
    if (!initialData?.id) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[30vh] text-muted font-body" data-testid="props-wizard-no-pool">
                <p>Open a pool to change its settings. To make a new pool, use "Create a pool".</p>
                <div className="mt-6"><Button variant="ghost" onClick={onCancel}>Back</Button></div>
            </div>
        );
    }

    const questionsFrozen = propQuestionsFrozen(initialData, isSuperAdmin);
    const lockEditable = propLockEditable(initialData, Date.now());
    const payoutsProblem = propPayoutsProblem(config.props?.payouts);
    const payoutTotal = (config.props?.payouts ?? []).reduce((a, b) => a + (Number(b) || 0), 0);
    const lockDate = (config as { lockDate?: number }).lockDate;

    const handleNext = () => setStep(s => Math.min(s + 1, STEPS.length - 1));
    const handleBack = () => setStep(s => Math.max(s - 1, 0));

    // Save from any step. Only the changed fields are written; the questions
    // always carry the grades the pool has now.
    const handleSubmit = async () => {
        setError(null);
        if (!String(config.name ?? '').trim()) {
            setError('The pool needs a name.');
            return;
        }
        if (payoutsProblem) {
            setError(payoutsProblem);
            return;
        }
        const lockProblem = lockChangeProblem((before as { lockDate?: number }).lockDate, lockDate, Date.now());
        if (lockProblem) {
            setError(lockProblem);
            return;
        }
        const next = { ...config } as Record<string, unknown>;
        if (questionsFrozen && next.props && before.props) {
            next.props = { ...(next.props as object), questions: before.props.questions };
        }
        setIsSubmitting(true);
        try {
            // The grades come from the pool AS IT IS NOW, read just before the
            // save. `initialData` is from when this screen opened: a question
            // graded since then would be saved back as not graded (codex r2).
            const fresh = await dbService.getPoolById(initialData.id);
            const gradesFrom = (fresh as { props?: { questions?: PropQuestion[] } } | null)?.props?.questions
                ?? initialData.props?.questions;
            const changes = changedPropsPoolFields(before as Record<string, unknown>, next, gradesFrom);
            if (Object.keys(changes).length === 0) {
                toast.info('Nothing changed.');
                return;
            }
            await dbService.updatePool(initialData.id, changes);
            toast.success('Pool saved.');
            onComplete(initialData.id);
        } catch (err) {
            setError(getUserMessage(err, 'The pool did not save. Try again.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className={`min-h-screen bg-page text-[color:var(--text)] font-body flex flex-col ${embedded ? 'min-h-0 bg-transparent' : ''}`}>
            {/* Header handled by Layout */}

            <main className={`flex-grow ${embedded ? 'p-0' : 'p-4 md:p-8'}`}>
                <div className="max-w-4xl mx-auto">
                    {/* Wizard Navigation Header */}
                    <div className="flex items-center justify-between mb-8">
                        <button onClick={onCancel} className="flex items-center gap-2 text-muted hover:text-[color:var(--text)] transition-colors duration-150">
                            <ArrowLeft size={20} /> Cancel
                        </button>
                        <Button size="sm" onClick={handleSubmit} disabled={isSubmitting} data-testid="props-wizard-save">
                            {isSubmitting ? <Loader size={14} className="animate-spin" /> : <Check size={14} />} Save changes
                        </Button>
                    </div>
                    <div className="flex items-center justify-center mb-8">
                        <div className="flex items-center gap-2">
                            {STEPS.map((s, idx) => (
                                <button
                                    key={idx}
                                    onClick={() => setStep(idx)}
                                    className={`flex items-center gap-2 transition-ui hover:opacity-100 ${idx === step ? 'opacity-100' : 'opacity-40 cursor-pointer'}`}
                                >
                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center font-display font-bold text-sm num transition-colors duration-150 ${idx === step ? 'bg-navy-800 text-white dark:bg-gold-500 dark:text-navy-900' : idx < step ? 'bg-gold-foil text-navy-900' : 'bg-surface border border-line text-muted'}`}>
                                        {idx < step ? <Check size={14} /> : idx + 1}
                                    </div>
                                    <span className={`text-sm font-display font-bold uppercase tracking-[0.05em] hidden md:block transition-colors duration-150 ${idx === step ? 'text-[color:var(--text)]' : 'text-faint'}`}>{s.title}</span>
                                    {idx < STEPS.length - 1 && <div className="w-8 h-[1px] bg-line hidden md:block" />}
                                </button>
                            ))}
                        </div>
                    </div>

                    {error && (
                        <div className="mb-6 p-4 bg-brandred-600/10 border border-brandred-600/40 rounded-lg flex items-center gap-3 text-brandred-600">
                            <AlertTriangle size={20} />
                            {error}
                        </div>
                    )}

                    {/* Content */}
                    <div className="bg-card border border-line rounded-xl p-6 md:p-8 shadow-card">
                        {step === 0 && (
                            <WizardStepGame
                                gameState={config as unknown as GameState}
                                updateConfig={updateConfig as any}
                                onNext={handleNext}
                            />
                        )}

                        {step === 1 && (
                            <WizardStepBranding
                                gameState={config as unknown as GameState}
                                updateConfig={updateConfig as any}
                                onBack={handleBack}
                                onNext={handleNext}
                            />
                        )}

                        {step === 2 && (
                            <div className="space-y-6 animate-in slide-in-from-right duration-200">
                                <div className="text-center mb-6">
                                    <h2 className="text-2xl font-display font-bold uppercase text-[color:var(--text)] mb-2">Pool Details</h2>
                                    <p className="text-muted">Configure public visibility and payment options.</p>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="md:col-span-2">
                                        <label htmlFor="propswizard-pool-name-244" className={LABEL}>Pool Name</label>
                                        <input id="propswizard-pool-name-244"
                                            type="text"
                                            value={config.name}
                                            onChange={(e) => updateConfig({ name: e.target.value })}
                                            className={CONTROL}
                                            placeholder="e.g. Big Game Props"
                                        />
                                    </div>

                                    <div className="md:col-span-2">
                                        <label htmlFor="propswizard-lock-date" className={LABEL}>Picks lock at</label>
                                        <input id="propswizard-lock-date"
                                            type="datetime-local"
                                            disabled={!lockEditable}
                                            value={lockInputValue(lockDate)}
                                            onChange={(e) => {
                                                const ms = e.target.value ? new Date(e.target.value).getTime() : NaN;
                                                updateConfig({ lockDate: Number.isFinite(ms) ? ms : undefined } as Partial<PropsPool>);
                                            }}
                                            className={`${CONTROL} disabled:opacity-60`}
                                        />
                                        <p className="text-xs text-faint mt-1">
                                            {lockEditable
                                                ? 'Cards close at this time. You can move it only while it is still in the future.'
                                                : 'Picks are closed. The lock time cannot change now.'}
                                        </p>
                                    </div>

                                    <div>
                                        <label className={LABEL}>Custom URL Slug (Optional)</label>
                                        <div className="relative">
                                            <span className="absolute left-3 top-3 text-faint font-body text-sm">/</span>
                                            <input
                                                type="text"
                                                value={config.urlSlug || ''}
                                                onChange={(e) => updateConfig({ urlSlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                                                className={`${CONTROL} pl-6`}
                                                placeholder="my-super-pool"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label htmlFor="propswizard-pool-manager-name-269" className={LABEL}>Pool Manager Name</label>
                                        <input id="propswizard-pool-manager-name-269"
                                            type="text"
                                            value={config.managerName || ''}
                                            onChange={(e) => updateConfig({ managerName: e.target.value })}
                                            className={CONTROL}
                                            placeholder="Your Name"
                                        />
                                    </div>

                                    <div>
                                        <label htmlFor="propswizard-contact-email-280" className={LABEL}>Contact Email</label>
                                        <input id="propswizard-contact-email-280"
                                            type="email"
                                            value={config.contactEmail || ''}
                                            onChange={(e) => updateConfig({ contactEmail: e.target.value })}
                                            className={CONTROL}
                                            placeholder="admin@example.com"
                                        />
                                    </div>

                                    <div>
                                        <label htmlFor="propswizard-venmo-handle-username-291" className={LABEL}>Venmo Handle (@username)</label>
                                        <input id="propswizard-venmo-handle-username-291"
                                            type="text"
                                            value={config.paymentHandles?.venmo || ''}
                                            onChange={(e) => updateConfig({ paymentHandles: { ...config.paymentHandles, venmo: e.target.value } })}
                                            className={CONTROL}
                                            placeholder="@YourVenmo"
                                        />
                                    </div>

                                    <div className="md:col-span-2">
                                        <label htmlFor="propswizard-payment-instructions-302" className={LABEL}>Payment Instructions</label>
                                        <textarea id="propswizard-payment-instructions-302"
                                            value={config.paymentInstructions || ''}
                                            onChange={(e) => updateConfig({ paymentInstructions: e.target.value })}
                                            className={`${CONTROL} h-24 resize-none`}
                                            placeholder="Example: Please pay within 24 hours. Good luck!"
                                        />
                                    </div>

                                    <div className="md:col-span-2">
                                        <label className="flex items-center gap-3 cursor-pointer p-4 bg-surface rounded-lg border border-line hover:border-navy-600 transition-colors duration-150">
                                            <input
                                                type="checkbox"
                                                checked={config.isPublic}
                                                onChange={(e) => updateConfig({ isPublic: e.target.checked })}
                                                className="w-5 h-5 rounded border-line bg-page text-navy-800 focus:ring-navy-600"
                                            />
                                            <div>
                                                <span className="font-display font-bold uppercase tracking-[0.05em] text-[color:var(--text)] block">List in Public Directory</span>
                                                <span className="text-xs text-faint">Allow anyone to find and join your pool from the "Public Pools" page.</span>
                                            </div>
                                        </label>
                                    </div>
                                </div>

                                <div className="flex justify-between pt-8 border-t border-line mt-8">
                                    <Button variant="ghost" onClick={handleBack}>Back</Button>
                                    <Button onClick={handleNext} disabled={!config.name} className="px-8">
                                        Next: Props Setup
                                    </Button>
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            /* Adapting PropsManager to be used as a setup step */
                            <div className="space-y-6 animate-in slide-in-from-right duration-200">
                                <div className="text-center mb-6">
                                    <h2 className="text-2xl font-display font-bold uppercase text-[color:var(--text)] mb-2">Configure Props Game</h2>
                                    <p className="text-muted">Set the entry fee, payouts, and questions.</p>
                                </div>

                                {/* Basic Settings */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="propswizard-entry-fee-347" className={LABEL}>Entry Fee ($)</label>
                                        <input id="propswizard-entry-fee-347"
                                            type="number"
                                            min="0"
                                            value={config.props?.cost}
                                            onChange={(e) => updateConfig({ props: { ...config.props!, cost: Math.max(0, Number(e.target.value) || 0) } })}
                                            className={`${CONTROL} num font-bold text-gold-600 dark:text-gold-400`}
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="propswizard-max-cards-per-player-357" className={LABEL}>Max Cards Per Player</label>
                                        <input id="propswizard-max-cards-per-player-357"
                                            type="number"
                                            min="1"
                                            value={config.props?.maxCards}
                                            onChange={(e) => updateConfig({ props: { ...config.props!, maxCards: Math.max(1, Math.trunc(Number(e.target.value) || 1)) } })}
                                            className={`${CONTROL} num font-bold`}
                                        />
                                    </div>
                                </div>

                                {/* Payout Structure */}
                                <div className="bg-surface p-4 rounded-xl border border-line">
                                    <h4 className="font-display font-bold uppercase tracking-[0.05em] text-[color:var(--text)] mb-4 flex items-center justify-between">
                                        <span>Payout Structure (Percentages)</span>
                                        <span className={`text-sm num ${payoutsProblem ? 'text-gold-600 dark:text-gold-400' : 'text-[#0F7B4A]'}`}>
                                            {(config.props?.payouts?.length ?? 0) === 0 ? 'Winner takes all' : `Total: ${payoutTotal}%`}
                                        </span>
                                    </h4>

                                    <div className="space-y-3">
                                        {config.props?.payouts?.map((p, idx) => (
                                            <div key={idx} className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-page border border-line flex items-center justify-center font-display font-bold text-muted text-sm num">
                                                    {idx + 1}
                                                </div>
                                                <div className="flex-grow relative">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="100"
                                                        value={p}
                                                        onChange={(e) => {
                                                            const newPayouts = [...(config.props?.payouts || [])];
                                                            newPayouts[idx] = Number(e.target.value);
                                                            updateConfig({ props: { ...config.props!, payouts: newPayouts } });
                                                        }}
                                                        className="w-full bg-page border-[1.5px] border-line rounded-md px-3 py-2 text-[color:var(--text)] num pr-8 focus:border-navy-600 outline-none"
                                                    />
                                                    <span className="absolute right-3 top-2 text-faint">%</span>
                                                </div>
                                                <button
                                                    onClick={() => {
                                                        const newPayouts = config.props?.payouts?.filter((_, i) => i !== idx);
                                                        updateConfig({ props: { ...config.props!, payouts: newPayouts } });
                                                    }}
                                                    className="p-2 text-faint hover:text-brandred-600 transition-colors duration-150"
                                                    disabled={(config.props?.payouts?.length || 0) <= 1}
                                                >
                                                    <Trash2 size={18} />
                                                </button>
                                            </div>
                                        ))}

                                        <button
                                            onClick={() => {
                                                const currentTotal = config.props?.payouts?.reduce((a, b) => a + b, 0) || 0;
                                                if (currentTotal < 100) {
                                                    updateConfig({ props: { ...config.props!, payouts: [...(config.props?.payouts || []), 100 - currentTotal] } });
                                                }
                                            }}
                                            className="w-full py-2 border border-dashed border-line rounded-lg text-muted hover:text-[color:var(--text)] hover:border-navy-600 transition-colors duration-150 flex items-center justify-center gap-2 text-sm"
                                        >
                                            <Plus size={16} /> Add Place
                                        </button>
                                        {payoutsProblem && <p className="text-xs text-brandred-600" role="alert">{payoutsProblem}</p>}
                                    </div>
                                </div>

                                <hr className="border-line my-6" />

                                <PropsManager
                                    gameState={config as unknown as PropsPool}
                                    updateConfig={updateConfig as any}
                                    isWizardMode={true}
                                    frozen={questionsFrozen}
                                />

                                <div className="flex justify-between pt-8 border-t border-line mt-8">
                                    <Button variant="ghost" onClick={handleBack}>Back</Button>
                                    <Button onClick={handleNext} className="px-8">
                                        Next: Final Preferences
                                    </Button>
                                </div>
                            </div>
                        )}

                        {step === 4 && (
                            <div className="space-y-6 animate-in slide-in-from-right duration-200">
                                <div className="text-center mb-6">
                                    <h2 className="text-2xl font-display font-bold uppercase text-[color:var(--text)] mb-2">Final Preferences</h2>
                                    <p className="text-muted">Customize data collection, notifications, and access.</p>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {/* Player Data */}
                                    <div className="bg-surface p-4 rounded-xl border border-line">
                                        <h4 className="font-display font-bold uppercase tracking-[0.05em] text-[color:var(--text)] mb-4 flex items-center gap-2"><Users size={16} className="text-navy-700 dark:text-gold-400" /> Player Data Collection</h4>
                                        <div className="space-y-3">
                                            {['collectPhone', 'collectAddress', 'collectReferral', 'collectNotes'].map((field) => (
                                                <label key={field} className="flex items-center justify-between cursor-pointer p-2 hover:bg-page rounded">
                                                    <span className="text-sm text-[color:var(--text)] capitalize">{field.replace('collect', '').replace(/([A-Z])/g, ' $1').trim()} ({field === 'collectNotes' ? 'Notes' : 'Required'})</span>
                                                    <input type="checkbox" checked={(config as any)[field]} onChange={(e) => updateConfig({ [field]: e.target.checked })} className="w-5 h-5 rounded border-line bg-page text-navy-800 focus:ring-navy-600" />
                                                </label>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Email Notifications */}
                                    <div className="bg-surface p-4 rounded-xl border border-line">
                                        <h4 className="font-display font-bold uppercase tracking-[0.05em] text-[color:var(--text)] mb-4 flex items-center gap-2"><Mail size={16} className="text-navy-700 dark:text-gold-400" /> Notifications</h4>
                                        <div className="space-y-4">
                                            <div>
                                                <label htmlFor="propswizard-user-confirmation-email-493" className={LABEL}>User Confirmation Email</label>
                                                <select id="propswizard-user-confirmation-email-493"
                                                    value={config.emailConfirmation}
                                                    onChange={(e) => updateConfig({ emailConfirmation: e.target.value })}
                                                    className="w-full bg-page border-[1.5px] border-line rounded-md px-3 py-2 text-[color:var(--text)] text-sm outline-none focus:border-navy-600 cursor-pointer"
                                                >
                                                    <option value="No Email Confirmation">Don't Send</option>
                                                    <option value="Email Confirmation">Send Email Receipt</option>
                                                </select>
                                            </div>

                                            <label className="flex items-center justify-between cursor-pointer p-2 hover:bg-page rounded border-t border-line pt-3">
                                                <span className="text-sm text-[color:var(--text)]">Alert Admin when Pool Full/Active</span>
                                                <input type="checkbox" checked={config.notifyAdminFull} onChange={(e) => updateConfig({ notifyAdminFull: e.target.checked })} className="w-5 h-5 rounded border-line bg-page text-navy-800 focus:ring-navy-600" />
                                            </label>
                                        </div>
                                    </div>

                                    {/* Access Control */}
                                    <div className="bg-surface p-4 rounded-xl border border-line">
                                        <h4 className="font-display font-bold uppercase tracking-[0.05em] text-[color:var(--text)] mb-4 flex items-center gap-2"><Lock size={16} className="text-gold-500" /> Access Control</h4>
                                        <div className="space-y-4">
                                            <div>
                                                <label htmlFor="propswizard-entry-password-516" className={LABEL}>Entry Password</label>
                                                <input id="propswizard-entry-password-516" type="text" value={config.gridPassword || ''} onChange={(e) => updateConfig({ gridPassword: e.target.value })} className="w-full bg-page border-[1.5px] border-line rounded-md px-3 py-2 text-[color:var(--text)] placeholder:text-faint outline-none focus:border-navy-600" placeholder="Optional" />
                                            </div>
                                        </div>
                                    </div>

                                    {/* QR Code Sharing */}
                                    <div className="bg-surface p-4 rounded-xl border border-line">
                                        <h4 className="font-display font-bold uppercase tracking-[0.05em] text-[color:var(--text)] mb-4 flex items-center gap-2"><QrCode size={16} className="text-gold-500" /> Share via QR Code</h4>
                                        <div className="text-center">
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => setShowQRCode(!showQRCode)}
                                                className="mx-auto"
                                            >
                                                <QrCode size={16} />
                                                {showQRCode ? 'Hide QR Code' : 'Generate QR Code'}
                                            </Button>
                                            {showQRCode && (
                                                <div className="mt-4 animate-in fade-in slide-in-from-top-2">
                                                    <div className="bg-white p-4 rounded-xl inline-block border border-line">
                                                        <QRCodeSVG
                                                            id="pool-qr-code"
                                                            value={`${window.location.origin}/pool/${config.urlSlug || initialData.id}`}
                                                            size={150}
                                                            level="H"
                                                            includeMargin
                                                        />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex justify-between pt-8 border-t border-line mt-8">
                                    <Button variant="ghost" onClick={handleBack}>Back</Button>
                                    <Button
                                        onClick={handleSubmit}
                                        disabled={isSubmitting}
                                        className="px-8"
                                    >
                                        {isSubmitting ? <Loader className="animate-spin" /> : <Check />}
                                        Save changes
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </main>
            {/* Footer handled by Layout */}
        </div>
    );
};

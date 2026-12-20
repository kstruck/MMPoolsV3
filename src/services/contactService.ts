import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { withCorrelationId } from '../utils/correlationId';

/** Same limits as `contactMessageSchema` on the server. */
export const CONTACT_LIMITS = { name: 200, email: 254, message: 5000 } as const;

export interface ContactMessage {
    source: 'contact' | 'help-center';
    name: string;
    email: string;
    topic: string;
    message: string;
    sendCopy: boolean;
}

/** THROWS when the message did not go out. The page must never say "sent" then. */
export async function sendContactMessage(input: ContactMessage): Promise<void> {
    await httpsCallable(functions, 'sendContactMessage')(withCorrelationId({ ...input }));
}

/** What to tell the person. The page adds the support address after it. */
export function contactErrorText(error: unknown): string {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'functions/resource-exhausted') return 'Too many messages were sent. Try again later.';
    if (code === 'functions/invalid-argument') return 'Check your email address and your message, then try again.';
    return 'Your message was not sent. Try again in a few minutes.';
}

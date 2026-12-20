/**
 * Input schema for sendContactMessage. PURE: zod only.
 */

import { z } from "zod";
import { plainEmail } from "./reminderWaitlist";

/** PUBLIC: the Contact page and the Help Center form. */
export const contactMessageSchema = z.strictObject({
    source: z.enum(["contact", "help-center"]),
    name: z.string().trim().min(1).max(200),
    email: plainEmail,
    topic: z.string().trim().min(1).max(100),
    message: z.string().trim().min(1).max(5000),
    sendCopy: z.boolean(),
});

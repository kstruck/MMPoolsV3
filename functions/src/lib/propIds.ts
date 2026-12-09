import { randomBytes } from "crypto";

/**
 * A new Side Hustle question id: `q_` and 12 url-safe characters. A question
 * id is a map key on every card (`answers[questionId]`), so it is made by the
 * server and never changes (PLAN-SIDE-HUSTLE-READY item 1).
 */
export const newPropQuestionId = (): string => `q_${randomBytes(9).toString('base64url')}`;

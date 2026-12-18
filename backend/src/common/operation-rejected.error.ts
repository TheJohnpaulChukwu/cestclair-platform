/**
 * Identifies a rejected application request so callers can report why it failed.
 *
 * @remarks
 * Use a controlled reason code as the message. Keep financial details and
 * raw database errors out of the rejection passed to callers.
 *
 * @author Johnpaul Chukwu
 * @Date 2026-12-14
 */
export class OperationRejectedError extends Error {}

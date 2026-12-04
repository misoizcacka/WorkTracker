/**
 * Status of a native auto check-in (see AUTO_CHECKIN.md). Plain values in their own file so they
 * exist on every platform, including web where the native module is a stub.
 */
export const AutoCheckInStatus = {
  QUEUED: 0,
  ON_SERVER: 1,
  REFUSED: 2,
  ALREADY_CHECKED_IN: 3,
  OPEN_SESSION_EARLIER: 4,
  CANCELLED: 5,
} as const;

/** Status of a native automatic check-out (see AUTO_CHECKIN.md, "Automatic check-out"). */
export const AutoCheckOutStatus = {
  QUEUED: 0,
  ENDED: 1,
  REFUSED: 2,
  ALREADY_ENDED: 3,
} as const;

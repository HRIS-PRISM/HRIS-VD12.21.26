/**
 * How long announcements, holidays and suspensions stay on the slideshows
 * (Login, Home, HomeAdmin) and count as "Active" on the Announcement page.
 *
 * An item stays visible for CAROUSEL_GRACE_DAYS after its end date:
 * e.g. a holiday on Aug 31 shows through Sep 7 and is gone on Sep 8.
 */
export const CAROUSEL_GRACE_DAYS = 7;

/** True while today is on or before (end date + grace days). No end date → always visible. */
export const isStillShowing = (dateEnd, graceDays = CAROUSEL_GRACE_DAYS) => {
  if (!dateEnd) return true;
  const end = new Date(dateEnd);
  if (Number.isNaN(end.getTime())) return true;
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + graceDays);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today <= end;
};

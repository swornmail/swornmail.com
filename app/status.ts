/**
 * The draft's submission status, in one place because it is the one fact on
 * the page that changes on a known day. When the Internet-Draft is posted,
 * flip `submitted` and set `draftName`; the rail note and the status section
 * both read from here, so they cannot disagree.
 */
export const DRAFT = {
  submitted: false,
  draftName: "draft-kafedzhy-swornmail",
} as const;

/** Short form, for the navigation rail. */
export const DRAFT_SHORT = DRAFT.submitted
  ? "Internet-Draft, not a standard."
  : "Internet-Draft, not yet submitted.";

/** The sentence used in "Not settled". */
export const DRAFT_SENTENCE = DRAFT.submitted
  ? "It is an Internet-Draft."
  : "It is an Internet-Draft, and one that has not yet been submitted.";

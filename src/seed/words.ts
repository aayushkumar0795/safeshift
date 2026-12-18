// Word lists for the made-up help desk data. People's surnames are built from syllables,
// so they are invented, and every company name is a made-up pairing of two plain words.

export const FIRST_NAMES = [
  "Ada", "Bram", "Cleo", "Dario", "Edda", "Fenn", "Greta", "Hugo", "Ines", "Joss",
  "Kira", "Lev", "Mira", "Nico", "Orla", "Pavel", "Quin", "Rhea", "Soren", "Tilda",
  "Ugo", "Vera", "Wren", "Xavi", "Yara", "Zeno", "Anouk", "Basil", "Coral", "Dov",
  "Elin", "Fabio", "Gwen", "Hale", "Isla", "Jules", "Kasper", "Lina", "Milo", "Noor",
] as const;

export const SURNAME_STARTS = [
  "Al", "Bel", "Cor", "Dun", "Est", "Fal", "Gar", "Hol", "Ith", "Jar",
  "Kel", "Lor", "Mar", "Nor", "Ost", "Pel", "Quar", "Ros", "Sel", "Tor",
  "Ul", "Var", "Wes", "Yel", "Zan",
] as const;

export const SURNAME_ENDS = [
  "brook", "dale", "ford", "gate", "holm", "ley", "mere", "more", "ridge", "stead",
  "ton", "vane", "wick", "worth", "ow", "ane", "ix", "ard", "elle", "ys",
] as const;

export const COMPANY_FIRST = [
  "Amber", "Blue", "Cedar", "Copper", "Elm", "Fern", "Granite", "Harbor", "Juniper", "Lantern",
  "Maple", "North", "Orchid", "Pebble", "Quarry", "River", "Saffron", "Tide", "Willow", "Zephyr",
] as const;

export const COMPANY_SECOND = [
  "Bakery", "Books", "Cycles", "Design", "Foods", "Freight", "Garden", "Labs", "Outfitters", "Print",
  "Studio", "Supply", "Textiles", "Tools", "Travel", "Works",
] as const;

export const TEAM_NAMES = [
  "Billing", "Accounts", "Shipping", "Returns", "Onboarding", "Hardware", "Integrations", "Mobile",
] as const;

export const TAG_NAMES = [
  "refund", "invoice", "login", "password-reset", "slow", "crash", "export", "import",
  "shipping-delay", "damaged", "missing-item", "upgrade", "downgrade", "cancel", "feature-request",
  "bug", "question", "urgent", "vip", "duplicate", "spam", "mobile", "email", "api",
] as const;

export const SUBJECT_TEMPLATES = [
  "Cannot {verb} my {thing}",
  "{thing} not working after update",
  "Question about my {thing}",
  "Need help to {verb} {thing}",
  "{thing} shows the wrong total",
  "Please {verb} my {thing}",
  "Error when I try to {verb} the {thing}",
  "Where is my {thing}?",
] as const;

export const SUBJECT_VERBS = [
  "update", "cancel", "download", "change", "find", "open", "export", "share", "renew", "move",
] as const;

export const SUBJECT_THINGS = [
  "invoice", "order", "account", "report", "password", "parcel", "plan", "receipt", "address", "profile",
] as const;

export const COMMENT_OPENERS = [
  "Thanks for getting in touch.", "Hi again,", "Following up on this.", "Quick update:",
  "I have checked this on our side.", "Sorry for the wait.", "Just tried again.", "Noted.",
] as const;

export const COMMENT_BODIES = [
  "It still happens every time I open the page.",
  "I have sent the details to the team that looks after this.",
  "Could you send a screenshot of what you see?",
  "The change should show within the hour.",
  "This is fixed now, please let us know if it comes back.",
  "I tried a different browser and got the same result.",
  "We have refunded the charge to the original card.",
  "The parcel left our warehouse this morning.",
  "Can you confirm the email address on the account?",
  "I can see the problem and I am working on it.",
] as const;

export const CHANNELS = ["email", "web", "phone", "chat"] as const;

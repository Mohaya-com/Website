import type ar from "./ar";

type Shape<T> = { [K in keyof T]: T[K] extends string ? string : Shape<T[K]> };

const en: Shape<typeof ar> = {
  brand: { name: "Mohaya", full: "Mohaya Compound", latin: "MOHAYA COMPOUND" },
  tagline: { line1: "Your Community.", line2: "Your Services.", line3: "Simply Connected." },
  common: {
    language: "Language",
    switchTo: "العربية",
    switchToShort: "ع",
    login: "Log in",
    logout: "Log out",
    register: "Create an account",
    save: "Save",
    cancel: "Cancel",
    confirm: "Confirm",
    back: "Back",
    next: "Next",
    search: "Search",
    loading: "Loading…",
    retry: "Try again",
    close: "Close",
    required: "This field is required",
    skipToContent: "Skip to content",
    offline: "You are offline. Follow the approved manual security procedure until the connection returns.",
    villa: "Villa",
    villaNumber: "Villa number",
  },
  roles: {
    RESIDENT: "Resident",
    SECURITY_GUARD: "Security",
    ADMIN: "Administration",
  },
  status: {
    normal: "Within time",
    approaching: "Approaching limit",
    overdue: "Overdue",
  },
  designSystem: {
    title: "Design system",
    subtitle: "Approved colours, type and components for the Mohaya Compound app.",
    colors: "Colours",
    typography: "Typography",
    buttons: "Buttons",
    forms: "Forms",
    feedback: "States and alerts",
    cards: "Cards",
    sampleField: "Full name",
    sampleHint: "As shown on the ID",
    sampleError: "This villa number does not exist in the compound",
    primary: "Primary action",
    secondary: "Secondary action",
    ghost: "Link",
    danger: "Sensitive action",
    alertTitle: "A delivery worker has entered the compound and is on the way to you.",
    alertBody: "Ahmed • entered at 4:12 PM",
    received: "Order received",
    notMine: "Not my order",
  },
};

export default en;

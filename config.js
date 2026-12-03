// Roost configuration. Safe to publish: the anon key is a *public* key by design.
// Row Level Security (supabase/schema.sql) is what protects the data, not this key.
//
// Leave supabaseUrl empty to run in DEMO mode (everything stays inside this browser,
// two tabs = two users). Fill both values in to go live.

export const CONFIG = {
  supabaseUrl: "",      // e.g. "https://abcdxyz.supabase.co"
  supabaseAnonKey: "",  // Project Settings -> API -> anon / publishable key

  // The cover story. Shown on the sign-in page, the browser tab and the home-screen icon.
  cover: {
    brand: "Brightdesk",
    product: "Brightdesk CRM",
    newsOutlet: "Daybook",   // name on news-style alerts. Use any made-up name, never a real outlet.
  },

  // Optional "Support Roost" screen in Settings. Fill in any of these to show it; leave all
  // empty to hide it. Links must start with https://. upi is a UPI ID such as name@bank.
  donate: {
    note: "Roost is free and has no ads. Donations pay for the server.",
    upi: "",
    kofi: "",            // https://ko-fi.com/yourname
    buyMeACoffee: "",    // https://buymeacoffee.com/yourname
    sponsors: "",        // https://github.com/sponsors/yourname
  },

  // Voice notes are capped so a free database does not fill up with audio.
  maxVoiceSeconds: 45,

  // Messages older than this disappear from the screen (default: 5 minutes).
  // Users can change it in Settings. 0 = never hide.
  defaultVanishSeconds: 300,
};

/** Server-side configuration. Secrets are read only on the server. */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321",
  /** Publishable (sb_publishable_…) key; the legacy anon key still works until Supabase retires it. */
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  /** Secret (sb_secret_…) key, server only; falls back to the legacy service_role key. */
  get serviceRoleKey() {
    const k = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!k) throw new Error("SUPABASE_SECRET_KEY is not set");
    return k;
  },
  appUrl: process.env.APP_URL ?? "http://localhost:3000",
  linkTtlDays: Number(process.env.CONTRIBUTOR_LINK_TTL_DAYS ?? 21),
  /** Largest single upload. Must not exceed the Supabase project's storage limit (Free plan: 50 MB). */
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 4 * 1024 ** 3),
  maxFilesPerStory: Number(process.env.MAX_FILES_PER_STORY ?? 200),
  /**
   * Open demo: no sign-in. Every visitor is signed in as one shared demo account (OPEN_DEMO_EMAIL /
   * OPEN_DEMO_PASSWORD, server only). That account should be a member of the demo organisations only.
   */
  openDemo: process.env.OPEN_DEMO === "1",
  get openDemoCredentials() {
    const email = process.env.OPEN_DEMO_EMAIL, password = process.env.OPEN_DEMO_PASSWORD;
    return email && password ? { email, password } : null;
  },
  /** Open demo only: new stories allowed per UTC day, across all visitors. */
  openDemoStoriesPerDay: Number(process.env.OPEN_DEMO_STORIES_PER_DAY ?? 20),
};

/** "50 MB", "4 GB": for messages people read. */
export const fmtBytes = (n: number) => (n >= 1024 ** 3 ? `${+(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`);

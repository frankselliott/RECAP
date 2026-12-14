/** Server-side configuration. Secrets are read only on the server. */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  get serviceRoleKey() {
    const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!k) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
    return k;
  },
  appUrl: process.env.APP_URL ?? "http://localhost:3000",
  linkTtlDays: Number(process.env.CONTRIBUTOR_LINK_TTL_DAYS ?? 21),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 4 * 1024 ** 3),
  maxFilesPerStory: Number(process.env.MAX_FILES_PER_STORY ?? 200),
};

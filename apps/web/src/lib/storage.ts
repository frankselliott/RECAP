import { objectStore } from "@studio/core/storage";
import { adminClient } from "./supabase/admin";

/** Private file storage (Supabase Storage, or Cloudflare R2 when STORAGE_DRIVER=r2). Server only. */
export const store = () => objectStore(adminClient());

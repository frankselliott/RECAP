import "server-only";
import { canvaEnv } from "@studio/core";
import { env } from "./env";

/** Server-only Canva settings. The client secret and token key never leave the server. */
export const canvaServerEnv = () => canvaEnv();
export const canvaRedirectUri = () => process.env.CANVA_REDIRECT_URI ?? `${env.appUrl}/api/canva/callback`;

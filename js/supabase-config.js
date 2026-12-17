// Constantes públicas injetadas por scripts/build.mjs.
export const url = PUBLIC_SUPABASE_URL;
export const publishableKey = PUBLIC_SUPABASE_KEY;
export const configured = Boolean(url && publishableKey);

process.env.DATABASE_URL = (process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/civitas_test").replace(/\/\/[^@]*@/, "//civitas_app:test@");
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
process.env.APP_URL = "https://civitas.test";
delete process.env.VERCEL;
// The Upstash-compatible endpoint started by global-setup.ts.
process.env.UPSTASH_REDIS_REST_URL = "http://127.0.0.1:8480";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";

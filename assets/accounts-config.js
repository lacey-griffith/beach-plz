// The switch for sign-ins and the new trip storage (supabase/README.md).
//
//   on    false: nothing changes for anyone. The app works as it always has.
//         true:  everyone signs in, and trips come from the new storage.
//   url   the Supabase project, https://<name>.supabase.co
//   key   its publishable key (sb_publishable_...). It is meant to be public:
//         what it can reach is decided by the table rules. The secret key
//         never goes in this repo.
//
// With url and key filled in and `on` still false, one phone can try it by
// opening the app once with ?accounts=try, and go back with ?accounts=stop.
window.BEACH_ACCOUNTS = { on: false, url: 'https://qlfewdeokwzotqiqozud.supabase.co', key: 'sb_publishable_EUmFmghRyj81ls55HYgKHg_5LTrtIYK' };

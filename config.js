// BGameT — налаштування Supabase (локальні, не публікуються)
//
// Отримай ключі: Supabase Dashboard → Project Settings → API
//   - Project URL  → поле url
//   - anon public key → поле anonKey
//
// Після цього (один раз):
//   1) виконай supabase/schema.sql у SQL Editor;
//   2) встав вміст supabase/email-template.html у
//      Authentication → Email Templates → «Magic Link»
//      (тоді «По листу» надсилає 6-значний код замість посилання).
//   3) для входу з паролем: Authentication → Providers → Email →
//      вимкни "Confirm email" (з file:// лист підтвердження не дійде).
//
// Порожні значення = офлайн-режим: додаток працює повністю локально.
window.BGAMET_SUPABASE = {
  url: 'https://jqluflotryuyekkqyvik.supabase.co',
  anonKey: 'sb_publishable_QuQCrWYARbv6AgbppUI48w_yls5SG6d'
};

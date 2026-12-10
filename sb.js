// BGameT — модуль акаунта, друзів і запрошень (Supabase)
// Працює офлайн: без ключів або без інтернету додаток продовжує локальну роботу.
(() => {
  'use strict';

  const STORAGE_KEY = 'bgamet.dice.v1';
  const TOOL_LABELS = { dice: 'Кубики', score: 'Рахунок' };

  const conf = window.BGAMET_SUPABASE || {};
  const hasLib = typeof window.supabase !== 'undefined' && typeof window.supabase.createClient === 'function';
  const client = hasLib && conf.url && conf.anonKey
    ? window.supabase.createClient(conf.url, conf.anonKey)
    : null;

  let session = null;
  let profile = null;
  let refreshSeq = 0;
  let authMode = 'code'; // 'code' | 'login' | 'register'
  let otpSent = false;
  let authBusy = false;
  let dataBusy = false;
  let redirectError = '';      // помилка повернення з листа (показуємо на екрані входу)
  let pendingWelcome = false;  // щойно увійшли за посиланням → підсвітити успіх
  let pendingFriendEmail = ''; // email із QR/посилання-запрошення
  let pendingFriendFrom = '';  // імʼя того, хто запросив
  let friendHintShown = false;
  const FRIEND_INVITE_KEY = 'bgamet.friendInvite.v1';

  const SETTINGS_LOCK_KEY = 'bgamet.settingsLock.v1';
  const SETTINGS_UNLOCK_KEY = 'bgamet.settingsUnlock.v1';
  const ACCESS_SETUP_KEY = 'bgamet.accessSetup.v1';
  let settingsLockBusy = false;
  let confirmBusy = false;
  let setupExisting = false; // «у мене вже є пароль» у першому налаштуванні доступу
  let platformAuthAvailable = null; // null = ще не перевіряли
  let pendingSettingsUnlock = false; // підтвердили email за посиланням → відкрити налаштування

  let friends = [];            // профілі друзів
  let requestsIn = [];         // вхідні запити в друзі
  let invitesIn = [];          // вхідні запрошення поіграти
  let sentPending = new Set(); // id друзів, яким я надіслав запрошення
  let myResults = [];          // мої підсумки ігор
  let friendResults = [];      // підсумки друзів (видно за RLS)

  const el = {};

  function init() {
    [
      'sbOfflineCard', 'sbAuthCard', 'sbAuthForm', 'sbTabCode', 'sbTabLogin', 'sbTabRegister',
      'sbEmail', 'sbPassword', 'sbNameField', 'sbName', 'sbAuthError', 'sbAuthSubmit',
      'sbPasswordField', 'sbOtpField', 'sbOtp', 'sbOtpStatus', 'sbResendBtn',
      'sbProfileCard', 'sbProfileName', 'sbProfileEmail', 'sbNameEdit', 'sbSaveNameBtn',
      'sbNewPassword', 'sbSavePasswordBtn', 'sbPasswordStatus',
      'sbProfileStatus', 'sbSignOutBtn', 'sbStatTotal', 'sbStatDice', 'sbStatScore',
      'sbStatRolls', 'sbRecentList',
      'sbLockHint', 'sbEnableLockBtn',
      'sbDisableLockBtn', 'sbLockSettingsStatus',
      'sbConfirmScreen', 'closeConfirmBtn', 'sbConfirmTitle', 'sbConfirmIntro',
      'sbConfirmSetupBlock', 'sbSetupPassword', 'sbSetupPassword2',
      'sbSetupPasswordBtn', 'sbSetupStatus', 'sbSetupHaveBtn',
      'sbConfirmMethodsBlock', 'sbConfirmBioBlock', 'sbConfirmBioBtn',
      'sbConfirmBioStatus', 'sbConfirmPassword', 'sbConfirmPasswordBtn',
      'sbConfirmPasswordStatus', 'sbConfirmCode', 'sbConfirmVerifyBtn',
      'sbConfirmSendCodeBtn', 'sbConfirmCodeStatus', 'sbConfirmCodeBlock',
      'sbConfirmSignOutBtn',
      'sbSettingsBtn', 'accountSettingsScreen', 'closeAccountSettingsBtn',
      'sbSaveEmailBtn', 'sbEmailEdit', 'sbEmailStatus', 'sbSettingsStatus',
      'sbShareProfileBtn', 'sbShowQrBtn', 'sbShareStatus',
      'sbFriendQrScreen', 'closeFriendQrBtn', 'sbFriendQrCanvas', 'sbInviteUrl',
      'sbCopyInviteBtn', 'sbShareInviteBtn', 'sbInviteStatus',
      'sbFriendsHint', 'sbFriendsHintText', 'sbToAccountBtn', 'sbFriendsCard',
      'sbAddEmail', 'sbAddBtn', 'sbAddStatus', 'sbRequestsBlock', 'sbRequestsList',
      'sbInvitesBlock', 'sbInvitesList', 'sbFriendsList'
    ].forEach((id) => { el[id] = document.getElementById(id); });

    loadPendingFriendInvite();
    readFriendInvite();

    if (!client) {
      render();
      return;
    }

    bindAuth();
    bindFriends();
    bindAccountUi();

    detectPlatformAuth().then((ok) => {
      platformAuthAvailable = ok;
      updateLockUi();
    }).catch(() => {
      platformAuthAvailable = false;
    });

    client.auth.onAuthStateChange((_event, next) => {
      session = next || null;
      if (!session) {
        profile = null;
        clearData();
      }
      refreshAll().then(applyFriendInvite);
    });

    // Спочатку обробляємо повернення з листа (токени/код/помилка), потім — звичайну сесію.
    handleAuthRedirect()
      .catch(() => {})
      .then(() => client.auth.getSession())
      .then(({ data }) => {
        session = (data && data.session) || null;
        return refreshAll();
      })
      .then(applyFriendInvite)
      .then(() => {
        if (pendingSettingsUnlock && session) {
          pendingSettingsUnlock = false;
          markAccessConfigured();
          openAccountSettings();
          setStatus(el.sbProfileStatus, 'Особу підтверджено ✓', false);
        }
      })
      .catch(() => {});
  }

  // ---------- повернення з листа ----------

  const AUTH_URL_PARAMS = [
    'code', 'token_hash', 'type', 'error', 'error_code', 'error_description',
    'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
    'provider_token', 'provider_refresh_token', 'state'
  ];

  function cleanAuthUrl() {
    try {
      const url = new URL(window.location.href);
      url.hash = '';
      AUTH_URL_PARAMS.forEach((key) => url.searchParams.delete(key));
      const search = url.searchParams.toString();
      window.history.replaceState(null, '', url.pathname + (search ? '?' + search : ''));
    } catch (err) {
      // історію змінити не вдалося — не критично
    }
  }

  function mapRedirectError(raw) {
    const m = String(raw || '').toLowerCase();
    if (!m) return 'Не вдалося завершити вхід за посиланням. Спробуйте ще раз.';
    if (m.indexOf('expired') !== -1 || m.indexOf('otp_expired') !== -1) {
      return 'Посилання прострочене або вже використане. Надішліть лист ще раз — або увійдіть за 6-значним кодом.';
    }
    if (m.indexOf('access_denied') !== -1) {
      return 'Вхід скасовано або посилання вже використане. Надішліть новий лист.';
    }
    if (m.indexOf('invalid') !== -1 || m.indexOf('not found') !== -1) {
      return 'Посилання недійсне. Надішліть новий лист.';
    }
    return 'Не вдалося увійти за посиланням. Спробуйте ще раз.';

  }

  async function handleAuthRedirect() {
    if (!client) return;

    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const query = url.searchParams;

    const errorRaw = hash.get('error_description') || query.get('error_description') ||
      hash.get('error_code') || query.get('error_code') ||
      hash.get('error') || query.get('error');
    if (errorRaw) {
      redirectError = mapRedirectError(errorRaw);
      cleanAuthUrl();
      render();
      return;
    }

    const accessToken = hash.get('access_token');
    const refreshToken = hash.get('refresh_token');
    const code = query.get('code');
    const tokenHash = query.get('token_hash');
    const type = query.get('type');
    if (!accessToken && !code && !tokenHash) return;

    try {
      // Імпліцитний потік: токени у #fragment. Supabase-js зазвичай підхоплює їх сам,
      // але після getSession перевіримо і за потреби встановимо сесію явно.
      if (accessToken && refreshToken) {
        const { data } = await client.auth.getSession();
        if (!data || !data.session) {
          const { error } = await client.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken
          });
          if (error) throw error;
        }
      } else if (tokenHash && type) {
        // Найнадійніший варіант для планшета: token_hash у query, без verifier.
        const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
        if (error) throw error;
      } else if (code) {
        // PKCE-потік (працює лише в тому ж браузері, де надсилали лист).
        const { error } = await client.auth.exchangeCodeForSession(code);
        if (error) throw error;
      }
      pendingWelcome = true;
      if (consumeSettingsUnlockFlag()) pendingSettingsUnlock = true;
      cleanAuthUrl();
    } catch (err) {
      redirectError = mapRedirectError(err && err.message ? err.message : err);
      cleanAuthUrl();
    }
    render();
  }

  // ---------- дані ----------

  async function refreshAll() {
    const seq = ++refreshSeq;
    if (!client || !session) {
      render();
      return;
    }
    try {
      await ensureProfile(seq);
      await loadAll(seq);
    } catch (err) {
      if (seq === refreshSeq) setStatus(el.sbProfileStatus, errMessage(err), true);
    }
    if (seq === refreshSeq) render();
  }

  async function ensureProfile(seq) {
    const user = session.user;
    const meta = user.user_metadata && typeof user.user_metadata.display_name === 'string'
      ? user.user_metadata.display_name.trim().slice(0, 30)
      : '';

    const sel = await client.from('profiles')
      .select('id,email,display_name')
      .eq('id', user.id)
      .maybeSingle();
    if (sel.error) throw sel.error;

    if (!sel.data) {
      const ins = await client.from('profiles')
        .insert({ id: user.id, email: user.email || '', display_name: meta })
        .select('id,email,display_name')
        .single();
      if (ins.error) throw ins.error;
      if (seq === refreshSeq) profile = ins.data;
      return;
    }

    let row = sel.data;
    const authEmail = (user.email || '').trim();

    // тримаємо profiles.email у синхроні з auth (пошук друзів іде за profiles.email)
    if (authEmail && String(row.email || '').toLowerCase() !== authEmail.toLowerCase()) {
      const updEmail = await client.from('profiles')
        .update({ email: authEmail })
        .eq('id', user.id)
        .select('id,email,display_name')
        .single();
      if (updEmail.error) throw updEmail.error;
      row = updEmail.data;
    }

    if (meta && !row.display_name) {
      const upd = await client.from('profiles')
        .update({ display_name: meta })
        .eq('id', user.id)
        .select('id,email,display_name')
        .single();
      if (upd.error) throw upd.error;
      row = upd.data;
    }

    if (seq === refreshSeq) profile = row;
  }

  async function loadAll(seq) {
    const myId = session.user.id;

    const [results, reqs, invs] = await Promise.all([
      client.from('game_results')
        .select('user_id,tools,rolls,players,finished_at')
        .order('finished_at', { ascending: false })
        .limit(300),
      client.from('friend_requests').select('id,sender_id,receiver_id,status'),
      client.from('game_invites').select('id,sender_id,receiver_id,game_type,status')
    ]);
    if (results.error) throw results.error;
    if (reqs.error) throw reqs.error;
    if (invs.error) throw invs.error;

    const ids = new Set();
    (reqs.data || []).forEach((r) => { ids.add(r.sender_id); ids.add(r.receiver_id); });
    (invs.data || []).forEach((r) => { ids.add(r.sender_id); ids.add(r.receiver_id); });

    const profMap = {};
    if (ids.size) {
      const pRes = await client.from('profiles')
        .select('id,email,display_name')
        .in('id', Array.from(ids));
      if (pRes.error) throw pRes.error;
      (pRes.data || []).forEach((p) => { profMap[p.id] = p; });
    }

    if (seq !== refreshSeq) return;

    const friendsMap = new Map();
    const requests = [];
    const invites = [];
    const sent = new Set();

    (reqs.data || []).forEach((r) => {
      const otherId = r.sender_id === myId ? r.receiver_id : r.sender_id;
      if (r.status === 'accepted') {
        const p = profMap[otherId] || { id: otherId, email: '', display_name: 'Гравець' };
        friendsMap.set(otherId, p);
      } else if (r.status === 'pending' && r.receiver_id === myId) {
        requests.push({
          id: r.id,
          from: profMap[r.sender_id] || { id: r.sender_id, email: '', display_name: 'Гравець' }
        });
      }
    });

    (invs.data || []).forEach((r) => {
      if (r.status !== 'pending') return;
      if (r.receiver_id === myId) {
        invites.push({
          id: r.id,
          from: profMap[r.sender_id] || { id: r.sender_id, email: '', display_name: 'Гравець' },
          gameType: r.game_type || 'Гра'
        });
      } else if (r.sender_id === myId) {
        sent.add(r.receiver_id);
      }
    });

    friends = Array.from(friendsMap.values())
      .sort((a, b) => String(a.display_name || '').localeCompare(String(b.display_name || ''), 'uk'));
    requestsIn = requests;
    invitesIn = invites;
    sentPending = sent;

    const all = results.data || [];
    myResults = all.filter((r) => r.user_id === myId);
    friendResults = all.filter((r) => r.user_id !== myId);
  }

  function clearData() {
    friends = [];
    requestsIn = [];
    invitesIn = [];
    sentPending = new Set();
    myResults = [];
    friendResults = [];
  }

  // ---------- рендер ----------

  function render() {
    if (!el.sbAuthCard) return;

    if (!client) {
      el.sbOfflineCard.hidden = false;
      el.sbAuthCard.hidden = true;
      el.sbProfileCard.hidden = true;
      el.sbFriendsHint.hidden = false;
      el.sbFriendsCard.hidden = true;
      el.sbFriendsHintText.textContent = 'Онлайн-функції зараз недоступні. Локальна гра працює без них.';
      el.sbToAccountBtn.hidden = true;
      return;
    }

    const authed = !!session;
    el.sbOfflineCard.hidden = true;
    el.sbAuthCard.hidden = authed;
    el.sbProfileCard.hidden = !authed;
    el.sbFriendsCard.hidden = !authed;
    el.sbFriendsHint.hidden = authed;
    el.sbToAccountBtn.hidden = false;

    if (!authed) {
      el.sbFriendsHintText.textContent = 'Увійдіть в акаунт, щоб додавати друзів і запрошувати їх на гру.';
      if (redirectError) setStatus(el.sbAuthError, redirectError, true);
      return;
    }

    if (pendingWelcome) {
      pendingWelcome = false;
      setStatus(el.sbProfileStatus, 'Вхід успішний ✓', false);
      const nav = document.getElementById('navAccount');
      if (nav && !pendingFriendEmail) setTimeout(() => nav.click(), 0);
    }

    renderProfile();
    renderStats();
    renderRecent();
    renderRequests();
    renderInvites();
    renderFriends();
    updateLockUi();
  }

  function renderProfile() {
    const name = (profile && profile.display_name) || 'Гравець';
    const email = (profile && profile.email) || (session && session.user ? session.user.email : '');
    el.sbProfileName.textContent = name;
    el.sbProfileEmail.textContent = email;
    if (document.activeElement !== el.sbNameEdit) el.sbNameEdit.value = name;
    if (el.sbEmailEdit && document.activeElement !== el.sbEmailEdit) el.sbEmailEdit.value = email;
  }

  function renderStats() {
    const dice = myResults.filter((r) => (r.tools || []).indexOf('dice') !== -1).length;
    const score = myResults.filter((r) => (r.tools || []).indexOf('score') !== -1).length;
    const rolls = myResults.reduce((sum, r) => sum + (Number(r.rolls) || 0), 0);
    el.sbStatTotal.textContent = String(myResults.length);
    el.sbStatDice.textContent = String(dice);
    el.sbStatScore.textContent = String(score);
    el.sbStatRolls.textContent = String(rolls);
  }

  function renderRecent() {
    const list = el.sbRecentList;
    list.innerHTML = '';
    if (!myResults.length) {
      list.appendChild(emptyRow('Ігор ще не було — зіграйте партію і закрийте її.'));
      return;
    }
    myResults.slice(0, 8).forEach((r) => {
      const tools = (r.tools || []).map((t) => TOOL_LABELS[t] || t).join(' + ') || 'Гра';
      const when = formatDate(r.finished_at);
      const names = Array.isArray(r.players)
        ? r.players.map((p) => (p && p.name) || '').filter(Boolean).join(', ')
        : '';
      const { row } = makeRow(tools, [when, names].filter(Boolean).join(' · '));
      const total = Array.isArray(r.players)
        ? r.players.reduce((s, p) => s + (Number(p && p.total) || 0), 0)
        : 0;
      const badge = document.createElement('div');
      badge.className = 'sb-item-badge';
      badge.textContent = String(total);
      row.appendChild(badge);
      list.appendChild(row);
    });
  }

  function renderRequests() {
    const list = el.sbRequestsList;
    list.innerHTML = '';
    el.sbRequestsBlock.hidden = requestsIn.length === 0;
    requestsIn.forEach((req) => {
      const { row, actions } = makeRow(req.from.display_name || 'Гравець', req.from.email || '');
      actions.appendChild(makeBtn('Прийняти', true, () => respondRequest(req.id, true)));
      actions.appendChild(makeBtn('Відхилити', false, () => respondRequest(req.id, false)));
      list.appendChild(row);
    });
  }

  function renderInvites() {
    const list = el.sbInvitesList;
    list.innerHTML = '';
    el.sbInvitesBlock.hidden = invitesIn.length === 0;
    invitesIn.forEach((inv) => {
      const { row, actions } = makeRow(inv.from.display_name || 'Гравець', `Просять зіграти: ${inv.gameType}`);
      actions.appendChild(makeBtn('Прийняти', true, () => respondInvite(inv.id, true)));
      actions.appendChild(makeBtn('Відхилити', false, () => respondInvite(inv.id, false)));
      list.appendChild(row);
    });
  }

  function renderFriends() {
    const list = el.sbFriendsList;
    list.innerHTML = '';
    if (!friends.length) {
      list.appendChild(emptyRow('Поки що немає друзів. Додайте за email вище.'));
      return;
    }
    friends.forEach((f) => {
      const games = friendResults.filter((r) => r.user_id === f.id).length;
      const sub = [f.email, games ? `ігор: ${games}` : ''].filter(Boolean).join(' · ');
      const { row, actions } = makeRow(f.display_name || 'Гравець', sub);
      if (sentPending.has(f.id)) {
        actions.appendChild(makeBtn('Запит надіслано', false, null, true));
      } else {
        actions.appendChild(makeBtn('Поіграти', true, () => sendInvite(f.id)));
      }
      list.appendChild(row);
    });
  }

  function makeRow(name, sub) {
    const row = document.createElement('div');
    row.className = 'sb-item';

    const main = document.createElement('div');
    main.className = 'sb-item-main';

    const nameEl = document.createElement('div');
    nameEl.className = 'sb-item-name';
    nameEl.textContent = name;

    const subEl = document.createElement('div');
    subEl.className = 'sb-item-sub';
    subEl.textContent = sub;

    main.appendChild(nameEl);
    main.appendChild(subEl);

    const actions = document.createElement('div');
    actions.className = 'sb-item-actions';

    row.appendChild(main);
    row.appendChild(actions);
    return { row, actions };
  }

  function makeBtn(text, primary, onClick, disabled) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn' + (primary ? ' sb-primary' : '');
    btn.textContent = text;
    if (disabled) btn.disabled = true;
    if (onClick) btn.addEventListener('click', onClick);
    return btn;
  }

  function emptyRow(text) {
    const div = document.createElement('div');
    div.className = 'sb-empty';
    div.textContent = text;
    return div;
  }

  // ---------- акаунт ----------

  function bindAuth() {
    el.sbTabCode.addEventListener('click', () => setAuthMode('code'));
    el.sbTabLogin.addEventListener('click', () => setAuthMode('login'));
    el.sbTabRegister.addEventListener('click', () => setAuthMode('register'));
    el.sbAuthForm.addEventListener('submit', submitAuth);
    el.sbResendBtn.addEventListener('click', sendOtp);
    el.sbEmail.addEventListener('input', () => {
      // змінили email після надсилання коду → почати спочатку
      if (authMode === 'code' && otpSent) resetOtpUi();
      if (redirectError) {
        redirectError = '';
        setStatus(el.sbAuthError, '', false);
      }
    });
    el.sbSaveNameBtn.addEventListener('click', saveName);
    el.sbSavePasswordBtn.addEventListener('click', savePassword);
    el.sbSignOutBtn.addEventListener('click', () => {
      closeSheet(el.accountSettingsScreen);
      client.auth.signOut().catch(() => {});
    });
  }

  function bindAccountUi() {
    if (el.sbSettingsBtn) el.sbSettingsBtn.addEventListener('click', openConfirmSheet);
    if (el.closeAccountSettingsBtn) el.closeAccountSettingsBtn.addEventListener('click', () => closeSheet(el.accountSettingsScreen));
    if (el.sbSaveEmailBtn) el.sbSaveEmailBtn.addEventListener('click', saveEmail);
    if (el.sbShareProfileBtn) el.sbShareProfileBtn.addEventListener('click', () => shareProfile(el.sbShareStatus));
    if (el.sbShowQrBtn) el.sbShowQrBtn.addEventListener('click', openFriendQr);
    if (el.closeFriendQrBtn) el.closeFriendQrBtn.addEventListener('click', () => closeSheet(el.sbFriendQrScreen));
    if (el.sbCopyInviteBtn) el.sbCopyInviteBtn.addEventListener('click', copyInviteLink);
    if (el.sbShareInviteBtn) el.sbShareInviteBtn.addEventListener('click', () => shareProfile(el.sbInviteStatus));
    if (el.sbEnableLockBtn) el.sbEnableLockBtn.addEventListener('click', enableSettingsLock);
    if (el.sbDisableLockBtn) el.sbDisableLockBtn.addEventListener('click', disableSettingsLock);

    if (el.closeConfirmBtn) el.closeConfirmBtn.addEventListener('click', () => closeSheet(el.sbConfirmScreen));
    if (el.sbConfirmBioBtn) el.sbConfirmBioBtn.addEventListener('click', confirmWithBiometrics);
    if (el.sbConfirmPasswordBtn) el.sbConfirmPasswordBtn.addEventListener('click', confirmWithPassword);
    if (el.sbConfirmPassword) el.sbConfirmPassword.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); confirmWithPassword(); }
    });
    if (el.sbConfirmSendCodeBtn) el.sbConfirmSendCodeBtn.addEventListener('click', sendConfirmCode);
    if (el.sbConfirmVerifyBtn) el.sbConfirmVerifyBtn.addEventListener('click', verifyConfirmCode);
    if (el.sbConfirmCode) el.sbConfirmCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); verifyConfirmCode(); }
    });
    if (el.sbSetupPasswordBtn) el.sbSetupPasswordBtn.addEventListener('click', setupAccessPassword);
    if (el.sbSetupPassword2) el.sbSetupPassword2.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); setupAccessPassword(); }
    });
    if (el.sbSetupHaveBtn) el.sbSetupHaveBtn.addEventListener('click', () => {
      if (!session) return;
      setupExisting = true;
      setStatus(el.sbSetupStatus, '', false);
      refreshConfirmUi();
      if (el.sbConfirmPassword) el.sbConfirmPassword.focus();
    });
    if (el.sbConfirmSignOutBtn) el.sbConfirmSignOutBtn.addEventListener('click', signOutFromConfirm);
  }

  function openSheet(node) {
    if (!node) return;
    const api = window.BGameTUi;
    if (api && typeof api.openOverlay === 'function') api.openOverlay(node);
    else { node.hidden = false; document.body.style.overflow = 'hidden'; }
  }

  function closeSheet(node) {
    if (!node) return;
    const api = window.BGameTUi;
    if (api && typeof api.closeOverlay === 'function') api.closeOverlay(node);
    else { node.hidden = true; document.body.style.overflow = ''; }
  }

  function openAccountSettings() {
    if (!session) return;
    if (el.sbNameEdit) el.sbNameEdit.value = (profile && profile.display_name) || '';
    if (el.sbEmailEdit) el.sbEmailEdit.value = (profile && profile.email) || (session.user && session.user.email) || '';
    setStatus(el.sbSettingsStatus, '', false);
    setStatus(el.sbEmailStatus, '', false);
    setStatus(el.sbPasswordStatus, '', false);
    setStatus(el.sbLockSettingsStatus, '', false);
    updateLockUi();
    openSheet(el.accountSettingsScreen);
  }

  // ---------- захист налаштувань (WebAuthn: Face ID / відпечаток / код пристрою) ----------

  function detectPlatformAuth() {
    try {
      if (!window.PublicKeyCredential || !navigator.credentials ||
          typeof navigator.credentials.create !== 'function' ||
          typeof navigator.credentials.get !== 'function') {
        return Promise.resolve(false);
      }
      if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
        return Promise.resolve(false);
      }
      return window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then((ok) => !!ok)
        .catch(() => false);
    } catch (err) {
      return Promise.resolve(false);
    }
  }

  function readSettingsLock() {
    try {
      const raw = localStorage.getItem(SETTINGS_LOCK_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj.userId !== 'string' || typeof obj.credId !== 'string') return null;
      return obj;
    } catch (err) {
      return null;
    }
  }

  function writeSettingsLock(obj) {
    try {
      localStorage.setItem(SETTINGS_LOCK_KEY, JSON.stringify(obj));
    } catch (err) {
      // сховище недоступне — захист просто не збережеться
    }
  }

  function clearSettingsLock() {
    try {
      localStorage.removeItem(SETTINGS_LOCK_KEY);
    } catch (err) {
      // не критично
    }
  }

  // Одноразове налаштування доступу на рівні акаунта (як у банку).
  function readAccessSetupLocal() {
    try {
      const raw = localStorage.getItem(ACCESS_SETUP_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj.userId !== 'string') return null;
      return obj;
    } catch (err) {
      return null;
    }
  }

  function markAccessConfiguredLocal() {
    if (!session) return;
    try {
      localStorage.setItem(ACCESS_SETUP_KEY, JSON.stringify({
        userId: session.user.id,
        at: Date.now()
      }));
    } catch (err) {
      // не критично
    }
  }

  function isAccessConfigured() {
    if (!session) return false;
    const meta = session.user && session.user.user_metadata;
    if (meta && meta.access_setup === true) return true;
    const local = readAccessSetupLocal();
    if (local && local.userId === session.user.id) return true;
    const lock = readSettingsLock();
    return !!(lock && lock.userId === session.user.id);
  }

  function markAccessConfigured(syncRemote) {
    markAccessConfiguredLocal();
    if (syncRemote !== false && client) {
      client.auth.updateUser({ data: { access_setup: true } }).catch(() => {});
    }
  }

  function storeSettingsUnlockFlag() {
    try {
      localStorage.setItem(SETTINGS_UNLOCK_KEY, JSON.stringify({ at: Date.now() }));
    } catch (err) {
      // не критично
    }
  }

  function consumeSettingsUnlockFlag() {
    try {
      const raw = localStorage.getItem(SETTINGS_UNLOCK_KEY);
      if (!raw) return false;
      localStorage.removeItem(SETTINGS_UNLOCK_KEY);
      const obj = JSON.parse(raw);
      return !!obj && Date.now() - Number(obj.at) < 15 * 60 * 1000;
    } catch (err) {
      return false;
    }
  }

  function clearSettingsUnlockFlag() {
    try {
      localStorage.removeItem(SETTINGS_UNLOCK_KEY);
    } catch (err) {
      // не критично
    }
  }

  function bufToB64url(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlToBuf(str) {
    const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function randomChallenge() {
    return crypto.getRandomValues(new Uint8Array(32));
  }

  function currentLockUser() {
    const user = session && session.user;
    if (!user || !user.id) return null;
    return {
      id: user.id,
      email: user.email || '',
      name: (profile && profile.display_name) || user.email || 'Гравець'
    };
  }

  async function registerSettingsLock() {
    const user = currentLockUser();
    if (!user) throw new Error('Спочатку увійдіть в акаунт.');
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: randomChallenge(),
        rp: { name: 'BGameT', id: window.location.hostname },
        user: {
          id: new TextEncoder().encode(user.id),
          name: user.email || user.id,
          displayName: user.name
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000,
        attestation: 'none'
      }
    });
    if (!cred || !cred.rawId) throw new Error('Не вдалося створити захист.');
    const lock = {
      userId: user.id,
      credId: bufToB64url(cred.rawId),
      createdAt: Date.now()
    };
    writeSettingsLock(lock);
    return lock;
  }

  async function verifySettingsLock(lock) {
    const result = await navigator.credentials.get({
      publicKey: {
        challenge: randomChallenge(),
        rpId: window.location.hostname,
        allowCredentials: [{ type: 'public-key', id: b64urlToBuf(lock.credId) }],
        userVerification: 'required',
        timeout: 60000
      }
    });
    if (!result) throw new Error('Підтвердження не отримано.');
    return true;
  }

  function lockErrorMessage(err) {
    const name = err && err.name;
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return 'Біометрія не спрацювала: підтвердження скасовано, немає блокування екрана або минув час. Скористайтеся паролем чи кодом з email.';
    }
    if (name === 'NotSupportedError' || name === 'SecurityError') {
      return 'Цей браузер не може використати біометрію. Скористайтеся паролем або кодом з email.';
    }
    return errMessage(err);
  }

  // ---------- підтвердження особи перед налаштуваннями ----------

  function openConfirmSheet() {
    if (!session) return;
    setupExisting = false;
    setStatus(el.sbConfirmBioStatus, '', false);
    setStatus(el.sbConfirmPasswordStatus, '', false);
    setStatus(el.sbConfirmCodeStatus, '', false);
    setStatus(el.sbSetupStatus, '', false);
    if (el.sbConfirmPassword) el.sbConfirmPassword.value = '';
    if (el.sbConfirmCode) el.sbConfirmCode.value = '';
    if (el.sbSetupPassword) el.sbSetupPassword.value = '';
    if (el.sbSetupPassword2) el.sbSetupPassword2.value = '';
    refreshConfirmUi();
    openSheet(el.sbConfirmScreen);
  }

  function refreshConfirmUi() {
    const supported = platformAuthAvailable !== false;
    const lock = readSettingsLock();
    const mine = !!(lock && session && lock.userId === session.user.id);
    const configured = isAccessConfigured();
    const setupMode = !configured;
    const showMethods = configured || setupExisting;

    if (el.sbConfirmTitle) {
      el.sbConfirmTitle.textContent = showMethods ? 'Підтвердіть особу' : 'Налаштуйте доступ';
    }
    if (el.sbConfirmIntro) {
      el.sbConfirmIntro.textContent = showMethods
        ? 'Щоб відкрити налаштування акаунта, підтвердьте, що це ви. Оберіть будь-який спосіб входу.'
        : 'Як у банку: один раз створіть пароль доступу. Поки його немає, налаштування акаунта закриті.';
    }
    if (el.sbConfirmSetupBlock) el.sbConfirmSetupBlock.hidden = !setupMode;
    if (el.sbConfirmMethodsBlock) el.sbConfirmMethodsBlock.hidden = !showMethods;
    if (el.sbConfirmCodeBlock) el.sbConfirmCodeBlock.hidden = setupExisting;
    if (el.sbConfirmBioBlock) el.sbConfirmBioBlock.hidden = !supported;
    if (el.sbConfirmBioBtn) {
      el.sbConfirmBioBtn.textContent = mine ? 'Підтвердити біометрією' : 'Увімкнути біометрію та підтвердити';
      el.sbConfirmBioBtn.disabled = settingsLockBusy;
    }
    if (el.sbSetupPasswordBtn) el.sbSetupPasswordBtn.disabled = confirmBusy;
    if (el.sbSetupHaveBtn) el.sbSetupHaveBtn.disabled = confirmBusy;
    if (el.sbConfirmPasswordBtn) el.sbConfirmPasswordBtn.disabled = confirmBusy;
    if (el.sbConfirmSendCodeBtn) el.sbConfirmSendCodeBtn.disabled = confirmBusy;
    if (el.sbConfirmVerifyBtn) el.sbConfirmVerifyBtn.disabled = confirmBusy;
    if (el.sbConfirmSignOutBtn) el.sbConfirmSignOutBtn.disabled = confirmBusy || settingsLockBusy;
  }

  function unlockSettings(syncRemote) {
    clearSettingsUnlockFlag();
    pendingSettingsUnlock = false;
    markAccessConfigured(syncRemote);
    closeSheet(el.sbConfirmScreen);
    openAccountSettings();
    setStatus(el.sbProfileStatus, 'Особу підтверджено ✓', false);
  }

  function signOutFromConfirm() {
    clearSettingsUnlockFlag();
    closeSheet(el.sbConfirmScreen);
    closeSheet(el.accountSettingsScreen);
    client.auth.signOut().catch(() => {});
  }

  async function confirmWithBiometrics() {
    if (!session || settingsLockBusy) return;
    const lock = readSettingsLock();
    const mine = !!(lock && lock.userId === session.user.id);
    settingsLockBusy = true;
    refreshConfirmUi();
    setStatus(el.sbConfirmBioStatus, 'Очікую підтвердження…', false);
    try {
      if (mine) await verifySettingsLock(lock);
      else await registerSettingsLock();
      setStatus(el.sbConfirmBioStatus, '', false);
      unlockSettings();
    } catch (err) {
      setStatus(el.sbConfirmBioStatus, lockErrorMessage(err), true);
    } finally {
      settingsLockBusy = false;
      refreshConfirmUi();
      updateLockUi();
    }
  }

  async function confirmWithPassword() {
    if (!session || confirmBusy) return;
    const password = el.sbConfirmPassword.value;
    if (!password) return setStatus(el.sbConfirmPasswordStatus, 'Введіть пароль', true);
    const email = (session.user.email || '').trim();
    if (!email) return setStatus(el.sbConfirmPasswordStatus, 'У профілі немає email', true);

    confirmBusy = true;
    refreshConfirmUi();
    setStatus(el.sbConfirmPasswordStatus, 'Перевіряю…', false);
    try {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw new Error(mapAuthError(error.message));
      setStatus(el.sbConfirmPasswordStatus, '', false);
      unlockSettings();
    } catch (err) {
      setStatus(el.sbConfirmPasswordStatus, errMessage(err), true);
    } finally {
      confirmBusy = false;
      refreshConfirmUi();
    }
  }

  async function setupAccessPassword() {
    if (!session || confirmBusy) return;
    const p1 = el.sbSetupPassword ? el.sbSetupPassword.value : '';
    const p2 = el.sbSetupPassword2 ? el.sbSetupPassword2.value : '';
    if (!p1 || p1.length < 6) {
      return setStatus(el.sbSetupStatus, 'Пароль має містити щонайменше 6 символів', true);
    }
    if (p1 !== p2) {
      return setStatus(el.sbSetupStatus, 'Паролі не збігаються', true);
    }

    confirmBusy = true;
    refreshConfirmUi();
    setStatus(el.sbSetupStatus, 'Створюю пароль доступу…', false);
    try {
      const { error } = await client.auth.updateUser({
        password: p1,
        data: { access_setup: true }
      });
      if (error) throw new Error(mapAuthError(error.message));
      if (el.sbSetupPassword) el.sbSetupPassword.value = '';
      if (el.sbSetupPassword2) el.sbSetupPassword2.value = '';
      markAccessConfiguredLocal();
      setStatus(el.sbSetupStatus, '', false);
      unlockSettings(false);
    } catch (err) {
      setStatus(el.sbSetupStatus, errMessage(err), true);
    } finally {
      confirmBusy = false;
      refreshConfirmUi();
    }
  }

  async function sendConfirmCode() {
    if (!session || confirmBusy) return;
    const email = (session.user.email || '').trim();
    if (!email) return setStatus(el.sbConfirmCodeStatus, 'У профілі немає email', true);

    confirmBusy = true;
    refreshConfirmUi();
    setStatus(el.sbConfirmCodeStatus, 'Надсилаю код…', false);
    try {
      const { error } = await client.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false }
      });
      if (error) throw new Error(mapAuthError(error.message));
      storeSettingsUnlockFlag();
      setStatus(el.sbConfirmCodeStatus,
        `Лист надіслано на ${email}. Введіть 6 цифр або відкрийте посилання з листа.`, false);
    } catch (err) {
      setStatus(el.sbConfirmCodeStatus, errMessage(err), true);
    } finally {
      confirmBusy = false;
      refreshConfirmUi();
    }
  }

  async function verifyConfirmCode() {
    if (!session || confirmBusy) return;
    const email = (session.user.email || '').trim();
    if (!email) return setStatus(el.sbConfirmCodeStatus, 'У профілі немає email', true);
    const token = el.sbConfirmCode.value.replace(/\D/g, '').slice(0, 6);
    if (token.length !== 6) {
      return setStatus(el.sbConfirmCodeStatus, 'Введіть 6-значний код з листа', true);
    }

    confirmBusy = true;
    refreshConfirmUi();
    setStatus(el.sbConfirmCodeStatus, 'Перевіряю код…', false);
    try {
      const { error } = await client.auth.verifyOtp({ email, token, type: 'email' });
      if (error) throw new Error(mapAuthError(error.message));
      setStatus(el.sbConfirmCodeStatus, '', false);
      unlockSettings();
    } catch (err) {
      setStatus(el.sbConfirmCodeStatus, errMessage(err), true);
    } finally {
      confirmBusy = false;
      refreshConfirmUi();
    }
  }

  async function enableSettingsLock() {
    if (!session || settingsLockBusy) return;
    if (platformAuthAvailable === false) {
      return setStatus(el.sbLockSettingsStatus, 'Цей пристрій не підтримує біометричне підтвердження.', true);
    }
    settingsLockBusy = true;
    updateLockUi();
    setStatus(el.sbLockSettingsStatus, 'Створюю біометричний захист…', false);
    try {
      await registerSettingsLock();
      setStatus(el.sbLockSettingsStatus, 'Біометрію увімкнено ✓', false);
    } catch (err) {
      setStatus(el.sbLockSettingsStatus, 'Не вдалося: ' + lockErrorMessage(err), true);
    } finally {
      settingsLockBusy = false;
      updateLockUi();
    }
  }

  function disableSettingsLock() {
    clearSettingsLock();
    setStatus(el.sbLockSettingsStatus, 'Біометрію вимкнено. Можна підтверджувати паролем або кодом з email.', false);
    updateLockUi();
  }

  function updateLockUi() {
    if (!el.sbLockHint) return;
    const supported = platformAuthAvailable !== false;
    const lock = readSettingsLock();
    const mine = !!(lock && session && lock.userId === session.user.id);

    el.sbLockHint.textContent = supported
      ? 'Підтвердження працює для будь-якого способу входу: пароль, код з email або біометрія пристрою (можна ввімкнути нижче).'
      : 'Підтвердження працює через пароль або код з email. Біометрія на цьому пристрої недоступна.';

    if (el.sbEnableLockBtn) {
      el.sbEnableLockBtn.hidden = mine || !supported;
      el.sbEnableLockBtn.disabled = settingsLockBusy;
    }
    if (el.sbDisableLockBtn) {
      el.sbDisableLockBtn.hidden = !mine;
      el.sbDisableLockBtn.disabled = settingsLockBusy;
    }
    if (el.sbConfirmBioBlock) el.sbConfirmBioBlock.hidden = !supported;
    if (el.sbConfirmBioBtn) {
      el.sbConfirmBioBtn.textContent = mine ? 'Підтвердити біометрією' : 'Увімкнути біометрію та підтвердити';
      el.sbConfirmBioBtn.disabled = settingsLockBusy;
    }
  }

  function resetOtpUi() {
    otpSent = false;
    el.sbOtp.value = '';
    el.sbOtpField.hidden = true;
    el.sbResendBtn.hidden = true;
    el.sbAuthSubmit.textContent = 'Надіслати лист';
    setStatus(el.sbOtpStatus, '', false);
  }

  function setAuthMode(mode) {
    authMode = mode;
    const isCode = mode === 'code';
    const isLogin = mode === 'login';
    const isRegister = mode === 'register';
    redirectError = '';
    el.sbTabCode.classList.toggle('active', isCode);
    el.sbTabLogin.classList.toggle('active', isLogin);
    el.sbTabRegister.classList.toggle('active', isRegister);
    el.sbPasswordField.hidden = isCode;
    el.sbNameField.hidden = !isRegister;
    resetOtpUi();
    el.sbPassword.setAttribute('autocomplete', isLogin ? 'current-password' : 'new-password');
    if (!isCode) {
      el.sbAuthSubmit.textContent = isLogin ? 'Увійти' : 'Створити акаунт';
    }
    setStatus(el.sbAuthError, '', false);
  }

  async function submitAuth(e) {
    e.preventDefault();
    if (authBusy) return;
    const email = el.sbEmail.value.trim();
    if (!email) return setStatus(el.sbAuthError, 'Введіть email', true);
    if (email.indexOf('@') === -1) return setStatus(el.sbAuthError, 'Введіть коректний email', true);

    if (authMode === 'code') {
      if (!otpSent) {
        await sendOtp();
      } else {
        await verifyOtpCode();
      }
      return;
    }

    const password = el.sbPassword.value;
    if (password.length < 6) return setStatus(el.sbAuthError, 'Пароль має бути щонайменше 6 символів', true);

    authBusy = true;
    el.sbAuthSubmit.disabled = true;
    setStatus(el.sbAuthError, '', false);
    try {
      if (authMode === 'login') {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw new Error(mapAuthError(error.message));
      } else {
        const name = el.sbName.value.trim().slice(0, 30);
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: { data: { display_name: name } }
        });
        if (error) throw new Error(mapAuthError(error.message));
        if (!data.session) {
          throw new Error('Акаунт створено. Залишилось підтвердити email — відкрийте лист і натисніть посилання.');
        }
        el.sbName.value = '';
      }
      el.sbPassword.value = '';
    } catch (err) {
      setStatus(el.sbAuthError, errMessage(err), true);
    } finally {
      authBusy = false;
      el.sbAuthSubmit.disabled = false;
    }
  }

  async function sendOtp() {
    if (authBusy || !client) return;
    const email = el.sbEmail.value.trim();
    if (!email) return setStatus(el.sbAuthError, 'Введіть email', true);
    if (email.indexOf('@') === -1) return setStatus(el.sbAuthError, 'Введіть коректний email', true);

    authBusy = true;
    el.sbAuthSubmit.disabled = true;
    el.sbResendBtn.disabled = true;
    setStatus(el.sbAuthError, '', false);
    setStatus(el.sbOtpStatus, 'Надсилаю код…', false);
    try {
      const { error } = await client.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          // Куди повертатися після натискання «Sign in» у листі —
          // каталог додатку (не корінь сайту).
          emailRedirectTo: new URL('.', window.location.href).href
        }
      });
      if (error) throw new Error(mapAuthError(error.message));
      otpSent = true;
      el.sbOtpField.hidden = false;
      el.sbResendBtn.hidden = false;
      el.sbAuthSubmit.textContent = 'Увійти';
      setStatus(el.sbOtpStatus,
        `Лист надіслано на ${email}. Натисніть у листі посилання для входу — ви повернетеся у BGameT. Або введіть 6-значний код, якщо він є в листі.`, false);
      el.sbOtp.focus({ preventScroll: true });
    } catch (err) {
      setStatus(el.sbOtpStatus, '', false);
      setStatus(el.sbAuthError, errMessage(err), true);
    } finally {
      authBusy = false;
      el.sbAuthSubmit.disabled = false;
      el.sbResendBtn.disabled = false;
    }
  }

  async function verifyOtpCode() {
    if (authBusy || !client) return;
    const email = el.sbEmail.value.trim();
    const token = el.sbOtp.value.replace(/\D/g, '');
    if (token.length !== 6) {
      setStatus(el.sbAuthError,
        'Відкрийте лист і натисніть посилання для входу — ви ввійдете автоматично. Або введіть 6-значний код, якщо він є в листі.', true);
      return;
    }

    authBusy = true;
    el.sbAuthSubmit.disabled = true;
    el.sbResendBtn.disabled = true;
    setStatus(el.sbAuthError, '', false);
    try {
      const { error } = await client.auth.verifyOtp({ email, token, type: 'email' });
      if (error) throw new Error(mapAuthError(error.message));
      el.sbOtp.value = '';
      // сесія отримана → onAuthStateChange перемалює екран
    } catch (err) {
      setStatus(el.sbAuthError, errMessage(err), true);
    } finally {
      authBusy = false;
      el.sbAuthSubmit.disabled = false;
      el.sbResendBtn.disabled = false;
    }
  }

  async function saveName() {
    if (!session || dataBusy) return;
    const name = el.sbNameEdit.value.trim().slice(0, 30);
    if (!name) return setStatus(el.sbSettingsStatus, 'Ім’я не може бути порожнім', true);
    dataBusy = true;
    setStatus(el.sbSettingsStatus, 'Зберігаю…', false);
    try {
      const res = await client.from('profiles')
        .update({ display_name: name })
        .eq('id', session.user.id)
        .select('id,email,display_name')
        .single();
      if (res.error) throw res.error;
      profile = res.data;
      renderProfile();
      setStatus(el.sbSettingsStatus, 'Збережено ✓', false);
    } catch (err) {
      setStatus(el.sbSettingsStatus, errMessage(err), true);
    } finally {
      dataBusy = false;
    }
  }

  async function savePassword() {
    if (!session || dataBusy) return;
    const password = el.sbNewPassword.value;
    if (password.length < 6) {
      return setStatus(el.sbPasswordStatus, 'Пароль має бути щонайменше 6 символів', true);
    }
    dataBusy = true;
    el.sbSavePasswordBtn.disabled = true;
    setStatus(el.sbPasswordStatus, 'Зберігаю…', false);
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw new Error(mapAuthError(error.message));
      el.sbNewPassword.value = '';
      setStatus(el.sbPasswordStatus, 'Пароль збережено ✓ Тепер можна входити через «З паролем».', false);
    } catch (err) {
      setStatus(el.sbPasswordStatus, errMessage(err), true);
    } finally {
      dataBusy = false;
      el.sbSavePasswordBtn.disabled = false;
    }
  }

  async function saveEmail() {
    if (!session || dataBusy) return;
    const email = el.sbEmailEdit.value.trim().toLowerCase();
    if (!email || email.indexOf('@') === -1) {
      return setStatus(el.sbEmailStatus, 'Введіть коректний email', true);
    }
    if (email === String(session.user.email || '').toLowerCase()) {
      return setStatus(el.sbEmailStatus, 'Це вже ваш email', false);
    }
    dataBusy = true;
    el.sbSaveEmailBtn.disabled = true;
    setStatus(el.sbEmailStatus, 'Зберігаю…', false);
    try {
      const { data, error } = await client.auth.updateUser({ email });
      if (error) throw new Error(mapAuthError(error.message));
      const user = data && data.user;
      if (user && user.new_email) {
        setStatus(el.sbEmailStatus,
          `На ${user.new_email} надіслано лист для підтвердження. Email зміниться після підтвердження.`, false);
      } else {
        const upd = await client.from('profiles')
          .update({ email })
          .eq('id', session.user.id)
          .select('id,email,display_name')
          .single();
        if (upd.error) throw upd.error;
        profile = upd.data;
        renderProfile();
        setStatus(el.sbEmailStatus, 'Email оновлено ✓', false);
      }
    } catch (err) {
      setStatus(el.sbEmailStatus, errMessage(err), true);
    } finally {
      dataBusy = false;
      el.sbSaveEmailBtn.disabled = false;
    }
  }

  // ---------- запрошення друга (посилання / QR) ----------

  function inviteEmail() {
    return ((profile && profile.email) || (session && session.user && session.user.email) || '').trim();
  }

  function buildInviteUrl() {
    const base = new URL('.', window.location.href);
    base.hash = '';
    base.search = '';
    const email = inviteEmail();
    if (email) base.searchParams.set('friend', email);
    const name = ((profile && profile.display_name) || '').trim();
    if (name) base.searchParams.set('from', name.slice(0, 40));
    return base.href;
  }

  async function shareProfile(statusNode) {
    const node = statusNode || el.sbShareStatus;
    const email = inviteEmail();
    if (!email) return setStatus(node, 'Спочатку увійдіть в акаунт.', true);
    const url = buildInviteUrl();
    const name = ((profile && profile.display_name) || '').trim();
    const text = `${name || 'Друг'} запрошує тебе в BGameT — додай у друзі:`;

    if (navigator.share) {
      try {
        await navigator.share({ title: 'BGameT', text, url });
        setStatus(node, 'Запрошення надіслано ✓', false);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const subject = encodeURIComponent('BGameT — запрошення в друзі');
    const body = encodeURIComponent(`${text}\n${url}`);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
    setStatus(node, 'Відкрито пошту для надсилання запрошення.', false);
  }

  async function copyInviteLink() {
    const url = (el.sbInviteUrl && el.sbInviteUrl.value) || buildInviteUrl();
    try {
      await navigator.clipboard.writeText(url);
      setStatus(el.sbInviteStatus, 'Посилання скопійовано ✓', false);
    } catch (err) {
      if (el.sbInviteUrl) {
        el.sbInviteUrl.focus();
        el.sbInviteUrl.select();
      }
      setStatus(el.sbInviteStatus, 'Виділи посилання і скопіюй вручну.', false);
    }
  }

  function openFriendQr() {
    if (!session) return;
    const url = buildInviteUrl();
    if (el.sbInviteUrl) el.sbInviteUrl.value = url;
    if (el.sbFriendQrCanvas && window.BGameTUi && typeof window.BGameTUi.drawQr === 'function') {
      window.BGameTUi.drawQr(el.sbFriendQrCanvas, url);
    }
    setStatus(el.sbInviteStatus, '', false);
    openSheet(el.sbFriendQrScreen);
  }

  function loadPendingFriendInvite() {
    try {
      const raw = localStorage.getItem(FRIEND_INVITE_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj.email !== 'string' || obj.email.indexOf('@') === -1) return;
      if (obj.at && Date.now() - Number(obj.at) > 7 * 24 * 60 * 60 * 1000) {
        localStorage.removeItem(FRIEND_INVITE_KEY);
        return;
      }
      pendingFriendEmail = obj.email.trim().toLowerCase();
      pendingFriendFrom = String(obj.from || '').slice(0, 40);
    } catch (err) {
      // пошкоджені дані — ігноруємо
    }
  }

  function savePendingFriendInvite() {
    try {
      if (pendingFriendEmail) {
        localStorage.setItem(FRIEND_INVITE_KEY, JSON.stringify({
          email: pendingFriendEmail,
          from: pendingFriendFrom,
          at: Date.now()
        }));
      } else {
        localStorage.removeItem(FRIEND_INVITE_KEY);
      }
    } catch (err) {
      // сховище недоступне — не критично
    }
  }

  function readFriendInvite() {
    try {
      const url = new URL(window.location.href);
      const friend = (url.searchParams.get('friend') || '').trim().toLowerCase();
      const from = (url.searchParams.get('from') || '').trim();
      if (!friend || friend.indexOf('@') === -1) return;
      pendingFriendEmail = friend;
      pendingFriendFrom = from.slice(0, 40);
      friendHintShown = false;
      savePendingFriendInvite();
      url.searchParams.delete('friend');
      url.searchParams.delete('from');
      const search = url.searchParams.toString();
      window.history.replaceState(null, '', url.pathname + (search ? '?' + search : '') + url.hash);
    } catch (err) {
      // некоректний URL — просто ігноруємо
    }
  }

  function applyFriendInvite() {
    if (!pendingFriendEmail) return;
    const email = pendingFriendEmail;
    const from = pendingFriendFrom;
    const navFriends = document.getElementById('navFriends');

    if (!session) {
      if (!friendHintShown && el.sbFriendsHintText) {
        friendHintShown = true;
        el.sbFriendsHintText.textContent =
          `Друг${from ? ' ' + from : ''} запрошує тебе (${email}). Увійдіть в акаунт, щоб додати його.`;
        if (navFriends) navFriends.click();
      }
      return;
    }

    pendingFriendEmail = '';
    pendingFriendFrom = '';
    savePendingFriendInvite();
    if (el.sbAddEmail) {
      el.sbAddEmail.value = email;
      if (typeof el.sbAddEmail.focus === 'function') el.sbAddEmail.focus({ preventScroll: true });
    }
    if (navFriends) navFriends.click();
    setStatus(el.sbAddStatus,
      `Запрошення${from ? ' від ' + from : ''}: ${email}. Натисни «Додати», щоб надіслати запит.`, false);
    if (window.BGameTUi && typeof window.BGameTUi.setScreen === 'function') window.BGameTUi.setScreen('friends');
  }

  // ---------- друзі ----------

  function bindFriends() {
    el.sbAddBtn.addEventListener('click', addFriend);
    el.sbAddEmail.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addFriend();
      }
    });
    el.sbToAccountBtn.addEventListener('click', () => {
      const nav = document.getElementById('navAccount');
      if (nav) nav.click();
    });
  }

  async function addFriend() {
    if (!client || !session || dataBusy) return;
    const email = el.sbAddEmail.value.trim().toLowerCase();
    if (!email || email.indexOf('@') === -1) {
      return setStatus(el.sbAddStatus, 'Введіть коректний email', true);
    }
    dataBusy = true;
    el.sbAddBtn.disabled = true;
    setStatus(el.sbAddStatus, 'Шукаю…', false);
    try {
      const myId = session.user.id;

      const pRes = await client.from('profiles')
        .select('id,email,display_name')
        .ilike('email', email)
        .maybeSingle();
      if (pRes.error) throw pRes.error;
      const target = pRes.data;
      if (!target) throw new Error('Немає такого користувача: він ще не заходив у BGameT.');
      if (target.id === myId) throw new Error('Це ваш власний email.');

      const rRes = await client.from('friend_requests')
        .select('id,sender_id,receiver_id,status')
        .or(`sender_id.eq.${myId},receiver_id.eq.${myId}`);
      if (rRes.error) throw rRes.error;

      const pair = (rRes.data || []).find((r) =>
        (r.sender_id === myId && r.receiver_id === target.id) ||
        (r.sender_id === target.id && r.receiver_id === myId));

      if (pair) {
        if (pair.status === 'accepted') throw new Error('Ви вже друзі.');
        if (pair.sender_id === myId) {
          const upd = await client.from('friend_requests')
            .update({ status: 'pending' })
            .eq('id', pair.id);
          if (upd.error) throw upd.error;
          el.sbAddEmail.value = '';
          setStatus(el.sbAddStatus, 'Запит надіслано ще раз ✓', false);
          await refreshAll();
          return;
        }
        if (pair.status === 'pending') {
          el.sbAddEmail.value = '';
          setStatus(el.sbAddStatus, 'Вам уже надіслали запит у друзі — перевірте список нижче.', false);
          await refreshAll();
          return;
        }
        // sender = інший, status = declined → видаляю і створюю свій запит
        const del = await client.from('friend_requests').delete().eq('id', pair.id);
        if (del.error) throw del.error;
      }

      const ins = await client.from('friend_requests').insert({ sender_id: myId, receiver_id: target.id });
      if (ins.error) throw ins.error;
      el.sbAddEmail.value = '';
      setStatus(el.sbAddStatus, 'Запит надіслано ✓', false);
      await refreshAll();
    } catch (err) {
      setStatus(el.sbAddStatus, errMessage(err), true);
    } finally {
      dataBusy = false;
      el.sbAddBtn.disabled = false;
    }
  }

  async function respondRequest(id, accept) {
    if (dataBusy) return;
    dataBusy = true;
    try {
      const res = await client.from('friend_requests')
        .update({ status: accept ? 'accepted' : 'declined' })
        .eq('id', id);
      if (res.error) throw res.error;
      await refreshAll();
      setStatus(el.sbAddStatus, accept ? 'Ви друзі ✓' : 'Запит відхилено', false);
    } catch (err) {
      setStatus(el.sbAddStatus, errMessage(err), true);
    } finally {
      dataBusy = false;
    }
  }

  async function sendInvite(friendId) {
    if (dataBusy) return;
    dataBusy = true;
    try {
      const res = await client.from('game_invites').insert({
        sender_id: session.user.id,
        receiver_id: friendId,
        game_type: inviteGameType()
      });
      if (res.error) throw res.error;
      await refreshAll();
      setStatus(el.sbAddStatus, 'Запрошення поіграти надіслано ✓', false);
    } catch (err) {
      setStatus(el.sbAddStatus, errMessage(err), true);
    } finally {
      dataBusy = false;
    }
  }

  async function respondInvite(id, accept) {
    if (dataBusy) return;
    dataBusy = true;
    try {
      const res = await client.from('game_invites')
        .update({ status: accept ? 'accepted' : 'declined' })
        .eq('id', id);
      if (res.error) throw res.error;
      await refreshAll();
      setStatus(el.sbAddStatus, accept ? 'Запрошення прийнято ✓' : 'Запрошення відхилено', false);
    } catch (err) {
      setStatus(el.sbAddStatus, errMessage(err), true);
    } finally {
      dataBusy = false;
    }
  }

  // ---------- статистика ----------

  async function gameEnded(summary) {
    if (!client || !session || !summary) return;
    try {
      const res = await client.from('game_results').insert({
        user_id: session.user.id,
        tools: summary.tools || [],
        rolls: summary.rolls || 0,
        players: summary.players || [],
        finished_at: summary.finishedAt || new Date().toISOString()
      });
      if (res.error) throw res.error;
      const seq = refreshSeq;
      await loadAll(seq);
      if (seq === refreshSeq) render();
    } catch (err) {
      // статистика не критична для локальної гри
    }
  }

  function inviteGameType() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const s = raw ? JSON.parse(raw) : null;
      const cfg = (s && s.gameConfig) || { dice: true, score: true };
      const names = [];
      if (cfg.dice) names.push(TOOL_LABELS.dice);
      if (cfg.score) names.push(TOOL_LABELS.score);
      return names.join(' + ') || 'Гра';
    } catch (err) {
      return 'Гра';
    }
  }

  // ---------- утиліти ----------

  function setStatus(node, text, isError) {
    if (!node) return;
    node.textContent = text || '';
    node.hidden = !text;
    node.classList.toggle('sb-error', !!isError);
  }

  function errMessage(err) {
    if (!err) return 'Сталася помилка. Спробуйте ще раз.';
    const raw = err.message ? String(err.message) : String(err);
    // Уже зрозуміле повідомлення українською не перекладаємо повторно.
    if (/[\u0400-\u04FF]/.test(raw)) return raw;
    try { console.warn('[BGameT]', raw); } catch (e) { /* ignore */ }
    return mapAuthError(raw);
  }

  function mapAuthError(msg) {
    const m = String(msg || '');
    if (m.indexOf('Invalid login credentials') !== -1) return 'Невірний email або пароль';
    if (m.indexOf('User already registered') !== -1 || m.indexOf('already been registered') !== -1) return 'Користувач із таким email уже зареєстрований';
    if (m.indexOf('Password should be') !== -1) return 'Пароль має бути щонайменше 6 символів';
    if (m.indexOf('different from the old password') !== -1) return 'Новий пароль має відрізнятися від старого';
    if (m.indexOf('Token has expired') !== -1 || m.indexOf('otp_expired') !== -1 || m.indexOf('OTP expired') !== -1) return 'Код невірний або прострочений — надішліть новий';
    if (m.indexOf('Email not confirmed') !== -1) return 'Підтвердіть email — відкрийте лист і натисніть посилання';
    if (m.indexOf('rate limit') !== -1 || m.indexOf('Rate limit') !== -1) return 'Забагато листів — зачекайте хвилину';
    if (m.indexOf('security purposes') !== -1) return 'Зачекайте кілька секунд перед повторною спробою';
    if (m.indexOf('Failed to fetch') !== -1 || m.indexOf('NetworkError') !== -1 || m.indexOf('Load failed') !== -1) return 'Немає інтернет-з’єднання';
    if (m.indexOf('Invalid email') !== -1 || m.indexOf('invalid format') !== -1) return 'Перевірте адресу email';
    if (m.indexOf('User not found') !== -1) return 'Акаунт із таким email не знайдено';
    if (m.indexOf('JWT') !== -1 || m.indexOf('session') !== -1 || m.indexOf('Session') !== -1) return 'Сесія завершилася — увійдіть ще раз';
    if (m.indexOf('permission denied') !== -1 || m.indexOf('row-level security') !== -1) return 'Немає доступу до цієї дії';
    if (m.indexOf('duplicate key') !== -1) return 'Це вже додано';
    if (m.indexOf('timeout') !== -1 || m.indexOf('Timeout') !== -1) return 'Сервер не відповідає. Спробуйте ще раз';
    if (m.indexOf('Database error') !== -1) return 'Тимчасова помилка. Спробуйте ще раз';
    return 'Щось пішло не так. Спробуйте ще раз.';
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('uk-UA', {
      day: '2-digit', month: '2-digit', year: '2-digit',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function getClient() { return client; }
  function isReady() { return !!client; }

  window.BGameTsb = { init, gameEnded, getClient, isReady };
})();

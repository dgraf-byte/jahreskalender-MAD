(() => {
  'use strict';

  const MONTHS = [
    'Jänner',
    'Februar',
    'März',
    'April',
    'Mai',
    'Juni',
    'Juli',
    'August',
    'September',
    'Oktober',
    'November',
    'Dezember'
  ];

  const CATEGORIES = [
    'Montage',
    'Lieferung',
    'Produktion',
    'Inbetriebnahme',
    'Abnahme',
    'Service',
    'Urlaub',
    'Krank',
    'Feiertag',
    'Besprechung',
    'Wartung',
    'Sonstiges',
    'Geburtstag'
  ];

  const cfg = window.APP_CONFIG || {};
const key = cfg.SUPABASE_PUBLISHABLE_KEY || '';

const hasConfig = Boolean(
  cfg.SUPABASE_URL &&
  key
);

const hasSupabaseLibrary = Boolean(
  window.supabase
);

const live = Boolean(
  hasConfig &&
  hasSupabaseLibrary
);

const client = live
  ? window.supabase.createClient(
      cfg.SUPABASE_URL,
      key
    )
  : null;

if (!hasConfig) {
  alert(
    'FEHLER: config.js wurde nicht korrekt geladen. Supabase-Konfiguration fehlt.'
  );
}

if (!hasSupabaseLibrary) {
  alert(
    'FEHLER: Die Supabase-Bibliothek konnte nicht geladen werden.'
  );
}

  const state = {
    year: new Date().getFullYear(),
    entries: [],
    channel: null,
    searchHits: [],
    searchIndex: 0,
    scrollToTodayOnNextRender: true,
    smoothTodayScroll: false
  };

  const $ = id => document.getElementById(id);

  const iso = date =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  const parse = value => {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  };

  const norm = value =>
    String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');

  const cls = value => `cat-${norm(value)}`;

  function week(date) {
    const current = new Date(
      Date.UTC(
        date.getFullYear(),
        date.getMonth(),
        date.getDate()
      )
    );

    const day = current.getUTCDay() || 7;

    current.setUTCDate(
      current.getUTCDate() + 4 - day
    );

    const yearStart = new Date(
      Date.UTC(current.getUTCFullYear(), 0, 1)
    );

    return Math.ceil(
      (((current - yearStart) / 86400000) + 1) / 7
    );
  }

  function overlap(entry, date) {
    const currentDate = iso(date);

    return (
      entry.start_date <= currentDate &&
      entry.end_date >= currentDate
    );
  }

  // One database row per series; occurrences are calculated only for display.
  function annualDate(year, month, day) {
    const last = new Date(year, month, 0).getDate();
    return iso(new Date(year, month - 1, Math.min(day, last)));
  }

  function occurrence(entry, year) {
    const start = parse(entry.start_date);
    const birthday = entry.category === 'Geburtstag';
    const startDate = annualDate(year, start.getMonth() + 1, start.getDate());
    let endDate = startDate;
    if (!birthday) {
      const end = parse(entry.end_date);
      const duration = Math.round((Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) -
        Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000);
      const projected = parse(startDate);
      projected.setDate(projected.getDate() + duration);
      endDate = iso(projected);
    }
    const age = birthday && entry.birth_year != null ? year - Number(entry.birth_year) : null;
    return {...entry, start_date: startDate, end_date: endDate,
      occurrence_age: age, occurrence_year: year};
  }

  function calendarOccurrences() {
    return state.entries.flatMap(entry => {
      if (!entry.repeats_yearly && entry.category !== 'Geburtstag') return [entry];
      const firstYear = entry.category === 'Geburtstag'
        ? Number(entry.birth_year || 1) : parse(entry.start_date).getFullYear();
      return [state.year - 1, state.year, state.year + 1]
        .filter(year => year >= firstYear && year >= 1 && year <= 9999)
        .map(year => occurrence(entry, year));
    });
  }

  function displayTitle(entry) {
    if (entry.category !== 'Geburtstag') return entry.title;
    return `🎂 ${entry.title}${entry.occurrence_age == null ? '' : ` (${entry.occurrence_age})`}`;
  }

  function updateBirthdayDays(preferred = Number($('birthdayDay').value) || 1) {
    const month = Number($('birthdayMonth').value) || 1;
    const count = new Date(2000, month, 0).getDate();
    $('birthdayDay').replaceChildren();
    for (let day = 1; day <= count; day++) $('birthdayDay').add(new Option(day, day));
    $('birthdayDay').value = String(Math.min(preferred, count));
    $('birthdayLeapHint').hidden = !(month === 2 && Number($('birthdayDay').value) === 29);
  }

  function syncEntryKind() {
    const birthday = $('entryCategory').value === 'Geburtstag';
    document.querySelectorAll('[data-normal-entry]').forEach(el => {el.hidden = birthday;});
    document.querySelectorAll('[data-birthday-entry]').forEach(el => {el.hidden = !birthday;});
    $('entryStart').disabled = birthday;
    $('entryEnd').disabled = birthday;
    $('birthdayDay').disabled = !birthday;
    $('birthdayMonth').disabled = !birthday;
    $('birthYear').disabled = !birthday;
    $('entryTitleLabel').textContent = birthday ? 'Name *' : 'Termin *';
    $('entryTitle').placeholder = birthday ? 'Vor- und Nachname' : 'z. B. Montage Portal-Mix Binder';
    if (birthday) $('entryRepeatsYearly').checked = true;
    $('entryRepeatsYearly').disabled = birthday;
    $('seriesHint').textContent = birthday || $('entryRepeatsYearly').checked
      ? 'Änderungen und Löschen gelten für die gesamte jährliche Serie.' : '';
    updateBirthdayDays();
  }

  function filtered() {
    const query = norm($('searchInput').value);
    const category = $('categoryFilter').value;

    return calendarOccurrences().filter(entry => {
      const searchableText = norm([
        entry.title,
        entry.project_number,
        entry.notes,
        entry.category
      ].join(' '));

      const matchesQuery =
        !query ||
        searchableText.includes(query);

      const matchesCategory =
        !category ||
        entry.category === category;

      return matchesQuery && matchesCategory;
    });
  }

  function setup() {
    CATEGORIES.forEach(category => {
      $('categoryFilter').add(
        new Option(category, category)
      );

      $('entryCategory').add(
        new Option(category, category)
      );

      const legendItem = document.createElement('span');

      legendItem.innerHTML =
        `<i class="dot ${cls(category)}"></i>${category}`;

      $('legend').appendChild(legendItem);
    });

    MONTHS.forEach((name, i) => $('birthdayMonth').add(new Option(name, i + 1)));
    updateBirthdayDays();
    const currentYear = new Date().getFullYear();

    for (
      let year = currentYear - 5;
      year <= currentYear + 8;
      year++
    ) {
      $('yearSelect').add(
        new Option(year, year)
      );
    }

    $('yearSelect').value = state.year;

    if (matchMedia('(max-width:760px)').matches) {
      const legendDetails =
        document.querySelector('.legend-details');

      if (legendDetails) {
        legendDetails.open = false;
      }
    }
  }

  function monthNav() {
    const navigation = $('monthNav');

    navigation.innerHTML = '';
    $('sidebarYear').textContent = state.year;

    MONTHS.forEach((month, index) => {
      const button = document.createElement('button');

      button.textContent = month;
      button.dataset.month = index;

      button.onclick = () => {
        document
          .getElementById(`month-${index}`)
          ?.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          });
      };

      navigation.appendChild(button);
    });
  }

  function jumpToEntry(entry) {
    const startDate = parse(entry.start_date);

    if (startDate.getFullYear() !== state.year) {
      state.year = startDate.getFullYear();
      $('yearSelect').value = state.year;
      render();
    }

    requestAnimationFrame(() => {
      const target =
        document.querySelector(
          `[data-date="${entry.start_date}"]`
        ) ||
        document.getElementById(
          `month-${startDate.getMonth()}`
        );

      target?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });

      document
        .querySelectorAll('.search-hit')
        .forEach(element => {
          element.classList.remove('search-hit');
        });

      if (target?.classList.contains('day')) {
        target.classList.add('search-hit');

        setTimeout(() => {
          target.classList.remove('search-hit');
        }, 2200);
      }
    });
  }

  function updateSearchNavigator(reset = false) {
    const query = $('searchInput').value.trim();
    const category = $('categoryFilter').value;
    const box = $('searchNavigator');

    state.searchHits = filtered().filter(entry =>
      !entry.repeats_yearly && entry.category !== 'Geburtstag' || entry.occurrence_year === state.year
    ).sort(
      (a, b) =>
        a.start_date.localeCompare(b.start_date)
    );

    if (reset) {
      state.searchIndex = 0;
    }

    if (state.searchIndex >= state.searchHits.length) {
      state.searchIndex = 0;
    }

    if (!query && !category) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    box.classList.remove('hidden');

    if (!state.searchHits.length) {
      box.innerHTML =
        '<span>Keine passenden Termine gefunden.</span>';
      return;
    }

    const current =
      state.searchHits[state.searchIndex];

    box.innerHTML = `
      <span>
        <strong>
          ${state.searchIndex + 1} /
          ${state.searchHits.length}
        </strong>
        Treffer
      </span>

      <div>
        <button
          type="button"
          id="prevHit"
          class="mini-btn"
          aria-label="Vorheriger Treffer"
        >
          ‹
        </button>

        <button
          type="button"
          id="showHit"
          class="mini-btn text-btn"
        >
          Zum Treffer
        </button>

        <button
          type="button"
          id="nextHit"
          class="mini-btn"
          aria-label="Nächster Treffer"
        >
          ›
        </button>
      </div>
    `;

    $('prevHit').onclick = () => {
      state.searchIndex =
        (
          state.searchIndex -
          1 +
          state.searchHits.length
        ) % state.searchHits.length;

      updateSearchNavigator();

      jumpToEntry(
        state.searchHits[state.searchIndex]
      );
    };

    $('nextHit').onclick = () => {
      state.searchIndex =
        (
          state.searchIndex + 1
        ) % state.searchHits.length;

      updateSearchNavigator();

      jumpToEntry(
        state.searchHits[state.searchIndex]
      );
    };

    $('showHit').onclick = () => {
      jumpToEntry(current);
    };
  }

  function scrollToTodayAfterRender() {
    if (!state.scrollToTodayOnNextRender) {
      return;
    }

    const today = new Date();

    if (state.year !== today.getFullYear()) {
      state.scrollToTodayOnNextRender = false;
      return;
    }

    const todayString = iso(today);
    const smooth = state.smoothTodayScroll;

    state.scrollToTodayOnNextRender = false;
    state.smoothTodayScroll = false;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const target = document.querySelector(
          `[data-date="${todayString}"]`
        );

        target?.scrollIntoView({
          behavior: smooth ? 'smooth' : 'auto',
          block: 'center',
          inline: 'nearest'
        });
      });
    });
  }

  function render() {
    monthNav();

    const entries = filtered();

    updateSearchNavigator();

    $('calendar').innerHTML = '';

    const template = $('monthTemplate');
    const today = iso(new Date());

    MONTHS.forEach((monthName, monthIndex) => {
      const card =
        template.content.firstElementChild.cloneNode(true);

      card.id = `month-${monthIndex}`;

      card.querySelector('h2').textContent =
        monthName;

      const monthStart = iso(
        new Date(
          state.year,
          monthIndex,
          1
        )
      );

      const monthEnd = iso(
        new Date(
          state.year,
          monthIndex + 1,
          0
        )
      );

      const monthEntries = entries.filter(
        entry =>
          entry.start_date <= monthEnd &&
          entry.end_date >= monthStart
      );

      card.querySelector('.month-count').textContent =
        `${monthEntries.length} Termin${
          monthEntries.length === 1 ? '' : 'e'
        }`;

      const days = card.querySelector('.days');

      const firstDay = new Date(
        state.year,
        monthIndex,
        1
      );

      const offset =
        (firstDay.getDay() + 6) % 7;

      const calendarStart = new Date(
        state.year,
        monthIndex,
        1 - offset
      );

      for (let row = 0; row < 6; row++) {
        const monday = new Date(calendarStart);

        monday.setDate(
          calendarStart.getDate() +
          row * 7
        );

        const weekNumber =
          document.createElement('div');

        weekNumber.className = 'week-number';
        weekNumber.textContent = week(monday);

        days.appendChild(weekNumber);

        for (
          let column = 0;
          column < 7;
          column++
        ) {
          const date = new Date(calendarStart);

          date.setDate(
            calendarStart.getDate() +
            row * 7 +
            column
          );

          const dateString = iso(date);

          const cell =
            document.createElement('div');

          cell.className = 'day';
          cell.dataset.date = dateString;

          if (date.getMonth() !== monthIndex) {
            cell.classList.add('outside');
          }

          if (dateString === today) {
            cell.classList.add('today');
          }

          cell.innerHTML = `
            <span class="day-number">
              ${date.getDate()}
            </span>

            <div class="events"></div>
          `;

          const dayEntries = entries.filter(
            entry => overlap(entry, date)
          );

          dayEntries
            .slice(0, 4)
            .forEach(entry => {
              const button =
                document.createElement('button');

              button.className =
                `event ${cls(entry.category)}`;

              if (entry.project_number) {
                const number = document.createElement('strong');
                number.textContent = entry.project_number;
                button.appendChild(number);
              }
              const label = document.createElement('span');
              label.textContent = displayTitle(entry);
              button.appendChild(label);

              button.title =
                `${entry.category}: ${displayTitle(entry)}` +
                (
                  entry.project_number
                    ? `\nProjekt: ${entry.project_number}`
                    : ''
                ) +
                (
                  entry.notes
                    ? `\n${entry.notes}`
                    : ''
                );

              button.onclick = event => {
                event.stopPropagation();
                openEntry(entry);
              };

              cell
                .querySelector('.events')
                .appendChild(button);
            });

          if (dayEntries.length > 4) {
            const more =
              document.createElement('div');

            more.className = 'more';
            more.textContent =
              `+${dayEntries.length - 4} weitere`;

            cell
              .querySelector('.events')
              .appendChild(more);
          }

          cell.ondblclick = () => {
            openEntry(null, dateString);
          };

          days.appendChild(cell);
        }
      }

      $('calendar').appendChild(card);
    });

    scrollToTodayAfterRender();
  }

  async function load() {
    if (!live) {
  $('modeBadge').textContent = 'OFFLINE / FEHLER';

  state.entries = [];

  render();

  return;
}

    const { data, error } = await client
      .from('company_calendar_entries')
      .select('*')
      .order('start_date');

    if (error) {
      $('modeBadge').textContent = 'Fehler';

      console.error(error);

      alert(
        'Supabase-Tabelle fehlt oder ist nicht freigegeben. Bitte SQL-Update prüfen.'
      );

      render();
      return;
    }

    state.entries = data || [];
    $('modeBadge').textContent = 'Online';

    render();
  }

  function openEntry(entry = null, date = null) {
    // Never save the projected display date back over the series anchor.
    if (entry) entry = state.entries.find(item => String(item.id) === String(entry.id)) || entry;
    $('entryForm').reset();

    $('entryId').value =
      entry?.id || '';

    $('entryDialogTitle').textContent =
      entry
        ? 'Termin bearbeiten'
        : 'Termin eintragen';

    $('entryCategory').value =
      entry?.category || 'Montage';

    $('entryTitle').value =
      entry?.title || '';

    const startDate =
      entry?.start_date ||
      date ||
      iso(new Date());

    const endDate =
      entry?.end_date ||
      date ||
      startDate;

    $('entryStart').value = startDate;
    $('entryEnd').value = endDate;

    $('entryEnd').min = startDate;

    $('entryProjectNumber').value =
      entry?.project_number || '';

    $('entryNotes').value =
      entry?.notes || '';

    $('deleteEntryBtn').classList.toggle(
      'hidden',
      !entry
    );

    const birthdayDate = parse(startDate);
    $('birthdayMonth').value = String(birthdayDate.getMonth() + 1);
    updateBirthdayDays(birthdayDate.getDate());
    $('birthYear').value = entry?.birth_year ?? '';
    $('birthYear').max = new Date().getFullYear();
    $('entryRepeatsYearly').checked = Boolean(entry?.repeats_yearly || entry?.category === 'Geburtstag');
    syncEntryKind();
    $('entryDialog').showModal();
  }

  async function save(event) {
    event.preventDefault();

    const id = $('entryId').value;
    if (!live) {
      alert('Keine Online-Verbindung. Der Termin wurde nicht gespeichert; deine Eingaben bleiben erhalten.');
      return;
    }
    const birthday = $('entryCategory').value === 'Geburtstag';
    const birthYearValue = $('birthYear').value.trim();
    const birthYear = birthday && birthYearValue ? Number(birthYearValue) : null;
    if (birthYear !== null && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > new Date().getFullYear())) {
      alert('Bitte ein gültiges Geburtsjahr eingeben oder das Feld leer lassen.');
      return;
    }
    const birthdayDate = `2000-${String($('birthdayMonth').value).padStart(2, '0')}-${String($('birthdayDay').value).padStart(2, '0')}`;
    if (birthday && birthYear !== null) {
      const realDate = new Date(birthYear, Number($('birthdayMonth').value) - 1, Number($('birthdayDay').value));
      if (realDate.getMonth() + 1 !== Number($('birthdayMonth').value)) {
        alert('Dieses Geburtsdatum ist im angegebenen Geburtsjahr nicht gültig.');
        return;
      }
    }

    const payload = {
      category:
        $('entryCategory').value,

      title:
        $('entryTitle').value.trim(),

      start_date:
        birthday ? birthdayDate : $('entryStart').value,

      end_date:
        birthday ? birthdayDate : $('entryEnd').value,

      project_number:
        birthday ? '' : $('entryProjectNumber').value.trim(),

      notes:
        $('entryNotes').value.trim(),
      repeats_yearly: birthday || $('entryRepeatsYearly').checked,
      birth_year: birthYear
    };

    if (payload.end_date < payload.start_date) {
      alert(
        'Das Enddatum darf nicht vor dem Startdatum liegen.'
      );

      return;
    }

    if (!live) {
      if (id) {
        state.entries =
          state.entries.map(entry =>
            String(entry.id) === String(id)
              ? {
                  ...entry,
                  ...payload
                }
              : entry
          );
      } else {
        state.entries.push({
          id: crypto.randomUUID(),
          ...payload
        });
      }

      localStorage.setItem(
        'mad_company_calendar',
        JSON.stringify(state.entries)
      );

      $('entryDialog').close();

      render();
      return;
    }

    const { error } = id
      ? await client
          .from('company_calendar_entries')
          .update(payload)
          .eq('id', id)
      : await client
          .from('company_calendar_entries')
          .insert(payload);

    if (error) {
      alert(error.message);
      return;
    }

    $('entryDialog').close();

    await load();
  }

  async function del() {
    const id = $('entryId').value;

    if (
      !id ||
      !confirm(state.entries.find(e => String(e.id) === String(id))?.repeats_yearly ? 'Gesamte jährliche Serie wirklich löschen?' : 'Termin wirklich löschen?')
    ) {
      return;
    }

    if (!live) {
      state.entries =
        state.entries.filter(
          entry =>
            String(entry.id) !== String(id)
        );

      localStorage.setItem(
        'mad_company_calendar',
        JSON.stringify(state.entries)
      );

      $('entryDialog').close();

      render();
      return;
    }

    const { error } = await client
      .from('company_calendar_entries')
      .delete()
      .eq('id', id);

    if (error) {
      alert(error.message);
      return;
    }

    $('entryDialog').close();

    await load();
  }

  function jumpToday(smooth = true) {
    const today = new Date();

    state.year = today.getFullYear();
    $('yearSelect').value = state.year;

    state.scrollToTodayOnNextRender = true;
    state.smoothTodayScroll = smooth;

    render();
  }

  function urlBase64ToUint8Array(base64String) {
    const padding =
      '='.repeat((4 - base64String.length % 4) % 4);

    const base64 =
      (base64String + padding)
        .replace(/-/g, '+')
        .replace(/_/g, '/');

    const rawData = atob(base64);

    return Uint8Array.from(
      [...rawData].map(
        char => char.charCodeAt(0)
      )
    );
  }

  async function getPushSubscription() {
    if (
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return null;
    }

    const registration =
      await navigator.serviceWorker.ready;

    return await registration
      .pushManager
      .getSubscription();
  }

  async function updatePushStatus() {
  const status = $('pushStatus');
  const actionBtn = $('pushActionBtn');

  if (
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    status.textContent =
      'Push-Benachrichtigungen werden auf diesem Gerät nicht unterstützt.';

    actionBtn.style.display = 'none';
    return;
  }

  const subscription =
    await getPushSubscription();

  if (
    Notification.permission === 'granted' &&
    subscription
  ) {
    status.textContent =
      'Benachrichtigungen sind aktiviert.';

    actionBtn.style.display = '';
    actionBtn.textContent =
      'Benachrichtigungen deaktivieren';

    actionBtn.dataset.action = 'disable';

    return;
  }

  if (Notification.permission === 'denied') {
    status.textContent =
      'Benachrichtigungen sind in den Geräteeinstellungen deaktiviert.';

    actionBtn.style.display = 'none';

    return;
  }

  status.textContent =
    'Benachrichtigungen sind derzeit nicht aktiviert.';

  actionBtn.style.display = '';
  actionBtn.textContent =
    'Benachrichtigungen aktivieren';

  actionBtn.dataset.action = 'enable';
}

  async function enablePush() {
    if (!live) {
      alert(
        'Push-Benachrichtigungen funktionieren nur im Online-Modus.'
      );
      return;
    }

    if (
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      alert(
        'Dieser Browser unterstützt keine Push-Benachrichtigungen.'
      );
      return;
    }

    const publicKey =
      cfg.VAPID_PUBLIC_KEY || '';

    if (!publicKey) {
      alert(
        'VAPID_PUBLIC_KEY fehlt in der config.js.'
      );
      return;
    }

    alert(
  'Status VOR Anfrage: ' +
  Notification.permission
);

const permission =
  await Notification.requestPermission();

if (permission !== 'granted') {
  return;
}

    const registration =
      await navigator.serviceWorker.ready;

    let subscription =
      await registration
        .pushManager
        .getSubscription();

    if (!subscription) {
      subscription =
        await registration
          .pushManager
          .subscribe({
            userVisibleOnly: true,
            applicationServerKey:
              urlBase64ToUint8Array(publicKey)
          });
    }

    const json =
      subscription.toJSON();

    const payload = {
      endpoint:
        json.endpoint,

      p256dh:
        json.keys?.p256dh || '',

      auth:
        json.keys?.auth || '',

      user_agent:
        navigator.userAgent,

      updated_at:
        new Date().toISOString()
    };

    const { error } = await client
  .from('push_subscriptions')
  .insert(payload);

if (error && error.code !== '23505') {
  console.error(error);

  alert(
    'Push-Registrierung konnte nicht gespeichert werden: ' +
    error.message
  );

  return;
}
  }

  async function disablePush() {
    if (!live) {
      return;
    }

    const subscription =
      await getPushSubscription();

    if (!subscription) {
  return;
}

    const endpoint =
      subscription.endpoint;

    const { error } = await client
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', endpoint);

    if (error) {
      console.error(error);

      alert(
        'Push-Registrierung konnte nicht gelöscht werden.'
      );

      return;
    }

    await subscription.unsubscribe();

  }

  async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    return;
  }

  try {
    await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
  } catch (error) {
    console.error(
      'Service Worker Fehler:',
      error
    );
  }
}

  function bind() {
    $('prevYearBtn').onclick = () => {
      state.year--;
      $('yearSelect').value = state.year;

      state.scrollToTodayOnNextRender = false;

      render();
    };

    $('nextYearBtn').onclick = () => {
      state.year++;
      $('yearSelect').value = state.year;

      state.scrollToTodayOnNextRender = false;

      render();
    };

    $('yearSelect').onchange = () => {
      state.year =
        +$('yearSelect').value;

      state.scrollToTodayOnNextRender = false;

      render();
    };

    $('todayBtn').onclick = () => {
      jumpToday(true);
    };

    $('newEntryBtn').onclick = () => {
      openEntry();
    };

    $('pushBtn').onclick = async () => {
  await updatePushStatus();
  $('pushDialog').showModal();
};

$('closePushDialog').onclick = () => {
  $('pushDialog').close();
};

const pushActionBtn = $('pushActionBtn');

if (pushActionBtn) {
  pushActionBtn.onclick = async () => {
    const action =
      pushActionBtn.dataset.action;

    if (action === 'disable') {
      await disablePush();
    } else {
      await enablePush();
    }

    await updatePushStatus();
  };
}

$('searchInput').oninput = () => {
      state.searchIndex = 0;

      state.scrollToTodayOnNextRender = false;

      render();

      if (state.searchHits.length) {
        jumpToEntry(
          state.searchHits[0]
        );
      }
    };

    $('searchInput').onkeydown = event => {
      if (
        event.key === 'Enter' &&
        state.searchHits.length
      ) {
        event.preventDefault();

        jumpToEntry(
          state.searchHits[
            state.searchIndex
          ]
        );
      }
    };

    $('categoryFilter').onchange = () => {
      state.searchIndex = 0;
      state.scrollToTodayOnNextRender = false;

      render();
    };

    $('clearFiltersBtn').onclick = () => {
      $('searchInput').value = '';
      $('categoryFilter').value = '';

      state.searchIndex = 0;
      state.scrollToTodayOnNextRender = false;

      render();
    };

    $('entryStart').addEventListener(
      'change',
      () => {
        const startDate =
          $('entryStart').value;

        const endDate =
          $('entryEnd');

        if (!startDate) {
          endDate.removeAttribute('min');
          return;
        }

        endDate.min = startDate;

        if (
          !endDate.value ||
          endDate.value < startDate
        ) {
          endDate.value = startDate;
        }
      }
    );

    $('entryCategory').addEventListener('change', syncEntryKind);
    $('entryRepeatsYearly').addEventListener('change', syncEntryKind);
    $('birthdayMonth').addEventListener('change', () => updateBirthdayDays());
    $('birthdayDay').addEventListener('change', () => updateBirthdayDays());
    $('entryForm').onsubmit = save;

    $('deleteEntryBtn').onclick = del;

    $('closeEntryDialog').onclick =
      $('cancelEntryBtn').onclick =
        () => {
          $('entryDialog').close();
        };
  }

  async function init() {
  setup();
  bind();

  await load();

  registerServiceWorker();

  if (live) {
    state.channel = client
      .channel('company-calendar-live')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'company_calendar_entries'
        },
        load
      )
      .subscribe();
  }
}

  init();
})();


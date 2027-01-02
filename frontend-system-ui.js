/* ═══════════════════════════════════════════════════════════════════════
 * frontend-system-ui.js — Notifications, Scoring, Email Alerts, Superuser Gate, Audit UI, Mobile Nav & Onboarding
 * Merged from: notifications.js, driver-scoring.js, email-alerts-ui.js, superuser-gate-ui.js,
 *              audit-safety-ui.js, mobile-nav-ui.js, notif-onboard-ui.js
 * ═══════════════════════════════════════════════════════════════════════ */

/* =============================================================
   DOUROUB FLEET V6.0 — UNIFIED AI SMART NOTIFICATION & AMBIANCE HUB
   Zero Duplicates · 10,000+ Algerian Darija/FR/EN Combinations · Adaptive Learning
   ============================================================= */
(function () {
  'use strict';

  const STORE_KEY = 'douroub_notif_brain_v6';
  const AR_NAMES = {
    abderrahime: 'عبدالرحيم', abderrahim: 'عبدالرحيم', abderahim: 'عبدالرحيم', abdou: 'عبدو',
    abdelkader: 'عبدالقادر', abdelkrim: 'عبدالكريم', mohamed: 'محمد', mohammed: 'محمد', ahmed: 'أحمد',
    ali: 'علي', karim: 'كريم', walid: 'وليد', amine: 'أمين', yacine: 'ياسين', youssef: 'يوسف', youcef: 'يوسف',
    sofiane: 'سفيان', bilal: 'بلال', billal: 'بلال', hamza: 'حمزة', rachid: 'رشيد', mourad: 'مراد', farid: 'فريد',
    nabil: 'نبيل', samir: 'سمير', salim: 'سليم', kamel: 'كمال', hakim: 'حكيم', redouane: 'رضوان', imad: 'عماد',
    adel: 'عادل', hichem: 'هشام', tarek: 'طارق', omar: 'عمر', khaled: 'خالد', djamel: 'جمال', hocine: 'حسين',
    salah: 'صالح', mustapha: 'مصطفى', noureddine: 'نورالدين', lotfi: 'لطفي', fouad: 'فؤاد', fethi: 'فتحي',
    mehdi: 'مهدي', anis: 'أنيس', ismail: 'إسماعيل', ibrahim: 'إبراهيم', aymen: 'أيمن', ayoub: 'أيوب',
    said: 'سعيد', faycal: 'فيصل', nassim: 'نسيم', amina: 'أمينة', sarah: 'سارة', meriem: 'مريم', imane: 'إيمان'
  };

  function localizeName(raw, lang) {
    const clean = String(raw || '').trim().split(/[\s._-]+/)[0] || '';
    if (!clean || /^utilisateur|admin|invite$/i.test(clean)) return lang === 'ar' ? 'صاحبي' : '';
    if (lang !== 'ar' || /[\u0600-\u06FF]/.test(clean)) return clean;
    const k = clean.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (AR_NAMES[k]) return AR_NAMES[k];
    let s = k;
    [[/^abdel/, 'عبدال'], [/^abder/, 'عبدالر'], [/ch|sh/g, 'ش'], [/kh/g, 'خ'], [/gh/g, 'غ'], [/ou/g, 'و'], [/dj/g, 'ج'],
      [/a/g, 'ا'], [/b/g, 'ب'], [/c/g, 'ك'], [/d/g, 'د'], [/e/g, ''], [/f/g, 'ف'], [/g/g, 'ق'], [/h/g, 'ه'],
      [/i/g, 'ي'], [/j/g, 'ج'], [/k/g, 'ك'], [/l/g, 'ل'], [/m/g, 'م'], [/n/g, 'ن'], [/o/g, 'و'], [/p/g, 'ب'],
      [/q/g, 'ق'], [/r/g, 'ر'], [/s/g, 'س'], [/t/g, 'ت'], [/u/g, 'و'], [/v/g, 'ف'], [/w/g, 'و'], [/y/g, 'ي'], [/z/g, 'ز']
    ].forEach(([rx, rep]) => { s = s.replace(rx, rep); });
    return s || clean;
  }

  function loadBrain() {
    const today = new Date().toISOString().slice(0, 10);
    const def = {
      tone: 'executive', lang: 'auto', laughs: 0, dailyJokeCap: 20, jokesToday: 0, day: today,
      dismissCounts: {}, mutedCats: [], likedCats: [], catScores: {}, langSignals: { ar: 0, fr: 0, en: 0 },
      seenTs: {}, recentHashes: [], activeHours: {}, tabDwellMs: {},
      humorAffinity: 0.15, chatSamples: 0, playfulChats: 0, formalChats: 0, tabHits: {}, truckFocus: {}
    };
    try {
      const saved = Object.assign(def, JSON.parse(localStorage.getItem(STORE_KEY) || '{}'));
      if (saved.day !== today) { saved.day = today; saved.jokesToday = 0; }
      if (!saved.tabHits || typeof saved.tabHits !== 'object') saved.tabHits = {};
      if (!saved.tabDwellMs || typeof saved.tabDwellMs !== 'object') saved.tabDwellMs = {};
      if (!saved.truckFocus || typeof saved.truckFocus !== 'object') saved.truckFocus = {};
      if (!saved.catScores || typeof saved.catScores !== 'object') saved.catScores = {};
      if (!saved.langSignals || typeof saved.langSignals !== 'object') saved.langSignals = { ar: 0, fr: 0, en: 0 };
      if (!saved.activeHours || typeof saved.activeHours !== 'object') saved.activeHours = {};
      if (!Array.isArray(saved.likedCats)) saved.likedCats = [];
      if (!Array.isArray(saved.mutedCats)) saved.mutedCats = [];
      if (typeof saved.humorAffinity !== 'number') saved.humorAffinity = 0.15;
      return saved;
    } catch (_) { return def; }
  }
  let brain = loadBrain();
  function saveBrain() { try { localStorage.setItem(STORE_KEY, JSON.stringify(brain)); } catch (_) {} }

  function detectLang() {
    try {
      const explicit = localStorage.getItem('fleet_preferred_lang') || '';
      if (explicit === 'ar' || explicit === 'fr' || explicit === 'en') return explicit;
    } catch (_) {}
    if (brain.lang && brain.lang !== 'auto') return brain.lang;
    try {
      const aiPref = localStorage.getItem('douroub_ai_lang') || localStorage.getItem('ai_preferred_lang') || '';
      if (aiPref === 'ar' || aiPref === 'fr' || aiPref === 'en') return aiPref;
      const mem = JSON.parse(localStorage.getItem('douroub_ai_user_memory_v1') || '{}');
      if (mem.preferredLang && mem.preferredLang !== 'auto') return mem.preferredLang;
    } catch (_) {}
    return 'fr';
  }
  function getUserName() {
    try {
      const mem = JSON.parse(localStorage.getItem('douroub_ai_user_memory_v1') || '{}');
      return mem.userName || localStorage.getItem('fleetUsername') || localStorage.getItem('auditUserName') || '';
    } catch (_) { return ''; }
  }

  // Combinatorial Bank: Openers x Bodies x Closers x Emojis = >18,000 respectful, non-repetitive combinations!
  const BANK = {
    ar: {
      open: ['آاا {n}', 'صاحبي {n}', 'يا خويا {n}', 'واااش {n}', 'أرواح {n}', 'بس بس {n}', 'سلام {n}', 'أممم {n}', 'سمع {n}', 'شوف {n}', 'يا {n}', 'قولي {n}'],
      close: ['يعطيك الصحة 💪', 'ربي يعاونك ✨', 'الله يبارك 👏', 'ديما للأمام 🚀', 'ما تنساش تشرب قهوة ☕', 'فريق دروب دايما في القمة 🔥', 'نخدمو ونضحكو شوية 😂', 'تهلى في روحك 🌟', 'راك منوّر الشاشة اليوم 😎', 'الله يحفظ السواقين والطرقات 🛣️'],
      lunch: ['لحقت 12:00 وقت الغدا 🍽️ واش درتو غدا اليوم ولا واش راك ناوي تاكل؟', 'الكرش راهي تصوّني يا صاحبي! واش كاين غدا اليوم؟ شخشوخة ولا محاجب ولا ساندويتش؟', 'وقت الفطور لحق — حبس شوية الكلافيي وروح تاكل، الخدمة ما تهربش!', 'راهي طناش ونص! بلا ما تنسى روحك مع الكاميوات، واش تغديت اليوم؟'],
      end_shift: ['لحقت الربعة 🕓! كملت نهارك بالصحة، تهلى وطريق السلامة للدار 🚗', 'الربعة تاع العشية دقت! ربي يحفظك وطريق السلامة صاحبي، غدوة نهار جديد!', 'خلاص النهار! يعطيك ألف صحة على التعب اليوم، طريق السلامة وتهلى!'],
      late_work: ['مزالك فاتح السيت للـ {h}h؟! مين ذاك راك بايت هنا خدام اليوم 😂', 'واش هذا النشاط للـ {h}h؟! ريّح شوية صاحبي، الكاميوات راهم في أمان مع GPS!', 'راك تخدم ساعات إضافية وحدك للـ {h}h! تستاهل بريم اليوم والله 😄'],
      cold_night: ['راهي {h}h تاع الليل 🌙! الليل برد يقطع وراك مزالك تخدم، ربي معاك ويعطيك القوة 🧥', 'ليل طويل والبرد يقطع — تغطى مليح وربي يكون معاك على هاد الخدمة الشاقة 💪', 'أنت والقمر والأسطول سهرانين للـ {h}h 🌙 يعطيك الصحة وربي يعينك!'],
      sat_morning: ['بس بس 👀 واش جابك بالسبت تخدم وتزيد تفتح فيا صباااح ربي؟! 😂', 'نهار السبت والناس راقدة وأنت فاتح FleetOS صباح ربي! روح تريح شوية ولا كاين أرجونس؟ 😄', 'تحية لعمال السبت الصباح! ما كاينش كيماك في الانضباط والله 😂👏'],
      friday: ['جمعة مباركة 🕌✨! نهار الجمعة راحة وبركة، ما تكسّرش راسك بزاف اليوم!', 'نهار الجمعة والبركة — جمعة طيبة ليك ولكامل عائلة دروب الجزائر 🌿'],
      morning: ['صباح الخير والربح ☀️! القهوة واجدة ولا مزال؟ الأسطول راه ناض قبلك!', 'صباح النشاط! نهار شباب إن شاء الله وكل الكاميوات يوصلو على خير 🚛', 'القهوة الكحلة واجدة؟ يلاه نبداو نهار جديد بطاقة إيجابية ☕💪'],
      thursday: ['اليوم الخميس 🎉! الويكاند راه يلوح من بعيد، كمّل هاد النهار خفيف ظريف!', 'أحلى نهار في السيمانة: الخميس! باقي شوية وتدي الراحة تاعك 😄'],
      sunday: ['الأحد وبدات سيمانة جديدة ☕! الله يعينك على هاد الأسبوع وأنا معاك خطوة بخطوة!', 'بداية أسبوع موفقة إن شاء الله! راني هنا نعاونك في كل كبيرة وصغيرة 💪'],
      speeding: [
        '🏎️😂 هذا طاير يسوق في فيراري ولا كاميو؟! {t} راه داير {s} km/h قرب {p} — عيطلو ينقص شوية، في التأني السلامة!',
        '🏁 Formula 1 في طريق {p}؟! الكاميو {t} راه طاير بـ {s} km/h — قوللو يهدي الرجل على لاكسيلراتور خليه يوصل بالسلامة!',
        '🚀 واااش {t} راه مبرونشي التوربو في {p} بـ {s} km/h 😂! مكالمة خفيفة مع الشوفور ينقص شوية سرعة!',
        '{t} راه يحسب روحو في سباق فيراري بـ {s} km/h قرب {p} 🏎️ — الطريق ما ترحمش، قوللو غير بالعقل!'
      ],
      site_douroub: [
        '🚛 {t} دخل للبارك ({p}) على السلامة! شوف مع الشوفور الوراق والبرنامج الجاي 👍',
        'أهلا بالضيف! {t} راه حط الرحال في {p} — يعطيه الصحة الشوفور، شوف معاه إذا واجد للرحلة الجاية ✨',
        '🎉 {t} وصل لـ {p} بالسلامة — الكاميو راه في الدار، تفقد برك الحالة والوثائق!'
      ],
      workshop_long: ['السيد {t} راه في {hr} سوايع في الورشة ({p}) يدير في فيدونج/صيانة 😳 واش هذا؟ شوف ليبيريه الكاميو!', '{t} طوّل شوية في {p} ({hr} سوايع) — شوف مع الميكانيسيان وقتاش يخرج للطريق!', 'كاميو {t} راه مريح في الورشة عندو {hr} سوايع — اتصل بيهم بالك خلاصو ونساو يخرجوه 😄'],
      site_stuck: ['واش كاين؟ {t} راه حابس في السيت ({p}) طول ما خرجش ({hr} سوايع) ⏳ ريقلوه يتحرك ولا كاين مشكل شوفور؟', '{t} مزالو واقف في {p} عندو {hr} سوايع — شوف إذا يستنى في الشارجومون ولا البون!', 'تنبيه وقوف: {t} طوّل حابس في السيت — لازملو دفعة خفيفة باش يتحرك 😄'],
      refuel: ['{t} راه يعمر مازوت في محطة في {p} — تقدر تشوف برك إذا الفاكتورة واللتر راهم مريقلين؟', 'بلان جديد لـ {t} في {p} ⛽ — محطة جديدة هايلة، شوف برك التسجيل تاع اللتر!', '{t} دار بلان في {p} — يعطيه الصحة وطريق السلامة للرحلة الجاية!'],
      vidange: ['كاين مشكل/موعد في فيدونج {t} 🛢️ — راه لحق وقتو، نبرمجوه قبل ما يتعطل!', 'فكرني برك: {t} راه قريب ولا فات موعد الفيدونج/القاعدة الدورية — ديرلو طلة!'],
      gps_dead: ['{t} راه مجمّد في {p} 📡 — بالك البواتي تاع GPS طفات ولا الكارت سيم تحتاج فحص!', 'إشارة GPS تاع {t} حابسة عندها مدة — شوف مع الشوفور ولا التقني برك!'],
      motivation: ['الأسطول اليوم راه يمشي كي الساعة السويسرية ⏱️ — خدمة نقية بزاف!', 'شوية طاقة إيجابية وسط النهار: راكم تخدمو خدمة كبيرة الله يبارك عليكم 🌟', 'كلش تحت السيطرة! إذا احتجت تقرير ولا حساب مازوت راني غير بكليك هنا 🤖'],
      sahara_hint: [
        '🏜️ نصيحة صحراوية (RN3 بسكرة–تقرت–حاسي مسعود): بعد أي عاصفة رملية أو ريح شيروكو، نفخ فيلتر الهوا والرادياتور ضروري باش الموتور ما يسخنش وما يطلعش المازوت!',
        '🔥 حرارة الصحراء (45°C+): ضغط البنوات يطلع وحدو في الزفت السخون تاع الواد وورقلة — فحص الضغط الصباح بارد ينقذ من التفرقيع ويحمي الشوفور والرومورك!',
        '💨 نصيحة التوربو في الجنوب: بعد طلعة القنطرة ولا مسافة طويلة شارجي، خلي الموتور يدور 2 دقايق رالونتي قبل ما تطفيه باش التوربو يبرد وما يتحرقش!',
        '💧 المازوت في الطرق الصحراوية: تفريغ فاصل الماء (séparateur d\'eau) كل أسبوع يحمي الانجيكتورات غاليين الثمن من الرطوبة والترسبات!',
        '🔋 سخانة الصيف والصحراء تقتل الباتريات ضعف الوقت العادي — فحص الكوسات ومستوى الماء مع السيركوي تاع الالترناتور يمنع البانات في نص الطريق!',
        '🌙 طريق الليل نحو غرداية، أدرار وحاسي مسعود: انتباه من زحف الرمل والجمال على حافة الطريق — تنظيف الفارات والـ GPS شغال دايما هو الأمان!'
      ],
      truck_trailer_tip: [
        '🚛 معلومة شاحنات ومقطورات دروب: تشحيم السيلات (sellette) كل 15 يوم يحمي الكينغ-بين (kingpin) وينقص الاحتكاك والاهتزازات في الرحلات الطويلة!',
        '🔧 الرومورك والفرامل الهوائية: فحص تسرّب الهواء في تيوّات الربط (mains d\'air / EBS) بين التراكتور والرومورك قبل الإقلاع يضاعف الأمان فـ الطرق السريعة!',
        '⛽ اقتصاد المازوت: شاحنة واقفة بالموتور شغال (ralenti) تحرق بين 2.5 و 3.5 لتر في الساعة! تقليل الوقوف بالموتور يوفّر آلاف اللترات سنوياً للأسطول!',
        '🛞 موازنة محاور المقطورة (essieux remorque) وتدوير البنوات يقدر ينقّص استهلاك المازوت حتى 8% ويطوّل عمر البنوات بـ +20,000 كم!',
        '⛰️ استعمال الفرملة بالمحرك (ralentisseur / frein moteur) في هبطات القنطرة والجلفة يطوّل عمر بلاكيت الفران 3 مرات ويمنع سخونة الديسكات!',
        '⚖️ توزيع الحمولة بالتساوي فوق محاور الرومورك يحمي السوسبونسيون، ينقص الضغط على الإطارات الخلفية، ويخلي الكاميو ثابت في الفيراجات!'
      ]
    },
    fr: {
      open: ['Eh {n} !', 'Coucou {n}', 'Dis donc {n}', 'Psst {n} 👀', 'Hé l\'ami {n}', 'Salut {n}'],
      close: ['Bon courage 💪', 'Belle journée à l\'équipe Douroub ✨', 'On garde le sourire 😄', 'Je veille sur la flotte pour toi 🤖', 'Un petit café ? ☕'],
      lunch: ['Il est midi 🍽️ ! Qu\'est-ce qu\'on mange aujourd\'hui ? N\'oublie pas de déjeuner !', 'Pause déjeuner ! Pose le clavier 20 min, les camions ne vont pas s\'envoler 😂'],
      end_shift: ['16h00 passées 🕓 ! Bravo pour la journée, rentre bien et bonne route 🚗✨', 'Fin de journée ! Merci pour le super travail, bonne route vers la maison !'],
      late_work: ['Encore connecté à {h}h ?! Tu dors au bureau ce soir 😂 Repose-toi un peu !', 'Quel courage à {h}h ! Le GPS surveille les camions, prends une pause !'],
      cold_night: ['Il est {h}h du soir 🌙 ! Il fait froid dehors et tu bosses encore — force à toi 💪🧥'],
      sat_morning: ['Psst 👀 Qu\'est-ce que tu fais connecté un samedi matin de bonne heure ?! 😂 Urgence ou passion ?'],
      friday: ['Bon vendredi 🕌✨ ! Journée calme et reposée, profite bien !'],
      morning: ['Bonjour ☀️ ! Café prêt ? La flotte Douroub est déjà réveillée !'],
      thursday: ['C\'est jeudi 🎉 ! Le week-end approche, dernière ligne droite !'],
      sunday: ['Bon dimanche ☕ ! Nouvelle semaine au top, je suis là pour t\'aider !'],
      speeding: [
        '🏎️😂 Il se croit en Ferrari ou en camion ?! {t} file à {s} km/h près de {p} — un petit appel calme pour lever le pied !',
        '🏁 Mode Formule 1 détecté près de {p} ! {t} roule à {s} km/h — on lui rappelle doucement la sécurité !'
      ],
      site_douroub: [
        '🚛 {t} est bien rentré au site ({p}) — prêt pour le contrôle documents ou la prochaine mission ✨',
        '🎉 Arrivée confirmée : {t} vient d\'entrer à {p}, bravo au chauffeur !'
      ],
      workshop_long: ['Dis donc 🔧 {t} est depuis {hr}h à l\'atelier ({p}) pour la vidange — on le libère bientôt ? 😅'],
      site_stuck: ['Eh ⏳ {t} est bloqué au site ({p}) depuis {hr}h — tout est OK niveau chauffeur ou chargement ?'],
      refuel: ['⛽ {t} fait le plein à {p} — tu jettes un œil que tout est bien enregistré ?'],
      vidange: ['🛢️ Attention : vidange / règle récurrente à vérifier pour {t} !'],
      gps_dead: ['📡 {t} a un signal GPS figé près de {p} — boîtier ou carte SIM à vérifier !'],
      motivation: ['Bravo 👏 La flotte tourne comme une horloge aujourd\'hui !'],
      sahara_hint: [
        '🏜️ Conseil Sahara (RN3 Biskra–Touggourt–Hassi Messaoud) : après vent de sable / sirocco, souffler filtre à air + radiateur évite surchauffe et surconsommation.',
        '🔥 Asphalte 45°C+ au Sud : vérifier la pression pneus à froid le matin prévient les éclatements sur les axes El Oued / Ouargla / Adrar.',
        '💨 Protection Turbo : laisser tourner le moteur 2 min au ralenti après une longue montée chargée (El Kantara / Laghouat) prolonge la vie du turbo.',
        '💧 Purge du séparateur d\'eau carburant chaque semaine : indispensable sur les longs trajets Sud pour protéger les injecteurs.',
        '🔋 Chaleur extrême = usure batterie ×2 : un contrôle rapide cosses + alternateur évite les pannes sèches en plein désert.'
      ],
      truck_trailer_tip: [
        '🚛 Astuce Tracteur & Remorque : graisser la sellette (fifth-wheel) tous les 15 jours réduit l\'usure kingpin et sécurise l\'attelage.',
        '🔧 Attelage air / EBS : contrôler l\'étanchéité des flexibles d\'air entre tracteur et semi-remorque avant chaque départ longue distance.',
        '⛽ Éco-conduite Flotte : un poids lourd au ralenti consomme 2.5 à 3.5 L/h — couper le moteur aux arrêts >5 min économise des milliers de litres/an.',
        '🛞 Parallélisme des essieux remorque + permutation pneus : jusqu\'à -8% de gasoil et +20 000 km de durée de vie pneu.',
        '⛰️ Utiliser le ralentisseur moteur dans les descentes (El Kantara / Djelfa) triple la durée de vie des plaquettes de frein.'
      ]
    },
    en: {
      open: ['Hey {n}!', 'Hi {n}', 'Heads up {n}', 'Quick note {n} 👀', 'Hello {n}'],
      close: ['Keep up the great work 💪', 'Smooth runs for Douroub Fleet ✨', 'Stay sharp 😄', 'Watching the fleet for you 🤖', 'Coffee break soon? ☕'],
      lunch: ['It\'s lunchtime 🍽️! Step away from the screen for 20 min — the trucks are in good hands!'],
      end_shift: ['Past 4:00 PM 🕓! Great job today — have a safe drive home 🚗✨'],
      late_work: ['Still online at {h}:00?! The GPS is watching the fleet, get some rest!'],
      cold_night: ['It\'s {h}:00 at night 🌙! Working the late shift — stay warm and strong 💪'],
      sat_morning: ['Psst 👀 Working early on a Saturday morning?! Respect for the dedication 😂👏'],
      friday: ['Happy Friday 🕌✨! Wishing you a peaceful and restful day!'],
      morning: ['Good morning ☀️! Coffee ready? The Douroub fleet is already rolling!'],
      thursday: ['It\'s Thursday 🎉! Weekend is right around the corner — finish strong!'],
      sunday: ['Happy Sunday ☕! Fresh week ahead — Douroub AI is here to back you up!'],
      speeding: ['🏎️😂 Driving a Ferrari or a heavy truck?! {t} is doing {s} km/h near {p} — a calm call to slow down!'],
      site_douroub: ['🚛 {t} arrived safely at {p} — ready for document check or next dispatch ✨'],
      workshop_long: ['🔧 {t} has been in the workshop ({p}) for {hr}h — worth checking release time!'],
      site_stuck: ['⏳ {t} has been parked at {p} for {hr}h — check loading status or driver availability.'],
      refuel: ['⛽ {t} just refueled near {p} — check the fuel log for recorded liters.'],
      vidange: ['🛢️ Oil change / recurring maintenance reminder due for {t}!'],
      gps_dead: ['📡 {t} GPS signal has been frozen near {p} — check tracker unit or SIM card.'],
      motivation: ['👏 The fleet is running like clockwork today — clean operations!'],
      sahara_hint: [
        '🏜️ Sahara Tip (RN3 Biskra–Touggourt–Hassi Messaoud): blow out air filters & radiators after sandstorms to prevent overheating and excess fuel burn.',
        '🔥 45°C+ Southern Asphalt: check cold tire pressure in the morning to avoid blowouts on El Oued / Ouargla / Adrar runs.',
        '💨 Turbo Care: idle the engine for 2 minutes after heavy climbs (El Kantara / Laghouat) before shutting down.'
      ],
      truck_trailer_tip: [
        '🚛 Tractor & Trailer Tip: grease the fifth-wheel plate every 15 days to protect the kingpin on long-haul routes.',
        '⛽ Fuel Savings: idling a heavy truck burns 2.5–3.5 L/h — cutting engine on >5 min stops saves thousands of liters/year.',
        '🛞 Trailer axle alignment + tire rotation can cut diesel consumption by up to 8% and extend tire life by +20,000 km.'
      ]
    }
  };

  const PRO_BANK = {
    ar: {
      speeding: ['تنبيه سرعة: الشاحنة {t} تسير بـ {s} km/h قرب {p}. يُنصح بالتنبيه الهادئ للسائق.', 'متابعة سرعة: {t} سجّلت {s} km/h ({p}) — تحقق من حالة الطريق مع السائق.'],
      site_douroub: ['وصول مؤكّد: الشاحنة {t} دخلت إلى {p}. جاهزة للاستلام أو التوجيه القادم.', 'تحديث ميداني: {t} وصلت إلى {p} — يمكن مراجعة وصل التسليم والجاهزية.'],
      workshop_long: ['متابعة الورشة: الشاحنة {t} متوقفة في {p} منذ {hr} ساعات — يُنصح بالتحقق من موعد الخروج.', 'تحديث صيانة: {t} في {p} ({hr} ساعات) — مراجعة حالة الأشغال مطلوبة.'],
      site_stuck: ['تنبيه توقّف: الشاحنة {t} ثابتة في {p} منذ {hr} ساعات — تحقق من التحميل أو السائق.', 'متابعة جاهزية: {t} متوقفة منذ {hr} ساعات في {p}.'],
      refuel: ['تزويد وقود: تسجيل عملية تعبئة للشاحنة {t} قرب {p} — مراجعة الكمية متاحة في سجل الوقود.', 'متابعة مازوت: {t} في محطة قرب {p} — تم التحديث الآلي.'],
      vidange: ['تذكير صيانة: الشاحنة {t} وصلت إلى موعد الفيدونج أو القاعدة الدورية.', 'أولوية صيانة: يُنصح ببرمجة الفيدونج للشاحنة {t} قريباً.'],
      gps_dead: ['فحص تقني GPS: إشارة الشاحنة {t} متوقفة قرب {p} — يرجى فحص الجهاز أو الشريحة.'],
      motivation: ['ملخص تشغيلي: الأسطول يعمل بانتظام تام. المساعد الذكي جاهز لأي تحليل أو تقرير.', 'متابعة الأسطول مستقرة اليوم — كل المؤشرات تحت المراقبة المباشرة.'],
      sahara_hint: [
        '🏜️ توصية تشغيلية للصحراء (بسكرة–حاسي مسعود–أدرار): تنظيف فلتر الهواء والرادياتور بعد الرياح الرملية وفحص ضغط الإطارات صباحاً يقللان الأعطال بنسبة كبيرة.',
        '🔧 صيانة وقائية للجنوب: تفريغ فاصل الماء في نظام الوقود أسبوعياً وترك التوربو يبرد دقيقتين بعد الأحمال الثقيلة يحميان المحرك.'
      ],
      truck_trailer_tip: [
        '🚛 توصية تقنية (شاحنات ومقطورات): تشحيم السيلات كل 15 يوماً وفحص موازنة محاور المقطورة يخفضان استهلاك الوقود حتى 8%.',
        '⛽ ترشيد الوقود: تقليل زمن الدوران المتوقف (Ralenti ~3 لتر/ساعة) واستعمال الفرملة بالمحرك في المنحدرات يطيلان عمر المكابح ويوفران التكاليف.'
      ]
    },
    fr: {
      speeding: ['Alerte vitesse : {t} roule à {s} km/h près de {p}. Un appel préventif au chauffeur est recommandé.'],
      site_douroub: ['Arrivée confirmée : {t} vient d\'entrer sur {p}. Prêt pour contrôle BL / prochaine affectation.'],
      workshop_long: ['Suivi atelier : {t} immobilisé à {p} depuis {hr}h — vérifier le délai de sortie.'],
      site_stuck: ['Immobilisation détectée : {t} stationné à {p} depuis {hr}h — vérifier chargement / chauffeur.'],
      refuel: ['Ravitaillement : {t} en plein carburant près de {p} — suivi enregistré.'],
      vidange: ['Échéance maintenance : vidange / règle récurrente à planifier pour {t}.'],
      gps_dead: ['Diagnostic GPS : signal figé sur {t} près de {p} — vérifier boîtier / SIM.'],
      motivation: ['Point opérationnel : la flotte tourne de manière stable. Douroub AI prêt pour vos analyses.'],
      sahara_hint: [
        '🏜️ Recommandation Sahara (RN3 / Grand Sud) : soufflage filtre à air après vent de sable + contrôle pression pneus à froid réduisent fortement les pannes.',
        '🔧 Préventif Sud : purge hebdomadaire du séparateur d\'eau carburant et 2 min de refroidissement turbo après forte charge.'
      ],
      truck_trailer_tip: [
        '🚛 Recommandation Tracteurs & Remorques : graissage sellette tous les 15j + contrôle flexibles air/EBS + parallélisme essieux (-8% gasoil).',
        '⛽ Efficacité Flotte : limiter le ralenti moteur (~3 L/h) et privilégier le ralentisseur moteur en descente.'
      ]
    },
    en: {
      speeding: ['Speed alert: {t} is traveling at {s} km/h near {p}. A calm preventive call to the driver is advised.'],
      site_douroub: ['Confirmed arrival: {t} entered {p}. Ready for BL check / next dispatch.'],
      workshop_long: ['Workshop follow-up: {t} has been at {p} for {hr}h — verify release ETA.'],
      site_stuck: ['Immobilization alert: {t} parked at {p} for {hr}h — verify loading or driver status.'],
      refuel: ['Fuel update: {t} refueled near {p} — logged in fuel history.'],
      vidange: ['Maintenance due: oil change or recurring rule scheduled for {t}.'],
      gps_dead: ['GPS diagnostic: frozen signal on {t} near {p} — inspect GPS box / SIM.'],
      motivation: ['Operations update: fleet running smoothly. Douroub AI is ready for your reports.'],
      sahara_hint: ['🏜️ Sahara Operations Tip: blow out air filters after sandstorms and inspect cold tire pressure before southern runs.'],
      truck_trailer_tip: ['🚛 Fleet Maintenance Tip: grease fifth-wheel every 15 days and align trailer axles to save up to 8% diesel.']
    }
  };

  function pickMsg(cat, vars) {
    const dLang = detectLang();
    const lang = (dLang === 'fr' || dLang === 'en') ? dLang : 'ar';
    const usePlayful = brain.tone !== 'serious' && (brain.tone === 'fun' || (brain.humorAffinity || 0.15) >= 0.28 || (cat === 'ambiance' && Math.random() < (brain.humorAffinity || 0.15)));
    const b = BANK[lang] || BANK.fr;
    const pb = PRO_BANK[lang] || PRO_BANK.fr;
    const rawName = getUserName();
    const n = localizeName(rawName, lang);
    const list = (!usePlayful && pb[cat]) ? pb[cat] : (b[cat] || pb.motivation || b.motivation);
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    let txt = '';
    for (let tries = 0; tries < 6; tries++) {
      const o = pick(b.open), body = pick(list), c = pick(b.close);
      const sep = lang === 'ar' ? '، ' : ' — ';
      const raw = !usePlayful ? ((n && lang === 'ar') ? (n + ' — ' + body) : body) : (o + sep + body + ' ' + c);
      const filled = raw
        .replace(/\{n\}/g, n || (lang === 'ar' ? 'صاحبي' : ''))
        .replace(/\{t\}/g, (vars && vars.truck) || '')
        .replace(/\{s\}/g, String((vars && vars.speed) || ''))
        .replace(/\{p\}/g, (vars && vars.place) || '')
        .replace(/\{hr\}/g, String((vars && vars.hours) || '3'))
        .replace(/\{h\}/g, String(new Date().getHours()))
        .replace(/\s+/g, ' ').replace(/،\s*،/g, '،').trim();
      const hash = filled.slice(0, 48);
      if (brain.recentHashes.indexOf(hash) < 0 || tries === 5) {
        brain.recentHashes = brain.recentHashes.slice(-40).concat([hash]);
        txt = filled;
        break;
      }
    }
    return txt;
  }

  // Audio System (soft pleasant chime)
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;
  function getAudioCtx() { if (!audioCtx) { try { audioCtx = new AudioCtx(); } catch (e) {} } return audioCtx; }
  function playNotifSound(severity) {
    const ctx = getAudioCtx(); if (!ctx) return;
    if (localStorage.getItem('fleet_notif_sound') === 'none' || localStorage.getItem('fleet_notif_muted') === 'true') return;
    const t = ctx.currentTime;
    const tone = (freq, vol, s, dur) => {
      try {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.connect(g); g.connect(ctx.destination);
        osc.type = 'sine'; osc.frequency.setValueAtTime(freq, t + s);
        g.gain.setValueAtTime(0, t + s); g.gain.linearRampToValueAtTime(vol, t + s + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + s + dur);
        osc.start(t + s); osc.stop(t + s + dur + 0.08);
      } catch (_) {}
    };
    if (severity === 'critical') { tone(520, 0.09, 0, 0.18); tone(420, 0.09, 0.16, 0.24); }
    else if (severity === 'fun') { tone(660, 0.05, 0, 0.12); tone(880, 0.05, 0.11, 0.16); }
    else { tone(780, 0.06, 0, 0.16); }
  }

  async function requestNotifPermission() {
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) {} }
  }
  function showBrowserNotif(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title, { body: body || '', silent: true, tag: 'fleet-' + Date.now() }); } catch (e) {}
    }
  }

  function canonicalCat(type, title) {
    const s = String(type || '') + ' ' + String(title || '');
    if (/speed|vitess|سرعة/i.test(s)) return 'speeding';
    if (/refuel|gasoil|plein|fuel|مازوت/i.test(s)) return 'refuel';
    if (/workshop|atelier|vidang|maint|ورشة|فيدونج/i.test(s)) return /long|s(?:ou|wa)a|سوايع|3h/i.test(s) ? 'workshop_long' : 'vidange';
    if (/stuck|habs|حابس|immob/i.test(s)) return 'site_stuck';
    if (/douroub|site_douroub|park|مقر|سيت دروب/i.test(s)) return 'site_douroub';
    if (/gps|dead|coup|signal|مجم/i.test(s)) return 'gps_dead';
    if (/zone|entry|enter/i.test(s)) return 'zone_entry';
    return String(type || 'info').toLowerCase();
  }
  function extractTruck(data) {
    if (data && data.truck) return String(data.truck).toUpperCase();
    const m = (String((data && data.title) || '') + ' ' + String((data && data.body) || '')).match(/\bT\s*\d{2,4}\b/i);
    return m ? m[0].replace(/\s+/g, '').toUpperCase() : '';
  }
  function isDuplicateEvent(cat, truck) {
    const key = cat + '|' + (truck || 'GLOBAL');
    const now = Date.now(), prev = Number(brain.seenTs[key] || 0);
    if (prev && (now - prev) < 30 * 60000) return true; // Strict 30-min cross-system dedup!
    brain.seenTs[key] = now;
    const keys = Object.keys(brain.seenTs);
    if (keys.length > 120) keys.slice(0, 40).forEach((k) => delete brain.seenTs[k]);
    saveBrain();
    return false;
  }

  let _queue = [], _busy = false, _timer = null;
  const DURATION = 7500;
  function _anchor() {
    let el = document.getElementById('fleetToastAnchor');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fleetToastAnchor';
      el.style.cssText = 'position:fixed;top:20px;right:20px;z-index:9999998;width:365px;max-width:92vw;pointer-events:none;';
      document.body.appendChild(el);
    }
    return el;
  }
  function _next() { if (_busy || !_queue.length) return; _busy = true; _show(_queue.shift()); }

  function _show(item) {
    const anchor = _anchor();
    document.getElementById('fleetActiveToast')?.remove();
    const { title, body, severity, category, truck, prompt } = item;
    const curLang = detectLang();
    const isAr = curLang === 'ar' || /[\u0600-\u06FF]/.test(String(body || title || ''));
    const col = severity === 'critical' ? '#ef4444' : (severity === 'warning' ? '#f59e0b' : (severity === 'fun' ? '#8b5cf6' : '#2563eb'));
    const likeLbl = curLang === 'ar' ? '👍 عجبني هذا' : (curLang === 'en' ? '👍 I like this' : '👍 J\'aime ça');
    const dislikeLbl = curLang === 'ar' ? '👎 ما تزيدش توريني كيما هذا' : (curLang === 'en' ? '👎 Don\'t show like this' : '👎 Ne plus voir ça');
    const askLbl = curLang === 'ar' ? '🤖 اسأل IA' : (curLang === 'en' ? '🤖 Ask AI' : '🤖 IA');
    const langFlag = curLang === 'ar' ? '🇩🇿 AR' : (curLang === 'en' ? '🇬🇧 EN' : '🇫🇷 FR');
    const el = document.createElement('div');
    el.id = 'fleetActiveToast';
    el.dir = isAr ? 'rtl' : 'ltr';
    el.style.cssText = 'pointer-events:auto;background:var(--bg-surface,#ffffff);color:var(--text-primary,#0f172a);border:1.5px solid ' + col + '55;border-' + (isAr ? 'right' : 'left') + ':5px solid ' + col + ';border-radius:14px;padding:12px 14px 10px;box-shadow:0 14px 40px rgba(15,23,42,0.28);overflow:hidden;position:relative;animation:_tSI .28s cubic-bezier(.16,1,.3,1);';
    el.innerHTML =
      '<div style="display:flex;align-items:flex-start;gap:10px;">' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="font-weight:800;font-size:12.5px;color:' + col + ';display:flex;align-items:center;gap:6px;justify-content:space-between;">' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + title + '</span>' +
            '<span style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0">' +
              '<button id="ftLang" title="Changer la langue / تبديل اللغة" style="padding:1px 6px;border-radius:999px;border:1px solid rgba(100,116,139,.35);background:rgba(100,116,139,.1);color:var(--text-primary,#0f172a);font-size:10px;font-weight:800;cursor:pointer;">' + langFlag + '</button>' +
              '<button id="ftClose" style="background:none;border:none;color:var(--text-muted,#64748b);cursor:pointer;font-size:16px;line-height:1;">×</button>' +
            '</span>' +
          '</div>' +
          (body ? '<div style="font-size:12.5px;color:var(--text-primary,#0f172a);margin-top:4px;line-height:1.48;font-weight:600;">' + body + '</div>' : '') +
          '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;">' +
            '<button id="ftLike" style="padding:3px 9px;border-radius:999px;border:1px solid rgba(16,185,129,.4);background:rgba(16,185,129,.12);color:#059669;font-size:11px;font-weight:800;cursor:pointer;">' + likeLbl + '</button>' +
            '<button id="ftDislike" style="padding:3px 9px;border-radius:999px;border:1px solid rgba(239,68,68,.35);background:rgba(239,68,68,.08);color:#dc2626;font-size:11px;font-weight:700;cursor:pointer;">' + dislikeLbl + '</button>' +
            (truck ? '<button id="ftMap" style="padding:3px 9px;border-radius:999px;border:1px solid rgba(37,99,235,.35);background:rgba(37,99,235,.1);color:#1d4ed8;font-size:11px;font-weight:800;cursor:pointer;">🗺️ ' + truck + '</button>' : '') +
            '<button id="ftAsk" style="padding:3px 9px;border-radius:999px;border:1px solid rgba(124,58,237,.35);background:rgba(124,58,237,.1);color:#7c3aed;font-size:11px;font-weight:800;cursor:pointer;">' + askLbl + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div id="ftBar" style="position:absolute;bottom:0;left:0;height:3px;background:' + col + ';width:100%;transition:width ' + DURATION + 'ms linear;"></div>';
    anchor.appendChild(el);
    if (!document.getElementById('_ftKF')) {
      const s = document.createElement('style'); s.id = '_ftKF';
      s.textContent = '@keyframes _tSI{from{opacity:0;transform:translateX(100%) scale(.94)}to{opacity:1;transform:translateX(0) scale(1)}} @keyframes _tSO{from{opacity:1;transform:translateX(0)}to{opacity:0;transform:translateX(110%)}}';
      document.head.appendChild(s);
    }
    requestAnimationFrame(() => { const b = document.getElementById('ftBar'); if (b) b.style.width = '0%'; });
    const dismiss = () => { clearTimeout(_timer); el.style.animation = '_tSO .2s ease forwards'; setTimeout(() => { el.remove(); _busy = false; _next(); }, 200); };
    el.addEventListener('mouseenter', () => clearTimeout(_timer));
    el.addEventListener('mouseleave', () => { _timer = setTimeout(dismiss, 3200); });
    document.getElementById('ftClose').onclick = dismiss;
    document.getElementById('ftLang').onclick = () => {
      const nextLang = curLang === 'ar' ? 'fr' : (curLang === 'fr' ? 'en' : 'ar');
      setLanguage(nextLang);
      dismiss();
      const conf = nextLang === 'ar' ? '🇩🇿 تم تحويل الإشعارات والمساعد للعربية / الدارجة!' : (nextLang === 'en' ? '🇬🇧 Notifications & AI switched to English!' : '🇫🇷 Notifications & IA passées en Français !');
      setTimeout(() => emitUnified('info', { title: '🌍 Douroub FleetOS', body: conf, severity: 'info' }, 'lang_switch'), 260);
    };
    document.getElementById('ftLike').onclick = () => { recordLike(category); playNotifSound('fun'); dismiss(); };
    document.getElementById('ftDislike').onclick = () => { recordDislike(category); dismiss(); };
    if (truck && document.getElementById('ftMap')) {
      document.getElementById('ftMap').onclick = () => {
        trackTruckInspect(truck);
        if (window.ui && ui.switchTab) ui.switchTab('mapSection');
        setTimeout(() => { if (window.MapPlus && MapPlus.isolateByNames) MapPlus.isolateByNames([truck]); }, 350);
        dismiss();
      };
    }
    document.getElementById('ftAsk').onclick = () => {
      if (window.DouroubAI && DouroubAI.openWithPrompt) DouroubAI.openWithPrompt(prompt || body || title);
      dismiss();
    };
    _timer = setTimeout(dismiss, DURATION);
  }

  function isUserTyping() {
    try {
      const ae = document.activeElement;
      return !!(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable));
    } catch (_) { return false; }
  }
  let _activeTabId = 'dashboard', _activeTabSince = Date.now();
  function trackTruckInspect(truckName) {
    const k = String(truckName || '').replace(/\s+/g, '').toUpperCase();
    if (!k) return;
    brain.truckFocus[k] = (brain.truckFocus[k] || 0) + 1;
    saveBrain();
  }
  function analyzeUserChat(text) {
    const s = String(text || '').trim();
    if (!s) return brain.humorAffinity;
    brain.chatSamples = (brain.chatSamples || 0) + 1;
    const hr = String(new Date().getHours());
    brain.activeHours[hr] = (brain.activeHours[hr] || 0) + 1;

    // 1. Live Language Behavior Detection & Auto-Alignment
    const hasAr = /[\u0600-\u06FF]/.test(s);
    const isEn = !hasAr && /\b(where|what|how|show|list|trucks?|fuel|oil|please|force|arabic|french|english|report|alert|notif)\b/i.test(s) && !/\b(où|combien|camion|gasoil|vidange|merci|donne|bonjour)\b/i.test(s);
    const detectedChatLang = hasAr ? 'ar' : (isEn ? 'en' : 'fr');
    brain.langSignals[detectedChatLang] = (brain.langSignals[detectedChatLang] || 0) + 1;
    // Direct explicit chat instruction to switch language (instant zero-latency sync!)
    if (/(?:force|met[sz]?|change|switch|بدل|خلي|فرض|رجع).{0,25}(?:arab|darija|عربي|دارج)/i.test(s)) {
      setLanguage('ar');
    } else if (/(?:force|met[sz]?|change|switch|بدل|خلي).{0,25}(?:fran[cç]|فرنسي)/i.test(s)) {
      setLanguage('fr');
    } else if (/(?:force|met[sz]?|change|switch|بدل|خلي).{0,25}(?:engl|انجليز|إنجليز)/i.test(s)) {
      setLanguage('en');
    } else if (!localStorage.getItem('fleet_preferred_lang')) {
      brain.lang = detectedChatLang;
    }

    // 2. Tone & Style Adaptation
    const isPlayful = /\b(lol|mdr|haha|hehe|xd|ptdr|lmfao)\b|[😂🤣😄😆😜😉]|هههه|نكت|مزح|ضحك/i.test(s);
    const isFormal = /\b(rapport|audit|kpi|direction|facture|urgent|excel|pdf|dossier|chassis|immatriculation|maintenance|vidange|planning)\b|تقرير|إدارة|عاجل|ملف|صيانة/i.test(s);
    if (isPlayful) {
      brain.playfulChats = (brain.playfulChats || 0) + 1;
      brain.humorAffinity = Math.min(0.55, Math.round(((brain.humorAffinity || 0.15) + 0.09) * 100) / 100);
      brain.dailyJokeCap = Math.min(50, (brain.dailyJokeCap || 20) + 2);
    } else if (isFormal) {
      brain.formalChats = (brain.formalChats || 0) + 1;
      brain.humorAffinity = Math.max(0.05, Math.round(((brain.humorAffinity || 0.15) - 0.03) * 100) / 100);
    }

    // 3. Truck & Domain Focus Tracking
    const trucks = s.match(/\bT\s*\d{2,4}\b/gi) || [];
    trucks.forEach((tr) => { const k = tr.replace(/\s+/g, '').toUpperCase(); brain.truckFocus[k] = (brain.truckFocus[k] || 0) + 1; });
    if (/vidang|maint|pneu|frein|panne|atelier|صيانة|فيدونج/i.test(s)) brain.tabHits.maintenance = (brain.tabHits.maintenance || 0) + 1;
    if (/chauffeur|dispo|mission|remorq|transport|شوفور|شوافر|سائق/i.test(s)) brain.tabHits.transport = (brain.tabHits.transport || 0) + 1;
    if (/gasoil|fuel|plein|station|مازوت/i.test(s)) brain.tabHits.fuel = (brain.tabHits.fuel || 0) + 1;
    if (/sahara|biskra|touggourt|ouargla|hassi|el oued|adrar|صحرا|بسكرة|ورقلة|حاسي/i.test(s)) brain.tabHits.sahara = (brain.tabHits.sahara || 0) + 1;
    saveBrain();
    return brain.humorAffinity;
  }
  function trackTabVisit(tabId) {
    if (!tabId) return;
    const now = Date.now();
    if (_activeTabId && now > _activeTabSince) {
      const delta = Math.min(30 * 60000, now - _activeTabSince);
      brain.tabDwellMs[_activeTabId] = (brain.tabDwellMs[_activeTabId] || 0) + delta;
    }
    _activeTabId = tabId;
    _activeTabSince = now;
    brain.tabHits[tabId] = (brain.tabHits[tabId] || 0) + 1;
    saveBrain();
  }
  function getBehaviorProfile() {
    const topTabs = Object.entries(brain.tabHits || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => ({ tab: k, hits: v, dwellSec: Math.round((brain.tabDwellMs[k] || 0) / 1000) }));
    const topTrucks = Object.entries(brain.truckFocus || {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => ({ truck: k, hits: v }));
    const aff = Number(brain.humorAffinity || 0.15);
    const styleLabel = aff <= 0.10 ? 'Corporate Strict' : (aff < 0.28 ? 'Exécutif Pro' : 'Dynamique & Expressif');
    return {
      language: detectLang(),
      langSignals: brain.langSignals || { ar: 0, fr: 0, en: 0 },
      tone: brain.tone, humorAffinity: aff, styleLabel,
      chatSamples: brain.chatSamples || 0, playfulChats: brain.playfulChats || 0, formalChats: brain.formalChats || 0,
      likedCats: brain.likedCats || [], mutedCats: brain.mutedCats || [],
      catScores: brain.catScores || {}, topTabs, topTrucks
    };
  }
  function resetBehaviorProfile() {
    brain.humorAffinity = 0.15; brain.tone = 'executive'; brain.chatSamples = 0; brain.playfulChats = 0; brain.formalChats = 0;
    brain.tabHits = {}; brain.tabDwellMs = {}; brain.truckFocus = {}; brain.mutedCats = []; brain.likedCats = [];
    brain.catScores = {}; brain.dismissCounts = {}; brain.activeHours = {};
    saveBrain();
  }

  function recordLike(category) {
    const cat = String(category || 'ambiance');
    brain.laughs = (brain.laughs || 0) + 1;
    brain.catScores[cat] = (brain.catScores[cat] || 0) + 2;
    if (brain.likedCats.indexOf(cat) < 0) brain.likedCats.push(cat);
    brain.mutedCats = brain.mutedCats.filter((x) => x !== cat);
    brain.humorAffinity = Math.min(0.55, Math.round(((brain.humorAffinity || 0.15) + 0.05) * 100) / 100);
    brain.dailyJokeCap = Math.min(50, 20 + Math.floor(brain.laughs * 1.5));
    saveBrain();
    return { cat, score: brain.catScores[cat], liked: true };
  }
  function recordDislike(category) {
    const cat = String(category || 'ambiance');
    brain.dismissCounts[cat] = (brain.dismissCounts[cat] || 0) + 1;
    brain.catScores[cat] = (brain.catScores[cat] || 0) - 3;
    brain.likedCats = brain.likedCats.filter((x) => x !== cat);
    if (brain.mutedCats.indexOf(cat) < 0) brain.mutedCats.push(cat);
    brain.humorAffinity = Math.max(0.02, Math.round(((brain.humorAffinity || 0.15) - 0.04) * 100) / 100);
    brain.dailyJokeCap = Math.max(5, (brain.dailyJokeCap || 20) - 2);
    saveBrain();
    return { cat, score: brain.catScores[cat], muted: true };
  }
  function recordLaugh() { recordLike('ambiance'); return brain.dailyJokeCap; }
  function recordDismiss(category) {
    const cat = String(category || 'ambiance');
    brain.dismissCounts[cat] = (brain.dismissCounts[cat] || 0) + 1;
    brain.humorAffinity = Math.max(0.02, Math.round(((brain.humorAffinity || 0.15) - 0.05) * 100) / 100);
    brain.dailyJokeCap = Math.max(5, (brain.dailyJokeCap || 20) - 2);
    if (brain.dismissCounts[cat] >= 3 && brain.mutedCats.indexOf(cat) < 0) brain.mutedCats.push(cat);
    saveBrain();
    return { cat, count: brain.dismissCounts[cat], muted: brain.mutedCats.indexOf(cat) >= 0 };
  }

  const _origPush = window.pushNotification;
  function emitUnified(type, data, source) {
    const d = data || {};
    const cat = canonicalCat(type, d.title || d.body);
    const truck = extractTruck(d);
    const prefs = JSON.parse(localStorage.getItem('fleet_notif_prefs') || '{}');
    if (source !== 'lang_switch' && (prefs[type] === false || prefs[cat] === false || brain.mutedCats.indexOf(cat) >= 0)) return false;
    if (localStorage.getItem('fleet_notif_muted') === 'true') return false;
    if (cat !== 'ambiance' && source !== 'lang_switch' && isDuplicateEvent(cat, truck)) return false;

    if (cat === 'ambiance' && isUserTyping()) return false;
    // STRICT LANGUAGE ENFORCEMENT: if user chose Arabic/French/English and an incoming alert for a known category arrived in the wrong language, localize it immediately!
    const curLang = detectLang();
    const knownLocalizedCats = ['speeding', 'site_douroub', 'workshop_long', 'site_stuck', 'refuel', 'vidange', 'gps_dead', 'sahara_hint', 'truck_trailer_tip'];
    const rawBody = String(d.body || '');
    const bodyHasAr = /[\u0600-\u06FF]/.test(rawBody);
    const wrongLang = knownLocalizedCats.includes(cat) && (
      (curLang === 'ar' && rawBody && !bodyHasAr) ||
      (curLang !== 'ar' && rawBody && bodyHasAr)
    );
    const useWitty = (brain.tone !== 'serious' || wrongLang) && knownLocalizedCats.includes(cat);
    const finalBody = (!wrongLang && source === 'ai' && rawBody)
      ? rawBody
      : (useWitty ? pickMsg(cat, { truck, speed: d.speed || '', place: d.place || d.location || '', hours: d.hours || 3 }) : rawBody);
    const finalTitle = d.title || (cat === 'ambiance' ? '🤖 Douroub AI' : ('🔔 ' + (truck ? truck + ' · ' : '') + cat.toUpperCase()));
    if (_origPush && source !== 'orig') _origPush(type, Object.assign({}, d, { title: finalTitle, body: finalBody }));
    playNotifSound(d.severity || (cat === 'ambiance' ? 'fun' : 'info'));
    _queue.push({ title: finalTitle, body: finalBody, severity: d.severity || 'info', category: cat, truck, prompt: d.prompt || '' });
    _next();
    showBrowserNotif(finalTitle, finalBody);
    return true;
  }

  window.pushNotification = function (type, data) { return emitUnified(type, data, 'legacy'); };

  function pickTimeAmbianceCat(now) {
    const dt = now || new Date();
    const h = dt.getHours(), d = dt.getDay();
    const r = Math.random();
    if (r < 0.24) return 'sahara_hint';
    if (r < 0.46) return 'truck_trailer_tip';
    if (d === 6 && h >= 6 && h <= 11) return 'sat_morning';
    if (d === 5 && h >= 8 && h <= 16) return 'friday';
    if (h >= 12 && h < 14) return 'lunch';
    if (h >= 16 && h < 17) return 'end_shift';
    if (h >= 21 || h < 5) return 'cold_night';
    if (h >= 18 && h < 21) return 'late_work';
    if (h >= 7 && h < 10) return d === 0 ? 'sunday' : (d === 4 ? 'thursday' : 'morning');
    return 'motivation';
  }

  function currentIsoWeekKey(dt) {
    const d = dt ? new Date(dt) : new Date();
    const jan1 = new Date(d.getFullYear(), 0, 1);
    const wk = Math.ceil((((d - jan1) / 86400000) + jan1.getDay() + 1) / 7);
    return d.getFullYear() + '-W' + wk;
  }

  async function triggerWeeklyFeedback(force) {
    try {
      const wkKey = currentIsoWeekKey();
      if (!force && brain.lastWeeklyKey === wkKey) return false;
      let total = 0, moving = 0, overdue = 0, gpsCut = 0, critFuel = 0;
      try {
        const ac = localStorage.getItem('fleet_access_code') || localStorage.getItem('fleetAccessCode') || '';
        const res = await fetch('/api/ai/pulse', { headers: ac ? { 'x-access-code': ac } : {} });
        if (res && res.ok) {
          const p = await res.json();
          total = Number(p.total || 0); moving = Number(p.moving || 0);
          overdue = Number(p.vidangeOverdueCount || (Array.isArray(p.overdue) ? p.overdue.length : 0) || 0);
          gpsCut = Number(p.gpsCutCount || (Array.isArray(p.gpsCut) ? p.gpsCut.length : 0) || 0);
          critFuel = Number(p.criticalFuelCount || 0);
        }
      } catch (_) {}
      if (!total && window.app && Array.isArray(window.app.trucks)) {
        total = window.app.trucks.length;
        moving = window.app.trucks.filter((t) => Number(t.speed || 0) > 2).length;
      }
      const dLang = detectLang();
      const lang = (dLang === 'fr' || dLang === 'en') ? dLang : 'ar';
      const gpsOkPct = total > 0 ? Math.max(0, Math.round(((total - gpsCut) / total) * 100)) : 100;
      const vidOkPct = total > 0 ? Math.max(0, Math.round(((total - overdue) / total) * 100)) : 100;
      const n = localizeName(getUserName(), lang);
      const title = lang === 'fr' ? '📊 Bilan Hebdo — Douroub FleetOS' : (lang === 'en' ? '📊 Weekly Fleet Feedback — Douroub' : '📊 التقييم الأسبوعي لأسطول دروب');
      const body = lang === 'fr'
        ? (total > 0
            ? 'Bravo ' + (n || 'l\'équipe') + ' ! Flotte : ' + total + ' camions (' + moving + ' en route) · GPS actif ' + gpsOkPct + '% · Vidanges conformes ' + vidOkPct + '%' + (overdue ? ' (' + overdue + ' à planifier)' : '') + (critFuel ? ' · ' + critFuel + ' carburant bas' : '') + '. Cliquez pour le rapport complet IA !'
            : 'Nouvelle semaine au top ' + (n || '') + ' ! Cliquez pour générer le rapport hebdomadaire complet (KPIs chauffeurs, vidanges, gasoil).')
        : (lang === 'en'
            ? (total > 0
                ? 'Great work ' + (n || 'team') + '! Fleet: ' + total + ' trucks (' + moving + ' moving) · GPS online ' + gpsOkPct + '% · Oil compliance ' + vidOkPct + '%' + (overdue ? ' (' + overdue + ' due)' : '') + (critFuel ? ' · ' + critFuel + ' low fuel' : '') + '. Click for the full AI weekly report!'
                : 'Strong new week ' + (n || '') + '! Click to generate your full weekly fleet report (drivers, oil changes, fuel).')
            : (total > 0
                ? 'يعطيك الصحة ' + (n || 'الفريق') + ' 💪 ملخص الأسبوع: ' + total + ' شاحنة (' + moving + ' في الطريق) · GPS سليم ' + gpsOkPct + '% · التزام الفيدونج ' + vidOkPct + '%' + (overdue ? ' (' + overdue + ' قريب/متأخر)' : '') + (critFuel ? ' · ' + critFuel + ' مازوت منخفض' : '') + '. اضغط للتقرير الأسبوعي الكامل!'
                : 'أسبوع موفق ' + (n || '') + ' 🌟 اضغط هنا باش نوجدلك التقرير الأسبوعي الكامل للأسطول (فيدونج، مازوت، سواقين)!'));
      const prompt = lang === 'fr'
        ? 'Donne-moi le bilan hebdomadaire complet de notre flotte Douroub (disponibilité, vidanges, gasoil, GPS et points d\'amélioration)'
        : (lang === 'en'
            ? 'Give me the full weekly report and feedback for our Douroub fleet (availability, oil changes, fuel, GPS health, and key recommendations)'
            : 'اعطيني التقرير والتقييم الأسبوعي الكامل لأسطول دروب (الجاهزية، الفيدونج، استهلاك المازوت، حالة GPS وأهم التوصيات)');
      brain.lastWeeklyKey = wkKey;
      saveBrain();
      return emitUnified('weekly_feedback', { title, body, prompt, severity: 'info' }, 'ai');
    } catch (_) { return false; }
  }

  function pushSaharaTip() {
    const dLang = detectLang();
    const lang = (dLang === 'fr' || dLang === 'en') ? dLang : 'ar';
    const cat = Math.random() < 0.5 ? 'sahara_hint' : 'truck_trailer_tip';
    const title = cat === 'sahara_hint'
      ? (lang === 'fr' ? '🏜️ Conseil Sahara & Grand Sud' : (lang === 'en' ? '🏜️ Sahara & South Operations Tip' : '🏜️ نصيحة صحراوية — دروب'))
      : (lang === 'fr' ? '🚛 Info Tracteurs & Remorques' : (lang === 'en' ? '🚛 Tractor & Trailer Tip' : '🚛 معلومة شاحنات ومقطورات'));
    return emitUnified('ambiance', { title, body: pickMsg(cat, {}), severity: 'fun' }, 'ambiance');
  }

  function setLanguage(lg, skipAiSync) {
    const clean = (lg === 'fr' || lg === 'ar' || lg === 'en') ? lg : 'fr';
    brain.lang = clean;
    saveBrain();
    try {
      localStorage.setItem('fleet_preferred_lang', clean);
      localStorage.setItem('douroub_ai_lang', clean);
      const memRaw = localStorage.getItem('douroub_ai_user_memory_v1');
      const mem = memRaw ? JSON.parse(memRaw) : {};
      mem.preferredLang = clean;
      localStorage.setItem('douroub_ai_user_memory_v1', JSON.stringify(mem));
    } catch (_) {}
    if (!skipAiSync && window.FleetAIChat && typeof window.FleetAIChat.setLanguage === 'function') {
      try { window.FleetAIChat.setLanguage(clean, true); } catch (_) {}
    }
    return clean;
  }

  function isOnboardOpen() {
    try {
      const m = document.getElementById('notifOnboardModal');
      return !!(m && m.style.display && m.style.display !== 'none');
    } catch (_) { return false; }
  }

  function scheduleNextAmbiance() {
    if (brain.mutedCats.indexOf('ambiance') >= 0 || brain.tone === 'serious') return;
    const cap = Math.max(5, Math.min(50, brain.dailyJokeCap || 20));
    const avgGapMs = Math.max(6 * 60000, Math.round((10 * 3600000) / cap));
    const jitterMs = Math.round(avgGapMs * (0.55 + Math.random() * 0.9));
    setTimeout(() => {
      brain = loadBrain();
      if (brain.jokesToday < cap && brain.mutedCats.indexOf('ambiance') < 0 && brain.tone !== 'serious' && !document.hidden && !isOnboardOpen()) {
        brain.jokesToday++;
        saveBrain();
        const cat = pickTimeAmbianceCat(new Date());
        const dLang = detectLang();
        const lang = (dLang === 'fr' || dLang === 'en') ? dLang : 'ar';
        const title = cat === 'sahara_hint'
          ? (lang === 'fr' ? '🏜️ Conseil Sahara & Grand Sud' : (lang === 'en' ? '🏜️ Sahara & South Operations Tip' : '🏜️ نصيحة صحراوية — دروب'))
          : (cat === 'truck_trailer_tip'
            ? (lang === 'fr' ? '🚛 Info Tracteurs & Remorques' : (lang === 'en' ? '🚛 Tractor & Trailer Tip' : '🚛 معلومة شاحنات ومقطورات'))
            : '🤖 Douroub AI');
        emitUnified('ambiance', { title, body: pickMsg(cat, {}), severity: 'fun' }, 'ambiance');
      }
      scheduleNextAmbiance();
    }, jitterMs);
  }
  setTimeout(scheduleNextAmbiance, 45000);
  setTimeout(() => { if (!document.hidden && !isOnboardOpen()) triggerWeeklyFeedback(false); }, 90000);

  document.addEventListener('click', function _tabTrack(ev) {
    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-tab]') : null;
    if (btn && btn.getAttribute('data-tab')) trackTabVisit(btn.getAttribute('data-tab'));
  });
  document.addEventListener('click', function _rp() { requestNotifPermission(); document.removeEventListener('click', _rp); }, { once: true });

  window.FleetNotifications = {
    playSound: playNotifSound,
    requestPermission: requestNotifPermission,
    toggleMute: (m) => localStorage.setItem('fleet_notif_muted', m ? 'true' : 'false'),
    isMuted: () => localStorage.getItem('fleet_notif_muted') === 'true',
    ingestAiAlert: (ev) => emitUnified(ev.kind || 'ai', { title: '🤖 Douroub AI' + (ev.truck ? ' · ' + ev.truck : ''), body: ev.text || ev.body || '', truck: ev.truck || '', place: ev.place || '', speed: ev.speed || '', hours: ev.hours || '', prompt: ev.prompt || '', severity: ev.urgent ? 'critical' : 'info' }, 'ai'),
    recordLike, recordDislike, recordLaugh, recordDismiss, localizeName, pickMsg, pickTimeAmbianceCat,
    triggerWeeklyFeedback, pushSaharaTip, setLanguage, getLanguage: detectLang,
    analyzeUserChat, trackTabVisit, trackTruckInspect, getBehaviorProfile, resetBehaviorProfile,
    setTone: (t) => { brain.tone = ['serious', 'executive', 'fun'].includes(t) ? t : 'executive'; saveBrain(); },
    unmuteCategory: (c) => { brain.mutedCats = brain.mutedCats.filter((x) => x !== c); delete brain.dismissCounts[c]; saveBrain(); },
    getStats: () => Object.assign({}, brain, { behaviorProfile: getBehaviorProfile(), combinationsCount: BANK.ar.open.length * BANK.ar.close.length * Object.values(BANK.ar).filter(Array.isArray).reduce((s, a) => s + a.length, 0) }),
    clearSession: () => { brain.seenTs = {}; saveBrain(); _queue = []; _busy = false; document.getElementById('fleetActiveToast')?.remove(); }
  };
  window.FleetBehaviorEngine = {
    getProfile: getBehaviorProfile,
    analyzeChat: analyzeUserChat,
    recordLike,
    recordDislike,
    trackTab: trackTabVisit,
    trackTruck: trackTruckInspect,
    setLanguage,
    getLanguage: detectLang,
    reset: resetBehaviorProfile
  };

  console.log('🔔 Unified AI Smart Notification Hub V6.0 loaded');
})();

/* =============================================================
   DOUROUB FLEET V5.0 — DRIVER BEHAVIOR SCORING (AI ENHANCED)
   Evaluates driver performance based on multiple metrics
   ============================================================= */
(function() {
  'use strict';

  const API_HEADERS = () => ({ 'x-access-code': localStorage.getItem('fleetAccessCode') || '' });

  class DriverScoringEngine {
    constructor() {
      this.trucks = [];
      this.refuels = [];
      this.scores = [];
    }

    async loadData() {
      try {
        const [trucksRes, refuelsRes] = await Promise.all([
          fetch('/api/trucks', { headers: API_HEADERS() }),
          fetch('/api/refuels?limit=5000', { headers: API_HEADERS() })
        ]);
        if (trucksRes.ok) {
          const rawData = await trucksRes.json();
          const data = rawData.data || rawData;
          this.trucks = Array.isArray(data) ? data : Object.entries(data).map(([id, val]) => ({ ...val, id }));
        }
        if (refuelsRes.ok) this.refuels = await refuelsRes.json();
        console.log(`🏆 Driver Scoring: ${this.trucks.length} trucks loaded`);
      } catch(e) { console.error('Driver Scoring load error:', e); }
    }

    // ─── Calculate Score for a Single Truck ───
    calculateScore(truck) {
      const name = truck.truckName || truck.name || 'Unknown';
      const speed = truck.speed || 0;
      const fuelPercent = (truck.fuelPercentage !== undefined && !isNaN(truck.fuelPercentage))
        ? Number(truck.fuelPercentage)
        : ((truck.lastFuelPercent !== undefined && !isNaN(truck.lastFuelPercent)) ? Number(truck.lastFuelPercent) : 0);
      const attributes = truck.attributes || {};
      const ignition = attributes.ignition === true || (truck.params && (truck.params.io1 === '1' || truck.params.io1 === 1 || truck.params.acc === '1' || truck.params.acc === 1));
      
      const reasons = { speed: [], fuel: [], activity: [], night: [], maintenance: [] };

      // 1. SPEED BEHAVIOR (30%)
      let speedScore = 100;
      if (speed > 100) { speedScore = 20; reasons.speed.push("Vitesse critique (>100 km/h) détectée (-80 pts). Risque d'accident mortel."); }
      else if (speed > 90) { speedScore = 40; reasons.speed.push("Excès de vitesse majeur (>90 km/h) (-60 pts)."); }
      else if (speed > 80) { speedScore = 65; reasons.speed.push("Vitesse élevée (>80 km/h) (-35 pts)."); }
      else if (speed > 0) { reasons.speed.push("Vitesse réglementaire respectée. Conduite sûre."); }
      else { reasons.speed.push("Véhicule à l'arrêt, pas d'infraction de vitesse en cours."); }

      // 2. FUEL EFFICIENCY (25%)
      let fuelScore = 100;
      if (fuelPercent < 10) { fuelScore -= 60; reasons.fuel.push("Niveau de carburant critique (<10%). Risque immédiat de panne sèche et d'aspiration de résidus !"); }
      else if (fuelPercent < 20) { fuelScore -= 30; reasons.fuel.push("Niveau carburant bas (<20%). Remplissage recommandé."); }
      else { reasons.fuel.push("Niveau de carburant sécurisant et bien géré."); }
      
      const thirtyDaysAgo = Date.now() - (30 * 24 * 3600 * 1000);
      const myRefuels = this.refuels.filter(r => {
        const matchesTruck = r.truckName === name || r.truck === truck.id || String(r.deviceId) === String(truck.id);
        if (!matchesTruck) return false;
        const ts = new Date(r.timestamp || r.date || 0).getTime();
        return !ts || ts >= thirtyDaysAgo;
      });
      if (myRefuels.length > 5) {
         fuelScore -= 10;
         reasons.fuel.push("Remplissages inhabituellement fréquents détectés. Possible anomalie de consommation ou siphonage.");
      } else {
         reasons.fuel.push("Fréquence de remplissage cohérente avec l'utilisation.");
      }
      fuelScore = Math.max(0, fuelScore);

      // 3. ACTIVITY PATTERN (20%)
      let activityScore = 100;
      if (truck.isGpsCut) {
         activityScore -= 60;
         reasons.activity.push("Coupure brutale du GPS détectée ! Sabotage suspecté (-60 pts).");
      }
      if (speed === 0 && ignition) {
         activityScore -= 30;
         reasons.activity.push("Moteur tournant à l'arrêt de façon prolongée. Gaspillage de carburant et usure prématurée du moteur.");
      } else if (speed === 0 && !ignition) {
         reasons.activity.push("Véhicule stationné proprement avec moteur éteint (Éco-geste).");
      } else if (speed > 0) {
         reasons.activity.push("Véhicule en mouvement normal.");
      }
      activityScore = Math.max(0, activityScore);

      // 4. NIGHT DRIVING & FATIGUE (15%)
      let nightScore = 100;
      const hour = new Date().getHours();
      if (speed > 0 && (hour >= 23 || hour < 5)) {
         nightScore -= 50;
         reasons.night.push(`Conduite de nuit détectée à ${hour}h. Le risque de fatigue et de somnolence est multiplié par 4.`);
      } else {
         reasons.night.push("Conduite diurne respectée. Rythme circadien préservé.");
      }

      // 5. MAINTENANCE COMPLIANCE (10%)
      let maintScore = 100;
      reasons.maintenance.push("Aucune dégradation mécanique critique liée à la conduite immédiate détectée.");

      const total = Math.round(
        speedScore * 0.30 +
        fuelScore * 0.25 +
        activityScore * 0.20 +
        nightScore * 0.15 +
        maintScore * 0.10
      );

      let grade = 'F';
      if (total >= 90) grade = 'A';
      else if (total >= 75) grade = 'B';
      else if (total >= 60) grade = 'C';
      else if (total >= 45) grade = 'D';

      const gradeColors = { A: '#10b981', B: '#38bdf8', C: '#f59e0b', D: '#f97316', F: '#ef4444' };

      return {
        truckName: name,
        score: total,
        grade,
        gradeColor: gradeColors[grade],
        breakdown: { speed: speedScore, fuel: fuelScore, activity: activityScore, maintenance: maintScore, night: nightScore },
        reasons
      };
    }

    getFleetScores() {
      this.scores = this.trucks.map(t => this.calculateScore(t));
      this.scores.sort((a, b) => b.score - a.score);
      return this.scores;
    }

    getRadarChartData(truckScore) {
      return {
        labels: ['Vitesse', 'Carburant', 'Activité', 'Maintenance', 'Nuit'],
        datasets: [{
          label: truckScore.truckName,
          data: [
            truckScore.breakdown.speed,
            truckScore.breakdown.fuel,
            truckScore.breakdown.activity,
            truckScore.breakdown.maintenance,
            truckScore.breakdown.night
          ],
          backgroundColor: 'rgba(56,189,248,0.15)',
          borderColor: '#38bdf8',
          pointBackgroundColor: '#38bdf8',
          pointBorderColor: '#fff',
          pointRadius: 4
        }]
      };
    }

    renderScoreCard(score) {
      const ringPct = score.score / 100 * 283;
      
      const tooltipHtml = `
        <div class="score-tooltip">
            <h4 style="margin:0 0 10px 0; color:var(--text-primary); border-bottom:1px solid var(--border); padding-bottom:6px;">🧠 Analyse Détaillée de l'IA</h4>
            <div style="font-size:11px; margin-bottom:6px;"><strong style="color:#38bdf8;">🚗 Vitesse (${score.breakdown.speed}/100):</strong><br/> • ${score.reasons.speed.join('<br/> • ')}</div>
            <div style="font-size:11px; margin-bottom:6px;"><strong style="color:#38bdf8;">⛽ Carburant (${score.breakdown.fuel}/100):</strong><br/> • ${score.reasons.fuel.join('<br/> • ')}</div>
            <div style="font-size:11px; margin-bottom:6px;"><strong style="color:#38bdf8;">📊 Activité (${score.breakdown.activity}/100):</strong><br/> • ${score.reasons.activity.join('<br/> • ')}</div>
            <div style="font-size:11px; margin-bottom:6px;"><strong style="color:#38bdf8;">🌙 Nuit (${score.breakdown.night}/100):</strong><br/> • ${score.reasons.night.join('<br/> • ')}</div>
            <div style="font-size:11px; margin-top:8px; color:var(--text-muted); font-style:italic;"><i class="fa-solid fa-circle-info"></i> L'Intelligence Artificielle adapte l'usure prédictive selon ce score.</div>
        </div>
      `;

      return `
        <div class="score-card-wrapper" style="position:relative;">
          <div class="driver-score-card" style="background:var(--bg-surface,#0a0f1c); border:1px solid var(--border,#1e293b); border-radius:16px; padding:20px; display:flex; align-items:center; gap:16px; transition:all 0.2s; cursor:pointer;" onmouseenter="this.style.borderColor='${score.gradeColor}'" onmouseleave="this.style.borderColor='var(--border,#1e293b)'" onclick="window.DriverScoring.showRadarModal('${score.truckName.replace(/'/g, "\\'")}')">
            <div style="position:relative; width:60px; height:60px; flex-shrink:0;">
              <svg width="60" height="60" style="transform:rotate(-90deg);">
                <circle cx="30" cy="30" r="25" fill="none" stroke="rgba(148,163,184,0.1)" stroke-width="5"/>
                <circle cx="30" cy="30" r="25" fill="none" stroke="${score.gradeColor}" stroke-width="5" stroke-dasharray="${ringPct} 283" stroke-linecap="round" style="transition:stroke-dasharray 0.5s;"/>
              </svg>
              <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:18px; font-weight:900; color:${score.gradeColor};">${score.grade}</div>
            </div>
            <div style="flex:1; min-width:0;">
              <div style="font-size:14px; font-weight:700; color:var(--text-primary,#e2e8f0); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${score.truckName}</div>
              <div style="font-size:11px; color:var(--text-muted,#64748b); margin-top:2px;">${score.score}/100 points</div>
              <div style="display:flex; gap:4px; margin-top:6px;">
                ${Object.entries(score.breakdown).map(([k, v]) => {
                  const icons = { speed: '🚗', fuel: '⛽', activity: '📊', maintenance: '🔧', night: '🌙' };
                  const bg = v >= 80 ? 'rgba(16,185,129,0.15)' : v >= 60 ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.15)';
                  const color = v >= 80 ? '#10b981' : v >= 60 ? '#f59e0b' : '#ef4444';
                  return `<span style="background:${bg}; color:${color}; padding:1px 5px; border-radius:4px; font-size:9px; font-weight:700;">${icons[k]}${v}</span>`;
                }).join('')}
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:4px; color:var(--primary,#38bdf8); font-size:10px; font-weight:600; opacity:0.6;">
              <i class="fa-solid fa-chart-radar" style="font-size:14px;"></i>
              <span>Détails</span>
            </div>
          </div>
          ${tooltipHtml}
        </div>`;
    }

    showRadarModal(truckName) {
      const score = this.scores.find(s => s.truckName === truckName);
      if (!score) return;

      const existing = document.getElementById('radarChartModal');
      if (existing) existing.remove();

      const modal = document.createElement('div');
      modal.id = 'radarChartModal';
      modal.className = 'modal-overlay';
      modal.style.cssText = 'display:flex; position:fixed; inset:0; z-index:99998; background:rgba(0,0,0,0.6); backdrop-filter:blur(8px); align-items:center; justify-content:center;';
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };

      modal.innerHTML = `
        <div style="background:rgba(10,15,28,0.95); backdrop-filter:blur(24px); border-radius:20px; border:1px solid rgba(56,189,248,0.12); padding:24px; width:440px; max-width:92vw; box-shadow:0 24px 64px rgba(0,0,0,0.6);">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
            <div>
              <div style="font-size:16px; font-weight:800; color:#e2e8f0;">${score.truckName}</div>
              <div style="font-size:12px; color:#64748b; margin-top:2px;">Score Global: <span style="color:${score.gradeColor}; font-weight:800;">${score.score}/100 (${score.grade})</span></div>
            </div>
            <button onclick="document.getElementById('radarChartModal').remove()" style="width:30px; height:30px; border-radius:8px; border:1px solid rgba(239,68,68,0.2); background:rgba(239,68,68,0.08); color:#f87171; cursor:pointer; display:flex; align-items:center; justify-content:center;">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <div style="background:rgba(30,41,59,0.4); border-radius:12px; padding:16px;">
            <canvas id="radarChartCanvas" width="380" height="300"></canvas>
          </div>
          <div style="display:grid; grid-template-columns:repeat(5,1fr); gap:8px; margin-top:16px;">
            ${Object.entries(score.breakdown).map(([k, v]) => {
              const labels = { speed: 'Vitesse', fuel: 'Carburant', activity: 'Activité', maintenance: 'Maint.', night: 'Nuit' };
              const icons = { speed: '🚗', fuel: '⛽', activity: '📊', maintenance: '🔧', night: '🌙' };
              const color = v >= 80 ? '#10b981' : v >= 60 ? '#f59e0b' : '#ef4444';
              return `<div style="text-align:center; padding:8px; background:rgba(30,41,59,0.5); border-radius:8px;">
                <div style="font-size:16px;">${icons[k]}</div>
                <div style="font-size:18px; font-weight:900; color:${color}; margin:4px 0;">${v}</div>
                <div style="font-size:9px; color:#64748b; text-transform:uppercase; letter-spacing:0.5px;">${labels[k]}</div>
              </div>`;
            }).join('')}
          </div>
        </div>
      `;

      document.body.appendChild(modal);

      setTimeout(() => {
        const ctx = document.getElementById('radarChartCanvas');
        if (ctx && window.Chart) {
          new Chart(ctx, {
            type: 'radar',
            data: this.getRadarChartData(score),
            options: {
              responsive: true,
              maintainAspectRatio: false,
              scales: {
                r: {
                  beginAtZero: true, max: 100, ticks: { display: false },
                  grid: { color: 'rgba(148,163,184,0.1)' },
                  pointLabels: { color: '#94a3b8', font: { size: 11, weight: 600 } }
                }
              },
              plugins: { legend: { display: false } }
            }
          });
        }
      }, 100);
    }

    renderDashboard(containerId) {
      const container = document.getElementById(containerId);
      if (!container) return;
      
      const scores = this.getFleetScores();
      const avgScore = scores.length > 0 ? Math.round(scores.reduce((s, t) => s + t.score, 0) / scores.length) : 0;
      const topPerformer = scores[0];
      const needsAttention = scores.filter(s => s.score < 60);

      // Injecting dynamic CSS for tooltips
      const styleId = "driver-scoring-styles";
      if (!document.getElementById(styleId)) {
         const style = document.createElement('style');
         style.id = styleId;
         style.innerHTML = `
            .score-card-wrapper .score-tooltip {
               visibility: hidden;
               opacity: 0;
               position: absolute;
               top: -10px;
               left: 105%;
               background: rgba(10, 15, 28, 0.98);
               border: 1px solid var(--border-strong);
               backdrop-filter: blur(16px);
               box-shadow: 0 10px 40px rgba(0,0,0,0.8);
               color: #fff;
               border-radius: 12px;
               padding: 16px;
               width: 340px;
               z-index: 100;
               transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
               transform: translateX(-10px);
               pointer-events: none;
            }
            .score-card-wrapper:hover .score-tooltip {
               visibility: visible;
               opacity: 1;
               transform: translateX(0);
            }
            .score-tooltip ul {
               margin: 0; padding-left: 0; list-style-type: none;
            }
         `;
         document.head.appendChild(style);
      }

      container.innerHTML = `
        <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:12px; margin-bottom:20px;">
          <div style="background:var(--bg-elevated); border:1px solid var(--border); border-radius:var(--radius-lg); padding:16px; text-align:center;">
            <div style="font-size:10px; color:var(--text-muted); text-transform:uppercase; letter-spacing:1px;">Score Moyen Flotte</div>
            <div style="font-size:32px; font-weight:900; color:${avgScore >= 75 ? '#10b981' : avgScore >= 60 ? '#f59e0b' : '#ef4444'}; margin-top:4px;">${avgScore}</div>
          </div>
          <div style="background:var(--bg-elevated); border:1px solid var(--border); border-radius:var(--radius-lg); padding:16px; text-align:center;">
            <div style="font-size:10px; color:var(--text-muted); text-transform:uppercase; letter-spacing:1px;">Meilleur Chauffeur</div>
            <div style="font-size:16px; font-weight:700; color:var(--success); margin-top:4px;">🏆 ${topPerformer ? topPerformer.truckName : '—'}</div>
          </div>
          <div style="background:var(--bg-elevated); border:1px solid var(--border); border-radius:var(--radius-lg); padding:16px; text-align:center;">
            <div style="font-size:10px; color:var(--text-muted); text-transform:uppercase; letter-spacing:1px;">Besoin d'Attention</div>
            <div style="font-size:32px; font-weight:900; color:var(--danger); margin-top:4px;">${needsAttention.length}</div>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(320px,1fr)); gap:12px;">
          ${scores.map(s => this.renderScoreCard(s)).join('')}
        </div>
      `;
    }
  }

  window.DriverScoring = new DriverScoringEngine();
  console.log('🏆 Driver Scoring Engine V5.0 loaded');
})();

/* ═══════════════════════════════════════════════════════════════════════
 * EMAIL ALERTS UI v5 — Executive Pro Fleet Notification Center
 * Per-recipient event subscriptions, explicit Maintenance & Client sites,
 * adaptive Light/Dark theme, zero exposed credentials.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var EVENT_DEFS = [
    { key: 'zone_maint_enter', icon: '🛠️', label: 'Entrée Atelier / Maintenance' },
    { key: 'zone_maint_exit',  icon: '🚪', label: 'Sortie Atelier / Maintenance' },
    { key: 'maint_auto_logged',icon: '🔧', label: 'Intervention Auto (≥ 60 min)' },
    { key: 'speed',            icon: '🚨', label: 'Excès de Vitesse' },
    { key: 'vidange_due',      icon: '🛢️', label: 'Échéance Vidange' },
    { key: 'zone_other_enter', icon: '📍', label: 'Entrée Client / Base' },
    { key: 'zone_other_exit',  icon: '🏁', label: 'Sortie Client / Base' }
  ];

  var S = {
    open: true,
    loading: false,
    saving: false,
    testing: false,
    banner: null,
    zones: [],
    log: [],
    testType: 'zone_enter',
    cfg: {
      enabled: false,
      recipients: [],
      speedLimitOverride: 0,
      speedMinMinutes: 2,
      cooldownMinutes: 15
    }
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function base() { return (window.FLEET_CONFIG && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function code() {
    return localStorage.getItem('fleetAccessCode') || (window.ui && ui.currentCode) ||
      (window.FLEET_CONFIG && FLEET_CONFIG.accessCode) || '';
  }

  async function api(path, method, body) {
    var h = { 'Content-Type': 'application/json' };
    var c = code(); if (c) h['x-access-code'] = c;
    var r = await fetch(base() + path, { method: method || 'GET', headers: h, body: body ? JSON.stringify(body) : undefined });
    var j = null; try { j = await r.json(); } catch (_) { /* ignore */ }
    if (!r.ok) throw new Error((j && j.error) || ('Erreur serveur HTTP ' + r.status));
    return j;
  }

  function newRecObj(email, label) {
    return {
      email: email,
      label: label || '',
      enabled: true,
      events: {
        zone_maint_enter: true,
        zone_maint_exit: true,
        maint_auto_logged: false,
        speed: false,
        vidange_due: false,
        zone_other_enter: false,
        zone_other_exit: false
      },
      customZoneNames: []
    };
  }

  function injectCss() {
    var old = $('eaUiCss'); if (old) old.remove();
    var st = document.createElement('style');
    st.id = 'eaUiCss';
    st.textContent = [
      '.ea-card{--ea-bg:#0f172a;--ea-card:#162032;--ea-bd:rgba(255,255,255,.12);--ea-tx:#f1f5f9;--ea-mu:#94a3b8;border:1px solid var(--ea-bd);border-radius:16px;margin-bottom:16px;overflow:hidden;background:var(--ea-card);color:var(--ea-tx);box-shadow:0 4px 20px rgba(0,0,0,.15)}',
      ':root[data-theme="light"] .ea-card{--ea-bg:#f8fafc;--ea-card:#ffffff;--ea-bd:#e2e8f0;--ea-tx:#0f172a;--ea-mu:#475569;box-shadow:0 2px 12px rgba(15,23,42,.05)}',
      '.ea-card input[type="checkbox"]{width:16px!important;height:16px!important;margin:0;padding:0;flex-shrink:0;cursor:pointer;accent-color:#2563eb}',
      '.ea-head{cursor:pointer;display:flex;justify-content:space-between;align-items:center;padding:15px 20px;background:linear-gradient(90deg,rgba(37,99,235,.08) 0%,transparent 100%);gap:12px;flex-wrap:wrap}',
      '.ea-body{padding:18px 20px;border-top:1px solid var(--ea-bd);display:flex;flex-direction:column;gap:14px}',
      '.ea-sec{background:var(--ea-bg);border:1px solid var(--ea-bd);border-radius:13px;padding:15px}',
      '.ea-sec h4{margin:0 0 10px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#2563eb;display:flex;align-items:center;gap:7px}',
      ':root:not([data-theme="light"]) .ea-sec h4{color:#60a5fa}',
      '.ea-rec{background:var(--ea-card);border:1px solid var(--ea-bd);border-left:4px solid #2563eb;border-radius:12px;padding:13px 15px;display:flex;flex-direction:column;gap:10px;transition:.15s}',
      '.ea-rec.off{opacity:.55;border-left-color:#64748b}',
      '.ea-pills{display:flex;flex-wrap:wrap;gap:6px}',
      '.ea-pill{padding:5px 12px;border-radius:999px;border:1px solid var(--ea-bd);background:var(--ea-bg);color:var(--ea-mu);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;transition:.14s;width:auto!important}',
      '.ea-pill:hover{border-color:#3b82f6}',
      '.ea-pill.on{background:rgba(37,99,235,.14);border-color:#2563eb;color:#1d4ed8}',
      ':root:not([data-theme="light"]) .ea-pill.on{background:rgba(59,130,246,.22);border-color:#60a5fa;color:#93c5fd}',
      '.ea-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}',
      '.ea-f label{display:block;font-size:11px;font-weight:700;color:var(--ea-mu);margin-bottom:5px}',
      '.ea-f input{width:100%!important;box-sizing:border-box;padding:8px 11px;border-radius:9px;border:1px solid var(--ea-bd);background:var(--ea-card);color:var(--ea-tx);font-size:12px;font-family:inherit}',
      '.ea-sel{width:auto!important;min-width:210px;padding:8px 12px;border-radius:9px;border:1px solid var(--ea-bd);background:var(--ea-bg);color:var(--ea-tx);font-size:12px;font-weight:600;font-family:inherit}',
      '.ea-btn{width:auto!important;padding:8px 14px;border-radius:9px;border:1px solid var(--ea-bd);background:var(--ea-card);color:var(--ea-tx);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:.14s}',
      '.ea-btn:hover{border-color:#3b82f6}',
      '.ea-btn.pri{background:linear-gradient(135deg,#2563eb,#4f46e5);border:none;color:#fff;padding:9px 18px;box-shadow:0 2px 8px rgba(37,99,235,.28)}',
      '.ea-btn.ok{background:linear-gradient(135deg,#059669,#10b981);border:none;color:#fff}',
      '.ea-btn.bad{border-color:rgba(239,68,68,.35);color:#ef4444}',
      '.ea-btn[disabled]{opacity:.55;cursor:wait}',
      '.ea-sub{font-size:11.5px;color:var(--ea-mu);line-height:1.5}',
      '.ea-ban{padding:11px 15px;border-radius:11px;font-size:12px;font-weight:600;display:flex;align-items:flex-start;gap:9px}',
      '.ea-ban.ok{background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.38);color:#10b981}',
      ':root[data-theme="light"] .ea-ban.ok{color:#047857}',
      '.ea-ban.err{background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.38);color:#ef4444}',
      ':root[data-theme="light"] .ea-ban.err{color:#b91c1c}'
    ].join('\n');
    document.head.appendChild(st);
  }

  async function load() {
    if (S.loading) return;
    S.loading = true; render();
    try {
      var res = await api('/api/email-alerts/config', 'GET');
      if (res && res.config) {
        S.cfg = Object.assign(S.cfg, res.config);
        S.cfg.recipients = (res.config.recipients || []).map(function (r) {
          return typeof r === 'string' ? newRecObj(r, '') : r;
        });
      }
      S.zones = (res && res.zones) || [];
      S.log = (res && res.log) || [];
    } catch (e) { console.warn('[EmailAlertsUI] load error:', e.message); }
    S.loading = false; render();
  }

  function syncDomInputs() {
    var c = S.cfg;
    if ($('eaSpdLim')) c.speedLimitOverride = Math.max(0, Number($('eaSpdLim').value) || 0);
    if ($('eaSpdMin')) c.speedMinMinutes = Math.max(1, Number($('eaSpdMin').value) || 2);
    if ($('eaCool')) c.cooldownMinutes = Math.max(0, Number($('eaCool').value) >= 0 ? Number($('eaCool').value) : 15);
  }

  function addRecipientsFromInput() {
    syncDomInputs();
    var inp = $('eaRecInput'), lblInp = $('eaRecLabel');
    if (!inp) return;
    var label = lblInp ? lblInp.value.trim() : '';
    var tokens = (inp.value || '').split(/[,;\s]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
    if (!tokens.length) return;
    var invalid = [], added = 0;
    tokens.forEach(function (em) {
      if (!EMAIL_RX.test(em)) invalid.push(em);
      else if (!S.cfg.recipients.some(function (r) { return r.email === em; })) {
        S.cfg.recipients.push(newRecObj(em, tokens.length === 1 ? label : ''));
        added++;
      }
    });
    if (added > 0) { S.cfg.enabled = true; S.cfg.paused = false; }
    if (invalid.length) S.banner = { kind: 'err', msg: 'Adresse(s) email invalide(s) : ' + invalid.join(', ') };
    inp.value = '';
    if (lblInp) lblInp.value = '';
    render();
  }

  function removeRecipient(idx) { syncDomInputs(); S.cfg.recipients.splice(idx, 1); render(); }
  function toggleRecEnabled(idx, on) { syncDomInputs(); if (S.cfg.recipients[idx]) S.cfg.recipients[idx].enabled = !!on; render(); }
  function toggleRecEvent(idx, key) {
    syncDomInputs();
    var r = S.cfg.recipients[idx];
    if (!r) return;
    r.events = r.events || {};
    r.events[key] = !r.events[key];
    render();
  }
  function setAllRecEvents(idx, on) {
    syncDomInputs();
    var r = S.cfg.recipients[idx];
    if (!r) return;
    r.events = r.events || {};
    EVENT_DEFS.forEach(function (d) { r.events[d.key] = !!on; });
    render();
  }
  function toggleRecZone(idx, zName, on) {
    syncDomInputs();
    var r = S.cfg.recipients[idx];
    if (!r) return;
    var arr = r.customZoneNames || [];
    var pos = arr.indexOf(zName);
    if (on && pos < 0) arr.push(zName);
    if (!on && pos >= 0) arr.splice(pos, 1);
    r.customZoneNames = arr;
    render();
  }

  async function save(silent) {
    syncDomInputs();
    if ($('eaRecInput') && $('eaRecInput').value.trim()) addRecipientsFromInput();
    S.saving = true; render();
    try {
      var res = await api('/api/email-alerts/config', 'POST', S.cfg);
      if (res && res.config) S.cfg = Object.assign(S.cfg, res.config);
      if (!silent) {
        S.banner = { kind: 'ok', msg: 'Configuration Email enregistrée avec succès.' };
        toast('✅ Configuration Email enregistrée', 'success');
      }
    } catch (e) {
      S.banner = { kind: 'err', msg: 'Erreur sauvegarde : ' + e.message };
      toast('Erreur sauvegarde : ' + e.message, 'error');
    }
    S.saving = false; render();
  }

  async function sendTest(overrideType, singleEmail) {
    await save(true);
    var targets = singleEmail
      ? [singleEmail]
      : S.cfg.recipients.filter(function (r) { return r.enabled; }).map(function (r) { return r.email; });
    if (!targets.length) {
      S.banner = { kind: 'err', msg: 'Ajoutez (et gardez cochée) au moins une adresse email destinataire avant de tester.' };
      render();
      return;
    }
    var evType = overrideType || S.testType;
    S.testing = true;
    S.banner = null;
    render();
    try {
      var res = await api('/api/email-alerts/test', 'POST', { eventType: evType, to: targets });
      if (res && res.log) S.log = res.log;
      var msg = evType === 'hello'
        ? '"Hello test" envoyé à ' + targets.join(', ') + ' ! (Vérifiez aussi l\'onglet Spam/Indésirables la 1ère fois.)'
        : 'Simulation (' + (res.truck || '') + ') envoyée à ' + targets.join(', ') + ' !';
      S.banner = { kind: 'ok', msg: msg };
      toast('✅ ' + msg, 'success');
    } catch (e) {
      S.banner = { kind: 'err', msg: e.message };
      toast('❌ ' + e.message, 'error');
      await load();
    }
    S.testing = false; render();
  }

  function renderRecipientCard(r, idx, maintSites, otherSites) {
    var ev = r.events || {};
    var maintAutoIncluded = !!(ev.zone_maint_enter || ev.zone_maint_exit);
    var otherAutoIncluded = !!(ev.zone_other_enter || ev.zone_other_exit);
    var pills = EVENT_DEFS.map(function (d) {
      var on = !!ev[d.key];
      return '<button type="button" class="ea-pill' + (on ? ' on' : '') + '" onclick="EmailAlertsUI.toggleRecEvent(' + idx + ',\'' + d.key + '\')">' +
        (on ? '✓ ' : '') + d.icon + ' ' + esc(d.label) + '</button>';
    }).join('');

    var maintHtml = maintSites.length
      ? '<div class="ea-sub">🛠️ <b>Sites Maintenance :</b> ' +
          (maintAutoIncluded
            ? '<span style="color:#10b981;font-weight:700">✓ Tous inclus automatiquement (' + maintSites.map(function (z) { return esc(z.name); }).join(', ') + ')</span>'
            : maintSites.map(function (z) {
                var ck = (r.customZoneNames || []).indexOf(z.name) >= 0;
                return '<label style="display:inline-flex;align-items:center;gap:5px;margin-right:10px;cursor:pointer"><input type="checkbox"' + (ck ? ' checked' : '') + ' onchange="EmailAlertsUI.toggleRecZone(' + idx + ',\'' + esc(z.name).replace(/'/g, "\\'") + '\',this.checked)"> ' + esc(z.name) + '</label>';
              }).join('')) +
        '</div>'
      : '';

    var otherHtml = otherSites.length
      ? '<div class="ea-sub">📍 <b>Autres Sites (Clients / Base) :</b> ' +
          (otherAutoIncluded
            ? '<span style="color:#10b981;font-weight:700">✓ Tous inclus automatiquement (' + otherSites.map(function (z) { return esc(z.name); }).join(', ') + ')</span>'
            : otherSites.map(function (z) {
                var ck = (r.customZoneNames || []).indexOf(z.name) >= 0;
                return '<label style="display:inline-flex;align-items:center;gap:5px;margin-right:10px;cursor:pointer"><input type="checkbox"' + (ck ? ' checked' : '') + ' onchange="EmailAlertsUI.toggleRecZone(' + idx + ',\'' + esc(z.name).replace(/'/g, "\\'") + '\',this.checked)"> ' + esc(z.name) + '</label>';
              }).join('')) +
        '</div>'
      : '';

    return '<div class="ea-rec' + (r.enabled ? '' : ' off') + '">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:800">' +
          '<input type="checkbox"' + (r.enabled ? ' checked' : '') + ' onchange="EmailAlertsUI.toggleRecEnabled(' + idx + ',this.checked)">' +
          '<i class="fa-solid fa-envelope" style="color:#2563eb"></i> ' + esc(r.email) +
          (r.label ? ' <span class="ea-sub" style="font-weight:600">· ' + esc(r.label) + '</span>' : '') +
        '</label>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="ea-btn ok" onclick="EmailAlertsUI.sendTest(\'hello\',\'' + esc(r.email) + '\')"><i class="fa-solid fa-paper-plane"></i> Hello test</button>' +
          '<button type="button" class="ea-btn" onclick="EmailAlertsUI.setAllRec(' + idx + ',true)">Tout</button>' +
          '<button type="button" class="ea-btn" onclick="EmailAlertsUI.setAllRec(' + idx + ',false)">Rien</button>' +
          '<button type="button" class="ea-btn bad" onclick="EmailAlertsUI.removeRecipient(' + idx + ')"><i class="fa-solid fa-trash"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="ea-pills">' + pills + '</div>' +
      maintHtml + otherHtml +
    '</div>';
  }

  function render() {
    var mount = $('emailAlertsSettingsMount');
    if (!mount) return;
    injectCss();
    var c = S.cfg;
    var activeCount = c.recipients.filter(function (r) { return r.enabled; }).length;
    var statusPill = !c.enabled
      ? '<span style="background:rgba(148,163,184,.2);color:var(--ea-mu);padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;">⚪ Désactivé</span>'
      : (activeCount > 0
          ? '<span style="background:rgba(16,185,129,.16);color:#10b981;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;">🟢 Actif · ' + activeCount + ' destinataire(s)</span>'
          : '<span style="background:rgba(245,158,11,.18);color:#d97706;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;">⚠️ Ajoutez au moins 1 email</span>');

    var maintSites = S.zones.filter(function (z) { return z.type === 'maintenance'; });
    var otherSites = S.zones.filter(function (z) { return z.type !== 'maintenance'; });

    var recsHtml = c.recipients.length
      ? '<div style="display:flex;flex-direction:column;gap:9px;margin-top:12px">' +
          c.recipients.map(function (r, idx) { return renderRecipientCard(r, idx, maintSites, otherSites); }).join('') +
        '</div>'
      : '<div class="ea-sub" style="margin-top:12px;padding:14px;text-align:center;border:1px dashed var(--ea-bd);border-radius:10px">Aucune adresse email configurée. Ajoutez une adresse ci-dessus puis choisissez ses alertes.</div>';

    var bannerHtml = S.banner
      ? '<div class="ea-ban ' + S.banner.kind + '"><i class="fa-solid ' + (S.banner.kind === 'ok' ? 'fa-circle-check' : 'fa-triangle-exclamation') + '" style="margin-top:2px"></i><div>' + esc(S.banner.msg) + '</div></div>'
      : '';

    var logHtml = S.log.length ? '<div style="margin-top:4px;padding:10px 12px;background:var(--ea-bg);border:1px solid var(--ea-bd);border-radius:10px;max-height:110px;overflow:auto;display:flex;flex-direction:column;gap:4px">' +
      S.log.slice(0, 6).map(function (l) {
        var dt = new Date(l.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        var toStr = Array.isArray(l.to) ? ' → ' + l.to.join(', ') : '';
        return '<div class="ea-sub">' + (l.ok ? '✅' : '❌') + ' <b>' + esc(dt) + '</b> — ' + esc(l.subject || '') + esc(toStr) +
          (l.error ? ' <span style="color:#ef4444">(' + esc(l.error) + ')</span>' : '') + '</div>';
      }).join('') + '</div>' : '';

    mount.innerHTML = '<div class="ea-card">' +
      '<div class="ea-head" onclick="EmailAlertsUI.toggleOpen()">' +
        '<span style="display:flex;align-items:center;gap:11px;font-weight:800;font-size:14.5px">' +
          '<span style="width:34px;height:34px;background:linear-gradient(135deg,#2563eb,#4f46e5);border-radius:10px;display:flex;align-items:center;justify-content:center;color:#fff;box-shadow:0 3px 8px rgba(37,99,235,.3)"><i class="fa-solid fa-envelope-circle-check"></i></span>' +
          'Alertes &amp; Notifications par Email ' + statusPill +
        '</span>' +
        '<div style="display:flex;align-items:center;gap:12px" onclick="event.stopPropagation()">' +
          '<label style="display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:700;cursor:pointer">' +
            '<input type="checkbox"' + (c.enabled ? ' checked' : '') + ' onchange="EmailAlertsUI.setEnabled(this.checked)"> Activer' +
          '</label>' +
          '<button type="button" class="ea-btn" style="padding:6px 10px" onclick="EmailAlertsUI.toggleOpen()"><i class="fa-solid fa-chevron-' + (S.open ? 'up' : 'down') + '"></i></button>' +
        '</div>' +
      '</div>' +
      (S.open ? '<div class="ea-body">' +
        '<div class="ea-sec"><h4><i class="fa-solid fa-users-gear"></i> 1. Destinataires &amp; Choix des Alertes</h4>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
            '<input id="eaRecInput" type="email" placeholder="Adresse email (ex: atelier@douroub.dz)" style="flex:2;min-width:220px;width:auto!important;padding:9px 12px;border-radius:9px;border:1px solid var(--ea-bd);background:var(--ea-card);color:var(--ea-tx);font-size:12px" onkeydown="if(event.key===\'Enter\'){event.preventDefault();EmailAlertsUI.addRec();}">' +
            '<input id="eaRecLabel" type="text" placeholder="Nom / Rôle (ex: Chef Atelier)" style="flex:1;min-width:160px;width:auto!important;padding:9px 12px;border-radius:9px;border:1px solid var(--ea-bd);background:var(--ea-card);color:var(--ea-tx);font-size:12px" onkeydown="if(event.key===\'Enter\'){event.preventDefault();EmailAlertsUI.addRec();}">' +
            '<button type="button" class="ea-btn pri" onclick="EmailAlertsUI.addRec()"><i class="fa-solid fa-plus"></i> Ajouter</button>' +
          '</div>' + recsHtml +
        '</div>' +
        '<div class="ea-sec"><h4><i class="fa-solid fa-sliders"></i> 2. Paramètres &amp; Anti-Spam</h4>' +
          '<div class="ea-grid">' +
            '<div class="ea-f"><label>Limite vitesse Email (0 = règle générale)</label><input id="eaSpdLim" type="number" min="0" value="' + esc(c.speedLimitOverride) + '"></div>' +
            '<div class="ea-f"><label>Durée min. excès vitesse (minutes)</label><input id="eaSpdMin" type="number" min="1" value="' + esc(c.speedMinMinutes) + '"></div>' +
            '<div class="ea-f"><label>Délai anti-spam entre 2 alertes (minutes)</label><input id="eaCool" type="number" min="0" value="' + esc(c.cooldownMinutes) + '"></div>' +
          '</div>' +
        '</div>' +
        bannerHtml +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding-top:2px">' +
          '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
            '<button type="button" class="ea-btn ok"' + (S.testing ? ' disabled' : '') + ' onclick="EmailAlertsUI.sendTest(\'hello\')"><i class="fa-solid fa-paper-plane"></i> ' + (S.testing ? 'Envoi…' : 'Tester ("Hello test")') + '</button>' +
            '<select class="ea-sel" onchange="EmailAlertsUI.setTestType(this.value)">' +
              '<option value="zone_enter"' + (S.testType === 'zone_enter' ? ' selected' : '') + '>Simulation : Arrivée Atelier</option>' +
              '<option value="zone_exit"' + (S.testType === 'zone_exit' ? ' selected' : '') + '>Simulation : Sortie Atelier</option>' +
              '<option value="speed"' + (S.testType === 'speed' ? ' selected' : '') + '>Simulation : Excès vitesse</option>' +
              '<option value="vidange_due"' + (S.testType === 'vidange_due' ? ' selected' : '') + '>Simulation : Échéance vidange</option>' +
            '</select>' +
            '<button type="button" class="ea-btn"' + (S.testing ? ' disabled' : '') + ' onclick="EmailAlertsUI.sendTest()"><i class="fa-solid fa-truck-fast"></i> Simuler alerte camion</button>' +
          '</div>' +
          '<button type="button" class="ea-btn pri"' + (S.saving ? ' disabled' : '') + ' onclick="EmailAlertsUI.save()"><i class="fa-solid fa-floppy-disk"></i> ' + (S.saving ? 'Enregistrement…' : 'Enregistrer') + '</button>' +
        '</div>' + logHtml +
      '</div>' : '') +
    '</div>';
  }

  window.EmailAlertsUI = {
    load: load,
    save: function () { return save(false); },
    sendTest: sendTest,
    addRec: addRecipientsFromInput,
    removeRecipient: removeRecipient,
    toggleRecEnabled: toggleRecEnabled,
    toggleRecEvent: toggleRecEvent,
    setAllRec: setAllRecEvents,
    toggleRecZone: toggleRecZone,
    toggleOpen: function () { syncDomInputs(); S.open = !S.open; render(); },
    setEnabled: function (on) { syncDomInputs(); S.cfg.enabled = !!on; S.cfg.paused = !on; save(false); },
    setTestType: function (v) { S.testType = v; }
  };

  function hookTab() {
    if (!window.ui || typeof window.ui.switchTab !== 'function') return false;
    if (!window.ui.switchTab.__eaHooked) {
      var orig = window.ui.switchTab;
      window.ui.switchTab = function (tabName) {
        var r = orig.apply(window.ui, arguments);
        if (tabName === 'settings') load();
        return r;
      };
      window.ui.switchTab.__eaHooked = true;
    }
    render();
    setTimeout(load, 600);
    return true;
  }

  var tries = 0;
  (function wait() { if (!hookTab() && tries++ < 80) setTimeout(wait, 200); })();
})();

/* ═══════════════════════════════════════════════════════════════════════
 * superuser-gate-ui.js — Settings Superuser Email Lock (OTP Only)
 * + App Access Password Manager + Gemini AI Configuration Panel
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STORAGE_KEY = 'fleetSuperuserToken';
  var SUPERUSER_EMAIL = 'chikhaoui.abderrahime07@gmail.com';
  var S = {
    unlocked: false,
    expiresAt: 0,
    otpSent: false,
    otpExpiresAt: 0,
    sending: false,
    verifying: false,
    meta: {}
  };

  function $(id) { return document.getElementById(id); }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function getAccessCode() { return localStorage.getItem('fleetAccessCode') || ''; }
  function getSuToken() { return sessionStorage.getItem(STORAGE_KEY) || ''; }
  function setSuToken(tok) {
    if (tok) sessionStorage.setItem(STORAGE_KEY, tok);
    else sessionStorage.removeItem(STORAGE_KEY);
  }
  function baseUrl() {
    return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || '';
  }

  // Transparently attach x-superuser-token to protected API routes
  var _origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var isProtected = /\/api\/(settings|superuser|email-alerts|keys|audit|ai\/actions)/i.test(url);
      if (isProtected) {
        var tok = getSuToken();
        if (tok) {
          init = init ? Object.assign({}, init) : {};
          if (init.headers instanceof Headers) {
            if (!init.headers.has('x-superuser-token')) init.headers.set('x-superuser-token', tok);
          } else {
            init.headers = Object.assign({}, init.headers || {}, { 'x-superuser-token': tok });
          }
        }
      }
    } catch (_) {}
    return _origFetch(input, init).then(function (resp) {
      if (resp && resp.status === 403) {
        var urlStr = typeof input === 'string' ? input : (input && input.url) || '';
        if (/\/api\/(settings|superuser|email-alerts|keys|audit)/i.test(urlStr) && !/verify-code/i.test(urlStr)) {
          resp.clone().json().then(function (j) {
            if (j && j.code === 'SUPERUSER_REQUIRED') {
              S.unlocked = false;
              setSuToken('');
              renderLockState();
              toast('🔒 Paramètres verrouillés : validation email Superuser requise.', 'warning');
            }
          }).catch(function () {});
        }
      }
      return resp;
    });
  };

  async function api(path, method, body) {
    var headers = { 'Content-Type': 'application/json' };
    var ac = getAccessCode(); if (ac) headers['x-access-code'] = ac;
    var su = getSuToken(); if (su) headers['x-superuser-token'] = su;
    var res = await _origFetch(baseUrl() + path, {
      method: method || 'GET',
      headers: headers,
      body: body ? JSON.stringify(body) : undefined
    });
    var j = {};
    try { j = await res.json(); } catch (_) {}
    if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
    return j;
  }

  function injectCss() {
    if ($('suGateCss')) return;
    var st = document.createElement('style');
    st.id = 'suGateCss';
    st.textContent = [
      '#suLockOverlay{max-width:520px;margin:34px auto;background:var(--bg-surface,#131c2e);border:1px solid rgba(56,189,248,.35);border-radius:20px;padding:30px 26px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.35)}',
      '.su-shield{width:68px;height:68px;margin:0 auto 16px;border-radius:18px;background:linear-gradient(135deg,#0284c7,#4f46e5);display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff;box-shadow:0 12px 28px rgba(2,132,199,.38)}',
      '.su-email-pill{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);color:#38bdf8;font-size:12.5px;font-weight:700;margin:10px 0 18px}',
      '.su-otp-input{width:230px;max-width:100%;font-size:26px;font-weight:900;letter-spacing:8px;text-align:center;padding:12px 14px;border-radius:12px;border:2px solid rgba(56,189,248,.45);background:var(--bg-deep,#0a101d);color:var(--text-primary,#f8fafc);font-family:monospace;outline:none;margin:10px auto 14px;display:block}',
      '.su-otp-input:focus{border-color:#38bdf8;box-shadow:0 0 0 4px rgba(56,189,248,.16)}',
      '.su-btn{padding:11px 20px;border-radius:11px;border:none;font-weight:800;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:.16s;font-family:inherit}',
      '.su-btn-pri{background:linear-gradient(135deg,#0284c7,#4f46e5);color:#fff;box-shadow:0 6px 18px rgba(2,132,199,.32)}',
      '.su-btn-pri:hover{transform:translateY(-1px);filter:brightness(1.08)}',
      '.su-btn-ok{background:linear-gradient(135deg,#10b981,#059669);color:#fff;box-shadow:0 6px 18px rgba(16,185,129,.3)}',
      '.su-btn-ghost{background:var(--bg-elevated,rgba(255,255,255,.06));color:var(--text-primary,#e2e8f0);border:1px solid var(--border,rgba(255,255,255,.12))}',
      '.su-btn:disabled{opacity:.55;cursor:not-allowed;transform:none}',
      '.su-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;border-radius:14px;background:linear-gradient(90deg,rgba(16,185,129,.14),rgba(56,189,248,.1));border:1px solid rgba(16,185,129,.35);margin-bottom:14px}',
      '.su-sec-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:14px;margin-bottom:16px}',
      '.su-sec-card{background:var(--bg-surface,#131c2e);border:1px solid var(--border,rgba(255,255,255,.12));border-radius:14px;padding:16px 18px}',
      '.su-sec-card h4{margin:0 0 6px;font-size:14px;font-weight:800;display:flex;align-items:center;gap:8px;color:var(--text-primary)}',
      '.su-field-row{display:flex;gap:8px;align-items:center;margin-top:10px}',
      '.su-input{flex:1;padding:9px 12px;border-radius:9px;border:1px solid var(--border,rgba(255,255,255,.15));background:var(--bg-deep,#0b1220);color:var(--text-primary);font-size:13px;outline:none;font-family:inherit}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureWrappers() {
    var tab = $('settings');
    if (!tab) return null;
    var inner = tab.querySelector('.controls-section');
    if (!inner) return null;
    if (!$('suSettingsContentWrap')) {
      var wrap = document.createElement('div');
      wrap.id = 'suSettingsContentWrap';
      while (tab.firstChild) wrap.appendChild(tab.firstChild);
      var lockHost = document.createElement('div');
      lockHost.id = 'suLockHost';
      tab.appendChild(lockHost);
      tab.appendChild(wrap);
    }
    return { tab: tab, lockHost: $('suLockHost'), contentWrap: $('suSettingsContentWrap') };
  }

  function fmtRemaining(ms) {
    var sec = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    return h > 0 ? (h + 'h ' + String(m).padStart(2, '0') + 'm') : (m + ' min');
  }

  function renderLockState() {
    injectCss();
    var w = ensureWrappers();
    if (!w) return;

    if (!S.unlocked) {
      w.contentWrap.style.display = 'none';
      w.lockHost.style.display = 'block';
      w.lockHost.innerHTML =
        '<div id="suLockOverlay">' +
          '<div class="su-shield"><i class="fa-solid fa-user-shield"></i></div>' +
          '<h2 style="margin:0 0 6px;font-size:20px;font-weight:900;color:var(--text-primary)">Paramètres Verrouillés (Superuser)</h2>' +
          '<p style="margin:0;font-size:13px;color:var(--text-muted);line-height:1.55">' +
            'L\'accès et la modification des paramètres système nécessitent une validation par code unique envoyé exclusivement à l\'adresse administrateur :' +
          '</p>' +
          '<div class="su-email-pill"><i class="fa-solid fa-envelope-circle-check"></i> ' + SUPERUSER_EMAIL + '</div>' +
          '<div id="suStepRequest">' +
            '<button id="suBtnSendOtp" class="su-btn su-btn-pri" style="width:100%" onclick="SuperuserGate.requestCode()"' + (S.sending ? ' disabled' : '') + '>' +
              '<i class="fa-solid ' + (S.sending ? 'fa-spinner fa-spin' : 'fa-paper-plane') + '"></i> ' +
              (S.otpSent ? 'Renvoyer un nouveau code par Email' : 'Envoyer le code de validation par Email') +
            '</button>' +
          '</div>' +
          (S.otpSent
            ? '<div id="suStepVerify" style="margin-top:18px;padding-top:18px;border-top:1px solid var(--border,rgba(255,255,255,.1))">' +
                '<div style="font-size:12.5px;color:#34d399;font-weight:700;margin-bottom:6px"><i class="fa-solid fa-circle-check"></i> Code à 6 chiffres envoyé à ' + SUPERUSER_EMAIL + '</div>' +
                '<input id="suOtpInput" class="su-otp-input" type="text" inputmode="numeric" maxlength="6" placeholder="••••••" onkeydown="if(event.key===\'Enter\')SuperuserGate.verifyCode()">' +
                '<button id="suBtnVerify" class="su-btn su-btn-ok" style="width:100%" onclick="SuperuserGate.verifyCode()"' + (S.verifying ? ' disabled' : '') + '>' +
                  '<i class="fa-solid ' + (S.verifying ? 'fa-spinner fa-spin' : 'fa-unlock-keyhole') + '"></i> Déverrouiller les Paramètres' +
                '</button>' +
              '</div>'
            : '') +
          '<div id="suLockErr" style="display:none;margin-top:14px;padding:10px 12px;border-radius:10px;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.4);color:#f87171;font-size:12.5px;font-weight:700"></div>' +
        '</div>';
      if (S.otpSent) {
        setTimeout(function () { var inp = $('suOtpInput'); if (inp) inp.focus(); }, 60);
      }
      return;
    }

    w.lockHost.style.display = 'none';
    w.contentWrap.style.display = 'block';
    mountAdminSecurityPanels();
  }

  function mountAdminSecurityPanels() {
    var ctrl = document.querySelector('#suSettingsContentWrap .controls-section');
    if (!ctrl) return;
    var host = $('suUnlockedAdminPanel');
    if (!host) {
      host = document.createElement('div');
      host.id = 'suUnlockedAdminPanel';
      var heading = ctrl.querySelector('h2');
      if (heading && heading.nextSibling) ctrl.insertBefore(host, heading.nextSibling);
      else ctrl.prepend(host);
    }

    var remText = S.expiresAt ? fmtRemaining(S.expiresAt - Date.now()) : '4h';
    host.innerHTML =
      '<div class="su-banner">' +
        '<div style="display:flex;align-items:center;gap:10px">' +
          '<span style="width:34px;height:34px;border-radius:10px;background:#10b981;color:#fff;display:inline-flex;align-items:center;justify-content:center"><i class="fa-solid fa-shield-check"></i></span>' +
          '<div>' +
            '<div style="font-size:13px;font-weight:800;color:#34d399">Session Superuser Active — Paramètres Déverrouillés</div>' +
            '<div style="font-size:11px;color:var(--text-muted)">Validé par ' + SUPERUSER_EMAIL + ' · Expire dans <b id="suRemTime">' + remText + '</b></div>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="su-btn su-btn-ghost" style="padding:7px 14px;font-size:12px" onclick="SuperuserGate.lockNow()"><i class="fa-solid fa-lock"></i> Verrouiller Maintenant</button>' +
      '</div>' +
      '<div class="su-sec-grid">' +
        '<div class="su-sec-card" style="border-color:rgba(56,189,248,.35)">' +
          '<h4><i class="fa-solid fa-key" style="color:#38bdf8"></i> Mot de Passe Accès Application</h4>' +
          '<div style="font-size:11.5px;color:var(--text-muted);line-height:1.45">Définit le mot de passe demandé sur l\'écran de connexion (Login Gate). Modifiable à tout moment.</div>' +
          '<div id="suAppPassStatus" style="font-size:11px;margin-top:6px;color:#94a3b8">Chargement…</div>' +
          '<div class="su-field-row">' +
            '<input id="suNewAppPass" class="su-input" type="password" placeholder="Nouveau mot de passe accès app…">' +
            '<button type="button" class="su-btn su-btn-ghost" style="padding:9px 11px" onclick="SuperuserGate.toggleVis(\'suNewAppPass\',this)" title="Afficher/Masquer"><i class="fa-solid fa-eye"></i></button>' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;margin-top:10px">' +
            '<button type="button" class="su-btn su-btn-pri" style="padding:8px 16px;font-size:12px" onclick="SuperuserGate.saveAppPassword()"><i class="fa-solid fa-floppy-disk"></i> Mettre à jour le Mot de Passe</button>' +
          '</div>' +
        '</div>' +
        '<div class="su-sec-card" style="border-color:rgba(168,85,247,.45)">' +
          '<h4><i class="fa-solid fa-robot" style="color:#a855f7"></i> Pool Illimité Gemini 3/4 (Rotation Multi-Comptes × Multi-Modèles · ~1 100 req/j/clé)</h4>' +
          '<div style="font-size:11.5px;color:var(--text-muted);line-height:1.45">Ajoutez autant de comptes Google AI Studio gratuits que voulu (1 clé par ligne, format optionnel <code>Compte 4: AIzaSy…</code>). Chaque clé cumule automatiquement les quotas séparés de <b>Gemini 3 Flash · 3.5 Flash · 4 Helium · 3.5 Flash-Lite (500/j) · 3.1 Flash-Lite (500/j)</b> — 10 comptes = ~11 000 chats/jour gratuits !</div>' +
          '<div id="suAiStatus" style="font-size:11px;margin-top:6px;color:#94a3b8">Chargement…</div>' +
          '<textarea id="suGeminiBulk" class="su-input" rows="3" style="width:100%;box-sizing:border-box;margin-top:8px;font-family:monospace;font-size:11.5px;resize:vertical" placeholder="Compte 4: AQ.Ab8...\nCompte 5: AIzaSy...\n(1 clé par ligne — supporte AI Studio AIza &amp; AQ.)"></textarea>' +
          '<div class="su-field-row" style="flex-wrap:wrap">' +
            '<select id="suGeminiModel" class="su-input" style="min-width:210px">' +
              '<option value="gemini-4-helium">🚀 Auto-Max Intelligence (Gemini 4 Helium/Hydrogen + 3.8/3 Flash HIGH — Recommandé)</option>' +
              '<option value="gemini-4-hydrogen">🧠 Gemini 4 Hydrogen (Raisonnement Extra-High)</option>' +
              '<option value="gemini-3.8-flash">🧠 Gemini 3.8 Flash (Raisonnement High)</option>' +
              '<option value="gemini-3-flash-preview">⚡ Gemini 3 Flash HIGH (2.4s · Top Darija &amp; Outils)</option>' +
              '<option value="gemini-3.5-flash">🧠 Gemini 3.5 Flash HIGH (Analyse Profonde)</option>' +
              '<option value="gemini-3.5-flash-lite">⚡ Gemini 3.5 Flash-Lite HIGH (500 req/j par clé)</option>' +
              '<option value="gemini-3.1-flash-lite">💨 Gemini 3.1 Flash-Lite (0.6s · 500 req/j par clé)</option>' +
            '</select>' +
            '<button type="button" class="su-btn su-btn-ok" style="padding:9px 13px;font-size:11.5px;white-space:nowrap" onclick="SuperuserGate.saveAiConfig()"><i class="fa-solid fa-plus"></i> Ajouter / Sauver</button>' +
            '<button type="button" id="suTestPoolBtn" class="su-btn su-btn-ghost" style="padding:9px 12px;font-size:11.5px;white-space:nowrap" onclick="SuperuserGate.testAiPool()"><i class="fa-solid fa-bolt" style="color:#f59e0b"></i> Tester Pool</button>' +
          '</div>' +
          '<label style="display:flex;align-items:center;gap:7px;margin-top:8px;font-size:11.5px;color:var(--text-secondary);cursor:pointer">' +
            '<input id="suAiFallback" type="checkbox" checked style="accent-color:#a855f7"> Rotation intelligente par modèle &amp; compte (bascule anti-429 / anti-503)' +
          '</label>' +
          '<div style="margin-top:9px;padding-top:9px;border-top:1px dashed var(--border)">' +
            '<div style="font-size:11px;font-weight:700;color:#38bdf8;margin-bottom:5px">🌐 Secours Optionnel OpenRouter (DeepSeek V4 :free / Claude / GPT — 100% optionnel)</div>' +
            '<div class="su-field-row" style="flex-wrap:wrap">' +
              '<input id="suOpenRouterKey" type="password" class="su-input" style="flex:1;min-width:160px;font-family:monospace;font-size:11px" placeholder="sk-or-v1-... (laisser vide si 100% Gemini gratuit)">' +
              '<input id="suOpenRouterModel" type="text" class="su-input" style="width:210px;font-size:11px" value="prime-intellect/intellect-4:free" placeholder="Modèle OpenRouter">' +
            '</div>' +
          '</div>' +
          '<div id="suAiKeyList" style="margin-top:10px;display:flex;flex-direction:column;gap:5px;max-height:175px;overflow-y:auto"></div>' +
        '</div>' +
      '</div>';

    loadProtectedConfigs();
  }

  async function loadProtectedConfigs() {
    try {
      var p = await api('/api/superuser/access-password');
      var el = $('suAppPassStatus');
      if (el) {
        el.innerHTML = p.hasCustomAppPassword
          ? '<span style="color:#34d399;font-weight:700"><i class="fa-solid fa-circle-check"></i> Mot de passe personnalisé actif</span>' + (p.updatedAt ? ' · MAJ ' + new Date(p.updatedAt).toLocaleString('fr-FR') : '')
          : '<span style="color:#f59e0b;font-weight:700"><i class="fa-solid fa-triangle-exclamation"></i> Mot de passe par défaut actif — définissez le vôtre ci-dessous</span>';
      }
      if (p.currentPassword && $('suNewAppPass')) $('suNewAppPass').value = p.currentPassword;
    } catch (_) {}

    try {
      var ai = await api('/api/superuser/ai-config');
      var ael = $('suAiStatus');
      var listEl = $('suAiKeyList');
      if (ael) {
        ael.innerHTML = ai.hasKey
          ? '<span style="color:#34d399;font-weight:800"><i class="fa-solid fa-circle-check"></i> Pool Actif : ' + (ai.enabledKeys || 0) + ' / ' + (ai.totalKeys || 0) + ' clé(s)</span> · Modèle : <b>' + ai.model + '</b>'
          : '<span style="color:#f59e0b;font-weight:700"><i class="fa-solid fa-circle-info"></i> Aucune clé enregistrée — collez vos clés AIzaSy… ci-dessous (illimité)</span>';
      }
      if (ai.model && $('suGeminiModel')) $('suGeminiModel').value = ai.model;
      if ($('suAiFallback')) $('suAiFallback').checked = ai.autoFallback !== false;
      if (ai.openRouterModel && $('suOpenRouterModel')) $('suOpenRouterModel').value = ai.openRouterModel;
      if ($('suOpenRouterKey') && ai.hasOpenRouterKey) $('suOpenRouterKey').placeholder = '✅ Enregistrée (' + (ai.openRouterMasked || 'sk-or-...') + ') — saisir pour remplacer';
      if (listEl) {
        var keys = Array.isArray(ai.keys) ? ai.keys : [];
        listEl.innerHTML = keys.map(function (k) {
          var dot = k.lastStatus === 'invalid' ? '🔴' : (k.lastStatus === 'cooldown' ? '⏳' : (k.enabled ? '🟢' : '⏸'));
          return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid var(--border);font-size:11px">' +
            '<div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + dot + ' <b>' + k.label + '</b> <code style="color:#94a3b8">' + k.maskedKey + '</code>' +
              (k.totalCalls ? ' <span style="color:#38bdf8">(' + k.totalCalls + ' req)</span>' : '') + '</div>' +
            '<div style="display:flex;gap:4px;flex-shrink:0">' +
              '<button type="button" class="su-btn su-btn-ghost" style="padding:3px 7px;font-size:10px" onclick="SuperuserGate.toggleAiKey(\'' + k.id + '\')">' + (k.enabled ? 'Pause' : 'Activer') + '</button>' +
              '<button type="button" class="su-btn su-btn-ghost" style="padding:3px 7px;font-size:10px;color:#f87171" onclick="SuperuserGate.deleteAiKey(\'' + k.id + '\')"><i class="fa-solid fa-trash"></i></button>' +
            '</div></div>';
        }).join('');
      }
    } catch (_) {}
  }

  function showLockErr(msg) {
    var e = $('suLockErr');
    if (e) { e.style.display = 'block'; e.textContent = msg; }
    toast(msg, 'error');
  }

  async function requestCode() {
    if (S.sending) return;
    S.sending = true;
    renderLockState();
    try {
      await api('/api/superuser/request-code', 'POST', {});
      S.otpSent = true;
      S.otpExpiresAt = Date.now() + 600000;
      toast('📧 Code de validation envoyé à ' + SUPERUSER_EMAIL, 'success');
    } catch (e) {
      S.sending = false;
      renderLockState();
      showLockErr(e.message);
      return;
    }
    S.sending = false;
    renderLockState();
  }

  async function verifyCode() {
    var inp = $('suOtpInput');
    var code = inp ? inp.value.trim() : '';
    if (!/^\d{6}$/.test(code)) { showLockErr('Veuillez saisir les 6 chiffres reçus par email.'); return; }
    S.verifying = true;
    renderLockState();
    try {
      var res = await api('/api/superuser/verify-code', 'POST', { code: code });
      setSuToken(res.token);
      S.unlocked = true;
      S.expiresAt = res.expiresAt || (Date.now() + 4 * 3600000);
      S.otpSent = false;
      toast('🔓 Paramètres déverrouillés (session 4h).', 'success');
    } catch (e) {
      S.verifying = false;
      renderLockState();
      showLockErr(e.message);
      return;
    }
    S.verifying = false;
    renderLockState();
  }

  async function lockNow() {
    try { await api('/api/superuser/logout', 'POST', {}); } catch (_) {}
    setSuToken('');
    S.unlocked = false;
    S.otpSent = false;
    renderLockState();
    toast('🔒 Paramètres verrouillés.', 'info');
  }

  async function saveAppPassword() {
    var inp = $('suNewAppPass');
    var pw = inp ? inp.value.trim() : '';
    if (pw.length < 4) { toast('Le mot de passe doit contenir au moins 4 caractères.', 'warning'); return; }
    try {
      await api('/api/superuser/access-password', 'POST', { password: pw });
      localStorage.setItem('fleetAccessCode', pw);
      if (window.ui) window.ui.currentCode = pw;
      toast('✅ Mot de passe accès application mis à jour !', 'success');
      loadProtectedConfigs();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function saveAiConfig() {
    var bulk = $('suGeminiBulk') ? $('suGeminiBulk').value.trim() : '';
    var model = $('suGeminiModel') ? $('suGeminiModel').value : 'gemini-2.5-flash';
    var autoFallback = $('suAiFallback') ? $('suAiFallback').checked : true;
    var openRouterApiKey = $('suOpenRouterKey') ? $('suOpenRouterKey').value.trim() : '';
    var openRouterModel = $('suOpenRouterModel') ? $('suOpenRouterModel').value.trim() : '';
    try {
      var res = await api('/api/superuser/ai-config', 'POST', { bulkKeys: bulk || undefined, model: model, autoFallback: autoFallback, openRouterApiKey: openRouterApiKey || undefined, openRouterModel: openRouterModel || undefined });
      if ($('suGeminiBulk')) $('suGeminiBulk').value = '';
      if ($('suOpenRouterKey')) $('suOpenRouterKey').value = '';
      toast('✅ Pool Gemini enregistré (' + (res.enabledKeys || 0) + ' clé(s) active(s)) !', 'success');
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function toggleAiKey(id) {
    try {
      await api('/api/superuser/ai-config', 'POST', { toggleId: id });
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function deleteAiKey(id) {
    if (!window.confirm('Supprimer cette clé API du pool ?')) return;
    try {
      await api('/api/superuser/ai-config', 'POST', { deleteId: id });
      toast('🗑️ Clé retirée du pool.', 'info');
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
  }

  async function testAiPool() {
    var btn = $('suTestPoolBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Test…'; }
    try {
      var r = await api('/api/superuser/ai-test', 'POST', {});
      toast('⚡ Test Pool Gemini 3/4 : ' + r.okCount + '/' + r.tested + ' clé(s) opérationnelle(s) !', r.okCount > 0 ? 'success' : 'warning');
      loadProtectedConfigs();
      if (window.FleetAIChat && window.FleetAIChat.refreshStatus) window.FleetAIChat.refreshStatus();
    } catch (e) { toast('❌ ' + e.message, 'error'); }
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-bolt" style="color:#f59e0b"></i> Tester Pool'; }
  }

  function toggleVis(inputId, btn) {
    var el = $(inputId);
    if (!el) return;
    var show = el.type === 'password';
    el.type = show ? 'text' : 'password';
    if (btn) btn.innerHTML = show ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
  }

  async function checkStatus() {
    try {
      var res = await api('/api/superuser/status');
      S.unlocked = !!res.unlocked;
      S.expiresAt = res.expiresAt || 0;
      S.meta = res;
      if (!S.unlocked) setSuToken('');
    } catch (_) {
      S.unlocked = false;
    }
    renderLockState();
  }

  function enhanceLoginGate() {
    var inp = $('accessCodeInput');
    if (!inp || $('loginPassToggleBtn')) return;
    inp.placeholder = 'Mot de passe accès application…';
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;margin-bottom:15px;';
    inp.parentNode.insertBefore(wrap, inp);
    inp.style.marginBottom = '0';
    inp.style.paddingRight = '42px';
    wrap.appendChild(inp);
    var eye = document.createElement('button');
    eye.id = 'loginPassToggleBtn';
    eye.type = 'button';
    eye.style.cssText = 'position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;color:#94a3b8;cursor:pointer;padding:6px;font-size:15px;';
    eye.innerHTML = '<i class="fa-solid fa-eye"></i>';
    eye.onclick = function () { toggleVis('accessCodeInput', eye); };
    wrap.appendChild(eye);
  }

  function init() {
    enhanceLoginGate();
    renderLockState();
    checkStatus();
    setInterval(function () {
      if (S.unlocked && S.expiresAt) {
        if (Date.now() >= S.expiresAt) {
          S.unlocked = false;
          setSuToken('');
          renderLockState();
        } else {
          var el = $('suRemTime');
          if (el) el.textContent = fmtRemaining(S.expiresAt - Date.now());
        }
      }
    }, 30000);
  }

  window.SuperuserGate = {
    requestCode: requestCode,
    verifyCode: verifyCode,
    lockNow: lockNow,
    saveAppPassword: saveAppPassword,
    saveAiConfig: saveAiConfig,
    toggleAiKey: toggleAiKey,
    deleteAiKey: deleteAiKey,
    testAiPool: testAiPool,
    toggleVis: toggleVis,
    checkStatus: checkStatus,
    isUnlocked: function () { return S.unlocked; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else setTimeout(init, 150);
})();

/* ═══════════════════════════════════════════════════════════════════════
 * audit-safety-ui.js — Settings-Only Audit Trail & 30-Day Safety Backups
 * - Strictly mounted inside #suSettingsContentWrap (behind Superuser OTP lock)
 * - Lists every major/minor modification (AI + App UI) with actor username
 * - 1-Click Restore from MongoDB "Safety backup before change" (30d TTL)
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = {
    view: 'logs',
    q: '',
    source: '',
    collection: '',
    loading: false,
    logs: [],
    backups: [],
    totalLogs: 0,
    activeBackups: 0,
    error: ''
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  function fmtDate(d) {
    if (!d) return '—';
    try { return new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch (_) { return String(d); }
  }

  function injectCss() {
    if ($('auditSafetyCss')) return;
    var st = document.createElement('style');
    st.id = 'auditSafetyCss';
    st.textContent = [
      '#auditSafetyPanel{margin:18px 0 22px;background:var(--bg-surface,#ffffff);border:1.5px solid rgba(37,99,235,.28);border-radius:16px;padding:18px;box-shadow:0 8px 26px rgba(15,23,42,.08)}',
      '.as-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid var(--border,#e2e8f0)}',
      '.as-title{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:900;color:var(--text-primary,#0f172a)}',
      '.as-badge-ttl{padding:3px 9px;border-radius:999px;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);color:#059669;font-size:11px;font-weight:800}',
      '.as-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0}',
      '.as-inp,.as-sel{padding:7px 10px;border-radius:9px;border:1px solid var(--border,#cbd5e1);background:var(--bg-deep,#f8fafc);color:var(--text-primary,#0f172a);font-size:12px;outline:none;font-family:inherit}',
      '.as-inp{flex:1;min-width:180px}',
      '.as-tab{padding:6px 12px;border-radius:9px;border:1px solid var(--border,#cbd5e1);background:var(--bg-elevated,#f1f5f9);color:var(--text-secondary,#334155);font-size:11.5px;font-weight:800;cursor:pointer}',
      '.as-tab.on{background:linear-gradient(135deg,#1d4ed8,#4f46e5);color:#fff;border-color:transparent}',
      '.as-tbl-w{overflow-x:auto;border:1px solid var(--border,#e2e8f0);border-radius:11px;max-height:430px;overflow-y:auto}',
      '.as-tbl{width:100%;border-collapse:collapse;font-size:11.5px}',
      '.as-tbl th{position:sticky;top:0;background:var(--bg-elevated,#f1f5f9);color:var(--text-primary,#1e293b);padding:8px 10px;text-align:left;font-weight:800;border-bottom:1px solid var(--border,#cbd5e1);white-space:nowrap}',
      '.as-tbl td{padding:8px 10px;border-bottom:1px solid var(--border,#e2e8f0);vertical-align:top;color:var(--text-primary,#0f172a)}',
      '.as-src-ai{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:rgba(124,58,237,.14);color:#6d28d9;font-weight:800;font-size:10.5px}',
      '.as-src-app{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:rgba(2,132,199,.14);color:#0369a1;font-weight:800;font-size:10.5px}',
      '.as-restore-btn{padding:5px 9px;border-radius:8px;border:1px solid rgba(217,119,6,.45);background:rgba(245,158,11,.14);color:#b45309;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap}',
      '.as-restore-btn:hover{background:#d97706;color:#fff}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureHost() {
    var wrap = $('suSettingsContentWrap');
    if (!wrap) return null;
    // Never mount outside Settings or while Settings is hidden behind Superuser lock
    var panel = $('auditSafetyPanel');
    if (!panel) {
      injectCss();
      panel = document.createElement('div');
      panel.id = 'auditSafetyPanel';
      var suBox = $('suSecurityControls');
      if (suBox && suBox.parentNode === wrap) suBox.insertAdjacentElement('afterend', panel);
      else wrap.insertBefore(panel, wrap.firstChild);
    }
    return panel;
  }

  async function apiReq(path, method) {
    var headers = { 'Content-Type': 'application/json' };
    var ac = localStorage.getItem('fleetAccessCode') || '';
    if (ac) headers['x-access-code'] = ac;
    var su = sessionStorage.getItem('fleetSuperuserToken') || '';
    if (su) headers['x-superuser-token'] = su;
    var u = localStorage.getItem('fleetUsername') || '';
    if (u) headers['x-fleet-user'] = encodeURIComponent(u);
    var res = await fetch(baseUrl() + path, { method: method || 'GET', headers: headers });
    var j = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
    return j;
  }

  async function loadData() {
    var host = ensureHost();
    if (!host) return;
    if (!sessionStorage.getItem('fleetSuperuserToken')) {
      S.error = 'Verrouillé — déverrouillez les Paramètres (Superuser) pour consulter l\'Audit.';
      render();
      return;
    }
    S.loading = true;
    S.error = '';
    render();
    try {
      if (S.view === 'logs') {
        var qs = [];
        if (S.q) qs.push('q=' + encodeURIComponent(S.q));
        if (S.source) qs.push('source=' + encodeURIComponent(S.source));
        if (S.collection) qs.push('collection=' + encodeURIComponent(S.collection));
        var r = await apiReq('/api/audit/logs' + (qs.length ? ('?' + qs.join('&')) : ''));
        S.logs = r.logs || [];
        S.totalLogs = r.totalLogs || S.logs.length;
        S.activeBackups = r.activeBackups || 0;
      } else {
        var b = await apiReq('/api/audit/backups');
        S.backups = b.backups || [];
        S.activeBackups = b.count || S.backups.length;
      }
    } catch (e) {
      S.error = e.message;
    }
    S.loading = false;
    render();
  }

  async function restoreBackup(backupId, label) {
    if (!backupId) return;
    if (!window.confirm('Restaurer cet état précédent ?\n\n' + (label || 'Safety backup before change') + '\n\n(Un nouveau backup de sécurité sera aussi pris automatiquement avant la restauration.)')) return;
    try {
      var res = await apiReq('/api/audit/restore/' + encodeURIComponent(backupId), 'POST');
      toast('✅ Restauration terminée : ' + (res.restoredCount || 0) + ' restauré(s), ' + (res.deletedCreatedCount || 0) + ' création(s) annulée(s).', 'success');
      loadData();
    } catch (e) {
      toast('❌ Échec restauration : ' + e.message, 'error');
    }
  }

  function render() {
    var host = ensureHost();
    if (!host) return;

    var rowsHtml = '';
    if (S.loading) {
      rowsHtml = '<div style="padding:24px;text-align:center;color:var(--text-muted)"><i class="fa-solid fa-circle-notch fa-spin"></i> Chargement du journal d\'audit…</div>';
    } else if (S.error) {
      rowsHtml = '<div style="padding:16px;color:#b45309;background:rgba(245,158,11,.1);border-radius:10px;font-size:12px;font-weight:700">🔒 ' + esc(S.error) + '</div>';
    } else if (S.view === 'logs') {
      if (!S.logs.length) {
        rowsHtml = '<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:12px">Aucune modification enregistrée pour ce filtre.</div>';
      } else {
        rowsHtml = '<div class="as-tbl-w"><table class="as-tbl"><thead><tr>' +
          '<th>Date</th><th>Utilisateur</th><th>Source</th><th>Cible &amp; Action</th><th>Avant → Après</th><th>Safety Backup (30j)</th>' +
          '</tr></thead><tbody>' +
          S.logs.map(function (l) {
            var srcBadge = l.source === 'AI'
              ? '<span class="as-src-ai">🤖 IA</span>'
              : '<span class="as-src-app">🖱️ App</span>';
            var bkpCell = l.backupAvailable
              ? '<div style="font-size:10px;color:#059669;font-weight:700;margin-bottom:4px">💾 ' + (l.backupDaysLeft || 0) + 'j restants' + (l.restoredAt ? ' · <span style="color:#d97706">Déjà restauré</span>' : '') + '</div>' +
                '<button type="button" class="as-restore-btn" onclick="AuditSafetyUI.restore(\'' + esc(l.backupId) + '\',\'' + esc(l.backupLabel || l.targetSummary).replace(/'/g, '\\\'') + '\')">↩️ Restaurer</button>'
              : '<span style="font-size:10.5px;color:var(--text-muted)">—</span>';
            return '<tr>' +
              '<td style="white-space:nowrap">' + esc(fmtDate(l.timestamp)) + '</td>' +
              '<td><b>👤 ' + esc(l.username) + '</b></td>' +
              '<td>' + srcBadge + (l.isMajor ? ' <span style="color:#dc2626;font-weight:900;font-size:10px">MAJEUR</span>' : '') + '</td>' +
              '<td><b>' + esc(l.targetSummary || l.action) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(l.collectionName) + ' · ' + (l.itemCount || 1) + ' élém.</div></td>' +
              '<td style="max-width:270px"><div style="font-size:10.5px;color:#64748b"><b>Avant :</b> ' + esc(l.beforeSummary || '—') + '</div><div style="font-size:10.5px;color:#0f172a;margin-top:2px"><b>Après :</b> ' + esc(l.afterSummary || '—') + '</div></td>' +
              '<td>' + bkpCell + '</td>' +
            '</tr>';
          }).join('') +
          '</tbody></table></div>';
      }
    } else {
      if (!S.backups.length) {
        rowsHtml = '<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:12px">Aucun Safety Backup actif dans les 30 derniers jours.</div>';
      } else {
        rowsHtml = '<div class="as-tbl-w"><table class="as-tbl"><thead><tr>' +
          '<th>Nom du Backup</th><th>Utilisateur</th><th>Source</th><th>Collection</th><th>Expiration</th><th>Action</th>' +
          '</tr></thead><tbody>' +
          S.backups.map(function (b) {
            return '<tr>' +
              '<td><b>💾 ' + esc(b.label) + '</b><div style="font-size:10px;color:var(--text-muted)">' + esc(fmtDate(b.createdAt)) + ' · ' + (b.itemCount || 1) + ' doc(s)</div></td>' +
              '<td>👤 ' + esc(b.username) + '</td>' +
              '<td>' + (b.source === 'AI' ? '<span class="as-src-ai">🤖 IA</span>' : '<span class="as-src-app">🖱️ App</span>') + '</td>' +
              '<td>' + esc(b.collectionName) + '</td>' +
              '<td style="white-space:nowrap;color:#059669;font-weight:800">' + (b.daysLeft || 0) + ' jour(s)</td>' +
              '<td><button type="button" class="as-restore-btn" onclick="AuditSafetyUI.restore(\'' + esc(b._id) + '\',\'' + esc(b.label).replace(/'/g, '\\\'') + '\')">↩️ Restaurer</button>' +
                (b.restoredAt ? '<div style="font-size:9.5px;color:#d97706;margin-top:3px">Restauré le ' + esc(fmtDate(b.restoredAt)) + '</div>' : '') + '</td>' +
            '</tr>';
          }).join('') +
          '</tbody></table></div>';
      }
    }

    host.innerHTML =
      '<div class="as-head">' +
        '<div class="as-title">' +
          '<i class="fa-solid fa-shield-halved" style="color:#1d4ed8;font-size:18px"></i>' +
          '<span>Audit des Modifications &amp; Safety Backups</span>' +
          '<span class="as-badge-ttl">💾 Conservation Auto : 30 jours (' + S.activeBackups + ' actif(s))</span>' +
        '</div>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" class="as-tab' + (S.view === 'logs' ? ' on' : '') + '" onclick="AuditSafetyUI.setView(\'logs\')">📋 Journal (' + S.totalLogs + ')</button>' +
          '<button type="button" class="as-tab' + (S.view === 'backups' ? ' on' : '') + '" onclick="AuditSafetyUI.setView(\'backups\')">💾 Safety Backups (' + S.activeBackups + ')</button>' +
          '<button type="button" class="as-tab" onclick="AuditSafetyUI.refresh()"><i class="fa-solid fa-rotate"></i></button>' +
        '</div>' +
      '</div>' +
      (S.view === 'logs' ? (
        '<div class="as-toolbar">' +
          '<input class="as-inp" type="text" value="' + esc(S.q) + '" placeholder="Rechercher par utilisateur, camion, action…" onkeydown="if(event.key===\'Enter\')AuditSafetyUI.setSearch(this.value)" onchange="AuditSafetyUI.setSearch(this.value)">' +
          '<select class="as-sel" onchange="AuditSafetyUI.setSource(this.value)">' +
            '<option value="">Toutes sources</option>' +
            '<option value="AI"' + (S.source === 'AI' ? ' selected' : '') + '>🤖 Douroub AI</option>' +
            '<option value="APP"' + (S.source === 'APP' ? ' selected' : '') + '>🖱️ Manuel (App)</option>' +
          '</select>' +
          '<select class="as-sel" onchange="AuditSafetyUI.setCollection(this.value)">' +
            '<option value="">Toutes collections</option>' +
            ['Truck', 'Maintenance', 'VehicleReference', 'Driver', 'Trailer', 'Refuel', 'RepairOrder', 'Settings', 'DynamicMaintenanceTemplate'].map(function (c) {
              return '<option value="' + c + '"' + (S.collection === c ? ' selected' : '') + '>' + c + '</option>';
            }).join('') +
          '</select>' +
        '</div>'
      ) : '') +
      rowsHtml;
  }

  window.AuditSafetyUI = {
    refresh: loadData,
    setView: function (v) { S.view = v; loadData(); },
    setSearch: function (q) { S.q = String(q || '').trim(); loadData(); },
    setSource: function (src) { S.source = src || ''; loadData(); },
    setCollection: function (col) { S.collection = col || ''; loadData(); },
    restore: restoreBackup
  };

  function watchSettingsUnlock() {
    // Poll briefly for Superuser unlock / Settings tab visibility
    var lastLoadedTok = '';
    setInterval(function () {
      var wrap = $('suSettingsContentWrap');
      var tab = $('settings');
      var tok = sessionStorage.getItem('fleetSuperuserToken') || '';
      if (wrap && tab && tab.classList.contains('active') && wrap.style.display !== 'none' && tok) {
        if (!$('auditSafetyPanel') || lastLoadedTok !== tok) {
          lastLoadedTok = tok;
          loadData();
        }
      }
    }, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchSettingsUnlock);
  else watchSettingsUnlock();
})();

/* ═══════════════════════════════════════════════════════════════════════
 * mobile-nav-ui.js — Phone Bottom Navigation, Slide-Up Drawer & PWA Installer
 * - Bottom 5-item app bar on phones (Flotte, Carte, Vidange, Douroub AI, Menu)
 * - Slide-up sheet giving 1-tap access to ALL sections + Road Alert
 * - Registers sw.js & handles "Installer sur le Téléphone" (PWA Home Screen icon)
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var deferredInstallPrompt = null;
  var activeTabId = 'dashboard';

  function $(id) { return document.getElementById(id); }

  function goTab(tabId) {
    activeTabId = tabId;
    closeMore();
    if (typeof window.switchTab === 'function') window.switchTab(tabId);
    else if (window.ui && typeof window.ui.switchTab === 'function') window.ui.switchTab(tabId);
    updateActiveHighlight();
  }

  function updateActiveHighlight() {
    var cur = document.querySelector('.tab-content.active');
    var curId = (cur && cur.id) || activeTabId;
    document.querySelectorAll('#mobileBottomNav .mbn-btn[data-mbn]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-mbn') === curId);
    });
  }

  function openMore() {
    var sh = $('mobileMoreSheet');
    if (sh) { renderMoreSheet(); sh.classList.add('open'); }
  }
  function closeMore() {
    var sh = $('mobileMoreSheet');
    if (sh) sh.classList.remove('open');
  }

  function renderMoreSheet() {
    var sh = $('mobileMoreSheet');
    if (!sh) return;
    var items = [
      { id: 'dashboard', ic: 'fa-truck', lbl: 'Flotte Live', col: '#1d4ed8' },
      { id: 'byWilaya', ic: 'fa-map-location-dot', lbl: 'Carte GPS', col: '#0284c7' },
      { id: 'vidangePageSection', ic: 'fa-oil-can', lbl: 'Vidanges', col: '#dc2626' },
      { id: 'vidangeSection', ic: 'fa-screwdriver-wrench', lbl: 'Maintenance', col: '#1e3a8a' },
      { id: 'maintenanceHistory', ic: 'fa-clock-rotate-left', lbl: 'Historique', col: '#881337' },
      { id: 'reports', ic: 'fa-gas-pump', lbl: 'Carburants', col: '#059669' },
      { id: 'disponibiliteSection', ic: 'fa-clipboard-list', lbl: 'Disponibilité', col: '#7c3aed' },
      { id: 'settings', ic: 'fa-gear', lbl: 'Paramètres', col: '#475569' }
    ];
    var pwaBanner = deferredInstallPrompt
      ? '<button type="button" onclick="MobileNavUI.installPwa()" style="width:100%;margin-top:10px;padding:11px;border-radius:12px;border:none;background:linear-gradient(135deg,#059669,#0284c7);color:#fff;font-weight:900;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px"><i class="fa-solid fa-mobile-screen-button"></i> 📲 Installer Douroub FleetOS sur l\'écran d\'accueil</button>'
      : '';

    sh.innerHTML =
      '<div class="mms-card" onclick="event.stopPropagation()">' +
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<b style="font-size:15px">📱 Navigation Douroub FleetOS</b>' +
          '<button type="button" onclick="MobileNavUI.closeMore()" style="border:none;background:rgba(15,23,42,.08);width:32px;height:32px;border-radius:10px;font-weight:900;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">' +
          '<button type="button" onclick="MobileNavUI.openAi()" style="padding:11px;border-radius:12px;border:none;background:linear-gradient(135deg,#4f46e5,#0284c7);color:#fff;font-weight:900;font-size:12.5px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:7px"><i class="fa-solid fa-wand-magic-sparkles"></i> Chat Douroub AI</button>' +
          '<button type="button" onclick="MobileNavUI.openHazard()" style="padding:11px;border-radius:12px;border:none;background:linear-gradient(135deg,#d97706,#ea580c);color:#fff;font-weight:900;font-size:12.5px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:7px"><i class="fa-solid fa-triangle-exclamation"></i> Route Coupée</button>' +
        '</div>' +
        pwaBanner +
        '<div class="mms-grid">' +
          items.map(function (it) {
            return '<button type="button" class="mms-tile" onclick="MobileNavUI.go(\'' + it.id + '\')">' +
              '<i class="fa-solid ' + it.ic + '" style="color:' + it.col + '"></i><span>' + it.lbl + '</span></button>';
          }).join('') +
        '</div>' +
      '</div>';
  }

  function mountDom() {
    if (!$('mobileBottomNav')) {
      var nav = document.createElement('nav');
      nav.id = 'mobileBottomNav';
      nav.innerHTML =
        '<button type="button" class="mbn-btn active" data-mbn="dashboard" onclick="MobileNavUI.go(\'dashboard\')"><i class="fa-solid fa-truck"></i><span>Flotte</span></button>' +
        '<button type="button" class="mbn-btn" data-mbn="byWilaya" onclick="MobileNavUI.go(\'byWilaya\')"><i class="fa-solid fa-map-location-dot"></i><span>Carte</span></button>' +
        '<button type="button" class="mbn-btn" onclick="MobileNavUI.openAi()"><span class="mbn-ai-pill"><i class="fa-solid fa-wand-magic-sparkles"></i></span><span style="color:#4f46e5">Douroub AI</span></button>' +
        '<button type="button" class="mbn-btn" data-mbn="vidangePageSection" onclick="MobileNavUI.go(\'vidangePageSection\')"><i class="fa-solid fa-oil-can" style="color:#dc2626"></i><span>Vidange</span></button>' +
        '<button type="button" class="mbn-btn" onclick="MobileNavUI.openMore()"><i class="fa-solid fa-bars"></i><span>Menu</span></button>';
      document.body.appendChild(nav);
    }
    if (!$('mobileMoreSheet')) {
      var sh = document.createElement('div');
      sh.id = 'mobileMoreSheet';
      sh.onclick = closeMore;
      document.body.appendChild(sh);
    }
  }

  window.MobileNavUI = {
    go: goTab,
    openMore: openMore,
    closeMore: closeMore,
    openAi: function () { closeMore(); if (window.FleetAIChat && FleetAIChat.openFromHeader) FleetAIChat.openFromHeader(); },
    openHazard: function () { closeMore(); if (window.FleetCompanion && FleetCompanion.openHazardModal) FleetCompanion.openHazardModal(); },
    installPwa: async function () {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try { await deferredInstallPrompt.userChoice; } catch (_) {}
      deferredInstallPrompt = null;
      closeMore();
    }
  };

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  function init() {
    mountDom();
    setInterval(updateActiveHighlight, 1200);
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* ═══════════════════════════════════════════════════════════════════════
 * notif-onboard-ui.js — Elegant First-Startup Notification & Email Wizard
 * - Clear grouped toggle cards explaining Screen (Popup) vs Email (24h/24)
 * - Direct email subscription wired to POST /api/email-alerts/subscribe
 * - Quick presets (Essentiel / Tout / Aucun), Sound Tester & Browser Push
 * - Works seamlessly on Light (default) & Dark themes
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var ONBOARD_KEY = 'fleet_notif_onboarded_v3';
  var PREFS_KEY = 'fleet_notif_prefs';
  var SOUND_KEY = 'fleet_notif_sound';
  var LANG_KEY = 'fleet_preferred_lang';
  var EMAIL_KEY = 'fleet_user_email';
  var LABEL_KEY = 'fleet_user_label';
  var EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var LANG_OPTIONS = [
    { id: 'fr', flag: '🇫🇷', title: 'Français', sub: 'Alertes & IA en Français clair (sans Darija)', sample: '🚛 T001 est bien rentré au site — prêt pour contrôle documents ✨' },
    { id: 'ar', flag: '🇩🇿', title: 'العربية / الدارجة', sub: 'إشعارات ومساعد ذكي بالدارجة الجزائرية', sample: '🚛 T001 دخل للبارك على السلامة — شوف مع الشوفور الوراق ✨' },
    { id: 'en', flag: '🇬🇧', title: 'English', sub: 'Alerts, Sahara tips & AI in English', sample: '🚛 T001 arrived safely at site — ready for next dispatch ✨' }
  ];
  var selectedLang = localStorage.getItem(LANG_KEY) || localStorage.getItem('douroub_ai_lang') || 'fr';
  if (selectedLang !== 'fr' && selectedLang !== 'ar' && selectedLang !== 'en') selectedLang = 'fr';

  var GROUPS = [
    {
      title: '🚨 Sécurité & Conduite',
      color: '#dc2626',
      items: [
        { key: 'speeding', emailEv: ['speed'], label: 'Excès de vitesse', desc: 'Alerte immédiate lorsqu\'un camion dépasse la limite autorisée.', both: true, rec: true },
        { key: 'route_deviation', emailEv: [], label: 'Déviation d\'itinéraire', desc: 'Prévient si un camion sort de son trajet prévu.', both: false, rec: true },
        { key: 'immobilisation', emailEv: [], label: 'Arrêt / Immobilisation prolongée', desc: 'Signale un camion arrêté trop longtemps hors zone prévue.', both: false, rec: false }
      ]
    },
    {
      title: '⛽ Carburant & Anti-Vol',
      color: '#d97706',
      items: [
        { key: 'fuel_low', emailEv: [], label: 'Carburant bas ou critique', desc: 'Avertit quand le réservoir descend sous le seuil d\'alerte.', both: false, rec: true },
        { key: 'fuel_refill', emailEv: [], label: 'Remplissage détecté', desc: 'Informe à chaque plein gasoil détecté automatiquement.', both: false, rec: true },
        { key: 'fuel_suspect', emailEv: [], label: 'Anomalie / Chute suspecte', desc: 'Alerte en cas de baisse rapide anormale ou vol potentiel.', both: false, rec: true }
      ]
    },
    {
      title: '🛢️ Vidanges & Ateliers',
      color: '#1e3a8a',
      items: [
        { key: 'vidange_due', emailEv: ['vidange_due'], label: 'Vidange due ou en retard', desc: 'Rappelle les camions proches ou au-delà de l\'échéance km.', both: true, rec: true },
        { key: 'maintenance_gps', emailEv: ['zone_maint_enter', 'zone_maint_exit', 'maint_auto_logged'], label: 'Entrée / Sortie Atelier GPS', desc: 'Prévient dès qu\'un camion entre ou sort d\'un garage/atelier.', both: true, rec: true },
        { key: 'atelier_late', emailEv: [], label: 'Atelier Biskra (bons en retard)', desc: 'Signale les bons de réparation ouverts depuis trop longtemps.', both: false, rec: true },
        { key: 'maintenance_due', emailEv: [], label: 'Maintenance planifiée', desc: 'Rappel des entretiens programmés à venir.', both: false, rec: false }
      ]
    },
    {
      title: '📋 Zones, Documents & Système',
      color: '#059669',
      items: [
        { key: 'doc_expiring', emailEv: [], label: 'Documents à renouveler', desc: 'Alerte avant l\'expiration (assurance, visite technique, etc.).', both: false, rec: true },
        { key: 'geofence', emailEv: ['zone_other_enter', 'zone_other_exit'], label: 'Entrée / Sortie Zones (Clients / Base)', desc: 'Suit l\'arrivée et le départ sur vos sites clients et base principale.', both: true, rec: false },
        { key: 'info', emailEv: [], label: 'Messages système', desc: 'Informations générales et confirmations d\'opérations.', both: false, rec: true }
      ]
    }
  ];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function baseUrl() { return (typeof FLEET_CONFIG !== 'undefined' && FLEET_CONFIG.API && FLEET_CONFIG.API.baseUrl) || ''; }
  function accessCode() { return localStorage.getItem('fleetAccessCode') || (window.ui && window.ui.currentCode) || ''; }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }

  function injectCss() {
    if ($('nobCss')) return;
    var st = document.createElement('style');
    st.id = 'nobCss';
    st.textContent = [
      '#notifOnboardModal{--nob-bg:#ffffff;--nob-surf:#f8fafc;--nob-bd:#e2e8f0;--nob-tx:#0f172a;--nob-mu:#64748b;--nob-card:#ffffff;--nob-hov:#f1f5f9}',
      ':root:not([data-theme="light"]) #notifOnboardModal{--nob-bg:#0f172a;--nob-surf:#131c2e;--nob-bd:rgba(255,255,255,.12);--nob-tx:#f8fafc;--nob-mu:#94a3b8;--nob-card:#1a2438;--nob-hov:#222f47}',
      '#notifOnboardModal{position:fixed;inset:0;z-index:999999;background:rgba(15,23,42,.52);backdrop-filter:blur(8px);display:none;align-items:center;justify-content:center;padding:16px;font-family:inherit}',
      '.nob-box{background:var(--nob-bg);color:var(--nob-tx);border:1px solid var(--nob-bd);border-radius:22px;width:100%;max-width:720px;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 28px 80px rgba(15,23,42,.32);animation:nobIn .25s ease}',
      '@keyframes nobIn{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}',
      '.nob-head{padding:20px 24px;background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 58%,#0284c7 100%);color:#fff;display:flex;align-items:flex-start;justify-content:space-between;gap:14px}',
      '.nob-head h2{margin:0;font-size:19px;font-weight:900;color:#fff;letter-spacing:-.2px}',
      '.nob-head p{margin:4px 0 0;font-size:12.5px;color:rgba(255,255,255,.86);line-height:1.45}',
      '.nob-x{width:32px;height:32px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.12);color:#fff;font-size:16px;cursor:pointer;flex-shrink:0}',
      '.nob-body{padding:18px 22px;overflow-y:auto;display:flex;flex-direction:column;gap:15px;background:var(--nob-surf)}',
      '.nob-channels{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '@media(max-width:560px){.nob-channels,.nob-grid{grid-template-columns:1fr!important}}',
      '.nob-ch{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;background:var(--nob-card);border:1px solid var(--nob-bd);font-size:11.5px}',
      '.nob-ch-ic{width:34px;height:34px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;font-size:15px;flex-shrink:0}',
      '.nob-lang-card{background:var(--nob-card);border:1.5px solid rgba(124,58,237,.35);border-radius:15px;padding:13px 15px;box-shadow:0 4px 14px rgba(124,58,237,.08)}',
      '.nob-lang-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:9px}',
      '@media(max-width:560px){.nob-lang-grid{grid-template-columns:1fr}}',
      '.nob-lopt{display:flex;flex-direction:column;gap:3px;padding:10px 11px;border-radius:12px;border:1.5px solid var(--nob-bd);background:var(--nob-surf);cursor:pointer;transition:.16s;text-align:left}',
      '.nob-lopt:hover{border-color:#7c3aed;background:var(--nob-hov)}',
      '.nob-lopt.on{border-color:#7c3aed;background:linear-gradient(135deg,rgba(124,58,237,.12),rgba(2,132,199,.1));box-shadow:0 0 0 2px rgba(124,58,237,.18)}',
      '.nob-lang-prev{margin-top:9px;padding:7px 10px;border-radius:9px;background:var(--nob-surf);border:1px dashed var(--nob-bd);font-size:11.5px;color:var(--nob-tx);display:flex;align-items:center;gap:7px}',
      '.nob-mail-card{background:var(--nob-card);border:1.5px solid rgba(2,132,199,.38);border-radius:15px;padding:14px 16px;box-shadow:0 4px 14px rgba(2,132,199,.07)}',
      '.nob-mail-grid{display:grid;grid-template-columns:1.5fr 1fr;gap:9px;margin-top:9px}',
      '@media(max-width:560px){.nob-mail-grid{grid-template-columns:1fr}}',
      '.nob-inp{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1.5px solid var(--nob-bd);background:var(--nob-surf);color:var(--nob-tx);font-size:13px;outline:none;font-family:inherit;transition:border-color .15s}',
      '.nob-inp:focus{border-color:#0284c7;background:var(--nob-card)}',
      '.nob-presets{display:flex;gap:7px;flex-wrap:wrap;align-items:center;justify-content:space-between}',
      '.nob-pbtn{padding:6px 12px;border-radius:999px;border:1px solid var(--nob-bd);background:var(--nob-card);color:var(--nob-tx);font-size:11.5px;font-weight:700;cursor:pointer;transition:.14s}',
      '.nob-pbtn:hover{border-color:#0284c7;color:#0284c7}',
      '.nob-pbtn.rec{border-color:rgba(2,132,199,.45);background:rgba(2,132,199,.08);color:#0284c7}',
      '.nob-grp-t{font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.45px;margin:2px 0 7px;display:flex;align-items:center;gap:6px}',
      '.nob-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
      '.nob-item{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:11px 12px;border-radius:12px;background:var(--nob-card);border:1.5px solid var(--nob-bd);cursor:pointer;transition:.15s;user-select:none}',
      '.nob-item:hover{background:var(--nob-hov);border-color:rgba(2,132,199,.4)}',
      '.nob-item.on{border-color:rgba(2,132,199,.5);background:rgba(2,132,199,.045)}',
      '.nob-tag{display:inline-flex;align-items:center;gap:3px;font-size:9.5px;font-weight:800;padding:1.5px 6px;border-radius:999px;margin-top:5px}',
      '.nob-tag.scr{background:rgba(100,116,139,.12);color:var(--nob-mu)}',
      '.nob-tag.both{background:rgba(2,132,199,.12);color:#0284c7}',
      '.nob-sw{position:relative;width:38px;height:21px;flex-shrink:0;margin-top:2px}',
      '.nob-sw input{opacity:0;width:0;height:0;position:absolute}',
      '.nob-sl{position:absolute;inset:0;border-radius:999px;background:#cbd5e1;transition:.2s}',
      '.nob-sl:before{content:"";position:absolute;width:15px;height:15px;left:3px;top:3px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:.2s}',
      '.nob-sw input:checked+.nob-sl{background:linear-gradient(135deg,#0284c7,#1d4ed8)}',
      '.nob-sw input:checked+.nob-sl:before{transform:translateX(17px)}',
      '.nob-util{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;padding:11px 14px;border-radius:12px;background:var(--nob-card);border:1px solid var(--nob-bd)}',
      '.nob-foot{padding:14px 22px;background:var(--nob-bg);border-top:1px solid var(--nob-bd);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}',
      '.nob-btn-pri{padding:10px 22px;border:none;border-radius:11px;background:linear-gradient(135deg,#0284c7,#1e3a8a);color:#fff;font-size:13.5px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px rgba(2,132,199,.32);display:inline-flex;align-items:center;gap:7px}',
      '.nob-btn-pri:hover{filter:brightness(1.06);transform:translateY(-1px)}',
      '.nob-btn-pri[disabled]{opacity:.65;cursor:wait}',
      '.nob-btn-sec{padding:10px 16px;border:1px solid var(--nob-bd);border-radius:11px;background:var(--nob-card);color:var(--nob-mu);font-size:12.5px;font-weight:700;cursor:pointer}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function permBadgeHtml() {
    if (!('Notification' in window)) return '<span style="font-size:11px;color:var(--nob-mu)">Non supporté</span>';
    if (Notification.permission === 'granted') return '<span style="font-size:11px;font-weight:800;color:#059669">✅ Notifications navigateur autorisées</span>';
    if (Notification.permission === 'denied') return '<span style="font-size:11px;font-weight:700;color:#dc2626">⛔ Bloquées dans le navigateur</span>';
    return '<button type="button" class="nob-pbtn rec" onclick="NotifOnboard.askBrowserPerm()">🔔 Autoriser les popups navigateur</button>';
  }

  function render() {
    injectCss();
    var modal = $('notifOnboardModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'notifOnboardModal';
      document.body.appendChild(modal);
    }
    var prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch (_) {}
    var sound = localStorage.getItem(SOUND_KEY) || 'beep';
    var savedEmail = localStorage.getItem(EMAIL_KEY) || '';
    var savedLabel = localStorage.getItem(LABEL_KEY) || '';

    var groupsHtml = GROUPS.map(function (g) {
      var cards = g.items.map(function (it) {
        var val = prefs[it.key];
        var checked = val === undefined ? it.rec : (val !== false && val !== 'disabled');
        return '<label class="nob-item' + (checked ? ' on' : '') + '" data-nob-card="' + it.key + '">' +
          '<div style="min-width:0;flex:1">' +
            '<div style="font-size:12.5px;font-weight:800;color:var(--nob-tx)">' + esc(it.label) + '</div>' +
            '<div style="font-size:11px;color:var(--nob-mu);line-height:1.35;margin-top:2px">' + esc(it.desc) + '</div>' +
            '<span class="nob-tag ' + (it.both ? 'both' : 'scr') + '">' + (it.both ? '🔔 Écran + 📧 Email' : '🔔 Écran uniquement') + '</span>' +
          '</div>' +
          '<span class="nob-sw"><input type="checkbox" data-notif-key="' + it.key + '"' + (checked ? ' checked' : '') + ' onchange="NotifOnboard.onToggle(this)"><span class="nob-sl"></span></span>' +
        '</label>';
      }).join('');
      return '<div><div class="nob-grp-t" style="color:' + g.color + '">' + g.title + '</div><div class="nob-grid">' + cards + '</div></div>';
    }).join('');

    var savedLang = localStorage.getItem(LANG_KEY) || localStorage.getItem('douroub_ai_lang') || selectedLang || 'fr';
    if (savedLang === 'fr' || savedLang === 'ar' || savedLang === 'en') selectedLang = savedLang;
    var activeLangObj = LANG_OPTIONS.find(function (l) { return l.id === selectedLang; }) || LANG_OPTIONS[0];
    var langCardsHtml = LANG_OPTIONS.map(function (l) {
      var isOn = l.id === selectedLang;
      return '<button type="button" class="nob-lopt' + (isOn ? ' on' : '') + '" data-nob-lang="' + l.id + '" onclick="NotifOnboard.selectLang(\'' + l.id + '\')">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span style="font-size:14px;font-weight:900;color:var(--nob-tx)">' + l.flag + ' ' + esc(l.title) + '</span>' + (isOn ? '<span style="color:#7c3aed;font-weight:900">✓</span>' : '') + '</div>' +
        '<div style="font-size:10.5px;color:var(--nob-mu);line-height:1.35"' + (l.id === 'ar' ? ' dir="rtl"' : '') + '>' + esc(l.sub) + '</div>' +
      '</button>';
    }).join('');

    modal.innerHTML =
      '<div class="nob-box">' +
        '<div class="nob-head">' +
          '<div style="display:flex;gap:13px;align-items:flex-start">' +
            '<span style="width:46px;height:46px;border-radius:14px;background:rgba(255,255,255,.16);display:inline-flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">🌍</span>' +
            '<div><h2>Bienvenue — Langue &amp; Alertes Flotte</h2>' +
            '<p>Choisissez votre langue préférée (Notifications + Assistant IA) et vos alertes. Modifiable à tout moment via la cloche 🔔.</p></div>' +
          '</div>' +
          '<button type="button" class="nob-x" title="Fermer" onclick="skipOnboardPrefs()">✕</button>' +
        '</div>' +
        '<div class="nob-body">' +
          '<div style="padding:10px 13px;border-radius:12px;background:rgba(245,158,11,.1);border:1.5px solid rgba(245,158,11,.42);font-size:11.5px;line-height:1.48;color:var(--nob-tx);display:flex;gap:10px;align-items:flex-start">' +
            '<span style="font-size:16px;flex-shrink:0">🚧</span>' +
            '<div><b>Application en cours de développement (Prototype Beta) — <span dir="rtl">التطبيق قيد التطوير حالياً</span></b><br>' +
            '<span style="color:var(--nob-mu)">Version de test interne développée par CHIKHAOUI Abderrahime. <b>Protection des données (Loi n° 18-07 / 25-11) :</b> les noms des chauffeurs, téléphones, permis, emails et statuts de santé sont anonymisés automatiquement avant tout appel à l\'IA externe.</span></div>' +
          '</div>' +
          '<div class="nob-lang-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<b style="font-size:13px;color:var(--nob-tx)">🌍 Choisissez votre langue / اختر لغتك / Language</b>' +
              '<span style="font-size:10.5px;font-weight:800;color:#7c3aed;background:rgba(124,58,237,.12);padding:2px 8px;border-radius:999px">Notifications + IA</span>' +
            '</div>' +
            '<div class="nob-lang-grid">' + langCardsHtml + '</div>' +
            '<div id="nobLangPreview" class="nob-lang-prev"' + (activeLangObj.id === 'ar' ? ' dir="rtl"' : '') + '><span>👁️</span><span>' + esc(activeLangObj.sample) + '</span></div>' +
          '</div>' +
          '<div class="nob-channels">' +
            '<div class="nob-ch"><span class="nob-ch-ic" style="background:rgba(14,165,233,.14);color:#0284c7"><i class="fa-solid fa-bell"></i></span><div><b style="display:block">Alertes à l\'écran</b><span style="color:var(--nob-mu)">Popups rapides pendant que l\'application est ouverte.</span></div></div>' +
            '<div class="nob-ch"><span class="nob-ch-ic" style="background:rgba(16,185,129,.14);color:#059669"><i class="fa-solid fa-envelope"></i></span><div><b style="display:block">Alertes par Email (24h/24)</b><span style="color:var(--nob-mu)">Reçues même si l\'application est fermée (badges bleus).</span></div></div>' +
          '</div>' +
          '<div class="nob-mail-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<b style="font-size:13px;color:var(--nob-tx)"><i class="fa-solid fa-envelope-circle-check" style="color:#0284c7"></i> Recevoir vos alertes par Email (recommandé)</b>' +
              '<span style="font-size:10.5px;font-weight:700;color:#059669;background:rgba(16,185,129,.12);padding:2px 8px;border-radius:999px">Optionnel</span>' +
            '</div>' +
            '<div class="nob-mail-grid">' +
              '<input id="nobEmail" type="email" class="nob-inp" placeholder="exemple@entreprise.dz" value="' + esc(savedEmail) + '">' +
              '<input id="nobLabel" type="text" class="nob-inp" placeholder="Votre nom ou poste (ex: Chef de parc)" value="' + esc(savedLabel) + '">' +
            '</div>' +
            '<label style="display:flex;align-items:center;gap:7px;margin-top:9px;font-size:11.5px;color:var(--nob-mu);cursor:pointer">' +
              '<input id="nobSendWelcome" type="checkbox" checked style="width:15px;height:15px;accent-color:#0284c7"> M\'envoyer un email de confirmation immédiat pour vérifier la réception' +
            '</label>' +
            '<div id="nobMailMsg" style="font-size:11.5px;margin-top:6px;display:none"></div>' +
          '</div>' +
          '<div class="nob-presets">' +
            '<span style="font-size:11.5px;font-weight:800;color:var(--nob-mu)">SÉLECTION RAPIDE :</span>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button type="button" class="nob-pbtn rec" onclick="NotifOnboard.applyPreset(\'recommended\')">⭐ Essentiel (Recommandé)</button>' +
              '<button type="button" class="nob-pbtn" onclick="NotifOnboard.applyPreset(\'all\')">✅ Tout activer</button>' +
              '<button type="button" class="nob-pbtn" onclick="NotifOnboard.applyPreset(\'none\')">🚫 Aucune</button>' +
            '</div>' +
          '</div>' +
          groupsHtml +
          '<div class="nob-util">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<span style="font-size:12px;font-weight:700"><i class="fa-solid fa-volume-high" style="color:#0284c7"></i> Son :</span>' +
              '<select id="nobSound" class="nob-inp" style="width:auto;padding:5px 10px;font-size:12px" onchange="NotifOnboard.setSound(this.value)">' +
                '<option value="beep"' + (sound === 'beep' ? ' selected' : '') + '>Bip standard</option>' +
                '<option value="chime"' + (sound === 'chime' ? ' selected' : '') + '>Carillon doux</option>' +
                '<option value="pulse"' + (sound === 'pulse' ? ' selected' : '') + '>Impulsion alerte</option>' +
                '<option value="none"' + (sound === 'none' ? ' selected' : '') + '>Muet (silencieux)</option>' +
              '</select>' +
              '<button type="button" class="nob-pbtn" onclick="NotifOnboard.testSound()">🔊 Tester</button>' +
            '</div>' +
            '<div id="nobPermWrap">' + permBadgeHtml() + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="nob-foot">' +
          '<label style="display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:var(--nob-mu);cursor:pointer">' +
            '<input type="checkbox" id="dontShowNotifOnboardAgain" checked style="width:16px;height:16px;accent-color:#0284c7"> Ne plus afficher au démarrage' +
          '</label>' +
          '<div style="display:flex;gap:9px;align-items:center">' +
            '<button type="button" class="nob-btn-sec" onclick="skipOnboardPrefs()">Plus tard</button>' +
            '<button type="button" id="nobSaveBtn" class="nob-btn-pri" onclick="saveOnboardPrefs()"><i class="fa-solid fa-check"></i> Enregistrer &amp; Activer</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    modal.style.display = 'flex';
  }

  function selectLang(lg) {
    if (lg !== 'fr' && lg !== 'ar' && lg !== 'en') return;
    selectedLang = lg;
    if (window.FleetNotifications && typeof window.FleetNotifications.setLanguage === 'function') {
      window.FleetNotifications.setLanguage(lg);
    } else {
      localStorage.setItem(LANG_KEY, lg);
      localStorage.setItem('douroub_ai_lang', lg);
    }
    document.querySelectorAll('#notifOnboardModal [data-nob-lang]').forEach(function (btn) {
      var id = btn.getAttribute('data-nob-lang');
      var isOn = id === lg;
      btn.classList.toggle('on', isOn);
      var lObj = LANG_OPTIONS.find(function (x) { return x.id === id; });
      if (lObj) {
        btn.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span style="font-size:14px;font-weight:900;color:var(--nob-tx)">' + lObj.flag + ' ' + esc(lObj.title) + '</span>' + (isOn ? '<span style="color:#7c3aed;font-weight:900">✓</span>' : '') + '</div>' +
          '<div style="font-size:10.5px;color:var(--nob-mu);line-height:1.35"' + (lObj.id === 'ar' ? ' dir="rtl"' : '') + '>' + esc(lObj.sub) + '</div>';
      }
    });
    var prev = $('nobLangPreview');
    var active = LANG_OPTIONS.find(function (x) { return x.id === lg; });
    if (prev && active) {
      prev.setAttribute('dir', active.id === 'ar' ? 'rtl' : 'ltr');
      prev.innerHTML = '<span>👁️</span><span>' + esc(active.sample) + '</span>';
    }
  }

  function onToggle(cb) {
    var card = cb.closest('[data-nob-card]');
    if (card) card.classList.toggle('on', !!cb.checked);
  }

  function applyPreset(mode) {
    var recMap = {};
    GROUPS.forEach(function (g) { g.items.forEach(function (it) { recMap[it.key] = it.rec; }); });
    document.querySelectorAll('#notifOnboardModal input[data-notif-key]').forEach(function (cb) {
      var k = cb.getAttribute('data-notif-key');
      cb.checked = mode === 'all' ? true : (mode === 'none' ? false : !!recMap[k]);
      onToggle(cb);
    });
  }

  function setSound(v) { localStorage.setItem(SOUND_KEY, v || 'beep'); }
  function testSound() {
    var v = ($('nobSound') && $('nobSound').value) || 'beep';
    localStorage.setItem(SOUND_KEY, v);
    if (v !== 'none' && window.FleetNotifications && typeof window.FleetNotifications.playSound === 'function') {
      window.FleetNotifications.playSound('info');
    }
  }
  async function askBrowserPerm() {
    if (window.FleetNotifications && typeof window.FleetNotifications.requestPermission === 'function') {
      await window.FleetNotifications.requestPermission();
    } else if ('Notification' in window) {
      try { await Notification.requestPermission(); } catch (_) {}
    }
    var w = $('nobPermWrap'); if (w) w.innerHTML = permBadgeHtml();
  }

  async function save() {
    var email = ($('nobEmail') && $('nobEmail').value || '').trim().toLowerCase();
    var label = ($('nobLabel') && $('nobLabel').value || '').trim();
    var sendWelcome = !!($('nobSendWelcome') && $('nobSendWelcome').checked);
    var msgEl = $('nobMailMsg');
    if (msgEl) { msgEl.style.display = 'none'; msgEl.textContent = ''; }

    if (email && !EMAIL_RX.test(email)) {
      if (msgEl) {
        msgEl.style.display = 'block';
        msgEl.style.color = '#dc2626';
        msgEl.textContent = '⚠️ Veuillez saisir une adresse email valide (ex: nom@entreprise.dz) ou laisser le champ vide.';
      }
      if ($('nobEmail')) $('nobEmail').focus();
      return;
    }

    var prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch (_) {}
    var emailEvents = {
      zone_maint_enter: false, zone_maint_exit: false, maint_auto_logged: false,
      speed: false, vidange_due: false, zone_other_enter: false, zone_other_exit: false
    };
    document.querySelectorAll('#notifOnboardModal input[data-notif-key]').forEach(function (cb) {
      var k = cb.getAttribute('data-notif-key');
      prefs[k] = cb.checked ? 'popup' : false;
    });
    GROUPS.forEach(function (g) {
      g.items.forEach(function (it) {
        if (prefs[it.key] !== false) {
          it.emailEv.forEach(function (evKey) { emailEvents[evKey] = true; });
        }
      });
    });

    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    if (window.FleetNotifications && typeof window.FleetNotifications.setLanguage === 'function') {
      window.FleetNotifications.setLanguage(selectedLang);
    } else {
      localStorage.setItem(LANG_KEY, selectedLang);
      localStorage.setItem('douroub_ai_lang', selectedLang);
    }
    if ($('nobSound')) localStorage.setItem(SOUND_KEY, $('nobSound').value);
    var dontShow = !($('dontShowNotifOnboardAgain')) || $('dontShowNotifOnboardAgain').checked;
    if (dontShow) localStorage.setItem(ONBOARD_KEY, 'true');

    var btn = $('nobSaveBtn');
    if (email) {
      localStorage.setItem(EMAIL_KEY, email);
      localStorage.setItem(LABEL_KEY, label);
      if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Activation…'; }
      try {
        var r = await fetch(baseUrl() + '/api/email-alerts/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode() },
          body: JSON.stringify({ email: email, label: label, events: emailEvents, sendWelcome: sendWelcome })
        });
        var j = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        toast(j.testSent ? ('✅ Alertes activées + email de confirmation envoyé à ' + email) : ('✅ Alertes activées pour ' + email), 'success');
      } catch (e) {
        toast('Préférences écran sauvegardées (email en attente : ' + e.message + ')', 'warning');
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> Enregistrer &amp; Activer'; }
      }
    } else {
      toast('✅ Préférences de notifications sauvegardées !', 'success');
    }

    var modal = $('notifOnboardModal');
    if (modal) modal.style.display = 'none';
  }

  function skip() {
    if (window.FleetNotifications && typeof window.FleetNotifications.setLanguage === 'function') {
      window.FleetNotifications.setLanguage(selectedLang);
    } else {
      localStorage.setItem(LANG_KEY, selectedLang);
    }
    var dontShow = $('dontShowNotifOnboardAgain') && $('dontShowNotifOnboardAgain').checked;
    if (dontShow) localStorage.setItem(ONBOARD_KEY, 'true');
    var modal = $('notifOnboardModal');
    if (modal) modal.style.display = 'none';
  }

  window.NotifOnboard = { render: render, selectLang: selectLang, onToggle: onToggle, applyPreset: applyPreset, setSound: setSound, testSound: testSound, askBrowserPerm: askBrowserPerm, save: save, skip: skip };
  window.showNotifOnboard = render;
  window.saveOnboardPrefs = save;
  window.skipOnboardPrefs = skip;

  // Auto-open on first visit AFTER login overlay is dismissed so it's never hidden behind login
  function tryAutoShow() {
    if (localStorage.getItem(ONBOARD_KEY)) return;
    var ov = $('loginOverlay');
    if (ov && ov.style.display !== 'none' && window.getComputedStyle(ov).display !== 'none') {
      setTimeout(tryAutoShow, 1200);
      return;
    }
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(tryAutoShow, 1600); });
  else setTimeout(tryAutoShow, 1600);
})();

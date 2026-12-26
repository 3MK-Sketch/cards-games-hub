(function () {
  'use strict';

  /**
   * Frontend modular games catalog.
   * Matches backend/games/registry.js + catalog.js.
   * When adding a new game, add its entry here with status: 'playable'
   * and register its view renderer in app.js.
   */
  const GAMES_CATALOG = [
    {id:'mafia',icon:'🎩',gradient:'linear-gradient(120deg,#642337,#101931)',status:'playable',minPlayers:5,maxPlayers:12,name:{en:'Mafia',ar:'المافيا'},description:{en:'Protect the town or deceive your friends under cover of night.',ar:'احمِ المدينة أو اخدع أصدقاءك تحت جنح الليل.'}},
    {
      id: 'codenames', icon: '🕵️', gradient: 'linear-gradient(135deg, rgba(244,63,94,.55), rgba(56,189,248,.48))', status: 'playable', minPlayers: 4, maxPlayers: 16, badgeKey: 'wordsBadge',
      name: { en: 'Codenames', ar: 'الأسماء الرمزية' },
      description: { en: 'Lead your team through a field of secret words. One clue can change everything.', ar: 'قد فريقك عبر شبكة من الكلمات السرية. تلميح واحد قد يغير كل شيء.' },
    },
    {
      id: 'memory-cards', icon: '🧠', gradient: 'linear-gradient(135deg, rgba(14,165,233,.55), rgba(99,102,241,.55))', status: 'coming_soon', minPlayers: 2, maxPlayers: 4,
      name: { en: 'Memory', ar: 'لعبة الذاكرة' }, description: { en: 'Flip, remember, and match pairs in a fun head-to-head challenge.', ar: 'اقلب البطاقات وتذكر أماكنها وطابق الأزواج في تحدٍ ممتع.' },
    },
    {
      id: 'bahrain-deal', icon: '🇧🇭', gradient: 'linear-gradient(135deg, rgba(190,30,45,.55), rgba(255,255,255,.18))', status: 'coming_soon', minPlayers: 2, maxPlayers: 6,
      name: { en: 'Bahrain Deal', ar: 'صفقة البحرين' }, description: { en: 'A local deal-making card game is on its way.', ar: 'لعبة أوراق محلية مليئة بالصفقات قادمة قريباً.' },
    },
    {
      id: 'uno', icon: '7', gradient: 'linear-gradient(135deg, rgba(245,158,11,.55), rgba(239,68,68,.48))', status: 'playable', minPlayers: 2, maxPlayers: 10,
      name: { en: 'Paper Pop', ar: 'بيبر بوب' }, description: { en: 'Classic, Flip or No Mercy. Match the top card or echo the last symbol.', ar: 'طابق اللون أو الرمز أو رمز البطاقة السابقة في ثلاثة أطوار.' },
    },
    {
      id: 'baloot', icon: '🃏', gradient: 'linear-gradient(135deg, rgba(16,185,129,.48), rgba(15,23,42,.9))', status: 'coming_soon', minPlayers: 4, maxPlayers: 4,
      name: { en: 'Baloot', ar: 'بلوت' }, description: { en: 'The classic Gulf partnership card game, coming to the Hub.', ar: 'لعبة البلوت الخليجية الشهيرة قادمة إلى المنصة.' },
    },
  ];

  function getGameById(id) {
    return GAMES_CATALOG.find((g) => g.id === id) || null;
  }

  function getLocalizedGameName(id, lang) {
    const g = getGameById(id);
    if (!g) return id;
    return g.name[lang] || g.name.en;
  }

  window.HubGames = {
    catalog: GAMES_CATALOG,
    getGameById,
    getLocalizedGameName,
  };
})();

(function() {
  // =============================================
  // SERVICE WORKER & OFFLINE CACHE
  // =============================================
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("final-sw.js")
      .then(registration => {
        console.log('✅ Final Service Worker registered');
        setupUpdateNotificationSystem(registration);
        setupCacheManagement(registration);
        startPeriodicUpdateChecks(registration);
        trackUserActivityForCaching();
      }).catch(error => {
        console.error('❌ Service Worker failed:', error);
        navigator.serviceWorker.register("service-worker.js");
      });
  }

  function setupUpdateNotificationSystem(registration) {
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data.type === 'UPDATE_AVAILABLE') {
        showUpdateNotification(1);
      } else if (event.data.type === 'UPDATES_FOUND') {
        showUpdateNotification(event.data.count);
      }
    });
    window.checkForUpdatesManually = function() {
      if (registration.active) {
        registration.active.postMessage('checkForUpdates');
        showToast('Checking for updates...', 'info');
      }
    };
  }

  function setupCacheManagement(registration) {
    window.getCacheInfo = function() {
      return new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = (e) => resolve(e.data);
        registration.active?.postMessage('getCacheInfo', [channel.port2]);
      });
    };
    window.clearOfflineCache = function() {
      return new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = (e) => resolve(e.data);
        if (registration.active) {
          registration.active.postMessage('clearCache', [channel.port2]);
        } else {
          caches.keys().then(keys => {
            Promise.all(keys.map(k => caches.delete(k))).then(() => resolve());
          });
        }
      });
    };
    window.prefetchContent = function(urls) {
      if (registration.active) {
        registration.active.postMessage({ type: 'prefetch', urls: urls });
      }
    };
  }

  function startPeriodicUpdateChecks(registration) {
    setTimeout(() => {
      if (navigator.onLine && registration.active) {
        registration.active.postMessage('checkForUpdates');
      }
    }, 3000);
    setInterval(() => {
      if (navigator.onLine) {
        registration.update();
        if (registration.active) {
          registration.active.postMessage('checkForUpdates');
        }
      }
    }, 30 * 60 * 1000);
  }

  function trackUserActivityForCaching() {
    document.addEventListener('DOMContentLoaded', () => {
      document.querySelectorAll('img').forEach(img => {
        if (img.src) window.prefetchContent([img.src]);
      });
      const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          mutation.addedNodes.forEach((node) => {
            if (node.tagName === 'IMG' && node.src) {
              window.prefetchContent([node.src]);
            }
          });
        });
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
  }

  let isNotificationVisible = false;
  function showUpdateNotification(fileCount) {
    if (isNotificationVisible) return;
    if (sessionStorage.getItem('updateDismissed')) return;
    isNotificationVisible = true;
    const notification = document.createElement('div');
    notification.id = 'updateNotification';
    notification.className = 'fixed top-16 right-4 bg-gradient-to-r from-emerald-500 to-teal-600 text-white p-4 rounded-2xl shadow-2xl border border-white/20 z-50 max-w-xs animate-slide-up';
    const message = fileCount === 1 ? 'New study content is ready.' : `${fileCount} items have been updated.`;
    notification.innerHTML = `
      <div class="flex items-start gap-3">
        <div class="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0"><i class="fas fa-sync-alt animate-spin text-sm"></i></div>
        <div class="flex-1 min-w-0">
          <h4 class="font-display font-bold text-sm leading-tight">Update Available</h4>
          <p class="text-xs mt-1 text-emerald-50 leading-relaxed">${message}</p>
          <div class="flex gap-2 mt-3">
            <button onclick="applyUpdateNow()" class="flex-1 bg-white text-emerald-700 px-3 py-1.5 rounded-lg font-semibold hover:bg-emerald-50 transition text-xs">Update</button>
            <button onclick="dismissUpdateNotification()" class="flex-1 bg-transparent border border-white/30 text-white px-3 py-1.5 rounded-lg font-semibold hover:bg-white/10 transition text-xs">Later</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(notification);
    setTimeout(() => {
      const notif = document.getElementById('updateNotification');
      if (notif) { notif.remove(); isNotificationVisible = false; }
    }, 15000);
  }

  window.applyUpdateNow = function() {
    const notification = document.getElementById('updateNotification');
    if (notification) notification.remove();
    isNotificationVisible = false;
    showToast('Applying updates...', 'info');
    setTimeout(() => { window.location.reload(true); }, 1000);
  };

  function dismissUpdateNotification() {
    const notification = document.getElementById('updateNotification');
    if (notification) notification.remove();
    isNotificationVisible = false;
    sessionStorage.setItem('updateDismissed', 'true');
    showToast('Update postponed', 'info');
  }

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    const bg = type === 'success'
      ? 'bg-emerald-600'
      : type === 'error'
        ? 'bg-red-600'
        : 'bg-slate-900 dark:bg-indigo-600';
    toast.className = `fixed bottom-24 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full shadow-xl z-50 ${bg} text-white text-xs font-semibold tracking-tight whitespace-nowrap animate-fade-in`;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2800);
  }

  window.addEventListener('online', () => {
    document.getElementById('offlineIndicator')?.classList.add('hidden');
  });
  window.addEventListener('offline', () => {
    const indicator = document.getElementById('offlineIndicator');
    if (indicator) {
      indicator.classList.remove('hidden');
      showToast('Offline mode: using cached content', 'info');
    }
  });

  // =============================================
  // PERFORMANCE STORAGE SYSTEM
  // =============================================
  let performanceState = {
    attempts: {},
    bestScores: {},
    achievements: {},
    bookmarks: [],
    studyProgress: {},
    customQuizzes: [],
    studyReminders: [],
    globalStats: { totalQuizzes: 0, averageScore: 0, improvement: 0 }
  };

  function initializePerformanceState() {
    const saved = localStorage.getItem('navPerformanceData');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        performanceState = { ...performanceState, ...parsed };
      } catch (e) { console.error('Error loading performance data:', e); }
    }
  }

  function savePerformanceState() {
    localStorage.setItem('navPerformanceData', JSON.stringify(performanceState));
  }

  function addAttempt(subject, chapter, score, total, percentage, mode = 'normal') {
    const chapterKey = `${subject}_${chapter}`;
    const now = new Date();
    const attempt = {
      score, total, percentage: Number(percentage),
      timestamp: now.toISOString(),
      date: now.toLocaleDateString(),
      time: now.toLocaleTimeString(),
      mode
    };
    if (!performanceState.attempts[chapterKey]) performanceState.attempts[chapterKey] = [];
    performanceState.attempts[chapterKey].push(attempt);
    performanceState.attempts[chapterKey].sort((a, b) => b.percentage - a.percentage);
    if (performanceState.attempts[chapterKey].length > 5) performanceState.attempts[chapterKey] = performanceState.attempts[chapterKey].slice(0, 5);
    if (!performanceState.bestScores[chapterKey] || attempt.percentage > performanceState.bestScores[chapterKey]) {
      performanceState.bestScores[chapterKey] = attempt.percentage;
    }
    performanceState.globalStats.totalQuizzes++;
    updateGlobalStatistics();
    checkAchievements(subject, chapter, attempt.percentage, mode);
    savePerformanceState();
  }

  function updateGlobalStatistics() {
    let totalPercentage = 0, count = 0;
    Object.values(performanceState.attempts).forEach(attempts => {
      attempts.forEach(a => { totalPercentage += Number(a.percentage); count++; });
    });
    if (count > 0) performanceState.globalStats.averageScore = totalPercentage / count;
  }

  function calculateChapterStats(chapterKey) {
    const attempts = performanceState.attempts[chapterKey] || [];
    let totalPercentage = 0;
    attempts.forEach(a => totalPercentage += Number(a.percentage));
    let improvement = 0;
    if (attempts.length >= 2) {
      improvement = attempts[0].percentage - attempts[attempts.length - 1].percentage;
    }
    return {
      averageScore: attempts.length ? totalPercentage / attempts.length : 0,
      totalAttempts: attempts.length,
      improvement
    };
  }

  function checkAchievements(subject, chapter, percentage, mode) {
    const key = `${subject}_${chapter}`;
    if (!performanceState.achievements[key]) performanceState.achievements[key] = [];
    const achievements = [
      { id: 'first_quiz', name: 'First Quiz', condition: () => performanceState.attempts[key]?.length === 1 },
      { id: 'perfect_score', name: 'Perfect Score', condition: (p) => p === 100 },
      { id: 'chapter_master', name: 'Chapter Master', condition: (p) => p >= 90 },
      { id: 'chapter_expert', name: 'Chapter Expert', condition: (p) => p >= 85 },
      { id: 'consistent_learner', name: 'Consistent Learner', condition: () => performanceState.attempts[key]?.length >= 3 },
      { id: 'speed_demon', name: 'Speed Demon', condition: (p, s, c, m) => m === 'hard' }
    ];
    achievements.forEach(a => {
      if (a.condition(percentage, subject, chapter, mode) && !performanceState.achievements[key].includes(a.id)) {
        performanceState.achievements[key].push(a.id);
        showAchievementNotification(a.name, `in ${subject} - Chapter ${chapter}`);
      }
    });
  }

  function showAchievementNotification(achievementName, context = "") {
    const notification = document.createElement('div');
    notification.className = 'fixed top-16 right-4 bg-gradient-to-r from-amber-500 to-orange-500 text-white p-3.5 rounded-2xl shadow-2xl border border-white/20 z-50 transform translate-x-full transition-transform duration-300';
    notification.innerHTML = `
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0"><i class="fas fa-trophy text-base"></i></div>
        <div>
          <div class="font-display font-bold text-xs uppercase tracking-wider text-amber-100">Achievement Unlocked</div>
          <div class="text-sm font-semibold">${achievementName} <span class="font-normal text-amber-50">${context}</span></div>
        </div>
      </div>`;
    document.body.appendChild(notification);
    setTimeout(() => notification.style.transform = 'translateX(0)', 80);
    setTimeout(() => {
      notification.style.transform = 'translateX(120%)';
      setTimeout(() => notification.remove(), 300);
    }, 3200);
  }

  // =============================================
  // DATA CONFIGURATION
  // =============================================
  const data = {
    Biology: {
      chapters: [
        { id: 1, title: "1. Cell Structure and Function" },
        { id: 2, title: "2. Genetics" },
        { id: 3, title: "3. Evolution" },
        { id: 4, title: "4. Human Physiology" },
        { id: 5, title: "5. Principles of Inheritance and Variation" },
        { id: 6, title: "6. Organisms and Population" }
      ]
    },
    "Bharat Ratna MCQS": { chapters: [ { id: 1, title: "Bharat Ratna MCQS" } ] },
    Computer: {
      chapters: [
        { id: 1, title: "1. Creating HTML forms using KompoZer" },
        { id: 2, title: "Chapter 2" }, { id: 3, title: "Chapter 3" },
        { id: 4, title: "Chapter 4" }, { id: 5, title: "Chapter 5" }
      ]
    },
    "STD 6th": {
      chapters: [
        { id: 1, title: "1. Evolution" },
        { id: 2, title: "2. Living Organism" }
      ]
    }
  };

  const extraSubjects = [
    { type: "Special", name: "Country - Capital", display: "Countries & Capitals", url: "country-capital.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160383439.jpg" },
    { type: "Special", name: "BIOLOGY Question Paper", display: "BIOLOGY Question Paper", url: "gallery.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160428779.jpg" },
    { type: "Special", name: "COMPUTER Chapter 1 to 10", display: "Computer ALL MCQS", url: "computer.html", image: null },
    { type: "Special", name: "STD 12TH BIOLOGY MCQS", display: "STD 12TH BIOLOGY MCQS", url: "bio.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160453087.jpg" },
    { type: "Special", name: "Verbs", display: "Verbs Practice", url: "Verbs.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160318418.jpg" },
    { type: "Special", name: "Human Body Parts", display: "Human Body Parts", url: "human.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160290869.jpg" },
    { type: "Special", name: "Collective Noun", display: "Collective Nouns", url: "collective noun.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160256811.jpg" },
    { type: "Special", name: "India Map", display: "India Map", url: "india.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160161106.jpg" },
    { type: "Special", name: "Uttar Pradesh Map", display: "Uttar Pradesh Map", url: "UP.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160214009.jpg" },
    { type: "Special", name: "Gujarat Map", display: "Gujarat Map", url: "gujarat.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160188727.jpg" },
    { type: "Special", name: "Tense", display: "Structure of Tense", url: "Tense.html", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160344335.jpg" },
    { type: "Special", name: "L1 PDF", display: "Open L1.pdf", url: "https://amit21686.github.io/NAV_Education/L1.pdf", image: "https://raw.githubusercontent.com/amit21686/NAV-Education/main/images/IMG_1780160480030.jpg" }
  ];

  const timerConfig = { easy: 90, normal: 60, hard: 30 };

  // =============================================
  // APP STATE
  // =============================================
  let state = {
    currentView: 'subjectSelection',
    professionalProfile: {
      personalInfo: { fullName: localStorage.getItem('studentName') || '', email: '', phone: '', dateOfBirth: '', bio: 'Dedicated student.' },
      academicInfo: { classGrade: '12th Grade', school: 'Delhi Public School', board: 'CBSE', rollNumber: '', academicYear: '2024-2025' },
      profilePhotoUrl: null
    },
    selectedSubject: null,
    selectedChapter: null,
    selectedMode: null,
    studentName: localStorage.getItem('studentName') || '',
    testAnswers: [],
    timerInterval: null,
    timerSecondsLeft: 0,
    testSubmitted: false,
    telegramMessageStatus: null,
    currentQuestionIndex: 0,
    darkMode: false,
    jsonQuestions: [],
    jsonNotes: "",
    timePerQuestion: 60,
    isLoading: false,
    navigationStack: ['subjectSelection'],
    questionTransition: null,
    questionDisplayMode: 'single',
    interactiveQuiz: {
      currentQuestion: 0, score: 0, answered: [],
      showExplanation: false, difficulty: 'normal',
      timerSecondsLeft: 0, timerInterval: null, questions: []
    },
    preloadedData: {}
  };

  const TELEGRAM_BOT_TOKEN = "7876285536:AAEdt1KLNJ_jW8fzbbiG7X_08sro2kzWnPk";
  const TELEGRAM_CHAT_ID = "6071885031";
  const app = document.getElementById('app');

  // =============================================
  // UTILITY FUNCTIONS
  // =============================================
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  }

  function getSelectedChapter() {
    const chapters = data[state.selectedSubject]?.chapters || [];
    return chapters.find(ch => ch.id === state.selectedChapter) || {};
  }

  function calculateTotalTime(questions) { return questions.length * state.timePerQuestion; }
  function getTimePerQuestionDisplay() { return Math.floor(state.timePerQuestion / 60) + ' min'; }

  function getSubjectIcon(subject) {
    const icons = {
      'Biology': 'dna',
      'Bharat Ratna MCQS': 'award',
      'Computer': 'laptop-code',
      'STD 6th': 'graduation-cap'
    };
    return icons[subject] || 'book';
  }

  function getSubjectAccent(subject) {
    const accents = {
      'Biology': 'from-emerald-500/15 to-teal-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/20',
      'Bharat Ratna MCQS': 'from-amber-500/15 to-orange-500/15 text-amber-600 dark:text-amber-300 border-amber-500/20',
      'Computer': 'from-sky-500/15 to-blue-500/15 text-sky-600 dark:text-sky-300 border-sky-500/20',
      'STD 6th': 'from-violet-500/15 to-purple-500/15 text-violet-600 dark:text-violet-300 border-violet-500/20'
    };
    return accents[subject] || 'from-indigo-500/15 to-violet-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/20';
  }

  function backButtonHtml(onclickCall, label = 'Back') {
    return `<button type="button" onclick="${onclickCall}" aria-label="${label}" class="w-9 h-9 rounded-xl card-surface flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 active:scale-95 transition shrink-0"><i class="fas fa-arrow-left text-sm"></i></button>`;
  }

  const timedTestChapters = {
    'Biology': [1,2,3,4,5,6],
    'Bharat Ratna MCQS': [1],
    'Computer': [1,2,3,4,5],
    'STD 6th': [1,2]
  };
  function isTimedTestAllowed() {
    return timedTestChapters[state.selectedSubject]?.includes(state.selectedChapter) || false;
  }

  // =============================================
  // JSON LOADING
  // =============================================
  async function tryLoadJsonQuestions(subject, chapter) {
    try {
      let key = subject.toLowerCase().replace(/\s+/g, '');
      if (subject === "STD 6th") key = "std6";
      const resp = await fetch(`/NAV_Education/questions_${key}_${chapter}.json`);
      if (resp.ok) {
        const json = await resp.json();
        return parseJsonQuestions(json);
      }
      return [];
    } catch (e) { return []; }
  }

  async function tryLoadJsonNotes(subject, chapter) {
    try {
      let key = subject.toLowerCase().replace(/\s+/g, '');
      if (subject === "STD 6th") key = "std6";
      const resp = await fetch(`/NAV_Education/notes_${key}_${chapter}.json`);
      if (resp.ok) return await resp.json();
      return "";
    } catch (e) { return ""; }
  }

  async function preloadChapterData(subject, chapters) {
    for (const ch of chapters) {
      const k = `${subject}_${ch.id}`;
      if (!state.preloadedData[k]) state.preloadedData[k] = { questions: [], notes: "", loaded: false };
      Promise.all([tryLoadJsonQuestions(subject, ch.id), tryLoadJsonNotes(subject, ch.id)])
        .then(([questions, notes]) => {
          state.preloadedData[k] = { questions, notes, loaded: true };
        });
    }
  }

  function getPreloadedQuestions() {
    const k = `${state.selectedSubject}_${state.selectedChapter}`;
    return state.preloadedData[k]?.questions || [];
  }
  function getPreloadedNotes() {
    const k = `${state.selectedSubject}_${state.selectedChapter}`;
    return state.preloadedData[k]?.notes || "";
  }

  function parseJsonQuestions(jsonData) {
    const questions = [];
    const list = Array.isArray(jsonData) ? jsonData : jsonData.questions || [];
    list.forEach(item => {
      if (item.question && item.options && item.answer !== undefined) {
        questions.push({ question: item.question, image: item.image || null, table: item.table || null, options: item.options, answer: item.answer, explanation: item.explanation || "" });
      }
    });
    return questions;
  }

  function getCurrentQuizQuestions() {
    const preloaded = getPreloadedQuestions();
    return preloaded.length > 0 ? preloaded : state.jsonQuestions;
  }

  function getCurrentNotes() {
    return getPreloadedNotes() || state.jsonNotes || "No notes available.";
  }

  function renderQuizTable(tableData) {
    if (!tableData?.headers || !tableData?.rows) return '';
    return `<div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 my-3"><table class="min-w-full text-xs sm:text-sm"><thead><tr>${tableData.headers.map(h => `<th class="px-3 py-2 bg-indigo-50/80 dark:bg-indigo-950/60 text-left font-semibold text-indigo-700 dark:text-indigo-300">${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${tableData.rows.map(row => `<tr class="border-t border-slate-100 dark:border-slate-700/70">${row.map(cell => `<td class="px-3 py-2 text-slate-700 dark:text-slate-300">${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function renderQuizImage(imageUrl) {
    if (!imageUrl) return '';
    return `<div class="my-3 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 p-2"><img src="${imageUrl}" alt="Question image" class="w-full max-h-56 object-contain mx-auto rounded-lg" onerror="this.style.display='none'"></div>`;
  }

  // =============================================
  // NOTES FORMATTING
  // =============================================
  function formatNotes(content) {
    if (!content) return '<p class="text-slate-500 dark:text-slate-400">No notes available.</p>';
    if (typeof content === 'object' && content.notes) return renderStructuredNotes(content.notes);
    if (typeof content === 'object') return renderStructuredNotes(content);
    return renderSimpleNotes(content);
  }

  function renderStructuredNotes(notes) {
    let html = '';
    const n = notes.notes || notes;
    if (n.title) html += `<h1>${escapeHtml(n.title)}</h1>`;
    if (n.description) html += `<p>${escapeHtml(n.description)}</p>`;
    if (n.sections) n.sections.forEach(s => { html += renderSection(s); });
    return html;
  }

  function renderSection(section) {
    switch(section.type) {
      case 'text': return `<p>${escapeHtml(section.content)}</p>`;
      case 'heading': return `<h3>${escapeHtml(section.content)}</h3>`;
      case 'list': return `<ul>${section.items.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`;
      case 'definition': return `<div class="definition"><strong>${escapeHtml(section.term)}:</strong> <span>${escapeHtml(section.meaning)}</span></div>`;
      case 'table': return renderTableSection(section);
      case 'image': return renderImageSection(section);
      default: return '';
    }
  }

  function renderTableSection(section) {
    return `<div class="overflow-x-auto my-3"><table><thead><tr>${section.headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${section.rows.map(row => `<tr>${row.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function renderImageSection(section) {
    return `<div class="my-3"><img src="${section.url}" alt="${section.alt || ''}" class="rounded-xl max-w-full border border-slate-200 dark:border-slate-700" /></div>`;
  }

  function renderSimpleNotes(content) {
    return content.replace(/\n/g, '<br>');
  }

  // =============================================
  // INTERACTIVE QUIZ HELPERS
  // =============================================
  function shuffleArray(array) {
    const newArray = [...array];
    for (let i = newArray.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
    }
    return newArray;
  }

  function initializeInteractiveQuiz(difficulty) {
    const originalQuestions = getCurrentQuizQuestions();
    let questions = [];
    switch(difficulty) {
      case 'easy': questions = [...originalQuestions]; break;
      case 'normal': questions = shuffleArray([...originalQuestions]); break;
      case 'hard': questions = shuffleArray([...originalQuestions]); break;
    }
    return { questions, currentQuestion: 0, score: 0, answered: [], showExplanation: false, difficulty, timerSecondsLeft: difficulty === 'hard' ? 60 : 0, timerInterval: null };
  }

  function startInteractiveQuizTimer() {
    if (state.interactiveQuiz.difficulty === 'hard' && state.interactiveQuiz.timerSecondsLeft > 0) {
      state.interactiveQuiz.timerInterval = setInterval(() => {
        state.interactiveQuiz.timerSecondsLeft--;
        const timerElement = document.getElementById('interactiveTimer');
        if (timerElement) timerElement.textContent = formatTime(state.interactiveQuiz.timerSecondsLeft);
        if (state.interactiveQuiz.timerSecondsLeft <= 0) {
          clearInterval(state.interactiveQuiz.timerInterval);
          state.interactiveQuiz.timerInterval = null;
          onInteractiveTimeUp();
        }
      }, 1000);
    }
  }

  function onInteractiveTimeUp() {
    const currentQ = state.interactiveQuiz.currentQuestion;
    if (state.interactiveQuiz.answered[currentQ] === undefined) {
      state.interactiveQuiz.answered[currentQ] = -1;
    }
    state.interactiveQuiz.showExplanation = true;
    render();
  }

  function clearInteractiveQuizTimer() {
    if (state.interactiveQuiz.timerInterval) {
      clearInterval(state.interactiveQuiz.timerInterval);
      state.interactiveQuiz.timerInterval = null;
    }
  }

  // =============================================
  // PROFILE & CROPPER
  // =============================================
  let cropperState = { imageData: null, originalImage: null, scale: 1, offsetX: 0, offsetY: 0, isDragging: false, startX: 0, startY: 0 };
  function openPhotoUpload() { document.getElementById('profilePhotoInput').click(); }
  window.openPhotoUpload = openPhotoUpload;
  function handlePhotoUpload(event) {
    const file = event.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) { showToast('Image size must be < 5MB', 'error'); return; }
      const reader = new FileReader();
      reader.onload = function(e) { showImageCropperModal(e.target.result); };
      reader.readAsDataURL(file);
    }
  }
  window.handlePhotoUpload = handlePhotoUpload;
  function showImageCropperModal(imageData) {
    cropperState.imageData = imageData; cropperState.scale = 1; cropperState.offsetX = 0; cropperState.offsetY = 0;
    const modal = document.getElementById('imageCropperModal');
    modal.classList.remove('hidden'); modal.classList.add('flex');
    loadImageInCropper();
    setTimeout(() => { initializeCropperDrag(); }, 100);
  }
  function loadImageInCropper() {
    const preview = document.getElementById('cropPreview');
    const img = new Image();
    img.onload = function() {
      cropperState.originalImage = img;
      const canvas = preview; const ctx = canvas.getContext('2d');
      canvas.width = 300; canvas.height = 300;
      const canvasSize = 300;
      const imgWidth = img.width, imgHeight = img.height;
      const imgAspect = imgWidth / imgHeight;
      let drawWidth, drawHeight;
      if (imgAspect > 1) { drawHeight = canvasSize; drawWidth = drawHeight * imgAspect; }
      else { drawWidth = canvasSize; drawHeight = drawWidth / imgAspect; }
      drawWidth *= cropperState.scale; drawHeight *= cropperState.scale;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(150, 150, 150, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
      const drawX = (canvasSize - drawWidth) / 2 + cropperState.offsetX;
      const drawY = (canvasSize - drawHeight) / 2 + cropperState.offsetY;
      ctx.drawImage(img, drawX, drawY, drawWidth, drawHeight);
      ctx.restore();
      ctx.strokeStyle = '#6366f1'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(150, 150, 150, 0, Math.PI * 2); ctx.stroke();
    };
    img.src = cropperState.imageData;
  }
  window.updateCropperZoom = function(value) {
    cropperState.scale = parseFloat(value);
    document.getElementById('zoomValue').textContent = Math.round(cropperState.scale * 100) + '%';
    loadImageInCropper();
  };
  window.resetCropper = function() {
    cropperState.scale = 1; cropperState.offsetX = 0; cropperState.offsetY = 0;
    document.getElementById('zoomSlider').value = 1; document.getElementById('zoomValue').textContent = '100%';
    loadImageInCropper();
  };
  window.applyCrop = function() {
    const canvas = document.getElementById('cropPreview');
    const croppedImage = canvas.toDataURL('image/png');
    saveProfileImageToDB(dataURItoBlob(croppedImage)).then(() => {
      state.professionalProfile.profilePhotoUrl = croppedImage;
      updateTopBarLogo();
      closeImageCropperModal();
      renderProfessionalProfileView();
      showToast('Profile photo updated!', 'success');
    });
  };
  function closeImageCropperModal() {
    const modal = document.getElementById('imageCropperModal');
    modal.classList.add('hidden'); modal.classList.remove('flex');
    document.getElementById('profilePhotoInput').value = '';
  }
  window.closeImageCropperModal = closeImageCropperModal;
  function initializeCropperDrag() {
    const canvas = document.getElementById('cropPreview');
    if (!canvas) return;
    canvas.addEventListener('mousedown', (e) => {
      cropperState.isDragging = true;
      const rect = canvas.getBoundingClientRect();
      cropperState.startX = e.clientX - rect.left - cropperState.offsetX;
      cropperState.startY = e.clientY - rect.top - cropperState.offsetY;
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('mousemove', (e) => {
      if (cropperState.isDragging) {
        const rect = canvas.getBoundingClientRect();
        cropperState.offsetX = e.clientX - rect.left - cropperState.startX;
        cropperState.offsetY = e.clientY - rect.top - cropperState.startY;
        loadImageInCropper();
      }
    });
    canvas.addEventListener('mouseup', () => { cropperState.isDragging = false; canvas.style.cursor = 'grab'; });
    canvas.addEventListener('mouseleave', () => { cropperState.isDragging = false; canvas.style.cursor = 'grab'; });
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      cropperState.isDragging = true;
      const rect = canvas.getBoundingClientRect();
      const touch = e.touches[0];
      cropperState.startX = touch.clientX - rect.left - cropperState.offsetX;
      cropperState.startY = touch.clientY - rect.top - cropperState.offsetY;
    });
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (cropperState.isDragging) {
        const rect = canvas.getBoundingClientRect();
        const touch = e.touches[0];
        cropperState.offsetX = touch.clientX - rect.left - cropperState.startX;
        cropperState.offsetY = touch.clientY - rect.top - cropperState.startY;
        loadImageInCropper();
      }
    });
    canvas.addEventListener('touchend', () => { cropperState.isDragging = false; });
  }

  const PROFILE_DB_NAME = 'NAVProfileDB';
  const PROFILE_STORE_NAME = 'profile';
  function openProfileDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(PROFILE_DB_NAME, 1);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(PROFILE_STORE_NAME)) {
          db.createObjectStore(PROFILE_STORE_NAME);
        }
      };
      request.onsuccess = (event) => resolve(event.target.result);
      request.onerror = (event) => reject(event.target.error);
    });
  }
  async function saveProfileImageToDB(blob) {
    const db = await openProfileDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PROFILE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PROFILE_STORE_NAME);
      const req = store.put(blob, 'profileImage');
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e.target.error);
    });
  }
  async function loadProfileImageFromDB() {
    const db = await openProfileDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PROFILE_STORE_NAME, 'readonly');
      const store = tx.objectStore(PROFILE_STORE_NAME);
      const req = store.get('profileImage');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = (e) => reject(e.target.error);
    });
  }
  function dataURItoBlob(dataURI) {
    const byteString = atob(dataURI.split(',')[1]);
    const mimeString = dataURI.split(',')[0].split(':')[1].split(';')[0];
    const ab = new ArrayBuffer(byteString.length);
    const ia = new Uint8Array(ab);
    for (let i = 0; i < byteString.length; i++) { ia[i] = byteString.charCodeAt(i); }
    return new Blob([ab], { type: mimeString });
  }

  async function initProfileImage() {
    const blob = await loadProfileImageFromDB();
    if (blob) {
      const url = URL.createObjectURL(blob);
      state.professionalProfile.profilePhotoUrl = url;
      updateTopBarLogo();
    }
  }

  function loadProfessionalProfile() {
    const saved = localStorage.getItem('navProfessionalProfile');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const { profilePhotoUrl, ...rest } = parsed;
        state.professionalProfile = { ...state.professionalProfile, ...rest };
      } catch(e) {}
    }
  }

  function saveProfessionalProfile() {
    const { profilePhotoUrl, ...saveData } = state.professionalProfile;
    localStorage.setItem('navProfessionalProfile', JSON.stringify(saveData));
    updateTopBarLogo();
  }

  function updateTopBarLogo() {
    const logoEl = document.getElementById('topBarLogoProfile');
    if (!logoEl) return;
    const url = state.professionalProfile.profilePhotoUrl;
    if (url) {
      logoEl.innerHTML = `<img src="${url}" alt="Profile" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
    } else {
      logoEl.innerHTML = `<div class="w-full h-full bg-white/20 flex items-center justify-center rounded-full"><i class="fas fa-user text-white text-sm"></i></div>`;
    }
  }

  function updateTopBarStudentName() {
    const pill = document.getElementById('topBarStudentName');
    if (!pill) return;
    if (state.studentName && state.studentName.trim()) {
      pill.classList.remove('hidden');
      pill.textContent = state.studentName;
    } else pill.classList.add('hidden');
  }

  // =============================================
  // PROFESSIONAL PROFILE VIEW
  // =============================================
  function renderProfessionalProfileView() {
    loadProfessionalProfile();
    const p = state.professionalProfile;
    const inputCls = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/70 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 outline-none transition';

    app.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">Profile</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">Personal details, academics &amp; offline storage</p>
          </div>
        </div>

        <!-- Hero Avatar & Quick Stats -->
        <div class="card-surface rounded-2xl p-5 sm:p-6 text-center">
          <div class="relative w-24 h-24 mx-auto">
            <div class="w-24 h-24 rounded-full overflow-hidden bg-gradient-to-br from-indigo-100 to-violet-100 dark:from-indigo-500/20 dark:to-violet-500/20 ring-4 ring-indigo-500/15 flex items-center justify-center">
              ${p.profilePhotoUrl
                ? `<img src="${p.profilePhotoUrl}" class="w-full h-full object-cover" alt="Profile">`
                : `<i class="fas fa-user text-4xl text-indigo-400 dark:text-indigo-300"></i>`}
            </div>
            <button type="button" onclick="openPhotoUpload()" aria-label="Change photo"
              class="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-md border-2 border-white dark:border-slate-800 flex items-center justify-center transition active:scale-95">
              <i class="fas fa-camera text-xs"></i>
            </button>
          </div>
          <h3 class="mt-3 font-display text-lg font-bold text-slate-900 dark:text-white">${escapeHtml(p.personalInfo.fullName || 'Student')}</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${escapeHtml(p.academicInfo.classGrade)} &bull; ${escapeHtml(p.academicInfo.school)}</p>

          <div class="grid grid-cols-3 gap-2.5 mt-5 pt-4 border-t border-slate-100 dark:border-slate-700/70">
            <div class="rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 py-2.5 px-2">
              <div class="font-display text-lg font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">${performanceState.globalStats.totalQuizzes || 0}</div>
              <div class="text-[11px] font-medium text-slate-500 dark:text-slate-400">Quizzes</div>
            </div>
            <div class="rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 py-2.5 px-2">
              <div class="font-display text-lg font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">${Math.round(performanceState.globalStats.averageScore) || 0}%</div>
              <div class="text-[11px] font-medium text-slate-500 dark:text-slate-400">Average</div>
            </div>
            <div class="rounded-xl bg-violet-50/70 dark:bg-violet-500/10 py-2.5 px-2">
              <div class="font-display text-lg font-bold text-violet-600 dark:text-violet-300 tabular-nums">${Object.keys(performanceState.bestScores).length || 0}</div>
              <div class="text-[11px] font-medium text-slate-500 dark:text-slate-400">Chapters</div>
            </div>
          </div>
        </div>

        <!-- Personal Information Card -->
        <div class="card-surface rounded-2xl p-5">
          <div class="flex items-center justify-between mb-4">
            <h3 class="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span class="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 flex items-center justify-center text-xs"><i class="fas fa-user-circle"></i></span>
              Personal Information
            </h3>
            <button type="button" onclick="toggleEditMode('personalInfo')" class="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 text-xs font-semibold transition">
              <i class="fas fa-pen mr-1 text-[10px]"></i>Edit
            </button>
          </div>
          <div id="personalInfoView" class="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Full Name</span><p class="font-medium text-slate-800 dark:text-white mt-0.5">${escapeHtml(p.personalInfo.fullName || '—')}</p></div>
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Email</span><p class="font-medium text-slate-800 dark:text-white mt-0.5 truncate">${escapeHtml(p.personalInfo.email || '—')}</p></div>
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Phone</span><p class="font-medium text-slate-800 dark:text-white mt-0.5">${escapeHtml(p.personalInfo.phone || '—')}</p></div>
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Date of Birth</span><p class="font-medium text-slate-800 dark:text-white mt-0.5">${escapeHtml(p.personalInfo.dateOfBirth || '—')}</p></div>
            <div class="sm:col-span-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Bio</span><p class="font-medium text-slate-800 dark:text-white mt-0.5 leading-relaxed">${escapeHtml(p.personalInfo.bio)}</p></div>
          </div>
          <div id="personalInfoEdit" class="hidden">
            <form onsubmit="savePersonalInfo(event)" class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Full Name</label><input type="text" name="fullName" value="${escapeHtml(p.personalInfo.fullName)}" class="${inputCls}"></div>
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Email</label><input type="email" name="email" value="${escapeHtml(p.personalInfo.email)}" class="${inputCls}"></div>
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Phone</label><input type="tel" name="phone" value="${escapeHtml(p.personalInfo.phone)}" class="${inputCls}"></div>
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Date of Birth</label><input type="date" name="dateOfBirth" value="${escapeHtml(p.personalInfo.dateOfBirth)}" class="${inputCls}"></div>
              <div class="sm:col-span-2"><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Bio</label><textarea name="bio" rows="2" class="${inputCls}">${escapeHtml(p.personalInfo.bio)}</textarea></div>
              <div class="sm:col-span-2 flex justify-end gap-2 pt-1">
                <button type="button" onclick="toggleEditMode('personalInfo')" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold transition">Cancel</button>
                <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition">Save Changes</button>
              </div>
            </form>
          </div>
        </div>

        <!-- Academic Information Card -->
        <div class="card-surface rounded-2xl p-5">
          <div class="flex items-center justify-between mb-4">
            <h3 class="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span class="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 flex items-center justify-center text-xs"><i class="fas fa-graduation-cap"></i></span>
              Academic Information
            </h3>
            <button type="button" onclick="toggleEditMode('academicInfo')" class="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 text-xs font-semibold transition">
              <i class="fas fa-pen mr-1 text-[10px]"></i>Edit
            </button>
          </div>
          <div id="academicInfoView" class="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Class / Grade</span><p class="font-medium text-slate-800 dark:text-white mt-0.5">${escapeHtml(p.academicInfo.classGrade)}</p></div>
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">School</span><p class="font-medium text-slate-800 dark:text-white mt-0.5">${escapeHtml(p.academicInfo.school)}</p></div>
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Board</span><p class="font-medium text-slate-800 dark:text-white mt-0.5">${escapeHtml(p.academicInfo.board)}</p></div>
            <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3"><span class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Academic Year</span><p class="font-medium text-slate-800 dark:text-white mt-0.5">${escapeHtml(p.academicInfo.academicYear)}</p></div>
          </div>
          <div id="academicInfoEdit" class="hidden">
            <form onsubmit="saveAcademicInfo(event)" class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Class/Grade</label><select name="classGrade" class="${inputCls}">${['1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th','11th','12th'].map(g => `<option ${p.academicInfo.classGrade.includes(g) ? 'selected' : ''}>${g} Grade</option>`).join('')}</select></div>
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">School</label><input type="text" name="school" value="${escapeHtml(p.academicInfo.school)}" class="${inputCls}"></div>
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Board</label><select name="board" class="${inputCls}"><option ${p.academicInfo.board === 'CBSE' ? 'selected' : ''}>CBSE</option><option ${p.academicInfo.board === 'ICSE' ? 'selected' : ''}>ICSE</option><option ${p.academicInfo.board === 'State Board' ? 'selected' : ''}>State Board</option><option ${p.academicInfo.board === 'IB' ? 'selected' : ''}>IB</option></select></div>
              <div><label class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Academic Year</label><input type="text" name="academicYear" value="${escapeHtml(p.academicInfo.academicYear)}" class="${inputCls}"></div>
              <div class="sm:col-span-2 flex justify-end gap-2 pt-1">
                <button type="button" onclick="toggleEditMode('academicInfo')" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold transition">Cancel</button>
                <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition">Save Changes</button>
              </div>
            </form>
          </div>
        </div>

        <!-- Cache Settings Card -->
        <div class="card-surface rounded-2xl p-5">
          <h3 class="font-display text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
            <span class="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300 flex items-center justify-center text-xs"><i class="fas fa-database"></i></span>
            Offline Cache &amp; Storage
          </h3>
          <div id="cacheInfoCard" class="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 rounded-xl text-xs text-slate-500 dark:text-slate-400 mb-3.5">Loading cache info...</div>
          <div class="grid grid-cols-3 gap-2">
            <button type="button" onclick="refreshCacheInfo()" class="py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"><i class="fas fa-sync-alt mr-1"></i>Refresh</button>
            <button type="button" onclick="clearUserCache()" class="py-2 px-2 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-500/15 dark:hover:bg-red-500/25 text-red-600 dark:text-red-300 text-xs font-semibold transition"><i class="fas fa-trash mr-1"></i>Clear</button>
            <button type="button" onclick="showCacheManagementModal()" class="py-2 px-2 rounded-xl bg-violet-50 hover:bg-violet-100 dark:bg-violet-500/15 dark:hover:bg-violet-500/25 text-violet-700 dark:text-violet-300 text-xs font-semibold transition"><i class="fas fa-folder-open mr-1"></i>Manage</button>
          </div>
        </div>
      </div>`;
    setTimeout(refreshCacheInfo, 400);
  }

  window.toggleEditMode = function(section) {
    const viewEl = document.getElementById(section + 'View');
    const editEl = document.getElementById(section + 'Edit');
    if (viewEl && editEl) {
      viewEl.classList.toggle('hidden');
      editEl.classList.toggle('hidden');
    }
  };

  window.savePersonalInfo = function(e) {
    e.preventDefault();
    const form = e.target;
    state.professionalProfile.personalInfo = {
      fullName: form.fullName.value,
      email: form.email.value,
      phone: form.phone.value,
      dateOfBirth: form.dateOfBirth.value,
      bio: form.bio.value
    };
    localStorage.setItem('studentName', form.fullName.value);
    state.studentName = form.fullName.value;
    saveProfessionalProfile();
    toggleEditMode('personalInfo');
    renderProfessionalProfileView();
    showToast('Personal info saved!', 'success');
  };

  window.saveAcademicInfo = function(e) {
    e.preventDefault();
    const form = e.target;
    state.professionalProfile.academicInfo = {
      classGrade: form.classGrade.value,
      school: form.school.value,
      board: form.board.value,
      rollNumber: form.rollNumber?.value || '',
      academicYear: form.academicYear.value
    };
    saveProfessionalProfile();
    toggleEditMode('academicInfo');
    renderProfessionalProfileView();
    showToast('Academic info saved!', 'success');
  };

  // =============================================
  // SEARCH
  // =============================================
  function buildSearchIndex() {
    const index = [];
    for (const [subject, subjObj] of Object.entries(data)) {
      index.push({ type: 'Subject', subject, content: subject, display: `Subject: <b>${subject}</b>`, ref: { subject } });
      for (const chapter of subjObj.chapters) {
        index.push({ type: 'Chapter', subject, chapter: chapter.title, content: chapter.title, display: `Chapter: <b>${chapter.title}</b> <i>in ${subject}</i>`, ref: { subject, chapterId: chapter.id } });
      }
    }
    for (const item of extraSubjects) {
      index.push({ type: item.type, subject: item.name, content: item.name + " " + item.display, display: `Special: <b>${item.display}</b>`, url: item.url });
    }
    return index;
  }

  const searchIndex = buildSearchIndex();

  function performSearch(query) {
    query = query.trim().toLowerCase();
    if (!query) return [];
    return searchIndex.filter(item => item.content.toLowerCase().includes(query));
  }

  function highlightQuery(text, query) {
    if (!query) return text;
    const re = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
    return text.replace(re, '<mark>$1</mark>');
  }

  function initializeSearch() {
    const searchInput = document.getElementById('globalSearchInput');
    const resultsDiv = document.getElementById('globalSearchResults');
    if (searchInput) {
      searchInput.addEventListener('input', function(e) {
        const query = e.target.value;
        const results = performSearch(query);
        if (query && results.length) {
          resultsDiv.innerHTML = results.slice(0, 20).map(item => `
            <div class="flex items-center justify-between gap-3 px-4 py-3 text-sm border-b last:border-b-0 border-slate-100 dark:border-slate-700/70 cursor-pointer hover:bg-indigo-50/60 dark:hover:bg-slate-700/60 transition"
              ${item.url ? `onclick="window.location.href='${item.url}'"` : `onclick="onSearchResultClick('${item.subject}', ${item.ref?.chapterId || 1}, '${item.type}')"`}>
              <div class="text-slate-700 dark:text-slate-200 truncate">${highlightQuery(item.display, query)}</div>
              <span class="shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300">${item.type}</span>
            </div>`).join('');
          resultsDiv.classList.remove('hidden');
        } else if (query) {
          resultsDiv.innerHTML = `<div class="p-4 text-center text-slate-500 dark:text-slate-400 text-sm">No results found for "${escapeHtml(query)}".</div>`;
          resultsDiv.classList.remove('hidden');
        } else {
          resultsDiv.innerHTML = '';
          resultsDiv.classList.add('hidden');
        }
      });
    }
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#globalSearchForm') && !e.target.closest('#globalSearchResults') && !e.target.closest('#globalSearchInput')) {
        if (resultsDiv) resultsDiv.classList.add('hidden');
      }
    });
  }

  // =============================================
  // HOME SCREEN (STRUCTURED, ALIGNED, BALANCED)
  // =============================================
  function renderSubjectSelection() {
    app.innerHTML = `
      <div class="space-y-6">
        <!-- Hero Banner Card -->
        <div class="card-surface rounded-2xl overflow-hidden">
          <div class="banner-container relative w-full bg-slate-100 dark:bg-slate-800">
            <img class="banner-image banner-static w-full h-auto block"
                 src="https://iili.io/K1fpl5J.md.png" alt="NAV Education Banner"
                 onload="console.log('Static image loaded')" />
            <img class="banner-image banner-gif absolute top-0 left-0 w-full h-full object-cover opacity-0 transition-opacity duration-1000"
                 src="https://amit21686.github.io/NAV_Education/images/Nav.gif.gif"
                 alt="NAV Animation"
                 onload="initBannerTransition()"
                 onerror="console.log('GIF failed')" />
          </div>
        </div>

        <!-- Welcome Header + Search -->
        <div class="space-y-3.5">
          <div class="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 class="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">NAV Education</h1>
              <p class="text-slate-500 dark:text-slate-400 text-sm mt-0.5">Chapter-wise notes, MCQs, quizzes &amp; interactive maps</p>
            </div>
            ${state.studentName ? `
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-100 dark:border-indigo-400/25 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                <i class="fas fa-hand-sparkles text-[11px]"></i>
                <span>Hi, ${escapeHtml(state.studentName)}</span>
              </div>` : ''}
          </div>

          <div class="relative" id="globalSearchForm">
            <i class="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
            <input id="globalSearchInput" type="text" placeholder="Search subjects, chapters, or study tools..."
                   class="w-full pl-11 pr-4 py-3.5 rounded-2xl card-surface text-sm text-slate-800 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 outline-none transition">
            <div id="globalSearchResults" class="absolute top-full mt-2 w-full card-surface rounded-2xl shadow-xl max-h-60 overflow-y-auto hidden z-20"></div>
          </div>
        </div>

        <!-- Core Subjects Section -->
        <section>
          <div class="flex items-center justify-between mb-3">
            <h2 class="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">Core Subjects</h2>
            <span class="text-xs font-medium text-slate-400 dark:text-slate-500">${Object.keys(data).length} subjects</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            ${Object.keys(data).map(subject => `
              <button type="button" onclick="onSubjectSelect('${subject}')"
                      class="card-surface card-hover h-full flex flex-col items-center justify-center p-4 rounded-2xl active:scale-[0.97] transition text-center">
                <div class="w-12 h-12 rounded-2xl bg-gradient-to-br border ${getSubjectAccent(subject)} flex items-center justify-center mb-3">
                  <i class="fas fa-${getSubjectIcon(subject)} text-lg"></i>
                </div>
                <span class="font-display font-bold text-slate-900 dark:text-white text-sm leading-snug line-clamp-2">${subject}</span>
                <span class="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">${data[subject].chapters.length} ${data[subject].chapters.length === 1 ? 'chapter' : 'chapters'}</span>
              </button>`).join('')}
          </div>
        </section>

        <!-- Interactive Geography Maps (Balanced 2-column on desktop) -->
        <section aria-label="Interactive geography maps">
          <div class="flex items-center justify-between mb-3">
            <h2 class="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">Interactive Maps</h2>
            <span class="text-xs font-medium text-slate-400 dark:text-slate-500">Explore visually</span>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div class="asia-map-wrapper !my-0 !max-w-none">
              <a href="Asia.html" class="asia-map-button h-full" aria-label="Open the interactive Asia map">
                <div class="asia-map-icon">
                  <img src="asia-boundary-icon.svg" alt="Asia map with country boundaries" width="54" height="54" loading="eager">
                </div>
                <div class="asia-map-text">
                  <span class="asia-map-eyebrow">Interactive Learning</span>
                  <h3>Explore Asia Map</h3>
                  <p>Discover Asian countries on an interactive map</p>
                </div>
                <div class="asia-map-arrow" aria-hidden="true"><i class="fas fa-arrow-right"></i></div>
              </a>
            </div>

            <div class="asia-map-wrapper !my-0 !max-w-none">
              <a href="europe.html" class="asia-map-button h-full" aria-label="Open the Europe political map">
                <div class="asia-map-icon">
                  <img class="europe-map-symbol" id="europePoliticalMapIcon" alt="Europe political map showing country boundaries" width="54" height="54" loading="eager">
                </div>
                <div class="asia-map-text">
                  <span class="asia-map-eyebrow">Interactive Learning</span>
                  <h3>Europe Political Map</h3>
                  <p>Explore European countries and boundaries</p>
                </div>
                <div class="asia-map-arrow" aria-hidden="true"><i class="fas fa-arrow-right"></i></div>
              </a>
            </div>
          </div>
        </section>

        <!-- Extra Study Resources Grid -->
        <section>
          <div class="flex items-center justify-between mb-3">
            <h2 class="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">Study Resources &amp; Practice</h2>
            <span class="text-xs font-medium text-slate-400 dark:text-slate-500">${extraSubjects.length} resources</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            ${extraSubjects.map(item => `
              <a href="${item.url}" target="_blank" rel="noopener"
                 class="card-surface card-hover h-full flex flex-col items-center p-3.5 rounded-2xl active:scale-[0.97] transition text-center group">
                <div class="w-12 h-12 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-700/80 ring-1 ring-slate-200/70 dark:ring-slate-600/60 flex items-center justify-center mb-2.5 shrink-0">
                  ${item.image
                    ? `<img src="${item.image}" alt="${escapeHtml(item.display)}" class="w-full h-full object-cover" loading="lazy" />`
                    : `<i class="fas fa-laptop-code text-indigo-500 dark:text-indigo-300 text-lg"></i>`}
                </div>
                <span class="font-semibold text-slate-800 dark:text-slate-100 text-xs leading-snug line-clamp-2 flex-1">${escapeHtml(item.display)}</span>
                <span class="mt-2 inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 group-hover:text-indigo-500 dark:group-hover:text-indigo-300 transition">
                  <span>${escapeHtml(item.type)}</span>
                  <i class="fas fa-arrow-up-right-from-square text-[8px]"></i>
                </span>
              </a>`).join('')}
          </div>
        </section>
      </div>`;
    initializeSearch();
    renderEuropePoliticalMapIcon();
  }

  // Build the Europe card icon from the official boundary GeoJSON stored in the repository.
  async function renderEuropePoliticalMapIcon() {
    const icon = document.getElementById('europePoliticalMapIcon');
    if (!icon || icon.dataset.rendered === 'true') return;
    icon.dataset.rendered = 'true';

    try {
      const response = await fetch('europe-boundaries.geojson');
      if (!response.ok) throw new Error('Could not load europe-boundaries.geojson from the repository.');
      const geojson = await response.json();
      const europeNames = new Set([
        'Albania','Andorra','Austria','Belarus','Belgium','Bosnia and Herzegovina',
        'Bulgaria','Croatia','Cyprus','Czechia','Denmark','Estonia','Finland',
        'France','Germany','Greece','Hungary','Iceland','Ireland','Italy','Kosovo',
        'Latvia','Liechtenstein','Lithuania','Luxembourg','Malta','Moldova',
        'Monaco','Montenegro','Netherlands','North Macedonia','Norway','Poland',
        'Portugal','Romania','San Marino','Serbia','Slovakia','Slovenia','Spain',
        'Sweden','Switzerland','Ukraine','United Kingdom','Vatican City'
      ]);

      const features = (geojson.features || []).filter(feature => {
        const props = feature.properties || {};
        const name = props.NAME_ENGL || props.NAME_EN || props.NAME_LATN ||
                     props.CNTR_NAME || props.NAME || '';
        return europeNames.has(name);
      });
      const width = 180, height = 180, pad = 3;
      const project = ([lon, lat]) => [
        pad + ((lon + 12) / 72) * (width - pad * 2),
        pad + ((72 - lat) / 42) * (height - pad * 2)
      ];
      function ringToPath(ring) {
        return ring.map((point, index) => {
          const [x, y] = project(point);
          return (index ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
        }).join(' ') + ' Z';
      }
      function geometryToPaths(geometry) {
        if (!geometry) return [];
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] :
          geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        return polygons.flatMap(polygon => polygon.map(ring => ringToPath(ring)));
      }
      const paths = features.flatMap(feature => geometryToPaths(feature.geometry));
      if (!paths.length) throw new Error('No European boundary features found in GeoJSON.');
      const palette = ['#93c5fd','#c4b5fd','#86efac','#fcd34d','#f9a8d4'];
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">' +
        paths.map((path, index) => '<path d="' + path + '" fill="' +
          palette[index % palette.length] + '" stroke="#334155" stroke-width="1.35" stroke-linejoin="round"/>').join('') +
        '</svg>';
      icon.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    } catch (error) {
      console.error('Europe map card icon could not be rendered:', error);
      icon.alt = 'Europe political map icon unavailable';
    }
  }

  // =============================================
  // CHAPTER LIST
  // =============================================
  function renderChapterList() {
    const chapters = data[state.selectedSubject]?.chapters || [];
    preloadChapterData(state.selectedSubject, chapters);
    app.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackToSubjects()', 'Back to subjects')}
          <div class="min-w-0">
            <h2 class="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white truncate">${escapeHtml(state.selectedSubject)}</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} available</p>
          </div>
        </div>
        <div class="grid gap-2.5">
          ${chapters.map(ch => {
            const key = `${state.selectedSubject}_${ch.id}`;
            const bestScore = performanceState.bestScores[key];
            return `
              <button type="button" onclick="onChapterSelect(${ch.id})"
                class="card-surface card-hover w-full flex items-center gap-3.5 p-3.5 rounded-2xl active:scale-[0.985] transition text-left">
                <span class="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-display font-bold text-sm flex items-center justify-center shrink-0">${ch.id}</span>
                <div class="flex-1 min-w-0">
                  <div class="text-sm font-semibold text-slate-900 dark:text-white leading-snug truncate">${escapeHtml(ch.title)}</div>
                  ${bestScore !== undefined ? `<div class="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 rounded-full"><i class="fas fa-check-circle text-[10px]"></i>Best: ${Math.round(bestScore)}%</div>` : `<div class="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">Tap to open notes &amp; quizzes</div>`}
                </div>
                <i class="fas fa-chevron-right text-slate-300 dark:text-slate-600 text-xs shrink-0"></i>
              </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  // =============================================
  // CHAPTER OPTIONS
  // =============================================
  function renderChapterOptions() {
    const chapter = getSelectedChapter();
    const key = `${state.selectedSubject}_${state.selectedChapter}`;
    const bestScore = performanceState.bestScores[key];
    app.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackToChapters()', 'Back to chapters')}
          <div class="min-w-0">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 truncate">${escapeHtml(state.selectedSubject)}</div>
            <h2 class="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug truncate">${escapeHtml(chapter.title)}</h2>
          </div>
        </div>

        ${bestScore !== undefined ? `
          <div class="card-surface rounded-2xl p-4 flex items-center justify-between bg-gradient-to-r from-emerald-50/80 to-teal-50/60 dark:from-emerald-950/30 dark:to-teal-950/20 border-emerald-200/70 dark:border-emerald-800/40">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center"><i class="fas fa-award text-lg"></i></div>
              <div>
                <div class="text-xs font-medium text-emerald-800/80 dark:text-emerald-200/80">Your Best Score</div>
                <div class="font-display text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">${Math.round(bestScore)}%</div>
              </div>
            </div>
            <span class="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-white/80 dark:bg-slate-800/80 px-2.5 py-1 rounded-full border border-emerald-200/60 dark:border-emerald-700/40">Keep going</span>
          </div>` : ''}

        <div class="grid grid-cols-2 gap-3.5">
          <button type="button" onclick="onStudyNotes()" class="card-surface card-hover flex flex-col items-center justify-center p-5 rounded-2xl active:scale-[0.98] transition text-center">
            <div class="w-12 h-12 rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 flex items-center justify-center mb-3"><i class="fas fa-book-open text-xl"></i></div>
            <span class="font-display font-bold text-sm text-slate-900 dark:text-white">Study Notes</span>
            <span class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Read chapter guide</span>
          </button>
          <button type="button" onclick="onPracticeQuiz()" class="card-surface card-hover flex flex-col items-center justify-center p-5 rounded-2xl active:scale-[0.98] transition text-center">
            <div class="w-12 h-12 rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-300 flex items-center justify-center mb-3"><i class="fas fa-circle-question text-xl"></i></div>
            <span class="font-display font-bold text-sm text-slate-900 dark:text-white">Practice Quiz</span>
            <span class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Flashcards &amp; tests</span>
          </button>
          <button type="button" onclick="onViewPerformance()" class="card-surface card-hover flex flex-col items-center justify-center p-5 rounded-2xl active:scale-[0.98] transition text-center">
            <div class="w-12 h-12 rounded-2xl bg-violet-500/12 text-violet-600 dark:text-violet-300 flex items-center justify-center mb-3"><i class="fas fa-chart-line text-xl"></i></div>
            <span class="font-display font-bold text-sm text-slate-900 dark:text-white">Performance</span>
            <span class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Scores &amp; attempts</span>
          </button>
          <button type="button" onclick="onViewAchievements()" class="card-surface card-hover flex flex-col items-center justify-center p-5 rounded-2xl active:scale-[0.98] transition text-center">
            <div class="w-12 h-12 rounded-2xl bg-sky-500/12 text-sky-600 dark:text-sky-300 flex items-center justify-center mb-3"><i class="fas fa-trophy text-xl"></i></div>
            <span class="font-display font-bold text-sm text-slate-900 dark:text-white">Achievements</span>
            <span class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Badges earned</span>
          </button>
        </div>
      </div>`;
  }

  // =============================================
  // NOTES VIEW
  // =============================================
  function renderNotesView() {
    const notes = getCurrentNotes();
    const formatted = formatNotes(notes);
    app.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackFromNotes()', 'Back to chapter options')}
          <div class="min-w-0">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Study Notes</div>
            <h2 class="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">${escapeHtml(getSelectedChapter().title)}</h2>
          </div>
        </div>
        <article class="card-surface rounded-2xl p-5 sm:p-7 notes-content">
          ${formatted}
        </article>
      </div>`;
  }

  // =============================================
  // QUIZ MODE SELECTION
  // =============================================
  function renderQuizModeSelection() {
    const questions = getCurrentQuizQuestions();
    const timedAllowed = isTimedTestAllowed();
    app.innerHTML = `
      <div class="space-y-4 max-w-md mx-auto">
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackToChapterOptions()', 'Back to chapter options')}
          <div>
            <h2 class="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">Chapter Quiz Setup</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(getSelectedChapter().title)}</p>
          </div>
        </div>

        <div class="card-surface rounded-2xl p-4 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 flex items-center justify-center"><i class="fas fa-list-check"></i></div>
            <div>
              <div class="text-xs text-slate-500 dark:text-slate-400">Question Bank</div>
              <div class="font-display text-sm font-bold text-slate-900 dark:text-white">${questions.length} MCQs loaded</div>
            </div>
          </div>
          <span class="text-[11px] font-semibold px-2.5 py-1 rounded-full ${questions.length ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'}">${questions.length ? 'Ready' : 'Empty'}</span>
        </div>

        <div class="card-surface rounded-2xl p-5 space-y-4">
          <div>
            <label for="studentName" class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Student Name</label>
            <input id="studentName" value="${escapeHtml(state.studentName)}" placeholder="Enter your name"
              class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/70 text-slate-900 dark:text-white placeholder:text-slate-400 text-sm focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 outline-none transition">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="testDifficulty" class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Difficulty</label>
              <select id="testDifficulty" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/70 text-slate-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500/35">
                <option value="easy">Easy</option>
                <option value="normal" selected>Normal</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div>
              <label for="questionDisplayMode" class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Display</label>
              <select id="questionDisplayMode" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/70 text-slate-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500/35">
                <option value="single">One by one</option>
                <option value="all">All questions</option>
              </select>
            </div>
          </div>

          <div>
            <span class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Quiz Mode</span>
            <div class="grid grid-cols-2 gap-2.5">
              <label class="flex items-center justify-center gap-2 p-3 border border-slate-200 dark:border-slate-600 rounded-xl cursor-pointer text-sm font-medium text-slate-800 dark:text-white hover:border-indigo-400 transition">
                <input type="radio" name="quizMode" value="practice" checked class="accent-indigo-600"> Practice
              </label>
              <label class="flex items-center justify-center gap-2 p-3 border border-slate-200 dark:border-slate-600 rounded-xl cursor-pointer text-sm font-medium text-slate-800 dark:text-white hover:border-indigo-400 transition" ${timedAllowed ? '' : 'style="opacity:0.45;pointer-events:none"'}>
                <input type="radio" name="quizMode" value="timed" ${timedAllowed ? '' : 'disabled'} class="accent-indigo-600"> Timed Test
              </label>
            </div>
          </div>

          <button type="button" onclick="onStartQuiz()" class="w-full py-3 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white rounded-xl font-semibold text-sm shadow-card-elevated active:scale-[0.98] transition flex items-center justify-center gap-2">
            <span>Start Quiz</span>
            <i class="fas fa-arrow-right text-xs"></i>
          </button>
        </div>
      </div>`;
    const diffSel = document.getElementById('testDifficulty');
    if (diffSel) diffSel.addEventListener('change', function() {
      state.timePerQuestion = timerConfig[this.value] || 60;
    });
  }

  // =============================================
  // PRACTICE MODE FLASHCARDS
  // =============================================
  function renderPracticeModeFlashcards() {
    const questions = getCurrentQuizQuestions();
    if (questions.length === 0) {
      app.innerHTML = `<div class="card-surface rounded-2xl p-10 text-center text-slate-500 dark:text-slate-400 text-sm">No questions available for this chapter.</div>`;
      return;
    }
    const showAll = state.questionDisplayMode === 'all';
    app.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackToQuizModeSelection()', 'Back to quiz setup')}
          <h2 class="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">Practice Mode</h2>
          <div class="ml-auto flex items-center gap-2">
            <span class="text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-full">${showAll ? 'All' : 'Single'}</span>
            <button type="button" onclick="toggleQuestionDisplayMode()" class="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">Switch View</button>
          </div>
        </div>
        ${showAll ? renderAllQuestionsAtOnce(questions) : renderSingleQuestionMode(questions)}
      </div>`;
  }

  function renderAllQuestionsAtOnce(questions) {
    return `<div class="space-y-3.5">${questions.map((q, i) => `
      <div class="card-surface rounded-2xl p-4 sm:p-5">
        <div class="flex items-start gap-3">
          <span class="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center text-xs font-bold shrink-0">${i+1}</span>
          <div class="flex-1 min-w-0">
            <p class="font-semibold text-slate-900 dark:text-white text-sm leading-relaxed">${q.question}</p>
            ${q.image ? renderQuizImage(q.image) : ''}
            ${q.table ? renderQuizTable(q.table) : ''}
            <ul class="mt-3 space-y-1.5">
              ${q.options.map((opt, idx) => `<li class="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-sm ${idx === q.answer ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-200/80 dark:border-emerald-700/50 font-medium' : 'bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300'}">
                <span class="w-6 h-6 rounded-lg ${idx === q.answer ? 'bg-emerald-500 text-white' : 'bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-300 border border-slate-200 dark:border-slate-600'} flex items-center justify-center text-[11px] font-bold shrink-0">${String.fromCharCode(65+idx)}</span>
                <span class="flex-1">${opt}</span>
                ${idx === q.answer ? '<i class="fas fa-check text-emerald-600 dark:text-emerald-300 text-xs shrink-0"></i>' : ''}
              </li>`).join('')}
            </ul>
            ${q.explanation ? `<div class="mt-3 p-2.5 rounded-xl bg-sky-50 dark:bg-sky-500/12 border border-sky-200/70 dark:border-sky-800/40 text-xs text-sky-800 dark:text-sky-200 leading-relaxed"><i class="fas fa-lightbulb mr-1.5 text-sky-500"></i>${q.explanation}</div>` : ''}
          </div>
        </div>
      </div>`).join('')}</div>`;
  }

  function renderSingleQuestionMode(questions) {
    const q = questions[state.currentQuestionIndex];
    if (!q) return '';
    const pct = ((state.currentQuestionIndex + 1) / questions.length) * 100;
    return `
      <div class="space-y-3.5">
        <div class="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden"><div class="bg-gradient-to-r from-indigo-500 to-violet-500 h-full rounded-full transition-all duration-300" style="width:${pct}%"></div></div>
        <div class="card-surface rounded-2xl p-5">
          <div class="flex justify-between items-center mb-3">
            <span class="text-xs font-semibold text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-1 rounded-full">Question ${state.currentQuestionIndex+1} of ${questions.length}</span>
            <div class="flex gap-1.5">
              <button type="button" onclick="prevQuestion()" ${state.currentQuestionIndex===0?'disabled':''} class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 disabled:opacity-40 flex items-center justify-center transition"><i class="fas fa-chevron-left text-xs"></i></button>
              <button type="button" onclick="nextQuestion()" ${state.currentQuestionIndex===questions.length-1?'disabled':''} class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 disabled:opacity-40 flex items-center justify-center transition"><i class="fas fa-chevron-right text-xs"></i></button>
            </div>
          </div>
          <p class="font-semibold text-slate-900 dark:text-white text-sm sm:text-base leading-relaxed">${q.question}</p>
          ${q.image ? renderQuizImage(q.image) : ''}
          ${q.table ? renderQuizTable(q.table) : ''}
          <ul class="mt-4 space-y-2">
            ${q.options.map((opt, idx) => `<li class="flex items-center gap-3 p-3 rounded-xl text-sm ${idx === q.answer ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-700/50 font-medium' : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border border-slate-100 dark:border-slate-700/60'}">
              <span class="w-7 h-7 rounded-lg ${idx === q.answer ? 'bg-emerald-500 text-white' : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-200 border border-slate-200 dark:border-slate-600'} flex items-center justify-center text-xs font-bold shrink-0">${String.fromCharCode(65+idx)}</span>
              <span class="flex-1">${opt}</span>
              ${idx === q.answer ? '<i class="fas fa-check text-emerald-600 dark:text-emerald-300 shrink-0"></i>' : ''}
            </li>`).join('')}
          </ul>
          ${q.explanation ? `<div class="mt-4 p-3 rounded-xl bg-sky-50 dark:bg-sky-500/12 border border-sky-200/70 dark:border-sky-800/40 text-xs text-sky-800 dark:text-sky-200 leading-relaxed"><i class="fas fa-lightbulb mr-1.5 text-sky-500"></i>${q.explanation}</div>` : ''}
        </div>
      </div>`;
  }

  // =============================================
  // INTERACTIVE QUIZ
  // =============================================
  function renderInteractiveQuiz() {
    const questions = state.interactiveQuiz.questions;
    if (questions.length === 0) {
      app.innerHTML = `<div class="card-surface rounded-2xl p-10 text-center text-slate-500 dark:text-slate-400 text-sm">No questions available.</div>`;
      return;
    }

    if (state.questionDisplayMode === 'all') {
      let html = `<div class="space-y-4"><div class="flex items-center gap-3">
        ${backButtonHtml('onBackToQuizModeSelection()', 'Back')}
        <h2 class="font-display text-lg font-bold text-slate-900 dark:text-white">Interactive Quiz</h2>
        <span class="ml-auto text-xs font-bold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 px-3 py-1 rounded-full">${state.interactiveQuiz.score}/${questions.length}</span>
      </div>`;
      questions.forEach((q, idx) => {
        const isAnswered = state.interactiveQuiz.answered[idx] !== undefined;
        const userAns = state.interactiveQuiz.answered[idx];
        html += `<div class="card-surface rounded-2xl p-4 sm:p-5">
          <div class="flex items-start gap-3">
            <span class="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center text-xs font-bold shrink-0">${idx+1}</span>
            <div class="flex-1 min-w-0">
              <p class="font-semibold text-slate-900 dark:text-white text-sm leading-relaxed">${q.question}</p>
              ${q.image ? renderQuizImage(q.image) : ''}
              ${q.table ? renderQuizTable(q.table) : ''}
              <div class="mt-3 space-y-1.5">
                ${q.options.map((opt, oi) => {
                  let cls = "flex items-center gap-2.5 p-2.5 rounded-xl text-sm border transition cursor-pointer";
                  if (isAnswered) {
                    if (oi === q.answer) cls += " bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-700/50 text-emerald-800 dark:text-emerald-200 font-medium";
                    else if (oi === userAns && oi !== q.answer) cls += " bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-700/50 text-red-700 dark:text-red-300";
                    else cls += " bg-slate-50 dark:bg-slate-800/50 border-transparent text-slate-400 dark:text-slate-500";
                  } else {
                    cls += " bg-slate-50 dark:bg-slate-800/70 border-slate-200/70 dark:border-slate-700/60 text-slate-700 dark:text-slate-200 hover:border-indigo-400";
                  }
                  return `<div class="${cls}" onclick="onAnswerSelect(${oi}, ${idx})">
                    <span class="font-bold text-xs w-5">${String.fromCharCode(65+oi)}.</span><span class="flex-1">${opt}</span>
                    ${isAnswered && oi === q.answer ? '<i class="fas fa-check text-emerald-600"></i>' : ''}
                    ${isAnswered && oi === userAns && oi !== q.answer ? '<i class="fas fa-times text-red-500"></i>' : ''}
                  </div>`;
                }).join('')}
              </div>
              ${isAnswered && q.explanation ? `<p class="mt-2.5 text-xs text-sky-700 dark:text-sky-300"><i class="fas fa-lightbulb mr-1"></i>${q.explanation}</p>` : ''}
            </div>
          </div>
        </div>`;
      });
      html += `<button type="button" onclick="onFinishInteractiveQuiz()" class="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-xl font-semibold text-sm shadow-card-elevated">Finish Quiz &amp; View Score</button></div>`;
      app.innerHTML = html;
      return;
    }

    const qIndex = state.interactiveQuiz.currentQuestion;
    const question = questions[qIndex];
    const isAnswered = state.interactiveQuiz.answered[qIndex] !== undefined;
    const userAns = state.interactiveQuiz.answered[qIndex];
    const pct = ((qIndex + 1) / questions.length) * 100;

    const timerDisplay = state.interactiveQuiz.difficulty === 'hard' && !isAnswered ?
      `<div id="interactiveTimer" class="fixed top-16 right-4 z-40 bg-red-600 text-white px-3 py-1 rounded-full text-xs font-bold shadow-lg tabular-nums">${formatTime(state.interactiveQuiz.timerSecondsLeft)}</div>` : '';

    app.innerHTML = `
      <div class="space-y-4">
        ${timerDisplay}
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackToQuizModeSelection()', 'Back')}
          <h2 class="font-display text-lg font-bold text-slate-900 dark:text-white">Quiz</h2>
          <div class="ml-auto flex gap-2">
            <span class="bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums">${qIndex+1}/${questions.length}</span>
            <span class="bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums">Score: ${state.interactiveQuiz.score}</span>
          </div>
        </div>
        <div class="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden"><div class="bg-gradient-to-r from-indigo-500 to-violet-500 h-full rounded-full transition-all" style="width:${pct}%"></div></div>
        <div class="card-surface rounded-2xl p-5">
          <p class="font-semibold text-slate-900 dark:text-white text-sm sm:text-base leading-relaxed">${question.question}</p>
          ${question.image ? renderQuizImage(question.image) : ''}
          ${question.table ? renderQuizTable(question.table) : ''}
          <div class="mt-4 space-y-2">
            ${question.options.map((opt, oi) => {
              let cls = "flex items-center gap-3 p-3 rounded-xl text-sm border active:scale-[0.985] transition";
              if (isAnswered) {
                if (oi === question.answer) cls += " bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-700/50 text-emerald-800 dark:text-emerald-200 font-medium";
                else if (oi === userAns && oi !== question.answer) cls += " bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-700/50 text-red-700 dark:text-red-300";
                else cls += " bg-slate-50 dark:bg-slate-800/50 border-transparent text-slate-400 dark:text-slate-500";
              } else {
                cls += " bg-slate-50 dark:bg-slate-800/70 border-slate-200/70 dark:border-slate-700/60 text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer";
              }
              return `<div class="${cls}" ${!isAnswered ? `onclick="onAnswerSelect(${oi})"` : ''}>
                <span class="font-bold text-xs w-6 h-6 rounded-lg bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center shrink-0">${String.fromCharCode(65+oi)}</span>
                <span class="flex-1">${opt}</span>
                ${isAnswered && oi === question.answer ? '<i class="fas fa-check text-emerald-600"></i>' : ''}
                ${isAnswered && oi === userAns && oi !== question.answer ? '<i class="fas fa-times text-red-500"></i>' : ''}
              </div>`;
            }).join('')}
          </div>
          ${isAnswered && question.explanation ? `<div class="mt-4 p-3 rounded-xl bg-sky-50 dark:bg-sky-500/12 border border-sky-200/70 dark:border-sky-800/40 text-xs text-sky-800 dark:text-sky-200 leading-relaxed"><i class="fas fa-lightbulb mr-1.5 text-sky-500"></i>${question.explanation}</div>` : ''}
        </div>
        <div class="flex items-center justify-between gap-3">
          <button type="button" onclick="onPrevInteractiveQuestion()" ${qIndex === 0 ? 'disabled' : ''} class="px-5 py-2.5 rounded-xl card-surface text-slate-700 dark:text-slate-200 text-sm font-semibold disabled:opacity-40 transition">Prev</button>
          ${isAnswered
            ? `<button type="button" onclick="onNextInteractiveQuestion()" class="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition">${qIndex < questions.length-1 ? 'Next Question' : 'Finish Quiz'}</button>`
            : `<span class="text-xs font-medium text-slate-400">Select an answer to continue</span>`}
        </div>
      </div>`;

    if (state.interactiveQuiz.difficulty === 'hard' && !isAnswered && !state.interactiveQuiz.timerInterval) {
      startInteractiveQuizTimer();
    }
  }

  // =============================================
  // TIMED TEST VIEW (WITH WORKING #quizForm BINDING)
  // =============================================
  function renderTimedTest() {
    if (state.testSubmitted) { renderTestResults(); return; }
    const questions = getCurrentQuizQuestions();
    if (questions.length === 0) {
      app.innerHTML = `<div class="card-surface rounded-2xl p-10 text-center text-slate-500 dark:text-slate-400 text-sm">No questions available.</div>`;
      return;
    }

    const qIndex = state.currentQuestionIndex ?? 0;
    const question = questions[qIndex];
    const progress = ((qIndex + 1) / questions.length) * 100;

    app.innerHTML = `
      <div class="space-y-4 max-w-2xl mx-auto">
        <div class="flex justify-between items-center gap-3">
          <button type="button" onclick="onAbortTest()" aria-label="Cancel test" class="w-9 h-9 rounded-xl card-surface text-slate-600 dark:text-slate-300 hover:text-red-500 flex items-center justify-center transition"><i class="fas fa-times"></i></button>
          <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Question ${qIndex+1} of ${questions.length}</span>
          <div class="px-3 py-1 rounded-full bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-300 text-xs font-bold tabular-nums" id="timerDisplay"><i class="far fa-clock mr-1"></i>${formatTime(state.timerSecondsLeft)}</div>
        </div>
        <div class="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden"><div class="bg-gradient-to-r from-indigo-500 to-violet-500 h-full rounded-full transition-all" style="width:${progress}%"></div></div>
        <div class="card-surface rounded-2xl p-5">
          <p class="font-semibold text-slate-900 dark:text-white text-sm sm:text-base leading-relaxed mb-4">${question.question}</p>
          ${question.image ? renderQuizImage(question.image) : ''}
          ${question.table ? renderQuizTable(question.table) : ''}
          <form id="quizForm" class="space-y-2.5">
            ${question.options.map((opt, idx) => `
              <label class="flex items-center gap-3 p-3 rounded-xl border cursor-pointer active:scale-[0.985] transition text-sm text-slate-800 dark:text-white ${state.testAnswers[qIndex] === idx ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 font-medium' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-indigo-300'}">
                <input type="radio" name="answer" value="${idx}" ${state.testAnswers[qIndex] === idx ? 'checked' : ''} class="accent-indigo-600">
                <span class="flex-1">${opt}</span>
              </label>`).join('')}
          </form>
        </div>
        <div class="flex justify-between gap-3">
          <button type="button" onclick="onPrevQuestion()" ${qIndex === 0 ? 'disabled' : ''} class="px-5 py-2.5 rounded-xl card-surface text-slate-700 dark:text-slate-200 text-sm font-semibold disabled:opacity-40 transition">Prev</button>
          ${qIndex < questions.length-1
            ? `<button type="button" onclick="onNextQuestion()" class="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition">Next</button>`
            : `<button type="button" onclick="onSubmitTest()" class="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition">Submit Test</button>`}
        </div>
      </div>`;

    const form = document.getElementById('quizForm');
    if (form) form.addEventListener('change', e => {
      if (e.target.name === 'answer') {
        state.testAnswers[qIndex] = parseInt(e.target.value, 10);
        renderTimedTest();
      }
    });

    if (!state.timerInterval) {
      state.timerInterval = setInterval(() => {
        state.timerSecondsLeft--;
        const disp = document.getElementById('timerDisplay');
        if (disp) disp.innerHTML = `<i class="far fa-clock mr-1"></i>${formatTime(state.timerSecondsLeft)}`;
        if (state.timerSecondsLeft <= 0) {
          clearInterval(state.timerInterval);
          state.timerInterval = null;
          onSubmitTest(true);
        }
      }, 1000);
    }
  }

  // =============================================
  // TEST RESULTS
  // =============================================
  function renderTestResults() {
    const questions = getCurrentQuizQuestions();
    const score = calculateScore();
    const total = questions.length || 1;
    const pctNum = (score / total) * 100;
    const percentage = pctNum.toFixed(1);
    const passed = pctNum >= 50;
    app.innerHTML = `
      <div class="max-w-sm mx-auto">
        <div class="card-surface rounded-2xl p-6 text-center">
          <div class="mx-auto mb-3 w-16 h-16 rounded-2xl ${passed ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'} flex items-center justify-center">
            <i class="fas ${passed ? 'fa-trophy' : 'fa-redo'} text-2xl"></i>
          </div>
          <span class="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${passed ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'} mb-2">${passed ? 'Well Done' : 'Keep Practicing'}</span>
          <h2 class="font-display text-lg font-bold text-slate-900 dark:text-white">Your Test Score</h2>
          <div class="font-display text-4xl font-extrabold text-indigo-600 dark:text-indigo-400 my-2 tabular-nums">${score} / ${questions.length}</div>
          <div class="text-sm font-semibold text-slate-500 dark:text-slate-400 mb-4 tabular-nums">${percentage}% Accuracy</div>
          <div class="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-2 overflow-hidden mb-6"><div class="${passed ? 'bg-emerald-500' : 'bg-amber-500'} h-full rounded-full" style="width:${pctNum}%"></div></div>
          <div class="grid grid-cols-2 gap-3">
            <button type="button" onclick="onViewPerformanceFromResults()" class="py-2.5 px-3 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 rounded-xl text-sm font-semibold transition">Performance</button>
            <button type="button" onclick="onReturnToSubjects()" class="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-sm font-semibold transition">Home</button>
          </div>
        </div>
      </div>`;
  }

  // =============================================
  // PERFORMANCE & ACHIEVEMENTS
  // =============================================
  function renderPerformanceView() {
    const key = `${state.selectedSubject}_${state.selectedChapter}`;
    const bestScore = performanceState.bestScores[key] || 0;
    const attempts = performanceState.attempts[key] || [];
    const stats = calculateChapterStats(key);
    app.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackToChapterOptions()', 'Back to chapter options')}
          <div class="min-w-0">
            <h2 class="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">Performance</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(state.selectedSubject || '')} ${state.selectedChapter ? '&bull; Chapter ' + state.selectedChapter : ''}</p>
          </div>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div class="card-surface rounded-2xl p-4 text-center"><div class="font-display text-2xl font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">${Math.round(bestScore)}%</div><div class="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">Best</div></div>
          <div class="card-surface rounded-2xl p-4 text-center"><div class="font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">${Math.round(stats.averageScore)}%</div><div class="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">Average</div></div>
          <div class="card-surface rounded-2xl p-4 text-center"><div class="font-display text-2xl font-bold text-violet-600 dark:text-violet-400 tabular-nums">${attempts.length}</div><div class="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">Attempts</div></div>
        </div>
        ${attempts.length > 0
          ? `<div class="card-surface rounded-2xl p-5"><h3 class="font-display text-sm font-bold text-slate-900 dark:text-white mb-3">Recent Attempts</h3><div class="divide-y divide-slate-100 dark:divide-slate-700/70">${attempts.slice(0, 5).map(a => `<div class="flex items-center justify-between py-2.5 text-sm"><span class="text-slate-600 dark:text-slate-300">${a.date}</span><span class="font-bold tabular-nums px-2.5 py-0.5 rounded-full text-xs ${Number(a.percentage) >= 50 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'}">${Math.round(a.percentage)}%</span></div>`).join('')}</div></div>`
          : `<div class="card-surface rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">No quiz attempts yet for this chapter.</div>`}
      </div>`;
  }

  function renderAchievementsView() {
    const key = `${state.selectedSubject}_${state.selectedChapter}`;
    const chapterAchievements = performanceState.achievements[key] || [];
    const all = [
      { id: 'first_quiz', name: 'First Quiz', desc: 'Complete 1 attempt', icon: 'fa-play' },
      { id: 'perfect_score', name: 'Perfect Score', desc: 'Score 100%', icon: 'fa-star' },
      { id: 'chapter_master', name: 'Chapter Master', desc: 'Score 90%+', icon: 'fa-graduation-cap' },
      { id: 'chapter_expert', name: 'Chapter Expert', desc: 'Score 85%+', icon: 'fa-book' },
      { id: 'consistent_learner', name: 'Consistent Learner', desc: '3+ attempts', icon: 'fa-check-double' },
      { id: 'speed_demon', name: 'Speed Demon', desc: 'Hard mode quiz', icon: 'fa-bolt' }
    ];
    app.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          ${backButtonHtml('onBackToChapterOptions()', 'Back to chapter options')}
          <div>
            <h2 class="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">Achievements</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">${chapterAchievements.length} of ${all.length} badges unlocked</p>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
          ${all.map(a => {
            const unlocked = chapterAchievements.includes(a.id);
            return `<div class="card-surface rounded-2xl p-4 text-center transition ${unlocked ? 'border-amber-400/70 dark:border-amber-500/60 bg-gradient-to-b from-amber-50/50 to-white dark:from-amber-500/10 dark:to-slate-800' : 'opacity-60'}">
              <div class="w-11 h-11 rounded-2xl mx-auto mb-2.5 flex items-center justify-center ${unlocked ? 'bg-amber-400/20 text-amber-500' : 'bg-slate-100 dark:bg-slate-700 text-slate-400'}">
                <i class="fas ${a.icon} text-lg"></i>
              </div>
              <div class="font-display text-sm font-bold text-slate-900 dark:text-white">${a.name}</div>
              <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${a.desc}</div>
              <span class="inline-block mt-2 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${unlocked ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400'}">${unlocked ? 'Unlocked' : 'Locked'}</span>
            </div>`;
          }).join('')}
        </div>
      </div>`;
  }

  // =============================================
  // BANNER TRANSITION
  // =============================================
  function initBannerTransition() {
    const staticImg = document.querySelector('.banner-static');
    const gifImg = document.querySelector('.banner-gif');
    if (!staticImg || !gifImg) return;
    setTimeout(() => {
      gifImg.classList.add('loaded');
      gifImg.style.opacity = '1';
      setTimeout(() => {
        staticImg.style.opacity = '0';
      }, 500);
    }, 2000);
  }

  // =============================================
  // EVENT HANDLERS
  // =============================================
  window.onSubjectSelect = (subject) => {
    state.selectedSubject = subject;
    state.currentView = 'chapterList';
    state.jsonQuestions = [];
    state.jsonNotes = "";
    state.isLoading = false;
    pushToNavigationStack('chapterList');
    render();
  };
  window.onBackToSubjects = () => handleBackNavigation();
  window.onChapterSelect = (chapterId) => {
    state.selectedChapter = chapterId;
    state.currentView = 'chapterOptions';
    pushToNavigationStack('chapterOptions');
    render();
  };
  window.onBackToChapters = () => handleBackNavigation();
  window.onStudyNotes = async () => {
    state.currentView = 'notesView';
    pushToNavigationStack('notesView');
    render();
  };
  window.onBackFromNotes = () => handleBackNavigation();
  window.onPracticeQuiz = async () => {
    state.currentView = 'quizModeSelection';
    pushToNavigationStack('quizModeSelection');
    render();
  };
  window.onBackToChapterOptions = () => handleBackNavigation();
  window.onBackToQuizModeSelection = () => handleBackNavigation();
  window.onViewPerformance = function() {
    state.currentView = 'performanceView';
    pushToNavigationStack('performanceView');
    render();
  };
  window.onViewPerformanceFromResults = function() {
    state.currentView = 'performanceView';
    pushToNavigationStack('performanceView');
    render();
  };
  window.onViewAchievements = function() {
    state.currentView = 'achievementsView';
    pushToNavigationStack('achievementsView');
    render();
  };
  window.onStartQuiz = async () => {
    const nameInput = document.getElementById('studentName');
    const modeInput = document.querySelector('input[name="quizMode"]:checked');
    const difficultySelect = document.getElementById('testDifficulty');
    const displayModeSelect = document.getElementById('questionDisplayMode');

    if (displayModeSelect) state.questionDisplayMode = displayModeSelect.value;
    if (nameInput && nameInput.value.trim()) {
      state.studentName = nameInput.value.trim();
      localStorage.setItem('studentName', state.studentName);
    }
    if (!state.studentName) {
      showToast('Please enter your name.', 'error');
      if (nameInput) nameInput.focus();
      return;
    }
    const difficulty = difficultySelect ? difficultySelect.value : 'normal';
    state.timePerQuestion = timerConfig[difficulty] || 60;
    const questions = getCurrentQuizQuestions();
    if (questions.length === 0) {
      showToast('No quiz questions available for this chapter.', 'error');
      return;
    }
    state.selectedMode = modeInput ? modeInput.value : 'practice';
    if (state.selectedMode === 'practice') {
      state.currentQuestionIndex = 0;
      state.currentView = 'practiceModeFlashcards';
      pushToNavigationStack('practiceModeFlashcards');
      render();
      return;
    }
    if (!isTimedTestAllowed()) {
      showToast('Timed Test is not available for this chapter.', 'error');
      return;
    }
    state.timerSecondsLeft = calculateTotalTime(questions);
    state.currentView = 'timedTest';
    state.currentQuestionIndex = 0;
    state.testAnswers = Array(questions.length).fill(null);
    state.testSubmitted = false;
    state.telegramMessageStatus = null;
    state.questionTransition = null;
    pushToNavigationStack('timedTest');
    render();
  };
  window.onAnswerSelect = function(optionIndex, specificQIndex = null) {
    const currentQ = specificQIndex !== null ? specificQIndex : state.interactiveQuiz.currentQuestion;
    const question = state.interactiveQuiz.questions[currentQ];
    if (state.interactiveQuiz.answered[currentQ] !== undefined) return;
    state.interactiveQuiz.answered[currentQ] = optionIndex;
    if (optionIndex === question.answer) state.interactiveQuiz.score++;
    if (state.interactiveQuiz.difficulty === 'hard' && specificQIndex === null) clearInteractiveQuizTimer();
    state.interactiveQuiz.showExplanation = true;
    render();
  };
  window.onFinishInteractiveQuiz = function() {
    const questions = state.interactiveQuiz.questions;
    const unanswered = questions.length - state.interactiveQuiz.answered.filter(a => a !== undefined).length;
    if (unanswered > 0) {
      if (!confirm(`You have ${unanswered} unanswered questions. Do you want to finish anyway?`)) return;
    }
    const score = state.interactiveQuiz.score;
    const total = questions.length;
    const percentage = ((score / total) * 100).toFixed(2);
    addAttempt(state.selectedSubject, state.selectedChapter, score, total, percentage, 'interactive');
    state.testSubmitted = true;
    render();
  };
  window.onNextInteractiveQuestion = function() {
    const questions = state.interactiveQuiz.questions;
    if (state.interactiveQuiz.currentQuestion < questions.length - 1) {
      state.interactiveQuiz.currentQuestion++;
      state.interactiveQuiz.showExplanation = false;
      if (state.interactiveQuiz.difficulty === 'hard') {
        state.interactiveQuiz.timerSecondsLeft = 60;
        clearInteractiveQuizTimer();
      }
      render();
    } else {
      const percentage = (state.interactiveQuiz.score / questions.length) * 100;
      addAttempt(state.selectedSubject, state.selectedChapter, state.interactiveQuiz.score, questions.length, percentage, state.interactiveQuiz.difficulty);
      showToast(`Quiz complete! ${state.interactiveQuiz.score}/${questions.length} (${Math.round(percentage)}%)`, 'success');
      onBackToChapterOptions();
    }
  };
  window.onPrevInteractiveQuestion = function() {
    if (state.interactiveQuiz.currentQuestion > 0) {
      state.interactiveQuiz.currentQuestion--;
      state.interactiveQuiz.showExplanation = false;
      if (state.interactiveQuiz.difficulty === 'hard') clearInteractiveQuizTimer();
      render();
    }
  };
  window.prevQuestion = function() {
    if (state.currentQuestionIndex > 0) { state.currentQuestionIndex--; renderPracticeModeFlashcards(); }
  };
  window.nextQuestion = function() {
    const questions = getCurrentQuizQuestions();
    if (state.currentQuestionIndex < questions.length - 1) { state.currentQuestionIndex++; renderPracticeModeFlashcards(); }
  };
  window.toggleQuestionDisplayMode = function() {
    state.questionDisplayMode = state.questionDisplayMode === 'single' ? 'all' : 'single';
    state.currentQuestionIndex = 0;
    if (state.currentView === 'practiceModeFlashcards') renderPracticeModeFlashcards();
    else if (state.currentView === 'interactiveQuiz') renderInteractiveQuiz();
    else if (state.currentView === 'timedTest') renderTimedTest();
    else render();
  };
  window.onPrevQuestion = () => {
    if (state.currentQuestionIndex > 0) { state.questionTransition = 'prev'; state.currentQuestionIndex--; renderTimedTest(); }
  };
  window.onNextQuestion = () => {
    if (state.currentQuestionIndex < getCurrentQuizQuestions().length - 1) { state.questionTransition = 'next'; state.currentQuestionIndex++; renderTimedTest(); }
  };
  window.onSubmitTest = async function(autoSubmit = false) {
    const questions = getCurrentQuizQuestions();
    if (!autoSubmit) {
      for (let i = 0; i < questions.length; i++) {
        if (state.testAnswers[i] === null) {
          showToast(`Please answer question ${i+1}.`, 'error');
          state.currentQuestionIndex = i;
          render();
          return;
        }
      }
    }
    clearTimer();
    state.testSubmitted = true;
    const score = calculateScore();
    const percentage = ((score / questions.length) * 100).toFixed(2);
    addAttempt(state.selectedSubject, state.selectedChapter, score, questions.length, percentage, 'timed');
    state.currentView = 'testResults';
    pushToNavigationStack('testResults');
    render();
  };
  window.onAbortTest = () => {
    if (confirm("Cancel the test? Your progress will be lost.")) {
      clearTimer();
      state.testSubmitted = false;
      state.testAnswers = Array(getCurrentQuizQuestions().length).fill(null);
      state.timerSecondsLeft = 300;
      handleBackNavigation();
    }
  };
  window.onReturnToSubjects = () => {
    clearTimer();
    clearInteractiveQuizTimer();
    state.selectedSubject = null; state.selectedChapter = null; state.selectedMode = null;
    state.testAnswers = []; state.timerSecondsLeft = 300; state.testSubmitted = false;
    state.telegramMessageStatus = null; state.jsonQuestions = []; state.jsonNotes = "";
    state.isLoading = false; state.currentView = 'subjectSelection';
    state.navigationStack = ['subjectSelection']; state.questionTransition = null;
    state.interactiveQuiz = { currentQuestion:0, score:0, answered:[], showExplanation:false, difficulty:'normal', timerSecondsLeft:0, timerInterval:null, questions:[] };
    window.history.replaceState({ screen:'subjectSelection', stack:['subjectSelection'] }, '');
    render();
  };
  window.onSearchResultClick = function(subject, chapterId, type) {
    state.selectedSubject = subject; state.selectedChapter = chapterId;
    state.currentView = 'chapterOptions'; pushToNavigationStack('chapterOptions');
    render();
    const resultsDiv = document.getElementById('globalSearchResults');
    if (resultsDiv) { resultsDiv.innerHTML = ''; resultsDiv.classList.add('hidden'); }
  };

  function clearTimer() { if(state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; } }

  function calculateScore() {
    if (state.selectedMode === 'practice' && state.interactiveQuiz.questions.length > 0) {
      return state.interactiveQuiz.score;
    }
    const questions = getCurrentQuizQuestions();
    let score = 0;
    for (let i = 0; i < questions.length; i++) {
      if (state.testAnswers[i] === questions[i].answer) score++;
    }
    return score;
  }

  async function sendResultsToTelegram() {
    const questions = getCurrentQuizQuestions();
    const score = calculateScore();
    const percentage = ((score / questions.length) * 100).toFixed(2);
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const date = now.toLocaleDateString('en-GB');
    const day = now.toLocaleDateString('en-US', { weekday: 'long' });
    const resultStatus = score >= questions.length/2 ? "✓ Pass" : "✗ Fail";
    const resultText = `=== Chapter Result Card ===\n--------------------------------------\n👨‍🎓 Name: ${state.studentName}\n📚 Subject: ${state.selectedSubject}\n📖 Chapter: ${getSelectedChapter().title}\n⏱️ Time Per Question: ${getTimePerQuestionDisplay()}\n⏰ Total Test Time: ${formatTime(calculateTotalTime(questions))}\n📊 Marks: ${score} / ${questions.length}\n📈 Percentage: ${percentage}%\n🏆 Result: ${resultStatus}\n--------------------------------------\nChapter test checked and verified.\n🕒 Time: ${time}\n📅 Date: ${date} ☀️ ${day}`;
    try {
      const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: resultText })
      });
      state.telegramMessageStatus = response.ok ? 'success' : 'error';
    } catch (error) { state.telegramMessageStatus = 'error'; }
    renderTestResults();
  }

  // =============================================
  // DARK MODE
  // =============================================
  function toggleDarkMode() {
    state.darkMode = !state.darkMode;
    if (state.darkMode) {
      document.documentElement.classList.add('dark');
      document.getElementById('themeToggle').innerHTML = '<i class="fas fa-sun text-sm"></i>';
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.getElementById('themeToggle').innerHTML = '<i class="fas fa-moon text-sm"></i>';
      localStorage.setItem('theme', 'light');
    }
    render();
  }

  // =============================================
  // NAVIGATION STACK & BACK BUTTON
  // =============================================
  function initializeHardwareBackButton() {
    window.addEventListener('popstate', function(event) {
      if (event.state && event.state.screen) {
        navigateToScreen(event.state.screen);
      } else {
        handleBackNavigation();
      }
    });
    window.history.replaceState({ screen: 'subjectSelection', stack: ['subjectSelection'] }, '');
    if (typeof device !== 'undefined') {
      document.addEventListener('backbutton', function(e) {
        e.preventDefault();
        handleBackNavigation();
      }, false);
    }
  }

  function handleBackNavigation() {
    if (state.navigationStack.length > 1) {
      state.navigationStack.pop();
      const previousScreen = state.navigationStack[state.navigationStack.length - 1];
      state.currentView = previousScreen;
      if (previousScreen === 'subjectSelection') {
        state.selectedSubject = null;
        state.selectedChapter = null;
      }
      window.history.pushState({ screen: previousScreen, stack: [...state.navigationStack] }, '');
      render();
    } else {
      showExitConfirmation();
    }
  }

  function navigateToScreen(screen) {
    state.currentView = screen;
    switch(screen) {
      case 'subjectSelection':
        state.selectedSubject = null;
        state.selectedChapter = null;
        state.selectedMode = null;
        break;
      case 'chapterList':
        state.selectedChapter = null;
        state.selectedMode = null;
        break;
    }
    render();
  }

  function pushToNavigationStack(screen) {
    state.navigationStack.push(screen);
    window.history.pushState({ screen: screen, stack: [...state.navigationStack] }, '');
  }

  function showExitConfirmation() {
    const exitModal = document.getElementById('exitModal');
    exitModal.classList.remove('hidden');
    document.getElementById('cancelExitBtn').onclick = function() {
      exitModal.classList.add('hidden');
    };
    document.getElementById('confirmExitBtn').onclick = function() {
      if (window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches) {
        if (window.navigator.app && window.navigator.app.exitApp) window.navigator.app.exitApp();
        else window.close();
      } else if (window.history.length > 1) window.history.go(-1);
      else window.close();
    };
  }

  // =============================================
  // NAME MANAGEMENT
  // =============================================
  function initializeNameModal() {
    const savedName = localStorage.getItem('studentName');
    if (!savedName) showNameModal();
    else state.studentName = savedName;
  }

  function showNameModal() {
    const nameModal = document.getElementById('nameModal');
    nameModal.classList.remove('hidden');
    const nameInput = document.getElementById('nameInput');
    const saveBtn = document.getElementById('saveNameBtn');
    nameInput.focus();
    saveBtn.onclick = function() {
      const name = nameInput.value.trim();
      if (name) {
        state.studentName = name;
        localStorage.setItem('studentName', name);
        nameModal.classList.add('hidden');
        render();
      } else nameInput.focus();
    };
    nameInput.addEventListener('keypress', function(e) {
      if (e.key === 'Enter') saveBtn.click();
    });
  }

  // =============================================
  // BOTTOM NAVIGATION
  // =============================================
  function setBottomNavActive(screen) {
    const items = document.querySelectorAll('.bottom-nav-item');
    items.forEach(btn => {
      const btnScreen = btn.getAttribute('data-screen');
      if (btnScreen === screen) btn.classList.add('bottom-nav-item-active');
      else btn.classList.remove('bottom-nav-item-active');
    });
  }

  function handleBottomNavClick(screen) {
    if (screen === state.currentView && screen !== 'profileView') return;

    switch (screen) {
      case 'subjectSelection':
        state.selectedSubject = null;
        state.selectedChapter = null;
        state.selectedMode = null;
        state.currentView = 'subjectSelection';
        state.navigationStack = ['subjectSelection'];
        window.history.replaceState({ screen: 'subjectSelection', stack: ['subjectSelection'] }, '');
        break;
      case 'chapterList':
        if (!state.selectedSubject) { showPremiumSubjectModal('chapterList'); return; }
        state.currentView = 'chapterList';
        state.navigationStack = ['subjectSelection', 'chapterList'];
        break;
      case 'performanceView':
      case 'achievementsView':
        if (!state.selectedSubject || !state.selectedChapter) { showPremiumSubjectModal(screen); return; }
        state.currentView = screen;
        pushToNavigationStack(screen);
        break;
      case 'profileView':
        state.currentView = 'profileView';
        pushToNavigationStack('profileView');
        loadProfessionalProfile();
        break;
      default:
        return;
    }

    setBottomNavActive(state.currentView);
    render();
  }

  function initializeBottomNav() {
    setBottomNavActive(state.currentView || 'subjectSelection');
    document.querySelectorAll('.bottom-nav-item').forEach(btn => {
      const screen = btn.getAttribute('data-screen');
      btn.removeAttribute('onclick');
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleBottomNavClick(screen);
      });
    });
  }

  // =============================================
  // PREMIUM MODAL
  // =============================================
  let premiumModalState = { targetScreen: null, selectedSubject: null, selectedChapter: null, featureName: 'performance' };

  function showPremiumSubjectModal(targetScreen) {
    premiumModalState.targetScreen = targetScreen;
    premiumModalState.selectedSubject = null;
    premiumModalState.selectedChapter = null;
    const featureNames = { 'performanceView': 'performance', 'achievementsView': 'achievements', 'chapterList': 'chapters' };
    premiumModalState.featureName = featureNames[targetScreen] || 'content';
    const modalTitle = document.getElementById('premiumModalTitle');
    const modalIcon = document.getElementById('premiumModalIcon');
    const featureNameSpan = document.getElementById('modalFeatureName');
    if (targetScreen === 'performanceView') {
      modalTitle.textContent = 'View Performance';
      modalIcon.className = 'fas fa-chart-line';
      featureNameSpan.textContent = 'performance';
    } else if (targetScreen === 'achievementsView') {
      modalTitle.textContent = 'View Achievements';
      modalIcon.className = 'fas fa-trophy';
      featureNameSpan.textContent = 'achievements';
    } else {
      modalTitle.textContent = 'Select Subject';
      modalIcon.className = 'fas fa-book';
      featureNameSpan.textContent = 'chapters';
    }
    populateSubjectSelection();
    document.getElementById('premiumModalStep1').classList.remove('hidden');
    document.getElementById('premiumModalStep2').classList.add('hidden');
    document.getElementById('premiumModalContinueBtn').disabled = true;
    document.getElementById('premiumSubjectModal').classList.remove('hidden');
  }

  function populateSubjectSelection() {
    const grid = document.getElementById('subjectSelectionGrid');
    const subjects = Object.keys(data);
    grid.innerHTML = subjects.map(subject => `
      <div class="premium-select-card" onclick="selectSubject('${subject}')">
        <div class="premium-select-icon"><i class="fas fa-${getSubjectIcon(subject)}"></i></div>
        <div class="premium-select-content"><div class="premium-select-title">${subject}</div><div class="premium-select-desc">${data[subject].chapters.length} chapters available</div></div>
        <i class="fas fa-chevron-right text-slate-400 text-xs"></i>
      </div>`).join('');
  }

  window.selectSubject = function(subject) {
    premiumModalState.selectedSubject = subject;
    document.querySelectorAll('.premium-select-card').forEach(card => card.classList.remove('active'));
    const selectedCard = Array.from(document.querySelectorAll('.premium-select-card')).find(card => card.querySelector('.premium-select-title').textContent === subject);
    if (selectedCard) selectedCard.classList.add('active');
    document.getElementById('premiumModalContinueBtn').disabled = false;
    document.getElementById('premiumModalContinueBtn').innerHTML = `<span>${premiumModalState.targetScreen === 'chapterList' ? 'View Chapters' : 'Select Chapter'}</span><i class="fas fa-arrow-right text-xs"></i>`;
  };

  window.proceedToFeature = function() {
    if (!premiumModalState.selectedSubject) return;
    if (premiumModalState.targetScreen === 'chapterList') {
      closePremiumModal();
      state.selectedSubject = premiumModalState.selectedSubject;
      state.currentView = 'chapterList';
      state.navigationStack = ['subjectSelection', 'chapterList'];
      render();
      setBottomNavActive('chapterList');
      return;
    }
    if (!premiumModalState.selectedChapter) showChapterSelection();
    else finalizeNavigation();
  };

  function showChapterSelection() {
    document.getElementById('selectedSubjectText').textContent = premiumModalState.selectedSubject;
    populateChapterSelection();
    document.getElementById('premiumModalStep1').classList.add('hidden');
    document.getElementById('premiumModalStep2').classList.remove('hidden');
    const continueBtn = document.getElementById('premiumModalContinueBtn');
    continueBtn.disabled = true;
    continueBtn.innerHTML = `<i class="fas fa-check text-xs"></i><span>View ${premiumModalState.featureName}</span>`;
  }

  function populateChapterSelection() {
    const list = document.getElementById('chapterSelectionList');
    const chapters = data[premiumModalState.selectedSubject]?.chapters || [];
    list.innerHTML = chapters.map(chapter => {
      const key = `${premiumModalState.selectedSubject}_${chapter.id}`;
      const bestScore = performanceState.bestScores[key];
      const attempts = performanceState.attempts[key]?.length || 0;
      return `<div class="premium-chapter-item" onclick="selectChapter(${chapter.id})">
        <div class="premium-chapter-number">${chapter.id}</div>
        <div class="premium-chapter-info"><div class="premium-chapter-name">${chapter.title}</div><div class="premium-chapter-stats">${bestScore !== undefined ? `Best: ${Math.round(bestScore)}% &bull; ` : ''}${attempts} attempt${attempts!==1?'s':''}</div></div>
        <i class="fas fa-check premium-chapter-check hidden"></i></div>`;
    }).join('');
  }

  window.selectChapter = function(chapterId) {
    premiumModalState.selectedChapter = chapterId;
    document.querySelectorAll('.premium-chapter-item').forEach(item => {
      item.classList.remove('active');
      item.querySelector('.premium-chapter-check').classList.add('hidden');
    });
    const selectedItem = Array.from(document.querySelectorAll('.premium-chapter-item')).find((_, index) => data[premiumModalState.selectedSubject].chapters[index].id === chapterId);
    if (selectedItem) {
      selectedItem.classList.add('active');
      selectedItem.querySelector('.premium-chapter-check').classList.remove('hidden');
    }
    document.getElementById('premiumModalContinueBtn').disabled = false;
  };

  window.goBackToSubjectSelection = function() {
    document.getElementById('premiumModalStep2').classList.add('hidden');
    document.getElementById('premiumModalStep1').classList.remove('hidden');
    premiumModalState.selectedChapter = null;
    document.getElementById('premiumModalContinueBtn').innerHTML = '<span>Select Chapter</span><i class="fas fa-arrow-right text-xs"></i>';
  };

  function closePremiumModal() {
    document.getElementById('premiumSubjectModal').classList.add('hidden');
  }
  window.closePremiumModal = closePremiumModal;

  function finalizeNavigation() {
    if (!premiumModalState.selectedSubject || !premiumModalState.selectedChapter) return;
    state.selectedSubject = premiumModalState.selectedSubject;
    state.selectedChapter = premiumModalState.selectedChapter;
    state.currentView = premiumModalState.targetScreen;
    closePremiumModal();
    if (premiumModalState.targetScreen === 'performanceView') pushToNavigationStack('performanceView');
    else if (premiumModalState.targetScreen === 'achievementsView') pushToNavigationStack('achievementsView');
    setBottomNavActive(premiumModalState.targetScreen);
    render();
  }

  // =============================================
  // FULL-SCREEN CACHE MANAGER
  // =============================================
  let currentCacheView = 'all';

  window.refreshCacheInfo = async function() {
    try {
      const cacheNames = await caches.keys();
      let totalFiles = 0, totalSize = 0;
      for (const name of cacheNames) {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        for (const req of requests) {
          const resp = await cache.match(req);
          const blob = await resp.blob();
          totalSize += blob.size;
          totalFiles++;
        }
      }
      const sizeMB = (totalSize / (1024 * 1024)).toFixed(2);
      const card = document.getElementById('cacheInfoCard');
      if (card) {
        card.innerHTML = `
          <div class="grid grid-cols-2 gap-3">
            <div><div class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Cached Files</div><div class="font-display text-base font-bold text-violet-600 dark:text-violet-300 mt-0.5 tabular-nums">${totalFiles}</div></div>
            <div><div class="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Total Size</div><div class="font-display text-base font-bold text-violet-600 dark:text-violet-300 mt-0.5 tabular-nums">${sizeMB} MB</div></div>
          </div>`;
      }
    } catch (e) {
      const card = document.getElementById('cacheInfoCard');
      if (card) card.innerHTML = '<div class="text-amber-500 text-xs font-medium">Cache info unavailable</div>';
    }
  };

  window.clearUserCache = async function() {
    if (!confirm('Clear all cached offline files?')) return;
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    showToast('Offline cache cleared', 'success');
    refreshCacheInfo();
  };

  window.deleteAllCaches = async function() {
    if (!confirm('Delete all cached files from offline storage?')) return;
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    showToast('All caches cleared', 'success');
    const overlay = document.getElementById('cacheManagerOverlay');
    if (overlay) overlay.remove();
    refreshCacheInfo();
  };

  async function getAllCachedEntries() {
    const entries = [];
    const cacheNames = await caches.keys();
    for (const name of cacheNames) {
      const cache = await caches.open(name);
      const requests = await cache.keys();
      for (const req of requests) {
        const resp = await cache.match(req);
        const blob = await resp.blob();
        const url = req.url;
        const filename = url.split('/').pop() || url;
        const extension = filename.split('.').pop().toLowerCase();
        entries.push({ cacheName: name, url, filename, extension, size: blob.size, type: resp.headers.get('content-type') || 'unknown', blob });
      }
    }
    return entries;
  }

  function categoriseEntries(entries) {
    const categories = { images: [], html: [], css: [], js: [], json: [], fonts: [], other: [] };
    const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'ico'];
    const fontExts = ['woff', 'woff2', 'ttf', 'eot', 'otf'];
    entries.forEach(entry => {
      if (imageExts.includes(entry.extension)) categories.images.push(entry);
      else if (entry.extension === 'html') categories.html.push(entry);
      else if (entry.extension === 'css') categories.css.push(entry);
      else if (entry.extension === 'js') categories.js.push(entry);
      else if (entry.extension === 'json') categories.json.push(entry);
      else if (fontExts.includes(entry.extension)) categories.fonts.push(entry);
      else categories.other.push(entry);
    });
    return categories;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(2) + ' MB';
  }

  window.openFilePreview = async function(url, filename, extension) {
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4';
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700">
        <div class="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700">
          <h3 class="font-semibold text-sm text-slate-800 dark:text-white truncate pr-4">
            <i class="fas fa-eye mr-2 text-indigo-500"></i>${escapeHtml(filename)}
            <span class="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 uppercase">${escapeHtml(extension)}</span>
          </h3>
          <button class="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 transition flex items-center justify-center" onclick="this.closest('.fixed').remove()">
            <i class="fas fa-times"></i>
          </button>
        </div>
        <div class="flex-1 overflow-auto p-4" id="previewContent">
          <div class="flex items-center justify-center h-32"><i class="fas fa-spinner fa-pulse text-2xl text-indigo-500"></i></div>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const contentDiv = document.getElementById('previewContent');
    try {
      let response = null;
      const cacheNames = await caches.keys();
      for (const name of cacheNames) {
        const cache = await caches.open(name);
        const r = await cache.match(url);
        if (r) { response = r; break; }
      }
      if (!response) throw new Error('File not found in cache');
      const blob = await response.blob();
      const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'ico'];
      if (imageExts.includes(extension)) {
        const imgUrl = URL.createObjectURL(blob);
        contentDiv.innerHTML = `<div class="flex items-center justify-center h-full"><img src="${imgUrl}" alt="${escapeHtml(filename)}" class="max-w-full max-h-[75vh] object-contain rounded-xl shadow-md"></div>`;
      } else {
        const text = await blob.text();
        contentDiv.innerHTML = `<pre class="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-mono bg-slate-50 dark:bg-slate-900 p-4 rounded-xl overflow-x-auto max-h-[75vh] overflow-y-auto">${escapeHtml(text)}</pre>`;
      }
    } catch (err) {
      contentDiv.innerHTML = `<div class="text-center text-red-500 dark:text-red-400 py-10"><i class="fas fa-exclamation-triangle text-3xl mb-3"></i><p class="text-sm">Cannot preview this file.</p></div>`;
    }
  };

  window.showCacheManagementModal = async function() {
    const overlay = document.createElement('div');
    overlay.id = 'cacheManagerOverlay';
    overlay.className = 'fixed inset-0 z-50 flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-white';
    overlay.innerHTML = `
      <div class="flex items-center justify-between px-4 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <h2 class="font-display text-base sm:text-lg font-bold flex items-center gap-2"><i class="fas fa-database text-indigo-500"></i> Cache Manager</h2>
        <div class="flex items-center gap-3">
          <div class="text-xs font-medium text-slate-500 dark:text-slate-400" id="cacheStats">Loading…</div>
          <button class="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center" onclick="document.getElementById('cacheManagerOverlay').remove()">
            <i class="fas fa-times"></i>
          </button>
        </div>
      </div>
      <div class="flex items-center gap-1.5 overflow-x-auto px-4 sm:px-6 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        ${['all', 'images', 'html', 'css', 'js', 'json', 'fonts', 'other'].map(cat => `
          <button class="category-tab px-3.5 py-1.5 rounded-full text-xs font-semibold transition whitespace-nowrap ${cat === 'all' ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}" data-category="${cat}">${cat.charAt(0).toUpperCase() + cat.slice(1)}</button>
        `).join('')}
        <div class="flex-1"></div>
        <button onclick="deleteAllCaches()" class="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-300 text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-500/25 ml-2 shrink-0"><i class="fas fa-trash-alt mr-1"></i>Clear All</button>
      </div>
      <div class="flex-1 overflow-auto p-4 sm:p-6 max-w-4xl w-full mx-auto" id="cacheFileList">
        <div class="flex items-center justify-center h-32"><i class="fas fa-spinner fa-pulse text-2xl text-indigo-500"></i></div>
      </div>`;
    document.body.appendChild(overlay);

    const entries = await getAllCachedEntries();
    const categories = categoriseEntries(entries);
    const totalFiles = entries.length;
    const totalSize = entries.reduce((sum, e) => sum + e.size, 0);
    document.getElementById('cacheStats').textContent = `${totalFiles} files · ${formatBytes(totalSize)}`;

    function renderFileList(category = 'all') {
      currentCacheView = category;
      const listDiv = document.getElementById('cacheFileList');
      if (!listDiv) return;
      const filtered = category === 'all' ? entries : (categories[category] || []);
      if (filtered.length === 0) {
        listDiv.innerHTML = `<div class="text-center py-12 text-slate-500 dark:text-slate-400"><i class="fas fa-inbox text-4xl mb-3 opacity-60"></i><p class="text-sm">No files found in this category</p></div>`;
        return;
      }
      listDiv.innerHTML = filtered.map(entry => {
        const isImage = ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(entry.extension);
        return `
          <div class="card-surface flex items-center gap-3.5 p-3 rounded-2xl mb-2.5">
            <div class="w-11 h-11 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 flex-shrink-0 flex items-center justify-center">
              ${isImage
                ? `<img src="${entry.url}" class="w-full h-full object-cover" alt="${escapeHtml(entry.filename)}">`
                : `<i class="fas ${entry.extension === 'html' ? 'fa-code text-orange-500' : entry.extension === 'css' ? 'fa-paint-brush text-blue-500' : entry.extension === 'js' ? 'fa-js text-yellow-500' : entry.extension === 'json' ? 'fa-database text-green-500' : 'fa-file text-slate-400'} text-lg"></i>`}
            </div>
            <div class="flex-1 min-w-0">
              <div class="text-sm font-semibold text-slate-800 dark:text-white truncate" title="${escapeHtml(entry.filename)}">${escapeHtml(entry.filename)}</div>
              <div class="flex items-center gap-2 mt-0.5">
                <span class="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">${escapeHtml(entry.extension)}</span>
                <span class="text-[11px] text-slate-500 dark:text-slate-400">${formatBytes(entry.size)}</span>
              </div>
            </div>
            <div class="flex items-center gap-1">
              <button onclick="openFilePreview('${entry.url}', '${escapeHtml(entry.filename)}', '${escapeHtml(entry.extension)}')" class="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center" title="Preview"><i class="fas fa-eye text-xs"></i></button>
              <button onclick="deleteSingleFile('${entry.cacheName}', '${entry.url}', event)" class="w-8 h-8 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/15 text-red-500 flex items-center justify-center" title="Delete"><i class="fas fa-trash text-xs"></i></button>
            </div>
          </div>`;
      }).join('');
    }

    renderFileList('all');

    document.querySelectorAll('.category-tab').forEach(btn => {
      btn.addEventListener('click', function() {
        document.querySelectorAll('.category-tab').forEach(b => {
          b.classList.remove('bg-indigo-600', 'text-white');
          b.classList.add('bg-slate-100', 'dark:bg-slate-800', 'text-slate-600', 'dark:text-slate-300');
        });
        this.classList.add('bg-indigo-600', 'text-white');
        this.classList.remove('bg-slate-100', 'dark:bg-slate-800', 'text-slate-600', 'dark:text-slate-300');
        renderFileList(this.dataset.category);
      });
    });

    const escHandler = (e) => { if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', escHandler); } };
    document.addEventListener('keydown', escHandler);
  };

  window.deleteSingleFile = async function(cacheName, fileUrl, event) {
    if (event) event.stopPropagation();
    if (confirm(`Delete this file?\n${fileUrl.split('/').pop()}`)) {
      const cache = await caches.open(cacheName);
      await cache.delete(fileUrl);
      showToast('File deleted', 'success');
      if (document.getElementById('cacheManagerOverlay')) {
        const entries = await getAllCachedEntries();
        const statsEl = document.getElementById('cacheStats');
        if (statsEl) statsEl.textContent = `${entries.length} files · ${formatBytes(entries.reduce((s, e) => s + e.size, 0))}`;
        const activeTab = document.querySelector('.category-tab.bg-indigo-600');
        if (activeTab) activeTab.click();
      }
    }
  };

  window.showAllAvailableUpdates = function() {
    showToast('Checking for updates...', 'info');
  };

  // =============================================
  // MAIN RENDER WRAPPER
  // =============================================
  function render() {
    switch(state.currentView) {
      case 'subjectSelection': renderSubjectSelection(); break;
      case 'chapterList': renderChapterList(); break;
      case 'chapterOptions': renderChapterOptions(); break;
      case 'notesView': renderNotesView(); break;
      case 'quizModeSelection': renderQuizModeSelection(); break;
      case 'practiceModeFlashcards': renderPracticeModeFlashcards(); break;
      case 'interactiveQuiz': renderInteractiveQuiz(); break;
      case 'timedTest': renderTimedTest(); break;
      case 'testResults': renderTestResults(); break;
      case 'profileView': renderProfessionalProfileView(); break;
      case 'performanceView': renderPerformanceView(); break;
      case 'achievementsView': renderAchievementsView(); break;
    }
    updateTopBarStudentName();
    updateTopBarLogo();
    setBottomNavActive(state.currentView || 'subjectSelection');
  }

  // =============================================
  // INITIALIZATION
  // =============================================
  initializePerformanceState();
  document.getElementById('themeToggle').addEventListener('click', toggleDarkMode);
  if (localStorage.theme === 'dark' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    state.darkMode = true;
    document.documentElement.classList.add('dark');
    document.getElementById('themeToggle').innerHTML = '<i class="fas fa-sun text-sm"></i>';
  }
  initializeNameModal();
  initializeHardwareBackButton();

  initProfileImage().then(() => {
    render();
    initializeBottomNav();
    setBottomNavActive('subjectSelection');
  });

  window.initBannerTransition = initBannerTransition;
})();

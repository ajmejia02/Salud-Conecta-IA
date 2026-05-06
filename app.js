/**
═══════════════════════════════════════════════════════════════
SALUD-CONECTA AI — App Principal
═══════════════════════════════════════════════════════════════
📌 VERSIÓN: 7.3.4
📌 CAMBIOS: Maintenance Update · Database Clean up
═══════════════════════════════════════════════════════════════
*/

document.addEventListener('DOMContentLoaded', () => {

  // ═══════════════════════════════════════════════════════════════
  //  VALIDACIÓN BASE DE DATOS
  // ═══════════════════════════════════════════════════════════════
  if (typeof obtenerTodosLosCentros !== 'function') {
    console.warn('⚠️ base-datos-salud.js no cargó. Usando modo básico.');
    window.obtenerTodosLosCentros    = () => [];
    window.buscarMedicamento         = () => null;
    window.buscarCentrosPorCategoria = () => [];
    window.buscarSintoma             = () => null;
    window.obtenerTodosLosSintomas   = () => [];
    window.obtenerEmergencias        = () => [];
    window.calcularDistancia         = () => 0;
  }

  // ═══════════════════════════════════════════════════════════════
  //  CONFIGURACIÓN DEL PROXY BACKEND
  // ═══════════════════════════════════════════════════════════════
  const WORKER_URL = 'https://salud-conecta-api.salud-conecta.workers.dev/chat';
  const MAX_HISTORY = 20;

  // ═══════════════════════════════════════════════════════════════
  //  ESTADO GLOBAL
  // ═══════════════════════════════════════════════════════════════
  const appState = {
    medicationSearches:    [],
    userLocation:          null,
    conversationStartTime: new Date(),
    map:                   null,
    userMarker:            null,
    healthMarkers:         [],
    conversationHistory:   [],
    isRecording:           false,
    recognition:           null,
    symptomCache:          {},
    drugCache:             {},
    currentUser:           null  // perfil del usuario autenticado
  };

  // ═══════════════════════════════════════════════════════════════
  //  SISTEMA DE AUTENTICACIÓN — PIN LOCAL
  // ═══════════════════════════════════════════════════════════════

  // Helpers de storage para usuarios

  function hashPinLegacy(pin) {
    let h = 0;
    for (let i = 0; i < pin.length; i++) {
      h = (Math.imul(31, h) + pin.charCodeAt(i)) | 0;
    }
    return h.toString(36);
  }

  async function hashPin(pin) {
    const encoder = new TextEncoder();
    const data = encoder.encode(pin);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function getUsers() {
    return JSON.parse(localStorage.getItem('sc_users') || '{}');
  }

  function saveUsers(users) {
    localStorage.setItem('sc_users', JSON.stringify(users));
  }

  function getUserProfile(userId) {
    const profiles = JSON.parse(localStorage.getItem('sc_profiles') || '{}');
    return profiles[userId] || {};
  }

  function saveUserProfile(userId, profile) {
    const profiles = JSON.parse(localStorage.getItem('sc_profiles') || '{}');
    profiles[userId] = { ...profiles[userId], ...profile, updatedAt: new Date().toISOString() };
    localStorage.setItem('sc_profiles', JSON.stringify(profiles));
  }

  function getSession() {
    try {
      const s = sessionStorage.getItem('sc_session');
      return s ? JSON.parse(s) : null;
    } catch { return null; }
  }

  function setSession(userId) {
    sessionStorage.setItem('sc_session', JSON.stringify({ userId, loginAt: Date.now() }));
  }

  function clearSession() {
    sessionStorage.removeItem('sc_session');
  }

  // ── Auth UI helpers ──
  const authScreen  = document.getElementById('auth-screen');
  const appContent  = document.getElementById('app-content');

  function showApp(userId) {
    appState.currentUser = userId;
    setSession(userId);
    if (authScreen) authScreen.style.display = 'none';
    if (appContent) appContent.style.display = 'block';
    updateHeaderUser();
    personalizeWelcome();
  }

  function updateHeaderUser() {
    const profile = getUserProfile(appState.currentUser);
    const name = profile.name || 'Usuario';
    const initial = name.charAt(0).toUpperCase();
    const shortName = name.split(' ')[0];
    const el = document.getElementById('user-initial');
    const nameEl = document.getElementById('user-short-name');
    if (el) el.textContent = initial;
    if (nameEl) nameEl.textContent = shortName;
  }

  function personalizeWelcome() {
    const profile = getUserProfile(appState.currentUser);
    const el = document.getElementById('welcome-msg');
    if (!el) return;
    const hour = new Date().getHours();
    const greeting = hour < 12 ? '¡Buenos días' : hour < 19 ? '¡Buenas tardes' : '¡Buenas noches';
    const name = profile.name ? `, ${profile.name.split(' ')[0]}` : '';
    el.textContent = `${greeting}${name}! Soy tu asistente de salud en Granada. ¿Cómo te sentís hoy?`;
  }

  // ── Inicialización: verificar sesión activa ──
  const existingSession = getSession();
  const users = getUsers();

  if (existingSession && users[existingSession.userId]) {
    // Sesión activa — ir directo a la app
    if (authScreen) authScreen.style.display = 'none';
    checkPrivacyConsent();
    showApp(existingSession.userId);
  } else {
    // Mostrar pantalla de auth
    if (authScreen) authScreen.style.display = 'flex';
    if (appContent) appContent.style.display = 'none';
    initAuthUI();
  }

  function checkPrivacyConsent() {
    const modal   = document.getElementById('privacy-modal');
    const content = document.getElementById('app-content');
    if (localStorage.getItem('sc_consent') === 'true') {
      if (modal && modal.open) modal.close();
      if (content) content.style.display = 'block';
    } else {
      if (modal && !modal.open) modal.showModal();
      if (content) content.style.display = 'none';
    }
  }

  // ── Lógica de tabs auth ──
  window.showAuthTab = function(tab) {
    document.getElementById('tab-login').classList.toggle('active', tab === 'login');
    document.getElementById('tab-register').classList.toggle('active', tab === 'register');
    document.getElementById('form-login').style.display    = tab === 'login'    ? 'flex' : 'none';
    document.getElementById('form-register').style.display = tab === 'register' ? 'flex' : 'none';
    clearPins();
  };

  function clearPins() {
    ['login-p1','login-p2','login-p3','login-p4',
     'reg-p1','reg-p2','reg-p3','reg-p4'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.value = ''; el.classList.remove('filled'); }
    });
  }

  // ── Login ──
  window.doLogin = async function() {
    const pin = getPinValue('login-p');
    if (pin.length !== 4) {
      showAuthError('login-error', 'Ingresá los 4 dígitos de tu PIN.');
      return;
    }
    const users = getUsers();
    const pinHashed = await hashPin(pin);
    const legacyHash = hashPinLegacy(pin);
    let userId = Object.keys(users).find(id => users[id].pinHash === pinHashed);

    // Migrate legacy hash to new hash
    if (!userId) {
      userId = Object.keys(users).find(id => users[id].pinHash === legacyHash);
      if (userId) {
         users[userId].pinHash = pinHashed;
         saveUsers(users);
      }
    }
    if (!userId) {
      showAuthError('login-error', 'PIN incorrecto. Intentá de nuevo.');
      shakePins('login-p');
      return;
    }
    document.getElementById('login-error').style.display = 'none';
    showApp(userId);
    checkPrivacyConsent();
  };

  // ── Registro ──
  window.doRegister = async function() {
    const name = document.getElementById('reg-name')?.value.trim();
    const pin  = getPinValue('reg-p');

    if (!name) {
      showAuthError('register-error', 'Escribí tu nombre para continuar.');
      return;
    }
    if (pin.length !== 4) {
      showAuthError('register-error', 'Elegí un PIN de 4 dígitos.');
      return;
    }

    const userId  = 'user_' + Date.now();
    const users   = getUsers();
    const pinHashed = await hashPin(pin);
    users[userId] = { pinHash: pinHashed, createdAt: new Date().toISOString() };
    saveUsers(users);
    saveUserProfile(userId, { name });

    document.getElementById('register-error').style.display = 'none';
    showApp(userId);
    checkPrivacyConsent();
  };

  function getPinValue(prefix) {
    return ['1','2','3','4']
      .map(n => document.getElementById(prefix + n)?.value || '')
      .join('');
  }

  function showAuthError(id, msg) {
    const el = document.getElementById(id);
    if (el) { el.textContent = msg; el.style.display = 'block'; }
  }

  function shakePins(prefix) {
    ['1','2','3','4'].forEach(n => {
      const el = document.getElementById(prefix + n);
      if (el) {
        el.style.borderColor = 'var(--danger)';
        setTimeout(() => { el.style.borderColor = ''; }, 1200);
      }
    });
  }

  // ── Navegación automática entre dígitos PIN ──
  function initAuthUI() {
    ['login-p','reg-p','pf-pin'].forEach(prefix => {
      ['1','2','3','4'].forEach((n, i, arr) => {
        const el = document.getElementById(prefix + n);
        if (!el) return;
        el.addEventListener('input', () => {
          if (el.value.length === 1) {
            el.classList.add('filled');
            const next = document.getElementById(prefix + arr[i + 1]);
            if (next) next.focus();
            else {
              // último dígito — intentar login automático si es el form de login
              if (prefix === 'login-p') {
                const pin = getPinValue('login-p');
                if (pin.length === 4) doLogin();
              }
            }
          } else {
            el.classList.remove('filled');
          }
        });
        el.addEventListener('keydown', e => {
          if (e.key === 'Backspace' && !el.value) {
            const prev = document.getElementById(prefix + arr[i - 1]);
            if (prev) { prev.value = ''; prev.classList.remove('filled'); prev.focus(); }
          }
        });
        // solo permitir números
        el.addEventListener('keypress', e => {
          if (!/[0-9]/.test(e.key)) e.preventDefault();
        });
      });
    });
  }

  // Inicializar navegación PIN si estamos mostrando auth
  if (!existingSession || !users[existingSession?.userId]) {
    initAuthUI();
  }

  // ═══════════════════════════════════════════════════════════════
  //  UTILIDADES
  // ═══════════════════════════════════════════════════════════════
  let expansionCounter = 0;
  function getUniqueId(prefix) {
    return `${prefix}-${Date.now()}-${expansionCounter++}`;
  }

  function getLocalTimestamp() {
    return new Date().toLocaleString('es-NI', {
      timeZone: 'America/Managua',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function getShortTime() {
    return new Date().toLocaleTimeString('es-NI', {
      timeZone: 'America/Managua',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function debounce(fn, delay) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  }


  function showTyping(show) {
    if (typingIndicator) typingIndicator.style.display = show ? 'flex' : 'none';
    if (show) scrollToBottom();
  }

  function scrollToBottom() {
    if (chatMessages) chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function showExportFeedback() {
    if (exportFeedback) {
      exportFeedback.style.display = 'block';
      setTimeout(() => { exportFeedback.style.display = 'none'; }, 3000);
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  PWA INSTALL
  // ═══════════════════════════════════════════════════════════════
  let deferredPrompt = null;
  const installBanner              = document.getElementById('install-banner');
  const btnInstall                 = document.getElementById('btn-install');
  const btnDismissInstall          = document.getElementById('btn-dismiss-install');
  const installInstructionsModal   = document.getElementById('install-instructions-modal');
  const btnCloseInstallInstructions= document.getElementById('btn-close-install-instructions');
  const installStepsChrome         = document.getElementById('install-steps-chrome');
  const installStepsSafari         = document.getElementById('install-steps-safari');
  const installDismissed           = localStorage.getItem('saludConecta_installDismissed');

  if (installBanner) {
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredPrompt = e;
      if (installDismissed !== 'true') installBanner.style.display = 'block';
    });
    window.addEventListener('appinstalled', () => {
      if (installBanner) installBanner.style.display = 'none';
      deferredPrompt = null;
      localStorage.setItem('saludConecta_installed', 'true');
    });
    if (btnInstall) btnInstall.addEventListener('click', async () => {
      if (!deferredPrompt) { showInstallInstructions(); return; }
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') installBanner.style.display = 'none';
      deferredPrompt = null;
    });
    if (btnDismissInstall) btnDismissInstall.addEventListener('click', () => {
      if (installBanner) installBanner.style.display = 'none';
      localStorage.setItem('saludConecta_installDismissed', 'true');
    });
  }

  function showInstallInstructions() {
    const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
    if (installStepsChrome) installStepsChrome.style.display = isSafari ? 'none' : 'block';
    if (installStepsSafari) installStepsSafari.style.display = isSafari ? 'block' : 'none';
    if (installInstructionsModal) installInstructionsModal.style.display = 'flex';
  }
  if (btnCloseInstallInstructions) btnCloseInstallInstructions.addEventListener('click', () => {
    if (installInstructionsModal) installInstructionsModal.style.display = 'none';
  });
  if (installInstructionsModal) installInstructionsModal.addEventListener('click', e => {
    if (e.target === installInstructionsModal) installInstructionsModal.style.display = 'none';
  });

  // ═══════════════════════════════════════════════════════════════
  //  REFERENCIAS DOM
  // ═══════════════════════════════════════════════════════════════
  const chatMessages        = document.getElementById('chat-messages');
  const userInput           = document.getElementById('user-input');
  const btnSend             = document.getElementById('btn-send');
  const btnVoice            = document.getElementById('btn-voice');
  const typingIndicator     = document.getElementById('typing-indicator');
  const quickBtns           = document.querySelectorAll('.quick-btn');

  const btnEmergency        = document.getElementById('btn-emergency');
  const emergencyModal      = document.getElementById('emergency-modal');
  const btnCloseEmergency   = document.getElementById('btn-close-emergency');
  const btnShowMapEmergency = document.getElementById('btn-show-map-emergency');

  const btnExport           = document.getElementById('btn-export');
  const exportModal         = document.getElementById('export-modal');
  const btnCloseExport      = document.getElementById('btn-close-export');
  const btnExportTxt        = document.getElementById('btn-export-txt');
  const btnExportCopy       = document.getElementById('btn-export-copy');
  const exportFeedback      = document.getElementById('export-feedback');
  const anonymizeCheckbox       = document.getElementById('anonymize-export');
  const includeLocationCheckbox = document.getElementById('include-location');
  const includeMedHistoryCheckbox = document.getElementById('include-med-history');
  const includeSummaryCheckbox  = document.getElementById('include-summary');

  const mapContainer        = document.getElementById('map-container');
  const mapElement          = document.getElementById('map');
  const mapLoading          = document.getElementById('map-loading');
  const mapResults          = document.getElementById('map-results');
  const btnCloseMap         = document.getElementById('btn-close-map');
  const btnAddCenter        = document.getElementById('btn-add-center');

  const reportFormContainer = document.getElementById('report-form-container');
  const reportForm          = document.getElementById('report-form');
  const btnCloseForm        = document.getElementById('btn-close-form');
  const btnCancelReport     = document.getElementById('btn-cancel-report');
  const locationStatus      = document.getElementById('location-status');
  const centerLatInput      = document.getElementById('center-lat');
  const centerLngInput      = document.getElementById('center-lng');

  const reportsListContainer   = document.getElementById('reports-list-container');
  const reportsListContent     = document.getElementById('reports-list-content');
  const btnCloseReports        = document.getElementById('btn-close-reports');
  const btnExportReportsJSON   = document.getElementById('btn-export-reports-json');
  const btnExportReportsCSV    = document.getElementById('btn-export-reports-csv');
  const btnClearReports        = document.getElementById('btn-clear-reports');

  // ═══════════════════════════════════════════════════════════════
  //  CONSTANTES — KEYWORDS Y MAPEOS
  // ═══════════════════════════════════════════════════════════════
  const URGENCY_KEYWORDS = {
    HIGH:   ['dolor de pecho', 'dificultad para respirar', 'sangrado', 'inconsciente', 'infarto', 'desmayo', 'convulsion', 'paralisis', 'no puedo respirar'],
    MEDIUM: ['fiebre alta', 'vomito', 'vomitos', 'dolor intenso', 'mareos', 'mareo fuerte', 'dificultad al tragar'],
    LOW:    ['dolor de cabeza', 'cansancio', 'gripe', 'resfriado', 'tos leve', 'malestar']
  };

  const DRUG_KEYWORDS = ['pastilla', 'medicamento', 'droga', 'jarabe', 'tratamiento', 'para que sirve', 'dosis', 'medicina'];

  const COMMON_DRUGS = [
    // Analgésicos y antiinflamatorios
    'ibuprofeno','paracetamol','aspirina','diclofenaco','dipirona','metamizol',
    'naproxeno','ketorolaco','acetaminofen','alopurinol',
    // Antibióticos
    'amoxicilina','azitromicina','metronidazol','ciprofloxacina','cotrimoxazol',
    'bactrim','doxiciclina','ceftriaxona','clindamicina','ampicilina',
    // Gastrointestinal
    'omeprazol','ranitidina','loperamida','metoclopramida','plasil',
    // Cardiovascular
    'enalapril','losartan','amlodipina','amlodipino','atenolol','furosemida',
    'hidroclorotiazida','simvastatina','clopidogrel','digoxina','warfarina',
    // Respiratorio
    'salbutamol','loratadina','cetirizina','clorfeniramina','ipratropio',
    // Endocrinología
    'metformina','glibenclamida','insulina','levotiroxina','prednisona',
    'dexametasona',
    // Neurología/Psiquiatría
    'diazepam','carbamazepina','fluoxetina','amitriptilina','haloperidol',
    'valproico',
    // Vitaminas y suplementos
    'acido folico','sulfato ferroso','vitamina c','vitamina b12','calcio',
    // Antiparasitarios/Antivirales
    'albendazol','metronidazol','aciclovir','fluconazol','ivermectina',
    'permetrina','cloroquina','nitazoxanida','tinidazol','mebendazol','furazolidona',
    // Respiratorio adicional
    'ambroxol','bromhexina','guaifenesina','dextrometorfano','oximetazolina','xilometazolina',
    // Dermatología
    'clotrimazol','hidrocortisona','miconazol','nistatina','terbinafina','ketoconazol',
    'bacitracina','iodopovidona','acido salicilico','piritionato de zinc','minoxidil',
    // Antihistamínicos adicionales
    'difenhidramina','fexofenadina','cetirizina','dimenhidrinato',
    // Gastrointestinal adicional
    'simeticona','carbon activado','bisacodilo','fenazopiridina','famotidina',
    'subsalicilato de bismuto','pancreatina',
    // Analgésicos adicionales
    'naproxeno','acido mefenamico','ergotamina',
    // Otros
    'lagrimas artificiales','suero fisiologico nasal','multivitaminico',
    // Ginecología
    'misoprostol','oxitocina'
  ];

  const DRUG_NAME_MAPPING = {
    'paracetamol':'acetaminophen','acetaminofen':'acetaminophen',
    'ibuprofeno':'ibuprofen','aspirina':'aspirin',
    'amoxicilina':'amoxicillin','azitromicina':'azithromycin',
    'omeprazol':'omeprazole','ranitidina':'ranitidine',
    'loperamida':'loperamide','metoclopramida':'metoclopramide',
    'loratadina':'loratadine','cetirizina':'cetirizine',
    'clorfeniramina':'chlorpheniramine','salbutamol':'albuterol',
    'metformina':'metformin','glibenclamida':'glibenclamide',
    'losartan':'losartan','amlodipino':'amlodipine','amlodipina':'amlodipine',
    'enalapril':'enalapril','atenolol':'atenolol','furosemida':'furosemide',
    'hidroclorotiazida':'hydrochlorothiazide','simvastatina':'simvastatin',
    'clopidogrel':'clopidogrel','digoxina':'digoxin','warfarina':'warfarin',
    'diclofenaco':'diclofenac','naproxeno':'naproxen',
    'dipirona':'metamizole','metamizol':'metamizole',
    'ketorolaco':'ketorolac','alopurinol':'allopurinol',
    'prednisona':'prednisone','dexametasona':'dexamethasone',
    'levotiroxina':'levothyroxine','ciprofloxacina':'ciprofloxacin',
    'cotrimoxazol':'trimethoprim-sulfamethoxazole','doxiciclina':'doxycycline',
    'ceftriaxona':'ceftriaxone','albendazol':'albendazole',
    'metronidazol':'metronidazole','aciclovir':'acyclovir',
    'fluconazol':'fluconazole','ivermectina':'ivermectin',
    'permetrina':'permethrin','clotrimazol':'clotrimazole',
    'diazepam':'diazepam','carbamazepina':'carbamazepine',
    'fluoxetina':'fluoxetine','amitriptilina':'amitriptyline',
    'haloperidol':'haloperidol','cetirizina':'cetirizine',
    'azitromicina':'azithromycin'
  };

  const MEDICAL_TERMS_ES = {
    'indications and usage':          'Indicaciones y uso',
    'dosage and administration':      'Dosis y administracion',
    'contraindications':              'Contraindicaciones',
    'warnings and precautions':       'Advertencias y precauciones',
    'adverse reactions':              'Reacciones adversas',
    'pain': 'dolor', 'fever': 'fiebre', 'headache': 'dolor de cabeza',
    'inflammation': 'inflamacion', 'infection': 'infeccion',
    'treatment': 'tratamiento', 'adult': 'adulto', 'child': 'nino',
    'tablet': 'tableta', 'oral': 'oral', 'daily': 'diario'
  };

  const SERVICIOS_LABELS = {
    urgencias: 'Urgencias 24h', consulta: 'Consulta externa', hospitalizacion: 'Hospitalización',
    laboratorio: 'Laboratorio clínico', rayos_x: 'Rayos X', cirugia: 'Cirugía',
    pediatria: 'Pediatría', ginecologia: 'Ginecología', maternidad: 'Maternidad',
    oncologia: 'Oncología', medicina_natural: 'Medicina natural', ultrasonido: 'Ultrasonido',
    farmacia: 'Farmacia', vacunacion: 'Vacunación', curaciones: 'Curaciones',
    control_nino_sano: 'Control niño sano', planificacion_familiar: 'Planificación familiar',
    fisioterapia: 'Fisioterapia', especialidades: 'Especialidades', consulta_general: 'Consulta general',
    analisis_sangre: 'Análisis de sangre', examen_orina: 'Examen de orina', examen_heces: 'Examen de heces',
    perfil_lipidico: 'Perfil lipídico', glucosa: 'Glucosa', analisis_clinicos: 'Análisis clínicos',
    pruebas_especiales: 'Pruebas especiales', toma_presion: 'Toma de presión', medicion_glucosa: 'Medición de glucosa',
    productos_naturales: 'Productos naturales', cosmeticos: 'Cosméticos', vitaminas: 'Vitaminas',
    cuidado_bebe: 'Cuidado de bebé', leche_formula: 'Leche de fórmula', consultorio_farmaceutico: 'Consultorio farmacéutico',
    cuidado_personal: 'Cuidado personal', inyectologia: 'Inyectología', productos_lacteos: 'Productos lácteos',
    aseo_personal: 'Aseo personal', consulta_farmaceutica: 'Consulta farmacéutica'
  };

  // ═══════════════════════════════════════════════════════════════
  //  GROQ API — VÍA PROXY BACKEND (worker.js)
  //  La API key vive en el servidor. El usuario nunca la ve ni toca.
  // ═══════════════════════════════════════════════════════════════
  async function callGroqAPI(userMessage) {
    // Añadir mensaje al historial
    appState.conversationHistory.push({ role: 'user', content: userMessage });

    // Mantener ventana de contexto razonable
    if (appState.conversationHistory.length > MAX_HISTORY) {
      appState.conversationHistory.splice(0, 2);
    }

    try {
      const response = await fetch(WORKER_URL, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ messages: appState.conversationHistory })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${response.status}`);
      }

      const data = await response.json();
      const assistantMessage = data.response;

      // Guardar respuesta en historial
      appState.conversationHistory.push({ role: 'assistant', content: assistantMessage });

      return assistantMessage;

    } catch (error) {
      console.error('Worker error:', error);
      // Revertir mensaje del usuario del historial
      appState.conversationHistory.pop();
      return null;
    }
  }

  function detectUrgencyFromResponse(responseText) {
    if (responseText.includes('🔴') || responseText.includes('URGENCIA ALTA')) return 'ALTA';
    if (responseText.includes('🟡') || responseText.includes('URGENCIA MEDIA')) return 'MEDIA';
    return 'BAJA';
  }

  // ═══════════════════════════════════════════════════════════════
  //  VOZ — Web Speech API
  // ═══════════════════════════════════════════════════════════════
  function initVoiceInput() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition || !btnVoice) {
      if (btnVoice) btnVoice.style.display = 'none';
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang             = 'es-NI';
    recognition.continuous       = false;
    recognition.interimResults   = true;
    recognition.maxAlternatives  = 1;
    appState.recognition = recognition;

    recognition.onstart = () => {
      appState.isRecording = true;
      btnVoice.classList.add('recording');
      btnVoice.title = 'Escuchando... (toca para detener)';
      if (userInput) {
        userInput.placeholder = '🎙️ Escuchando...';
        userInput.classList.add('listening');
      }
    };

    recognition.onresult = e => {
      const transcript = Array.from(e.results)
        .map(r => r[0].transcript)
        .join('');
      if (userInput) userInput.value = transcript;
      if (e.results[e.results.length - 1].isFinal) {
        sendMessage(transcript);
      }
    };

    recognition.onend = () => {
      appState.isRecording = false;
      btnVoice.classList.remove('recording');
      btnVoice.title = 'Hablar (voz)';
      if (userInput) {
        userInput.placeholder = 'Describe tus síntomas...';
        userInput.classList.remove('listening');
      }
    };

    recognition.onerror = e => {
      console.error('Voz error:', e.error);
      appState.isRecording = false;
      btnVoice.classList.remove('recording');
      if (userInput) {
        userInput.placeholder = 'Describe tus síntomas...';
        userInput.classList.remove('listening');
      }
      if (e.error === 'not-allowed') {
        addMessage('Para usar el micrófono, permite el acceso cuando el navegador lo solicite.', 'ai', null, getShortTime());
      }
    };

    btnVoice.addEventListener('click', () => {
      if (appState.isRecording) {
        recognition.stop();
      } else {
        if (userInput) userInput.value = '';
        recognition.start();
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════
  //  GEOLOCALIZACION Y MAPA
  // ═══════════════════════════════════════════════════════════════
  async function getUserLocation() {
    return new Promise(resolve => {
      if (!navigator.geolocation) {
        resolve({ lat: 11.9344, lng: -85.9560, fallback: true });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
        () => resolve({ lat: 11.9344, lng: -85.9560, fallback: true }),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 }
      );
    });
  }

  // ── Íconos de Leaflet por categoría (divIcon evita rutas rotas en GitHub Pages)
  function crearIconoCategoria(categoria, emergencia) {
    const colores = {
      hospital:   { bg: '#d90429', emoji: '🏥' },
      clinica:    { bg: '#2E7DBB', emoji: '🏥' },
      farmacia:   { bg: '#30A050', emoji: '💊' },
      doctors:    { bg: '#68B4E3', emoji: '👨‍⚕️' },
      laboratory: { bg: '#A4D84E', emoji: '🔬' },
      health:     { bg: '#2E7DBB', emoji: '🏥' }
    };
    const c = colores[categoria] || colores.health;
    const border = emergencia ? '3px solid #fff' : '2px solid #fff';
    return L.divIcon({
      className: '',
      html: `<div style="background:${c.bg};width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:${border};box-shadow:0 2px 8px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;"><span style="transform:rotate(45deg);font-size:15px;line-height:1;">${c.emoji}</span></div>`,
      iconSize:    [34, 34],
      iconAnchor:  [17, 34],
      popupAnchor: [0, -36]
    });
  }

  // CORRECCIÓN BUG: Reutilizar mapa en lugar de destruirlo y recrearlo
  function initMap(lat, lng) {
    if (typeof L === 'undefined') { console.error('Leaflet no cargado'); return; }

    if (appState.map) {
      appState.map.setView([lat, lng], 14);
      if (appState.userMarker) appState.userMarker.setLatLng([lat, lng]);
      appState.map.invalidateSize();
      return;
    }

    appState.map = L.map('map').setView([lat, lng], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(appState.map);

    appState.userMarker = L.marker([lat, lng], {
      icon: L.divIcon({
        className: '',
        html: '<div style="background:#2E7DBB;width:18px;height:18px;border-radius:50%;border:3px solid white;box-shadow:0 0 0 3px rgba(46,125,187,0.3),0 2px 6px rgba(0,0,0,0.3);"></div>',
        iconSize: [18, 18], iconAnchor: [9, 9]
      })
    }).addTo(appState.map).bindPopup('<strong>📍 Tu ubicación</strong>').openPopup();

    setTimeout(() => appState.map.invalidateSize(), 100);
  }

  async function searchHealthFacilities(lat, lng, radius = 10000) {
    const centrosBD = obtenerTodosLosCentros();
    if (centrosBD.length > 0) {
      // CORRECCIÓN BUG: Propiedad 'distance' consistente (era 'distancia' en el sort)
      return centrosBD.map(centro => ({
        ...centro,
        distance: calcularDistancia(lat, lng, centro.lat, centro.lng)
      }))
      .filter(c => c.distance <= radius)
      .sort((a, b) => a.distance - b.distance);
    }
    // Fallback Overpass API
    const query = `[out:json][timeout:25];(node["amenity"~"hospital|clinic|pharmacy|doctors"](around:${radius},${lat},${lng});way["amenity"~"hospital|clinic|pharmacy|doctors"](around:${radius},${lat},${lng}););out center;`;
    try {
      const resp = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`);
      if (!resp.ok) throw new Error('Overpass error');
      const data = await resp.json();
      return data.elements;
    } catch {
      return [];
    }
  }

  // CORRECCIÓN BUG: Eliminada función duplicada — se usa calcularDistancia de base-datos-salud.js

  function displayHealthFacilities(facilities, userLat, userLng) {
    if (!mapResults) return;
    mapResults.innerHTML = '';

    if (appState.healthMarkers) {
      appState.healthMarkers.forEach(m => appState.map && appState.map.removeLayer(m));
      appState.healthMarkers = [];
    }

    if (!facilities || facilities.length === 0) {
      mapResults.innerHTML = '<p style="text-align:center;color:var(--gray-text);">No se encontraron centros. Intenta ampliar la búsqueda o reporta uno nuevo.</p>';
      return;
    }

    facilities.forEach(facility => {
      const lat  = facility.lat  || facility.center?.lat;
      const lng  = facility.lon  || facility.center?.lon || facility.lng;
      if (!lat || !lng) return;

      const name     = facility.tags?.name    || facility.nombre    || 'Sin nombre';
      const type     = facility.tags?.amenity || facility.categoria || 'health';
      const address  = facility.tags?.['addr:street'] || facility.direccion || '';
      // CORRECCIÓN BUG: usar 'distance' consistente
      const distance = facility.distance !== undefined
        ? facility.distance
        : calcularDistancia(userLat, userLng, lat, lng);

      // Usar ícono personalizado por categoría
      const iconoMarcador = crearIconoCategoria(type, facility.emergencia || false);
      const marker = L.marker([lat, lng], { icon: iconoMarcador }).addTo(appState.map);

      // Etiqueta del tipo en español
      const tipoLabel = {
        hospital: 'Hospital', clinica: 'Clínica', farmacia: 'Farmacia',
        doctors: 'Consultorio', laboratory: 'Laboratorio', health: 'Salud'
      }[type] || type;

      const horario = facility.horario || '';
      const telefono = facility.telefono || '';
      const seguros = facility.seguros ? facility.seguros.join(', ') : '';
      const notas = facility.notas || '';
      const serviciosList = facility.servicios ? facility.servicios.map(s => SERVICIOS_LABELS[s] || s).join(', ') : '';

      marker.bindPopup(`
        <div style="min-width:200px;">
          <strong>${name}</strong><br>
          <span style="color:#666;font-size:0.85em;">${tipoLabel} · ${distance}m</span><hr style="margin:5px 0;border:0;border-top:1px solid #eee;">
          ${address ? `📍 ${address}<br>` : ''}
          ${horario  ? `🕐 ${horario}<br>` : ''}
          ${telefono ? `📞 ${telefono}<br>` : ''}
          ${serviciosList ? `<div style="font-size:0.8em;margin-top:4px;">✨ <b>Servicios:</b> ${serviciosList}</div>` : ''}
          ${seguros  ? `<div style="font-size:0.8em;">🏥 <b>Seguros:</b> ${seguros}</div>` : ''}
          ${notas ? `<div style="font-size:0.8em;color:var(--text-sec);font-style:italic;margin-top:4px;">ℹ️ ${notas}</div>` : ''}
          <br><a href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}"
            target="_blank"
            style="background:#2E7DBB;color:white;padding:6px 12px;border-radius:8px;text-decoration:none;font-size:0.82rem;display:inline-block;width:100%;text-align:center;">
            Cómo llegar ↗
          </a>
        </div>`);
      appState.healthMarkers.push(marker);

      // Ícono emoji por tipo para la lista
      const iconoEmoji = {
        hospital: '🏥', clinica: '🏥', farmacia: '💊',
        doctors: '👨‍⚕️', laboratory: '🔬', health: '📍'
      }[type] || '📍';

      const resultItem = document.createElement('div');
      resultItem.className = 'map-result-item';
      resultItem.style.cursor = 'pointer';
      resultItem.innerHTML = `
        <div class="map-result-icon">${iconoEmoji}</div>
        <div class="map-result-info">
          <div class="map-result-name">${name}</div>
          <div class="map-result-type">${tipoLabel} · ${distance}m${address ? ' · ' + address : ''}</div>
          ${horario ? `<div class="map-result-horario">🕐 ${horario}</div>` : ''}
          ${serviciosList ? `<div style="font-size:0.72rem;color:var(--text-sec);margin-top:2px;">✨ ${serviciosList}</div>` : ''}
          ${notas ? `<div style="font-size:0.72rem;color:var(--text-sec);font-style:italic;margin-top:2px;">ℹ️ ${notas}</div>` : ''}
        </div>
        <a href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&origin=${userLat},${userLng}"
           class="btn-directions" target="_blank" rel="noopener">Ir ↗</a>`;

      // Al tocar el ítem en la lista, abrir el popup del marcador en el mapa
      resultItem.addEventListener('click', (e) => {
        if (e.target.classList.contains('btn-directions')) return;
        marker.openPopup();
        appState.map.setView([lat, lng], 16);
      });

      mapResults.appendChild(resultItem);
    });

    if (appState.map && appState.healthMarkers.length > 0) {
      const group = new L.featureGroup([...appState.healthMarkers, appState.userMarker]);
      appState.map.fitBounds(group.getBounds().pad(0.1));
    }
  }

  async function showNearbyHealthCenters() {
    if (mapContainer) mapContainer.style.display = 'block';
    if (reportFormContainer) reportFormContainer.style.display = 'none';
    if (reportsListContainer) reportsListContainer.style.display = 'none';
    if (chatMessages?.parentElement) chatMessages.parentElement.style.display = 'none';
    if (mapLoading) mapLoading.style.display = 'block';
    if (mapResults) mapResults.innerHTML = '';

    try {
      const location = await getUserLocation();
      appState.userLocation = location;
      initMap(location.lat, location.lng);
      const facilities = await searchHealthFacilities(location.lat, location.lng);
      displayHealthFacilities(facilities, location.lat, location.lng);
      if (location.fallback) {
        addMessage('Usando ubicación aproximada de Granada. Permite el acceso a ubicación para resultados precisos.', 'ai', null, getShortTime());
      }
    } catch (err) {
      console.error('Error mapa:', err);
      if (mapResults) mapResults.innerHTML = '<p style="color:var(--danger);text-align:center;">No se pudo cargar el mapa.</p>';
    } finally {
      if (mapLoading) mapLoading.style.display = 'none';
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  CROWDSOURCING — REPORTES
  // ═══════════════════════════════════════════════════════════════
  async function initReportForm() {
    if (reportFormContainer) reportFormContainer.style.display = 'block';
    if (mapContainer) mapContainer.style.display = 'none';
    if (reportsListContainer) reportsListContainer.style.display = 'none';
    if (chatMessages?.parentElement) chatMessages.parentElement.style.display = 'none';

    if (locationStatus) {
      locationStatus.innerHTML = '<span class="loading">Obteniendo ubicación...</span>';
      locationStatus.className = 'location-status';
    }
    try {
      const location = await getUserLocation();
      if (centerLatInput) centerLatInput.value = location.lat;
      if (centerLngInput) centerLngInput.value = location.lng;
      if (locationStatus) {
        locationStatus.innerHTML = `Ubicación capturada: ${location.lat.toFixed(6)}, ${location.lng.toFixed(6)}`;
        locationStatus.className = 'location-status success';
      }
    } catch {
      if (locationStatus) {
        locationStatus.innerHTML = 'No se pudo obtener ubicación. Ingresa manualmente.';
        locationStatus.className = 'location-status error';
      }
    }
    if (reportForm) reportForm.reset();
  }

  function saveReport(data) {
    const reports = JSON.parse(localStorage.getItem('saludConecta_reports') || '[]');
    const report = { id: Date.now(), timestamp: getLocalTimestamp(), ...data };
    reports.push(report);
    localStorage.setItem('saludConecta_reports', JSON.stringify(reports));
    return report;
  }

  function getReports() {
    return JSON.parse(localStorage.getItem('saludConecta_reports') || '[]');
  }

  window.deleteReport = function(id) {
    const reports = getReports().filter(r => r.id !== id);
    localStorage.setItem('saludConecta_reports', JSON.stringify(reports));
    showReportsList();
  };

  function clearAllReports() {
    if (confirm('¿Eliminar todos los reportes? Esta acción no se puede deshacer.')) {
      localStorage.removeItem('saludConecta_reports');
      showReportsList();
    }
  }

  function showReportsList() {
    if (reportsListContainer) reportsListContainer.style.display = 'block';
    if (mapContainer) mapContainer.style.display = 'none';
    if (reportFormContainer) reportFormContainer.style.display = 'none';
    if (chatMessages?.parentElement) chatMessages.parentElement.style.display = 'none';

    const reports = getReports();
    if (!reportsListContent) return;

    if (reports.length === 0) {
      reportsListContent.innerHTML = '<p style="text-align:center;color:var(--gray-text);padding:2rem;">No hay reportes guardados. ¡Sé el primero en reportar un centro!</p>';
      return;
    }

    const typeLabels = { hospital: 'Hospital', clinic: 'Clínica', pharmacy: 'Farmacia', doctors: 'Consultorio', laboratory: 'Laboratorio', other: 'Otro' };
    reportsListContent.innerHTML = `<p style="margin-bottom:1rem;color:var(--gray-text);">Tienes <strong>${reports.length}</strong> reporte(s) guardado(s) localmente.</p><div id="reports-list"></div>`;

    const listContainer = document.getElementById('reports-list');
    if (!listContainer) return;

    reports.sort((a, b) => b.id - a.id).forEach(r => {
      const item = document.createElement('div');
      item.className = 'report-item';
      item.innerHTML = `
        <div class="report-item-header">
          <span class="report-item-name">${r.name}</span>
          <span class="report-item-type">${typeLabels[r.type] || r.type}</span>
        </div>
        ${r.address ? `<div class="report-item-details">Dirección: ${r.address}</div>` : ''}
        ${r.phone   ? `<div class="report-item-details">Teléfono: ${r.phone}</div>` : ''}
        ${r.hours   ? `<div class="report-item-details">Horario: ${r.hours}</div>` : ''}
        ${r.notes   ? `<div class="report-item-details">Notas: ${r.notes}</div>` : ''}
        <div class="report-item-location">Reportado: ${r.timestamp} · Coords: ${r.lat?.toFixed(4)}, ${r.lng?.toFixed(4)}</div>
        <div class="report-item-actions">
          <button class="btn-delete-report" onclick="window.deleteReport(${r.id})">Eliminar</button>
        </div>`;
      listContainer.appendChild(item);
    });
  }

  function exportReportsJSON() {
    const reports = getReports();
    if (!reports.length) { alert('No hay reportes para exportar'); return; }
    const blob = new Blob([JSON.stringify(reports, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `salud-conecta-reportes-${new Date().toISOString().slice(0,10)}.json`);
    alert(`Exportados ${reports.length} reportes. Puedes compartir este archivo con OpenStreetMap o autoridades de salud.`);
  }

  function exportReportsCSV() {
    const reports = getReports();
    if (!reports.length) { alert('No hay reportes para exportar'); return; }
    const headers = ['ID','Fecha','Nombre','Tipo','Direccion','Telefono','Horario','Notas','Latitud','Longitud'];
    const rows = reports.map(r => [r.id, r.timestamp, r.name, r.type, r.address||'', r.phone||'', r.hours||'', r.notes||'', r.lat, r.lng]);
    const csv = [headers, ...rows].map(row => row.map(c => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `salud-conecta-reportes-${new Date().toISOString().slice(0,10)}.csv`);
    alert(`Exportados ${reports.length} reportes en CSV.`);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ═══════════════════════════════════════════════════════════════
  //  MEDICAMENTOS
  // ═══════════════════════════════════════════════════════════════
  function getEnglishDrugName(name) {
    return DRUG_NAME_MAPPING[name.toLowerCase().trim()] || name.toLowerCase();
  }

  function translateMedicalText(text) {
    if (!text) return 'Información no disponible.';
    let t = text;
    Object.entries(MEDICAL_TERMS_ES).forEach(([en, es]) => {
      t = t.replace(new RegExp(en, 'gi'), es);
    });
    return t.replace(/\*/g, '').replace(/\[/g, '(').replace(/\]/g, ')');
  }

  window.expandDrugContent = function(contentId, btn) {
    // Legacy support: expand is now handled by removing line-clamp in CSS
    if (btn) btn.style.display = 'none';
  };

  async function fetchDrugInfo(drugName) {
    // Cache para evitar búsquedas repetidas
    if (appState.drugCache[drugName]) {
      addDrugCardLocal(appState.drugCache[drugName], getShortTime());
      return;
    }

    const medBD = buscarMedicamento(drugName);
    if (medBD) {
      const drugData = {
        name: medBD.nombre_es + (medBD.nombres_comerciales.length > 0 ? ` (${medBD.nombres_comerciales.join(', ')})` : ''),
        categoria:      medBD.categoria,
        usage:          medBD.uso_principal,
        contraindicaciones: medBD.contraindicaciones,
        efectos_secundarios: medBD.efectos_secundarios,
        source:         'Base de datos local — Nicaragua ✓',
        dosis:          medBD.dosis_adulto,
        dosis_nino:     medBD.dosis_nino,
        requiere_receta: medBD.requiere_receta,
        precio:         medBD.precio_aproximado,
        embarazo:       medBD.embarazo
      };
      appState.drugCache[drugName] = drugData;
      addDrugCardLocal(drugData, getShortTime());
      setTimeout(() => {
        const farmacias = buscarCentrosPorCategoria('farmacia');
        if (farmacias?.length > 0) {
          addMessage(`💊 Puedes conseguirlo en estas farmacias de Granada:\n\n${farmacias.map(f => `• ${f.nombre} (${f.horario})`).join('\n')}`, 'ai', null, getShortTime());
        }
      }, 500);
      return;
    }

    // Fallback openFDA
    const englishName = getEnglishDrugName(drugName);
    try {
      let resp = await fetch(`https://api.fda.gov/drug/label.json?search=openfda.generic_name:${englishName}&limit=1`);
      if (!resp.ok) resp = await fetch(`https://api.fda.gov/drug/label.json?search=openfda.brand_name:${englishName}&limit=1`);
      if (!resp.ok) throw new Error('No encontrado');
      const data = await resp.json();
      const result = data.results[0];
      const drugData = {
        name:    result.openfda?.brand_name?.[0] || result.openfda?.generic_name?.[0] || drugName,
        usage:   translateMedicalText(result.indications_and_usage?.[0] || 'Información no disponible.'),
        warnings:translateMedicalText(result.warnings_and_cautions?.[0] || result.adverse_reactions?.[0] || 'Consulte a su médico.'),
        source:  'Fuente: openFDA (EE.UU.) — Verificar con farmacéutico en Nicaragua'
      };
      addDrugCard(drugData, getShortTime());
    } catch {
      addMessage(`No encontré información sobre "${drugName}". En Granada, consulta en farmacias como Del Pueblo, San Nicolás o Cruz Verde.`, 'ai', null, getShortTime());
    }
  }

  function addDrugCardLocal(data, timestamp) {
    const messageDiv = document.createElement('div');
    messageDiv.className = 'message ai-message';
    const contentId = getUniqueId('drug-content');
    const warnId    = getUniqueId('drug-warn');
    const dosisId   = getUniqueId('drug-dosis');
    const precioId  = getUniqueId('drug-precio');

    messageDiv.innerHTML = `
      <div class="message-avatar">Rx</div>
      <div class="message-content">
        <p>Información sobre <strong>${data.name}</strong>:</p>
        <div class="drug-warning-banner">
          <strong>✅ Información verificada — Nicaragua</strong>
          <ul>
            <li>Datos de la base de datos local de Granada</li>
            <li>Precios aproximados en <strong>Córdobas</strong></li>
            <li>Consulta siempre con un <strong>farmacéutico local</strong></li>
          </ul>
        </div>
        <div class="drug-card">
          <div class="drug-card-header"><span class="drug-icon">Rx</span><h4 class="drug-title">${data.name}</h4></div>
          ${data.categoria ? `
            <div class="drug-section"><div class="drug-section-title">Categoría</div>
            <div class="drug-section-content">${data.categoria}</div></div>` : ''}
          <div class="drug-section"><div class="drug-section-title">Uso principal</div>
            <div class="drug-section-content" id="${contentId}">${data.usage}</div></div>
          ${data.dosis ? `
            <div class="drug-section"><div class="drug-section-title">Dosis adulto</div>
            <div class="drug-section-content" id="${dosisId}">${data.dosis}</div></div>` : ''}
          ${data.dosis_nino ? `
            <div class="drug-section"><div class="drug-section-title">Dosis niños</div>
            <div class="drug-section-content">${data.dosis_nino}</div></div>` : ''}
          ${data.contraindicaciones ? `
            <div class="drug-section"><div class="drug-section-title">Contraindicaciones</div>
            <div class="drug-section-content">${data.contraindicaciones}</div></div>` : ''}
          ${data.efectos_secundarios ? `
            <div class="drug-section"><div class="drug-section-title">Efectos secundarios</div>
            <div class="drug-section-content">${data.efectos_secundarios}</div></div>` : ''}
          ${data.warnings ? `
            <div class="drug-section"><div class="drug-section-title">Advertencias</div>
            <div class="drug-section-content" id="${warnId}">${data.warnings}</div></div>` : ''}
          ${data.embarazo ? `
            <div class="drug-section"><div class="drug-section-title">Embarazo</div>
            <div class="drug-section-content">${data.embarazo}</div></div>` : ''}
          ${data.requiere_receta ? `<div class="drug-section"><div class="drug-section-title">Requiere receta</div><div class="drug-section-content" style="color:var(--danger);">Sí — Consulta médica obligatoria</div></div>` : ''}
          ${data.precio ? `
            <div class="drug-section"><div class="drug-section-title">Precio aproximado</div>
            <div class="drug-section-content" id="${precioId}">${data.precio}</div></div>` : ''}
          <div class="drug-footer">${data.source}</div>
        </div>
        <p class="message-disclaimer">No te automediques. Consulta con tu farmacéutico o médico.</p>
        <span class="message-time">${timestamp}</span>
      </div>`;
    chatMessages.appendChild(messageDiv);
    scrollToBottom();
  }

  function addDrugCard(data, timestamp) {
    const messageDiv = document.createElement('div');
    messageDiv.className = 'message ai-message';
    const contentId = getUniqueId('drug-content');
    const warnId    = getUniqueId('drug-warn');

    messageDiv.innerHTML = `
      <div class="message-avatar">Rx</div>
      <div class="message-content">
        <p>Información sobre <strong>${data.name}</strong>:</p>
        <div class="drug-warning-banner">
          <strong>⚠️ Información de EE.UU. (FDA)</strong>
          <ul>
            <li>Las dosis y nombres comerciales pueden diferir en Nicaragua</li>
            <li>Consulta siempre con un <strong>farmacéutico local</strong></li>
          </ul>
        </div>
        <div class="drug-card">
          <div class="drug-card-header"><span class="drug-icon">Rx</span><h4 class="drug-title">${data.name}</h4></div>
          <div class="drug-section"><div class="drug-section-title">Uso indicado</div>
            <div class="drug-section-content" id="${contentId}">${data.usage}</div></div>
          <div class="drug-section"><div class="drug-section-title">Advertencias</div>
            <div class="drug-section-content" id="${warnId}">${data.warnings}</div></div>
          <div class="drug-footer">${data.source}</div>
        </div>
        <p class="message-disclaimer">No te automediques. Consulta con tu médico o farmacéutico.</p>
        <span class="message-time">${timestamp}</span>
      </div>`;
    chatMessages.appendChild(messageDiv);
    scrollToBottom();
  }

  // ═══════════════════════════════════════════════════════════════
  //  SÍNTOMAS
  // ═══════════════════════════════════════════════════════════════
  function addSintomaCard(sintoma, timestamp) {
    const messageDiv = document.createElement('div');
    messageDiv.className = 'message ai-message';
    const urgenciaColor = sintoma.urgencia_default === 'ALTA' ? '#d90429' : sintoma.urgencia_default === 'MEDIA' ? '#f39c12' : '#2E7DBB';
    const descId   = getUniqueId('sintoma-desc');
    const cuidId   = getUniqueId('sintoma-cuid');
    const consId   = getUniqueId('sintoma-cons');
    const causasId = getUniqueId('sintoma-causas');

    messageDiv.innerHTML = `
      <div class="message-avatar">🩺</div>
      <div class="message-content">
        <p>Información sobre <strong>${sintoma.nombre}</strong>:</p>
        <div style="background:#e9f5ff;border-left:4px solid ${urgenciaColor};padding:12px;margin:12px 0;border-radius:8px;font-size:0.85rem;color:#0369a1;">
          <strong>Nivel de atención: ${sintoma.urgencia_default === 'ALTA' ? '🔴 Urgente' : sintoma.urgencia_default === 'MEDIA' ? '🟡 Moderado' : '🟢 Leve'}</strong>
          <p id="${descId}" class="drug-section-content" style="margin:6px 0 0;font-size:0.8rem;">${sintoma.descripcion}</p>
        </div>
        <div class="drug-card">
          ${sintoma.categoria ? `
            <div class="drug-section"><div class="drug-section-title">Categoría</div>
            <div class="drug-section-content">${sintoma.categoria}</div></div>` : ''}
          <div class="drug-card-header"><span class="drug-icon">🏠</span><h4 class="drug-title">Cuidados en casa</h4></div>
          <div class="drug-section">
            <div id="${cuidId}" class="drug-section-content">
              <ul style="margin:0;padding-left:20px;">${sintoma.cuidados_casa.map(c => `<li>${c}</li>`).join('')}</ul>
            </div>
          </div>
          <div class="drug-card-header" style="margin-top:12px;"><span class="drug-icon">🩺</span><h4 class="drug-title">¿Cuándo consultar médico?</h4></div>
          <div class="drug-section">
            <div id="${consId}" class="drug-section-content">
              <ul style="margin:0;padding-left:20px;">${sintoma.cuando_consultar.map(c => `<li>${c}</li>`).join('')}</ul>
            </div>
          </div>
          <div class="drug-card-header" style="margin-top:12px;"><span class="drug-icon">📋</span><h4 class="drug-title">Causas comunes</h4></div>
          <div class="drug-section">
            <div id="${causasId}" class="drug-section-content">${sintoma.causas_comunes.join(', ')}</div>
          </div>
          <div class="drug-footer">Fuente: Base de datos local — Nicaragua ✓</div>
        </div>
        <p class="message-disclaimer">Esta información es orientativa. No sustituye la consulta médica. Emergencias: 128</p>
        <span class="message-time">${timestamp}</span>
      </div>`;
    chatMessages.appendChild(messageDiv);
    scrollToBottom();
  }

  // ═══════════════════════════════════════════════════════════════
  //  CHAT Y TRIAGE
  // ═══════════════════════════════════════════════════════════════
  function detectUrgency(text) {
    const lower = text.toLowerCase();
    if (URGENCY_KEYWORDS.HIGH.some(k => lower.includes(k)))   return 'HIGH';
    if (URGENCY_KEYWORDS.MEDIUM.some(k => lower.includes(k))) return 'MEDIUM';
    return 'LOW';
  }

  function generateMockResponse(urgency) {
    const RESPONSES = {
      HIGH: {
        text:    '🔴 URGENCIA ALTA — Los síntomas que describes pueden indicar una condición grave.',
        action:  'Llama al 128 ahora o dirígete inmediatamente al Hospital Amistad Japón Nicaragua (Tel: 2552-7050, 24h, público) o al Hospital SERMESA (Tel: 2552-4444).',
        urgency: 'ALTA'
      },
      MEDIUM: {
        text:    '🟡 URGENCIA MEDIA — Deberías consultar con un profesional pronto.',
        action:  'Programa una cita en los próximos 1-2 días. Puedes ir al Centro de Salud Jorge Sinforoso Bravo o a tu centro de salud local del MINSA. ¿Quieres ver centros cercanos en el mapa?',
        urgency: 'MEDIA'
      },
      LOW: {
        text:    '🟢 URGENCIA BAJA — Los síntomas que describes son frecuentes y generalmente manejables en casa.',
        action:  'Descansa, mantente hidratado y vigila si los síntomas empeoran. Si persisten más de 3 días o se intensifican, visita un centro de salud del MINSA (atención gratuita) o una farmacia con consultorio.\n\n⚕️ Esto es orientación informativa. Consulta con un profesional de salud.',
        urgency: 'BAJA'
      }
    };
    return RESPONSES[urgency];
  }

  async function sendMessage(text) {
    if (!text.trim()) return;
    const timestamp = getShortTime();
    addMessage(text, 'user', null, timestamp);
    if (userInput) userInput.value = '';
    if (btnSend) btnSend.disabled = true;

    const lowerText = text.toLowerCase();

    try {
      showTyping(true);
      // ── GESTIÓN DE CONTEXTO (Mejorado v7.3.4: Conversacional-First) ──
      let contextData = { meds: [], symptoms: [], centers: [] };
      
      // 1. Recolectar Medicamentos
      contextData.meds = typeof buscarMultiplesMedicamentos === 'function' 
        ? buscarMultiplesMedicamentos(lowerText) 
        : (buscarMedicamento(lowerText) ? [buscarMedicamento(lowerText)] : []);
      
      // 2. Recolectar Síntomas
      contextData.symptoms = typeof buscarMultiplesSintomas === 'function'
        ? buscarMultiplesSintomas(lowerText)
        : (buscarSintoma(lowerText) ? [buscarSintoma(lowerText)] : []);

      // 3. Recolectar Centros (si menciona palabras clave)
      const keywordsCentros = ['mapa','centro','hospital','farmacia','clinica','cerca','laboratorio'];
      if (keywordsCentros.some(k => lowerText.includes(k))) {
        const location = await getUserLocation();
        contextData.centers = await searchHealthFacilities(location.lat, location.lng, 5000);
      }

      // ── ACCIONES VISUALES (Intercepción no excluyente) ──
      
      // Mostrar tarjetas de medicamentos detectados en paralelo para mayor velocidad
      if (contextData.meds.length > 0) {
        const drugPromises = contextData.meds.map(m => {
          appState.medicationSearches.push({ drug: m.nombre_es, timestamp: getLocalTimestamp(), query: text });
          return fetchDrugInfo(m.nombre_es);
        });
        await Promise.all(drugPromises);
      }

      // Mostrar tarjetas de síntomas detectados
      contextData.symptoms.forEach(s => {
        addSintomaCard(s, getShortTime());
      });

      // Abrir mapa si se pide explícitamente
      if (keywordsCentros.some(k => lowerText.includes(k))) {
        showNearbyHealthCenters();
      }

      // Comandos directos (estos sí cortan el flujo de IA por ser utilitarios)
      if (lowerText.includes('reportar') || lowerText.includes('agregar centro')) {
        showTyping(false); initReportForm(); enableInput(); return;
      }
      if (lowerText.includes('mis reportes') || lowerText.includes('ver reportes')) {
        showTyping(false); showReportsList(); enableInput(); return;
      }

      // ── LLAMADA A LA IA CON CONTEXTO COMPLETO ──
      let contextPrompt = "";
      if (contextData.meds.length > 0) contextPrompt += `\n[MEDICAMENTOS ENCONTRADOS: ${JSON.stringify(contextData.meds)}]`;
      if (contextData.symptoms.length > 0) contextPrompt += `\n[SÍNTOMAS ENCONTRADOS: ${JSON.stringify(contextData.symptoms)}]`;
      if (contextData.centers.length > 0) {
        // Incluimos más centros para que la IA tenga la lista completa de Granada
        contextPrompt += `\n[CENTROS CERCANOS EN GRANADA: ${JSON.stringify(contextData.centers.slice(0, 20))}]`;
      }

      const textWithContext = contextPrompt 
        ? `${text}\n\nCONTEXTO LOCAL (USA ESTO PARA RESPONDER DETALLADAMENTE Y NO LO CORTES):${contextPrompt}` 
        : text;

      // Si el worker falla (sin internet, no desplegado), usa respuestas básicas automáticamente
      const response = await callGroqAPI(textWithContext);
      if (response) {
        const urgency = detectUrgencyFromResponse(response);
        addMessage(response, 'ai', urgency, getShortTime());
      } else {
        // Fallback automático cuando el worker no está disponible
        const urgency = detectUrgency(text);
        const mock = generateMockResponse(urgency);
        addMessage(mock.text + '\n\n' + mock.action, 'ai', mock.urgency, getShortTime());
      }
    } catch (error) {
      console.error('Error en sendMessage:', error);
      const urgency = detectUrgency(text);
      const mock = generateMockResponse(urgency);
      addMessage(mock.text + '\n\n' + mock.action, 'ai', mock.urgency, getShortTime());
    } finally {
      showTyping(false);
      enableInput();
    }
  }

  function enableInput(placeholder = 'Describe tus síntomas...') {
    if (btnSend) btnSend.disabled = false;
    if (userInput) { userInput.placeholder = placeholder; userInput.focus(); }
  }

  function addMessage(text, sender, urgency = null, timestamp) {
    if (!chatMessages) return;
    const div = document.createElement('div');
    div.className = `message ${sender}-message`;
    const avatar = sender === 'ai' ? 'AI' : 'TÚ';

    let urgencyBadge = '';
    if (sender === 'ai' && urgency) {
      const colors  = { ALTA: '#d90429', MEDIA: '#f39c12', BAJA: '#2E7DBB' };
      const labels  = { ALTA: '🔴 Urgente', MEDIA: '🟡 Moderado', BAJA: '🟢 Leve' };
      urgencyBadge = `<div style="background:${colors[urgency]};color:white;padding:4px 10px;border-radius:4px;font-size:0.75rem;margin-bottom:8px;display:inline-block;">${labels[urgency]}</div>`;
    }

    div.innerHTML = `
      <div class="message-avatar">${avatar}</div>
      <div class="message-content">
        ${urgencyBadge}
        <p>${text.replace(/\n/g, '<br>')}</p>
        ${sender === 'ai' ? '<p class="message-disclaimer">Esto es orientación informativa. Consulta a un profesional.</p>' : ''}
        <span class="message-time">${timestamp}</span>
      </div>`;
    chatMessages.appendChild(div);
    scrollToBottom();
  }

  // ═══════════════════════════════════════════════════════════════
  //  EXPORTAR CONVERSACIÓN
  // ═══════════════════════════════════════════════════════════════
  function generateClinicalSummary() {
    const messages   = Array.from(document.querySelectorAll('.chat-messages .message'));
    const userMsgs   = messages.filter(m => m.classList.contains('user-message'));
    const symptoms   = [];
    userMsgs.forEach(msg => {
      const txt = msg.textContent.toLowerCase();
      Object.values(URGENCY_KEYWORDS).flat().forEach(kw => {
        if (txt.includes(kw) && !symptoms.includes(kw)) symptoms.push(kw);
      });
    });
    let maxUrgency = 'BAJA';
    if (symptoms.some(s => URGENCY_KEYWORDS.HIGH.includes(s)))   maxUrgency = 'ALTA';
    else if (symptoms.some(s => URGENCY_KEYWORDS.MEDIUM.includes(s))) maxUrgency = 'MEDIA';
    return {
      symptoms:     symptoms.join(', ') || 'No especificados',
      urgency:      maxUrgency,
      drugSearches: appState.medicationSearches.map(m => m.drug).join(', ') || 'Ninguno',
      duration:     Math.round((new Date() - appState.conversationStartTime) / 60000) + ' minutos'
    };
  }

  function getChatHistory() {
    const lines = [];
    const now = getLocalTimestamp();
    const summary = generateClinicalSummary();
    lines.push('SALUD-CONECTA AI — REPORTE DE CONSULTA');
    lines.push('=======================================');
    lines.push(`Fecha: ${now}`);
    lines.push(`Ubicación: ${includeLocationCheckbox?.checked ? 'Granada, Nicaragua' : '[Ocultada]'}`);
    lines.push(`Versión: 7.3.4`);
    lines.push('');

    if (includeSummaryCheckbox?.checked) {
      lines.push('RESUMEN CLÍNICO');
      lines.push('---------------');
      lines.push(`• Síntomas: ${summary.symptoms}`);
      lines.push(`• Urgencia: ${summary.urgency}`);
      lines.push(`• Medicamentos consultados: ${summary.drugSearches}`);
      lines.push(`• Duración: ${summary.duration}`);
      lines.push('');
    }
    if (includeMedHistoryCheckbox?.checked && appState.medicationSearches.length > 0) {
      lines.push('HISTORIAL DE MEDICAMENTOS');
      lines.push('-------------------------');
      appState.medicationSearches.forEach((s, i) => lines.push(`${i+1}. [${s.timestamp}] ${s.drug}`));
      lines.push('');
    }
    if (anonymizeCheckbox?.checked) { lines.push('[DATOS ANONIMIZADOS]'); lines.push(''); }

    lines.push('CONVERSACIÓN');
    lines.push('------------');
    document.querySelectorAll('.chat-messages .message').forEach(msg => {
      const isUser  = msg.classList.contains('user-message');
      const sender  = isUser ? 'Usuario' : 'IA';
      const time    = msg.querySelector('.message-time')?.textContent || '';
      const content = msg.querySelector('.message-content')?.cloneNode(true);
      content?.querySelectorAll('.message-disclaimer, .drug-card').forEach(el => el.remove());
      lines.push(`[${time}] ${sender}: ${(content?.textContent || '').trim()}`);
      lines.push('');
    });

    lines.push('-------------------------------------------');
    lines.push('⚠️ No es diagnóstico médico. Emergencias: 128');
    lines.push('Salud-Conecta AI v7.3.4');
    return lines.join('\n');
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard) return navigator.clipboard.writeText(text);
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta);
    ta.select(); document.execCommand('copy');
    document.body.removeChild(ta);
  }

  // ═══════════════════════════════════════════════════════════════
  //  EVENT LISTENERS
  // ═══════════════════════════════════════════════════════════════

  // Chat
  if (btnSend)  btnSend.addEventListener('click', () => sendMessage(userInput.value));
  if (userInput) userInput.addEventListener('keypress', e => { if (e.key === 'Enter' && !e.shiftKey) sendMessage(userInput.value); });


  // ═══════════════════════════════════════════════════════════════
  //  SELECTOR DE TIPO DE DOLOR
  // ═══════════════════════════════════════════════════════════════
  const TIPOS_DOLOR = [
    {
      emoji: '🧠', label: 'Dolor de cabeza',
      subtypes: [
        { label: 'Tensional (banda apretada, estrés)',      msg: 'Tengo dolor de cabeza tensional, siento como una banda apretada alrededor de la frente' },
        { label: 'Migraña / Jaqueca (pulsátil, un lado)',   msg: 'Tengo migraña, un dolor pulsátil en un lado de la cabeza con náuseas y sensibilidad a la luz' },
        { label: 'Sinusitis (frente y pómulos)',            msg: 'Tengo dolor de cabeza por sinusitis, me duele la frente y los pómulos' },
        { label: 'Dolor de cabeza general',                 msg: 'Tengo dolor de cabeza general' }
      ]
    },
    {
      emoji: '💪', label: 'Dolor muscular y huesos',
      subtypes: [
        { label: 'Espalda baja (lumbalgia)',                msg: 'Tengo dolor en la espalda baja, lumbalgia' },
        { label: 'Cuello (cervicalgia)',                    msg: 'Tengo dolor de cuello, cervicalgia' },
        { label: 'Articulaciones (rodillas, caderas, manos)', msg: 'Tengo dolor en las articulaciones, rodillas, caderas o manos' },
        { label: 'Contractura o golpe muscular',            msg: 'Tengo una contractura muscular o golpe, dolor muscular por esfuerzo' }
      ]
    },
    {
      emoji: '🫃', label: 'Dolor abdominal',
      subtypes: [
        { label: 'Gastritis / Acidez (boca del estómago)', msg: 'Tengo dolor en la boca del estómago, gastritis o acidez' },
        { label: 'Cólicos menstruales',                    msg: 'Tengo cólicos menstruales, dolor pélvico durante el período' },
        { label: 'Cólicos y gases',                        msg: 'Tengo cólicos abdominales con gases y distensión' },
        { label: 'Dolor abdominal general',                msg: 'Tengo dolor abdominal general' }
      ]
    },
    {
      emoji: '🦷', label: 'Dolor dental',
      subtypes: [
        { label: 'Dolor de muela agudo',                   msg: 'Tengo dolor de muela agudo, puede ser caries o infección dental' },
        { label: 'Dolor que se va al oído o cabeza',       msg: 'Tengo dolor dental que se irradia al oído y la cabeza' }
      ]
    },
    {
      emoji: '⚡', label: 'Dolor de nervios (neuropático)',
      subtypes: [
        { label: 'Hormigueo / ardor en pies y manos',      msg: 'Tengo hormigueo, ardor y dolor en pies y manos, posible neuropatía diabética' },
        { label: 'Ciática (espalda hacia la pierna)',       msg: 'Tengo ciática, dolor que baja desde la espalda baja hacia la pierna' },
        { label: 'Dolor quemante o eléctrico en nervios',  msg: 'Tengo dolor quemante o eléctrico tipo descarga en los nervios' }
      ]
    },
    {
      emoji: '🌡️', label: 'Dolor crónico / Post-COVID',
      subtypes: [
        { label: 'Dolores musculares persistentes (mialgias)', msg: 'Tengo dolores musculares persistentes generalizados, mialgias que no mejoran' },
        { label: 'Fibromialgia (dolor en todo el cuerpo)',     msg: 'Tengo dolor generalizado en todo el cuerpo con fatiga y mal sueño, posible fibromialgia' },
        { label: 'Secuelas de COVID (dolor continuo)',        msg: 'Tengo dolores persistentes como secuela después de haber tenido COVID' }
      ]
    }
  ];

  function showDoloresMenu() {
    if (!chatMessages) return;

    // Limpiar cualquier selector anterior
    const prevSelector = document.getElementById('dolor-selector');
    if (prevSelector) prevSelector.remove();

    const div = document.createElement('div');
    div.id = 'dolor-selector';
    div.className = 'message ai-message';
    div.style.maxWidth = '100%';

    const opciones = TIPOS_DOLOR.map((t, i) => `
      <button class="dolor-tipo-btn" onclick="window.showDolorSubtypes(${i})" style="
        display:flex; align-items:center; gap:10px;
        background:var(--primary-light); color:var(--primary);
        border:1.5px solid rgba(47,93,124,0.2);
        padding:10px 14px; border-radius:12px; width:100%;
        font-family:'Poppins',sans-serif; font-size:0.88rem;
        font-weight:500; cursor:pointer; text-align:left;
        transition:all 0.2s; margin-bottom:6px;">
        <span style="font-size:1.3rem;">${t.emoji}</span>
        <span>${t.label}</span>
      </button>`).join('');

    div.innerHTML = `
      <div class="message-avatar">AI</div>
      <div class="message-content" style="max-width:100%;">
        <p>¿Dónde o cómo es el dolor que sentís?</p>
        <div style="margin-top:10px; display:flex; flex-direction:column; gap:2px;">
          ${opciones}
        </div>
        <span class="message-time">${getShortTime()}</span>
      </div>`;

    chatMessages.appendChild(div);
    scrollToBottom();
  }

  window.showDolorSubtypes = function(tipoIndex) {
    const tipo = TIPOS_DOLOR[tipoIndex];
    if (!tipo) return;

    // Reemplazar el selector principal con los subtipos
    const prevSelector = document.getElementById('dolor-selector');
    if (prevSelector) prevSelector.remove();

    const div = document.createElement('div');
    div.id = 'dolor-selector';
    div.className = 'message ai-message';
    div.style.maxWidth = '100%';

    const opciones = tipo.subtypes.map((s, i) => `
      <button class="dolor-sub-btn" onclick="window.enviarDolor(${tipoIndex}, ${i})" style="
        display:flex; align-items:flex-start; gap:10px;
        background:var(--surface); color:var(--text);
        border:1.5px solid var(--border);
        padding:10px 14px; border-radius:10px; width:100%;
        font-family:'Poppins',sans-serif; font-size:0.85rem;
        cursor:pointer; text-align:left;
        transition:all 0.2s; margin-bottom:6px;">
        <span style="color:var(--primary);font-size:1rem;flex-shrink:0;">•</span>
        <span>${s.label}</span>
      </button>`).join('');

    div.innerHTML = `
      <div class="message-avatar">${tipo.emoji}</div>
      <div class="message-content" style="max-width:100%;">
        <p><strong>${tipo.label}</strong> — ¿Podés describir mejor cómo es?</p>
        <div style="margin-top:10px; display:flex; flex-direction:column; gap:2px;">
          ${opciones}
        </div>
        <button onclick="window.showDoloresMenu()" style="
          background:none; border:none; color:var(--text-sec);
          font-family:'Poppins',sans-serif; font-size:0.78rem;
          cursor:pointer; margin-top:8px; padding:0; text-decoration:underline;">
          ← Volver a tipos de dolor
        </button>
        <span class="message-time">${getShortTime()}</span>
      </div>`;

    chatMessages.appendChild(div);
    scrollToBottom();
  };

  window.showDoloresMenu = showDoloresMenu;

  window.enviarDolor = function(tipoIndex, subIndex) {
    const sub = TIPOS_DOLOR[tipoIndex]?.subtypes[subIndex];
    if (!sub) return;

    // Eliminar el selector
    const prevSelector = document.getElementById('dolor-selector');
    if (prevSelector) prevSelector.remove();

    // Enviar el mensaje como si el usuario lo hubiera escrito
    sendMessage(sub.msg);
  };


  // Quick buttons
  quickBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const action  = btn.getAttribute('data-action');
      const symptom = btn.getAttribute('data-symptom');
      if (action === 'search-drug') sendMessage('Buscar medicamento');
      else if (action === 'dolor-menu') showDoloresMenu();
      else if (symptom) sendMessage(symptom);
    });
  });

  // Emergencia
  if (btnEmergency)      btnEmergency.addEventListener('click', () => { if (emergencyModal) emergencyModal.showModal(); });
  if (btnCloseEmergency) btnCloseEmergency.addEventListener('click', () => { if (emergencyModal) emergencyModal.close(); });
  if (btnShowMapEmergency) btnShowMapEmergency.addEventListener('click', () => { if (emergencyModal) emergencyModal.close(); showNearbyHealthCenters(); });
  if (emergencyModal)    emergencyModal.addEventListener('click', e => { if (e.target === emergencyModal) emergencyModal.close(); });

  // Exportar conversación
  if (btnExport)      btnExport.addEventListener('click', () => { if (exportModal) { exportModal.showModal(); if (exportFeedback) exportFeedback.style.display = 'none'; } });
  if (btnCloseExport) btnCloseExport.addEventListener('click', () => { if (exportModal) exportModal.close(); });
  if (exportModal)    exportModal.addEventListener('click', e => { if (e.target === exportModal) exportModal.close(); });
  if (btnExportTxt)   btnExportTxt.addEventListener('click', () => {
    const blob = new Blob([getChatHistory()], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, `salud-conecta-${new Date().toISOString().slice(0,10).replace(/-/g,'')}.txt`);
    showExportFeedback();
  });
  if (btnExportCopy)  btnExportCopy.addEventListener('click', async () => {
    try { await copyToClipboard(getChatHistory()); showExportFeedback(); }
    catch { alert('Copia manual requerida.'); }
  });

  // Mapa — NO destruir al cerrar, solo ocultar
  if (btnCloseMap) btnCloseMap.addEventListener('click', () => {
    if (mapContainer) mapContainer.style.display = 'none';
    if (chatMessages?.parentElement) chatMessages.parentElement.style.display = 'flex';
    // Invalidar tamaño para cuando se vuelva a mostrar
    if (appState.map) setTimeout(() => appState.map.invalidateSize(), 100);
  });
  if (btnAddCenter) btnAddCenter.addEventListener('click', initReportForm);

  // Formulario reporte
  if (btnCloseForm)    btnCloseForm.addEventListener('click', () => { if (reportFormContainer) reportFormContainer.style.display = 'none'; if (mapContainer) mapContainer.style.display = 'flex'; });
  if (btnCancelReport) btnCancelReport.addEventListener('click', () => { if (reportFormContainer) reportFormContainer.style.display = 'none'; if (mapContainer) mapContainer.style.display = 'flex'; });
  if (reportForm) reportForm.addEventListener('submit', e => {
    e.preventDefault();
    saveReport({
      name:    document.getElementById('center-name').value,
      type:    document.getElementById('center-type').value,
      address: document.getElementById('center-address').value,
      phone:   document.getElementById('center-phone').value,
      hours:   document.getElementById('center-hours').value,
      notes:   document.getElementById('center-notes').value,
      lat:     parseFloat(centerLatInput.value),
      lng:     parseFloat(centerLngInput.value)
    });
    alert('Reporte guardado. Puedes exportarlo desde "Mis Reportes".');
    if (reportFormContainer) reportFormContainer.style.display = 'none';
    showReportsList();
  });

  // Lista reportes
  if (btnCloseReports)      btnCloseReports.addEventListener('click', () => { if (reportsListContainer) reportsListContainer.style.display = 'none'; if (mapContainer) mapContainer.style.display = 'flex'; });
  if (btnExportReportsJSON) btnExportReportsJSON.addEventListener('click', exportReportsJSON);
  if (btnExportReportsCSV)  btnExportReportsCSV.addEventListener('click', exportReportsCSV);
  if (btnClearReports)      btnClearReports.addEventListener('click', clearAllReports);

  // ═══════════════════════════════════════════════════════════════
  //  PERFIL DE USUARIO
  // ═══════════════════════════════════════════════════════════════
  const profileContainer  = document.getElementById('profile-container');
  const btnProfile        = document.getElementById('btn-profile');
  const btnCloseProfile   = document.getElementById('btn-close-profile');
  const btnCancelProfile  = document.getElementById('btn-cancel-profile');
  const btnSaveProfile    = document.getElementById('btn-save-profile');
  const btnLogout         = document.getElementById('btn-logout');

  function openProfile() {
    if (!appState.currentUser) return;
    const p = getUserProfile(appState.currentUser);

    // Llenar campos con datos guardados
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
    set('pf-name',     p.name);
    set('pf-birthdate',p.birthdate);
    set('pf-sex',      p.sex);
    set('pf-address',  p.address);
    set('pf-phone',    p.phone);
    set('pf-blood',    p.blood);
    set('pf-weight',   p.weight);
    set('pf-height',   p.height);
    set('pf-pregnant', p.pregnant || 'no');
    set('pf-allergies',p.allergies);
    set('pf-meds',     p.meds);
    set('pf-other',    p.otherConditions);
    set('pf-ec-name',  p.ecName);
    set('pf-ec-phone', p.ecPhone);

    // Toggles de enfermedades
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = !!val; };
    setChk('pf-diabetes',    p.diabetes);
    setChk('pf-hypertension',p.hypertension);
    setChk('pf-asthma',      p.asthma);
    setChk('pf-heart',       p.heart);
    setChk('pf-kidney',      p.kidney);
    setChk('pf-liver',       p.liver);

    // PIN vacío
    ['pf-pin1','pf-pin2','pf-pin3','pf-pin4'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.value = ''; el.classList.remove('filled'); }
    });

    // Header del perfil
    const nameEl = document.getElementById('profile-header-name');
    const subEl  = document.getElementById('profile-header-sub');
    if (nameEl) nameEl.textContent = p.name || 'Mi perfil';
    if (subEl)  subEl.textContent  = p.birthdate ? `Nacido/a: ${p.birthdate}` : 'Información de salud personal';

    // Inicializar nav PIN del perfil
    initAuthUI();

    // Mostrar perfil, ocultar chat
    if (profileContainer) profileContainer.style.display = 'block';
    if (chatMessages?.parentElement) chatMessages.parentElement.style.display = 'none';
  }

  async function saveProfile() {
    if (!appState.currentUser) return;

    const get    = id => document.getElementById(id)?.value?.trim() || '';
    const getChk = id => document.getElementById(id)?.checked || false;

    const profile = {
      name:            get('pf-name'),
      birthdate:       get('pf-birthdate'),
      sex:             get('pf-sex'),
      address:         get('pf-address'),
      phone:           get('pf-phone'),
      blood:           get('pf-blood'),
      weight:          get('pf-weight'),
      height:          get('pf-height'),
      pregnant:        get('pf-pregnant'),
      allergies:       get('pf-allergies'),
      meds:            get('pf-meds'),
      otherConditions: get('pf-other'),
      ecName:          get('pf-ec-name'),
      ecPhone:         get('pf-ec-phone'),
      diabetes:        getChk('pf-diabetes'),
      hypertension:    getChk('pf-hypertension'),
      asthma:          getChk('pf-asthma'),
      heart:           getChk('pf-heart'),
      kidney:          getChk('pf-kidney'),
      liver:           getChk('pf-liver')
    };

    // Cambiar PIN si llenó los 4 dígitos
    const newPin = ['pf-pin1','pf-pin2','pf-pin3','pf-pin4']
      .map(id => document.getElementById(id)?.value || '').join('');
    if (newPin.length === 4) {
      const users = getUsers();
      if (users[appState.currentUser]) {
        users[appState.currentUser].pinHash = await hashPin(newPin);
        saveUsers(users);
      }
    }

    saveUserProfile(appState.currentUser, profile);
    updateHeaderUser();

    // Cerrar perfil
    if (profileContainer) profileContainer.style.display = 'none';
    if (chatMessages?.parentElement) chatMessages.parentElement.style.display = 'flex';

    addMessage('✅ Tu perfil fue guardado. Esta información me ayuda a darte orientación más precisa.', 'ai', null, getShortTime());
  }

  function closeProfile() {
    if (profileContainer) profileContainer.style.display = 'none';
    if (chatMessages?.parentElement) chatMessages.parentElement.style.display = 'flex';
  }

  if (btnProfile)       btnProfile.addEventListener('click', openProfile);
  if (btnCloseProfile)  btnCloseProfile.addEventListener('click', closeProfile);
  if (btnCancelProfile) btnCancelProfile.addEventListener('click', closeProfile);
  if (btnSaveProfile)   btnSaveProfile.addEventListener('click', saveProfile);

  if (btnLogout) btnLogout.addEventListener('click', () => {
    if (confirm('¿Cerrar sesión? Tendrás que ingresar tu PIN la próxima vez.')) {
      clearSession();
      appState.currentUser = null;
      appState.conversationHistory = [];
      if (appContent) appContent.style.display = 'none';
      if (authScreen) authScreen.style.display = 'flex';
      clearPins();
      showAuthTab('login');
    }
  });

  // Incluir perfil en exportación si está marcado
  const includeProfileCheckbox = document.getElementById('include-profile');

  // ═══════════════════════════════════════════════════════════════
  //  MODAL DE PRIVACIDAD (post-login)
  // ═══════════════════════════════════════════════════════════════
  const privacyModal  = document.getElementById('privacy-modal');
  const acceptTerms   = document.getElementById('accept-terms');
  const btnEnter      = document.getElementById('btn-enter');

  if (acceptTerms) acceptTerms.addEventListener('change', e => {
    if (btnEnter) btnEnter.disabled = !e.target.checked;
  });

  if (btnEnter) btnEnter.addEventListener('click', () => {
    localStorage.setItem('sc_consent', 'true');
    if (privacyModal) privacyModal.close();
    if (appContent)   appContent.style.display   = 'block';
  });

  // ═══════════════════════════════════════════════════════════════
  //  INICIALIZACIÓN
  // ═══════════════════════════════════════════════════════════════
  initVoiceInput();

  // ── Service Worker con detección de actualización ──
  let waitingWorker = null;

  function activarSWNuevo() {
    if (waitingWorker) {
      console.log('🔄 Activando nueva versión...');
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    }
  }

  function mostrarBannerActualizacion(worker) {
    waitingWorker = worker;
    const banner = document.getElementById('update-banner');
    const badge  = document.getElementById('header-update-badge');
    const btnUpdate = document.getElementById('btn-update-app');
    const statusMsg = document.getElementById('update-status-msg');

    if (banner) {
      console.log('✨ Nueva versión detectada. Mostrando banner...');
      banner.style.display = 'flex';
      banner.style.opacity = '1';
    }
    if (badge) badge.style.display = 'block';
    if (statusMsg) {
      statusMsg.textContent = '¡Nueva versión lista! Toca actualizar.';
      statusMsg.style.display = 'block';
      statusMsg.style.color = 'var(--green-dark)';
    }

    if (btnUpdate) {
      btnUpdate.onclick = (e) => {
        e.preventDefault();
        activarSWNuevo();
      };
    }
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js')
      .then(registration => {
        // Caso 1: Ya hay un SW en espera al cargar
        if (registration.waiting) {
          mostrarBannerActualizacion(registration.waiting);
        }

        // Caso 2: Un SW nuevo empieza a instalarse
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;

          newWorker.addEventListener('statechange', () => {
            // SW nuevo instalado y esperando → mostrar aviso
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              mostrarBannerActualizacion(newWorker);
            }
          });
        });

        // Caso 3: SW activó → recargar la página automáticamente
        let recargando = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!recargando) {
            recargando = true;
            setTimeout(() => { window.location.reload(); }, 200);
          }
        });
      })
      .catch(err => console.warn('SW error:', err));

    // ── Buscar actualizaciones cada vez que la app recupera el foco ──
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        navigator.serviceWorker.getRegistration('./sw.js').then(reg => {
          if (reg) reg.update().catch(() => {});
        });
      }
    });
  }

  // ── Botón manual de búsqueda de actualizaciones en Perfil ──
  const btnCheckUpdate = document.getElementById('btn-check-update');
  const updateStatusMsg = document.getElementById('update-status-msg');

  if (btnCheckUpdate) {
    btnCheckUpdate.addEventListener('click', () => {
      if (waitingWorker) {
        mostrarBannerActualizacion(waitingWorker);
        return;
      }

      if (updateStatusMsg) {
        updateStatusMsg.textContent = 'Buscando actualizaciones...';
        updateStatusMsg.style.display = 'block';
        updateStatusMsg.style.color = 'var(--text-sec)';
      }

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistration().then(reg => {
          if (reg) {
            reg.update().then(() => {
              setTimeout(() => {
                if (!reg.waiting && !reg.installing) {
                  if (updateStatusMsg) {
                    updateStatusMsg.textContent = 'La aplicación ya está actualizada.';
                    updateStatusMsg.style.color = 'var(--primary)';
                  }
                }
              }, 1500);
            }).catch(() => {
              if (updateStatusMsg) updateStatusMsg.textContent = 'Error al buscar actualizaciones.';
            });
          }
        });
      }
    });
  }

  console.log('🏥 Salud-Conecta AI v7.3.4 iniciada · Worker:', WORKER_URL);
});